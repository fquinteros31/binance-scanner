import { paceScore } from '../utils/ranking';
import type { Pace } from '../utils/pace';
import { formatPercent } from '../utils/scanner';

export function PaceBadge({ pace }: { pace?: Pace }) {
  const color = pace?.direction === 'up' ? 'text-emerald-300' : pace?.direction === 'down' ? 'text-rose-300' : 'text-slate-300';
  return <div className="min-w-32" title={`Ritmo · minuto cerrado. ${pace?.reason ?? ''}`} data-testid="pace">
    <div className={`font-semibold ${color}`}>{pace?.direction === 'up' ? '↑ ' : pace?.direction === 'down' ? '↓ ' : pace?.direction === 'sideways' ? '↔ ' : ''}{paceScore(pace?.range) !== undefined ? `${paceScore(pace?.range)}/100 · ` : ''}{pace?.label ?? 'Midiendo'}</div>
    {pace?.closedMinute && <div className="text-[10px] text-slate-400">{pace.relativeVolume !== undefined && <>Vol. {pace.relativeVolume.toFixed(2)}× · </>}{pace.buyerRatio !== undefined && <>Compras {pace.buyerRatio.toFixed(0)}%</>}</div>}
    {pace?.closedMinute&&pace.trendNet!==undefined&&<div className="text-[10px] text-slate-400">Dirección 5m {pace.trendNet>=0?'+':''}{pace.trendNet.toFixed(2)}% · eficiencia {Math.round((pace.efficiency??0)*100)}/100</div>}
    {pace?.range !== undefined ? <><div className="text-[10px] text-slate-400 mt-1">Ritmo · minuto cerrado: {pace.range.toFixed(2)}%{pace.net !== undefined && <> · Neto: {pace.net > 0 ? '+' : ''}{pace.net.toFixed(2)}%</>}</div>{pace.updatedAt && Date.now() - pace.updatedAt > 120000 ? <div className="text-[10px] text-amber-300">Último cálculo hace {Math.floor((Date.now() - pace.updatedAt) / 1000)} s</div> : null}</> : <p className="text-[10px] text-slate-500 mt-1">Ritmo · minuto cerrado: {pace?.seconds ? `Faltan ≈${pace.seconds} s` : pace?.reason ?? 'Esperando un minuto observado'}</p>}
  </div>;
}
