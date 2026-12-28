import type { Candle } from './analysis';

export type RapidDropQuote = { symbol: string; price: number; at: number };
export type RapidDropEvent = { symbol: string; dropPct: number; seconds: number; peakPrice: number; price: number; at: number; priorRisePct?: number; priorMinutes?: number };
export type RapidDropSample = [number, number];
const histories = new WeakMap<Candle[], RapidDropSample[]>();
export function rapidDropHistory(candles: Candle[]): RapidDropSample[] {
  let samples = histories.get(candles);
  if (!samples) { samples = candles.flatMap(c => [[c.time, c.open], [c.closeTime, c.close]] as RapidDropSample[]); histories.set(candles, samples); }
  return samples;
}
type State = { samples: RapidDropSample[]; history: RapidDropSample[]; lastAt: number; compactMinute?: number; reevaluate?: boolean; lastAlertPrice?: number; lastAlertAt?: number };

// Historical opens and closed prices have known timestamps. Candle highs do
// not: using their candle-open time would invent the order of a rise and fall.
export class RapidDropMonitor {
  private states = new Map<string, State>();
  private windowMs = 0;
  private priorMs = 0;
  constructor(private thresholdPct = 1, windowMinutes = 3, private priorMaxPct = 0, private priorMinutes = 60) {
    this.configure(thresholdPct, windowMinutes, priorMaxPct, priorMinutes);
  }
  configure(thresholdPct: number, windowMinutes: number, priorMaxPct: number, priorMinutes: number) {
    if (!Number.isFinite(thresholdPct) || thresholdPct < .1 || thresholdPct > 99) throw new Error('Umbral de caída rápida inválido');
    if (!Number.isFinite(windowMinutes) || windowMinutes < 1 || windowMinutes > 60) throw new Error('Ventana de caída rápida inválida');
    if (!Number.isFinite(priorMaxPct) || priorMaxPct < 0 || priorMaxPct > 99) throw new Error('Filtro previo inválido');
    if (!Number.isInteger(priorMinutes) || priorMinutes < 0 || priorMinutes > 1440) throw new Error('Período previo inválido');
    this.thresholdPct = thresholdPct; this.windowMs = windowMinutes * 60000;
    this.priorMaxPct = priorMaxPct; this.priorMinutes = priorMinutes; this.priorMs = priorMinutes * 60000;
    for (const state of this.states.values()) { state.lastAlertPrice = undefined; state.lastAlertAt = undefined; state.reevaluate = true; }
  }
  update(quote: RapidDropQuote, now: number, history?: RapidDropSample[]): RapidDropEvent | undefined {
    const { symbol, price, at } = quote;
    if (!/^[A-Z0-9]+USDT$/.test(symbol) || !Number.isFinite(price) || price <= 0 || !Number.isFinite(at) || at > now + 1000 || now - at > 15000) return;
    let state = this.states.get(symbol);
    // A late history response must also evaluate the latest (unchanged) quote.
    const newHistory = history && history !== state?.history;
    if (state && (at < state.lastAt || at === state.lastAt && !newHistory && !state.reevaluate)) return;
    if (!state || at - state.lastAt > this.windowMs) state = { samples: [], history: [], lastAt: at };
    if (history) state.history = history;
    // Keep observations for all supported settings, so editing a window does
    // not discard prices already seen. Older minutes retain extrema in order.
    const cutoff = at - 1500 * 60000;
    while (state.samples.length && state.samples[0][0] < cutoff) state.samples.shift();
    const points = new Map<number, number>();
    for (const [time, value] of state.history) if (time >= at - this.windowMs - this.priorMs - 300000 && time <= at && Number.isFinite(time) && Number.isFinite(value) && value > 0) points.set(time, value);
    for (const [time, value] of state.samples) if(time >= at - this.windowMs - this.priorMs - 300000) points.set(time, value);
    points.set(at, price);
    const series: RapidDropSample[] = [...points].sort((a, b) => a[0] - b[0]);
    const usePrior = this.priorMinutes > 0 && this.priorMaxPct > 0;
    const candidates = series.filter(([time, value]) => time >= at - this.windowMs && time < at && (price / value - 1) * 100 <= -this.thresholdPct + 1e-9)
      .sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    let event: RapidDropEvent | undefined;
    for (const peak of candidates) {
      let priorRisePct: number | undefined;
      if (usePrior) {
        const priorStart = peak[0] - this.priorMs;
        let anchor = series.length - 1;
        while (anchor >= 0 && series[anchor][0] > priorStart) anchor--;
        if (anchor < 0 || priorStart - series[anchor][0] > 300000) continue;
        const prior = series.slice(anchor).filter(([time]) => time <= peak[0]);
        if (prior.some(([time], i) => i > 0 && time - prior[i - 1][0] > 300000)) continue;
        let low = Infinity; priorRisePct = 0;
        for (const [, value] of prior) { priorRisePct = Math.max(priorRisePct, (value / low - 1) * 100); low = Math.min(low, value); }
        if (priorRisePct > this.priorMaxPct + 1e-9) continue;
      }
      const newLeg = state.lastAlertPrice === undefined || price <= state.lastAlertPrice * (1 - this.thresholdPct / 100) && at - (state.lastAlertAt ?? 0) >= 30000;
      if (newLeg) {
        event = { symbol, dropPct: (price / peak[1] - 1) * 100, seconds: Math.round((at - peak[0]) / 1000), peakPrice: peak[1], price, at,
          ...(priorRisePct === undefined ? {} : { priorRisePct, priorMinutes: this.priorMinutes }) };
        state.lastAlertPrice = price; state.lastAlertAt = at;
      }
      break;
    }
    if (!candidates.length) state.lastAlertPrice = undefined;
    if (!state.samples.length || state.samples.at(-1)![0] < at) state.samples.push([at, price]);
    // Older minutes retain their extrema and the endpoints of their largest
    // ordered rise, so compression cannot hide a disqualifying prior pump.
    const boundary = at - 60 * 60000;
    if (state.samples.length > 2 && state.samples[0][0] < boundary && state.compactMinute !== Math.floor(at / 60000)) {
      const compact: RapidDropSample[] = [];
      let bucket: RapidDropSample[] = [];
      const flush = () => {
        if (!bucket.length) return;
        const min = bucket.reduce((a, b) => b[1] < a[1] ? b : a), max = bucket.reduce((a, b) => b[1] > a[1] ? b : a);
        let low = bucket[0], riseStart = low, riseEnd = low, rise = 0;
        for (const sample of bucket) { const change = sample[1] / low[1] - 1; if (change > rise) { rise = change; riseStart = low; riseEnd = sample; } if (sample[1] < low[1]) low = sample; }
        const retained = [bucket[0], min, max, riseStart, riseEnd, bucket.at(-1)!];
        compact.push(...[...new Map(retained.map(p => [p[0], p])).values()].sort((a, b) => a[0] - b[0])); bucket = [];
      };
      for (const sample of state.samples) { if (sample[0] >= boundary) { flush(); compact.push(sample); } else { if (bucket.length && Math.floor(bucket[0][0] / 60000) !== Math.floor(sample[0] / 60000)) flush(); bucket.push(sample); } }
      flush(); state.samples = compact; state.compactMinute = Math.floor(at / 60000);
    }
    state.lastAt = at; state.reevaluate = false; this.states.set(symbol, state);
    return event;
  }
}
