import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryFor, type AlertPolicySettings } from '../src/utils/alertPolicy';

const NOW = 1_800_000_100_000;
const base: AlertPolicySettings = {
  sound: { enabled: true, muteAll: false },
  notifications: { browserPushEnabled: true, vibrateMobile: true },
  notificationPermission: 'granted',
};
const event = { family: 'rapid-drop', symbol: 'AAAUSDT' };

test('D01: silencio global conserva el registro y bloquea todos los canales', () => {
  const delivery = deliveryFor(event, { ...base, sound: { enabled: true, muteAll: true } }, NOW, NOW - 60_000);
  assert.equal(delivery.record, true);
  assert.equal(delivery.visual, true);
  assert.equal(delivery.audio, false);
  assert.equal(delivery.notification, false);
  assert.equal(delivery.vibration, false);
  assert.ok(delivery.suppressedBy.includes('muteAll'));
});

test('D01: solo audio desactivado mantiene notificación y vibración según permiso y ajustes', () => {
  const withVibration = deliveryFor(event, { ...base, sound: { enabled: false, muteAll: false } }, NOW, NOW);
  assert.equal(withVibration.record, true);
  assert.equal(withVibration.visual, true);
  assert.equal(withVibration.audio, false);
  assert.equal(withVibration.notification, true);
  assert.equal(withVibration.vibration, true);
  assert.ok(withVibration.suppressedBy.includes('audioDisabled'));

  const quiet = deliveryFor(event, { ...base, sound: { enabled: false, muteAll: false }, notifications: { browserPushEnabled: true, vibrateMobile: false } }, NOW, NOW);
  assert.equal(quiet.notification, true);
  assert.equal(quiet.vibration, false);

  const noPush = deliveryFor(event, { ...base, sound: { enabled: false, muteAll: false }, notifications: { browserPushEnabled: false, vibrateMobile: true } }, NOW, NOW);
  assert.equal(noPush.notification, false);
  assert.equal(noPush.vibration, false);
  assert.ok(noPush.suppressedBy.includes('notificationsDisabled'));
});

test('D01: permiso denegado bloquea notificación y vibración pero conserva el sonido según ajustes', () => {
  for (const permission of ['denied', 'default', 'unsupported'] as const) {
    const delivery = deliveryFor(event, { ...base, notificationPermission: permission }, NOW, NOW - 60_000);
    assert.equal(delivery.record, true);
    assert.equal(delivery.visual, true);
    assert.equal(delivery.audio, true, `sonido con permiso ${permission}`);
    assert.equal(delivery.notification, false);
    assert.equal(delivery.vibration, false);
    assert.ok(delivery.suppressedBy.includes('permissionDenied'));
  }
});

test('D01: la pausa de sonido de 10 s conserva el evento y deja pasar notificación y vibración', () => {
  const paused = deliveryFor(event, base, NOW, NOW - 9_999);
  assert.equal(paused.record, true);
  assert.equal(paused.visual, true);
  assert.equal(paused.audio, false);
  assert.equal(paused.notification, true);
  assert.equal(paused.vibration, true);
  assert.ok(paused.suppressedBy.includes('soundCooldown'));
  // Primer sonido automático (sin sonido previo) y sonido exactamente al cumplir 10 s.
  assert.equal(deliveryFor(event, base, NOW, -Infinity).audio, true);
  assert.equal(deliveryFor(event, base, NOW, NOW - 10_000).audio, true);
});

test('D01: sin evento válido o con dato caducado no se inventa registro ni aviso', () => {
  for (const invalid of [null, undefined, { ...event, stale: true }]) {
    const delivery = deliveryFor(invalid, base, NOW, -Infinity);
    assert.deepEqual(delivery, { record: false, visual: false, audio: false, notification: false, vibration: false, suppressedBy: ['noEvent'] });
  }
});

test('D01: la familia puede silenciar su audio sin afectar notificaciones ni el historial', () => {
  const delivery = deliveryFor(event, { ...base, familyAudioEnabled: false }, NOW, NOW - 60_000);
  assert.equal(delivery.record, true);
  assert.equal(delivery.visual, true);
  assert.equal(delivery.audio, false);
  assert.equal(delivery.notification, true);
  assert.ok(delivery.suppressedBy.includes('familyAudioDisabled'));
  const visualOnly = deliveryFor(event, { ...base, soundAllowed: false }, NOW, NOW - 60_000);
  assert.equal(visualOnly.audio, false);
  assert.equal(visualOnly.notification, true);
  assert.ok(visualOnly.suppressedBy.includes('soundNotApplicable'));
});
