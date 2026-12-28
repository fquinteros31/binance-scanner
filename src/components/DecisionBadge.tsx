import { decisionScore } from '../utils/ranking';
import type { EntryPlan } from '../utils/entry';

export const decisionLabels = { waiting: 'Esperar', confirmed: 'Confirmada', extended: 'Precio extendido', invalidated: 'Señal invalidada', unavailable: 'Sin datos recientes' };
const styles = { waiting: 'text-amber-200 border-amber-500/30', confirmed: 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10', extended: 'text-orange-300 border-orange-500/30', invalidated: 'text-rose-300 border-rose-500/30', unavailable: 'text-slate-400 border-slate-700' };

export function DecisionBadge({ plan }: { plan: EntryPlan }) {
  const seconds = plan.closeInSeconds;
  return <div className={`rounded-lg border p-2 min-w-48 max-w-64 ${styles[plan.state]}`} data-testid="decision" data-state={plan.state}>
    <div className="font-semibold">{decisionScore(plan.state) !== undefined ? `${decisionScore(plan.state)}/100 · ` : ''}{decisionLabels[plan.state]}</div>
    {plan.confirmed ? <p className="mt-1 text-[10px]">Ruptura en cierre validada; evaluar entrada</p> : <div className="text-[10px] text-slate-300 mt-1 space-y-1">{plan.missing.slice(0, 2).map(reason => <div key={reason}>{reason}</div>)}{plan.missing.length > 2 && <details><summary className="cursor-pointer">{plan.missing.length - 2} condiciones más</summary>{plan.missing.slice(2).map(reason => <p key={reason}>{reason}</p>)}</details>}</div>}
    {seconds !== undefined && <p className="text-[10px] text-slate-500 mt-1">Próximo cierre 5 min: {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} · análisis posterior</p>}
  </div>;
}
