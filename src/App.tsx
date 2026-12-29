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
import { formatPrice } from './utils/binance';
import type { DropKind } from './utils/dropContext';
import { sharedPins } from './utils/pins';
import { mergeWatchList, partitionWatchSymbols } from './utils/watchLists';
import { matchesMomentum, type MomentumFilter } from './utils/momentum';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { AlertReason, AlertSource, AlertTrigger, BottomTimeframe, DropMetric, FilterConfig, NotificationConfig, ProcessedCoin, ScannerModule, SoundConfig, SoundTone } from './types';
import { appendAlertHistory, buildAlertTrigger, deliveryDetailsFromPolicy, mergeAlertHistory, parseAlertHistory, type AlertHistoryInput } from './utils/alertHistory';
import { alertCoordinationAvailable, alertDeliveryId, alertHistoryId, claimAudioDelivery } from './utils/alertCoordination';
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
import { scannerHistoryNeeds } from './utils/scannerNeeds';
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
import type { SimulatorSnapshot } from './components/OrderSimulatorModal';
import type { OpenMarketsAlertRequest, OpenMarketsAlertResult } from './openMarkets/OpenMarketsDashboard';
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
import { acceptExternalPreference, asRecord, pickBoolean, pickEnumArray, pickNumber, pickString, readPreference, subscribePreferences, storageUnavailable, writePreference, STORAGE_SESSION_MESSAGE } from './services/preferences';
import { usePersistedPreference } from './services/usePersistedPreference';
import { evaluateModuleCoin, normalizeSearchQuery, selectModuleCoins, type ModuleSelectorConfig, type SelectionExplanation as SelectionExplanationData } from './utils/moduleSelection';
import { scannerModules, scannerModuleLabels, useScannerPreferences } from './hooks/useScannerPreferences';
import { useScannerRows } from './hooks/useScannerRows';
import { useRapidMonitors } from './hooks/useRapidMonitors';
import { useScannerAlerts, type AlertNotice, type RowAlert } from './hooks/useScannerAlerts';
import type { AlertDeliveryRequest, DeliverAlert } from './hooks/alertEmitter';
import { ScannerWorkspace } from './components/scanner/ScannerWorkspace';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { lazy, Suspense } from 'react';

const LargeCandlesModule = lazy(() => import('./largeCandles/LargeCandlesModule').then(m => ({ default: m.LargeCandlesModule })));
const HistoricalReportsModule = lazy(() => import('./historical/HistoricalReportsModule').then(m => ({ default: m.HistoricalReportsModule })));
const OpenMarketsDashboard = lazy(() => import('./openMarkets/OpenMarketsDashboard').then(m => ({ default: m.OpenMarketsDashboard })));
const BStocksModule = lazy(() => import('./bstocks/BStocksModule').then(m => ({ default: m.BStocksModule })));
const AppDialogs = lazy(() => import('./components/AppDialogs').then(m => ({ default: m.AppDialogs })));
function LoadingView({ label }: { label: string }) { return <div role="status" className="rounded-xl border border-slate-700 bg-slate-900/70 p-3 text-xs text-slate-300">{label}</div>; }

