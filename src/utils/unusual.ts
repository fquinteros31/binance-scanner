import type { ProcessedCoin } from '../types';
import type { Candle } from './analysis';
import { dropContext, type DropContext } from './dropContext';
import { FRESHNESS_MS, isQuoteFresh } from './freshness';

export const unusualPeriods = ['5m', '15m', '30m', '1h', '2h', '4h'] as const;
export type UnusualPeriod = typeof unusualPeriods[number] | '1m';
const settings = { '5m': { steps: 1, floor: 2 }, '15m': { steps: 3, floor: 3 }, '30m': { steps: 6, floor: 5 }, '1h': { steps: 12, floor: 8 }, '2h': { steps: 24, floor: 12 }, '4h': { steps: 48, floor: 16 } };
export type UnusualProfile = 'crypto' | 'bstocks' | 'majors' | 'watch';
export type UnusualCapabilityProfile = UnusualProfile | 'scanner' | 'watch-crypto' | 'watch-stocks';
export type ResolvedUnusualProfile = 'crypto' | 'bstocks' | 'majors' | 'watch-crypto' | 'watch-stocks';
export type UnusualCapabilities = {
  profile: ResolvedUnusualProfile;
  windows: readonly UnusualPeriod[];
  minimumSamples: number;
  samplesByWindow: Partial<Record<UnusualPeriod, number>>;
  description: string;
  label: string;
  historyBased: boolean;
};
const stockFloors = { '5m': 2, '15m': 2, '30m': 2, '1h': 2, '2h': 2, '4h': 3 };
export type UnusualReference = { typical: number; threshold: number; samples: number; profile?: UnusualCapabilityProfile };
export type UnusualBaseline = Partial<Record<UnusualPeriod, UnusualReference>>;
export type UnusualWindow = UnusualReference & { period: UnusualPeriod; change: number; ratio: number; direction: 'up' | 'down'; unusual: boolean; context?: DropContext };
export type UnusualReading = { windows: UnusualWindow[]; events: UnusualWindow[]; maxRatio?: number; reason?: string; stale?: boolean; profile?: UnusualCapabilityProfile };
export function unusualEventLabel(window: Pick<UnusualWindow, 'direction' | 'period' | 'change'>): string {
  return `${window.direction === 'up' ? 'Subida' : 'Bajada'} inusual ${window.period} ${window.change >= 0 ? '+' : ''}${window.change.toFixed(2)}%`;
}
const median = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b), middle = Math.floor(sorted.length / 2); return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2; };
const minuteByPeriod: Record<UnusualPeriod, number> = { '1m': 1, '5m': 5, '15m': 15, '30m': 30, '1h': 60, '2h': 120, '4h': 240 };
const baselineWindows = ['5m', '15m', '30m', '1h'] as const;
const baselineSamples = (windows: readonly UnusualPeriod[]): Partial<Record<UnusualPeriod, number>> => Object.fromEntries(windows.map(period => [period, period === '1m' ? 1 : 289 + settings[period].steps]));

// Cada perfil declara solo las ventanas que su ruta calcula de verdad. La UI,
// el detalle, las alertas y las exportaciones consumen esta misma tabla.
export function unusualCapabilities(profile: UnusualCapabilityProfile = 'crypto'): UnusualCapabilities {
  const normalized: ResolvedUnusualProfile = profile === 'scanner' ? 'crypto' : profile === 'watch' ? 'watch-crypto' : profile;
  let windows: readonly UnusualPeriod[];
  let description: string;
  let historyBased = true;
  if (normalized === 'bstocks') {
    windows = baselineWindows;
    description = 'bStocks: ventanas 5m, 15m, 30m y 1h frente a una referencia de 24 h en velas cerradas de 5m; no calcula 1m ni 2h/4h.';
  } else if (normalized === 'majors') {
    windows = baselineWindows;
    description = 'Majors: ventanas 5m, 15m, 30m y 1h con umbrales fijos (1,5 % y 2 % en 1h) frente a 24 h de velas cerradas de 5m.';
  } else if (normalized === 'watch-stocks') {
    windows = ['1m', '5m', '15m', '30m', '1h'];
    historyBased = false;
    description = 'Mi seguimiento bStocks: cambio móvil en 1m, 5m, 15m, 30m y 1h con velas cerradas de 1 min; 1m usa un umbral fijo de 2 % y el resto tu umbral configurable.';
  } else if (normalized === 'watch-crypto') {
    windows = ['1m', '5m', '15m', '30m', '1h', '2h'];
    historyBased = false;
    description = 'Mi seguimiento cripto: cambio móvil en 1m, 5m, 15m, 30m, 1h y 2h con velas cerradas de 1 min; 1m usa un umbral fijo de 2 % y el resto tu umbral configurable.';
  } else {
    windows = ['1m', '5m', '15m', '30m', '1h'];
    description = 'Escáner: 1m desde el minuto cerrado y ventanas 5m, 15m, 30m y 1h frente a 24 h de velas cerradas de 5m (1m exige un minuto cerrado; la referencia usa 289 muestras).';
  }
  const samplesByWindow = normalized === 'crypto'
    ? { '1m': 1, ...baselineSamples(baselineWindows) }
    : historyBased
      ? baselineSamples(windows)
      : Object.fromEntries(windows.map(period => [period, minuteByPeriod[period] + 1]));
  const minimumSamples = Math.max(...Object.values(samplesByWindow).filter((value): value is number => typeof value === 'number'));
  return { profile: normalized, windows, minimumSamples, samplesByWindow, description, label: windows.join(' / '), historyBased };
}

