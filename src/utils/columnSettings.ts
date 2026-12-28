import { bottomTimeframes } from '../types';
import type { BottomTimeframe, DropMetric, ScannerModule } from '../types';
import { metricFields, intradayMetrics } from './scanner';
export type ColumnSettings = { periods: Record<ScannerModule, DropMetric[]>; bottoms: BottomTimeframe[] };
export function columnSettings(saved: unknown, defaults: {periods:Partial<Record<ScannerModule,DropMetric[]>>;bottoms:BottomTimeframe[]}): ColumnSettings {
  const source = saved && typeof saved === 'object' ? saved as Partial<ColumnSettings> : {};
  const periods = { dips:[],pumps:[],bottoms:[],opportunities:[],pace:[], ...defaults.periods } as Record<ScannerModule,DropMetric[]>;
  for (const module of ['dips', 'pumps', 'bottoms', 'opportunities','pace'] as const) {
    const value = source.periods?.[module];
    if (Array.isArray(value)) periods[module] = [...new Set(value.filter(m => typeof m === 'string' && Object.hasOwn(metricFields, m)))];
  }
  return { periods, bottoms: Array.isArray(source.bottoms) ? [...new Set(source.bottoms.filter(tf => bottomTimeframes.includes(tf)))] : defaults.bottoms };
}
export const columnPeriods: DropMetric[] = [...intradayMetrics, 'dropFromHigh', 'reboundFromLow'];
