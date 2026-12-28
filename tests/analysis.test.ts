import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, calendarStart, evaluateSignal, hasValidCandleValues, historicalLows, matchingLows, parseCandles, percentChange, rollingBase, sampledBase, rsiWilder, validateCandleTimes, type Candle } from '../src/utils/analysis';
import { simulateSpot } from '../src/utils/simulation';
import { processBinanceTicker } from '../src/utils/binance';
import { formatPercent, signalForCoin, triggeredMetrics } from '../src/utils/scanner';
import type { BinanceTicker } from '../src/types';
import { retainRows } from '../src/utils/retention';
import { entryPlan } from '../src/utils/entry';
import { isExchangeAsset } from '../src/utils/assets';
import { appendPrice, measurePace, type PriceSample } from '../src/utils/pace';
import { ConfirmationAlerts } from '../src/utils/confirmationAlerts';
import { MovementAlerts } from '../src/utils/movementAlerts';
import { priceRanges } from '../src/utils/priceRange';
import { retentionMarketForUnusual } from '../src/utils/unusualTable';

test('secondary unusual retention cannot keep a row that matches the principal filter or is pinned',()=>{
  const market=['AAAUSDT','BBBUSDT','CCCUSDT'].map(symbol=>({...processBinanceTicker({...ticker,symbol}),isUnusualWatch:true}));
  const secondary=retentionMarketForUnusual(market,[market[0]],['BBBUSDT']);
  assert.deepEqual(secondary.map(c=>c.symbol),['CCCUSDT']);
  assert.equal(secondary[0].isPinned,false);
  assert.equal(secondary[0].isOutsideFilter,true);
  const previous=retainRows(new Map(),[market[0]],market,now).book;
  assert.equal(retainRows(previous,[],secondary,now+1000).rows.some(c=>c.symbol==='AAAUSDT'),false);
});

test('shorter historical lows have independent complete periods and calendar month boundaries',()=>{
  const now=Date.UTC(2026,9,11,12),today=Math.floor(now/DAY)*DAY;
  const bars=candles(370,today-369*DAY,DAY).map(bar=>({...bar,low:100,open:110,close:110,high:120}));
  const history=historicalLows(bars,103,now);
  assert.equal(history.windows['14d']?.start,today-13*DAY);
  assert.equal(history.windows['14d']?.days,14);
  assert.equal(history.windows['1m']?.start,calendarStart(now,1));
  assert.equal(history.windows['2m']?.start,calendarStart(now,2));
  assert.deepEqual(matchingLows(history,['14d','1m','2m'],3),['14d','1m','2m']);
  const short=historicalLows(bars.slice(-14),103,now);
  assert.deepEqual(matchingLows(short,['14d','1m','2m'],3),['14d']);
  assert.equal(historicalLows(bars.slice(-13),103,now).windows['14d']?.complete,false);
});

test('price range reports width, position, zones, breakouts and rejects gaps or stale sources',()=>{
  const now=Date.UTC(2026,9,11,12),fast=candles(320,now-319*300000).map(bar=>({...bar,low:100,high:103}));
  const hourly=candles(340,now-339*3600000,3600000).map(bar=>({...bar,low:90,high:110}));
  const bars={fast,hourly};
  const low=priceRanges(bars,100.3,now,now)['4h']!;
  assert.ok(Math.abs(low.widthPct-3)<1e-9);assert.ok(Math.abs(low.positionPct!-10)<1e-9);assert.equal(low.zone,'Baja');
  assert.equal(priceRanges(bars,101.5,now,now)['8h']?.zone,'Media');
  assert.equal(priceRanges(bars,102.9,now,now)['4h']?.zone,'Alta');
  assert.equal(priceRanges(bars,104,now,now)['4h']?.zone,'Sobre el rango');
  assert.equal(priceRanges(bars,99,now,now)['4h']?.zone,'Bajo el rango');
  assert.equal(priceRanges(bars,100,now,now)['2d']?.low,90);
  assert.equal(priceRanges(bars,100,now,now)['14d']?.high,110);
  assert.equal(priceRanges({...bars,fast:fast.filter((_,i)=>i!==310)},100,now,now)['4h'],undefined);
  assert.deepEqual(priceRanges(bars,100,now,now-180001),{});
  assert.equal(priceRanges({fast:fast.map(bar=>({...bar,low:100,high:100}))},100,now,now)['4h']?.zone,'Sin amplitud');
});

