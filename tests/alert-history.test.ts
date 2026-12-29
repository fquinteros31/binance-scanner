import assert from 'node:assert/strict';
import test from 'node:test';
import { deliveryFor } from '../src/utils/alertPolicy';
import {
  ALERT_HISTORY_LIMIT, alertReasonOptions, appendAlertHistory, buildAlertTrigger, deliveryDetailsFromPolicy,
  filterAlertHistory, parseAlertHistory, recordOnlyDelivery, type AlertHistoryInput,
} from '../src/utils/alertHistory';

const delivered = deliveryDetailsFromPolicy(deliveryFor(
  { family: 'scanner', kind: 'confirmation', symbol: 'AAAUSDT', module: 'dips' },
  { sound: { enabled: true, muteAll: false }, notifications: { browserPushEnabled: false, vibrateMobile: false } },
  20_000, -Infinity,
));

function input(overrides: Partial<AlertHistoryInput> = {}): AlertHistoryInput {
  return {
    source: 'scanner', sourceLabel: 'Caídas', module: 'dips', kind: 'confirmation', symbol: 'AAAUSDT',
    observedAt: 1_700_000_000_000, quoteAt: 1_700_000_000_000, episode: 'dips:confirmation',
    reasons: [{ code: 'confirmation', label: 'Entrada confirmada' }], priceAtTrigger: 100,
    ...overrides,
  };
}

test('D05 dos motivos en la misma transición comparten una entrada con dos etiquetas', () => {
  const originalReasons = [{ code: 'confirmation', label: 'Entrada confirmada' }, { code: 'movement', label: 'Movimiento observado', detail: 'rango 0.80% en ~60 s' }];
  const alert = buildAlertTrigger(input({ reasons: originalReasons }), recordOnlyDelivery(['kindDisabled']));
  originalReasons.push({ code: 'extra', label: 'Extra' });
  assert.equal(alert.reasons.length, 2);
  assert.deepEqual(alert.reasons.map(reason => reason.label), ['Entrada confirmada', 'Movimiento observado']);
  assert.equal(alert.reasons[1].detail, 'rango 0.80% en ~60 s');
  const result = appendAlertHistory([], [alert]);
  assert.equal(result.added.length, 1);
  assert.equal(result.history.length, 1);
  assert.deepEqual(result.history[0].reasons.map(reason => reason.label), ['Entrada confirmada', 'Movimiento observado']);
  const duplicate = appendAlertHistory(result.history, [alert]);
  assert.equal(duplicate.added.length, 0);
  assert.equal(duplicate.history.length, 1);
});

test('D05 deduplica por origen, símbolo, episodio y tiempo, conserva contexto y limita a 100', () => {
  const alert = buildAlertTrigger(input({ reasons: [{ code: 'confirmation', label: 'Entrada confirmada' }], unusualWindows: [{ period: '5m', change: 2, direction: 'up', threshold: 1, ratio: 2, typical: 0.5, samples: 10, unusual: true, context: { kind: 'fromRange', label: 'Contexto previo', reason: 'Prueba' } }] }), delivered);
  const sameKeyDifferentId = { ...alert, id: 'otro-id', reasons: [{ code: 'confirmation', label: 'Entrada confirmada' }] };
  assert.equal(appendAlertHistory([alert], [sameKeyDifferentId]).added.length, 0);
  assert.equal(appendAlertHistory([alert], [{ ...alert, id: 'nuevo', observedAt: alert.observedAt + 1000, timestamp: alert.timestamp + 1000, episode: alert.episode, reasons: [{ code: 'confirmation', label: 'Entrada confirmada' }] }]).added.length, 1);
  assert.equal(appendAlertHistory([alert], [{ ...alert, id: 'otro-episodio', episode: 'dips:movement', reasons: [{ code: 'movement', label: 'Movimiento observado' }] }]).added.length, 1);

  const later = buildAlertTrigger(input({ priceAtTrigger: 250, observedAt: alert.observedAt + 5000, episode: 'dips:later', reasons: [{ code: 'unusual', label: 'Movimiento inusual' }] }), recordOnlyDelivery(['muteAll']));
  const result = appendAlertHistory([alert], [later]);
  assert.equal(result.history.length, 2);
  assert.equal(result.history[1].priceAtTrigger, 100);
  assert.equal(result.history[1].reasons[0].label, 'Entrada confirmada');
  assert.equal(result.history[1].delivery.status, 'delivered');
  assert.equal(result.history[1].unusualWindows?.[0].context?.label, 'Contexto previo');
  assert.equal(result.history[0].priceAtTrigger, 250);
  assert.equal(result.history[0].delivery.status, 'muted');

  const many = Array.from({ length: 105 }, (_, index) => buildAlertTrigger(input({ observedAt: alert.observedAt + index + 10_000, episode: `episode-${index}`, reasons: [{ code: 'confirmation', label: 'Entrada confirmada' }] }), delivered));
  const limited = appendAlertHistory([], many);
  assert.equal(limited.history.length, ALERT_HISTORY_LIMIT);
  assert.equal(limited.added.length, ALERT_HISTORY_LIMIT);
  assert.equal(limited.history[0].episode, 'episode-0');
  assert.equal(limited.history[99].episode, 'episode-99');
});

