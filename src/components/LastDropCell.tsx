import type { LastDrop } from '../utils/lastUnusualDrop';
export function LastDropCell({drop,now}:{drop?:LastDrop;now:number}){
  if(!drop)return <span className="text-slate-500">Sin registro</span>;
  const minutes=Math.max(0,Math.floor((now-drop.at)/60000));
  return <div className="min-w-32 text-xs text-rose-300"><strong>{drop.change.toFixed(2)}% · {drop.period}</strong><small className="block text-slate-400">hace {minutes<1?'menos de 1 min':minutes<60?`${minutes} min`:`${Math.floor(minutes/60)} h ${minutes%60} min`}{drop.basis==='low'?' · hasta mínimo':''}</small></div>;
}
