import type { RequestPriority } from '../services/requestScheduler';
import { marketClient } from '../services/market';
import type { Candle } from '../utils/analysis';

export const candleSizes={ '1s':1000,'1m':60000,'1h':3600000,'1d':86400000 } as const;
export function historicalCandles(symbol:string,interval:keyof typeof candleSizes,start:number,end:number,signal:AbortSignal,onRequest?:()=>void,cacheMs=300000,priority:RequestPriority='normal'):Promise<Candle[]>{
  return marketClient.candleCache.range(symbol,interval,start,end,signal,onRequest,cacheMs,priority);
}
