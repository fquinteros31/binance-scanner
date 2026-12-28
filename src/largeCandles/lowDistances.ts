import type { Candle } from '../utils/analysis';

export const lowDistanceWindows=[{label:'7d',days:7},{label:'14d',days:14},{label:'1M',days:30},{label:'3M',days:90},{label:'6M',days:180}] as const;
export type LowDistanceLabel=typeof lowDistanceWindows[number]['label'];
export type LowDistance={distance:number;low:number;at:number};
export type CoinLowDistances={price:number;at:number;windows:Partial<Record<LowDistanceLabel,LowDistance>>};
export const lowDistanceHeaders=lowDistanceWindows.map(window=>`Dist. mín. ${window.label}`);

const DAY=86400000;
// Trailing windows over daily candles. A window is omitted when the daily
// coverage does not start near the window start or has gaps, so a recently
// listed coin simply shows '—' for the longer windows. The current price
// itself is a candidate low, mirroring rollingLows in the live scanner.
export function lowDistancesFromDaily(bars:Candle[],price:number,now:number):CoinLowDistances|undefined{
  if(!(price>0)||!Number.isFinite(price)||!Number.isFinite(now))return;
  const sorted=[...new Map(bars.filter(bar=>bar.low>0&&Number.isFinite(bar.low)&&bar.time<=now).map(bar=>[Math.floor(bar.time/DAY)*DAY,bar])).values()].sort((a,b)=>a.time-b.time);
  if(!sorted.length)return;
  const windows:CoinLowDistances['windows']={};
  for(const {label,days} of lowDistanceWindows){
    const start=now-days*DAY,included=sorted.filter(bar=>bar.closeTime>start);
    if(!included.length||included[0].time>start+DAY)continue;
    if(included.some((bar,index)=>index>0&&bar.time-included[index-1].time!==DAY))continue;
    const lowest=included.reduce((a,b)=>b.low<=a.low?b:a),low=Math.min(lowest.low,price);
    windows[label]={distance:(price/low-1)*100,low,at:price<lowest.low?now:lowest.time};
  }
  return {price,at:now,windows};
}
