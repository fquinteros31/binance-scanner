import type { Candle } from '../utils/analysis';

export type SessionMetrics={startPrice:number;currentPrice:number;highPrice:number;highTime:number;lowPrice:number;lowTime:number;changePct:number;highPct:number;lowPct:number;recoveryPct:number;belowHighPct:number};
const percent=(price:number,base:number)=>(price/base-1)*100;

export function evaluateSessionMetrics(bars:Candle[],currentPrice:number,start:number,end:number):SessionMetrics|undefined{
  if(!(currentPrice>0)||!Number.isFinite(currentPrice))return;
  const session=bars.filter(bar=>bar.time>=start&&bar.time<=end&&bar.open>0&&bar.high>=bar.open&&bar.low>0).sort((a,b)=>a.time-b.time);
  if(!session.length)return;
  const first=session[0],high=session.reduce((best,bar)=>bar.high>best.high?bar:best,first),low=session.reduce((best,bar)=>bar.low<best.low?bar:best,first);
  return {startPrice:first.open,currentPrice,highPrice:high.high,highTime:high.time,lowPrice:low.low,lowTime:low.time,
    changePct:percent(currentPrice,first.open),highPct:percent(high.high,first.open),lowPct:percent(low.low,first.open),
    recoveryPct:percent(currentPrice,low.low),belowHighPct:percent(currentPrice,high.high)};
}

export type SortDirection='asc'|'desc';
export type SortValue=number|string|undefined|null;
export function compareSortValues(a:SortValue,b:SortValue,direction:SortDirection){
  const missing=(value:SortValue)=>value===undefined||value===null||typeof value==='number'&&!Number.isFinite(value)||value==='N/A'||value==='-'||value==='NULL';
  if(missing(a))return missing(b)?0:1;
  if(missing(b))return -1;
  const diff=typeof a==='number'&&typeof b==='number'?a-b:String(a).localeCompare(String(b));
  return direction==='asc'?diff:-diff;
}
