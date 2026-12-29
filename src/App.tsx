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
import { columnSettings, columnPeriods, type ColumnSettings } from './utils/columnSettings';
import { BStocksModule } from './bstocks/BStocksModule';
import { formatPrice } from './utils/binance';
import { dropLabels, type DropKind } from './utils/dropContext';
import { sharedPins } from './utils/pins';
import { matchesMomentum, type MomentumFilter } from './utils/momentum';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AlertTrigger, BottomTimeframe, DropMetric, FilterConfig, NotificationConfig, ProcessedCoin, ScannerModule, SoundConfig, SoundTone } from './types';
import { deliveryFor, type AlertDelivery, type AlertEvent } from './utils/alertPolicy';
import { FRESHNESS_MS, isQuoteFresh } from './utils/freshness';
import { ALARM_PROPERTY, alarmEnabled, migrateSavedAlarm } from './utils/alarmSettings';
import { opportunityDefaults, opportunityReasons, type OpportunityConfig } from './utils/opportunities';
import { entryPlan } from './utils/entry';
import { UnusualAlerts } from './utils/unusualAlerts';
import { unusualForMode, unusualModeLabels, validUnusualMode, type UnusualAlertMode } from './utils/unusualMode';
import { MovementAlerts } from './utils/movementAlerts';
import { ConfirmationAlerts } from './utils/confirmationAlerts';
import { useDisplayMemory, useArrivalNumbers } from './hooks/useDisplayMemory';
import { displayPlanFor, displaySignalFor } from './utils/displayMemory';
import { useTableLayout } from './hooks/useTableLayout';
import { matchesTableFilters, sortTableRows, type PaceFilter, type DirectionFilter, type StateFilter } from './utils/tableOrder';
import { decisionLabels } from './components/DecisionBadge';
import { unusualScore } from './utils/ranking';
import { useRetainedRows } from './hooks/useRetainedRows';
import { useMarketScanner } from './hooks/useMarketScanner';
import { marketClient } from './services/market';
import { chileDate } from './historical/time';
import { formatCountdown } from './services/marketError';
import { matchingLows } from './utils/analysis';
import { intradayMetrics, metricFields, metricLabels, signalForCoin, triggeredMetrics } from './utils/scanner';
import { alertAudioReady, playAlertSound, stopAlertSounds, unlockAlertAudio } from './utils/audio';
import { sendPushNotification } from './utils/notifications';
import { ModuleSelector } from './components/ModuleSelector';
import { ScannerTable } from './components/ScannerTable';
import { StickyTableHeaders } from './components/StickyTableHeaders';
import { FilterControls } from './components/FilterControls';
import { CoinDetailModal } from './components/CoinDetailModal';
import { AlertSettingsModal } from './components/AlertSettingsModal';
import { AlertHistoryDrawer } from './components/AlertHistoryDrawer';
import { OrderSimulatorModal } from './components/OrderSimulatorModal';
import { LargeCandlesModule } from './largeCandles/LargeCandlesModule';
import { HistoricalReportsModule } from './historical/HistoricalReportsModule';
import { OpenMarketsDashboard, type OpenMarketsAlertRequest, type OpenMarketsAlertResult } from './openMarkets/OpenMarketsDashboard';
import { RapidDropMonitor,type RapidDropEvent } from './utils/rapidDrop';
import { RapidDropPanel,type RapidDropConfig } from './components/RapidDropPanel';
import { LowBreakPanel } from './components/LowBreakPanel';
import { RapidRiseMonitor,type RapidRiseEvent } from './utils/rapidRise';
import { RapidRisePanel,type RapidRiseConfig } from './components/RapidRisePanel';
import { RiseBasesPanel, riseBaseVolumes } from './components/RiseBasesPanel';
import { History, RefreshCw, Sliders, Volume2, VolumeX } from 'lucide-react';
import { AppHeader } from './components/AppHeader';
import { MonitorSummary, type MonitorEventSummary } from './components/MonitorSummary';
import { latestRapidEvents } from './utils/rapidEvents';
import type { LowBreakEvent } from './utils/lowBreak';
import { getScreenCapabilities, initialScreen, initialScannerModule, type Destination } from './navigation';
import { Button } from './components/ui/Button';

function read<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? { ...fallback, ...JSON.parse(raw) } : fallback; } catch { return fallback; }
}
const defaults: FilterConfig = { market: 'Global', thresholdPercent: 5, minDropPercent: -5, minPumpPercent: 5, dropMetric: '24hChange', selectedMetrics: ['24hChange'], minVolumeUSDT: 500_000, quoteAsset: 'USDT', searchQuery: '', onlyOversold: false, onlyRebounding: false, sortBy: 'tableEnteredAt', sortOrder: 'asc' };
type BottomConfig = { timeframes: BottomTimeframe[]; distance: number; onlyRecovering: boolean; sortBy: string; sortOrder: 'asc' | 'desc' };
const bottomDefaults: BottomConfig = { timeframes: ['3m', '6m', '12m'], distance: 5, onlyRecovering: false, sortBy: 'tableEnteredAt', sortOrder: 'asc' };

