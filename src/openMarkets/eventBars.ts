import type { Candle } from '../utils/analysis';

/** Strict mode uses one-second candles only when every elapsed second is present. A partial sample cannot prove HIGH/LOW order. */
export function expandMinutes(bars:Candle[],seconds:Record<string,Candle[]>,symbol:string,now:number,strict=true){
  return bars.flatMap(bar=>{
    const finer=seconds[`${symbol}:${bar.time}`],expected=Math.min(60,Math.max(0,Math.floor((now-bar.time)/1000)+1));
    const complete=finer&&finer.length>=expected&&finer.slice(0,expected).every((part,index)=>part.time===bar.time+index*1000);
    const tolerance=Math.max(bar.high,bar.low)*1e-8;
    const sameExtremes=complete&&Math.max(...finer.map(part=>part.high))>=bar.high-tolerance&&Math.min(...finer.map(part=>part.low))<=bar.low+tolerance;
    return finer&&(!strict||sameExtremes)?finer:[bar];
  });
}
