import assert from 'node:assert/strict';
import test from 'node:test';
import { MarketService } from '../src/services/market';
import type { Candle } from '../src/utils/analysis';

test('F07 las respuestas klines con TTL cero no se retienen como JSON crudo pero sí comparten la descarga en curso', async () => {
  let calls = 0, resolveFirst!: () => void;
  const service = new MarketService((async () => {
    calls++;
    if (calls === 1) return new Promise<Response>(resolve => { resolveFirst = () => resolve(new Response(JSON.stringify([[1, 2, 3]]))); });
    return new Response(JSON.stringify([[4, 5, 6]]));
  }) as typeof fetch, () => 1000);
  const path = '/klines?symbol=AAAUSDT&interval=1m&startTime=0&endTime=1000&limit=1000';
  const first = service.cached(path, 0);
  const second = service.cached(path, 0);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  resolveFirst();
  assert.equal((await first as unknown[]).length, 1);
  assert.equal((await second as unknown[]).length, 1);
  assert.equal(calls, 1);
  assert.equal(service.cachedAt(path), undefined);
  assert.deepEqual(await service.cached(path, 0), [[4, 5, 6]]);
  assert.equal(calls, 2);
  assert.equal(service.cachedAt(path), undefined);
});

test('F07 varias ventanas de segundos con TTL cero no dejan JSON crudo retenido', async () => {
  let calls = 0;
  const service = new MarketService((async () => {
    calls++;
    return new Response(JSON.stringify([[calls, 1, 2, 0.5, 1.5, 10, calls * 1000 + 999, 20, 5, 4, 8, 0]]));
  }) as typeof fetch, () => 5000);
  const paths: string[] = [];
  for (let window = 0; window < 8; window++) {
    const start = window * 30_000;
    const path = `/klines?symbol=AAAUSDT&interval=1s&startTime=${start}&endTime=${start + 59_999}&limit=1000`;
    paths.push(path);
    const data = await service.cached(path, 0) as unknown[];
    assert.equal(data.length, 1);
    assert.equal(service.cachedAt(path), undefined);
  }
  const before = calls;
  await service.cached(paths[0], 0);
  assert.equal(calls, before + 1, 'una ventana cerrada de segundos se vuelve a pedir porque no se guardó su JSON crudo');
  assert.equal(service.cachedAt(paths[0]), undefined);
});

test('F07 el límite de histories se aplica también en el retorno temprano de lecturas compartidas', async () => {
  const size = 3_600_000, boundary = 140 * size, clock = boundary + 10_000;
  const service = new MarketService((async () => { throw new Error('no debe consultar la red'); }) as typeof fetch, () => clock);
  const bar: Candle = { time: boundary, closeTime: boundary + size - 1, open: 100, high: 101, low: 99, close: 100, volume: 1, quoteVolume: 100, buyQuoteVolume: 50 };
  for (let index = 0; index < 1205; index++) {
    const symbol = `S${index}USDT`;
    service.candleCache.seed(symbol, '1h', [bar], false);
    const result = await service.candles(symbol, '1h', 1);
    assert.deepEqual(result, [bar]);
  }
  const histories = (service as unknown as { histories: Map<string, unknown> }).histories;
  assert.equal(histories.size, 1200);
  assert.equal(histories.has('S0USDT:1h:1'), false);
  assert.equal(histories.has('S1204USDT:1h:1'), true);
});
