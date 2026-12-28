import type { Candle } from './analysis';
import { rollingBase } from './analysis';
export type Mood='Al alza'|'Neutro'|'En baja';
export function btcMood(candles:Candle[],now:number){
  const closed=candles.filter(k=>k.closeTime<now),last=closed.at(-1);
  if(!last||now-last.closeTime>360000)return;
  const sample=closed.slice(-49);
  if(sample.length<49||sample.some((k,i)=>i>0&&k.time-sample[i-1].time!==300000))return;
  const base1=rollingBase(closed,last.closeTime,60,300000),base4=rollingBase(closed,last.closeTime,240,300000);
  if(!base1||!base4)return;
  const hour=(last.close/base1-1)*100,fourHours=(last.close/base4-1)*100;
  return {mood:(hour>.3?'Al alza':hour<-.3?'En baja':'Neutro') as Mood,hour,fourHours,at:last.closeTime};
}
export function basketMood(changes:number[],total:number,at:number){
  const values=changes.filter(Number.isFinite).sort((a,b)=>a-b),n=values.length;
  if(n<5||n<total*.6)return;
  const middle=Math.floor(n/2),median=n%2?values[middle]:(values[middle-1]+values[middle])/2;
  const rising=values.filter(v=>v>.3).length,falling=values.filter(v=>v<-.3).length;
  const mood:Mood=median>.3&&rising/n>=.6?'Al alza':median<-.3&&falling/n>=.6?'En baja':'Neutro';
  return {mood,median,rising,falling,flat:n-rising-falling,count:n,total,at};
}
