import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSimulatorDrafts, simulateSpot } from '../src/utils/simulation';
import { journalStats, TradeJournal, type SignalRecord } from '../src/utils/tradeJournal';

test('G08 simulator arithmetic matches the worked example and positive costs reduce outcome', () => {
  const result = simulateSpot(500, 100, 10, 5, 0)!;
  assert.ok(Math.abs(result.quantity - 5) < 1e-12);
  assert.ok(Math.abs(result.target - 110) < 1e-9);
  assert.ok(Math.abs(result.stop - 95) < 1e-12);
  assert.ok(Math.abs(result.profit - 50) < 1e-9);
  assert.ok(Math.abs(result.loss - 25) < 1e-9);
  assert.ok(Math.abs(result.ratio! - 2) < 1e-9);
  const withCosts = simulateSpot(500, 100, 10, 5, 0.2)!;
  assert.ok(withCosts.quantity < 5);
  assert.ok(withCosts.profit < 50);
  assert.ok(withCosts.loss > 25);
  assert.equal(simulateSpot(500, 0, 10, 5, 0.2), undefined);
  assert.equal(simulateSpot(500, 100, 10, 100, 0.2), undefined);
  assert.equal(simulateSpot(500, 100, 10, 5, 100), undefined);
});

test('G08 simulator drafts accept comma decimals, report field errors and never call orders', () => {
  const ok = parseSimulatorDrafts({ investment: '500', entry: '100,5', gain: '10,5', loss: '5', cost: '0,2' });
  assert.deepEqual(ok.errors, {});
  assert.equal(ok.values?.entry, 100.5);
  assert.equal(ok.values?.gainPercent, 10.5);
  assert.equal(ok.values?.costPercent, 0.2);
  const empty = parseSimulatorDrafts({ investment: '500', entry: '', gain: '10', loss: '5', cost: '0.2' });
  assert.equal(empty.values, undefined);
  assert.equal(empty.errors.entry, 'Ingresa un valor.');
  const fullLoss = parseSimulatorDrafts({ investment: '500', entry: '100', gain: '10', loss: '100', cost: '0.2' });
  assert.match(fullLoss.errors.loss ?? '', /mayor que 0 y menor que 100/);
  const ambiguous = parseSimulatorDrafts({ investment: '500', entry: '100', gain: '10', loss: '5', cost: '1,5.2' });
  assert.match(ambiguous.errors.cost ?? '', /un solo separador decimal/);
  const highCost = parseSimulatorDrafts({ investment: '500', entry: '100', gain: '10', loss: '5', cost: '150' });
  assert.match(highCost.errors.cost ?? '', /máximo es 100/);
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => { calls++; throw new Error('No debe llamar a la red'); }) as typeof fetch;
  try {
    const valid = parseSimulatorDrafts({ investment: '500', entry: '100', gain: '10', loss: '5', cost: '0' });
    assert.ok(valid.values);
    assert.ok(Math.abs((simulateSpot(valid.values!.investment, valid.values!.entry, valid.values!.gainPercent, valid.values!.lossPercent, valid.values!.costPercent)?.profit ?? 0) - 50) < 1e-9);
    assert.equal(calls, 0);
  } finally { globalThis.fetch = originalFetch; }
});

test('G08 journal stats separate complete, pending and interrupted episodes and clear history', () => {
  const now = Date.now() + 20_000, outcome = (net: number) => ({ at: now + 5 * 60_000, price: 100, net });
  const complete: SignalRecord = { id: 'complete', scope: 'dips', symbol: 'AAAUSDT', kind: 'Confirmada', at: now, price: 100, fee: 0.1, high: 110, lowObserved: 90, lastAt: now + 60 * 60_000, gap: false, outcomes: { '5': outcome(2), '15': outcome(-1), '30': outcome(3), '60': outcome(4) } };
  const pending: SignalRecord = { ...complete, id: 'pending', at: now + 1000, lastAt: now + 20 * 60_000, outcomes: { '5': outcome(1), '15': outcome(0) } };
  const interrupted: SignalRecord = { ...complete, id: 'interrupted', at: now + 2000, gap: true, outcomes: { '5': outcome(-5), '15': { at: now }, '30': outcome(5), '60': outcome(5) } };
  const stats = journalStats([complete, pending, interrupted]);
  assert.equal(stats.records, 3);
  assert.equal(stats.completeEpisodes, 1);
  assert.equal(stats.pendingEpisodes, 1);
  assert.equal(stats.interruptedEpisodes, 1);
  assert.equal(stats.samples, 6);
  assert.equal(stats.positiveSamples, 4);
  assert.equal(stats.negativeSamples, 1);
  assert.equal(stats.observedFrom, now);
  assert.equal(stats.observedTo, now + 60 * 60_000);

  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); }, removeItem: () => {}, clear: () => {}, key: () => null, length: 0 } as unknown as Storage;
  const journal = new TradeJournal(storage);
  journal.setFee(0.25);
  journal.setPosition('AAAUSDT', 101, now, 102);
  journal.observe('dips', [{ symbol: 'AAAUSDT', price: 100, at: now + 11_000, fresh: true, kind: 'Confirmada', score: 80, low: 95, period: '1m' }], now + 11_000);
  assert.equal(journal.records.length, 1);
  assert.equal(journal.records[0].fee, 0.25);
  const reloaded = new TradeJournal(storage);
  assert.equal(reloaded.records.length, 1);
  assert.equal(reloaded.fee, 0.25);
  assert.equal(reloaded.positions.AAAUSDT.price, 101);
  reloaded.clearHistory();
  assert.equal(reloaded.records.length, 0);
  assert.equal(reloaded.fee, 0.25);
  assert.equal(reloaded.positions.AAAUSDT.price, 101);
  assert.equal(new TradeJournal(storage).records.length, 0);
});
