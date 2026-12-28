import type { Candle } from '../utils/analysis';
import { chileDate,chileTime,utcLabel } from './time';

type Sample={start:number;end:number;open?:number;high?:number;low?:number;close?:number;complete:boolean;series?:string;volume?:number;quoteVolume?:number;observed?:number;expected?:number};
export type PriceRun<T>={first:T;last:T;rows:number;volume?:number;quoteVolume?:number;observed:number;expected:number};
const flat=(sample:Sample)=>sample.complete&&Number.isFinite(sample.open)&&sample.open!>0&&
  sample.open===sample.high&&sample.open===sample.low&&sample.open===sample.close&&sample.end>sample.start;
const sum=(a:number|undefined,b:number|undefined)=>a===undefined||b===undefined?undefined:a+b;

// Exact OHLC equality is required: matching closes alone can hide a round trip.
export function compactPriceRuns<T>(items:T[],sample:(item:T)=>Sample):PriceRun<T>[] {
  const runs:PriceRun<T>[]=[];let previous:Sample|undefined;
  for(const item of items){
    const current=sample(item),run=runs.at(-1);
    if(run&&previous&&flat(previous)&&flat(current)&&previous.end===current.start&&
      previous.open===current.open&&previous.series===current.series){
      run.last=item;run.rows++;run.volume=sum(run.volume,current.volume);run.quoteVolume=sum(run.quoteVolume,current.quoteVolume);
      run.observed+=current.observed??1;run.expected+=current.expected??1;
    }else runs.push({first:item,last:item,rows:1,volume:current.volume,quoteVolume:current.quoteVolume,observed:current.observed??1,expected:current.expected??1});
    previous=current;
  }
  return runs;
}

export const flatRunState=(rows:number)=>rows>1?`SIN_MOVIMIENTO × ${rows}`:'INDIVIDUAL';
export function compactCandleRuns(bars:Candle[],step:number,now:number){
  return compactPriceRuns(bars,bar=>({start:bar.time,end:bar.closeTime+1,open:bar.open,high:bar.high,low:bar.low,close:bar.close,
    complete:bar.closeTime===bar.time+step-1&&bar.closeTime<now,series:String(step),volume:bar.volume,quoteVolume:bar.quoteVolume}));
}
export const candleRunHeader=[
  '| Fecha | Hora CLT/CLST | Hora UTC | Open | High | Low | Close | Volumen | Fin exclusivo Chile | Fin exclusivo UTC | Filas originales | Agrupación |',
  '|---|---|---|---:|---:|---:|---:|---:|---|---|---:|---|',
];
export function compactCandleRows(bars:Candle[],step:number,now:number):string[]{
  return compactCandleRuns(bars,step,now).map(run=>{
    const first=run.first,end=run.last.closeTime+1;
    return `| ${chileDate(first.time)} | ${chileTime(first.time)} | ${utcLabel(first.time)} | ${first.open} | ${first.high} | ${first.low} | ${run.last.close} | ${run.volume} | ${chileDate(end)} ${chileTime(end)} | ${utcLabel(end)} | ${run.rows} | ${flatRunState(run.rows)} |`;
  });
}

export const flatRunExplanation='Compactación automática: solo se agrupan intervalos consecutivos completos con Open = High = Low = Close al mismo precio exacto. Se indican inicio, fin exclusivo y cantidad de filas originales; los volúmenes y la cobertura se suman. Los huecos, datos incompletos y movimientos que regresan al mismo precio permanecen separados; se conservan los máximos y mínimos intrabar. Las referencias horarias aisladas no prueban que el precio permaneciera quieto entre ellas.';
