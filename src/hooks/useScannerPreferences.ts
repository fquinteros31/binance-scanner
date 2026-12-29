import { useMemo, useState } from 'react';
import { useLowColumns } from '../components/LowColumns';
import { usePersistedPreference, useSyncedPreference } from '../services/usePersistedPreference';
import { asRecord, pickBoolean, pickEnumArray, pickNumber, pickString, readPreference } from '../services/preferences';
import { rangeHours, type RangePeriod } from '../utils/priceRange';
import { riseBaseVolumes } from '../components/RiseBasesPanel';
import { columnSettings, type ColumnSettings } from '../utils/columnSettings';
import { sharedPins } from '../utils/pins';
import { intradayMetrics, metricFields } from '../utils/scanner';
import { migrateSavedAlarm } from '../utils/alarmSettings';
import { opportunityDefaults, type OpportunityConfig } from '../utils/opportunities';
import { validUnusualMode, type UnusualAlertMode } from '../utils/unusualMode';
import type { RapidDropConfig } from '../components/RapidDropPanel';
import type { RapidRiseConfig } from '../components/RapidRisePanel';
import { bottomTimeframes, type BottomTimeframe, type DropMetric, type FilterConfig, type NotificationConfig, type ScannerModule, type SoundConfig, type SoundTone } from '../types';