export function candles(count: number, start: number, interval = 300_000, direction = 1): Candle[] {
  return Array.from({ length: count }, (_, i) => { const price = 100 + i * direction * 0.1; return { time: start + i * interval, closeTime: start + (i + 1) * interval - 1, open: price, high: price + 0.4, low: price - 0.4, close: price + direction * 0.1, volume: 10, quoteVolume: 1000, buyQuoteVolume: direction > 0 ? 650 : 350 }; });
}
const now = Date.UTC(2026, 8, 8, 12);
const ticker = { symbol: 'BTCUSDT', lastPrice: '100', priceChangePercent: '0', highPrice: '120', lowPrice: '90', quoteVolume: '1000000', volume: '10000', closeTime: now, count: 10, isSpot: true } as BinanceTicker;

test('movement alarms require a measured fast episode, ten seconds and another observation', () => {
  const tracker = new MovementAlerts();
  const row = (range: number | undefined, at: number) => [{ symbol: 'BTCUSDT', pace: { label: '', range, updatedAt: at, reason: '' } }];
  assert.deepEqual(tracker.update('dips', row(undefined, now), now), []);
  assert.deepEqual(tracker.update('dips', row(0.2, now + 1000), now + 1000), []);
  assert.deepEqual(tracker.update('dips', row(0.5, now + 2000), now + 2000), []);
  assert.deepEqual(tracker.update('dips', row(0.7, now + 2000), now + 12_000), []);
  assert.deepEqual(tracker.update('dips', row(0.7, now + 13_000), now + 13_000), ['BTCUSDT']);
  assert.deepEqual(tracker.update('dips', row(2, now + 400_000), now + 400_000), []);
  tracker.update('dips', row(0.49, now + 401_000), now + 401_000);
  assert.deepEqual(tracker.update('dips', row(0.8, now + 420_000), now + 420_000), []);
  tracker.update('dips', row(0.3, now + 421_000), now + 421_000);
  tracker.update('dips', row(0.6, now + 422_000), now + 422_000);
  assert.deepEqual(tracker.update('dips', row(0.9, now + 433_000), now + 433_000), ['BTCUSDT']);
});

test('movement alarms cancel pending episodes on stale data, removal and module switch, and enforce cooldown', () => {
  const row = (at: number, range = 1) => [{ symbol: 'BTCUSDT', pace: { label: 'Rápido', range, updatedAt: at, reason: '' } }];
  for (const interruption of ['stale', 'removed', 'module']) {
    const tracker = new MovementAlerts();
    tracker.update('dips', row(now), now);
    if (interruption === 'stale') tracker.update('dips', row(now), now + 20_000);
    if (interruption === 'removed') tracker.update('dips', [], now + 1000);
    if (interruption === 'module') tracker.update('pumps', [], now + 1000);
    assert.deepEqual(tracker.update('dips', row(now + 21_000), now + 21_000), []);
  }
  const tracker = new MovementAlerts();
  tracker.update('dips', row(now), now);
  assert.deepEqual(tracker.update('dips', row(now + 11_000), now + 11_000), ['BTCUSDT']);
  tracker.update('dips', row(now + 12_000, 0.2), now + 12_000);
  tracker.update('dips', row(now + 13_000), now + 13_000);
  assert.deepEqual(tracker.update('dips', row(now + 24_000), now + 24_000), []);
});

test('pace uses an observed minute and distinguishes net direction from back-and-forth motion', () => {
  const series = (prices: number[]): PriceSample[] => prices.map((p, i) => [now - 60_000 + i * 10_000, p]);
  assert.equal(measurePace(series([100, 100, 100, 100, 100, 100, 100]), now).label, 'Lento');
  const choppy = measurePace(series([100, 100.2, 101, 100.8, 100.3, 100.1, 100]), now);
  assert.equal(choppy.label, 'Rápido'); assert.equal(choppy.net, 0); assert.equal(choppy.direction, 'sideways');
  const drop = measurePace(series([100, 100, 99.9, 99.8, 99.5, 99.1, 99]), now);
  assert.equal(drop.direction, 'down'); assert.equal(drop.label, 'Rápido');
  assert.equal(measurePace(series([100, 100, 100, 100, 100, 100, 100.1]), now).label, 'Moderado');
});

