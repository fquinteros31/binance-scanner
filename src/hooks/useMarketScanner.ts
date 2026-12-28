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
import type { BinanceTicker, ProcessedCoin, ScannerModule } from '../types';
import { calculateAbnormalThresholds, processBinanceTicker } from '../utils/binance';
import { percentChange, sampledBase, type LowHistory, type Signal } from '../utils/analysis';
import { marketClient } from '../services/market';
import { readUnusual, type UnusualBaseline } from '../utils/unusual';
import { appendMomentum, measureMomentum, type Momentum } from '../utils/momentum';
import { appendPrice, measurePace, type PriceSample, type Pace } from '../utils/pace';

type Analysis = { minutePace?: Pace; lowBars?: LowBars; recentCandles?: Candle[]; symbol: string; bases?: Record<string, number>; samples?: { intraday: Array<[number, number]>; hourly?: Array<[number, number]> }; technical?: Signal; history?: LowHistory; unusual?: UnusualBaseline; riseBaseScan?: RiseBaseScan; updatedAt?: number; module: ScannerModule; error?: string };
const noPins: string[] = [];
export function useMarketScanner(module: ScannerModule, minVolume: number, search: string, pinned: string[] = noPins, includeLong = false, scanEnabled = true, dataEnabled = true) {
  const [stockSymbols,setStockSymbols]=useState(()=>knownBStockSymbols());
  const [catalogReady,setCatalogReady]=useState(false);
  useEffect(()=>{const c=new AbortController();fetchCatalog(c.signal).then(catalog=>{if(!c.signal.aborted)setStockSymbols(old=>new Set([...old,...catalog.assets.map(a=>a.symbol)]));}).catch(()=>{}).finally(()=>{if(!c.signal.aborted)setCatalogReady(true);});return()=>c.abort();},[]);
  const [tickers, setTickers] = useState<Map<string, BinanceTicker>>(new Map());
  const [analyses, setAnalyses] = useState<Map<string, Analysis>>(new Map());
  const [books,setBooks]=useState(new Map<string,{spread:number;at:number}>());
  useEffect(()=>{
    if(!scanEnabled||!dataEnabled)return;
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
    const run=async()=>{try{
      const raw=await marketClient.cached('/ticker/bookTicker',10000,controller.signal),at=Date.now();
      if(Array.isArray(raw)&&!controller.signal.aborted)setBooks(new Map(raw.filter(b=>Number.isFinite(+b.bidPrice)&&Number.isFinite(+b.askPrice)&&+b.bidPrice>0&&+b.askPrice>=+b.bidPrice).map(b=>[b.symbol,{spread:(+b.askPrice/+b.bidPrice-1)*100,at}])));
    }catch{}finally{if(!controller.signal.aborted)timer=setTimeout(run,10000);}};
    void run();return()=>{controller.abort();clearTimeout(timer);};
  },[scanEnabled]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshId, setRefreshId] = useState(0);
  const [progress, setProgress] = useState({ done: 0, total: 0, failed: 0 });
  const [now, setNow] = useState(Date.now());
  const [lastUpdate, setLastUpdate] = useState<number | null>(null);
  const momentumSamples = useRef(new Map<string, PriceSample[]>());
  const [momentums, setMomentums] = useState(new Map<string, Momentum>());
  const lowSamples = useRef(new Map<string, PriceSample[]>());
  const samples = useRef(new Map<string, PriceSample[]>());
  const [paces, setPaces] = useState(new Map<string, Pace>());
  const tickersRef = useRef(tickers), analysesRef = useRef(analyses);
  tickersRef.current = tickers; analysesRef.current = analyses;
  useEffect(() => { if(!dataEnabled)return;const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, [dataEnabled]);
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

  useEffect(() => {
    if(!dataEnabled)return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const data = await marketClient.tickers(controller.signal);
        const allowed = await marketClient.symbols(controller.signal);
        if (controller.signal.aborted) return;
        setTickers(previous => {
          // An omitted/malformed ticker is not a delisting. Keep the last quote,
          // with its original timestamp so that stale signals cannot stay valid.
          const next = new Map([...previous].filter(([symbol]) => allowed.has(symbol)));
          for (const item of data as BinanceTicker[]) {
            const old = previous.get(item.symbol);
            next.set(item.symbol, old && old.closeTime > item.closeTime ? old : item);
          }
          return next;
        });
        setLastUpdate(Date.now()); setError('');
      } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Error de conexión'); }
      finally { if (!controller.signal.aborted) { setLoading(false); timer = setTimeout(poll, 10_000); } }
    };
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [refreshId,dataEnabled]);

  useEffect(() => {
    if(!dataEnabled)return;
    // El estado del transporte lo expone MarketFeed; aquí solo se aplican las cotizaciones válidas.
    const unsubscribe=marketFeed.subscribe(items=>{
      setTickers(previous=>{
        let next=previous;
        for(const item of items){const old=previous.get(item.symbol);if(!old||old.closeTime>item.closeTime||![item.highPrice,item.lowPrice,item.priceChangePercent,item.quoteVolume,item.volume].every(v=>v!=null&&Number.isFinite(+v)))continue;if(Object.keys(item).every(key=>Object.is(old[key as keyof BinanceTicker],item[key])))continue;if(next===previous)next=new Map(previous);next.set(item.symbol,{...old,...item} as BinanceTicker);}
        return next;
      });
    });
    return()=>{unsubscribe();};
  }, [dataEnabled]);

  // A single module owns the complete scan. Switching cancels network, queue and timer.
  useEffect(() => {
    if (!scanEnabled || (cryptoOnlyModule(module)&&!catalogReady)) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    setProgress({ done: 0, total: 0, failed: 0 });
    const cycle = async () => {
      const q = search.toUpperCase().replace(/[-_/\s]/g, '');
      const watched = new Set(pinned);
      const candidates = [...tickersRef.current.values()].filter(t => (!cryptoOnlyModule(module)||!stockSymbols.has(t.symbol))&&(watched.has(t.symbol) || (+t.quoteVolume >= minVolume && (!q || t.symbol.includes(q))))).sort((a, b) => Number(watched.has(b.symbol)) - Number(watched.has(a.symbol)) || +b.quoteVolume - +a.quoteVolume);
      let done = 0, failed = 0;
      setProgress({ done, total: candidates.length, failed });
      for (let i = 0; i < candidates.length; i += 6) {
        if (controller.signal.aborted) return;
        const batch = candidates.slice(i, i + 6).filter(t => {
          const cached = analysesRef.current.get(`${module}:${t.symbol}`);
          return !cached?.updatedAt || Date.now() - cached.updatedAt >= 45_000 || cached.error || (includeLong && (!cached.samples?.hourly || !cached.lowBars?.daily));
        });
        if (batch.length) {
          try {
            const data = await marketClient.scan(batch.map(t => t.symbol), module, controller.signal, includeLong);
            if (controller.signal.aborted) return;
            failed += data.filter((a: Analysis) => a.error).length;
            setAnalyses(previous => { const next = new Map(previous); for (const item of data) next.set(`${module}:${item.symbol}`, item); return next; });
          } catch (e) {
            if (controller.signal.aborted) return;
            failed += batch.length;
            setAnalyses(previous => { const next = new Map(previous); for (const t of batch) next.set(`${module}:${t.symbol}`, { symbol: t.symbol, module, error: e instanceof Error ? e.message : 'Error de análisis' }); return next; });
          }
        }
        done = Math.min(i + 6, candidates.length);
        setProgress({ done, total: candidates.length, failed });
      }
      if (!controller.signal.aborted) timer = setTimeout(cycle, 15_000);
    };
    cycle();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [module, minVolume, search, refreshId, tickers.size > 0, pinned, includeLong, scanEnabled,stockSymbols,catalogReady]);

  const stats = useMemo(() => calculateAbnormalThresholds([...tickers.values()].filter(t=>!scanEnabled||!cryptoOnlyModule(module)||!stockSymbols.has(t.symbol))), [tickers,scanEnabled,module,stockSymbols]);
  const coins = useMemo(() => [...tickers.values()].filter(t=>!scanEnabled||!cryptoOnlyModule(module)||(catalogReady&&!stockSymbols.has(t.symbol))).map(raw => {
    const a = analyses.get(`${module}:${raw.symbol}`);
    const fresh = a?.updatedAt && now - a.updatedAt <= 180_000 && !a.error;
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
    const observed = lowSamples.current.get(raw.symbol)?.[0];
    coin.priceRanges = module==='bottoms'&&fresh ? priceRanges(a.lowBars,coin.lastPrice,now,a.updatedAt??0) : undefined;
    coin.windowLows = fresh ? rollingLows(a.lowBars, coin.lastPrice, now, a.updatedAt ?? 0, observed ? { at: observed[0], price: observed[1] } : undefined) : undefined;
    coin.recentLow = recentLow(fresh ? a.recentCandles : undefined, lowSamples.current.get(raw.symbol) ?? [], coin.lastPrice, raw.closeTime, a?.updatedAt ?? 0, now);
    // Dos lecturas separadas: minuto cerrado para Ritmo/columnas y observado para movimiento y alertas.
    coin.pace = a?.minutePace;
    coin.observedPace = paces.get(raw.symbol);
    const book=books.get(raw.symbol);coin.bookSpread=book?.spread;coin.bookUpdatedAt=book?.at;
    coin.earlySetup = fresh && now-raw.closeTime<=30000 ? earlySetup(a.lowBars?.fast,coin.lastPrice,coin.pace,a.technical?.atr,now) : undefined;
    coin.recovery = fresh && now-raw.closeTime<=30000 ? sustainedRecovery(a.lowBars,coin.lastPrice,coin.pace,a.technical?.atr,now) : undefined;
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
  }), [tickers, analyses, module, stats, now, paces, momentums, books,scanEnabled,stockSymbols,catalogReady]);
  // Estado del transporte separado de la frescura de cada símbolo (closeTime por cotización).
  const feedStatus = dataEnabled ? marketFeed.status(now) : undefined;
  return { coins, stockSymbols, stats, error, wsConnected: feedStatus?.kind === 'live', feedStatus, loading:loading||(scanEnabled&&cryptoOnlyModule(module)&&!catalogReady), progress, now, lastUpdate, refresh: () => setRefreshId(v => v + 1) };
}
