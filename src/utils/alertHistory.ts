import type { AlertDeliveryDetails, AlertDeliveryStatus, AlertReason, AlertSource, AlertTrigger, DropMetric } from '../types';
import type { AlertDelivery } from './alertPolicy';
import type { UnusualWindow } from './unusual';

export const ALERT_HISTORY_LIMIT = 100;
// Dos pestañas pueden detectar el mismo episodio en segundos distintos (incluso a ambos lados de un minuto).
export const ALERT_EPISODE_WINDOW_MS = 60_000;

export type AlertHistoryInput = {
  id?: string;
  source: AlertSource;
  sourceLabel?: string;
  module?: AlertTrigger['module'];
  kind?: AlertTrigger['kind'];
  symbol: string;
  baseAsset?: string;
  quoteAsset?: string;
  observedAt?: number;
  quoteAt?: number;
  episode?: string;
  reasons: AlertReason[];
  priceAtTrigger?: number;
  currentPrice?: number;
  dropPercent?: number;
  dropMetric?: DropMetric;
  triggeredMetrics?: DropMetric[];
  highPrice24h?: number;
  lowPrice24h?: number;
  volumeUSDT?: number;
  reboundPercent?: number;
  isNew?: boolean;
  unusualWindows?: UnusualWindow[];
  movementRange?: number;
  movementNet?: number;
  entryReference?: number;
  surpassedThreshold?: number;
  isEscalatedTier?: boolean;
};

const scannerLabels: Record<string, string> = { dips: 'Caídas', pumps: 'Subidas', bottoms: 'Mínimos', opportunities: 'Oportunidades', pace: 'Ritmos' };
const alertSources: AlertSource[] = ['scanner', 'rapid-drop', 'rapid-rise', 'low-break', 'bstocks', 'watch', 'open-markets'];
const legacyDelivery: AlertDeliveryDetails = {
  channels: { record: true, visual: true, audio: false, notification: false, vibration: false },
  suppressedBy: ['legacy'],
  status: 'log-only',
};

export function splitAlertSymbol(symbol: string) {
  const upper = symbol.toUpperCase();
  return upper.endsWith('USDT') ? { baseAsset: upper.slice(0, -4), quoteAsset: 'USDT' } : { baseAsset: upper, quoteAsset: '' };
}

export function alertModuleLabel(alert: Pick<AlertTrigger, 'source' | 'sourceLabel' | 'module'>): string {
  if (alert.sourceLabel) return alert.sourceLabel;
  switch (alert.source) {
    case 'scanner': return scannerLabels[String(alert.module)] ?? 'Escáner';
    case 'rapid-drop': return 'Caídas rápidas';
    case 'rapid-rise': return 'Subidas rápidas';
    case 'low-break': return 'Mínimos · bStocks';
    case 'bstocks': return 'bStocks';
    case 'watch': return 'Mi seguimiento';
    case 'open-markets': return 'Mercados abiertos';
    default: return 'Alertas';
  }
}

export const deliveryStatusLabel: Record<AlertDeliveryStatus, string> = {
  delivered: 'Entregada',
  muted: 'Silenciada',
  'no-permission': 'Sin permiso',
  'log-only': 'Solo registro',
};

export function suppressedByLabel(code: string): string {
  switch (code) {
    case 'muteAll': return 'Silencio global';
    case 'audioDisabled': return 'Sonido desactivado';
    case 'familyAudioDisabled': return 'Sonido del módulo desactivado';
    case 'soundNotApplicable': return 'Sonido no aplicable';
    case 'soundCooldown': return 'Espera de sonido';
    case 'notificationsDisabled': return 'Notificaciones desactivadas';
    case 'permissionDenied': return 'Sin permiso';
    case 'kindDisabled': return 'Tipo de aviso desactivado';
    case 'moduleAlarmOff': return 'Alarma del módulo desactivada';
    case 'otherTab': return 'Entregado en otra pestaña';
    case 'legacy': return 'Historial anterior';
    default: return code;
  }
}

