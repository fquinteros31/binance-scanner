import { parseDecimalDraft } from './numericInput';

export function simulateSpot(investment: number, entry: number, gainPercent: number, lossPercent: number, costPercent: number) {
  if (![investment, entry, gainPercent, lossPercent, costPercent].every(Number.isFinite) || investment < 0 || entry <= 0 || gainPercent < 0 || lossPercent <= 0 || lossPercent >= 100 || costPercent < 0 || costPercent >= 100) return undefined;
  const cost = costPercent / 100;
  const quantity = investment / (entry * (1 + cost));
  const target = entry * (1 + gainPercent / 100), stop = entry * (1 - lossPercent / 100);
  const profit = quantity * target * (1 - cost) - investment;
  const loss = investment - quantity * stop * (1 - cost);
  return { quantity, target, stop, profit, loss, ratio: loss > 0 ? profit / loss : undefined };
}

export type SimulatorDraftKey = 'investment' | 'entry' | 'gain' | 'loss' | 'cost';
export type SimulatorDrafts = Record<SimulatorDraftKey, string>;
export type SimulatorFieldErrors = Partial<Record<SimulatorDraftKey, string>>;
export type SimulatorValues = { investment: number; entry: number; gainPercent: number; lossPercent: number; costPercent: number };

export function parseSimulatorDrafts(drafts: SimulatorDrafts): { values?: SimulatorValues; errors: SimulatorFieldErrors } {
  const errors: SimulatorFieldErrors = {};
  const rules: Record<SimulatorDraftKey, { min?: number; max?: number }> = {
    investment: { min: 0 }, entry: { min: 0 }, gain: { min: 0 }, loss: { min: 0, max: 100 }, cost: { min: 0, max: 100 },
  };
  const parsed: Partial<Record<SimulatorDraftKey, number>> = {};
  for (const key of Object.keys(rules) as SimulatorDraftKey[]) {
    const result = parseDecimalDraft(drafts[key] ?? '', rules[key]);
    if (result.empty) errors[key] = 'Ingresa un valor.';
    else if (result.error) errors[key] = result.error;
    else if (key === 'entry' && (result.value ?? 0) <= 0) errors[key] = 'El precio de entrada debe ser mayor que cero.';
    else if (key === 'loss' && ((result.value ?? 0) <= 0 || (result.value ?? 0) >= 100)) errors[key] = 'La pérdida debe ser mayor que 0 y menor que 100 %.';
    else if (key === 'cost' && (result.value ?? 0) >= 100) errors[key] = 'El coste debe ser menor que 100 %.';
    else parsed[key] = result.value!;
  }
  if (Object.keys(errors).length) return { errors };
  const values: SimulatorValues = { investment: parsed.investment!, entry: parsed.entry!, gainPercent: parsed.gain!, lossPercent: parsed.loss!, costPercent: parsed.cost! };
  if (!simulateSpot(values.investment, values.entry, values.gainPercent, values.lossPercent, values.costPercent)) return { errors: { entry: 'Revisa los valores: entrada positiva, stop entre 0 y 100 %, costes entre 0 y 100 %.' } };
  return { values, errors };
}
