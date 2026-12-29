import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, List, RefreshCw, Search, SlidersHorizontal, Table2, X } from 'lucide-react';
import type { BottomTimeframe, DropMetric, FilterConfig, ScannerModule } from '../types';
import { bottomTimeframes } from '../types';
import type { OpportunityConfig } from '../utils/opportunities';
import type { ColumnSettings } from '../utils/columnSettings';
import { columnPeriods } from '../utils/columnSettings';
import { intradayMetrics, metricLabels } from '../utils/scanner';
import { decisionLabels } from './DecisionBadge';
import type { DirectionFilter, PaceFilter, StateFilter } from '../utils/tableOrder';
import type { DropKind } from '../utils/dropContext';
import { dropLabels } from '../utils/dropContext';
import type { MomentumFilter } from '../utils/momentum';
import type { UnusualAlertMode } from '../utils/unusualMode';
import { unusualModeLabels } from '../utils/unusualMode';
import { rangeHours, type RangePeriod } from '../utils/priceRange';
import type { LowPeriod } from '../utils/rollingLows';
import { LowColumns } from './LowColumns';
import { Button } from './ui/Button';
import { NumberField } from './ui/NumberField';

type BottomConfig = { timeframes: BottomTimeframe[]; distance: number; onlyRecovering: boolean; sortBy: string; sortOrder: 'asc' | 'desc' };
type PumpConfig = { threshold: number; metrics: DropMetric[]; sortBy: string; sortOrder: 'asc' | 'desc' };
type PaceConfig = { min: number; direction: 'both' | 'up' | 'down'; sortBy: string; sortOrder: 'asc' | 'desc' };

export type ScannerToolbarProps = {
  module: ScannerModule;
  filter: FilterConfig;
  setFilter: React.Dispatch<React.SetStateAction<FilterConfig>>;
  pump: PumpConfig;
  setPump: React.Dispatch<React.SetStateAction<PumpConfig>>;
  bottom: BottomConfig;
  setBottom: React.Dispatch<React.SetStateAction<BottomConfig>>;
  opportunity: OpportunityConfig;
  setOpportunity: React.Dispatch<React.SetStateAction<OpportunityConfig>>;
  paceModule: PaceConfig;
  setPaceModule: React.Dispatch<React.SetStateAction<PaceConfig>>;
  view: 'table' | 'cards';
  setView: (view: 'table' | 'cards') => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  refreshDisabled: boolean;
  columns: ColumnSettings;
  setColumns: React.Dispatch<React.SetStateAction<ColumnSettings>>;
  rangePeriod: RangePeriod;
  setRangePeriod: (value: RangePeriod) => void;
  lowColumns: LowPeriod[];
  setLowColumns: React.Dispatch<React.SetStateAction<LowPeriod[]>>;
  paceFilter: PaceFilter; setPaceFilter: (value: PaceFilter) => void;
  directionFilter: DirectionFilter; setDirectionFilter: (value: DirectionFilter) => void;
  stateFilter: StateFilter; setStateFilter: (value: StateFilter) => void;
  dropFilter: DropKind | 'all'; setDropFilter: (value: DropKind | 'all') => void;
  momentumFilter: MomentumFilter; setMomentumFilter: (value: MomentumFilter) => void;
  onlyEarly: boolean; setOnlyEarly: (value: boolean) => void;
  onlyRedContext: boolean; setOnlyRedContext: (value: boolean) => void;
  onlyConfirmed: boolean; setOnlyConfirmed: (value: boolean) => void;
  onlyUnusual: boolean; setOnlyUnusual: (value: boolean) => void;
  onlyPinned: boolean; setOnlyPinned: (value: boolean) => void;
  confirmedCount: number; unusualCount: number; pinCount: number;
  showMetrics: boolean; setShowMetrics: (value: boolean) => void;
  confirmationEnabled: boolean; setConfirmationEnabled: (value: boolean) => void;
  weaknessAlerts: Record<ScannerModule, boolean>; setWeaknessAlerts: React.Dispatch<React.SetStateAction<Record<ScannerModule, boolean>>>;
  movementEnabled: boolean; setMovementEnabled: (value: boolean) => void;
  unusualModes: Record<ScannerModule, UnusualAlertMode>; setUnusualModes: React.Dispatch<React.SetStateAction<Record<ScannerModule, UnusualAlertMode>>>;
  alarms: Record<ScannerModule, boolean>; onToggleAlarm: (module: ScannerModule) => void;
  sort: { sortBy: string; sortOrder: 'asc' | 'desc' }; onSort: (field: string, order?: 'asc' | 'desc') => void;
  onReorderNow: () => void;
  freezeRows: boolean; setFreezeRows: (value: boolean) => void; rowsHeld: boolean;
  matchCount: number; retainedCount: number; starsOutside: number; progress: { done: number; total: number; failed: number };
  customRange: React.ReactNode;
  onClearViewFilters?: () => void;
};

const dipsMetrics: DropMetric[] = [...intradayMetrics, 'dropFromHigh'];
const pumpMetrics: DropMetric[] = [...intradayMetrics, 'reboundFromLow'];
const dipsThresholds = [-3, -5, -10, -15, -20, -25, -30, -35, -40, -45, -50, -60, -70];
const pumpThresholds = [3, 5, 8, 10, 15, 20, 30];
const bottomDistances = [0, 2, 3, 5, 8, 10, 15, 20, 30];
const paceMinimums = [0.05, 0.1, 0.25, 0.5, 1, 1.5, 2];
const volumeOptions = [0, 100_000, 200_000, 500_000, 1_000_000, 5_000_000];
const dipDefaultMetrics: DropMetric[] = ['24hChange'];
const pumpDefaultMetrics: DropMetric[] = ['15mChange', '1hChange', '24hChange'];
const bottomDefaultTimeframes: BottomTimeframe[] = ['3m', '6m', '12m'];
const bottomDefaultColumns: BottomTimeframe[] = ['3m', '6m', '12m'];
const defaultColumnPeriods: Record<ScannerModule, DropMetric[]> = {
  dips: ['24hChange'],
  pumps: ['15mChange', '1hChange', '24hChange'],
  bottoms: [],
  opportunities: ['15mChange', '30mChange', '1hChange', '24hChange'],
  pace: ['5mChange', '15mChange', '1hChange'],
};
const momentumLabels: Record<Exclude<MomentumFilter, 'all'>, string> = { early: 'Impulso temprano', active: 'Impulso activo', extended: 'Impulso extendido' };
const metricButtonIds: Partial<Record<DropMetric, string>> = {
  '5mChange': 'btn-metric-5m', '15mChange': 'btn-metric-15m', '30mChange': 'btn-metric-30m', '1hChange': 'btn-metric-1h',
  '2hChange': 'btn-metric-2h', '4hChange': 'btn-metric-4h', '8hChange': 'btn-metric-8h', '12hChange': 'btn-metric-12h',
  '24hChange': 'btn-metric-24h', '4dChange': 'btn-metric-4d', '7dChange': 'btn-metric-7d', '14dChange': 'btn-metric-14d', dropFromHigh: 'btn-metric-peak',
};
const selectClass = 'min-h-9 max-w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100';
const labelClass = 'flex min-w-0 items-center gap-1 text-xs text-slate-300';

