import assert from 'node:assert/strict';
import test from 'node:test';
import type { Candle } from '../src/utils/analysis';
import { averageCustomDays, averageExtremeMinute, customQuerySummary, customWindows, filterCustomDays, shouldShowCustomRow, type CustomDay, type CustomDateConfig } from '../src/openMarkets/customDate';
import { DEFAULT_SECONDS_CHUNK_MS, fetchSecondBars } from '../src/openMarkets/customDateFetch';
import { evaluateNextWindow } from '../src/openMarkets/customForecast';
import { chileDate, chileOffset, chileTime, chileToUtc, chileWallInstants } from '../src/historical/time';

const config = (over: Partial<CustomDateConfig> = {}): CustomDateConfig => ({
  preset: 'single', date: '2026-10-19', fromDate: '2026-10-19', toDate: '2026-10-19', weekdaysOnly: false,
  startTime: '10:30', endTime: '13:30', live: false, secondsMode: false, durationSeconds: 60, ...over,
});

test('G05 filters combine both thresholds on the same day and hide starred rows without valid days', () => {
  const base = { start: 1, end: 2, quality: 'OK' as const };
  const dayA: CustomDay = { ...base, date: '2026-10-19', changePct: -1, lowPct: -4, recoveryPct: 1 };
  const dayB: CustomDay = { ...base, date: '2026-10-20', changePct: 3, lowPct: -2, recoveryPct: 3 };
  const dayC: CustomDay = { ...base, date: '2026-10-21', changePct: -1, lowPct: -4, recoveryPct: 3 };
  const filtered = filterCustomDays([dayA, dayB, dayC], -3, 2);
  assert.deepEqual(filtered.map(day => day.quality), ['FILTRADO', 'FILTRADO', 'OK']);
  const valid = filtered.filter(day => day.changePct !== undefined);
  assert.equal(valid.length, 1);
  assert.equal(valid[0].date, '2026-10-21');
  assert.equal(averageCustomDays(filtered).valid, 1);
  assert.equal(averageCustomDays(filtered).changePct, -1);
  assert.equal(averageCustomDays(filtered).lowPct, -4);
  assert.equal(filterCustomDays([dayA, dayB], -3, 2).some(day => day.changePct !== undefined), false);
  assert.equal(shouldShowCustomRow([dayA, dayB], -3, 2), false);
  assert.equal(shouldShowCustomRow([dayC], -3, 2), true);
  assert.equal(shouldShowCustomRow([dayA], 0, 0), true);
  assert.equal(shouldShowCustomRow([{ ...dayC, lowPct: -3 }], -3.1, 2), false);
  assert.equal(shouldShowCustomRow([{ ...dayC, recoveryPct: 2 }], -3, 2), true);
});

test('G05 seconds query summary reports dates, Chile hour, precision, offset and approximate size', () => {
  const day = customWindows(config({ preset: 'range', fromDate: '2026-10-19', toDate: '2026-10-20' }), chileToUtc('2026-10-21', '12:00'));
  assert.equal(day.length, 2);
  const summary = customQuerySummary(day);
  assert.deepEqual(summary.dates, ['19/10/2026', '20/10/2026']);
  assert.equal(summary.precision, '1m');
  assert.match(summary.hours, /^10:30–13:30$/);
  assert.equal(summary.approxBarsPerAsset, 362);
  assert.equal(summary.approxRequestsPerAsset, 2);
  assert.match(summary.label, /19\/10\/2026, 20\/10\/2026/);
  assert.match(summary.label, /precisión 1 min/);
  assert.match(summary.offset, /^UTC[−-]0[34]:00$/);

  const seconds = customQuerySummary(customWindows(config({ secondsMode: true, durationSeconds: 150 }), chileToUtc('2026-10-21', '12:00')));
  assert.equal(seconds.precision, '1s');
  assert.equal(seconds.approxBarsPerAsset, 150);
  assert.equal(seconds.approxRequestsPerAsset, 3);
  assert.match(seconds.hours, /10:30:00 \+ 150 s/);
  assert.match(seconds.label, /precisión 1 s/);
});

