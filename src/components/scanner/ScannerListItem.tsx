import type { ReactNode, Key } from 'react';
import type { EntryPlan } from '../../utils/entry';
import type { ProcessedCoin } from '../../types';
import { formatPrice } from '../../utils/binance';
import { matchingLows } from '../../utils/analysis';
import { formatPercent, metricFields, metricLabels } from '../../utils/scanner';
import { displaySignalFor } from '../../utils/displayMemory';
import { decisionLabels } from '../DecisionBadge';
import { LowCell } from '../LowColumns';
import { MomentumBadge } from '../MomentumBadge';
import { SignalBadge } from '../SignalBadge';
import { changeSpan, membership, pinButton, rowAlertMarkup, type ScannerColumnContext } from './columns';

export function ScannerListItem({ coin, context, plan }: { key?: Key; coin: ProcessedCoin; context: ScannerColumnContext; plan: EntryPlan }) {
  const { module, now, compact } = context;
  const alert = context.rowAlerts[coin.symbol];
  const alertActive = !!alert && now - alert.at < 20_000;
  const age = coin.priceUpdatedAt && Number.isFinite(coin.priceUpdatedAt) ? Math.max(0, Math.floor((now - coin.priceUpdatedAt) / 1000)) : undefined;
  let primaryLabel = '';
  let primaryIndicator: ReactNode = null;
  if (module === 'dips' || module === 'pumps') {
    const metric = context.primaryMetric ?? context.metrics[0] ?? '24hChange';
    primaryLabel = metricLabels[metric];
    primaryIndicator = changeSpan(coin[metricFields[metric]] as number | undefined);
  } else if (module === 'bottoms') {
    const complete = context.timeframes.map(tf => ({ tf, window: coin.history?.windows[tf] })).filter(item => item.window?.complete);
    if (!complete.length) {
      primaryLabel = 'Mínimo';
      primaryIndicator = <span className="text-slate-400">Sin cobertura</span>;
    } else {
      const nearest = complete.reduce((best, item) => item.window!.distance < best.window!.distance ? item : best, complete[0]);
      const matched = matchingLows(coin.history, context.timeframes, context.maxDistance).includes(nearest.tf);
      primaryLabel = `Mín. ${nearest.tf}`;
      primaryIndicator = <span className={matched ? 'text-sky-300' : 'text-slate-300'}>{formatPrice(nearest.window!.low)} · {formatPercent(nearest.window!.distance)}</span>;
    }
  } else if (module === 'opportunities') {
    const signal = displaySignalFor(coin, now);
    primaryLabel = 'Fuerza';
    primaryIndicator = signal.status === 'insufficient' || !Number.isFinite(signal.score) ? <span className="text-slate-400">Sin calcular</span> : <span>{signal.score}/100</span>;
  } else {
    const pace = coin.pace;
    primaryLabel = 'Ritmo';
    primaryIndicator = pace && Number.isFinite(pace.range)
      ? <span>{formatPercent(pace.range)} · {pace.direction === 'up' ? '↑ Subiendo' : pace.direction === 'down' ? '↓ Bajando' : '↔ Lateral'}{Number.isFinite(pace.net) ? ` · Neto ${formatPercent(pace.net)}` : ''}</span>
      : <span className="text-slate-400">Sin calcular</span>;
  }
  return <article data-testid="scanner-list-item" data-list-symbol={coin.symbol} data-alert-active={alertActive} data-alert-kind={alertActive ? alert!.kind : undefined} className={`min-w-0 space-y-2 rounded-xl border border-slate-800 bg-slate-900 p-3 text-xs ${alertActive ? 'ring-1 ring-inset ring-current' : ''}`}>
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      {pinButton(coin, context.onTogglePin)}
      <button type="button" onClick={() => context.onSelect(coin)} className="text-sm font-bold text-amber-200 hover:underline">{coin.baseAsset}</button>
      <span className="text-slate-500">/{coin.quoteAsset}</span>
      <span data-testid="price" className="ml-auto font-mono text-sm tabular-nums text-white">{formatPrice(coin.lastPrice)}</span>
      <span className="font-mono tabular-nums text-slate-300">24 h {changeSpan(coin.priceChangePercent)}</span>
    </div>
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-slate-300">
      <span className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-medium">{decisionLabels[plan.state]}</span>
      <span className="text-slate-400" data-testid="updated">Última lectura · {age === undefined ? 'Sin calcular' : `${age} s`}</span>
      <span className="min-w-0 break-words font-mono">{primaryLabel} {primaryIndicator}</span>
    </div>
    <div className="min-w-0 space-y-1 break-words">
      {membership(coin)}
      {coin.displayMemory?.pending.length ? <div data-testid="last-reading" className="text-amber-300" title={coin.displayMemory.pending.join(', ') + ': último cálculo válido; esperando datos nuevos. Los avisos exigen datos recientes.'}>Último cálculo · actualizando</div> : null}
      {module === 'opportunities' && coin.opportunityReasons?.length ? <div className="text-violet-300">{coin.opportunityReasons.join(' · ')}</div> : null}
      {context.lowColumns.length > 0 && <div className="flex flex-wrap gap-x-3 gap-y-1 text-slate-300">{context.lowColumns.map(period => <span key={period}>Dist. mínimo {period}: <LowCell lows={coin.windowLows} period={period} now={now} /></span>)}</div>}
      {rowAlertMarkup(coin, context)}
      {!compact && <div className="flex flex-wrap items-center gap-2"><SignalBadge signal={displaySignalFor(coin, now)} /><MomentumBadge reading={coin.momentum} /></div>}
      <button type="button" onClick={() => context.onSelect(coin)} aria-label={`Ver detalle ${coin.symbol}`} className="min-h-9 rounded-lg border border-slate-700 px-2 py-1 text-amber-200 hover:border-amber-300">Ver detalle</button>
    </div>
  </article>;
}
