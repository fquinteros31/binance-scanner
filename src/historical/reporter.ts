import { candleRunHeader,compactCandleRows,flatRunExplanation } from './flatRuns';
import { MarkdownSizeWriter,reportPartLabel } from './markdownSize';
import { aggregateReport,compactReportBuckets,validateReportSeconds } from './aggregate';
import type { Catalog } from '../bstocks/catalog';
import type { Candle } from '../utils/analysis';
import { marketClient } from '../services/market';
import { candleSizes,historicalCandles } from './binance';
import { dailySummaryRows,openingDayWindow } from './dailySummary';
import { compactSummaryHeader,compactSummaryRows,selectedSummaryBlockHours,summaryWindows } from './compactSummary';
import type { SummaryHours } from './types';
import { dayFilterLabels,defaultDayFilter,filteredRollingRanges,matchesReportDay } from './dayFilter';
import type { HistoricalDayFilter } from './types';
import type { GeneratedHistoricalFile,HistoricalConfig,HistoricalProgress,HistoricalReportType,HistoricalTimeRange,OpeningEndTime } from './types';
import { addDays,chileDate,chileOffset,chileTime,chileToUtc,compactChileHour,compactDate,datesBetween,displayDate,utcLabel,validChileLocal,weekday } from './time';
import { cryptoProxyMetadata,cryptoProxySymbols } from './cryptoProxies';

type Part={summaryHours?:SummaryHours[];summaryMode?:'recent'|'blocks';assetGroup?:string[];dayFilter?:HistoricalDayFilter;bstocksIntervalSeconds?:number;type:HistoricalReportType;start:string;end:string;number:number|string;total:number;symbol?:string;weekends?:string[];rollingStart?:number;rollingEnd?:number;openingStartTime?:string;openingEndTime?:OpeningEndTime;bstocksTimeRanges?:HistoricalTimeRange[]};
type Resolution=keyof typeof candleSizes;
type Dataset={symbol:string;resolution:Resolution;bars:Candle[];expected:number;expectedEnd:number;requestedStart:number;requestedEnd:number;ongoing:boolean;errors:string[];auxiliary?:boolean;invalidLocal?:boolean};
type Collected={minutes:Dataset[];seconds:Dataset[]};
type CachedSegment={start:number;end:number;bars:Candle[];error?:string};
type SpotQuote={price:string;observedAt:number};
const refs={bstocks:['02:00','04:30','10:00','10:30','10:35','10:45','11:30','12:30','12:45','13:00','13:20','16:00','17:00','22:00','22:30','22:45'],crypto:['00:00','00:30','04:40','05:00','06:00','08:00','10:00','10:30','13:00','14:00','15:00','16:00','17:00','20:30','23:00'],friday:['10:30','13:00','15:00','16:00','17:00','18:00','20:00','22:00'],saturday:['00:00','01:00','02:00','04:00','08:00','12:00','16:00','20:00'],sunday:['00:00','01:00','02:00','04:00','08:00','12:00','16:00','20:00','23:00'],monday:['00:00','05:00','08:00','10:00','10:30','13:00']};
const title={bstocks_summary:'bStocks · resumen rápido por bloques',bstocks:'Reporte general de bStocks',bstocks_daily:'bStocks · resumen diario 10:30–10:29 (Chile)',bstocks_opening:'bStocks 10:30 segundo a segundo',crypto:'Reporte crypto + crypto proxies',weekend:'Reporte de fines de semana'};
const slug={bstocks_summary:'bstocks_resumen_rapido',bstocks:'bstocks',bstocks_daily:'bstocks_resumen_diario_1030_1029',bstocks_opening:'bstocks_1030_1s',crypto:'crypto',weekend:'fin_de_semana'};
const partTitle=(part:Part)=>part.type==='bstocks_opening'?`bStocks ${part.openingStartTime??'10:30'}–${part.openingEndTime??'10:35'}${(part.openingEndTime??'10:35')<(part.openingStartTime??'10:30')?' del día siguiente':''} segundo a segundo`:part.type==='bstocks'?`${title.bstocks} · OHLC ${part.bstocksIntervalSeconds??15}s`:title[part.type];
const partSlug=(part:Part)=>part.type==='bstocks_opening'?`bstocks_${(part.openingStartTime??'10:30').replace(':','')}_${(part.openingEndTime??'10:35').replace(':','')}_1s`:part.type==='bstocks'?`bstocks_${part.bstocksIntervalSeconds??15}s`:slug[part.type];
const number=(v:number)=>Number.isFinite(v)?String(v):'-';