export function deliveryDetailsFromPolicy(delivery: AlertDelivery): AlertDeliveryDetails {
  const channels = { record: delivery.record, visual: delivery.visual, audio: delivery.audio, notification: delivery.notification, vibration: delivery.vibration };
  const live = delivery.audio || delivery.notification || delivery.vibration;
  let status: AlertDeliveryStatus = 'delivered';
  if (!live) {
    const suppressed = new Set(delivery.suppressedBy);
    if (suppressed.has('permissionDenied')) status = 'no-permission';
    else if (suppressed.has('muteAll') || suppressed.has('moduleAlarmOff')) status = 'muted';
    else status = 'log-only';
  }
  return { channels, suppressedBy: [...delivery.suppressedBy], status };
}

export function recordOnlyDelivery(suppressedBy: string[]): AlertDeliveryDetails {
  const status: AlertDeliveryStatus = (suppressedBy.includes('moduleAlarmOff') || suppressedBy.includes('muteAll')) && !suppressedBy.includes('kindDisabled') ? 'muted' : 'log-only';
  return { channels: { record: true, visual: true, audio: false, notification: false, vibration: false }, suppressedBy: [...suppressedBy], status };
}

function copyWindows(value: unknown): UnusualWindow[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const windows = value.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const window = item as UnusualWindow;
    if (typeof window.period !== 'string' || typeof window.direction !== 'string' || !Number.isFinite(window.change)) return [];
    return [{ ...window, ...(window.context && typeof window.context === 'object' ? { context: { ...window.context } } : {}) }];
  });
  return windows.length ? windows : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function buildAlertTrigger(input: AlertHistoryInput, delivery: AlertDeliveryDetails, now = Date.now()): AlertTrigger {
  const symbol = input.symbol.toUpperCase();
  const { baseAsset, quoteAsset } = splitAlertSymbol(symbol);
  const observedAt = finiteNumber(input.observedAt) ?? now;
  const source = input.source;
  const reasons = input.reasons.length
    ? input.reasons.map(reason => ({ ...reason }))
    : [{ code: input.kind ?? 'alert', label: input.kind ?? 'Alerta registrada' }];
  return {
    id: input.id ?? `${source}-${symbol}-${input.episode ?? input.kind ?? 'alert'}-${observedAt}`,
    source,
    sourceLabel: input.sourceLabel ?? alertModuleLabel({ source, module: input.module }),
    symbol,
    baseAsset: input.baseAsset ?? baseAsset,
    quoteAsset: input.quoteAsset ?? quoteAsset,
    observedAt,
    quoteAt: finiteNumber(input.quoteAt),
    episode: input.episode,
    reasons,
    priceAtTrigger: finiteNumber(input.priceAtTrigger) ?? 0,
    currentPrice: finiteNumber(input.currentPrice),
    delivery: { channels: { ...delivery.channels }, suppressedBy: [...delivery.suppressedBy], status: delivery.status },
    kind: input.kind,
    unusualWindows: copyWindows(input.unusualWindows),
    movementRange: finiteNumber(input.movementRange),
    movementNet: finiteNumber(input.movementNet),
    entryReference: finiteNumber(input.entryReference),
    module: input.module,
    timestamp: observedAt,
    dropPercent: finiteNumber(input.dropPercent) ?? 0,
    dropMetric: input.dropMetric ?? '24hChange',
    triggeredMetrics: input.triggeredMetrics ? [...input.triggeredMetrics] : undefined,
    highPrice24h: finiteNumber(input.highPrice24h) ?? 0,
    lowPrice24h: finiteNumber(input.lowPrice24h) ?? 0,
    volumeUSDT: finiteNumber(input.volumeUSDT) ?? 0,
    reboundPercent: finiteNumber(input.reboundPercent) ?? 0,
    isNew: input.isNew ?? true,
    surpassedThreshold: finiteNumber(input.surpassedThreshold),
    isEscalatedTier: input.isEscalatedTier,
  };
}

