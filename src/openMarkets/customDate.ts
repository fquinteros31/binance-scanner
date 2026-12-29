import { addDays,chileDate,chileOffset,chileTime,chileToUtc,datesBetween,displayDate,validChileLocal,weekday } from '../historical/time';
import { meetsMaximumDrop } from './minimumMovement';
import type { Candle } from '../utils/analysis';

export type CustomPreset='today'|'last'|'3'|'5'|'10'|'15'|'single'|'range';
export type CustomDateConfig={preset:CustomPreset;date:string;fromDate:string;toDate:string;weekdaysOnly:boolean;startTime:string;endTime:string;live?:boolean;secondsMode?:boolean;durationSeconds?:number};
export type CustomWindow={date:string;start:number;end:number;resolution?:'1m'|'1s';durationSeconds?:number};
export type CustomDay={date:string;start:number;end:number;observedEnd?:number;startPrice?:number;endPrice?:number;changePct?:number;highPrice?:number;highTime?:number;lowPrice?:number;lowTime?:number;highPct?:number;lowPct?:number;recoveryPct?:number;recoveredDropSharePct?:number;extremeOrder?:'MIN_THEN_MAX'|'MAX_THEN_MIN'|'SAME_MINUTE';volume?:number;quality:'OK'|'EN_CURSO'|'PENDIENTE'|'SIN_DATOS'|'GAP_API'|'ERROR'|'FILTRADO'};

const business=(date:string)=>{const day=weekday(date);return day>=1&&day<=5;};
export function customDates(config:CustomDateConfig,now:number):string[]{
  const today=chileDate(now);
  if(config.preset==='today')return [today];
  if(config.preset==='single')return [config.date];
  if(config.preset==='range'){
    if(!config.fromDate||!config.toDate||config.fromDate>config.toDate)throw new Error('Selecciona un rango de fechas válido.');
    const days=(Date.parse(`${config.toDate}T00:00:00Z`)-Date.parse(`${config.fromDate}T00:00:00Z`))/86400000+1;
    if(!Number.isFinite(days)||days>60)throw new Error('El rango admite hasta 60 días calendario para limitar las consultas a Binance.');
    return datesBetween(config.fromDate,config.toDate).filter(date=>!config.weekdaysOnly||business(date));
  }
  const count=config.preset==='last'?1:Number(config.preset),dates:string[]=[];
  let cursor=config.preset==='last'?addDays(today,-1):today;
  while(dates.length<count){if(business(cursor))dates.push(cursor);cursor=addDays(cursor,-1);}
  return dates.reverse();
}

export function customWindows(config:CustomDateConfig,now:number):CustomWindow[]{
  if(!/^\d{2}:\d{2}$/.test(config.startTime)||!/^\d{2}:\d{2}$/.test(config.endTime))throw new Error('Selecciona horas válidas.');
  if(config.secondsMode&&(!Number.isInteger(config.durationSeconds)||config.durationSeconds!<1||config.durationSeconds!>600))throw new Error('La duración en segundos debe estar entre 1 y 600.');
  if(config.secondsMode&&config.live)throw new Error('Desactiva «en vivo» para usar segundos.');
  const dates=customDates(config,now);
  if(!dates.length)throw new Error('No hay días hábiles en el rango elegido.');
  if(dates.some(date=>!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>chileDate(now)))throw new Error('Selecciona fechas válidas hasta hoy.');
  if(config.live){
    const date=dates[0];
    if(!validChileLocal(date,config.startTime))throw new Error(`El horario elegido no existe en Chile el ${date} por cambio de hora.`);
    return [{date,start:chileToUtc(date,config.startTime),end:Math.floor(now/60000)*60000+59999}];
  }
  return dates.map(date=>{
    if(config.secondsMode){
      if(!validChileLocal(date,config.startTime))throw new Error(`El horario elegido no existe en Chile el ${date} por cambio de hora.`);
      const start=chileToUtc(date,config.startTime);
      return {date,start,end:start+config.durationSeconds!*1000-1,resolution:'1s',durationSeconds:config.durationSeconds};
    }
    const endTime=config.endTime;
    const endDate=endTime<config.startTime?addDays(date,1):date;
    if(!validChileLocal(date,config.startTime)||!validChileLocal(endDate,endTime))throw new Error(`El horario elegido no existe en Chile el ${!validChileLocal(date,config.startTime)?date:endDate} por cambio de hora.`);
    return {date,start:chileToUtc(date,config.startTime),end:chileToUtc(endDate,endTime)+59999};
  });
}

