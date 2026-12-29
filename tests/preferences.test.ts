import assert from 'node:assert/strict';
import test, { afterEach, beforeEach } from 'node:test';
import {
  acceptExternalPreference, asRecord, parseLegacyRaw, pickBoolean, pickEnumArray, pickNumber, pickString,
  preferenceReadClean, preferenceWriteCount, readPreference, readPreferenceRaw, resetPreferencesStatusForTests,
  STORAGE_SESSION_MESSAGE, storageUnavailable, writePreference, writePreferenceRaw,
} from '../src/services/preferences';
import { columnSettings } from '../src/utils/columnSettings';
import { sharedPins } from '../src/utils/pins';

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
function installStorage(initial: Record<string, string> = {}, options: { readError?: boolean; writeError?: boolean } = {}) {
  const data = new Map(Object.entries(initial));
  const calls = { get: 0, set: 0, keys: [] as string[] };
  const storage = {
    getItem(key: string) { calls.get++; if (options.readError) throw new Error('SecurityError'); return data.has(key) ? data.get(key)! : null; },
    setItem(key: string, value: string) { calls.set++; calls.keys.push(key); if (options.writeError) throw new Error('QuotaExceededError'); data.set(key, String(value)); },
    removeItem(key: string) { data.delete(key); },
    clear() { data.clear(); },
    key() { return null; },
    get length() { return data.size; },
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: storage });
  return { data, calls, options };
}
function restoreStorage() {
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else delete (globalThis as { localStorage?: unknown }).localStorage;
}
beforeEach(() => { resetPreferencesStatusForTests(); });
afterEach(() => { restoreStorage(); resetPreferencesStatusForTests(); });

test('H01 lee valores válidos, tolera incompletos y no sobrescribe JSON dañado ni claves ausentes', () => {
  const env = installStorage({ sound: '{"volume":0.8', pins: '["AAAUSDT","AAAUSDT","bad"]', other: '{"ok":true}' });
  const parseSound = (value: unknown) => { const r = asRecord(value); return r ? { volume: pickNumber(r.volume, 0.5, 0, 1) } : undefined; };
  assert.deepEqual(readPreference('sound', parseSound, { volume: 0.5 }), { volume: 0.5 });
  assert.equal(preferenceReadClean('sound'), false);
  assert.equal(env.calls.set, 0);
  assert.equal(env.data.get('sound'), '{"volume":0.8');
  assert.deepEqual(readPreference('pins', sharedPins, []), ['AAAUSDT']);
  assert.equal(env.data.get('other'), '{"ok":true}');
  assert.equal(readPreference('absent', value => typeof value === 'string' ? value : undefined, 'defecto'), 'defecto');
  assert.equal(preferenceReadClean('absent'), true);
  assert.equal(env.data.has('absent'), false);

  const partial = installStorage({ columns: JSON.stringify({ periods: { dips: ['unknown', '24hChange', '24hChange'], pumps: [] } }) });
  const defaults = { periods: { dips: ['15mChange'], pumps: ['1hChange'], bottoms: [], opportunities: [], pace: [] } as never, bottoms: ['1m'] as never };
  const parsed = readPreference('columns', value => columnSettings(value, defaults), columnSettings(undefined, defaults));
  assert.deepEqual(parsed.periods.dips, ['24hChange']);
  assert.deepEqual(parsed.periods.pumps, []);
  assert.deepEqual(parsed.periods.opportunities, []);
  assert.deepEqual(parsed.bottoms, ['1m']);
  assert.equal(partial.calls.set, 0);
});

test('H01 valida campos anidados y distingue false, cero, arreglo vacío, desconocidos y duplicados', () => {
  installStorage({ pref: JSON.stringify({ enabled: false, volume: 0, tone: 'desconocido', metrics: ['1hChange', '1hChange', 'raro'] }) });
  const parse = (value: unknown) => {
    const r = asRecord(value); if (!r) return undefined;
    return { enabled: pickBoolean(r.enabled, true), volume: pickNumber(r.volume, 0.5, 0, 1), tone: pickString(r.tone, 'siren', ['siren', 'radar'] as const), metrics: pickEnumArray(r.metrics, ['15mChange', '1hChange'] as const, ['15mChange']) };
  };
  assert.deepEqual(readPreference('pref', parse, { enabled: true, volume: 0.5, tone: 'siren' as const, metrics: ['15mChange'] }), { enabled: false, volume: 0, tone: 'siren', metrics: ['1hChange'] });
  assert.deepEqual(parse({ metrics: [] })?.metrics, []);
  assert.deepEqual(parse({ metrics: ['repetido', 'repetido'] })?.metrics, []);
  assert.deepEqual(pickEnumArray(['a', 'a', 'b'], ['a', 'b'] as const, ['b']), ['a', 'b']);
  assert.deepEqual(readPreference('pins', sharedPins, []), []);
  const empty = installStorage({ pins: '[]' });
  assert.deepEqual(readPreference('pins', sharedPins, ['fallback']), []);
  assert.equal(empty.calls.set, 0);
});

