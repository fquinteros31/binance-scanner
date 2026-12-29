import { PerformanceMetrics } from './performanceMetrics';
import { RequestScheduler, type RequestPriority } from './requestScheduler';
import { IndexedCandleStore } from './candleStore';
import { SharedRequests } from './sharedRequest';
import { CandleCache, intervalSizes } from './candleCache';
import { cryptoOnlyModule,knownBStockSymbols } from '../utils/scannerUniverse';
import { closedMinutePace, type Pace } from '../utils/pace';
import { parseCandles, rollingBase, historicalLows, evaluateSignal, type Candle, type LowHistory, type Signal } from '../utils/analysis';
import type { BinanceTicker, ScannerModule } from '../types';
import { isCompleteTicker, parseExchangeInfo, parseObjectArray } from './marketQuote';
import { isExchangeAsset } from '../utils/assets';
import { unusualBaseline, type UnusualBaseline } from '../utils/unusual';
import { scanRiseBases, type RiseBaseScan } from '../utils/riseBases';
import { normalizeHistoryNeeds, type HistoryNeeds } from '../utils/scannerNeeds';
import { MarketError, formatCountdown, isCancellation, isMarketError, isRateLimitError, pauseMessage } from './marketError';

type CacheEntry = { data: unknown; at: number };
export type RateLimitState = {
  blocked: boolean;
  retryAt?: number;
  remainingMs: number;
  status?: number;
};
export type MarketScanResult = {
  symbol: string; module: ScannerModule; bases?: Record<string, number | undefined>;
  samples?: { intraday: Array<[number, number]>; hourly?: Array<[number, number]> };
  lowBars?: { fast: Candle[]; hourly?: Candle[]; daily?: Candle[] };
  minutePace?: Pace; recentCandles?: Candle[]; technical?: Signal; history?: LowHistory;
  unusual?: UnusualBaseline; riseBaseScan?: RiseBaseScan; updatedAt?: number; error?: string;
};
// Browser-only public Binance client. No proxy, server routes or credentials.
export class MarketService {
  readonly metrics = new PerformanceMetrics(()=>this.clock());
  readonly storage = new IndexedCandleStore(this.metrics,()=>this.clock());
  private scheduler = new RequestScheduler(this.metrics);
  private cache = new Map<string, CacheEntry>();
  private pending = new SharedRequests<unknown>(()=>this.metrics.sharedRequests++);
  private symbolSnapshot?: { info: unknown; symbols: Set<string> };
  readonly candleCache = new CandleCache((path,ttl,signal,priority)=>this.cached(path,ttl,signal,priority),()=>this.clock(),this.storage,this.metrics);
  private histories = new Map<string, { candles: Candle[]; minute: number }>();
  private blockedUntil = 0;
  private blockedStatus?: number;
  constructor(private fetcher: typeof fetch = globalThis.fetch.bind(globalThis), private clock = () => Date.now()) {}

  now() { return this.clock(); }

  /** Estado de la pausa local por límite de REST (418/429). */
  rateLimit(now = this.clock()): RateLimitState {
    if (this.blockedUntil > now) {
      return { blocked: true, retryAt: this.blockedUntil, remainingMs: this.blockedUntil - now, status: this.blockedStatus };
    }
    return { blocked: false, remainingMs: 0 };
  }

  private pauseError(limit: RateLimitState, now = this.clock()): MarketError {
    const retryAt = limit.retryAt ?? now + 60_000;
    return new MarketError(pauseMessage(retryAt, now), 'rate-limit', { retryAt, status: limit.status });
  }

  private retryAfterMs(response: Response, now: number): number {
    // Mínimo conservador de 60 s; un Retry-After mayor se respeta (segundos o fecha HTTP).
    const raw = response.headers.get('Retry-After');
    let seconds = 60;
    if (raw !== null && raw.trim() !== '') {
      const numeric = Number(raw);
      if (Number.isFinite(numeric)) seconds = Math.max(60, numeric);
      else {
        const date = Date.parse(raw);
        if (Number.isFinite(date)) seconds = Math.max(60, (date - now) / 1000);
      }
    }
    return seconds * 1000;
  }

