import { momentumScore } from '../utils/ranking';
import type { Momentum } from '../utils/momentum';
import { formatPercent } from '../utils/scanner';
export function MomentumBadge({ reading }: { reading?: Momentum }) {
  const stage = reading?.stage ?? 'measuring';
  const labels = { measuring: 'Midiendo impulso', none: 'Sin subida sostenida', early: 'Impulso temprano', sustained: 'Subida sostenida', extended: 'Extendida · no perseguir' };
  return <div data-testid="momentum" data-stage={stage} title={reading?.reason} className={`min-w-36 ${stage === 'extended' ? 'text-orange-300' : stage === 'early' || stage === 'sustained' ? 'text-emerald-300' : 'text-slate-500'}`}>
    <div className="font-semibold">{momentumScore(reading) !== undefined ? `${momentumScore(reading)}/100 · ` : ''}{labels[stage]}</div>
    {reading?.net !== undefined ? <><div className="font-mono text-[10px]">{formatPercent(reading.net)} / ≈3 min</div><details className="text-[10px] mt-1"><summary>Ver continuidad</summary>Avance neto / recorrido: {Math.round((reading.efficiency ?? 0) * 100)}% · intervalos al alza: {Math.round((reading.rising ?? 0) * 100)}% · retroceso máximo: {reading.drawdown?.toFixed(2)}%<p>{reading.reason}</p></details></> : <p className="text-[10px]">{reading?.reason ?? 'Necesita 3 min observados'}</p>}
    {reading?.updatedAt && Date.now() - reading.updatedAt > 15_000 ? <p className="text-[10px] text-amber-300">Último cálculo · actualizando</p> : null}
  </div>;
}
