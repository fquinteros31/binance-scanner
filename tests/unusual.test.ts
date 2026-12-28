import test from 'node:test';
import assert from 'node:assert/strict';
import { unusualBaseline, readUnusual } from '../src/utils/unusual';
import { UnusualAlerts } from '../src/utils/unusualAlerts';
import type { Candle } from '../src/utils/analysis';
import type { ProcessedCoin } from '../src/types';

const now = Date.UTC(2026, 8, 10, 12);
const bars = (): Candle[] => Array.from({ length: 320 }, (_, i) => ({ time: now - (320 - i) * 300_000, closeTime: now - (319 - i) * 300_000 - 1, open: 100, close: 100, high: 101, low: 99, volume: 10, quoteVolume: 1000, buyQuoteVolume: 500 }));
const coin = (at = now, change = 10) => ({ symbol: 'AAAUSDT', priceUpdatedAt: at, analysisUpdatedAt: at, priceChange15m: change, priceChange30m: change, priceChange1h: change } as ProcessedCoin);
const baseline = unusualBaseline(bars(), now);

test('unusual references use 24 h per period and exclude the current candidate', () => {
  assert.deepEqual(Object.values(baseline).map(b => [b.threshold, b.samples]), [[2, 288], [3, 96], [5, 48], [8, 24]]);
  const data = bars(); data.at(-1)!.close = 150;
  assert.deepEqual(unusualBaseline(data, now), baseline);
  assert.deepEqual(unusualBaseline([...data, { ...data.at(-1)!, time: now, closeTime: now + 299_999, close: 1000 }], now), baseline);
});
test('ordinary volatile moves need more than the absolute percentage floor', () => {
  const volatile = bars().map((b, i) => ({ ...b, close: 100 * 1.01 ** i }));
  const ref = unusualBaseline(volatile, now);
  assert.ok(ref['15m']!.threshold > 9);
  assert.equal(readUnusual(coin(now, 8), ref, now).events.length, 0);
});
test('short, stale or gapped reference/candidate data cannot invent anomalies', () => {
  assert.deepEqual(unusualBaseline(bars().slice(-160), now), {});
  assert.deepEqual(unusualBaseline(bars(), now + 600_001), {});
  for (const index of [100, 318]) {
    const broken = bars(); broken.splice(index, 1);
    assert.deepEqual(unusualBaseline(broken, now), {});
  }
  assert.equal(readUnusual(coin(now - 31_000), baseline, now).events.length, 0);
  assert.equal(readUnusual({ ...coin(), analysisError: 'failed' }, baseline, now).events.length, 0);
  assert.equal(readUnusual({ ...coin(), analysisUpdatedAt: now - 180_001 }, baseline, now).events.length, 0);
  assert.equal(readUnusual(coin(), undefined, now).events.length, 0);
});
test('both directions and all three windows use unrounded percentages', () => {
  assert.equal(readUnusual(coin(now, 2.999), baseline, now).events.length, 0);
  assert.deepEqual(readUnusual(coin(now, 3), baseline, now).events.map(w => w.period), ['15m']);
  assert.deepEqual(readUnusual(coin(now, -10), baseline, now).events.map(w => [w.period, w.direction]), [['15m', 'down'], ['30m', 'down'], ['1h', 'down']]);
  assert.equal(readUnusual(coin(now, 10), baseline, now).events.length, 3);
});
test('unusual alarms verify duration and new quote, group windows and suppress continued episodes', () => {
  const tracker = new UnusualAlerts();
  const row = (at: number, change = 10) => [{ ...coin(at, change), unusual: readUnusual(coin(at, change), baseline, at) }];
  assert.deepEqual(tracker.update('dips', row(now), now), []);
  assert.deepEqual(tracker.update('dips', row(now), now + 11_000), []);
  assert.deepEqual(tracker.update('dips', row(now + 12_000), now + 12_000), ['AAAUSDT']);
  assert.deepEqual(tracker.update('dips', row(now + 400_000), now + 400_000), []);
  tracker.update('dips', row(now + 401_000, 2.8), now + 401_000);
  tracker.update('dips', row(now + 402_000), now + 402_000);
  assert.deepEqual(tracker.update('dips', row(now + 420_000), now + 420_000), []);
  tracker.update('dips', row(now + 421_000, 2), now + 421_000);
  tracker.update('dips', row(now + 422_000), now + 422_000);
  assert.deepEqual(tracker.update('dips', row(now + 433_000), now + 433_000), ['AAAUSDT']);
  tracker.update('dips', row(now + 434_000, -10), now + 434_000);
  assert.deepEqual(tracker.update('dips', row(now + 450_000, -10), now + 450_000), []);
  assert.deepEqual(tracker.update('dips', row(now + 750_000, -10), now + 750_000), ['AAAUSDT']);
});
test('stale data and module switches cancel pending unusual alarms', () => {
  const tracker = new UnusualAlerts();
  const row = (at: number) => [{ ...coin(at), unusual: readUnusual(coin(at), baseline, at) }];
  tracker.update('dips', row(now), now);
  assert.deepEqual(tracker.update('dips', row(now), now + 31_000), []);
  assert.deepEqual(tracker.update('dips', row(now + 32_000), now + 32_000), []);
  assert.deepEqual(tracker.update('pumps', row(now + 43_000), now + 43_000), []);
  assert.deepEqual(tracker.update('pumps', row(now + 54_000), now + 54_000), ['AAAUSDT']);
});

test('five-minute anomalies detect both directions independently and still require sustained fresh quotes', () => {
  const tracker = new UnusualAlerts();
  const row = (at: number, change: number) => { const c = { ...coin(at, 0), priceChange5m: change }; return { ...c, unusual: readUnusual(c, baseline, at) }; };
  assert.equal(row(now, 1.999).unusual.events.length, 0);
  assert.deepEqual(row(now, 2).unusual.events.map(w => w.period), ['5m']);
  assert.deepEqual(row(now, -2).unusual.events.map(w => w.direction), ['down']);
  assert.deepEqual(tracker.update('dips', [row(now, 2)], now), []);
  assert.deepEqual(tracker.update('dips', [row(now + 5000, 0)], now + 5000), []);
  assert.deepEqual(tracker.update('dips', [row(now + 10000, 2)], now + 10000), []);
  assert.deepEqual(tracker.update('dips', [row(now + 21000, 2)], now + 21000), ['AAAUSDT']);
});
