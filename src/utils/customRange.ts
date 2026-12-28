import { useEffect, useMemo, useRef, useState } from 'react';
import { marketClient } from '../services/market';
import type { Candle } from './analysis';
import { chileToUtc, validChileLocal } from '../historical/time';

export type RangeSelection = { version: 2; date: string; start: string; end: string; revision: number };
export type RangeCoverage = 'complete' | 'partial';
export type RangeBaseReading = { low: number; at: number; start: number; end: number; coverage: RangeCoverage };
export type RangeReading = RangeBaseReading & { distance?: number };
export type RangeCounts = { complete: number; partial: number; failed: number; pending: number };

const RANGE_SIZE = 5 * 60_000;
const EMPTY_SNAPSHOT: { key: string; readings: Record<string, RangeBaseReading>; failed: string[] } = { key: '', readings: {}, failed: [] };

export function rangeValidation(selection: RangeSelection): { times?: { start: number; end: number }; error?: string } {
  if (!selection || selection.version !== 2) return { error: 'La selección guardada usa un formato anterior; vuelve a pulsar Calcular rango para aplicarla en hora de Chile.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(selection.date)) return { error: 'Elige una fecha válida.' };
  if (!/^\d{2}:\d{2}$/.test(selection.start) || !/^\d{2}:\d{2}$/.test(selection.end)) return { error: 'Escribe horas válidas en formato HH:MM.' };
  if (!validChileLocal(selection.date, selection.start) || !validChileLocal(selection.date, selection.end)) return { error: 'La fecha u hora no existe en Chile (cambio de horario).' };
  const aligned = (time: string) => Number(time.slice(3, 5)) % 5 === 0;
  if (!aligned(selection.start) || !aligned(selection.end)) return { error: 'Solo se admiten horas alineadas con 5 min; no se redondea automáticamente.' };
  const start = chileToUtc(selection.date, selection.start), end = chileToUtc(selection.date, selection.end);
  if (!(end > start)) return { error: 'El fin debe ser posterior al inicio (intervalo [inicio, fin)).' };
  if (end - start > 24 * 3600_000) return { error: 'El rango no puede superar 24 horas.' };
  return { times: { start, end } };
}

export function rangeTimes(selection: RangeSelection) {
  return rangeValidation(selection).times;
}

export function rangeDistance(low: number, price?: number): number | undefined {
  return Number.isFinite(low) && low > 0 && price !== undefined && Number.isFinite(price) && price > 0 ? (price / low - 1) * 100 : undefined;
}

// Verifica continuidad entre la primera y la última vela cerrada, excluyendo la vela abierta
// y cualquier apertura fuera del intervalo semiabierto [start, end).
export function buildRangeReading(bars: Candle[], start: number, end: number, now: number): RangeBaseReading | undefined {
  if (!Number.isFinite(start) || !Number.isFinite(end) || !(end > start)) return undefined;
  const lastClosedBoundary = Math.floor((now - RANGE_SIZE) / RANGE_SIZE) * RANGE_SIZE + RANGE_SIZE;
  const effectiveEnd = Math.min(end, lastClosedBoundary);
  const expected = Math.max(0, Math.floor((effectiveEnd - start) / RANGE_SIZE));
  if (expected <= 0) return undefined;
  const byTime = new Map<number, Candle>();
  for (const bar of bars) {
    if (!bar || bar.time < start || bar.time >= effectiveEnd || bar.closeTime >= now) continue;
    if (bar.time % RANGE_SIZE !== 0 || bar.closeTime !== bar.time + RANGE_SIZE - 1) continue;
    byTime.set(bar.time, bar);
  }
  if (!byTime.size) return undefined;
  const closed = [...byTime.values()].sort((a, b) => a.time - b.time);
  let continuous = true;
  for (let i = 1; i < closed.length; i++) {
    if (closed[i].time - closed[i - 1].time !== RANGE_SIZE) { continuous = false; break; }
  }
  const complete = continuous && closed.length === expected && closed[0].time === start && closed[closed.length - 1].time === effectiveEnd - RANGE_SIZE;
  let low = Infinity, at = 0;
  for (const bar of closed) if (bar.low < low) { low = bar.low; at = bar.time; }
  return { low, at, start, end, coverage: complete ? 'complete' : 'partial' };
}

export function useCustomRange(active: boolean, symbols: string[], prices: Map<string, number>, selection: RangeSelection) {
  const [snapshot, setSnapshotState] = useState(EMPTY_SNAPSHOT);
  const snapshotRef = useRef(snapshot);
  const [status, setStatus] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);
  const setSnapshot = (next: typeof EMPTY_SNAPSHOT) => { snapshotRef.current = next; setSnapshotState(next); };
  const symbolKey = [...new Set(symbols)].sort().join(',');
  const validation = rangeValidation(selection);
  const currentKey = validation.times
    ? selection.revision > 0 ? `${selection.revision}:${validation.times.start}:${validation.times.end}` : `idle:${validation.times.start}:${validation.times.end}`
    : `invalid:${selection.revision}:${selection.date}:${selection.start}:${selection.end}`;

  useEffect(() => {
    if (!active) {
      if (snapshotRef.current.key !== '') setSnapshot(EMPTY_SNAPSHOT);
      setStatus('');
      return;
    }
    const checked = rangeValidation(selection);
    if (checked.error || !checked.times) {
      setSnapshot({ key: `invalid:${selection.revision}:${selection.date}:${selection.start}:${selection.end}`, readings: {}, failed: [] });
      setStatus(checked.error ?? 'El rango no es válido.');
      return;
    }
    if (selection.revision <= 0) {
      setSnapshot({ key: `idle:${checked.times.start}:${checked.times.end}`, readings: {}, failed: [] });
      setStatus('');
      return;
    }
    const times = checked.times, key = `${selection.revision}:${times.start}:${times.end}`;
    const same = snapshotRef.current.key === key;
    const base = same ? snapshotRef.current.readings : {};
    const previouslyFailed = new Set(same ? snapshotRef.current.failed : []);
    if (!same) setSnapshot({ key, readings: {}, failed: [] });
    const keys = symbolKey ? symbolKey.split(',') : [];
    const targets = keys.filter(symbol => !base[symbol]);
    const controller = new AbortController();
    const counts = () => {
      const current = snapshotRef.current;
      let complete = 0, partial = 0, failed = 0, pending = 0;
      for (const symbol of keys) {
        const reading = current.readings[symbol];
        if (reading) { if (reading.coverage === 'complete') complete++; else partial++; }
        else if (current.failed.includes(symbol)) failed++;
        else pending++;
      }
      return { complete, partial, failed, pending };
    };
    if (!keys.length) {
      setStatus('Rango calculado: 0 correctos, 0 parciales, 0 fallidos');
      return () => controller.abort();
    }
    if (!targets.length) {
      const current = counts();
      setStatus(`Rango calculado: ${current.complete} correctos, ${current.partial} parciales, ${current.failed} fallidos`);
      return () => controller.abort();
    }
    let done = 0;
    const showProgress = () => {
      const current = counts();
      setStatus(`Calculando ${done}/${targets.length} · ${current.complete} correctos, ${current.partial} parciales, ${current.failed} fallidos${current.pending ? ` · ${current.pending} pendientes` : ''}`);
    };
    showProgress();
    let cursor = 0;
    const worker = async () => {
      while (cursor < targets.length && !controller.signal.aborted) {
        const symbol = targets[cursor++];
        try {
          const bars = await marketClient.candlesRange(symbol, '5m', times.start, times.end - 1, controller.signal, previouslyFailed.has(symbol));
          if (controller.signal.aborted || snapshotRef.current.key !== key) return;
          const reading = buildRangeReading(bars, times.start, times.end, Date.now());
          const current = snapshotRef.current;
          if (reading) setSnapshot({ key, readings: { ...current.readings, [symbol]: reading }, failed: current.failed.filter(item => item !== symbol) });
          else if (!current.failed.includes(symbol)) setSnapshot({ key, readings: current.readings, failed: [...current.failed, symbol] });
        } catch {
          if (controller.signal.aborted || snapshotRef.current.key !== key) return;
          const current = snapshotRef.current;
          if (!current.failed.includes(symbol)) setSnapshot({ key, readings: current.readings, failed: [...current.failed, symbol] });
        } finally {
          if (!controller.signal.aborted && snapshotRef.current.key === key) { done++; showProgress(); }
        }
      }
    };
    void Promise.all(Array.from({ length: 3 }, () => worker())).then(() => {
      if (controller.signal.aborted || snapshotRef.current.key !== key) return;
      const current = counts();
      setStatus(`Rango calculado: ${current.complete} correctos, ${current.partial} parciales, ${current.failed} fallidos`);
    });
    return () => controller.abort();
  }, [active, selection.version, selection.revision, selection.date, selection.start, selection.end, symbolKey, retryNonce]);

  const visible = snapshot.key === currentKey ? snapshot : EMPTY_SNAPSHOT;
  const counts = useMemo<RangeCounts>(() => {
    const keys = symbolKey ? symbolKey.split(',') : [];
    let complete = 0, partial = 0, failed = 0, pending = 0;
    for (const symbol of keys) {
      const reading = visible.readings[symbol];
      if (reading) { if (reading.coverage === 'complete') complete++; else partial++; }
      else if (visible.failed.includes(symbol)) failed++;
      else pending++;
    }
    return { complete, partial, failed, pending };
  }, [visible, symbolKey]);
  const readings = useMemo(() => {
    const out: Record<string, RangeReading> = {};
    if (!validation.times) return out;
    for (const symbol of symbolKey ? symbolKey.split(',') : []) {
      const base = visible.readings[symbol];
      if (!base) continue;
      out[symbol] = { ...base, distance: rangeDistance(base.low, prices.get(symbol)) };
    }
    return out;
  }, [visible, symbolKey, prices, validation.times?.start, validation.times?.end]);

  return { readings, status, counts, retryFailed: () => setRetryNonce(value => value + 1) };
}
