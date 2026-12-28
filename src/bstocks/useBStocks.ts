import { closedMinutePace } from '../utils/pace';
import { useEffect, useMemo, useRef, useState } from 'react';
import { marketClient } from '../services/market';
import { fetchCatalog, initialCatalog } from './catalog';
import type { StockRow } from './analysis';

export function useBStocks(active: boolean, watchSymbols?: string[]) {
  const [catalog, setCatalog] = useState(initialCatalog);
  const assets = useMemo(() => watchSymbols ? watchSymbols.map(symbol => catalog.assets.find(a=>a.symbol===symbol) ?? {symbol,asset:symbol.slice(0,-4),underlying:symbol.slice(0,-4),conflict:false}) : catalog.assets, [catalog.assets,watchSymbols]);
  const [data, setData] = useState<Record<string, Partial<StockRow>>>({});
  const [notice, setNotice] = useState('');
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const dataRef = useRef(data); dataRef.current = data;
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
      try {
        const info = await marketClient.cached('/exchangeInfo', 900_000, controller.signal);
        if (!Array.isArray(info.symbols)) throw new Error('No se pudo verificar Spot');
        const verified = new Map<string, any>(info.symbols.map((s: any) => [s.symbol, s]));
        const candidates = assets.filter(a => { const s = verified.get(a.symbol); const trading = s?.status === 'TRADING' && s?.quoteAsset === 'USDT' && s?.isSpotTradingAllowed === true; update(a.symbol, { trading, tickSize: +(s?.filters?.find((f: any) => f.filterType === 'PRICE_FILTER')?.tickSize ?? 0) || undefined }); return trading; });
        let cursor = 0, done = 0;
        setProgress({ done, total: candidates.length });
        await Promise.all(Array.from({ length: 2 }, async () => {
          while (cursor < candidates.length && !controller.signal.aborted) {
            const asset = candidates[cursor++], cached = dataRef.current[asset.symbol];
            if (!cached?.bars || cached.error || Date.now() - cached.bars.fetchedAt >= 60_000) {
              try {
                // Intraday history covers ~10 days to compare the same regular-session slot.
                
                const fast = await marketClient.candles(asset.symbol, '5m', 360, controller.signal);
                const intraday = await marketClient.candles(asset.symbol, '15m', 1000, controller.signal);
                const hourly = await marketClient.candles(asset.symbol, '1h', 340, controller.signal);
                const daily = await marketClient.candles(asset.symbol, '1d', 370, controller.signal);
                update(asset.symbol, { bars: { fast, intraday, hourly, daily, fetchedAt: Date.now() }, error: undefined });
              } catch (e) { update(asset.symbol, { error: e instanceof Error ? e.message : 'No se pudo renovar el análisis' }); }
            }
            done++;if (!controller.signal.aborted&&(done%10===0||done===candidates.length)) {flush();setProgress({ done, total: candidates.length });}
          }
        }));
      } catch (e) { if (!controller.signal.aborted) setNotice(e instanceof Error ? e.message : 'Error de conexión'); }
      flush();
      if (!controller.signal.aborted) timer = setTimeout(run, 30_000);
    };
    run();
    return () => { controller.abort(); clearTimeout(timer);clearTimeout(batchTimer); };
  }, [active, assets]);
  useEffect(()=>{
    if(!active) return;
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
    const run=async()=>{
      try {
        const allowed=await marketClient.symbols(controller.signal);
        const symbols=assets.map(a=>a.symbol).filter(s=>allowed.has(s));let cursor=0;
        const patches:Record<string,Partial<StockRow>>={};
        await Promise.all(Array.from({length:2},async()=>{
          while(cursor<symbols.length&&!controller.signal.aborted){
            const symbol=symbols[cursor++];
            try {
              const candles=await marketClient.candles(symbol,'1m',watchSymbols?245:22,controller.signal),at=Date.now();
              if(!controller.signal.aborted)patches[symbol]={watchCandles:candles,watchFetchedAt:at,pace:closedMinutePace(candles,at)??dataRef.current[symbol]?.pace};
            } catch { /* Preserve dated readings; stale data cannot start an event. */ }
          }
        }));
        if(!controller.signal.aborted&&Object.keys(patches).length)setData(old=>{const next={...old};for(const [symbol,patch] of Object.entries(patches))next[symbol]={...old[symbol],...patch};return next;});
      } catch { /* Retry without reactivating cached events. */ }
      if(!controller.signal.aborted)timer=setTimeout(run,Math.max(2000,60000-Date.now()%60000+1500));
    };
    void run();return()=>{controller.abort();clearTimeout(timer);};
  },[active,assets,watchSymbols]);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => {
      try {
        const raw = await marketClient.cached('/ticker/bookTicker', 0, controller.signal);
        if (!Array.isArray(raw)) throw new Error('Spread no disponible');
        const allowed = new Set(assets.map(a => a.symbol));
        const at = Date.now();
        if (!controller.signal.aborted) setData(old => {
          const next = { ...old };
          for (const b of raw) if (allowed.has(b.symbol) && [b.bidPrice, b.askPrice, b.bidQty, b.askQty].every(v => v != null && Number.isFinite(+v)) && +b.bidPrice > 0 && +b.askPrice >= +b.bidPrice && +b.bidQty > 0 && +b.askQty > 0) next[b.symbol] = { ...next[b.symbol], book: { bid: +b.bidPrice, ask: +b.askPrice, bidQty: +b.bidQty, askQty: +b.askQty, at } };
          return next;
        });
      } catch { /* Keep the last valid spread with its timestamp; stale data cannot confirm. */ }
      if (!controller.signal.aborted) timer = setTimeout(run, 10_000);
    };
    run();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [active, assets]);
  return { catalog: { ...catalog, assets }, data, notice, progress };
}
