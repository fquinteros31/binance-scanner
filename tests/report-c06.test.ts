import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HistoricalStore, atomicJson, type BatchDocument } from '../server/historicalStore';
import { createHistoricalApi } from '../server/historicalApi';
import type { HistoricalConfig } from '../src/historical/types';
import type { Catalog } from '../src/bstocks/catalog';
import type { StoredReportJob } from '../src/historical/storageTypes';

const config: HistoricalConfig = {
  types: ['bstocks'], periodDays: 1, start: '2026-10-16', end: '2026-10-16', weekends: 1, openingEndTime: '10:35',
  allAssets: false, separateBySymbol: true, symbols: ['COINBUSDT'], includeBTC: false, includeETH: false,
};
const catalog: Catalog = { assets: [], fetchedAt: 0, fallback: true };
const now = Date.parse('2026-10-16T15:00:00Z');

async function temporary(t: { after: (fn: () => unknown) => void }) {
  const root = await mkdtemp(path.join(tmpdir(), 'binance-c06-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
async function seedParts(root: string, count: number, repeats: number) {
  const store = new HistoricalStore(root);
  await mkdir(store.directory, { recursive: true });
  const jobs: StoredReportJob[] = [], seed = '# parte\n';
  for (let index = 0; index < count; index++) {
    const name = `parte_${String(index + 1).padStart(6, '0')}.md`, body = `${seed}${seed.repeat(repeats)}`;
    await writeFile(path.join(store.directory, name), body);
    jobs.push({
      id: `job-${index}`, title: `Parte ${index + 1}`, start: config.start, end: config.end, state: 'saved',
      file: { name, title: `Parte ${index + 1}`, start: config.start, end: config.end, bytes: Buffer.byteLength(body) },
      assets: [{ symbol: 'COINBUSDT', state: 'saved' }],
    });
  }
  const batch: BatchDocument = {
    format: 'binance-historical-batch-v1', id: 'lote-100', createdAt: now, updatedAt: now, state: 'completed',
    config, catalog, plan: [], jobs,
    progress: { done: count, total: count, processed: count, omitted: 0, failed: 0, savedFiles: count, message: 'Reporte generado correctamente' },
  };
  await atomicJson(path.join(store.directory, 'estado.json'), batch);
  return { store, batch };
}
function serve(api: ReturnType<typeof createHistoricalApi>, t: { after: (fn: () => unknown) => void }) {
  const server = createServer((request, response) => void api.handler(request, response, () => { response.statusCode = 404; response.end(); }));
  t.after(async () => { await api.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  return new Promise<{ origin: string; port: number }>(resolve => {
    server.listen(0, '127.0.0.1', () => resolve({ origin: `http://127.0.0.1:${(server.address() as { port: number }).port}`, port: (server.address() as { port: number }).port }));
  });
}

test('C06: el ZIP de 100 partes lee el estado una vez, valida los 100 archivos y rechaza rutas, extensiones, estados o tamaños inválidos', async t => {
  const root = await temporary(t), { store, batch } = await seedParts(root, 100, 1);
  const valid = await store.resolveSavedFile(batch, batch.jobs[0]);
  assert.equal(valid.metadata.name, batch.jobs[0].file!.name);
  await assert.rejects(store.resolveSavedFile(batch, { ...batch.jobs[0], file: { ...batch.jobs[0].file!, name: '../fuera.md' } }), /no está guardado/);
  await assert.rejects(store.resolveSavedFile(batch, { ...batch.jobs[0], file: { ...batch.jobs[0].file!, name: 'parte.txt' } }), /no está guardado/);
  await assert.rejects(store.resolveSavedFile(batch, { ...batch.jobs[0], state: 'running' }), /no está guardado/);
  const tamperedJob = { ...batch.jobs[0], file: { ...batch.jobs[0].file!, bytes: 999_999 } };
  await assert.rejects(store.resolveSavedFile({ ...batch, jobs: [tamperedJob, ...batch.jobs.slice(1)] }, tamperedJob), /no está disponible o cambió de tamaño/);
  await assert.rejects(store.resolveSavedFile(batch, undefined), /no está guardado/);

  const api = createHistoricalApi(root), { origin } = await serve(api, t);
  const status = await fetch(`${origin}/api/historical-reports`);
  assert.equal(status.status, 200);
  await status.arrayBuffer();
  let reads = 0, resolved = 0;
  const originalRead = HistoricalStore.prototype.read, originalResolve = HistoricalStore.prototype.resolveSavedFile;
  HistoricalStore.prototype.read = async function (this: HistoricalStore) { reads++; return originalRead.call(this); };
  HistoricalStore.prototype.resolveSavedFile = async function (this: HistoricalStore, batchValue, job) { resolved++; return originalResolve.call(this, batchValue, job); };
  try {
    const response = await fetch(`${origin}/api/historical-reports/zip?batch=${batch.id}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(response.status, 200);
    assert.equal(reads, 1, 'el estado se lee una sola vez al preparar el ZIP');
    assert.equal(resolved, 100, 'se validan las 100 partes antes de transmitir');
    assert.equal(bytes.readUInt32LE(0), 0x04034b50);
    assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50);
    assert.equal(bytes.readUInt16LE(bytes.length - 22 + 10), 100);
    assert.ok(bytes.includes(Buffer.from('parte_000001.md')));
    assert.ok(bytes.includes(Buffer.from('parte_000100.md')));
  } finally {
    HistoricalStore.prototype.read = originalRead;
    HistoricalStore.prototype.resolveSavedFile = originalResolve;
  }
});

test('C06: interrumpir una descarga ZIP libera readers y permite iniciar otro lote', async t => {
  const root = await temporary(t), { batch } = await seedParts(root, 8, 256 * 1024);
  let launches = 0;
  const api = createHistoricalApi(root, () => { launches++; return { stop: async () => {} }; });
  const { origin, port } = await serve(api, t);
  const ready = await fetch(`${origin}/api/historical-reports`);
  await ready.arrayBuffer();
  await new Promise<void>((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path: `/api/historical-reports/zip?batch=${batch.id}`, method: 'GET', headers: { Host: `127.0.0.1:${port}` } }, response => {
      response.once('data', () => { response.destroy(); req.destroy(); resolve(); });
      response.on('error', () => {});
    });
    req.on('error', () => {});
    req.end();
  });
  const body = JSON.stringify({ config, catalog, expectedBatchId: batch.id });
  let status = 0;
  for (let attempt = 0; attempt < 100; attempt++) {
    const response = await fetch(`${origin}/api/historical-reports/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Report-Storage': '1', origin }, body,
    });
    status = response.status;
    await response.arrayBuffer();
    if (status === 202) break;
    assert.equal(status, 409);
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(status, 202, 'readers debe volver a cero tras interrumpir la descarga');
  assert.equal(launches, 1);
});
