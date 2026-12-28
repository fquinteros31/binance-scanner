import { useEffect,useState } from 'react';
import type { ProcessedCoin } from '../types';
import { marketClient } from '../services/market';
import { fetchCatalog,initialCatalog } from '../bstocks/catalog';
import { usSession } from '../bstocks/session';
import { basketMood,btcMood,type Mood } from '../utils/marketMood';
const pct=(n:number)=>`${n>=0?'+':''}${n.toFixed(2)}%`;
const color=(m?:Mood)=>m==='Al alza'?'text-emerald-300':m==='En baja'?'text-rose-300':'text-slate-300';
export function MarketOverview(){
  const [now,setNow]=useState(Date.now);
  const [coins,setCoins]=useState<Pick<ProcessedCoin,'symbol'|'priceUpdatedAt'|'quoteVolume24h'|'priceChangePercent'>[]>([]);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[]);
  useEffect(()=>{
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
    const run=async()=>{try{
      const tickers=await marketClient.tickers(controller.signal);
      if(!controller.signal.aborted)setCoins(tickers.map(t=>({symbol:t.symbol,priceUpdatedAt:Number(t.closeTime),quoteVolume24h:Number(t.quoteVolume),priceChangePercent:Number(t.priceChangePercent)})));
    }catch{/* Keep the last dated snapshot and show when it becomes stale. */}
    finally{if(!controller.signal.aborted)timer=setTimeout(run,10000);}};
    void run();return()=>{controller.abort();clearTimeout(timer);};
  },[]);
  const [catalog,setCatalog]=useState(initialCatalog);
  const [btc,setBtc]=useState<ReturnType<typeof btcMood>>();
  const [stocks,setStocks]=useState<ReturnType<typeof basketMood>>();
  useEffect(()=>{const controller=new AbortController();fetchCatalog(controller.signal).then(setCatalog).catch(()=>{});return()=>controller.abort();},[]);
  useEffect(()=>{
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
    const run=async()=>{try{const candles=await marketClient.candles('BTCUSDT','5m',55,controller.signal);const reading=btcMood(candles,Date.now());if(reading&&!controller.signal.aborted)setBtc(reading);}catch{/* Keep the last dated reference. */}
      if(!controller.signal.aborted)timer=setTimeout(run,Math.max(2000,60000-Date.now()%60000+1500));};
    void run();return()=>{controller.abort();clearTimeout(timer);};
  },[]);
  useEffect(()=>{
    const symbols=new Set(catalog.assets.filter(a=>!a.conflict).map(a=>a.symbol));
    const available=coins.filter(c=>symbols.has(c.symbol));
    const fresh=available.filter(c=>c.priceUpdatedAt&&now-c.priceUpdatedAt<=30000&&c.priceUpdatedAt<=now+1000&&c.quoteVolume24h>0&&Number.isFinite(c.priceChangePercent));
    const reading=basketMood(fresh.map(c=>c.priceChangePercent),available.length,Math.min(...fresh.map(c=>c.priceUpdatedAt!)));
    if(reading)setStocks(reading);
  },[coins,catalog,now]);
  const btcStale=!!btc&&now-btc.at>360000,stocksStale=!!stocks&&now-stocks.at>30000;
  return <section aria-label="Panorama del mercado" className="grid md:grid-cols-2 gap-3">
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-3" title="Referencia BTC con velas cerradas de 5 minutos. Dirección por cambio de 1 h: alza >0,30%, baja <−0,30%; resto neutro. 4 h aporta contexto. No representa todas las criptomonedas ni confirma una entrada.">
      <h2 className={`font-semibold text-lg ${color(btc?.mood)}`}>Cripto · BTC: {btcStale?'Última lectura · ':''}{btc?.mood??'Cargando referencia'}</h2>
      {btc&&<p className="text-sm">1 h {pct(btc.hour)} · 4 h {pct(btc.fourHours)}</p>}
      <p className="text-xs text-slate-400">Dirección de 1 h · cierres de 5 min{btc?` · cierre ${new Date(btc.at+1).toLocaleTimeString('es-CL')}`:''}{btcStale?' · referencia desactualizada':''}</p>
    </div>
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-3" title="Cesta de tokens bStocks Spot disponibles, con igual peso. Alza/baja: mediana 24 h supera ±0,30% y al menos 60% acompaña esa dirección. Exige 5 activos y 60% de cobertura. Neutro también incluye un mercado dividido. No es un índice bursátil oficial.">
      <h2 className={`font-semibold text-lg ${color(stocks?.mood)}`}>bStocks: {stocksStale?'Última lectura · ':''}{stocks?.mood??'Cobertura insuficiente'}</h2>
      {stocks&&<p className="text-sm">Mediana 24 h {pct(stocks.median)} · ↑ {stocks.rising} · → {stocks.flat} · ↓ {stocks.falling}</p>}
      <p className="text-xs text-slate-400">Cesta de tokens · {usSession(now).label}{stocks?` · ${stocks.count}/${stocks.total} con precio reciente · ${new Date(stocks.at).toLocaleTimeString('es-CL')}`:''}{stocksStale?' · referencia desactualizada':''}</p>
    </div>
  </section>;
}
