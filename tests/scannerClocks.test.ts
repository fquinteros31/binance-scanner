import assert from 'node:assert/strict';
import test from 'node:test';
import type { Candle } from '../src/utils/analysis';
import { closedCalculation } from '../src/utils/closedCalculation';
import { ScannerRowCache } from '../src/utils/scannerRow';
import type { ProcessedCoin } from '../src/types';

const candle = (time: number, close: number): Candle => ({ time, closeTime: time + 59999, open: close, high: close, low: close, close, volume: 1, quoteVolume: 1, buyQuoteVolume: 1 });

test('F06 closedCalculation invalida con dos velas del mismo timestamp y distinto valor', () => {
  let calls = 0;
  const first = candle(60_000, 100), second = candle(60_000, 101);
  const calculate = () => ++calls;
  assert.equal(closedCalculation([first], 'signal:dips:300000', calculate), 1);
  assert.equal(closedCalculation([first], 'signal:dips:300000', calculate), 1);
  assert.equal(closedCalculation([second], 'signal:dips:300000', calculate), 2);
  assert.equal(closedCalculation([first], 'signal:pumps:300000', calculate), 3);
  assert.equal(closedCalculation([first, second], 'signal:dips:300000', calculate), 4);
});

test('F06 ScannerRowCache reutiliza la fila si solo cambia otra moneda y respeta vigencia', () => {
  let built = 0;
  const cache = new ScannerRowCache();
  const row = (symbol: string): ProcessedCoin => ({ symbol, baseAsset: symbol.slice(0, -4), quoteAsset: 'USDT' } as ProcessedCoin);
  const rawA = { symbol: 'AAAUSDT' }, rawB = { symbol: 'BBBUSDT' };
  const stats = { mean: 0, stdDev: 5 };
  const a1 = cache.resolve('AAAUSDT', [rawA, stats, 1000], () => { built++; return row('AAAUSDT'); });
  const b1 = cache.resolve('BBBUSDT', [rawB, stats, 1000], () => { built++; return row('BBBUSDT'); });
  const a2 = cache.resolve('AAAUSDT', [rawA, stats, 1000], () => { built++; return row('AAAUSDT'); });
  assert.equal(a1, a2);
  assert.equal(built, 2);
  const b2 = cache.resolve('BBBUSDT', [{ symbol: 'BBBUSDT' }, stats, 1000], () => { built++; return row('BBBUSDT'); });
  assert.notEqual(b1, b2);
  const a3 = cache.resolve('AAAUSDT', [rawA, { mean: 0, stdDev: 0 }, 1000], () => { built++; return row('AAAUSDT'); });
  assert.notEqual(a1, a3);
  const a4 = cache.resolve('AAAUSDT', [rawA, stats, 15_000], () => { built++; return row('AAAUSDT'); });
  assert.notEqual(a3, a4);
  assert.equal(built, 5);
});
