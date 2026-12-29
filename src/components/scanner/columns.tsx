import React from 'react';
import { Activity, Bell, ShieldAlert, Sparkles } from 'lucide-react';
import type { BottomTimeframe, DropMetric, ProcessedCoin, ScannerModule } from '../../types';
import type { EntryPlan } from '../../utils/entry';
import type { RangePeriod } from '../../utils/priceRange';
import type { LowPeriod } from '../../utils/rollingLows';
import { formatPrice, formatVolume, getBinanceTradeUrl } from '../../utils/binance';
import { formatPercent, metricFields, metricLabels } from '../../utils/scanner';
import { matchingLows } from '../../utils/analysis';
import { displaySignalFor } from '../../utils/displayMemory';
import { unusualCapabilities } from '../../utils/unusual';
import { decisionLabels } from '../DecisionBadge';
import { DecisionBadge } from '../DecisionBadge';
import { EntryWatch } from '../EntryWatch';
import { LastDropCell } from '../LastDropCell';
import { LowCell } from '../LowColumns';
import { LiquidityBadge, SignalTiming } from '../TradeInsights';
import { MomentumBadge } from '../MomentumBadge';
import { PaceBadge } from '../PaceBadge';
import { PriceRangeCell } from '../PriceRangeCell';
import { RecentLowBadge } from '../RecentLowBadge';
import { RecoveryBadge } from '../RecoveryBadge';
import { SignalBadge } from '../SignalBadge';
import { UnusualBadge } from '../UnusualBadge';

export type ScannerAlert = { at: number; reason: string; kind: 'confirmation' | 'unusual' | 'movement' | 'risk' };
export type ScannerColumnAlign = 'left' | 'center' | 'right';

export type ScannerColumnContext = {
  module: ScannerModule;
  now: number;
  unusualTable: boolean;
  compact: boolean;
  metrics: DropMetric[];
  primaryMetric?: DropMetric;
  timeframes: BottomTimeframe[];
  maxDistance: number;
  shownBottomTimeframes: BottomTimeframe[];
  lowColumns: LowPeriod[];
  rangePeriod: RangePeriod;
  rowAlerts: Record<string, ScannerAlert>;
  planFor: (coin: ProcessedCoin) => EntryPlan;
  onSelect: (coin: ProcessedCoin) => void;
  onTogglePin?: (symbol: string) => void;
};

export type ScannerColumn = {
  id: string;
  label: string;
  sortField?: string;
  visible: boolean;
  render: (coin: ProcessedCoin, context: ScannerColumnContext) => React.ReactNode;
  exportText: (coin: ProcessedCoin, context: ScannerColumnContext) => string;
  align: ScannerColumnAlign;
  order: number;
  compactOrder?: number;
  sortAriaLabel?: string;
  cellClass?: string | ((coin: ProcessedCoin, context: ScannerColumnContext) => string);
  cellTestId?: string;
  metric?: string;
  sticky?: boolean;
};

export function formatMmSs(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

function ageSeconds(now: number, at?: number) {
  return at && Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / 1000)) : undefined;
}

export function membership(coin: ProcessedCoin) {
  return <>
    {coin.isPinned && <div className="mt-1 text-xs text-amber-300">En seguimiento{coin.isOutsideFilter ? ' · fuera del filtro' : ''}</div>}
    {coin.isRetainedInTable
      ? <div className="mt-1 text-xs text-amber-300" data-testid="retention">Ya no cumple · {coin.secondsRemainingInRetention ? `${formatMmSs(coin.secondsRemainingInRetention)} · sale en ${coin.secondsRemainingInRetention} s` : 'salida pendiente · filas quietas'}</div>
      : coin.isUnusualWatch && !coin.isPinned ? <div className="mt-1 text-xs text-violet-300">Inusual · fuera del filtro</div> : null}
  </>;
}

export function pinButton(coin: ProcessedCoin, onTogglePin?: (symbol: string) => void) {
  if (!onTogglePin) return null;
  return <button aria-label={`${coin.isPinned ? 'Dejar de seguir' : 'Seguir'} ${coin.baseAsset}`} aria-pressed={!!coin.isPinned} onClick={() => onTogglePin(coin.symbol)} className={`mr-2 text-lg ${coin.isPinned ? 'text-amber-300' : 'text-slate-500 hover:text-amber-300'}`}>{coin.isPinned ? '★' : '☆'}</button>;
}

