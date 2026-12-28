import type { Candle } from './analysis';
export const lowMinutes = { '30m': 30, '1h': 60, '2h': 120, '4h': 240, '8h': 480, '12h': 720, '24h': 1440, '2d': 2880, '4d': 5760, '7d': 10080, '14d': 20160, '30d': 43200, '2m': 86400, '3m': 129600, '6m': 259200 };
export type LowPeriod = keyof typeof lowMinutes;
export const lowPeriods = Object.keys(lowMinutes) as LowPeriod[];
export type LowBars = { fast: Candle[]; hourly?: Candle[]; daily?: Candle[] };
export type WindowLow = { low: number; at: number; distance: number; resolution: number; updatedAt: number; observed?: boolean };
export type WindowLows = Partial<Record<LowPeriod, WindowLow>>;
// Windows are aligned outwards to source candle boundaries. The timestamp is
// the candle OPEN, not a claim about the exact instant of its low.
export function rollingLows(bars: LowBars | undefined, price: number, now: number, updatedAt: number, observed?: { price: number; at: number }): WindowLows {
  const result: WindowLows = {};
  if (!bars || !(price > 0) || !Number.isFinite(price)) return result;
  for (const period of lowPeriods) {
    const minutes = lowMinutes[period], resolution = minutes > 20160 ? 86400000 : minutes > 1440 ? 3600000 : 300000;
    const begin = new Date(now);
    if (['2m','3m','6m'].includes(period)) {
      const day=begin.getUTCDate();begin.setUTCDate(1);begin.setUTCMonth(begin.getUTCMonth()-Number(period.slice(0,-1)));
      const end=new Date(Date.UTC(begin.getUTCFullYear(),begin.getUTCMonth()+1,0)).getUTCDate();begin.setUTCDate(Math.min(day,end));
    } else begin.setTime(now-minutes*60000);
    const start = Math.floor(begin.getTime() / resolution) * resolution;
    const slice = (minutes > 20160 ? bars.daily ?? [] : minutes > 1440 ? bars.hourly ?? [] : bars.fast).filter(k => k.time >= start && k.time <= now);
    if (!slice.length || slice[0].time > start || now - slice.at(-1)!.closeTime > resolution || slice.some((k, i) => !(k.low > 0) || !Number.isFinite(k.low) || (i > 0 && k.time - slice[i - 1].time !== resolution))) continue;
    const low = slice.reduce((a, b) => b.low <= a.low ? b : a);
    const seen = observed && observed.price > 0 && observed.at <= now && now - observed.at <= minutes * 60000 && observed.price < low.low ? observed : undefined;
    const base = seen?.price ?? low.low, actualLow = Math.min(base, price);
    result[period] = { low: actualLow, at: price < base ? now : seen?.at ?? low.time, distance: (price / actualLow - 1) * 100, resolution, updatedAt, observed: !!seen || price < base };
  }
  return result;
}
