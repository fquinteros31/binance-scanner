// Panels can retain earlier events across a live code update. Always select
// the newest visible event per symbol, regardless of the input order.
export function latestRapidEvents<T extends {symbol:string;at:number}>(events:T[],now:number,retentionMinutes:number):T[]{
  const latest=new Map<string,T>();
  for(const event of events){
    if(event.at>now||now-event.at>=retentionMinutes*60000)continue;
    const previous=latest.get(event.symbol);
    if(!previous||event.at>previous.at)latest.set(event.symbol,event);
  }
  return [...latest.values()].sort((a,b)=>b.at-a.at);
}
