import assert from 'node:assert/strict';
import test from 'node:test';
import type { Catalog } from '../src/bstocks/catalog';
import type { HistoricalConfig } from '../src/historical/types';
import type { StoredReportBatch, StoredReportJob } from '../src/historical/storageTypes';
import { batchDiagnostic, batchJobHasError, buildReportSummary, exposedReportTypes, historicalReportVariants, orderBatchJobs } from '../src/historical/reportSummary';

const assets = Array.from({ length: 12 }, (_, index) => ({ symbol: `AAA${index}USDT`, asset: `AAA${index}`, underlying: `AAA${index}`, conflict: false }));
const catalog: Catalog = { assets, fetchedAt: 1, fallback: false, source: 'network' };
const base: HistoricalConfig = {
  dayFilters: { bstocks: 'weekdays', bstocks_daily: 'all', crypto: 'all' }, types: ['bstocks_summary'], periodDays: 5,
  start: '2026-10-15', end: '2026-10-19', weekends: 1, openingStartTime: '10:30', openingEndTime: '10:35',
  bstocksIntervalSeconds: 15, bstocksTimeRanges: [{ start: '04:30', end: '18:00' }], allAssets: true,
  separateBySymbol: false, symbols: ['COINBUSDT'], includeBTC: true, includeETH: true,
};

test('G07 report summary describes blocks, dates, symbols and joint output without estimating parts', () => {
  assert.equal(exposedReportTypes.length, 4);
  assert.deepEqual(historicalReportVariants.map(([id]) => id), ['bstocks_opening', 'weekend']);
  const summary = buildReportSummary({ ...base, summaryBlockHours: 4, summaryMode: 'blocks' }, catalog);
  assert.equal(summary.headline, 'Resumen por bloques · 5 días · 4 h por bloque · 12 símbolos · un conjunto de archivos');
  assert.equal(summary.jointOnly, true);
  assert.equal(summary.canSeparate, false);
  assert.match(summary.explanation ?? '', /no admite separación por símbolo/);
  assert.match(summary.details, /bytes reales UTF-8/);
  assert.doesNotMatch(summary.headline, /partes?/);
  const daily = buildReportSummary({ ...base, types: ['bstocks_daily'], allAssets: false, separateBySymbol: true, symbols: ['COINBUSDT', 'MSTRBUSDT'] }, catalog);
  assert.match(daily.headline, /Resumen diario 10:30–10:29 · 5 días · 2 símbolos · archivos separados por símbolo/);
  assert.equal(daily.canSeparate, true);
  const variant = buildReportSummary({ ...base, types: ['weekend'], allAssets: false, symbols: ['COINBUSDT'] }, catalog);
  assert.match(variant.headline, /Fines de semana \(variante histórica\)/);
  const mixed = buildReportSummary({ ...base, types: ['bstocks', 'bstocks_summary'], separateBySymbol: true }, catalog);
  assert.equal(mixed.jointOnly, false);
  assert.match(mixed.explanation ?? '', /resumen rápido se mantiene conjunto/);
});

test('G07 batch diagnostics strip private paths and usable files sort first', () => {
  const jobs: StoredReportJob[] = [
    { id: '1', title: 'Pendiente', start: '2026-10-19', end: '2026-10-20', state: 'error', error: 'fallo en C:\\Users\\Private\\datos y /home/private/otro', assets: [{ symbol: 'AAAUSDT', state: 'error', reason: 'disk' }] },
    { id: '2', title: 'Guardado', start: '2026-10-19', end: '2026-10-20', state: 'saved', file: { name: 'AAA.md', title: 'AAA', start: '2026-10-19', end: '2026-10-20', bytes: 42 }, assets: [{ symbol: 'AAAUSDT', state: 'saved' }] },
    { id: '3', title: 'En curso', start: '2026-10-19', end: '2026-10-20', state: 'running', assets: [{ symbol: 'BBBUSDT', state: 'running' }] },
  ];
  const ordered = orderBatchJobs(jobs);
  assert.deepEqual(ordered.map(job => job.id), ['2', '1', '3']);
  assert.equal(batchJobHasError(jobs[0]), true);
  assert.equal(batchJobHasError(jobs[1]), false);
  const batch: StoredReportBatch = {
    format: 'binance-historical-batch-v1', id: 'lote-9', createdAt: 1000, updatedAt: 2000, state: 'completed_with_errors',
    config: base, progress: { done: 2, total: 3, message: 'Parcial' }, error: 'Error en C:\\Users\\Private\\reportes_historicos\\actual', jobs,
  };
  const diagnostic = batchDiagnostic('C:\\Users\\Private\\reportes_historicos\\actual', batch);
  assert.match(diagnostic, /Lote: lote-9/);
  assert.match(diagnostic, /Estado: completed_with_errors/);
  assert.match(diagnostic, /Archivos guardados: 1\/3/);
  assert.match(diagnostic, /\[carpeta\]/);
  assert.doesNotMatch(diagnostic, /Private/);
  assert.doesNotMatch(diagnostic, /C:\\Users/);
  assert.doesNotMatch(diagnostic, /\/home\/private/);
  assert.match(diagnostic, /bytes=42/);
});
