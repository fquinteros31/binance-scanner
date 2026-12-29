import { knownBStockSymbols } from '../utils/scannerUniverse';
import { marketClient } from '../services/market';
import { parseObjectArray } from '../services/marketQuote';
import { parseCandles,type Candle } from '../utils/analysis';
import { fetchCatalog } from '../bstocks/catalog';
import { largeEvent,largeTimeframes,summarizeLargeCandles,type LargeSettings,type LargeSummary } from './analysis';
import { lowDistancesFromDaily,type CoinLowDistances } from './lowDistances';
import { isRateLimitError } from '../services/marketError';

export type LargeQuery=LargeSettings&{start:number;end:number;scope:'crypto'|'custom';symbols:string[];minVolumeUSDT:number};
export type LargeProgress={done:number;total:number;requests:number;message:string};

export function validateLargeQuery(query:LargeQuery){
  if(!(query.timeframe in largeTimeframes))throw new Error('Timeframe no válido');
  if(!Number.isFinite(query.start)||!Number.isFinite(query.end)||query.start>=query.end)throw new Error('El período no es válido');
  if(!Number.isFinite(query.thresholdPct)||query.thresholdPct<=0)throw new Error('El umbral debe ser mayor que cero');
  if(!Number.isFinite(query.retentionPct)||query.retentionPct<0||query.retentionPct>100)throw new Error('La conservación debe estar entre 0 y 100%');
  if(!Number.isFinite(query.minVolumeUSDT)||query.minVolumeUSDT<0)throw new Error('El volumen mínimo no es válido');
}

const historyCache=new Map<string,Candle[]>();
export function clearLargeHistoryCache(){historyCache.clear();}
export async function historyPage(symbol:string,interval:string,start:number,end:number,now:number,signal:AbortSignal,onRequest:()=>void){
  signal.throwIfAborted();
  const key=`${symbol}:${interval}:${start}:${end}`;
  const saved=historyCache.get(key);
  if(saved){historyCache.delete(key);historyCache.set(key,saved);return saved;}
  onRequest();
  const size=interval==='1d'?86400000:largeTimeframes[interval as keyof typeof largeTimeframes];
  const bars=parseCandles(await marketClient.cached(`/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&startTime=${start}&endTime=${end}&limit=1000`,end<now-120000?86400000:0,signal),size);
  if(end<now-120000&&bars.length===Math.floor((end-start)/size)+1){
    historyCache.set(key,bars);
    if(historyCache.size>300)historyCache.delete(historyCache.keys().next().value!);
  }
  return bars;
}

export async function scanLargeHistory<T>(symbol:string,query:LargeQuery,now:number,signal:AbortSignal,onRequest:()=>void,evaluate:(bar:Candle)=>T|undefined,maximumChange:(daily:Candle)=>number){
  const size=largeTimeframes[query.timeframe],start=Math.ceil(query.start/size)*size;
  const exclusiveEnd=Math.min(query.end,Math.floor(now/size)*size),last=Math.floor((exclusiveEnd-size)/size)*size;
  const expected=Math.max(0,Math.floor((last-start)/size)+1),events:T[]=[];
  let observed=0,screened=0,error:string|undefined;
  try{
    const days=new Map<number,Candle>(),dayMs=86400000;
    if(expected>0&&query.timeframe!=='1d'){
      // The daily envelope bounds each smaller candle's possible movement,
      // including wicks that were completely reversed before the daily close.
      try{
        const firstDay=Math.floor(start/dayMs)*dayMs,lastDay=Math.floor(last/dayMs)*dayMs;
        for(let cursor=firstDay;cursor<=lastDay;){
          const page=await historyPage(symbol,'1d',cursor,lastDay+dayMs-1,now,signal,onRequest);
          if(!page.length)break;
          for(const bar of page)if(bar.time>=firstDay&&bar.time<=lastDay)days.set(bar.time,bar);
          const next=page.at(-1)!.time+dayMs;if(next<=cursor)break;cursor=next;
        }
      }catch(cause){if(signal.aborted||isRateLimitError(cause))throw cause;/* Missing daily data falls back to the full fine history. */}
    }
    const ranges:Array<{from:number;to:number}>=[];
    for(let day=Math.floor(start/dayMs)*dayMs;day<=last;day+=dayMs){
      signal.throwIfAborted();
      const from=Math.max(start,day),to=Math.min(last,day+dayMs-size),daily=days.get(day);
      if(from>to)continue;
      if(daily&&daily.time===day&&daily.closeTime>=to+size-1&&maximumChange(daily)-query.thresholdPct<=1e-9){
        screened+=Math.floor((to-from)/size)+1;continue;
      }
      const previous=ranges.at(-1);
      if(previous&&previous.to+size===from)previous.to=to;
      else ranges.push({from,to});
    }
    for(const {from,to} of ranges){
      for(let cursor=from;cursor<=to;){
        const pageEnd=Math.min(to,cursor+999*size);
        const bars=(await historyPage(symbol,query.timeframe,cursor,pageEnd,now,signal,onRequest)).filter(bar=>bar.time>=cursor&&bar.time<=pageEnd&&bar.closeTime<now&&bar.closeTime<query.end);
        if(!bars.length)break;
        observed+=bars.length;
        for(const bar of bars){const event=evaluate(bar);if(event)events.push(event);}
        const next=bars.at(-1)!.time+size;if(next<=cursor)break;cursor=next;
      }
    }
  }catch(cause){
    if(signal.aborted||isRateLimitError(cause))throw cause;
    error=cause instanceof Error?cause.message:'No se pudo consultar el historial';
  }
  return {symbol,events,observed,expected,error,screened};
}
export async function scanLargeSymbol(symbol:string,query:LargeQuery,now:number,signal:AbortSignal,onRequest:()=>void):Promise<LargeSummary>{
  const result=await scanLargeHistory(symbol,query,now,signal,onRequest,bar=>largeEvent(bar,query),daily=>(daily.high/daily.low-1)*100);
  return summarizeLargeCandles(symbol,result.events,result.observed,result.expected,query.timeframe,result.error,result.screened);
}