export function alertDedupeKey(alert: Pick<AlertTrigger, 'source' | 'symbol' | 'episode' | 'kind' | 'observedAt'>): string {
  return [alert.source, alert.symbol, alert.episode ?? alert.kind ?? '', alert.observedAt].join('|');
}

export function appendAlertHistory(existing: readonly AlertTrigger[], incoming: readonly AlertTrigger[], limit = ALERT_HISTORY_LIMIT) {
  const keys = new Set(existing.map(alertDedupeKey));
  const ids = new Set(existing.map(alert => alert.id));
  const added: AlertTrigger[] = [];
  for (const item of incoming) {
    const key = alertDedupeKey(item);
    if (ids.has(item.id) || keys.has(key)) continue;
    ids.add(item.id);
    keys.add(key);
    added.push(item);
  }
  if (!added.length) return { history: [...existing], added };
  const keptAdded = added.slice(0, limit);
  return { history: [...keptAdded, ...existing].slice(0, limit), added: keptAdded };
}

function alertEpisodeSignature(alert: Pick<AlertTrigger, 'source' | 'module' | 'kind' | 'symbol' | 'episode' | 'reasons' | 'unusualWindows' | 'priceAtTrigger' | 'movementRange'>): string {
  const price = Number.isFinite(alert.priceAtTrigger) ? Math.round(alert.priceAtTrigger * 1e8) : '';
  const range = typeof alert.movementRange === 'number' && Number.isFinite(alert.movementRange) ? alert.movementRange.toFixed(2) : '';
  return JSON.stringify([
    alert.source, alert.module ?? '', alert.kind ?? '', alert.symbol.toUpperCase(), alert.episode ?? '',
    [...new Set(alert.reasons.map(reason => reason.code))].sort().join(','),
    (alert.unusualWindows ?? []).map(window => `${window.period}:${window.direction}:${Number.isFinite(window.change) ? window.change.toFixed(2) : ''}`).sort().join(','),
    price, range,
  ]);
}

function alertDeliveryRank(alert: AlertTrigger): number {
  const delivery = alert.delivery;
  if (!delivery) return 0;
  const live = Number(delivery.channels.audio) + Number(delivery.channels.notification) + Number(delivery.channels.vibration);
  return (delivery.status === 'delivered' ? 10 : 0) + live * 2 + Number(Boolean(delivery.channels.visual));
}

// El mismo episodio detectado en otra pestaña puede tener otro ID si su reloj local cruza un límite de minuto.
// Además del ID/clave exactos, se colapsan copias con la misma firma estable dentro de una ventana corta,
// prefiriendo la entrega que realmente emitió audio/notificación/vibración.
function dedupeAlertHistory(items: readonly AlertTrigger[], limit: number, newestFirst: boolean) {
  const ordered = newestFirst
    ? [...items].sort((a, b) => b.observedAt - a.observedAt || b.timestamp - a.timestamp)
    : [...items];
  const ids = new Set<string>(), keys = new Set<string>(), signatures: string[] = [], history: AlertTrigger[] = [];
  for (const item of ordered) {
    const key = alertDedupeKey(item);
    if (ids.has(item.id) || keys.has(key)) continue;
    const signature = alertEpisodeSignature(item);
    const duplicate = history.findIndex((existing, index) =>
      signatures[index] === signature && Math.abs(existing.observedAt - item.observedAt) <= ALERT_EPISODE_WINDOW_MS);
    if (duplicate >= 0) {
      if (alertDeliveryRank(item) > alertDeliveryRank(history[duplicate])) {
        ids.add(item.id); keys.add(key); history[duplicate] = item; signatures[duplicate] = signature;
      }
      continue;
    }
    ids.add(item.id); keys.add(key); history.push(item); signatures.push(signature);
    if (history.length >= limit) break;
  }
  return history;
}