function bottomLabel(tf: BottomTimeframe) {
  return tf === '14d' ? tf : tf === '1m' || tf === '2m' ? tf.toUpperCase() : `${tf.slice(0, -1)} meses`;
}

function sameSet<T>(a: readonly T[], b: readonly T[]) {
  return a.length === b.length && a.every(item => b.includes(item));
}

function differences<T>(a: readonly T[], b: readonly T[]) {
  return a.filter(item => !b.includes(item)).length + b.filter(item => !a.includes(item)).length;
}

export function ScannerToolbar(props: ScannerToolbarProps) {
  const {
    module, filter, setFilter, pump, setPump, bottom, setBottom, opportunity, setOpportunity, paceModule, setPaceModule,
    view, setView, onRefresh, isRefreshing, refreshDisabled, columns, setColumns, rangePeriod, setRangePeriod,
    lowColumns, setLowColumns, paceFilter, setPaceFilter, directionFilter, setDirectionFilter, stateFilter, setStateFilter,
    dropFilter, setDropFilter, momentumFilter, setMomentumFilter, onlyEarly, setOnlyEarly, onlyRedContext, setOnlyRedContext,
    onlyConfirmed, setOnlyConfirmed, onlyUnusual, setOnlyUnusual, onlyPinned, setOnlyPinned, confirmedCount, unusualCount,
    pinCount, showMetrics, setShowMetrics, confirmationEnabled, setConfirmationEnabled, weaknessAlerts, setWeaknessAlerts,
    movementEnabled, setMovementEnabled, unusualModes, setUnusualModes, alarms, onToggleAlarm, sort, onSort, onReorderNow,
    freezeRows, setFreezeRows, rowsHeld, matchCount, retainedCount, starsOutside, progress, customRange, onClearViewFilters,
  } = props;
  type PanelKey = 'filters' | 'columns' | 'alerts';
  const [open, setOpen] = useState<Record<PanelKey, boolean>>({ filters: false, columns: false, alerts: false });
  const [mobileOrderOpen, setMobileOrderOpen] = useState(false);
  const toggle = (panel: PanelKey) => setOpen(current => ({ ...current, [panel]: !current[panel] }));
  const visibleMetrics = columns.periods[module] ?? [];
  const dipMetrics = filter.selectedMetrics?.length ? filter.selectedMetrics : [filter.dropMetric];
  const moduleMetricOptions = module === 'dips' ? dipsMetrics : module === 'pumps' ? pumpMetrics : [];
  const activeModuleMetrics: DropMetric[] = module === 'dips' ? dipMetrics : module === 'pumps' ? pump.metrics : [];
  const primaryPeriod = module === 'bottoms' ? bottom.timeframes[0] : (activeModuleMetrics[0] ?? '24hChange');

  const toggleMetric = (metric: DropMetric) => {
    if (module === 'dips') setFilter(prev => {
      const current = prev.selectedMetrics?.length ? prev.selectedMetrics : [prev.dropMetric];
      const next = current.includes(metric) ? (current.length > 1 ? current.filter(item => item !== metric) : current) : [...current, metric];
      return { ...prev, selectedMetrics: next, dropMetric: next[0] };
    });
    else if (module === 'pumps') setPump(prev => ({ ...prev, metrics: prev.metrics.includes(metric) ? (prev.metrics.length > 1 ? prev.metrics.filter(item => item !== metric) : prev.metrics) : [...prev.metrics, metric] }));
  };
  const setPrimaryPeriod = (metric: DropMetric) => {
    if (module === 'dips') setFilter(prev => ({ ...prev, selectedMetrics: [metric], dropMetric: metric }));
    else if (module === 'pumps') setPump(prev => ({ ...prev, metrics: [metric] }));
  };
  const resetViewFilters = () => {
    setPaceFilter('all'); setDirectionFilter('all'); setStateFilter('all'); setDropFilter('all'); setMomentumFilter('all');
    setOnlyConfirmed(false); setOnlyUnusual(false); setOnlyPinned(false); setOnlyEarly(false); setOnlyRedContext(false);
  };
  const clearViewFilters = onClearViewFilters ?? resetViewFilters;
  const resetModuleCriteria = () => {
    if (module === 'dips') setFilter(prev => ({ ...prev, minDropPercent: -5, selectedMetrics: ['24hChange'], dropMetric: '24hChange', onlyOversold: false, onlyRebounding: false }));
    else if (module === 'pumps') setPump(prev => ({ ...prev, threshold: 5, metrics: ['15mChange', '1hChange', '24hChange'] }));
    else if (module === 'bottoms') setBottom(prev => ({ ...prev, distance: 5, timeframes: ['3m', '6m', '12m'], onlyRecovering: false }));
    else if (module === 'opportunities') setOpportunity(prev => ({ ...prev, minScore: 70, confirmed: true, unusual: true, strong: true }));
    else setPaceModule(prev => ({ ...prev, min: 0.1, direction: 'both' }));
  };
  const clearAllFilters = () => {
    setFilter(prev => ({ ...prev, searchQuery: '', minVolumeUSDT: 500_000 }));
    resetModuleCriteria();
    clearViewFilters();
  };

  const moduleDirty = module === 'dips'
    ? filter.minDropPercent !== -5 || !sameSet(dipMetrics, dipDefaultMetrics) || filter.onlyOversold || filter.onlyRebounding
    : module === 'pumps'
      ? pump.threshold !== 5 || !sameSet(pump.metrics, pumpDefaultMetrics)
      : module === 'bottoms'
        ? bottom.distance !== 5 || !sameSet(bottom.timeframes, bottomDefaultTimeframes) || bottom.onlyRecovering
        : module === 'opportunities'
          ? opportunity.minScore !== 70 || !opportunity.confirmed || !opportunity.unusual || !opportunity.strong
          : paceModule.min !== 0.1 || paceModule.direction !== 'both';
  const viewDirty = onlyConfirmed || onlyUnusual || onlyPinned || onlyEarly || onlyRedContext
    || paceFilter !== 'all' || directionFilter !== 'all' || stateFilter !== 'all' || dropFilter !== 'all' || momentumFilter !== 'all';

  const chips = useMemo(() => {
    const list: Array<{ key: string; label: string; remove: () => void }> = [];
    if (filter.searchQuery) list.push({ key: 'search', label: `Búsqueda: "${filter.searchQuery}"`, remove: () => setFilter(prev => ({ ...prev, searchQuery: '' })) });
    if (filter.minVolumeUSDT !== 500_000) list.push({ key: 'volume', label: `Volumen ≥ ${filter.minVolumeUSDT.toLocaleString('es-CL')} USDT`, remove: () => setFilter(prev => ({ ...prev, minVolumeUSDT: 500_000 })) });
    if (module === 'dips') {
      if (filter.minDropPercent !== -5) list.push({ key: 'threshold', label: `Caída = ${Math.abs(filter.minDropPercent)} %`, remove: () => setFilter(prev => ({ ...prev, minDropPercent: -5 })) });
      if (!sameSet(dipMetrics, dipDefaultMetrics)) list.push({ key: 'metrics', label: `Períodos: ${dipMetrics.map(metric => metricLabels[metric]).join(', ')}`, remove: () => setFilter(prev => ({ ...prev, selectedMetrics: ['24hChange'], dropMetric: '24hChange' })) });
      if (filter.onlyOversold) list.push({ key: 'oversold', label: 'Solo sobreventa RSI14 < 30', remove: () => setFilter(prev => ({ ...prev, onlyOversold: false })) });
      if (filter.onlyRebounding) list.push({ key: 'rebounding', label: 'Solo señales de recuperación', remove: () => setFilter(prev => ({ ...prev, onlyRebounding: false })) });
    } else if (module === 'pumps') {
      if (pump.threshold !== 5) list.push({ key: 'threshold', label: `Subida = ${pump.threshold} %`, remove: () => setPump(prev => ({ ...prev, threshold: 5 })) });
      if (!sameSet(pump.metrics, pumpDefaultMetrics)) list.push({ key: 'metrics', label: `Períodos: ${pump.metrics.map(metric => metricLabels[metric]).join(', ')}`, remove: () => setPump(prev => ({ ...prev, metrics: ['15mChange', '1hChange', '24hChange'] })) });
    } else if (module === 'bottoms') {
      if (!sameSet(bottom.timeframes, bottomDefaultTimeframes)) list.push({ key: 'timeframes', label: `Mínimos = ${bottom.timeframes.map(bottomLabel).join(', ')}`, remove: () => setBottom(prev => ({ ...prev, timeframes: ['3m', '6m', '12m'] })) });
      if (bottom.distance !== 5) list.push({ key: 'distance', label: `Distancia ≤ ${bottom.distance} %`, remove: () => setBottom(prev => ({ ...prev, distance: 5 })) });
      if (bottom.onlyRecovering) list.push({ key: 'recovering', label: 'Solo recuperación confirmada', remove: () => setBottom(prev => ({ ...prev, onlyRecovering: false })) });
    } else if (module === 'opportunities') {
      if (!opportunity.confirmed) list.push({ key: 'confirmed', label: 'Sin entradas confirmadas', remove: () => setOpportunity(prev => ({ ...prev, confirmed: true })) });
      if (!opportunity.unusual) list.push({ key: 'unusual', label: 'Sin movimientos inusuales', remove: () => setOpportunity(prev => ({ ...prev, unusual: true })) });
      if (!opportunity.strong) list.push({ key: 'strong', label: 'Sin fuerza técnica alta', remove: () => setOpportunity(prev => ({ ...prev, strong: true })) });
      if (opportunity.minScore !== 70) list.push({ key: 'minScore', label: `Fuerza ≥ ${opportunity.minScore} /100`, remove: () => setOpportunity(prev => ({ ...prev, minScore: 70 })) });
    } else {
      if (paceModule.min !== 0.1) list.push({ key: 'paceMin', label: `Ritmo ≥ ${paceModule.min} %`, remove: () => setPaceModule(prev => ({ ...prev, min: 0.1 })) });
      if (paceModule.direction !== 'both') list.push({ key: 'paceModuleDirection', label: `Ritmo ${paceModule.direction === 'up' ? '↑ subiendo' : '↓ bajando'}`, remove: () => setPaceModule(prev => ({ ...prev, direction: 'both' })) });
    }
    if (onlyConfirmed) list.push({ key: 'confirmed', label: 'Solo confirmadas', remove: () => setOnlyConfirmed(false) });
    if (onlyUnusual) list.push({ key: 'unusualOnly', label: 'Solo inusuales', remove: () => setOnlyUnusual(false) });
    if (onlyPinned) list.push({ key: 'pinned', label: 'En seguimiento', remove: () => setOnlyPinned(false) });
    if (onlyEarly) list.push({ key: 'early', label: 'Recuperación sostenida ≥ 70', remove: () => setOnlyEarly(false) });
    if (onlyRedContext) list.push({ key: 'red', label: '4h/8h/12h también en rojo', remove: () => setOnlyRedContext(false) });
    if (momentumFilter !== 'all') list.push({ key: 'momentum', label: `Impulso: ${momentumLabels[momentumFilter]}`, remove: () => setMomentumFilter('all') });
    if (paceFilter !== 'all') list.push({ key: 'pace', label: `Velocidad: ${paceFilter === 'slow' ? 'Lento (<0,1 %)' : paceFilter === 'moderate' ? 'Moderado (0,1–0,5 %)' : paceFilter === 'fast' ? 'Rápido (0,5–1,5 %)' : paceFilter === 'veryFast' ? 'Muy rápido (≥1,5 %)' : 'Midiendo / sin datos'}`, remove: () => setPaceFilter('all') });
    if (directionFilter !== 'all') list.push({ key: 'direction', label: `Dirección: ${directionFilter === 'up' ? '↑ Subiendo' : directionFilter === 'down' ? '↓ Bajando' : '↔ Lateral / ida y vuelta'}`, remove: () => setDirectionFilter('all') });
    if (stateFilter !== 'all' && !onlyConfirmed) list.push({ key: 'state', label: `Estado: ${decisionLabels[stateFilter]}`, remove: () => setStateFilter('all') });
    if (dropFilter !== 'all') list.push({ key: 'dropContext', label: `Contexto: ${dropLabels[dropFilter]}`, remove: () => setDropFilter('all') });
    return list;
  }, [filter, module, pump, bottom, opportunity, paceModule, onlyConfirmed, onlyUnusual, onlyPinned, onlyEarly, onlyRedContext, momentumFilter, paceFilter, directionFilter, stateFilter, dropFilter, setFilter, setPump, setBottom, setOpportunity, setPaceModule, setOnlyConfirmed, setOnlyUnusual, setOnlyPinned, setOnlyEarly, setOnlyRedContext, setMomentumFilter, setPaceFilter, setDirectionFilter, setStateFilter, setDropFilter]);

  const filterCount = chips.length;
  const columnCount = differences(visibleMetrics, defaultColumnPeriods[module])
    + lowColumns.length
    + (showMetrics ? 0 : 1)
    + (module === 'bottoms' ? differences(columns.bottoms, bottomDefaultColumns) + (rangePeriod !== '4h' ? 1 : 0) : 0);
  const alertCount = (alarms[module] ? 0 : 1)
    + (unusualModes[module] === 'both' ? 0 : 1)
    + (confirmationEnabled ? 0 : 1)
    + (weaknessAlerts[module] ? 0 : 1)
    + (movementEnabled ? 0 : 1);

  const moduleCriterion = (() => {
    if (module === 'dips') return `Caída = ${Math.abs(filter.minDropPercent)} % en ${dipMetrics.map(metric => metricLabels[metric]).join(' o ')}`;
    if (module === 'pumps') return `Subida = ${pump.threshold} % en ${pump.metrics.map(metric => metricLabels[metric]).join(' o ')}`;
    if (module === 'bottoms') return `Mínimos ${bottom.timeframes.map(bottomLabel).join(' / ')} · distancia ≤ ${bottom.distance} %`;
    if (module === 'opportunities') return `Oportunidades · fuerza ≥ ${opportunity.minScore} /100`;
    return `Ritmo ≥ ${paceModule.min} % · ${paceModule.direction === 'both' ? 'ambas direcciones' : paceModule.direction === 'up' ? 'subiendo' : 'bajando'}`;
  })();
  const summaryText = `Analizados: ${progress.done}/${progress.total} · Fallidos: ${progress.failed} · ${moduleCriterion} · Volumen = ${filter.minVolumeUSDT.toLocaleString('es-CL')} USDT · ${matchCount} ${matchCount === 1 ? 'coincidencia' : 'coincidencias'} · ${retainedCount} en salida (2 min) · ${starsOutside} ${starsOutside === 1 ? 'estrella' : 'estrellas'} fuera del filtro`;

  const dipsThresholdValues = dipsThresholds.includes(filter.minDropPercent) ? dipsThresholds : [...dipsThresholds, filter.minDropPercent].sort((a, b) => b - a);
  const pumpThresholdValues = pumpThresholds.includes(pump.threshold) ? pumpThresholds : [...pumpThresholds, pump.threshold].sort((a, b) => a - b);
  const bottomDistanceValues = bottomDistances.includes(bottom.distance) ? bottomDistances : [...bottomDistances, bottom.distance].sort((a, b) => a - b);
  const paceMinimumValues = paceMinimums.includes(paceModule.min) ? paceMinimums : [...paceMinimums, paceModule.min].sort((a, b) => a - b);
  const sortOptions: Array<[string, string]> = [
    ['tableEnteredAt', 'Orden de llegada (nuevas al final)'],
    ['symbol', 'Criptomoneda (A-Z)'],
    ['lastPrice', 'Precio'],
    ['unusual', 'Movimiento inusual'],
    ['pace', 'Ritmo en 60 s'],
    ['decision', 'Estado de entrada'],
    ['entryDistance', 'Distancia a entrada'],
    ['score', 'Fuerza técnica'],
    ['momentum', 'Impulso'],
    ['priceChangePercent', 'Mayor caída 24 h'],
    ['priceChange12h', 'Mayor caída 12 h'],
    ['priceChange8h', 'Mayor caída 8 h'],
    ['priceChange7d', 'Mayor caída 7 d (lenta)'],
    ['priceChange4h', 'Mayor caída 4 h'],
    ['priceChange2h', 'Mayor caída 2 h'],
    ['priceChange1h', 'Mayor caída 1 h'],
    ['priceChange30m', 'Mayor caída 30 min'],
    ['priceChange15m', 'Mayor caída 15 min'],
    ['priceChange5m', 'Mayor caída 5 min'],
    ['dropFromHighPercent', 'Mayor caída de máximo'],
    ['reboundFromLowPercent', 'Mayor rebote de mínimo'],
    ['reboundProbability', 'Mayor fuerza técnica'],
    ['suggestedSlPercent', 'Stop loss más ajustado'],
    ['quoteVolume24h', 'Mayor volumen USDT'],
  ];
  if (!sortOptions.some(([value]) => value === sort.sortBy)) sortOptions.unshift([sort.sortBy, `Orden actual: ${sort.sortBy}`]);
  const changeSort = (field: string) => {
    const defaultOrder: 'asc' | 'desc' = field === 'tableEnteredAt' || field === 'symbol' || field.startsWith('priceChange') || field === 'dropFromHighPercent' ? 'asc' : 'desc';
    onSort(field, defaultOrder);
  };

  const panelButton = (key: PanelKey, label: string, count: number, icon?: React.ReactNode) => (
    <Button
      variant={open[key] ? 'secondary' : 'ghost'}
      aria-expanded={open[key]}
      aria-controls={`scanner-panel-${key}`}
      onClick={() => toggle(key)}
    >
      {icon}{label}{count > 0 && <span className="rounded-full bg-amber-400/20 px-1.5 text-amber-200">({count})</span>}
    </Button>
  );

  return (
    <section aria-label="Barra de herramientas del escáner" data-testid="scanner-toolbar" className="min-w-0 space-y-1.5 rounded-xl border border-slate-800 bg-slate-900/80 p-1.5 text-xs sm:space-y-2 sm:p-2">
      <p className="min-w-0 break-words text-xs text-slate-300" data-testid="toolbar-summary">{summaryText}</p>

      <div className="flex flex-wrap items-center gap-1.5">
        <div className="relative min-w-0 flex-[1_1_9rem] sm:max-w-56">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            id="input-search-coin"
            aria-label="Buscar moneda"
            type="search"
            placeholder="Buscar par…"
            value={filter.searchQuery}
            onChange={event => setFilter(prev => ({ ...prev, searchQuery: event.target.value }))}
            className="min-h-9 w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2 text-sm text-slate-100 placeholder-slate-500"
          />
        </div>
        {module === 'dips' && <label className={labelClass}>Caída ≥ <select aria-label="Umbral de caída principal" className={selectClass} value={filter.minDropPercent} onChange={event => setFilter(prev => ({ ...prev, minDropPercent: Number(event.target.value) }))}>{dipsThresholdValues.map(value => <option key={value} value={value}>{Math.abs(value)} %</option>)}</select></label>}
        {module === 'pumps' && <label className={labelClass}>Subida ≥ <select aria-label="Subida mínima principal" className={selectClass} value={pump.threshold} onChange={event => setPump(prev => ({ ...prev, threshold: Number(event.target.value) }))}>{pumpThresholdValues.map(value => <option key={value} value={value}>{value} %</option>)}</select></label>}
        {module === 'bottoms' && <label className={labelClass}>Distancia ≤ <select aria-label="Distancia máxima principal" className={selectClass} value={bottom.distance} onChange={event => setBottom(prev => ({ ...prev, distance: Number(event.target.value) }))}>{bottomDistanceValues.map(value => <option key={value} value={value}>{value === 0 ? 'En el mínimo' : `${value} %`}</option>)}</select></label>}
        {module === 'opportunities' && <span className={`${labelClass} gap-1.5`}>Fuerza ≥ <NumberField hideLabel label="Fuerza mínima principal" value={opportunity.minScore} onChange={value => setOpportunity(prev => ({ ...prev, minScore: value }))} min={0} max={100} inputClassName="w-16" className="w-16" /> /100</span>}
        {module === 'pace' && <label className={labelClass}>Ritmo ≥ <select aria-label="Ritmo mínimo principal" className={selectClass} value={paceModule.min} onChange={event => setPaceModule(prev => ({ ...prev, min: Number(event.target.value) }))}>{paceMinimumValues.map(value => <option key={value} value={value}>{value} %</option>)}</select></label>}
        {module === 'bottoms' && <label className={labelClass}>Período <select aria-label="Período principal" className={selectClass} value={primaryPeriod} onChange={event => setBottom(prev => ({ ...prev, timeframes: [event.target.value as BottomTimeframe] }))}>{bottomTimeframes.map(tf => <option key={tf} value={tf}>{bottomLabel(tf)}</option>)}</select></label>}
        {(module === 'dips' || module === 'pumps') && <label className={labelClass}>Período <select aria-label="Período principal" className={selectClass} value={primaryPeriod} onChange={event => setPrimaryPeriod(event.target.value as DropMetric)}>{moduleMetricOptions.map(metric => <option key={metric} value={metric}>{metricLabels[metric]}</option>)}</select></label>}
        {module === 'pace' && <span className="text-slate-400">Período <strong className="text-slate-200">5 min</strong></span>}
        <label className={labelClass}>Vol. ≥ <select id="select-min-volume" aria-label="Volumen 24 h mínimo" aria-describedby="scanner-volume-help" className={selectClass} value={filter.minVolumeUSDT} onChange={event => setFilter(prev => ({ ...prev, minVolumeUSDT: Number(event.target.value) }))}>{volumeOptions.map(value => <option key={value} value={value}>{value.toLocaleString('es-CL')} USDT</option>)}</select><span id="scanner-volume-help" className="sr-only">Volumen mínimo negociado en las últimas 24 horas, en USDT.</span></label>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {panelButton('filters', 'Filtros', filterCount, <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />)}
          {panelButton('columns', 'Columnas', columnCount)}
          {panelButton('alerts', 'Alertas', alertCount)}
          <Button variant={mobileOrderOpen ? 'secondary' : 'ghost'} className="sm:hidden" aria-expanded={mobileOrderOpen} aria-controls="scanner-order-row" onClick={() => setMobileOrderOpen(value => !value)}>Orden</Button>
          <Button id="btn-refresh-manual" variant="primary" onClick={onRefresh} disabled={isRefreshing || refreshDisabled} loading={isRefreshing} aria-label="Actualizar datos de Binance Spot" title={refreshDisabled ? 'Disponible cuando termine la pausa de Binance' : 'Actualizar datos de Binance Spot'}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" /><span className="hidden lg:inline">Actualizar</span>
          </Button>
          <Button id="btn-view-table" variant={view === 'table' ? 'secondary' : 'ghost'} onClick={() => setView('table')} aria-label="Vista de tabla" aria-pressed={view === 'table'}><Table2 className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">Tabla</span></Button>
          <Button id="btn-view-cards" variant={view === 'cards' ? 'secondary' : 'ghost'} onClick={() => setView('cards')} aria-label="Vista de lista" aria-pressed={view === 'cards'}><List className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">Lista</span></Button>
        </div>
      </div>

      {chips.length > 0 && <div role="group" aria-label="Condiciones activas" className="flex flex-wrap items-center gap-1.5">
        {chips.map(chip => <button key={chip.key} type="button" onClick={chip.remove} aria-label={`Quitar ${chip.label}`} className="inline-flex min-h-8 max-w-full items-center gap-1 rounded-full border border-slate-600 bg-slate-800 px-2 py-0.5 text-left text-xs text-slate-200 hover:border-amber-300">{chip.label}<X className="h-3 w-3 shrink-0" aria-hidden="true" /></button>)}
        <Button variant="ghost" size="sm" onClick={clearAllFilters}>Limpiar filtros</Button>
      </div>}

      <div id="scanner-order-row" className={`${mobileOrderOpen ? 'flex' : 'hidden'} flex-wrap items-center gap-1.5 sm:flex`}>
        <Button variant="ghost" onClick={() => onSort('tableEnteredAt', 'asc')} aria-pressed={sort.sortBy === 'tableEnteredAt' && sort.sortOrder === 'asc'}>Orden de llegada</Button>
        <Button variant="ghost" onClick={onReorderNow}>Ordenar ahora</Button>
        <label className="flex min-h-9 items-center gap-1.5 text-xs text-slate-300"><input type="checkbox" checked={freezeRows} onChange={event => setFreezeRows(event.target.checked)} />Fijar filas</label>
        <span className="min-w-0 text-slate-400" data-testid="layout-status">{rowsHeld ? 'Filas quietas · precios en vivo' : sort.sortBy === 'tableEnteredAt' ? 'Nuevas al final por orden de llegada' : 'Orden automático por el valor visible · se pausa al interactuar'}</span>
      </div>

      <section id="scanner-panel-filters" role="region" aria-label="Filtros" hidden={!open.filters} className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div role="group" aria-label="Universo" className="space-y-2">
          <h3 className="font-semibold text-slate-200">Universo</h3>
          <p className="text-slate-400">La búsqueda y el volumen se editan en la barra superior. Criterios del módulo:</p>
          {module === 'dips' && <div className="space-y-2">
            <p className="text-slate-400">Cualquiera de estos períodos: coincide si al menos uno cumple la caída indicada.</p>
            <div className="flex flex-wrap gap-1">{dipsMetrics.map(metric => <button key={metric} id={metricButtonIds[metric]} type="button" onClick={() => toggleMetric(metric)} aria-pressed={dipMetrics.includes(metric)} className={`min-h-8 rounded-lg border px-2 text-xs ${dipMetrics.includes(metric) ? 'border-rose-400 bg-rose-500/20 text-rose-100' : 'border-slate-700 text-slate-300'}`}>{metricLabels[metric]}</button>)}</div>
            <div className="flex flex-wrap gap-1.5">
              <button id="btn-quick-fast" type="button" className="min-h-8 rounded-lg border border-slate-700 px-2 text-xs" onClick={() => setFilter(prev => ({ ...prev, selectedMetrics: ['15mChange', '30mChange', '1hChange'], dropMetric: '15mChange' }))}>15 min + 30 min + 1 h</button>
              <button id="btn-quick-all" type="button" className="min-h-8 rounded-lg border border-slate-700 px-2 text-xs" onClick={() => setFilter(prev => ({ ...prev, selectedMetrics: [...dipsMetrics], dropMetric: '15mChange' }))}>Todas</button>
              <button id="btn-quick-24h" type="button" className="min-h-8 rounded-lg border border-slate-700 px-2 text-xs" onClick={() => setFilter(prev => ({ ...prev, selectedMetrics: ['24hChange'], dropMetric: '24hChange' }))}>Solo 24 h</button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1">Caída mínima <span className="font-mono font-bold text-rose-300">−{Math.abs(filter.minDropPercent)} %</span>
                <input id="slider-min-drop" aria-label="Umbral de caída mínimo" type="range" min="-70" max="-3" step="1" value={filter.minDropPercent} onChange={event => setFilter(prev => ({ ...prev, minDropPercent: Number(event.target.value) }))} className="w-36 accent-rose-500" />
              </label>
              <div className="flex flex-wrap gap-1">{[0, -3, -5, -10, -15, -20, -30, -40, -50].map(value => <button key={value} type="button" aria-pressed={filter.minDropPercent === value} onClick={() => setFilter(prev => ({ ...prev, minDropPercent: value }))} className={`min-h-8 rounded border px-2 text-xs ${filter.minDropPercent === value ? 'border-rose-400 bg-rose-500/20 text-rose-100' : 'border-slate-700 text-slate-300'}`}>{value === 0 ? '0 % (sin umbral)' : `${value} %`}</button>)}</div>
            </div>
            <label className="flex items-center gap-1.5 text-slate-300"><input type="checkbox" checked={filter.onlyOversold} onChange={event => setFilter(prev => ({ ...prev, onlyOversold: event.target.checked }))} />Solo RSI14 de 5 min bajo 30 (sobreventa)</label>
          </div>}
          {module === 'pumps' && <div className="space-y-2">
            <p className="text-slate-400">Cualquiera de estos períodos: coincide si al menos uno alcanza la subida indicada. Los períodos filtran la tabla; aparecer en ella no activa la alarma.</p>
            <div className="flex flex-wrap gap-1">{pumpMetrics.map(metric => <button key={metric} type="button" onClick={() => toggleMetric(metric)} aria-pressed={pump.metrics.includes(metric)} className={`min-h-8 rounded-lg border px-2 text-xs ${pump.metrics.includes(metric) ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100' : 'border-slate-700 text-slate-300'}`}>{metricLabels[metric]}</button>)}</div>
            <div className="flex flex-wrap items-center gap-1"><span className="text-slate-400">Subida mínima:</span>{pumpThresholdValues.map(value => <button key={value} type="button" aria-pressed={pump.threshold === value} onClick={() => setPump(prev => ({ ...prev, threshold: value }))} className={`min-h-8 rounded border px-2 text-xs ${pump.threshold === value ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100' : 'border-slate-700 text-slate-300'}`}>+{value} %</button>)}</div>
          </div>}
          {module === 'bottoms' && <div className="space-y-2">
            <p className="text-slate-400">Coincidir con cualquiera de los períodos seleccionados. Cada período exige historial completo.</p>
            <div role="group" aria-label="Filtrar mínimos de" className="flex flex-wrap gap-1">{bottomTimeframes.map(tf => <button key={tf} type="button" onClick={() => setBottom(prev => ({ ...prev, timeframes: prev.timeframes.includes(tf) ? (prev.timeframes.length > 1 ? prev.timeframes.filter(item => item !== tf) : prev.timeframes) : [...prev.timeframes, tf] }))} aria-pressed={bottom.timeframes.includes(tf)} className={`min-h-8 rounded-lg border px-2 text-xs ${bottom.timeframes.includes(tf) ? 'border-sky-400 bg-sky-500/20 text-sky-100' : 'border-slate-700 text-slate-300'}`}>{bottomLabel(tf)}</button>)}</div>
            <div className="flex flex-wrap items-center gap-1"><span className="text-slate-400">Distancia máxima:</span>{bottomDistanceValues.map(value => <button key={value} type="button" onClick={() => setBottom(prev => ({ ...prev, distance: value }))} aria-pressed={bottom.distance === value} className={`min-h-8 rounded-lg border px-2 text-xs ${bottom.distance === value ? 'border-sky-400 bg-sky-500/20 text-sky-100' : 'border-slate-700 text-slate-300'}`}>{value === 0 ? 'En el mínimo' : `${value} %`}</button>)}<NumberField hideLabel label="Distancia máxima personalizada en porcentaje" value={bottom.distance} onChange={value => setBottom(prev => ({ ...prev, distance: value }))} min={0} max={100} inputClassName="w-20" className="w-20" /></div>
            <p className="text-slate-500">Distancia = (precio / mínimo − 1) × 100. 14d incluye 14 días UTC contando hoy; los meses son calendario desde las 00:00 UTC e incluyen el día actual. «En el mínimo» exige distancia cero, sin redondear para el filtro.</p>
          </div>}
          {module === 'opportunities' && <div className="space-y-2">
            <div className="flex flex-wrap gap-3 text-xs">{([['confirmed', 'Entradas confirmadas'], ['unusual', 'Movimientos inusuales'], ['strong', 'Fuerza técnica alta']] as const).map(([key, label]) => <label key={key} className="flex items-center gap-1.5"><input type="checkbox" checked={opportunity[key]} onChange={event => setOpportunity(prev => ({ ...prev, [key]: event.target.checked }))} />{label}</label>)}</div>
            <span className="flex items-center gap-1.5">Fuerza mínima <NumberField hideLabel label="Fuerza técnica mínima" value={opportunity.minScore} onChange={value => setOpportunity(prev => ({ ...prev, minScore: value }))} min={0} max={100} inputClassName="w-16" className="w-16" /> /100</span>
            <p className="text-slate-500">Incluye ambos sentidos, sin exigir un porcentaje de subida o caída. La fuerza alta exige recuperación técnica, debilidad menor de 60 y datos recientes. La dirección aparece en los porcentajes y en Ritmo. Fuerza alta o movimiento inusual no equivalen a entrada confirmada y la fuerza sola no activa una alarma.</p>
          </div>}
          {module === 'pace' && <div className="space-y-2">
            <div className="flex flex-wrap gap-3 text-xs">
              <label>Ritmo mínimo <select aria-label="Ritmo mínimo del módulo" className={selectClass} value={paceModule.min} onChange={event => setPaceModule(prev => ({ ...prev, min: Number(event.target.value) }))}>{paceMinimums.map(value => <option key={value} value={value}>{value} %</option>)}</select></label>
              <label>Dirección <select aria-label="Dirección del módulo ritmos" className={selectClass} value={paceModule.direction} onChange={event => setPaceModule(prev => ({ ...prev, direction: event.target.value as PaceConfig['direction'] }))}><option value="both">Ambas</option><option value="up">Subiendo</option><option value="down">Bajando</option></select></label>
            </div>
            <p className="text-slate-500">Ritmo usa el rango del último minuto cerrado. Dirección usa el resultado de cinco minutos y la eficiencia del recorrido, por lo que tolera retrocesos breves. Al dejar de cumplir, la fila sale inmediatamente; al volver, reaparece en su posición ordenada.</p>
          </div>}
          <label className="flex items-center gap-1 text-xs text-slate-400">Mercado <select id="select-market" aria-label="Mercado" className={selectClass} value={filter.market} onChange={event => setFilter(prev => ({ ...prev, market: event.target.value as 'Global' | 'US' }))}><option value="Global">Global</option></select></label>
        </div>

        <div role="group" aria-label="Vista" className="space-y-2 border-t border-slate-800 pt-2">
          <h3 className="font-semibold text-slate-200">Vista</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant={onlyConfirmed ? 'secondary' : 'ghost'} aria-pressed={onlyConfirmed} onClick={() => { setOnlyConfirmed(!onlyConfirmed); if (!onlyConfirmed) setStateFilter('all'); }}>Solo confirmadas ({confirmedCount})</Button>
            <Button variant={onlyUnusual ? 'secondary' : 'ghost'} aria-pressed={onlyUnusual} onClick={() => setOnlyUnusual(!onlyUnusual)}>Solo inusuales ({unusualCount})</Button>
            <Button variant={onlyPinned ? 'secondary' : 'ghost'} aria-pressed={onlyPinned} onClick={() => setOnlyPinned(!onlyPinned)}>En seguimiento ({pinCount})</Button>
            <Button variant={onlyEarly ? 'secondary' : 'ghost'} aria-pressed={onlyEarly} onClick={() => setOnlyEarly(!onlyEarly)}>Recuperación sostenida ≥70</Button>
            <Button variant={onlyRedContext ? 'secondary' : 'ghost'} aria-pressed={onlyRedContext} onClick={() => setOnlyRedContext(!onlyRedContext)}>4h/8h/12h también en rojo</Button>
          </div>
          {module === 'dips' && <label className="flex items-center gap-1.5 text-slate-300"><input type="checkbox" checked={filter.onlyRebounding} onChange={event => setFilter(prev => ({ ...prev, onlyRebounding: event.target.checked }))} />Solo señales de recuperación</label>}
          {module === 'bottoms' && <label className="flex items-center gap-1.5 text-slate-300"><input type="checkbox" checked={bottom.onlyRecovering} onChange={event => setBottom(prev => ({ ...prev, onlyRecovering: event.target.checked }))} />Solo recuperación con confirmación intradía y diaria</label>}
          <div className="flex flex-wrap gap-2 text-xs">
            <label>Contexto de caída <select aria-label="Filtrar contexto de caída" className={selectClass} value={dropFilter} onChange={event => setDropFilter(event.target.value as DropKind | 'all')}><option value="all">Todos</option>{Object.entries(dropLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label>Velocidad <select aria-label="Filtrar velocidad" className={selectClass} value={paceFilter} onChange={event => setPaceFilter(event.target.value as PaceFilter)}><option value="all">Todas</option><option value="slow">Lento (&lt;0,1 %)</option><option value="moderate">Moderado (0,1–0,5 %)</option><option value="fast">Rápido (0,5–1,5 %)</option><option value="veryFast">Muy rápido (≥1,5 %)</option><option value="missing">Midiendo / sin datos</option></select></label>
            <label>Dirección <select aria-label="Filtrar dirección" className={selectClass} value={directionFilter} onChange={event => setDirectionFilter(event.target.value as DirectionFilter)}><option value="all">Todas</option><option value="up">↑ Subiendo</option><option value="down">↓ Bajando</option><option value="sideways">↔ Lateral / ida y vuelta</option></select></label>
            <label>Estado <select aria-label="Filtrar estado" className={selectClass} value={onlyConfirmed ? 'confirmed' : stateFilter} onChange={event => { setOnlyConfirmed(false); setStateFilter(event.target.value as StateFilter); }}><option value="all">Todos</option>{Object.entries(decisionLabels).map(([state, label]) => <option key={state} value={state}>{label}</option>)}</select></label>
            <label>Impulso <select aria-label="Filtrar impulso" className={selectClass} value={momentumFilter} onChange={event => setMomentumFilter(event.target.value as MomentumFilter)}><option value="all">Todos</option>{(Object.entries(momentumLabels) as Array<[Exclude<MomentumFilter, 'all'>, string]>).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label>Ordenar por <select id="select-sort-by" aria-label="Ordenar por" className={selectClass} value={sort.sortBy} onChange={event => changeSort(event.target.value)}>{sortOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            {sort.sortBy !== 'tableEnteredAt' && <button type="button" id="btn-toggle-sort-order" onClick={() => onSort(sort.sortBy, sort.sortOrder === 'asc' ? 'desc' : 'asc')} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 text-xs text-amber-300" title={`Orden actual: ${sort.sortOrder === 'asc' ? 'Menor a mayor' : 'Mayor a menor'}. Clic para invertir.`}>
              {sort.sortOrder === 'asc' ? <><ArrowUp className="h-3 w-3" aria-hidden="true" />Menor a Mayor</> : <><ArrowDown className="h-3 w-3" aria-hidden="true" />Mayor a Menor</>}
            </button>}
          </div>
          <p className="text-slate-500">Velocidad, dirección, estado e impulso filtran la vista y reinician la permanencia de filas. Las estrellas siempre se muestran; cambiar filtros no borra estrellas, historial ni alarmas.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-2">
          <Button variant="danger" size="sm" onClick={clearViewFilters}>Quitar filtros de vista</Button>
          <Button variant="secondary" size="sm" onClick={resetModuleCriteria}>Restaurar criterios del módulo</Button>
          <span className="text-slate-500">Ninguna de las dos borra estrellas, historial ni alarmas.</span>
        </div>
      </section>

      <section id="scanner-panel-columns" role="region" aria-label="Columnas" hidden={!open.columns} className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div role="region" aria-label="Mostrar columnas" className="space-y-2">
          <h3 className="font-semibold text-slate-200">Mostrar columnas</h3>
          <div className="flex flex-wrap gap-1.5">{columnPeriods.map(metric => <button key={metric} type="button" aria-pressed={visibleMetrics.includes(metric)} onClick={() => setColumns(prev => ({ ...prev, periods: { ...prev.periods, [module]: visibleMetrics.includes(metric) ? visibleMetrics.filter(item => item !== metric) : [...visibleMetrics, metric] } }))} className={`min-h-8 rounded-lg border px-2 text-xs ${visibleMetrics.includes(metric) ? 'border-cyan-400 bg-cyan-500/20 text-cyan-100' : 'border-slate-700 text-slate-300'}`}>{metricLabels[metric]}</button>)}</div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400">Densidad</span>
            <Button variant={showMetrics ? 'ghost' : 'secondary'} aria-pressed={!showMetrics} onClick={() => setShowMetrics(!showMetrics)}>{showMetrics ? 'Vista compacta' : 'Ver métricas'}</Button>
            <span className="text-slate-500">{showMetrics ? 'Muestra todas las métricas seleccionadas.' : 'Oculta las columnas de porcentajes y métricas.'}</span>
          </div>
          {module === 'bottoms' && <div className="flex flex-wrap items-start gap-3">
            <label className="text-xs">Período del rango <select aria-label="Período del rango de mínimos" className={selectClass} value={rangePeriod} onChange={event => setRangePeriod(event.target.value as RangePeriod)}>{(Object.keys(rangeHours) as RangePeriod[]).map(period => <option key={period} value={period}>{period}</option>)}</select></label>
            <div role="group" aria-label="Columnas de mínimos" className="flex flex-wrap gap-1">{bottomTimeframes.map(tf => <button key={tf} type="button" aria-pressed={columns.bottoms.includes(tf)} onClick={() => setColumns(prev => ({ ...prev, bottoms: prev.bottoms.includes(tf) ? prev.bottoms.filter(item => item !== tf) : [...prev.bottoms, tf] }))} className={`min-h-8 rounded-lg border px-2 text-xs ${columns.bottoms.includes(tf) ? 'border-sky-400 bg-sky-500/20 text-sky-100' : 'border-slate-700 text-slate-300'}`}>{bottomLabel(tf)}</button>)}</div>
          </div>}
          {module === 'bottoms' && <p className="text-slate-500">Amplitud = (máximo / mínimo − 1) × 100. Posición: 0 % en el mínimo y 100 % en el máximo; baja en el tercio inferior, media en el central y alta en el superior. Ventanas aproximadas alineadas a velas de 5 min hasta 24 h, y 1 h desde 2 d. Incluye la vela en curso disponible. Describe movimiento observado.</p>}
          <LowColumns selected={lowColumns} onChange={setLowColumns} />
          <p className="text-slate-400">Solo cambia las columnas, no las coincidencias ni las alarmas. Selección guardada por módulo. Los porcentajes son aproximados a la resolución de las velas; no son rendimientos de velas en formación.</p>
        </div>
        {customRange}
      </section>

      <section id="scanner-panel-alerts" role="region" aria-label="Alertas" hidden={!open.alerts} className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <h3 className="font-semibold text-slate-200">Alertas del módulo</h3>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <Button variant={alarms[module] ? 'secondary' : 'danger'} size="sm" aria-pressed={alarms[module]} onClick={() => onToggleAlarm(module)}>{alarms[module] ? 'Alertas del módulo activadas · desactivar' : 'Alertas del módulo desactivadas · activar'}</Button>
          <label className="flex items-center gap-1.5 text-slate-300"><input type="checkbox" checked={confirmationEnabled} onChange={event => setConfirmationEnabled(event.target.checked)} />Avisar confirmaciones</label>
          <label className="flex items-center gap-1.5 text-slate-300"><input type="checkbox" checked={weaknessAlerts[module]} onChange={event => setWeaknessAlerts(prev => ({ ...prev, [module]: event.target.checked }))} />Avisar «rebote pierde fuerza»</label>
          <label className="flex items-center gap-1.5 text-slate-300" title="Rango observado ≥ 0,5 % en ≈60 s, sostenido 10 s. Incluye subidas, caídas y oscilaciones."><input type="checkbox" checked={movementEnabled} onChange={event => setMovementEnabled(event.target.checked)} />Avisar movimiento rápido</label>
          <label className="flex items-center gap-1.5 text-violet-200">Avisos inusuales <select aria-label="Dirección de avisos inusuales" className={selectClass} value={unusualModes[module]} onChange={event => setUnusualModes(prev => ({ ...prev, [module]: event.target.value as UnusualAlertMode }))}>{(Object.entries(unusualModeLabels) as Array<[UnusualAlertMode, string]>).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}</select></label>
        </div>
        <p className="text-slate-500">Alarmas automáticas: solo al confirmar una señal, detectar movimiento rápido (rango ≥ 0,5 % en ≈60 s) o un movimiento inusual en 1 min, 5 min, 15 min, 30 min o 1 h. Exigen 10 s y otra actualización de precio; no suenan por entrar al filtro. Cada motivo tiene una pausa mínima de 5 min por moneda y necesita reactivarse; máximo un sonido cada 10 s. Las estrellas se comparten entre módulos. Señales en velas cerradas de 5 min · {module === 'bottoms' ? 'Contexto diario adicional' : 'Ventanas aproximadas: resolución 5 min; 7 días: 1 h'}.</p>
      </section>
    </section>
  );
}