test('pace rejects partial, stale, future, duplicate and gapped observations', () => {
  assert.equal(measurePace([[now, 100]], now).label, 'Midiendo');
  assert.equal(measurePace([[now - 61_000, 100], [now - 30_000, 101], [now, 102]], now).label, 'Sin datos');
  assert.equal(measurePace([[now - 20_000, 100]], now).label, 'Sin datos');
  const start: PriceSample[] = [[now - 1000, 100]];
  for (const [time, price] of [[now - 2000, 102], [now - 1000, 102], [now + 100, 102], [now, 0], [now, NaN]]) assert.deepEqual(appendPrice(start, time, price, now), start);
  assert.equal(appendPrice(start, now, 100.1, now).length, 2);
});

test('pinned rows remain indefinitely, disappear on unpin outside filter and cannot preserve delisted pairs', () => {
  const coin = { ...processBinanceTicker(ticker), isPinned: true, isOutsideFilter: true };
  const entered = retainRows(new Map(), [coin], [coin], now);
  const later = retainRows(entered.book, [coin], [coin], now + 600_000);
  assert.equal(later.rows.length, 1); assert.equal(later.rows[0].isRetainedInTable, false);
  assert.equal(retainRows(later.book, [], [{ ...coin, isPinned: false }], now + 600_001).rows.length, 0);
  assert.equal(retainRows(later.book, [], [], now + 600_001).rows.length, 0);
});

test('confirmation alerts require an observed transition, persistence, fresh updates and new candles', () => {
  const tracker = new ConfirmationAlerts();
  const row = { symbol: 'BTCUSDT', confirmed: true, available: true, priceTime: now, candleTime: now - 1000 };
  assert.deepEqual(tracker.update('dips', [row], now), []);
  assert.deepEqual(tracker.update('dips', [{ ...row, priceTime: now + 15_000 }], now + 15_000), []);
  tracker.update('dips', [{ ...row, confirmed: false }], now + 16_000);
  tracker.update('dips', [row], now + 17_000);
  assert.deepEqual(tracker.update('dips', [row], now + 28_000), []);
  assert.deepEqual(tracker.update('dips', [{ ...row, priceTime: now + 29_000 }], now + 29_000), ['BTCUSDT']);
  assert.deepEqual(tracker.update('dips', [{ ...row, priceTime: now + 40_000 }], now + 40_000), []);
  tracker.update('dips', [{ ...row, confirmed: false }], now + 350_000);
  tracker.update('dips', [{ ...row, priceTime: now + 351_000 }], now + 351_000);
  assert.deepEqual(tracker.update('dips', [{ ...row, priceTime: now + 370_000 }], now + 370_000), []);
  assert.deepEqual(tracker.update('dips', [{ ...row, candleTime: now + 300_000, priceTime: now + 371_000 }], now + 371_000), ['BTCUSDT']);
});

test('inactive modules, absent symbols and unavailable data reset confirmation candidates', () => {
  const row = { symbol: 'BTCUSDT', confirmed: false, available: true, priceTime: now, candleTime: now - 1000 };
  for (const interruption of ['module', 'missing', 'stale']) {
    const tracker = new ConfirmationAlerts();
    tracker.update('dips', [row], now); tracker.update('dips', [{ ...row, confirmed: true }], now + 1);
    if (interruption === 'module') tracker.update('pumps', [], now + 2);
    if (interruption === 'missing') tracker.update('dips', [], now + 2);
    if (interruption === 'stale') tracker.update('dips', [{ ...row, available: false }], now + 2);
    assert.deepEqual(tracker.update('dips', [{ ...row, confirmed: true, priceTime: now + 20_000 }], now + 20_000), []);
  }
});

