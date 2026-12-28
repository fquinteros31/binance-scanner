import type { Candle } from './analysis';
const cache = new WeakMap<Candle, Map<string, { candles: Candle[]; value: unknown }>>();
// Reuse a calculation only while every closed input candle is unchanged.
export function closedCalculation<T>(candles: Candle[], key: string, calculate: () => T): T {
  const last = candles.at(-1);
  if (!last) return calculate();
  const values = cache.get(last) ?? new Map();
  const saved = values.get(key);
  if (saved && saved.candles.length === candles.length && candles.every((k,i)=>k===saved.candles[i])) return saved.value as T;
  const value = calculate();
  values.set(key,{candles,value}); cache.set(last,values);
  return value;
}
