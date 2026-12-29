import { closedMinutePace } from '../utils/pace';
import { useEffect, useMemo, useRef, useState } from 'react';
import { marketClient } from '../services/market';
import { parseExchangeInfo, parseObjectArray } from '../services/marketQuote';
import { MarketError, isCancellation, isIncoherentError, isRateLimitError, isRecoverableError, pauseMessage, resumeDelay } from '../services/marketError';
import { fetchCatalog, initialCatalog } from './catalog';
import type { StockRow } from './analysis';

function failureNotice(cause: unknown, now: number): string {
  if (isRateLimitError(cause)) return pauseMessage(cause.retryAt ?? now + 60_000, now);
  if (isIncoherentError(cause)) return `Respuesta de Binance no válida: ${cause.message}`;
  if (isRecoverableError(cause)) return 'No se pudo conectar con Binance; se reintentará automáticamente.';
  return cause instanceof Error ? cause.message : 'No se pudo conectar con Binance';
}

export function useBStocks(active: boolean, watchSymbols?: string[]) {
  const [catalog, setCatalog] = useState(initialCatalog);
  const assets = useMemo(() => watchSymbols ? watchSymbols.map(symbol => catalog.assets.find(a=>a.symbol===symbol) ?? {symbol,asset:symbol.slice(0,-4),underlying:symbol.slice(0,-4),conflict:false}) : catalog.assets, [catalog.assets,watchSymbols]);
  const [data, setData] = useState<Record<string, Partial<StockRow>>>({});
  const [notice, setNotice] = useState('');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const dataRef = useRef(data); dataRef.current = data;
  const clearTransientNotice = () => setNotice(current => current.startsWith('Catálogo guardado') ? current : '');
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    fetchCatalog(controller.signal).then(setCatalog).catch(() => { if (!controller.signal.aborted) setNotice('Catálogo guardado: Binance no permitió renovarlo. Se mantiene la fecha de su última verificación.'); });
    return () => controller.abort();
  }, [active]);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let patches:Record<string,Partial<StockRow>>={},batchTimer:ReturnType<typeof setTimeout>|undefined;
    const flush=()=>{
      clearTimeout(batchTimer);batchTimer=undefined;
      if(controller.signal.aborted||!Object.keys(patches).length)return;
      const batch=patches;patches={};
      setData(old=>{let next=old;for(const [symbol,patch] of Object.entries(batch)){
        if(Object.entries(patch).every(([key,value])=>Object.is(old[symbol]?.[key as keyof StockRow],value)))continue;
        if(next===old)next={...old};next[symbol]={...old[symbol],...patch};
      }return next;});
    };
    const update=(symbol:string,patch:Partial<StockRow>)=>{if(controller.signal.aborted)return;patches[symbol]={...patches[symbol],...patch};if(Object.keys(patches).length>=10)flush();else if(!batchTimer)batchTimer=setTimeout(flush,50);};
    const run = async () => {
      let delay = 30_000, cancelled = false;
      try {
        const info = await marketClient.cached('/exchangeInfo', 900_000, controller.signal);
        const entries = parseExchangeInfo(info);
        if (!entries) throw new MarketError('No se pudo verificar Spot', 'incoherent');
        const verified = new Map(entries.map(s => [s.symbol, s]));
        const candidates = assets.filter(a => { const s = verified.get(a.symbol); const trading = s?.status === 'TRADING' && s?.quoteAsset === 'USDT' && s?.isSpotTradingAllowed === true; const tickSize = Number(s?.filters.find(f => f.filterType === 'PRICE_FILTER')?.tickSize ?? 0); update(a.symbol, { trading, tickSize: Number.isFinite(tickSize) && tickSize > 0 ? tickSize : undefined }); return trading; });
        let cursor = 0, done = 0, stopped = false;
        setProgress({ done, total: candidates.length });
        await Promise.all(Array.from({ length: 2 }, async () => {
          while (cursor < candidates.length && !controller.signal.aborted && !stopped) {
            const asset = candidates[cursor++], cached = dataRef.current[asset.symbol];
            if (!cached?.bars || cached.error || Date.now() - cached.bars.fetchedAt >= 60_000) {
              try {
                // Intraday history covers ~10 days to compare the same regular-session slot.
                const fast = await marketClient.candles(asset.symbol, '5m', 360, controller.signal);
                const intraday = await marketClient.candles(asset.symbol, '15m', 1000, controller.signal);
                const hourly = await marketClient.candles(asset.symbol, '1h', 340, controller.signal);
                const daily = await marketClient.candles(asset.symbol, '1d', 370, controller.signal);
                if (stopped) return;
                update(asset.symbol, { bars: { fast, intraday, hourly, daily, fetchedAt: Date.now() }, error: undefined });
              } catch (e) {
                if (controller.signal.aborted || isCancellation(e) || isRateLimitError(e)) { stopped = true; throw e; }
                update(asset.symbol, { error: e instanceof Error ? e.message : 'No se pudo renovar el análisis' });
              }
            }
            done++;if (!stopped&&!controller.signal.aborted&&(done%10===0||done===candidates.length)) {flush();setProgress({ done, total: candidates.length });}
          }
        }));
        clearTransientNotice();
      } catch (e) {
        if (controller.signal.aborted || isCancellation(e)) { cancelled = true; return; }
        delay = resumeDelay(e, Date.now(), 30_000);
        setNotice(failureNotice(e, Date.now()));
      } finally {
        flush();
        if (!cancelled && !controller.signal.aborted) timer = setTimeout(run, delay);
      }
    };
    run();
    return () => { controller.abort(); clearTimeout(timer);clearTimeout(batchTimer); };
  }, [active, assets]);
  useEffect(()=>{
    if(!active) return;
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
    const run=async()=>{
      let delay=Math.max(2000,60000-Date.now()%60000+1500),cancelled=false;
      try{
        const allowed=await marketClient.symbols(controller.signal);
        const symbols=assets.map(a=>a.symbol).filter(s=>allowed.has(s));let cursor=0,stopped=false;
        const patches:Record<string,Partial<StockRow>>={};
        await Promise.all(Array.from({length:2},async()=>{
          while(cursor<symbols.length&&!controller.signal.aborted&&!stopped){
            const symbol=symbols[cursor++];
            try {
              const candles=await marketClient.candles(symbol,'1m',watchSymbols?245:22,controller.signal),at=Date.now();
              if (!stopped && !controller.signal.aborted) patches[symbol]={watchCandles:candles,watchFetchedAt:at,pace:closedMinutePace(candles,at)??dataRef.current[symbol]?.pace};
            } catch (e) {
              if(controller.signal.aborted||isCancellation(e)||isRateLimitError(e)){stopped=true;throw e;}
              /* Preserve dated readings; stale data cannot start an event. */
            }
          }
        }));
        if(!controller.signal.aborted&&!stopped&&Object.keys(patches).length)setData(old=>{const next={...old};for(const [symbol,patch] of Object.entries(patches))next[symbol]={...old[symbol],...patch};return next;});
      }catch(e){
        if(controller.signal.aborted||isCancellation(e)){cancelled=true;return;}
        if(isRateLimitError(e)){delay=resumeDelay(e,Date.now(),60_000);setNotice(pauseMessage(e.retryAt??Date.now()+60_000,Date.now()));}
        /* Otros errores conservan lecturas fechadas; el siguiente ciclo reintenta. */
      }finally{
        if(!cancelled&&!controller.signal.aborted)timer=setTimeout(run,delay);
      }
    };
    void run();return()=>{controller.abort();clearTimeout(timer);};
  },[active,assets,watchSymbols]);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      let delay = 10_000, cancelled = false;
      try {
        const raw = await marketClient.cached('/ticker/bookTicker', 0, controller.signal);
        const rows = parseObjectArray(raw);
        if (!rows) throw new MarketError('Spread no disponible', 'incoherent');
        const allowed = new Set(assets.map(a => a.symbol));
        const at = Date.now();
        if (!controller.signal.aborted) setData(old => {
          const next = { ...old };
          for (const b of rows) {
            const symbol = typeof b.symbol === 'string' ? b.symbol : '';
            const bid = Number(b.bidPrice), ask = Number(b.askPrice), bidQty = Number(b.bidQty), askQty = Number(b.askQty);
            if (allowed.has(symbol) && [bid, ask, bidQty, askQty].every(Number.isFinite) && bid > 0 && ask >= bid && bidQty > 0 && askQty > 0) next[symbol] = { ...next[symbol], book: { bid, ask, bidQty, askQty, at } };
          }
          return next;
        });
      } catch (e) {
        if (controller.signal.aborted || isCancellation(e)) { cancelled = true; return; }
        if (isRateLimitError(e)) delay = resumeDelay(e, Date.now(), 10_000);
        /* Keep the last valid spread with its timestamp; stale data cannot confirm. */
      } finally {
        if (!cancelled && !controller.signal.aborted) timer = setTimeout(run, delay);
      }
    };
    run();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [active, assets]);
  return { catalog: { ...catalog, assets }, fullCatalog: catalog, data, notice, progress };
}
