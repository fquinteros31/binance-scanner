import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHistoricalApi } from '../server/historicalApi';
import { HistoricalStore, atomicJson } from '../server/historicalStore';
import { persistentReportPlan } from '../src/historical/reporter';
import type { HistoricalConfig } from '../src/historical/types';
import type { Catalog } from '../src/bstocks/catalog';

const config: HistoricalConfig = {
  types: ['bstocks'], periodDays: 1, start: '2026-10-16', end: '2026-10-16', weekends: 1, openingEndTime: '10:35',
  allAssets: false, separateBySymbol: true, symbols: ['COINBUSDT', 'MSTRBUSDT'], includeBTC: false, includeETH: false,
};
const catalog: Catalog = { assets: [], fetchedAt: 0, fallback: true };
const now = Date.parse('2026-10-16T15:00:00Z');

async function seedBatch(root: string) {
  const store = new HistoricalStore(root);
  const batch = await store.begin(config, catalog, persistentReportPlan(config, catalog, now), now);
  for (const [index, job] of batch.jobs.entries()) {
    const content = `# archivo ${index}`;
    await writeFile(path.join(store.directory, batch.plan[index].file.name), content);
    job.state = 'saved'; job.file = { ...batch.plan[index].file, bytes: Buffer.byteLength(content) };
    for (const asset of job.assets) asset.state = 'saved';
  }
  batch.state = 'completed'; batch.progress = { done: batch.jobs.length, total: batch.jobs.length, message: 'Listo' };
  await atomicJson(path.join(store.directory, 'estado.json'), batch);
  return batch;
}

test('C03: inicio y cancelación verifican expectedBatchId contra el lote guardado y no reemplazan si cambió', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'binance-replace-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const saved = await seedBatch(root);
  const store = new HistoricalStore(root);
  const oldNames = (await readdir(store.directory)).sort();
  let launches = 0;
  const api = createHistoricalApi(root, () => { launches++; return { stop: async () => {} }; });
  const server = createServer((request, response) => void api.handler(request, response, () => { response.statusCode = 404; response.end(); }));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const port = (server.address() as { port: number }).port, origin = `http://127.0.0.1:${port}`;
  t.after(async () => { await api.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const call = (pathname: string, method = 'GET', payload?: unknown, rawBody?: string) => new Promise<{ status: number; json: any; headers: IncomingHttpHeaders }>((resolve, reject) => {
    const data = rawBody ?? (payload === undefined ? undefined : JSON.stringify(payload));
    const headers: Record<string, string | number> = { Host: `127.0.0.1:${port}` };
    if (method === 'POST') { headers.Origin = origin; headers['X-Report-Storage'] = '1'; headers['Content-Type'] = 'application/json'; if (data !== undefined) headers['Content-Length'] = Buffer.byteLength(data); }
    const req = httpRequest({ host: '127.0.0.1', port, path: pathname, method, headers }, response => {
      const chunks: Buffer[] = []; response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => { let json: any; try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { json = undefined; } resolve({ status: response.statusCode ?? 0, json, headers: response.headers }); });
    });
    req.on('error', reject); req.end(data);
  });
  const startBody = (expectedBatchId: unknown) => ({ config, catalog, expectedBatchId });
  const before = await call('/api/historical-reports');
  assert.equal(before.json.batch.id, saved.id);

  // Primer lote explícito null cuando ya existe A, o un ID distinto: 409 y nada se toca.
  for (const expectedBatchId of [null, 'otro-lote', '']) {
    const stale = await call('/api/historical-reports/start', 'POST', startBody(expectedBatchId));
    assert.equal(stale.status, expectedBatchId === '' ? 400 : 409, String(expectedBatchId));
    if (expectedBatchId === '') assert.equal(stale.json.code, 'invalid_config');
    else { assert.equal(stale.json.code, 'stale_batch'); assert.equal(stale.json.batch.id, saved.id); }
  }
  const missing = await call('/api/historical-reports/start', 'POST', { config, catalog });
  assert.equal(missing.status, 400); assert.equal(missing.json.code, 'invalid_config');
  assert.ok(missing.json.issues.some((issue: { field: string }) => issue.field === 'expectedBatchId'));
  assert.equal(launches, 0);
  assert.deepEqual((await readdir(store.directory)).sort(), oldNames);
  assert.equal((await store.read())!.id, saved.id);
  assert.equal((await store.read())!.state, 'completed');

  // Cancelar con un lote equivocado no crea la marca ni altera A.
  const staleCancel = await call('/api/historical-reports/cancel', 'POST', { batchId: 'otro-lote' });
  assert.equal(staleCancel.status, 409); assert.equal(staleCancel.json.code, 'stale_batch');
  assert.equal((await readdir(store.directory)).includes('cancelar'), false);
  const missingCancel = await call('/api/historical-reports/cancel', 'POST', {});
  assert.equal(missingCancel.status, 400); assert.equal(missingCancel.json.code, 'invalid_config');

  // Con el ID correcto, se reemplaza y el lote nuevo es B.
  const started = await call('/api/historical-reports/start', 'POST', startBody(saved.id));
  assert.equal(started.status, 202, JSON.stringify(started.json));
  assert.equal(launches, 1);
  assert.equal(started.json.batch.id !== saved.id, true);
  assert.equal(started.json.batch.state, 'running');
  const newId = started.json.batch.id;
  assert.equal((await readdir(store.directory)).includes('cancelar'), false);

  // Descarga con el lote viejo devuelve 409; con B aún no hay archivos guardados.
  assert.equal((await call(`/api/historical-reports/zip?batch=${saved.id}`, 'GET')).status, 409);
  assert.equal((await call('/api/historical-reports/cancel', 'POST', { batchId: saved.id })).status, 409);
  const cancelled = await call('/api/historical-reports/cancel', 'POST', { batchId: newId });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.json.batch.id, newId);
  assert.equal((await readdir(store.directory)).includes('cancelar'), true);
  assert.equal((await store.read())!.id, newId);
});

