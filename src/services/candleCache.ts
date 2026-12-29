import type { CandleStorage } from './candleStore';
import type { PerformanceMetrics } from './performanceMetrics';
import type { RequestPriority } from './requestScheduler';
import { parseCandles, type Candle } from '../utils/analysis';
import { SharedRequests } from './sharedRequest';

export const intervalSizes: Record<string, number> = { '1s': 1000, '1m': 60000, '5m': 300000, '15m': 900000, '1h': 3600000, '1d': 86400000 };
export const MAX_EMPTY_PAGES_PER_CYCLE = 4;
export type CandleGap = { start: number; end: number };
export type CandleCoverage = {
  expected: number;
  actual: number;
  complete: boolean;
  gaps: CandleGap[];
  pending: boolean;
  cursor?: number;
};
export type CandleRangeResult = { candles: Candle[]; coverage: CandleCoverage };
export type CandleRangeOptions = { maxEmptyPages?: number };
type Reading = { candle: Candle; fetchedAt: number };
export class CandleCache {
  private series = new Map<string, Map<number, Reading>>();
  private entries = 0;
  private tails = new Map<string,Promise<void>>();
  private flights = new SharedRequests<CandleRangeResult>(()=>{if(this.metrics)this.metrics.sharedRequests++;});
  constructor(private load: (path: string, ttl: number, signal: AbortSignal, priority?:RequestPriority) => Promise<any>, private clock = Date.now, private storage?:CandleStorage, private metrics?:PerformanceMetrics) {}
  get size() { return this.entries; }
  get seriesCount() { return this.series.size; }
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
  clear() { this.series.clear();this.entries=0;this.syncSeries(); }
  private syncSeries(){ if(this.metrics)this.metrics.series=this.series.size; }
  release(symbol:string,interval:string) {
    const key=`${symbol}:${interval}`,bars=this.series.get(key);
    if(bars){this.entries-=bars.size;this.series.delete(key);this.syncSeries();}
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
    this.syncSeries();
  }
  read(symbol: string, interval: string, time: number, ttl: number): Candle | undefined {
    const entry = this.series.get(`${symbol}:${interval}`)?.get(time);
    // A candle observed while open must be fetched once more after its close.
    return entry && (entry.fetchedAt > entry.candle.closeTime || this.clock() <= entry.candle.closeTime && this.clock()-entry.fetchedAt < ttl) ? entry.candle : undefined;
  }
  async rangeWithCoverage(symbol: string, interval: string, start: number, end: number, signal: AbortSignal, onRequest?: () => void, ttl = 300000, priority:RequestPriority='normal', options: CandleRangeOptions = {}): Promise<CandleRangeResult> {
    const requestedMax = options.maxEmptyPages;
    const maxEmptyPages = Number.isFinite(requestedMax) && (requestedMax as number) > 0 ? Math.max(1, Math.floor(requestedMax as number)) : MAX_EMPTY_PAGES_PER_CYCLE;
    return this.flights.run(`${symbol}:${interval}:${start}:${end}:${ttl}:${maxEmptyPages}`, async sharedSignal => {
      const key=`${symbol}:${interval}`, previous=this.tails.get(key);
      let release!:()=>void;
      const tail=new Promise<void>(resolve=>{release=resolve;});this.tails.set(key,tail);
      try {
        const size = intervalSizes[interval];
        if (!size) throw new Error('Intervalo no disponible');
        await previous;
        sharedSignal.throwIfAborted();
        await this.restore(symbol,interval,start,end,sharedSignal);
        const first = Math.ceil(start/size)*size, last = Math.floor(end/size)*size;
        const expected = last >= first ? Math.floor((last - first) / size) + 1 : 0;
        const result = new Map<number,Candle>();
        let emptyPages = 0, pending = false, pendingCursor: number | undefined;
        for (let cursor = first; cursor <= last;) {
          sharedSignal.throwIfAborted();
          const cached = this.read(symbol,interval,cursor,ttl);
          if (cached) { if(this.metrics)this.metrics.candleHits++;result.set(cursor,cached); cursor += size; continue; }
          let stop = cursor;
          while (stop+size <= last && (stop-cursor)/size < 999 && !this.read(symbol,interval,stop+size,ttl)) stop += size;
          onRequest?.();
          const raw = await this.load(`/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&startTime=${cursor}&endTime=${stop}&limit=1000`,0,sharedSignal,priority);
          sharedSignal.throwIfAborted();
          const page = parseCandles(raw, size).filter(k=>k.time>=cursor&&k.time<=stop);
          if (page.length) {
            emptyPages = 0;
            this.seed(symbol,interval,page);
            for(const candle of page)result.set(candle.time,candle);
          } else {
            // Una página vacía no demuestra que el resto del rango tampoco tenga velas:
            // se avanza siempre a stop + size y se limita el trabajo sin datos por ciclo.
            emptyPages++;
          }
          cursor = stop + size;
          if (!page.length && emptyPages >= maxEmptyPages && cursor <= last) {
            pending = true;
            pendingCursor = cursor;
            break;
          }
        }
        const candles = [...result.values()].sort((a,b)=>a.time-b.time);
        const gaps: CandleGap[] = [];
        let coveredIndex = 0;
        for (const candle of candles) {
          const index = Math.round((candle.time - first) / size);
          if (index < 0 || index >= expected) continue;
          if (index > coveredIndex) gaps.push({ start: first + coveredIndex * size, end: first + (index - 1) * size });
          coveredIndex = index + 1;
        }
        if (coveredIndex < expected) gaps.push({ start: first + coveredIndex * size, end: last });
        const coverage: CandleCoverage = {
          expected,
          actual: candles.length,
          complete: expected === 0 || gaps.length === 0,
          gaps,
          pending,
          ...(pending && pendingCursor !== undefined ? { cursor: pendingCursor } : {}),
        };
        return { candles, coverage };
      } finally { release();if(this.tails.get(key)===tail)this.tails.delete(key); }
    },signal);
  }
  async range(symbol: string, interval: string, start: number, end: number, signal: AbortSignal, onRequest?: () => void, ttl = 300000, priority:RequestPriority='normal', options: CandleRangeOptions = {}): Promise<Candle[]> {
    return (await this.rangeWithCoverage(symbol, interval, start, end, signal, onRequest, ttl, priority, options)).candles;
  }
}
