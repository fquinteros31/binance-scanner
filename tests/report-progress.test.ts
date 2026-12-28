import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HistoricalStore } from '../server/historicalStore';
import { runReportBatch } from '../server/historicalRunner';
import { persistentReportPlan } from '../src/historical/reporter';
import { reportProgressDetail } from '../src/historical/storageTypes';
import { marketClient } from '../src/services/market';
import type { HistoricalConfig } from '../src/historical/types';
import type { Catalog } from '../src/bstocks/catalog';

const symbols = ['COINBUSDT', 'MSTRBUSDT', 'MISSINGUSDT'];
const config: HistoricalConfig = {
  types: ['bstocks_opening'], periodDays: 'custom', start: '2026-08-14', end: '2026-08-14', weekends: 1,
  openingStartTime: '09:30', openingEndTime: '09:31', allAssets: true, separateBySymbol: false,
  symbols: [], includeBTC: false, includeETH: false,
};
const catalog: Catalog = {
  assets: symbols.map(symbol => ({ symbol, asset: symbol.slice(0, -4), underlying: symbol, conflict: false })),
  fetchedAt: 0, fallback: true,
};
const now = Date.parse('2026-10-16T15:00:00Z');

async function temporary(t: { after: (fn: () => unknown) => void }) {
  const root = await mkdtemp(path.join(tmpdir(), 'binance-progress-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
function mockMarket(t: { after: (fn: () => unknown) => void }, options: { allowed?: string[]; onSymbol?: (symbol: string) => Promise<void>; limitBars?: number } = {}) {
  const original = marketClient.cached;
  t.after(() => { marketClient.cached = original; marketClient.releaseHistoryData(); });
  const allowed = options.allowed ?? symbols.filter(symbol => symbol !== 'MISSINGUSDT');
  marketClient.cached = (async (request: string) => {
    if (request === '/exchangeInfo') return { symbols: allowed.map(symbol => ({ symbol, baseAsset: symbol.slice(0, -4), quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true })) };
    if (request === '/ticker/24hr') return allowed.map(symbol => ({ symbol, lastPrice: '100' }));
    const url = new URL(request, 'https://example.test');
    assert.equal(url.pathname, '/klines');
    const symbol = url.searchParams.get('symbol')!;
    await options.onSymbol?.(symbol);
    const size = url.searchParams.get('interval') === '1s' ? 1000 : 60000;
    const start = Number(url.searchParams.get('startTime')), end = Number(url.searchParams.get('endTime'));
    const count = Math.min(1000, options.limitBars ?? Number.POSITIVE_INFINITY, Math.floor((end - start) / size) + 1);
    return Array.from({ length: count }, (_, index) => {
      const at = start + index * size;
      return [at, '100', '103', '99', '102', '1', at + size - 1, '100', 1, '.5', '50', '0'];
    });
  }) as typeof marketClient.cached;
}

test('C05: con allAssets, el activo ausente queda omitido con motivo, suma al progreso y no genera filas ficticias', async t => {
  const root = await temporary(t), store = new HistoricalStore(root);
  const plan = persistentReportPlan(config, catalog, now);
  assert.equal(plan.length, 1); assert.deepEqual(plan[0].assets, symbols);
  await store.begin(config, catalog, plan, now);
  mockMarket(t, { allowed: ['COINBUSDT', 'MSTRBUSDT'] });
  await runReportBatch(store.directory);
  const batch = (await store.read())!;
  assert.equal(batch.state, 'completed');
  assert.deepEqual(
    { done: batch.progress.done, total: batch.progress.total, processed: batch.progress.processed, omitted: batch.progress.omitted, failed: batch.progress.failed, savedFiles: batch.progress.savedFiles },
    { done: 3, total: 3, processed: 2, omitted: 1, failed: 0, savedFiles: 1 },
  );
  const job = batch.jobs[0];
  assert.equal(job.state, 'saved');
  assert.deepEqual(job.assets.map(asset => [asset.symbol, asset.state, asset.reason]), [
    ['COINBUSDT', 'saved', undefined],
    ['MSTRBUSDT', 'saved', undefined],
    ['MISSINGUSDT', 'omitted', 'No disponible en Binance Spot'],
  ]);
  const saved = await store.file(job.id), content = await readFile(saved.file, 'utf8');
  assert.match(content, /COINBUSDT/); assert.match(content, /MSTRBUSDT/);
  assert.doesNotMatch(content, /MISSINGUSDT/, 'el omitido no aparece como sección ni fila de precios');
  assert.doesNotMatch(content, /\| MISSINGUSDT \|/);
});

test('C05: repartir un símbolo en varias partes no multiplica las unidades de trabajo', async t => {
  const root = await temporary(t), store = new HistoricalStore(root);
  const selection = { ...config, allAssets: false, symbols: ['COINBUSDT', 'MSTRBUSDT'] };
  const plan = persistentReportPlan(selection, catalog, now);
  await store.begin(selection, catalog, plan, now);
  mockMarket(t);
  await runReportBatch(store.directory, 4096);
  const batch = (await store.read())!;
  assert.equal(batch.state, 'completed');
  assert.ok(batch.jobs.length >= 2, 'el límite de bytes fuerza varias partes');
  assert.deepEqual(
    { done: batch.progress.done, total: batch.progress.total, processed: batch.progress.processed, omitted: batch.progress.omitted, failed: batch.progress.failed, savedFiles: batch.progress.savedFiles },
    { done: 2, total: 2, processed: 2, omitted: 0, failed: 0, savedFiles: batch.jobs.length },
  );
  assert.equal(batch.jobs.every(job => job.state === 'saved'), true);
  assert.equal(new Set(batch.jobs.map(job => job.id)).size, batch.jobs.length);
});

test('C05: una cancelación informa el parcial real y conserva las partes ya publicadas', async t => {
  const root = await temporary(t), store = new HistoricalStore(root);
  const selection = { ...config, allAssets: false, symbols: ['COINBUSDT', 'MSTRBUSDT'] };
  await store.begin(selection, catalog, persistentReportPlan(selection, catalog, now), now);
  mockMarket(t, { onSymbol: async symbol => { if (symbol === 'MSTRBUSDT') await writeFile(path.join(store.directory, 'cancelar'), 'cancelar'); } });
  await runReportBatch(store.directory, 4096);
  const batch = (await store.read())!;
  assert.equal(batch.state, 'cancelled');
  assert.equal(batch.failureKind, 'cancelled');
  assert.match(batch.progress.message, /Generación cancelada/);
  assert.equal(batch.progress.total, 2);
  const processed = batch.progress.processed ?? 0, omitted = batch.progress.omitted ?? 0, failed = batch.progress.failed ?? 0;
  assert.equal(batch.progress.done, processed + omitted + failed);
  assert.equal(batch.progress.done, 1, 'solo el activo terminado antes de cancelar queda resuelto');
  assert.equal(processed, 1);
  assert.ok((batch.progress.savedFiles ?? 0) >= 1);
  assert.equal(batch.progress.savedFiles, batch.jobs.filter(job => job.state === 'saved' && job.file).length);
  for (const job of batch.jobs.filter(value => value.state === 'saved')) await store.file(job.id);
  assert.ok(batch.jobs.some(job => job.state === 'cancelled'));
});

test('C05: un fallo de escritura se informa como fallo de disco y no como cancelación del usuario', async t => {
  const root = await temporary(t), store = new HistoricalStore(root);
  const single = { ...config, allAssets: false, symbols: ['COINBUSDT'] };
  const plan = persistentReportPlan(single, catalog, now);
  await store.begin(single, catalog, plan, now);
  await mkdir(path.join(store.directory, `${plan[0].file.name}.parcial`), { recursive: true });
  mockMarket(t);
  await runReportBatch(store.directory);
  const batch = (await store.read())!;
  assert.equal(batch.state, 'error');
  assert.equal(batch.failureKind, 'disk');
  assert.match(batch.progress.message, /^Fallo de disco/);
  assert.doesNotMatch(batch.progress.message, /cancelada/i);
  const job = batch.jobs[0];
  assert.equal(job.state, 'error'); assert.equal(job.failureKind, 'disk');
  assert.match(job.error ?? '', /No se pudo abrir el archivo de salida/);
  assert.equal(batch.progress.total, 1); assert.equal(batch.progress.done, 1);
  assert.equal(batch.progress.processed, 0); assert.equal(batch.progress.failed, 1);
  assert.equal(batch.progress.savedFiles, 0);
});

test('C05: un fallo del proveedor queda en el trabajo y permite completar el lote con éxito parcial', async t => {
  const root = await temporary(t), store = new HistoricalStore(root);
  const selection = { ...config, allAssets: false, symbols: ['COINBUSDT', 'MSTRBUSDT'] };
  await store.begin(selection, catalog, persistentReportPlan(selection, catalog, now), now);
  mockMarket(t, { onSymbol: async symbol => { if (symbol === 'MSTRBUSDT') throw new Error('Fallo del proveedor'); } });
  await runReportBatch(store.directory);
  const batch = (await store.read())!;
  assert.equal(batch.state, 'completed_with_errors');
  assert.equal(batch.failureKind, undefined);
  const job = batch.jobs[0];
  assert.equal(job.state, 'error');
  assert.equal(job.failureKind, 'provider');
  assert.match(job.error ?? '', /Fallo del proveedor/);
  assert.deepEqual(
    { done: batch.progress.done, total: batch.progress.total, processed: batch.progress.processed, failed: batch.progress.failed },
    { done: 2, total: 2, processed: 0, failed: 2 },
  );
});

test('C05: los avisos de cobertura de streamHistoricalJob se conservan en todas las partes de un activo', async t => {
  const root = await temporary(t), store = new HistoricalStore(root);
  const selection = { ...config, allAssets: false, symbols: ['COINBUSDT'] };
  await store.begin(selection, catalog, persistentReportPlan(selection, catalog, now), now);
  mockMarket(t, { limitBars: 30 });
  await runReportBatch(store.directory, 3000);
  const batch = (await store.read())!;
  assert.equal(batch.state, 'completed');
  assert.ok(batch.jobs.length >= 2, 'el activo se distribuye entre varias partes');
  for (const job of batch.jobs) {
    const asset = job.assets.find(value => value.symbol === 'COINBUSDT');
    assert.ok(asset, `${job.id} debe listar el activo de la parte`);
    assert.equal(asset!.warning, 'Datos faltantes; revisar cobertura', job.id);
  }
  assert.equal(batch.progress.total, 1);
  assert.equal(batch.progress.processed, 1);
  assert.equal(batch.progress.done, 1);
});

test('C05: el detalle de progreso distingue procesados, resueltos, omitidos y archivos guardados, y tolera lotes v1', () => {
  assert.equal(reportProgressDetail({ done: 8, total: 10, processed: 8, omitted: 2, failed: 0, savedFiles: 3, message: 'x' }, true),
    '8/10 activos · 8 procesados · 2 omitidos · 3 archivos guardados');
  assert.equal(reportProgressDetail({ done: 10, total: 10, processed: 8, omitted: 2, failed: 0, savedFiles: 3, message: 'x' }, false),
    '10/10 resueltos · 8 procesados · 2 omitidos · 3 archivos guardados');
  assert.equal(reportProgressDetail({ done: 2, total: 5, processed: 1, omitted: 0, failed: 1, savedFiles: 1, message: 'x' }, false),
    '2/5 resueltos · 1 procesados · 0 omitidos · 1 fallidos · 1 archivo guardado');
  assert.equal(reportProgressDetail({ done: 1, total: 2, message: 'v1' }, true),
    '1/2 activos · 1 procesados · 0 omitidos · 0 archivos guardados');
  assert.equal(reportProgressDetail({ done: 1, total: 2, message: 'v1' }, false),
    '1/2 resueltos · 1 procesados · 0 omitidos · 0 archivos guardados');
  assert.equal(reportProgressDetail({ done: 0, total: 0, message: '' }, true), '');
});