  private async request(path: string, signal: AbortSignal, priority: RequestPriority): Promise<unknown> {
    signal?.throwIfAborted();
    // Comprobar la pausa antes de pedir plaza: las llamadas bloqueadas no consumen cupo ni cuentan como fallo.
    const beforeQueue = this.rateLimit();
    if (beforeQueue.blocked) throw this.pauseError(beforeQueue);
    const queuedAt = this.metrics.now();
    const release = await this.scheduler.acquire(path, priority, signal);
    this.metrics.queueWait(this.metrics.since(queuedAt));
    let started = 0, bytes = 0, physical = false, family = 'other';
    try {
      signal?.throwIfAborted();
      // Otra petición pudo fijar la pausa mientras esta esperaba plaza.
      const beforeFetch = this.rateLimit();
      if (beforeFetch.blocked) throw this.pauseError(beforeFetch);
      physical = true;
      started = this.metrics.now();
      family = this.metrics.request(path);
      const response = await this.fetcher(`https://data-api.binance.vision/api/v3${path}`, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : AbortSignal.timeout(12_000) });
      if (response.status === 429 || response.status === 418) {
        const now = this.clock();
        const retryAt = now + this.retryAfterMs(response, now);
        this.blockedUntil = Math.max(this.blockedUntil, retryAt);
        this.blockedStatus = response.status;
        throw new MarketError(`Binance respondió HTTP ${response.status} · solicita una pausa · reintento en ${formatCountdown(this.blockedUntil - now)}`, 'rate-limit', { status: response.status, retryAt: this.blockedUntil });
      }
      if (!response.ok) {
        const kind = response.status >= 500 || response.status === 408 ? 'recoverable' : 'http';
        throw new MarketError(`Binance respondió HTTP ${response.status}`, kind, { status: response.status });
      }
      const body = await response.text();
      bytes = new TextEncoder().encode(body).byteLength;
      try {
        return JSON.parse(body);
      } catch (cause) {
        throw new MarketError('Binance devolvió una respuesta no válida', 'incoherent', { cause });
      }
    } catch (error) {
      let normalized: unknown = error;
      if (signal?.aborted) normalized = signal.reason ?? error;
      else if (!(error instanceof MarketError) && !isCancellation(error)) {
        const name = error && typeof error === 'object' ? (error as { name?: unknown }).name : '';
        if (error instanceof TypeError) normalized = new MarketError('No se pudo conectar con Binance', 'recoverable', { cause: error });
        else if (name === 'TimeoutError') normalized = new MarketError('Binance no respondió a tiempo', 'recoverable', { cause: error });
        else normalized = new MarketError('No se pudo consultar Binance', 'recoverable', { cause: error });
      }
      if (physical && (signal?.aborted || isCancellation(normalized))) this.metrics.abort();
      else if (physical) this.metrics.failure(!isMarketError(normalized) ? 'other' : normalized.kind === 'rate-limit' ? 'rate-limit' : normalized.kind);
      throw normalized;
    } finally {
      if (physical) this.metrics.response(bytes, this.metrics.since(started), family);
      release();
    }
  }

  private async cachedResult(path: string, ttl: number, signal: AbortSignal | undefined, priority: RequestPriority, force: boolean): Promise<{ data: unknown; at: number; stale: boolean }> {
    signal?.throwIfAborted();
    const entry = this.cache.get(path);
    if (!force && entry && this.clock() - entry.at < ttl) { this.metrics.cacheHits++; return { data: entry.data, at: entry.at, stale: false }; }
    const limit = this.rateLimit();
    if (limit.blocked) {
      // Durante una pausa se devuelve la última lectura válida con su fecha original, sin intentar red.
      if (entry) { this.metrics.cacheHits++; return { data: entry.data, at: entry.at, stale: true }; }
      throw this.pauseError(limit);
    }
    this.scheduler.promote(path, priority);
    const result = await this.pending.run(path, async sharedSignal => {
      const data = await this.request(path, sharedSignal, priority);
      const at = this.clock();
      this.cache.delete(path);
      // TTL cero significa “solo esta petición”: el JSON crudo no se reutiliza y no se retiene en memoria.
      if (ttl > 0) {
        this.cache.set(path, { data, at });
        if (this.cache.size > 2500) this.cache.delete(this.cache.keys().next().value!);
      }
      return { data, at, stale: false as const };
    }, signal);
    return result as { data: unknown; at: number; stale: boolean };
  }

  async cached(path: string, ttl: number, signal?: AbortSignal, priority:RequestPriority = path.startsWith('/ticker/')||path==='/exchangeInfo'?'live':'normal', force=false): Promise<unknown> {
    return (await this.cachedResult(path, ttl, signal, priority, force)).data;
  }

  /** Fecha de la lectura en caché para no presentar datos conservados como recién recibidos. */
  cachedAt(path: string): number | undefined {
    return this.cache.get(path)?.at;
  }

  async symbols(signal?: AbortSignal, force=false): Promise<Set<string>> {
    const info = await this.cached('/exchangeInfo', 15 * 60_000, signal, 'live', force);
    const entries = parseExchangeInfo(info);
    if (!entries) throw new MarketError('No se pudo verificar Binance Spot', 'incoherent');
    const snapshot = this.symbolSnapshot;
    if (snapshot && snapshot.info === info) return snapshot.symbols;
    const symbols = new Set<string>(entries
      .filter(s => s.status === 'TRADING' && s.isSpotTradingAllowed === true && s.quoteAsset === 'USDT' && !isExchangeAsset(s.baseAsset ?? s.symbol.slice(0, -4)))
      .map(s => s.symbol));
    this.symbolSnapshot = { info, symbols };
    return symbols;
  }

  async tickers(signal?: AbortSignal, force=false): Promise<Array<BinanceTicker & { isSpot: true }>> {
    const symbols = await this.symbols(signal, force);
    const raw = await this.cached('/ticker/24hr', 10_000, signal, 'live', force);
    const rows = parseObjectArray(raw);
    if (!rows) throw new MarketError('Respuesta de mercado inválida', 'incoherent');
    const now = this.clock();
    const accepted: Array<BinanceTicker & { isSpot: true }> = [];
    for (const row of rows) {
      if (!isCompleteTicker(row, now) || !symbols.has(row.symbol)) continue;
      accepted.push({ ...row, isSpot: true });
    }
    return accepted;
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

  private rememberHistory(key: string, candles: Candle[], minute: number) {
    this.histories.delete(key);
    this.histories.set(key, { candles, minute });
    while (this.histories.size > 1200) this.histories.delete(this.histories.keys().next().value!);
  }

  async candles(symbol: string, interval: string, limit: number, signal?: AbortSignal): Promise<Candle[]> {
    signal?.throwIfAborted();
    const key = `${symbol}:${interval}:${limit}`, minute = Math.floor(this.clock() / 60_000);
    const previous = this.histories.get(key);
    if (previous?.minute === minute) { this.rememberHistory(key, previous.candles, minute); return previous.candles; }
    const size = intervalSizes[interval];
    if(size)await this.candleCache.restore(symbol,interval,Math.floor(this.clock()/size)*size-(limit-1)*size,this.clock(),signal);
    signal?.throwIfAborted();
    const boundary = size ? Math.floor(this.clock()/size)*size : 0;
    const shared = size ? Array.from({length:limit},(_,i)=>this.candleCache.read(symbol,interval,boundary-(limit-1-i)*size,this.clock()%60000+1)) : [];
    if(shared.length && shared.every((bar):bar is Candle=>!!bar)) {
      this.rememberHistory(key, shared, minute); return shared;
    }
    const tail = previous?.candles.at(-2);
    const incremental = !!(size && tail && Math.ceil((this.clock()-tail.time)/size)<limit);
    const count = incremental ? Math.min(limit,Math.ceil((this.clock()-tail!.time)/size)+1) : limit;
    const path = `/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${count}${incremental ? `&startTime=${tail!.time}` : ''}`;
    const reuseRange = incremental || shared.some(Boolean);
    const incoming = reuseRange
      ? await this.candleCache.range(symbol,interval,incremental?tail!.time:boundary-(limit-1)*size,this.clock(),signal??new AbortController().signal,undefined,this.clock()%60000+1)
      : parseCandles(await this.cached(path, 0, signal), intervalSizes[interval]);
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
    this.rememberHistory(key, candles, minute);
    return candles;
  }

  async candlesRange(symbol:string,interval:string,start:number,end:number,signal?:AbortSignal,force=false):Promise<Candle[]> {
    const size=interval==='1m'?60000:300000,limit=Math.min(1000,Math.ceil((end-start)/size)+2);
    const path=`/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&startTime=${Math.floor(start)}&endTime=${Math.floor(end)}&limit=${limit}`;
    return parseCandles(await this.cached(path,60_000,signal,undefined,force), intervalSizes[interval]);
  }

  async scan(symbols: string[], module: ScannerModule, signal?: AbortSignal, historyNeeds: HistoryNeeds | boolean = false, tickerIndex?: ReadonlyMap<string, BinanceTicker>): Promise<MarketScanResult[]> {
    const needs = normalizeHistoryNeeds(historyNeeds, module);
    const allowed = await this.symbols(signal);
    const stocks=cryptoOnlyModule(module)?knownBStockSymbols():new Set<string>();
    const requested = [...new Set(symbols)].filter(s => allowed.has(s)&&!stocks.has(s)).slice(0, 8);
    // Un índice verificado de cotizaciones evita descargar todos los tickers en cada lote.
    const bySymbol: ReadonlyMap<string, BinanceTicker> = tickerIndex ?? new Map((await this.tickers(signal)).map(t => [t.symbol, t]));
    const results: MarketScanResult[] = [];
    // Two workers prevent a large scan from filling the upstream request queue.
    let cursor = 0;
    const workers = Array.from({ length: 2 }, async () => {
      while (cursor < requested.length) {
        signal?.throwIfAborted();
        const symbol = requested[cursor++];
        try {
          const ticker = bySymbol.get(symbol);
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
          if (needs.daily) lowBars.daily = await this.candles(symbol, '1d', 370, signal);
          if (module === 'bottoms' && lowBars.daily) history = historicalLows(lowBars.daily, +ticker.lastPrice, this.clock());
          if (needs.hourly) {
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
          // Cancelaciones y pausas detienen el ciclo completo; el hook programa una sola reanudación.
          if (signal?.aborted || isCancellation(error) || isRateLimitError(error)) throw error;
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
