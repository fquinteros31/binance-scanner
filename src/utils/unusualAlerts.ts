import type { UnusualReading } from './unusual';
type State = { armed: boolean; since?: number; firstPriceTime?: number; direction?: string };
export class UnusualAlerts {
  private scope = '';
  private states = new Map<string, State>();
  private lastAlerts = new Map<string, number>();
  update(scope: string, rows: { symbol: string; unusual?: UnusualReading; priceUpdatedAt?: number }[], now: number): string[] {
    if (scope !== this.scope) { this.scope = scope; this.states.clear(); }
    const present = new Set(rows.map(r => r.symbol)), result: string[] = [];
    for (const symbol of this.states.keys()) if (!present.has(symbol)) this.states.delete(symbol);
    for (const row of rows) {
      const state = this.states.get(row.symbol) ?? { armed: true };
      this.states.set(row.symbol, state);
      const reading = row.unusual, priceTime = row.priceUpdatedAt ?? 0;
      if (!reading || !Number.isFinite(reading.maxRatio) || now - priceTime > 30_000 || priceTime > now) { state.since = undefined; continue; }
      if (reading.maxRatio! < 0.7) state.armed = true;
      const direction = [...new Set(reading.events.map(e => e.direction))].sort().join(',');
      if (!direction) { state.since = undefined; continue; }
      if (state.direction && direction !== state.direction) { state.armed = true; state.since = undefined; }
      state.direction = direction;
      if (!state.armed) continue;
      if (state.since === undefined) { state.since = now; state.firstPriceTime = priceTime; }
      if (now - state.since < 10_000 || priceTime <= state.firstPriceTime!) continue;
      const key = `${scope}:${row.symbol}`, last = this.lastAlerts.get(key);
      if (last !== undefined && now - last < 300_000) continue;
      result.push(row.symbol); state.armed = false; state.since = undefined; this.lastAlerts.set(key, now);
    }
    if (this.lastAlerts.size > 2000) for (const [key, at] of this.lastAlerts) if (now - at > 86_400_000) this.lastAlerts.delete(key);
    return result;
  }
}
