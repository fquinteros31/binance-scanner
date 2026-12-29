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
import { unusualCapabilities } from '../utils/unusual';
import { changeSpan, invalidationMarkup, membership, pinButton, scannerColumns, type ScannerAlert, type ScannerColumnAlign, type ScannerColumnContext } from './scanner/columns';

const moduleLabels: Record<ScannerModule, string> = { dips: 'Caídas', pumps: 'Subidas', bottoms: 'Mínimos', opportunities: 'Oportunidades', pace: 'Ritmos' };
const alignClass: Record<ScannerColumnAlign, string> = { left: 'text-left', center: 'text-center', right: 'text-right' };

export function ScannerTable({ unusualTable = false, rangePeriod = '4h', rowAlerts = {}, lowColumns = [], coins, module, metrics, primaryMetric, timeframes, maxDistance, shownBottomTimeframes = timeframes, now, onSelect, sortBy, sortOrder, onSort, cards = false, showMetrics = true, onTogglePin, onClearViewFilters }: {
  unusualTable?: boolean; rangePeriod?: RangePeriod; rowAlerts?: Record<string, ScannerAlert>; lowColumns?: LowPeriod[]; coins: ProcessedCoin[]; module: ScannerModule; metrics: DropMetric[]; primaryMetric?: DropMetric; timeframes: BottomTimeframe[]; maxDistance: number; shownBottomTimeframes?: BottomTimeframe[]; now: number;
  onSelect: (coin: ProcessedCoin) => void; sortBy: string; sortOrder: string; onSort: (field: string) => void;
  cards?: boolean; showMetrics?: boolean; onTogglePin?: (symbol: string) => void; onClearViewFilters?: () => void;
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
  const hasTable = coins.length > 0 && !(cards && module !== 'bottoms');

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

  if (!coins.length) return <AsyncState variant="empty" title="Sin coincidencias verificadas" detail="Ningún par cumple estos filtros. Revisa los filtros y la cobertura; «Solo confirmadas» oculta las que todavía esperan confirmación." actionLabel="Quitar filtros de vista" onAction={onClearViewFilters} className="rounded-2xl p-8" />;

  if (cards && module !== 'bottoms') return <div className="space-y-2"><div className="flex justify-end"><button type="button" className="rounded-lg border border-cyan-700 px-3 py-1 text-xs text-cyan-200 hover:border-cyan-400" onClick={download}>Descargar .md tabla</button></div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{coins.map(coin => {
    const alert = rowAlerts[coin.symbol];
    return <article key={coin.symbol} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-4">
      <div>{pinButton(coin, onTogglePin)}<button onClick={() => onSelect(coin)} className="font-bold text-amber-300">{coin.symbol} · {formatPrice(coin.lastPrice)}</button>{membership(coin)}{alert && now - alert.at < 20000 && <div role="status" data-testid="row-alert" className="mt-2 rounded border border-current p-1 text-xs font-semibold">{alert.reason}<span className="block font-normal">Visible durante 20 s</span></div>}{coin.displayMemory?.pending.length ? <div data-testid="last-reading" className="mt-1 text-xs text-amber-300" title={coin.displayMemory.pending.join(', ') + ': último cálculo válido; esperando datos nuevos. Los avisos exigen datos recientes.'}>Último cálculo · actualizando</div> : null}{coin.opportunityReasons?.map(reason => <div key={reason} className="text-xs text-violet-300">{reason}</div>)}</div>
      {lowColumns.map(period => <div key={period}>Dist. mínimo {period}: <LowCell lows={coin.windowLows} period={period} now={now} /></div>)}
      <DecisionBadge plan={plans.get(coin.symbol) ?? entryPlan(coin, module, timeframes, now)} />
      <SignalTiming scope={module} symbol={coin.symbol} now={now} />
      <LiquidityBadge volume={coin.quoteVolume24h} spread={now - (coin.bookUpdatedAt ?? 0) <= 30000 ? coin.bookSpread : undefined} />
      <EntryWatch compact coin={coin} module={module} timeframes={timeframes} now={now} />
      <PaceBadge pace={coin.pace} />
      <div className="text-xs text-slate-400">Última caída inusual <LastDropCell drop={coin.lastUnusualDrop} now={now} /></div>
      <RecentLowBadge reading={coin.recentLow} now={now} />
      <UnusualBadge reading={coin.unusual} profile="crypto" />
      <div className="text-xs text-slate-400">Invalidación {invalidationMarkup(coin, context)}</div>
      {!compact && <><div className="flex flex-wrap gap-3 text-xs">{visibleMetrics.map(metric => <span key={metric}>{metricLabels[metric]} {changeSpan(coin[metricFields[metric]] as number | undefined)}</span>)}</div><SignalBadge signal={displaySignalFor(coin, now)} /><MomentumBadge reading={coin.momentum} /></>}
    </article>;
  })}</div></div>;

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
