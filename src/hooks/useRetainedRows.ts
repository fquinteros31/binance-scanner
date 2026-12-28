import { useState } from 'react';
import type { ProcessedCoin } from '../types';
import { retainRows, type RetentionBook } from '../utils/retention';

export function useRetainedRows(matches: ProcessedCoin[], market: ProcessedCoin[], now: number, key: string) {
  const [state, setState] = useState(() => ({ key, matches, market, now, ...retainRows(new Map() as RetentionBook, matches, market, now) }));
  // Update derived state before children/effects see it. Otherwise a new sort or
  // pin key could capture the previous frame's rows and freeze that wrong order.
  if (state.key !== key || state.matches !== matches || state.market !== market || state.now !== now) {
    const next = { key, matches, market, now, ...retainRows(state.key === key ? state.book : new Map(), matches, market, now) };
    setState(next);
    return next.rows;
  }
  return state.rows;
}
