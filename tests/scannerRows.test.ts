import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProcessedCoin } from '../src/types';
import type { EntryPlan } from '../src/utils/entry';
import {
  buildRangePrices, buildRetentionMarket, buildUnusualUniverse, buildWatchRows, filterViewRows,
  mergeUnusualVisible, splitPrimaryRows, unusualOnlyRows,
} from '../src/utils/scannerRows';

const coin = (symbol: string, extra: Partial<ProcessedCoin> = {}): ProcessedCoin => ({
  symbol, baseAsset: symbol.replace('USDT', ''), quoteAsset: 'USDT', lastPrice: 100, priceChangePercent: -6,
  quoteVolume24h: 1_000_000, highPrice24h: 110, lowPrice24h: 90, reboundFromLowPercent: 12, isNew: true,
  ...extra,
} as ProcessedCoin);

test('F02 el universo de inusuales incluye estrellas fuera de filtros sin duplicar símbolos', () => {
  const coins = [coin('AAAUSDT'), coin('BBBUSDT', { quoteVolume24h: 100 }), coin('CCCUSDT'), coin('AAAUSDT')];
  const universe = buildUnusualUniverse(coins, ['BBBUSDT'], 'aa', 500_000);
  assert.deepEqual(universe.map(c => c.symbol), ['AAAUSDT', 'BBBUSDT']);
});

test('F02 watchRows separa coincidencias y externos sin duplicar y recuerda el último drop', () => {
  const a = coin('AAAUSDT', { unusual: { events: [{ period: '5m' } as never], windows: [], maxRatio: 3 } });
  const b = coin('BBBUSDT', { unusual: { events: [{ period: '5m' } as never], windows: [], maxRatio: 3 } });
  const pinned = coin('CCCUSDT', { unusual: { events: [{ period: '5m' } as never], windows: [], maxRatio: 3 } });
  const rows = buildWatchRows([a], [a, b, pinned], ['CCCUSDT'], 'dips', '', 500_000, c => ({ at: c.symbol === 'AAAUSDT' ? 1 : 2, change: -1, period: '5m' }));
  assert.deepEqual(rows.map(row => row.symbol), ['AAAUSDT', 'BBBUSDT', 'CCCUSDT']);
  assert.equal(new Set(rows.map(row => row.symbol)).size, rows.length);
  assert.equal(rows[1].isOutsideFilter, true);
  assert.equal(rows[2].isPinned, true);
  assert.equal(rows[0].lastUnusualDrop?.at, 1);
  const unusual = unusualOnlyRows(rows);
  assert.deepEqual(unusual.map(row => row.symbol), ['BBBUSDT']);
  assert.deepEqual(splitPrimaryRows(rows, new Set(['BBBUSDT'])).map(row => row.symbol), ['AAAUSDT', 'CCCUSDT']);
});

test('F02 filtros de vista no alteran alertas ni estrellas y las tablas no se pisan', () => {
  const pinned = coin('AAAUSDT', { isPinned: true, unusual: { events: [] as never[], windows: [], maxRatio: 0 } } as never) as never;
  const active = { ...coin('BBBUSDT'), isPinned: false } as never;
  const rows = buildWatchRows([pinned, active] as never[], [pinned, active] as never[], ['AAAUSDT'], 'dips', '', 500_000, () => undefined);
  const plans = new Map<string, EntryPlan>([['AAAUSDT', { confirmed: false } as EntryPlan], ['BBBUSDT', { confirmed: true } as EntryPlan]]);
  const filters = { onlyEarly: false, onlyRedContext: false, onlyConfirmed: true, onlyPinned: true, onlyUnusual: false, dropFilter: 'all' as const, momentumFilter: 'all' as const, paceFilter: 'all' as const, directionFilter: 'all' as const, stateFilter: 'all' as const };
  const visible = filterViewRows(rows, plans, filters, 1000);
  assert.deepEqual(visible.map(row => row.symbol), ['AAAUSDT']);
  assert.deepEqual(mergeUnusualVisible([coin('AAAUSDT')], [coin('AAAUSDT'), coin('BBBUSDT')]).map(c => c.symbol), ['BBBUSDT']);
  assert.deepEqual(buildRetentionMarket([coin('AAAUSDT'), coin('BBBUSDT')], ['BBBUSDT'], new Set(['BBBUSDT'])).map(c => [c.symbol, c.isPinned]), [['AAAUSDT', false]]);
  assert.deepEqual([...buildRangePrices([coin('AAAUSDT', { lastPrice: 10 })], [coin('BBBUSDT', { lastPrice: 20 })]).entries()], [['AAAUSDT', 10], ['BBBUSDT', 20]]);
});
