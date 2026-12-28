import { percentChange, type Candle } from './analysis';

const minute = 60_000;
const recentBreakMs = 5 * minute;
const extendedPct = 3;

export const riseBaseRules = [
  { period: '5 min', minutes: 5, resolution: 1, maxRangePct: 1.5, breakPct: 0.3 },
  { period: '15 min', minutes: 15, resolution: 1, maxRangePct: 1.5, breakPct: 0.25 },
  { period: '1 h', minutes: 60, resolution: 5, maxRangePct: 3, breakPct: 0.5 },
  { period: '24 h', minutes: 1440, resolution: 5, maxRangePct: 6, breakPct: 0.75 },
] as const;

type Rule = (typeof riseBaseRules)[number];
type Base = {
  period: Rule['period'];
  low: number;
  high: number;
  rangePct: number;
  trigger: number;
};
type ClosedBreak = { base: Base; at: number; peak: number };
export type RiseBaseScan = {
  through: number;
  bases: Base[];
  breaks: ClosedBreak[];
};
export type RiseBaseReading = Base & {
  stage: 'watch' | 'live' | 'closed' | 'extended';
  aboveHighPct: number;
  toTriggerPct: number;
  breakAt?: number;
};

function findBase(rule: Rule, minuteBars: Candle[], fiveMinuteBars: Candle[], end: number): Base | undefined {
  const size = rule.resolution * minute;
  const edge = Math.floor(end / size) * size;
  const start = edge - rule.minutes * minute;
  const series = rule.resolution === 1 ? minuteBars : fiveMinuteBars;
  const bars = series.filter(bar => bar.time >= start && bar.time < edge);
  if (bars.length !== rule.minutes / rule.resolution ||
      bars.some((bar, index) => bar.time !== start + index * size || bar.closeTime !== bar.time + size - 1) ||
      bars.filter(bar => bar.quoteVolume > 0).length < bars.length / 2) return;

  // Add the completed minutes since the last five-minute close.
  const tail = minuteBars.filter(bar => bar.time >= edge && bar.time < end);
  if (tail.length !== (end - edge) / minute ||
      tail.some((bar, index) => bar.time !== edge + index * minute)) return;

  let low = Infinity;
  let high = 0;
  for (const bar of [...bars, ...tail]) {
    low = Math.min(low, bar.low);
    high = Math.max(high, bar.high);
  }
  const rangePct = percentChange(high, low);
  if (!Number.isFinite(rangePct) || rangePct > rule.maxRangePct) return;
  return { period: rule.period, low, high, rangePct, trigger: high * (1 + rule.breakPct / 100) };
}

export function scanRiseBases(minutes: Candle[], fiveMinutes: Candle[], observedAt: number): RiseBaseScan | undefined {
  const closed = minutes.filter(bar => bar.closeTime < observedAt && bar.closeTime === bar.time + minute - 1);
  const latest = closed.at(-1);
  if (!latest || observedAt - latest.closeTime > minute) return;
  const through = latest.closeTime + 1;
  const recent = closed.slice(-recentBreakMs / minute);
  const bases: Base[] = [];
  const breaks: ClosedBreak[] = [];

  for (const rule of riseBaseRules) {
    const base = findBase(rule, closed, fiveMinutes, through);
    if (base) bases.push(base);

    for (const [index, bar] of recent.entries()) {
      const prior = findBase(rule, closed, fiveMinutes, bar.time);
      if (!prior || bar.quoteVolume <= 0 || bar.close < prior.trigger) continue;
      const subsequent = recent.slice(index);
      if (subsequent.some((item, offset) => item.time !== bar.time + offset * minute || item.close <= prior.high)) continue;
      breaks.push({ base: prior, at: bar.closeTime, peak: Math.max(...subsequent.map(item => item.high)) });
      break;
    }
  }
  return { through, bases, breaks };
}

export function readRiseBases(scan: RiseBaseScan | undefined, price: number, priceAt: number, now: number): RiseBaseReading[] | undefined {
  if (!scan || !Number.isFinite(price) || price <= 0 || priceAt < scan.through ||
      priceAt > now + 1_000 || now - priceAt > 30_000 || now - scan.through >= 2 * minute) return;

  const readings: RiseBaseReading[] = [];
  for (const { period } of riseBaseRules) {
    const breakout = scan.breaks.find(event => event.base.period === period && now - event.at <= recentBreakMs && price > event.base.high);
    const base = breakout?.base ?? scan.bases.find(item => item.period === period);
    if (!base || price < base.low) continue;
    const aboveHighPct = percentChange(price, base.high);
    const toTriggerPct = Math.max(0, percentChange(base.trigger, price));
    const extended = percentChange(Math.max(price, breakout?.peak ?? price), base.high) > extendedPct;
    const stage = breakout || price >= base.trigger
      ? extended ? 'extended' : breakout ? 'closed' : 'live'
      : 'watch';
    readings.push({ ...base, stage, aboveHighPct, toTriggerPct, breakAt: breakout?.at });
  }
  return readings.length ? readings : undefined;
}
