import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer, request as httpRequest } from 'node:http';
import { once } from 'node:events';
import { parseReportRequest, ReportConfigError, MAX_REPORT_RANGE_DAYS } from '../src/historical/validateConfig';
import { bstocksReportWindows, persistentReportPlan } from '../src/historical/reporter';
import { HistoricalStore } from '../server/historicalStore';
import { createHistoricalApi } from '../server/historicalApi';
import { chileDate } from '../src/historical/time';
import type { HistoricalConfig } from '../src/historical/types';
import type { Catalog } from '../src/bstocks/catalog';

const baseConfig: HistoricalConfig = {
  types: ['bstocks'], periodDays: 1, start: '2026-10-16', end: '2026-10-16', weekends: 1, openingEndTime: '10:35',
  allAssets: false, separateBySymbol: true, symbols: ['COINBUSDT', 'MSTRBUSDT'], includeBTC: false, includeETH: false,
};
const baseCatalog: Catalog = {
  assets: [
    { symbol: 'COINBUSDT', asset: 'COINB', underlying: 'COIN', conflict: false },
    { symbol: 'MSTRBUSDT', asset: 'MSTRB', underlying: 'MSTR', conflict: false },
  ],
  fetchedAt: 1_700_000_000_000, fallback: true,
};
const payload = (config: unknown = baseConfig, catalog: unknown = baseCatalog, expectedBatchId: string | null = null) => JSON.parse(JSON.stringify({ config, catalog, expectedBatchId }));

function issuesFor(value: unknown) {
  try { parseReportRequest(value); assert.fail('debió rechazar la configuración'); }
  catch (error) {
    assert.ok(error instanceof ReportConfigError, String(error));
    return error.issues;
  }
  return [];
}

test('C02: valida fechas reales, rango, símbolos normalizados y campos desconocidos sin mutar la entrada', () => {
  const accepted = parseReportRequest({ ...payload(), extra: 'ignorado' });
  assert.deepEqual(accepted.config.symbols, ['COINBUSDT', 'MSTRBUSDT']);
  assert.equal(accepted.config.openingEndTime, '10:35');
  assert.equal('extra' in accepted.config, false);
  assert.deepEqual(accepted.warnings, []);

  const normalized = parseReportRequest(payload({ ...baseConfig, symbols: [' coinbusdt ', 'COINBUSDT', 'mstrbusdt', 'btcusdt'], allAssets: false }));
  assert.deepEqual(normalized.config.symbols, ['COINBUSDT', 'MSTRBUSDT', 'BTCUSDT']);

  for (const bad of ['2026-02-29', '2026-04-31', '2026-13-01', '2026-00-10', '2026-1-1', '16/10/2026']) {
    const issues = issuesFor(payload({ ...baseConfig, start: bad }));
    assert.ok(issues.some(issue => issue.field === 'start'), `inicio ${bad}: ${JSON.stringify(issues)}`);
  }
  assert.equal(parseReportRequest(payload({ ...baseConfig, types: ['bstocks_summary'], periodDays: 'custom', start: '2028-02-29', end: '2028-02-29' })).config.start, '2028-02-29');

  assert.ok(issuesFor(payload({ ...baseConfig, periodDays: 'custom', start: '2026-10-20', end: '2026-10-19' })).some(issue => issue.field === 'start' && /posterior/.test(issue.message)));
  assert.ok(issuesFor(payload({ ...baseConfig, periodDays: 'custom', start: '2000-01-01', end: '2026-01-01' })).some(issue => issue.field === 'end' && /máximo/.test(issue.message)));
  assert.equal(MAX_REPORT_RANGE_DAYS, 3660);

  // No se borra puntuación para convertir dos símbolos distintos en uno.
  const badSymbols = issuesFor(payload({ ...baseConfig, symbols: ['BTC-USDT', 'BTCUSDT', 123, 'ETHUSDT'] }));
  const symbolIssue = badSymbols.find(issue => issue.field === 'symbols');
  assert.ok(symbolIssue);
  assert.match(symbolIssue.message, /BTC-USDT/);
  assert.match(symbolIssue.message, /123/);
  assert.doesNotMatch(symbolIssue.message, /BTCUSDT(?!-)/, 'BTCUSDT válido no se lista como inválido');
  assert.ok(!JSON.stringify(badSymbols).includes('ETHUSDT'));
});