test('G05 Chile DST rejects nonexistent hours, identifies repeated-hour offsets and advances civil dates', () => {
  // 6 de septiembre de 2026: Chile salta de 00:00 a 01:00; 00:30 no existe.
  assert.deepEqual(chileWallInstants('2026-09-06', '00:30'), []);
  assert.throws(() => customWindows(config({ date: '2026-09-06', startTime: '00:30' }), chileToUtc('2026-09-07', '12:00')), /no existe en Chile/);
  // 4 de abril de 2026: la hora 23:30 ocurre dos veces (-03:00 y -04:00).
  const repeated = chileWallInstants('2026-04-04', '23:30');
  assert.equal(repeated.length, 2);
  const ascii = (value: string) => value.replace('−', '-');
  assert.deepEqual(repeated.map(chileOffset).map(ascii).sort(), ['UTC-03:00', 'UTC-04:00']);
  const chosen = chileToUtc('2026-04-04', '23:30');
  assert.ok(repeated.includes(chosen));
  assert.match(ascii(chileOffset(chosen)), /^UTC-0[34]:00$/);
  const repeatedWindows = customWindows(config({ date: '2026-04-04', startTime: '23:30', endTime: '23:59' }), chileToUtc('2026-04-05', '12:00'));
  assert.equal(repeatedWindows[0].start, chosen);
  assert.equal(chileOffset(repeatedWindows[0].start), chileOffset(chosen));
  // Los días civiles avanzan por calendario, no sumando 86.400.000 ms.
  const range = customWindows(config({ preset: 'range', fromDate: '2026-04-04', toDate: '2026-04-05', startTime: '10:30', endTime: '13:30' }), chileToUtc('2026-04-06', '12:00'));
  assert.equal(range.length, 2);
  assert.equal(chileDate(range[1].start), '2026-04-05');
  assert.equal(range[1].start - range[0].start, 25 * 3_600_000);
  assert.equal(ascii(chileOffset(range[0].start)), 'UTC-03:00');
  assert.equal(ascii(chileOffset(range[1].start)), 'UTC-04:00');
  const spring = customWindows(config({ preset: 'range', fromDate: '2026-09-05', toDate: '2026-09-06', startTime: '10:30', endTime: '13:30' }), chileToUtc('2026-09-07', '12:00'));
  assert.equal(spring[1].start - spring[0].start, 23 * 3_600_000);
  assert.equal(chileTime(spring[0].start, false), '10:30');
  assert.equal(chileTime(spring[1].start, false), '10:30');
  // El resumen informa el offset elegido para la hora civil.
  assert.match(customQuerySummary(repeatedWindows).offset, /^UTC[−-]0[34]:00$/);
});

test('G05 chunked seconds download reports progress, enforces memory cap and respects cancellation', async () => {
  const start = 1_700_000_000_000, end = start + 149_999;
  const calls: Array<[number, number]> = [];
  const progress: number[] = [];
  const fetcher = async (_symbol: string, _interval: string, from: number, to: number): Promise<Candle[]> => {
    calls.push([from, to]);
    const count = Math.floor((to - from + 1) / 1000);
    return Array.from({ length: count }, (_, index) => ({ time: from + index * 1000, closeTime: from + index * 1000 + 999, open: 1, high: 1, low: 0.9, close: 1, volume: 1, quoteVolume: 1, buyQuoteVolume: 0.5 } as Candle));
  };
  const bars = await fetchSecondBars('AAAUSDT', start, end, new AbortController().signal, {
    chunkMs: DEFAULT_SECONDS_CHUNK_MS,
    fetcher: fetcher as never,
    onProgress: item => progress.push(item.done),
  });
  assert.equal(bars.length, 150);
  assert.deepEqual(calls, [[start, start + 59_999], [start + 60_000, start + 119_999], [start + 120_000, end]]);
  assert.deepEqual(progress, [1, 2, 3]);

  const controller = new AbortController();
  await assert.rejects(() => fetchSecondBars('AAAUSDT', start, start + 61_000, controller.signal, {
    fetcher: (async () => { controller.abort(); return []; }) as never,
  }), /AbortError/);
  await assert.rejects(() => fetchSecondBars('AAAUSDT', start, start + 149_999, new AbortController().signal, {
    maxBars: 2,
    fetcher: (async () => [1, 2].map(() => ({ time: start, closeTime: start + 999, open: 1, high: 1, low: 1, close: 1, volume: 1, quoteVolume: 1, buyQuoteVolume: 1 } as Candle))) as never,
  }), /tope de memoria/);
});

test('G05 forecast uses only observable outcomes and truncating history at the analysis instant gives the same reading', () => {
  const dates = ['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02', '2026-10-05'];
  const returns = [1, -1, 0.1, 2, -2, 1];
  const days = dates.map((date, index) => ({ date, start: chileToUtc(date, '10:30'), end: chileToUtc(date, '13:30'), changePct: returns[index], quality: 'OK' as const }));
  const truncated = evaluateNextWindow(days);
  const future = [
    { ...days.at(-1)!, date: '2026-10-06', changePct: -100, quality: 'OK' as const },
    { ...days.at(-1)!, date: '2026-10-06', changePct: 100, quality: 'EN_CURSO' as const },
  ];
  const withFutureOutcomes = evaluateNextWindow(days, [...days, ...future]);
  assert.deepEqual(withFutureOutcomes.scores, truncated.scores);
  assert.equal(withFutureOutcomes.sample, truncated.sample);
  assert.equal(truncated.sample, 5);
  assert.equal(truncated.referenceDate, '2026-10-05');
  assert.equal(truncated.targetDate, '2026-10-06');
  // Un resultado posterior incompleto no entra como transición válida.
  const incompleteOutcome = evaluateNextWindow(days, [...days, { ...days.at(-1)!, date: '2026-10-06', quality: 'EN_CURSO' }]);
  assert.equal(incompleteOutcome.sample, truncated.sample);
  const duplicated = evaluateNextWindow([...days, { ...days.at(-1)!, changePct: 999 }]);
  assert.equal(duplicated.sample, truncated.sample);
});
