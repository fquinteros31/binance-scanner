export const PREFERENCES_VERSION = 1;
export const STORAGE_SESSION_MESSAGE = 'Los cambios se conservarán solo en esta sesión.';

type Listener = () => void;
type ReadStatus = 'valid' | 'invalid' | 'missing' | 'error' | 'legacy';
const memory = new Map<string, string>();
const readStatuses = new Map<string, ReadStatus>();
const listeners = new Set<Listener>();
let unavailable = false;
let readBlocked = false;
let writes = 0;

const notify = () => { for (const listener of listeners) listener(); };
const markUnavailable = () => { if (!unavailable) { unavailable = true; notify(); } };
const markAvailable = () => {
  readBlocked = false;
  if (unavailable) { unavailable = false; notify(); }
};

export function subscribePreferences(listener: Listener) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function storageUnavailable() { return unavailable; }
export function preferenceWriteCount() { return writes; }
export function resetPreferencesStatusForTests() {
  unavailable = false; readBlocked = false; memory.clear(); readStatuses.clear(); writes = 0; notify();
}
// Un valor ausente, válido o migrado puede persistir su forma normalizada; uno dañado o ilegible no se sobrescribe.
export function preferenceReadClean(key: string) {
  const status = readStatuses.get(key);
  return status === undefined || status === 'valid' || status === 'missing' || status === 'legacy';
}
export function preferenceReadStatus(key: string) { return readStatuses.get(key); }

// La memoria de esta sesión tiene prioridad: si el navegador deniega o llena la cuota, lo cambiado sigue disponible.
function readRawDetailed(key: string): { raw: string | null; failed: boolean } {
  const stored = memory.get(key);
  if (stored !== undefined) return { raw: stored, failed: false };
  if (readBlocked) return { raw: null, failed: true };
  try { return { raw: localStorage.getItem(key), failed: false }; }
  catch { readBlocked = true; markUnavailable(); return { raw: null, failed: true }; }
}
function readRaw(key: string): string | null { return readRawDetailed(key).raw; }

// Lee una preferencia validando desde unknown; un fallo de lectura o JSON inválido no escribe valores por defecto.
export function readPreference<T>(key: string, parse: (value: unknown) => T | undefined, fallback: T, legacy?: { key: string; transform: (value: unknown) => unknown }): T {
  const current = readRawDetailed(key);
  if (current.failed) { readStatuses.set(key, 'error'); return fallback; }
  if (current.raw !== null) {
    try {
      const parsed = parse(JSON.parse(current.raw));
      if (parsed !== undefined) { readStatuses.set(key, 'valid'); return parsed; }
    } catch { /* JSON inválido: usar fallback sin sobrescribir. */ }
    readStatuses.set(key, 'invalid');
    return fallback;
  }
  if (legacy) {
    const old = readRawDetailed(legacy.key);
    if (!old.failed && old.raw !== null) {
      try {
        const parsed = parse(legacy.transform(JSON.parse(old.raw)));
        if (parsed !== undefined) { readStatuses.set(key, 'legacy'); writePreference(key, parsed); return parsed; }
      } catch { /* La versión anterior dañada no se transforma ni se escribe. */ }
    }
  }
  readStatuses.set(key, 'missing');
  return fallback;
}

// Guarda solo si cambió la representación serializada y conserva el valor en memoria si el navegador deniega o llena la cuota.
export function writePreference<T>(key: string, value: T): boolean {
  let serialized: string | undefined;
  try { serialized = JSON.stringify(value); } catch { return false; }
  if (serialized === undefined) return false;
  if (readRaw(key) === serialized) return true;
  memory.set(key, serialized);
  writes++;
  try { localStorage.setItem(key, serialized); markAvailable(); return true; }
  catch { markUnavailable(); return false; }
}

// Un cambio recibido de otra pestaña ya está en localStorage: actualiza la memoria local sin reescribir.
export function acceptExternalPreference(key: string, raw: string): void {
  memory.set(key, raw);
  readStatuses.set(key, 'valid');
}

export function readPreferenceRaw(key: string): string | null {
  const current = readRawDetailed(key);
  if (current.failed) { readStatuses.set(key, 'error'); return null; }
  readStatuses.set(key, current.raw === null ? 'missing' : 'valid');
  return current.raw;
}
export function writePreferenceRaw(key: string, value: string): boolean {
  if (readRaw(key) === value) return true;
  memory.set(key, value);
  writes++;
  try { localStorage.setItem(key, value); markAvailable(); return true; }
  catch { markUnavailable(); return false; }
}

// Lectura de claves antiguas guardadas como texto plano (booleanos, números o modos sin JSON).
export function parseLegacyRaw(raw: string | null): unknown {
  if (raw === null) return undefined;
  try { return JSON.parse(raw); } catch { return raw; }
}

export const asRecord = (value: unknown): Record<string, unknown> | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
export const pickBoolean = (value: unknown, fallback: boolean) => typeof value === 'boolean' ? value : fallback;
export const pickNumber = (value: unknown, fallback: number, min = -Infinity, max = Infinity) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
export const pickString = <T extends string>(value: unknown, fallback: T, allowed?: readonly T[]): T => typeof value === 'string' && (!allowed || (allowed as readonly string[]).includes(value)) ? value as T : fallback;
export function pickEnumArray<T extends string>(value: unknown, allowed: readonly T[], fallback: readonly T[]): T[] {
  if (!Array.isArray(value)) return [...fallback];
  return [...new Set(value.filter((item): item is T => typeof item === 'string' && (allowed as readonly string[]).includes(item)))];
}
export function parseJsonRecord(value: unknown) { return asRecord(value); }