test('H01 migra una versión anterior sin mutar y solo guarda la nueva si valida', () => {
  const oldRaw = JSON.stringify({ volume: 0.9, tone: 'radar' });
  const env = installStorage({ old_sound: oldRaw, old_bad: '{"volume":7}', old_number: '2.5' });
  const parse = (value: unknown) => {
    const r = asRecord(value);
    return r && typeof r.volume === 'number' && r.volume >= 0 && r.volume <= 1
      ? { volume: r.volume, tone: pickString(r.tone, 'siren', ['siren', 'radar'] as const) } : undefined;
  };
  const migrated = readPreference('new_sound', parse, { volume: 0.5, tone: 'siren' as const }, { key: 'old_sound', transform: value => value });
  assert.deepEqual(migrated, { volume: 0.9, tone: 'radar' });
  assert.equal(env.data.get('old_sound'), oldRaw);
  assert.deepEqual(JSON.parse(env.data.get('new_sound')!), { volume: 0.9, tone: 'radar' });

  const bad = readPreference('new_bad', parse, { volume: 0.5, tone: 'siren' as const }, { key: 'old_bad', transform: value => value });
  assert.deepEqual(bad, { volume: 0.5, tone: 'siren' });
  assert.equal(env.data.has('new_bad'), false);
  assert.equal(env.data.get('old_bad'), '{"volume":7}');

  const num = readPreference('new_num', value => typeof value === 'number' && value >= 0 ? value : undefined, 1, { key: 'old_number', transform: value => value });
  assert.equal(num, 2.5);
  assert.equal(env.data.get('new_num'), '2.5');
});

test('H01 conserva acentos, recarga desde almacenamiento y una clave dañada no borra las demás', () => {
  const env = installStorage({ sibling: JSON.stringify({ text: 'señal previa' }) });
  const value = { query: 'Bitcóin / señal', note: 'ñandú, áéíóú' };
  assert.equal(writePreference('acentos', value), true);
  assert.equal(env.data.get('acentos'), JSON.stringify(value));
  resetPreferencesStatusForTests();
  assert.deepEqual(readPreference('acentos', parsed => asRecord(parsed) ? { query: String(asRecord(parsed)!.query), note: String(asRecord(parsed)!.note) } : undefined, { query: '', note: '' }), value);
  env.data.set('acentos', '{roto');
  assert.deepEqual(readPreference('acentos', parsed => asRecord(parsed) ? { query: String(asRecord(parsed)!.query), note: String(asRecord(parsed)!.note) } : undefined, { query: '', note: '' }), { query: '', note: '' });
  assert.equal(env.data.get('sibling'), JSON.stringify({ text: 'señal previa' }));
  assert.equal(env.data.get('acentos'), '{roto');
});

test('H02 acepta un cambio externo en memoria sin reescribirlo y luego lee el valor de la otra pestaña', () => {
  const env = installStorage({ pins: '["AAAUSDT"]' });
  assert.deepEqual(readPreference('pins', sharedPins, []), ['AAAUSDT']);
  const external = JSON.stringify(['BBBUSDT', 'AAAUSDT']);
  env.data.set('pins', external);
  acceptExternalPreference('pins', external);
  assert.deepEqual(readPreference('pins', sharedPins, []), ['BBBUSDT', 'AAAUSDT']);
  const writes = env.calls.set;
  assert.equal(writePreference('pins', ['BBBUSDT', 'AAAUSDT']), true);
  assert.equal(env.calls.set, writes);
});

test('H01 evita escrituras repetidas, conserva memoria si falla la cuota y detecta acceso denegado', () => {
  const env = installStorage({ prefs: '{"a":1}' });
  assert.equal(writePreference('prefs', { a: 1 }), true);
  assert.equal(env.calls.set, 0);
  assert.equal(writePreference('other', { n: 0 }), true);
  assert.equal(writePreference('other', { n: 0 }), true);
  assert.equal(env.calls.set, 1);
  assert.equal(preferenceWriteCount(), 1);

  const quota = installStorage();
  quota.options.writeError = true;
  resetPreferencesStatusForTests();
  assert.equal(writePreference('quota', { text: 'hola' }), false);
  assert.equal(storageUnavailable(), true);
  assert.deepEqual(readPreference('quota', value => asRecord(value) ? { text: pickString(asRecord(value)!.text, '') } : undefined, { text: '' }), { text: 'hola' });
  assert.equal(writePreference('quota', { text: 'hola' }), true);
  assert.equal(quota.calls.set, 1);

  const saved = installStorage({ raw_flag: 'false', legacy_mode: 'up' });
  assert.equal(parseLegacyRaw(readPreferenceRaw('raw_flag')), false);
  assert.equal(parseLegacyRaw(readPreferenceRaw('legacy_mode')), 'up');
  assert.equal(writePreferenceRaw('raw_flag', 'true'), true);
  assert.equal(saved.data.get('raw_flag'), 'true');
  assert.equal(writePreferenceRaw('raw_flag', 'true'), true);
  assert.equal(saved.calls.set, 1);

  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
    resetPreferencesStatusForTests();
    assert.equal(readPreference('x', value => typeof value === 'string' ? value : undefined, 'fallback'), 'fallback');
    assert.equal(preferenceReadClean('x'), false);
    assert.equal(storageUnavailable(), true);
    assert.equal(writePreference('x', 'guardado en memoria'), false);
    assert.equal(readPreference('x', value => typeof value === 'string' ? value : undefined, 'fallback'), 'guardado en memoria');
    assert.equal(STORAGE_SESSION_MESSAGE, 'Los cambios se conservarán solo en esta sesión.');
  } finally { restoreStorage(); }
});
