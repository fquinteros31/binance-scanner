import type { Candle } from '../utils/analysis';
import type { PerformanceMetrics } from './performanceMetrics';

export interface CandleStorage {
  read(symbol:string,interval:string,start:number,end:number):Promise<Candle[]>;
  write(symbol:string,interval:string,bars:Candle[],observedAt:number):void;
  flush():Promise<void>;
}
type Chunk = { id:string; series:string; start:number; touchedAt:number; bars:Candle[] };
type Metadata = { id:string; count:number; touchedAt:number; expiresAt:number };
const sizes:Record<string,number>={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'1d':86400000};
const bucketSize=(interval:string)=>interval==='1d'?32*86400000:interval==='1h'?7*86400000:86400000;
const retention=(interval:string)=> (interval==='1d'?1100:interval==='1h'?180:interval==='15m'?90:30)*86400000;
const done=(tx:IDBTransaction)=>new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??new Error('Caché local interrumpida'));tx.onerror=()=>reject(tx.error);});
const result=<T>(request:IDBRequest<T>)=>new Promise<T>((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});

// Only verified closed candles are persisted. Seconds remain in memory for large reports.
export class IndexedCandleStore implements CandleStorage {
  private db?:Promise<IDBDatabase|null>;
  private pending=new Map<string,Chunk>();
  private timer?:ReturnType<typeof setTimeout>;
  private writing?:Promise<void>;
  private disabled=false;
  constructor(private metrics:PerformanceMetrics,private clock=()=>Date.now(),private name='market_candles_v1',private maxCandles=300000) {
    if(typeof window!=='undefined')window.addEventListener('pagehide',()=>{void this.flush();});
  }
  private supported(){try{return typeof indexedDB!=='undefined';}catch{this.fail();return false;}}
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
          db.onversionchange=()=>{db.close();this.disabled=true;};
          const usage=db.transaction('usage').objectStore('usage').getAll();
          usage.onsuccess=()=>{this.metrics.storedCandles=(usage.result as Metadata[]).reduce((sum,item)=>sum+item.count,0);};
          resolve(db);
        };
        request.onerror=()=>{this.fail();resolve(null);};
        request.onblocked=()=>{this.fail();resolve(null);};
      }catch{this.fail();resolve(null);}
    });
    return this.db;
  }
  private fail(){this.metrics.storageErrors++;this.disabled=true;this.pending.clear();}
  private valid(bar:Candle,interval:string,now:number):boolean {
    const size=sizes[interval];
    return !!bar&&Number.isSafeInteger(bar.time)&&bar.time>=0&&bar.time%size===0&&bar.closeTime===bar.time+size-1&&bar.closeTime<now&&
      ['open','high','low','close','volume','quoteVolume','buyQuoteVolume'].every(key=>Number.isFinite(bar[key as keyof Candle]))&&
      bar.low>0&&bar.high>=Math.max(bar.open,bar.close)&&bar.low<=Math.min(bar.open,bar.close)&&bar.volume>=0&&bar.quoteVolume>=0&&bar.buyQuoteVolume>=0;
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
      return [...bars.values()].sort((a,b)=>a.time-b.time);
    }catch{this.fail();return [];}
  }
  write(symbol:string,interval:string,bars:Candle[],observedAt:number) {
    if(this.disabled||!sizes[interval]||typeof indexedDB==='undefined')return;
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
            const previous=request.result as Chunk|undefined,merged=new Map((previous?.bars??[]).map(bar=>[bar.time,bar]));
            for(const bar of chunk.bars)merged.set(bar.time,bar);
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
      }catch{this.fail();}
    })();
    try{await this.writing;}finally{this.writing=undefined;}
    if(this.pending.size)await this.flush();
  }
}
