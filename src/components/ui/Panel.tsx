import React, { forwardRef } from 'react';

export type PanelProps = React.HTMLAttributes<HTMLElement> & {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  tone?: 'default' | 'danger' | 'warning';
};

export const Panel = forwardRef<HTMLElement, PanelProps>(function Panel({ title, actions, tone = 'default', className = '', children, ...props }, ref) {
  const border = tone === 'danger' ? 'border-rose-500/40' : tone === 'warning' ? 'border-amber-400/40' : 'border-slate-800';
  return <section {...props} ref={ref} className={`min-w-0 rounded-xl border ${border} bg-slate-900/80 ${className}`}>
    {(title || actions) && <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-3 py-2">
      {title && <h2 className="text-sm font-semibold text-slate-100">{title}</h2>}
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>}
    <div className="p-3">{children}</div>
  </section>;
});
