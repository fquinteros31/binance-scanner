import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AUDIO_CLAIMS_KEY, AUDIO_CLAIM_WINDOW_MS, alertCoordinationAvailable, alertDeliveryId, alertHistoryId, claimAudioDelivery,
} from '../src/utils/alertCoordination';
import { ALERT_EPISODE_WINDOW_MS, appendAlertHistory, buildAlertTrigger, mergeAlertHistory, parseAlertHistory, recordOnlyDelivery, type AlertHistoryInput } from '../src/utils/alertHistory';

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
function installStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  let writes = 0;
  const storage = {
    getItem(key: string) { return data.get(key) ?? null; },
    setItem(key: string, value: string) { writes++; data.set(key, String(value)); },
    removeItem(key: string) { data.delete(key); },
    clear() { data.clear(); },
    key() { return null; },
    get length() { return data.size; },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: storage });
  return { data, writes: () => writes };
}
function restoreStorage() {
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else delete (globalThis as { localStorage?: unknown }).localStorage;
}
function input(overrides: Partial<AlertHistoryInput> = {}): AlertHistoryInput {
  return {
    source: 'scanner', module: 'dips', kind: 'confirmation', symbol: 'AAAUSDT', episode: 'dips:confirmation',
    observedAt: 1000, quoteAt: 1000, reasons: [{ code: 'confirmation', label: 'Entrada confirmada' }],
    ...overrides,
  };
}
const event = { family: 'confirmation', kind: 'confirmation', module: 'dips', symbol: 'AAAUSDT' };

test('H02 identidad estable de entrega no depende del reloj local ni del ID de historial y separa candidatos del mismo símbolo', () => {
  const first = alertDeliveryId(event, { history: input() });
  const second = alertDeliveryId(event, { history: input({ id: 'otro', observedAt: 1500, quoteAt: 1500, reasons: [{ code: 'confirmation', label: 'Entrada confirmada' }] }) });
  assert.equal(first, second);
  assert.notEqual(first, alertDeliveryId({ ...event, symbol: 'BBBUSDT' }, { history: input({ symbol: 'BBBUSDT' }) }));
  assert.notEqual(first, alertDeliveryId(event, { history: input({ kind: 'movement', episode: 'dips:movement', reasons: [{ code: 'movement', label: 'Movimiento observado' }] }) }));
  assert.notEqual(first, alertDeliveryId(event, { history: input({ module: 'pumps' }) }));
  assert.notEqual(first, alertDeliveryId(event, { history: input({ reasons: [{ code: 'movement', label: 'Movimiento observado' }] }) }));
  assert.notEqual(first, alertDeliveryId({ ...event, family: 'unusual' }, { history: input() }));
  assert.notEqual(alertDeliveryId({ family: 'rapid-drop', symbol: 'AAAUSDT' }), alertDeliveryId({ family: 'rapid-rise', symbol: 'AAAUSDT' }));
  const rapidHistory = (priceAtTrigger: number) => input({ source: 'rapid-drop', kind: 'rapid-drop', episode: 'rapid-drop:crypto', priceAtTrigger });
  assert.notEqual(
    alertDeliveryId({ family: 'rapid-drop', kind: 'drop', symbol: 'AAAUSDT' }, { history: rapidHistory(100) }),
    alertDeliveryId({ family: 'rapid-drop', kind: 'drop', symbol: 'AAAUSDT' }, { history: rapidHistory(96) }),
  );
  assert.equal(
    alertDeliveryId({ family: 'rapid-drop', kind: 'drop', symbol: 'AAAUSDT' }, { history: rapidHistory(98.8) }),
    alertDeliveryId({ family: 'rapid-drop', kind: 'drop', symbol: 'AAAUSDT' }, { history: rapidHistory(98.8 + 1e-9) }),
  );

  const historyFirst = alertHistoryId(event, input());
  assert.equal(historyFirst, alertHistoryId(event, input({ observedAt: 9999 })));
  assert.notEqual(historyFirst, alertHistoryId(event, input({ quoteAt: 70_000 })));
  assert.notEqual(historyFirst, alertHistoryId(event, input({ symbol: 'BBBUSDT' })));
  assert.notEqual(historyFirst, alertHistoryId(event, input({ episode: 'dips:movement' })));
});

