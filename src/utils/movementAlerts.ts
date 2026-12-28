import type { Pace } from './pace';
import { FRESHNESS_MS } from './freshness';

type Candidate = { armed: boolean; since?: number; firstPriceTime?: number };
export class MovementAlerts {
  private scope = '';
  private candidates = new Map<string, Candidate>();
  private lastAlerts = new Map<string, number>();

  update(scope: string, rows: { symbol: string; pace?: Pace }[], now: number): string[] {
    if (scope !== this.scope) { this.scope = scope; this.candidates.clear(); }
    const present = new Set(rows.map(r => r.symbol));
    for (const symbol of this.candidates.keys()) if (!present.has(symbol)) this.candidates.delete(symbol);
    const result: string[] = [];
    for (const { symbol, pace } of rows) {
      const state = this.candidates.get(symbol) ?? { armed: true };
      this.candidates.set(symbol, state);
      if (!pace || !Number.isFinite(pace.range) || !pace.updatedAt || pace.updatedAt > now || now - pace.updatedAt > FRESHNESS_MS.observedMovement) { state.since = undefined; continue; }
      // Hysteresis avoids a new alarm when the range oscillates around 0.5%.
      if (pace.range! < 0.35) state.armed = true;
      if (pace.range! + 1e-10 < 0.5) { state.since = undefined; continue; }
      if (!state.armed) continue;
      if (state.since === undefined) { state.since = now; state.firstPriceTime = pace.updatedAt; }
      if (now - state.since < 10_000 || pace.updatedAt <= state.firstPriceTime!) continue;
      const key = `${scope}:${symbol}`, previous = this.lastAlerts.get(key);
      if (previous !== undefined && now - previous < 300_000) continue;
      state.armed = false; state.since = undefined;
      this.lastAlerts.set(key, now); result.push(symbol);
    }
    if (this.lastAlerts.size > 2000) for (const [key, at] of this.lastAlerts) if (now - at > 86_400_000) this.lastAlerts.delete(key);
    return result;
  }
}
