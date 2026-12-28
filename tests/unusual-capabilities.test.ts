import test from 'node:test';
import assert from 'node:assert/strict';
import { unusualBaseline, readUnusual, unusualCapabilities, unusualEventLabel, type UnusualReading, type UnusualWindow } from '../src/utils/unusual';
import { WatchUnusual, watchChanges } from '../src/utils/watchUnusual';
import { unusualForMode } from '../src/utils/unusualMode';
import type { Candle } from '../src/utils/analysis';
import type { ProcessedCoin } from '../src/types';

const now = Date.UTC(2026, 8, 10, 12);
const fiveMinuteBars = (): Candle[] => Array.from({ length: 320 }, (_, i) => ({
  time: now - (320 - i) * 300_000, closeTime: now - (319 - i) * 300_000 - 1,
  open: 100, close: 100, high: 101, low: 99, volume: 10, quoteVolume: 1000, buyQuoteVolume: 500,
}));
const minuteBars = (count: number): Candle[] => Array.from({ length: count }, (_, i) => {
  const time = now - (count - i) * 60_000;
  return { time, closeTime: time + 59_999, open: 100, high: 100.1, low: 99.9, close: 100, volume: 10, quoteVolume: 1000, buyQuoteVolume: 500 };
});
const coin = (overrides: Partial<ProcessedCoin> = {}) => ({
  symbol: 'AAAUSDT', priceUpdatedAt: now, analysisUpdatedAt: now,
  priceChange5m: 0, priceChange15m: 3, priceChange30m: 0, priceChange1h: 0,
  pace: { closedMinute: true, net: -2.5, range: 2.6, label: 'Muy rápido', reason: 'test', updatedAt: now - 1000 },
  ...overrides,
} as ProcessedCoin);

test('D06: unusualCapabilities declara las ventanas reales y el mínimo de muestras de cada perfil', () => {
  const scanner = unusualCapabilities('crypto');
  assert.deepEqual(scanner.windows, ['1m', '5m', '15m', '30m', '1h']);
  assert.equal(scanner.label, '1m / 5m / 15m / 30m / 1h');
  assert.equal(scanner.minimumSamples, 301);
  assert.deepEqual(scanner.samplesByWindow, { '1m': 1, '5m': 290, '15m': 292, '30m': 295, '1h': 301 });
  assert.equal(scanner.historyBased, true);
  assert.match(scanner.description, /Escáner/);
  assert.deepEqual(unusualCapabilities('scanner').windows, scanner.windows);

  const bstocks = unusualCapabilities('bstocks');
  assert.deepEqual(bstocks.windows, ['5m', '15m', '30m', '1h']);
  assert.equal(bstocks.label, '5m / 15m / 30m / 1h');
  assert.equal(bstocks.windows.includes('1m'), false);
  assert.equal(bstocks.minimumSamples, 301);
  assert.match(bstocks.description, /no calcula 1m/);

  const majors = unusualCapabilities('majors');
  assert.deepEqual(majors.windows, ['5m', '15m', '30m', '1h']);
  assert.match(majors.description, /umbrales fijos/);

  const watchStocks = unusualCapabilities('watch-stocks');
  assert.deepEqual(watchStocks.windows, ['1m', '5m', '15m', '30m', '1h']);
  assert.equal(watchStocks.minimumSamples, 61);
  assert.deepEqual(watchStocks.samplesByWindow, { '1m': 2, '5m': 6, '15m': 16, '30m': 31, '1h': 61 });
  assert.equal(watchStocks.historyBased, false);
  assert.match(watchStocks.description, /bStocks/);

  const watchCrypto = unusualCapabilities('watch-crypto');
  assert.deepEqual(watchCrypto.windows, ['1m', '5m', '15m', '30m', '1h', '2h']);
  assert.equal(watchCrypto.windows.includes('4h'), false);
  assert.equal(watchCrypto.minimumSamples, 121);
  assert.equal(watchCrypto.samplesByWindow['2h'], 121);
  assert.deepEqual(unusualCapabilities('watch').windows, watchCrypto.windows);
});