test('D05 adapta AlertTrigger anterior, descarta entradas mal formadas y conserva hasta 100 válidas', () => {
  const legacy = (index: number) => ({
    id: `legacy-${index}`, kind: index % 2 ? 'unusual' : 'confirmation', module: 'watch', symbol: 'AAAUSDT', quoteAsset: 'USDT',
    timestamp: 1_700_000_000_000 + index, priceAtTrigger: 100 + index, currentPrice: 101, dropPercent: -2, dropMetric: '24hChange',
    highPrice24h: 110, lowPrice24h: 90, volumeUSDT: 1000, reboundPercent: 1, isNew: true,
  });
  const parsed = parseAlertHistory([null, 'x', { symbol: 'AAAUSDT' }, { symbol: 'AAAUSDT', timestamp: 0, priceAtTrigger: 1 }, { symbol: 'AAAUSDT', timestamp: 100, priceAtTrigger: 'no' }, ...Array.from({ length: 101 }, (_, index) => legacy(index))]);
  assert.equal(parsed.length, 100);
  assert.equal(parsed[0].id, 'legacy-0');
  assert.equal(parsed[0].source, 'watch');
  assert.equal(parsed[0].baseAsset, 'AAA');
  assert.equal(parsed[0].observedAt, 1_700_000_000_000);
  assert.equal(parsed[0].timestamp, 1_700_000_000_000);
  assert.equal(parsed[0].priceAtTrigger, 100);
  assert.equal(parsed[0].reasons[0].label, 'Entrada confirmada');
  assert.equal(parsed[0].delivery.status, 'log-only');
  assert.deepEqual(parsed[0].delivery.suppressedBy, ['legacy']);
  assert.equal(parsed[1].reasons[0].label, 'Movimiento inusual');
  assert.equal(parsed[99].id, 'legacy-99');
  assert.deepEqual(parseAlertHistory({ not: 'array' }), []);
  const duplicate = parseAlertHistory([legacy(0), { ...legacy(0), id: 'duplicada' }]);
  assert.equal(duplicate.length, 1);
  const badJsonFallback = parseAlertHistory(undefined);
  assert.deepEqual(badJsonFallback, []);
});

