import type { Candle } from './analysis';
import type { PriceSample } from './pace';
export type RecentLow = { low: number; rebound: number; earliest: number; latest: number; start: number; updatedAt: number };
// Monotonic deque: only quotes that can still become the window minimum survive.
export function appendLow(rows: PriceSample[], at: number, price: number, now: number): PriceSample[] {
  const next = rows.filter(([t]) => t >= now - 900_000);
  if (!Number.isFinite(at) || !Number.isFinite(price) || price <= 0 || at > now || at <= (next.at(-1)?.[0] ?? 0)) return next;
  while (next.length && next.at(-1)![1] >= price) next.pop();
  next.push([at, price]); return next;
}
export function recentLow(candles: Candle[] | undefined, observed: PriceSample[], price: number, priceAt: number, analysisAt: number, now: number): RecentLow | undefined {
  if (!candles?.length || now - analysisAt > 180_000 || analysisAt > now || now - priceAt > 30_000 || priceAt > now || !Number.isFinite(price) || price <= 0) return;
  // Include the boundary candle, disclosing 15–20 min coverage rather than
  // pretending its low has an exact trade timestamp inside a rolling 15 min.
  const start = Math.floor((now - 900_000) / 300_000) * 300_000;
  const rows = candles.filter(c => c.time >= start && c.time <= analysisAt && c.time <= now);
  if (!rows.length || rows[0].time !== start || rows.at(-1)!.time !== Math.floor(analysisAt / 300_000) * 300_000 || rows.some((c, i) => !Number.isFinite(c.low) || c.low <= 0 || (i > 0 && c.time - rows[i - 1].time !== 300_000))) return;
  let low = price, earliest = priceAt, latest = priceAt;
  for (const c of rows) if (c.low < low || (c.low === low && Math.min(c.closeTime, analysisAt) > latest)) { low = c.low; earliest = c.time; latest = Math.min(c.closeTime, analysisAt); }
  for (const [at, value] of observed) if (at >= start && at <= now && Number.isFinite(value) && value > 0 && (value < low || (value === low && at >= latest))) { low = value; earliest = latest = at; }
  return { low, rebound: (price / low - 1) * 100, earliest, latest, start, updatedAt: priceAt };
}
