import type { MarketColumn } from './SortableMarketTable';

export function starColumn<T>(symbol:(row:T)=>string,pins:string[],togglePin:(symbol:string)=>void):MarketColumn<T>{
  return {key:'star',label:'★',value:row=>Number(pins.includes(symbol(row))),render:row=>{
    const name=symbol(row),active=pins.includes(name);
    return <button type="button" aria-label={`Estrella ${name}`} aria-pressed={active} className={active?'text-amber-300':'text-slate-500'} onClick={event=>{event.stopPropagation();togglePin(name);}}>{active?'★':'☆'}</button>;
  }};
}
