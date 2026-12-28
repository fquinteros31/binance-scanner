import { addDays,chileDate,chileTime,chileToUtc } from '../historical/time';

export type BounceWindowConfig={startTime:string;endTime:string;live:boolean};
export const defaultBounceWindow:BounceWindowConfig={startTime:'10:30',endTime:'10:30',live:true};
export const validBounceTime=(value:unknown):value is string=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
export function normalizeBounceWindow(value:unknown):BounceWindowConfig{
  const config=value as Partial<BounceWindowConfig>|null;
  return config&&validBounceTime(config.startTime)&&validBounceTime(config.endTime)&&typeof config.live==='boolean'?{startTime:config.startTime,endTime:config.endTime,live:config.live}:{...defaultBounceWindow};
}
export function bounceWindowStart(now:number,config:BounceWindowConfig=defaultBounceWindow){
  const date=chileTime(now,false)<config.startTime?addDays(chileDate(now),-1):chileDate(now);
  return chileToUtc(date,config.startTime);
}
export function bounceWindowEnd(start:number,config:BounceWindowConfig=defaultBounceWindow){
  const endTime=config.live?config.startTime:config.endTime;
  const date=addDays(chileDate(start),endTime<=config.startTime?1:0);
  return chileToUtc(date,endTime)-1;
}
export function nextBounceBoundary(now:number,config:BounceWindowConfig=defaultBounceWindow){
  return chileToUtc(addDays(chileDate(bounceWindowStart(now,config)),1),config.startTime);
}
