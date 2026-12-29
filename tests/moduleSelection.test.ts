import assert from 'node:assert/strict';
import test from 'node:test';
import type { ProcessedCoin } from '../src/types';
import { opportunityDefaults, type OpportunityConfig } from '../src/utils/opportunities';
import { evaluateModuleCoin, selectModuleCoins, type ModuleSelectorConfig } from '../src/utils/moduleSelection';

const NOW = Date.parse('2026-12-11T20:10:10Z');

const coin = (over: Record<string, unknown> = {}) => ({
  symbol: 'AAAUSDT', baseAsset: 'AAA', quoteAsset: 'USDT', lastPrice: 100,
  priceUpdatedAt: NOW - 1000, quoteVolume24h: 1_000_000,
  priceChangePercent: -8, priceChange1h: 1,
  ...over,
} as unknown as ProcessedCoin);

const config = (module: ModuleSelectorConfig['module'], over: Partial<ModuleSelectorConfig> = {}): ModuleSelectorConfig => ({
  module,
  now: NOW,
  minVolumeUSDT: 500_000,
  searchQuery: '',
  dips: { metrics: ['24hChange'], threshold: 5, onlyOversold: false, onlyRebounding: false },
  pumps: { metrics: ['24hChange'], threshold: 5 },
  bottoms: { timeframes: ['3m'], distance: 5, onlyRecovering: false },
  opportunities: { ...opportunityDefaults } as OpportunityConfig,
  pace: { min: 0.1, direction: 'both' },
  ...over,
});

const lowWindow = (low: number, distance: number, complete = true) => ({ low, distance, complete, start: NOW - 1000, time: NOW - 500, days: 1, broken: false });
const history = (windows: Record<string, ReturnType<typeof lowWindow>>, dailyStatus = 'insufficient') => ({
  windows,
  updatedAt: NOW,
  dailySignal: { status: dailyStatus, reasons: [], updatedAt: NOW },
});

test('G01 Caídas: umbral inclusivo, OR de períodos, volumen, frescura, estrella separada y datos faltantes', () => {
  const positive = selectModuleCoins([coin({ priceChangePercent: -5.5 })], config('dips'));
  assert.equal(positive.matches.length, 1);
  assert.ok(positive.reasons.AAAUSDT.some(reason => reason.includes('Volumen 24 h 1.000.000 USDT ≥ mínimo 500.000 USDT.')));
  assert.ok(positive.reasons.AAAUSDT.includes('Caída de -5.50% en 24 h (umbral -5%).'));

  const border = selectModuleCoins([coin({ priceChangePercent: -5 })], config('dips'));
  assert.equal(border.matches.length, 1, 'frontera -5 % con umbral 5 % coincide');

  const mixed = selectModuleCoins([coin({ priceChangePercent: -3, priceChange1h: -6 })], config('dips', {
    dips: { metrics: ['24hChange', '1hChange'], threshold: 5, onlyOversold: false, onlyRebounding: false },
  }));
  assert.equal(mixed.matches.length, 1);
  assert.ok(mixed.reasons.AAAUSDT.includes('Caída de -6.00% en 1 h (umbral -5%).'));
  assert.equal(mixed.matches[0]!.triggeredMetrics?.length, 1);

  const excluded = selectModuleCoins([coin({ symbol: 'BBBUSDT', priceChangePercent: -3, priceChange1h: 1 })], config('dips', {
    dips: { metrics: ['24hChange', '1hChange'], threshold: 5, onlyOversold: false, onlyRebounding: false },
  }));
  assert.equal(excluded.matches.length, 0);
  assert.ok(excluded.excludedBy.BBBUSDT!.includes('Caída de -3.00% en 24 h no alcanza el umbral -5%.'));
  assert.ok(excluded.excludedBy.BBBUSDT!.includes('Caída de +1.00% en 1 h no alcanza el umbral -5%.'));
  // La excepción de estrella no forma parte del selector puro.
  assert.equal(excluded.matches.some(item => item.symbol === 'BBBUSDT'), false);

  const volume = selectModuleCoins([coin({ symbol: 'CCCUSDT', priceChangePercent: -3, quoteVolume24h: 100_000 })], config('dips'));
  assert.equal(volume.matches.length, 0);
  assert.ok(volume.excludedBy.CCCUSDT![0]!.includes('inferior al mínimo 500.000 USDT'));

  const stale = selectModuleCoins([coin({ symbol: 'DDDUSDT', priceUpdatedAt: NOW - 60_000 })], config('dips'));
  assert.equal(stale.matches.length, 0);
  assert.ok(stale.missingData.DDDUSDT![0]!.includes('Cotización desactualizada hace 60 s'));

  const missing = selectModuleCoins([coin({ symbol: 'EEEUSDT', priceChangePercent: undefined })], config('dips'));
  assert.equal(missing.matches.length, 0);
  assert.ok(missing.missingData.EEEUSDT!.includes('Sin dato de 24 h.'));

  const abnormal = selectModuleCoins([coin({ symbol: 'FFFUSDT', priceChangePercent: -8, isAbnormalDrop: false })], config('dips', {
    dips: { metrics: ['abnormalVolatility'], threshold: 5, onlyOversold: false, onlyRebounding: false },
  }));
  assert.equal(abnormal.matches.length, 0);
  assert.ok(abnormal.excludedBy.FFFUSDT!.includes('No marcada como caída atípica 24 h.'));
});

