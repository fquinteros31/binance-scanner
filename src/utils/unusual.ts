import type { ProcessedCoin } from '../types';
import type { Candle } from './analysis';
import { dropContext, type DropContext } from './dropContext';
import { FRESHNESS_MS, isQuoteFresh } from './freshness';

export const unusualPeriods = ['5m', '15m', '30m', '1h', '2h', '4h'] as const;
export type UnusualPeriod = typeof unusualPeriods[number] | '1m';
const settings = { '5m': { steps: 1, floor: 2 }, '15m': { steps: 3, floor: 3 }, '30m': { steps: 6, floor: 5 }, '1h': { steps: 12, floor: 8 }, '2h': { steps: 24, floor: 12 }, '4h': { steps: 48, floor: 16 } };
export type UnusualProfile = 'crypto' | 'bstocks' | 'majors' | 'watch';
const stockFloors = { '5m': 2, '15m': 2, '30m': 2, '1h': 2, '2h': 2, '4h': 3 };
export type UnusualReference = { typical: number; threshold: number; samples: number; profile?: UnusualProfile };
export type UnusualBaseline = Partial<Record<UnusualPeriod, UnusualReference>>;
export type UnusualWindow = UnusualReference & { period: UnusualPeriod; change: number; ratio: number; direction: 'up' | 'down'; unusual: boolean; context?: DropContext };
export type UnusualReading = { windows: UnusualWindow[]; events: UnusualWindow[]; maxRatio?: number; reason?: string; stale?: boolean };
const median = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b), middle = Math.floor(sorted.length / 2); return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2; };

// The reference excludes the candidate window, uses 24 h of closed continuous
// candles, and compares non-overlapping returns of the same nominal duration.
export function unusualBaseline(candles: Candle[], now: number, profile: UnusualProfile = 'crypto'): UnusualBaseline {
  const closed = candles.filter(c => c.closeTime < now);
  const result: UnusualBaseline = {};
  if (!closed.length || now - closed.at(-1)!.closeTime > 600_000) return result;
  for (const period of unusualPeriods) {
    if ((period === '2h' || period === '4h') && profile !== 'watch') continue;
    const { steps, floor } = settings[period];
    const end = closed.length - 1 - steps;
    const sample = closed.slice(Math.max(0, end - 288), end + 1);
    const continuous = closed.slice(Math.max(0, end - 288));
    if (sample.length !== 289 || continuous.some((c, i) => !Number.isFinite(c.close) || c.close <= 0 || (i > 0 && c.time - continuous[i - 1].time !== 300_000))) continue;
    const moves: number[] = [];
    for (let i = steps; i < sample.length; i += steps) moves.push(Math.abs((sample[i].close / sample[i - steps].close - 1) * 100));
    const typical = median(moves), mad = median(moves.map(v => Math.abs(v - typical)));
    result[period] = { typical, threshold: profile === 'bstocks' ? Math.max(stockFloors[period], typical * 3, typical + 4 * 1.4826 * mad) : profile === 'majors' ? (period === '1h' ? 2 : 1.5) : Math.max(floor, typical * 3, typical + 4 * 1.4826 * mad), samples: moves.length, ...(profile !== 'crypto' ? { profile } : {}) };
  }
  return result;
}

export function readUnusual(coin: ProcessedCoin, baseline: UnusualBaseline | undefined, now: number, samples?: Array<[number, number]>): UnusualReading {
  if (!coin.analysisUpdatedAt || now - coin.analysisUpdatedAt > FRESHNESS_MS.scannerAnalysis || !isQuoteFresh(coin.priceUpdatedAt, now, FRESHNESS_MS.quoteAcrossModules) || coin.analysisError) return { windows: [], events: [], reason: 'Datos pendientes o desactualizados' };
  const windows: UnusualWindow[] = [];
  if(coin.pace?.closedMinute && coin.pace.net!==undefined && coin.pace.updatedAt && now-coin.pace.updatedAt<=FRESHNESS_MS.closedMinutePace){
    const change=coin.pace.net,threshold=2;
    windows.push({period:'1m',change,ratio:Math.abs(change)/threshold,direction:change>=0?'up':'down',unusual:Math.abs(change)>=threshold,threshold,typical:0,samples:1});
  }
  for (const period of unusualPeriods) {
    const reference = baseline?.[period], change = coin[`priceChange${period}`];
    if (!reference || !Number.isFinite(change) || !Number.isFinite(reference.threshold) || reference.threshold <= 0) continue;
    windows.push({ ...reference, period, change, direction: change >= 0 ? 'up' : 'down', ratio: Math.abs(change) / reference.threshold, unusual: Math.abs(change) + 1e-10 >= reference.threshold, context: dropContext(samples, settings[period].steps * 5, change, now) });
  }
  const events = windows.filter(w => w.unusual).sort((a, b) => b.ratio - a.ratio);
  return { windows, events, maxRatio: windows.length ? Math.max(...windows.map(w => w.ratio)) : undefined, reason: windows.length < Object.keys(baseline ?? {}).length ? 'Falta historial continuo para algunos períodos' : undefined };
}
