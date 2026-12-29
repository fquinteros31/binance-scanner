import type { UnusualReading } from './unusual';
import { asRecord, readPreference, writePreference } from '../services/preferences';
export type LastDrop={at:number;change:number;period:string;basis?:'low'};
const records=new Map<string,LastDrop>(),active=new Map<string,string>();
function parseRecords(value:unknown):Record<string,LastDrop>|undefined{
  const saved=asRecord(value);if(!saved)return undefined;
  const result:Record<string,LastDrop>={};
  for(const [key,raw] of Object.entries(saved)){
    const item=asRecord(raw);
    if(item&&typeof item.at==='number'&&Number.isFinite(item.at)&&typeof item.change==='number'&&Number.isFinite(item.change)&&typeof item.period==='string')
      result[key]={at:item.at,change:item.change,period:item.period,...(item.basis==='low'?{basis:'low' as const}:{})};
  }
  return result;
}
for(const [key,value] of Object.entries(readPreference('scanner_last_unusual_drops',parseRecords,{})))records.set(key,value);
function persist(){writePreference('scanner_last_unusual_drops',Object.fromEntries(records));}
export function rememberLastDrop(scope:string,symbol:string,reading:UnusualReading|undefined,now:number){
  const key=`${scope}:${symbol}`,event=reading?.events.filter(e=>e.direction==='down').sort((a,b)=>b.ratio-a.ratio)[0];
  if(!event){active.delete(key);return records.get(key);}
  // One active crossing is one event. Live percentage changes must not restart its age.
  const signature=`${event.period}:${event.threshold}:${event.direction}`;
  if(active.get(key)!==signature){records.set(key,{at:now,change:event.change,period:event.period});active.set(key,signature);persist();}
  else {const previous=records.get(key);if(previous&&event.change<previous.change){records.set(key,{...previous,change:event.change});persist();}}
  return records.get(key);
}
export function rememberHistoricalDrop(scope:string,symbol:string,candidate:LastDrop|undefined){
  const key=`${scope}:${symbol}`,previous=records.get(key);
  if(candidate&&(!previous||candidate.at>previous.at||candidate.at===previous.at&&candidate.change<previous.change)){
    records.set(key,candidate);
    persist();
    return candidate;
  }
  return previous;
}
