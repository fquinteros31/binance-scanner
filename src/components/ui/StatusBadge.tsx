import React from 'react';

export type StatusTone = 'up' | 'down' | 'pending' | 'neutral' | 'info' | 'danger';

const tones: Record<StatusTone, string> = {
  up: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200',
  down: 'border-rose-400/40 bg-rose-400/10 text-rose-200',
  pending: 'border-amber-400/40 bg-amber-400/10 text-amber-200',
  neutral: 'border-slate-600 bg-slate-800/70 text-slate-300',
  info: 'border-cyan-400/40 bg-cyan-400/10 text-cyan-200',
  danger: 'border-rose-500/50 bg-rose-500/15 text-rose-200',
};
const prefixes: Partial<Record<StatusTone, string>> = { up: '▲ ', down: '▼ ', pending: '● ' };

export function StatusBadge({ tone = 'neutral', children, className = '', ...props }: React.HTMLAttributes<HTMLSpanElement> & { tone?: StatusTone }) {
  return <span {...props} data-tone={tone} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${tones[tone]} ${className}`}>
    {prefixes[tone] ?? ''}{children}
  </span>;
}
