import type { Candle } from '../utils/analysis';
import { marketClient } from '../services/market';
import { parseObjectArray } from '../services/marketQuote';
import { candleSizes,historicalCandles } from './binance';
import { openingDayWindow } from './dailySummary';
import { filteredRollingRanges } from './dayFilter';
import { summaryWindows } from './compactSummary';
import { addDays,chileToUtc,validChileLocal } from './time';
import type { HistoricalReportType } from './types';
import { bstocksReportWindows,dailyReportWindow,selectedDates,uncoveredRanges,type Part,type Resolution } from './reportPlan';

export type { Resolution } from './reportPlan';
export type Dataset={symbol:string;resolution:Resolution;bars:Candle[];expected:number;expectedEnd:number;requestedStart:number;requestedEnd:number;ongoing:boolean;errors:string[];auxiliary?:boolean;invalidLocal?:boolean};
export type Collected={minutes:Dataset[];seconds:Dataset[]};
type CachedSegment={start:number;end:number;bars:Candle[];error?:string};
export type SpotQuote={price:string;observedAt:number};
export const referenceSchedule={bstocks:['02:00','04:30','10:00','10:30','10:35','10:45','11:30','12:30','12:45','13:00','13:20','16:00','17:00','22:00','22:30','22:45'],crypto:['00:00','00:30','04:40','05:00','06:00','08:00','10:00','10:30','13:00','14:00','15:00','16:00','17:00','20:30','23:00'],friday:['10:30','13:00','15:00','16:00','17:00','18:00','20:00','22:00'],saturday:['00:00','01:00','02:00','04:00','08:00','12:00','16:00','20:00'],sunday:['00:00','01:00','02:00','04:00','08:00','12:00','16:00','20:00','23:00'],monday:['00:00','05:00','08:00','10:00','10:30','13:00']};
export const merge=(bars:Candle[])=>[...new Map(bars.map(k=>[k.time,k])).values()].sort((a,b)=>a.time-b.time);
export class SharedHistory {
  private segments=new Map<string,CachedSegment[]>();
  constructor(private now:number,private signal:AbortSignal,private onRequest:()=>void){}
  get timestamp(){return this.now;}
  hasStarted(time:number){return time<=this.now;}
  async range(symbol:string,resolution:Resolution,start:number,end:number,auxiliary=false):Promise<Dataset>{const size=candleSizes[resolution],actualEnd=Math.min(Math.floor(end/size)*size,Math.floor(this.now/size)*size),ongoing=end>this.now;if(actualEnd<start)return {symbol,resolution,bars:[],expected:0,expectedEnd:start-size,requestedStart:start,requestedEnd:end,ongoing:true,errors:[],auxiliary};const key=`${symbol}:${resolution}`,segments=this.segments.get(key)??[];this.segments.set(key,segments);for(const gap of uncoveredRanges(start,actualEnd,size,segments)){this.signal.throwIfAborted();try{segments.push({...gap,bars:await historicalCandles(symbol,resolution,gap.start,gap.end,this.signal,this.onRequest,300000,'report')});}catch(e){if(this.signal.aborted)throw e;segments.push({...gap,bars:[],error:e instanceof Error?e.message:'Error de Binance'});}}const relevant=segments.filter(s=>s.end>=start&&s.start<=actualEnd);return {symbol,resolution,bars:merge(relevant.flatMap(s=>s.bars)).filter(k=>k.time>=start&&k.time<=actualEnd),expected:Math.floor((actualEnd-start)/size)+1,expectedEnd:actualEnd,requestedStart:start,requestedEnd:end,ongoing,errors:[...new Set(relevant.flatMap(s=>s.error?[s.error]:[]))],auxiliary};}
  invalidLocal(symbol:string,date:string,time:string):Dataset{const at=chileToUtc(date,time),size=60000;return {symbol,resolution:'1m',bars:[],expected:0,expectedEnd:at-size,requestedStart:at,requestedEnd:at,ongoing:false,errors:[],auxiliary:true,invalidLocal:true};}
}
export async function collect(type:HistoricalReportType,symbol:string,part:Part,source:SharedHistory){const minutes:Dataset[]=[],seconds:Dataset[]=[];if(type==='bstocks_summary'){return collectCompactSummary(symbol,part,source);}if(type==='bstocks_daily'){for(const date of selectedDates(part)){const window=openingDayWindow(date);minutes.push(await source.range(symbol,'1m',window.start,window.end+59999));}return {minutes,seconds};}if(part.rollingStart!==undefined&&part.rollingEnd!==undefined){for(const range of filteredRollingRanges(part.rollingStart,part.rollingEnd+59999,part.dayFilter??'all')){if(type==='bstocks')seconds.push(await source.range(symbol,'1s',range.start,range.end));else minutes.push(await source.range(symbol,'1m',range.start,Math.floor(range.end/60000)*60000));}return {minutes,seconds};}if(type==='weekend'){for(const friday of part.weekends??[part.start]){const sunday=addDays(friday,2);minutes.push(await source.range(symbol,'1m',chileToUtc(friday,'10:30'),chileToUtc(sunday,'23:00')));const monday=addDays(sunday,1);if(source.hasStarted(chileToUtc(monday,'00:00')))minutes.push(await source.range(symbol,'1m',chileToUtc(monday,'00:00'),chileToUtc(monday,'13:00'),true));}return {minutes,seconds};}
  for(const date of selectedDates(part)){
    const window=dailyReportWindow(type,date,part.openingEndTime,part.openingStartTime);
    if(type==='bstocks'||type==='bstocks_opening'){
      if(type==='bstocks_opening')seconds.push(await source.range(symbol,'1s',window.start,window.end));
      else for(const selected of bstocksReportWindows(date,part.bstocksTimeRanges))seconds.push(await source.range(symbol,'1s',selected.start,selected.end+59999));
    }else{
      minutes.push(await source.range(symbol,'1m',window.start,window.end));
    }
    if(type==='bstocks_opening')continue;
    for(const time of type==='bstocks'?referenceSchedule.bstocks:referenceSchedule.crypto){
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
export async function spotQuotes(assets:string[],signal:AbortSignal):Promise<Map<string,SpotQuote>>{
  try{
    const raw=await marketClient.cached('/ticker/24hr',0,signal,'report'),observedAt=Date.now(),wanted=new Set(assets),result=new Map<string,SpotQuote>();
    for(const item of parseObjectArray(raw)??[]){const symbol=typeof item.symbol==='string'?item.symbol:'',price=Number(item.lastPrice);if(wanted.has(symbol)&&Number.isFinite(price)&&price>0)result.set(symbol,{price:String(item.lastPrice),observedAt});}
    return result;
  }catch(error){if(signal.aborted)throw error;return new Map();}
}
