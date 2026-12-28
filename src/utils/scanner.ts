import type { ProcessedCoin, DropMetric, ScannerModule } from '../types';
import type { Signal } from './analysis';
import { FRESHNESS_MS, isQuoteFresh } from './freshness';

export const metricFields: Record<DropMetric, keyof ProcessedCoin> = {
  '5mChange': 'priceChange5m', '15mChange': 'priceChange15m', '30mChange': 'priceChange30m', '1hChange': 'priceChange1h', '2hChange': 'priceChange2h', '4hChange': 'priceChange4h', '8hChange': 'priceChange8h', '12hChange': 'priceChange12h', '24hChange': 'priceChangePercent', '4dChange': 'priceChange4d', '14dChange': 'priceChange14d', '7dChange': 'priceChange7d', dropFromHigh: 'dropFromHighPercent', reboundFromLow: 'reboundFromLowPercent', abnormalVolatility: 'priceChangePercent',
};
export const metricLabels: Record<DropMetric, string> = { '5mChange': '5 min', '15mChange': '15 min', '30mChange': '30 min', '1hChange': '1 h', '2hChange': '2 h', '4hChange': '4 h', '8hChange': '8 h', '12hChange': '12 h', '24hChange': '24 h', '4dChange': '4 días', '14dChange': '14 días', '7dChange': '7 días', dropFromHigh: 'Desde máx. 24 h', reboundFromLow: 'Desde mín. 24 h', abnormalVolatility: 'Caída atípica 24 h' };
export const intradayMetrics: DropMetric[] = ['5mChange', '15mChange', '30mChange', '1hChange', '2hChange', '4hChange', '8hChange', '12hChange', '24hChange', '4dChange', '7dChange', '14dChange'];
export function triggeredMetrics(coin: ProcessedCoin, metrics: DropMetric[], threshold: number, module: ScannerModule): DropMetric[] {
  if (!Number.isFinite(threshold) || threshold <= 0) return [];
  return metrics.filter(m => {
    const value = coin[metricFields[m]];
    if (typeof value !== 'number' || !Number.isFinite(value)) return false;
    if (m === 'abnormalVolatility' && !coin.isAbnormalDrop) return false;
    return module === 'dips' ? value <= -threshold : value >= threshold;
  });
}
export function formatPercent(value: number | undefined): string {
  if (!Number.isFinite(value)) return '—';
  if (value !== 0 && Math.abs(value!) < 0.01) return `${value! > 0 ? '+' : ''}${value!.toPrecision(2)}%`;
  const rounded = value!;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(2)}%`;
}
export function signalForCoin(coin: ProcessedCoin, now: number): Signal {
  if (!coin.technical || !coin.analysisUpdatedAt || now - coin.analysisUpdatedAt > FRESHNESS_MS.scannerAnalysis || !isQuoteFresh(coin.priceUpdatedAt, now, FRESHNESS_MS.quoteAcrossModules) || coin.analysisError) return { status: 'insufficient', reasons: [coin.analysisError || 'Datos pendientes o desactualizados'], updatedAt: coin.analysisUpdatedAt ?? 0 };
  if (coin.technical.support && coin.lastPrice < coin.technical.support) return { ...coin.technical, score: Math.min(35, coin.technical.score ?? 0), risk: Math.max(70, coin.technical.risk ?? 0), status: 'weak', reasons: ['Precio actual bajo el soporte: ruptura provisional, falta cierre', ...coin.technical.reasons] };
  if (Object.values(coin.history?.windows ?? {}).some(w => w.broken)) return { ...coin.technical, score: Math.min(55, coin.technical.score ?? 0), status: 'waiting', reasons: ['Nuevo mínimo intradía; esperar confirmación después de la ruptura', ...coin.technical.reasons] };
  return coin.technical;
}
