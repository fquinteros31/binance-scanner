import { tradeJournal } from './tradeJournal';
import { paceScore, momentumScore, unusualScore, decisionScore } from './ranking';
import type { ProcessedCoin, BottomTimeframe } from '../types';
import type { EntryPlan, DecisionState } from './entry';
import { displaySignalFor } from './displayMemory';
import { targetDistance, targetGroup, type PriceTargets } from './priceTargets';
import { FRESHNESS_MS } from './freshness';

export type PaceFilter = 'all' | 'slow' | 'moderate' | 'fast' | 'veryFast' | 'missing';
export type DirectionFilter = 'all' | 'up' | 'down' | 'sideways';
export type StateFilter = 'all' | DecisionState;
export function paceCategory(c: ProcessedCoin, now: number): Exclude<PaceFilter, 'all'> {
  const p = c.pace;
  if (!Number.isFinite(p?.range) || !Number.isFinite(p?.net) || !p?.updatedAt || (now - p.updatedAt > (p.closedMinute ? FRESHNESS_MS.closedMinutePace : FRESHNESS_MS.observedMovement) && !c.displayMemory?.pending.includes('Ritmo y neto'))) return 'missing';
  return p.range! + 1e-10 < 0.1 ? 'slow' : p.range! + 1e-10 < 0.5 ? 'moderate' : p.range! + 1e-10 < 1.5 ? 'fast' : 'veryFast';
}
export function matchesTableFilters(c: ProcessedCoin, plan: EntryPlan, pace: PaceFilter, direction: DirectionFilter, state: StateFilter, now: number) {
  const category = paceCategory(c, now);
  return (pace === 'all' || category === pace) && (direction === 'all' || (category !== 'missing' && c.pace?.direction === direction)) && (state === 'all' || plan.state === state);
}
export function sortTableRows(rows: ProcessedCoin[], field: string, order: 'asc' | 'desc', _legacyPinOrder: 'first' | 'last' | 'mixed', plans: Map<string, EntryPlan>, timeframes: BottomTimeframe[], now: number, targets: PriceTargets = {}) {
  const value = (c: ProcessedCoin): unknown => {
    if (field.startsWith('low:')) return c.windowLows?.[field.slice(4) as import('./rollingLows').LowPeriod]?.distance;
    if (field === 'signalAge') { const ep=tradeJournal.episodes.get(`${c.analysisModule}:${c.symbol}`);return ep?.score ?? 0; }
    if (field === 'execution') return now-(c.bookUpdatedAt??0)>30000?undefined:(c.bookSpread??0)>.3?2:c.quoteVolume24h<500000?1:0;
    if (field === 'earlySetup') return Number(!!c.earlySetup?.early);
    if (field === 'recovery') return c.recovery?.score;
    if (field === 'lastDrop') return c.lastUnusualDrop?.at;
    if (field === 'customRange') return c.customRange?.distance;
    if (field === 'isPinned') return Number(!!c.isPinned);
    if (field === 'manualTarget') return targetDistance(targets[c.symbol]?.price, c.lastPrice) ?? 0;
    if (field === 'recentRebound') return c.recentLow?.rebound;
    if (field === 'momentum') return momentumScore(c.momentum);
    if (field === 'tableEnteredAt') return c.arrivalNumber ?? c.tableEnteredAt;
    if (field === 'pace' || field === 'paceNet') return paceCategory(c, now) === 'missing' ? undefined : field === 'pace' ? paceScore(c.pace?.range) : c.pace?.net;
    if (field === 'unusual') return unusualScore(c.unusual?.maxRatio);
    if (field === 'entryDistance') return plans.get(c.symbol)?.levels[0]?.distance;
    if (field === 'decision') { return decisionScore(plans.get(c.symbol)?.state); }
    if (field === 'nearestBottomDistance') return Math.min(...timeframes.map(tf => c.history?.windows[tf]).filter(w => w?.complete && Number.isFinite(w.distance)).map(w => w!.distance));
    if (['score', 'reboundProbability', 'pumpContinuationProb'].includes(field)) return displaySignalFor(c, now).score;
    return c[field as keyof ProcessedCoin];
  };
  const valid = (v: unknown) => typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string';
  const tie = (a: ProcessedCoin, b: ProcessedCoin) => (a.tableEnteredAt ?? 0) - (b.tableEnteredAt ?? 0) || a.symbol.localeCompare(b.symbol);
  return [...rows].sort((a, b) => {
    if (field === 'manualTarget') { const group = targetGroup(a.symbol, b.symbol, targets, order); if (group) return group; }
    const x = value(a), y = value(b), xv = valid(x), yv = valid(y);
    // Missing values are last globally, including starred coins, in both directions.
    if (!xv || !yv) return xv ? -1 : yv ? 1 : tie(a, b);
    // A star controls visibility only. It affects ordering solely when its
    // own column is selected, regardless of any legacy saved preference.
    const diff = typeof x === 'string' ? x.localeCompare(String(y)) : Number(x) - Number(y);
    return diff * (order === 'asc' ? 1 : -1) || tie(a, b);
  });
}

export type Layout = { key: string; symbols: string[]; nextAt: number };
export function advanceLayout(previous: Layout, sorted: ProcessedCoin[], key: string, now: number, held: boolean): Layout {
  if (previous.key !== key || (!held && now >= previous.nextAt)) return { key, symbols: sorted.map(c => c.symbol), nextAt: now + 10_000 };
  if (held) return previous;
  const present = new Set(sorted.map(c => c.symbol)), old = new Set(previous.symbols);
  const symbols = [...previous.symbols.filter(s => present.has(s)), ...sorted.filter(c => !old.has(c.symbol)).map(c => c.symbol)];
  return symbols.length === previous.symbols.length && symbols.every((s, i) => s === previous.symbols[i]) ? previous : { ...previous, symbols };
}
