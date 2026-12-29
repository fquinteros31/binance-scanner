import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { marketFeed } from '../services/marketFeed';
import { marketClient } from '../services/market';
import { RapidDropMonitor, type RapidDropEvent } from '../utils/rapidDrop';
import { RapidRiseMonitor, type RapidRiseEvent } from '../utils/rapidRise';
import type { RapidDropConfig } from '../components/RapidDropPanel';
import type { RapidRiseConfig } from '../components/RapidRisePanel';
import type { RapidDropGroup, RapidDropSettings } from './useScannerPreferences';
import type { DeliverAlert } from './alertEmitter';

type RapidRowAlert = { at: number; reason: string; kind: 'confirmation' | 'unusual' | 'movement' | 'risk' };

export function useRapidMonitors({
  coins, stockSymbols, marketsActive, reportsActive, cryptoOnlyScreen,
  rapidDropSettings, setRapidDropSettings, rapidRiseSettings, setRapidRiseSettings,
  deliverAlert, setRowAlerts,
}: {
  coins: Array<{ symbol: string; lastPrice: number; priceUpdatedAt?: number; rapidDropHistory?: Array<[number, number]> }>;
  stockSymbols: Set<string>;
  marketsActive: boolean;
  reportsActive: boolean;
  cryptoOnlyScreen: boolean;
  rapidDropSettings: RapidDropSettings;
  setRapidDropSettings: Dispatch<SetStateAction<RapidDropSettings>>;
  rapidRiseSettings: Record<RapidDropGroup, RapidRiseConfig>;
  setRapidRiseSettings: Dispatch<SetStateAction<Record<RapidDropGroup, RapidRiseConfig>>>;
  deliverAlert: DeliverAlert;
  setRowAlerts: Dispatch<SetStateAction<Record<string, RapidRowAlert>>>;
}) {
  const rapidDropSettingsRef = useRef(rapidDropSettings);
  const rapidDropMonitors = useRef({
    crypto: new RapidDropMonitor(rapidDropSettings.crypto.thresholdPct, rapidDropSettings.crypto.windowMinutes, rapidDropSettings.crypto.priorMaxPct, rapidDropSettings.crypto.priorMinutes),
    bstocks: new RapidDropMonitor(rapidDropSettings.bstocks.thresholdPct, rapidDropSettings.bstocks.windowMinutes, rapidDropSettings.bstocks.priorMaxPct, rapidDropSettings.bstocks.priorMinutes),
  });
  const [rapidDrops, setRapidDrops] = useState<Array<RapidDropEvent & { group: RapidDropGroup }>>([]);
  const rapidRiseSettingsRef = useRef(rapidRiseSettings);
  const rapidRiseMonitors = useRef({
    crypto: new RapidRiseMonitor(rapidRiseSettings.crypto.thresholdPct, rapidRiseSettings.crypto.windowMinutes, rapidRiseSettings.crypto.priorMaxPct, rapidRiseSettings.crypto.priorMinutes),
    bstocks: new RapidRiseMonitor(rapidRiseSettings.bstocks.thresholdPct, rapidRiseSettings.bstocks.windowMinutes, rapidRiseSettings.bstocks.priorMaxPct, rapidRiseSettings.bstocks.priorMinutes),
  });
  const [rapidRises, setRapidRises] = useState<Array<RapidRiseEvent & { group: RapidDropGroup }>>([]);
  const [rapidNow, setRapidNow] = useState(Date.now());

  const changeRapidRiseSetting = (group: RapidDropGroup, field: Exclude<keyof RapidRiseConfig, 'enabled'>, value: number) => {
    const previous = rapidRiseSettingsRef.current;
    if (previous[group][field] === value) return;
    const next = { ...previous, [group]: { ...previous[group], [field]: value } };
    rapidRiseSettingsRef.current = next;
    if (field !== 'retentionMinutes') rapidRiseMonitors.current[group] = new RapidRiseMonitor(next[group].thresholdPct, next[group].windowMinutes, next[group].priorMaxPct, next[group].priorMinutes);
    setRapidRiseSettings(next);
  };
  const toggleRapidRise = (group: RapidDropGroup, enabled: boolean) => {
    const previous = rapidRiseSettingsRef.current;
    if (previous[group].enabled === enabled) return;
    const next = { ...previous, [group]: { ...previous[group], enabled } };
    rapidRiseSettingsRef.current = next;
    rapidRiseMonitors.current[group] = new RapidRiseMonitor(next[group].thresholdPct, next[group].windowMinutes, next[group].priorMaxPct, next[group].priorMinutes);
    if (!enabled) setRapidRises(old => old.filter(event => event.group !== group));
    setRapidRiseSettings(next);
  };
  const changeRapidDropSetting = (group: RapidDropGroup, field: Exclude<keyof RapidDropConfig, 'enabled'>, value: number) => {
    const previous = rapidDropSettingsRef.current;
    if (previous[group][field] === value) return;
    const next = { ...previous, [group]: { ...previous[group], [field]: value } };
    rapidDropSettingsRef.current = next;
    if (field !== 'retentionMinutes') {
      rapidDropMonitors.current[group].configure(next[group].thresholdPct, next[group].windowMinutes, next[group].priorMaxPct, next[group].priorMinutes);
      setRapidDrops(old => old.filter(event => event.group !== group));
    }
    setRapidDropSettings(next);
  };
  const toggleRapidDrop = (group: RapidDropGroup, enabled: boolean) => {
    const previous = rapidDropSettingsRef.current;
    if (previous[group].enabled === enabled) return;
    const next = { ...previous, [group]: { ...previous[group], enabled } };
    rapidDropSettingsRef.current = next;
    rapidDropMonitors.current[group] = new RapidDropMonitor(next[group].thresholdPct, next[group].windowMinutes, next[group].priorMaxPct, next[group].priorMinutes);
    if (!enabled) setRapidDrops(old => old.filter(event => event.group !== group));
    setRapidDropSettings(next);
  };
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now(); setRapidNow(now);
      setRapidDrops(old => { const next = old.filter(event => now - event.at < rapidDropSettingsRef.current[event.group].retentionMinutes * 60000); return next.length === old.length ? old : next; });
      setRapidRises(old => { const next = old.filter(event => now - event.at < rapidRiseSettingsRef.current[event.group].retentionMinutes * 60000); return next.length === old.length ? old : next; });
    }, 5000);
    return () => clearInterval(timer);
  }, []);
  const onRapidDrop = (event: RapidDropEvent, group: RapidDropGroup) => {
    if (!rapidDropSettingsRef.current[group].enabled) return;
    const receivedAt = Date.now();
    setRapidNow(previous => Math.max(previous, receivedAt, event.at));
    const text = `${event.symbol} · caída rápida ${Math.abs(event.dropPct).toFixed(2)}% en ${event.seconds < 60 ? `${event.seconds} s` : `${Math.round(event.seconds / 60)} min`}${event.priorRisePct === undefined ? '' : ` · subida previa ${event.priorMinutes} min ${event.priorRisePct.toFixed(2)}%`}`;
    setRapidDrops(old => [{ ...event, group }, ...old.filter(item => item.symbol !== event.symbol || item.group !== group)].filter(item => Date.now() - item.at < rapidDropSettingsRef.current[item.group].retentionMinutes * 60000));
    setRowAlerts(old => ({ ...old, [event.symbol]: { at: Date.now(), reason: text, kind: 'risk' } }));
    deliverAlert({ family: 'rapid-drop', kind: 'drop', symbol: event.symbol }, { title: text, body: 'Caída observada en Binance Spot. La causa y un posible rebote no están confirmados.', tag: `rapid-drop-${event.symbol}`, history: { source: 'rapid-drop', sourceLabel: `Caídas rápidas · ${group === 'bstocks' ? 'bStocks' : 'Cripto'}`, kind: 'rapid-drop', symbol: event.symbol, observedAt: event.at, quoteAt: event.at, episode: `rapid-drop:${group}`, reasons: [{ code: 'rapid-drop', label: `Caída rápida ${Math.abs(event.dropPct).toFixed(2)}% en ${event.seconds < 60 ? `${event.seconds} s` : `${Math.round(event.seconds / 60)} min`}` }], priceAtTrigger: event.price, currentPrice: event.price, dropPercent: event.dropPct, highPrice24h: event.peakPrice } });
  };
  const rapidDropHandler = useRef(onRapidDrop); rapidDropHandler.current = onRapidDrop;
  const onRapidRise = (event: RapidRiseEvent, group: RapidDropGroup) => {
    if (!rapidRiseSettingsRef.current[group].enabled) return;
    const receivedAt = Date.now();
    setRapidNow(previous => Math.max(previous, receivedAt, event.at));
    const text = `${event.symbol} · subida rápida ${event.risePct.toFixed(2)}% en ${event.seconds < 60 ? `${event.seconds} s` : `${Math.round(event.seconds / 60)} min`}${event.priorRisePct === undefined ? '' : ` · subida previa ${event.priorMinutes} min ${event.priorRisePct.toFixed(2)}%`}`;
    setRapidRises(old => [{ ...event, group }, ...old.filter(item => item.symbol !== event.symbol || item.group !== group)].filter(item => Date.now() - item.at < rapidRiseSettingsRef.current[item.group].retentionMinutes * 60000));
    setRowAlerts(old => ({ ...old, [event.symbol]: { at: Date.now(), reason: text, kind: 'movement' } }));
    deliverAlert({ family: 'rapid-rise', kind: 'rise', symbol: event.symbol }, { title: text, body: 'Subida observada en Binance Spot tras un período de rango limitado. No confirma continuidad.', tag: `rapid-rise-${event.symbol}`, history: { source: 'rapid-rise', sourceLabel: `Subidas rápidas · ${group === 'bstocks' ? 'bStocks' : 'Cripto'}`, kind: 'rapid-rise', symbol: event.symbol, observedAt: event.at, quoteAt: event.at, episode: `rapid-rise:${group}`, reasons: [{ code: 'rapid-rise', label: `Subida rápida ${event.risePct.toFixed(2)}% en ${event.seconds < 60 ? `${event.seconds} s` : `${Math.round(event.seconds / 60)} min`}` }], priceAtTrigger: event.price, currentPrice: event.price, dropPercent: event.risePct } });
  };
  const rapidRiseHandler = useRef(onRapidRise); rapidRiseHandler.current = onRapidRise;
  useEffect(() => {
    if (marketsActive || reportsActive) return;
    const now = Date.now();
    for (const coin of coins) {
      const group: RapidDropGroup = stockSymbols.has(coin.symbol) ? 'bstocks' : 'crypto';
      if (cryptoOnlyScreen && group === 'bstocks') continue;
      const quote = { symbol: coin.symbol, price: coin.lastPrice, at: coin.priceUpdatedAt ?? 0 };
      if (rapidDropSettingsRef.current[group].enabled) { const event = rapidDropMonitors.current[group].update(quote, now, coin.rapidDropHistory); if (event) rapidDropHandler.current(event, group); }
      if (rapidRiseSettingsRef.current[group].enabled) { const event = rapidRiseMonitors.current[group].update(quote, now); if (event) rapidRiseHandler.current(event, group); }
    }
  }, [coins, marketsActive, reportsActive, stockSymbols, rapidDropSettings, cryptoOnlyScreen]);
  useEffect(() => {
    if (!marketsActive && !reportsActive) return;
    const controller = new AbortController(); let allowed = new Set<string>(stockSymbols);
    const observe = (symbol: string, price: number, at: number) => {
      const group: RapidDropGroup = stockSymbols.has(symbol) ? 'bstocks' : 'crypto', quote = { symbol, price, at }, now = Date.now();
      if (cryptoOnlyScreen && group === 'bstocks') return;
      if (rapidDropSettingsRef.current[group].enabled) { const event = rapidDropMonitors.current[group].update(quote, now); if (event) rapidDropHandler.current(event, group); }
      if (rapidRiseSettingsRef.current[group].enabled) { const event = rapidRiseMonitors.current[group].update(quote, now); if (event) rapidRiseHandler.current(event, group); }
    };
    void marketClient.symbols(controller.signal).then(symbols => { if (!controller.signal.aborted) allowed = symbols; }).catch(() => {});
    const unsubscribe = marketFeed.subscribe(items => { for (const item of items) if (allowed.has(item.symbol)) observe(item.symbol, +item.lastPrice, +item.closeTime); });
    return () => { controller.abort(); unsubscribe(); };
  }, [marketsActive, reportsActive, stockSymbols, cryptoOnlyScreen]);
  return { rapidDrops, rapidRises, rapidNow, changeRapidDropSetting, toggleRapidDrop, changeRapidRiseSetting, toggleRapidRise };
}
