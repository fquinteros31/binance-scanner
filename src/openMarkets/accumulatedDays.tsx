import { useEffect,useMemo,useState } from 'react';
import { marketClient } from '../services/market';
import { parseObjectArray } from '../services/marketQuote';
import { parseCandles,type Candle } from '../utils/analysis';
import type { MarketColumn } from './SortableMarketTable';

const DAY=86_400_000;
type Reference={price:number;at:number};
type Quote={price:number;at:number};
const referenceCache=new Map<string,Reference|null>();

export const accumulatedPeriods=[1,2,3,7,15,30] as const;
export function accumulatedPercent(current:number|undefined,reference:number|undefined):number|undefined{
  return current!==undefined&&reference!==undefined&&Number.isFinite(current)&&Number.isFinite(reference)&&current>0&&reference>0?(current/reference-1)*100:undefined;
}
export function accumulatedReference(bars:Candle[],anchor:number):Reference|null{
  const bar=bars.reduce<Candle|undefined>((latest,candle)=>candle.closeTime<anchor&&(!latest||candle.closeTime>latest.closeTime)?candle:latest,undefined);
  return bar&&anchor-bar.closeTime<=3600000&&bar.close>0?{price:bar.close,at:bar.closeTime}:null;
}

export type AccumulatedSnapshot={days:number;anchor:number;now:number;references:Record<string,Reference|null>;quotes:Record<string,Quote>};
export function accumulatedValue(snapshot:AccumulatedSnapshot,symbol:string){
  const quote=snapshot.quotes[symbol];
  return accumulatedPercent(quote&&Math.abs(snapshot.now-quote.at)<=30000?quote.price:undefined,snapshot.references[symbol]?.price);
}

export function useAccumulatedDays(active:boolean,symbols:string[],days:number,now:number):AccumulatedSnapshot{
  // Reference is fixed for five minutes; the current price keeps updating.
  const anchor=Math.floor(now/300000)*300000-days*DAY;
  const symbolKey=[...new Set(symbols)].sort().join(',');
  const [referenceState,setReferenceState]=useState<{days:number;values:Record<string,Reference|null>}>({days,values:{}});
  const [quotes,setQuotes]=useState<Record<string,Quote>>({});
  useEffect(()=>{
    if(!active)return;
    const controller=new AbortController();
    const requested=new Set(symbolKey.split(','));
    void marketClient.cached('/ticker/24hr',10000).then(raw=>{
      if(controller.signal.aborted)return;
      const rows=parseObjectArray(raw);if(!rows)return;
      const next:Record<string,Quote>={};
      for(const item of rows){const symbol=typeof item.symbol==='string'?item.symbol:'',price=Number(item.lastPrice),closeTime=Number(item.closeTime);if(requested.has(symbol)&&Number.isFinite(price)&&price>0&&Number.isFinite(closeTime)&&Math.abs(Date.now()-closeTime)<=30000)next[symbol]={price,at:closeTime};}
      setQuotes(next);
    }).catch(()=>{});
    return()=>controller.abort();
  },[active,symbolKey,Math.floor(now/10000)]);
  useEffect(()=>{
    if(!active)return;
    const controller=new AbortController(),requested=symbolKey?symbolKey.split(','):[];
    setReferenceState(old=>old.days===days?old:{days,values:{}});
    void (async()=>{
      try{
        const allowed=await marketClient.symbols();
        let cursor=0,buffer:Record<string,Reference|null>={};
        const flush=()=>{if(controller.signal.aborted||!Object.keys(buffer).length)return;const values=buffer;buffer={};setReferenceState(old=>old.days===days?{...old,values:{...old.values,...values}}:old);};
        await Promise.all(Array.from({length:3},async()=>{
          while(cursor<requested.length&&!controller.signal.aborted){
            const symbol=requested[cursor++];if(!allowed.has(symbol))continue;
            const key=`${symbol}:${anchor}`;
            let reference=referenceCache.get(key);
            if(reference===undefined){
              try{
                const raw=await marketClient.cached(`/klines?symbol=${encodeURIComponent(symbol)}&interval=1m&endTime=${anchor-1}&limit=61`,300000,controller.signal);
                reference=accumulatedReference(parseCandles(raw,60000),anchor);
                referenceCache.set(key,reference);
                if(referenceCache.size>5000)referenceCache.delete(referenceCache.keys().next().value!);
              }catch{if(controller.signal.aborted)return;reference=null;}
            }
            if(!controller.signal.aborted){buffer[symbol]=reference??null;if(Object.keys(buffer).length>=8)flush();}
          }
        }));
        flush();
      }catch{}
    })();
    return()=>controller.abort();
  },[active,anchor,days,symbolKey]);
  return useMemo(()=>({days,anchor,now,references:referenceState.days===days?referenceState.values:{},quotes}),[days,anchor,now,referenceState,quotes]);
}

export function accumulatedColumn<T>(symbol:(row:T)=>string,snapshot:AccumulatedSnapshot):MarketColumn<T>{
  return {key:'accumulatedDays',label:`Acum. actual ${snapshot.days}d`,value:row=>accumulatedValue(snapshot,symbol(row)),render:row=>{
    const name=symbol(row),reference=snapshot.references[name],change=accumulatedValue(snapshot,name);
    const description=reference?`Referencia ${reference.price.toLocaleString('en-US',{maximumFractionDigits:8})} al ${new Date(reference.at).toLocaleString('es-CL',{timeZone:'America/Santiago',hour12:false})}. Precio actual / referencia − 1.`:'Sin vela de referencia reciente para este período.';
    return <span title={description} className={change===undefined?'text-slate-500':change>=0?'text-emerald-300':'text-rose-300'}>{change===undefined?'—':`${change>=0?'+':''}${change.toFixed(2)}%`}</span>;
  }};
}
