import { PerformancePanel } from './components/PerformancePanel';
import { marketFeed } from './services/marketFeed';
import { cryptoOnlyModule } from './utils/scannerUniverse';
import { retentionMarketForUnusual } from './utils/unusualTable';
import { rangeHours,type RangePeriod } from './utils/priceRange';
import { bottomTimeframes } from './types';
import { MarketOverview } from './components/MarketOverview';
import { CustomRangeControl } from './components/CustomRangeControl';
import { useCustomRange, type RangeSelection } from './utils/customRange';
import { rememberLastDrop } from './utils/lastUnusualDrop';
import { tradeJournal } from './utils/tradeJournal';
import { SignalResults } from './components/TradeInsights';
import { LowColumns, useLowColumns } from './components/LowColumns';
import { columnSettings, type ColumnSettings } from './utils/columnSettings';
import { BStocksModule } from './bstocks/BStocksModule';
import { formatPrice } from './utils/binance';
import type { DropKind } from './utils/dropContext';
import { sharedPins } from './utils/pins';
import { mergeWatchList, partitionWatchSymbols } from './utils/watchLists';
import { matchesMomentum, type MomentumFilter } from './utils/momentum';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { AlertReason, AlertSource, AlertTrigger, BottomTimeframe, DropMetric, FilterConfig, NotificationConfig, ProcessedCoin, ScannerModule, SoundConfig, SoundTone } from './types';
import { appendAlertHistory, buildAlertTrigger, deliveryDetailsFromPolicy, parseAlertHistory, type AlertHistoryInput } from './utils/alertHistory';
import { deliveryFor, type AlertDelivery, type AlertEvent } from './utils/alertPolicy';
import { FRESHNESS_MS, isQuoteFresh } from './utils/freshness';
import { ALARM_PROPERTY, alarmEnabled, migrateSavedAlarm } from './utils/alarmSettings';
import { opportunityDefaults, type OpportunityConfig } from './utils/opportunities';
import { entryPlan } from './utils/entry';
import { UnusualAlerts } from './utils/unusualAlerts';
import { unusualForMode, unusualModeLabels, validUnusualMode, type UnusualAlertMode } from './utils/unusualMode';
import { MovementAlerts } from './utils/movementAlerts';
import { ConfirmationAlerts } from './utils/confirmationAlerts';
import { useDisplayMemory, useArrivalNumbers } from './hooks/useDisplayMemory';
import { displayPlanFor, displaySignalFor } from './utils/displayMemory';
import { useTableLayout } from './hooks/useTableLayout';
import { matchesTableFilters, sortTableRows, type PaceFilter, type DirectionFilter, type StateFilter } from './utils/tableOrder';
import { unusualScore } from './utils/ranking';
import { useRetainedRows } from './hooks/useRetainedRows';
import { useMarketScanner } from './hooks/useMarketScanner';
import { marketClient } from './services/market';
import { chileDate } from './historical/time';
import { formatCountdown } from './services/marketError';
import { intradayMetrics, metricFields, signalForCoin } from './utils/scanner';
import { alertAudioReady, playAlertSound, stopAlertSounds, unlockAlertAudio } from './utils/audio';
import { sendPushNotification } from './utils/notifications';
import { ModuleSelector } from './components/ModuleSelector';
import { ScannerTable } from './components/ScannerTable';
import { StickyTableHeaders } from './components/StickyTableHeaders';
import { ScannerToolbar } from './components/ScannerToolbar';
import { CoinDetailModal } from './components/CoinDetailModal';
import { AlertSettingsModal } from './components/AlertSettingsModal';
import { AlertHistoryDrawer } from './components/AlertHistoryDrawer';
import { OrderSimulatorModal, type SimulatorSnapshot } from './components/OrderSimulatorModal';
import { LargeCandlesModule } from './largeCandles/LargeCandlesModule';
import { HistoricalReportsModule } from './historical/HistoricalReportsModule';
import { OpenMarketsDashboard, type OpenMarketsAlertRequest, type OpenMarketsAlertResult } from './openMarkets/OpenMarketsDashboard';
import { RapidDropMonitor,type RapidDropEvent } from './utils/rapidDrop';
import { RapidDropPanel,type RapidDropConfig } from './components/RapidDropPanel';
import { LowBreakPanel } from './components/LowBreakPanel';
import { RapidRiseMonitor,type RapidRiseEvent } from './utils/rapidRise';
import { RapidRisePanel,type RapidRiseConfig } from './components/RapidRisePanel';
import { RiseBasesPanel, riseBaseVolumes } from './components/RiseBasesPanel';
import { AppHeader } from './components/AppHeader';
import { MonitorSummary, type MonitorEventSummary } from './components/MonitorSummary';
import { latestRapidEvents } from './utils/rapidEvents';
import type { LowBreakEvent } from './utils/lowBreak';
import { getScreenCapabilities, initialScreen, initialScannerModule, type Destination } from './navigation';
import { Button } from './components/ui/Button';
import { AsyncState } from './components/ui/AsyncState';
import { asRecord, pickBoolean, pickEnumArray, pickNumber, pickString, readPreference, subscribePreferences, storageUnavailable, writePreference, STORAGE_SESSION_MESSAGE } from './services/preferences';
import { usePersistedPreference } from './services/usePersistedPreference';
import { evaluateModuleCoin, normalizeSearchQuery, selectModuleCoins, type ModuleSelectorConfig, type SelectionExplanation as SelectionExplanationData } from './utils/moduleSelection';

const scannerModules: ScannerModule[] = ['dips', 'pumps', 'bottoms', 'opportunities', 'pace'];
const scannerModuleLabels: Record<ScannerModule, string> = { dips: 'Caídas', pumps: 'Subidas', bottoms: 'Mínimos', opportunities: 'Oportunidades', pace: 'Ritmos' };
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
function parseBottomPreference(value: unknown): BottomConfig | undefined {
  const r = asRecord(value); if (!r) return undefined;
  return { timeframes: pickEnumArray(r.timeframes, bottomTimeframes, bottomDefaults.timeframes), distance: pickNumber(r.distance, 5, 0), onlyRecovering: pickBoolean(r.onlyRecovering, false), sortBy: typeof r.sortBy === 'string' ? r.sortBy : 'tableEnteredAt', sortOrder: pickString(r.sortOrder, 'asc', ['asc', 'desc'] as const) };
}
function parseOpportunityPreference(value: unknown): OpportunityConfig | undefined {
  const r = asRecord(value); if (!r) return undefined;
  return { momentum: false, confirmed: pickBoolean(r.confirmed, opportunityDefaults.confirmed), unusual: pickBoolean(r.unusual, opportunityDefaults.unusual), strong: pickBoolean(r.strong, opportunityDefaults.strong), minScore: pickNumber(r.minScore, 70, 0, 100), metrics: pickEnumArray(r.metrics, intradayMetrics, opportunityDefaults.metrics), sortBy: typeof r.sortBy === 'string' ? r.sortBy : opportunityDefaults.sortBy, sortOrder: pickString(r.sortOrder, 'asc', ['asc', 'desc'] as const) };
}
const defaults: FilterConfig = { market: 'Global', thresholdPercent: 5, minDropPercent: -5, minPumpPercent: 5, dropMetric: '24hChange', selectedMetrics: ['24hChange'], minVolumeUSDT: 500_000, quoteAsset: 'USDT', searchQuery: '', onlyOversold: false, onlyRebounding: false, sortBy: 'tableEnteredAt', sortOrder: 'asc' };
type BottomConfig = { timeframes: BottomTimeframe[]; distance: number; onlyRecovering: boolean; sortBy: string; sortOrder: 'asc' | 'desc' };
const bottomDefaults: BottomConfig = { timeframes: ['3m', '6m', '12m'], distance: 5, onlyRecovering: false, sortBy: 'tableEnteredAt', sortOrder: 'asc' };
type RapidDropGroup = 'crypto' | 'bstocks';
type RapidDropSettings = Record<RapidDropGroup, RapidDropConfig>;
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


