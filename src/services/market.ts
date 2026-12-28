import { PerformanceMetrics } from './performanceMetrics';
import { RequestScheduler, type RequestPriority } from './requestScheduler';
import { IndexedCandleStore } from './candleStore';
import { SharedRequests } from './sharedRequest';
import { CandleCache, intervalSizes } from './candleCache';
import { cryptoOnlyModule,knownBStockSymbols } from '../utils/scannerUniverse';
import { closedMinutePace } from '../utils/pace';
import { parseCandles, rollingBase, historicalLows, evaluateSignal, type Candle } from '../utils/analysis';
import type { BinanceTicker, ScannerModule } from '../types';
import { isCompleteTicker } from './marketQuote';
import { isExchangeAsset } from '../utils/assets';
import { unusualBaseline } from '../utils/unusual';
import { scanRiseBases } from '../utils/riseBases';

type CacheEntry = { data: any; at: number };
// Browser-only public Binance client. No proxy, server routes or credentials.
export class MarketService {
  readonly metrics = new PerformanceMetrics(()=>this.clock());
  readonly storage = new IndexedCandleStore(this.metrics,()=>this.clock());
  private scheduler = new RequestScheduler(this.metrics);
  private cache = new Map<string, CacheEntry>();
  private pending = new SharedRequests<any>(()=>this.metrics.sharedRequests++);
  private symbolSnapshot?: { info: any; symbols: Set<string> };
  readonly candleCache = new CandleCache((path,ttl,signal,priority)=>this.cached(path,ttl,signal,priority),()=>this.clock(),this.storage,this.metrics);
  private histories = new Map<string, { candles: Candle[]; minute: number }>();
  private blockedUntil = 0;
  constructor(private fetcher: typeof fetch = globalThis.fetch.bind(globalThis), private clock = () => Date.now()) {}