export const scannerModules: ScannerModule[] = ['dips', 'pumps', 'bottoms', 'opportunities', 'pace'];
export const scannerModuleLabels: Record<ScannerModule, string> = { dips: 'Caídas', pumps: 'Subidas', bottoms: 'Mínimos', opportunities: 'Oportunidades', pace: 'Ritmos' };
const dropMetrics = Object.keys(metricFields) as DropMetric[];
const soundTones: SoundTone[] = ['siren', 'radar', 'sonar', 'chime', 'pulse', 'confirmation'];
const soundDefaults: SoundConfig = { enabled: true, dipAlarmEnabled: true, pumpAlarmEnabled: true, bottomAlarmEnabled: true, opportunityAlarmEnabled: true, paceAlarmEnabled: true, volume: 0.5, tone: 'siren', pumpTone: 'chime', bottomTone: 'sonar', repeatIntervalSec: 0, muteAll: false };
const notificationDefaults: NotificationConfig = { browserPushEnabled: false, vibrateMobile: false, notifyOnNewDip: true, notifyOnRebound: false, minDropForPush: -10 };
function parseSoundPreference(value: unknown): SoundConfig | undefined {
  const r = asRecord(value); if (!r) return undefined;
  const base: SoundConfig = {
    enabled: pickBoolean(r.enabled, true), dipAlarmEnabled: pickBoolean(r.dipAlarmEnabled, true), pumpAlarmEnabled: pickBoolean(r.pumpAlarmEnabled, true),
    bottomAlarmEnabled: pickBoolean(r.bottomAlarmEnabled, true), opportunityAlarmEnabled: pickBoolean(r.opportunityAlarmEnabled, true),
    volume: pickNumber(r.volume, 0.5, 0, 1), tone: pickString(r.tone, 'siren', soundTones), pumpTone: pickString(r.pumpTone, 'chime', soundTones),
    bottomTone: pickString(r.bottomTone, 'sonar', soundTones), repeatIntervalSec: pickNumber(r.repeatIntervalSec, 0, 0, 3600), muteAll: pickBoolean(r.muteAll, false),
  };
  const migrated = migrateSavedAlarm({ opportunityAlarmEnabled: base.opportunityAlarmEnabled, paceAlarmEnabled: typeof r.paceAlarmEnabled === 'boolean' ? r.paceAlarmEnabled : undefined });
  return { ...base, ...migrated };
}
function parseNotificationPreference(value: unknown): NotificationConfig | undefined {
  const r = asRecord(value); if (!r) return undefined;
  return {
    browserPushEnabled: pickBoolean(r.browserPushEnabled, false), vibrateMobile: pickBoolean(r.vibrateMobile, false),
    notifyOnNewDip: pickBoolean(r.notifyOnNewDip, true), notifyOnRebound: pickBoolean(r.notifyOnRebound, false),
    minDropForPush: pickNumber(r.minDropForPush, -10, -100, 0),
  };
}
function parseFilterPreference(value: unknown): FilterConfig | undefined {
  const r = asRecord(value); if (!r) return undefined;
  const sortBy = typeof r.sortBy === 'string' && !['manualTarget', 'firstDetectedAt', 'paceNet', 'momentum'].includes(r.sortBy) ? r.sortBy : 'tableEnteredAt';
  return {
    market: 'Global', thresholdPercent: pickNumber(r.thresholdPercent, 5, 0, 100),
    minDropPercent: pickNumber(r.minDropPercent, -5, -100, 0), minPumpPercent: pickNumber(r.minPumpPercent, 5, 0, 100),
    dropMetric: pickString(r.dropMetric, '24hChange', dropMetrics), selectedMetrics: pickEnumArray(r.selectedMetrics, dropMetrics, ['24hChange']),
    minVolumeUSDT: pickNumber(r.minVolumeUSDT, 500000, 0), quoteAsset: 'USDT', searchQuery: typeof r.searchQuery === 'string' ? r.searchQuery : '',
    onlyOversold: pickBoolean(r.onlyOversold, false), onlyRebounding: pickBoolean(r.onlyRebounding, false), sortBy: sortBy as FilterConfig['sortBy'],
    sortOrder: pickString(r.sortOrder, 'asc', ['asc', 'desc'] as const),
  };
}
function parsePumpPreference(value: unknown) {
  const r = asRecord(value); if (!r) return undefined;
  return { threshold: pickNumber(r.threshold, 5, 0, 100), metrics: pickEnumArray(r.metrics, dropMetrics, ['15mChange', '1hChange', '24hChange'] as DropMetric[]), sortBy: typeof r.sortBy === 'string' ? r.sortBy : 'tableEnteredAt', sortOrder: pickString(r.sortOrder, 'asc', ['asc', 'desc'] as const) };
}
export type BottomConfig = { timeframes: BottomTimeframe[]; distance: number; onlyRecovering: boolean; sortBy: string; sortOrder: 'asc' | 'desc' };
const bottomDefaults: BottomConfig = { timeframes: ['3m', '6m', '12m'], distance: 5, onlyRecovering: false, sortBy: 'tableEnteredAt', sortOrder: 'asc' };
function parseBottomPreference(value: unknown): BottomConfig | undefined {
  const r = asRecord(value); if (!r) return undefined;
  return { timeframes: pickEnumArray(r.timeframes, bottomTimeframes, bottomDefaults.timeframes), distance: pickNumber(r.distance, 5, 0), onlyRecovering: pickBoolean(r.onlyRecovering, false), sortBy: typeof r.sortBy === 'string' ? r.sortBy : 'tableEnteredAt', sortOrder: pickString(r.sortOrder, 'asc', ['asc', 'desc'] as const) };
}
function parseOpportunityPreference(value: unknown): OpportunityConfig | undefined {
  const r = asRecord(value); if (!r) return undefined;
  return { momentum: false, confirmed: pickBoolean(r.confirmed, opportunityDefaults.confirmed), unusual: pickBoolean(r.unusual, opportunityDefaults.unusual), strong: pickBoolean(r.strong, opportunityDefaults.strong), minScore: pickNumber(r.minScore, 70, 0, 100), metrics: pickEnumArray(r.metrics, intradayMetrics, opportunityDefaults.metrics), sortBy: typeof r.sortBy === 'string' ? r.sortBy : opportunityDefaults.sortBy, sortOrder: pickString(r.sortOrder, 'asc', ['asc', 'desc'] as const) };
}
const defaults: FilterConfig = { market: 'Global', thresholdPercent: 5, minDropPercent: -5, minPumpPercent: 5, dropMetric: '24hChange', selectedMetrics: ['24hChange'], minVolumeUSDT: 500_000, quoteAsset: 'USDT', searchQuery: '', onlyOversold: false, onlyRebounding: false, sortBy: 'tableEnteredAt', sortOrder: 'asc' };
export type RapidDropGroup = 'crypto' | 'bstocks';
export type RapidDropSettings = Record<RapidDropGroup, RapidDropConfig>;
const defaultRapidDrops: RapidDropSettings = { crypto: { enabled: true, thresholdPct: 1.5, windowMinutes: 3, retentionMinutes: 6, priorMinutes: 60, priorMaxPct: 0 }, bstocks: { enabled: true, thresholdPct: 1, windowMinutes: 3, retentionMinutes: 6, priorMinutes: 60, priorMaxPct: 0 } };
const defaultRapidRises: Record<RapidDropGroup, RapidRiseConfig> = { crypto: { enabled: true, thresholdPct: 5, windowMinutes: 3, retentionMinutes: 6, priorMinutes: 60, priorMaxPct: 2 }, bstocks: { enabled: true, thresholdPct: 5, windowMinutes: 3, retentionMinutes: 6, priorMinutes: 60, priorMaxPct: 2 } };
function parseEnabledPreference(value: unknown): boolean | undefined { const record = asRecord(value); return record ? pickBoolean(record.enabled, true) : undefined; }
function parseUnusualModesPreference(value: unknown): Partial<Record<ScannerModule, UnusualAlertMode>> | undefined {
  const record = asRecord(value); if (!record) return undefined;
  const result: Partial<Record<ScannerModule, UnusualAlertMode>> = {};
  for (const module of scannerModules) if (validUnusualMode(record[module])) result[module] = record[module];
  return result;
}
function parseWeaknessPreference(value: unknown): Record<ScannerModule, boolean> | undefined {
  const record = asRecord(value); if (!record) return undefined;
  return Object.fromEntries(scannerModules.map(module => [module, pickBoolean(record[module], true)])) as Record<ScannerModule, boolean>;
}
function parseRapidDropSettings(value: unknown): RapidDropSettings | undefined {
  const record = asRecord(value); if (!record) return undefined;
  const readGroup = (group: RapidDropGroup, fallbackThreshold: number): RapidDropConfig => {
    const g = asRecord(record[group]) ?? {};
    return {
      enabled: pickBoolean(g.enabled, true), thresholdPct: pickNumber(g.thresholdPct, fallbackThreshold, .1, 99),
      windowMinutes: pickNumber(g.windowMinutes, 3, 1, 60), retentionMinutes: pickNumber(g.retentionMinutes, 6, 2, 60),
      priorMinutes: Math.floor(pickNumber(g.priorMinutes, 60, 0, 1440)), priorMaxPct: pickNumber(g.priorMaxPct, 0, 0, 99),
    };
  };
  return { crypto: readGroup('crypto', 1.5), bstocks: readGroup('bstocks', 1) };
}
function parseRapidRiseSettings(value: unknown): Record<RapidDropGroup, RapidRiseConfig> | undefined {
  const record = asRecord(value); if (!record) return undefined;
  const readGroup = (group: RapidDropGroup): RapidRiseConfig => {
    const g = asRecord(record[group]) ?? {};
    return {
      enabled: pickBoolean(g.enabled, true), thresholdPct: pickNumber(g.thresholdPct, 5, .1, 99),
      windowMinutes: pickNumber(g.windowMinutes, 3, 1, 60), retentionMinutes: pickNumber(g.retentionMinutes, 6, 2, 60),
      priorMinutes: Math.floor(pickNumber(g.priorMinutes, 60, 0, 1440)), priorMaxPct: pickNumber(g.priorMaxPct, 2, 0, 99),
    };
  };
  return { crypto: readGroup('crypto'), bstocks: readGroup('bstocks') };
}
function legacyRapidDropThreshold(value: unknown) {
  const threshold = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(threshold) || threshold < .1 || threshold > 99) throw new Error('Umbral anterior inválido');
  return { crypto: { thresholdPct: threshold } };
}