export function changeSpan(value: number | undefined) {
  return <span className={`font-mono tabular-nums ${!Number.isFinite(value) ? 'text-slate-500' : value! > 0 ? 'text-emerald-400' : value! < 0 ? 'text-rose-400' : 'text-slate-300'}`}>{Number.isFinite(value) ? formatPercent(value) : 'Sin calcular'}</span>;
}

function changeText(value: number | undefined) {
  return Number.isFinite(value) ? formatPercent(value) : 'Sin calcular';
}

const alertIcons: Record<ScannerAlert['kind'], React.ComponentType<{ className?: string }>> = {
  confirmation: Bell, unusual: Sparkles, movement: Activity, risk: ShieldAlert,
};

function rowAlertMarkup(coin: ProcessedCoin, context: ScannerColumnContext) {
  const alert = context.rowAlerts[coin.symbol];
  if (!alert || context.now - alert.at >= 20_000) return null;
  const Icon = alertIcons[alert.kind];
  return <div role="status" data-testid="row-alert" className="mt-2 flex items-start gap-1 rounded border border-current px-1 py-0.5 text-xs font-semibold">
    <Icon className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
    <span>{alert.reason}<span className="block font-normal">Visible durante 20 s</span></span>
  </div>;
}

export function invalidationMarkup(coin: ProcessedCoin, context: ScannerColumnContext) {
  const complete = context.timeframes.map(tf => coin.history?.windows[tf]).filter(w => w?.complete);
  const support = context.module === 'bottoms' ? complete.length ? Math.max(...complete.map(w => w!.low)) : undefined : coin.technical?.support;
  const atr = context.module === 'bottoms' ? coin.history?.dailySignal.atr : coin.technical?.atr;
  const stop = support && atr && support > atr ? support - atr : undefined;
  return stop && stop < coin.lastPrice && displaySignalFor(coin, context.now).status !== 'insufficient'
    ? <div className="min-w-28" title={`Soporte menos un ATR ${context.module === 'bottoms' ? 'diario' : 'de 5 min'}. Referencia técnica, sin garantía de ejecución.`}><div className="font-mono">{formatPrice(stop)}</div><div className="mt-1 font-mono text-xs text-rose-300">{formatPercent((stop / coin.lastPrice - 1) * 100)}</div></div>
    : <span className="text-slate-500">Sin calcular</span>;
}

function invalidationText(coin: ProcessedCoin, context: ScannerColumnContext) {
  const complete = context.timeframes.map(tf => coin.history?.windows[tf]).filter(w => w?.complete);
  const support = context.module === 'bottoms' ? complete.length ? Math.max(...complete.map(w => w!.low)) : undefined : coin.technical?.support;
  const atr = context.module === 'bottoms' ? coin.history?.dailySignal.atr : coin.technical?.atr;
  const stop = support && atr && support > atr ? support - atr : undefined;
  return stop && stop < coin.lastPrice && displaySignalFor(coin, context.now).status !== 'insufficient' ? `${formatPrice(stop)} (${formatPercent((stop / coin.lastPrice - 1) * 100)})` : 'Sin calcular';
}

function primaryMetricOf(context: ScannerColumnContext): DropMetric {
  return context.primaryMetric ?? context.metrics[0] ?? '24hChange';
}

function principalLabel(context: ScannerColumnContext) {
  if (context.module === 'dips' || context.module === 'pumps') return `${metricLabels[primaryMetricOf(context)]} (%)`;
  if (context.module === 'bottoms') return 'Mínimo más cercano (%)';
  if (context.module === 'opportunities') return 'Fuerza /100';
  return 'Ritmo (%)';
}

