import type { Candle } from './analysis';
import type { Pace } from './pace';
export type EarlySetup={early:boolean;low:number;period:string;distance:number;recovery:number};
export function earlySetup(candles:Candle[]|undefined,price:number,pace:Pace|undefined,atr:number|undefined,now:number):EarlySetup|undefined{
  if(!candles?.length||!(price>0)||!atr||!pace?.updatedAt||now-pace.updatedAt>120000)return;
  const candidates:EarlySetup[]=[];
  for(const [period,minutes] of [['15m',15],['30m',30],['1h',60],['4h',240],['24h',1440]] as const){
    const start=Math.floor((now-minutes*60000)/300000)*300000;
    const rows=candles.filter(k=>k.time>=start&&k.closeTime<now);
    if(rows.length<3||rows[0].time!==start||now-rows.at(-1)!.closeTime>360000||rows.some((k,i)=>i>0&&k.time-rows[i-1].time!==300000))continue;
    let peak=rows[0].high,low=Infinity,lowIndex=-1,chosenPeak=peak;
    for(let i=1;i<rows.length;i++){if(rows[i].low<low){low=rows[i].low;lowIndex=i;chosenPeak=peak;}peak=Math.max(peak,rows[i].high);}
    if(!(chosenPeak>low)||lowIndex<0)continue;
    const fall=(chosenPeak/low-1)*100,distance=(price/low-1)*100,recovery=(price-low)/(chosenPeak-low);
    // A developed rebound cannot become early again after a small pullback.
    const developed=rows.slice(lowIndex+1).some(k=>(k.high-low)/(chosenPeak-low)>=1/3);
    const early=fall>=Math.max(1.5,atr/low*150)&&distance>=.1&&distance<3&&recovery<1/3&&!developed&&(pace.net??0)>0&&price>=rows.at(-1)!.close;
    candidates.push({early,low,period,distance,recovery});
  }
  return candidates.find(c=>c.early)??candidates[0];
}
