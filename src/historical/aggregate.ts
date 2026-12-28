import { compactPriceRuns } from './flatRuns';
import type { Candle } from '../utils/analysis';

export function validateReportSeconds(seconds:number){
  if(!Number.isSafeInteger(seconds)||seconds<1||seconds>86400)throw new Error('El intervalo del reporte debe ser un número entero entre 1 y 86400 segundos');
}
export type ReportBucket={time:number;end:number;open?:number;high?:number;low?:number;close?:number;volume?:number;count:number;expected:number;status:string;highAt?:number;lowAt?:number;extremeOrder:string};
export function aggregateReport(bars:Candle[],ranges:{start:number;end:number}[],seconds:number,sourceSize:number,now:number):ReportBucket[]{
  validateReportSeconds(seconds);
  const merged:{start:number;end:number}[]=[];
  for(const range of [...ranges].sort((a,b)=>a.start-b.start)){
    const previous=merged.at(-1);
    if(previous&&range.start<=previous.end)previous.end=Math.max(previous.end,range.end);
    else merged.push({...range});
  }
  const unique=[...new Map(bars.map(bar=>[bar.time,bar])).values()].sort((a,b)=>a.time-b.time),out:ReportBucket[]=[];
  let cursor=0;
  for(const range of merged){
    for(let at=range.start;at<range.end&&at<=now;at+=seconds*1000){
      const end=Math.min(at+seconds*1000,range.end),availableEnd=Math.min(end,Math.floor(now/sourceSize)*sourceSize+sourceSize);
      while(cursor<unique.length&&unique[cursor].time<at)cursor++;
      const start=cursor;
      while(cursor<unique.length&&unique[cursor].time<availableEnd)cursor++;
      const sample=unique.slice(start,cursor),expected=Math.ceil((availableEnd-at)/sourceSize),count=sample.length;
      const incomplete=count<expected,ongoing=end>Math.floor(now/sourceSize)*sourceSize;
      const high=count?sample.reduce((value,bar)=>Math.max(value,bar.high),-Infinity):undefined;
      const low=count?sample.reduce((value,bar)=>Math.min(value,bar.low),Infinity):undefined;
      const highAt=sample.find(bar=>bar.high===high)?.time,lowAt=sample.find(bar=>bar.low===low)?.time;
      const extremeOrder=!count||incomplete||ongoing||sourceSize!==1000?'NO_VERIFICABLE':high===low?'SIN_VARIACIÓN':highAt===lowAt?'NO_DETERMINABLE_EN_1S':highAt!<lowAt!?'MÁX→MÍN':'MÍN→MÁX';
      out.push({time:at,end,open:sample[0]?.time===at?sample[0].open:undefined,
        high,low,highAt,lowAt,extremeOrder,
        close:sample.at(-1)?.time===availableEnd-sourceSize?sample.at(-1)!.close:undefined,
        volume:count?sample.reduce((sum,bar)=>sum+bar.volume,0):undefined,count,expected,
        status:!count?'SIN_DATOS':incomplete?(ongoing?'EN_CURSO · INCOMPLETO':'INCOMPLETO'):ongoing?'EN_CURSO':end-at<seconds*1000?'TRAMO_FINAL':'COMPLETO'});
    }
  }
  return out;
}

export function compactReportBuckets(buckets:ReportBucket[]){
  return compactPriceRuns(buckets,b=>({start:b.time,end:b.end,open:b.open,high:b.high,low:b.low,close:b.close,
    complete:b.count===b.expected&&b.expected>0&&(b.status==='COMPLETO'||b.status==='TRAMO_FINAL'),series:b.status,
    volume:b.volume,observed:b.count,expected:b.expected})).map(run=>({...run.first,end:run.last.end,close:run.last.close,
      volume:run.volume,count:run.observed,expected:run.expected,groupedRows:run.rows}));
}
