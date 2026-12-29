import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { formatPrice } from '../utils/binance';
import { parseSimulatorDrafts, simulateSpot, type SimulatorDraftKey, type SimulatorDrafts, type SimulatorValues } from '../utils/simulation';
import { tradeJournal } from '../utils/tradeJournal';
import { asRecord, pickString, readPreference, writePreference } from '../services/preferences';
import { Dialog } from './ui/Dialog';

export type SimulatorSnapshot = { symbol: string; price: number; at: number };
const STORAGE_KEY = 'scanner_simulator_drafts_v1';
const defaults: SimulatorDrafts = { investment: '500', entry: '100', gain: '10', loss: '5', cost: '0.2' };
function loadDrafts(): SimulatorDrafts {
  return readPreference(STORAGE_KEY, value => { const raw = asRecord(value); return raw ? Object.fromEntries(Object.keys(defaults).map(key => [key, pickString(raw[key], defaults[key as SimulatorDraftKey])])) as SimulatorDrafts : undefined; }, defaults);
}

export function OrderSimulatorModal({ isOpen, onClose, snapshot, currentQuote }: { isOpen: boolean; onClose: () => void; snapshot?: SimulatorSnapshot | null; currentQuote?: { price: number; at: number } | null }) {
  const [drafts, setDrafts] = useState<SimulatorDrafts>(loadDrafts);
  const journalFee = useSyncExternalStore(tradeJournal.subscribe, () => tradeJournal.fee);
  const parsed = parseSimulatorDrafts(drafts);
  const lastValid = useRef<SimulatorValues>(parsed.values ?? { investment: 500, entry: 100, gainPercent: 10, lossPercent: 5, costPercent: 0.2 });
  if (parsed.values) lastValid.current = parsed.values;
  const result = simulateSpot(lastValid.current.investment, lastValid.current.entry, lastValid.current.gainPercent, lastValid.current.lossPercent, lastValid.current.costPercent);
  const fields: { key: SimulatorDraftKey; label: string; unit: string; help: string }[] = [
    { key: 'investment', label: 'Capital USDT', unit: 'USDT', help: 'Importe máximo dispuesto para la operación simulada.' },
    { key: 'entry', label: 'Precio de entrada USDT', unit: 'USDT', help: 'Debe ser mayor que cero. No se mueve al cambiar la cotización si lo escribes o lo fijas como instantánea.' },
    { key: 'gain', label: 'Objetivo de subida %', unit: '%', help: 'Se expresa en puntos porcentuales: 10 equivale a +10 %.' },
    { key: 'loss', label: 'Distancia al stop %', unit: '%', help: 'Mayor que 0 y menor que 100 %. 5 equivale a −5 %.' },
    { key: 'cost', label: 'Coste por operación %', unit: '%', help: 'Comisión y deslizamiento estimados del simulador; 2 equivale a 2 %, no a 0,02 %. No es la comisión del diario de señales.' },
  ];
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingDrafts = useRef<SimulatorDrafts | null>(null);
  // Los borradores de texto se guardan con retardo; al cerrar o salir se vuelca el último cambio pendiente.
  function flushDrafts() {
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    const pending = pendingDrafts.current;
    pendingDrafts.current = null;
    if (pending) writePreference(STORAGE_KEY, pending);
  }
  function scheduleDrafts(next: SimulatorDrafts) {
    pendingDrafts.current = next;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { saveTimer.current = null; const pending = pendingDrafts.current; pendingDrafts.current = null; if (pending) writePreference(STORAGE_KEY, pending); }, 400);
  }
  useEffect(() => {
    const onPageHide = () => flushDrafts();
    window.addEventListener('pagehide', onPageHide);
    return () => { window.removeEventListener('pagehide', onPageHide); flushDrafts(); };
  }, []);
  const update = (key: SimulatorDraftKey, value: string) => {
    setDrafts(old => {
      const next = { ...old, [key]: value };
      scheduleDrafts(next);
      return next;
    });
  };
  const close = () => { flushDrafts(); onClose(); };
  // Al abrir desde una instantánea, el precio capturado queda fijo como entrada inicial hasta que el usuario decida cambiarlo.
  useEffect(() => {
    if (!isOpen || !snapshot || !(snapshot.price > 0) || !Number.isFinite(snapshot.price)) return;
    setDrafts(old => {
      const next = { ...old, entry: String(snapshot.price) };
      pendingDrafts.current = null;
      writePreference(STORAGE_KEY, next);
      return next;
    });
  }, [isOpen, snapshot?.symbol, snapshot?.price, snapshot?.at]);
  const validQuote = !!currentQuote && currentQuote.price > 0 && Number.isFinite(currentQuote.price);
  const useCurrentPrice = () => { if (validQuote && currentQuote) update('entry', String(currentQuote.price)); };
  return <Dialog
    open={isOpen}
    onClose={close}
    title="Simulador Spot"
    description="Escenario hipotético con precios elegidos por ti. Todos los importes están en USDT. Esta aplicación no envía órdenes ni necesita claves de Binance."
    width="lg"
    initialFocus="first-field"
  >
    <div className="space-y-3">
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-100 space-y-1" data-testid="simulator-scenario">
        <p className="font-semibold">Escenario hipotético · importes en USDT · sin ejecución real</p>
        {snapshot ? <>
          <p data-testid="simulator-snapshot">Instantánea: {snapshot.symbol} · precio {formatPrice(snapshot.price)} USDT · hora {new Date(snapshot.at).toLocaleString('es-CL')}. El precio de entrada no cambia mientras escribes.</p>
          {validQuote && currentQuote
            ? <button type="button" className="rounded border border-cyan-600 px-2 py-1 text-cyan-200" onClick={useCurrentPrice}>Usar precio actual ({formatPrice(currentQuote.price)} USDT)</button>
            : <p className="text-slate-400">Usar precio actual no disponible: no hay cotización válida y reciente para {snapshot.symbol}.</p>}
        </> : <p className="text-slate-400">Sin instantánea de moneda: escribe el precio de entrada manualmente o abre «Simular con este precio» desde el detalle de una moneda.</p>}
        <p className="text-slate-400">Coste del simulador: independiente de la comisión del diario de señales (actualmente {journalFee} % por lado).</p>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {fields.map(field => {
          const error = parsed.errors[field.key];
          const helpId = `sim-${field.key}-help`, errorId = `sim-${field.key}-error`;
          return <div key={field.key} className="min-w-0 space-y-1">
            <label htmlFor={`sim-${field.key}`} className="block text-xs text-slate-400">{field.label}</label>
            <div className="flex min-w-0 items-center gap-1.5">
              <input
                id={`sim-${field.key}`}
                type="text"
                inputMode="decimal"
                aria-label={field.label}
                aria-invalid={error ? true : undefined}
                aria-describedby={`${helpId}${error ? ` ${errorId}` : ''}`}
                value={drafts[field.key]}
                onChange={event => update(field.key, event.target.value)}
                className={`min-h-9 w-full min-w-0 rounded-lg border bg-slate-950 px-2 py-1.5 text-sm text-white ${error ? 'border-rose-400' : 'border-slate-700'}`}
              />
              <span className="shrink-0 text-xs text-slate-400" aria-hidden="true">{field.unit}</span>
            </div>
            <p id={helpId} className="text-xs text-slate-400">{field.help}</p>
            {error && <p id={errorId} className="text-xs text-rose-300">{error}</p>}
          </div>;
        })}
      </div>
    </div>
    {result
      ? <div className="mt-4 space-y-2 font-mono text-sm" data-testid="simulator-result">
          <p>Capital: {formatPrice(lastValid.current.investment)} USDT · Coste por lado/operación: {lastValid.current.costPercent} % · Entrada: {formatPrice(lastValid.current.entry)} USDT</p>
          <p data-testid="simulator-quantity">Unidades: {formatPrice(result.quantity)}</p>
          <p data-testid="simulator-target">Objetivo: {formatPrice(result.target)} USDT · Resultado neto al objetivo: {result.profit.toFixed(2)} USDT</p>
          <p data-testid="simulator-stop">Stop: {formatPrice(result.stop)} USDT · Pérdida al stop: {result.loss.toFixed(2)} USDT</p>
          <p data-testid="simulator-ratio">Beneficio/riesgo: {result.ratio?.toFixed(2) ?? '-'}</p>
        </div>
      : <p role="alert" className="mt-4 text-sm text-rose-300">Revisa los valores: entrada positiva, stop entre 0 y 100 %, costes entre 0 y 100 %.</p>}
    <p className="mt-4 text-xs text-slate-500">El coste estimado incluye comisión y deslizamiento en cada operación. No garantiza el precio de ejecución del stop ni que se alcance el objetivo. Los cálculos usan simulateSpot y no realizan llamadas de órdenes.</p>
  </Dialog>;
}