// The reference excludes the candidate window, uses 24 h of closed continuous
// candles, and compares non-overlapping returns of the same nominal duration.
export function unusualBaseline(candles: Candle[], now: number, profile: UnusualProfile = 'crypto'): UnusualBaseline {
  const closed = candles.filter(c => c.closeTime < now);
  const result: UnusualBaseline = {};
  if (!closed.length || now - closed.at(-1)!.closeTime > 600_000) return result;
  const capabilities = unusualCapabilities(profile);
  for (const period of unusualPeriods) {
    if (!capabilities.windows.includes(period)) continue;
    const { steps, floor } = settings[period];
    const end = closed.length - 1 - steps;
    const sample = closed.slice(Math.max(0, end - 288), end + 1);
    const continuous = closed.slice(Math.max(0, end - 288));
    if (sample.length !== 289 || continuous.some((c, i) => !Number.isFinite(c.close) || c.close <= 0 || (i > 0 && c.time - continuous[i - 1].time !== 300_000))) continue;
    const moves: number[] = [];
    for (let i = steps; i < sample.length; i += steps) moves.push(Math.abs((sample[i].close / sample[i - steps].close - 1) * 100));
    const typical = median(moves), mad = median(moves.map(v => Math.abs(v - typical)));
    result[period] = { typical, threshold: profile === 'bstocks' ? Math.max(stockFloors[period], typical * 3, typical + 4 * 1.4826 * mad) : profile === 'majors' ? (period === '1h' ? 2 : 1.5) : Math.max(floor, typical * 3, typical + 4 * 1.4826 * mad), samples: moves.length, profile: capabilities.profile };
  }
  return result;
}

export function readUnusual(coin: ProcessedCoin, baseline: UnusualBaseline | undefined, now: number, samples?: Array<[number, number]>, profile: UnusualProfile = 'crypto'): UnusualReading {
  const capabilities = unusualCapabilities(profile);
  if (!coin.analysisUpdatedAt || now - coin.analysisUpdatedAt > FRESHNESS_MS.scannerAnalysis || !isQuoteFresh(coin.priceUpdatedAt, now, FRESHNESS_MS.quoteAcrossModules) || coin.analysisError) return { windows: [], events: [], reason: 'Datos pendientes o desactualizados', profile: capabilities.profile };
  const windows: UnusualWindow[] = [];
  if (capabilities.windows.includes('1m') && coin.pace?.closedMinute && coin.pace.net !== undefined && coin.pace.updatedAt && now - coin.pace.updatedAt <= FRESHNESS_MS.closedMinutePace) {
    const change = coin.pace.net, threshold = 2;
    windows.push({ period: '1m', change, ratio: Math.abs(change) / threshold, direction: change >= 0 ? 'up' : 'down', unusual: Math.abs(change) >= threshold, threshold, typical: 0, samples: 1, profile: capabilities.profile });
  }
  for (const period of unusualPeriods) {
    if (!capabilities.windows.includes(period)) continue;
    const reference = baseline?.[period], change = coin[`priceChange${period}`];
    if (!reference || !Number.isFinite(change) || !Number.isFinite(reference.threshold) || reference.threshold <= 0) continue;
    windows.push({ ...reference, profile: capabilities.profile, period, change, direction: change >= 0 ? 'up' : 'down', ratio: Math.abs(change) / reference.threshold, unusual: Math.abs(change) + 1e-10 >= reference.threshold, context: dropContext(samples, settings[period].steps * 5, change, now) });
  }
  const events = windows.filter(w => w.unusual).sort((a, b) => b.ratio - a.ratio);
  const missing = capabilities.windows.filter(period => !windows.some(window => window.period === period));
  return { windows, events, maxRatio: windows.length ? Math.max(...windows.map(w => w.ratio)) : undefined, reason: missing.length ? `Midiendo ${missing.join(', ')}: falta historial continuo` : undefined, profile: capabilities.profile };
}
