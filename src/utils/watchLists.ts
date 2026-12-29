// Separa la lista de seguimiento en valores bStocks y cripto sin duplicar ni perder símbolos.
export function partitionWatchSymbols(watchSymbols: readonly unknown[], bstockSymbols: ReadonlySet<string>) {
  const stocks: string[] = [];
  const crypto: string[] = [];
  const seen = new Set<string>();
  for (const raw of watchSymbols) {
    if (typeof raw !== 'string') continue;
    const symbol = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!/^[A-Z0-9]+USDT$/.test(symbol) || seen.has(symbol)) continue;
    seen.add(symbol);
    (bstockSymbols.has(symbol) ? stocks : crypto).push(symbol);
  }
  return { stocks, crypto };
}

// Al editar una lista se conservan siempre los símbolos de la otra.
export function mergeWatchList(other: readonly string[], edited: readonly string[]) {
  const merged = new Set<string>();
  for (const symbol of [...other, ...edited]) if (typeof symbol === 'string' && /^[A-Z0-9]+USDT$/.test(symbol)) merged.add(symbol);
  return [...merged];
}