// Fusión entre pestañas: conserva lo local y lo remoto sin duplicar por ID estable, episodio/instante ni episodio reciente.
export function mergeAlertHistory(local: readonly AlertTrigger[], remote: readonly AlertTrigger[], limit = ALERT_HISTORY_LIMIT) {
  return dedupeAlertHistory([...local, ...remote], limit, true);
}

function normalizeReasons(value: unknown): AlertReason[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const reasons = value.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const record = item as Record<string, unknown>;
    if (typeof record.code !== 'string' || typeof record.label !== 'string') return [];
    return [{ code: record.code, label: record.label, ...(typeof record.detail === 'string' ? { detail: record.detail } : {}) }];
  });
  return reasons.length ? reasons : undefined;
}

function normalizeDelivery(value: unknown): AlertDeliveryDetails | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const record = value as Record<string, unknown>;
  const channels = record.channels;
  if (!channels || typeof channels !== 'object') return undefined;
  const c = channels as Record<string, unknown>;
  const status = record.status;
  if (status !== 'delivered' && status !== 'muted' && status !== 'no-permission' && status !== 'log-only') return undefined;
  return {
    channels: { record: Boolean(c.record), visual: Boolean(c.visual), audio: Boolean(c.audio), notification: Boolean(c.notification), vibration: Boolean(c.vibration) },
    suppressedBy: Array.isArray(record.suppressedBy) ? record.suppressedBy.filter((item): item is string => typeof item === 'string') : [],
    status,
  };
}

function legacyReasons(kind: string | undefined, dropPercent: number, movementRange: number | undefined): AlertReason[] {
  if (kind === 'confirmation') return [{ code: 'confirmation', label: 'Entrada confirmada' }];
  if (kind === 'unusual') return [{ code: 'unusual', label: 'Movimiento inusual' }];
  if (kind === 'movement') return [{ code: 'movement', label: `Movimiento observado · últimos 60 s${movementRange !== undefined ? `: ${movementRange.toFixed(2)}%` : ''}` }];
  if (kind === 'filter') return [{ code: 'filter', label: `Filtro: ${dropPercent.toFixed(1)}%` }];
  return [{ code: kind ?? 'alert', label: kind ? `Alerta ${kind}` : 'Alerta registrada' }];
}

function legacySource(record: Record<string, unknown>, kind: string | undefined): AlertSource {
  const module = typeof record.module === 'string' ? record.module : '';
  if (module === 'bstocks') return 'bstocks';
  if (module === 'watch') return 'watch';
  if (module === 'markets') return 'open-markets';
  if (kind === 'rapid-drop' || kind === 'rapid-rise' || kind === 'low-break') return kind;
  return 'scanner';
}

