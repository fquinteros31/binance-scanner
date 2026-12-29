import { hasValidCandleValues, validateCandleTimes, type Candle } from '../utils/analysis';
import type { PerformanceMetrics } from './performanceMetrics';

export interface CandleStorage {
  read(symbol:string,interval:string,start:number,end:number):Promise<Candle[]>;
  write(symbol:string,interval:string,bars:Candle[],observedAt:number):void;
  flush():Promise<void>;
}
export type CandleStoreReason = '' | 'unsupported' | 'permission' | 'quota' | 'version' | 'read' | 'write' | 'open';
export type CandleStoreStatus = { available: boolean; reason: CandleStoreReason };
type Chunk = { id:string; series:string; start:number; touchedAt:number; bars:Candle[] };
type Metadata = { id:string; count:number; touchedAt:number; expiresAt:number };
const sizes:Record<string,number>={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'1d':86400000};
const bucketSize=(interval:string)=>interval==='1d'?32*86400000:interval==='1h'?7*86400000:86400000;
const retention=(interval:string)=> (interval==='1d'?1100:interval==='1h'?180:interval==='15m'?90:30)*86400000;
const done=(tx:IDBTransaction)=>new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??new Error('Caché local interrumpida'));tx.onerror=()=>reject(tx.error);});
const result=<T>(request:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});

