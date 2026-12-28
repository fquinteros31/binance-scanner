import type { BottomTimeframe, ProcessedCoin, ScannerModule } from '../types';
import { displayPlanFor as entryPlan, displaySignalFor } from '../utils/displayMemory';
import { formatPrice } from '../utils/binance';
import { formatPercent } from '../utils/scanner';

export function EntryWatch({ coin, module, timeframes, now, compact = false }: { coin: ProcessedCoin; module: ScannerModule; timeframes: BottomTimeframe[]; now: number; compact?: boolean }) {
  const plan = entryPlan(coin, module, timeframes, now);
  return <div className={compact ? 'min-w-36 max-w-52 space-y-2 text-xs' : 'min-w-60 max-w-80 space-y-2 text-xs'} data-testid="entry-watch">
    {!compact && <div className={plan.confirmed ? 'text-emerald-300' : 'text-amber-200'}>{plan.status}</div>}
    {!plan.levels.length && <span className="text-slate-500">—</span>}
    {(compact ? plan.levels.slice(0, 1) : plan.levels).map(level => <div key={level.label}>
      <div className="text-slate-400">{level.label}</div>
      <div className="font-mono text-slate-100">{formatPrice(level.price)} {!compact && <span className="text-sky-300">({formatPercent(level.distance)})</span>}</div>
      <details className="text-[10px] text-slate-400 mt-1"><summary className="cursor-pointer">Qué esperar</summary><p className="mt-1">{level.condition}</p></details>
    </div>)}
    {compact && plan.levels.length > 1 && <details className="text-[10px] text-slate-400"><summary className="cursor-pointer">Alternativa de retroceso</summary><p>{plan.levels[1].label}: <span className="font-mono text-slate-100">{formatPrice(plan.levels[1].price)} ({formatPercent(plan.levels[1].distance)})</span></p><p>{plan.levels[1].condition}</p></details>}
  </div>;
}