test('D05 separa Silenciada, Sin permiso y Solo registro según la entrega real', () => {
  const muted = deliveryDetailsFromPolicy(deliveryFor(
    { family: 'rapid-drop', symbol: 'AAAUSDT' },
    { sound: { enabled: true, muteAll: true }, notifications: { browserPushEnabled: true, vibrateMobile: true }, notificationPermission: 'granted' },
    20_000, -Infinity,
  ));
  assert.equal(muted.status, 'muted');
  assert.equal(muted.channels.audio, false);
  assert.equal(muted.channels.record, true);
  assert.ok(muted.suppressedBy.includes('muteAll'));

  const noPermission = deliveryDetailsFromPolicy(deliveryFor(
    { family: 'rapid-drop', symbol: 'AAAUSDT' },
    { sound: { enabled: false, muteAll: false }, notifications: { browserPushEnabled: true, vibrateMobile: false }, notificationPermission: 'denied' },
    20_000, -Infinity,
  ));
  assert.equal(noPermission.status, 'no-permission');
  assert.equal(noPermission.channels.audio, false);
  assert.equal(noPermission.channels.notification, false);
  assert.ok(noPermission.suppressedBy.includes('permissionDenied'));

  const logOnly = deliveryDetailsFromPolicy(deliveryFor(
    { family: 'rapid-drop', symbol: 'AAAUSDT' },
    { sound: { enabled: false, muteAll: false }, notifications: { browserPushEnabled: false, vibrateMobile: false }, notificationPermission: 'granted' },
    20_000, -Infinity,
  ));
  assert.equal(logOnly.status, 'log-only');
  assert.deepEqual(logOnly.suppressedBy, ['audioDisabled', 'notificationsDisabled']);

  const ok = deliveryDetailsFromPolicy(deliveryFor(
    { family: 'rapid-drop', symbol: 'AAAUSDT' },
    { sound: { enabled: true, muteAll: false }, notifications: { browserPushEnabled: true, vibrateMobile: true }, notificationPermission: 'granted' },
    20_000, -Infinity,
  ));
  assert.equal(ok.status, 'delivered');
  assert.equal(ok.channels.audio, true);
  assert.equal(ok.channels.notification, true);
  assert.equal(recordOnlyDelivery(['moduleAlarmOff']).status, 'muted');
  assert.equal(recordOnlyDelivery(['kindDisabled']).status, 'log-only');
  assert.equal(delivered.status, 'delivered');
});

test('D05 filtra por texto y motivo sin alterar el contexto guardado', () => {
  const scanner = buildAlertTrigger(input({ reasons: [{ code: 'confirmation', label: 'Entrada confirmada' }, { code: 'movement', label: 'Movimiento observado', detail: 'rango 0.80% en ~60 s' }] }), delivered);
  const rapid = buildAlertTrigger(input({ source: 'rapid-drop', sourceLabel: 'Caídas rápidas · Cripto', kind: 'rapid-drop', symbol: 'BBBUSDT', observedAt: 1_700_000_010_000, episode: 'rapid-drop:crypto', reasons: [{ code: 'rapid-drop', label: 'Caída rápida 2.30% en 3 min' }] }), delivered);
  const open = buildAlertTrigger(input({ source: 'open-markets', sourceLabel: 'Mercados abiertos · Apertura', module: 'markets', kind: 'open-markets', symbol: 'CCCUSDT', observedAt: 1_700_000_020_000, episode: 'Apertura:confirmado', reasons: [{ code: 'open-markets', label: 'Apertura · confirmado' }] }), delivered);
  const alerts = [scanner, rapid, open];
  assert.deepEqual(filterAlertHistory(alerts, 'bbb', 'all').map(alert => alert.symbol), ['BBBUSDT']);
  assert.deepEqual(filterAlertHistory(alerts, 'movimiento', 'movement').map(alert => alert.symbol), ['AAAUSDT']);
  assert.deepEqual(filterAlertHistory(alerts, 'mercados abiertos', 'all').map(alert => alert.symbol), ['CCCUSDT']);
  assert.deepEqual(filterAlertHistory(alerts, '', 'rapid-drop').map(alert => alert.symbol), ['BBBUSDT']);
  assert.deepEqual(filterAlertHistory(alerts, 'inexistente', 'all'), []);
  assert.deepEqual(alertReasonOptions(alerts).map(option => option.code), ['confirmation', 'movement', 'rapid-drop', 'open-markets']);
});
