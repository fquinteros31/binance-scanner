import type { RecoveryReading } from '../utils/sustainedRecovery';
export function RecoveryBadge({reading}:{reading?:RecoveryReading}){
  if(!reading)return <span className="text-slate-500">Pendiente</span>;
  const color=reading.score>=75?'text-emerald-300':reading.score>=50?'text-amber-200':'text-slate-400';
  return <div className="min-w-40 text-xs" title="Puntuación heurística: tamaño y continuidad de la caída, contexto rojo, giro reciente y recuperación todavía no extendida. No es probabilidad."><strong className={color}>{reading.score}/100 · {reading.label}</strong><small className="block">{reading.period} · caída −{reading.fall.toFixed(2)}%</small><small className="block">Desde mínimo +{reading.distance.toFixed(2)}% · recuperado {(reading.recovered*100).toFixed(0)}%</small></div>;
}