export type CustomQuerySummary={dates:string[];precision:'1m'|'1s';hours:string;windows:number;approxBarsPerAsset:number;approxRequestsPerAsset:number;offset:string;label:string};
export function customQuerySummary(windows:CustomWindow[]):CustomQuerySummary{
  const precision=windows.some(window=>window.resolution==='1s')?'1s':'1m';
  const step=precision==='1s'?1000:60_000,chunk=precision==='1s'?60:1000;
  const lengths=windows.map(window=>precision==='1s'?(window.durationSeconds??Math.max(1,Math.round((window.end-window.start+1)/step))):Math.max(1,Math.round((window.end-window.start+1)/step)));
  const approxBarsPerAsset=lengths.reduce((sum,value)=>sum+value,0);
  const approxRequestsPerAsset=lengths.reduce((sum,value)=>sum+Math.max(1,Math.ceil(value/chunk)),0);
  const hours=precision==='1s'?`${chileTime(windows[0]?.start??0,true)} + ${windows[0]?.durationSeconds??0} s`:`${windows[0]?chileTime(windows[0].start,false):'-'}–${windows.length?chileTime(windows[windows.length-1].end,false):'-'}`;
  const offset=windows.length?chileOffset(windows[0].start):'';
  const dates=windows.map(window=>displayDate(window.date));
  const label=`${dates.join(', ')||'sin fechas'} · ${hours} (${offset}) · precisión ${precision==='1s'?'1 s':'1 min'} · ${windows.length} ventana${windows.length===1?'':'s'} · ≈${approxBarsPerAsset.toLocaleString('es-CL')} velas por activo (≈${approxRequestsPerAsset} consulta${approxRequestsPerAsset===1?'':'s'})`;
  return {dates,precision,hours,windows:windows.length,approxBarsPerAsset,approxRequestsPerAsset,offset,label};
}

export function summarizeCustomDay(window:CustomWindow,bars:Candle[],now:number):CustomDay{
  const step=window.resolution==='1s'?1000:60000;
  const observedEnd=Math.min(window.end,Math.floor(now/step)*step-1);
  if(observedEnd<window.start)return {...window,quality:'PENDIENTE'};
  const sorted=bars.filter(bar=>bar.time>=window.start&&bar.time<=observedEnd).sort((a,b)=>a.time-b.time);
  if(!sorted.length)return {...window,quality:'SIN_DATOS'};
  const first=sorted[0],last=sorted.at(-1)!;
  const complete=first.time===window.start&&last.time===Math.floor(observedEnd/step)*step&&sorted.every((bar,index)=>index===0||bar.time-sorted[index-1].time===step);
  if(!complete)return {...window,observedEnd:last.closeTime,quality:'GAP_API'};
  const high=sorted.reduce((best,bar)=>bar.high>best.high?bar:best,first),low=sorted.reduce((best,bar)=>bar.low<best.low?bar:best,first);
  const percent=(value:number)=>(value/first.open-1)*100;
  const extremeOrder=low.time<high.time?'MIN_THEN_MAX':high.time<low.time?'MAX_THEN_MIN':'SAME_MINUTE';
  return {...window,observedEnd:last.closeTime,startPrice:first.open,endPrice:last.close,changePct:percent(last.close),highPrice:high.high,highTime:high.time,lowPrice:low.low,lowTime:low.time,highPct:percent(high.high),lowPct:percent(low.low),recoveryPct:(last.close/low.low-1)*100,recoveredDropSharePct:first.open>low.low?(last.close-low.low)/(first.open-low.low)*100:undefined,extremeOrder,volume:sorted.reduce((sum,bar)=>sum+bar.volume,0),quality:observedEnd<window.end?'EN_CURSO':'OK'};
}

export function averageCustomDays(days:CustomDay[]){
  const valid=days.filter(day=>day.changePct!==undefined);
  const mean=(key:'changePct'|'highPct'|'lowPct')=>valid.length?valid.reduce((sum,day)=>sum+day[key]!,0)/valid.length:undefined;
  return {valid:valid.length,total:days.length,changePct:mean('changePct'),highPct:mean('highPct'),lowPct:mean('lowPct'),up:valid.filter(day=>(day.changePct??0)>0).length,down:valid.filter(day=>(day.changePct??0)<0).length};
}

export function averageExtremeMinute(days:CustomDay[],kind:'lowTime'|'highTime'):number|undefined{
  const minutes=days.filter(day=>day.changePct!==undefined&&day[kind]!==undefined).map(day=>{
    const [hour,minute]=chileTime(day[kind]!,false).split(':').map(Number);
    const [startHour,startMinute]=chileTime(day.start,false).split(':').map(Number);
    const clockMinute=hour*60+minute;
    return clockMinute<startHour*60+startMinute?clockMinute+1440:clockMinute;
  });
  return minutes.length?Math.round(minutes.reduce((sum,value)=>sum+value,0)/minutes.length):undefined;
}

export function shouldShowCustomRow(days:CustomDay[],thresholdPct:number,minimumRecoveryPct=0):boolean{
  if(thresholdPct===0&&minimumRecoveryPct===0)return true;
  return filterCustomDays(days,thresholdPct,minimumRecoveryPct).some(day=>day.changePct!==undefined);
}

// Keep every selected date, but exclude nonmatching days from all derived metrics.
export function filterCustomDays(days:CustomDay[],thresholdPct:number,minimumRecoveryPct=0):CustomDay[]{
  if(thresholdPct===0&&minimumRecoveryPct===0)return days;
  return days.map(day=>day.changePct===undefined||(meetsMaximumDrop(day,thresholdPct)&&
    (minimumRecoveryPct===0||Number.isFinite(minimumRecoveryPct)&&minimumRecoveryPct>0&&day.recoveryPct!==undefined&&Number.isFinite(day.recoveryPct)&&day.recoveryPct+1e-9>=minimumRecoveryPct))?day:{
    date:day.date,start:day.start,end:day.end,quality:'FILTRADO'
  });
}