test('H02 reclamo local de audio deduplica el mismo episodio, permite candidatos distintos y caduca por ventana', () => {
  const env = installStorage();
  try {
    assert.equal(alertCoordinationAvailable(), true);
    const startWrites = env.writes();
    const now = 50_000;
    assert.deepEqual(claimAudioDelivery('alert-a', now), { duplicate: false, coordinated: true });
    assert.deepEqual(claimAudioDelivery('alert-a', now + 500), { duplicate: true, coordinated: true });
    assert.deepEqual(claimAudioDelivery('alert-b', now + 500), { duplicate: false, coordinated: true });
    assert.equal(Object.keys(JSON.parse(env.data.get(AUDIO_CLAIMS_KEY)!)).length, 2);
    assert.deepEqual(claimAudioDelivery('alert-a', now + AUDIO_CLAIM_WINDOW_MS + 1), { duplicate: false, coordinated: true });
    assert.equal(env.writes() - startWrites, 3);

    env.data.set(AUDIO_CLAIMS_KEY, '{roto');
    assert.deepEqual(claimAudioDelivery('alert-c', now), { duplicate: false, coordinated: true });
    assert.ok(JSON.parse(env.data.get(AUDIO_CLAIMS_KEY)!)['alert-c']);
  } finally { restoreStorage(); }
});

test('H02 sin almacenamiento disponible informa coordinación ausente y no bloquea el aviso', () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  try {
    assert.equal(alertCoordinationAvailable(), false);
    assert.deepEqual(claimAudioDelivery('alert-a', 1000), { duplicate: false, coordinated: false });
  } finally { restoreStorage(); }
});

test('H02 fusión de historial entre pestañas conserva entradas, deduplica por ID estable y ordena por instante', () => {
  const delivered = recordOnlyDelivery(['muteAll']);
  const first = buildAlertTrigger({ ...input(), id: 'estable-1' }, delivered, 1000);
  const sameFromOtherTab = buildAlertTrigger({ ...input({ observedAt: 1001 }), id: 'estable-1' }, delivered, 1001);
  const second = buildAlertTrigger({ ...input({ symbol: 'BBBUSDT', quoteAt: 2000, observedAt: 2000 }), id: 'estable-2' }, delivered, 2000);
  assert.equal(appendAlertHistory([first], [sameFromOtherTab]).added.length, 0);
  const merged = mergeAlertHistory([first], [sameFromOtherTab, second]);
  assert.deepEqual(merged.map(item => item.id), ['estable-2', 'estable-1']);
  assert.deepEqual(mergeAlertHistory(merged, [first, second]).map(item => item.id), ['estable-2', 'estable-1']);
});

test('H02 el mismo episodio a ambos lados de un minuto se fusiona aunque el ID local difiera', () => {
  const rapidEvent = { family: 'rapid-drop', kind: 'drop', symbol: 'AAAUSDT' };
  const rapidInput = (quoteAt: number): AlertHistoryInput => input({
    source: 'rapid-drop', module: undefined, kind: 'rapid-drop', episode: 'rapid-drop:crypto',
    reasons: [{ code: 'rapid-drop', label: 'Caída rápida 1.20% en 10 s' }], priceAtTrigger: 98.8, observedAt: quoteAt, quoteAt,
  });
  const before = 59_000, after = 63_400;
  const idA = alertHistoryId(rapidEvent, rapidInput(before));
  const idB = alertHistoryId(rapidEvent, rapidInput(after));
  assert.notEqual(idA, idB);
  const delivered = buildAlertTrigger({ ...rapidInput(before), id: idA }, {
    channels: { record: true, visual: true, audio: true, notification: false, vibration: false },
    suppressedBy: ['notificationsDisabled'], status: 'delivered',
  }, before);
  const otherTab = buildAlertTrigger({ ...rapidInput(after), id: idB }, recordOnlyDelivery(['notificationsDisabled', 'otherTab']), after);
  const merged = mergeAlertHistory([delivered], [otherTab]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, idA);
  assert.equal(merged[0].delivery.channels.audio, true);
  assert.equal(parseAlertHistory([delivered, otherTab]).length, 1);

  const otherLegInput = { ...rapidInput(after + 1_000), priceAtTrigger: 96 };
  const otherLeg = buildAlertTrigger({ ...otherLegInput, id: alertHistoryId(rapidEvent, otherLegInput) }, recordOnlyDelivery(['otherTab']), after + 1_000);
  const laterInput = { ...rapidInput(after + ALERT_EPISODE_WINDOW_MS + 1_000) };
  const laterEpisode = buildAlertTrigger({ ...laterInput, id: alertHistoryId(rapidEvent, laterInput) }, recordOnlyDelivery(['otherTab']), after + ALERT_EPISODE_WINDOW_MS + 1_000);
  assert.equal(mergeAlertHistory([delivered], [otherLeg, laterEpisode]).length, 3);
});
