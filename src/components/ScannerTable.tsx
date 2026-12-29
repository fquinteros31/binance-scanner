import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { BottomTimeframe, DropMetric, ProcessedCoin, ScannerModule } from '../types';
import type { RangePeriod } from '../utils/priceRange';
import type { LowPeriod } from '../utils/rollingLows';
import { formatPrice } from '../utils/binance';
import { formatPercent, metricFields, metricLabels } from '../utils/scanner';
import { displayPlanFor as entryPlan, displaySignalFor } from '../utils/displayMemory';
import { EntryWatch } from './EntryWatch';
import { DecisionBadge } from './DecisionBadge';
import { UnusualBadge } from './UnusualBadge';
import { PaceBadge } from './PaceBadge';
import { SignalBadge } from './SignalBadge';
import { SignalTiming, LiquidityBadge } from './TradeInsights';
import { RecentLowBadge } from './RecentLowBadge';
import { MomentumBadge } from './MomentumBadge';
import { LastDropCell } from './LastDropCell';
import { LowCell } from './LowColumns';
import { downloadRows } from '../utils/tableMarkdown';
import { TableViewport } from './ui/TableViewport';
import { AsyncState } from './ui/AsyncState';
import { SelectionExplanation } from './SelectionExplanation';
import type { SelectionExplanation as SelectionExplanationData } from '../utils/moduleSelection';
import { unusualCapabilities } from '../utils/unusual';
import { ScannerListItem } from './scanner/ScannerListItem';
import { changeSpan, invalidationMarkup, membership, pinButton, scannerColumns, type ScannerAlert, type ScannerColumnAlign, type ScannerColumnContext } from './scanner/columns';

const moduleLabels: Record<ScannerModule, string> = { dips: 'Caídas', pumps: 'Subidas', bottoms: 'Mínimos', opportunities: 'Oportunidades', pace: 'Ritmos' };
const alignClass: Record<ScannerColumnAlign, string> = { left: 'text-left', center: 'text-center', right: 'text-right' };