test('retention lasts exactly 120 seconds after exit, updates live values and never extends itself', () => {
  const coin = processBinanceTicker(ticker);
  const entered = retainRows(new Map(), [coin], [coin], now);
  const exit = retainRows(entered.book, [], [{ ...coin, lastPrice: 102 }], now + 10_000);
  assert.equal(exit.rows[0].secondsRemainingInRetention, 120);
  assert.equal(exit.rows[0].lastPrice, 102);
  assert.equal(exit.rows[0].isRetainedInTable, true);
  assert.deepEqual(exit.rows[0].triggeredMetrics, []);
  const later = retainRows(exit.book, [], [{ ...coin, lastPrice: 103 }], now + 129_000);
  assert.equal(later.rows[0].secondsRemainingInRetention, 1);
  assert.equal(later.rows[0].lastPrice, 103);
  assert.equal(retainRows(later.book, [], [coin], now + 130_000).rows.length, 0);
  assert.equal(retainRows(later.book, [], [], now + 129_500).rows.length, 0);
  assert.equal(retainRows(new Map(), [], [coin], now).rows.length, 0);
});

test('reentry cancels pending exit and a later exit starts a new full countdown', () => {
  const coin = processBinanceTicker(ticker);
  const entered = retainRows(new Map(), [coin], [coin], now);
  const exit = retainRows(entered.book, [], [coin], now + 1000);
  const back = retainRows(exit.book, [coin], [coin], now + 5000);
  assert.equal(back.rows[0].isRetainedInTable, false);
  assert.equal(back.rows[0].tableRetainedUntil, undefined);
  const nextExit = retainRows(back.book, [], [coin], now + 10_000);
  assert.equal(nextExit.rows[0].tableRetainedUntil, now + 130_000);
});

function entryCoin() {
  return { ...processBinanceTicker(ticker), priceUpdatedAt: now, analysisUpdatedAt: now,
    technical: { status: 'recovering' as const, updatedAt: now - 1000, reasons: [], support: 95, resistance: 101, atr: 2, lastClose: 100, ema20: 99, relativeVolume: 1.5, buyerRatio: 60 } };
}

test('entry levels give both directions and anchor to closed-candle levels, not moving prices', () => {
  const c = entryCoin();
  const plan = entryPlan(c, 'dips', [], now);
  assert.equal(plan.confirmed, false);
  assert.equal(plan.levels[0].price, 101.2);
  assert.ok(plan.levels[0].distance > 0);
  assert.equal(plan.levels[1].price, 95);
  assert.ok(plan.levels[1].distance < 0);
  assert.equal(entryPlan({ ...c, lastPrice: 100.5 }, 'dips', [], now).levels[0].price, 101.2);
  assert.equal(entryPlan({ ...c, lastPrice: 94 }, 'dips', [], now).levels[0].price, 95.2);
});

test('live wicks, weak participation, stale data and extended moves cannot confirm entry', () => {
  const c = entryCoin();
  const closed = { ...c, lastPrice: 102, technical: { ...c.technical, lastClose: 102 } };
  assert.equal(entryPlan({ ...c, lastPrice: 102 }, 'pumps', [], now).confirmed, false);
  assert.equal(entryPlan(closed, 'pumps', [], now).confirmed, true);
  assert.equal(entryPlan({ ...closed, lastPrice: 100 }, 'pumps', [], now).confirmed, false);
  assert.equal(entryPlan({ ...closed, lastPrice: 110 }, 'pumps', [], now).confirmed, false);
  for (const patch of [{ relativeVolume: 1.1 }, { buyerRatio: 54 }]) {
    assert.equal(entryPlan({ ...closed, technical: { ...closed.technical, ...patch } }, 'pumps', [], now).confirmed, false);
  }
  assert.equal(entryPlan(closed, 'bottoms', ['3m'], now).confirmed, false);
  assert.equal(entryPlan({ ...closed, isRetainedInTable: true }, 'dips', [], now).confirmed, true);
  assert.equal(entryPlan({ ...closed, isRetainedInTable: true }, 'dips', [], now + 31_000).confirmed, false);
  assert.equal(entryPlan(closed, 'dips', [], now + 31_000).levels.length, 0);
  assert.equal(entryPlan({ ...closed, technical: { ...closed.technical, atr: NaN } }, 'dips', [], now).levels.length, 0);
});

