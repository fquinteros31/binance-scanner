import type { ReactNode } from 'react';
import { marketTabNames, type MarketViewTab } from './marketSession';

export function MarketSessionBar({ tabs, tab, onSelect, stateLabel, timeLabel }: {
  tabs: [MarketViewTab, ReactNode][];
  tab: MarketViewTab;
  onSelect: (tab: MarketViewTab) => void;
  stateLabel: string;
  timeLabel: string;
}) {
  return <>
    <div className="rounded-2xl border border-amber-500/30 bg-slate-900 p-4 space-y-1">
      <h2 className="text-xl font-semibold text-amber-300">Mercados abiertos</h2>
      <p className="text-xs text-slate-400">Datos públicos Binance Spot · Hora de Chile (America/Santiago) · una fuente activa por temporalidad.</p>
      <p className="text-xs text-slate-300" data-testid="market-active-session">Submódulo activo: <strong>{marketTabNames[tab]}</strong> · {stateLabel} · {timeLabel} (hora de Chile)</p>
    </div>
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-5" role="tablist" aria-label="Horarios de mercado">
      {tabs.map(([id, label]) => <button key={id} type="button" role="tab" id={`market-tab-${id}`} aria-controls={`market-panel-${id}`} aria-selected={tab === id} onClick={() => onSelect(id)} className={`rounded-lg border px-3 py-2 text-xs text-left ${tab === id ? 'border-amber-400 bg-slate-800 text-amber-200' : 'border-slate-700 bg-slate-800 text-slate-400 hover:border-amber-300/60'}`}>
        <strong className="block">{label}</strong>
        {tab === id && <small>{stateLabel}</small>}
      </button>)}
    </div>
  </>;
}