test('C03: un inicio en preparación excluye la cancelación concurrente', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'binance-race-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const saved = await seedBatch(root);
  let launches = 0;
  const api = createHistoricalApi(root, () => { launches++; return { stop: async () => {} }; });
  const server = createServer((request, response) => void api.handler(request, response, () => { response.statusCode = 404; response.end(); }));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const port = (server.address() as { port: number }).port, origin = `http://127.0.0.1:${port}`;
  t.after(async () => { await api.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const payload = JSON.stringify({ config, catalog, expectedBatchId: saved.id });
  // Inicia el POST y retiene el cuerpo para que la petición quede en preparación (starting=true).
  const startResponse = new Promise<{ status: number; json: any }>((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path: '/api/historical-reports/start', method: 'POST', headers: { Host: `127.0.0.1:${port}`, Origin: origin, 'X-Report-Storage': '1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } }, response => {
      const chunks: Buffer[] = []; response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode ?? 0, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.write(payload.slice(0, 5));
    setTimeout(() => req.end(payload.slice(5)), 250);
  });
  await new Promise(resolve => setTimeout(resolve, 80));
  const cancel = await new Promise<{ status: number; json: any }>((resolve, reject) => {
    const body = JSON.stringify({ batchId: saved.id });
    const req = httpRequest({ host: '127.0.0.1', port, path: '/api/historical-reports/cancel', method: 'POST', headers: { Host: `127.0.0.1:${port}`, Origin: origin, 'X-Report-Storage': '1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, response => {
      const chunks: Buffer[] = []; response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode ?? 0, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject); req.end(body);
  });
  assert.equal(cancel.status, 409);
  assert.equal(cancel.json.code, 'conflict');
  const started = await startResponse;
  assert.equal(started.status, 202, JSON.stringify(started.json));
  assert.equal(launches, 1);
  assert.notEqual(started.json.batch.id, saved.id);
  // La marca de cancelación no debe haberse escrito para el lote A mientras se preparaba el reemplazo.
  assert.equal((await readdir(new HistoricalStore(root).directory)).includes('cancelar'), false);
});