test('stable/fiat exclusion matches exact base assets and preserves governance and volatile assets', () => {
  for (const asset of ['U', 'USDC', 'USD1', 'RLUSD', 'FDUSD', 'EUR', 'USDT', 'eur']) assert.equal(isExchangeAsset(asset), true);
  for (const asset of ['BTC', 'ETH', 'USUAL', 'JUP', 'UNI', 'PENDLE']) assert.equal(isExchangeAsset(asset), false);
});

test('percentages use the appropriate denominator, preserve zero and large real moves', () => {
  assert.ok(Math.abs(percentChange(105, 100) - 5) < 1e-10);
  assert.equal(percentChange(200, 100), 100);
  assert.equal(percentChange(5, 100), -95);
  assert.equal(percentChange(100, 100), 0);
  assert.ok(Number.isNaN(percentChange(0, 0)));
  assert.equal(formatPercent(NaN), '—'); assert.equal(formatPercent(-0.00001), '-0.000010%');
});
test('ticker updates do not freeze 24h, reject legitimate zero or invent absent timeframes', () => {
  const previous = processBinanceTicker({ ...ticker, priceChangePercent: '20', basePrice15m: 100 });
  const current = processBinanceTicker(ticker, undefined, previous);
  assert.equal(current.priceChange24h, 0); assert.equal(current.priceChange15m, 0);
  const missing = processBinanceTicker(ticker);
  assert.ok(Number.isNaN(missing.priceChange15m));
  assert.equal(missing.reboundProbability, undefined);
  assert.equal(processBinanceTicker({ ...ticker, lastPrice: '250', highPrice: '250', basePrice15m: 100 }).priceChange15m, 150);
});
test('rolling baseline never samples the future or accepts too short a history', () => {
  const bars = candles(160, now - 160 * 300_000);
  assert.equal(rollingBase(bars, now, 15, 300_000), bars[156].close);
  assert.equal(rollingBase(bars, now, 900, 300_000), undefined);
  assert.equal(rollingBase(bars.slice(0, 100), now, 15, 300_000), undefined);
});
test('RSI handles no losses, no gains, flat and insufficient samples', () => {
  assert.equal(rsiWilder(Array.from({ length: 20 }, (_, i) => 100 + i)), 100);
  assert.equal(rsiWilder(Array.from({ length: 20 }, (_, i) => 100 - i)), 0);
  assert.equal(rsiWilder(Array(20).fill(100)), 50);
  assert.equal(rsiWilder([100, 101]), undefined);
});
test('open candles cannot improve a signal; absent, gapped and stale data give no score', () => {
  const bars = candles(80, now - 80 * 300_000);
  const before = evaluateSignal(bars, now, 'dips');
  const open = { ...bars.at(-1)!, time: now, closeTime: now + 299_999, close: 500, high: 500, buyQuoteVolume: 1000 };
  assert.deepEqual(evaluateSignal([...bars, open], now, 'dips'), before);
  assert.equal(evaluateSignal(bars.slice(0, 20), now, 'dips').score, undefined);
  assert.equal(evaluateSignal(bars.filter((_, i) => i !== 65), now, 'dips').score, undefined);
  assert.equal(evaluateSignal(bars, now + 900_000, 'dips').score, undefined);
});
test('falling knife, overbought rally and empty volume are not confident rebounds', () => {
  const falling = candles(80, now - 80 * 300_000, 300_000, -1);
  const signal = evaluateSignal(falling, now, 'bottoms');
  assert.notEqual(signal.status, 'recovering'); assert.ok(signal.risk! >= 60);
  assert.equal(evaluateSignal(falling.map(k => ({ ...k, quoteVolume: 0, buyQuoteVolume: 0 })), now, 'pumps').score, undefined);
  const rally = evaluateSignal(candles(80, now - 80 * 300_000), now, 'pumps');
  assert.ok(rally.reasons.some(r => r.includes('agotamiento')));
  assert.notEqual(signal.risk, 100 - signal.score!);
});
test('calendar months clamp day at month ends, include leap years and use UTC', () => {
  assert.equal(calendarStart(Date.UTC(2024, 4, 31, 23), 3), Date.UTC(2024, 1, 29));
  assert.equal(calendarStart(Date.UTC(2025, 4, 31, 23), 3), Date.UTC(2025, 1, 28));
  assert.equal(calendarStart(Date.UTC(2024, 1, 29), 12), Date.UTC(2023, 1, 28));
});
test('lows require complete history for each window and apply inclusive unrounded OR filters', () => {
  const today = Math.floor(now / DAY) * DAY;
  const bars = candles(370, today - 369 * DAY, DAY).map(k => ({ ...k, low: 100, open: 110, close: 110, high: 120 }));
  const history = historicalLows(bars, 105, now);
  assert.deepEqual(matchingLows(history, ['3m', '6m', '12m'], 5), ['3m', '6m', '12m']);
  assert.deepEqual(matchingLows(historicalLows(bars, 105.004, now), ['3m'], 5), []);
  assert.deepEqual(matchingLows(historicalLows(bars, 100, now), ['12m'], 0), ['12m']);
  assert.deepEqual(matchingLows(historicalLows(bars.slice(-110), 105, now), ['3m', '6m', '12m'], 5), ['3m']);
  assert.equal(historicalLows(bars.filter((_, i) => i !== 360), 105, now).windows['3m']!.complete, false);
  const broken = historicalLows(bars, 90, now).windows['12m']!;
  assert.equal(broken.low, 90); assert.equal(broken.distance, 0); assert.equal(broken.broken, true);
});
test('only selected timeframes trigger; missing timeframes cannot produce alerts', () => {
  const coin = processBinanceTicker({ ...ticker, priceChangePercent: '50', basePrice15m: 100 });
  assert.deepEqual(triggeredMetrics(coin, ['15mChange'], 5, 'pumps'), []);
  assert.deepEqual(triggeredMetrics(coin, ['24hChange'], 5, 'pumps'), ['24hChange']);
  assert.deepEqual(triggeredMetrics(coin, ['7dChange'], 5, 'pumps'), []);
  assert.deepEqual(triggeredMetrics(coin, ['24hChange'], NaN, 'pumps'), []);
});
test('signals expire separately from price and live support breaks invalidate prior strength', () => {
  const coin = processBinanceTicker(ticker);
  coin.technical = { score: 85, risk: 5, status: 'recovering', reasons: [], support: 101, updatedAt: now };
  coin.analysisUpdatedAt = now; coin.priceUpdatedAt = now;
  assert.equal(signalForCoin(coin, now).status, 'weak');
  coin.priceUpdatedAt = now + 181_000;
  assert.equal(signalForCoin(coin, now + 181_000).status, 'insufficient');
});
test('malformed, unsorted and impossible candles are rejected', () => {
  assert.throws(() => parseCandles({ code: -1 }));
  assert.throws(() => parseCandles([[0, '100', '90', '80', '110', '10', 99, 1000, 10, 5, 500]]));
  const raw = [0, '100', '110', '90', '105', '10', 99, 1000, 10, 5, 500];
  assert.throws(() => parseCandles([raw, raw]));
});