test('G01 Subidas: frontera +5 %, umbral superior y filtro de búsqueda', () => {
  const border = selectModuleCoins([coin({ symbol: 'PPPUSDT', priceChangePercent: 5, priceChange1h: 1 })], config('pumps'));
  assert.equal(border.matches.length, 1);
  assert.ok(border.reasons.PPPUSDT!.includes('Subida de +5.00% en 24 h (umbral +5%).'));
  const below = selectModuleCoins([coin({ symbol: 'QQQUSDT', priceChangePercent: 4.99 })], config('pumps'));
  assert.equal(below.matches.length, 0);
  assert.ok(below.excludedBy.QQQUSDT!.includes('Subida de +4.99% en 24 h no alcanza el umbral +5%.'));
  const search = evaluateModuleCoin(coin({ symbol: 'AAAUSDT' }), config('pumps', { searchQuery: 'bbb' }));
  assert.equal(search.matches, false);
  assert.ok(search.excludedBy.includes('No coincide con la búsqueda «bbb».'));
});

test('G01 Mínimos: 1m es un mes, distancia inclusiva, cobertura y solo recuperación', () => {
  const month = selectModuleCoins([coin({ priceChangePercent: 0, priceChange1h: 0 })], config('bottoms', {
    bottoms: { timeframes: ['1m', '6m'], distance: 5, onlyRecovering: false },
  }));
  assert.equal(month.matches.length, 0);
  assert.ok(month.missingData.AAAUSDT![0]!.includes('Sin cobertura completa para los plazos seleccionados (1 mes, 6 meses).'));

  const inside = coin({
    symbol: 'BBBUSDT', priceChangePercent: 0,
    history: history({ '1m': lowWindow(100, 3), '6m': lowWindow(90, 15, false), '12m': lowWindow(90, 15, false) }),
  });
  const matched = selectModuleCoins([inside], config('bottoms', {
    bottoms: { timeframes: ['1m', '6m'], distance: 5, onlyRecovering: false },
  }));
  assert.equal(matched.matches.length, 1);
  assert.ok(matched.reasons.BBBUSDT!.some(reason => reason.startsWith('Mínimo 1 mes: mínimo') && reason.includes('distancia +3.00%')));
  assert.equal(matched.excludedBy.BBBUSDT!.length, 0, 'solo se evalúan ventanas completas como fallo de distancia');

  const border = selectModuleCoins([coin({
    priceChangePercent: 0, history: history({ '3m': lowWindow(100, 5) }),
  })], config('bottoms'));
  assert.equal(border.matches.length, 1, 'distancia igual al máximo coincide');

  const outside = selectModuleCoins([coin({
    symbol: 'CCCUSDT', priceChangePercent: 0, history: history({ '3m': lowWindow(100, 5.01) }),
  })], config('bottoms'));
  assert.equal(outside.matches.length, 0);
  assert.ok(outside.excludedBy.CCCUSDT!.some(reason => reason.includes('Distancia al mínimo de 3 meses +5.01% supera el máximo 5%.')));

  const noCoverage = selectModuleCoins([coin({
    symbol: 'DDDUSDT', priceChangePercent: 0, history: history({ '6m': lowWindow(100, 2, false) }),
  })], config('bottoms', { bottoms: { timeframes: ['6m'], distance: 5, onlyRecovering: false } }));
  assert.equal(noCoverage.matches.length, 0);
  assert.ok(noCoverage.missingData.DDDUSDT![0]!.includes('Sin cobertura completa'));

  const recovering = coin({
    priceChangePercent: 0,
    history: history({ '3m': lowWindow(100, 3) }, 'recovering'),
    displayMemory: { signal: { status: 'recovering', reasons: [], updatedAt: NOW }, plan: { state: 'waiting', confirmed: false, missing: [], levels: [] }, pending: [] },
  });
  assert.equal(selectModuleCoins([recovering], config('bottoms', { bottoms: { timeframes: ['3m'], distance: 5, onlyRecovering: true } })).matches.length, 1);
  const failingRecovery = coin({
    symbol: 'EEEUSDT', priceChangePercent: 0, history: history({ '3m': lowWindow(100, 3) }, 'weak'),
  });
  const notRecovering = selectModuleCoins([failingRecovery], config('bottoms', { bottoms: { timeframes: ['3m'], distance: 5, onlyRecovering: true } }));
  assert.equal(notRecovering.matches.length, 0);
  assert.ok(notRecovering.excludedBy.EEEUSDT!.some(reason => reason.includes('solo recuperación')));
});

