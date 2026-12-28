export type PriceTarget = { price: number; revision: number; triggeredAt?: number };
export type PriceTargets = Record<string, PriceTarget>;
export const targetStorageKey = 'binance_scanner_price_targets_v1';
export function parseTargets(raw: unknown): PriceTargets {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([s,v]) => /^[A-Z0-9]+USDT$/.test(s) && v && typeof v === 'object' && Number.isFinite(v.price) && v.price > 0 && Number.isSafeInteger(v.revision) && v.revision > 0).map(([s,v]) => [s, { price: v.price, revision: v.revision, ...(Number.isFinite(v.triggeredAt) && v.triggeredAt > 0 ? { triggeredAt: v.triggeredAt } : {}) }]));
}
export function targetDistance(target: number | undefined, current: number) {
  const result = target && current > 0 ? (target / current - 1) * 100 : NaN;
  return Number.isFinite(result) ? result : undefined;
}
export function targetGroup(a: string, b: string, targets: PriceTargets, order: 'asc' | 'desc') {
  return (Number(!!targets[a]) - Number(!!targets[b])) * (order === 'asc' ? 1 : -1);
}
// One alert per explicitly armed level, with a fresh observation on both sides.
// No historical high/low guessing, no alert merely on loading/saving a level.
export class PriceTargetCrossings {
  private previous = new Map<string, { revision: number; price: number; at: number; target: number }>();
  private fired = new Map<string, string>();
  update(targets: PriceTargets, quotes: Array<{ symbol: string; price: number; at: number }>, now: number) {
    const available = new Map(quotes.map(q => [q.symbol,q]));
    const hits: Array<{ symbol: string; target: number; price: number; at: number; revision: number; direction: 'up'|'down' }> = [];
    for (const symbol of this.previous.keys()) if (!targets[symbol]) this.previous.delete(symbol);
    for (const symbol of this.fired.keys()) if (!targets[symbol]) this.fired.delete(symbol);
    for (const [symbol,t] of Object.entries(targets)) {
      const key = `${t.revision}:${t.price}`;
      if (this.fired.get(symbol) === key) continue;
      const q = available.get(symbol), old = this.previous.get(symbol);
      if (t.triggeredAt || !q || !Number.isFinite(q.price) || q.price <= 0 || !Number.isFinite(q.at) || q.at > now + 5000 || now - q.at > 30_000) { this.previous.delete(symbol); continue; }
      if (old && old.revision === t.revision && old.target === t.price && q.at <= old.at) continue;
      if (old && old.revision === t.revision && old.target === t.price && q.at > old.at && q.at - old.at <= 30_000) {
        if ((old.price < t.price && q.price >= t.price) || (old.price > t.price && q.price <= t.price)) { hits.push({ symbol, target: t.price, price: q.price, at: now, revision: t.revision, direction: q.price > old.price ? 'up' : 'down' }); this.fired.set(symbol,key); }
      }
      this.previous.set(symbol, { revision: t.revision, price: q.price, at: q.at, target: t.price });
    }
    return hits;
  }
}
