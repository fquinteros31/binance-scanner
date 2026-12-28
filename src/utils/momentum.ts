import type { PriceSample } from './pace';

export type Momentum = { stage: 'measuring' | 'none' | 'early' | 'sustained' | 'extended'; net?: number; efficiency?: number; rising?: number; drawdown?: number; updatedAt?: number; reason: string };
export type MomentumFilter = 'all' | 'early' | 'active' | 'extended';
export function matchesMomentum(m: Momentum | undefined, filter: MomentumFilter) {
  return filter === 'all' || (filter === 'active' ? m?.stage === 'early' || m?.stage === 'sustained' : m?.stage === filter);
}
// Fixed ten-second buckets avoid giving more weight to coins with more ticks.
export function appendMomentum(samples: PriceSample[], at: number, price: number, now: number): PriceSample[] {
  const rows = samples.filter(([t]) => t >= now - 210_000);
  if (!Number.isFinite(at) || !Number.isFinite(price) || price <= 0 || at > now || at <= (rows.at(-1)?.[0] ?? 0)) return rows;
  if (rows.length && Math.floor(rows.at(-1)![0] / 10_000) === Math.floor(at / 10_000)) rows.pop();
  return [...rows, [at, price] as PriceSample].slice(-24);
}
export function measureMomentum(samples: PriceSample[], now: number): Momentum {
  const unavailable = (reason: string): Momentum => ({ stage: 'measuring', reason });
  const last = samples.at(-1), target = now - 180_000;
  if (!last || last[0] > now || now - last[0] > 15_000) return unavailable('Esperando cotizaciones recientes');
  let index = samples.length - 1;
  while (index >= 0 && samples[index][0] > target) index--;
  if (index < 0) return unavailable('Necesita 3 minutos de observación continua');
  const rows = samples.slice(index);
  if (target - rows[0][0] > 15_000 || rows.length < 16 || rows.some(([t, p], i) => !Number.isFinite(p) || p <= 0 || (i > 0 && (t <= rows[i - 1][0] || t - rows[i - 1][0] > 20_000)))) return unavailable('Hueco en las cotizaciones; esperando continuidad');
  let travel = 0, rising = 0, peak = rows[0][1], drawdown = 0;
  for (let i = 1; i < rows.length; i++) {
    const delta = rows[i][1] - rows[i - 1][1];
    travel += Math.abs(delta); if (delta > 0) rising++;
    peak = Math.max(peak, rows[i][1]);
    drawdown = Math.max(drawdown, (1 - rows[i][1] / peak) * 100);
  }
  const net = (last[1] / rows[0][1] - 1) * 100;
  const efficiency = travel > 0 ? (last[1] - rows[0][1]) / travel : 0;
  const risingShare = rising / (rows.length - 1);
  const minute = [...rows].reverse().find(([t]) => t <= now - 60_000);
  const advancing = !!minute && last[1] > minute[1] && (peak / last[1] - 1) * 100 <= 0.25;
  const active = net >= 0.6 && efficiency >= 0.65 && risingShare >= 0.6 && drawdown <= Math.min(0.6, net * 0.35) && advancing;
  return { stage: !active ? 'none' : net >= 3 ? 'extended' : net >= 1.5 ? 'sustained' : 'early', net, efficiency, rising: risingShare, drawdown, updatedAt: last[0],
    reason: 'Ventana observada ≈3 min: subida ≥0,6%, eficiencia ≥65%, ≥60% de intervalos alcistas, retrocesos limitados y último minuto positivo. Temprano describe esta ventana, no el inicio de toda la tendencia. No confirma una entrada.' };
}
