import type { UnusualReading } from './unusual';
export type LastDrop={at:number;change:number;period:string;basis?:'low'};
const records=new Map<string,LastDrop>(),active=new Map<string,string>();
try{for(const [k,v] of Object.entries(JSON.parse(localStorage.getItem('scanner_last_unusual_drops')??'{}')))if((v as LastDrop)?.at)records.set(k,v as LastDrop);}catch{}
export function rememberLastDrop(scope:string,symbol:string,reading:UnusualReading|undefined,now:number){
  const key=`${scope}:${symbol}`,event=reading?.events.filter(e=>e.direction==='down').sort((a,b)=>b.ratio-a.ratio)[0];
  if(!event){active.delete(key);return records.get(key);}
  // One active crossing is one event. Live percentage changes must not restart its age.
  const signature=`${event.period}:${event.threshold}:${event.direction}`;
  if(active.get(key)!==signature){records.set(key,{at:now,change:event.change,period:event.period});active.set(key,signature);try{localStorage.setItem('scanner_last_unusual_drops',JSON.stringify(Object.fromEntries(records)));}catch{}}
  else {const previous=records.get(key);if(previous&&event.change<previous.change){records.set(key,{...previous,change:event.change});try{localStorage.setItem('scanner_last_unusual_drops',JSON.stringify(Object.fromEntries(records)));}catch{}}}
  return records.get(key);
}
export function rememberHistoricalDrop(scope:string,symbol:string,candidate:LastDrop|undefined){
  const key=`${scope}:${symbol}`,previous=records.get(key);
  if(candidate&&(!previous||candidate.at>previous.at||candidate.at===previous.at&&candidate.change<previous.change)){
    records.set(key,candidate);
    try{localStorage.setItem('scanner_last_unusual_drops',JSON.stringify(Object.fromEntries(records)));}catch{}
    return candidate;
  }
  return previous;
}