// Only verified closed candles are persisted. Seconds remain in memory for large reports.
// Un fallo de lectura, cuota o versión se aísla y se notifica sin tocar el resto de preferencias.
export class IndexedCandleStore implements CandleStorage {
  private db?:Promise<IDBDatabase|null>;
  private pending=new Map<string,Chunk>();
  private timer?:ReturnType<typeof setTimeout>;
  private writing?:Promise<void>;
  private disabled=false;
  private status: CandleStoreStatus = { available: true, reason: '' };
  private listeners = new Set<(status: CandleStoreStatus) => void>();
  constructor(private metrics:PerformanceMetrics,private clock=()=>Date.now(),private name='market_candles_v1',private maxCandles=300000) {
    if(typeof window!=='undefined')window.addEventListener('pagehide',()=>{void this.flush();});
  }
  getStatus = () => this.status;
  subscribe = (listener: (status: CandleStoreStatus) => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private setStatus(next: CandleStoreStatus) {
    if (this.status.available === next.available && this.status.reason === next.reason) return;
    this.status = next; for (const listener of this.listeners) listener(next);
  }
  private supported(){try{return typeof indexedDB!=='undefined';}catch{this.fail('permission');return false;}}
  private open():Promise<IDBDatabase|null> {
    if(this.disabled||!this.supported())return Promise.resolve(null);
    if(!this.db)this.db=new Promise(resolve=>{
      try {
        const request=indexedDB.open(this.name,1);
        request.onupgradeneeded=()=>{
          const chunks=request.result.createObjectStore('chunks',{keyPath:'id'});
          chunks.createIndex('range',['series','start']);
          request.result.createObjectStore('usage',{keyPath:'id'});
        };
        request.onsuccess=()=>{
          const db=request.result;if(this.disabled){db.close();resolve(null);return;}
          db.onversionchange=()=>{db.close();this.fail('version');};
          const usage=db.transaction('usage').objectStore('usage').getAll();
          usage.onsuccess=()=>{this.metrics.storedCandles=(usage.result as Metadata[]).reduce((sum,item)=>sum+item.count,0);};
          usage.onerror=()=>{/* el recuento es informativo; no invalida la lectura de velas */};
          resolve(db);
        };
        request.onerror=()=>{this.fail(request.error?.name==='SecurityError'?'permission':'open');resolve(null);};
        request.onblocked=()=>{this.fail('open');resolve(null);};
      }catch(error){this.fail(error instanceof Error&&error.name==='SecurityError'?'permission':'open');resolve(null);}
    });
    return this.db;
  }
  private fail(reason:CandleStoreReason='read'){
    this.metrics.storageErrors++;this.disabled=true;
    clearTimeout(this.timer);this.timer=undefined;this.pending.clear();
    const opened=this.db;this.db=undefined;
    void opened?.then(db=>db?.close()).catch(()=>{});
    this.setStatus({available:false,reason});
  }
  private valid(bar:Candle,interval:string,now:number):boolean {
    const size=sizes[interval];
    if(!size||!hasValidCandleValues(bar)||bar.closeTime>=now)return false;
    try{validateCandleTimes([bar],size);return true;}catch{return false;}
  }
  async read(symbol:string,interval:string,start:number,end:number):Promise<Candle[]> {
    if(!sizes[interval])return [];
    const db=await this.open();if(!db)return [];
    try{
      // Include writes already buffered in this tab without waiting for disk.
      const bucket=bucketSize(interval),series=`${symbol}:${interval}`;
      const chunks=await result<Chunk[]>(db.transaction('chunks').objectStore('chunks').index('range').getAll(IDBKeyRange.bound([series,Math.floor(start/bucket)*bucket],[series,Math.floor(end/bucket)*bucket])));
      const bars=new Map<number,Candle>(),now=this.clock();
      for(const chunk of [...chunks,...this.pending.values()])if(chunk.series===series&&Array.isArray(chunk.bars))for(const bar of chunk.bars)
        if(bar.time>=start&&bar.time<=end&&bar.time>=now-retention(interval)&&this.valid(bar,interval,now))bars.set(bar.time,bar);
      this.metrics.restoredCandles+=bars.size;
      if(bars.size)this.metrics.diskHits++;
      return [...bars.values()].sort((a,b)=>a.time-b.time);
    }catch(error){this.fail(error instanceof Error&&error.name==='SecurityError'?'permission':'read');return [];}
  }
  write(symbol:string,interval:string,bars:Candle[],observedAt:number) {
    if(this.disabled||!sizes[interval])return;
    if(!this.supported())return;
    const bucket=bucketSize(interval),series=`${symbol}:${interval}`;
    const groups=new Map<number,Candle[]>();
    for(const bar of bars)if(this.valid(bar,interval,observedAt)&&bar.time>=this.clock()-retention(interval)){
      const start=Math.floor(bar.time/bucket)*bucket;
      const group=groups.get(start)??[];group.push(bar);groups.set(start,group);
    }
    for(const [start,incoming] of groups){
      const id=`${series}:${start}`,old=this.pending.get(id),merged=new Map((old?.bars??[]).map(bar=>[bar.time,bar]));
      for(const bar of incoming)merged.set(bar.time,bar);
      this.pending.set(id,{id,series,start,touchedAt:this.clock(),bars:[...merged.values()]});
    }
    if(this.pending.size&&!this.timer)this.timer=setTimeout(()=>{this.timer=undefined;void this.flush();},500);
  }
  async flush():Promise<void> {
    clearTimeout(this.timer);this.timer=undefined;
    if(this.writing){await this.writing;if(this.pending.size)await this.flush();return;}
    const db=await this.open();if(!db||!this.pending.size)return;
    if(this.writing){await this.writing;if(this.pending.size)await this.flush();return;}
    const batch=[...this.pending.values()];this.pending.clear();
    this.writing=(async()=>{
      try{
        const tx=db.transaction(['chunks','usage'],'readwrite'),completed=done(tx),store=tx.objectStore('chunks');
        for(const chunk of batch){
          const request=store.get(chunk.id);
          request.onsuccess=()=>{
            const previous=request.result as Chunk|undefined,interval=chunk.series.split(':').at(-1)!,now=this.clock();
            const merged=new Map((previous?.bars??[]).filter(bar=>this.valid(bar,interval,now)&&bar.time>=now-retention(interval)).map(bar=>[bar.time,bar]));
            for(const bar of chunk.bars)if(this.valid(bar,interval,now)&&bar.time>=now-retention(interval))merged.set(bar.time,bar);
            const bars=[...merged.values()].sort((a,b)=>a.time-b.time);
            store.put({...chunk,bars});tx.objectStore('usage').put({id:chunk.id,count:bars.length,touchedAt:chunk.touchedAt,expiresAt:(bars.at(-1)?.time??0)+retention(chunk.series.split(':').at(-1)!)});
          };
        }
        await completed;
        const usage=await result<Metadata[]>(db.transaction('usage').objectStore('usage').getAll());
        let count=usage.reduce((sum,item)=>sum+item.count,0);
        const remove=usage.sort((a,b)=>a.touchedAt-b.touchedAt).filter(item=>{if(count<=this.maxCandles&&item.expiresAt>this.clock())return false;count-=item.count;return true;});
        if(remove.length){const cleanup=db.transaction(['chunks','usage'],'readwrite'),complete=done(cleanup);for(const item of remove){cleanup.objectStore('chunks').delete(item.id);cleanup.objectStore('usage').delete(item.id);}await complete;}
        this.metrics.storedCandles=count;
      }catch(error){this.fail(error instanceof Error&&error.name==='QuotaExceededError'?'quota':'write');}
    })();
    try{await this.writing;}finally{this.writing=undefined;}
    if(this.pending.size)await this.flush();
  }
  // Borra únicamente esta base de velas: no toca localStorage, preferencias, diario, alertas ni archivos.
  async clear(): Promise<boolean> {
    clearTimeout(this.timer);this.timer=undefined;
    if(this.writing){try{await this.writing;}catch{/* se limpia igualmente */}}
    this.pending.clear();
    const opened=this.db;this.db=undefined;
    if(opened){try{const db=await opened;db?.close();}catch{/* conexión ya cerrada */}}
    let available=true;try{available=typeof indexedDB!=='undefined';}catch{available=false;}
    if(!available){this.fail('unsupported');return false;}
    try{
      await new Promise<void>((resolve,reject)=>{
        const request=indexedDB.deleteDatabase(this.name);
        request.onsuccess=()=>resolve();
        request.onerror=()=>reject(request.error??new Error('No se pudo borrar la caché local'));
        request.onblocked=()=>reject(new Error('La caché local está bloqueada por otra pestaña'));
      });
      this.disabled=false;this.setStatus({available:true,reason:''});this.metrics.storedCandles=0;
      return true;
    }catch(error){this.fail(error instanceof Error&&/bloqueada/.test(error.message)?'open':'write');return false;}
  }
}
