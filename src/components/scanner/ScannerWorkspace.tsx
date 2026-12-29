import type { Dispatch, SetStateAction } from 'react';
import type { ProcessedCoin, ScannerModule } from '../../types';
import type { DropMetric } from '../../types';
import type { SelectionExplanation } from '../../utils/moduleSelection';
import type { useMarketScanner } from '../../hooks/useMarketScanner';
import { formatCountdown } from '../../services/marketError';
import { AsyncState } from '../ui/AsyncState';
import { ScannerToolbar, type ScannerToolbarProps } from '../ScannerToolbar';
import { ScannerTable } from '../ScannerTable';
import { RiseBasesPanel } from '../RiseBasesPanel';
import { CustomRangeControl } from '../CustomRangeControl';
import type { RangeSelection, useCustomRange } from '../../utils/customRange';
import type { RangePeriod } from '../../utils/priceRange';
import type { ColumnSettings } from '../../utils/columnSettings';
import type { LowPeriod } from '../../utils/rollingLows';
import type { AlertNotice } from '../../hooks/useScannerAlerts';

type ToolbarProps = Omit<ScannerToolbarProps, 'customRange'>;
type Market = ReturnType<typeof useMarketScanner>;
type CustomRange = ReturnType<typeof useCustomRange>;

export type ScannerWorkspaceProps = {
  activeModule: ScannerModule;
  market: Market;
  hasLoadedScanner: boolean;
  notice: AlertNotice | null;
  toolbar: ToolbarProps;
  rowAlerts: Record<string, { at: number; reason: string; kind: 'confirmation' | 'unusual' | 'movement' | 'risk' }>;
  lowColumns: LowPeriod[];
  togglePin: (symbol: string) => void;
  displayed: ProcessedCoin[];
  unusualVisible: ProcessedCoin[];
  searchMiss: SelectionExplanation | null;
  clearViewFilters: () => void;
  setSelected: (symbol: string | null) => void;
  freezeRows: boolean;
  setFreezeRows: (value: boolean) => void;
  rowsHeld: boolean;
  matchCount: number;
  retainedCount: number;
  starsOutside: number;
  unusualSort: { sortBy: string; sortOrder: 'asc' | 'desc' };
  onUnusualSort: (field: string) => void;
  sort: { sortBy: string; sortOrder: 'asc' | 'desc' };
  onSort: (field: string, requestedOrder?: 'asc' | 'desc') => void;
  view: 'table' | 'cards';
  showMetrics: boolean;
  columns: ColumnSettings;
  rangePeriod: RangePeriod;
  customRange: CustomRange;
  rangeSelection: RangeSelection;
  setRangeSelection: Dispatch<SetStateAction<RangeSelection>>;
  riseBaseMinVolume: number;
  setRiseBaseMinVolume: Dispatch<SetStateAction<number>>;
  setPointerInside: Dispatch<SetStateAction<boolean>>;
  setKeyboardInside: Dispatch<SetStateAction<boolean>>;
  setTouchUntil: Dispatch<SetStateAction<number>>;
};