test('C02: acumula errores de varios campos y valida tipos, booleanos, horarios, filtros, resumen y catálogo', () => {
  const issues = issuesFor(payload({
    ...baseConfig,
    types: ['invalido', 'invalido'],
    periodDays: '7d',
    weekends: '2w',
    start: '2026-02-29',
    end: 'nope',
    symbols: 'COINBUSDT',
    allAssets: 'sí',
    includeBTC: 1,
    includeETH: null,
    separateBySymbol: 'true',
    bstocksIntervalSeconds: 0,
    openingStartTime: '25:00',
    openingEndTime: '10:99',
    bstocksTimeRanges: [{ start: '22:30', end: '5:00' }],
    dayFilters: { bstocks: 'festivos' },
    summaryBlockHours: 25,
    summaryHours: [0, 25],
    summaryMode: 'otro',
  }, { ...baseCatalog, fetchedAt: 'ayer', assets: [{ symbol: 'mal', underlying: 3 }] }));
  const fields = new Set(issues.map(issue => issue.field));
  for (const field of ['types', 'periodDays', 'weekends', 'start', 'end', 'symbols', 'allAssets', 'includeBTC', 'includeETH', 'separateBySymbol', 'bstocksIntervalSeconds', 'openingStartTime', 'openingEndTime', 'bstocksTimeRanges', 'dayFilters', 'summaryBlockHours', 'summaryHours', 'summaryMode', 'catalog']) {
    assert.ok(fields.has(field), `falta el error de ${field}: ${JSON.stringify(issues)}`);
  }
  assert.ok(issuesFor(payload({ ...baseConfig, types: ['bstocks_opening'], openingEndTime: undefined })).some(issue => issue.field === 'openingEndTime'));
  assert.ok(issuesFor(payload({ ...baseConfig, types: ['bstocks_opening'], openingStartTime: '10:30', openingEndTime: '10:30' })).some(issue => issue.field === 'openingEndTime'));
  assert.ok(issuesFor(payload({ ...baseConfig, bstocksTimeRanges: [] })).some(issue => issue.field === 'bstocksTimeRanges'));
  assert.ok(issuesFor(payload({ ...baseConfig, dayFilters: { desconocido: 'all' } })).some(issue => issue.field === 'dayFilters'));
  assert.ok(issuesFor(payload({ ...baseConfig, summaryHours: [4, 4] })).some(issue => issue.field === 'summaryHours'));
  assert.ok(issuesFor(payload(baseConfig, { ...baseCatalog, assets: [{ symbol: 'X', underlying: '' }] })).some(issue => issue.field === 'catalog'));
});

test('C02: acepta formato anterior, horario nocturno 22:30–05:00 y catálogo con duplicados en conflicto', () => {
  const parsed = parseReportRequest(payload({
    ...baseConfig,
    types: ['bstocks', 'bstocks_summary'],
    bstocksTimeRanges: [{ start: '22:30', end: '05:00' }],
    summaryHours: [2, 4],
    summaryMode: 'recent',
    bstocksIntervalSeconds: 60,
  }, {
    ...baseCatalog,
    assets: [
      { symbol: 'COINBUSDT', asset: 'COIN', underlying: 'COIN', multiplier: 1, contract: '0x' + 'a'.repeat(40), conflict: false },
      { symbol: 'COINBUSDT', asset: 'COIN', underlying: 'OTRO', conflict: false },
    ],
  }));
  assert.deepEqual(parsed.config.summaryHours, [2, 4]);
  assert.deepEqual(parsed.config.bstocksTimeRanges, [{ start: '22:30', end: '05:00' }]);
  assert.equal(parsed.config.bstocksIntervalSeconds, 60);
  assert.equal(parsed.catalog.assets.length, 1);
  assert.equal(parsed.catalog.assets[0].conflict, true);
  assert.equal(parsed.catalog.assets[0].multiplier, undefined);
  assert.equal(parsed.catalog.assets[0].contract, undefined);

  const windows = bstocksReportWindows('2026-10-19', parsed.config.bstocksTimeRanges);
  assert.equal(windows.length, 1);
  assert.equal(windows[0].end - windows[0].start, 6.5 * 3_600_000);
  assert.equal(chileDate(windows[0].start), '2026-10-19');
  assert.equal(chileDate(windows[0].end), '2026-10-20');
});

