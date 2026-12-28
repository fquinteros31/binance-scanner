import type { reboundFrames } from '../bstocks/reboundFrames';
type Frame=NonNullable<ReturnType<typeof reboundFrames>['combined']> | NonNullable<ReturnType<typeof reboundFrames>['frames']['15m']>;
export function ReboundCell({reading}:{reading?:Frame}) {
  if(!reading) return <span className="text-slate-500">Pendiente</span>;
  return <div className="min-w-36 text-xs" title={`Caída desde máximo anterior: ${reading.fall.toFixed(2)}%. Mínimo ${reading.low}; vela ${new Date(reading.lowAt).toLocaleString('es-CL')}. Recuperado ${(reading.recovery*100).toFixed(1)}% del tramo perdido. Puntuación heurística, no probabilidad.`}><strong className={reading.eligible?'text-emerald-300':reading.score===0?'text-slate-400':'text-amber-200'}>{reading.score}/100 · {reading.label}</strong><small className="block">{reading.period} · caída −{reading.fall.toFixed(2)}%</small><small className="block">Desde mínimo +{reading.distance.toFixed(2)}% · recuperado {(reading.recovery*100).toFixed(1)}%</small>{!reading.fresh&&<small className="text-amber-300">Última lectura · actualizando</small>}</div>;
}
