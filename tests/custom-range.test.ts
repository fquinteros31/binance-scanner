import test from 'node:test';
import assert from 'node:assert/strict';
import { chileToUtc } from '../src/historical/time';
import { buildRangeReading, rangeDistance, rangeTimes, rangeValidation, type RangeSelection } from '../src/utils/customRange';
import type { Candle } from '../src/utils/analysis';

const SIZE = 5 * 60_000;
const base: RangeSelection = { version: 2, date: '2026-10-21', start: '09:30', end: '16:00', revision: 1 };
const start = Date.parse('2026-10-21T12:30:00Z'); // 09:30 en Chile (UTC-3)
const end = start + 4 * SIZE;
const bar = (index: number, low: number): Candle => ({
  time: start + index * SIZE, closeTime: start + index * SIZE + SIZE - 1,
  open: 100, high: 105, low, close: 101, volume: 1, quoteVolume: 100, buyQuoteVolume: 50,
});

test('B06: el rango se valida en hora de Chile, semiabierto y con horas alineadas a 5 min sin redondear', () => {
  const valid = rangeValidation(base);
  assert.equal(valid.error, undefined);
  assert.deepEqual(valid.times, { start: chileToUtc(base.date, '09:30'), end: chileToUtc(base.date, '16:00') });
  assert.equal(rangeTimes(base)?.end! - rangeTimes(base)?.start!, 6.5 * 3600_000);

  const oldVersion = rangeValidation({ ...base, version: 1 as unknown as 2 });
  assert.match(oldVersion.error ?? '', /formato anterior/);
  assert.equal(oldVersion.times, undefined);
  assert.equal(rangeTimes({ ...base, version: undefined as unknown as 2 }), undefined);

  for (const [change, pattern] of [
    [{ start: '09:32' }, /5 min.*no se redondea/],
    [{ end: '16:03' }, /5 min.*no se redondea/],
    [{ date: '2026-02-30' }, /fecha u hora no existe/],
    [{ start: '25:00' }, /fecha u hora no existe|horas válidas/],
    [{ end: '09:30' }, /posterior al inicio/],
    [{ start: '16:00', end: '09:30' }, /posterior al inicio/],
  ] as Array<[Partial<RangeSelection>, RegExp]>) {
    const result = rangeValidation({ ...base, ...change });
    assert.match(result.error ?? '', pattern, JSON.stringify(change));
    assert.equal(result.times, undefined);
    assert.equal(rangeTimes({ ...base, ...change }), undefined);
  }
});

test('B06: la lectura guarda mínimo y cobertura; la distancia se deriva del precio actual', () => {
  const now = end + 60_000;
  const reading = buildRangeReading([bar(0, 90), bar(1, 80), bar(2, 85), bar(3, 82)], start, end, now)!;
  assert.deepEqual(reading, { low: 80, at: start + SIZE, start, end, coverage: 'complete' });
  const at100 = rangeDistance(reading.low, 100)!, at104 = rangeDistance(reading.low, 104)!;
  assert.ok(Math.abs(at100 - 25) < 1e-9);
  assert.ok(Math.abs(at104 - 30) < 1e-9);
  assert.equal(rangeDistance(reading.low, undefined), undefined);
  assert.equal(rangeDistance(0, 100), undefined);
  assert.equal(rangeDistance(reading.low, 0), undefined);
});

test('B06: el intervalo es semiabierto, excluye la vela abierta y marca huecos como cobertura parcial', () => {
  const now = end + 60_000;
  // La vela que abre exactamente en end (con mínimo 50) no pertenece a [start, end).
  const withEnd = buildRangeReading([bar(0, 90), bar(1, 80), bar(2, 85), bar(3, 82), bar(4, 50)], start, end, now)!;
  assert.equal(withEnd.low, 80);
  assert.equal(withEnd.coverage, 'complete');

  // Con la vela 4 aún abierta y now dentro de su duración, tampoco se usa.
  const openNow = start + 4 * SIZE + 1000;
  const withOpen = buildRangeReading([bar(0, 90), bar(1, 80), bar(2, 85), bar(3, 82), bar(4, 10)], start, end, openNow)!;
  assert.equal(withOpen.low, 80);
  assert.equal(withOpen.coverage, 'complete');

  // Hueco central entre la primera y la última vela cerrada: parcial y no inventa la vela faltante.
  const gapped = buildRangeReading([bar(0, 90), bar(2, 85), bar(3, 82)], start, end, now)!;
  assert.equal(gapped.coverage, 'partial');
  assert.equal(gapped.low, 82);
  assert.equal(gapped.at, start + 3 * SIZE);

  // Faltan aperturas al final del tramo cerrado: tampoco hay cobertura completa.
  const truncated = buildRangeReading([bar(0, 90), bar(1, 80), bar(2, 85)], start, end, now)!;
  assert.equal(truncated.coverage, 'partial');
  assert.equal(truncated.low, 80);

  // Sin velas cerradas válidas no hay lectura; nunca se rellena con el precio ni con la vela abierta.
  assert.equal(buildRangeReading([bar(4, 10)], start, end, openNow), undefined);
  assert.equal(buildRangeReading([], start, end, now), undefined);
  assert.equal(buildRangeReading([bar(0, 80)], start, end, start + 1000), undefined);
});
