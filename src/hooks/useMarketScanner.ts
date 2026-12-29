import { marketFeed } from '../services/marketFeed';
import { fetchCatalog } from '../bstocks/catalog';
import { cryptoOnlyModule,knownBStockSymbols } from '../utils/scannerUniverse';
import { priceRanges } from '../utils/priceRange';
import { bottomTimeframes } from '../types';
import { earlySetup } from '../utils/earlySetup';
import { readRiseBases, type RiseBaseScan } from '../utils/riseBases';
import { rapidDropHistory } from '../utils/rapidDrop';
import { sustainedRecovery } from '../utils/sustainedRecovery';
import { rollingLows, type LowBars } from '../utils/rollingLows';
import { appendLow, recentLow } from '../utils/recentLow';
import type { Candle } from '../utils/analysis';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ScannerModule } from '../types';
import { calculateAbnormalThresholds, processBinanceTicker } from '../utils/binance';
import { percentChange, sampledBase, type LowHistory, type Signal } from '../utils/analysis';
import { marketClient } from '../services/market';
import { parseObjectArray } from '../services/marketQuote';
import { readUnusual, type UnusualBaseline } from '../utils/unusual';
import { appendMomentum, measureMomentum, type Momentum } from '../utils/momentum';
import { appendPrice, measurePace, type PriceSample, type Pace } from '../utils/pace';
import { FRESHNESS_MS, isQuoteFresh } from '../utils/freshness';
import { isCancellation, isRateLimitError, resumeDelay } from '../services/marketError';
import { useMarketQuotes } from './useMarketQuotes';
import { needsMatch, normalizeHistoryNeeds, type HistoryNeeds } from '../utils/scannerNeeds';
import { ScannerRowCache } from '../utils/scannerRow';
import type { RangePeriod } from '../utils/priceRange';

