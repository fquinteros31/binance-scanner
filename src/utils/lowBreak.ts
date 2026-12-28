import type { Candle } from './analysis';

export const HOUR = 3_600_000;
export type LowReference = { low: number; at: number; previousClose: number; anchor: number };
export type LowBreakEvent = { symbol: string; days: number; price: number; low: number; lowAt: number; distance: number; fallPct: number; kind: 'cerca' | 'tocó' | 'rompió'; at: number };

// Exclude the live hour so a new low cannot overwrite the level being broken.
export function lowReference(bars: Candle[], days: number, anchor: number): LowReference | undefined {
  const start = anchor - days * 24 * HOUR;
  const window = bars.filter(b => b.time >= start && b.time < anchor && b.closeTime < anchor);
  if (window.length !== days * 24 || window.some((b, i) => b.time !== start + i * HOUR || !(b.low > 0) || !(b.close > 0))) return;
  const low = window.reduce((a, b) => b.low < a.low ? b : a);
  return { low: low.low, at: low.time, previousClose: window.at(-1)!.close, anchor };
}

export class LowBreakMonitor {
  private states = new Map<string, { rank: number; at: number; price: number }>();
  update(symbol: string, days: number, price: number, at: number, now: number, reference: LowReference, proximity: number): LowBreakEvent | undefined {
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(at) || Math.abs(now - at) > 30_000 || now < reference.anchor || now - reference.anchor >= HOUR) return;
    const key = `${symbol}:${days}`, prior = this.states.get(key);
    if (prior && at <= prior.at) return;
    const distance = (price / reference.low - 1) * 100;
    const rank = price < reference.low ? 3 : price === reference.low ? 2 : price <= reference.low * (1 + proximity / 100) ? 1 : 0;
    const falling = price < reference.previousClose && (!prior || price < prior.price);
    // Rearm only after leaving the band, with a small margin against noisy ticks.
    const previousRank = distance > proximity + .25 ? 0 : prior?.rank ?? 0;
    this.states.set(key, { rank: falling ? Math.max(previousRank, rank) : previousRank, at, price });
    if (!falling || !rank || rank <= previousRank) return;
    return { symbol, days, price, low: reference.low, lowAt: reference.at, distance, fallPct: (price / reference.previousClose - 1) * 100, kind: rank === 3 ? 'rompió' : rank === 2 ? 'tocó' : 'cerca', at };
  }
}