test('G01 Oportunidades: varios motivos en una fila, selección específica y motivo faltante', () => {
  const multi = coin({
    priceChangePercent: 0,
    momentum: { stage: 'sustained', net: 1, label: 'Impulso sostenido', reason: '' },
    unusual: { events: [{ period: '5m', direction: 'up', change: 2, ratio: 1.5, threshold: 1, typical: 0, samples: 60, unusual: true }], windows: [], maxRatio: 1.5 },
    displayMemory: {
      plan: { state: 'confirmed', confirmed: true, missing: [], levels: [] },
      signal: { status: 'recovering', score: 80, risk: 40, reasons: [], updatedAt: NOW },
      pending: [],
    },
  });
  const result = selectModuleCoins([multi], config('opportunities'));
  assert.equal(result.matches.length, 1);
  assert.deepEqual(result.matches[0]!.opportunityReasons, ['Subida sostenida', 'Entrada confirmada', 'Movimiento inusual', 'Fuerza alta: 80/100']);
  assert.ok(result.reasons.AAAUSDT!.includes('Fuerza alta: 80/100'));

  const momentumOnly = config('opportunities', {
    opportunities: { ...opportunityDefaults, momentum: true, confirmed: false, unusual: false, strong: false },
  });
  const early = coin({ priceChangePercent: 0, momentum: { stage: 'early', net: 0.5 } });
  const earlyResult = selectModuleCoins([early], momentumOnly);
  assert.equal(earlyResult.matches.length, 1);
  assert.deepEqual(earlyResult.matches[0]!.opportunityReasons, ['Subida sostenida']);

  const none = selectModuleCoins([coin({ priceChangePercent: 0 })], momentumOnly);
  assert.equal(none.matches.length, 0);
  assert.ok(none.excludedBy.AAAUSDT!.includes('Sin subida sostenida (impulso insuficiente).'));

  const strongOnly = config('opportunities', {
    opportunities: { ...opportunityDefaults, momentum: false, confirmed: false, unusual: false, strong: true, minScore: 70 },
  });
  const insufficient = selectModuleCoins([coin({ priceChangePercent: 0, displayMemory: { signal: { status: 'insufficient', reasons: ['Datos pendientes'], updatedAt: NOW }, plan: { state: 'unavailable', confirmed: false, missing: [], levels: [] }, pending: [] } })], strongOnly);
  assert.equal(insufficient.matches.length, 0);
  assert.ok(insufficient.missingData.AAAUSDT!.some(reason => reason.includes('Sin fuerza técnica suficiente: Datos pendientes.')));
});

