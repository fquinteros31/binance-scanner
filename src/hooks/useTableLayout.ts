import { useEffect, useRef, useState } from 'react';
import type { ProcessedCoin } from '../types';
import { advanceLayout, type Layout } from '../utils/tableOrder';

export function useTableLayout(sorted: ProcessedCoin[], market: ProcessedCoin[], key: string, now: number, held: boolean, liveOrder = false) {
  const [layout, setLayout] = useState<Layout>({ key, symbols: [], nextAt: 0 });
  const numbers = useRef(new Map<string, number>());
  useEffect(() => { for (const c of sorted) if (c.arrivalNumber !== undefined) numbers.current.set(c.symbol, c.arrivalNumber); }, [sorted]);
  // Contrato de orden: con orden por métrica (liveOrder), mientras no se interactúa (held=false) se
  // usa el orden vivo de `sorted` en cada actualización; puede refrescarse antes de los 10 s del
  // temporizador de `advanceLayout` y eso es intencional. Durante la interacción (held=true) se
  // conservan las posiciones y las filas retenidas usan el precio vivo de `market`.
  useEffect(() => { setLayout(previous => liveOrder && !held ? { key, symbols: sorted.map(c => c.symbol), nextAt: now + 10000 } : advanceLayout(previous, sorted, key, now, held)); }, [sorted, key, now, held, liveOrder]);
  const current = new Map(sorted.map(c => [c.symbol, c])), live = new Map(market.map(c => [c.symbol, c]));
  const active = liveOrder && !held ? { ...layout, symbols: sorted.map(c => c.symbol) } : layout.key === key ? layout : advanceLayout(layout, sorted, key, now, false);
  return active.symbols.flatMap(symbol => {
    const row = current.get(symbol);
    if (row) return [row];
    // Hold the target's position, but never freeze a former price or signal.
    const coin = held ? live.get(symbol) : undefined;
    return coin ? [{ ...coin, arrivalNumber: numbers.current.get(symbol), isRetainedInTable: true, secondsRemainingInRetention: 0 }] : [];
  });
}
