import { addDays,chileDate,chileToUtc,displayDate,validChileLocal } from '../historical/time';
import { defaultBounceWindow,type BounceWindowConfig } from './bounceWindow';
import { OPENING_START,sessionEnd,type OpenMarketTab } from './useOpenMarketData';

export type HistorySelection='live'|'previous1'|'previous2'|'previous3'|'previous4'|'range4'|`date:${string}`;
export type HistoryWindow={start:number;end:number;date:string};

export function historicalSelectionHour(tab:OpenMarketTab,bounceWindow:BounceWindowConfig=defaultBounceWindow){
  return tab==='bounce'?bounceWindow.startTime:tab==='crypto'||tab==='asia'?'21:00':OPENING_START;
}

export function historicalSelectionExplanation(tab:OpenMarketTab,selection:HistorySelection,now:number,bounceWindow:BounceWindowConfig=defaultBounceWindow):string|null{
  if(!selection.startsWith('date:'))return null;
  const date=selection.slice(5),hour=historicalSelectionHour(tab,bounceWindow);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return 'La fecha elegida no tiene un formato válido (AAAA-MM-DD).';
  if(!validChileLocal(date,hour))return `La fecha u hora ${date} ${hour} no existe en Chile por el cambio de horario; elige otra fecha.`;
  const start=chileToUtc(date,hour);
  if(start>=now)return `Selecciona una fecha válida cuya hora de inicio ya haya pasado en Chile. ${displayDate(date)} aún no comienza a las ${hour} en Chile.`;
  return null;
}

export function historicalSessionWindows(tab:OpenMarketTab,selection:HistorySelection,now:number,bounceWindow:BounceWindowConfig=defaultBounceWindow):HistoryWindow[]{
  if(selection==='live')return [];
  const hour=historicalSelectionHour(tab,bounceWindow);
  const today=chileDate(now);
  if(selection.startsWith('date:')){
    const date=selection.slice(5);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!validChileLocal(date,hour))return [];
    const start=chileToUtc(date,hour);
    return start<now?[{date,start,end:Math.min(sessionEnd(tab,start,bounceWindow),now-1)}]:[];
  }
  const offset=selection==='range4'?4:Number(selection.slice(-1));
  const dates=selection==='range4'?Array.from({length:5},(_,index)=>addDays(today,index-4)):[addDays(today,-offset)];
  return dates.map(date=>{const start=chileToUtc(date,hour);return {date,start,end:Math.min(sessionEnd(tab,start,bounceWindow),now-1)};}).filter(window=>window.start<=now);
}
