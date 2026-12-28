import React from 'react';
import type { Signal } from '../utils/analysis';

export function SignalBadge({ signal, daily = false }: { signal: Signal; daily?: boolean }) {
  const labels = { insufficient: 'Sin datos suficientes', weak: 'Debilidad / posible ruptura', waiting: 'Esperar confirmación', recovering: daily ? 'Recuperación diaria' : 'Señales de recuperación' };
  const color = signal.status === 'recovering' ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30' : signal.status === 'weak' ? 'text-rose-300 bg-rose-500/10 border-rose-500/30' : 'text-amber-200 bg-amber-500/10 border-amber-500/20';
  return <details className={`rounded-lg border p-2 text-xs min-w-44 max-w-72 ${color}`}>
    <summary className="cursor-pointer list-none" title="Abrir razones de la señal">
      <div className="font-semibold">{labels[signal.status]}</div>
      <div className="font-mono mt-1">{Number.isFinite(signal.score) ? `${signal.score}/100` : '—'} <span className="text-slate-400 text-[10px]">fuerza técnica</span></div>
      <div className="text-[10px] text-slate-400 mt-1">Debilidad: {Number.isFinite(signal.risk) ? `${signal.risk}/100` : '—'} · Ver razones</div>
    </summary>
    <ul className="list-disc pl-4 space-y-1 mt-2 text-slate-300">{signal.reasons.map(r => <li key={r}>{r}</li>)}</ul>
    <p className="mt-2 text-slate-400">Reglas sin calibración estadística. No equivale a probabilidad de ganar.</p>
  </details>;
}
