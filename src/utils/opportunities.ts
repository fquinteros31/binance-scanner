import type { ProcessedCoin, DropMetric } from '../types';
import { displayPlanFor as entryPlan, displaySignalFor as signalForCoin } from './displayMemory';

export type OpportunityConfig = { momentum: boolean; confirmed: boolean; unusual: boolean; strong: boolean; minScore: number; metrics: DropMetric[]; sortBy: string; sortOrder: 'asc' | 'desc' };
export const opportunityDefaults: OpportunityConfig = { momentum: true, confirmed: true, unusual: true, strong: true, minScore: 70, metrics: ['15mChange', '30mChange', '1hChange', '24hChange'], sortBy: 'tableEnteredAt', sortOrder: 'asc' };
export function opportunityReasons(coin: ProcessedCoin, config: OpportunityConfig, now: number): string[] {
  const plan = entryPlan(coin, 'opportunities', [], now), signal = signalForCoin(coin, now), reasons: string[] = [];
  if (config.momentum && ['early', 'sustained', 'extended'].includes(coin.momentum?.stage ?? '')) reasons.push(coin.momentum?.stage === 'extended' ? 'Subida extendida' : 'Subida sostenida');
  if (config.confirmed && plan.confirmed) reasons.push('Entrada confirmada');
  if (config.unusual && coin.unusual?.events.length) reasons.push('Movimiento inusual');
  if (config.strong && Number.isFinite(config.minScore) && signal.status === 'recovering' && (signal.score ?? -1) >= config.minScore && (signal.risk ?? 100) < 60 && plan.state !== 'invalidated' && plan.state !== 'unavailable') reasons.push(`Fuerza alta: ${signal.score}/100`);
  return reasons;
}
