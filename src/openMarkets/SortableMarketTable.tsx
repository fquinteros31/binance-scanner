import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { downloadRows, downloadVisibleTable } from '../utils/tableMarkdown';
import { initialListView, saveListView, type TableListViewMode } from '../utils/tableListView';
import { compareSortValues, type SortDirection, type SortValue } from './sessionMetrics';

export type MarketColumn<T> = { key: string; label: string; accessibleLabel?: string; value: (row: T) => SortValue; render: (row: T) => ReactNode; exportText?: (row: T) => string };

const VIEW_STORAGE = 'binance_market_views';
const slug = (name: string) => name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const exportValue = <T,>(column: MarketColumn<T>, row: T) => {
  if (column.exportText) return column.exportText(row);
  const value = column.value(row);
  if (value === undefined || value === null || (typeof value === 'number' && !Number.isFinite(value))) return '-';
  return String(value);
};

export function SortableMarketTable<T>({ name, rows, columns, rowKey, defaultCompare, onRowClick, rowClassName, exportContext = [], summaryKeys }: {
  name: string; rows: T[]; columns: MarketColumn<T>[]; rowKey: (row: T) => string;
  defaultCompare?: (a: T, b: T) => number; onRowClick?: (row: T) => void; rowClassName?: (row: T) => string; exportContext?: string[];
  /** Columnas que forman la fila resumen en la vista de lista (por defecto símbolo, estrella y las dos siguientes). */
  summaryKeys?: string[];
}) {
  const tableRef = useRef<HTMLTableElement>(null);
  const [sort, setSort] = useState<{ key: string; direction: SortDirection } | null>(null);
  const [view, setView] = useState<{ name: string; mode: TableListViewMode }>(() => ({ name, mode: initialListView(VIEW_STORAGE, name) }));
  const [expanded, setExpanded] = useState<string | null>(null);
  useEffect(() => { setSort(null); setExpanded(null); }, [name]);
  const mode = view.name === name ? view.mode : initialListView(VIEW_STORAGE, name);
  const changeView = (next: TableListViewMode) => {
    setView({ name, mode: next });
    saveListView(VIEW_STORAGE, name, next);
  };
  const column = sort && columns.find(c => c.key === sort.key);
  const ordered = [...rows].sort((a, b) => {
    if (column) { const result = compareSortValues(column.value(a), column.value(b), sort!.direction); if (result) return result; }
    return defaultCompare?.(a, b) ?? rowKey(a).localeCompare(rowKey(b));
  });
  const download = () => {
    if (mode === 'table' && tableRef.current) {
      downloadVisibleTable(tableRef.current, name, slug(name), exportContext);
      return;
    }
    downloadRows({
      title: name,
      prefix: slug(name),
      columns: columns.map(entry => ({ label: entry.label, exportText: (row: T) => exportValue(entry, row) })),
      rows: ordered,
      context: exportContext,
      at: Date.now(),
    });
  };
  const toggleSort = (key: string) => setSort(previous => previous?.key === key ? previous.direction === 'desc' ? { key, direction: 'asc' } : null : { key, direction: 'desc' });
  const defaultSummary = columns.slice(0, 4).map(entry => entry.key);
  const summaryColumns = (summaryKeys ?? defaultSummary).map(key => columns.find(entry => entry.key === key)).filter((entry): entry is MarketColumn<T> => !!entry);
  const summaryColumnKeys = new Set(summaryColumns.map(entry => entry.key));
  const detailColumns = columns.filter(entry => !summaryColumnKeys.has(entry.key));
  const handleRow = (row: T, event: ReactMouseEvent) => {
    if (!onRowClick) return;
    if ((event.target as HTMLElement).closest('a,button,input,select,textarea,label')) return;
    onRowClick(row);
  };

  return <div>
    <div className="mb-2 flex flex-wrap items-center justify-end gap-2 text-xs">
      <div className="flex items-center gap-1" role="group" aria-label={`Vista de ${name}`}>
        <button type="button" className={`rounded-lg border px-2 py-1 ${mode === 'table' ? 'border-cyan-500 text-cyan-200' : 'border-slate-700 text-slate-300'}`} aria-pressed={mode === 'table'} aria-label={`Vista de tabla de ${name}`} onClick={() => changeView('table')}>Tabla</button>
        <button type="button" className={`rounded-lg border px-2 py-1 ${mode === 'list' ? 'border-cyan-500 text-cyan-200' : 'border-slate-700 text-slate-300'}`} aria-pressed={mode === 'list'} aria-label={`Vista de lista de ${name}`} onClick={() => changeView('list')}>Lista</button>
      </div>
      <button className="rounded-lg border border-cyan-700 px-3 py-1 text-xs text-cyan-200 hover:border-cyan-400" onClick={download}>Descargar .md tabla</button>
    </div>
    {mode === 'list' ? <div data-testid="market-list" className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-2 text-xs">
        <label className="flex items-center gap-1">Ordenar por <select aria-label={`Ordenar ${name} por`} value={sort?.key ?? ''} onChange={event => { const key = event.target.value; setSort(key ? { key, direction: sort?.key === key ? sort.direction : 'desc' } : null); }} className="min-h-9 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100">
          <option value="">Orden predeterminado</option>
          {columns.map(entry => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
        </select></label>
        <button type="button" aria-label={`Sentido del orden de ${name}: ${sort?.direction === 'asc' ? 'ascendente' : 'descendente'}. Cambiar sentido`} onClick={() => { if (sort) setSort({ ...sort, direction: sort.direction === 'asc' ? 'desc' : 'asc' }); else if (columns[0]) setSort({ key: columns[0].key, direction: 'asc' }); }} className="min-h-9 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200 hover:border-amber-300">{sort?.direction === 'asc' ? '↑ Ascendente' : '↓ Descendente'}</button>
        <span className="text-slate-500">{ordered.length} fila{ordered.length === 1 ? '' : 's'}</span>
      </div>
      <ul className="min-w-0 space-y-2">
        {ordered.map(row => {
          const key = rowKey(row);
          const open = expanded === key;
          return <li key={key} data-testid="market-list-item" data-row-key={key} className={`min-w-0 rounded-xl border border-slate-800 bg-slate-900 p-3 text-xs ${rowClassName?.(row) ?? ''}`}>
            <div className="flex min-w-0 items-start gap-2">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1" onClick={event => handleRow(row, event)}>
                {summaryColumns.map(entry => <div key={entry.key} data-summary-col={entry.key} className="min-w-0 break-words">{entry.render(row)}</div>)}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {onRowClick && <button type="button" onClick={() => onRowClick(row)} className="min-h-9 rounded-lg border border-slate-700 px-2 py-1 text-amber-200 hover:border-amber-300" aria-label={`Abrir detalle de ${key}`}>Abrir detalle</button>}
                <button type="button" aria-expanded={open} aria-controls={`market-list-detail-${slug(name)}-${slug(key)}`} onClick={() => setExpanded(open ? null : key)} className="min-h-9 rounded-lg border border-slate-700 px-2 py-1 text-cyan-200 hover:border-cyan-400" aria-label={`${open ? 'Ocultar' : 'Ver'} detalle de ${key}`}>{open ? 'Ocultar detalle' : 'Ver detalle'}</button>
              </div>
            </div>
            {open && <dl id={`market-list-detail-${slug(name)}-${slug(key)}`} className="mt-3 grid gap-x-4 gap-y-2 border-t border-slate-800 pt-3 sm:grid-cols-2 lg:grid-cols-3">
              {detailColumns.map(entry => <div key={entry.key} data-detail-col={entry.key} className="min-w-0">
                <dt className="text-slate-400">{entry.label}</dt>
                <dd className="min-w-0 break-words text-slate-100">{entry.render(row)}</dd>
              </div>)}
            </dl>}
          </li>;
        })}
      </ul>
      {!ordered.length && <p className="p-4 text-sm text-slate-400">No hay activos que cumplan los filtros.</p>}
    </div> : <div className="overflow-x-auto">
      <table ref={tableRef} className="w-full text-left text-xs border-collapse" aria-label={name}>
        <thead className="bg-slate-900 text-slate-300"><tr>{columns.map(c => <th key={c.key} className="p-2 whitespace-nowrap" aria-sort={sort?.key === c.key ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none'}><button aria-label={c.accessibleLabel} onClick={() => toggleSort(c.key)} className="hover:text-amber-200">{c.label} {sort?.key === c.key ? sort.direction === 'asc' ? '↑ ASC' : '↓ DESC' : ''}</button></th>)}</tr></thead>
        <tbody>{ordered.map(row => <tr key={rowKey(row)} onClick={() => onRowClick?.(row)} className={`border-b border-slate-800 hover:bg-slate-800 ${onRowClick ? 'cursor-pointer' : ''} ${rowClassName?.(row) ?? ''}`}>{columns.map(c => <td key={c.key} className="p-2 whitespace-nowrap">{c.render(row)}</td>)}</tr>)}</tbody>
      </table>
      {!ordered.length && <p className="p-4 text-sm text-slate-400">No hay activos que cumplan los filtros.</p>}
    </div>}
  </div>;
}
