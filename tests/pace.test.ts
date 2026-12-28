import test from 'node:test';
import assert from 'node:assert/strict';
import { appendPrice, closedMinutePace, measurePace, type PriceSample } from '../src/utils/pace';
import { MovementAlerts } from '../src/utils/movementAlerts';
import type { Candle } from '../src/utils/analysis';

const MINUTE = 60_000;
const near = (actual: number | undefined, expected: number, epsilon = 1e-9) => {
  assert.ok(actual !== undefined && Math.abs(actual - expected) < epsilon, `esperado ${expected}, recibido ${actual}`);
};
function candle(time: number, open: number, close: number, high = Math.max(open, close) + 0.5, low = Math.min(open, close) - 0.5, quoteVolume = 1000, buyQuoteVolume = 600): Candle {
  return { time, closeTime: time + MINUTE - 1, open, high, low, close, volume: 10, quoteVolume, buyQuoteVolume };
}

test('D03: closedMinutePace fija seis velas cerradas y cinco tramos cierre-cierre como denominador', () => {
  // base es el inicio del minuto en curso; las velas cerradas terminan en base - 1.
  const base = 1_800_000_000_000;
  const now = base + 500;
  // Seis velas de 1 minuto: la primera abre en 100 y la sexta cierra en 104 (6 minutos de duración).
  // Tramos cierre-cierre: |102-101| + |101-102| + |103-101| + |102-103| + |104-102| = 7.
  const closes = [101, 102, 101, 103, 102, 104];
  const closesToCloses = Math.abs(102 - 101) + Math.abs(101 - 102) + Math.abs(103 - 101) + Math.abs(102 - 103) + Math.abs(104 - 102);
  assert.equal(closesToCloses, 7);
  const candles = [
    candle(base - 6 * MINUTE, 100, closes[0]),
    candle(base - 5 * MINUTE, closes[0], closes[1]),
    candle(base - 4 * MINUTE, closes[1], closes[2]),
    candle(base - 3 * MINUTE, closes[2], closes[3]),
    candle(base - 2 * MINUTE, closes[3], closes[4]),
    candle(base - 1 * MINUTE, closes[4], closes[5], 105, 100, 2000, 1200),
  ];
  const pace = closedMinutePace(candles, now);
  assert.ok(pace);
  assert.equal(pace.closedMinute, true);
  assert.equal(pace.updatedAt, base - 1);
  assert.equal(pace.label, 'Muy rápido');
  near(pace.range, 5);
  near(pace.net, (104 / 102 - 1) * 100);
  near(pace.trendNet, (104 / 100 - 1) * 100);
  // Eficiencia = |cierre sexta − apertura primera| / suma de los cinco tramos cierre-cierre.
  near(pace.efficiency, Math.min(1, Math.abs(104 - 100) / closesToCloses));
  assert.equal(pace.direction, 'up');
  assert.equal(pace.buyerRatio, 60);
  assert.equal(pace.relativeVolume, undefined);
  // Duración real del tramo de tendencia: apertura de la primera (base-6m) a cierre de la sexta (base-1).
  assert.equal(candles.at(-1)!.closeTime + 1 - candles[0].time, 6 * MINUTE);
});

test('D03: closedMinutePace con menos de seis velas usa el neto del minuto como tendencia y descarta datos vencidos', () => {
  const base = 1_800_000_000_000;
  const now = base + 500;
  const five = [
    candle(base - 5 * MINUTE, 100, 100.1),
    candle(base - 4 * MINUTE, 100.1, 100.2),
    candle(base - 3 * MINUTE, 100.2, 100.15),
    candle(base - 2 * MINUTE, 100.15, 100.3),
    candle(base - 1 * MINUTE, 100.3, 100.2),
  ];
  const pace = closedMinutePace(five, now);
  assert.ok(pace);
  assert.equal(pace.trendNet, pace.net);
  // Sin seis velas, la tendencia usa las disponibles (5): neto cae al neto del minuto y la
  // eficiencia usa ese mismo tramo parcial (4 saltos cierre-cierre, apertura de la primera a cierre de la última).
  near(pace.efficiency, Math.abs(100.2 - 100) / (Math.abs(100.2 - 100.1) + Math.abs(100.15 - 100.2) + Math.abs(100.3 - 100.15) + Math.abs(100.2 - 100.3)));
  assert.equal(closedMinutePace(five, base + 120_501), undefined, 'más de 120 s desde el cierre');
  const broken = [...five.slice(0, -1), { ...five.at(-1)!, closeTime: five.at(-1)!.time + 1000 }];
  assert.equal(closedMinutePace(broken, now), undefined, 'vela de 1 minuto incompleta');
});

