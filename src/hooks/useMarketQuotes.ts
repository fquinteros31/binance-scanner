import { useCallback, useSyncExternalStore } from 'react';
import { emptyQuoteSnapshot, quoteStore } from '../services/quoteStore';

// Adaptador React del almacén estable de cotizaciones: instantánea inicial, cambios,
// estado de red (error/loading), tiempos y refresh deduplicado.
export function useMarketQuotes(enabled = true) {
  const subscribe = useCallback((listener: () => void) => enabled ? quoteStore.subscribe(listener) : () => {}, [enabled]);
  const getSnapshot = useCallback(() => enabled ? quoteStore.getSnapshot() : emptyQuoteSnapshot, [enabled]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const refresh = useCallback(() => enabled ? quoteStore.refresh() : Promise.resolve(), [enabled]);
  return { ...snapshot, refresh };
}