export function ScannerTable({ unusualTable = false, rangePeriod = '4h', rowAlerts = {}, lowColumns = [], coins, module, metrics, primaryMetric, timeframes, maxDistance, shownBottomTimeframes = timeframes, now, onSelect, sortBy, sortOrder, onSort, cards = false, showMetrics = true, onTogglePin, onClearViewFilters, freezeRows = false, setFreezeRows, emptyExplanation }: {
  unusualTable?: boolean; rangePeriod?: RangePeriod; rowAlerts?: Record<string, ScannerAlert>; lowColumns?: LowPeriod[]; coins: ProcessedCoin[]; module: ScannerModule; metrics: DropMetric[]; primaryMetric?: DropMetric; timeframes: BottomTimeframe[]; maxDistance: number; shownBottomTimeframes?: BottomTimeframe[]; now: number;
  onSelect: (coin: ProcessedCoin) => void; sortBy: string; sortOrder: string; onSort: (field: string, order?: 'asc' | 'desc') => void;
  cards?: boolean; showMetrics?: boolean; onTogglePin?: (symbol: string) => void; onClearViewFilters?: () => void; freezeRows?: boolean; setFreezeRows?: (value: boolean) => void; emptyExplanation?: SelectionExplanationData | null;
}) {
  const tableRef = useRef<HTMLTableElement>(null);
  const [stickyCoinLeft, setStickyCoinLeft] = useState<number | null>(null);
  const compact = !showMetrics;
  const visibleMetrics = useMemo(() => [...new Set(metrics)].sort((a, b) => a === '5mChange' ? -1 : b === '5mChange' ? 1 : 0), [metrics]);
  const plans = useMemo(() => new Map(coins.map(coin => [coin.symbol, entryPlan(coin, module, timeframes, now)])), [coins, module, timeframes, now]);
  const context: ScannerColumnContext = {
    module, now, unusualTable, compact, metrics: visibleMetrics, primaryMetric, timeframes, maxDistance, shownBottomTimeframes,
    lowColumns, rangePeriod, rowAlerts, onSelect, onTogglePin,
    planFor: coin => plans.get(coin.symbol) ?? entryPlan(coin, module, timeframes, now),
  };
  const columns = scannerColumns(context).filter(column => column.visible);
  const columnKey = columns.map(column => column.id).join('|');
  const download = () => {
    const snapshotAt = Date.now();
    downloadRows({
      title: `${unusualTable ? 'Inusuales fuera del filtro' : 'Tabla'} ${module}`,
      prefix: `${unusualTable ? 'tabla_inusuales' : 'tabla'}_${module}`,
      columns: columns.map(column => ({ label: column.label, exportText: (coin: ProcessedCoin) => column.exportText(coin, context) })),
      rows: [...coins],
      context: [`Módulo: ${module}.`, 'Filas exportadas según los filtros y el orden visibles.', `Inusuales: ${unusualCapabilities('crypto').description}`],
      at: snapshotAt,
    });
  };
  const hasTable = coins.length > 0 && !cards;

  useEffect(() => {
    const table = tableRef.current;
    if (!table) { setStickyCoinLeft(null); return; }
    const scroller = table.closest('[data-testid="table-scroll"]') as HTMLElement | null;
    const measure = () => {
      const head = table.querySelector<HTMLElement>('thead th[data-col="coin"]');
      if (!scroller || !head) { setStickyCoinLeft(null); return; }
      const scrollable = scroller.scrollWidth > scroller.clientWidth + 1;
      const headWidth = head.getBoundingClientRect().width;
      const offset = Math.max(0, Math.round(head.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft));
      const enough = scrollable && scroller.clientWidth >= 700 && headWidth <= scroller.clientWidth * 0.4 && offset > 0;
      setStickyCoinLeft(current => { const next = enough ? offset : null; return current === next ? current : next; });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(table);
    if (scroller) observer.observe(scroller);
    return () => observer.disconnect();
  }, [columnKey, compact, module, unusualTable, hasTable]);

  if (!coins.length) return <div className="space-y-2">
    <AsyncState variant="empty" title="Sin coincidencias verificadas" detail="Ningún par cumple estos filtros. Revisa los filtros y la cobertura; «Solo confirmadas» oculta las que todavía esperan confirmación." actionLabel="Quitar filtros de vista" onAction={onClearViewFilters} className="rounded-2xl p-8" />
    {emptyExplanation && <SelectionExplanation {...emptyExplanation} testId="why-not-appears" />}
  </div>;

  if (cards) {
    const sortOptions: Array<[string, string]> = [];
    const seenSortFields = new Set<string>();
    const addSortOption = (field: string, label: string) => {
      if (seenSortFields.has(field)) return;
      seenSortFields.add(field);
      sortOptions.push([field, label]);
    };
    addSortOption('tableEnteredAt', 'Orden de llegada');
    for (const column of columns) {
      if (!column.sortField) continue;
      const label = column.sortAriaLabel ? column.sortAriaLabel.replace(/^Ordenar por /, '') : column.label;
      addSortOption(column.sortField, label);
    }
    if (!seenSortFields.has(sortBy)) addSortOption(sortBy, `Orden actual: ${sortBy}`);
    return <div className="min-w-0 space-y-2" data-testid="scanner-list">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-2 text-xs">
        <button type="button" className="rounded-lg border border-cyan-700 px-3 py-1 text-xs text-cyan-200 hover:border-cyan-400" onClick={download}>Descargar .md tabla</button>
        <label className="flex items-center gap-1">Ordenar por <select aria-label="Ordenar lista por" value={sortBy} onChange={event => { const field = event.target.value; const order = field === 'tableEnteredAt' || field === 'symbol' || field.startsWith('priceChange') ? 'asc' : 'desc'; onSort(field, order); }} className="min-h-9 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100">{sortOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <button type="button" onClick={() => onSort(sortBy, sortOrder === 'asc' ? 'desc' : 'asc')} aria-label={`Sentido del orden: ${sortOrder === 'asc' ? 'ascendente' : 'descendente'}. Cambiar sentido`} className="min-h-9 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200 hover:border-amber-300">{sortOrder === 'asc' ? '↑ Ascendente' : '↓ Descendente'}</button>
        {setFreezeRows && <label className="flex min-h-9 items-center gap-1.5"><input type="checkbox" checked={freezeRows} onChange={event => setFreezeRows(event.target.checked)} />Fijar filas</label>}
      </div>
      <div className="min-w-0 space-y-2">{coins.map(coin => <ScannerListItem key={coin.symbol} coin={coin} context={context} plan={plans.get(coin.symbol) ?? entryPlan(coin, module, timeframes, now)} />)}</div>
    </div>;
  }

  const headerClass = (column: typeof columns[number]) => {
    const sticky = column.sticky && stickyCoinLeft !== null;
    return `${alignClass[column.align]} whitespace-nowrap px-3 py-3 font-medium ${sticky ? 'sticky z-20 bg-slate-900' : ''}`;
  };
  const cellClass = (column: typeof columns[number], coin: ProcessedCoin) => {
    const sticky = column.sticky && stickyCoinLeft !== null;
    const extra = typeof column.cellClass === 'function' ? column.cellClass(coin, context) : column.cellClass ?? '';
    return `${alignClass[column.align]} px-3 py-3 align-top ${sticky ? 'sticky z-10 bg-slate-900' : ''} ${extra}`;
  };

  return <div className="rounded-2xl border border-slate-800 bg-slate-900/60">
    <div className="flex justify-end px-3 pt-2"><button type="button" className="rounded-lg border border-cyan-700 px-3 py-1 text-xs text-cyan-200 hover:border-cyan-400" onClick={download}>Descargar .md tabla</button></div>
    <p className="px-3 py-2 text-xs text-slate-500">Pulsa una columna para ordenar todas las filas. ★ mantiene la moneda visible sin darle prioridad. Pulsa ★ para ordenar marcadas primero o al final. Desplaza la tabla horizontalmente para ver todos los períodos. Señales primero; después los períodos seleccionados.</p>
    <TableViewport label={unusualTable ? 'Desplazar columnas de inusuales fuera del filtro' : `Desplazar columnas de ${moduleLabels[module]}`} testId="table-scroll">
      <table ref={tableRef} data-sticky-coin={stickyCoinLeft !== null ? 'true' : 'false'} className="w-full text-left text-xs">
        <thead className="bg-slate-900 text-slate-400"><tr>
          {columns.map(column => {
            const sorted = column.sortField !== undefined && sortBy === column.sortField;
            const sticky = column.sticky && stickyCoinLeft !== null;
            return <th key={column.id} scope="col" data-col={column.id} aria-sort={sorted ? sortOrder === 'asc' ? 'ascending' : 'descending' : undefined} className={headerClass(column)} style={sticky ? { left: stickyCoinLeft } : undefined}>
              {column.sortField
                ? <button type="button" aria-label={column.sortAriaLabel} onClick={() => onSort(column.sortField!)} className={`inline-flex items-center gap-1 hover:text-amber-200 ${column.align === 'right' ? 'justify-end' : ''}`}>{column.label}{sorted ? <span aria-hidden="true">{sortOrder === 'asc' ? '↑' : '↓'}</span> : null}</button>
                : column.label}
            </th>;
          })}
        </tr></thead>
        <tbody className="divide-y divide-slate-800/70">{coins.map(coin => {
          const alert = rowAlerts[coin.symbol];
          const alertActive = !!alert && now - alert.at < 20000;
          const rowClass = alertActive ? 'transition-colors' : coin.isPinned || coin.isRetainedInTable ? 'bg-amber-500/5 transition-colors hover:bg-slate-800/40' : 'transition-colors hover:bg-slate-800/40';
          return <tr key={coin.symbol} data-alert-active={alertActive} data-alert-kind={alertActive ? alert!.kind : undefined} className={rowClass}>
            {columns.map(column => <td key={column.id} data-col={column.id} data-testid={column.cellTestId} data-metric={column.metric} className={cellClass(column, coin)} style={column.sticky && stickyCoinLeft !== null ? { left: stickyCoinLeft } : undefined}>{column.render(coin, context)}</td>)}
          </tr>;
        })}</tbody>
      </table>
    </TableViewport>
  </div>;
}