type Quote = { at: number; price: number };
// Simula la evaluación por segundo de useMarketScanner: measurePace sobre las muestras
// observadas y MovementAlerts con esa lectura (no con el minuto cerrado).
function simulateMovement(quotes: Quote[], fromSecond: number, toSecond: number) {
  const t0 = 1_800_000_000_000;
  const tracker = new MovementAlerts();
  const alerts: number[] = [];
  let samples: PriceSample[] = [];
  let index = 0;
  for (let second = fromSecond; second <= toSecond; second++) {
    const now = t0 + second * 1000;
    while (index < quotes.length && quotes[index].at <= second) {
      const quote = quotes[index++];
      samples = appendPrice(samples, t0 + quote.at * 1000, quote.price, t0 + quote.at * 1000);
    }
    const pace = measurePace(samples, now);
    if (tracker.update('dips', [{ symbol: 'AAAUSDT', pace }], now).length) alerts.push(second);
  }
  return alerts;
}

const flatUntil = (lastSecond: number, price = 100) => {
  const quotes: Quote[] = [];
  for (let at = 0; at <= lastSecond; at += 5) quotes.push({ at, price });
  return quotes;
};

test('D03: movimiento observado avisa una sola vez a los 10 s con muestra nueva (cotizaciones cada 5 s)', () => {
  const quotes = [...flatUntil(55), { at: 60, price: 100.6 }, { at: 65, price: 100.6 }, { at: 70, price: 100.6 }];
  assert.deepEqual(simulateMovement(quotes, 0, 90), [70]);
});

test('D03: sin muestra nueva o con hueco superior a 15 s no hay aviso de movimiento observado', () => {
  // Solo llega 100,6 en t=60; aunque el rango siga siendo 0,6 %, no hay otra marca creciente.
  assert.deepEqual(simulateMovement([...flatUntil(55), { at: 60, price: 100.6 }], 0, 90), []);
  // Con 100,6 en 60, 65 y 70 el aviso llega a los 70; si luego hay un hueco de 35 s, no se repite.
  const gapped = [...flatUntil(55), { at: 60, price: 100.6 }, { at: 65, price: 100.6 }, { at: 70, price: 100.6 }, { at: 100, price: 100.6 }];
  assert.deepEqual(simulateMovement(gapped, 0, 130), [70]);
});

test('D03: rearme por debajo de 0,35 % y pausa de 5 min entre avisos observados', () => {
  // Primer aviso en 70 s. El precio vuelve a 100 hasta que el rango cae bajo 0,35 % (rearma).
  // Un segundo impulso comienza en 345 s; la pausa de 5 min bloquea hasta 370 s.
  const quotes: Quote[] = [...flatUntil(55), { at: 60, price: 100.6 }, { at: 65, price: 100.6 }, { at: 70, price: 100.6 }, { at: 75, price: 100.6 }];
  for (let at = 80; at <= 340; at += 5) quotes.push({ at, price: 100 });
  for (let at = 345; at <= 375; at += 5) quotes.push({ at, price: 100.6 });
  assert.deepEqual(simulateMovement(quotes, 0, 380), [70, 370]);
  // Sin bajar de 0,35 % no se rearma: aunque pase la pausa, no hay segundo aviso.
  const noRearm: Quote[] = [...flatUntil(55), { at: 60, price: 100.6 }, { at: 65, price: 100.6 }];
  for (let at = 70; at <= 400; at += 5) noRearm.push({ at, price: 100.6 });
  assert.deepEqual(simulateMovement(noRearm, 0, 400), [70]);
});

test('D03: un minuto cerrado inalterado no impide la alerta observada', () => {
  const base = 1_800_000_000_000;
  const frozenCandles = [
    candle(base - 6 * MINUTE, 100, 100.05, 100.12, 99.98), candle(base - 5 * MINUTE, 100.05, 100.1, 100.12, 99.98),
    candle(base - 4 * MINUTE, 100.1, 100.05, 100.12, 99.98), candle(base - 3 * MINUTE, 100.05, 100.1, 100.12, 99.98),
    candle(base - 2 * MINUTE, 100.1, 100.05, 100.12, 99.98), candle(base - 1 * MINUTE, 100.05, 100.08, 100.12, 99.98),
  ];
  const before = closedMinutePace(frozenCandles, base + 500);
  const after = closedMinutePace(frozenCandles, base + 2500);
  assert.ok(before && before.range !== undefined && before.range < 0.35);
  assert.deepEqual(before, after, 'el minuto cerrado no cambia entre evaluaciones');
  const closedTracker = new MovementAlerts();
  assert.deepEqual(closedTracker.update('dips', [{ symbol: 'AAAUSDT', pace: before }], base + 500), []);
  assert.deepEqual(closedTracker.update('dips', [{ symbol: 'AAAUSDT', pace: after }], base + 11_500), []);
  // El detector recibe la lectura observada (movimiento real), no el minuto cerrado congelado.
  const quotes = [...flatUntil(55), { at: 60, price: 100.6 }, { at: 65, price: 100.6 }, { at: 70, price: 100.6 }];
  assert.deepEqual(simulateMovement(quotes, 0, 90), [70]);
});
