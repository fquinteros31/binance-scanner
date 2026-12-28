import type { Candle } from '../utils/analysis';
import { historyPage,largeSymbols,scanLargeHistory,validateLargeQuery,type LargeProgress,type LargeQuery } from './service';
import { dropEvent,evaluateDropRebound,summarizeDrops,type DropSummary } from './drops';
import { isRateLimitError } from '../services/marketError';

export type DropQuery=Omit<LargeQuery,'basis'|'retentionPct'>&{reboundHours:number};
const baseQuery=(query:DropQuery):LargeQuery=>({...query,basis:'open',retentionPct:50});
export function validateDropQuery(query:DropQuery){
  validateLargeQuery(baseQuery(query));
  if(query.thresholdPct>=100)throw new Error('La caída debe ser mayor que 0 y menor que 100%');
  if(!Number.isInteger(query.reboundHours)||query.reboundHours<1||query.reboundHours>168)throw new Error('Observa el rebote durante 1 a 168 horas enteras');
}

export async function scanDropSymbol(symbol:string,query:DropQuery,now:number,signal:AbortSignal,onRequest:()=>void):Promise<DropSummary>{
  const detected=await scanLargeHistory(symbol,baseQuery(query),now,signal,onRequest,bar=>dropEvent(bar,query.thresholdPct),daily=>(1-daily.low/daily.high)*100);
  const ranges:{start:number;end:number}[]=[];
  for(const event of detected.events){
    const start=event.closeAt+1,end=Math.min(start+query.reboundHours*3600000,Math.floor(now/60000)*60000);
    if(end<=start)continue;
    const previous=ranges.at(-1);
    if(previous&&start<=previous.end)previous.end=Math.max(previous.end,end);else ranges.push({start,end});
  }
  const minutes:Candle[]=[],failures:{start:number;end:number;message:string}[]=[];
  for(const range of ranges){
    try{
      for(let cursor=range.start;cursor<range.end;){
        signal.throwIfAborted();const end=Math.min(range.end-60000,cursor+999*60000);
        const page=(await historyPage(symbol,'1m',cursor,end,now,signal,onRequest)).filter(bar=>bar.time>=cursor&&bar.time<=end&&bar.closeTime<range.end);
        if(!page.length)break;
        minutes.push(...page);const next=page.at(-1)!.time+60000;if(next<=cursor)break;cursor=next;
      }
    }catch(cause){
      if(signal.aborted||isRateLimitError(cause))throw cause;
      failures.push({...range,message:cause instanceof Error?cause.message:'No se pudo consultar el rebote'});
    }
  }
  const unique=[...new Map(minutes.map(bar=>[bar.time,bar])).values()].sort((a,b)=>a.time-b.time);
  const lower=(time:number)=>{let left=0,right=unique.length;while(left<right){const mid=(left+right)>>>1;if(unique[mid].time<time)left=mid+1;else right=mid;}return left;};
  const events=detected.events.map(event=>{
    signal.throwIfAborted();const start=event.closeAt+1,end=start+query.reboundHours*3600000;
    const error=failures.find(failure=>failure.start<end&&failure.end>start)?.message;
    return evaluateDropRebound(event,unique.slice(lower(start),lower(end)),query.reboundHours,now,error);
  });
  return summarizeDrops(symbol,events,detected.observed,detected.screened,detected.expected,query.timeframe,detected.error??failures[0]?.message);
}

export async function scanLargeDrops(query:DropQuery,onResult:(row:DropSummary)=>void,onProgress:(progress:LargeProgress)=>void,signal:AbortSignal){
  validateDropQuery(query);const now=Date.now(),symbols=await largeSymbols(query,signal),queue=[...symbols];
  let done=0,requests=0,stopped=false;
  const progress=(message:string)=>onProgress({done,total:symbols.length,requests,message});
  progress('Buscando caídas y observando su recuperación…');
  await Promise.all(Array.from({length:4},async()=>{
    while(queue.length&&!stopped){
      signal.throwIfAborted();const symbol=queue.shift()!;
      try{
        const row=await scanDropSymbol(symbol,query,now,signal,()=>{requests++;progress(`Caídas y rebotes · ${symbol}`);});
        if(stopped)return;onResult(row);done++;progress(`Analizado ${symbol}`);
      }catch(cause){stopped=true;throw cause;}
    }
  }));
  progress('Análisis de caídas completado');
}
