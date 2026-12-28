import { addDays, chileDate, chileToUtc, datesBetween, weekday } from './time';
import type { HistoricalConfig, HistoricalDayFilter, HistoricalReportType } from './types';

export const dayFilterLabels: Record<HistoricalDayFilter,string> = { all:'Todos los días', weekdays:'Solo lunes a viernes', weekends:'Solo fines de semana' };
export function matchesReportDay(date:string,filter:HistoricalDayFilter='all') {
  const weekend=weekday(date)===0||weekday(date)===6;
  return filter==='all'||(filter==='weekends'?weekend:!weekend);
}
export function defaultDayFilter(type:HistoricalReportType):HistoricalDayFilter {
  return type==='bstocks'||type==='bstocks_opening'?'weekdays':'all';
}
// Chile can skip 00:00 when daylight saving starts; use the first valid hour.
export function reportDayStart(date:string){
  const midnight=chileToUtc(date,'00:00');
  return chileDate(midnight)===date?midnight:chileToUtc(date,'01:00');
}
// Rolling windows use calendar days in Chile, including DST midnight changes.
export function filteredRollingRanges(start:number,end:number,filter:HistoricalDayFilter) {
  if(filter==='all')return [{start,end}];
  return datesBetween(chileDate(start),chileDate(end)).filter(date=>matchesReportDay(date,filter)).map(date=>({
    start:Math.max(start,reportDayStart(date)),
    end:Math.min(end,reportDayStart(addDays(date,1))-1),
  })).filter(range=>range.start<=range.end);
}
// Saved files keep their original jobs; only the editable form adopts the new options.
export function currentReportConfig(config:HistoricalConfig):HistoricalConfig {
  const types=[...new Set(config.types.map(type=>type==='bstocks_opening'||type==='weekend'?'bstocks':type))];
  const dayFilters={...config.dayFilters};
  for(const type of types)dayFilters[type]??=defaultDayFilter(type);
  const opening=config.types.includes('bstocks_opening')&&!config.types.includes('bstocks');
  if(config.types.includes('weekend')&&!config.types.includes('bstocks')&&!opening)dayFilters.bstocks='weekends';
  // The former second-by-second report excluded its final minute.
  const end=config.openingEndTime??'10:35', [hour,minute]=end.split(':').map(Number);
  const previous=(hour*60+minute+1439)%1440;
  return {...config,types,dayFilters,...(types.includes('bstocks_summary')?{summaryBlockHours:config.summaryBlockHours??config.summaryHours?.[0]??4,summaryMode:'blocks' as const,periodDays:config.periodDays==='4h'||config.periodDays==='16h'?5 as const:config.periodDays}:{}),bstocksTimeRanges:config.bstocksTimeRanges??[{start:'04:30',end:'18:00'}],...(opening?{bstocksIntervalSeconds:1,bstocksTimeRanges:[{start:config.openingStartTime??'10:30',end:`${String(Math.floor(previous/60)).padStart(2,'0')}:${String(previous%60).padStart(2,'0')}`}]}:{})};
}
