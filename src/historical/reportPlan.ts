import { reportPartLabel } from './markdownSize';
import { validateReportSeconds } from './aggregate';
import type { Catalog } from '../bstocks/catalog';
import type { SummaryHours } from './types';
import { defaultDayFilter,filteredRollingRanges,matchesReportDay } from './dayFilter';
import type { HistoricalDayFilter } from './types';
import type { GeneratedHistoricalFile,HistoricalConfig,HistoricalReportType,HistoricalTimeRange,OpeningEndTime } from './types';
import { addDays,chileDate,chileToUtc,compactChileHour,compactDate,datesBetween,validChileLocal,weekday } from './time';
import { cryptoProxySymbols } from './cryptoProxies';
import { candleSizes } from './binance';
import { selectedSummaryBlockHours,summaryWindows } from './compactSummary';

export type Part={summaryHours?:SummaryHours[];summaryMode?:'recent'|'blocks';assetGroup?:string[];dayFilter?:HistoricalDayFilter;bstocksIntervalSeconds?:number;type:HistoricalReportType;start:string;end:string;number:number|string;total:number;symbol?:string;weekends?:string[];rollingStart?:number;rollingEnd?:number;openingStartTime?:string;openingEndTime?:OpeningEndTime;bstocksTimeRanges?:HistoricalTimeRange[]};
const title={bstocks_summary:'bStocks · resumen rápido por bloques',bstocks:'Reporte general de bStocks',bstocks_daily:'bStocks · resumen diario 10:30–10:29 (Chile)',bstocks_opening:'bStocks 10:30 segundo a segundo',crypto:'Reporte crypto + crypto proxies',weekend:'Reporte de fines de semana'};
const slug={bstocks_summary:'bstocks_resumen_rapido',bstocks:'bstocks',bstocks_daily:'bstocks_resumen_diario_1030_1029',bstocks_opening:'bstocks_1030_1s',crypto:'crypto',weekend:'fin_de_semana'};
export const partTitle=(part:Part)=>part.type==='bstocks_opening'?`bStocks ${part.openingStartTime??'10:30'}–${part.openingEndTime??'10:35'}${(part.openingEndTime??'10:35')<(part.openingStartTime??'10:30')?' del día siguiente':''} segundo a segundo`:part.type==='bstocks'?`${title.bstocks} · OHLC ${part.bstocksIntervalSeconds??15}s`:title[part.type];
const partSlug=(part:Part)=>part.type==='bstocks_opening'?`bstocks_${(part.openingStartTime??'10:30').replace(':','')}_${(part.openingEndTime??'10:35').replace(':','')}_1s`:part.type==='bstocks'?`bstocks_${part.bstocksIntervalSeconds??15}s`:slug[part.type];
export function validateOpeningEndTime(time:string,startTime='10:30'){
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime))throw new Error('Ingresa una hora inicial válida para el reporte segundo a segundo (HH:mm)');
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time??''))throw new Error('Ingresa una hora final válida para el reporte segundo a segundo (HH:mm)');
  if(time===startTime)throw new Error('La hora final del reporte segundo a segundo debe ser distinta de la hora inicial');
}

