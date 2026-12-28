import type { BStock, Catalog } from '../bstocks/catalog';
import { cryptoProxySymbols } from './cryptoProxies';
import type { HistoricalConfig, HistoricalDayFilter, HistoricalReportType, HistoricalTimeRange, SummaryHours } from './types';

export type ConfigIssue = { field: string; message: string };
export type ReportRequest = { config: HistoricalConfig; catalog: Catalog; warnings: string[] };

export class ReportConfigError extends Error {
  readonly issues: ConfigIssue[];
  constructor(issues: ConfigIssue[]) {
    super(issues.length ? issues.map(issue => issue.message).join(' · ') : 'Configuración de reportes no válida');
    this.name = 'ReportConfigError';
    this.issues = issues;
  }
}

export const REPORT_TYPES: readonly HistoricalReportType[] = ['bstocks', 'bstocks_summary', 'bstocks_daily', 'bstocks_opening', 'crypto', 'weekend'];
const PERIOD_DAYS = ['4h', '16h', 1, 2, 5, 10, 15, 20, 30, 'custom'] as const;
const WEEKENDS = ['4h', '16h', 1, 3, 5, 10, 15, 20, 'custom'] as const;
const DAY_FILTERS: readonly HistoricalDayFilter[] = ['all', 'weekdays', 'weekends'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const SYMBOL = /^[A-Z0-9]+USDT$/;
export const MAX_REPORT_RANGE_DAYS = 3660;
export const SAMPLE_WARNING_THRESHOLD = 5_000_000;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

// Fecha civil ISO real con ida y vuelta de año, mes y día (sin normalizaciones de Date).
export function isRealIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

export function daysBetweenInclusive(start: string, end: string): number {
  const [ys, ms, ds] = start.split('-').map(Number), [ye, me, de] = end.split('-').map(Number);
  const from = new Date(0), to = new Date(0);
  from.setUTCFullYear(ys, ms - 1, ds); from.setUTCHours(0, 0, 0, 0);
  to.setUTCFullYear(ye, me - 1, de); to.setUTCHours(0, 0, 0, 0);
  return Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
}

const minutes = (time: string) => { const [hour, minute] = time.split(':').map(Number); return hour * 60 + minute; };

// Estimación aritmética previa a expandir fechas: activos × ventanas × muestras.
export function estimateReportCost(config: HistoricalConfig, catalog: Catalog) {
  const daysInRange = isRealIsoDate(config.start) && isRealIsoDate(config.end) && config.start <= config.end
    ? daysBetweenInclusive(config.start, config.end) : 1;
  const rangeDays = config.periodDays === 'custom' ? daysInRange : typeof config.periodDays === 'number' ? config.periodDays : 1;
  const weekendDays = config.weekends === 'custom' ? daysInRange : typeof config.weekends === 'number' ? config.weekends : 1;
  const assetsFor = (type: HistoricalReportType) => {
    if (config.allAssets) return type === 'crypto' ? cryptoProxySymbols.length : catalog.assets.length;
    let count = config.symbols.length;
    if (type === 'crypto' || type === 'weekend') count += (config.includeBTC ? 1 : 0) + (config.includeETH ? 1 : 0);
    return count;
  };
  let assets = 0, windows = 0, samples = 0;
  for (const type of config.types) {
    const count = assetsFor(type);
    if (!count) continue;
    let dayCount = type === 'weekend'
      ? (config.weekends === '4h' || config.weekends === '16h' ? 1 : weekendDays)
      : (config.periodDays === '4h' || config.periodDays === '16h' ? 1 : rangeDays);
    let windowsPerDay = 1, samplesPerWindow = 0;
    if (type === 'bstocks') {
      const ranges = config.bstocksTimeRanges?.length ? config.bstocksTimeRanges : [{ start: '04:30', end: '18:00' }];
      windowsPerDay = ranges.length;
      samplesPerWindow = ranges.reduce((total, range) => {
        const start = minutes(range.start), end = minutes(range.end);
        return total + (((end - start + 1440) % 1440) || 1440) * 60;
      }, 0);
    } else if (type === 'bstocks_opening') {
      const start = minutes(config.openingStartTime ?? '10:30'), end = minutes(config.openingEndTime ?? '10:35');
      samplesPerWindow = (((end - start + 1440) % 1440) || 1440) * 60;
    } else if (type === 'bstocks_daily') {
      samplesPerWindow = 1440;
    } else if (type === 'bstocks_summary') {
      const hours = config.summaryBlockHours ?? config.summaryHours?.[0] ?? 4;
      windowsPerDay = Math.ceil(24 / hours); samplesPerWindow = 1440;
    } else if (type === 'crypto') {
      samplesPerWindow = config.periodDays === '4h' ? 240 : config.periodDays === '16h' ? 960 : 1440;
    } else if (type === 'weekend') {
      samplesPerWindow = config.weekends === '4h' ? 240 : config.weekends === '16h' ? 960 : 3 * 1440;
    }
    assets += count;
    windows += dayCount * windowsPerDay;
    samples += count * dayCount * windowsPerDay * samplesPerWindow;
  }
  return { assets, windows, samples };
}

export function parseReportRequest(value: unknown): ReportRequest {
  const issues: ConfigIssue[] = [];
  const push = (field: string, message: string) => { if (!issues.some(issue => issue.field === field && issue.message === message)) issues.push({ field, message }); };
  if (!isRecord(value)) throw new ReportConfigError([{ field: 'request', message: 'Solicitud de reportes no válida' }]);
  const c = value.config, rawCatalog = value.catalog;
  if (!isRecord(c)) throw new ReportConfigError([{ field: 'config', message: 'Configuración de reportes no válida' }]);
  if (!isRecord(rawCatalog)) push('catalog', 'Catálogo no válido');

  let types: HistoricalReportType[] | undefined;
  if (!Array.isArray(c.types) || !c.types.length || c.types.length > 6 || new Set(c.types).size !== c.types.length
    || c.types.some(type => typeof type !== 'string' || !(REPORT_TYPES as readonly string[]).includes(type))) {
    push('types', 'Selecciona tipos de reporte válidos');
  } else types = [...c.types] as HistoricalReportType[];

  const periodDays = PERIOD_DAYS.find(option => option === c.periodDays);
  if (periodDays === undefined) push('periodDays', 'Período no válido');
  const weekends = WEEKENDS.find(option => option === c.weekends);
  if (weekends === undefined) push('weekends', 'Período no válido');

  const startDate = isRealIsoDate(c.start) ? c.start : undefined, endDate = isRealIsoDate(c.end) ? c.end : undefined;
  if (!startDate) push('start', 'Fecha inicial no válida (AAAA-MM-DD)');
  if (!endDate) push('end', 'Fecha final no válida (AAAA-MM-DD)');
  if (startDate && endDate) {
    if ((periodDays === 'custom' || weekends === 'custom') && startDate > endDate) push('start', 'El rango de fechas no es válido: la fecha inicial es posterior a la final');
    if (startDate <= endDate && daysBetweenInclusive(startDate, endDate) > MAX_REPORT_RANGE_DAYS) push('end', `El rango supera el máximo de ${MAX_REPORT_RANGE_DAYS} días; divídelo en partes`);
  }

  let symbols: string[] = [];
  if (!Array.isArray(c.symbols)) push('symbols', 'Símbolos no válidos');
  else if (c.symbols.length > 5000) push('symbols', 'Símbolos no válidos: máximo 5000');
  else {
    const invalid: string[] = [], seen = new Set<string>();
    for (const entry of c.symbols) {
      if (typeof entry !== 'string') { invalid.push(String(entry)); continue; }
      const normalized = entry.trim().toUpperCase();
      // No se borra puntuación: una entrada con caracteres ajenos se informa como inválida.
      if (!SYMBOL.test(normalized)) { invalid.push(entry); continue; }
      if (!seen.has(normalized)) { seen.add(normalized); symbols.push(normalized); }
    }
    if (invalid.length) push('symbols', `Símbolos no válidos: ${invalid.slice(0, 10).join(', ')}${invalid.length > 10 ? ` y ${invalid.length - 10} más` : ''}`);
  }

  for (const field of ['allAssets', 'includeBTC', 'includeETH'] as const) if (typeof c[field] !== 'boolean') push(field, 'Configuración de activos no válida');
  if (c.separateBySymbol !== undefined && typeof c.separateBySymbol !== 'boolean') push('separateBySymbol', 'Configuración de activos no válida');

  let intervalSeconds: number | undefined;
  if (c.bstocksIntervalSeconds !== undefined) {
    const seconds = c.bstocksIntervalSeconds;
    if (typeof seconds !== 'number' || !Number.isSafeInteger(seconds) || seconds < 1 || seconds > 86400) push('bstocksIntervalSeconds', 'El intervalo del reporte debe ser un número entero entre 1 y 86400 segundos');
    else intervalSeconds = seconds;
  }

  let openingStartTime: string | undefined, openingEndTime: string | undefined;
  if (c.openingStartTime !== undefined) {
    if (typeof c.openingStartTime === 'string' && TIME.test(c.openingStartTime)) openingStartTime = c.openingStartTime;
    else push('openingStartTime', 'Ingresa una hora inicial válida para el reporte segundo a segundo (HH:mm)');
  }
  if (c.openingEndTime !== undefined) {
    if (typeof c.openingEndTime === 'string' && TIME.test(c.openingEndTime)) openingEndTime = c.openingEndTime;
    else push('openingEndTime', 'Ingresa una hora final válida para el reporte segundo a segundo (HH:mm)');
  }
  if (types?.includes('bstocks_opening')) {
    const start = openingStartTime ?? '10:30';
    if (openingEndTime === undefined) {
      if (c.openingEndTime === undefined) push('openingEndTime', 'Ingresa una hora final válida para el reporte segundo a segundo (HH:mm)');
    } else if (openingEndTime === start) push('openingEndTime', 'La hora final del reporte segundo a segundo debe ser distinta de la hora inicial');
  }

  let bstocksTimeRanges: HistoricalTimeRange[] | undefined;
  if (c.bstocksTimeRanges !== undefined) {
    if (!Array.isArray(c.bstocksTimeRanges) || c.bstocksTimeRanges.length > 32) push('bstocksTimeRanges', 'Horarios no válidos');
    else if (!c.bstocksTimeRanges.length) push('bstocksTimeRanges', 'Agrega al menos un horario para el reporte general de bStocks');
    else {
      const ranges: HistoricalTimeRange[] = []; let rangesValid = true;
      for (const entry of c.bstocksTimeRanges) {
        if (!isRecord(entry) || typeof entry.start !== 'string' || typeof entry.end !== 'string' || !TIME.test(entry.start) || !TIME.test(entry.end)) {
          rangesValid = false; push('bstocksTimeRanges', 'Los horarios de bStocks deben tener formato HH:mm'); break;
        }
        ranges.push({ start: entry.start, end: entry.end });
      }
      if (rangesValid) bstocksTimeRanges = ranges;
    }
  }

  let dayFilters: Partial<Record<HistoricalReportType, HistoricalDayFilter>> | undefined;
  if (c.dayFilters !== undefined) {
    if (!isRecord(c.dayFilters)) push('dayFilters', 'Filtro de días no válido');
    else {
      const filters: Partial<Record<HistoricalReportType, HistoricalDayFilter>> = {}; let valid = true;
      for (const [type, filter] of Object.entries(c.dayFilters)) {
        if (!(REPORT_TYPES as readonly string[]).includes(type) || typeof filter !== 'string' || !(DAY_FILTERS as readonly string[]).includes(filter)) {
          valid = false; push('dayFilters', 'Filtro de días no válido'); break;
        }
        filters[type as HistoricalReportType] = filter as HistoricalDayFilter;
      }
      if (valid) dayFilters = filters;
    }
  }

  let summaryBlockHours: number | undefined;
  if (c.summaryBlockHours !== undefined) {
    if (typeof c.summaryBlockHours === 'number' && Number.isInteger(c.summaryBlockHours) && c.summaryBlockHours >= 1 && c.summaryBlockHours <= 24) summaryBlockHours = c.summaryBlockHours;
    else push('summaryBlockHours', 'La duración del bloque debe ser un número entero entre 1 y 24 horas');
  }
  let summaryHours: SummaryHours[] | undefined;
  if (c.summaryHours !== undefined) {
    if (!Array.isArray(c.summaryHours) || !c.summaryHours.length || c.summaryHours.length > 24 || new Set(c.summaryHours).size !== c.summaryHours.length
      || c.summaryHours.some(hours => typeof hours !== 'number' || !Number.isInteger(hours) || hours < 1 || hours > 24)) push('summaryHours', 'Selecciona ventanas de resumen válidas entre 1 y 24 horas');
    else summaryHours = [...c.summaryHours] as SummaryHours[];
  }
  let summaryMode: 'recent' | 'blocks' | undefined;
  if (c.summaryMode !== undefined) {
    if (c.summaryMode === 'recent' || c.summaryMode === 'blocks') summaryMode = c.summaryMode;
    else push('summaryMode', 'Modo de resumen no válido');
  }

  let catalog: Catalog | undefined;
  if (isRecord(rawCatalog)) {
    const rawAssets = rawCatalog.assets;
    let valid = Array.isArray(rawAssets) && rawAssets.length <= 5000
      && typeof rawCatalog.fetchedAt === 'number' && Number.isFinite(rawCatalog.fetchedAt) && rawCatalog.fetchedAt >= 0
      && typeof rawCatalog.fallback === 'boolean';
    if (valid) {
      const assets = new Map<string, BStock>();
      for (const entry of rawAssets as unknown[]) {
        if (!isRecord(entry) || typeof entry.symbol !== 'string' || !SYMBOL.test(entry.symbol) || typeof entry.underlying !== 'string' || !entry.underlying.trim()) { valid = false; break; }
        const multiplier = typeof entry.multiplier === 'number' && Number.isFinite(entry.multiplier) && entry.multiplier > 0 ? entry.multiplier : undefined;
        const contract = typeof entry.contract === 'string' && /^0x[0-9a-fA-F]{40}$/.test(entry.contract) ? entry.contract : undefined;
        const chain = typeof entry.chain === 'string' ? entry.chain : undefined;
        const next: BStock = {
          symbol: entry.symbol,
          asset: typeof entry.asset === 'string' && entry.asset.trim() ? entry.asset.trim() : entry.symbol.slice(0, -4),
          underlying: entry.underlying.trim(), conflict: entry.conflict === true,
          ...(multiplier !== undefined ? { multiplier } : {}), ...(contract !== undefined ? { contract } : {}), ...(chain !== undefined ? { chain } : {}),
        };
        const old = assets.get(next.symbol);
        if (old) {
          const conflict = old.conflict || next.conflict || old.underlying !== next.underlying || old.contract !== next.contract || old.multiplier !== next.multiplier;
          assets.set(next.symbol, { ...old, conflict, ...(conflict ? { contract: undefined, multiplier: undefined } : {}) });
        } else assets.set(next.symbol, next);
      }
      if (valid) catalog = { assets: [...assets.values()].sort((a, b) => a.symbol.localeCompare(b.symbol)), fetchedAt: rawCatalog.fetchedAt as number, fallback: rawCatalog.fallback as boolean };
    }
    if (!valid) push('catalog', 'Catálogo no válido');
  }

  if (issues.length) throw new ReportConfigError(issues);

  const config: HistoricalConfig = {
    types: types!, periodDays: periodDays!, weekends: weekends!,
    start: startDate!, end: endDate!, symbols,
    allAssets: c.allAssets as boolean, includeBTC: c.includeBTC as boolean, includeETH: c.includeETH as boolean,
    openingEndTime: openingEndTime ?? '10:35',
    ...(typeof c.separateBySymbol === 'boolean' ? { separateBySymbol: c.separateBySymbol } : {}),
    ...(intervalSeconds !== undefined ? { bstocksIntervalSeconds: intervalSeconds } : {}),
    ...(openingStartTime !== undefined ? { openingStartTime } : {}),
    ...(bstocksTimeRanges !== undefined ? { bstocksTimeRanges } : {}),
    ...(dayFilters !== undefined ? { dayFilters } : {}),
    ...(summaryBlockHours !== undefined ? { summaryBlockHours } : {}),
    ...(summaryHours !== undefined ? { summaryHours } : {}),
    ...(summaryMode !== undefined ? { summaryMode } : {}),
  };
  const estimate = estimateReportCost(config, catalog!);
  const warnings: string[] = [];
  if (estimate.samples > SAMPLE_WARNING_THRESHOLD) warnings.push(`La consulta estima ${estimate.samples} muestras (${estimate.assets} activos × ${estimate.windows} ventanas). Considera reducir el rango de fechas o dividirlo en bloques.`);
  return { config, catalog: catalog!, warnings };
}
