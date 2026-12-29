import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from './ui/Button';

export type MonitorEventSummary = { panelId: string; at: number; symbol: string; reason: string };

type Props = {
  activeCount: number;
  events: MonitorEventSummary[];
  open: boolean;
  onToggle: () => void;
  onJump: (panelId: string) => void;
};

export function MonitorSummary({ activeCount, events, open, onToggle, onJump }: Props) {
  const latest = [...events].sort((a, b) => b.at - a.at)[0];
  return <section aria-label="Resumen de monitores" data-testid="monitor-summary" className="min-w-0 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-1 text-xs">
    <div className="flex min-h-9 flex-wrap items-center gap-2">
      <Button variant="ghost" size="sm" aria-expanded={open} aria-controls="monitor-panels" onClick={onToggle}>
        Monitores · {activeCount} activos · {events.length} {events.length === 1 ? 'evento' : 'eventos'} {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </Button>
      <span className="hidden text-slate-500 sm:inline">{activeCount === 0 ? 'Sin monitores evaluándose' : 'Vigilancia global según la pantalla activa'}</span>
    </div>
    {latest && <div data-testid="monitor-latest" aria-live="polite" className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-800 py-1.5 text-slate-200">
      <strong>{latest.symbol}</strong>
      <span>{new Date(latest.at).toLocaleTimeString('es-CL', { hour12: false })}</span>
      <span className="min-w-0 flex-1 truncate" title={latest.reason}>{latest.reason}</span>
      <a href={`#${latest.panelId}`} className="font-medium text-cyan-300 underline" onClick={event => { event.preventDefault(); onJump(latest.panelId); }}>Ver evento</a>
      {events.length > 1 && <span className="text-slate-400">· {events.length} eventos en total</span>}
    </div>}
  </section>;
}