export default function App() {
  const [targetNotice, setTargetNotice] = useState<{ text: string; at: number } | null>(null);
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
  const [watchSymbols,setWatchSymbols]=useState<string[]>(()=>{try{const v=JSON.parse(localStorage.getItem('scanner_watch_symbols')??'null');return Array.isArray(v)?v.filter(s=>typeof s==='string'&&/^[A-Z0-9]+USDT$/.test(s)):['BTCUSDT','ETHUSDT','SOLUSDT'];}catch{return ['BTCUSDT','ETHUSDT','SOLUSDT'];}});
  useEffect(()=>{try{localStorage.setItem('scanner_watch_symbols',JSON.stringify(watchSymbols));}catch{}},[watchSymbols]);
  const cryptoOnlyScreen = largeCandlesActive || (scannerActive && cryptoOnlyModule(activeModule));
  const [filter, setFilter] = useState<FilterConfig>(() => {
    const saved = read('binance_scanner_filters', defaults);
    return { ...saved, sortBy: ['manualTarget','firstDetectedAt','paceNet','momentum'].includes(saved.sortBy) ? 'tableEnteredAt' : saved.sortBy, market: 'Global', quoteAsset: 'USDT', minDropPercent: Number.isFinite(saved.minDropPercent) && saved.minDropPercent < 0 ? saved.minDropPercent : -5, minVolumeUSDT: Number.isFinite(saved.minVolumeUSDT) && saved.minVolumeUSDT >= 0 ? saved.minVolumeUSDT : 500_000, selectedMetrics: Array.isArray(saved.selectedMetrics) && saved.selectedMetrics.some(m => m in metricFields) ? saved.selectedMetrics.filter(m => m in metricFields) : ['24hChange'] };
  });
  const [pump, setPump] = useState(() => read('binance_scanner_pumps_v2', { threshold: 5, metrics: ['15mChange', '1hChange', '24hChange'] as DropMetric[], sortBy: 'tableEnteredAt', sortOrder: 'asc' as 'asc' | 'desc' }));
  const [bottom, setBottom] = useState<BottomConfig>(() => {
    const saved = read('binance_scanner_bottoms_v2', bottomDefaults);
    const timeframes=Array.isArray(saved.timeframes)?saved.timeframes.filter(tf=>bottomTimeframes.includes(tf)):[];
    return { ...saved, distance: Number.isFinite(saved.distance) && saved.distance >= 0 ? saved.distance : 5, timeframes: timeframes.length?timeframes:bottomDefaults.timeframes };
  });
  const [opportunity, setOpportunity] = useState<OpportunityConfig>(() => {
    const saved = read('binance_scanner_opportunities', opportunityDefaults);
    return { ...saved, momentum: false, minScore: Number.isFinite(saved.minScore) ? Math.min(100, Math.max(0, saved.minScore)) : 70, metrics: Array.isArray(saved.metrics) && saved.metrics.some(m => intradayMetrics.includes(m)) ? saved.metrics.filter(m => intradayMetrics.includes(m)) : opportunityDefaults.metrics };
  });
  const [sound, setSound] = useState<SoundConfig>(() => {
    const merged = read('binance_scanner_sound', { enabled: true, dipAlarmEnabled: true, pumpAlarmEnabled: true, bottomAlarmEnabled: true, opportunityAlarmEnabled: true, paceAlarmEnabled: true, volume: 0.5, tone: 'siren' as const, pumpTone: 'chime' as const, bottomTone: 'sonar' as const, repeatIntervalSec: 0, muteAll: false });
    let raw: Partial<SoundConfig> = {};
    try { raw = JSON.parse(localStorage.getItem('binance_scanner_sound') || '{}') ?? {}; } catch { /* preferencias antiguas corruptas usan valores por defecto */ }
    return { ...merged, ...migrateSavedAlarm(raw) };
  });
  const [notifications, setNotifications] = useState<NotificationConfig>(() => read('binance_scanner_notifications', { browserPushEnabled: false, vibrateMobile: false, notifyOnNewDip: true, notifyOnRebound: false, minDropForPush: -10 }));
  const [history, setHistory] = useState<AlertTrigger[]>(() => { try { const saved = JSON.parse(localStorage.getItem('binance_scanner_history') || '[]'); return Array.isArray(saved) ? saved.slice(0, 100) : []; } catch { return []; } });
  const [columns, setColumns] = useState<ColumnSettings>(() => {
    let saved: unknown;
    try { saved = JSON.parse(localStorage.getItem('binance_scanner_columns') ?? 'null'); } catch { /* Keep defaults. */ }
    return columnSettings(saved, { periods: { dips: filter.selectedMetrics, pumps: pump.metrics, bottoms: [], opportunities: opportunity.metrics,pace:['5mChange','15mChange','1hChange'] }, bottoms: bottom.timeframes });
  });
  useEffect(() => { try { localStorage.setItem('binance_scanner_columns', JSON.stringify(columns)); } catch { /* Storage optional. */ } }, [columns]);
  const [dropFilter, setDropFilter] = useState<DropKind | 'all'>('all');
  const [view, setView] = useState<'table' | 'cards'>('table');
  const [selected, setSelected] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false), [historyOpen, setHistoryOpen] = useState(false), [plannerOpen, setPlannerOpen] = useState(false);
  const [search, setSearch] = useState(filter.searchQuery);
  const [pins, setPins] = useState<string[]>(() => {
    try { return sharedPins(JSON.parse(localStorage.getItem('binance_scanner_pins') ?? '[]')); }
    catch { return []; }
  });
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
    const legacy=read('binance_scanner_unusual_alerts',{enabled:true}).enabled;
    const saved=read('binance_scanner_unusual_modes',{} as Partial<Record<ScannerModule,UnusualAlertMode>>);
    return Object.fromEntries((['dips','pumps','bottoms','opportunities','pace'] as ScannerModule[]).map(module=>[module,validUnusualMode(saved[module])?saved[module]:(legacy?'both':'off')])) as Record<ScannerModule,UnusualAlertMode>;
  });
  const [showMetrics, setShowMetrics] = useState(true);
  const [confirmationEnabled, setConfirmationEnabled] = useState(() => read('binance_scanner_confirmation_alerts', { enabled: true }).enabled);
  const [movementEnabled, setMovementEnabled] = useState(() => read('binance_scanner_movement_alerts', { enabled: true }).enabled);
  const [weaknessAlerts, setWeaknessAlerts] = useState<Record<ScannerModule, boolean>>(() => {
    const saved = read('binance_scanner_weakness_alerts', {} as Partial<Record<ScannerModule, boolean>>);
    return Object.fromEntries((['dips', 'pumps', 'bottoms', 'opportunities', 'pace'] as ScannerModule[]).map(module => [module, saved[module] !== false])) as Record<ScannerModule, boolean>;
  });
  const [notice, setNotice] = useState<{ message: string; at: number; movement: boolean } | null>(null);
  const activePins = pins;
  const togglePin = (symbol: string) => setPins(p => p.includes(symbol) ? p.filter(s => s !== symbol) : [...p, symbol]);
  useEffect(() => { setOnlyConfirmed(false); setOnlyPinned(false); setOnlyUnusual(false); setOnlyRedContext(false); setPaceFilter('all'); setDirectionFilter('all'); setStateFilter('all'); setDropFilter('all'); setPointerInside(false); setKeyboardInside(false); setTouchUntil(0); setNotice(null); }, [activeModule]);
  useEffect(() => {
    try { localStorage.setItem('binance_scanner_unusual_modes', JSON.stringify(unusualModes)); localStorage.setItem('binance_scanner_pins', JSON.stringify(pins)); localStorage.setItem('binance_scanner_confirmation_alerts', JSON.stringify({ enabled: confirmationEnabled })); localStorage.setItem('binance_scanner_movement_alerts', JSON.stringify({ enabled: movementEnabled })); localStorage.setItem('binance_scanner_weakness_alerts', JSON.stringify(weaknessAlerts)); } catch { /* Restricted storage must not interrupt the scanner. */ }
  }, [pins, confirmationEnabled, movementEnabled, unusualModes, weaknessAlerts]);
  useEffect(() => { const id = setTimeout(() => setSearch(filter.searchQuery), 350); return () => clearTimeout(id); }, [filter.searchQuery]);
  useEffect(() => {
    try {
      for (const [key, value] of Object.entries({ binance_scanner_opportunities: opportunity, binance_scanner_filters: filter, binance_scanner_pumps_v2: pump, binance_scanner_bottoms_v2: bottom, binance_scanner_sound: sound, binance_scanner_notifications: notifications, binance_scanner_history: history })) localStorage.setItem(key, JSON.stringify(value));
    } catch { /* A restricted iframe or full storage must not stop the scanner. */ }
  }, [filter, pump, bottom, opportunity, sound, notifications, history]);

  const [rangePeriod,setRangePeriod]=useState<RangePeriod>(()=>{try{const saved=JSON.parse(localStorage.getItem('binance_bottom_range_period')??'null');return typeof saved==='string'&&Object.hasOwn(rangeHours,saved)?saved as RangePeriod:'4h';}catch{return '4h';}});
  useEffect(()=>{try{localStorage.setItem('binance_bottom_range_period',JSON.stringify(rangePeriod));}catch{}},[rangePeriod]);
  const [lowColumns, setLowColumns] = useLowColumns('scanner_low_columns');
  const [riseBaseMinVolume, setRiseBaseMinVolume] = useState(() => {
    const { minVolume } = read('binance_scanner_rise_bases_v1', { minVolume: 100_000 });
    return riseBaseVolumes.includes(minVolume) ? minVolume : 100_000;
  });
  useEffect(() => {
    try { localStorage.setItem('binance_scanner_rise_bases_v1', JSON.stringify({ minVolume: riseBaseMinVolume })); } catch {}
  }, [riseBaseMinVolume]);
  const visibleMetrics = columns.periods[activeModule];
  const needsLong = activeModule === 'bottoms' || lowColumns.some(p=>['2d','4d','7d','14d','30d','2m','3m','6m'].includes(p));
  const scanMinVolume = activeModule === 'pumps' ? Math.min(filter.minVolumeUSDT, riseBaseMinVolume) : filter.minVolumeUSDT;
  const market = useMarketScanner(activeModule, scanMinVolume, search, activePins, needsLong, scanEnabled, dataEnabled);
  const bstockSymbols=market.stockSymbols;
  const watchedBStocks=useMemo(()=>watchSymbols.filter(s=>bstockSymbols.has(s)),[watchSymbols,bstockSymbols]);
  const watchedCrypto=useMemo(()=>watchSymbols.filter(s=>!bstockSymbols.has(s)),[watchSymbols,bstockSymbols]);
  useEffect(() => { setSelected(null); setNotice(null); setPointerInside(false); setKeyboardInside(false); setTouchUntil(0); stopAlertSounds(); }, [destination.kind]);
  const visualMarket = useDisplayMemory(market.coins, activeModule, bottom.timeframes, market.now);
  const metrics = activeModule === 'dips' ? filter.selectedMetrics : activeModule === 'pumps' ? pump.metrics : [];
  const selectedSort = activeModule === 'pace'?paceModule:activeModule === 'opportunities' ? opportunity : activeModule === 'dips' ? filter : activeModule === 'pumps' ? pump : bottom;
  const sort = selectedSort.sortBy === 'manualTarget' ? {...selectedSort,sortBy:'tableEnteredAt'} : selectedSort;
  const threshold = activeModule === 'dips' ? Math.abs(filter.minDropPercent) : pump.threshold;
  const configKey = JSON.stringify([activeModule, metrics, threshold, filter.searchQuery, filter.minVolumeUSDT, filter.onlyOversold, filter.onlyRebounding, bottom.timeframes, bottom.distance, bottom.onlyRecovering, opportunity.confirmed, opportunity.unusual, opportunity.strong, opportunity.momentum, opportunity.minScore]);
  useEffect(() => { setSelected(null); stopAlertSounds(); }, [activeModule]);
  useEffect(() => { if (sound.muteAll || !sound.enabled) { stopAlertSounds(); if (sound.muteAll) try { if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(0); } catch { /* vibración opcional */ } } }, [sound.muteAll, sound.enabled]);
  const matches = useMemo(() => {
    const q = filter.searchQuery.toUpperCase().replace(/[-_/\s]/g, '');
    const results: ProcessedCoin[] = [];
    for (const c of visualMarket) {
      if (c.quoteVolume24h < filter.minVolumeUSDT || (q && !c.symbol.includes(q)) || !isQuoteFresh(c.priceUpdatedAt, market.now, FRESHNESS_MS.quoteAcrossModules)) continue;
      if(activeModule==='pace'){
        const p=c.pace,fresh=p?.closedMinute&&p.updatedAt&&market.now-p.updatedAt<=FRESHNESS_MS.closedMinutePace;
        if(fresh&&(p.range??0)>=paceModule.min&&(paceModule.direction==='both'||p.direction===paceModule.direction))results.push(c);
      } else if (activeModule === 'opportunities') {
        const reasons = opportunityReasons(c, opportunity, market.now);
        if (reasons.length) results.push({ ...c, opportunityReasons: reasons });
      } else if (activeModule === 'bottoms') {
        const windows = matchingLows(c.history, bottom.timeframes, bottom.distance);
        if (!windows.length) continue;
        if (bottom.onlyRecovering && (displaySignalFor(c, market.now).status !== 'recovering' || c.history?.dailySignal.status !== 'recovering')) continue;
        results.push({ ...c, nearestBottomDistance: Math.min(...windows.map(tf => c.history!.windows[tf]!.distance)) });
      } else {
        if (activeModule === 'dips' && filter.onlyOversold && !(c.rsi14 !== undefined && c.rsi14 < 30)) continue;
        if (activeModule === 'dips' && filter.onlyRebounding && displaySignalFor(c, market.now).status !== 'recovering') continue;
        const triggered = triggeredMetrics(c, metrics, threshold, activeModule);
        if (!triggered.length) continue;
        results.push({ ...c, triggeredMetrics: triggered });
      }
    }
    return results;
  }, [visualMarket, market.now, filter, pump, bottom, opportunity,paceModule, activeModule]);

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
  const viewMatches = useMemo(() => watchRows.filter(c => c.isPinned || ((!onlyEarly || (c.recovery?.score??0)>=70) && (!onlyRedContext||!!c.recovery?.contextRed) && (dropFilter === 'all' || c.unusual?.events.some(w => w.direction === 'down' && w.context?.kind === dropFilter)) && (!onlyConfirmed || watchPlans.get(c.symbol)?.confirmed) && (!onlyPinned || c.isPinned) && (!onlyUnusual || !!c.unusual?.events.length) && matchesTableFilters(c, watchPlans.get(c.symbol)!, paceFilter, directionFilter, stateFilter, market.now))), [watchRows, watchPlans, onlyEarly,onlyRedContext, onlyConfirmed, onlyPinned, onlyUnusual, dropFilter, momentumFilter, paceFilter, directionFilter, stateFilter, market.now]);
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

  const alarms = { dips: alarmEnabled(sound, 'dips'), pumps: alarmEnabled(sound, 'pumps'), bottoms: alarmEnabled(sound, 'bottoms'), opportunities: alarmEnabled(sound, 'opportunities'), pace: alarmEnabled(sound, 'pace') };
  const toggleAlarm = (m: ScannerModule) => { if (alarms[m]) stopAlertSounds(); setSound(s => ({ ...s, [ALARM_PROPERTY[m]]: !alarms[m] })); };
  const confirmationTracker = useRef(new ConfirmationAlerts());
  const unusualTracker = useRef(new UnusualAlerts());
  const movementTracker = useRef(new MovementAlerts());
  const lastSound = useRef(-Infinity);
  const soundRef = useRef(sound); soundRef.current = sound;
  const notificationsRef = useRef(notifications); notificationsRef.current = notifications;
  // Emisor central: todos los detectores pasan por la política de canales (silencio global incluido).
  const deliverAlert = useCallback((event: AlertEvent, request: { title?: string; body?: string; tag?: string; tone?: SoundTone; volume?: number; familyAudioEnabled?: boolean; soundAllowed?: boolean; replaceAudio?: boolean } = {}): AlertDelivery => {
    const currentSound = soundRef.current, currentNotifications = notificationsRef.current;
    const now = Date.now();
    const permission = typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported';
    const delivery = deliveryFor(event, {
      sound: currentSound, notifications: currentNotifications, notificationPermission: permission,
      familyAudioEnabled: request.familyAudioEnabled, soundAllowed: request.soundAllowed, soundCooldownMs: 10_000,
    }, now, lastSound.current);
    if (delivery.audio) {
      if (request.replaceAudio) stopAlertSounds();
      playAlertSound(request.tone ?? currentSound.tone, request.volume ?? currentSound.volume);
      lastSound.current = now;
    }
    if (delivery.notification && request.title) sendPushNotification(request.title, { body: request.body, tag: request.tag }, delivery.vibration);
    return delivery;
  }, []);
  // Mercados abiertos conserva su volumen, interruptor y desbloqueo propios, pero decide el emisor global.
  const deliverOpenMarketsAlert = useCallback((request: OpenMarketsAlertRequest): OpenMarketsAlertResult => {
    const { record, withSound, soundOn, volume, soundReady } = request;
    const audioRequested = withSound && soundOn && volume > 0;
    const audioUsable = audioRequested && soundReady && alertAudioReady();
    const delivery = deliverAlert(
      { family: 'open-markets', kind: record.type, symbol: record.symbol, module: record.source },
      { title: `${record.symbol} · ${record.source} · ${record.type}`, body: record.text, tag: `open-markets-${record.source}-${record.symbol}-${record.type}`, tone: 'confirmation', volume: volume / 100, familyAudioEnabled: audioUsable },
    );
    return { audio: delivery.audio, needsAudioUnlock: audioRequested && soundReady && !audioUsable };
  }, [deliverAlert]);
  type RapidDropGroup='crypto'|'bstocks';
  type RapidDropSettings=Record<RapidDropGroup,RapidDropConfig>;
  const [rapidDropSettings,setRapidDropSettings]=useState<RapidDropSettings>(()=>{
    const valid=(value:unknown,min:number,max:number,fallback:number)=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max?value:fallback;
    let saved:Partial<Record<RapidDropGroup,Partial<RapidDropConfig>>>={};
    let oldThreshold=1.5;
    try{
      saved=JSON.parse(localStorage.getItem('binance_scanner_rapid_drops_v2')??'{}')??{};
      const old=Number(localStorage.getItem('binance_scanner_rapid_drop_pct'));
      if(Number.isFinite(old)&&old>=.1&&old<=99)oldThreshold=old;
    }catch{}
    const get=(group:RapidDropGroup,fallback:number):RapidDropConfig=>({
      enabled:saved[group]?.enabled!==false,
      thresholdPct:valid(saved[group]?.thresholdPct,.1,99,fallback),
      windowMinutes:valid(saved[group]?.windowMinutes,1,60,3),
      retentionMinutes:valid(saved[group]?.retentionMinutes,2,60,6),
      priorMinutes:Math.floor(valid(saved[group]?.priorMinutes,0,1440,60)),
      priorMaxPct:valid(saved[group]?.priorMaxPct,0,99,0),
    });
    return {crypto:get('crypto',oldThreshold),bstocks:get('bstocks',1)};
  });
  const rapidDropSettingsRef=useRef(rapidDropSettings);
  const rapidDropMonitors=useRef({
    crypto:new RapidDropMonitor(rapidDropSettings.crypto.thresholdPct,rapidDropSettings.crypto.windowMinutes,rapidDropSettings.crypto.priorMaxPct,rapidDropSettings.crypto.priorMinutes),
    bstocks:new RapidDropMonitor(rapidDropSettings.bstocks.thresholdPct,rapidDropSettings.bstocks.windowMinutes,rapidDropSettings.bstocks.priorMaxPct,rapidDropSettings.bstocks.priorMinutes),
  });
  const [rapidDrops,setRapidDrops]=useState<Array<RapidDropEvent&{group:RapidDropGroup}>>([]);
  const [rapidRiseSettings,setRapidRiseSettings]=useState<Record<RapidDropGroup,RapidRiseConfig>>(()=>{
    const valid=(value:unknown,min:number,max:number,fallback:number)=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max?value:fallback;
    let saved:Partial<Record<RapidDropGroup,Partial<RapidRiseConfig>>>={};
    try{saved=JSON.parse(localStorage.getItem('binance_scanner_rapid_rises_v1')??'{}')??{};}catch{}
    const get=(group:RapidDropGroup):RapidRiseConfig=>({enabled:saved[group]?.enabled!==false,thresholdPct:valid(saved[group]?.thresholdPct,.1,99,5),windowMinutes:valid(saved[group]?.windowMinutes,1,60,3),retentionMinutes:valid(saved[group]?.retentionMinutes,2,60,6),priorMinutes:Math.floor(valid(saved[group]?.priorMinutes,0,1440,60)),priorMaxPct:valid(saved[group]?.priorMaxPct,0,99,2)});
    return {crypto:get('crypto'),bstocks:get('bstocks')};
  });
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
  useEffect(()=>{try{localStorage.setItem('binance_scanner_rapid_rises_v1',JSON.stringify(rapidRiseSettings));}catch{}},[rapidRiseSettings]);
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
  useEffect(()=>{try{localStorage.setItem('binance_scanner_rapid_drops_v2',JSON.stringify(rapidDropSettings));}catch{}},[rapidDropSettings]);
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
    deliverAlert({family:'rapid-drop',kind:'drop',symbol:event.symbol},{title:text,body:'Caída observada en Binance Spot. La causa y un posible rebote no están confirmados.',tag:`rapid-drop-${event.symbol}`});
  };
  const rapidDropHandler=useRef(onRapidDrop);rapidDropHandler.current=onRapidDrop;
  const onRapidRise=(event:RapidRiseEvent,group:RapidDropGroup)=>{
    if(!rapidRiseSettingsRef.current[group].enabled)return;
    const receivedAt=Date.now();
    setRapidNow(previous=>Math.max(previous,receivedAt,event.at));
    const text=`${event.symbol} · subida rápida ${event.risePct.toFixed(2)}% en ${event.seconds<60?`${event.seconds} s`:`${Math.round(event.seconds/60)} min`}${event.priorRisePct===undefined?'':` · subida previa ${event.priorMinutes} min ${event.priorRisePct.toFixed(2)}%`}`;
    setRapidRises(old=>[{...event,group},...old.filter(item=>item.symbol!==event.symbol||item.group!==group)].filter(item=>Date.now()-item.at<rapidRiseSettingsRef.current[item.group].retentionMinutes*60000));
    setRowAlerts(old=>({...old,[event.symbol]:{at:Date.now(),reason:text,kind:'movement'}}));
    deliverAlert({family:'rapid-rise',kind:'rise',symbol:event.symbol},{title:text,body:'Subida observada en Binance Spot tras un período de rango limitado. No confirma continuidad.',tag:`rapid-rise-${event.symbol}`});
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
    setRowAlerts(previous=>{const next={...previous};for(const symbol in next)if(now-next[symbol].at>=20000)delete next[symbol];for(const part of text.split('|')){const match=part.trim().match(/^([A-Z0-9]+USDT):\s*(.+)$/);if(match)next[match[1]]={at:now,reason:match[2],kind:'risk'};}return next;});
    deliverAlert({family:'risk',symbol:text.split(':')[0]?.trim()},{title:text,body:'Aviso de riesgo del módulo activo.',tag:`risk-${now}`});
  },[riskEnabled,deliverAlert]);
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
    // One event per coin, even when several reasons become valid together.
    const events: AlertTrigger[] = liveRows.filter(c => confirmed.has(c.symbol) || moving.has(c.symbol) || unusual.has(c.symbol)).map(c => ({
      id: `${confirmed.has(c.symbol) ? 'confirmation' : unusual.has(c.symbol) ? 'unusual' : 'movement'}-${activeModule}-${c.symbol}-${observedAt}`, kind: confirmed.has(c.symbol) ? 'confirmation' : unusual.has(c.symbol) ? 'unusual' : 'movement', module: activeModule,
      symbol: c.symbol, baseAsset: c.baseAsset, quoteAsset: c.quoteAsset, timestamp: observedAt,
      priceAtTrigger: c.lastPrice, currentPrice: c.lastPrice, entryReference: confirmed.has(c.symbol) ? entryPlan(c, activeModule, bottom.timeframes, observedAt).levels[0]?.price : undefined,
      unusualWindows: unusual.has(c.symbol) ? unusualForMode(c.unusual,unusualMode)?.events : undefined,
      movementRange: moving.has(c.symbol) ? c.observedPace?.range : undefined, movementNet: moving.has(c.symbol) ? c.observedPace?.net : undefined,
      dropPercent: c.priceChangePercent, dropMetric: '24hChange', highPrice24h: c.highPrice24h, lowPrice24h: c.lowPrice24h,
      volumeUSDT: c.quoteVolume24h, reboundPercent: c.reboundFromLowPercent, isNew: true,
    }));
    setHistory(h => [...events, ...h].slice(0, 100));
    const enabled = events.filter(e => (e.kind === 'confirmation' && confirmationEnabled) || (e.movementRange !== undefined && movementEnabled) || !!e.unusualWindows?.length);
    if (!enabled.length || !alarms[activeModule]) return;
    const hasConfirmation = enabled.some(e => e.kind === 'confirmation' && confirmationEnabled);
    const describe = (e: AlertTrigger) => e.kind === 'confirmation' && confirmationEnabled ? `Entrada confirmada: ${e.symbol}` : e.unusualWindows?.length ? `Movimiento inusual: ${e.symbol} · ${e.unusualWindows.map(w => `${w.period} ${w.change >= 0 ? '+' : ''}${w.change.toFixed(2)}%${w.context ? ' · ' + w.context.label : ''}`).join(' · ')}` : `Movimiento observado · últimos 60 s: ${e.symbol} · rango ${e.movementRange!.toFixed(2)}% · ${Math.abs(e.movementNet ?? 0) < 0.02 ? 'oscilando' : e.movementNet! > 0 ? 'subiendo' : 'bajando'}`;
    setRowAlerts(previous=>{const next={...previous};for(const symbol in next)if(observedAt-next[symbol].at>=20000)delete next[symbol];for(const event of enabled)next[event.symbol]={at:observedAt,reason:describe(event),kind:event.kind==='confirmation'?'confirmation':event.unusualWindows?.length?'unusual':'movement'};return next;});
    setNotice({ message: enabled.map(describe).join(' | '), at: observedAt, movement: !hasConfirmation });
    const tone = hasConfirmation ? 'confirmation' : soundRef.current.tone;
    enabled.forEach((event, index) => {
      deliverAlert(
        { family: event.kind === 'confirmation' ? 'confirmation' : event.unusualWindows?.length ? 'unusual' : 'movement', module: activeModule, symbol: event.symbol },
        {
          title: describe(event),
          body: event.kind === 'confirmation' && confirmationEnabled ? 'Condiciones técnicas verificadas. Revisa el precio y la invalidación.' : event.unusualWindows?.length ? 'Movimiento superior a su umbral habitual. Revisa la dirección y los niveles de entrada.' : 'Rango observado de al menos 0,5% en aproximadamente un minuto. Puede ser subida, caída u oscilación; no es confirmación de compra.',
          tag: `signal-${activeModule}-${event.symbol}`, tone,
          ...(index === 0 ? { replaceAudio: true } : {}),
        },
      );
    });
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
  const specialAlarm = (text: string, hits: {symbol:string;reading:import('./utils/unusual').UnusualReading}[], scope:'watch'|'bstocks') => {
    const now=Date.now();setTargetNotice({text,at:now});
    const events:AlertTrigger[]=hits.flatMap(hit=>{const c=market.coins.find(c=>c.symbol===hit.symbol);return c?[{id:`unusual-${scope}-${c.symbol}-${now}`,kind:'unusual' as const,module:scope,symbol:c.symbol,baseAsset:c.baseAsset,quoteAsset:c.quoteAsset,timestamp:now,priceAtTrigger:c.lastPrice,currentPrice:c.lastPrice,unusualWindows:hit.reading.events,dropPercent:c.priceChangePercent,dropMetric:'24hChange' as const,highPrice24h:c.highPrice24h,lowPrice24h:c.lowPrice24h,volumeUSDT:c.quoteVolume24h,reboundPercent:c.reboundFromLowPercent,isNew:true}]:[];});
    setHistory(old=>[...events,...old].slice(0,100));
    deliverAlert({family:'unusual-watch',module:scope},{title:text,body:'Movimiento fuera del umbral seleccionado. Revisa el período y el rebote por separado.',tag:`unusual-${scope}`});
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

  return <div className="min-h-screen bg-slate-950 text-slate-100 font-sans">
    <a href="#resultados" className="skip-link">Saltar a resultados</a>
    <AppHeader feedLabel={market.feedStatus?.label ?? 'Actualización REST cada 10 s'} live={market.feedStatus?.kind === 'live'} marketsActive={marketsActive} pairs={market.coins.length} lastValidAt={market.feedStatus?.lastValidMessageAt ?? market.feedStatus?.lastRestAt ?? market.feedStatus?.connectedAt} now={market.now} pauseLabel={rateLimit.blocked ? pauseLabel : undefined} rateLimited={rateLimit.blocked} sound={sound} historyCount={history.length} onToggleMute={() => setSound(s => { const muteAll = !s.muteAll; if (muteAll) { stopAlertSounds(); try { if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(0); } catch { /* vibración opcional */ } } return { ...s, muteAll }; })} onOpenSettings={() => setSettingsOpen(true)} onOpenHistory={() => setHistoryOpen(true)} onOpenPlanner={() => setPlannerOpen(true)} onPlayTest={() => playAlertSound(sound.tone, sound.volume)} />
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
            deliverAlert({family:'low-break',symbol:event.symbol},{title:text,body:`Precio ${event.price} · mínimo ${event.low} · caída desde cierre de última hora ${event.fallPct.toFixed(2)}%`,tag:`low-break-${event.symbol}-${event.days}`});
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
        <BStocksModule watchKind="stocks" title="Mi seguimiento · bStocks" rangeSelection={rangeSelection} onRangeChange={setRangeSelection} onRisk={riskAlarm} onAlarm={specialAlarm} watchSymbols={watchedBStocks} onWatchChange={next=>setWatchSymbols([...new Set([...watchedCrypto,...next])])} active={watchActive} coins={market.coins} now={market.now} pins={pins} togglePin={togglePin} />
        <BStocksModule watchKind="crypto" title="Mi seguimiento · criptomonedas" rangeSelection={rangeSelection} onRangeChange={setRangeSelection} onRisk={riskAlarm} onAlarm={specialAlarm} watchSymbols={watchedCrypto} onWatchChange={next=>setWatchSymbols([...new Set([...watchedBStocks,...next])])} active={watchActive} coins={market.coins} now={market.now} pins={pins} togglePin={togglePin} />
      </div>
      {scannerActive && <div id={`module-panel-${activeModule}`} role="tabpanel" aria-labelledby={`module-tab-${activeModule}`}>
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs text-slate-400 flex flex-wrap justify-between gap-2" role="status"><span>Analizados: {market.progress.done}/{market.progress.total} · Fallidos: {market.progress.failed} · {matches.length} coincidencias · {retainedCount} en salida (2 min)</span><span>Señales en velas cerradas de 5 min · {activeModule === 'bottoms' ? 'Contexto diario adicional' : 'Ventanas aproximadas: resolución 5 min; 7 días: 1 h'}</span></div>
      {rateLimit.blocked && <div role="alert" className="p-3 rounded-xl border border-amber-400/50 bg-amber-400/10 text-amber-100 text-sm">{pauseLabel}. La pausa rige solo esta pestaña; el worker de reportes mantiene su propio presupuesto independiente. <button disabled className="underline opacity-50 cursor-not-allowed" title="Disponible cuando termine la pausa de Binance">Reintentar</button></div>}
      {!rateLimit.blocked && market.error && <div role="alert" className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-200 text-sm">{market.error}. Los datos vencidos no generan alertas. <button onClick={market.refresh} disabled={market.loading} className="underline disabled:opacity-50">Reintentar</button></div>}
      <div className="text-xs text-slate-400 bg-amber-500/5 border border-amber-500/15 rounded-xl p-3">«Confirmada» significa que se cumplen las reglas técnicas; no garantiza una subida. La fuerza técnica, los porcentajes y la antigüedad de los datos se muestran desde el inicio. «Vista compacta» es opcional.</div>
      {activeModule === 'dips' ? <FilterControls filterConfig={filter} setFilterConfig={setFilter} viewMode={view} setViewMode={setView} onRefreshManual={market.refresh} isRefreshing={market.loading} refreshDisabled={rateLimit.blocked} /> : <section className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-3"><input aria-label="Buscar moneda" placeholder="Buscar moneda: BTC, SOL..." value={filter.searchQuery} onChange={e => setFilter(f => ({ ...f, searchQuery: e.target.value }))} className="bg-slate-950 border border-slate-700 rounded-lg p-2 text-sm flex-1 min-w-40" /><label className="text-xs text-slate-400">Volumen 24 h <select className="bg-slate-950 p-2 border border-slate-700 rounded-lg ml-2" value={filter.minVolumeUSDT} onChange={e => setFilter(f => ({ ...f, minVolumeUSDT: +e.target.value }))}>{[0, 100_000, 500_000, 1_000_000, 5_000_000].map(v => <option key={v} value={v}>{v.toLocaleString('es-CL')} USDT</option>)}</select></label><button className={button} onClick={market.refresh} disabled={market.loading || rateLimit.blocked} title={rateLimit.blocked ? 'Disponible cuando termine la pausa de Binance' : 'Actualizar datos de Binance Spot'}><RefreshCw size={14} /></button></div>
        {activeModule==='pace'?<><div className="flex flex-wrap gap-3 items-center text-xs"><label>Ritmo mínimo <select aria-label="Ritmo mínimo del módulo" className="bg-slate-950 border border-slate-700 rounded p-2 ml-1" value={paceModule.min} onChange={e=>setPaceModule(p=>({...p,min:+e.target.value}))}>{[.05,.1,.25,.5,1,1.5,2].map(v=><option key={v} value={v}>{v}%</option>)}</select></label><label>Dirección <select aria-label="Dirección del módulo ritmos" className="bg-slate-950 border border-slate-700 rounded p-2 ml-1" value={paceModule.direction} onChange={e=>setPaceModule(p=>({...p,direction:e.target.value as 'both'|'up'|'down'}))}><option value="both">Ambas</option><option value="up">Subiendo</option><option value="down">Bajando</option></select></label></div><p className="text-xs text-slate-400">Ritmo usa el rango del último minuto cerrado. Dirección usa el resultado de cinco minutos y la eficiencia del recorrido, por lo que tolera retrocesos breves. Al dejar de cumplir, la fila sale inmediatamente; al volver, reaparece en su posición ordenada.</p></>:activeModule === 'opportunities' ? <>
          <div className="flex flex-wrap items-center gap-4 text-xs"><span className="text-violet-300">Mostrar si cumple cualquiera:</span>{([['confirmed', 'Entradas confirmadas'], ['unusual', 'Movimientos inusuales'], ['strong', 'Fuerza técnica alta']] as const).map(([key, label]) => <label key={key} className="flex items-center gap-2"><input type="checkbox" checked={opportunity[key]} onChange={e => setOpportunity(o => ({ ...o, [key]: e.target.checked }))} />{label}</label>)}<label>Fuerza mínima <input aria-label="Fuerza técnica mínima" type="number" min="0" max="100" step="5" value={opportunity.minScore} onChange={e => setOpportunity(o => ({ ...o, minScore: Math.min(100, Math.max(0, Number(e.target.value) || 0)) }))} className="bg-slate-950 border border-slate-700 rounded-lg p-2 w-16 ml-2" /> /100</label></div>
          <p className="text-xs text-slate-400">Incluye ambos sentidos, sin exigir un porcentaje de subida o caída. La fuerza alta exige recuperación técnica, debilidad menor de 60 y datos recientes. La dirección aparece en los porcentajes y en Ritmo. Fuerza alta o movimiento inusual no equivalen a entrada confirmada y la fuerza sola no activa una alarma.</p>
        </> : activeModule === 'bottoms' ? <><div role="group" aria-label="Filtrar mínimos de" className="flex gap-2 flex-wrap items-center"><span className="text-xs text-slate-400 mr-1">Filtrar mínimos de:</span>{bottomTimeframes.map(tf => <button key={tf} className={`${button} ${bottom.timeframes.includes(tf) ? 'text-sky-300 border-sky-400' : ''}`} aria-pressed={bottom.timeframes.includes(tf)} onClick={() => setBottom(b => ({ ...b, timeframes: b.timeframes.includes(tf) ? b.timeframes.length > 1 ? b.timeframes.filter(t => t !== tf) : b.timeframes : [...b.timeframes, tf] }))}>{tf==='14d'?tf:tf==='1m'||tf==='2m'?tf.toUpperCase():`${tf.slice(0,-1)} meses`}</button>)}<span className="text-xs text-slate-500">Coincidir con cualquiera de los períodos seleccionados</span></div>
          <div className="flex gap-2 flex-wrap items-center"><span className="text-xs text-slate-400">Distancia máxima:</span>{[0, 2, 3, 5, 8, 10, 15, 20, 30].map(v => <button key={v} className={`${button} ${bottom.distance === v ? 'text-sky-300 border-sky-400' : ''}`} onClick={() => setBottom(b => ({ ...b, distance: v }))}>{v === 0 ? 'En el mínimo' : `${v}%`}</button>)}<input aria-label="Distancia máxima personalizada en porcentaje" type="number" min="0" max="100" step="0.1" value={bottom.distance} onChange={e => setBottom(b => ({ ...b, distance: Math.max(0, Math.min(100, Number(e.target.value) || 0)) }))} className="bg-slate-950 border border-slate-700 rounded-lg p-2 w-20 text-xs" /></div>
          <label className="flex gap-2 items-center text-xs"><input type="checkbox" checked={bottom.onlyRecovering} onChange={e => setBottom(b => ({ ...b, onlyRecovering: e.target.checked }))} />Solo recuperación con confirmación intradía y diaria</label><p className="text-xs text-slate-500">Distancia = (precio / mínimo − 1) × 100. 14d incluye 14 días UTC contando hoy; los meses son calendario desde las 00:00 UTC e incluyen el día actual. Cada período exige historial completo. «En el mínimo» exige distancia cero, sin redondear para el filtro.</p></> : <><div className="flex gap-2 flex-wrap items-center"><span className="text-xs text-slate-400">Subida mínima:</span>{[3, 5, 8, 10, 15, 20, 30].map(v => <button key={v} className={`${button} ${pump.threshold === v ? 'text-emerald-300 border-emerald-400' : ''}`} onClick={() => setPump(p => ({ ...p, threshold: v }))}>+{v}%</button>)}</div><div className="flex gap-2 flex-wrap"><span className="text-xs text-slate-400">Filtrar por (cualquiera):</span>{[...intradayMetrics, 'reboundFromLow' as const].map(m => <button key={m} className={`${button} ${pump.metrics.includes(m) ? 'text-emerald-300 border-emerald-400' : ''}`} onClick={() => toggleMetric(m)}>{metricLabels[m]}</button>)}</div><p className="text-xs text-slate-500">Coincidir con cualquiera de los períodos seleccionados. Los períodos filtran la tabla; aparecer en ella no activa la alarma.</p></>}
      </section>}
      {activeModule === 'dips' && <div className="flex flex-wrap gap-4 text-xs text-slate-400"><label className="flex gap-2 items-center"><input type="checkbox" checked={filter.onlyOversold} onChange={e => setFilter(f => ({ ...f, onlyOversold: e.target.checked }))} />Solo RSI14 de 5 min bajo 30 (sobreventa)</label><label className="flex gap-2 items-center"><input type="checkbox" checked={filter.onlyRebounding} onChange={e => setFilter(f => ({ ...f, onlyRebounding: e.target.checked }))} />Solo señales de recuperación</label></div>}
      <section aria-label="Mostrar columnas" className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-2">
        <div className="flex flex-wrap gap-2 items-center text-xs"><strong>Mostrar columnas:</strong>{columnPeriods.map(m => <button key={m} className={`${button} ${visibleMetrics.includes(m) ? 'text-sky-300 border-sky-400' : ''}`} aria-pressed={visibleMetrics.includes(m)} onClick={() => setColumns(c => ({ ...c, periods: { ...c.periods, [activeModule]: visibleMetrics.includes(m) ? visibleMetrics.filter(t => t !== m) : [...visibleMetrics, m] } }))}>{metricLabels[m]}</button>)}</div>
        {activeModule==='bottoms'&&<div className="space-y-2"><label className="text-xs">Período del rango <select aria-label="Período del rango de mínimos" className="ml-2 rounded border border-slate-700 bg-slate-950 p-2" value={rangePeriod} onChange={e=>setRangePeriod(e.target.value as RangePeriod)}>{Object.keys(rangeHours).map(period=><option key={period} value={period}>{period}</option>)}</select></label><p className="text-xs text-slate-500">Amplitud = (máximo / mínimo − 1) × 100. Posición: 0% en el mínimo y 100% en el máximo; baja en el tercio inferior, media en el central y alta en el superior. Ventanas aproximadas alineadas a velas de 5 min hasta 24h, y 1h desde 2d. Incluye la vela en curso disponible. Describe movimiento observado.</p></div>}
        {activeModule === 'bottoms' && <div role="group" aria-label="Columnas de mínimos" className="flex flex-wrap gap-2 text-xs"><span>Columnas de mínimos:</span>{bottomTimeframes.map(tf => <button key={tf} className={`${button} ${columns.bottoms.includes(tf) ? 'text-sky-300 border-sky-400' : ''}`} aria-pressed={columns.bottoms.includes(tf)} onClick={() => setColumns(c => ({ ...c, bottoms: c.bottoms.includes(tf) ? c.bottoms.filter(t => t !== tf) : [...c.bottoms, tf] }))}>{tf==='14d'?tf:tf==='1m'||tf==='2m'?tf.toUpperCase():`${tf.slice(0,-1)} meses`}</button>)}</div>}
        <p className="text-xs text-slate-400">Solo cambia las columnas, no las coincidencias ni las alarmas. Selección guardada por módulo. Los porcentajes son aproximados a la resolución de las velas; no son rendimientos de velas en formación.</p>
      </section>
      <div className="flex flex-wrap gap-2 items-center text-xs">
        <button className={`${button} ${alarms[activeModule]?'border-emerald-500 text-emerald-300':'border-rose-500 text-rose-300'}`} aria-pressed={alarms[activeModule]} onClick={()=>toggleAlarm(activeModule)}>{alarms[activeModule]?'Alertas del módulo activadas · desactivar':'Alertas del módulo desactivadas · activar'}</button>
        <button className={`${button} ${onlyEarly ? 'border-emerald-400 text-emerald-300' : ''}`} aria-pressed={onlyEarly} onClick={()=>setOnlyEarly(v=>!v)}>Recuperación sostenida ≥70</button>
        <button className={`${button} ${onlyRedContext ? 'border-rose-400 text-rose-300' : ''}`} aria-pressed={onlyRedContext} onClick={()=>setOnlyRedContext(v=>!v)}>4h/8h/12h también en rojo</button>
        <button className={`${button} ${onlyConfirmed ? 'border-emerald-400 text-emerald-300' : ''}`} aria-pressed={onlyConfirmed} onClick={() => { setOnlyConfirmed(v => !v); setStateFilter('all'); }}>Solo confirmadas ({confirmedCount})</button>
        <button className={`${button} ${onlyUnusual ? 'border-violet-400 text-violet-300' : ''}`} aria-pressed={onlyUnusual} onClick={() => setOnlyUnusual(v => !v)}>Solo inusuales ({unusualCount})</button>
        <button className={`${button} ${onlyPinned ? 'border-amber-400 text-amber-300' : ''}`} aria-pressed={onlyPinned} onClick={() => setOnlyPinned(v => !v)}>En seguimiento ({activePins.length})</button>
        <button className={button} aria-pressed={showMetrics} onClick={() => setShowMetrics(v => !v)}>{showMetrics ? 'Vista compacta' : 'Ver métricas'}</button>
        <label className="flex gap-2 items-center text-slate-400"><input type="checkbox" checked={confirmationEnabled} onChange={e => setConfirmationEnabled(e.target.checked)} />Avisar confirmaciones</label>
        <label className="flex gap-2 items-center text-slate-400"><input type="checkbox" checked={weaknessAlerts[activeModule]} onChange={e => setWeaknessAlerts(current => ({ ...current, [activeModule]: e.target.checked }))} />Avisar «rebote pierde fuerza»</label>
        <label className="flex gap-2 items-center text-slate-400" title="Rango observado ≥0,5% en ≈60 s, sostenido 10 s. Incluye subidas, caídas y oscilaciones."><input type="checkbox" checked={movementEnabled} onChange={e => setMovementEnabled(e.target.checked)} />Avisar movimiento rápido</label>
        <label className="flex gap-2 items-center text-violet-300" title="En 1 min: ±2%. En 5 min, 15 min, 30 min y 1 h: umbral propio y variación habitual.">Avisos inusuales <select aria-label="Dirección de avisos inusuales" value={unusualModes[activeModule]} onChange={e=>setUnusualModes(m=>({...m,[activeModule]:e.target.value as UnusualAlertMode}))} className="bg-slate-900 border border-violet-700 rounded p-2">{(Object.entries(unusualModeLabels) as [UnusualAlertMode,string][]).map(([mode,label])=><option key={mode} value={mode}>{label}</option>)}</select></label>
        <span className="text-slate-500">Ritmo = rango del último minuto cerrado; conserva ese valor hasta el siguiente. Temprano no significa el inicio de toda la tendencia. Las estrellas se comparten entre módulos.</span>
      </div>
      <div className="flex flex-wrap gap-3 items-center text-xs rounded-xl border border-slate-800 p-3">
        <label>Contexto de caída <select aria-label="Filtrar contexto de caída" value={dropFilter} onChange={e => setDropFilter(e.target.value as DropKind | 'all')} className="bg-slate-900 border border-slate-700 rounded p-2 ml-1"><option value="all">Todos</option>{Object.entries(dropLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label>Velocidad <select aria-label="Filtrar velocidad" className="bg-slate-900 border border-slate-700 rounded p-2 ml-1" value={paceFilter} onChange={e => setPaceFilter(e.target.value as PaceFilter)}><option value="all">Todas</option><option value="slow">Lento (&lt;0,1%)</option><option value="moderate">Moderado (0,1–0,5%)</option><option value="fast">Rápido (0,5–1,5%)</option><option value="veryFast">Muy rápido (≥1,5%)</option><option value="missing">Midiendo / sin datos</option></select></label>
        <label>Dirección <select aria-label="Filtrar dirección" className="bg-slate-900 border border-slate-700 rounded p-2 ml-1" value={directionFilter} onChange={e => setDirectionFilter(e.target.value as DirectionFilter)}><option value="all">Todas</option><option value="up">↑ Subiendo</option><option value="down">↓ Bajando</option><option value="sideways">↔ Lateral / ida y vuelta</option></select></label>
        <label>Estado <select aria-label="Filtrar estado" className="bg-slate-900 border border-slate-700 rounded p-2 ml-1" value={onlyConfirmed ? 'confirmed' : stateFilter} onChange={e => { setOnlyConfirmed(false); setStateFilter(e.target.value as StateFilter); }}><option value="all">Todos</option>{Object.entries(decisionLabels).map(([state, label]) => <option key={state} value={state}>{label}</option>)}</select></label>
        <button className={button} aria-pressed={sort.sortBy === 'tableEnteredAt' && sort.sortOrder === 'asc'} onClick={() => onSort('tableEnteredAt', 'asc')}>Orden de llegada</button>
        <button className={button} onClick={() => setOrderRevision(v => v + 1)}>Ordenar ahora</button>
        <label className="flex items-center gap-2"><input type="checkbox" checked={freezeRows} onChange={e => setFreezeRows(e.target.checked)} />Fijar filas</label>
        <span className="text-slate-400" data-testid="layout-status">{rowsHeld ? 'Filas quietas · precios en vivo' : sort.sortBy === 'tableEnteredAt' ? 'Nuevas al final por orden de llegada' : 'Orden automático por el valor visible · se pausa al interactuar'}</span>
        <span className="text-slate-500">Los últimos valores válidos se conservan durante el recálculo. Las estrellas siempre se muestran. Ritmo ordena por rango del minuto cerrado. Cambiar filtros se aplica al instante; las estrellas son la excepción. Al dejar de cumplir por cambios del mercado, las demás filas permanecen 2 min.</span>
      </div>
      {notice && market.now - notice.at < 20_000 && <div role="status" data-testid="alert-notice" className={`p-3 rounded-xl border text-sm ${notice.movement ? 'border-sky-500/40 bg-sky-500/10 text-sky-200' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'}`}>{notice.message} <span className="text-xs">Detectada a las {new Date(notice.at).toLocaleTimeString('es-CL')}.</span></div>}
      {activeModule === 'pumps' && <RiseBasesPanel coins={market.coins} search={filter.searchQuery} minVolume={riseBaseMinVolume} onMinVolumeChange={setRiseBaseMinVolume} loading={market.loading || market.progress.done < market.progress.total} onSelect={coin => setSelected(coin.symbol)} />}
<LowColumns selected={lowColumns} onChange={setLowColumns} />
<CustomRangeControl value={rangeSelection} onChange={setRangeSelection} status={customRange.status} failed={customRange.counts.failed} onRetry={customRange.retryFailed}/>
      <div id="resultados" tabIndex={-1} className="min-w-0 space-y-4" onPointerEnter={e => { if (e.pointerType === 'mouse') setPointerInside(true); }} onPointerLeave={() => setPointerInside(false)} onPointerCancel={e => { setPointerInside(false); if (e.pointerType !== 'mouse') setTouchUntil(0); }} onPointerDown={e => { if (e.pointerType !== 'mouse') setTouchUntil(Date.now() + 2000); }} onPointerUp={e => { if (e.pointerType !== 'mouse') setTouchUntil(Date.now() + 1500); }} onFocusCapture={e => { if (e.target.matches(':focus-visible')) setKeyboardInside(true); }} onBlurCapture={e => { if (!e.currentTarget.contains(e.relatedTarget)) setKeyboardInside(false); }}>
{market.loading ? <div className="p-12 text-center text-slate-400">Conectando con Binance Spot...</div> : <section aria-label="Tabla principal"><ScannerTable rangePeriod={rangePeriod} rowAlerts={rowAlerts} lowColumns={lowColumns} onTogglePin={togglePin} showMetrics={showMetrics} coins={displayed} module={activeModule} metrics={visibleMetrics} timeframes={bottom.timeframes} shownBottomTimeframes={columns.bottoms} maxDistance={bottom.distance} now={market.now} onSelect={c => setSelected(c.symbol)} sortBy={sort.sortBy} sortOrder={sort.sortOrder} onSort={onSort} cards={view === 'cards'} /></section>}
{!market.loading&&unusualVisible.length>0&&<section aria-label="Inusuales fuera del filtro" className="mt-6 space-y-3"><h2 className="text-lg font-semibold text-violet-300">Inusuales fuera del filtro · {unusualVisible.length}</h2><p className="text-xs text-slate-400">Subidas y caídas inusuales que no cumplen el filtro principal. Esta tabla tiene su propio orden. Si una moneda cumple el filtro o la marcas con estrella, aparece en la tabla principal.</p><ScannerTable unusualTable rangePeriod={rangePeriod} rowAlerts={rowAlerts} lowColumns={lowColumns} onTogglePin={togglePin} showMetrics={showMetrics} coins={unusualVisible} module={activeModule} metrics={visibleMetrics} timeframes={bottom.timeframes} shownBottomTimeframes={columns.bottoms} maxDistance={bottom.distance} now={market.now} onSelect={c=>setSelected(c.symbol)} sortBy={unusualSort.sortBy} sortOrder={unusualSort.sortOrder} onSort={onUnusualSort} cards={false}/></section>}
      </div>
      <p className="text-xs text-slate-500">Alarmas automáticas: solo al confirmar una señal, detectar movimiento rápido (rango ≥0,5% en ≈60 s) o un movimiento inusual en 1 min, 5 min, 15 min, 30 min o 1 h. Exigen 10 s y otra actualización de precio; no suenan por entrar al filtro. Cada motivo tiene una pausa mínima de 5 min por moneda y necesita reactivarse; máximo un sonido cada 10 s. Los inusuales fuera del filtro se muestran en una tabla inferior con orden independiente, respetando búsqueda y volumen. Las filas sin estrella salen tras 2 min sin cumplir el filtro ni ser inusuales; las marcadas siguen vigiladas en este módulo. Los valores sin datos van al final; entre los demás, se respeta la columna elegida; ★ solo cambia el orden al ordenar esa columna. El orden sigue los valores y se detiene al interactuar con la tabla; los valores y alertas siguen en vivo. Sin paginación.</p>
      </div>}
    </main>
    <StickyTableHeaders />
    <CoinDetailModal module={activeModule} timeframes={bottom.timeframes} coin={selectedCoin} onClose={() => setSelected(null)} />
    <AlertSettingsModal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} soundConfig={sound} setSoundConfig={setSound} notificationConfig={notifications} setNotificationConfig={setNotifications} />
    <AlertHistoryDrawer isOpen={historyOpen} onClose={() => setHistoryOpen(false)} alerts={history} currentCoins={market.coins} onClearHistory={() => setHistory([])} onSelectCoin={c => setSelected(c.symbol)} />
    <OrderSimulatorModal isOpen={plannerOpen} onClose={() => setPlannerOpen(false)} />
  </div>;
}
