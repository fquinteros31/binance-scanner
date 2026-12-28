export type ConfirmationObservation = { symbol: string; confirmed: boolean; available: boolean; priceTime: number; candleTime: number };
type Candidate = { armed: boolean; since?: number; firstPriceTime?: number };

// No alert on initial discovery of an already-confirmed coin. Observe a real
// transition, sustain it for 10 s, then require another price observation.
export class ConfirmationAlerts {
  private scope = '';
  private candidates = new Map<string, Candidate>();
  private cooldowns = new Map<string, { at: number; candle: number }>();

  update(scope: string, rows: ConfirmationObservation[], now: number): string[] {
    if (scope !== this.scope) { this.scope = scope; this.candidates.clear(); }
    const present = new Set(rows.map(r => r.symbol));
    for (const symbol of this.candidates.keys()) if (!present.has(symbol)) this.candidates.delete(symbol);
    const confirmed: string[] = [];
    for (const row of rows) {
      const state = this.candidates.get(row.symbol) ?? { armed: false };
      this.candidates.set(row.symbol, state);
      if (!row.available) { state.since = undefined; state.armed = false; continue; }
      if (!row.confirmed) { state.armed = true; state.since = undefined; continue; }
      if (!state.armed) continue;
      if (state.since === undefined) { state.since = now; state.firstPriceTime = row.priceTime; }
      if (now - state.since < 10_000 || row.priceTime <= state.firstPriceTime!) continue;
      const key = `${scope}:${row.symbol}`, previous = this.cooldowns.get(key);
      if (previous && (now - previous.at < 300_000 || row.candleTime <= previous.candle)) continue;
      confirmed.push(row.symbol); state.armed = false; state.since = undefined;
      this.cooldowns.set(key, { at: now, candle: row.candleTime });
    }
    if (this.cooldowns.size > 2000) for (const [key, value] of this.cooldowns) if (now - value.at > 86_400_000) this.cooldowns.delete(key);
    return confirmed;
  }
}
