import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProcessedCoin } from '../src/types';
import { formatMmSs, scannerColumns, type ScannerColumnContext } from '../src/components/scanner/columns';

const coin: ProcessedCoin = {
  symbol: 'AAAUSDT', baseAsset: 'AAA', quoteAsset: 'USDT', lastPrice: 100, priceChangePercent: -8,
  priceChange5m: 0, priceChange15m: 0, priceChange30m: 0, priceChange1h: 0, priceChange2h: 0, priceChange4h: 0, priceChange8h: 0, priceChange12h: 0,
  priceChange24h: -8, priceChange4d: 0, priceChange7d: 0, priceChange14d: 0,
  quoteVolume24h: 2_000_000, arrivalNumber: 1, tableEnteredAt: 1, triggeredMetrics: ['24hChange'],
} as ProcessedCoin;

function context(compact: boolean): ScannerColumnContext {
  const now = 1_800_000_000_000;
  return {
    module: 'dips', now, unusualTable: false, compact, metrics: ['24hChange'], primaryMetric: '24hChange', timeframes: ['3m', '6m', '12m'],
    maxDistance: 5, shownBottomTimeframes: ['3m', '6m', '12m'], lowColumns: ['30m'], rangePeriod: '4h', rowAlerts: {}, onSelect: () => {},
    onTogglePin: () => {}, planFor: () => ({ status: 'waiting', state: 'waiting', missing: [], levels: [], confirmed: false }),
  };
}

test('E06: descriptor columns share order, alignment and export text between full and compact views', () => {
  const full = scannerColumns(context(false)).filter(column => column.visible);
  const compact = scannerColumns(context(true)).filter(column => column.visible);
  assert.deepEqual(compact.map(column => column.id), ['arrival', 'pin', 'coin', 'price', 'state', 'principal', 'updated', 'detail']);
  assert.equal(new Set(full.map(column => column.id)).size, full.length);
  assert.equal(full[full.length - 1].id, 'recentRebound');
  assert.ok(full.findIndex(column => column.id === 'unusual') < full.findIndex(column => column.id === 'price'));
  for (const id of ['metric:24hChange', 'low:30m', 'score', 'momentum', 'pace', 'entryWatch', 'entryDistance', 'invalidation']) assert.ok(full.some(column => column.id === id), id);
  for (const hidden of ['metric:24hChange', 'score', 'momentum', 'pace', 'unusual']) assert.ok(!compact.some(column => column.id === hidden), hidden);
  for (const column of [...full, ...compact]) {
    assert.equal(column.visible, true);
    assert.equal(typeof column.label, 'string');
    assert.equal(typeof column.render, 'function');
    assert.equal(typeof column.exportText, 'function');
    assert.ok(['left', 'center', 'right'].includes(column.align));
    assert.equal(typeof column.exportText(coin, context(false)), 'string');
  }
  assert.equal(full.find(column => column.id === 'price')!.align, 'right');
  assert.equal(full.find(column => column.id === 'metric:24hChange')!.align, 'right');
  assert.equal(full.find(column => column.id === 'price')!.exportText(coin, context(false)), '100.00');
  assert.equal(full.find(column => column.id === 'metric:24hChange')!.exportText(coin, context(false)), '-8.00%');
  assert.equal(compact.find(column => column.id === 'principal')!.exportText(coin, context(true)), '-8.00%');
  assert.equal(formatMmSs(74), '01:14');
});