test('C02: estima muestras antes de expandir y advierte rangos grandes sin rechazarlos', () => {
  const catalog: Catalog = { ...baseCatalog, assets: Array.from({ length: 30 }, (_, index) => ({ symbol: `ACT${index}USDT`, asset: `ACT${index}`, underlying: `ACT${index}`, conflict: false })) };
  const long = parseReportRequest(payload({ ...baseConfig, allAssets: true, periodDays: 'custom', start: '2025-01-01', end: '2025-12-31', types: ['bstocks'] }, catalog));
  assert.equal(long.warnings.length, 1);
  assert.match(long.warnings[0], /30 activos/);
  assert.match(long.warnings[0], /reducir el rango|bloques/i);
  const short = parseReportRequest(payload({ ...baseConfig, periodDays: 1, types: ['bstocks'] }, catalog));
  assert.deepEqual(short.warnings, []);
});

test('C02: la API rechaza cuerpos inválidos con 413/400/409 estables sin tocar el lote guardado ni lanzar el worker', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'binance-config-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new HistoricalStore(root), now = Date.parse('2026-10-16T15:00:00Z');
  const saved = await store.begin(baseConfig, baseCatalog, persistentReportPlan(baseConfig, baseCatalog, now), now);
  let launches = 0;
  const api = createHistoricalApi(root, () => { launches++; return { stop: async () => {} }; });
  const server = createServer((request, response) => void api.handler(request, response, () => { response.statusCode = 404; response.end(); }));
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const port = (server.address() as { port: number }).port, origin = `http://127.0.0.1:${port}`;
  t.after(async () => { await api.close(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const post = (body: unknown, raw = false) => new Promise<{ status: number; json: any; headers: Record<string, unknown> }>((resolve, reject) => {
    const data = raw ? String(body) : JSON.stringify(body);
    const request = httpRequest({ host: '127.0.0.1', port, path: '/api/historical-reports/start', method: 'POST', headers: { Origin: origin, 'X-Report-Storage': '1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, response => {
      const chunks: Buffer[] = []; response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode ?? 0, json: JSON.parse(Buffer.concat(chunks).toString('utf8')), headers: response.headers as Record<string, unknown> }));
    });
    request.on('error', reject); request.end(data);
  });
  const getState = () => fetch(`${origin}/api/historical-reports`).then(response => response.json());
  const before = await getState();
  assert.equal(before.batch.id, saved.id);

  const invalidConfigs: Array<[string, unknown]> = [
    ['types', payload({ ...baseConfig, types: ['invalido'] })],
    ['start', payload({ ...baseConfig, start: '2026-02-29' })],
    ['symbols', payload({ ...baseConfig, symbols: ['BTC-USDT'] })],
    ['dayFilters', payload({ ...baseConfig, dayFilters: { bstocks: 'invalid' } })],
    ['catalog', payload(baseConfig, { ...baseCatalog, assets: [{ symbol: 'MAL', underlying: '' }] })],
    ['multiple', payload({ ...baseConfig, periodDays: 'custom', start: '2026-10-20', end: '2026-10-19', symbols: ['MAL'], bstocksIntervalSeconds: 0 })],
  ];
  for (const [field, body] of invalidConfigs) {
    const response = await post(body);
    assert.equal(response.status, 400, field);
    assert.equal(response.json.code, 'invalid_config');
    assert.ok(Array.isArray(response.json.issues) && response.json.issues.length > 0, field);
    assert.ok(response.json.issues.some((issue: { field: string }) => issue.field === field || (field === 'multiple' && ['start', 'symbols', 'bstocksIntervalSeconds'].includes(issue.field))), `${field}: ${JSON.stringify(response.json.issues)}`);
  }
  const tooBig = await post('x'.repeat(1_048_577), true);
  assert.equal(tooBig.status, 413); assert.equal(tooBig.json.code, 'payload_too_large');
  const badJson = await post('{"config":', true);
  assert.equal(badJson.status, 400); assert.equal(badJson.json.code, 'invalid_config');
  assert.equal(launches, 0);
  const after = await getState();
  assert.equal(after.batch.id, saved.id);
  assert.equal(after.batch.state, before.batch.state);

  // Configuración válida con estimación enorme: 202 y advertencia, sin rechazar el rango largo.
  const longConfig = { ...baseConfig, allAssets: true, periodDays: 'custom', start: '2025-01-01', end: '2025-12-31', types: ['bstocks'], symbols: [] };
  const accepted = await post(payload(longConfig, baseCatalog, saved.id));
  assert.equal(accepted.status, 202, JSON.stringify(accepted.json));
  assert.equal(launches, 1);
  assert.ok(Array.isArray(accepted.json.warnings) && accepted.json.warnings.length === 1);
  assert.match(accepted.json.warnings[0], /muestras/);
});
