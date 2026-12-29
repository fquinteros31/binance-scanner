import type { Catalog } from '../bstocks/catalog';
import type { HistoricalConfig, HistoricalReportType } from './types';
import { estimateReportCost } from './validateConfig';
import { daysBetweenInclusive, isRealIsoDate } from './validateConfig';

export const exposedReportTypes: [HistoricalReportType, string][] = [
  ['bstocks', 'Reporte general de bStocks'],
  ['bstocks_summary', 'bStocks · resumen rápido por bloques'],
  ['bstocks_daily', 'bStocks · resumen diario 10:30–10:29 (Chile)'],
  ['crypto', 'Crypto + crypto proxies'],
];
export const historicalReportVariants: [HistoricalReportType, string][] = [
  ['bstocks_opening', 'bStocks · apertura por segundos (variante histórica)'],
  ['weekend', 'Fines de semana (variante histórica)'],
];

export type ReportSummary = {
  headline: string;
  details: string;
  jointOnly: boolean;
  canSeparate: boolean;
  explanation?: string;
};

const plural = (count: number, singular: string, pluralText: string) => `${count} ${count === 1 ? singular : pluralText}`;

export function buildReportSummary(config: HistoricalConfig, catalog: Catalog): ReportSummary {
  const cost = estimateReportCost(config, catalog);
  const types = config.types.length ? config.types : [];
  const labels = types.map(type => exposedReportTypes.find(([id]) => id === type)?.[1] ?? historicalReportVariants.find(([id]) => id === type)?.[1] ?? type);
  const customDays = isRealIsoDate(config.start) && isRealIsoDate(config.end) && config.start <= config.end ? daysBetweenInclusive(config.start, config.end) : 1;
  const days = config.periodDays === 'custom' ? customDays : typeof config.periodDays === 'number' ? config.periodDays : 1;
  const jointOnly = types.length > 0 && types.every(type => type === 'bstocks_summary');
  const canSeparate = !jointOnly;
  const explanation = jointOnly
    ? 'El resumen rápido reúne todos los activos en un conjunto de archivos; no admite separación por símbolo.'
    : types.includes('bstocks_summary')
      ? 'El resumen rápido se mantiene conjunto; la separación por símbolo solo se aplica a los demás reportes seleccionados.'
      : undefined;
  const separate = canSeparate && !!config.separateBySymbol;
  let headline: string;
  if (types.length === 1 && types[0] === 'bstocks_summary') {
    const hours = config.summaryBlockHours ?? config.summaryHours?.[0] ?? 4;
    headline = `Resumen por bloques · ${plural(days, 'día', 'días')} · ${hours} h por bloque · ${plural(cost.assets, 'símbolo', 'símbolos')} · un conjunto de archivos`;
  } else if (types.length === 1 && types[0] === 'bstocks_daily') {
    headline = `Resumen diario 10:30–10:29 · ${plural(days, 'día', 'días')} · ${plural(cost.assets, 'símbolo', 'símbolos')} · ${separate ? 'archivos separados por símbolo' : 'un conjunto de archivos'}`;
  } else {
    const label = labels.length ? labels.join(' + ') : 'Sin tipo seleccionado';
    headline = `${label} · ${config.periodDays === '4h' ? 'últimas 4 h' : config.periodDays === '16h' ? 'últimas 16 h' : plural(days, 'día', 'días')} · ${plural(cost.assets, 'símbolo', 'símbolos')} · ${separate ? 'archivos separados por símbolo' : 'un conjunto de archivos'}`;
  }
  const details = `Estimación previa: ${plural(cost.windows, 'ventana', 'ventanas')} · ${plural(cost.samples, 'muestra', 'muestras')} aritméticas. El número de partes se calcula después al medir los bytes reales UTF-8 (hasta 10 MiB por parte), no antes.`;
  return { headline, details, jointOnly, canSeparate, explanation };
}

// Diagnóstico copiable sin rutas privadas del equipo ni del servidor.
export function batchDiagnostic(snapshotDirectory: string, batch: NonNullable<import('./storageTypes').ReportStorageSnapshot['batch']>): string {
  const sanitize = (value: string) => value
    .replace(new RegExp(snapshotDirectory.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '[carpeta]')
    .replace(/[A-Za-z]:\\[^\s]+/g, '[ruta]')
    .replace(/\/(?:Users|home|var|tmp|mnt|workspace)\/[^\s]+/g, '[ruta]');
  const lines = [
    'Diagnóstico de lote de reportería histórica',
    `Lote: ${batch.id}`,
    `Estado: ${batch.state}`,
    `Creado: ${new Date(batch.createdAt).toISOString()}`,
    `Actualizado: ${new Date(batch.updatedAt).toISOString()}`,
    `Progreso: ${batch.progress.done}/${batch.progress.total} · ${batch.progress.message}`,
    `Archivos guardados: ${batch.jobs.filter(job => job.state === 'saved' && job.file).length}/${batch.jobs.length}`,
    ...(batch.error ? [`Error del lote: ${sanitize(batch.error)}`] : []),
    ...batch.jobs.map(job => `- ${job.title} [${job.start} → ${job.end}] estado=${job.state}${job.file ? ` bytes=${job.file.bytes}` : ''}${job.error ? ` error=${sanitize(job.error)}` : ''}${job.assets.length ? ` activos=${job.assets.length} (${job.assets.filter(asset => asset.state === 'error' || asset.state === 'omitted' || asset.warning).length} con aviso/error)` : ''}`),
  ];
  return lines.join('\n');
}

export function orderBatchJobs(jobs: readonly import('./storageTypes').StoredReportJob[]): import('./storageTypes').StoredReportJob[] {
  return jobs.map((job, index) => ({ job, index })).sort((a, b) => {
    const usableA = a.job.state === 'saved' && !!a.job.file ? 0 : 1;
    const usableB = b.job.state === 'saved' && !!b.job.file ? 0 : 1;
    return usableA - usableB || a.index - b.index;
  }).map(item => item.job);
}

export function batchJobHasError(job: import('./storageTypes').StoredReportJob) {
  return job.state === 'error' || !!job.error || job.assets.some(asset => asset.state === 'error' || asset.state === 'omitted' || asset.state === 'interrupted' || asset.state === 'cancelled' || !!asset.warning);
}
