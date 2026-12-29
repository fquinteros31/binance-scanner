import type { Candle } from '../utils/analysis';
import { chileDate } from '../historical/time';
import { largeTimeframes,type LargeTimeframe } from './analysis';

export type DropOutcome='full'|'partial'|'none'|'watching'|'incomplete';
export const dropOutcomeLabels:Record<DropOutcome,string>={full:'Recuperación completa',partial:'Rebote incompleto',none:'Sin rebote',watching:'Observación en curso',incomplete:'Datos incompletos'};
export type DropEvent={at:number;closeAt:number;open:number;high:number;low:number;close:number;dropPct:number;closePct:number;volumeUSDT:number};
export type DropReading=DropEvent&{outcome:DropOutcome;observationEnd:number;observedUntil:number;expected:number;observed:number;maximumPrice:number;latestPrice:number;subsequentLow:number;reboundPct:number;recoveredPct:number;latestRecoveredPct:number;recoveredAt?:number;error?:string};
export type DropSummary={symbol:string;events:DropReading[];observed:number;screened:number;expected:number;observedCandles:number;discardedDaily:number;expectedCandles:number;missingCandles:number;coverageComplete:boolean;error?:string;counts:Record<DropOutcome,number>;eventDays:number;averageGapDays?:number;eventsPerDay?:number};

export function dropEvent(bar:Candle,thresholdPct:number):DropEvent|undefined{
  if(![bar.open,bar.high,bar.low,bar.close,bar.volume,thresholdPct].every(Number.isFinite)||bar.open<=0||bar.low<=0||bar.volume<=0||thresholdPct<=0)return;
  const dropPct=(1-bar.low/bar.open)*100;
  if(dropPct-thresholdPct<=1e-9)return;
  return {at:bar.time,closeAt:bar.closeTime,open:bar.open,high:bar.high,low:bar.low,close:bar.close,dropPct,closePct:(bar.close/bar.open-1)*100,volumeUSDT:bar.quoteVolume};
}

export function evaluateDropRebound(event:DropEvent,bars:Candle[],hours:number,now:number,error?:string):DropReading{
  const start=event.closeAt+1,observationEnd=start+hours*3600000,observedUntil=Math.max(start,Math.min(observationEnd,Math.floor(now/60000)*60000));
  const samples=[...new Map(bars.filter(bar=>bar.time>=start&&bar.closeTime<observedUntil&&bar.closeTime===bar.time+59999).map(bar=>[bar.time,bar])).values()].sort((a,b)=>a.time-b.time);
  const expected=Math.max(0,(observedUntil-start)/60000),observed=samples.length;
  const continuous=observed===expected&&samples.every((bar,index)=>bar.time===start+index*60000);
  // The candle's final close is after its low. Its HIGH may have been before the fall.
  const maximumPrice=samples.reduce((high,bar)=>Math.max(high,bar.high),event.close),latestPrice=samples.at(-1)?.close??event.close;
  const subsequentLow=samples.reduce((low,bar)=>Math.min(low,bar.low),event.close);
  const full=maximumPrice>=event.open,loss=event.open-event.low;
  const recoveredPct=(maximumPrice-event.low)/loss*100;
  const outcome:DropOutcome=full?'full':error||!continuous?'incomplete':observationEnd>now?'watching':recoveredPct>1e-9?'partial':'none';
  const recoveredAt=event.close>=event.open?event.closeAt:samples.find(bar=>bar.high>=event.open)?.time;
  return {...event,outcome,observationEnd,observedUntil,expected,observed,maximumPrice,latestPrice,subsequentLow,
    reboundPct:(maximumPrice/event.low-1)*100,recoveredPct,latestRecoveredPct:(latestPrice-event.low)/loss*100,recoveredAt,error};
}

export function summarizeDrops(symbol:string,events:DropReading[],observed:number,screened:number,expected:number,timeframe:LargeTimeframe,error?:string):DropSummary{
  const ordered=[...new Map(events.map(event=>[event.at,event])).values()].sort((a,b)=>a.at-b.at);
  const counts:Record<DropOutcome,number>={full:0,partial:0,none:0,watching:0,incomplete:0};
  ordered.forEach(event=>counts[event.outcome]++);
  const missingCandles=Math.max(0,expected-observed-screened),coverageComplete=expected>0&&missingCandles===0&&!error;
  return {symbol,events:ordered,observed,screened,expected,observedCandles:observed,discardedDaily:screened,expectedCandles:expected,missingCandles,coverageComplete,error,counts,eventDays:new Set(ordered.map(event=>chileDate(event.at))).size,
    averageGapDays:ordered.length>1?(ordered.at(-1)!.at-ordered[0].at)/(ordered.length-1)/86400000:undefined,
    eventsPerDay:observed+screened>0?ordered.length/((observed+screened)*largeTimeframes[timeframe]/86400000):undefined};
}
