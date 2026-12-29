import type { ProcessedCoin, ScannerModule } from '../types';
import type { EntryPlan } from './entry';
import type { DropKind } from './dropContext';
import type { MomentumFilter } from './momentum';
import type { DirectionFilter, PaceFilter, StateFilter } from './tableOrder';
import { matchesTableFilters } from './tableOrder';
import { matchesMomentum } from './momentum';

export type WatchRow = ProcessedCoin & { isPinned: boolean; isOutsideFilter?: boolean; isUnusualWatch?: boolean };

export function buildUnusualUniverse(coins: ProcessedCoin[], activePins: string[], searchQuery: string, minVolume: number): ProcessedCoin[] {
  const q = searchQuery.toUpperCase().replace(/[-_/\s]/g, ''), pinned = new Set(activePins);
  const unique = new Map(coins.map(c => [c.symbol, c]));
  return [...unique.values()].filter(c => pinned.has(c.symbol) || (c.quoteVolume24h >= minVolume && (!q || c.symbol.includes(q))));
}

export function buildWatchRows(
  matches: ProcessedCoin[], visualMarket: ProcessedCoin[], activePins: string[], activeModule: ScannerModule, searchQuery: string, minVolume: number,
  rememberDrop: (coin: ProcessedCoin) => ProcessedCoin['lastUnusualDrop'],
): WatchRow[] {
  const matched = new Set(matches.map(c => c.symbol)), pinned = new Set(activePins);
  const q = searchQuery.toUpperCase().replace(/[-_/\s]/g, '');
  return [
    ...matches.map(c => ({ ...c, isPinned: pinned.has(c.symbol), lastUnusualDrop: rememberDrop(c) })),
    ...visualMarket.filter(c => !matched.has(c.symbol) && (pinned.has(c.symbol) || (activeModule !== 'opportunities' && c.unusual?.events.length && c.quoteVolume24h >= minVolume && (!q || c.symbol.includes(q))))).map(c => ({ ...c, isPinned: pinned.has(c.symbol), isOutsideFilter: true, isUnusualWatch: !!c.unusual?.events.length, lastUnusualDrop: rememberDrop(c) })),
  ];
}

export function filterViewRows(
  watchRows: WatchRow[], watchPlans: Map<string, EntryPlan>,
  filters: { onlyEarly: boolean; onlyRedContext: boolean; onlyConfirmed: boolean; onlyPinned: boolean; onlyUnusual: boolean; dropFilter: DropKind | 'all'; momentumFilter: MomentumFilter; paceFilter: PaceFilter; directionFilter: DirectionFilter; stateFilter: StateFilter },
  now: number,
): WatchRow[] {
  return watchRows.filter(c => c.isPinned || (
    (!filters.onlyEarly || (c.recovery?.score ?? 0) >= 70)
    && (!filters.onlyRedContext || !!c.recovery?.contextRed)
    && (filters.dropFilter === 'all' || c.unusual?.events.some(w => w.direction === 'down' && w.context?.kind === filters.dropFilter))
    && (!filters.onlyConfirmed || !!watchPlans.get(c.symbol)?.confirmed)
    && (!filters.onlyPinned || c.isPinned)
    && (!filters.onlyUnusual || !!c.unusual?.events.length)
    && matchesMomentum(c.momentum, filters.momentumFilter)
    && matchesTableFilters(c, watchPlans.get(c.symbol)!, filters.paceFilter, filters.directionFilter, filters.stateFilter, now)
  ));
}

export function unusualOnlyRows(watchRows: WatchRow[]): WatchRow[] {
  return watchRows.filter(c => c.isUnusualWatch && !c.isPinned);
}

export function splitPrimaryRows(viewMatches: WatchRow[], unusualOnlySymbols: Set<string>): WatchRow[] {
  return viewMatches.filter(c => !unusualOnlySymbols.has(c.symbol));
}

export function buildRetentionMarket(visualMarket: ProcessedCoin[], activePins: string[], unusualOnlySymbols: Set<string>): ProcessedCoin[] {
  const pinned = new Set(activePins);
  return visualMarket.filter(c => !unusualOnlySymbols.has(c.symbol)).map(c => ({ ...c, isPinned: pinned.has(c.symbol) }));
}

export function mergeUnusualVisible(displayed: ProcessedCoin[], unusualDisplayed: ProcessedCoin[]): ProcessedCoin[] {
  const symbols = new Set(displayed.map(c => c.symbol));
  return unusualDisplayed.filter(c => !symbols.has(c.symbol));
}

export function buildRangePrices(arrivalRows: ProcessedCoin[], unusualArrivalRows: ProcessedCoin[]): Map<string, number | undefined> {
  return new Map([...arrivalRows, ...unusualArrivalRows].map(c => [c.symbol, c.lastPrice]));
}
