import type { ProcessedCoin } from '../types';

// A row belongs to the principal table as soon as it matches or is pinned.
// Excluding it from this market also clears its secondary retention immediately.
export function retentionMarketForUnusual(market:ProcessedCoin[],matches:ProcessedCoin[],pins:string[]){
  const principal=new Set([...matches.map(coin=>coin.symbol),...pins]);
  return market.filter(coin=>!principal.has(coin.symbol)).map(coin=>({...coin,isPinned:false,isOutsideFilter:true,isUnusualWatch:true}));
}
