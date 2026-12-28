import assert from 'node:assert/strict';
import test from 'node:test';
import type { Candle } from '../src/utils/analysis';
import { readRiseBases, scanRiseBases } from '../src/utils/riseBases';

const minute = 60_000;
const start = Date.parse('2026-12-11T20:10:00Z');

function bar(time: number, size = minute, overrides: Partial<Candle> = {}): Candle {
  return {
    time, closeTime: time + size - 1,
    open: 100, high: 100.4, low: 99.8, close: 100,
    volume: 10, quoteVolume: 1000, buyQuoteVolume: 500,
    ...overrides,
  };
}
const base = Array.from({ length: 21 }, (_, index) => bar(start + (index - 21) * minute));
const hourlyBars = Array.from({ length: 288 }, (_, index) =>
  bar(start + (index - 288) * 5 * minute, 5 * minute, { high: 101, low: 97 }));

test('a base appears before a move and a live quote can break it before the minute closes', () => {
  const open = bar(start, minute, { high: 104, close: 104 });
  const scan = scanRiseBases([...base, open], [], start + 1);
  const read = (price: number) => readRiseBases(scan, price, start + 1, start + 1)?.find(reading => reading.period === '15 min');
  assert.equal(read(100)?.stage, 'watch');
  assert.equal(read(100)?.high, 100.4);
  assert.equal(read(100.6)?.stage, 'watch');
  assert.equal(read(100.7)?.stage, 'live');
  assert.equal(read(104)?.stage, 'extended');
  assert.equal(read(99.7), undefined);
});

test('a short contraction after a wider swing can break twice with a failed first attempt', () => {
  const wider = base.map((item, index) => index === 13 ? { ...item, high: 103 } : item);
  const first = bar(start, minute, { high: 101, close: 100.8 });
  const failed = bar(start + minute);
  const tail = Array.from({ length: 4 }, (_, index) => bar(start + (index + 2) * minute));
  const second = bar(start + 6 * minute, minute, { high: 101.2, close: 101 });
  const firstReadings = readRiseBases(scanRiseBases([...wider, first], [], start + minute), 100.8, start + minute, start + minute);
  assert.equal(firstReadings?.find(reading => reading.period === '5 min')?.stage, 'closed');
  assert.equal(firstReadings?.find(reading => reading.period === '15 min'), undefined);
  const failedAt = failed.closeTime + 1;
  const failedReadings = readRiseBases(scanRiseBases([...wider, first, failed], [], failedAt), 100, failedAt, failedAt);
  assert.ok(failedReadings?.every(reading => reading.stage === 'watch'));
  const secondAt = second.closeTime + 1;
  const secondReadings = readRiseBases(scanRiseBases([...wider, first, failed, ...tail, second], [], secondAt), 101, secondAt, secondAt);
  assert.equal(secondReadings?.find(reading => reading.period === '5 min')?.breakAt, second.closeTime);
});

test('a close above the base survives a refresh and ignores a later price below the old ceiling', () => {
  const signal = bar(start, minute, { open: 101, high: 101.3, low: 101, close: 101.1 });
  const scan = scanRiseBases([...base, signal], [], start + minute);
  const readings = readRiseBases(scan, 100.5, start + minute, start + minute);
  assert.equal(readings?.[0].stage, 'closed');
  assert.equal(readings?.[0].breakAt, signal.closeTime);
  assert.equal(readRiseBases(scan, 100, start + minute, start + minute)?.[0].breakAt, undefined);
});

test('the initial range and a recent breakout do not hide a subsequent extension', () => {
  const signal = bar(start, minute, { high: 108, close: 100.8 });
  const scan = scanRiseBases([...base, signal], [], start + minute);
  const [reading] = readRiseBases(scan, 100.8, start + minute, start + minute) ?? [];
  assert.equal(reading?.stage, 'extended');
  assert.equal(reading?.high, 100.4);
  assert.equal(reading?.breakAt, signal.closeTime);
});

test('the 24-hour base uses the coarse candles and validates the last completed minutes', () => {
  const tail = [bar(start), bar(start + minute)];
  const now = start + 2 * minute;
  const scan = scanRiseBases([...base.slice(2), ...tail], hourlyBars, now);
  assert.equal(readRiseBases(scan, 102, now, now)?.find(reading => reading.period === '24 h')?.stage, 'live');
  const missing = scanRiseBases([...base.slice(2), tail[1]], hourlyBars, now);
  assert.equal(readRiseBases(missing, 102, now, now), undefined);
});

test('a visible trend, inactive trading, missing candles, and stale prices do not produce quiet bases', () => {
  const inactive = base.map(item => ({ ...item, quoteVolume: 0 }));
  assert.equal(readRiseBases(scanRiseBases(inactive, [], start), 100, start, start), undefined);
  const trend = base.map((item, index) => bar(item.time, minute, {
    open: 89 + index / 2, high: 89.1 + index / 2, low: 88.9 + index / 2, close: 89 + index / 2,
  }));
  assert.equal(readRiseBases(scanRiseBases(trend, [], start), 100, start, start), undefined);
  const missing = base.filter((_, index) => index !== 18);
  assert.equal(readRiseBases(scanRiseBases(missing, [], start), 100, start, start), undefined);
  const scan = scanRiseBases(base, [], start);
  assert.equal(readRiseBases(scan, 101, start, start + 31_000), undefined);
  assert.equal(readRiseBases(scan, 101, start - 1, start), undefined);
  assert.equal(readRiseBases(scan, 101, start + 2 * minute, start + 2 * minute), undefined);
});
