import { useMemo, useState } from 'react';
import type { BottomTimeframe, ProcessedCoin, ScannerModule } from '../types';
import { rememberDisplay } from '../utils/displayMemory';

export function useDisplayMemory(coins: ProcessedCoin[], module: ScannerModule, periods: BottomTimeframe[], now: number) {
  const scope = JSON.stringify([module, periods]);
  const [state, setState] = useState(() => {
    const rows = coins.map(c => rememberDisplay(undefined, c, module, periods, now));
    return { input: coins, scope, now, rows, modules: new Map<ScannerModule, ProcessedCoin[]>([[module, rows]]) };
  });
  if (state.input !== coins || state.scope !== scope || state.now !== now) {
    const old = new Map<string, ProcessedCoin>((state.modules.get(module) ?? []).map(c => [c.symbol, c]));
    const rows = coins.map(c => rememberDisplay(old.get(c.symbol), c, module, periods, now));
    const next = { input: coins, scope, now, rows, modules: new Map(state.modules).set(module, rows) };
    setState(next); return next.rows;
  }
  return state.rows;
}

export function useArrivalNumbers(rows: ProcessedCoin[], module: ScannerModule) {
  const [books, setBooks] = useState(new Map<ScannerModule, Map<string, number>>());
  const original = books.get(module) ?? new Map<string, number>();
  let book = original;
  for (const row of rows) if (!book.has(row.symbol)) {
    if (book === original) book = new Map(original);
    book.set(row.symbol, book.size + 1);
  }
  if (book !== original) setBooks(new Map(books).set(module, book));
  return useMemo(() => rows.map(c => ({ ...c, arrivalNumber: book.get(c.symbol)! })), [rows, book]);
}