export default function App() {
  const [targetNotice, setTargetNotice] = useState<{ text: string; at: number } | null>(null);
  const storageDisabled = useSyncExternalStore(subscribePreferences, storageUnavailable, storageUnavailable);
  const [coordinationAvailable, setCoordinationAvailable] = useState(() => alertCoordinationAvailable());
  const [monitorsOpen, setMonitorsOpen] = useState(false);
  const [lowBreakEvents, setLowBreakEvents] = useState<LowBreakEvent[]>([]);
  const [lowBreakEnabled, setLowBreakEnabled] = useState(true);
  useEffect(() => { const open = () => setMonitorsOpen(true); window.addEventListener('open-monitors', open); return () => window.removeEventListener('open-monitors', open); }, []);
  const [rowAlerts,setRowAlerts]=useState<Record<string,RowAlert>>({});
  const [destination, setDestination] = useState<Destination>(initialScreen);
  const [lastScannerModule, setLastScannerModule] = useState<ScannerModule>(initialScannerModule);
  const [visited, setVisited] = useState<Set<Destination['kind']>>(() => new Set([initialScreen.kind]));
  const [dialogsVisited, setDialogsVisited] = useState(false);
  useEffect(() => { setVisited(previous => previous.has(destination.kind) ? previous : new Set(previous).add(destination.kind)); }, [destination.kind]);
  const navigate = useCallback((next: Destination) => {
    if (next.kind === 'scanner') setLastScannerModule(next.module);
    setDestination(next);
  }, []);
  const capabilities = getScreenCapabilities(destination, lastScannerModule);
  const { activeModule, scannerActive, scanEnabled, dataEnabled, reportsPageActive, largeCandlesActive, reportsActive, marketsActive, watchActive, bstocksActive } = capabilities;
  const [rangeSelection,setRangeSelection]=useState<RangeSelection>(()=>({version:2,date:chileDate(Date.now()),start:'09:30',end:'16:00',revision:0}));
  const preferences = useScannerPreferences();
  const {
    watchSymbols, setWatchSymbols, filter, setFilter, pump, setPump, bottom, setBottom, opportunity, setOpportunity,
    sound, setSound, notifications, setNotifications, columns, setColumns, viewByModule, setViewByModule, pins, setPins,
    unusualModes, setUnusualModes, confirmationEnabled, setConfirmationEnabled, movementEnabled, setMovementEnabled,
    weaknessAlerts, setWeaknessAlerts, rangePeriod, setRangePeriod, lowColumns, setLowColumns, riseBaseMinVolume, setRiseBaseMinVolume,
    rapidDropSettings, setRapidDropSettings, rapidRiseSettings, setRapidRiseSettings,
  } = preferences;
  const cryptoOnlyScreen = largeCandlesActive || (scannerActive && cryptoOnlyModule(activeModule));
  const view = viewByModule[activeModule];
  const setView = (mode: 'table' | 'cards') => setViewByModule(previous => previous[activeModule] === mode ? previous : { ...previous, [activeModule]: mode });
  const [selected, setSelected] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false), [historyOpen, setHistoryOpen] = useState(false), [plannerOpen, setPlannerOpen] = useState(false), [simulatorSnapshot, setSimulatorSnapshot] = useState<SimulatorSnapshot | null>(null);
  const [history, setHistory] = useState<AlertTrigger[]>(() => readPreference('binance_scanner_history', value => Array.isArray(value) ? parseAlertHistory(value) : undefined, []));
  const [dropFilter, setDropFilter] = useState<DropKind | 'all'>('all');
  const [historyUnread, setHistoryUnread] = useState(0);
  const historyRef = useRef(history); historyRef.current = history;
  const historyOpenRef = useRef(historyOpen); historyOpenRef.current = historyOpen;
  const [search, setSearch] = useState(filter.searchQuery);
  const [hasLoadedScanner, setHasLoadedScanner] = useState(false);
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
  const [showMetrics, setShowMetrics] = useState(true);
  const [notice, setNotice] = useState<AlertNotice | null>(null);
  useEffect(() => { if (selected || settingsOpen || historyOpen || plannerOpen) setDialogsVisited(true); }, [selected, settingsOpen, historyOpen, plannerOpen]);
  const activePins = pins;
  const togglePin = (symbol: string) => setPins(p => p.includes(symbol) ? p.filter(s => s !== symbol) : [...p, symbol]);
  useEffect(() => { setOnlyConfirmed(false); setOnlyPinned(false); setOnlyUnusual(false); setOnlyRedContext(false); setPaceFilter('all'); setDirectionFilter('all'); setStateFilter('all'); setDropFilter('all'); setMomentumFilter('all'); setPointerInside(false); setKeyboardInside(false); setTouchUntil(0); setNotice(null); }, [activeModule]);
  usePersistedPreference('binance_scanner_history', history);
  useEffect(() => {
    const key = 'binance_scanner_history';
    const onStorage = (event: StorageEvent) => {
      if (event.key !== key || event.newValue === null) return;
      let raw: unknown;
      try { raw = JSON.parse(event.newValue); } catch { return; }
      const remote = parseAlertHistory(raw);
      acceptExternalPreference(key, event.newValue);
      const before = historyRef.current, merged = mergeAlertHistory(before, remote);
      if (JSON.stringify(merged) === JSON.stringify(before)) return;
      historyRef.current = merged; setHistory(merged);
      if (!historyOpenRef.current) { const added = Math.max(0, merged.length - before.length); if (added) setHistoryUnread(count => count + added); }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  useEffect(() => { const id = setTimeout(() => setSearch(filter.searchQuery), 350); return () => clearTimeout(id); }, [filter.searchQuery]);

  const historyNeeds = useMemo(() => {
    const moduleMetrics: DropMetric[] = activeModule === 'dips' ? filter.selectedMetrics : activeModule === 'pumps' ? pump.metrics : activeModule === 'opportunities' ? opportunity.metrics : activeModule === 'pace' ? ['5mChange'] : [];
    return scannerHistoryNeeds(activeModule, [...new Set([...moduleMetrics, ...columns.periods[activeModule]])], rangePeriod, lowColumns);
  }, [activeModule, filter.selectedMetrics, pump.metrics, opportunity.metrics, columns.periods, rangePeriod, lowColumns]);
  const scanMinVolume = activeModule === 'pumps' ? Math.min(filter.minVolumeUSDT, riseBaseMinVolume) : filter.minVolumeUSDT;
  const market = useMarketScanner(activeModule, scanMinVolume, search, activePins, historyNeeds, scanEnabled, dataEnabled, rangePeriod);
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

  const scannerRows = useScannerRows({
    activeModule, coins: market.coins, now: market.now, visualMarket, matches, activePins, filter,
    bottomTimeframes: bottom.timeframes, configKey,
    filters: { onlyEarly, onlyRedContext, onlyConfirmed, onlyPinned, onlyUnusual, dropFilter, momentumFilter, paceFilter, directionFilter, stateFilter },
    sort, orderRevision, freezeRows, pointerInside, keyboardInside, touchUntil,
    rangeSelection, rangeEnabled: !bstocksActive && !watchActive && !reportsActive && !marketsActive,
  });
  const {
    unusualUniverse, watchRows, confirmedCount, unusualCount, unusualSort, onUnusualSort, retentionMarket,
    unusualRetained, unusualArrivalRows, retained, arrivalRows, customRange, retainedRows, sorted, rowsHeld,
    displayed, unusualTableRows, unusualPlans, unusualSorted, unusualDisplayed, unusualVisible,
    retainedCount, uniqueMatchCount, starsOutside,
  } = scannerRows;
  const alarms = { dips: alarmEnabled(sound, 'dips'), pumps: alarmEnabled(sound, 'pumps'), bottoms: alarmEnabled(sound, 'bottoms'), opportunities: alarmEnabled(sound, 'opportunities'), pace: alarmEnabled(sound, 'pace') };
  const toggleAlarm = (m: ScannerModule) => { if (alarms[m]) stopAlertSounds(); setSound(s => ({ ...s, [ALARM_PROPERTY[m]]: !alarms[m] })); };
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
  const deliverAlert: DeliverAlert = useCallback((event: AlertEvent, request: AlertDeliveryRequest = {}) => {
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
      if (delivery.audio || delivery.notification || delivery.vibration) {
        const claim = claimAudioDelivery(alertDeliveryId(event, request), now);
        if (!claim.coordinated) setCoordinationAvailable(false);
        else if (claim.duplicate) delivery = { ...delivery, audio: false, notification: false, vibration: false, suppressedBy: [...delivery.suppressedBy, 'otherTab'] };
      }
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
      appendHistory(inputs.map(input => buildAlertTrigger({ ...input, id: alertHistoryId(event, input) }, summary, now)));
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
  const { rapidDrops, rapidRises, rapidNow, changeRapidDropSetting, toggleRapidDrop, changeRapidRiseSetting, toggleRapidRise } = useRapidMonitors({
    coins: market.coins, stockSymbols: bstockSymbols, marketsActive, reportsActive, cryptoOnlyScreen,
    rapidDropSettings, setRapidDropSettings, rapidRiseSettings, setRapidRiseSettings,
    deliverAlert, setRowAlerts,
  });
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

  useScannerAlerts({
    destinationKind: destination.kind, activeModule, watchRows, coins: market.coins, unusualUniverse,
    bottomTimeframes: bottom.timeframes, confirmationEnabled, movementEnabled, unusualModes,
    moduleAlarmEnabled: alarms[activeModule], soundRef, bstocksActive, watchActive, reportsActive, marketsActive,
    deliverAlert, setRowAlerts, setNotice,
  });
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
  return <div className="min-h-screen bg-slate-950 text-slate-100 font-sans">
    <a href="#resultados" className="skip-link">Saltar a resultados</a>
    {storageDisabled && <p role="status" data-testid="storage-session-notice" className="mx-3 mt-2 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">{STORAGE_SESSION_MESSAGE}</p>}
    {!coordinationAvailable && <p role="status" data-testid="multi-tab-policy-notice" className="mx-3 mt-2 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">Coordinación local entre pestañas no disponible: dos pestañas pueden avisar del mismo episodio.</p>}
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
      {visited.has('reports') && <div id="module-panel-reports" role="tabpanel" aria-labelledby="module-tab-reports" hidden={!reportsPageActive}><ErrorBoundary resetKey={reportsPageActive} label="Reportería histórica"><Suspense fallback={<LoadingView label="Cargando reportería histórica…" />}><HistoricalReportsModule active={reportsPageActive} /></Suspense></ErrorBoundary></div>}
      {visited.has('largeCandles') && <div id="module-panel-largeCandles" role="tabpanel" aria-labelledby="module-tab-largeCandles" hidden={!largeCandlesActive}><ErrorBoundary resetKey={largeCandlesActive} label="Velas grandes"><Suspense fallback={<LoadingView label="Cargando Velas grandes…" />}><LargeCandlesModule active={largeCandlesActive} /></Suspense></ErrorBoundary></div>}
      {visited.has('markets') && <div id="module-panel-markets" role="tabpanel" aria-labelledby="module-tab-markets" hidden={!marketsActive}><ErrorBoundary resetKey={marketsActive} label="Mercados abiertos"><Suspense fallback={<LoadingView label="Cargando Mercados abiertos…" />}><OpenMarketsDashboard active={marketsActive} pins={pins} togglePin={togglePin} onDeliverAlert={deliverOpenMarketsAlert} /></Suspense></ErrorBoundary></div>}
      {visited.has('bstocks') && <div id="module-panel-bstocks" role="tabpanel" aria-labelledby="module-tab-bstocks" hidden={!bstocksActive}><ErrorBoundary resetKey={bstocksActive} label="bStocks"><Suspense fallback={<LoadingView label="Cargando bStocks…" />}><BStocksModule rangeSelection={rangeSelection} onRangeChange={setRangeSelection} onRisk={riskAlarm} onAlarm={specialAlarm} active={bstocksActive} coins={market.coins} now={market.now} pins={pins} togglePin={togglePin} /></Suspense></ErrorBoundary></div>}
      {visited.has('watch') && <div id="module-panel-watch" role="tabpanel" aria-labelledby="module-tab-watch" hidden={!watchActive}><ErrorBoundary resetKey={watchActive} label="Mi seguimiento"><Suspense fallback={<LoadingView label="Cargando Mi seguimiento…" />}><BStocksModule watchKind="stocks" title="Mi seguimiento · bStocks" rangeSelection={rangeSelection} onRangeChange={setRangeSelection} onRisk={riskAlarm} onAlarm={specialAlarm} watchSymbols={watchedBStocks} onWatchChange={next=>setWatchSymbols(mergeWatchList(watchedCrypto,next))} active={watchActive} coins={market.coins} now={market.now} pins={pins} togglePin={togglePin} /><BStocksModule watchKind="crypto" title="Mi seguimiento · criptomonedas" rangeSelection={rangeSelection} onRangeChange={setRangeSelection} onRisk={riskAlarm} onAlarm={specialAlarm} watchSymbols={watchedCrypto} onWatchChange={next=>setWatchSymbols(mergeWatchList(watchedBStocks,next))} active={watchActive} coins={market.coins} now={market.now} pins={pins} togglePin={togglePin} /></Suspense></ErrorBoundary></div>}
      {scannerActive && <ScannerWorkspace
        activeModule={activeModule} market={market} hasLoadedScanner={hasLoadedScanner} notice={notice}
        toolbar={{
          module: activeModule, filter, setFilter, pump, setPump, bottom, setBottom, opportunity, setOpportunity,
          paceModule, setPaceModule, view, setView, onRefresh: market.refresh, isRefreshing: market.loading, refreshDisabled: market.rateLimit.blocked,
          columns, setColumns, rangePeriod, setRangePeriod, lowColumns, setLowColumns,
          paceFilter, setPaceFilter, directionFilter, setDirectionFilter, stateFilter, setStateFilter, dropFilter, setDropFilter, momentumFilter, setMomentumFilter,
          onlyEarly, setOnlyEarly, onlyRedContext, setOnlyRedContext, onlyConfirmed, setOnlyConfirmed, onlyUnusual, setOnlyUnusual, onlyPinned, setOnlyPinned,
          confirmedCount, unusualCount, pinCount: activePins.length, showMetrics, setShowMetrics,
          confirmationEnabled, setConfirmationEnabled, weaknessAlerts, setWeaknessAlerts, movementEnabled, setMovementEnabled, unusualModes, setUnusualModes,
          alarms, onToggleAlarm: toggleAlarm, sort, onSort, onReorderNow: () => setOrderRevision(value => value + 1),
          freezeRows, setFreezeRows, rowsHeld, matchCount: uniqueMatchCount, retainedCount, starsOutside, progress: market.progress,
          onClearViewFilters: clearViewFilters,
        }}
        rowAlerts={rowAlerts} lowColumns={lowColumns} togglePin={togglePin} displayed={displayed} unusualVisible={unusualVisible}
        searchMiss={searchMiss} clearViewFilters={clearViewFilters} setSelected={setSelected}
        freezeRows={freezeRows} setFreezeRows={setFreezeRows} rowsHeld={rowsHeld} matchCount={uniqueMatchCount} retainedCount={retainedCount} starsOutside={starsOutside}
        unusualSort={unusualSort} onUnusualSort={onUnusualSort} sort={sort} onSort={onSort} view={view} showMetrics={showMetrics}
        columns={columns} rangePeriod={rangePeriod} customRange={customRange} rangeSelection={rangeSelection} setRangeSelection={setRangeSelection}
        riseBaseMinVolume={riseBaseMinVolume} setRiseBaseMinVolume={setRiseBaseMinVolume}
        setPointerInside={setPointerInside} setKeyboardInside={setKeyboardInside} setTouchUntil={setTouchUntil}
      />}
    </main>
    <StickyTableHeaders />
    {dialogsVisited && <ErrorBoundary resetKey={dialogsVisited} label="diálogos"><Suspense fallback={null}><AppDialogs
      activeModule={activeModule} timeframes={bottom.timeframes} selectedCoin={selectedCoin} selectedWhy={selectedWhy}
      onSimulate={snapshot => { setSimulatorSnapshot(snapshot); setPlannerOpen(true); }} onCloseDetail={() => setSelected(null)}
      settingsOpen={settingsOpen} onCloseSettings={() => setSettingsOpen(false)} sound={sound} setSound={setSound} coordinationAvailable={coordinationAvailable}
      notifications={notifications} setNotifications={setNotifications}
      historyOpen={historyOpen} onCloseHistory={() => setHistoryOpen(false)} alerts={history} currentCoins={market.coins}
      onClearHistory={() => { setHistory([]); setHistoryUnread(0); historyRef.current = []; }} onSelectCoin={c => setSelected(c.symbol)}
      plannerOpen={plannerOpen} onClosePlanner={() => setPlannerOpen(false)} simulatorSnapshot={simulatorSnapshot} simulatorLiveQuote={simulatorLiveQuote}
    /></Suspense></ErrorBoundary>}
  </div>;
}
