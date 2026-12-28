import type { PriceRange } from '../utils/priceRange';
import { formatPrice } from '../utils/binance';

export function PriceRangeCell({range,now}:{range?:PriceRange;now:number}){
  if(!range||now-range.updatedAt>180000)return <span className="text-slate-500">Historial insuficiente o actualizando</span>;
  const color=range.zone==='Baja'?'text-sky-300':range.zone==='Alta'?'text-amber-300':'text-slate-300';
  return <div className="min-w-44 space-y-1" title={`Desde ${new Date(range.start).toISOString()} hasta ${new Date(range.end).toISOString()}. Resolución ${range.resolution/60000} min. Actualizado hace ${Math.max(0,Math.floor((now-range.updatedAt)/1000))} s.`}>
    <strong className="font-mono">{range.widthPct.toFixed(2)}% de amplitud</strong>
    <div className="font-mono text-[10px]">{formatPrice(range.low)} → {formatPrice(range.high)}</div>
    <div className={color}>{range.zone}{range.positionPct!==undefined?` · ${range.positionPct.toFixed(1)}% del rango`:''}</div>
    {range.positionPct!==undefined&&<div className="h-1.5 rounded bg-slate-700" aria-hidden="true"><div className="h-full rounded bg-sky-400" style={{width:`${Math.max(0,Math.min(100,range.positionPct))}%`}}/></div>}
    <small className="block text-slate-400">Desde mín. {range.fromLowPct.toFixed(2)}% · hasta máx. {range.toHighPct.toFixed(2)}%</small>
  </div>;
}
