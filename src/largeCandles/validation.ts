import { addDays, chileDate, validChileLocal } from '../historical/time';

export type LargeDateForm = { period: 'custom' | number; start: string; end: string };

// Validación y rango civil compartidos por Subidas grandes y Caídas grandes.
export function resolveLargeDateRange(form: LargeDateForm, now: number, options: { allowFuture?: boolean } = {}) {
  const endDate = form.period === 'custom' ? form.end : chileDate(now);
  const startDate = form.period === 'custom' ? form.start : addDays(endDate, -form.period + 1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || startDate > endDate) throw new Error('El rango de fechas no es válido');
  if (!options.allowFuture && endDate > chileDate(now)) throw new Error('Elige fechas válidas hasta hoy en Chile');
  if (!validChileLocal(startDate, '12:00') || !validChileLocal(endDate, '12:00')) throw new Error('Las fechas no son válidas');
  return { startDate, endDate };
}

export type LargeCoverageRow = { observedCandles: number; discardedDaily: number; expectedCandles: number; missingCandles: number; error?: string };
export function largeCoverageStatus(rows: LargeCoverageRow[], totalEvents: number) {
  if (rows.some(row => row.missingCandles > 0 || !!row.error)) return 'No se pudo verificar todo el periodo.';
  if (totalEvents === 0) return 'Sin eventos, cobertura completa.';
  return 'Cobertura completa.';
}
