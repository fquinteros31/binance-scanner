import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest, type IncomingHttpHeaders, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHistoricalApi, isAuthorizedLocalRequest } from '../server/historicalApi';
import { isPrivateRequestPath, privatePathsPlugin } from '../server/privatePaths';

type Api = Awaited<ReturnType<typeof startApi>>;

async function startApi(t: { after: (fn: () => unknown) => void }) {
  const root = await mkdtemp(path.join(tmpdir(), 'binance-security-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  let launches = 0;
  const api = createHistoricalApi(root, () => { launches++; return { stop: async () => {} }; });
  const server = createServer((request, response) => void api.handler(request, response, () => { response.statusCode = 404; response.end('next'); }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as { port: number }).port;
  t.after(async () => {
    await api.close(); server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  });
  return { root, port, api, get launches() { return launches; } };
}

function request(api: Api, options: { path: string; method?: string; headers?: Record<string, string>; body?: string }) {
  return new Promise<{ status: number; headers: IncomingHttpHeaders; body: string; json: any }>((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port: api.port, path: options.path, method: options.method ?? 'GET', headers: options.headers }, response => {
      const chunks: Buffer[] = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        let json: any; try { json = JSON.parse(body); } catch { json = undefined; }
        resolve({ status: response.statusCode ?? 0, headers: response.headers, body, json });
      });
    });
    req.on('error', reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

test('C01: la API local responde con ubicación relativa y sin rutas absolutas del usuario', async t => {
  const api = await startApi(t);
  const response = await request(api, { path: '/api/historical-reports' });
  assert.equal(response.status, 200);
  assert.equal(response.json.directory, 'reportes_historicos/actual');
  assert.equal(response.body.includes(api.root.replaceAll('\\', '/')), false);
  assert.equal(response.body.includes(api.root.replaceAll('\\', '\\\\')), false);
  assert.ok(!path.isAbsolute(response.json.directory));
});

test('C01: rechaza hosts no locales, clientes no loopback y orígenes ajenos, nulos o mal formados en lecturas y escrituras', async t => {
  const api = await startApi(t);
  const port = api.port, local = `127.0.0.1:${port}`, sameOrigin = `http://${local}`;
  assert.equal((await request(api, { path: '/api/historical-reports', headers: { Host: `localhost:${port}` } })).status, 200);
  for (const host of ['evil.example', `localhost.evil:${port}`, `127.0.0.1.evil:${port}`, 'localhost:abc']) {
    const response = await request(api, { path: '/api/historical-reports', headers: { Host: host } });
    assert.equal(response.status, 403, `Host ${JSON.stringify(host)}`);
    assert.equal(response.json.code, 'forbidden');
  }
  for (const origin of ['https://example.test', 'http://127.0.0.1:1', `https://${local}`, 'null', 'no-es-url', `http://user@${local}`, 'file://']) {
    const read = await request(api, { path: '/api/historical-reports', headers: { Origin: origin } });
    assert.equal(read.status, 403, `GET Origin ${origin}`);
    assert.equal(read.json.code, 'forbidden');
    const zip = await request(api, { path: '/api/historical-reports/zip?batch=x', headers: { Origin: origin } });
    assert.equal(zip.status, 403, `zip Origin ${origin}`);
    const write = await request(api, { path: '/api/historical-reports/start', method: 'POST', headers: { Origin: origin, 'X-Report-Storage': '1', 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(write.status, 403, `POST Origin ${origin}`);
    assert.equal(api.launches, 0);
  }
  assert.equal((await request(api, { path: '/api/historical-reports', headers: { Origin: sameOrigin } })).status, 200);
  assert.equal((await request(api, { path: '/api/historical-reports', headers: { 'Sec-Fetch-Site': 'same-origin', Host: local } })).status, 200);
  const crossSite = await request(api, { path: '/api/historical-reports', headers: { 'Sec-Fetch-Site': 'cross-site', Host: local } });
  assert.equal(crossSite.status, 403);
  const noHeader = await request(api, { path: '/api/historical-reports/start', method: 'POST', headers: { Origin: sameOrigin, 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(noHeader.status, 403);
  assert.equal(api.launches, 0);
  // Cliente local sin Origin (herramienta local o navegación directa): la API lo admite por socket loopback.
  assert.equal((await request(api, { path: '/api/historical-reports', headers: { Host: local } })).status, 200);
  const fake = (remoteAddress: string, headers: Record<string, string>) => ({ headers, socket: { remoteAddress, encrypted: false } }) as unknown as IncomingMessage;
  assert.equal(isAuthorizedLocalRequest(fake('127.0.0.1', { host: local })), true);
  assert.equal(isAuthorizedLocalRequest(fake('::1', { host: local })), true);
  assert.equal(isAuthorizedLocalRequest(fake('::ffff:127.0.0.1', { host: local })), true);
  assert.equal(isAuthorizedLocalRequest(fake('192.168.1.20', { host: local })), false);
  assert.equal(isAuthorizedLocalRequest(fake('127.0.0.1', {})), false);
  assert.equal(isAuthorizedLocalRequest(fake('127.0.0.1', { host: local, origin: 'null' })), false);
});

test('C01: métodos y rutas exactos; rutas desconocidas o archivos fuera de lote no devuelven datos', async t => {
  const api = await startApi(t);
  const local = `127.0.0.1:${api.port}`, sameOrigin = `http://${local}`, storage = { Origin: sameOrigin, 'X-Report-Storage': '1', Host: local };
  const notFound = await request(api, { path: '/api/historical-reports/desconocida', headers: { Host: local } });
  assert.equal(notFound.status, 404); assert.equal(notFound.json.code, 'not_found');
  assert.equal((await request(api, { path: '/api/historical-reports/', headers: { Host: local } })).status, 404);
  assert.equal((await request(api, { path: '/api/historical-reports/start/', method: 'POST', headers: storage, body: '{}' })).status, 404);
  const wrongBase = await request(api, { path: '/api/historical-reports', method: 'POST', headers: storage, body: '{}' });
  assert.equal(wrongBase.status, 405); assert.equal(wrongBase.headers.allow, 'GET'); assert.equal(wrongBase.json.code, 'method_not_allowed');
  const wrongStart = await request(api, { path: '/api/historical-reports/start', method: 'GET', headers: { Host: local } });
  assert.equal(wrongStart.status, 405); assert.equal(wrongStart.headers.allow, 'POST');
  assert.equal((await request(api, { path: '/api/historical-reports/cancel', method: 'GET', headers: { Host: local } })).status, 405);
  assert.equal((await request(api, { path: `/api/historical-reports/zip?batch=x`, method: 'DELETE', headers: storage })).status, 405);
  assert.equal((await request(api, { path: '/api/historical-reports/file/1', method: 'POST', headers: storage })).status, 405);
  for (const pathname of ['/api/historical-reports/file/', '/api/historical-reports/file/%2e%2e%2fsecreto', '/api/historical-reports/file/..%5csecreto', '/api/historical-reports/file/a%2fb', '/api/historical-reports/file/%E0%A4%A']) {
    const response = await request(api, { path: pathname, headers: { Host: local } });
    assert.equal(response.status, 404, pathname);
  }
  const outside = await request(api, { path: '/otra-ruta', headers: { Host: local } });
  assert.equal(outside.status, 404); assert.equal(outside.body, 'next');
  assert.equal(api.launches, 0);
});

test('C01: el bloqueo de estáticos privados cubre dev y preview antes de servir archivos', async () => {
  for (const blocked of [
    '/reportes_historicos/actual/estado.json', '/%72eportes_historicos/actual/estado.json',
    '//reportes_historicos/actual/estado.json', '/reportes_historicos%2Factual%2Festado.json',
    '/@fs/C:/aplicacion/reportes_historicos/actual/estado.json', '/.review/algo.png',
    '/test-results/.last-run.json', '/playwright-report/index.html', '/.kilo/worktrees/x',
  ]) assert.equal(isPrivateRequestPath(blocked), true, blocked);
  for (const open of ['/', '/assets/index.js', '/src/App.tsx', '/api/historical-reports', '/favicon.svg']) assert.equal(isPrivateRequestPath(open), false, open);

  type Middleware = (request: IncomingMessage, response: ServerResponse, next: () => void) => void;
  const plugin = privatePathsPlugin() as any;
  const devHook = typeof plugin.configureServer === 'function' ? plugin.configureServer : plugin.configureServer.handler;
  const previewHook = typeof plugin.configurePreviewServer === 'function' ? plugin.configurePreviewServer : plugin.configurePreviewServer.handler;
  for (const [name, hook] of [['dev', devHook], ['preview', previewHook]] as const) {
    const registered: Middleware[] = [];
    hook({ middlewares: { use: (middleware: Middleware) => registered.push(middleware) } });
    assert.equal(registered.length, 1, name);
    const run = (url: string) => {
      let status = 0, body = '', nextCalled = false;
      const response = { set statusCode(value: number) { status = value; }, setHeader() {}, end(value: string) { body = value; } } as unknown as ServerResponse;
      registered[0]({ url } as IncomingMessage, response, () => { nextCalled = true; });
      return { status, body, nextCalled };
    };
    const blocked = run('/reportes_historicos/actual/estado.json');
    assert.equal(blocked.status, 403, `${name} bloquea`); assert.equal(blocked.nextCalled, false); assert.match(blocked.body, /no disponible/i);
    const normal = run('/src/App.tsx');
    assert.equal(normal.nextCalled, true, `${name} permite estáticos normales`); assert.equal(normal.status, 0);
  }
});
