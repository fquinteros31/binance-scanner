import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { acceptExternalPreference, preferenceReadClean, writePreference, writePreferenceRaw } from './preferences';

// La primera escritura solo persiste si la lectura inicial fue limpia (ausente o válida), nunca sobre JSON dañado o acceso fallido.
// Además tolera la doble ejecución de efectos de StrictMode comparando el último valor visto.
export function usePersistedPreference<T>(key: string, value: T, enabled = true) {
  const last = useRef<{ key: string; serialized: string; enabled: boolean } | null>(null);
  useEffect(() => {
    const serialized = JSON.stringify(value) ?? 'undefined';
    const previous = last.current;
    last.current = { key, serialized, enabled };
    if (previous && previous.key === key && previous.serialized === serialized && previous.enabled === enabled) return;
    if (!enabled) return;
    if (!previous && !preferenceReadClean(key)) return;
    writePreference(key, value);
  }, [key, value, enabled]);
}

// Aplica cambios externos validados de una clave concreta; no escucha borradores ni navegación.
export function useSyncedPreference<T>(key: string, parse: (value: unknown) => T | undefined, setValue: Dispatch<SetStateAction<T>>) {
  const parseRef = useRef(parse); parseRef.current = parse;
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key || event.newValue === null) return;
      let raw: unknown;
      try { raw = JSON.parse(event.newValue); } catch { return; }
      const next = parseRef.current(raw);
      if (next === undefined) return;
      acceptExternalPreference(key, event.newValue);
      setValue(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key, setValue]);
}

export function usePersistedRawPreference(key: string, value: string, enabled = true) {
  const last = useRef<{ key: string; value: string; enabled: boolean } | null>(null);
  useEffect(() => {
    const previous = last.current;
    last.current = { key, value, enabled };
    if (previous && previous.key === key && previous.value === value && previous.enabled === enabled) return;
    if (!enabled) return;
    if (!previous && !preferenceReadClean(key)) return;
    writePreferenceRaw(key, value);
  }, [key, value, enabled]);
}