export function ScannerWorkspace({
  activeModule, market, hasLoadedScanner, notice, toolbar, rowAlerts, lowColumns, togglePin,
  displayed, unusualVisible, searchMiss, clearViewFilters, setSelected, freezeRows, setFreezeRows,
  rowsHeld, matchCount, retainedCount, starsOutside, unusualSort, onUnusualSort, sort, onSort,
  view, showMetrics, columns, rangePeriod, customRange, rangeSelection, setRangeSelection,
  riseBaseMinVolume, setRiseBaseMinVolume, setPointerInside, setKeyboardInside, setTouchUntil,
}: ScannerWorkspaceProps) {
  const rateLimit = market.rateLimit;
  const pauseLabel = `Binance solicita una pausa · reintento en ${formatCountdown(rateLimit.remainingMs ?? 0)}`;
  const initialLoading = market.loading && !hasLoadedScanner;
  const showPartial = !initialLoading && market.progress.failed > 0;
  const showStale = !rateLimit.blocked && !!market.error;
  const showLiveStatus = !initialLoading && !showPartial && !showStale && !rateLimit.blocked;
  const liveStatus = market.loading ? 'Actualizando datos del escáner.' : `${matchCount} coincidencias.`;
  const staleTitle = market.lastUpdate ? `Última lectura válida hace ${Math.max(1, Math.round((market.now - market.lastUpdate) / 60000))} min` : 'Última lectura válida no disponible';
  const primaryMetric: DropMetric | undefined = activeModule === 'dips' ? (toolbar.filter.selectedMetrics?.[0] ?? toolbar.filter.dropMetric) : activeModule === 'pumps' ? toolbar.pump.metrics[0] : activeModule === 'opportunities' ? toolbar.opportunity.metrics[0] : activeModule === 'pace' ? '5mChange' : undefined;
  const visibleMetrics = columns.periods[activeModule];
  const bottom = toolbar.bottom;
  return <div id={`module-panel-${activeModule}`} role="tabpanel" aria-labelledby={`module-tab-${activeModule}`}>
    {rateLimit.blocked && <AsyncState variant="limited" title={pauseLabel} detail="La pausa rige solo esta pestaña; el worker de reportes mantiene su propio presupuesto independiente." actionLabel="Reintentar" onAction={() => {}} actionDisabled />}
    {showStale && <AsyncState variant="stale" title={staleTitle} detail={`${market.error}. Los datos vencidos no generan alertas.`} actionLabel="Reintentar" onAction={market.refresh} actionDisabled={market.loading} />}
    <ScannerToolbar {...toolbar} customRange={<CustomRangeControl value={rangeSelection} onChange={setRangeSelection} status={customRange.status} failed={customRange.counts.failed} onRetry={customRange.retryFailed} />} />
    {showPartial && <AsyncState variant="partial" compact progress={{ done: market.progress.done, total: market.progress.total }} errors={market.progress.failed} actionLabel={market.loading ? undefined : 'Reintentar'} onAction={market.loading ? undefined : market.refresh} />}
    {showLiveStatus && <span className="sr-only" role="status" aria-live="polite">{liveStatus}</span>}
    {notice && market.now - notice.at < 20_000 && <div role="status" data-testid="alert-notice" className={`p-3 rounded-xl border text-sm ${notice.movement ? 'border-sky-500/40 bg-sky-500/10 text-sky-200' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'}`}>{notice.message} <span className="text-xs">Detectada a las {new Date(notice.at).toLocaleTimeString('es-CL')}.</span></div>}
    {activeModule === 'pumps' && <RiseBasesPanel coins={market.coins} search={toolbar.filter.searchQuery} minVolume={riseBaseMinVolume} onMinVolumeChange={setRiseBaseMinVolume} loading={market.loading || market.progress.done < market.progress.total} onSelect={coin => setSelected(coin.symbol)} />}
    <div id="resultados" tabIndex={-1} aria-busy={market.loading || undefined} className="min-w-0 space-y-4" onPointerEnter={e => { if (e.pointerType === 'mouse') setPointerInside(true); }} onPointerLeave={() => setPointerInside(false)} onPointerCancel={e => { setPointerInside(false); if (e.pointerType !== 'mouse') setTouchUntil(0); }} onPointerDown={e => { if (e.pointerType !== 'mouse') setTouchUntil(Date.now() + 2000); }} onPointerUp={e => { if (e.pointerType !== 'mouse') setTouchUntil(Date.now() + 1500); }} onFocusCapture={e => { if (e.target.matches(':focus-visible')) setKeyboardInside(true); }} onBlurCapture={e => { if (!e.currentTarget.contains(e.relatedTarget)) setKeyboardInside(false); }}>
      {initialLoading ? <AsyncState variant="initial" title="Verificando pares Spot." detail={market.progress.total > 0 ? `${market.progress.done} de ${market.progress.total} analizados.` : 'Conectando con Binance Spot...'} progress={market.progress.total > 0 ? { done: market.progress.done, total: market.progress.total } : undefined} /> : <section aria-label="Tabla principal"><ScannerTable rangePeriod={rangePeriod} rowAlerts={rowAlerts} lowColumns={lowColumns} onTogglePin={togglePin} showMetrics={showMetrics} coins={displayed} module={activeModule} metrics={visibleMetrics} primaryMetric={primaryMetric} timeframes={bottom.timeframes} shownBottomTimeframes={columns.bottoms} maxDistance={bottom.distance} now={market.now} onSelect={c => setSelected(c.symbol)} sortBy={sort.sortBy} sortOrder={sort.sortOrder} onSort={onSort} cards={view === 'cards'} onClearViewFilters={clearViewFilters} freezeRows={freezeRows} setFreezeRows={setFreezeRows} emptyExplanation={searchMiss} /></section>}
      {!initialLoading && unusualVisible.length > 0 && <section aria-label="Inusuales fuera del filtro" className="mt-6 space-y-3"><h2 className="text-lg font-semibold text-violet-300">Inusuales fuera del filtro · {unusualVisible.length}</h2><p className="text-xs text-slate-400">Subidas y caídas inusuales que no cumplen el filtro principal. Esta tabla tiene su propio orden. Si una moneda cumple el filtro o la marcas con estrella, aparece en la tabla principal. Las filas sin estrella salen tras 2 min sin cumplir el filtro ni ser inusuales; las marcadas siguen vigiladas en este módulo.</p><ScannerTable unusualTable onClearViewFilters={clearViewFilters} rangePeriod={rangePeriod} rowAlerts={rowAlerts} lowColumns={lowColumns} onTogglePin={togglePin} showMetrics={showMetrics} coins={unusualVisible} module={activeModule} metrics={visibleMetrics} primaryMetric={primaryMetric} timeframes={bottom.timeframes} shownBottomTimeframes={columns.bottoms} maxDistance={bottom.distance} now={market.now} onSelect={c => setSelected(c.symbol)} sortBy={unusualSort.sortBy} sortOrder={unusualSort.sortOrder} onSort={onUnusualSort} cards={view === 'cards'} freezeRows={freezeRows} setFreezeRows={setFreezeRows} /></section>}
    </div>
  </div>;
}
