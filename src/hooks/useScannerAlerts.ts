import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { AlertReason, AlertTrigger, BottomTimeframe, ProcessedCoin, ScannerModule, SoundConfig } from '../types';
import type { AlertHistoryInput } from '../utils/alertHistory';
import { entryPlan } from '../utils/entry';
import { ConfirmationAlerts } from '../utils/confirmationAlerts';
import { MovementAlerts } from '../utils/movementAlerts';
import { UnusualAlerts } from '../utils/unusualAlerts';
import { unusualForMode, type UnusualAlertMode } from '../utils/unusualMode';
import type { DeliverAlert } from './alertEmitter';
import { scannerModuleLabels, type BottomConfig } from './useScannerPreferences';
import type { Destination } from '../navigation';

export type RowAlert = { at: number; reason: string; kind: 'confirmation' | 'unusual' | 'movement' | 'risk' };
export type AlertNotice = { message: string; at: number; movement: boolean };

export function useScannerAlerts({
  destinationKind, activeModule, watchRows, coins, unusualUniverse, bottomTimeframes,
  confirmationEnabled, movementEnabled, unusualModes, moduleAlarmEnabled, soundRef,
  bstocksActive, watchActive, reportsActive, marketsActive, deliverAlert, setRowAlerts, setNotice,
}: {
  destinationKind: Destination['kind'];
  activeModule: ScannerModule;
  watchRows: ProcessedCoin[];
  coins: ProcessedCoin[];
  unusualUniverse: ProcessedCoin[];
  bottomTimeframes: BottomTimeframe[];
  confirmationEnabled: boolean;
  movementEnabled: boolean;
  unusualModes: Record<ScannerModule, UnusualAlertMode>;
  moduleAlarmEnabled: boolean;
  soundRef: MutableRefObject<SoundConfig>;
  bstocksActive: boolean;
  watchActive: boolean;
  reportsActive: boolean;
  marketsActive: boolean;
  deliverAlert: DeliverAlert;
  setRowAlerts: Dispatch<SetStateAction<Record<string, RowAlert>>>;
  setNotice: Dispatch<SetStateAction<AlertNotice | null>>;
}) {
  const confirmationTracker = useRef(new ConfirmationAlerts());
  const unusualTracker = useRef(new UnusualAlerts());
  const movementTracker = useRef(new MovementAlerts());
  useEffect(() => {
    if (destinationKind !== 'scanner') {
      confirmationTracker.current = new ConfirmationAlerts();
      unusualTracker.current = new UnusualAlerts();
      movementTracker.current = new MovementAlerts();
    }
  }, [destinationKind]);
  useEffect(() => {
    if (bstocksActive || watchActive || reportsActive || marketsActive) return;
    // El reloj de presentación avanza cada segundo; una cotización recién recibida puede ser más nueva.
    const observedAt = Date.now();
    const watched = new Set(watchRows.map(c => c.symbol));
    const liveRows = coins.filter(c => watched.has(c.symbol));
    const observations = (activeModule === 'opportunities' ? unusualUniverse : liveRows).map(c => {
      const plan = entryPlan(c, activeModule, bottomTimeframes, observedAt);
      return { symbol: c.symbol, confirmed: plan.confirmed, available: plan.state !== 'unavailable', priceTime: c.priceUpdatedAt ?? 0, candleTime: c.technical?.updatedAt ?? 0 };
    });
    const confirmed = new Set(confirmationTracker.current.update(JSON.stringify([activeModule, [...bottomTimeframes].sort()]), observations, observedAt));
    // El detector de movimiento usa la lectura observada (últimos 60 s), nunca el minuto cerrado ni la memoria visual.
    const moving = new Set(movementTracker.current.update(activeModule, liveRows.map(c => ({ symbol: c.symbol, pace: c.observedPace })), observedAt));
    const unusualMode = unusualModes[activeModule];
    const unusualRows = unusualUniverse.map(c => ({ ...c, unusual: unusualForMode(c.unusual, unusualMode) }));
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
        priceAtTrigger: c.lastPrice, currentPrice: c.lastPrice, entryReference: isConfirmed ? entryPlan(c, activeModule, bottomTimeframes, observedAt).levels[0]?.price : undefined,
        unusualWindows, movementRange: isMoving ? c.observedPace?.range : undefined, movementNet: isMoving ? c.observedPace?.net : undefined,
        dropPercent: c.priceChangePercent, dropMetric: '24hChange', highPrice24h: c.highPrice24h, lowPrice24h: c.lowPrice24h,
        volumeUSDT: c.quoteVolume24h, reboundPercent: c.reboundFromLowPercent, isNew: true,
      };
      return { kind, symbol: c.symbol, enabled, history, unusualWindows, movementRange: history.movementRange, movementNet: history.movementNet };
    });
    const enabled = events.filter(event => event.enabled);
    if (!enabled.length || !moduleAlarmEnabled) {
      for (const event of events) {
        const suppressedBy = event.enabled ? ['moduleAlarmOff'] : moduleAlarmEnabled ? ['kindDisabled'] : ['kindDisabled', 'moduleAlarmOff'];
        deliverAlert(
          { family: event.kind === 'confirmation' ? 'confirmation' : event.kind === 'unusual' ? 'unusual' : 'movement', module: activeModule, symbol: event.symbol },
          { recordOnly: suppressedBy, history: event.history },
        );
      }
      return;
    }
    const hasConfirmation = enabled.some(e => e.kind === 'confirmation' && confirmationEnabled);
    const describe = (e: typeof events[number]) => e.kind === 'confirmation' && confirmationEnabled ? `Entrada confirmada: ${e.symbol}` : e.unusualWindows?.length ? `Movimiento inusual: ${e.symbol} · ${e.unusualWindows.map(w => `${w.period} ${w.change >= 0 ? '+' : ''}${w.change.toFixed(2)}%${w.context ? ' · ' + w.context.label : ''}`).join(' · ')}` : `Movimiento observado · últimos 60 s: ${e.symbol} · rango ${e.movementRange!.toFixed(2)}% · ${Math.abs(e.movementNet ?? 0) < 0.02 ? 'oscilando' : e.movementNet! > 0 ? 'subiendo' : 'bajando'}`;
    setRowAlerts(previous => { const next = { ...previous }; for (const symbol in next) if (observedAt - next[symbol].at >= 20000) delete next[symbol]; for (const event of enabled) next[event.symbol] = { at: observedAt, reason: describe(event), kind: event.kind === 'confirmation' ? 'confirmation' : event.unusualWindows?.length ? 'unusual' : 'movement' }; return next; });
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
  }, [watchRows, coins, unusualUniverse, activeModule, bottomTimeframes, confirmationEnabled, movementEnabled, unusualModes, deliverAlert, moduleAlarmEnabled, bstocksActive, watchActive, reportsActive, marketsActive, soundRef, setRowAlerts, setNotice]);
  return { confirmationTracker, unusualTracker, movementTracker };
}
