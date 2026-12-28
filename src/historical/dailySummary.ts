import { compactPriceRuns } from './flatRuns';
import type { Candle } from '../utils/analysis';
import { addDays,chileDate,chileOffset,chileTime,chileToUtc,datesBetween } from './time';

const price=(value?:number)=>value!==undefined&&Number.isFinite(value)?String(value):'-';
const percent=(from:number|undefined,to:number)=>from!==undefined&&from>0&&Number.isFinite(to)?`${((to/from-1)*100).toFixed(2)}%`:'-';
const matching=(a:number,b:number)=>Math.abs(a-b)<=Math.max(Math.abs(a),Math.abs(b),1)*1e-10;
const minuteLabel=(time:number)=>`${chileDate(time)} ${chileTime(time,false)} (${chileOffset(time)})`;

export function openingDayWindow(date:string){
  return {start:chileToUtc(date,'10:30'),end:chileToUtc(addDays(date,1),'10:30')-60000};
}

// Compact repeated extrema timestamps without bridging a minute that did not touch the extreme.
function extremeMinutes(bars:Candle[]){
  const spans:{first:number;last:number;count:number}[]=[];
  for(const bar of bars){const last=spans.at(-1);if(last&&last.last+60000===bar.time){last.last=bar.time;last.count++;}else spans.push({first:bar.time,last:bar.time,count:1});}
  return spans.map(span=>span.count===1?minuteLabel(span.first):`${minuteLabel(span.first)} → ${minuteLabel(span.last)} (${span.count} velas 1m)`).join('; ');
}
type DayRow={date:string;start:number;end:number;columns:string[];complete:boolean;open?:number;high?:number;low?:number;close?:number;quoteVolume?:number;observed?:number};
export function dailySummaryRows(start:string,end:string,minutes:Candle[],now:number,selectedDates=datesBetween(start,end)):string[]{
  const unique=[...new Map(minutes.map(bar=>[bar.time,bar])).values()].sort((a,b)=>a.time-b.time);
  const days=selectedDates.map((date):DayRow=>{
    const window=openingDayWindow(date),cutoff=Math.min(window.end,Math.floor(now/60000)*60000);
    const bars=unique.filter(bar=>bar.time>=window.start&&bar.time<=cutoff);
    const base={date,start:window.start,end:window.end+60000};
    if(!bars.length)return {...base,complete:false,columns:[date,now<window.start?'NO_INICIADO':'SIN_DATOS',...Array(14).fill('-')]};
    const expected=Math.floor((cutoff-window.start)/60000)+1;
    const complete=bars.length===expected&&bars[0].time===window.start&&bars.at(-1)!.time===cutoff;
    const ongoing=now<window.end+60000;
    const state=complete?(ongoing?'EN_CURSO':'COMPLETO'):(ongoing?'EN_CURSO · INCOMPLETO':'INCOMPLETO');
    const high=Math.max(...bars.map(bar=>bar.high)),low=Math.min(...bars.map(bar=>bar.low));
    const lows=bars.filter(bar=>matching(bar.low,low)),highs=bars.filter(bar=>matching(bar.high,high));
    const order=state!=='COMPLETO'?'NO_VERIFICABLE':high===low?'SIN_VARIACIÓN':lows.at(-1)!.time<highs[0].time?'MÍN→MÁX':highs.at(-1)!.time<lows[0].time?'MÁX→MÍN':'NO_VERIFICABLE';
    const open=bars[0].time===window.start?bars[0].open:undefined,close=bars.at(-1)!.close;
    const volume=bars.reduce((sum,bar)=>sum+bar.quoteVolume,0);
    return {...base,complete:state==='COMPLETO',open,high,low,close,quoteVolume:volume,observed:bars.length,
      columns:[date,state,price(open),price(high),price(low),price(close),percent(open,close),percent(open,high),percent(open,low),percent(low,close),percent(high,close),percent(low,high),extremeMinutes(lows),extremeMinutes(highs),order,price(volume)]};
  });
  return compactPriceRuns(days,day=>day).map(run=>{
    const columns=[...run.first.columns];
    if(run.rows>1){
      columns[0]=`${run.first.date} → ${chileDate(run.last.end)} ${chileTime(run.last.end)} (fin exclusivo)`;
      columns[1]+=` · SIN_MOVIMIENTO × ${run.rows}`;
      columns[12]=columns[13]=`${minuteLabel(run.first.start)} → ${minuteLabel(run.last.end-60000)} (${run.observed} velas 1m)`;
      columns[15]=price(run.quoteVolume);
    }
    return '| '+[...columns,String(run.rows)].join(' | ')+' |';
  });
}