test('B05: parseCandles protege nulos, vacíos y ausentes antes de convertir, y admite volumen cero legítimo', () => {
  const valid = [0, '100', '110', '90', '105', '0', 299999, '0', 0, 0, '0', 0];
  const [candle] = parseCandles([valid], 300000);
  assert.equal(candle.time, 0); assert.equal(candle.closeTime, 299999);
  assert.equal(candle.volume, 0); assert.equal(candle.quoteVolume, 0); assert.equal(candle.buyQuoteVolume, 0);
  assert.equal(hasValidCandleValues(candle), true);
  assert.equal(hasValidCandleValues({ ...candle, quoteVolume: 1000, buyQuoteVolume: 1000.0005 }), true, 'toléranse redondeos mínimos de compra');

  for (const bad of [
    null, undefined, 'no-es-fila', {}, [],
    [0, '100', '110', '90', '105', '10', 299999, '1000', 1, 0],
    [0, '', '110', '90', '105', '10', 299999, '1000', 1, 0, 500],
    [0, '100', '110', '90', '105', '  ', 299999, '1000', 1, 0, 500],
    [0, '100', '110', '90', '105', '10', 299999, '', 1, 0, 500],
    [0, '100', '110', '90', '105', '10', 299999, '1000', 1, 0, null],
    [0, '100', '110', '90', '105', '10', 299999, '1000', 1, 0, true],
  ]) assert.throws(() => parseCandles([bad]), /Velas incompletas o incoherentes/);
  assert.throws(() => parseCandles([[0, '100', '110', '90', '105', '10', 299999, '1000', 1, 0, '1000.01']]), /Velas incompletas o incoherentes/);
  assert.throws(() => parseCandles([[0, '100', '110', '90', '105', '10', 299999, '1000', 1, 0, 500]], 60000), /Velas incompletas o incoherentes/);
  assert.equal(parseCandles([valid, [300000, '100', '110', '90', '105', '10', 599999, '1000', 1, 0, 500]], 300000).length, 2);
  assert.throws(() => parseCandles([valid, valid], 300000), /Velas duplicadas o desordenadas/);
});