function normalizeStoredAlert(value: unknown, index: number): AlertTrigger | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const symbol = typeof record.symbol === 'string' && record.symbol.trim() ? record.symbol.trim().toUpperCase() : '';
  if (!symbol) return undefined;
  const observedAt = finiteNumber(record.observedAt) ?? finiteNumber(record.timestamp);
  if (observedAt === undefined || observedAt <= 0) return undefined;
  const priceAtTrigger = finiteNumber(record.priceAtTrigger);
  if (priceAtTrigger === undefined) return undefined;
  const kind = typeof record.kind === 'string' ? record.kind : undefined;
  const source = typeof record.source === 'string' && (alertSources as string[]).includes(record.source) ? record.source as AlertSource : legacySource(record, kind);
  const unusualWindows = copyWindows(record.unusualWindows);
  const movementRange = finiteNumber(record.movementRange);
  const dropPercent = finiteNumber(record.dropPercent) ?? 0;
  const delivery = normalizeDelivery(record.delivery) ?? legacyDelivery;
  const reasons = normalizeReasons(record.reasons) ?? legacyReasons(kind, dropPercent, movementRange);
  const { baseAsset, quoteAsset } = splitAlertSymbol(symbol);
  return {
    id: typeof record.id === 'string' && record.id ? record.id : `legacy-${source}-${symbol}-${observedAt}-${index}`,
    source,
    sourceLabel: typeof record.sourceLabel === 'string' ? record.sourceLabel : undefined,
    symbol,
    baseAsset: typeof record.baseAsset === 'string' && record.baseAsset ? record.baseAsset : baseAsset,
    quoteAsset: typeof record.quoteAsset === 'string' && record.quoteAsset ? record.quoteAsset : quoteAsset,
    observedAt,
    quoteAt: finiteNumber(record.quoteAt),
    episode: typeof record.episode === 'string' ? record.episode : undefined,
    reasons,
    priceAtTrigger,
    currentPrice: finiteNumber(record.currentPrice),
    delivery: { channels: { ...delivery.channels }, suppressedBy: [...delivery.suppressedBy], status: delivery.status },
    kind,
    unusualWindows,
    movementRange,
    movementNet: finiteNumber(record.movementNet),
    entryReference: finiteNumber(record.entryReference),
    module: typeof record.module === 'string' ? record.module as AlertTrigger['module'] : undefined,
    timestamp: finiteNumber(record.timestamp) ?? observedAt,
    dropPercent,
    dropMetric: typeof record.dropMetric === 'string' ? record.dropMetric as DropMetric : '24hChange',
    triggeredMetrics: Array.isArray(record.triggeredMetrics) ? record.triggeredMetrics.filter((item): item is DropMetric => typeof item === 'string') : undefined,
    highPrice24h: finiteNumber(record.highPrice24h) ?? 0,
    lowPrice24h: finiteNumber(record.lowPrice24h) ?? 0,
    volumeUSDT: finiteNumber(record.volumeUSDT) ?? 0,
    reboundPercent: finiteNumber(record.reboundPercent) ?? 0,
    isNew: typeof record.isNew === 'boolean' ? record.isNew : true,
    surpassedThreshold: finiteNumber(record.surpassedThreshold),
    isEscalatedTier: typeof record.isEscalatedTier === 'boolean' ? record.isEscalatedTier : undefined,
  };
}

export function parseAlertHistory(value: unknown): AlertTrigger[] {
  if (!Array.isArray(value)) return [];
  const normalized: AlertTrigger[] = [];
  for (let index = 0; index < value.length && normalized.length < ALERT_HISTORY_LIMIT * 2; index++) {
    const alert = normalizeStoredAlert(value[index], index);
    if (alert) normalized.push(alert);
  }
  return dedupeAlertHistory(normalized, ALERT_HISTORY_LIMIT, false);
}

export function alertReasonOptions(alerts: readonly AlertTrigger[]): AlertReason[] {
  const options = new Map<string, AlertReason>();
  for (const alert of alerts) for (const reason of alert.reasons) if (!options.has(reason.code)) options.set(reason.code, reason);
  return [...options.values()];
}

export function filterAlertHistory(alerts: readonly AlertTrigger[], query: string, reasonCode = 'all'): AlertTrigger[] {
  const needle = query.trim().toLowerCase();
  return alerts.filter(alert => {
    if (reasonCode !== 'all' && !alert.reasons.some(reason => reason.code === reasonCode)) return false;
    if (!needle) return true;
    const text = [
      alert.symbol, alert.baseAsset, alert.quoteAsset, alert.sourceLabel ?? alertModuleLabel(alert), alert.kind ?? '',
      ...alert.reasons.flatMap(reason => [reason.label, reason.detail ?? '']),
      ...(alert.unusualWindows ?? []).flatMap(window => [window.period, window.direction, window.context?.label ?? '']),
      String(alert.priceAtTrigger),
    ].join(' ').toLowerCase();
    return text.includes(needle);
  });
}
