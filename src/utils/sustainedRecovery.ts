import type { Candle } from './analysis';
import type { Pace } from './pace';
export type RecoveryReading={score:number;label:string;period:string;fall:number;distance:number;recovered:number;low:number;lowAt:number;declineRatio:number;contextRed:boolean;fresh:boolean};
const periods=[['4h',240],['8h',480],['12h',720],['24h',1440],['2d',2880],['4d',5760],['7d',10080],['14d',20160]] as const;
export function sustainedRecovery(bars:{fast?:Candle[];hourly?:Candle[]}|undefined,price:number,pace:Pace|undefined,atr:number|undefined,now:number):RecoveryReading|undefined{
  if(!bars||!(price>0)||!atr)return;
  const fast=(bars.fast??[]).filter(k=>k.closeTime<now),hourly=(bars.hourly??[]).filter(k=>k.closeTime<now),results:RecoveryReading[]=[];
  const redContext=[240,480,720].map(minutes=>{const start=fast.find(k=>k.closeTime>=now-minutes*60000);return start?(price/start.open-1)*100:undefined;});
  const contextRed=redContext.every(v=>v!==undefined&&v<=0);
  for(const [period,minutes] of periods){
    const source=(minutes<=1440?fast:hourly).filter(k=>k.closeTime>=now-minutes*60000);
    const resolution=minutes<=1440?300000:3600000,required=Math.floor(minutes*60000/resolution);
    if(source.length<Math.min(required,6)||now-source.at(-1)!.closeTime>resolution*2||source.some((k,i)=>i>0&&k.time-source[i-1].time!==resolution))continue;
    let peak=source[0].high,runningPeakIndex=0,peakIndex=0,low=Infinity,lowIndex=-1,peakBefore=peak;
    for(let i=1;i<source.length;i++){if(source[i].low<low){low=source[i].low;lowIndex=i;peakBefore=peak;peakIndex=runningPeakIndex;}if(source[i].high>peak){peak=source[i].high;runningPeakIndex=i;}}
    if(lowIndex<=peakIndex||!(peakBefore>low))continue;
    const fall=(1-low/peakBefore)*100,distance=(price/low-1)*100,recovered=(price-low)/(peakBefore-low);
    const descent=source.slice(peakIndex,lowIndex+1),declines=descent.slice(1).filter((k,i)=>k.close<descent[i].close).length,declineRatio=descent.length>1?declines/(descent.length-1):0;
    const turning=pace?.updatedAt!==undefined&&now-pace.updatedAt<=120000&&(pace.trendNet??pace.net??0)>0&&price>=source.at(-1)!.close;
    const sufficient=fall>=Math.max(2,atr/low*200),early=distance<5&&recovered<.45;
    let score=Math.round(Math.max(0,Math.min(100,(sufficient?25:0)+declineRatio*25+(contextRed?15:0)+(turning?25:0)+(early?10:0))));
    const label=!sufficient?'Caída pequeña':declineRatio<.55?'Caída irregular':recovered>=.65||distance>=8?'Recuperación avanzada':!turning?'Esperar giro':score>=75?'Recuperación iniciando':'Recuperación débil';
    if(label==='Recuperación avanzada')score=Math.min(score,45);
    results.push({score,label,period,fall,distance,recovered,low,lowAt:source[lowIndex].time,declineRatio,contextRed,fresh:now-source.at(-1)!.closeTime<=resolution*2});
  }
  return results.sort((a,b)=>b.score-a.score||b.fall-a.fall)[0];
}
