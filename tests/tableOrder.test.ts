import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProcessedCoin } from '../src/types';
import type { EntryPlan } from '../src/utils/entry';
import { advanceLayout, matchesTableFilters, sortTableRows } from '../src/utils/tableOrder';
import { retainRows } from '../src/utils/retention';
import { opportunityReasons, opportunityDefaults } from '../src/utils/opportunities';
import { rememberDisplay, displayPlanFor, displaySignalFor } from '../src/utils/displayMemory';
import { entryPlan } from '../src/utils/entry';
import { signalForCoin } from '../src/utils/scanner';
import { appendMomentum, measureMomentum, matchesMomentum } from '../src/utils/momentum';
import { sharedPins } from '../src/utils/pins';
import type { PriceSample } from '../src/utils/pace';
import { recentLow, appendLow } from '../src/utils/recentLow';
import type { Candle } from '../src/utils/analysis';
import { dropContext } from '../src/utils/dropContext';
import { columnSettings } from '../src/utils/columnSettings';

const now = 1_800_000_000_000;
const coin = (symbol: string, range?: number, net = 0, isPinned = false): ProcessedCoin => ({ symbol, tableEnteredAt: now, isPinned, pace: { range, net, direction: Math.abs(net) < 0.02 ? 'sideways' : net > 0 ? 'up' : 'down', updatedAt: now, label: '', reason: '' } } as ProcessedCoin);
const names = (rows: ProcessedCoin[]) => rows.map(c => c.symbol);

test('stars affect only the star column, not pace or arrival order, even with a legacy priority', () => {
  const first = { ...coin('FIRST', 2), arrivalNumber: 1 }, starred = { ...coin('STAR', .5, 0, true), arrivalNumber: 2 }, third = { ...coin('THIRD', 1), arrivalNumber: 3 };
  const rows = [first,starred,third];
  for (const legacy of ['first','last','mixed'] as const) {
    const sort = (field:string, order:'asc'|'desc') => names(sortTableRows(rows,field,order,legacy,new Map(),[],now));
    assert.deepEqual(sort('pace','desc'),['FIRST','THIRD','STAR']);
    assert.deepEqual(sort('tableEnteredAt','asc'),['FIRST','STAR','THIRD']);
    assert.deepEqual(sort('isPinned','desc'),['STAR','FIRST','THIRD']);
    assert.deepEqual(sort('isPinned','asc'),['FIRST','THIRD','STAR']);
  }
});

test('drop context uses only the preceding hour and distinguishes reversals, lateral breaks and acceleration', () => {
  const before = (fn: (i: number) => number): Array<[number, number]> => Array.from({ length: 13 }, (_, i) => [now - 900_000 - (12 - i) * 300_000, fn(i)]);
  const rise = before(i => 100 + i), range = before(() => 100), fall = before(i => 100 - i * 0.2);
  assert.equal(dropContext(rise, 15, -5, now)?.kind, 'afterRise');
  assert.equal(dropContext(range, 15, -10, now)?.kind, 'fromRange');
  assert.equal(dropContext(fall, 15, -5, now)?.kind, 'acceleratingDown');
  assert.equal(dropContext(fall, 15, -0.2, now)?.kind, 'downtrend');
  assert.equal(dropContext([...range, [now, 50]], 15, -50, now)?.kind, 'fromRange');
  assert.equal(dropContext(range.filter((_, i) => i !== 5), 15, -5, now)?.kind, 'unknown');
  assert.equal(dropContext(undefined, 15, -5, now)?.kind, 'unknown');
  assert.equal(dropContext(rise, 15, 5, now), undefined);
});

test('column preferences allow empty selections and preserve independent periods for each module', () => {
  const defaults = { periods: { dips: ['24hChange' as const], pumps: ['15mChange' as const], bottoms: [], opportunities: [] }, bottoms: ['3m' as const] };
  const selected = columnSettings({ periods: { dips: ['4dChange', '14dChange', 'bad'], pumps: [] }, bottoms: [] }, defaults);
  assert.deepEqual(selected.periods.dips, ['4dChange', '14dChange']);
  assert.deepEqual(selected.periods.pumps, []);
  assert.deepEqual(selected.bottoms, []);
  assert.deepEqual(defaults.periods.dips, ['24hChange']);
});

