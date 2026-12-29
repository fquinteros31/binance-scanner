import type { LowBars } from './rollingLows';

export const rangeHours={'1h':1,'2h':2,'4h':4,'8h':8,'12h':12,'24h':24,'2d':48,'4d':96,'7d':168,'14d':336} as const;
export type RangePeriod=keyof typeof rangeHours;
export type PriceRange={low:number;high:number;widthPct:number;positionPct?:number;zone:'Baja'|'Media'|'Alta'|'Sobre el rango'|'Bajo el rango'|'Sin amplitud';fromLowPct:number;toHighPct:number;start:number;end:number;resolution:number;updatedAt:number};
export type PriceRanges=Partial<Record<RangePeriod,PriceRange>>;

export function priceRanges(bars:LowBars|undefined,price:number,now:number,updatedAt:number,only?:readonly RangePeriod[]):PriceRanges{
  const result:PriceRanges={};
  if(!bars||!Number.isFinite(price)||price<=0||now-updatedAt>180000)return result;
  const periods = only ? only.filter(period => Object.hasOwn(rangeHours, period)) : Object.keys(rangeHours) as RangePeriod[];
  for(const period of periods){
    const resolution=rangeHours[period]>24?3600000:300000;
    const start=Math.floor((now-rangeHours[period]*3600000)/resolution)*resolution;
    const slice=(resolution===3600000?bars.hourly??[]:bars.fast).filter(bar=>bar.time>=start&&bar.time<=now);
    if(!slice.length||slice[0].time!==start||now-slice.at(-1)!.closeTime>resolution||slice.some((bar,i)=>!Number.isFinite(bar.low)||!Number.isFinite(bar.high)||bar.low<=0||bar.high<bar.low||(i>0&&bar.time-slice[i-1].time!==resolution)))continue;
    const low=Math.min(...slice.map(bar=>bar.low)),high=Math.max(...slice.map(bar=>bar.high));
    const positionPct=high>low?(price-low)/(high-low)*100:undefined;
    const zone:PriceRange['zone']=price<low?'Bajo el rango':price>high?'Sobre el rango':positionPct===undefined?'Sin amplitud':positionPct<33.3333333333?'Baja':positionPct>66.6666666667?'Alta':'Media';
    result[period]={low,high,widthPct:(high/low-1)*100,positionPct,zone,fromLowPct:(price/low-1)*100,toHighPct:(high/price-1)*100,start,end:Math.min(slice.at(-1)!.closeTime,now),resolution,updatedAt};
  }
  return result;
}