export async function scanLargeCandles(query:LargeQuery,onResult:(row:LargeSummary)=>void,onProgress:(value:LargeProgress)=>void,signal:AbortSignal){
  validateLargeQuery(query);
  const now=Date.now(),symbols=await largeSymbols(query,signal);
  let done=0,requests=0,stopped=false;
  const progress=(message:string)=>onProgress({done,total:symbols.length,requests,message});
  progress('Consultando velas cerradas…');
  const queue=[...symbols];
  await Promise.all(Array.from({length:4},async()=>{
    while(queue.length&&!stopped){
      signal.throwIfAborted();const symbol=queue.shift()!;
      try{
        const row=await scanLargeSymbol(symbol,query,now,signal,()=>{requests++;progress(`Analizando ${symbol}`);});
        if(stopped)return;
        onResult(row);done++;progress(`Analizado ${symbol}`);
      }catch(cause){stopped=true;throw cause;}
    }
  }));
  progress('Análisis completado');
}

export async function fetchCoinLowDistances(symbols:string[],now:number,signal:AbortSignal,onRequest:()=>void){
  const prices=new Map<string,number>();
  try{for(const ticker of await marketClient.tickers(signal))prices.set(ticker.symbol,Number(ticker.lastPrice));}
  catch(cause){if(signal.aborted||isRateLimitError(cause))throw cause;}
  const result=new Map<string,CoinLowDistances>(),day=86400000,dayStart=Math.floor(now/day)*day;
  const queue=[...new Set(symbols)].filter(symbol=>prices.has(symbol));
  await Promise.all(Array.from({length:4},async()=>{
    while(queue.length){
      signal.throwIfAborted();const symbol=queue.shift()!;
      try{
        const bars=await historyPage(symbol,'1d',dayStart-181*day,dayStart+day-1,now,signal,onRequest);
        const coin=lowDistancesFromDaily(bars,prices.get(symbol)!,now);
        if(coin)result.set(symbol,coin);
      }catch(cause){if(signal.aborted||isRateLimitError(cause))throw cause;/* Sin distancia para esta moneda; el ranking no depende de este cálculo. */}
    }
  }));
  return result;
}

export async function largeSymbols(query:Pick<LargeQuery,'scope'|'symbols'|'minVolumeUSDT'>,signal:AbortSignal){
  const allowed=await marketClient.symbols(signal);
  // Union the bundled/previous catalogue with the current catalogue so a
  // transient catalogue failure cannot reintroduce known stock tokens.
  const stocks=knownBStockSymbols();
  try{for(const asset of (await fetchCatalog(signal)).assets)stocks.add(asset.symbol);}catch(cause){if(signal.aborted)throw cause;}
  let symbols=[...allowed].filter(symbol=>!stocks.has(symbol)).sort();
  if(query.scope==='custom'){
    const chosen=[...new Set(query.symbols.map(symbol=>symbol.toUpperCase().replace(/[^A-Z0-9]/g,'')))];
    if(!chosen.length)throw new Error('Escribe al menos un s\u00edmbolo cripto Spot USDT');
    const missing=chosen.filter(symbol=>!allowed.has(symbol));
    if(missing.length)throw new Error(`No disponibles en Binance Spot: ${missing.join(', ')}`);
    symbols=chosen.filter(symbol=>!stocks.has(symbol));
  }else if(query.minVolumeUSDT>0){
    const tickers=parseObjectArray(await marketClient.cached('/ticker/24hr',10000,signal));
    if(!tickers)throw new Error('No se pudo verificar el volumen del mercado');
    const volumes=new Map<string,number>(tickers.flatMap(item=>typeof item.symbol==='string'?[[item.symbol,Number(item.quoteVolume)||0] as const]:[]));
    symbols=symbols.filter(symbol=>(volumes.get(symbol)??0)>=query.minVolumeUSDT).sort((a,b)=>(volumes.get(b)??0)-(volumes.get(a)??0));
  }
  if(!symbols.length)throw new Error('No hay pares que cumplan la selección de activos');
  return symbols;
}