test('recent rebound separates the dip from its recovery, expires old lows, and preserves display on gaps', () => {
  const aligned = Math.floor(now / 300_000) * 300_000;
  const bars = Array.from({ length: 5 }, (_, i) => ({ time: aligned - (4 - i) * 300_000, closeTime: aligned - (3 - i) * 300_000 - 1, low: 99 } as Candle));
  // If the same low is touched repeatedly, report the latest candle's interval.
  assert.equal(recentLow(bars, [], 100, now, now, now)?.earliest, aligned);
  let quotes = appendLow([], now - 10_000, 90, now);
  quotes = appendLow(quotes, now, 94.5, now);
  const reading = recentLow(bars, quotes, 94.5, now, now, now)!;
  assert.ok(Math.abs(reading.rebound - 5) < 1e-9);
  assert.equal(reading.low, 90);
  assert.equal(reading.earliest, now - 10_000);
  assert.equal(reading.latest, reading.earliest);
  assert.equal(recentLow(bars.filter((_, i) => i !== 2), [], 100, now, now, now), undefined);
  assert.equal(recentLow(bars, quotes, 94.5, now, now, now + 31_000), undefined);
  assert.equal(appendLow(quotes, now + 910_000, 100, now + 910_000)[0][1], 100);
  const previous = { ...coin('AAA'), recentLow: reading };
  const kept = rememberDisplay(previous, coin('AAA'), 'dips', [], now);
  assert.equal(kept.recentLow, reading);
  assert.ok(kept.displayMemory?.pending.includes('Rebote reciente'));
});

test('shared stars merge legacy module lists, validate and deduplicate', () => {
  assert.deepEqual(sharedPins({ dips: ['AAAUSDT'], pumps: ['BBBUSDT', 'AAAUSDT', null, 'bad'], bottoms: ['CCCUSDT'] }), ['AAAUSDT', 'BBBUSDT', 'CCCUSDT']);
  assert.deepEqual(sharedPins(['AAAUSDT', 'AAAUSDT']), ['AAAUSDT']);
  assert.deepEqual(sharedPins(null), []);
});
test('momentum finds a steady early rise but rejects a single jump, chop, reversal and missing observations', () => {
  const series = (f: (i: number) => number): PriceSample[] => Array.from({ length: 19 }, (_, i) => [now - 180_000 + i * 10_000, f(i)]);
  const early = measureMomentum(series(i => 100 + i * 0.05), now);
  assert.equal(early.stage, 'early');
  assert.equal(measureMomentum(series(i => 100 + i * 0.1), now).stage, 'sustained');
  assert.equal(measureMomentum(series(i => 100 + i * 0.2), now).stage, 'extended');
  assert.equal(measureMomentum(series(i => i === 18 ? 102 : 100), now).stage, 'none');
  assert.equal(measureMomentum(series(i => 100 + i * 0.05 + (i % 2) * 0.5), now).stage, 'none');
  assert.equal(measureMomentum(series(i => i < 15 ? 100 + i * 0.1 : 100.5), now).stage, 'none');
  assert.equal(measureMomentum(series(i => 100 - i * 0.1), now).stage, 'none');
  assert.equal(measureMomentum(series(i => 100 + i * 0.05).slice(1), now).stage, 'measuring');
  assert.equal(measureMomentum(series(i => 100 + i * 0.05).filter((_, i) => i < 5 || i > 8), now).stage, 'measuring');
  assert.equal(measureMomentum(series(i => 100 + i * 0.05), now + 16_000).stage, 'measuring');
  assert.equal(matchesMomentum(early, 'active'), true);
  assert.equal(matchesMomentum({ ...early, stage: 'extended' }, 'active'), false);
  const first = appendMomentum([], now - 1000, 100, now);
  assert.equal(appendMomentum(first, now - 999, 101, now).length, 1);
  assert.deepEqual(appendMomentum(first, now - 2000, 90, now), first);
  const c = { ...coin('AAA'), momentum: early };
  const kept = rememberDisplay(c, { ...c, momentum: { stage: 'measuring', reason: 'gap' } }, 'dips', [], now);
  assert.equal(kept.momentum?.stage, 'early');
  assert.ok(kept.displayMemory?.pending.includes('Impulso'));
  assert.equal(rememberDisplay(kept, { ...c, momentum: { ...early, stage: 'none' } }, 'dips', [], now).momentum?.stage, 'none');
});