function normalRange(config:HistoricalConfig,now:number,opening=false){if(config.periodDays==='4h'||config.periodDays==='16h')throw new Error('Período por horas no válido en rango diario');const end=config.periodDays==='custom'?config.end:opening&&now<chileToUtc(chileDate(now),'10:30')?addDays(chileDate(now),-1):chileDate(now),start=config.periodDays==='custom'?config.start:addDays(end,-config.periodDays+1);if(!start||!end||start>end)throw new Error('El rango de fechas no es válido');return {start,end};}
function latestFriday(now:number){let date=chileDate(now);while(weekday(date)!==5)date=addDays(date,-1);return date;}
const rollingPart=(type:HistoricalReportType,now:number,hours:4|16):Part=>{const rollingEnd=Math.floor(now/60000)*60000-60000,rollingStart=rollingEnd-(hours*60-1)*60000;return {type,start:chileDate(rollingStart),end:chileDate(rollingEnd),number:1,total:1,rollingStart,rollingEnd};};
function reportSymbols(type:HistoricalReportType,symbols:readonly string[],config:HistoricalConfig):string[]{
  const values=[...symbols];
  if(type==='crypto'||type==='weekend'){
    if(config.includeBTC)values.push('BTCUSDT');
    if(config.includeETH)values.push('ETHUSDT');
  }
  return [...new Set(values.map(s=>s.toUpperCase().replace(/[^A-Z0-9]/g,'')).filter(s=>/^[A-Z0-9]+USDT$/.test(s)))];
}
export function reportParts(config:HistoricalConfig,now:number,_legacySymbolDays?:number):Part[]{
  if(config.dayFilters&&(typeof config.dayFilters!=='object'||Array.isArray(config.dayFilters)||Object.values(config.dayFilters).some(filter=>!['all','weekdays','weekends'].includes(filter))))throw new Error('Filtro de días no válido');
  if(config.types.includes('bstocks_summary')){
    const hours=[selectedSummaryBlockHours(config)];
    if(config.periodDays==='4h'||config.periodDays==='16h')throw new Error('Selecciona una cantidad de días o un rango de fechas para el resumen por bloques');
    const part:Part={type:'bstocks_summary',...normalRange(config,now),number:1,total:1,summaryHours:hours,summaryMode:'blocks',dayFilter:config.dayFilters?.bstocks_summary??'all'};
    const rest=config.types.filter(type=>type!=='bstocks_summary');
    return [...(summaryWindows(part,now).some(window=>filteredRollingRanges(window.start,window.end-1,part.dayFilter!).length)?[part]:[]),...(rest.length?reportParts({...config,types:rest},now):[])];
  }
  if(!config.allAssets&&config.separateBySymbol){
    return config.types.flatMap(type=>reportSymbols(type,config.symbols,config).flatMap(symbol=>
      reportParts({...config,types:[type],symbols:[symbol],separateBySymbol:false,includeBTC:false,includeETH:false},now)
        .map(part=>({...part,symbol}))));
  }
  const out:Part[]=[];
  if(config.types.includes('bstocks'))validateReportSeconds(config.bstocksIntervalSeconds??15);
  if(config.types.includes('bstocks_opening'))validateOpeningEndTime(config.openingEndTime,config.openingStartTime);
  for(const type of config.types){
    if(type==='weekend'){
      if(config.weekends==='4h'||config.weekends==='16h'){
        out.push(rollingPart(type,now,config.weekends==='4h'?4:16));continue;
      }
      let fridays:string[]=[];
      if(config.weekends==='custom'){
        if(!config.start||!config.end||config.start>config.end)throw new Error('El rango personalizado no es v\u00e1lido');
        fridays=datesBetween(config.start,config.end).filter(d=>weekday(d)===5);
      }else{
        const last=latestFriday(now),count=Number(config.weekends);
        fridays=Array.from({length:count},(_,i)=>addDays(last,-7*(count-1-i)));
      }
      if(fridays.length)out.push({type,start:fridays[0],end:addDays(fridays.at(-1)!,2),number:1,total:1,weekends:fridays});
      continue;
    }
    if(config.periodDays==='4h'||config.periodDays==='16h'){
      if(type==='bstocks_daily')throw new Error('El resumen diario 1d requiere un per\u00edodo expresado en d\u00edas');
      if(type==='bstocks_opening')throw new Error('El reporte bStocks segundo a segundo requiere un per\u00edodo expresado en d\u00edas');
      out.push({...rollingPart(type,now,config.periodDays==='4h'?4:16),bstocksIntervalSeconds:type==='bstocks'?(config.bstocksIntervalSeconds??15):undefined});continue;
    }
    const range=normalRange(config,now,type==='bstocks_daily');
    out.push({type,start:range.start,end:range.end,number:1,total:1,
      openingEndTime:type==='bstocks_opening'?config.openingEndTime:undefined,
      openingStartTime:type==='bstocks_opening'?config.openingStartTime:undefined,
      bstocksIntervalSeconds:type==='bstocks'?(config.bstocksIntervalSeconds??15):undefined,
      bstocksTimeRanges:type==='bstocks'?config.bstocksTimeRanges:undefined,
    });
  }
  for(const part of out){
    if(config.dayFilters?.[part.type])part.dayFilter=config.dayFilters[part.type];
    if(part.type==='bstocks'&&part.rollingStart===undefined)
      for(const date of selectedDates(part))bstocksReportWindows(date,part.bstocksTimeRanges);
  }
  const filtered=out.filter(part=>part.type==='weekend'||(part.rollingStart!==undefined&&part.rollingEnd!==undefined?filteredRollingRanges(part.rollingStart,part.rollingEnd,part.dayFilter??'all').length>0:selectedDates(part).length>0));
  if(config.dayFilters)for(const type of config.types){const group=filtered.filter(part=>part.type===type);group.forEach((part,index)=>{part.number=index+1;part.total=group.length;});}
  return filtered;
}
export const selectedDates=(part:Part):string[]=>datesBetween(part.start,part.end).filter(date=>matchesReportDay(date,part.dayFilter??defaultDayFilter(part.type)));
export function requestedAssets(type:HistoricalReportType,config:HistoricalConfig,catalog:Catalog):string[]{
  const chosen=config.allAssets?(type==='crypto'?cryptoProxySymbols:catalog.assets.map(a=>a.symbol)):config.symbols;
  return reportSymbols(type,chosen,config);
}
export function dailyReportWindow(type:'bstocks'|'bstocks_opening'|'crypto',date:string,openingEndTime:OpeningEndTime='10:35',openingStartTime='10:30'){
  if(type==='bstocks_opening'){
    validateOpeningEndTime(openingEndTime,openingStartTime);
    const endDate=openingEndTime<openingStartTime?addDays(date,1):date;
    if(!validChileLocal(date,openingStartTime))throw new Error('La hora inicial no existe en America/Santiago por el cambio de hora');
    if(!validChileLocal(endDate,openingEndTime))throw new Error('La hora final no existe en America/Santiago por el cambio de hora');
    return {start:chileToUtc(date,openingStartTime),end:chileToUtc(endDate,openingEndTime)-1000,resolution:'1s' as const};
  }
  const startTime='04:30';
  const endTime=type==='bstocks'?'18:00':'10:29';
  return {start:chileToUtc(date,startTime),end:chileToUtc(date,endTime),resolution:'1m' as const};
}
export function bstocksReportWindows(date:string,ranges:HistoricalTimeRange[]=[{start:'04:30',end:'18:00'}]){
  if(!ranges.length)throw new Error('Agrega al menos un horario para el reporte general de bStocks');
  return ranges.map(range=>{
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(range.start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(range.end))throw new Error('Los horarios de bStocks deben tener formato HH:mm');
    const endDate=range.end<range.start?addDays(date,1):date;
    if(!validChileLocal(date,range.start)||!validChileLocal(endDate,range.end))throw new Error(`El horario ${date} ${range.start} → ${endDate} ${range.end} no existe en America/Santiago por el cambio de hora`);
    return {start:chileToUtc(date,range.start),end:chileToUtc(endDate,range.end),resolution:'1m' as const};
  });
}
export function uncoveredRanges(start:number,end:number,size:number,covered:Array<{start:number;end:number}>){const gaps:{start:number;end:number}[]=[];let cursor=start;for(const segment of [...covered].sort((a,b)=>a.start-b.start)){if(segment.end<cursor||segment.start>end)continue;if(segment.start>cursor)gaps.push({start:cursor,end:Math.min(end,segment.start-size)});cursor=Math.max(cursor,segment.end+size);if(cursor>end)break;}if(cursor<=end)gaps.push({start:cursor,end});return gaps.filter(g=>g.start<=g.end);}
export type Resolution=keyof typeof candleSizes;
export function uniqueExpectedRanges(resolution:Resolution,input:Array<{start:number;end:number}>){const size=candleSizes[resolution],ranges=[...input].sort((a,b)=>a.start-b.start);let total=0,start:number|undefined,end:number|undefined;for(const range of ranges){if(start===undefined||end===undefined){start=range.start;end=range.end;}else if(range.start<=end+size)end=Math.max(end,range.end);else{total+=Math.floor((end-start)/size)+1;start=range.start;end=range.end;}}return start===undefined||end===undefined?0:total+Math.floor((end-start)/size)+1;}
export function historicalFileInfo(part:Part,now:number,label=reportPartLabel(Number(part.number))):Omit<GeneratedHistoricalFile,'content'>{const name=`${part.symbol?`${part.symbol}_`:''}reporte_${partSlug(part)}_${compactDate(part.start)}_${compactDate(part.end)}_${compactChileHour(now)}_parte_${label}.md`;return {name,title:`${part.symbol?`${part.symbol} · `:''}${partTitle(part)} — Parte ${label}`,start:part.start,end:part.end,generatedAt:now};}
export type PersistentReportJob={id:string;part:Part;assets:string[];file:Omit<GeneratedHistoricalFile,'content'>};
export function persistentReportPlan(config:HistoricalConfig,catalog:Catalog,now:number):PersistentReportJob[]{
  if(!config.types.length)throw new Error('Selecciona al menos un tipo de reporte');
  const parts=reportParts(config,now);
  const groups=new Map<string,Part[]>();
  for(const part of parts){const key=`${part.type}:${part.symbol??''}`,group=groups.get(key)??[];group.push(part);groups.set(key,group);}
  for(const group of groups.values())group.forEach((part,index)=>{part.number=index+1;part.total=group.length;});
  const jobs=parts.map((part,index)=>({id:`reporte-${String(index+1).padStart(5,'0')}`,part,assets:part.assetGroup??(part.symbol?[part.symbol]:requestedAssets(part.type,config,catalog)),file:historicalFileInfo(part,now)}));
  if(!jobs.length||jobs.some(job=>!job.assets.length))throw new Error('No hay activos o fechas que coincidan con los filtros de días');
  return jobs;
}
