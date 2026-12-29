import type { Candle } from '../utils/analysis';
import { chileDate } from '../historical/time';

export const largeTimeframes={'1m':60000,'3m':180000,'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':86400000} as const;
export type LargeTimeframe=keyof typeof largeTimeframes;
export type CandleOutcome='consumed'|'maintained'|'atHigh';
export const outcomeLabels:Record<CandleOutcome,string>={consumed:'Consumida',maintained:'Mantenida',atHigh:'Cerró en máximo'};
export type LargeSettings={thresholdPct:number;retentionPct:number;basis:'open'|'low';timeframe:LargeTimeframe};
export type LargeEvent={at:number;closeAt:number;open:number;high:number;low:number;close:number;risePct:number;closePct:number;retainedPct:number;outcome:CandleOutcome;volumeUSDT:number};
export type LargeSummary={symbol:string;events:LargeEvent[];observed:number;screened:number;expected:number;observedCandles:number;discardedDaily:number;expectedCandles:number;missingCandles:number;coverageComplete:boolean;counts:Record<CandleOutcome,number>;eventDays:number;averageGapDays?:number;eventsPerDay?:number;error?:string};

export function largeEvent(bar:Candle,settings:LargeSettings):LargeEvent|undefined{
  const base=settings.basis==='open'?bar.open:bar.low;
  if(base<=0||bar.volume<=0)return;
  const risePct=(bar.high/base-1)*100;
  // Strictly greater than the threshold, with a small rounding tolerance.
  if(risePct-settings.thresholdPct<=1e-9)return;
  const retainedPct=(bar.close-base)/(bar.high-base)*100;
  const outcome:CandleOutcome=retainedPct>=settings.retentionPct?(retainedPct>=99.9?'atHigh':'maintained'):'consumed';
  return {at:bar.time,closeAt:bar.closeTime,open:bar.open,high:bar.high,low:bar.low,close:bar.close,risePct,closePct:(bar.close/bar.open-1)*100,retainedPct,outcome,volumeUSDT:bar.quoteVolume};
}

export function summarizeLargeCandles(symbol:string,events:LargeEvent[],observed:number,expected:number,timeframe:LargeTimeframe,error?:string,screened=0):LargeSummary{
  const sorted=[...new Map(events.map(event=>[event.at,event])).values()].sort((a,b)=>a.at-b.at);
  const counts={consumed:0,maintained:0,atHigh:0};
  for(const event of sorted)counts[event.outcome]++;
  const missingCandles=Math.max(0,expected-observed-screened),coverageComplete=expected>0&&missingCandles===0&&!error;
  return {symbol,events:sorted,observed,screened,expected,observedCandles:observed,discardedDaily:screened,expectedCandles:expected,missingCandles,coverageComplete,counts,eventDays:new Set(sorted.map(event=>chileDate(event.at))).size,
    averageGapDays:sorted.length>1?(sorted.at(-1)!.at-sorted[0].at)/(sorted.length-1)/86400000:undefined,
    eventsPerDay:observed+screened>0?sorted.length/((observed+screened)*largeTimeframes[timeframe]/86400000):undefined,error};
}

export function filteredEvents(summary:LargeSummary,filter:'all'|CandleOutcome){return filter==='all'?summary.events:summary.events.filter(event=>filter==='maintained'?event.outcome!=='consumed':event.outcome===filter);}
