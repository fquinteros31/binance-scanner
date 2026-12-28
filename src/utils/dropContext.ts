export type DropKind = 'afterRise' | 'fromRange' | 'acceleratingDown' | 'downtrend' | 'mixed' | 'unknown';
export type DropContext = { kind: DropKind; label: string; priorChange?: number; priorRange?: number; priorEnd?: number; speedRatio?: number; reason: string };
export const dropLabels: Record<DropKind, string> = { afterRise: 'Tras una subida', fromRange: 'Ruptura de lateral', acceleratingDown: 'Aceleración bajista', downtrend: 'Caída en tendencia bajista', mixed: 'Contexto mixto', unknown: 'Contexto pendiente' };
// The preceding hour ends BEFORE the candidate window. The drop being
// classified must never turn an earlier lateral market into a downtrend.
export function dropContext(samples: Array<[number, number]> | undefined, periodMinutes: number, change: number, now: number): DropContext | undefined {
  if (!(change < 0)) return;
  const unknown = (): DropContext => ({ kind: 'unknown', label: dropLabels.unknown, reason: 'Falta una hora continua anterior al movimiento' });
  const target = now - periodMinutes * 60_000;
  if (!samples?.length) return unknown();
  let end = samples.length - 1;
  while (end >= 0 && samples[end][0] > target) end--;
  if (end < 12 || target - samples[end][0] > 300_000) return unknown();
  const rows = samples.slice(end - 12, end + 1);
  if (rows.some(([t, p], i) => !Number.isFinite(t) || !Number.isFinite(p) || p <= 0 || (i > 0 && t - rows[i - 1][0] !== 300_000))) return unknown();
  const prices = rows.map(r => r[1]), first = prices[0], last = prices.at(-1)!;
  const priorChange = (last / first - 1) * 100, priorRange = (Math.max(...prices) / Math.min(...prices) - 1) * 100;
  const path = prices.slice(1).reduce((sum, p, i) => sum + Math.abs(p - prices[i]), 0);
  const efficiency = path ? Math.abs(last - first) / path : 0;
  const elapsedMinutes = (now - rows.at(-1)![0]) / 60_000;
  const speedRatio = priorChange < 0 ? (Math.abs(change) / elapsedMinutes) / (Math.abs(priorChange) / 60) : undefined;
  const kind: DropKind = priorChange >= 1 && efficiency >= 0.35 ? 'afterRise' : Math.abs(priorChange) <= 0.5 && priorRange <= 2 ? 'fromRange' : priorChange <= -1 && efficiency >= 0.35 ? speedRatio! >= 1.5 ? 'acceleratingDown' : 'downtrend' : 'mixed';
  return { kind, label: dropLabels[kind], priorChange, priorRange, priorEnd: rows.at(-1)![0], speedRatio,
    reason: 'Hora previa al inicio de esta ventana: subida/caída ≥1% con dirección definida; lateral: cambio ≤0,5% y rango ≤2%. Aceleración: velocidad bajista ≥1,5× la anterior. Clasificación descriptiva, no causa ni garantía de rebote.' };
}
