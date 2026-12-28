import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mkdtemp } from 'node:fs/promises';
import { createHistoricalApi } from '../server/historicalApi';
import { HistoricalStore, atomicJson } from '../server/historicalStore';
import { STORAGE_LOCK_FILE, acquireStorageOwnership, processIsAlive, releaseStorageOwnership } from '../server/storageLock';
import { persistentReportPlan } from '../src/historical/reporter';
import type { HistoricalConfig } from '../src/historical/types';
import type { Catalog } from '../src/bstocks/catalog';

const config: HistoricalConfig = {
  types: ['bstocks'], periodDays: 1, start: '2026-10-16', end: '2026-10-16', weekends: 1, openingEndTime: '10:35',
  allAssets: false, separateBySymbol: true, symbols: ['COINBUSDT', 'MSTRBUSDT'], includeBTC: false, includeETH: false,
};
const catalog: Catalog = { assets: [], fetchedAt: 0, fallback: true };
const now = Date.parse('2026-10-16T15:00:00Z');

async function temporary(t: { after: (fn: () => unknown) => void }) {
  const root = await mkdtemp(path.join(tmpdir(), 'binance-owner-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

type Launch = (directory: string, exit: (error?: Error) => void) => { stop: () => Promise<void> };
async function serve(t: { after: (fn: () => unknown) => void }, root: string, launch?: Launch) {
  const api = createHistoricalApi(root, launch as any);
  const server = createServer((request, response) => void api.handler(request, response, () => { response.statusCode = 404; response.end('next'); }));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const port = (server.address() as { port: number }).port, base = `http://127.0.0.1:${port}`;
  let closed = false;
  const shutdown = async () => {
    if (closed) return; closed = true;
    await api.close(); server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  };
  t.after(shutdown);
  const call = async (pathname: string, body?: unknown, raw = false) => {
    const method = body !== undefined ? 'POST' : 'GET';
    const data = body === undefined ? undefined : JSON.stringify(body);
    const response = await fetch(base + pathname, { method, headers: method === 'POST' ? { Origin: base, 'X-Report-Storage': '1', 'Content-Type': 'application/json' } : undefined, body: data });
    const type = response.headers.get('content-type') ?? '';
    const payload = type.includes('application/json') ? await response.json() : raw ? await response.text() : await response.arrayBuffer();
    return { status: response.status, json: type.includes('application/json') ? payload : undefined, body: payload };
  };
  return { api, server, call, shutdown, port, base };
}

async function seedRunningWithSavedFile(root: string) {
  const store = new HistoricalStore(root);
  const batch = await store.begin(config, catalog, persistentReportPlan(config, catalog, now), now);
  const content = '# guardado antes del reinicio';
  await writeFile(path.join(store.directory, batch.plan[0].file.name), content);
  batch.jobs[0].state = 'saved'; batch.jobs[0].file = { ...batch.plan[0].file, bytes: Buffer.byteLength(content) };
  for (const asset of batch.jobs[0].assets) asset.state = 'saved';
  batch.jobs[1].state = 'running';
  batch.state = 'running';
  await atomicJson(path.join(store.directory, 'estado.json'), batch);
  return batch;
}

test('C04: dos servidores sobre la misma raíz; el segundo no interrumpe el lote activo y toma el control al liberarse', async t => {
  const root = await temporary(t);
  const launches = [0, 0], exits: Array<(() => void) | undefined> = [];
  const makeLaunch = (index: number): Launch => (_directory, exit) => {
    launches[index]++; exits[index] = () => exit();
    return { stop: async () => { exits[index]?.(); } };
  };
  const one = await serve(t, root, makeLaunch(0));
  assert.equal((await one.call('/api/historical-reports')).status, 200);
  const started = await one.call('/api/historical-reports/start', { config, catalog, expectedBatchId: null });
  assert.equal(started.status, 202, JSON.stringify(started.json));
  const id = started.json.batch.id;
  assert.equal(launches[0], 1);
  const two = await serve(t, root, makeLaunch(1));
  for (const [pathname, body] of [['/api/historical-reports', undefined], ['/api/historical-reports/start', { config, catalog, expectedBatchId: id }], ['/api/historical-reports/cancel', { batchId: id }], [`/api/historical-reports/zip?batch=${id}`, undefined]] as const) {
    const denied = await two.call(pathname, body);
    assert.equal(denied.status, 423, pathname);
    assert.equal(denied.json.code, 'storage_locked');
    assert.equal(denied.json.error, 'Carpeta en uso por otro servidor');
  }
  assert.equal(launches[1], 0);
  const active = await one.call('/api/historical-reports');
  assert.equal(active.json.batch.id, id);
  assert.equal(active.json.batch.state, 'running');
  const lockPath = path.join(root, 'reportes_historicos', STORAGE_LOCK_FILE);
  const lock = JSON.parse(await readFile(lockPath, 'utf8'));
  assert.equal(lock.pid, process.pid);

  await one.shutdown();
  await assert.rejects(stat(lockPath), /ENOENT/);
  const taken = await two.call('/api/historical-reports');
  assert.equal(taken.status, 200);
  assert.equal(taken.json.batch.id, id);
  assert.equal(taken.json.batch.state, 'interrupted');
  const replaced = await two.call('/api/historical-reports/start', { config, catalog, expectedBatchId: id });
  assert.equal(replaced.status, 202, JSON.stringify(replaced.json));
  assert.equal(launches[1], 1);
  assert.notEqual(replaced.json.batch.id, id);
  await two.shutdown();
  await assert.rejects(stat(lockPath), /ENOENT/);
});

test('C04: recuperación de propietario caído es exclusiva y conserva archivos guardados', async t => {
  const root = await temporary(t);
  const batch = await seedRunningWithSavedFile(root);
  const dead = spawnSync(process.execPath, ['-e', '']).pid!;
  assert.equal(processIsAlive(dead), false);
  const reports = path.join(root, 'reportes_historicos');
  await writeFile(path.join(reports, STORAGE_LOCK_FILE), JSON.stringify({ token: 'propietario-caido', pid: dead, createdAt: 1 }));
  const makeLaunch = (): Launch => () => ({ stop: async () => {} });
  const [a, b] = await Promise.all([serve(t, root, makeLaunch()), serve(t, root, makeLaunch())]);
  const [ra, rb] = await Promise.all([a.call('/api/historical-reports'), b.call('/api/historical-reports')]);
  const winner = ra.status === 200 ? a : b, loser = ra.status === 200 ? b : a;
  assert.deepEqual([ra.status, rb.status].sort(), [200, 423]);
  const snapshot = ra.status === 200 ? ra.json : rb.json;
  assert.equal(snapshot.batch.id, batch.id);
  assert.equal(snapshot.batch.state, 'interrupted');
  assert.equal(snapshot.batch.jobs[0].state, 'saved');
  assert.equal(snapshot.batch.jobs[1].state, 'interrupted');
  const file = await winner.call(`/api/historical-reports/file/${batch.jobs[0].id}?batch=${batch.id}`, undefined, true);
  assert.equal(file.status, 200);
  assert.equal(file.body, '# guardado antes del reinicio');
  const lock = JSON.parse(await readFile(path.join(reports, STORAGE_LOCK_FILE), 'utf8'));
  assert.notEqual(lock.token, 'propietario-caido');
  assert.equal(lock.pid, process.pid);
  assert.equal((await readdir(reports)).some(name => name.startsWith('.bloqueo-obsoleto-')), false);
  // Cerrar el servidor que no es dueño no libera el bloqueo ajeno.
  await loser.shutdown();
  assert.equal((await winner.call('/api/historical-reports')).status, 200);
  const still = JSON.parse(await readFile(path.join(reports, STORAGE_LOCK_FILE), 'utf8'));
  assert.equal(still.token, lock.token);
  await winner.shutdown();
  await assert.rejects(stat(path.join(reports, STORAGE_LOCK_FILE)), /ENOENT/);
});

test('C04: solo se libera el bloqueo si sigue siendo propio', async t => {
  const root = await temporary(t);
  const api = await serve(t, root, () => ({ stop: async () => {} }));
  assert.equal((await api.call('/api/historical-reports')).status, 200);
  const ownership = await acquireStorageOwnership(root);
  assert.equal(ownership, undefined, 'la raíz ya tiene dueño vivo');
  const lockPath = path.join(root, 'reportes_historicos', STORAGE_LOCK_FILE);
  await writeFile(lockPath, JSON.stringify({ token: 'ajeno', pid: process.pid, createdAt: Date.now() }));
  await api.shutdown();
  const remaining = JSON.parse(await readFile(lockPath, 'utf8'));
  assert.equal(remaining.token, 'ajeno', 'no se borra un bloqueo que ya no tiene nuestro token');
  assert.equal(await releaseStorageOwnership({ token: 'otro', root: path.dirname(lockPath), lockPath }), false);
  // Un bloqueo ilegible no se considera recuperable automáticamente.
  await writeFile(lockPath, 'contenido dañado');
  assert.equal(await acquireStorageOwnership(root), undefined);
});

test('C04: recupera un reemplazo interrumpido entre renombres y no toca respaldos ambiguos', async t => {
  const root = await temporary(t);
  const store = new HistoricalStore(root);
  const plan = persistentReportPlan(config, catalog, now);
  const saved = await store.begin(config, catalog, plan, now);
  const content = '# lote anterior recuperable';
  await writeFile(path.join(store.directory, plan[0].file.name), content);
  saved.jobs[0].state = 'saved'; saved.jobs[0].file = { ...plan[0].file, bytes: Buffer.byteLength(content) };
  for (const asset of saved.jobs[0].assets) asset.state = 'saved';
  saved.state = 'completed';
  await atomicJson(path.join(store.directory, 'estado.json'), saved);
  await rename(store.directory, path.join(store.root, `.anterior-${randomUUID()}`));
  await mkdir(path.join(store.root, `.nuevo-${randomUUID()}`));
  const api = await serve(t, root, () => ({ stop: async () => {} }));
  const recovered = await api.call('/api/historical-reports');
  assert.equal(recovered.status, 200, JSON.stringify(recovered.json));
  assert.equal(recovered.json.batch.id, saved.id);
  assert.equal(recovered.json.batch.state, 'completed');
  const file = await api.call(`/api/historical-reports/file/${saved.jobs[0].id}?batch=${saved.id}`, undefined, true);
  assert.equal(file.status, 200);
  assert.equal(file.body, content);
  assert.deepEqual((await readdir(store.root)).filter(name => name.startsWith('.')), [STORAGE_LOCK_FILE]);
  await api.shutdown();
});

test('C04: dos respaldos .anterior- ambiguos no se limpian ni se eligen al azar', async t => {
  const root = await temporary(t);
  const store = new HistoricalStore(root);
  const saved = await store.begin(config, catalog, persistentReportPlan(config, catalog, now), now);
  saved.state = 'completed'; await atomicJson(path.join(store.directory, 'estado.json'), saved);
  const backupOne = path.join(store.root, `.anterior-${randomUUID()}`), backupTwo = path.join(store.root, `.anterior-${randomUUID()}`);
  await rename(store.directory, backupOne);
  await mkdir(backupTwo);
  const api = await serve(t, root, () => ({ stop: async () => {} }));
  const response = await api.call('/api/historical-reports');
  assert.equal(response.status, 500);
  assert.equal(response.json.code, 'recovery_required');
  assert.match(response.json.error, /recuperación manual/);
  assert.deepEqual((await readdir(store.root)).sort(), [STORAGE_LOCK_FILE, path.basename(backupOne), path.basename(backupTwo)].sort());
  await api.shutdown();
});

test('C04: un lote válido limpia solo sus propios restos .nuevo/.anterior de nombre UUID', async t => {
  const root = await temporary(t);
  const store = new HistoricalStore(root);
  const saved = await store.begin(config, catalog, persistentReportPlan(config, catalog, now), now);
  saved.state = 'completed'; await atomicJson(path.join(store.directory, 'estado.json'), saved);
  const strayBackup = path.join(store.root, `.anterior-${randomUUID()}`);
  const strayStaging = path.join(store.root, `.nuevo-${randomUUID()}`);
  const foreign = path.join(store.root, '.anterior-no-es-uuid');
  await mkdir(strayBackup); await writeFile(path.join(strayBackup, 'viejo.txt'), 'viejo');
  await mkdir(strayStaging); await mkdir(foreign); await writeFile(path.join(foreign, 'ajeno.txt'), 'conservar');
  const api = await serve(t, root, () => ({ stop: async () => {} }));
  const response = await api.call('/api/historical-reports');
  assert.equal(response.status, 200);
  assert.equal(response.json.batch.id, saved.id);
  const entries = await readdir(store.root);
  assert.equal(entries.includes(path.basename(strayBackup)), false);
  assert.equal(entries.includes(path.basename(strayStaging)), false);
  assert.equal(await readFile(path.join(foreign, 'ajeno.txt'), 'utf8'), 'conservar');
  await api.shutdown();
});

test('C04: fallo de lanzamiento y salida del worker serializan el estado antes de permitir otro inicio', async t => {
  const root = await temporary(t);
  let failLaunch = true, launches = 0;
  let exitCallback: ((error?: Error) => void) | undefined;
  const launch: Launch = (_directory, exit) => {
    if (failLaunch) { failLaunch = false; throw new Error('falló el lanzamiento'); }
    launches++; exitCallback = exit;
    return { stop: async () => { exitCallback?.(new Error('detenido al cerrar')); } };
  };
  const api = await serve(t, root, launch);
  const failed = await api.call('/api/historical-reports/start', { config, catalog, expectedBatchId: null });
  assert.equal(failed.status, 500);
  assert.equal(failed.json.code, 'internal_error');
  const afterFailure = await api.call('/api/historical-reports');
  assert.equal(afterFailure.json.batch.state, 'interrupted');
  assert.equal(afterFailure.json.batch.error, 'falló el lanzamiento');
  const failedId = afterFailure.json.batch.id;

  const started = await api.call('/api/historical-reports/start', { config, catalog, expectedBatchId: failedId });
  assert.equal(started.status, 202, JSON.stringify(started.json));
  assert.equal(launches, 1);
  const activeId = started.json.batch.id;
  exitCallback?.(new Error('el worker terminó mal'));
  let state = '';
  for (let attempt = 0; attempt < 50; attempt++) {
    await new Promise(resolve => setImmediate(resolve));
    const snapshot = await api.call('/api/historical-reports');
    state = snapshot.json.batch.state;
    if (state === 'interrupted') { assert.equal(snapshot.json.batch.error, 'el worker terminó mal'); break; }
  }
  assert.equal(state, 'interrupted');
  const next = await api.call('/api/historical-reports/start', { config, catalog, expectedBatchId: activeId });
  assert.equal(next.status, 202, JSON.stringify(next.json));
  assert.equal(launches, 2);
  await api.shutdown();
  const store = new HistoricalStore(root);
  assert.equal((await store.read())!.state, 'interrupted');
  assert.equal((await readdir(store.directory)).some(name => name.endsWith('.parcial')), false);
});
