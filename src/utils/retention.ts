import type { ProcessedCoin } from '../types';

export const RETENTION_MS = 120_000;
export type RetentionBook = Map<string, { enteredAt: number; expiresAt?: number; pinned?: boolean }>;

// Called only for the active module. Missing/delisted pairs are removed immediately.
export function retainRows(previous: RetentionBook, matches: ProcessedCoin[], market: ProcessedCoin[], now: number) {
  const book: RetentionBook = new Map();
  const included = new Map(matches.map(c => [c.symbol, c]));
  for (const c of market) if (c.isPinned && !included.has(c.symbol)) included.set(c.symbol, { ...c, isOutsideFilter: true });
  const rows: ProcessedCoin[] = [...included.values()].map(c => {
    const enteredAt = previous.get(c.symbol)?.enteredAt ?? now;
    book.set(c.symbol, { enteredAt, pinned: c.isPinned });
    return { ...c, tableEnteredAt: enteredAt, isRetainedInTable: false };
  });
  const live = new Map(market.map(c => [c.symbol, c]));
  for (const [symbol, entry] of previous) {
    if (book.has(symbol) || !live.has(symbol) || (entry.pinned && !live.get(symbol)!.isPinned)) continue;
    const expiresAt = entry.expiresAt ?? now + RETENTION_MS;
    if (now >= expiresAt) continue;
    book.set(symbol, { ...entry, expiresAt });
    rows.push({ ...live.get(symbol)!, triggeredMetrics: [], isRetainedInTable: true,
      tableEnteredAt: entry.enteredAt, tableRetainedUntil: expiresAt,
      secondsRemainingInRetention: Math.ceil((expiresAt - now) / 1000) });
  }
  return { book, rows };
}
