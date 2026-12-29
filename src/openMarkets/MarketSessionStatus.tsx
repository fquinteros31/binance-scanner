import { chileDate, chileTime } from '../historical/time';
import { marketSessionPhase, sessionSpanLabel } from './marketSession';

export function MarketSessionStatus({ start, end, now, partial = false, note, showNote = false, label, schedule }: {
  start: number;
  end: number;
  now: number;
  partial?: boolean;
  note?: string;
  showNote?: boolean;
  label?: string;
  schedule?: string;
}) {
  const phase = marketSessionPhase(now, start, end, partial);
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-300" data-testid="market-session-status" role="status">
    {label && schedule && <span data-testid="market-session-coverage">Cobertura {label}: {schedule}</span>}
    <span>Sesión en Chile: <strong>{sessionSpanLabel(start, end)}</strong> (fin exclusivo)</span>
    <span>Estado: <strong className={phase === 'Parcial' ? 'text-amber-300' : phase === 'En curso' ? 'text-emerald-300' : 'text-slate-200'}>{phase}</strong></span>
    <span>Hora de Chile: {chileDate(now)} {chileTime(now, false)}</span>
    {showNote && note && <span className="text-slate-400">{note}</span>}
  </div>;
}