test('G01 Ritmos: frontera 0,5 %, valor ausente distinto de rango cero, frescura y dirección', () => {
  const pace = (over: Record<string, unknown> = {}) => ({
    closedMinute: true, range: 0.5, net: 0.4, direction: 'up', label: 'Rápido', reason: '', updatedAt: NOW - 1000, ...over,
  });
  const boundary = selectModuleCoins([coin({ priceChangePercent: 0, pace: pace() })], config('pace', { pace: { min: 0.5, direction: 'up' } }));
  assert.equal(boundary.matches.length, 1);
  assert.ok(boundary.reasons.AAAUSDT!.includes('Ritmo +0.50% ≥ mínimo 0.5% en el minuto cerrado.'));
  assert.ok(boundary.reasons.AAAUSDT!.includes('Dirección subiendo coincide con el filtro.'));

  const below = selectModuleCoins([coin({ symbol: 'BBBUSDT', priceChangePercent: 0, pace: pace({ range: 0.49 }) })], config('pace', { pace: { min: 0.5, direction: 'both' } }));
  assert.equal(below.matches.length, 0);
  assert.ok(below.excludedBy.BBBUSDT![0]!.includes('Ritmo +0.49% en el minuto cerrado no alcanza el mínimo 0.5%.'));

  const absent = selectModuleCoins([coin({ symbol: 'CCCUSDT', priceChangePercent: 0, pace: undefined })], config('pace', { pace: { min: 0, direction: 'both' } }));
  assert.equal(absent.matches.length, 0);
  assert.ok(absent.missingData.CCCUSDT!.includes('Sin ritmo de minuto cerrado disponible.'));

  const missingRange = selectModuleCoins([coin({ symbol: 'DDDUSDT', priceChangePercent: 0, pace: pace({ range: undefined }) })], config('pace', { pace: { min: 0, direction: 'both' } }));
  assert.equal(missingRange.matches.length, 0, 'rango ausente no equivale a cero');
  assert.ok(missingRange.missingData.DDDUSDT!.includes('Sin rango medido en el minuto cerrado.'));

  const zero = selectModuleCoins([coin({ symbol: 'EEEUSDT', priceChangePercent: 0, pace: pace({ range: 0, net: 0 }) })], config('pace', { pace: { min: 0, direction: 'both' } }));
  assert.equal(zero.matches.length, 1, 'rango cero explícito sí puede coincidir con mínimo cero');

  const stale = selectModuleCoins([coin({ symbol: 'FFFUSDT', priceChangePercent: 0, pace: pace({ updatedAt: NOW - 130_000 }) })], config('pace'));
  assert.equal(stale.matches.length, 0);
  assert.ok(stale.missingData.FFFUSDT![0]!.includes('Ritmo de minuto cerrado desactualizado'));

  const wrongDirection = selectModuleCoins([coin({ symbol: 'GGGUSDT', priceChangePercent: 0, pace: pace({ direction: 'down' }) })], config('pace', { pace: { min: 0.1, direction: 'up' } }));
  assert.equal(wrongDirection.matches.length, 0);
  assert.ok(wrongDirection.excludedBy.GGGUSDT!.some(reason => reason.includes('Dirección bajando no coincide')));
});

test('G01 el selector conserva el universo y solo devuelve monedas coincidentes', () => {
  const universe = [
    coin({ symbol: 'AAAUSDT', priceChangePercent: -8 }),
    coin({ symbol: 'BBBUSDT', priceChangePercent: 1 }),
    coin({ symbol: 'CCCUSDT', priceChangePercent: -10 }),
  ];
  const result = selectModuleCoins(universe, config('dips'));
  assert.deepEqual(result.matches.map(item => item.symbol).sort(), ['AAAUSDT', 'CCCUSDT']);
  assert.deepEqual(Object.keys(result.reasons).sort(), ['AAAUSDT', 'BBBUSDT', 'CCCUSDT']);
  assert.deepEqual(Object.keys(result.excludedBy).sort(), ['AAAUSDT', 'BBBUSDT', 'CCCUSDT']);
  assert.deepEqual(Object.keys(result.missingData).sort(), ['AAAUSDT', 'BBBUSDT', 'CCCUSDT']);
  assert.equal(universe.length, 3);
  assert.equal((universe[1] as { triggeredMetrics?: unknown }).triggeredMetrics, undefined);
});