test('D06: cada perfil calcula solo sus ventanas y deja Midiendo las admitidas sin historia', () => {
  const bars = fiveMinuteBars();
  const baseCursor = coin();
  const crypto = readUnusual(baseCursor, unusualBaseline(bars, now), now);
  assert.equal(crypto.profile, 'crypto');
  assert.deepEqual(crypto.windows.map(w => w.period), ['1m', '5m', '15m', '30m', '1h']);
  assert.deepEqual(crypto.events.map(e => [e.period, e.direction]), [['1m', 'down'], ['15m', 'up']]);
  assert.equal(crypto.windows.every(w => w.profile === 'crypto'), true);

  const bstocks = readUnusual(baseCursor, unusualBaseline(bars, now, 'bstocks'), now, undefined, 'bstocks');
  assert.equal(bstocks.profile, 'bstocks');
  assert.deepEqual(bstocks.windows.map(w => w.period), ['5m', '15m', '30m', '1h'], 'bStocks no inventa 1m aunque el objeto tenga pace');
  assert.equal(bstocks.windows.some(w => w.period === '1m'), false);

  const majors = readUnusual(baseCursor, unusualBaseline(bars, now, 'majors'), now, undefined, 'majors');
  assert.equal(majors.profile, 'majors');
  assert.deepEqual(majors.windows.map(w => w.period), ['5m', '15m', '30m', '1h']);

  const tiny = readUnusual(baseCursor, unusualBaseline(bars.slice(0, 100), now), now);
  assert.deepEqual(tiny.windows.map(w => w.period), ['1m']);
  assert.match(tiny.reason ?? '', /Midiendo 5m, 15m, 30m, 1h: falta historial continuo/);

  const partialBaseline = unusualBaseline(bars.slice(-295), now);
  assert.deepEqual(Object.keys(partialBaseline), ['5m', '15m', '30m']);
  const partial = readUnusual(coin(), partialBaseline, now);
  assert.deepEqual(partial.windows.map(w => w.period), ['1m', '5m', '15m', '30m']);
  assert.match(partial.reason ?? '', /Midiendo 1h/);
});

test('D06: watchChanges y WatchUnusual respetan el perfil, informan Midiendo y etiquetan la ventana que disparó', () => {
  const cryptoWindows = watchChanges(minuteBars(260), 102.1, now, now, 1.5, now, 120, 'watch-crypto');
  assert.deepEqual(cryptoWindows.map(w => w.period), ['1m', '5m', '15m', '30m', '1h', '2h']);
  assert.equal(cryptoWindows.every(w => w.profile === 'watch-crypto'), true);

  const stockWindows = watchChanges(minuteBars(260), 102.1, now, now, 1.5, now, 60, 'watch-stocks');
  assert.deepEqual(stockWindows.map(w => w.period), ['1m', '5m', '15m', '30m', '1h']);
  assert.equal(stockWindows.every(w => w.profile === 'watch-stocks'), true);

  const tracker = new WatchUnusual();
  const shortWindows = watchChanges(minuteBars(60), 102.1, now, now, 1.5, now, 120, 'watch-crypto');
  assert.deepEqual(shortWindows.map(w => w.period), ['1m', '5m', '15m', '30m']);
  const partial = tracker.update('AAAUSDT', shortWindows, now, 'watch-crypto');
  assert.equal(partial.profile, 'watch-crypto');
  assert.deepEqual(partial.windows.map(w => w.period), ['1m', '5m', '15m', '30m']);
  assert.match(partial.reason ?? '', /Midiendo 1h, 2h: faltan muestras/);

  // Un cruce de 2h solo puede etiquetarse como 2h y no como otra ventana.
  const cross2h = {
    period: '2h' as const, change: -2.4, ratio: 1.6, direction: 'down' as const, unusual: false,
    threshold: 1.5, typical: 0, samples: 122, profile: 'watch-crypto' as const,
    previousChange: 0.2, recentChange: -0.3,
  };
  const hit = tracker.update('BBBUSDT', [cross2h], now, 'watch-crypto');
  assert.deepEqual(hit.events.map(e => e.period), ['2h']);
  assert.deepEqual(hit.events.map(unusualEventLabel), ['Bajada inusual 2h -2.40%']);
  assert.equal(hit.events[0].profile, 'watch-crypto');
});

test('D06: el modo apagado conserva las ventanas y la dirección solo filtra eventos, sin ocultar datos', () => {
  const windows: UnusualWindow[] = [
    { period: '1m', change: 2.5, ratio: 1.25, direction: 'up', unusual: true, threshold: 2, typical: 0, samples: 1, profile: 'crypto' },
    { period: '15m', change: -3, ratio: 1.5, direction: 'down', unusual: true, threshold: 3, typical: 0, samples: 96, profile: 'crypto' },
  ];
  const reading: UnusualReading = { windows, events: [...windows], maxRatio: 1.5, profile: 'crypto' };
  assert.deepEqual(unusualForMode(reading, 'up')!.events.map(e => e.period), ['1m']);
  assert.deepEqual(unusualForMode(reading, 'down')!.events.map(e => e.period), ['15m']);
  const off = unusualForMode(reading, 'off')!;
  assert.equal(off.events.length, 0);
  assert.deepEqual(off.windows, windows, 'apagar avisos no borra las ventanas que muestra la columna');
  assert.equal(reading.windows.length, 2);
  assert.equal(reading.events.length, 2);
});