test('display keeps the last valid readings through gaps but raw data cannot confirm; fresh changes replace them', () => {
  const raw = { ...coin('AAA', 1, 0.7), lastPrice: 100, priceUpdatedAt: now, analysisUpdatedAt: now, priceChange15m: 2,
    technical: { status: 'recovering' as const, updatedAt: now, score: 75, risk: 20, support: 95, resistance: 99, atr: 1, lastClose: 100, ema20: 98, relativeVolume: 1.5, buyerRatio: 60, reasons: [] } };
  const first = rememberDisplay(undefined, raw, 'dips', [], now);
  assert.equal(displayPlanFor(first, 'dips', [], now).state, 'confirmed');
  const missing = { ...raw, technical: undefined, analysisError: 'Temporary failure', priceChange15m: undefined, pace: undefined };
  const later = now + 200_000;
  const kept = rememberDisplay(first, missing, 'dips', [], later);
  assert.equal(kept.priceChange15m, 2);
  assert.equal(kept.pace?.range, 1);
  assert.equal(kept.pace?.net, 0.7);
  assert.equal(displaySignalFor(kept, later).score, 75);
  assert.equal(displayPlanFor(kept, 'dips', [], later).state, 'confirmed');
  assert.equal(entryPlan(missing, 'dips', [], later).state, 'unavailable');
  assert.equal(signalForCoin(missing, later).status, 'insufficient');
  assert.equal(kept.priceUpdatedAt, now);
  assert.ok(kept.displayMemory!.pending.includes('Ritmo y neto'));
  assert.deepEqual(names(sortTableRows([coin('MISSING'), kept], 'pace', 'desc', 'mixed', new Map(), [], later)), ['AAA', 'MISSING']);
  const fresh = { ...raw, priceUpdatedAt: later, analysisUpdatedAt: later, lastPrice: 94, priceChange15m: 0, pace: { ...raw.pace!, updatedAt: later, range: 0, net: 0 } };
  const replaced = rememberDisplay(kept, fresh, 'dips', [], later);
  assert.equal(replaced.priceChange15m, 0);
  assert.equal(replaced.pace?.range, 0);
  assert.equal(displayPlanFor(replaced, 'dips', [], later).state, 'invalidated');
  assert.equal(replaced.displayMemory!.pending.length, 0);
});
test('missing rhythm is always last, even starred, in either order; zero is valid', () => {
  const rows = [coin('NONE', undefined, 0, true), coin('FAST', 2, -1), coin('ZERO', 0), coin('STALE', 5, 1, true)];
  rows[3].pace!.updatedAt = now - 16_000;
  for (const pins of ['first', 'last', 'mixed'] as const) {
    assert.deepEqual(names(sortTableRows(rows, 'pace', 'desc', pins, new Map(), [], now)), ['FAST', 'ZERO', 'NONE', 'STALE']);
    assert.deepEqual(names(sortTableRows(rows, 'pace', 'asc', pins, new Map(), [], now)), ['ZERO', 'FAST', 'NONE', 'STALE']);
  }
});
test('range, signed direction and all decision categories sort on values rather than labels', () => {
  const rows = [coin('FALL', 2, -2), coin('RISE', 1, 1), coin('FLAT', 0.5)];
  assert.deepEqual(names(sortTableRows(rows, 'paceNet', 'desc', 'mixed', new Map(), [], now)), ['RISE', 'FLAT', 'FALL']);
  const states = ['confirmed', 'waiting', 'extended', 'invalidated', 'unavailable'] as const;
  const decisions = states.map(s => coin(s));
  const plans = new Map(states.map(s => [s, { state: s } as EntryPlan]));
  assert.deepEqual(names(sortTableRows(decisions, 'decision', 'desc', 'mixed', plans, [], now)), [...states]);
  assert.deepEqual(names(sortTableRows(decisions, 'decision', 'asc', 'mixed', plans, [], now)), ['invalidated', 'extended', 'waiting', 'confirmed', 'unavailable']);
});
test('speed, direction and decision filters intersect and retain a starred row on live filter loss', () => {
  const row = coin('FAST', 1, -0.5, true), plan = { state: 'waiting' } as EntryPlan;
  assert.equal(matchesTableFilters(row, plan, 'fast', 'down', 'waiting', now), true);
  for (const [speed, direction, state] of [['veryFast', 'down', 'waiting'], ['fast', 'up', 'waiting'], ['fast', 'down', 'confirmed']] as const) assert.equal(matchesTableFilters(row, plan, speed, direction, state, now), false);
  const entered = retainRows(new Map(), [row], [row], now);
  const gone = retainRows(entered.book, [], [row], now + 1000);
  assert.equal(gone.rows[0].isRetainedInTable, false);
  assert.equal(retainRows(gone.book, [], [row], now + 120_999).rows.length, 1);
  assert.equal(retainRows(gone.book, [], [row], now + 600_000).rows.length, 1);
  assert.equal(retainRows(gone.book, [], [{ ...row, isPinned: false }], now + 2000).rows.length, 0);
});
test('arrival order and equal sort keys remain stable as new rows arrive', () => {
  const a = { ...coin('Z', 1), tableEnteredAt: now }, b = { ...coin('A', 1), tableEnteredAt: now + 1 };
  assert.deepEqual(names(sortTableRows([b, a], 'tableEnteredAt', 'desc', 'mixed', new Map(), [], now)), ['A', 'Z']);
  assert.deepEqual(names(sortTableRows([b, a], 'tableEnteredAt', 'asc', 'mixed', new Map(), [], now)), ['Z', 'A']);
  assert.deepEqual(names(sortTableRows([b, a], 'pace', 'desc', 'mixed', new Map(), [], now)), ['Z', 'A']);
});
test('layout batches ordering, appends new arrivals and freezes insertion/removal during interaction', () => {
  const a = coin('A'), b = coin('B'), c = coin('C');
  const initial = advanceLayout({ key: '', symbols: [], nextAt: 0 }, [a, b], 'price', now, false);
  const changed = advanceLayout(initial, [c, b, a], 'price', now + 1000, false);
  assert.deepEqual(changed.symbols, ['A', 'B', 'C']);
  assert.deepEqual(advanceLayout(changed, [c, b, a], 'price', now + 10_000, false).symbols, ['C', 'B', 'A']);
  assert.deepEqual(advanceLayout(initial, [c, b], 'price', now + 130_000, true).symbols, ['A', 'B']);
  assert.deepEqual(advanceLayout(initial, [c, b], 'price', now + 130_000, false).symbols, ['C', 'B']);
  assert.deepEqual(advanceLayout(initial, [b], 'new-filter', now + 1000, true).symbols, ['B']);
});

