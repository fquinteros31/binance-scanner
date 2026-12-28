import type { CandleStorage } from './candleStore';
import type { PerformanceMetrics } from './performanceMetrics';
import type { RequestPriority } from './requestScheduler';
import { parseCandles, type Candle } from '../utils/analysis';
import { SharedRequests } from './sharedRequest';

export const intervalSizes: Record<string, number> = { '1s': 1000, '1m': 60000, '5m': 300000, '15m': 900000, '1h': 3600000, '1d': 86400000 };
type Reading = { candle: Candle; fetchedAt: number };
export class CandleCache {
  private series = new Map<string, Map<number, Reading>>();
  private entries = 0;
  private tails = new Map<string,Promise<void>>();
  private flights = new SharedRequests<Candle[]>(()=>{if(this.metrics)this.metrics.sharedRequests++;});
  constructor(private load: (path: string, ttl: number, signal: AbortSignal, priority?:RequestPriority) => Promise<any>, private clock = Date.now, private storage?:CandleStorage, private metrics?:PerformanceMetrics) {}
  get size() { return this.entries; }
  async restore(symbol:string,interval:string,start:number,end:number,signal?:AbortSignal) {
    if(!this.storage)return;
    signal?.throwIfAborted();
    const size=intervalSizes[interval];if(!size||interval==='1s')return;
    let first=Infinity,last=-Infinity;
    for(let time=Math.ceil(start/size)*size;time<=end&&time+size<=this.clock();time+=size)if(!this.read(symbol,interval,time,0)){first=Math.min(first,time);last=time;}
    if(!Number.isFinite(first))return;
    const stored=await this.storage.read(symbol,interval,first,last);
    signal?.throwIfAborted();
    this.seed(symbol,interval,stored.filter(bar=>!this.read(symbol,interval,bar.time,0)),false);
  }
  clear() { this.series.clear();this.entries=0; }
  release(symbol:string,interval:string) {
    const key=`${symbol}:${interval}`,bars=this.series.get(key);
    if(bars){this.entries-=bars.size;this.series.delete(key);}
  }
  seed(symbol: string, interval: string, candles: Candle[], persist=true) {
    if(!candles.length)return;
    if(persist)this.storage?.write(symbol,interval,candles,this.clock());
    const key = `${symbol}:${interval}`, bars = this.series.get(key) ?? new Map<number, Reading>();
    const oldSize=bars.size;
    for (const candle of candles) {
      const prior = bars.get(candle.time);
      bars.set(candle.time, { candle: prior && Object.keys(candle).every(field => candle[field as keyof Candle] === prior.candle[field as keyof Candle]) ? prior.candle : candle, fetchedAt: this.clock() });
    }
    // Bound memory without evicting every stock when the catalogue is large.
    if (bars.size > 100000) for (const time of [...bars.keys()].sort((a,b)=>a-b).slice(0,bars.size-100000)) bars.delete(time);
    this.series.delete(key); this.series.set(key, bars);
    this.entries+=bars.size-oldSize;
    while(this.series.size>400||this.entries>500000){const oldest=this.series.keys().next().value!;this.entries-=this.series.get(oldest)!.size;this.series.delete(oldest);}
  }
  read(symbol: string, interval: string, time: number, ttl: number): Candle | undefined {
    const entry = this.series.get(`${symbol}:${interval}`)?.get(time);
    // A candle observed while open must be fetched once more after its close.
    return entry && (entry.fetchedAt > entry.candle.closeTime || this.clock() <= entry.candle.closeTime && this.clock()-entry.fetchedAt < ttl) ? entry.candle : undefined;
  }
  range(symbol: string, interval: string, start: number, end: number, signal: AbortSignal, onRequest?: () => void, ttl = 300000, priority:RequestPriority='normal'): Promise<Candle[]> {
    return this.flights.run(`${symbol}:${interval}:${start}:${end}:${ttl}`, async sharedSignal => {
      const key=`${symbol}:${interval}`, previous=this.tails.get(key);
      let release!:()=>void;
      const tail=new Promise<void>(resolve=>{release=resolve;});this.tails.set(key,tail);
      try {
        await previous;
        sharedSignal.throwIfAborted();
        await this.restore(symbol,interval,start,end,sharedSignal);
        const size = intervalSizes[interval];
        if (!size) throw new Error('Intervalo no disponible');
        const first = Math.ceil(start/size)*size, last = Math.floor(end/size)*size;
        const result = new Map<number,Candle>();
        for (let cursor = first; cursor <= last;) {
          sharedSignal.throwIfAborted();
          const cached = this.read(symbol,interval,cursor,ttl);
          if (cached) { if(this.metrics)this.metrics.candleHits++;result.set(cursor,cached); cursor += size; continue; }
          let stop = cursor;
          while (stop+size <= last && (stop-cursor)/size < 999 && !this.read(symbol,interval,stop+size,ttl)) stop += size;
          onRequest?.();
          const raw = await this.load(`/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&startTime=${cursor}&endTime=${stop}&limit=1000`,0,sharedSignal,priority);
          const page = parseCandles(raw).filter(k=>k.time>=cursor&&k.time<=stop);
          if(!page.length){
            for(let time=stop+size;time<=last;time+=size){const known=this.read(symbol,interval,time,ttl);if(known)result.set(time,known);}
            break;
          }
          this.seed(symbol,interval,page);
          for(const candle of page)result.set(candle.time,candle);
          cursor = stop+size;
        }
        return [...result.values()].sort((a,b)=>a.time-b.time);
      } finally { release();if(this.tails.get(key)===tail)this.tails.delete(key); }
    },signal);
  }
}