const parseWatchSymbols = (value: unknown) => Array.isArray(value) ? [...new Set(value.filter((s): s is string => typeof s === 'string' && /^[A-Z0-9]+USDT$/.test(s)))] : undefined;
const parsePins = (value: unknown) => Array.isArray(value) ? sharedPins(value) : undefined;

// Único propietario de las preferencias del escáner y de los monitores rápidos; App solo consume estado y setters.
export function useScannerPreferences() {
  const [watchSymbols, setWatchSymbols] = useState<string[]>(() => readPreference('scanner_watch_symbols', parseWatchSymbols, ['BTCUSDT', 'ETHUSDT', 'SOLUSDT']));
  usePersistedPreference('scanner_watch_symbols', watchSymbols);
  useSyncedPreference('scanner_watch_symbols', parseWatchSymbols, setWatchSymbols);
  const [filter, setFilter] = useState<FilterConfig>(() => readPreference('binance_scanner_filters', parseFilterPreference, defaults));
  const [pump, setPump] = useState(() => readPreference('binance_scanner_pumps_v2', parsePumpPreference, { threshold: 5, metrics: ['15mChange', '1hChange', '24hChange'] as DropMetric[], sortBy: 'tableEnteredAt', sortOrder: 'asc' as 'asc' | 'desc' }));
  const [bottom, setBottom] = useState<BottomConfig>(() => readPreference('binance_scanner_bottoms_v2', parseBottomPreference, bottomDefaults));
  const [opportunity, setOpportunity] = useState<OpportunityConfig>(() => readPreference('binance_scanner_opportunities', parseOpportunityPreference, opportunityDefaults));
  const [sound, setSound] = useState<SoundConfig>(() => readPreference('binance_scanner_sound', parseSoundPreference, soundDefaults));
  useSyncedPreference('binance_scanner_sound', parseSoundPreference, setSound);
  const [notifications, setNotifications] = useState<NotificationConfig>(() => readPreference('binance_scanner_notifications', parseNotificationPreference, notificationDefaults));
  const [columns, setColumns] = useState<ColumnSettings>(() => { const columnDefaults = { periods: { dips: filter.selectedMetrics, pumps: pump.metrics, bottoms: [], opportunities: opportunity.metrics, pace: ['5mChange', '15mChange', '1hChange'] as DropMetric[] }, bottoms: bottom.timeframes }; return readPreference('binance_scanner_columns', value => columnSettings(value, columnDefaults), columnSettings(undefined, columnDefaults)); });
  usePersistedPreference('binance_scanner_columns', columns);
  const [viewByModule, setViewByModule] = useState<Record<ScannerModule, 'table' | 'cards'>>(() => readPreference('binance_scanner_view', value => {
    const saved = asRecord(value); if (!saved) return undefined;
    const small = typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches;
    return Object.fromEntries(scannerModules.map(module => [module, saved[module] === 'cards' || saved[module] === 'table' ? saved[module] : (small ? 'cards' : 'table')])) as Record<ScannerModule, 'table' | 'cards'>;
  }, Object.fromEntries(scannerModules.map(module => [module, typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches ? 'cards' : 'table'])) as Record<ScannerModule, 'table' | 'cards'>));
  usePersistedPreference('binance_scanner_view', viewByModule);
  const [pins, setPins] = useState<string[]>(() => readPreference('binance_scanner_pins', parsePins, []));
  useSyncedPreference('binance_scanner_pins', parsePins, setPins);
  const [unusualModes, setUnusualModes] = useState<Record<ScannerModule, UnusualAlertMode>>(() => {
    const legacy = readPreference('binance_scanner_unusual_alerts', parseEnabledPreference, true);
    const saved = readPreference('binance_scanner_unusual_modes', parseUnusualModesPreference, {});
    return Object.fromEntries(scannerModules.map(module => [module, saved[module] ?? (legacy ? 'both' : 'off')])) as Record<ScannerModule, UnusualAlertMode>;
  });
  const [confirmationEnabled, setConfirmationEnabled] = useState(() => readPreference('binance_scanner_confirmation_alerts', parseEnabledPreference, true));
  const [movementEnabled, setMovementEnabled] = useState(() => readPreference('binance_scanner_movement_alerts', parseEnabledPreference, true));
  const [weaknessAlerts, setWeaknessAlerts] = useState<Record<ScannerModule, boolean>>(() => {
    const fallback = Object.fromEntries(scannerModules.map(module => [module, true])) as Record<ScannerModule, boolean>;
    return readPreference('binance_scanner_weakness_alerts', parseWeaknessPreference, fallback) ?? fallback;
  });
  const confirmationPreference = useMemo(() => ({ enabled: confirmationEnabled }), [confirmationEnabled]);
  const movementPreference = useMemo(() => ({ enabled: movementEnabled }), [movementEnabled]);
  usePersistedPreference('binance_scanner_unusual_modes', unusualModes);
  usePersistedPreference('binance_scanner_pins', pins);
  usePersistedPreference('binance_scanner_confirmation_alerts', confirmationPreference);
  usePersistedPreference('binance_scanner_movement_alerts', movementPreference);
  usePersistedPreference('binance_scanner_weakness_alerts', weaknessAlerts);
  usePersistedPreference('binance_scanner_opportunities', opportunity);
  usePersistedPreference('binance_scanner_filters', filter);
  usePersistedPreference('binance_scanner_pumps_v2', pump);
  usePersistedPreference('binance_scanner_bottoms_v2', bottom);
  usePersistedPreference('binance_scanner_sound', sound);
  usePersistedPreference('binance_scanner_notifications', notifications);
  const [rangePeriod, setRangePeriod] = useState<RangePeriod>(() => readPreference('binance_bottom_range_period', value => typeof value === 'string' && Object.hasOwn(rangeHours, value) ? value as RangePeriod : undefined, '4h'));
  usePersistedPreference('binance_bottom_range_period', rangePeriod);
  const [lowColumns, setLowColumns] = useLowColumns('scanner_low_columns');
  const [riseBaseMinVolume, setRiseBaseMinVolume] = useState(() => readPreference('binance_scanner_rise_bases_v1', value => { const record = asRecord(value); return record && riseBaseVolumes.includes(record.minVolume as never) ? record.minVolume as typeof riseBaseVolumes[number] : undefined; }, 100_000));
  const riseBasePreference = useMemo(() => ({ minVolume: riseBaseMinVolume }), [riseBaseMinVolume]);
  usePersistedPreference('binance_scanner_rise_bases_v1', riseBasePreference);
  const [rapidDropSettings, setRapidDropSettings] = useState<RapidDropSettings>(() => readPreference('binance_scanner_rapid_drops_v2', parseRapidDropSettings, defaultRapidDrops, { key: 'binance_scanner_rapid_drop_pct', transform: legacyRapidDropThreshold }));
  usePersistedPreference('binance_scanner_rapid_drops_v2', rapidDropSettings);
  const [rapidRiseSettings, setRapidRiseSettings] = useState<Record<RapidDropGroup, RapidRiseConfig>>(() => readPreference('binance_scanner_rapid_rises_v1', parseRapidRiseSettings, defaultRapidRises));
  usePersistedPreference('binance_scanner_rapid_rises_v1', rapidRiseSettings);
  return {
    watchSymbols, setWatchSymbols, filter, setFilter, pump, setPump, bottom, setBottom, opportunity, setOpportunity,
    sound, setSound, notifications, setNotifications, columns, setColumns, viewByModule, setViewByModule, pins, setPins,
    unusualModes, setUnusualModes, confirmationEnabled, setConfirmationEnabled, movementEnabled, setMovementEnabled,
    weaknessAlerts, setWeaknessAlerts, rangePeriod, setRangePeriod, lowColumns, setLowColumns, riseBaseMinVolume, setRiseBaseMinVolume,
    rapidDropSettings, setRapidDropSettings, rapidRiseSettings, setRapidRiseSettings,
  };
}
