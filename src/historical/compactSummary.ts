import { compactPriceRuns } from './flatRuns';
import type { Candle } from '../utils/analysis';
import { filteredRollingRanges,matchesReportDay,reportDayStart } from './dayFilter';
import { addDays,chileDate,chileOffset,chileTime,datesBetween } from './time';
import type { HistoricalConfig,HistoricalDayFilter,SummaryHours } from './types';

export const summaryHours:SummaryHours[]=Array.from({length:24},(_,i)=>i+1);
export type SummaryWindow={hours:SummaryHours;start:number;end:number;partial:boolean};
export type SummarySelection={start:string;end:string;summaryHours?:SummaryHours[];summaryMode?:'recent'|'blocks';dayFilter?:HistoricalDayFilter;rollingStart?:number;rollingEnd?:number};
export function selectedSummaryHours(hours:SummaryHours[]=[4]):SummaryHours[]{
  if(!Array.isArray(hours)||!hours.length||hours.length>24||new Set(hours).size!==hours.length||hours.some(h=>!Number.isInteger(h)||!summaryHours.includes(h)))throw new Error('Selecciona ventanas de resumen válidas entre 1 y 24 horas');
  return [...hours].sort((a,b)=>a-b);
}
export function selectedSummaryBlockHours(config:Pick<HistoricalConfig,'summaryBlockHours'|'summaryHours'>):number{
  const hours=config.summaryBlockHours??config.summaryHours?.[0]??4;
  if(!Number.isInteger(hours)||hours<1||hours>24)throw new Error('La duración del bloque debe ser un número entero entre 1 y 24 horas');
  return hours;
}
export function summaryWindows(selection:SummarySelection,now:number):SummaryWindow[]{
  const hours=selectedSummaryHours(selection.summaryHours),closedEnd=Math.floor(now/60000)*60000;
  // Retain support for already persisted jobs; all new reports use dated blocks.
  if(selection.summaryMode==='recent')return hours.map(h=>({hours:h,start:closedEnd-h*3600000,end:closedEnd,partial:false}));
  const windows:SummaryWindow[]=[];
  const dates=datesBetween(selection.start,selection.end).filter(date=>matchesReportDay(date,selection.dayFilter??'all'));
  for(const date of dates){
    const start=selection.rollingStart??reportDayStart(date),end=selection.rollingEnd!==undefined?selection.rollingEnd+60000:reportDayStart(addDays(date,1));
    // Rolling ranges already contain all selected dates; emit them once.
    if(selection.rollingStart!==undefined&&date!==dates[0])continue;
    for(const h of hours)for(let at=start;at<Math.min(end,closedEnd);at+=h*3600000){
      const intended=Math.min(end,at+h*3600000),until=Math.min(intended,closedEnd);
      windows.push({hours:h,start:at,end:until,partial:until-at<h*3600000});
    }
  }
  return windows.sort((a,b)=>a.hours-b.hours||a.start-b.start);
}
const price=(value:number|undefined)=>value===undefined?'-':String(value);
const percent=(value:number|undefined,base:number|undefined)=>value===undefined||base===undefined||base<=0?'-':`${((value/base-1)*100).toFixed(2)}%`;
const clock=(at:number)=>`${chileDate(at)} ${chileTime(at,false)} (${chileOffset(at)})`;
export const compactSummaryHeader=[
  '### Resumen por ventana',
  '| Ventana | Inicio Chile | Fin exclusivo Chile | Estado | Cobertura 1m | Apertura | Máximo | Mínimo | Cierre | Variación % | Máx. subida % | Máx. caída % | Desde mínimo % | Primer máximo (1m) | Primer mínimo (1m) | Volumen USDT | Bloques originales |',
  '|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---:|---:|',
];
export function compactSummaryRows(bars:Candle[],selection:SummarySelection,now:number):string[]{
  const unique=[...new Map(bars.map(bar=>[bar.time,bar])).values()].sort((a,b)=>a.time-b.time);
  const lowerBound=(time:number)=>{let left=0,right=unique.length;while(left<right){const mid=(left+right)>>>1;if(unique[mid].time<time)left=mid+1;else right=mid;}return left;};
  const summaries=summaryWindows(selection,now).map(window=>{
    const ranges=filteredRollingRanges(window.start,window.end-1,selection.dayFilter??'all');
    const expected=ranges.reduce((sum,r)=>sum+Math.floor((r.end-r.start+1)/60000),0);
    const rows=unique.slice(lowerBound(window.start),lowerBound(window.end)).filter(bar=>bar.closeTime<window.end&&ranges.some(r=>bar.time>=r.start&&bar.time<=r.end));
    const filtered=expected<(window.end-window.start)/60000;
    if(!expected)return undefined;
    const complete=rows.length===expected;
    const state=!rows.length?'SIN_DATOS':!complete?'INCOMPLETO':window.partial?'TRAMO_PARCIAL':'COMPLETO';
    const open=rows[0]?.time===ranges[0]?.start?rows[0].open:undefined;
    const close=rows.at(-1)?.close;
    const high=rows.length?rows.reduce((a,b)=>b.high>a.high?b:a):undefined;
    const low=rows.length?rows.reduce((a,b)=>b.low<a.low?b:a):undefined;
    const volume=rows.length?rows.reduce((sum,bar)=>sum+bar.quoteVolume,0):undefined;
    return {start:window.start,end:window.end,open,high:high?.high,low:low?.low,close,complete:complete&&!filtered&&!window.partial,
      series:String(window.hours),quoteVolume:volume,observed:rows.length,expected,
      columns:[`${window.hours}h`,clock(window.start),clock(window.end),state+(filtered?' · DÍAS FILTRADOS':''),`${rows.length}/${expected}`,price(open),price(high?.high),price(low?.low),price(close),percent(close,open),percent(high?.high,open),percent(low?.low,open),percent(close,low?.low),high?clock(high.time):'-',low?clock(low.time):'-',price(volume)]};
  }).filter((row):row is NonNullable<typeof row>=>row!==undefined);
  return compactPriceRuns(summaries,row=>row).map(run=>{
    const columns=[...run.first.columns];
    if(run.rows>1){columns[0]+=` × ${run.rows}`;columns[2]=clock(run.last.end);columns[3]+=` · SIN_MOVIMIENTO × ${run.rows}`;columns[4]=`${run.observed}/${run.expected}`;columns[15]=price(run.quoteVolume);}
    return '| '+[...columns,String(run.rows)].join(' | ')+' |';
  });
}