function principalCell(coin: ProcessedCoin, context: ScannerColumnContext) {
  if (context.module === 'dips' || context.module === 'pumps') {
    const metric = primaryMetricOf(context);
    return <div><div className="text-xs text-slate-500">{metricLabels[metric]}</div>{changeSpan(coin[metricFields[metric]] as number | undefined)}</div>;
  }
  if (context.module === 'bottoms') {
    const complete = context.timeframes.map(tf => ({ tf, window: coin.history?.windows[tf] })).filter(item => item.window?.complete);
    if (!complete.length) return <span className="text-slate-500">Sin calcular</span>;
    const nearest = complete.reduce((best, item) => item.window!.distance < best.window!.distance ? item : best, complete[0]);
    const matched = matchingLows(coin.history, context.timeframes, context.maxDistance).includes(nearest.tf);
    return <div><div className="text-xs text-slate-500">{nearest.tf}</div><span className={`font-mono ${matched ? 'text-sky-300' : 'text-slate-300'}`}>{formatPercent(nearest.window!.distance)}</span></div>;
  }
  if (context.module === 'opportunities') {
    const signal = displaySignalFor(coin, context.now);
    return signal.status === 'insufficient' || !Number.isFinite(signal.score) ? <span className="text-slate-500">Sin calcular</span> : <span className="font-mono">{signal.score}/100</span>;
  }
  if (!coin.pace || !Number.isFinite(coin.pace.range)) return <span className="text-slate-500">Sin calcular</span>;
  return <div><div className="font-mono">{formatPercent(coin.pace.range)}</div><div className="text-xs text-slate-500">{coin.pace.direction === 'up' ? '↑ Subiendo' : coin.pace.direction === 'down' ? '↓ Bajando' : '↔ Lateral'}</div></div>;
}

function principalText(coin: ProcessedCoin, context: ScannerColumnContext) {
  if (context.module === 'dips' || context.module === 'pumps') return changeText(coin[metricFields[primaryMetricOf(context)]] as number | undefined);
  if (context.module === 'bottoms') {
    const complete = context.timeframes.map(tf => coin.history?.windows[tf]).filter(w => w?.complete);
    if (!complete.length) return 'Sin calcular';
    const nearest = complete.reduce((best, window) => window!.distance < best!.distance ? window : best, complete[0]);
    return formatPercent(nearest!.distance);
  }
  if (context.module === 'opportunities') {
    const signal = displaySignalFor(coin, context.now);
    return signal.status === 'insufficient' || !Number.isFinite(signal.score) ? 'Sin calcular' : `${signal.score}/100`;
  }
  return coin.pace && Number.isFinite(coin.pace.range) ? formatPercent(coin.pace.range) : 'Sin calcular';
}