test('opportunity reasons combine confirmed, unusual and strong technical evidence', () => {
  const c = { ...coin('AAA', 1, 0), lastPrice: 100, priceUpdatedAt: now, analysisUpdatedAt: now,
    technical: { status: 'recovering' as const, updatedAt: now, score: 75, risk: 20, support: 95, resistance: 99, atr: 1, lastClose: 100, ema20: 98, relativeVolume: 1.5, buyerRatio: 60, reasons: [] } };
  const reasons = opportunityReasons(c, opportunityDefaults, now);
  assert.ok(reasons.some(r => r.startsWith('Fuerza alta')));
  assert.ok(reasons.some(r => r.includes('confirmada')));
});

test('E06: negative, zero and missing numeric values sort correctly in both directions', () => {
  const rows: ProcessedCoin[] = [
    { ...coin('NEG'), priceChangePercent: -8.5 },
    { ...coin('ZERO'), priceChangePercent: 0 },
    { ...coin('POS'), priceChangePercent: 3.25 },
    { ...coin('MISSING') },
  ];
  assert.deepEqual(names(sortTableRows(rows, 'priceChangePercent', 'asc', 'mixed', new Map(), [], now)), ['NEG', 'ZERO', 'POS', 'MISSING']);
  assert.deepEqual(names(sortTableRows(rows, 'priceChangePercent', 'desc', 'mixed', new Map(), [], now)), ['POS', 'ZERO', 'NEG', 'MISSING']);
});
