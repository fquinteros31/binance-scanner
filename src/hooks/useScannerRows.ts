import { useMemo, useState } from 'react';
import type { DropKind } from '../utils/dropContext';
import type { MomentumFilter } from '../utils/momentum';
import type { DirectionFilter, PaceFilter, StateFilter } from '../utils/tableOrder';
import type { ProcessedCoin, ScannerModule } from '../types';
import { displayPlanFor } from '../utils/displayMemory';
import { rememberLastDrop } from '../utils/lastUnusualDrop';
import { retentionMarketForUnusual } from '../utils/unusualTable';
import { sortTableRows } from '../utils/tableOrder';
import { useRetainedRows } from './useRetainedRows';
import { useArrivalNumbers } from './useDisplayMemory';
import { useTableLayout } from './useTableLayout';
import { useCustomRange, type RangeSelection } from '../utils/customRange';
import {
  buildRangePrices, buildRetentionMarket, buildUnusualUniverse, buildWatchRows, filterViewRows,
  mergeUnusualVisible, splitPrimaryRows, unusualOnlyRows, type WatchRow,
} from '../utils/scannerRows';

export type ScannerViewFilters = {
  onlyEarly: boolean; onlyRedContext: boolean; onlyConfirmed: boolean; onlyPinned: boolean; onlyUnusual: boolean;
  dropFilter: DropKind | 'all'; momentumFilter: MomentumFilter; paceFilter: PaceFilter; directionFilter: DirectionFilter; stateFilter: StateFilter;
};

