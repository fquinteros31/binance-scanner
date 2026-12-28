import { bottomTimeframes } from '../types';
import type { BottomTimeframe, ProcessedCoin, ScannerModule } from '../types';
import { entryPlan, type EntryPlan } from './entry';
import { signalForCoin, metricFields } from './scanner';
import type { Signal } from './analysis';
import { FRESHNESS_MS, isQuoteFresh } from './freshness';

export type DisplayMemory = { plan: EntryPlan; signal: Signal; pending: string[]; planAt?: number; signalAt?: number };
export const displayPlanFor = (c: ProcessedCoin, module: ScannerModule, periods: BottomTimeframe[], now: number) => c.displayMemory?.plan ?? entryPlan(c, module, periods, now);
export const displaySignalFor = (c: ProcessedCoin, now: number) => c.displayMemory?.signal ?? signalForCoin(c, now);

// UI only. Original market coins and their timestamps remain the source for alarms.
export function rememberDisplay(previous: ProcessedCoin | undefined, raw: ProcessedCoin, module: ScannerModule, periods: BottomTimeframe[], now: number): ProcessedCoin {
  const result = { ...raw, windowLows: { ...previous?.windowLows, ...raw.windowLows } }, pending: string[] = [];
  const goodPrice = isQuoteFresh(raw.priceUpdatedAt, now, FRESHNESS_MS.quoteAcrossModules);
  const signal = signalForCoin(raw, now), plan = entryPlan(raw, module, periods, now);
  const old = previous?.displayMemory;
  const planReady = plan.state !== 'unavailable', signalReady = signal.status !== 'insufficient' && Number.isFinite(signal.score);
  const signalAt = signalReady ? raw.analysisUpdatedAt : old?.signalAt;
  const planAt = planReady ? raw.analysisUpdatedAt : old?.planAt;
  if (!planReady && old?.plan.state !== 'unavailable' && old?.plan) pending.push('Estado y entrada');
  if (!signalReady && old?.signal.status !== 'insufficient' && old?.signal) pending.push('Fuerza');
  result.displayMemory = {
    plan: planReady ? plan : old?.plan.state !== 'unavailable' && old?.plan ? { ...old.plan, closeInSeconds: undefined } : plan,
    signal: signalReady ? signal : old?.signal.status !== 'insufficient' && old?.signal ? old.signal : signal,
    pending, planAt, signalAt,
  };
  if (!signalReady && previous?.technical) result.technical = previous.technical;
  if ((!raw.momentum || raw.momentum.stage === 'measuring') && previous?.momentum?.net !== undefined) { result.momentum = previous.momentum; pending.push('Impulso'); }
  if (!raw.recentLow && previous?.recentLow) { result.recentLow = previous.recentLow; pending.push('Rebote reciente'); }
  const paceReady = Number.isFinite(raw.pace?.range) && Number.isFinite(raw.pace?.net) && now - (raw.pace?.updatedAt ?? 0) <= (raw.pace?.closedMinute ? FRESHNESS_MS.closedMinutePace : FRESHNESS_MS.observedMovement);
  if (!paceReady && Number.isFinite(previous?.pace?.range)) { result.pace = previous!.pace; pending.push('Ritmo y neto'); }
  const fields = [...new Set([...Object.values(metricFields), 'rsi14', 'buyerRatio', 'suggestedSlPrice', 'suggestedSlPercent', 'dist14dPercent', 'dist1mPercent', 'dist2mPercent', 'dist3mPercent', 'dist6mPercent', 'dist12mPercent'] as const)];
  for (const field of fields) {
    if ((!Number.isFinite(raw[field]) || !goodPrice) && Number.isFinite(previous?.[field])) {
      (result as any)[field] = previous![field];
      if (!pending.includes('Porcentajes')) pending.push('Porcentajes');
    }
  }
  if (previous?.history) {
    const windows = { ...raw.history?.windows };
    for (const tf of bottomTimeframes) if (!windows[tf]?.complete && previous.history.windows[tf]?.complete) { windows[tf] = previous.history.windows[tf]; if (!pending.includes('Mínimos')) pending.push('Mínimos'); }
    const daily = raw.history?.dailySignal;
    result.history = { ...(raw.history ?? previous.history), windows, dailySignal: daily && daily.status !== 'insufficient' ? daily : previous.history.dailySignal };
  }
  if (!raw.unusual?.windows.length && previous?.unusual?.windows.length) { result.unusual = previous.unusual; pending.push('Inusual'); }
  return result;
}
