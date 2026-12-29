import { useEffect, useRef } from 'react';
import { preferenceReadClean, writePreference, writePreferenceRaw } from './preferences';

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