export function useScannerRows({
  activeModule, coins, now, visualMarket, matches, activePins, filter, bottomTimeframes, configKey,
  filters, sort, orderRevision, freezeRows, pointerInside, keyboardInside, touchUntil,
  rangeSelection, rangeEnabled,
}: {
  activeModule: ScannerModule;
  coins: ProcessedCoin[];
  now: number;
  visualMarket: ProcessedCoin[];
  matches: ProcessedCoin[];
  activePins: string[];
  filter: { searchQuery: string; minVolumeUSDT: number };
  bottomTimeframes: import('../types').BottomTimeframe[];
  configKey: string;
  filters: ScannerViewFilters;
  sort: { sortBy: string; sortOrder: 'asc' | 'desc' };
  orderRevision: number;
  freezeRows: boolean;
  pointerInside: boolean;
  keyboardInside: boolean;
  touchUntil: number;
  rangeSelection: RangeSelection;
  rangeEnabled: boolean;
}) {
  const unusualUniverse = useMemo(() => buildUnusualUniverse(coins, activePins, filter.searchQuery, filter.minVolumeUSDT), [coins, activePins, filter.searchQuery, filter.minVolumeUSDT]);
  const watchRows = useMemo<WatchRow[]>(() => buildWatchRows(matches, visualMarket, activePins, activeModule, filter.searchQuery, filter.minVolumeUSDT, c => rememberLastDrop(activeModule, c.symbol, c.unusual, now)), [matches, visualMarket, activePins, filter.searchQuery, filter.minVolumeUSDT, activeModule, now]);
  const watchPlans = useMemo(() => new Map(watchRows.map(c => [c.symbol, displayPlanFor(c, activeModule, bottomTimeframes, now)])), [watchRows, activeModule, bottomTimeframes, now]);
  const confirmedCount = watchRows.filter(c => watchPlans.get(c.symbol)?.confirmed).length;
  const unusualCount = watchRows.filter(c => c.unusual?.events.length).length;
  const { onlyEarly, onlyRedContext, onlyConfirmed, onlyPinned, onlyUnusual, dropFilter, momentumFilter, paceFilter, directionFilter, stateFilter } = filters;
  const viewMatches = useMemo(() => filterViewRows(watchRows, watchPlans, { onlyEarly, onlyRedContext, onlyConfirmed, onlyPinned, onlyUnusual, dropFilter, momentumFilter, paceFilter, directionFilter, stateFilter }, now), [watchRows, watchPlans, now, onlyEarly, onlyRedContext, onlyConfirmed, onlyPinned, onlyUnusual, dropFilter, momentumFilter, paceFilter, directionFilter, stateFilter]);
  const viewKey = JSON.stringify([configKey, onlyEarly, onlyRedContext, onlyConfirmed, onlyPinned, onlyUnusual, dropFilter, momentumFilter, paceFilter, directionFilter, stateFilter]);
  const unusualOnly = useMemo(() => unusualOnlyRows(watchRows), [watchRows]);
  const unusualOnlySymbols = useMemo(() => new Set(unusualOnly.map(c => c.symbol)), [unusualOnly]);
  const primaryMatches = useMemo(() => splitPrimaryRows(viewMatches, unusualOnlySymbols), [viewMatches, unusualOnlySymbols]);
  const [unusualSort, setUnusualSort] = useState({ sortBy: 'unusual', sortOrder: 'desc' as 'asc' | 'desc' });
  const onUnusualSort = (field: string) => setUnusualSort(old => ({ sortBy: field, sortOrder: old.sortBy === field && old.sortOrder === 'desc' ? 'asc' : 'desc' }));
  const unusualRetentionMarket = useMemo(() => retentionMarketForUnusual(visualMarket, matches, activePins), [visualMarket, matches, activePins]);
  const unusualRetained = useRetainedRows(unusualOnly, unusualRetentionMarket, now, `${activeModule}:unusual:${filter.searchQuery}:${filter.minVolumeUSDT}`);
  const unusualArrivalRows = useArrivalNumbers(unusualRetained, activeModule);
  const retentionMarket = useMemo(() => buildRetentionMarket(visualMarket, activePins, unusualOnlySymbols), [visualMarket, activePins, unusualOnlySymbols]);
  const retainedByMarket = useRetainedRows(primaryMatches, retentionMarket, now, viewKey);
  const retained = activeModule === 'pace' ? primaryMatches : retainedByMarket;
  const arrivalRows = useArrivalNumbers(retained, activeModule);
  const rangePrices = useMemo(() => buildRangePrices(arrivalRows, unusualArrivalRows), [arrivalRows, unusualArrivalRows]);
  const customRange = useCustomRange(rangeEnabled, [...arrivalRows, ...unusualArrivalRows].map(c => c.symbol), rangePrices, rangeSelection);
  const retainedRows = useMemo(() => arrivalRows.map(c => ({ ...c, customRange: customRange.readings[c.symbol] })), [arrivalRows, customRange.readings]);
  const plans = useMemo(() => new Map(retainedRows.map(c => [c.symbol, displayPlanFor(c, activeModule, bottomTimeframes, now)])), [retainedRows, activeModule, bottomTimeframes, now]);
  const sorted = useMemo(() => sortTableRows(retainedRows, sort.sortBy, sort.sortOrder, 'mixed', plans, bottomTimeframes, now), [retainedRows, sort.sortBy, sort.sortOrder, plans, bottomTimeframes, now]);
  const rowsHeld = freezeRows || pointerInside || keyboardInside || now < touchUntil;
  const layoutKey = JSON.stringify([viewKey, sort.sortBy, sort.sortOrder, activePins, orderRevision]);
  const displayed = useTableLayout(sorted, retentionMarket, layoutKey, now, rowsHeld, sort.sortBy !== 'tableEnteredAt');
  const unusualTableRows = useMemo(() => unusualArrivalRows.map(c => ({ ...c, customRange: customRange.readings[c.symbol] })), [unusualArrivalRows, customRange.readings]);
  const unusualPlans = useMemo(() => new Map(unusualTableRows.map(c => [c.symbol, displayPlanFor(c, activeModule, bottomTimeframes, now)])), [unusualTableRows, activeModule, bottomTimeframes, now]);
  const unusualSorted = useMemo(() => sortTableRows(unusualTableRows, unusualSort.sortBy, unusualSort.sortOrder, 'mixed', unusualPlans, bottomTimeframes, now), [unusualTableRows, unusualSort, unusualPlans, bottomTimeframes, now]);
  const unusualDisplayed = useTableLayout(unusualSorted, unusualRetentionMarket, `${activeModule}:unusual:${unusualSort.sortBy}:${unusualSort.sortOrder}:${filter.searchQuery}:${filter.minVolumeUSDT}`, now, rowsHeld, unusualSort.sortBy !== 'tableEnteredAt');
  const unusualVisible = useMemo(() => mergeUnusualVisible(displayed, unusualDisplayed), [unusualDisplayed, displayed]);
  const retainedCount = retainedRows.filter(c => c.isRetainedInTable).length;
  const uniqueMatchCount = useMemo(() => new Set(matches.map(c => c.symbol)).size, [matches]);
  const starsOutside = useMemo(() => watchRows.filter(c => c.isPinned && c.isOutsideFilter).length, [watchRows]);
  return {
    unusualUniverse, watchRows, viewMatches, confirmedCount, unusualCount, unusualOnly, unusualOnlySymbols, primaryMatches,
    unusualSort, onUnusualSort, unusualRetained, unusualArrivalRows, retentionMarket, retained, arrivalRows, customRange,
    retainedRows, plans, sorted, rowsHeld, displayed, unusualTableRows, unusualPlans, unusualSorted, unusualDisplayed,
    unusualVisible, retainedCount, uniqueMatchCount, starsOutside,
  };
}
