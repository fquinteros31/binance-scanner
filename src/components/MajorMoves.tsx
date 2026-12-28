import { useEffect, useRef, useState } from 'react';
import type { ProcessedCoin } from '../types';
import { marketClient } from '../services/market';
import { sampledBase, type Candle } from '../utils/analysis';
import { readUnusual, unusualBaseline, unusualCapabilities, type UnusualReading } from '../utils/unusual';
import { UnusualBadge } from './UnusualBadge';
const symbols = ['BTCUSDT','ETHUSDT','SOLUSDT'];
export function MajorMoves({ coins, now }: { coins: ProcessedCoin[]; now: number }) {
  const [data,setData] = useState<Record<string,{bars:Candle[];at:number;error?:string}>>({});
  const quotes = useRef(coins); quotes.current=coins;
  const memory = useRef(new Map<string,UnusualReading>());
  const ready = symbols.some(s=>coins.some(c=>c.symbol===s));
  useEffect(()=>{
    if(!ready) return;
    const abort=new AbortController(); let timer: ReturnType<typeof setTimeout>;
    const run=async()=>{
      for(const symbol of symbols) {
        if(abort.signal.aborted) return;
        if(!quotes.current.some(c=>c.symbol===symbol)) continue;
        try { const bars=await marketClient.candles(symbol,'5m',320,abort.signal); if(!abort.signal.aborted) setData(old=>({...old,[symbol]:{bars,at:Date.now()}})); }
        catch(e) { if(!abort.signal.aborted) setData(old=>old[symbol]?({...old,[symbol]:{...old[symbol],error:String(e)}}):old); }
      }
      if(!abort.signal.aborted) timer=setTimeout(run,45000);
    };
    void run(); return()=>{abort.abort();clearTimeout(timer);};
  },[ready]);
  const capabilities = unusualCapabilities('majors');
  return <section aria-label="Inusuales BTC ETH SOL" className="border border-slate-800 rounded-xl p-3"><div className="text-xs text-slate-400 mb-2">BTC · ETH · SOL — {capabilities.description} Ambos sentidos; {capabilities.label}. No es confirmación de rebote.</div><div className="flex flex-wrap gap-6">{symbols.map(symbol=>{
    const c=coins.find(c=>c.symbol===symbol), d=data[symbol];
    const samples=d?.bars.filter(k=>k.closeTime<now).map(k=>[k.closeTime,k.close] as [number,number]) ?? [];
    const raw=c?{...c,analysisUpdatedAt:d?.at,analysisError:d?.error,...Object.fromEntries([['5m',5],['15m',15],['30m',30],['1h',60]].map(([p,m])=>{const base=sampledBase(samples,now,Number(m),300000);return [`priceChange${p}`,base?(c.lastPrice/base-1)*100:NaN];}))}:undefined;
    const reading=raw?readUnusual(raw,d?unusualBaseline(d.bars,now,'majors'):undefined,now,samples,'majors'):undefined;
    if(reading?.windows.length) memory.current.set(symbol,reading);
    const shown=reading?.windows.length?reading:memory.current.get(symbol);
    return <article key={symbol}><a className="font-semibold text-amber-200 text-xs" target="_blank" rel="noreferrer" href={`https://www.binance.com/en/trade/${symbol.replace('USDT','_USDT')}?type=spot`}>{symbol.replace('USDT','')} ↗</a><UnusualBadge reading={shown} profile="majors" />{!reading?.windows.length && shown && <small className="text-amber-300">Última lectura · actualizando</small>}</article>;
  })}</div></section>;
}