export function scannerColumns(context: ScannerColumnContext): ScannerColumn[] {
  const { module, now, compact, metrics, timeframes, maxDistance, shownBottomTimeframes, lowColumns, rangePeriod } = context;
  const full = !compact;
  const columns: ScannerColumn[] = [];
  const add = (column: ScannerColumn) => columns.push(column);

  add({
    id: 'arrival', label: 'Nº', sortField: 'tableEnteredAt', visible: true, align: 'right', order: 10, compactOrder: 10,
    render: coin => coin.arrivalNumber ?? '', exportText: coin => String(coin.arrivalNumber ?? ''), cellClass: 'font-mono text-slate-400', cellTestId: 'arrival-number',
  });
  add({
    id: 'pin', label: '★', sortField: 'isPinned', visible: true, align: 'center', order: 20, compactOrder: 20, sortAriaLabel: 'Ordenar por estrellas',
    render: (coin, ctx) => pinButton(coin, ctx.onTogglePin), exportText: coin => coin.isPinned ? '★' : '☆', cellTestId: undefined,
  });
  add({
    id: 'coin', label: 'Moneda', sortField: 'symbol', visible: true, align: 'left', order: 30, compactOrder: 30, sticky: true, cellClass: 'min-w-32',
    render: (coin, ctx) => <>
      <div className="flex items-center"><button type="button" onClick={() => ctx.onSelect(coin)} className="text-sm font-bold text-amber-200 hover:underline">{coin.baseAsset}</button></div>
      <a className="mt-1 block text-xs text-slate-500" href={getBinanceTradeUrl(coin.baseAsset, coin.quoteAsset)} target="_blank" rel="noreferrer">USDT · Binance ↗</a>
      {membership(coin)}
      {rowAlertMarkup(coin, ctx)}
      {coin.displayMemory?.pending.length ? <div data-testid="last-reading" className="mt-1 text-xs text-amber-300" title={coin.displayMemory.pending.join(', ') + ': último cálculo válido; esperando datos nuevos. Los avisos exigen datos recientes.'}>Último cálculo · actualizando</div> : null}
      {coin.opportunityReasons?.map(reason => <div key={reason} className="mt-1 text-xs text-violet-300">{reason}</div>)}
    </>,
    exportText: coin => `${coin.symbol}${coin.isPinned ? ' ★' : ''}${coin.isRetainedInTable ? ' · Ya no cumple' : ''}`,
  });
  add({
    id: 'state', label: 'Estado', sortField: 'decision', visible: true, align: 'left', order: 40, compactOrder: 50,
    render: (coin, ctx) => <DecisionBadge plan={ctx.planFor(coin)} />, exportText: (coin, ctx) => decisionLabels[ctx.planFor(coin).state],
  });
  add({
    id: 'price', label: 'Precio USDT', sortField: 'lastPrice', visible: true, align: 'right', order: 110, compactOrder: 40,
    render: (coin, ctx) => {
      const age = ageSeconds(ctx.now, coin.priceUpdatedAt);
      return <span title={`Última lectura · ${age === undefined ? 'Sin calcular' : `${age} s`}`}>{formatPrice(coin.lastPrice)}</span>;
    },
    exportText: coin => formatPrice(coin.lastPrice), cellClass: 'font-mono tabular-nums', cellTestId: 'price',
  });
  add({
    id: 'principal', label: principalLabel(context), visible: compact, align: 'right', order: 0, compactOrder: 60,
    render: principalCell, exportText: principalText, cellClass: 'whitespace-nowrap', cellTestId: 'principal-indicator',
  });
  add({
    id: 'updated', label: 'Actualización', visible: true, align: 'right', order: 450, compactOrder: 70, cellClass: 'text-slate-400 whitespace-nowrap',
    render: (coin, ctx) => {
      const priceAge = ageSeconds(ctx.now, coin.priceUpdatedAt), analysisAge = ageSeconds(ctx.now, coin.analysisUpdatedAt);
      return <div><div>Última lectura · {priceAge === undefined ? 'Sin calcular' : `${priceAge} s`}</div>{!ctx.compact && <div className="mt-1">Análisis · {analysisAge === undefined ? 'Sin calcular' : `${analysisAge} s`}</div>}</div>;
    },
    exportText: (coin, ctx) => {
      const priceAge = ageSeconds(ctx.now, coin.priceUpdatedAt), analysisAge = ageSeconds(ctx.now, coin.analysisUpdatedAt);
      return `Última lectura · ${priceAge === undefined ? 'Sin calcular' : `${priceAge} s`}${ctx.compact ? '' : ` / Análisis · ${analysisAge === undefined ? 'Sin calcular' : `${analysisAge} s`}`}`;
    },
  });
  add({
    id: 'detail', label: 'Detalle', visible: compact, align: 'center', order: 0, compactOrder: 80,
    render: (coin, ctx) => <button type="button" aria-label={`Ver detalle ${coin.symbol}`} onClick={() => ctx.onSelect(coin)} className="rounded border border-slate-700 px-2 py-1 text-xs text-amber-200 hover:border-amber-300">Ver detalle</button>,
    exportText: () => '',
  });

  add({
    id: 'signal', label: 'Señal 0-100 / antigüedad', sortField: 'signalAge', visible: full, align: 'left', order: 50,
    render: (coin, ctx) => <SignalTiming scope={module} symbol={coin.symbol} now={ctx.now} />, exportText: coin => (coin as ProcessedCoin & { signal?: number }).signal?.toString() ?? '',
  });
  add({
    id: 'recovery', label: 'Recuperación 0-100', sortField: 'recovery', visible: full, align: 'left', order: 60,
    render: coin => <RecoveryBadge reading={coin.recovery} />, exportText: coin => coin.recovery?.score !== undefined ? `${coin.recovery.score}/100` : 'Sin calcular',
  });
  add({
    id: 'lastDrop', label: 'Última caída inusual', sortField: 'lastDrop', visible: full, align: 'left', order: 70,
    render: (coin, ctx) => <LastDropCell drop={coin.lastUnusualDrop} now={ctx.now} />, exportText: coin => coin.lastUnusualDrop ? `${coin.lastUnusualDrop.change.toFixed(2)}% · ${coin.lastUnusualDrop.period}` : 'Sin registro',
  });
  add({
    id: 'customRange', label: 'Mínimo del rango elegido', sortField: 'customRange', visible: full, align: 'right', order: 80, cellClass: 'text-xs',
    render: coin => coin.customRange
      ? <><strong>{coin.customRange.distance === undefined ? 'Sin calcular' : `${coin.customRange.distance >= 0 ? '+' : ''}${coin.customRange.distance.toFixed(2)}%`}</strong><small className="block">mín. {formatPrice(coin.customRange.low)}{coin.customRange.coverage === 'partial' && ' · parcial'}</small></>
      : <span className="text-slate-500">Sin calcular</span>,
    exportText: coin => coin.customRange ? (coin.customRange.distance === undefined ? 'Sin calcular' : `${coin.customRange.distance >= 0 ? '+' : ''}${coin.customRange.distance.toFixed(2)}%`) : 'Sin calcular',
  });
  add({
    id: 'execution', label: 'Ejecución', sortField: 'execution', visible: full, align: 'left', order: 90,
    render: (coin, ctx) => <LiquidityBadge volume={coin.quoteVolume24h} spread={ctx.now - (coin.bookUpdatedAt ?? 0) <= 30000 ? coin.bookSpread : undefined} />,
    exportText: coin => `Vol. 24 h ${formatVolume(coin.quoteVolume24h)}`,
  });
  add({
    id: 'unusual', label: `Inusual · ${unusualCapabilities('crypto').label}`, sortField: 'unusual', visible: full, align: 'left', order: 100,
    render: coin => <UnusualBadge reading={coin.unusual} profile="crypto" />, exportText: coin => coin.unusual?.events.map(event => `${event.direction === 'up' ? 'Subida' : 'Caída'} inusual ${event.period} ${formatPercent(event.change)}`).join('; ') || 'Sin movimiento inusual',
  });
  if (module === 'bottoms') add({
    id: 'range', label: `Rango ${rangePeriod} / posición`, visible: full, align: 'left', order: 120,
    render: (coin, ctx) => <PriceRangeCell range={coin.priceRanges?.[rangePeriod]} now={ctx.now} />,
    exportText: coin => { const range = coin.priceRanges?.[rangePeriod]; return range ? `${formatPrice(range.low)}–${formatPrice(range.high)} / ${range.positionPct === undefined ? 'Sin calcular' : `${range.positionPct.toFixed(1)}%`}` : 'Sin calcular'; },
  });
  add({
    id: 'score', label: 'Fuerza técnica /100', sortField: 'score', visible: full, align: 'left', order: 130,
    render: (coin, ctx) => <SignalBadge signal={displaySignalFor(coin, ctx.now)} />, exportText: (coin, ctx) => { const score = displaySignalFor(coin, ctx.now).score; return Number.isFinite(score) ? `${score}/100` : 'Sin calcular'; },
  });
  add({
    id: 'momentum', label: 'Impulso', sortField: 'momentum', visible: full, align: 'left', order: 140,
    render: coin => <MomentumBadge reading={coin.momentum} />, exportText: coin => coin.momentum?.stage ?? 'Sin calcular',
  });
  add({
    id: 'pace', label: 'Ritmo · minuto cerrado (%)', sortField: 'pace', visible: full, align: 'left', order: 150,
    render: coin => <PaceBadge pace={coin.pace} />, exportText: coin => coin.pace && Number.isFinite(coin.pace.range) ? `${formatPercent(coin.pace.range)} ${coin.pace.direction ?? ''}`.trim() : 'Sin calcular',
  });

  let dynamicOrder = 160;
  if (module === 'bottoms') {
    for (const metric of metrics) add({
      id: `metric:${metric}`, label: `${metricLabels[metric]} (%)`, sortField: String(metricFields[metric]), visible: full, align: 'right', order: dynamicOrder++, metric, cellClass: 'whitespace-nowrap',
      render: coin => changeSpan(coin[metricFields[metric]] as number | undefined), exportText: coin => changeText(coin[metricFields[metric]] as number | undefined),
    });
    for (const tf of shownBottomTimeframes) add({
      id: `bottom:${tf}`, label: `Mínimo ${tf.toUpperCase()} / distancia (%)`, sortField: `dist${tf}Percent`, visible: full, align: 'right', order: dynamicOrder++,
      render: (coin, ctx) => {
        const window = coin.history?.windows[tf];
        const matches = matchingLows(coin.history, timeframes, maxDistance);
        return window?.complete
          ? <><div className="font-mono">{formatPrice(window.low)}</div><div className="mt-1 font-mono text-sky-300">{formatPercent(window.distance)}</div><div className="text-xs text-slate-500">{window.broken ? 'Nuevo mínimo observado' : new Date(window.time).toLocaleDateString('es-CL', { timeZone: 'UTC' })}</div></>
          : <span className="text-slate-500">Historial insuficiente{window ? ` (${window.days} días)` : ''}</span>;
      },
      cellClass: coin => `whitespace-nowrap ${matchingLows(coin.history, timeframes, maxDistance).includes(tf) ? 'bg-sky-500/5' : ''}`,
      exportText: coin => { const window = coin.history?.windows[tf]; return window?.complete ? `${formatPrice(window.low)} ${formatPercent(window.distance)}` : `Historial insuficiente${window ? ` (${window.days} días)` : ''}`; },
    });
  } else {
    for (const metric of metrics) add({
      id: `metric:${metric}`, label: `${metricLabels[metric]} (%)`, sortField: String(metricFields[metric]), visible: full, align: 'right', order: dynamicOrder++, metric, cellClass: 'whitespace-nowrap',
      render: coin => changeSpan(coin[metricFields[metric]] as number | undefined), exportText: coin => changeText(coin[metricFields[metric]] as number | undefined),
    });
  }
  for (const period of lowColumns) add({
    id: `low:${period}`, label: `Dist. mínimo ${period} (%)`, sortField: `low:${period}`, visible: full, align: 'right', order: dynamicOrder++,
    render: (coin, ctx) => <LowCell lows={coin.windowLows} period={period} now={ctx.now} />,
    exportText: coin => { const low = coin.windowLows?.[period]; return low ? formatPercent(low.distance) : 'Pendiente'; },
  });

  add({
    id: 'entryWatch', label: 'Entrada a vigilar (USDT)', visible: full, align: 'left', order: 400,
    render: (coin, ctx) => <EntryWatch compact coin={coin} module={module} timeframes={timeframes} now={ctx.now} />,
    exportText: (coin, ctx) => ctx.planFor(coin).levels[0] ? formatPrice(ctx.planFor(coin).levels[0].price) : 'Sin calcular',
  });
  add({
    id: 'entryDistance', label: 'Distancia a entrada (%)', sortField: 'entryDistance', visible: full, align: 'right', order: 410, cellClass: 'font-mono text-sky-300',
    render: (coin, ctx) => <span title="(Nivel de entrada / precio actual - 1) × 100">{ctx.planFor(coin).levels[0] ? formatPercent(ctx.planFor(coin).levels[0].distance) : 'Sin calcular'}</span>,
    exportText: (coin, ctx) => ctx.planFor(coin).levels[0] ? formatPercent(ctx.planFor(coin).levels[0].distance) : 'Sin calcular',
  });
  add({
    id: 'invalidation', label: 'Invalidación (USDT)', visible: full, align: 'right', order: 420,
    render: (coin, ctx) => invalidationMarkup(coin, ctx), exportText: invalidationText,
  });
  if (module === 'bottoms') add({
    id: 'dailySignal', label: 'Tendencia diaria', visible: full, align: 'left', order: 430,
    render: coin => <SignalBadge daily signal={coin.history?.dailySignal ?? { status: 'insufficient', updatedAt: 0, reasons: ['Sin historial diario'] }} />,
    exportText: coin => coin.history?.dailySignal?.status ?? 'Sin calcular',
  });
  add({
    id: 'volume', label: 'Volumen 24 h (USDT)', sortField: 'quoteVolume24h', visible: full, align: 'right', order: 440, cellClass: 'font-mono whitespace-nowrap',
    render: coin => formatVolume(coin.quoteVolume24h), exportText: coin => formatVolume(coin.quoteVolume24h),
  });
  add({
    id: 'recentRebound', label: 'Rebote desde mínimo ~15m', sortField: 'recentRebound', visible: full, align: 'right', order: 460,
    render: (coin, ctx) => <RecentLowBadge reading={coin.recentLow} now={ctx.now} />,
    exportText: coin => coin.recentLow ? `${formatPrice(coin.recentLow.low)} ${formatPercent(coin.recentLow.rebound)}` : 'Sin calcular',
  });

  columns.sort((a, b) => {
    const left = compact ? a.compactOrder ?? Number.MAX_SAFE_INTEGER : a.order;
    const right = compact ? b.compactOrder ?? Number.MAX_SAFE_INTEGER : b.order;
    return left - right;
  });
  return columns;
}