  private async request(path: string, signal: AbortSignal, priority: RequestPriority): Promise<any> {
    signal?.throwIfAborted();
    const release = await this.scheduler.acquire(path,priority,signal);
    const started=this.clock();
    let bytes=0;
    try {
      signal?.throwIfAborted();
      if (this.clock() < this.blockedUntil) throw new Error('Binance solicita una pausa; se reintentará después');
      this.metrics.request();
      const response = await this.fetcher(`https://data-api.binance.vision/api/v3${path}`, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000) });
      if (response.status === 429 || response.status === 418) {
        const seconds = Number(response.headers.get('Retry-After'));
        this.blockedUntil = this.clock() + Math.max(60, Number.isFinite(seconds) ? seconds : 60) * 1000;
      }
      if (!response.ok) throw new Error(`Binance respondió HTTP ${response.status}`);
      const body=await response.text();
      bytes=new TextEncoder().encode(body).byteLength;
      return JSON.parse(body);
    } catch(error) { this.metrics.failures++;throw error; }
    finally { this.metrics.response(bytes,Math.max(0,this.clock()-started));release(); }
  }

  async cached(path: string, ttl: number, signal?: AbortSignal, priority:RequestPriority = path.startsWith('/ticker/')||path==='/exchangeInfo'?'live':'normal', force=false): Promise<any> {
    signal?.throwIfAborted();
    const entry = this.cache.get(path);
    if (!force && entry && this.clock() - entry.at < ttl) {this.metrics.cacheHits++;return entry.data;}
    this.scheduler.promote(path,priority);
    return this.pending.run(path, async sharedSignal => {
      const data = await this.request(path, sharedSignal, priority);
      this.cache.delete(path);
      this.cache.set(path, { data, at: this.clock() });
      if (this.cache.size > 2500) this.cache.delete(this.cache.keys().next().value!);
      return data;
    }, signal);
  }

  async symbols(signal?: AbortSignal, force=false): Promise<Set<string>> {
    const info = await this.cached('/exchangeInfo', 15 * 60_000, signal, 'live', force);
    if (!Array.isArray(info.symbols)) throw new Error('No se pudo verificar Binance Spot');
    if (this.symbolSnapshot?.info === info) return this.symbolSnapshot.symbols;
    const symbols = new Set<string>(info.symbols.filter((s: any) => s.status === 'TRADING' && s.isSpotTradingAllowed === true && s.quoteAsset === 'USDT' && !isExchangeAsset(s.baseAsset ?? s.symbol.slice(0, -4))).map((s: any) => s.symbol));
    this.symbolSnapshot = { info, symbols };
    return symbols;
  }

  async tickers(signal?: AbortSignal, force=false) {
    const symbols = await this.symbols(signal, force);
    const raw = await this.cached('/ticker/24hr', 10_000, signal, 'live', force);
    if (!Array.isArray(raw)) throw new Error('Respuesta de mercado inválida');
    const now = this.clock();
    return raw.filter(t => symbols.has(t?.symbol) && isCompleteTicker(t, now)).map(t => ({ ...t, isSpot: true }));
  }

  releaseHistoryData(symbol?:string,interval?:string){
    if(symbol&&interval){
      this.candleCache.release(symbol,interval);
      for(const key of this.histories.keys())if(key.startsWith(`${symbol}:${interval}:`))this.histories.delete(key);
      for(const key of this.cache.keys())if(key.startsWith(`/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&`))this.cache.delete(key);
    }else{
      this.histories.clear();this.candleCache.clear();
      for(const key of this.cache.keys())if(key.startsWith('/klines?'))this.cache.delete(key);
    }
  }

  async candles(symbol: string, interval: string, limit: number, signal?: AbortSignal): Promise<Candle[]> {
    signal?.throwIfAborted();
    const key = `${symbol}:${interval}:${limit}`, minute = Math.floor(this.clock() / 60_000);
    const previous = this.histories.get(key);
    if (previous?.minute === minute) return previous.candles;
    const size = intervalSizes[interval];
    if(size)await this.candleCache.restore(symbol,interval,Math.floor(this.clock()/size)*size-(limit-1)*size,this.clock(),signal);
    signal?.throwIfAborted();
    const boundary = size ? Math.floor(this.clock()/size)*size : 0;
    const shared = size ? Array.from({length:limit},(_,i)=>this.candleCache.read(symbol,interval,boundary-(limit-1-i)*size,this.clock()%60000+1)) : [];
    if(shared.length && shared.every((bar):bar is Candle=>!!bar)) {
      this.histories.set(key,{candles:shared,minute});return shared;
    }
    const tail = previous?.candles.at(-2);
    const incremental = !!(size && tail && Math.ceil((this.clock()-tail.time)/size)<limit);
    const count = incremental ? Math.min(limit,Math.ceil((this.clock()-tail!.time)/size)+1) : limit;
    const path = `/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${count}${incremental ? `&startTime=${tail!.time}` : ''}`;
    const reuseRange = incremental || shared.some(Boolean);
    const incoming = reuseRange
      ? await this.candleCache.range(symbol,interval,incremental?tail!.time:boundary-(limit-1)*size,this.clock(),signal??new AbortController().signal,undefined,this.clock()%60000+1)
      : parseCandles(await this.cached(path, 0, signal));
    if (!incoming.length) throw new Error('Sin velas nuevas; se conserva la última lectura');
    const merged = new Map((incremental ? previous!.candles : []).map(k => [k.time,k]));
    for (const k of incoming) {
      const old = merged.get(k.time);
      // Preserve unchanged candle identities for closed-indicator memoization.
      merged.set(k.time,old && Object.keys(k).every(field=>old[field as keyof Candle]===k[field as keyof Candle]) ? old : k);
    }
    if(!reuseRange)this.candleCache.seed(symbol, interval, incoming);
    const candles = [...merged.values()].sort((a,b)=>a.time-b.time).slice(-limit);
    if(size && candles.some((k,i)=>i>0&&k.time-candles[i-1].time!==size)) {
      this.histories.delete(key); // Next attempt requests full history to repair the gap.
      throw new Error('Historial discontinuo; pendiente de renovación');
    }
    this.histories.delete(key);
    this.histories.set(key,{candles,minute});
    if(this.histories.size>1200)this.histories.delete(this.histories.keys().next().value!);
    return candles;
  }

  async candlesRange(symbol:string,interval:string,start:number,end:number,signal?:AbortSignal):Promise<Candle[]> {
    const size=interval==='1m'?60000:300000,limit=Math.min(1000,Math.ceil((end-start)/size)+2);
    const path=`/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&startTime=${Math.floor(start)}&endTime=${Math.floor(end)}&limit=${limit}`;
    return parseCandles(await this.cached(path,60_000,signal));
  }

  async scan(symbols: string[], module: ScannerModule, signal?: AbortSignal, includeLong = false, tickerIndex?: ReadonlyMap<string, BinanceTicker>) {
    const allowed = await this.symbols(signal);
    const stocks=cryptoOnlyModule(module)?knownBStockSymbols():new Set<string>();
    const requested = [...new Set(symbols)].filter(s => allowed.has(s)&&!stocks.has(s)).slice(0, 8);
    // Un índice verificado de cotizaciones evita descargar todos los tickers en cada lote.
    const bySymbol: ReadonlyMap<string, BinanceTicker> = tickerIndex ?? new Map((await this.tickers(signal)).map(t => [t.symbol, t as BinanceTicker]));
    const results = [];
    // Two workers prevent a large scan from filling the upstream request queue.
    let cursor = 0;
    const workers = Array.from({ length: 2 }, async () => {
      while (cursor < requested.length) {
        signal?.throwIfAborted();
        const symbol = requested[cursor++];
        try {
          const ticker: any = bySymbol.get(symbol);
          if (!ticker) continue;
          const minuteObservedAt = this.clock();
          const minutes = await this.candles(symbol, '1m', 22, signal);
          const minutePace = closedMinutePace(minutes, this.clock());
          const intraday = await this.candles(symbol, '5m', 320, signal);
          signal?.throwIfAborted();
          const now = this.clock();
          const technical = evaluateSignal(intraday.slice(-160), now, module);
          const unusual = unusualBaseline(intraday, now);
          const bases: Record<string, number | undefined> = {};
          for (const [key, minutes] of Object.entries({ '5m': 5, '15m': 15, '30m': 30, '1h': 60, '2h': 120, '4h': 240, '8h': 480, '12h': 720 })) bases[`basePrice${key}`] = rollingBase(intraday, now, minutes, 300_000);
          let history;
          const lowBars: { fast: Candle[]; hourly?: Candle[]; daily?: Candle[] } = { fast: intraday };
          const samples: { intraday: Array<[number, number]>; hourly?: Array<[number, number]> } = { intraday: intraday.map(k => [k.closeTime, k.close]) };
          if (module === 'bottoms' || includeLong) lowBars.daily = await this.candles(symbol, '1d', 370, signal);
          if (module === 'bottoms') history = historicalLows(lowBars.daily!, +ticker.lastPrice, this.clock());
          if (module !== 'bottoms' || includeLong) {
            const hourly = await this.candles(symbol, '1h', 340, signal);
            lowBars.hourly = hourly;
            samples.hourly = hourly.map(k => [k.closeTime, k.close]);
            bases.basePrice4d = rollingBase(hourly, now, 4 * 1440, 3_600_000);
            bases.basePrice7d = rollingBase(hourly, now, 7 * 1440, 3_600_000);
            bases.basePrice14d = rollingBase(hourly, now, 14 * 1440, 3_600_000);
          }
          const riseBaseScan = module === 'pumps' ? scanRiseBases(minutes, intraday, minuteObservedAt) : undefined;
          results.push({ symbol, bases, samples, lowBars, minutePace, recentCandles: intraday.slice(-5), technical, history, unusual, riseBaseScan, updatedAt: this.clock(), module });
        } catch (error) {
          if (signal?.aborted) throw error;
          results.push({ symbol, module, error: error instanceof Error ? error.message : 'Análisis no disponible' });
        }
      }
    });
    await Promise.all(workers);
    return results;
  }
}

// Scanner and detail share the same cache and rate-limit budget in this tab.
export const marketClient = new MarketService();
