import type { BottomTimeframe, DropMetric, ScannerModule } from '../types';
import { rangeHours, type RangePeriod } from './priceRange';

export type HistoryNeeds = { hourly: boolean; daily: boolean };
const hourlyLows = ['2d', '4d', '7d', '14d'];
const dailyLows = ['30d', '2m', '3m', '6m'];
const longMetrics: DropMetric[] = ['4dChange', '7dChange', '14dChange'];

// Series que realmente consumen el módulo activo, sus métricas visibles/filtradas y las distancias opcionales.
export function scannerHistoryNeeds(module: ScannerModule, metrics: readonly DropMetric[], rangePeriod: RangePeriod, lowColumns: readonly string[]): HistoryNeeds {
  const needsHourlyLow = lowColumns.some(period => hourlyLows.includes(period));
  const needsDailyLow = lowColumns.some(period => dailyLows.includes(period));
  const needsHourlyMetric = metrics.some(metric => longMetrics.includes(metric));
  const needsRangeHourly = module === 'bottoms' && rangeHours[rangePeriod] > 24;
  return {
    hourly: needsHourlyLow || needsHourlyMetric || needsRangeHourly,
    daily: module === 'bottoms' || needsDailyLow,
  };
}

export function needsMatch(needs: HistoryNeeds, cached: { samples?: { hourly?: unknown }; lowBars?: { daily?: unknown } } | undefined) {
  if (!cached) return true;
  if (needs.hourly && !cached.samples?.hourly) return true;
  if (needs.daily && !cached.lowBars?.daily) return true;
  return false;
}

export function normalizeHistoryNeeds(value: HistoryNeeds | boolean | undefined, module: ScannerModule): HistoryNeeds {
  if (typeof value === 'object' && value !== null) return value;
  const includeLong = value === true;
  return { hourly: includeLong || module !== 'bottoms', daily: includeLong || module === 'bottoms' };
}

export type { BottomTimeframe };
