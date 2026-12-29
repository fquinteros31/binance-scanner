import { addDays } from '../historical/time';
import { usSession } from '../bstocks/session';
import type { CustomDay } from './customDate';

export type Direction='UP'|'DOWN'|'FLAT';
type Counts=Record<Direction,number>;
export type NextWindowReading={status:'READY'|'INSUFFICIENT'|'IN_PROGRESS'|'INCOMPLETE';targetDate?:string;referenceDate?:string;sample:number;similar:number;flatBandPct?:number;inputBandPct?:number;lastDirection?:Direction;scores?:Counts;bias?:Direction|'UNDEFINED';evidence:'ESCASA'|'LIMITADA'|'MODERADA';counts?:Counts};
const empty=():Counts=>({UP:0,DOWN:0,FLAT:0});
const direction=(change:number,band:number):Direction=>change>band?'UP':change<-band?'DOWN':'FLAT';
const flatBand=(values:number[])=>{const absolute=values.map(Math.abs).sort((a,b)=>a-b),middle=Math.floor(absolute.length/2),median=absolute.length%2?absolute[middle]:(absolute[middle-1]+absolute[middle])/2;return Math.max(.25,Math.min(1.5,median*.25));};
const nyFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const regularCache=new Map<string,{date:string;start:number;end:number;basis?:string}|undefined>();
function nyToUtc(date:string,time:string){
  const [year,month,day]=date.split('-').map(Number),[hour,minute]=time.split(':').map(Number),wanted=Date.UTC(year,month-1,day,hour,minute);
  let guess=wanted;
  for(let index=0;index<4;index++){
    const parts=Object.fromEntries(nyFormatter.formatToParts(guess).map(part=>[part.type,part.value]));
    guess+=wanted-Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute);
  }
  return guess;
}
export function usRegularWindow(date:string){
  if(regularCache.has(date))return regularCache.get(date);
  const session=usSession(nyToUtc(date,'12:00'));
  if(!session.known||!session.businessDay){regularCache.set(date,undefined);return undefined;}
  const close=`${String(Math.floor(session.closeMinute/60)).padStart(2,'0')}:${String(session.closeMinute%60).padStart(2,'0')}`;
  const window={date,start:nyToUtc(date,'09:30'),end:nyToUtc(date,close)-1,basis:session.calendarBasis};
  if(regularCache.size>500)regularCache.clear();regularCache.set(date,window);
  return window;
}
export function nextUsSessionDate(date:string){let next=addDays(date,1);for(let attempt=0;attempt<10;attempt++,next=addDays(next,1))if(usRegularWindow(next))return next;return undefined;}

export function evaluateNextWindow(days:CustomDay[],outcomeDays:CustomDay[]=days):NextWindowReading{
  const ordered=[...days].sort((a,b)=>a.date.localeCompare(b.date));
  const last=ordered.at(-1),valid=ordered.filter(day=>usRegularWindow(day.date)&&day.quality==='OK'&&day.changePct!==undefined);
  const reference=last&&!usRegularWindow(last.date)||last?.quality==='PENDIENTE'?valid.at(-1):last;
  const base={sample:0,similar:0,evidence:'ESCASA' as const,referenceDate:reference?.date,targetDate:reference?nextUsSessionDate(reference.date):undefined};
  if(last&&usRegularWindow(last.date)&&last.quality==='EN_CURSO')return {...base,status:'IN_PROGRESS'};
  if(!reference||reference.quality!=='OK'||reference.changePct===undefined)return {...base,status:'INCOMPLETE'};
  if(valid.length<4)return {...base,status:'INSUFFICIENT'};
  const validOutcomes=outcomeDays.filter(day=>day.date<=reference.date&&usRegularWindow(day.date)&&day.quality==='OK'&&day.changePct!==undefined),outcomesByDate=new Map(validOutcomes.map(day=>[day.date,day]));
  const inputBandPct=flatBand(valid.map(day=>day.changePct!));
  const flatBandPct=flatBand(validOutcomes.length?validOutcomes.map(day=>day.changePct!):valid.map(day=>day.changePct!));
  const counts=empty(),similarCounts=empty(),lastDirection=direction(reference.changePct,inputBandPct);
  let sample=0,similar=0;
  for(const prior of valid){
    const nextDate=nextUsSessionDate(prior.date),next=nextDate?outcomesByDate.get(nextDate):undefined;
    if(prior.date>=reference.date||!next||next.date>reference.date)continue;
    const outcome=direction(next.changePct!,flatBandPct);counts[outcome]++;sample++;
    if(direction(prior.changePct!,inputBandPct)===lastDirection){similarCounts[outcome]++;similar++;}
  }
  const evidence=sample>=20&&similar>=6?'MODERADA':sample>=7&&similar>=2?'LIMITADA':'ESCASA';
  if(sample<3)return {...base,status:'INSUFFICIENT',sample,similar,flatBandPct,inputBandPct,lastDirection,counts,evidence};
  // Smoothed historical transition frequencies. No calibration claim is made.
  const outcomes:Direction[]=['UP','DOWN','FLAT'],priorWeight=8;
  const weights=outcomes.map(kind=>(similarCounts[kind]+priorWeight*(counts[kind]+2)/(sample+6))/(similar+priorWeight));
  const raw=weights.map(value=>value*100),whole=raw.map(Math.floor);
  let remaining=100-whole.reduce((sum,value)=>sum+value,0);
  for(const index of [0,1,2].sort((a,b)=>(raw[b]-whole[b])-(raw[a]-whole[a])))if(remaining-->0)whole[index]++;
  const scores={UP:whole[0],DOWN:whole[1],FLAT:whole[2]};
  const ranked=[...outcomes].sort((a,b)=>scores[b]-scores[a]);
  const bias=sample>=6&&scores[ranked[0]]-scores[ranked[1]]>=10?ranked[0]:'UNDEFINED';
  return {status:'READY',referenceDate:reference.date,targetDate:nextUsSessionDate(reference.date),sample,similar,flatBandPct,inputBandPct,lastDirection,scores,bias,evidence,counts};
}