function validateOpeningEndTime(time:string,startTime='10:30'){
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime))throw new Error('Ingresa una hora inicial válida para el reporte segundo a segundo (HH:mm)');
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time??''))throw new Error('Ingresa una hora final válida para el reporte segundo a segundo (HH:mm)');
  if(time===startTime)throw new Error('La hora final del reporte segundo a segundo debe ser distinta de la hora inicial');
}

function normalRange(config:HistoricalConfig,now:number,opening=false){if(config.periodDays==='4h'||config.periodDays==='16h')throw new Error('Período por horas no válido en rango diario');const end=config.periodDays==='custom'?config.end:opening&&now<chileToUtc(chileDate(now),'10:30')?addDays(chileDate(now),-1):chileDate(now),start=config.periodDays==='custom'?config.start:addDays(end,-config.periodDays+1);if(!start||!end||start>end)throw new Error('El rango de fechas no es válido');return {start,end};}
function latestFriday(now:number){let date=chileDate(now);while(weekday(date)!==5)date=addDays(date,-1);return date;}
const rollingPart=(type:HistoricalReportType,now:number,hours:4|16):Part=>{const rollingEnd=Math.floor(now/60000)*60000-60000,rollingStart=rollingEnd-(hours*60-1)*60000;return {type,start:chileDate(rollingStart),end:chileDate(rollingEnd),number:1,total:1,rollingStart,rollingEnd};};
function reportSymbols(type:HistoricalReportType,symbols:readonly string[],config:HistoricalConfig){
  const values=[...symbols];
  if(type==='crypto'||type==='weekend'){
    if(config.includeBTC)values.push('BTCUSDT');
    if(config.includeETH)values.push('ETHUSDT');
  }
  return [...new Set(values.map(s=>s.toUpperCase().replace(/[^A-Z0-9]/g,'')).filter(s=>/^[A-Z0-9]+USDT$/.test(s)))];
}
export function reportParts(config:HistoricalConfig,now:number,_legacySymbolDays?:number){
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
const selectedDates=(part:Part)=>datesBetween(part.start,part.end).filter(date=>matchesReportDay(date,part.dayFilter??defaultDayFilter(part.type)));
function requestedAssets(type:HistoricalReportType,config:HistoricalConfig,catalog:Catalog){
  const chosen=config.allAssets?(type==='crypto'?cryptoProxySymbols:catalog.assets.map(a=>a.symbol)):config.symbols;
  return reportSymbols(type,chosen,config);
}
const merge=(bars:Candle[])=>[...new Map(bars.map(k=>[k.time,k])).values()].sort((a,b)=>a.time-b.time);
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
class SharedHistory {
  private segments=new Map<string,CachedSegment[]>();
  constructor(private now:number,private signal:AbortSignal,private onRequest:()=>void){}
  get timestamp(){return this.now;}
  hasStarted(time:number){return time<=this.now;}
  async range(symbol:string,resolution:Resolution,start:number,end:number,auxiliary=false):Promise<Dataset>{const size=candleSizes[resolution],actualEnd=Math.min(Math.floor(end/size)*size,Math.floor(this.now/size)*size),ongoing=end>this.now;if(actualEnd<start)return {symbol,resolution,bars:[],expected:0,expectedEnd:start-size,requestedStart:start,requestedEnd:end,ongoing:true,errors:[],auxiliary};const key=`${symbol}:${resolution}`,segments=this.segments.get(key)??[];this.segments.set(key,segments);for(const gap of uncoveredRanges(start,actualEnd,size,segments)){this.signal.throwIfAborted();try{segments.push({...gap,bars:await historicalCandles(symbol,resolution,gap.start,gap.end,this.signal,this.onRequest,300000,'report')});}catch(e){if(this.signal.aborted)throw e;segments.push({...gap,bars:[],error:e instanceof Error?e.message:'Error de Binance'});}}const relevant=segments.filter(s=>s.end>=start&&s.start<=actualEnd);return {symbol,resolution,bars:merge(relevant.flatMap(s=>s.bars)).filter(k=>k.time>=start&&k.time<=actualEnd),expected:Math.floor((actualEnd-start)/size)+1,expectedEnd:actualEnd,requestedStart:start,requestedEnd:end,ongoing,errors:[...new Set(relevant.flatMap(s=>s.error?[s.error]:[]))],auxiliary};}
  invalidLocal(symbol:string,date:string,time:string):Dataset{const at=chileToUtc(date,time),size=60000;return {symbol,resolution:'1m',bars:[],expected:0,expectedEnd:at-size,requestedStart:at,requestedEnd:at,ongoing:false,errors:[],auxiliary:true,invalidLocal:true};}
}
async function collect(type:HistoricalReportType,symbol:string,part:Part,source:SharedHistory){const minutes:Dataset[]=[],seconds:Dataset[]=[];if(type==='bstocks_summary'){return collectCompactSummary(symbol,part,source);}if(type==='bstocks_daily'){for(const date of selectedDates(part)){const window=openingDayWindow(date);minutes.push(await source.range(symbol,'1m',window.start,window.end+59999));}return {minutes,seconds};}if(part.rollingStart!==undefined&&part.rollingEnd!==undefined){for(const range of filteredRollingRanges(part.rollingStart,part.rollingEnd+59999,part.dayFilter??'all')){if(type==='bstocks')seconds.push(await source.range(symbol,'1s',range.start,range.end));else minutes.push(await source.range(symbol,'1m',range.start,Math.floor(range.end/60000)*60000));}return {minutes,seconds};}if(type==='weekend'){for(const friday of part.weekends??[part.start]){const sunday=addDays(friday,2);minutes.push(await source.range(symbol,'1m',chileToUtc(friday,'10:30'),chileToUtc(sunday,'23:00')));const monday=addDays(sunday,1);if(source.hasStarted(chileToUtc(monday,'00:00')))minutes.push(await source.range(symbol,'1m',chileToUtc(monday,'00:00'),chileToUtc(monday,'13:00'),true));}return {minutes,seconds};}
  for(const date of selectedDates(part)){
    const window=dailyReportWindow(type,date,part.openingEndTime,part.openingStartTime);
    if(type==='bstocks'||type==='bstocks_opening'){
      if(type==='bstocks_opening')seconds.push(await source.range(symbol,'1s',window.start,window.end));
      else for(const selected of bstocksReportWindows(date,part.bstocksTimeRanges))seconds.push(await source.range(symbol,'1s',selected.start,selected.end+59999));
    }else{
      minutes.push(await source.range(symbol,'1m',window.start,window.end));
    }
    if(type==='bstocks_opening')continue;
    for(const time of type==='bstocks'?refs.bstocks:refs.crypto){
      if(!validChileLocal(date,time)){minutes.push(source.invalidLocal(symbol,date,time));continue;}
      const at=chileToUtc(date,time);
      if((type==='bstocks'?bstocksReportWindows(date,part.bstocksTimeRanges):[window]).some(selected=>at>=selected.start&&at<=selected.end))continue;
      minutes.push(await source.range(symbol,'1m',at,at,true));
    }
  }
  return {minutes,seconds};}
async function collectCompactSummary(symbol:string,part:Part,source:SharedHistory):Promise<Collected>{
  const windows=summaryWindows(part,source.timestamp),ranges=windows.flatMap(window=>filteredRollingRanges(window.start,window.end-1,part.dayFilter??'all')).sort((a,b)=>a.start-b.start);
  const merged:Array<{start:number;end:number}>=[];
  for(const range of ranges){const prior=merged.at(-1);if(prior&&range.start<=prior.end+1)prior.end=Math.max(prior.end,range.end);else merged.push({...range});}
  const minutes:Dataset[]=[];
  for(const range of merged)minutes.push(await source.range(symbol,'1m',range.start,Math.floor(range.end/60000)*60000));
  return {minutes,seconds:[]};
}
function row(k:Candle){return `| ${chileDate(k.time)} | ${chileTime(k.time)} | ${utcLabel(k.time)} | ${number(k.open)} | ${number(k.high)} | ${number(k.low)} | ${number(k.close)} | ${number(k.volume)} |`;}
const visibleMinute=(part:Part,k:Candle)=>part.rollingStart!==undefined&&part.rollingEnd!==undefined?k.time>=part.rollingStart&&k.time<=part.rollingEnd:part.type==='weekend'?(part.weekends??[part.start]).some(friday=>k.time>=chileToUtc(friday,'10:30')&&k.time<=chileToUtc(addDays(friday,2),'23:00')):true;
function referenceEntries(type:HistoricalReportType,part:Part){if(part.rollingStart!==undefined||type==='bstocks_opening'||type==='bstocks_daily')return [];if(type==='weekend')return (part.weekends??[part.start]).flatMap(friday=>{const saturday=addDays(friday,1),sunday=addDays(friday,2),monday=addDays(friday,3);return [...refs.friday.map(time=>({date:friday,time})),...refs.saturday.map(time=>({date:saturday,time})),...refs.sunday.map(time=>({date:sunday,time})),...refs.monday.map(time=>({date:monday,time}))];});return (part.dayFilter?selectedDates(part):datesBetween(part.start,part.end)).flatMap(date=>(type==='bstocks'?refs.bstocks:refs.crypto).map(time=>({date,time})));
}
function references(type:HistoricalReportType,part:Part,bars:Candle[]){const lines=['','### Precios de referencia','| Fecha | Hora CLT/CLST | Hora UTC | Open | High | Low | Close | Volumen |','|---|---|---|---:|---:|---:|---:|---:|'],byTime=new Map(bars.map(k=>[k.time,k]));for(const entry of referenceEntries(type,part)){const valid=validChileLocal(entry.date,entry.time),at=chileToUtc(entry.date,entry.time),k=valid?byTime.get(at):undefined;lines.push(k?row(k):`| ${entry.date} | ${entry.time}:00 | ${valid?utcLabel(at):'-'} | - | - | - | - | - |`);}return lines;}
export function uniqueExpectedRanges(resolution:Resolution,input:Array<{start:number;end:number}>){const size=candleSizes[resolution],ranges=[...input].sort((a,b)=>a.start-b.start);let total=0,start:number|undefined,end:number|undefined;for(const range of ranges){if(start===undefined||end===undefined){start=range.start;end=range.end;}else if(range.start<=end+size)end=Math.max(end,range.end);else{total+=Math.floor((end-start)/size)+1;start=range.start;end=range.end;}}return start===undefined||end===undefined?0:total+Math.floor((end-start)/size)+1;}
function uniqueExpected(datasets:Dataset[]){if(!datasets.length)return 0;return uniqueExpectedRanges(datasets[0].resolution,datasets.filter(d=>d.expected>0).map(d=>({start:d.requestedStart,end:d.expectedEnd})));}
function qualityReason(datasets:Dataset[],bars:Candle[],expected:number,invalidLocal:boolean){const missing=Math.max(0,expected-bars.length);if(datasets.some(d=>d.errors.length))return 'GAP_API';if(missing>0&&bars.length===0)return 'SIMBOLO_NO_LISTADO_EN_ESE_PERIODO';if(missing>0)return 'GAP_API';if(invalidLocal||datasets.some(d=>d.invalidLocal))return 'TIMESTAMP_NO_EXISTE_POR_CAMBIO_HORARIO';if(datasets.some(d=>d.ongoing))return 'PERIODO_EN_CURSO';return 'OK';}
function quality(part:Part,datasets:Dataset[]){
  const grouped=new Map<string,{symbol:string;resolution:Resolution;datasets:Dataset[]}>();for(const d of datasets){const key=`${d.symbol}:${d.resolution}`,g=grouped.get(key)??{symbol:d.symbol,resolution:d.resolution,datasets:[]};g.datasets.push(d);grouped.set(key,g);}const invalidLocal=referenceEntries(part.type,part).some(entry=>!validChileLocal(entry.date,entry.time));
  const weekend=part.type==='weekend',lines=weekend?['','### Control de calidad','| Símbolo | Resolución | Velas 1m mostradas en detalle | Velas auxiliares consultadas | Velas totales consultadas | Velas esperadas únicas | Volumen cero | Datos faltantes reales | Motivo | Primer timestamp | Último timestamp |','|---|---|---:|---:|---:|---:|---:|---:|---|---|---|']:['','### Control de calidad','| Símbolo | Resolución | Velas obtenidas | Velas esperadas | Volumen cero | Datos faltantes | Motivo | Primer timestamp | Último timestamp |','|---|---|---:|---:|---:|---:|---|---|---|'];
  for(const g of grouped.values()){const bars=merge(g.datasets.flatMap(d=>d.bars)),expected=uniqueExpected(g.datasets),missing=Math.max(0,expected-bars.length),reason=qualityReason(g.datasets,bars,expected,invalidLocal&&g.resolution==='1m');if(weekend){const detail=merge(g.datasets.filter(d=>!d.auxiliary).flatMap(d=>d.bars)).filter(k=>g.resolution!=='1m'||visibleMinute(part,k)),detailTimes=new Set(detail.map(k=>k.time)),auxiliary=merge(g.datasets.filter(d=>d.auxiliary).flatMap(d=>d.bars)).filter(k=>!detailTimes.has(k.time));lines.push(`| ${g.symbol} | ${g.resolution} | ${g.resolution==='1m'?detail.length:0} | ${auxiliary.length} | ${bars.length} | ${expected} | ${bars.filter(k=>k.volume===0).length} | ${missing} | ${reason} | ${bars.length?utcLabel(bars[0].time):'-'} | ${bars.length?utcLabel(bars.at(-1)!.time):'-'} |`);}else lines.push(`| ${g.symbol} | ${g.resolution} | ${bars.length} | ${expected} | ${bars.filter(k=>k.volume===0).length} | ${missing} | ${reason} | ${bars.length?utcLabel(bars[0].time):'-'} | ${bars.length?utcLabel(bars.at(-1)!.time):'-'} |`);}
  if([...grouped.values()].some(g=>g.datasets.some(d=>d.ongoing)))lines.push('','Reporte generado con período todavía en curso. Solo contiene velas disponibles; no se rellenaron horarios futuros.');return lines;
}
function markdown(part:Part,assets:string[],catalog:Catalog,data:Map<string,Collected>,now:number,quotes:Map<string,SpotQuote>,mode:'full'|'header'|'sections'='full'){
  const period=part.rollingStart!==undefined&&part.rollingEnd!==undefined?`- Período solicitado: ${chileDate(part.rollingStart)} ${chileTime(part.rollingStart)} → ${chileDate(part.rollingEnd)} ${chileTime(part.rollingEnd)} (${(part.rollingEnd-part.rollingStart)/60000+1} minutos; se incluye completo el minuto final).`:`- Período solicitado: ${displayDate(part.start)} → ${displayDate(part.end)}.`,out=[`# ${partTitle(part)} — Parte ${part.number} de ${part.total}`,'',period,'- Zona horaria local: America/Santiago (CLT/CLST calculado para cada timestamp).','- Zona horaria adicional: UTC.','- Fuente: Binance Spot API `/api/v3/klines`.','- Contenido: datos históricos puros; sin señales, rankings, recomendaciones ni interpretación.',`- Activos: ${assets.join(', ')}.`,`- Generado: ${chileDate(now)} ${chileTime(now)} (${chileOffset(now)}) / ${utcLabel(now)}.`],all:Dataset[]=[];
  out.push(`- Días incluidos: ${dayFilterLabels[part.dayFilter??(part.rollingStart!==undefined?'all':defaultDayFilter(part.type))]}. El filtro usa la fecha inicial de cada ventana en America/Santiago; las ventanas nocturnas y el resumen diario se mantienen completos.`);
  if(part.type==='bstocks_opening'){
    const startTime=part.openingStartTime??'10:30',endTime=part.openingEndTime??'10:35',window=dailyReportWindow('bstocks_opening',part.start,endTime,startTime);
    out.push(`- Ventana diaria: ${startTime}:00–${chileTime(window.end)}${endTime<startTime?' del día siguiente':''} en America/Santiago. El límite ${endTime} es exclusivo.`);
  }
  if(part.type==='bstocks')out.push(`- Intervalo OHLC: ${part.bstocksIntervalSeconds??15} segundos. Cada fila agrega apertura del primer dato, máximo, mínimo, cierre del último dato y suma de volumen. Fuente: velas de 1 segundo, incluso para intervalos de 60 segundos.`, '- Los intervalos se cuentan desde el inicio de cada ventana; los rangos superpuestos se unen sin duplicar datos. El final de cada fila es exclusivo. Primer máximo y primer mínimo indican el inicio de la primera vela de 1 segundo que alcanzó cada extremo observado. Orden extremos compara esas primeras apariciones: MÁX→MÍN o MÍN→MÁX. Si coinciden en el mismo segundo, NO_DETERMINABLE_EN_1S; si faltan datos o el intervalo está en curso, NO_VERIFICABLE. SIN_VARIACIÓN significa máximo igual a mínimo. Los extremos pueden repetirse después; el orden no reconstruye todas las oscilaciones ni el instante exacto dentro del segundo. La cobertura cuenta velas fuente; INCOMPLETO indica datos faltantes, EN_CURSO valores provisionales y TRAMO_FINAL un intervalo recortado por el fin del horario.');
  if(part.type==='bstocks'&&part.rollingStart===undefined)out.push(`- Horarios diarios (America/Santiago): ${(part.bstocksTimeRanges??[{start:'04:30',end:'18:00'}]).map(range=>`${range.start}–${range.end}${range.end<range.start?' del día siguiente':''}`).join('; ')}. Se incluyen los minutos inicial y final.`, '- Las fechas seleccionadas corresponden al inicio de cada ventana según el filtro de días; los tramos nocturnos pueden terminar al día siguiente. Los rangos superpuestos no duplican filas. La tabla de precios de referencia conserva sus horarios propios.');
  if(part.type==='bstocks_daily')out.push('- Cada fila resume desde las 10:30:00 de la fecha inicial hasta las 10:29:59 del día siguiente, en America/Santiago. Se agrega OHLC y volumen de velas 1m. Se excluye la nueva ventana que empieza a las 10:30. En cambios de hora, la duración real puede ser de 23 o 25 horas.', '- Apertura: open de la vela de las 10:30; cierre: último close disponible dentro de la ventana; máximo y mínimo: extremos observados; volumen USDT: suma de quoteVolume. Si falta la vela inicial, la apertura y sus porcentajes quedan sin dato. INCOMPLETO indica minutos faltantes; los extremos y el volumen son parciales.', '- Las horas de mínimo y máximo indican el inicio de cada vela 1m con ese extremo, no el segundo exacto. El orden solo se verifica con todos los minutos de una ventana completa; de lo contrario aparece «NO_VERIFICABLE».', '- Los porcentajes comparan precios de la misma ventana: cierre/apertura, máximo/apertura, mínimo/apertura, cierre/mínimo, cierre/máximo y máximo/mínimo. Los datos EN_CURSO pueden cambiar.');
  if(part.type==='bstocks_summary')out.push(`- Ventanas: ${(part.summaryHours??[4]).map(h=>`${h}h`).join(', ')}. ${part.summaryMode==='blocks'?'Bloques del período elegido, desde medianoche de cada día en Chile.':'Ventanas móviles que terminan en el último minuto cerrado.'}`, '- Fuente del resumen: velas de 1 minuto; no se consultan segundos. Las horas de máximo y mínimo tienen precisión de un minuto y se muestra su primera aparición. Solo se incluyen minutos cerrados. Los datos incompletos se identifican y la apertura queda sin dato si falta el primer minuto esperado.', '- Un archivo reúne todos los activos y fechas hasta alcanzar 10 MiB de contenido UTF-8; después continúa en la siguiente parte, sin cortar filas y repitiendo los encabezados. TRAMO_PARCIAL indica un bloque recortado por la fecha final, por el día en curso o por un cambio de hora. DÍAS FILTRADOS indica que se excluyeron minutos según el filtro de días.');
  out.push('- '+flatRunExplanation);
  if(mode==='header')return out.join('\n')+'\n';
  if(mode==='sections')out.length=0;
  for(const symbol of assets){
    const item=data.get(symbol)!,proxy=part.type==='crypto'?cryptoProxyMetadata.get(symbol):undefined,catalogName=catalog.assets.find(a=>a.symbol===symbol)?.underlying,label=proxy?`${proxy.name} (${proxy.ticker})`:catalogName,rawMinute=merge(item.minutes.flatMap(d=>d.bars)),minute=merge(item.minutes.filter(d=>!d.auxiliary).flatMap(d=>d.bars)).filter(k=>visibleMinute(part,k)),second=part.type==='bstocks_opening'?merge(item.seconds.flatMap(d=>d.bars)):[],quote=quotes.get(symbol);all.push(...item.minutes,...item.seconds);out.push('',`## [${symbol}](https://www.binance.com/en/trade/${symbol.slice(0,-4)}_USDT?type=spot)${label?` — ${label}`:''}`);
    if(part.type!=='bstocks_summary')out.push(quote?`- Último precio Spot informado al cargar: ${quote.price} USDT. Consultado: ${chileDate(quote.observedAt)} ${chileTime(quote.observedAt)} (${chileOffset(quote.observedAt)}) / ${utcLabel(quote.observedAt)}. Fuente: Binance Spot \`/api/v3/ticker/24hr\` (lastPrice).`:'- Último precio Spot informado al cargar: - (cotización no disponible).');
    if(part.type==='bstocks'){
      const sourceSize=1000,datasets=[...item.minutes,...item.seconds].filter(d=>!d.auxiliary);
      const buckets=aggregateReport(datasets.flatMap(d=>d.bars),datasets.map(d=>({start:d.requestedStart,end:Math.floor(d.requestedEnd/sourceSize)*sourceSize+sourceSize})),part.bstocksIntervalSeconds??15,sourceSize,now);
      out.push('',`### Datos OHLC cada ${part.bstocksIntervalSeconds??15} segundos`,'| Fecha Chile | Inicio Chile | Fin exclusivo Chile | Inicio UTC | Apertura (Open) | Máximo (High) | Mínimo (Low) | Cierre (Close) | Volumen base | Cobertura fuente | Estado | Primer máximo Chile / UTC | Primer mínimo Chile / UTC | Orden extremos (primera aparición) | Intervalos originales |','|---|---|---|---|---:|---:|---:|---:|---:|---|---|---|---|---|---:|');
      for(const b of compactReportBuckets(buckets))out.push(`| ${chileDate(b.time)} | ${chileTime(b.time)} | ${chileDate(b.end)} ${chileTime(b.end)} | ${utcLabel(b.time)} | ${number(b.open??NaN)} | ${number(b.high??NaN)} | ${number(b.low??NaN)} | ${number(b.close??NaN)} | ${number(b.volume??NaN)} | ${b.count}/${b.expected} | ${b.status}${b.groupedRows>1?` · SIN_MOVIMIENTO × ${b.groupedRows}`:''} | ${b.highAt===undefined?'-':`${chileDate(b.highAt)} ${chileTime(b.highAt)} / ${utcLabel(b.highAt)}`} | ${b.lowAt===undefined?'-':`${chileDate(b.lowAt)} ${chileTime(b.lowAt)} / ${utcLabel(b.lowAt)}`} | ${b.extremeOrder} | ${b.groupedRows} |`);
      if(!buckets.length)out.push('No hay velas disponibles para esta ventana.');
    }else if(part.type==='bstocks_summary')out.push('',...compactSummaryHeader,...compactSummaryRows(rawMinute,part,now));
    else if(part.type==='bstocks_daily')out.push('','### Resumen diario','| Fecha inicial CL (10:30) | Estado | Apertura | Máximo | Mínimo | Cierre | Día % | Máx. subida desde apertura % | Máx. caída desde apertura % | Desde mínimo % | Desde máximo % | Rango mín→máx % | Hora(s) mínimo CL | Hora(s) máximo CL | Orden extremos | Volumen USDT | Días originales |','|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|---:|---:|',...dailySummaryRows(part.start,part.end,rawMinute,now,selectedDates(part)));
    else if(part.type!=='bstocks_opening')out.push('', '### Datos minuto a minuto',...candleRunHeader,...(minute.length?compactCandleRows(minute,60000,now):['No hay velas disponibles para esta ventana.']));
    if(part.type==='bstocks_opening')out.push('','### Datos segundo a segundo',...candleRunHeader,...(second.length?compactCandleRows(second,1000,now):['Datos de 1 segundo no disponibles en Binance para esta ventana.']));
    if(part.rollingStart===undefined&&part.type!=='bstocks_opening'&&part.type!=='bstocks_daily'&&part.type!=='bstocks_summary')out.push(...references(part.type,part,rawMinute));
  }
  out.push(...quality(part,all),'');return out.join('\n');
}
export function historicalFileInfo(part:Part,now:number,label=reportPartLabel(Number(part.number))){const name=`${part.symbol?`${part.symbol}_`:''}reporte_${partSlug(part)}_${compactDate(part.start)}_${compactDate(part.end)}_${compactChileHour(now)}_parte_${label}.md`;return {name,title:`${part.symbol?`${part.symbol} · `:''}${partTitle(part)} — Parte ${label}`,start:part.start,end:part.end,generatedAt:now};}
async function physicalFiles(part:Part,assets:string[],catalog:Catalog,data:Map<string,Collected>,now:number,quotes:Map<string,SpotQuote>){
  const files:GeneratedHistoricalFile[]=[];let content='',index=0;
  const writer=new MarkdownSizeWriter({open:async(number,header)=>{index=number;content=header;},write:async text=>{content+=text;},close:async()=>{files.push({...historicalFileInfo(part,now,reportPartLabel(index)),content});}});
  await writer.start(markdown(part,assets,catalog,data,now,quotes,'header'));
  await writer.append(markdown(part,assets,catalog,data,now,quotes,'sections')+'\n');
  await writer.finish();return files;
}
async function spotQuotes(assets:string[],signal:AbortSignal):Promise<Map<string,SpotQuote>>{
  try{
    const raw=await marketClient.cached('/ticker/24hr',0,signal,'report'),observedAt=Date.now(),wanted=new Set(assets),result=new Map<string,SpotQuote>();
    if(Array.isArray(raw))for(const item of raw)if(wanted.has(item.symbol)&&Number.isFinite(+item.lastPrice)&&+item.lastPrice>0)result.set(item.symbol,{price:String(item.lastPrice),observedAt});
    return result;
  }catch(error){if(signal.aborted)throw error;return new Map();}
}
export async function generateHistoricalReports(config:HistoricalConfig,catalog:Catalog,onProgress:(p:HistoricalProgress)=>void,signal:AbortSignal):Promise<GeneratedHistoricalFile[]>{if(!config.types.length)throw new Error('Selecciona al menos un tipo de reporte');const generatedAt=Date.now(),plan=reportParts(config,generatedAt),allowed=await marketClient.symbols(signal),requested=plan.map(part=>({part,symbols:part.assetGroup??(part.symbol?[part.symbol]:requestedAssets(part.type,config,catalog))}));if(!config.allAssets){const unavailable=[...new Set(requested.flatMap(j=>j.symbols).filter(s=>!allowed.has(s)))];if(unavailable.length)throw new Error(`No disponibles en Binance Spot: ${unavailable.join(', ')}`);}const jobs=requested.map(({part,symbols})=>({part,assets:symbols.filter(s=>allowed.has(s))}));if(jobs.some(j=>!j.assets.length))throw new Error('No hay activos Spot válidos para uno de los reportes');if(!jobs.length)throw new Error('No hay fechas que coincidan con los filtros de días');const total=jobs.reduce((n,j)=>n+j.assets.length,0);let done=0,requests=0;onProgress({done,total,message:'Verificando símbolos en Binance…'});const source=new SharedHistory(generatedAt,signal,()=>{requests++;onProgress({done,total,message:`Consultando Binance · solicitud ${requests}`});}),files:GeneratedHistoricalFile[]=[];for(const job of jobs){const data=new Map<string,Collected>(),queue=[...job.assets];const workers=Array.from({length:2},async()=>{while(queue.length){const symbol=queue.shift()!;onProgress({done,total,message:`Procesando ${symbol} · ${requests} solicitudes nuevas`});data.set(symbol,await collect(job.part.type,symbol,job.part,source));done++;onProgress({done,total,message:`Procesado ${symbol} (${done}/${total}) · ${requests} solicitudes nuevas`});}});await Promise.all(workers);const quotes=job.part.type==='bstocks_summary'?new Map<string,SpotQuote>():await spotQuotes(job.assets,signal);files.push(...await physicalFiles(job.part,job.assets,catalog,data,generatedAt,quotes));}return files;}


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
export async function streamHistoricalJob(job:PersistentReportJob,catalog:Catalog,now:number,signal:AbortSignal,sink:{write:(chunk:string)=>Promise<void>;asset:(symbol:string,state:'running'|'processed',warning?:string)=>Promise<void>;progress:(message:string)=>void}){
  await sink.write(markdown(job.part,job.assets,catalog,new Map(),now,new Map(),'header'));
  for(const symbol of job.assets){
    signal.throwIfAborted();await sink.asset(symbol,'running');
    try{
      let warning:string|undefined;
      // Summary/minute reports keep their shared ranges; seconds are released each day.
      const units=(job.part.type==='bstocks'||job.part.type==='bstocks_opening')&&job.part.rollingStart===undefined
        ?selectedDates(job.part).map(date=>({...job.part,start:date,end:date})):[job.part];
      const quotes=job.part.type==='bstocks_summary'?new Map<string,SpotQuote>():await spotQuotes([symbol],signal);
      for(const part of units){
        signal.throwIfAborted();
        const source=new SharedHistory(now,signal,()=>sink.progress(`Consultando Binance · ${symbol} · ${part.start}`));
        const data=await collect(part.type,symbol,part,source),datasets=[...data.minutes,...data.seconds];
        const notice=datasets.some(d=>d.errors.length)?'Errores de Binance; revisar cobertura':datasets.some(d=>d.bars.length<d.expected||d.invalidLocal)?'Datos faltantes; revisar cobertura':datasets.some(d=>d.ongoing)?'Período en curso; datos parciales':undefined;
        warning=warning??notice;
        if(datasets.some(d=>d.errors.length)&&!datasets.some(d=>d.bars.length))throw new Error(datasets.flatMap(d=>d.errors).join('; '));
        signal.throwIfAborted();
        await sink.write(markdown(part,[symbol],catalog,new Map([[symbol,data]]),now,quotes,'sections')+'\n');
        marketClient.releaseHistoryData(symbol,'1s');
      }
      await sink.asset(symbol,'processed',warning);
    }finally{marketClient.releaseHistoryData(symbol,'1s');}
  }
}