test('B05: validateCandleTimes exige alineación, cierre exacto y orden cuando se conoce el intervalo', () => {
  const candle: Candle = { time: 300000, closeTime: 599999, open: 100, high: 110, low: 90, close: 105, volume: 10, quoteVolume: 1000, buyQuoteVolume: 500 };
  assert.doesNotThrow(() => validateCandleTimes([candle], 300000));
  assert.doesNotThrow(() => validateCandleTimes([candle]));
  assert.throws(() => validateCandleTimes([candle], 60000), /Velas incompletas o incoherentes/);
  assert.throws(() => validateCandleTimes([{ ...candle, time: 1, closeTime: 300000 }], 300000), /Velas incompletas o incoherentes/);
  assert.throws(() => validateCandleTimes([{ ...candle, closeTime: candle.time }]), /Tiempo de velas inválido/);
  assert.throws(() => validateCandleTimes([{ ...candle, time: -300000, closeTime: -1 }]), /Tiempo de velas inválido/);
  assert.throws(() => validateCandleTimes([{ ...candle, closeTime: 1.5 }]), /Tiempo de velas inválido/);
  assert.throws(() => validateCandleTimes([candle, candle]), /Velas duplicadas o desordenadas/);
  assert.throws(() => validateCandleTimes([candle, { ...candle, time: 0, closeTime: 299999 }]), /Velas duplicadas o desordenadas/);
  assert.throws(() => validateCandleTimes([candle], 0), /Intervalo de velas inválido/);
  assert.throws(() => validateCandleTimes([candle], 1.5), /Intervalo de velas inválido/);
});

test('live rolling samples advance their anchor as time passes', () => {
  const bars = candles(160, now - 160 * 300_000);
  const samples: Array<[number, number]> = bars.map(k => [k.closeTime, k.close]);
  assert.equal(sampledBase(samples, now, 15, 300_000), bars[156].close);
  assert.equal(sampledBase(samples, now + 300_000, 15, 300_000), bars[157].close);
  assert.equal(sampledBase(samples, now + 1_800_000, 15, 300_000), undefined);
});
test('simulation deducts both entry and exit costs and rejects invalid risk inputs', () => {
  const noCosts = simulateSpot(500, 100, 10, 5, 0)!;
  assert.equal(noCosts.quantity, 5); assert.ok(Math.abs(noCosts.profit - 50) < 1e-10); assert.equal(noCosts.loss, 25);
  const fees = simulateSpot(500, 100, 10, 5, 0.2)!;
  assert.ok(fees.quantity < 5); assert.ok(fees.profit < 50); assert.ok(fees.loss > 25);
  assert.ok(Math.abs(fees.quantity * 100 * 1.002 - 500) < 1e-10);
  assert.equal(simulateSpot(500, 0, 10, 5, 0.2), undefined);
  assert.equal(simulateSpot(500, 100, 10, 100, 0.2), undefined);
});