type Analysis = { minutePace?: Pace; lowBars?: LowBars; recentCandles?: Candle[]; symbol: string; bases?: Record<string, number>; samples?: { intraday: Array<[number, number]>; hourly?: Array<[number, number]> }; technical?: Signal; history?: LowHistory; unusual?: UnusualBaseline; riseBaseScan?: RiseBaseScan; updatedAt?: number; module: ScannerModule; error?: string };
const noPins: string[] = [];
export function useMarketScanner(module: ScannerModule, minVolume: number, search: string, pinned: string[] = noPins, historyNeeds: HistoryNeeds | boolean = false, scanEnabled = true, dataEnabled = true, rangePeriod: RangePeriod = '4h') {
  const needs = normalizeHistoryNeeds(historyNeeds, module);
  const [stockSymbols,setStockSymbols]=useState(()=>knownBStockSymbols());
  const [catalogReady,setCatalogReady]=useState(false);
  useEffect(()=>{const c=new AbortController();fetchCatalog(c.signal).then(catalog=>{if(!c.signal.aborted)setStockSymbols(old=>new Set([...old,...catalog.assets.map(a=>a.symbol)]));}).catch(()=>{}).finally(()=>{if(!c.signal.aborted)setCatalogReady(true);});return()=>c.abort();},[]);
  // Cotizaciones verificadas desde el almacén compartido (reemplaza el sondeo y el socket propios).
  const quotes = useMarketQuotes(dataEnabled);
  const tickers = quotes.tickers;
  const [analyses, setAnalyses] = useState<Map<string, Analysis>>(new Map());
  const [books,setBooks]=useState(new Map<string,{spread:number;at:number}>());
  useEffect(()=>{
    if(!scanEnabled||!dataEnabled)return;
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
    const run=async()=>{
      let delay=10_000,cancelled=false;
      try{
        const raw=parseObjectArray(await marketClient.cached('/ticker/bookTicker',10000,controller.signal)),at=Date.now();
        if(raw&&!controller.signal.aborted)setBooks(new Map(raw.flatMap(b=>{const symbol=typeof b.symbol==='string'?b.symbol:'',bid=Number(b.bidPrice),ask=Number(b.askPrice);return symbol&&Number.isFinite(bid)&&Number.isFinite(ask)&&bid>0&&ask>=bid?[[symbol,{spread:(ask/bid-1)*100,at}] as const]:[];})));
      }catch(error){
        if(controller.signal.aborted||isCancellation(error)){cancelled=true;return;}
        if(isRateLimitError(error))delay=resumeDelay(error,Date.now(),10_000);
      }finally{if(!cancelled&&!controller.signal.aborted)timer=setTimeout(run,delay);}
    };
    void run();return()=>{controller.abort();clearTimeout(timer);};
  },[scanEnabled,dataEnabled]);
  const error = quotes.error;
  const loading = quotes.loading;
  const lastUpdate = quotes.updatedAt || null;
  const [refreshId, setRefreshId] = useState(0);
  const [progress, setProgress] = useState({ done: 0, total: 0, failed: 0 });
  const [now, setNow] = useState(Date.now());
  const momentumSamples = useRef(new Map<string, PriceSample[]>());
  const [momentums, setMomentums] = useState(new Map<string, Momentum>());
  const lowSamples = useRef(new Map<string, PriceSample[]>());
  const samples = useRef(new Map<string, PriceSample[]>());
  const [paces, setPaces] = useState(new Map<string, Pace>());
  const tickersRef = useRef(tickers), analysesRef = useRef(analyses);
  tickersRef.current = tickers; analysesRef.current = analyses;
  const pauseActive = marketClient.rateLimit(Date.now()).blocked;
  useEffect(() => {
    if(!dataEnabled && !pauseActive)return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [dataEnabled, pauseActive]);
  useEffect(() => {
    if(!dataEnabled)return;
    const lowObserved = new Map<string, PriceSample[]>();
    const momentumObserved = new Map<string, PriceSample[]>(), readings = new Map<string, Momentum>();
    const observed = new Map<string, PriceSample[]>(), next = new Map<string, Pace>();
    for (const [symbol, ticker] of tickers) {
      if(scanEnabled&&cryptoOnlyModule(module)&&stockSymbols.has(symbol))continue;
      lowObserved.set(symbol, appendLow(lowSamples.current.get(symbol) ?? [], ticker.closeTime, +ticker.lastPrice, Date.now()));
      const trend = appendMomentum(momentumSamples.current.get(symbol) ?? [], ticker.closeTime, +ticker.lastPrice, Date.now());
      momentumObserved.set(symbol, trend); readings.set(symbol, measureMomentum(trend, Date.now()));
      const series = appendPrice(samples.current.get(symbol) ?? [], ticker.closeTime, +ticker.lastPrice, Date.now());
      observed.set(symbol, series); next.set(symbol, measurePace(series, Date.now()));
    }
    lowSamples.current = lowObserved;
    momentumSamples.current = momentumObserved; setMomentums(readings);
    samples.current = observed; setPaces(next);
  }, [tickers, now, dataEnabled,scanEnabled,module,stockSymbols]);

  // A single module owns the complete scan. Switching cancels network, queue and timer.
  useEffect(() => {
    if (!scanEnabled || (cryptoOnlyModule(module)&&!catalogReady)) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setProgress({ done: 0, total: 0, failed: 0 });
    const schedule = (delay: number) => {
      if (controller.signal.aborted) return;
      clearTimeout(timer);
      timer = setTimeout(() => { void cycle(); }, Math.max(0, delay));
    };
    const runCycle = async () => {
      const q = search.toUpperCase().replace(/[-_/\s]/g, '');
      const watched = new Set(pinned);
      const candidates = [...tickersRef.current.values()].filter(t => (!cryptoOnlyModule(module)||!stockSymbols.has(t.symbol))&&(watched.has(t.symbol) || (+t.quoteVolume >= minVolume && (!q || t.symbol.includes(q))))).sort((a, b) => Number(watched.has(b.symbol)) - Number(watched.has(a.symbol)) || +b.quoteVolume - +a.quoteVolume);
      let done = 0, failed = 0;
      setProgress({ done, total: candidates.length, failed });
      for (let i = 0; i < candidates.length; i += 6) {
        if (controller.signal.aborted) return;
        const batch = candidates.slice(i, i + 6).filter(t => {
          const cached = analysesRef.current.get(`${module}:${t.symbol}`);
          return !cached?.updatedAt || Date.now() - cached.updatedAt >= FRESHNESS_MS.scannerReload || !!cached.error || needsMatch(needs, cached);
        });
        if (batch.length) {
          try {
            const data = await marketClient.scan(batch.map(t => t.symbol), module, controller.signal, needs, tickersRef.current);
            if (controller.signal.aborted) return;
            failed += data.filter((a: Analysis) => a.error).length;
            setAnalyses(previous => { const next = new Map(previous); for (const item of data) next.set(`${module}:${item.symbol}`, item); return next; });
          } catch (e) {
            if (controller.signal.aborted || isCancellation(e)) return;
            if (isRateLimitError(e)) {
              // Pausa de Binance: no se marcan análisis fallidos ni se insiste hasta el instante permitido.
              schedule(resumeDelay(e, Date.now(), 15_000));
              return;
            }
            failed += batch.length;
            setAnalyses(previous => { const next = new Map(previous); for (const t of batch) next.set(`${module}:${t.symbol}`, { symbol: t.symbol, module, error: e instanceof Error ? e.message : 'Error de análisis' }); return next; });
            done = Math.min(i + 6, candidates.length);
            setProgress({ done, total: candidates.length, failed });
            schedule(15_000);
            return;
          }
        }
        done = Math.min(i + 6, candidates.length);
        setProgress({ done, total: candidates.length, failed });
      }
      schedule(15_000);
    };
    const cycle = async () => {
      const started = performance.now();
      try { await runCycle(); }
      finally { marketClient.metrics.recordCycle('scanner', performance.now() - started); }
    };
    cycle();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [module, minVolume, search, refreshId, tickers.size > 0, pinned, needs.hourly, needs.daily, scanEnabled, stockSymbols, catalogReady]);

  const previousStats = useRef<{ mean: number; stdDev: number } | null>(null);
  const stats = useMemo(() => {
    const next = calculateAbnormalThresholds([...tickers.values()].filter(t=>!scanEnabled||!cryptoOnlyModule(module)||!stockSymbols.has(t.symbol)));
    const previous = previousStats.current;
    if (previous && Object.is(previous.mean, next.mean) && Object.is(previous.stdDev, next.stdDev)) return previous;
    previousStats.current = next; return next;
  }, [tickers, scanEnabled, module, stockSymbols]);
  const rowCache = useRef(new ScannerRowCache());
  const pacesRef = useRef(paces); pacesRef.current = paces;
  const momentumsRef = useRef(momentums); momentumsRef.current = momentums;
  const sampleStamps = useRef(new Map<string, { at: number; price: number }>());
  useEffect(() => {
    if(!dataEnabled)return;
    const nextLow = new Map<string, PriceSample[]>(), nextMomentum = new Map<string, PriceSample[]>(), nextObserved = new Map<string, PriceSample[]>();
    const nextReadings = new Map<string, Momentum>(), nextPaces = new Map<string, Pace>();
    let changed = false;
    for (const [symbol, ticker] of tickers) {
      if(scanEnabled&&cryptoOnlyModule(module)&&stockSymbols.has(symbol))continue;
      const at = ticker.closeTime, price = +ticker.lastPrice, previous = sampleStamps.current.get(symbol);
      if (previous && at <= previous.at) {
        const low = lowSamples.current.get(symbol); if (low) nextLow.set(symbol, low);
        const momentum = momentumSamples.current.get(symbol); if (momentum) nextMomentum.set(symbol, momentum);
        const series = samples.current.get(symbol); if (series) nextObserved.set(symbol, series);
        const reading = momentumsRef.current.get(symbol); if (reading) nextReadings.set(symbol, reading);
        const pace = pacesRef.current.get(symbol); if (pace) nextPaces.set(symbol, pace);
        continue;
      }
      // Nueva marca (o primera lectura): solo aquí se incorporan muestras y se recalculan lecturas observadas.
      const nowMs = Date.now();
      sampleStamps.current.set(symbol, { at, price });
      nextLow.set(symbol, appendLow(lowSamples.current.get(symbol) ?? [], at, price, nowMs));
      const momentum = appendMomentum(momentumSamples.current.get(symbol) ?? [], at, price, nowMs);
      nextMomentum.set(symbol, momentum); nextReadings.set(symbol, measureMomentum(momentum, nowMs));
      const series = appendPrice(samples.current.get(symbol) ?? [], at, price, nowMs);
      nextObserved.set(symbol, series); nextPaces.set(symbol, measurePace(series, nowMs));
      changed = true;
    }
    if (!changed && nextPaces.size === pacesRef.current.size && nextReadings.size === momentumsRef.current.size) return;
    lowSamples.current = nextLow; momentumSamples.current = nextMomentum; samples.current = nextObserved;
    setMomentums(nextReadings); setPaces(nextPaces);
  }, [tickers, dataEnabled, scanEnabled, module, stockSymbols]);
  useEffect(() => {
    if(!dataEnabled && !pauseActive)return;
    const update = () => setNow(Date.now());
    const onVisibility = () => { if (document.visibilityState === 'visible') update(); };
    document.addEventListener('visibilitychange', onVisibility);
    const id = setInterval(() => { if (document.visibilityState !== 'hidden') update(); }, 1000);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisibility); };
  }, [dataEnabled, pauseActive]);
  const coins = useMemo(() => [...tickers.values()].filter(t=>!scanEnabled||!cryptoOnlyModule(module)||(catalogReady&&!stockSymbols.has(t.symbol))).map(raw => {
    const a = analyses.get(`${module}:${raw.symbol}`);
    const fresh = !!a?.updatedAt && isQuoteFresh(a.updatedAt, now, FRESHNESS_MS.scannerAnalysis) && !a.error;
    const quoteFresh = isQuoteFresh(raw.closeTime, now, FRESHNESS_MS.quoteAcrossModules);
    const observed = lowSamples.current.get(raw.symbol)?.[0];
    const dependencies = [raw, a, fresh, quoteFresh, Math.floor(now / 15000), module, stats, paces.get(raw.symbol), momentums.get(raw.symbol), books.get(raw.symbol), observed?.[0], observed?.[1], rangePeriod, scanEnabled, catalogReady];
    return rowCache.current.resolve(raw.symbol, dependencies, () => {
      const merged = { ...raw, ...(fresh ? a.bases : {}) };
      if (fresh && a.samples) {
        for (const [key, minutes] of Object.entries({ '5m': 5, '15m': 15, '30m': 30, '1h': 60, '2h': 120, '4h': 240, '8h': 480, '12h': 720 })) merged[`basePrice${key}`] = sampledBase(a.samples.intraday, now, minutes, 300_000);
        for (const days of [4, 7, 14]) merged[`basePrice${days}d`] = sampledBase(a.samples.hourly ?? [], now, days * 1440, 3_600_000);
      }
      const coin = processBinanceTicker(merged, stats);
      if (module === 'pumps' && scanEnabled && fresh) {
        coin.riseBases = readRiseBases(a.riseBaseScan, coin.lastPrice, raw.closeTime, now);
      }
      coin.rapidDropHistory = fresh && a.lowBars?.fast ? rapidDropHistory(a.lowBars.fast) : undefined;
      coin.priceRanges = module==='bottoms'&&fresh ? priceRanges(a.lowBars,coin.lastPrice,now,a.updatedAt??0,[rangePeriod]) : undefined;
      coin.windowLows = fresh ? rollingLows(a.lowBars, coin.lastPrice, now, a.updatedAt ?? 0, observed ? { at: observed[0], price: observed[1] } : undefined) : undefined;
      coin.recentLow = recentLow(fresh ? a.recentCandles : undefined, lowSamples.current.get(raw.symbol) ?? [], coin.lastPrice, raw.closeTime, a?.updatedAt ?? 0, now);
      // Dos lecturas separadas: minuto cerrado para Ritmo/columnas y observado para movimiento y alertas.
      coin.pace = a?.minutePace;
      coin.observedPace = paces.get(raw.symbol);
      const book=books.get(raw.symbol);coin.bookSpread=book?.spread;coin.bookUpdatedAt=book?.at;
      coin.earlySetup = fresh && quoteFresh ? earlySetup(a.lowBars?.fast,coin.lastPrice,coin.pace,a.technical?.atr,now) : undefined;
      coin.recovery = fresh && quoteFresh ? sustainedRecovery(a.lowBars,coin.lastPrice,coin.pace,a.technical?.atr,now) : undefined;
      const momentum = momentums.get(raw.symbol);
      coin.momentum = momentum && ['early', 'sustained'].includes(momentum.stage) && (coin.priceChange1h ?? 0) >= 10 ? { ...momentum, stage: 'extended', reason: momentum.reason + ' Ya acumula al menos 10% en 1 h.' } : momentum;
      coin.priceUpdatedAt = raw.closeTime; coin.analysisUpdatedAt = a?.updatedAt; coin.analysisModule = module; coin.analysisError = a?.error;
      coin.unusual = readUnusual(coin, fresh ? a.unusual : undefined, now, fresh ? a.samples?.intraday : undefined);
      if (fresh) {
        coin.technical = a.technical; coin.rsi14 = a.technical?.rsi; coin.buyerRatio = a.technical?.buyerRatio;
        coin.reboundProbability = a.technical?.score; coin.pumpContinuationProb = a.technical?.score;
        coin.continuationRisk = a.technical?.risk; coin.pumpReversalRisk = a.technical?.risk;
        if (a.history) {
          const history: LowHistory = { ...a.history, windows: {} };
          for (const tf of bottomTimeframes) {
            const w = a.history.windows[tf];
            if (!w) continue;
            // The live 24h low is inside every selected month window and preserves
            // a new intraday low even after price has rebounded from it.
            const low = Math.min(coin.lastPrice, coin.lowPrice24h, w.low);
            history.windows[tf] = { ...w, low, distance: percentChange(coin.lastPrice, low), broken: low < w.low || w.broken };
            if (w.complete) { coin[`low${tf}`] = low; coin[`dist${tf}Percent`] = history.windows[tf]!.distance; }
          }
          coin.history = history;
        }
        const support = a.technical?.support, atr = a.technical?.atr;
        if (support && atr && support > atr && support - atr < coin.lastPrice) {
          coin.suggestedSlPrice = support - atr;
          coin.suggestedSlPercent = percentChange(support - atr, coin.lastPrice);
          coin.suggestedPumpSlPrice = coin.suggestedSlPrice; coin.suggestedPumpSlPercent = coin.suggestedSlPercent;
        }
      }
      return coin;
    });
  }), [tickers, analyses, module, stats, now, paces, momentums, books, scanEnabled, stockSymbols, catalogReady, rangePeriod]);
  // Estado del transporte separado de la frescura de cada símbolo (closeTime por cotización).
  const feedStatus = dataEnabled ? marketFeed.status(now) : undefined;
  const rateLimit = marketClient.rateLimit(Math.max(now, pauseActive ? Date.now() : now));
  return {
    coins, stockSymbols, stats, error, wsConnected: feedStatus?.kind === 'live', feedStatus,
    loading:loading||(scanEnabled&&cryptoOnlyModule(module)&&!catalogReady), progress, now, lastUpdate, rateLimit,
    refresh: () => {
      if (marketClient.rateLimit().blocked) return;
      void quotes.refresh().then(() => { if (!marketClient.rateLimit().blocked) setRefreshId(v => v + 1); });
    },
  };
}