export default function App() {
  const [targetNotice, setTargetNotice] = useState<{ text: string; at: number } | null>(null);
  const storageDisabled = useSyncExternalStore(subscribePreferences, storageUnavailable, storageUnavailable);
  const [monitorsOpen, setMonitorsOpen] = useState(false);
  const [lowBreakEvents, setLowBreakEvents] = useState<LowBreakEvent[]>([]);
  const [lowBreakEnabled, setLowBreakEnabled] = useState(true);
  useEffect(() => { const open = () => setMonitorsOpen(true); window.addEventListener('open-monitors', open); return () => window.removeEventListener('open-monitors', open); }, []);
  const [rowAlerts,setRowAlerts]=useState<Record<string,{at:number;reason:string;kind:'confirmation'|'unusual'|'movement'|'risk'}>>({});
  const [destination, setDestination] = useState<Destination>(initialScreen);
  const [lastScannerModule, setLastScannerModule] = useState<ScannerModule>(initialScannerModule);
  const navigate = useCallback((next: Destination) => {
    if (next.kind === 'scanner') setLastScannerModule(next.module);
    setDestination(next);
  }, []);
  const capabilities = getScreenCapabilities(destination, lastScannerModule);
  const { activeModule, scannerActive, scanEnabled, dataEnabled, reportsPageActive, largeCandlesActive, reportsActive, marketsActive, watchActive, bstocksActive } = capabilities;
  const [rangeSelection,setRangeSelection]=useState<RangeSelection>(()=>({version:2,date:chileDate(Date.now()),start:'09:30',end:'16:00',revision:0}));
  const [watchSymbols,setWatchSymbols]=useState<string[]>(() => readPreference('scanner_watch_symbols', value => Array.isArray(value) ? [...new Set(value.filter((s): s is string => typeof s === 'string' && /^[A-Z0-9]+USDT$/.test(s)))] : undefined, ['BTCUSDT','ETHUSDT','SOLUSDT']));
  usePersistedPreference('scanner_watch_symbols', watchSymbols);
  const cryptoOnlyScreen = largeCandlesActive || (scannerActive && cryptoOnlyModule(activeModule));
  const [filter, setFilter] = useState<FilterConfig>(() => readPreference('binance_scanner_filters', parseFilterPreference, defaults));
  const [pump, setPump] = useState(() => readPreference('binance_scanner_pumps_v2', parsePumpPreference, { threshold: 5, metrics: ['15mChange', '1hChange', '24hChange'] as DropMetric[], sortBy: 'tableEnteredAt', sortOrder: 'asc' as 'asc' | 'desc' }));
  const [bottom, setBottom] = useState<BottomConfig>(() => readPreference('binance_scanner_bottoms_v2', parseBottomPreference, bottomDefaults));
  const [opportunity, setOpportunity] = useState<OpportunityConfig>(() => readPreference('binance_scanner_opportunities', parseOpportunityPreference, opportunityDefaults));
  const [sound, setSound] = useState<SoundConfig>(() => readPreference('binance_scanner_sound', parseSoundPreference, soundDefaults));
  const [notifications, setNotifications] = useState<NotificationConfig>(() => readPreference('binance_scanner_notifications', parseNotificationPreference, notificationDefaults));
  const [history, setHistory] = useState<AlertTrigger[]>(() => readPreference('binance_scanner_history', value => Array.isArray(value) ? parseAlertHistory(value) : undefined, []));
  const [columns, setColumns] = useState<ColumnSettings>(() => { const columnDefaults = { periods: { dips: filter.selectedMetrics, pumps: pump.metrics, bottoms: [], opportunities: opportunity.metrics, pace: ['5mChange', '15mChange', '1hChange'] as DropMetric[] }, bottoms: bottom.timeframes }; return readPreference('binance_scanner_columns', value => columnSettings(value, columnDefaults), columnSettings(undefined, columnDefaults)); });
  usePersistedPreference('binance_scanner_columns', columns);
  const [dropFilter, setDropFilter] = useState<DropKind | 'all'>('all');
  const [viewByModule, setViewByModule] = useState<Record<ScannerModule, 'table' | 'cards'>>(() => readPreference('binance_scanner_view', value => {
    const saved = asRecord(value); if (!saved) return undefined;
    const small = typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches;
    return Object.fromEntries((['dips', 'pumps', 'bottoms', 'opportunities', 'pace'] as ScannerModule[]).map(module => [module, saved[module] === 'cards' || saved[module] === 'table' ? saved[module] : (small ? 'cards' : 'table')])) as Record<ScannerModule, 'table' | 'cards'>;
  }, Object.fromEntries((['dips', 'pumps', 'bottoms', 'opportunities', 'pace'] as ScannerModule[]).map(module => [module, typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches ? 'cards' : 'table'])) as Record<ScannerModule, 'table' | 'cards'>));
  const view = viewByModule[activeModule];
  const setView = (mode: 'table' | 'cards') => setViewByModule(previous => previous[activeModule] === mode ? previous : { ...previous, [activeModule]: mode });
  usePersistedPreference('binance_scanner_view', viewByModule);
  const [selected, setSelected] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false), [historyOpen, setHistoryOpen] = useState(false), [plannerOpen, setPlannerOpen] = useState(false), [simulatorSnapshot, setSimulatorSnapshot] = useState<SimulatorSnapshot | null>(null);
  const [historyUnread, setHistoryUnread] = useState(0);
  const historyRef = useRef(history); historyRef.current = history;
  const historyOpenRef = useRef(historyOpen); historyOpenRef.current = historyOpen;
  const [search, setSearch] = useState(filter.searchQuery);
  const [hasLoadedScanner, setHasLoadedScanner] = useState(false);
  const [pins, setPins] = useState<string[]>(() => readPreference('binance_scanner_pins', value => Array.isArray(value) ? sharedPins(value) : undefined, []));
  const [momentumFilter, setMomentumFilter] = useState<MomentumFilter>('all');
  const [paceFilter, setPaceFilter] = useState<PaceFilter>('all');
  const [paceModule,setPaceModule]=useState({min:.1,direction:'both' as 'both'|'up'|'down',sortBy:'pace',sortOrder:'desc' as 'asc'|'desc'});
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('all');
  const [stateFilter, setStateFilter] = useState<StateFilter>('all');
  const [pointerInside, setPointerInside] = useState(false), [keyboardInside, setKeyboardInside] = useState(false);
  const [touchUntil, setTouchUntil] = useState(0), [freezeRows, setFreezeRows] = useState(false);
  const [orderRevision, setOrderRevision] = useState(0);
  const [onlyEarly,setOnlyEarly]=useState(false);
  const [onlyRedContext,setOnlyRedContext]=useState(false);
  const [onlyConfirmed, setOnlyConfirmed] = useState(false);
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [onlyUnusual, setOnlyUnusual] = useState(false);
  const [unusualModes,setUnusualModes]=useState<Record<ScannerModule,UnusualAlertMode>>(()=>{
    const legacy=readPreference('binance_scanner_unusual_alerts',parseEnabledPreference,true);
    const saved=readPreference('binance_scanner_unusual_modes',parseUnusualModesPreference,{});
    return Object.fromEntries(scannerModules.map(module=>[module,saved[module]??(legacy?'both':'off')])) as Record<ScannerModule,UnusualAlertMode>;
  });
  const [showMetrics, setShowMetrics] = useState(true);
  const [confirmationEnabled, setConfirmationEnabled] = useState(() => readPreference('binance_scanner_confirmation_alerts', parseEnabledPreference, true));
  const [movementEnabled, setMovementEnabled] = useState(() => readPreference('binance_scanner_movement_alerts', parseEnabledPreference, true));
  const [weaknessAlerts, setWeaknessAlerts] = useState<Record<ScannerModule, boolean>>(() => {
    const fallback = Object.fromEntries(scannerModules.map(module => [module, true])) as Record<ScannerModule, boolean>;
    return readPreference('binance_scanner_weakness_alerts', parseWeaknessPreference, fallback) ?? fallback;
  });
  const [notice, setNotice] = useState<{ message: string; at: number; movement: boolean } | null>(null);
  const activePins = pins;
  const togglePin = (symbol: string) => setPins(p => p.includes(symbol) ? p.filter(s => s !== symbol) : [...p, symbol]);
  useEffect(() => { setOnlyConfirmed(false); setOnlyPinned(false); setOnlyUnusual(false); setOnlyRedContext(false); setPaceFilter('all'); setDirectionFilter('all'); setStateFilter('all'); setDropFilter('all'); setMomentumFilter('all'); setPointerInside(false); setKeyboardInside(false); setTouchUntil(0); setNotice(null); }, [activeModule]);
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
  usePersistedPreference('binance_scanner_history', history);
  useEffect(() => { const id = setTimeout(() => setSearch(filter.searchQuery), 350); return () => clearTimeout(id); }, [filter.searchQuery]);

  const [rangePeriod,setRangePeriod]=useState<RangePeriod>(()=>readPreference('binance_bottom_range_period', value => typeof value === 'string' && Object.hasOwn(rangeHours, value) ? value as RangePeriod : undefined, '4h'));
  usePersistedPreference('binance_bottom_range_period', rangePeriod);
  const [lowColumns, setLowColumns] = useLowColumns('scanner_low_columns');
  const [riseBaseMinVolume, setRiseBaseMinVolume] = useState(() => readPreference('binance_scanner_rise_bases_v1', value => { const record = asRecord(value); return record && riseBaseVolumes.includes(record.minVolume as never) ? record.minVolume as typeof riseBaseVolumes[number] : undefined; }, 100_000));
  const riseBasePreference = useMemo(() => ({ minVolume: riseBaseMinVolume }), [riseBaseMinVolume]);
  usePersistedPreference('binance_scanner_rise_bases_v1', riseBasePreference);
  const visibleMetrics = columns.periods[activeModule];
  const primaryMetric: DropMetric | undefined = activeModule === 'dips' ? (filter.selectedMetrics?.[0] ?? filter.dropMetric) : activeModule === 'pumps' ? pump.metrics[0] : activeModule === 'opportunities' ? opportunity.metrics[0] : activeModule === 'pace' ? '5mChange' : undefined;
  const needsLong = activeModule === 'bottoms' || lowColumns.some(p=>['2d','4d','7d','14d','30d','2m','3m','6m'].includes(p));
  const scanMinVolume = activeModule === 'pumps' ? Math.min(filter.minVolumeUSDT, riseBaseMinVolume) : filter.minVolumeUSDT;
  const market = useMarketScanner(activeModule, scanMinVolume, search, activePins, needsLong, scanEnabled, dataEnabled);
  useEffect(() => { setHasLoadedScanner(false); }, [activeModule]);
  useEffect(() => { if (!market.loading && (market.coins.length > 0 || market.progress.total > 0)) setHasLoadedScanner(true); }, [market.loading, market.coins.length, market.progress.total]);
  const bstockSymbols=market.stockSymbols;
  const watched = useMemo(() => partitionWatchSymbols(watchSymbols, bstockSymbols), [watchSymbols, bstockSymbols]);
  const watchedBStocks = watched.stocks;
  const watchedCrypto = watched.crypto;
  useEffect(() => { setSelected(null); setNotice(null); setPointerInside(false); setKeyboardInside(false); setTouchUntil(0); stopAlertSounds(); }, [destination.kind]);
  const visualMarket = useDisplayMemory(market.coins, activeModule, bottom.timeframes, market.now);
  const metrics = activeModule === 'dips' ? filter.selectedMetrics : activeModule === 'pumps' ? pump.metrics : [];
  const selectedSort = activeModule === 'pace'?paceModule:activeModule === 'opportunities' ? opportunity : activeModule === 'dips' ? filter : activeModule === 'pumps' ? pump : bottom;
  const sort = selectedSort.sortBy === 'manualTarget' ? {...selectedSort,sortBy:'tableEnteredAt'} : selectedSort;
  const threshold = activeModule === 'dips' ? Math.abs(filter.minDropPercent) : pump.threshold;
  const configKey = JSON.stringify([activeModule, metrics, threshold, filter.searchQuery, filter.minVolumeUSDT, filter.onlyOversold, filter.onlyRebounding, bottom.timeframes, bottom.distance, bottom.onlyRecovering, opportunity.confirmed, opportunity.unusual, opportunity.strong, opportunity.momentum, opportunity.minScore]);
  useEffect(() => { setSelected(null); stopAlertSounds(); }, [activeModule]);
  useEffect(() => { if (sound.muteAll || !sound.enabled) { stopAlertSounds(); if (sound.muteAll) try { if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(0); } catch { /* vibración opcional */ } } }, [sound.muteAll, sound.enabled]);
  const selectorConfig = useMemo<ModuleSelectorConfig>(() => ({
    module: activeModule,
    now: market.now,
    minVolumeUSDT: filter.minVolumeUSDT,
    searchQuery: filter.searchQuery,
    dips: { metrics: filter.selectedMetrics, threshold, onlyOversold: filter.onlyOversold, onlyRebounding: filter.onlyRebounding },
    pumps: { metrics: pump.metrics, threshold: pump.threshold },
    bottoms: { timeframes: bottom.timeframes, distance: bottom.distance, onlyRecovering: bottom.onlyRecovering },
    opportunities: opportunity,
    pace: { min: paceModule.min, direction: paceModule.direction },
  }), [activeModule, market.now, filter.minVolumeUSDT, filter.searchQuery, filter.selectedMetrics, threshold, filter.onlyOversold, filter.onlyRebounding, pump.metrics, pump.threshold, bottom.timeframes, bottom.distance, bottom.onlyRecovering, opportunity, paceModule.min, paceModule.direction]);
  const selection = useMemo(() => selectModuleCoins(visualMarket, selectorConfig), [visualMarket, selectorConfig]);
  const matches = selection.matches;
  const searchMiss = useMemo<SelectionExplanationData | null>(() => {
    const raw = filter.searchQuery.trim();
    if (!raw || matches.length > 0) return null;
    const query = normalizeSearchQuery(raw);
    if (!query) return null;
    const candidate = visualMarket.find(coin => coin.symbol.includes(query));
    if (!candidate) return { title: `Por qué no aparece «${raw}»`, symbol: null, reasons: [], excludedBy: [`No se encontró ningún par que coincida con «${raw}» en el universo analizado.`], missingData: [], pinned: false };
    const known = selection.reasons[candidate.symbol] !== undefined;
    const evaluation = known ? { reasons: selection.reasons[candidate.symbol] ?? [], excludedBy: selection.excludedBy[candidate.symbol] ?? [], missingData: selection.missingData[candidate.symbol] ?? [] } : evaluateModuleCoin(candidate, selectorConfig);
    return { title: `Por qué no aparece ${candidate.symbol}`, symbol: candidate.symbol, ...evaluation, pinned: activePins.includes(candidate.symbol) };
  }, [filter.searchQuery, matches.length, visualMarket, selection, selectorConfig, activePins]);

  const unusualUniverse = useMemo(() => {
    const q = filter.searchQuery.toUpperCase().replace(/[-_/\s]/g, ''), pinned = new Set(activePins);
    return market.coins.filter(c => pinned.has(c.symbol) || (c.quoteVolume24h >= filter.minVolumeUSDT && (!q || c.symbol.includes(q))));
  }, [market.coins, activePins, filter.searchQuery, filter.minVolumeUSDT]);
  const watchRows = useMemo(() => {
    const matched = new Set(matches.map(c => c.symbol)), pinned = new Set(activePins);
    const q = filter.searchQuery.toUpperCase().replace(/[-_/\s]/g, '');
    return [...matches.map(c => ({ ...c, isPinned: pinned.has(c.symbol), lastUnusualDrop:rememberLastDrop(activeModule,c.symbol,c.unusual,market.now) })), ...visualMarket.filter(c => !matched.has(c.symbol) && (pinned.has(c.symbol) || (activeModule !== 'opportunities' && c.unusual?.events.length && c.quoteVolume24h >= filter.minVolumeUSDT && (!q || c.symbol.includes(q))))).map(c => ({ ...c, isPinned: pinned.has(c.symbol), isOutsideFilter: true, isUnusualWatch: !!c.unusual?.events.length, lastUnusualDrop:rememberLastDrop(activeModule,c.symbol,c.unusual,market.now) }))];
  }, [matches, visualMarket, activePins, filter.searchQuery, filter.minVolumeUSDT, activeModule,market.now]);
  const watchPlans = useMemo(() => new Map(watchRows.map(c => [c.symbol, displayPlanFor(c, activeModule, bottom.timeframes, market.now)])), [watchRows, activeModule, bottom.timeframes, market.now]);
  const confirmedCount = watchRows.filter(c => watchPlans.get(c.symbol)?.confirmed).length;
  const unusualCount = watchRows.filter(c => c.unusual?.events.length).length;
  const viewMatches = useMemo(() => watchRows.filter(c => c.isPinned || ((!onlyEarly || (c.recovery?.score??0)>=70) && (!onlyRedContext||!!c.recovery?.contextRed) && (dropFilter === 'all' || c.unusual?.events.some(w => w.direction === 'down' && w.context?.kind === dropFilter)) && (!onlyConfirmed || watchPlans.get(c.symbol)?.confirmed) && (!onlyPinned || c.isPinned) && (!onlyUnusual || !!c.unusual?.events.length) && matchesMomentum(c.momentum, momentumFilter) && matchesTableFilters(c, watchPlans.get(c.symbol)!, paceFilter, directionFilter, stateFilter, market.now))), [watchRows, watchPlans, onlyEarly,onlyRedContext, onlyConfirmed, onlyPinned, onlyUnusual, dropFilter, momentumFilter, paceFilter, directionFilter, stateFilter, market.now]);
  const viewKey = JSON.stringify([configKey, onlyEarly,onlyRedContext, onlyConfirmed, onlyPinned, onlyUnusual, dropFilter, momentumFilter, paceFilter, directionFilter, stateFilter]);
  const unusualOnlyRows=useMemo(()=>watchRows.filter(c=>c.isUnusualWatch&&!c.isPinned),[watchRows]);
  const unusualOnlySymbols=useMemo(()=>new Set(unusualOnlyRows.map(c=>c.symbol)),[unusualOnlyRows]);
  const primaryMatches=useMemo(()=>viewMatches.filter(c=>!unusualOnlySymbols.has(c.symbol)),[viewMatches,unusualOnlySymbols]);
  const [unusualSort,setUnusualSort]=useState({sortBy:'unusual',sortOrder:'desc' as 'asc'|'desc'});
  const onUnusualSort=(field:string)=>setUnusualSort(old=>({sortBy:field,sortOrder:old.sortBy===field&&old.sortOrder==='desc'?'asc':'desc'}));
  const unusualRetentionMarket=useMemo(()=>retentionMarketForUnusual(visualMarket,matches,activePins),[visualMarket,matches,activePins]);
  const unusualRetained=useRetainedRows(unusualOnlyRows,unusualRetentionMarket,market.now,`${activeModule}:unusual:${filter.searchQuery}:${filter.minVolumeUSDT}`);
  const unusualArrivalRows=useArrivalNumbers(unusualRetained,activeModule);
  const retentionMarket = useMemo(() => { const pinned = new Set(activePins); return visualMarket.filter(c=>!unusualOnlySymbols.has(c.symbol)).map(c => ({ ...c, isPinned: pinned.has(c.symbol) })); }, [visualMarket, activePins,unusualOnlySymbols]);
  const retainedByMarket = useRetainedRows(primaryMatches, retentionMarket, market.now, viewKey);
  const retained=activeModule==='pace'?primaryMatches:retainedByMarket;
  const arrivalRows = useArrivalNumbers(retained, activeModule);
  const rangePrices=useMemo(()=>new Map([...arrivalRows,...unusualArrivalRows].map(c=>[c.symbol,c.lastPrice])),[arrivalRows,unusualArrivalRows]);
  const customRange=useCustomRange(!bstocksActive&&!watchActive&&!reportsActive&&!marketsActive,[...arrivalRows,...unusualArrivalRows].map(c=>c.symbol),rangePrices,rangeSelection);
  const retainedRows=useMemo(()=>arrivalRows.map(c=>({...c,customRange:customRange.readings[c.symbol]})),[arrivalRows,customRange.readings]);
  const plans = useMemo(() => new Map(retainedRows.map(c => [c.symbol, displayPlanFor(c, activeModule, bottom.timeframes, market.now)])), [retainedRows, activeModule, bottom.timeframes, market.now]);
  const sorted = useMemo(() => sortTableRows(retainedRows, sort.sortBy, sort.sortOrder, 'mixed', plans, bottom.timeframes, market.now), [retainedRows, sort.sortBy, sort.sortOrder, plans, bottom.timeframes, market.now]);
  const rowsHeld = freezeRows || pointerInside || keyboardInside || market.now < touchUntil;
  const layoutKey = JSON.stringify([viewKey, sort.sortBy, sort.sortOrder, activePins, orderRevision]);
  const displayed = useTableLayout(sorted, retentionMarket, layoutKey, market.now, rowsHeld, sort.sortBy !== 'tableEnteredAt');
  const unusualTableRows=useMemo(()=>unusualArrivalRows.map(c=>({...c,customRange:customRange.readings[c.symbol]})),[unusualArrivalRows,customRange.readings]);
  const unusualPlans=useMemo(()=>new Map(unusualTableRows.map(c=>[c.symbol,displayPlanFor(c,activeModule,bottom.timeframes,market.now)])),[unusualTableRows,activeModule,bottom.timeframes,market.now]);
  const unusualSorted=useMemo(()=>sortTableRows(unusualTableRows,unusualSort.sortBy,unusualSort.sortOrder,'mixed',unusualPlans,bottom.timeframes,market.now),[unusualTableRows,unusualSort,unusualPlans,bottom.timeframes,market.now]);
  const unusualDisplayed=useTableLayout(unusualSorted,unusualRetentionMarket,`${activeModule}:unusual:${unusualSort.sortBy}:${unusualSort.sortOrder}:${filter.searchQuery}:${filter.minVolumeUSDT}`,market.now,rowsHeld,unusualSort.sortBy!=='tableEnteredAt');
  // Una moneda que migra de la tabla de inusuales a la principal mientras las filas están fijadas nunca aparece dos veces.
  const displayedSymbols=useMemo(()=>new Set(displayed.map(c=>c.symbol)),[displayed]);
  const unusualVisible=useMemo(()=>unusualDisplayed.filter(c=>!displayedSymbols.has(c.symbol)),[unusualDisplayed,displayedSymbols]);
  const retainedCount = retainedRows.filter(c => c.isRetainedInTable).length;
  const uniqueMatchCount = useMemo(() => new Set(matches.map(c => c.symbol)).size, [matches]);
  const starsOutside = useMemo(() => watchRows.filter(c => c.isPinned && c.isOutsideFilter).length, [watchRows]);

  const alarms = { dips: alarmEnabled(sound, 'dips'), pumps: alarmEnabled(sound, 'pumps'), bottoms: alarmEnabled(sound, 'bottoms'), opportunities: alarmEnabled(sound, 'opportunities'), pace: alarmEnabled(sound, 'pace') };
  const toggleAlarm = (m: ScannerModule) => { if (alarms[m]) stopAlertSounds(); setSound(s => ({ ...s, [ALARM_PROPERTY[m]]: !alarms[m] })); };
  const confirmationTracker = useRef(new ConfirmationAlerts());
  const unusualTracker = useRef(new UnusualAlerts());
  const movementTracker = useRef(new MovementAlerts());
  const lastSound = useRef(-Infinity);
  const soundRef = useRef(sound); soundRef.current = sound;
  const notificationsRef = useRef(notifications); notificationsRef.current = notifications;
  const appendHistory = useCallback((incoming: AlertTrigger[]) => {
    const result = appendAlertHistory(historyRef.current, incoming);
    if (result.added.length) {
      historyRef.current = result.history;
      setHistory(result.history);
      if (!historyOpenRef.current) setHistoryUnread(count => count + result.added.length);
    }
    return result;
  }, []);
  // Emisor central D01: todos los detectores pasan por la política de canales y dejan su entrega en el historial unificado.
  const deliverAlert = useCallback((event: AlertEvent, request: { title?: string; body?: string; tag?: string; tone?: SoundTone; volume?: number; familyAudioEnabled?: boolean; soundAllowed?: boolean; replaceAudio?: boolean; recordOnly?: string[]; history?: AlertHistoryInput | AlertHistoryInput[] } = {}): AlertDelivery => {
    const currentSound = soundRef.current, currentNotifications = notificationsRef.current;
    const now = Date.now();
    let delivery: AlertDelivery;
    if (request.recordOnly) {
      delivery = { record: true, visual: true, audio: false, notification: false, vibration: false, suppressedBy: [...request.recordOnly] };
    } else {
      const permission = typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported';
      delivery = deliveryFor(event, {
        sound: currentSound, notifications: currentNotifications, notificationPermission: permission,
        familyAudioEnabled: request.familyAudioEnabled, soundAllowed: request.soundAllowed, soundCooldownMs: 10_000,
      }, now, lastSound.current);
      if (delivery.audio) {
        if (request.replaceAudio) stopAlertSounds();
        playAlertSound(request.tone ?? currentSound.tone, request.volume ?? currentSound.volume);
        lastSound.current = now;
      }
      if (delivery.notification && request.title) sendPushNotification(request.title, { body: request.body, tag: request.tag }, delivery.vibration);
    }
    if (request.history) {
      const summary = deliveryDetailsFromPolicy(delivery);
      const inputs = Array.isArray(request.history) ? request.history : [request.history];
      appendHistory(inputs.map(input => buildAlertTrigger(input, summary, now)));
    }
    return delivery;
  }, [appendHistory]);
  // Mercados abiertos conserva su volumen, interruptor y desbloqueo propios, pero decide el emisor global.
  const deliverOpenMarketsAlert = useCallback((request: OpenMarketsAlertRequest): OpenMarketsAlertResult => {
    const { record, withSound, soundOn, volume, soundReady } = request;
    const audioRequested = withSound && soundOn && volume > 0;
    const audioUsable = audioRequested && soundReady && alertAudioReady();
    const delivery = deliverAlert(
      { family: 'open-markets', kind: record.type, symbol: record.symbol, module: record.source },
      {
        title: `${record.symbol} · ${record.source} · ${record.type}`, body: record.text, tag: `open-markets-${record.source}-${record.symbol}-${record.type}`, tone: 'confirmation', volume: volume / 100, familyAudioEnabled: audioUsable,
        history: {
          source: 'open-markets', sourceLabel: `Mercados abiertos · ${record.source}`, module: 'markets', kind: 'open-markets',
          symbol: record.symbol, observedAt: record.observedAt ?? Date.now(), quoteAt: record.quoteAt,
          episode: record.episode ?? `${record.source}:${record.type}`,
          reasons: [{ code: 'open-markets', label: `${record.source} · ${record.type}` }],
          priceAtTrigger: record.price, currentPrice: record.price,
        },
      },
    );
    return { audio: delivery.audio, needsAudioUnlock: audioRequested && soundReady && !audioUsable };
  }, [deliverAlert]);
  const [rapidDropSettings,setRapidDropSettings]=useState<RapidDropSettings>(()=>readPreference('binance_scanner_rapid_drops_v2',parseRapidDropSettings,defaultRapidDrops,{key:'binance_scanner_rapid_drop_pct',transform:legacyRapidDropThreshold}));
  usePersistedPreference('binance_scanner_rapid_drops_v2', rapidDropSettings);
  const rapidDropSettingsRef=useRef(rapidDropSettings);
  const rapidDropMonitors=useRef({
    crypto:new RapidDropMonitor(rapidDropSettings.crypto.thresholdPct,rapidDropSettings.crypto.windowMinutes,rapidDropSettings.crypto.priorMaxPct,rapidDropSettings.crypto.priorMinutes),
    bstocks:new RapidDropMonitor(rapidDropSettings.bstocks.thresholdPct,rapidDropSettings.bstocks.windowMinutes,rapidDropSettings.bstocks.priorMaxPct,rapidDropSettings.bstocks.priorMinutes),
  });
  const [rapidDrops,setRapidDrops]=useState<Array<RapidDropEvent&{group:RapidDropGroup}>>([]);
  const [rapidRiseSettings,setRapidRiseSettings]=useState<Record<RapidDropGroup,RapidRiseConfig>>(()=>readPreference('binance_scanner_rapid_rises_v1',parseRapidRiseSettings,defaultRapidRises));
  usePersistedPreference('binance_scanner_rapid_rises_v1', rapidRiseSettings);
  const rapidRiseSettingsRef=useRef(rapidRiseSettings);
  const rapidRiseMonitors=useRef({
    crypto:new RapidRiseMonitor(rapidRiseSettings.crypto.thresholdPct,rapidRiseSettings.crypto.windowMinutes,rapidRiseSettings.crypto.priorMaxPct,rapidRiseSettings.crypto.priorMinutes),
    bstocks:new RapidRiseMonitor(rapidRiseSettings.bstocks.thresholdPct,rapidRiseSettings.bstocks.windowMinutes,rapidRiseSettings.bstocks.priorMaxPct,rapidRiseSettings.bstocks.priorMinutes),
  });
  const [rapidRises,setRapidRises]=useState<Array<RapidRiseEvent&{group:RapidDropGroup}>>([]);
  const changeRapidRiseSetting=(group:RapidDropGroup,field:Exclude<keyof RapidRiseConfig,'enabled'>,value:number)=>{
    const previous=rapidRiseSettingsRef.current;
    if(previous[group][field]===value)return;
    const next={...previous,[group]:{...previous[group],[field]:value}};
    rapidRiseSettingsRef.current=next;
    if(field!=='retentionMinutes')rapidRiseMonitors.current[group]=new RapidRiseMonitor(next[group].thresholdPct,next[group].windowMinutes,next[group].priorMaxPct,next[group].priorMinutes);
    setRapidRiseSettings(next);
  };
  const toggleRapidRise=(group:RapidDropGroup,enabled:boolean)=>{
    const previous=rapidRiseSettingsRef.current;
    if(previous[group].enabled===enabled)return;
    const next={...previous,[group]:{...previous[group],enabled}};
    rapidRiseSettingsRef.current=next;
    rapidRiseMonitors.current[group]=new RapidRiseMonitor(next[group].thresholdPct,next[group].windowMinutes,next[group].priorMaxPct,next[group].priorMinutes);
    if(!enabled)setRapidRises(old=>old.filter(event=>event.group!==group));
    setRapidRiseSettings(next);
  };
  const [rapidNow,setRapidNow]=useState(Date.now());
  const changeRapidDropSetting=(group:RapidDropGroup,field:Exclude<keyof RapidDropConfig,'enabled'>,value:number)=>{
    const previous=rapidDropSettingsRef.current;
    if(previous[group][field]===value)return;
    const next={...previous,[group]:{...previous[group],[field]:value}};
    rapidDropSettingsRef.current=next;
    if(field!=='retentionMinutes'){
      rapidDropMonitors.current[group].configure(next[group].thresholdPct,next[group].windowMinutes,next[group].priorMaxPct,next[group].priorMinutes);
      setRapidDrops(old=>old.filter(event=>event.group!==group));
    }
    setRapidDropSettings(next);
  };
  const toggleRapidDrop=(group:RapidDropGroup,enabled:boolean)=>{
    const previous=rapidDropSettingsRef.current;
    if(previous[group].enabled===enabled)return;
    const next={...previous,[group]:{...previous[group],enabled}};
    rapidDropSettingsRef.current=next;
    rapidDropMonitors.current[group]=new RapidDropMonitor(next[group].thresholdPct,next[group].windowMinutes,next[group].priorMaxPct,next[group].priorMinutes);
    if(!enabled)setRapidDrops(old=>old.filter(event=>event.group!==group));
    setRapidDropSettings(next);
  };
  useEffect(()=>{const timer=setInterval(()=>{
    const now=Date.now();setRapidNow(now);
    setRapidDrops(old=>{const next=old.filter(event=>now-event.at<rapidDropSettingsRef.current[event.group].retentionMinutes*60000);return next.length===old.length?old:next;});
    setRapidRises(old=>{const next=old.filter(event=>now-event.at<rapidRiseSettingsRef.current[event.group].retentionMinutes*60000);return next.length===old.length?old:next;});
  },5000);return()=>clearInterval(timer);},[]);
  const onRapidDrop=(event:RapidDropEvent,group:RapidDropGroup)=>{
    if(!rapidDropSettingsRef.current[group].enabled)return;
    const receivedAt=Date.now();
    setRapidNow(previous=>Math.max(previous,receivedAt,event.at));
    const text=`${event.symbol} · caída rápida ${Math.abs(event.dropPct).toFixed(2)}% en ${event.seconds<60?`${event.seconds} s`:`${Math.round(event.seconds/60)} min`}${event.priorRisePct===undefined?'':` · subida previa ${event.priorMinutes} min ${event.priorRisePct.toFixed(2)}%`}`;
    setRapidDrops(old=>[{...event,group},...old.filter(item=>item.symbol!==event.symbol||item.group!==group)].filter(item=>Date.now()-item.at<rapidDropSettingsRef.current[item.group].retentionMinutes*60000));
    setRowAlerts(old=>({...old,[event.symbol]:{at:Date.now(),reason:text,kind:'risk'}}));
    deliverAlert({family:'rapid-drop',kind:'drop',symbol:event.symbol},{title:text,body:'Caída observada en Binance Spot. La causa y un posible rebote no están confirmados.',tag:`rapid-drop-${event.symbol}`,history:{source:'rapid-drop',sourceLabel:`Caídas rápidas · ${group==='bstocks'?'bStocks':'Cripto'}`,kind:'rapid-drop',symbol:event.symbol,observedAt:event.at,quoteAt:event.at,episode:`rapid-drop:${group}`,reasons:[{code:'rapid-drop',label:`Caída rápida ${Math.abs(event.dropPct).toFixed(2)}% en ${event.seconds<60?`${event.seconds} s`:`${Math.round(event.seconds/60)} min`}`}],priceAtTrigger:event.price,currentPrice:event.price,dropPercent:event.dropPct,highPrice24h:event.peakPrice}});
  };
  const rapidDropHandler=useRef(onRapidDrop);rapidDropHandler.current=onRapidDrop;
  const onRapidRise=(event:RapidRiseEvent,group:RapidDropGroup)=>{
    if(!rapidRiseSettingsRef.current[group].enabled)return;
    const receivedAt=Date.now();
    setRapidNow(previous=>Math.max(previous,receivedAt,event.at));
    const text=`${event.symbol} · subida rápida ${event.risePct.toFixed(2)}% en ${event.seconds<60?`${event.seconds} s`:`${Math.round(event.seconds/60)} min`}${event.priorRisePct===undefined?'':` · subida previa ${event.priorMinutes} min ${event.priorRisePct.toFixed(2)}%`}`;
    setRapidRises(old=>[{...event,group},...old.filter(item=>item.symbol!==event.symbol||item.group!==group)].filter(item=>Date.now()-item.at<rapidRiseSettingsRef.current[item.group].retentionMinutes*60000));
    setRowAlerts(old=>({...old,[event.symbol]:{at:Date.now(),reason:text,kind:'movement'}}));
    deliverAlert({family:'rapid-rise',kind:'rise',symbol:event.symbol},{title:text,body:'Subida observada en Binance Spot tras un período de rango limitado. No confirma continuidad.',tag:`rapid-rise-${event.symbol}`,history:{source:'rapid-rise',sourceLabel:`Subidas rápidas · ${group==='bstocks'?'bStocks':'Cripto'}`,kind:'rapid-rise',symbol:event.symbol,observedAt:event.at,quoteAt:event.at,episode:`rapid-rise:${group}`,reasons:[{code:'rapid-rise',label:`Subida rápida ${event.risePct.toFixed(2)}% en ${event.seconds<60?`${event.seconds} s`:`${Math.round(event.seconds/60)} min`}`}],priceAtTrigger:event.price,currentPrice:event.price,dropPercent:event.risePct}});
  };
  const rapidRiseHandler=useRef(onRapidRise);rapidRiseHandler.current=onRapidRise;
  useEffect(()=>{
    if(marketsActive||reportsActive)return;
    const now=Date.now();
    for(const coin of market.coins){
      const group:RapidDropGroup=bstockSymbols.has(coin.symbol)?'bstocks':'crypto';
      if(cryptoOnlyScreen&&group==='bstocks')continue;
      const quote={symbol:coin.symbol,price:coin.lastPrice,at:coin.priceUpdatedAt??0};
      if(rapidDropSettingsRef.current[group].enabled){const event=rapidDropMonitors.current[group].update(quote,now,coin.rapidDropHistory);if(event)rapidDropHandler.current(event,group);}
      if(rapidRiseSettingsRef.current[group].enabled){const event=rapidRiseMonitors.current[group].update(quote,now);if(event)rapidRiseHandler.current(event,group);}
    }
  },[market.coins,marketsActive,reportsActive,bstockSymbols,rapidDropSettings,cryptoOnlyScreen]);
  useEffect(()=>{
    if(!marketsActive&&!reportsActive)return;
    const controller=new AbortController();let allowed=new Set<string>(bstockSymbols);
    const observe=(symbol:string,price:number,at:number)=>{const group:RapidDropGroup=bstockSymbols.has(symbol)?'bstocks':'crypto',quote={symbol,price,at},now=Date.now();
      if(cryptoOnlyScreen&&group==='bstocks')return;
      if(rapidDropSettingsRef.current[group].enabled){const event=rapidDropMonitors.current[group].update(quote,now);if(event)rapidDropHandler.current(event,group);}
      if(rapidRiseSettingsRef.current[group].enabled){const event=rapidRiseMonitors.current[group].update(quote,now);if(event)rapidRiseHandler.current(event,group);}
    };
    void marketClient.symbols(controller.signal).then(symbols=>{if(!controller.signal.aborted)allowed=symbols;}).catch(()=>{});
    const unsubscribe=marketFeed.subscribe(items=>{for(const item of items)if(allowed.has(item.symbol))observe(item.symbol,+item.lastPrice,+item.closeTime);});
    return()=>{controller.abort();unsubscribe();};
  },[marketsActive,reportsActive,bstockSymbols,cryptoOnlyScreen]);
  const riskEnabled=!reportsActive&&!marketsActive&&(bstocksActive||watchActive||alarms[activeModule]);
  const riskAlarm=useCallback((text:string)=>{
    if(!riskEnabled)return;
    const now=Date.now();setTargetNotice({text,at:now});
    const riskSource:AlertSource=bstocksActive?'bstocks':watchActive?'watch':'scanner';
    const riskLabel=bstocksActive?'bStocks':watchActive?'Mi seguimiento':scannerModuleLabels[activeModule];
    const parts=text.split('|').map(part=>part.trim()).filter(Boolean);
    setRowAlerts(previous=>{const next={...previous};for(const symbol in next)if(now-next[symbol].at>=20000)delete next[symbol];for(const part of parts){const match=part.match(/^([A-Z0-9]+USDT):\s*(.+)$/);if(match)next[match[1]]={at:now,reason:match[2],kind:'risk'};}return next;});
    const history=parts.flatMap<AlertHistoryInput>(part=>{const match=part.match(/^([A-Z0-9]+USDT):\s*(.+)$/);if(!match)return [];const [,symbol,reason]=match,coin=market.coins.find(c=>c.symbol===symbol);return [{source:riskSource,sourceLabel:riskLabel,module:riskSource==='scanner'?activeModule:riskSource,kind:'risk',symbol,baseAsset:coin?.baseAsset,quoteAsset:coin?.quoteAsset,observedAt:now,quoteAt:coin?.priceUpdatedAt,episode:`risk:${riskSource}`,reasons:[{code:'risk',label:reason}],priceAtTrigger:coin?.lastPrice,currentPrice:coin?.lastPrice,dropPercent:coin?.priceChangePercent,highPrice24h:coin?.highPrice24h,lowPrice24h:coin?.lowPrice24h,volumeUSDT:coin?.quoteVolume24h,reboundPercent:coin?.reboundFromLowPercent}];});
    deliverAlert({family:'risk',symbol:text.split(':')[0]?.trim()},{title:text,body:'Aviso de riesgo del módulo activo.',tag:`risk-${now}`,history});
  },[riskEnabled,deliverAlert,bstocksActive,watchActive,activeModule,market.coins]);
  useEffect(()=>{tradeJournal.quotes(market.coins.map(c=>({symbol:c.symbol,price:c.lastPrice,at:c.priceUpdatedAt??0})),Date.now());},[market.coins,market.now]);
  useEffect(()=>{const save=()=>tradeJournal.save();window.addEventListener('pagehide',save);return()=>{save();window.removeEventListener('pagehide',save);};},[]);
  useEffect(()=>{
    if(bstocksActive||watchActive||reportsActive||marketsActive)return;
    const now=Date.now();
    const watched=new Set(watchRows.map(c=>c.symbol));
    const alerts=tradeJournal.observe(activeModule,market.coins.filter(c=>watched.has(c.symbol)||tradeJournal.episodes.has(`${activeModule}:${c.symbol}`)).map(c=>{
      const plan=entryPlan(c,activeModule,bottom.timeframes,now);
      const fresh=now-(c.analysisUpdatedAt??0)<=FRESHNESS_MS.scannerAnalysis&&!c.analysisError&&isQuoteFresh(c.priceUpdatedAt,now,FRESHNESS_MS.quoteAcrossModules);
      const recovery=c.recovery?.fresh&&(c.recovery.score>=70)?c.recovery:undefined;
      const kind=!watched.has(c.symbol)?undefined:plan.confirmed?'Confirmada':recovery?'Recuperación sostenida':c.unusual?.events.length?'Inusual':undefined;
      const score=plan.confirmed?c.technical?.score:recovery?recovery.score:unusualScore(c.unusual?.maxRatio);
      return {symbol:c.symbol,price:c.lastPrice,at:c.priceUpdatedAt??0,fresh,kind,score,low:recovery?.low??c.technical?.support,period:recovery?.period,weak:c.pace?.direction==='down'&&now-(c.pace.updatedAt??0)<=FRESHNESS_MS.closedMinutePace,spread:isQuoteFresh(c.bookUpdatedAt,now,FRESHNESS_MS.quoteAcrossModules)?c.bookSpread:undefined,volume:c.quoteVolume24h};
    }),now,{weaknessAlerts:weaknessAlerts[activeModule]});
    if(alerts.length)riskAlarm(alerts.join(' | '));
  },[watchRows,market.coins,market.now,activeModule,bottom.timeframes,bstocksActive,watchActive,reportsActive,marketsActive,riskAlarm,weaknessAlerts]);

  useEffect(() => {
    if (destination.kind !== 'scanner') {
      confirmationTracker.current = new ConfirmationAlerts();
      unusualTracker.current = new UnusualAlerts();
      movementTracker.current = new MovementAlerts();
    }
  }, [destination.kind]);
  useEffect(() => {
    if (bstocksActive || watchActive || reportsActive || marketsActive) return;
    // The display clock ticks once per second; a just-received price may be
    // newer than that clock. Use wall time for freshness and alert duration.
    const observedAt = Date.now();
    const watched = new Set(watchRows.map(c => c.symbol));
    const liveRows = market.coins.filter(c => watched.has(c.symbol));
    // Opportunities can first enter the table already confirmed. Observe the
    // active scan universe so that a real transition before entry is not lost.
    const observations = (activeModule === 'opportunities' ? unusualUniverse : liveRows).map(c => {
      const plan = entryPlan(c, activeModule, bottom.timeframes, observedAt);
      return { symbol: c.symbol, confirmed: plan.confirmed, available: plan.state !== 'unavailable', priceTime: c.priceUpdatedAt ?? 0, candleTime: c.technical?.updatedAt ?? 0 };
    });
    const confirmed = new Set(confirmationTracker.current.update(JSON.stringify([activeModule, [...bottom.timeframes].sort()]), observations, observedAt));
    // El detector de movimiento usa la lectura observada (últimos 60 s), nunca el minuto cerrado ni la memoria visual.
    const moving = new Set(movementTracker.current.update(activeModule, liveRows.map(c => ({ symbol: c.symbol, pace: c.observedPace })), observedAt));
    const unusualMode=unusualModes[activeModule];
    const unusualRows=unusualUniverse.map(c=>({...c,unusual:unusualForMode(c.unusual,unusualMode)}));
    const unusual = new Set(unusualTracker.current.update(`${activeModule}:${unusualMode}`, unusualRows, observedAt));
    if (!confirmed.size && !moving.size && !unusual.size) return;
    // Un evento por moneda; todos los motivos válidos en la misma transición comparten entrada.
    const events = liveRows.filter(c => confirmed.has(c.symbol) || moving.has(c.symbol) || unusual.has(c.symbol)).map(c => {
      const isConfirmed = confirmed.has(c.symbol), isMoving = moving.has(c.symbol), isUnusual = unusual.has(c.symbol);
      const unusualWindows = isUnusual ? unusualForMode(c.unusual, unusualMode)?.events : undefined;
      const kind = isConfirmed ? 'confirmation' : isUnusual ? 'unusual' : 'movement';
      const reasons: AlertReason[] = [];
      if (isConfirmed) reasons.push({ code: 'confirmation', label: 'Entrada confirmada' });
      if (isUnusual) reasons.push({ code: 'unusual', label: 'Movimiento inusual' });
      if (isMoving) reasons.push({ code: 'movement', label: 'Movimiento observado', detail: c.observedPace ? `rango ${c.observedPace.range.toFixed(2)}% en ~60 s` : undefined });
      const enabled = (isConfirmed && confirmationEnabled) || (isMoving && movementEnabled) || isUnusual;
      const history: AlertHistoryInput = {
        id: `${kind}-${activeModule}-${c.symbol}-${observedAt}`, source: 'scanner', sourceLabel: scannerModuleLabels[activeModule], module: activeModule, kind,
        symbol: c.symbol, baseAsset: c.baseAsset, quoteAsset: c.quoteAsset, observedAt, quoteAt: c.priceUpdatedAt, episode: `${activeModule}:${kind}`, reasons,
        priceAtTrigger: c.lastPrice, currentPrice: c.lastPrice, entryReference: isConfirmed ? entryPlan(c, activeModule, bottom.timeframes, observedAt).levels[0]?.price : undefined,
        unusualWindows, movementRange: isMoving ? c.observedPace?.range : undefined, movementNet: isMoving ? c.observedPace?.net : undefined,
        dropPercent: c.priceChangePercent, dropMetric: '24hChange', highPrice24h: c.highPrice24h, lowPrice24h: c.lowPrice24h,
        volumeUSDT: c.quoteVolume24h, reboundPercent: c.reboundFromLowPercent, isNew: true,
      };
      return { kind, symbol: c.symbol, enabled, history, unusualWindows, movementRange: history.movementRange, movementNet: history.movementNet };
    });
    const enabled = events.filter(event => event.enabled);
    if (!enabled.length || !alarms[activeModule]) {
      for (const event of events) {
        const suppressedBy = event.enabled ? ['moduleAlarmOff'] : alarms[activeModule] ? ['kindDisabled'] : ['kindDisabled', 'moduleAlarmOff'];
        deliverAlert(
          { family: event.kind === 'confirmation' ? 'confirmation' : event.kind === 'unusual' ? 'unusual' : 'movement', module: activeModule, symbol: event.symbol },
          { recordOnly: suppressedBy, history: event.history },
        );
      }
      return;
    }
    const hasConfirmation = enabled.some(e => e.kind === 'confirmation' && confirmationEnabled);
    const describe = (e: typeof events[number]) => e.kind === 'confirmation' && confirmationEnabled ? `Entrada confirmada: ${e.symbol}` : e.unusualWindows?.length ? `Movimiento inusual: ${e.symbol} · ${e.unusualWindows.map(w => `${w.period} ${w.change >= 0 ? '+' : ''}${w.change.toFixed(2)}%${w.context ? ' · ' + w.context.label : ''}`).join(' · ')}` : `Movimiento observado · últimos 60 s: ${e.symbol} · rango ${e.movementRange!.toFixed(2)}% · ${Math.abs(e.movementNet ?? 0) < 0.02 ? 'oscilando' : e.movementNet! > 0 ? 'subiendo' : 'bajando'}`;
    setRowAlerts(previous=>{const next={...previous};for(const symbol in next)if(observedAt-next[symbol].at>=20000)delete next[symbol];for(const event of enabled)next[event.symbol]={at:observedAt,reason:describe(event),kind:event.kind==='confirmation'?'confirmation':event.unusualWindows?.length?'unusual':'movement'};return next;});
    setNotice({ message: enabled.map(describe).join(' | '), at: observedAt, movement: !hasConfirmation });
    const tone = hasConfirmation ? 'confirmation' : soundRef.current.tone;
    let deliveredIndex = 0;
    for (const event of events) {
      const family = event.kind === 'confirmation' ? 'confirmation' : event.kind === 'unusual' ? 'unusual' : 'movement';
      if (!event.enabled) {
        deliverAlert({ family, module: activeModule, symbol: event.symbol }, { recordOnly: ['kindDisabled'], history: event.history });
        continue;
      }
      deliverAlert(
        { family, module: activeModule, symbol: event.symbol },
        {
          title: describe(event),
          body: event.kind === 'confirmation' && confirmationEnabled ? 'Condiciones técnicas verificadas. Revisa el precio y la invalidación.' : event.unusualWindows?.length ? 'Movimiento superior a su umbral habitual. Revisa la dirección y los niveles de entrada.' : 'Rango observado de al menos 0,5% en aproximadamente un minuto. Puede ser subida, caída u oscilación; no es confirmación de compra.',
          tag: `signal-${activeModule}-${event.symbol}`, tone,
          ...(deliveredIndex === 0 ? { replaceAudio: true } : {}),
          history: event.history,
        },
      );
      deliveredIndex++;
    }
  }, [watchRows, market.coins, unusualUniverse, activeModule, bottom.timeframes, market.now, confirmationEnabled, movementEnabled, unusualModes, deliverAlert, alarms[activeModule], bstocksActive, watchActive,reportsActive,marketsActive]);

  const onSort = (field: string, requestedOrder?: 'asc' | 'desc') => {
    const order = requestedOrder ?? (sort.sortBy === field && sort.sortOrder === 'desc' ? 'asc' : 'desc');
    setOrderRevision(v => v + 1);
    if(activeModule==='pace')setPaceModule(p=>({...p,sortBy:field,sortOrder:order}));
    else if (activeModule === 'opportunities') setOpportunity(o => ({ ...o, sortBy: field, sortOrder: order }));
    else if (activeModule === 'dips') setFilter(f => ({ ...f, sortBy: field as FilterConfig['sortBy'], sortOrder: order }));
    else if (activeModule === 'pumps') setPump(p => ({ ...p, sortBy: field, sortOrder: order }));
    else setBottom(b => ({ ...b, sortBy: field, sortOrder: order }));
  };
  const toggleMetric = (m: DropMetric) => setPump(p => ({ ...p, metrics: p.metrics.includes(m) ? p.metrics.length > 1 ? p.metrics.filter(x => x !== m) : p.metrics : [...p.metrics, m] }));
  const selectedCoin = [...displayed,...unusualDisplayed].find(c => c.symbol === selected) ?? market.coins.find(c => c.symbol === selected) ?? null;
  const simulatorLiveCoin = simulatorSnapshot ? market.coins.find(c => c.symbol === simulatorSnapshot.symbol) : null;
  const simulatorLiveQuote = simulatorLiveCoin && Number.isFinite(simulatorLiveCoin.lastPrice) && simulatorLiveCoin.lastPrice > 0 && isQuoteFresh(simulatorLiveCoin.priceUpdatedAt, market.now, FRESHNESS_MS.quoteAcrossModules)
    ? { price: simulatorLiveCoin.lastPrice, at: simulatorLiveCoin.priceUpdatedAt ?? market.now } : null;
  const selectedWhy = useMemo<SelectionExplanationData | null>(() => {
    if (!selectedCoin) return null;
    const known = selection.reasons[selectedCoin.symbol] !== undefined;
    const evaluation = known ? { reasons: selection.reasons[selectedCoin.symbol] ?? [], excludedBy: selection.excludedBy[selectedCoin.symbol] ?? [], missingData: selection.missingData[selectedCoin.symbol] ?? [] } : evaluateModuleCoin(selectedCoin, selectorConfig);
    const matched = matches.some(coin => coin.symbol === selectedCoin.symbol);
    const pinned = activePins.includes(selectedCoin.symbol);
    const extra = [
      ...(unusualVisible.some(coin => coin.symbol === selectedCoin.symbol) ? ['Visible en Inusuales fuera del filtro.'] : []),
      ...(selectedCoin.isRetainedInTable ? ['Permanece en la tabla por retención temporal.'] : []),
    ];
    return { title: 'Por qué aparece', symbol: selectedCoin.symbol, reasons: [...evaluation.reasons, ...extra], excludedBy: matched ? [] : evaluation.excludedBy, missingData: matched ? [] : evaluation.missingData, pinned };
  }, [selectedCoin, selection, selectorConfig, matches, activePins, unusualVisible]);
  const specialAlarm = (text: string, hits: {symbol:string;reading:import('./utils/unusual').UnusualReading}[], scope:'watch'|'bstocks') => {
    const now=Date.now();setTargetNotice({text,at:now});
    const history:AlertHistoryInput[]=hits.flatMap(hit=>{const c=market.coins.find(c=>c.symbol===hit.symbol);return c?[{id:`unusual-${scope}-${c.symbol}-${now}`,source:scope==='watch'?'watch':'bstocks',sourceLabel:scope==='watch'?'Mi seguimiento':'bStocks',kind:'unusual',module:scope,symbol:c.symbol,baseAsset:c.baseAsset,quoteAsset:c.quoteAsset,observedAt:now,quoteAt:c.priceUpdatedAt,episode:`unusual:${scope}`,reasons:[{code:'unusual',label:'Movimiento inusual'}],priceAtTrigger:c.lastPrice,currentPrice:c.lastPrice,unusualWindows:hit.reading.events,dropPercent:c.priceChangePercent,highPrice24h:c.highPrice24h,lowPrice24h:c.lowPrice24h,volumeUSDT:c.quoteVolume24h,reboundPercent:c.reboundFromLowPercent,isNew:true}]:[];});
    deliverAlert({family:'unusual-watch',module:scope},{title:text,body:'Movimiento fuera del umbral seleccionado. Revisa el período y el rebote por separado.',tag:`unusual-${scope}`,history});
  };
  const button = 'rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs hover:border-amber-300/60';
  const monitorEvents: MonitorEventSummary[] = [];
  const pushRapid = (items: MonitorEventSummary[]) => { for (const item of items) monitorEvents.push(item); };
  if (rapidDropSettings.crypto.enabled) pushRapid(latestRapidEvents<typeof rapidDrops[number]>(rapidDrops.filter(event => event.group === 'crypto'), rapidNow, rapidDropSettings.crypto.retentionMinutes).map(event => ({ panelId: 'rapid-drop-crypto', at: event.at, symbol: event.symbol, reason: `Cayó ${Math.abs(event.dropPct).toFixed(2)}% en ${event.seconds < 60 ? `${event.seconds} s` : `${Math.round(event.seconds / 60)} min`}` })));
  if (!cryptoOnlyScreen && rapidDropSettings.bstocks.enabled) pushRapid(latestRapidEvents<typeof rapidDrops[number]>(rapidDrops.filter(event => event.group === 'bstocks'), rapidNow, rapidDropSettings.bstocks.retentionMinutes).map(event => ({ panelId: 'rapid-drop-bstocks', at: event.at, symbol: event.symbol, reason: `Cayó ${Math.abs(event.dropPct).toFixed(2)}% en ${event.seconds < 60 ? `${event.seconds} s` : `${Math.round(event.seconds / 60)} min`}` })));
  if (rapidRiseSettings.crypto.enabled) pushRapid(latestRapidEvents<typeof rapidRises[number]>(rapidRises.filter(event => event.group === 'crypto'), rapidNow, rapidRiseSettings.crypto.retentionMinutes).map(event => ({ panelId: 'rapid-rise-crypto', at: event.at, symbol: event.symbol, reason: `Subió ${event.risePct.toFixed(2)}% en ${event.seconds < 60 ? `${event.seconds} s` : `${Math.round(event.seconds / 60)} min`}` })));
  if (!cryptoOnlyScreen && rapidRiseSettings.bstocks.enabled) pushRapid(latestRapidEvents<typeof rapidRises[number]>(rapidRises.filter(event => event.group === 'bstocks'), rapidNow, rapidRiseSettings.bstocks.retentionMinutes).map(event => ({ panelId: 'rapid-rise-bstocks', at: event.at, symbol: event.symbol, reason: `Subió ${event.risePct.toFixed(2)}% en ${event.seconds < 60 ? `${event.seconds} s` : `${Math.round(event.seconds / 60)} min`}` })));
  if (marketsActive) for (const event of lowBreakEvents) monitorEvents.push({ panelId: 'low-break-bstocks', at: event.at, symbol: event.symbol, reason: `${event.days}d · ${event.kind === 'cerca' ? 'cerca del mínimo' : event.kind === 'tocó' ? 'tocó el mínimo' : 'rompió el mínimo'} · ${event.distance.toFixed(2)}%` });
  const monitorCount = (rapidDropSettings.crypto.enabled ? 1 : 0) + (rapidRiseSettings.crypto.enabled ? 1 : 0) + (!cryptoOnlyScreen && rapidDropSettings.bstocks.enabled ? 1 : 0) + (!cryptoOnlyScreen && rapidRiseSettings.bstocks.enabled ? 1 : 0) + (marketsActive && lowBreakEnabled ? 1 : 0);
  const jumpToMonitor = (panelId: string) => { setMonitorsOpen(true); setTimeout(() => { const target = document.getElementById(panelId); if (!target) return; target.scrollIntoView({ block: 'center' }); target.focus({ preventScroll: true }); }, 80); };
  const rateLimit = market.rateLimit;
  const pauseLabel = `Binance solicita una pausa · reintento en ${formatCountdown(rateLimit.remainingMs ?? 0)}`;
  const clearViewFilters = useCallback(() => {
    setPaceFilter('all'); setDirectionFilter('all'); setStateFilter('all'); setDropFilter('all'); setMomentumFilter('all');
    setOnlyConfirmed(false); setOnlyUnusual(false); setOnlyPinned(false); setOnlyEarly(false); setOnlyRedContext(false);
  }, []);
  const initialLoading = market.loading && !hasLoadedScanner;
  const showPartial = !initialLoading && market.progress.failed > 0;
  const showStale = !rateLimit.blocked && !!market.error;
  const showLiveStatus = !initialLoading && !showPartial && !showStale && !rateLimit.blocked;
  const liveStatus = market.loading ? 'Actualizando datos del escáner.' : `${uniqueMatchCount} coincidencias.`;
  const staleTitle = market.lastUpdate ? `Última lectura válida hace ${Math.max(1, Math.round((market.now - market.lastUpdate) / 60000))} min` : 'Última lectura válida no disponible';

  return <div className="min-h-screen bg-slate-950 text-slate-100 font-sans">
    <a href="#resultados" className="skip-link">Saltar a resultados</a>
    {storageDisabled && <p role="status" data-testid="storage-session-notice" className="mx-3 mt-2 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">{STORAGE_SESSION_MESSAGE}</p>}
    <AppHeader feedLabel={market.feedStatus?.label ?? 'Actualización REST cada 10 s'} live={market.feedStatus?.kind === 'live'} marketsActive={marketsActive} pairs={market.coins.length} lastValidAt={market.feedStatus?.lastValidMessageAt ?? market.feedStatus?.lastRestAt ?? market.feedStatus?.connectedAt} now={market.now} pauseLabel={rateLimit.blocked ? pauseLabel : undefined} rateLimited={rateLimit.blocked} sound={sound} historyCount={history.length} onToggleMute={() => setSound(s => { const muteAll = !s.muteAll; if (muteAll) { stopAlertSounds(); try { if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(0); } catch { /* vibración opcional */ } } return { ...s, muteAll }; })} onOpenSettings={() => setSettingsOpen(true)} historyUnread={historyUnread} onOpenHistory={() => { setHistoryUnread(0); setHistoryOpen(true); }} onOpenPlanner={() => { setSimulatorSnapshot(null); setPlannerOpen(true); }} onPlayTest={() => playAlertSound(sound.tone, sound.volume)} />
    <main className="min-w-0 px-3 sm:px-6 lg:px-8 py-5 space-y-4">
      <MarketOverview />
      <ModuleSelector destination={destination} lastScannerModule={lastScannerModule} onNavigate={navigate} count={matches.length} alarms={alarms} onToggleAlarm={toggleAlarm} />
      <MonitorSummary activeCount={monitorCount} events={monitorEvents} open={monitorsOpen} onToggle={() => setMonitorsOpen(value => !value)} onJump={jumpToMonitor} />
      <div id="monitor-panels" hidden={!monitorsOpen} className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/50 p-3">
        <p className="text-xs text-slate-400">La vigilancia sigue activa aunque este panel esté plegado.</p>
        <div className="space-y-2" role="group" aria-label="Monitores de caídas">
          <h3 className="text-sm font-semibold text-rose-200">Caídas</h3>
          <RapidDropPanel kind="crypto" config={rapidDropSettings.crypto} onChange={(field,value)=>changeRapidDropSetting('crypto',field,value)} onToggle={enabled=>toggleRapidDrop('crypto',enabled)} events={rapidDrops.filter(event=>event.group==='crypto')} now={rapidNow}/>
          {!cryptoOnlyScreen&&<RapidDropPanel kind="bstocks" config={rapidDropSettings.bstocks} onChange={(field,value)=>changeRapidDropSetting('bstocks',field,value)} onToggle={enabled=>toggleRapidDrop('bstocks',enabled)} events={rapidDrops.filter(event=>event.group==='bstocks')} now={rapidNow}/>}
        </div>
        <div className="space-y-2" role="group" aria-label="Monitores de subidas">
          <h3 className="text-sm font-semibold text-emerald-200">Subidas</h3>
          <RapidRisePanel kind="crypto" config={rapidRiseSettings.crypto} onChange={(field,value)=>changeRapidRiseSetting('crypto',field,value)} onToggle={enabled=>toggleRapidRise('crypto',enabled)} events={rapidRises.filter(event=>event.group==='crypto')} now={rapidNow}/>
          {!cryptoOnlyScreen&&<RapidRisePanel kind="bstocks" config={rapidRiseSettings.bstocks} onChange={(field,value)=>changeRapidRiseSetting('bstocks',field,value)} onToggle={enabled=>toggleRapidRise('bstocks',enabled)} events={rapidRises.filter(event=>event.group==='bstocks')} now={rapidNow}/>}
        </div>
        <div className="space-y-2" hidden={cryptoOnlyScreen || !marketsActive} role="group" aria-label="Monitores de mínimos bStocks">
          <h3 className="text-xs font-semibold text-orange-200">Mínimos · bStocks</h3>
          <LowBreakPanel active={marketsActive} symbols={bstockSymbols} onVisibleEvents={setLowBreakEvents} onEnabledChange={setLowBreakEnabled} onAlert={event=>{
            const text=`${event.symbol} · ${event.days}d · ${event.kind==='cerca'?'cerca del mínimo':`${event.kind} el mínimo`} · distancia ${event.distance.toFixed(2)}%`;
            setRowAlerts(old=>({...old,[event.symbol]:{at:event.at,reason:text,kind:'risk'}}));
            deliverAlert({family:'low-break',symbol:event.symbol},{title:text,body:`Precio ${event.price} · mínimo ${event.low} · caída desde cierre de última hora ${event.fallPct.toFixed(2)}%`,tag:`low-break-${event.symbol}-${event.days}`,history:{source:'low-break',sourceLabel:'Mínimos · bStocks',module:'markets',kind:'low-break',symbol:event.symbol,observedAt:event.at,quoteAt:event.at,episode:`low-break:${event.days}:${event.kind}`,reasons:[{code:'low-break',label:`Mínimo ${event.days}d · ${event.kind==='cerca'?'cerca del mínimo':`${event.kind} el mínimo`}`,detail:`distancia ${event.distance.toFixed(2)}%`}],priceAtTrigger:event.price,currentPrice:event.price,dropPercent:event.fallPct,lowPrice24h:event.low}});
          }}/>
        </div>
      </div>
      {!reportsActive&&!marketsActive&&<SignalResults />}
      {targetNotice && <div role="status" className="rounded-xl border border-amber-400/50 bg-amber-400/10 p-3 text-sm text-amber-200">{targetNotice.text} · {new Date(targetNotice.at).toLocaleTimeString('es-CL')}<button className="ml-3 underline" onClick={() => setTargetNotice(null)}>Cerrar aviso</button></div>}
      <div id="module-panel-reports" role="tabpanel" aria-labelledby="module-tab-reports" hidden={!reportsPageActive}><HistoricalReportsModule active={reportsPageActive}/></div>
      <div id="module-panel-largeCandles" role="tabpanel" aria-labelledby="module-tab-largeCandles" hidden={!largeCandlesActive}><LargeCandlesModule active={largeCandlesActive}/></div>
      <div id="module-panel-markets" role="tabpanel" aria-labelledby="module-tab-markets" hidden={!marketsActive}><OpenMarketsDashboard active={marketsActive} pins={pins} togglePin={togglePin} onDeliverAlert={deliverOpenMarketsAlert}/></div>
      <div id="module-panel-bstocks" role="tabpanel" aria-labelledby="module-tab-bstocks" hidden={!bstocksActive}><BStocksModule rangeSelection={rangeSelection} onRangeChange={setRangeSelection} onRisk={riskAlarm} onAlarm={specialAlarm} active={bstocksActive} coins={market.coins} now={market.now} pins={pins} togglePin={togglePin} /></div>
      <div id="module-panel-watch" role="tabpanel" aria-labelledby="module-tab-watch" hidden={!watchActive}>
        <BStocksModule watchKind="stocks" title="Mi seguimiento · bStocks" rangeSelection={rangeSelection} onRangeChange={setRangeSelection} onRisk={riskAlarm} onAlarm={specialAlarm} watchSymbols={watchedBStocks} onWatchChange={next=>setWatchSymbols(mergeWatchList(watchedCrypto,next))} active={watchActive} coins={market.coins} now={market.now} pins={pins} togglePin={togglePin} />
        <BStocksModule watchKind="crypto" title="Mi seguimiento · criptomonedas" rangeSelection={rangeSelection} onRangeChange={setRangeSelection} onRisk={riskAlarm} onAlarm={specialAlarm} watchSymbols={watchedCrypto} onWatchChange={next=>setWatchSymbols(mergeWatchList(watchedBStocks,next))} active={watchActive} coins={market.coins} now={market.now} pins={pins} togglePin={togglePin} />
      </div>
      {scannerActive && <div id={`module-panel-${activeModule}`} role="tabpanel" aria-labelledby={`module-tab-${activeModule}`}>
      {rateLimit.blocked && <AsyncState variant="limited" title={pauseLabel} detail="La pausa rige solo esta pestaña; el worker de reportes mantiene su propio presupuesto independiente." actionLabel="Reintentar" onAction={() => {}} actionDisabled />}
      {showStale && <AsyncState variant="stale" title={staleTitle} detail={`${market.error}. Los datos vencidos no generan alertas.`} actionLabel="Reintentar" onAction={market.refresh} actionDisabled={market.loading} />}
      <ScannerToolbar
        module={activeModule}
        filter={filter} setFilter={setFilter}
        pump={pump} setPump={setPump}
        bottom={bottom} setBottom={setBottom}
        opportunity={opportunity} setOpportunity={setOpportunity}
        paceModule={paceModule} setPaceModule={setPaceModule}
        view={view} setView={setView}
        onRefresh={market.refresh} isRefreshing={market.loading} refreshDisabled={rateLimit.blocked}
        columns={columns} setColumns={setColumns}
        rangePeriod={rangePeriod} setRangePeriod={setRangePeriod}
        lowColumns={lowColumns} setLowColumns={setLowColumns}
        paceFilter={paceFilter} setPaceFilter={setPaceFilter}
        directionFilter={directionFilter} setDirectionFilter={setDirectionFilter}
        stateFilter={stateFilter} setStateFilter={setStateFilter}
        dropFilter={dropFilter} setDropFilter={setDropFilter}
        momentumFilter={momentumFilter} setMomentumFilter={setMomentumFilter}
        onlyEarly={onlyEarly} setOnlyEarly={setOnlyEarly}
        onlyRedContext={onlyRedContext} setOnlyRedContext={setOnlyRedContext}
        onlyConfirmed={onlyConfirmed} setOnlyConfirmed={setOnlyConfirmed}
        onlyUnusual={onlyUnusual} setOnlyUnusual={setOnlyUnusual}
        onlyPinned={onlyPinned} setOnlyPinned={setOnlyPinned}
        confirmedCount={confirmedCount} unusualCount={unusualCount} pinCount={activePins.length}
        showMetrics={showMetrics} setShowMetrics={setShowMetrics}
        confirmationEnabled={confirmationEnabled} setConfirmationEnabled={setConfirmationEnabled}
        weaknessAlerts={weaknessAlerts} setWeaknessAlerts={setWeaknessAlerts}
        movementEnabled={movementEnabled} setMovementEnabled={setMovementEnabled}
        unusualModes={unusualModes} setUnusualModes={setUnusualModes}
        alarms={alarms} onToggleAlarm={toggleAlarm}
        sort={sort} onSort={onSort} onReorderNow={() => setOrderRevision(value => value + 1)}
        freezeRows={freezeRows} setFreezeRows={setFreezeRows} rowsHeld={rowsHeld}
        matchCount={uniqueMatchCount} retainedCount={retainedCount} starsOutside={starsOutside} progress={market.progress}
        customRange={<CustomRangeControl value={rangeSelection} onChange={setRangeSelection} status={customRange.status} failed={customRange.counts.failed} onRetry={customRange.retryFailed} />}
        onClearViewFilters={clearViewFilters}
      />
      {showPartial && <AsyncState variant="partial" compact progress={{ done: market.progress.done, total: market.progress.total }} errors={market.progress.failed} actionLabel={market.loading ? undefined : 'Reintentar'} onAction={market.loading ? undefined : market.refresh} />}
      {showLiveStatus && <span className="sr-only" role="status" aria-live="polite">{liveStatus}</span>}
      {notice && market.now - notice.at < 20_000 && <div role="status" data-testid="alert-notice" className={`p-3 rounded-xl border text-sm ${notice.movement ? 'border-sky-500/40 bg-sky-500/10 text-sky-200' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'}`}>{notice.message} <span className="text-xs">Detectada a las {new Date(notice.at).toLocaleTimeString('es-CL')}.</span></div>}
      {activeModule === 'pumps' && <RiseBasesPanel coins={market.coins} search={filter.searchQuery} minVolume={riseBaseMinVolume} onMinVolumeChange={setRiseBaseMinVolume} loading={market.loading || market.progress.done < market.progress.total} onSelect={coin => setSelected(coin.symbol)} />}
      <div id="resultados" tabIndex={-1} aria-busy={market.loading || undefined} className="min-w-0 space-y-4" onPointerEnter={e => { if (e.pointerType === 'mouse') setPointerInside(true); }} onPointerLeave={() => setPointerInside(false)} onPointerCancel={e => { setPointerInside(false); if (e.pointerType !== 'mouse') setTouchUntil(0); }} onPointerDown={e => { if (e.pointerType !== 'mouse') setTouchUntil(Date.now() + 2000); }} onPointerUp={e => { if (e.pointerType !== 'mouse') setTouchUntil(Date.now() + 1500); }} onFocusCapture={e => { if (e.target.matches(':focus-visible')) setKeyboardInside(true); }} onBlurCapture={e => { if (!e.currentTarget.contains(e.relatedTarget)) setKeyboardInside(false); }}>
      {initialLoading ? <AsyncState variant="initial" title="Verificando pares Spot." detail={market.progress.total > 0 ? `${market.progress.done} de ${market.progress.total} analizados.` : 'Conectando con Binance Spot...'} progress={market.progress.total > 0 ? { done: market.progress.done, total: market.progress.total } : undefined} /> : <section aria-label="Tabla principal"><ScannerTable rangePeriod={rangePeriod} rowAlerts={rowAlerts} lowColumns={lowColumns} onTogglePin={togglePin} showMetrics={showMetrics} coins={displayed} module={activeModule} metrics={visibleMetrics} primaryMetric={primaryMetric} timeframes={bottom.timeframes} shownBottomTimeframes={columns.bottoms} maxDistance={bottom.distance} now={market.now} onSelect={c => setSelected(c.symbol)} sortBy={sort.sortBy} sortOrder={sort.sortOrder} onSort={onSort} cards={view === 'cards'} onClearViewFilters={clearViewFilters} freezeRows={freezeRows} setFreezeRows={setFreezeRows} emptyExplanation={searchMiss} /></section>}
      {!initialLoading&&unusualVisible.length>0&&<section aria-label="Inusuales fuera del filtro" className="mt-6 space-y-3"><h2 className="text-lg font-semibold text-violet-300">Inusuales fuera del filtro ? {unusualVisible.length}</h2><p className="text-xs text-slate-400">Subidas y ca?das inusuales que no cumplen el filtro principal. Esta tabla tiene su propio orden. Si una moneda cumple el filtro o la marcas con estrella, aparece en la tabla principal. Las filas sin estrella salen tras 2 min sin cumplir el filtro ni ser inusuales; las marcadas siguen vigiladas en este m?dulo.</p><ScannerTable unusualTable onClearViewFilters={clearViewFilters} rangePeriod={rangePeriod} rowAlerts={rowAlerts} lowColumns={lowColumns} onTogglePin={togglePin} showMetrics={showMetrics} coins={unusualVisible} module={activeModule} metrics={visibleMetrics} primaryMetric={primaryMetric} timeframes={bottom.timeframes} shownBottomTimeframes={columns.bottoms} maxDistance={bottom.distance} now={market.now} onSelect={c=>setSelected(c.symbol)} sortBy={unusualSort.sortBy} sortOrder={unusualSort.sortOrder} onSort={onUnusualSort} cards={view === 'cards'} freezeRows={freezeRows} setFreezeRows={setFreezeRows}/></section>}
      </div>
      </div>}
    </main>
    <StickyTableHeaders />
    <CoinDetailModal module={activeModule} timeframes={bottom.timeframes} coin={selectedCoin} explanation={selectedWhy} onSimulate={snapshot => { setSimulatorSnapshot(snapshot); setPlannerOpen(true); }} onClose={() => setSelected(null)} />
    <AlertSettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} soundConfig={sound} setSoundConfig={setSound} notificationConfig={notifications} setNotificationConfig={setNotifications} />
    <AlertHistoryDrawer isOpen={historyOpen} onClose={() => setHistoryOpen(false)} alerts={history} currentCoins={market.coins} onClearHistory={() => { setHistory([]); setHistoryUnread(0); historyRef.current = []; }} onSelectCoin={c => setSelected(c.symbol)} />
    <OrderSimulatorModal isOpen={plannerOpen} onClose={() => setPlannerOpen(false)} snapshot={simulatorSnapshot} currentQuote={simulatorLiveQuote} />
  </div>;
}
