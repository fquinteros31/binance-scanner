import { useEffect,useState } from 'react';
import { marketClient } from '../services/market';
export type RangeSelection={date:string;start:string;end:string;revision:number};
export type RangeReading={low:number;distance:number;at:number;start:number;end:number};
export function rangeTimes(s:RangeSelection){
  const start=new Date(`${s.date}T${s.start}:00`).getTime(),end=new Date(`${s.date}T${s.end}:00`).getTime();
  return Number.isFinite(start)&&Number.isFinite(end)&&end>start&&end-start<=24*3600000?{start,end}:undefined;
}
export function useCustomRange(active:boolean,symbols:string[],prices:Map<string,number>,selection:RangeSelection){
  const [readings,setReadings]=useState<Record<string,RangeReading>>({}),[status,setStatus]=useState('');
  useEffect(()=>{
    const times=rangeTimes(selection);if(!active||!times||!selection.revision){setReadings({});return;}
    const controller=new AbortController();let cursor=0,done=0;setReadings({});setStatus(`Calculando 0/${symbols.length}`);
    Promise.all(Array.from({length:3},async()=>{while(cursor<symbols.length&&!controller.signal.aborted){const symbol=symbols[cursor++];try{
      const bars=await marketClient.candlesRange(symbol,'5m',times.start,times.end,controller.signal),valid=bars.filter(k=>k.time<times.end&&k.closeTime>=times.start);
      const price=prices.get(symbol);if(valid.length&&price&&price>0){const low=Math.min(...valid.map(k=>k.low)),at=valid.find(k=>k.low===low)!.time;setReadings(old=>({...old,[symbol]:{low,at,distance:(price/low-1)*100,...times}}));}
    }catch{}finally{done++;if(!controller.signal.aborted)setStatus(`Calculando ${done}/${symbols.length}`);}}})).then(()=>{if(!controller.signal.aborted)setStatus(`Rango calculado: ${done}/${symbols.length}`);});
    return()=>controller.abort();
  },[active,selection.revision,symbols.join(','),selection.date,selection.start,selection.end]);
  return {readings,status};
}
