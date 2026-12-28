import { bottomTimeframes } from '../types';
import type { BottomTimeframe, ScannerModule } from '../types';
import { closedCalculation } from './closedCalculation';

export const DAY = 86_400_000;
export type Candle = { time: number; closeTime: number; open: number; high: number; low: number; close: number; volume: number; quoteVolume: number; buyQuoteVolume: number };
export type Signal = { score?: number; risk?: number; status: 'insufficient' | 'waiting' | 'recovering' | 'weak'; reasons: string[]; updatedAt: number; rsi?: number; atr?: number; buyerRatio?: number; relativeVolume?: number; support?: number; resistance?: number; lastClose?: number; ema20?: number };
export type LowWindow = { low: number; time: number; start: number; days: number; complete: boolean; distance: number; broken: boolean };
export type LowHistory = { windows: Partial<Record<BottomTimeframe, LowWindow>>; updatedAt: number; dailySignal: Signal };

export function percentChange(price: number, base: number): number {
  return Number.isFinite(price) && Number.isFinite(base) && price > 0 && base > 0 ? (price / base - 1) * 100 : NaN;
}

function numericField(value: unknown): number {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return NaN;
  const text = value.trim();
  return text === '' ? NaN : Number(text);
}

// Invariantes de valores OHLC y volumen compartidas por velas de red y restauradas.
export function hasValidCandleValues(candle: Candle): boolean {
  if (!candle || typeof candle !== 'object') return false;
  const fields: Array<keyof Candle> = ['time', 'closeTime', 'open', 'high', 'low', 'close', 'volume', 'quoteVolume', 'buyQuoteVolume'];
  return fields.every(field => typeof candle[field] === 'number' && Number.isFinite(candle[field]))
    && candle.low > 0
    && candle.high >= Math.max(candle.open, candle.close, candle.low)
    && candle.low <= Math.min(candle.open, candle.close)
    && candle.volume >= 0 && candle.quoteVolume >= 0 && candle.buyQuoteVolume >= 0
    && candle.buyQuoteVolume <= candle.quoteVolume * 1.000001;
}

// Valida tiempos, alineación y duración esperada cuando se conoce el intervalo.
export function validateCandleTimes(candles: Candle[], intervalMs?: number): void {
  if (intervalMs !== undefined && (!Number.isSafeInteger(intervalMs) || intervalMs <= 0)) throw new Error('Intervalo de velas inválido');
  for (let i = 0; i < candles.length; i++) {
    const k = candles[i];
    if (!Number.isSafeInteger(k.time) || !Number.isSafeInteger(k.closeTime) || k.time < 0 || k.closeTime <= k.time) throw new Error('Tiempo de velas inválido');
    if (intervalMs !== undefined && (k.time % intervalMs !== 0 || k.closeTime !== k.time + intervalMs - 1)) throw new Error('Velas incompletas o incoherentes');
    if (i > 0 && k.time <= candles[i - 1].time) throw new Error('Velas duplicadas o desordenadas');
  }
}

export function parseCandles(raw: unknown, intervalMs?: number): Candle[] {
  if (!Array.isArray(raw)) throw new Error('Respuesta de velas inválida');
  const candles: Candle[] = raw.map(k => {
    // Proteger nulos, arreglos incompletos y campos vacíos antes de convertir a número.
    if (!Array.isArray(k)) throw new Error('Velas incompletas o incoherentes');
    const values = [0, 1, 2, 3, 4, 5, 6, 7, 10].map(index => numericField(k[index]));
    if (values.some(value => !Number.isFinite(value))) throw new Error('Velas incompletas o incoherentes');
    return {
      time: values[0], open: values[1], high: values[2], low: values[3], close: values[4],
      volume: values[5], closeTime: values[6], quoteVolume: values[7], buyQuoteVolume: values[8],
    };
  });
  if (candles.some(k => !hasValidCandleValues(k))) throw new Error('Velas incompletas o incoherentes');
  validateCandleTimes(candles, intervalMs);
  return candles;
}

// Last known close at/before the target; never use a future close or synthesize a base.
export function rollingBase(candles: Candle[], now: number, minutes: number, resolutionMs: number): number | undefined {
  const target = now - minutes * 60_000;
  const candle = [...candles].reverse().find(k => k.closeTime <= target);
  return candle && target - candle.closeTime <= resolutionMs ? candle.close : undefined;
}

export function sampledBase(samples: Array<[number, number]>, now: number, minutes: number, resolutionMs: number): number | undefined {
  const target = now - minutes * 60_000;
  let left = 0, right = samples.length - 1, found = -1;
  while (left <= right) { const mid = (left + right) >>> 1; if (samples[mid][0] <= target) { found = mid; left = mid + 1; } else right = mid - 1; }
  return found >= 0 && target - samples[found][0] <= resolutionMs ? samples[found][1] : undefined;
}

export function rsiWilder(closes: number[], period = 14): number | undefined {
  if (closes.length <= period || closes.some(p => !Number.isFinite(p) || p <= 0)) return undefined;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) { const d = closes[i] - closes[i - 1]; gain += Math.max(0, d) / period; loss += Math.max(0, -d) / period; }
  for (let i = period + 1; i < closes.length; i++) { const d = closes[i] - closes[i - 1]; gain = (gain * (period - 1) + Math.max(0, d)) / period; loss = (loss * (period - 1) + Math.max(0, -d)) / period; }
  return loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
}

function ema(values: number[], period: number) {
  let result = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (const value of values.slice(period)) result += 2 / (period + 1) * (value - result);
  return result;
}

// Rules are deliberately named scores, not calibrated probabilities.
export function evaluateSignal(candles: Candle[], now: number, module: ScannerModule, resolutionMs = 300_000): Signal {
  const closed = candles.filter(k => k.closeTime < now);
  const unavailable: Signal = { status: 'insufficient', reasons: ['Faltan velas cerradas recientes y continuas'], updatedAt: now };
  if (closed.length < 55) return unavailable;
  const sample = closed.slice(-55), last = sample.at(-1)!;
  if (now - last.closeTime > resolutionMs * 2 || sample.some((k, i) => i > 0 && k.time - sample[i - 1].time !== resolutionMs)) return unavailable;
  return closedCalculation(closed,`signal:${module}:${resolutionMs}`,()=>calculateClosedSignal(closed,module,unavailable));
}

function calculateClosedSignal(closed: Candle[], module: ScannerModule, unavailable: Signal): Signal {
  const sample=closed.slice(-55),last=sample.at(-1)!;
  const closes = closed.map(k => k.close), e20 = ema(closes, 20), e50 = ema(closes, 50);
  const rsi = rsiWilder(closes)!;
  const previous = sample.slice(-21, -1), recent = sample.slice(-3);
  const meanVolume = previous.reduce((sum, k) => sum + k.quoteVolume, 0) / previous.length;
  const totalQuote = recent.reduce((sum, k) => sum + k.quoteVolume, 0);
  if (meanVolume <= 0 || totalQuote <= 0) return { ...unavailable, reasons: ['Volumen insuficiente para evaluar presión compradora'] };
  const buyerRatio = recent.reduce((sum, k) => sum + k.buyQuoteVolume, 0) / totalQuote * 100;
  const relativeVolume = last.quoteVolume / meanVolume;
  const trs = closed.slice(1).map((k, i) => Math.max(k.high - k.low, Math.abs(k.high - closed[i].close), Math.abs(k.low - closed[i].close)));
  let atr = trs.slice(0, 14).reduce((a, b) => a + b, 0) / 14;
  for (const tr of trs.slice(14)) atr = (atr * 13 + tr) / 14;
  const support = Math.min(...previous.map(k => k.low)), resistance = Math.max(...previous.map(k => k.high));
  const higherLows = recent[2].low > recent[1].low && recent[1].low > recent[0].low;
  const positiveCloses = recent[2].close > recent[1].close && recent[1].close > recent[0].close;
  const reasons: string[] = [];
  let score = 0, risk = 0;
  if (last.close > e20) { score += 20; reasons.push('Cierre sobre EMA20'); } else { risk += 20; reasons.push('Precio bajo EMA20'); }
  if (e20 > e50) { score += 15; reasons.push('EMA20 sobre EMA50'); } else { risk += 15; reasons.push('Tendencia de fondo bajista'); }
  if (higherLows && positiveCloses) { score += 20; reasons.push('Tres velas con mínimos y cierres crecientes'); } else reasons.push('Estructura de giro aún sin confirmar');
  if (buyerRatio >= 55) { score += 15; reasons.push('Compras agresivas dominan las últimas tres velas'); }
  if (buyerRatio < 45) { risk += 20; reasons.push('Predominan ventas agresivas'); }
  if (relativeVolume >= 1.2 && last.close > last.open) { score += 15; reasons.push('Vela alcista con volumen sobre la media'); }
  if (relativeVolume < 0.5) { risk += 10; reasons.push('Participación de volumen débil'); }
  if (rsi >= 40 && rsi <= 68) score += 10;
  if (rsi < 30) { risk += 15; reasons.push('Sobreventa: por sí sola no confirma rebote'); }
  if (rsi > 75 || (atr > 0 && last.close - e20 > 3 * atr)) { risk += 20; reasons.push('Movimiento extendido; posible agotamiento'); }
  if (last.close > resistance) { score += 5; reasons.push('Ruptura de resistencia en cierre'); }
  if (last.close < support) { risk += 30; reasons.push('Cierre rompe soporte reciente'); }
  // A bounce without improving structure is not a confirmed reversal.
  if (!positiveCloses || last.close <= e20) score = Math.min(score, 55);
  if (module === 'bottoms' && last.low <= support) { risk += 10; reasons.push('Nuevo test del mínimo; esperar estabilización'); }
  risk = Math.min(100, risk);
  return { score, risk, status: risk >= 60 ? 'weak' : score >= 65 ? 'recovering' : 'waiting', reasons, updatedAt: last.closeTime, rsi, atr, buyerRatio, relativeVolume, support, resistance, lastClose: last.close, ema20: e20 };
}

export function calendarStart(now: number, months: number): number {
  const date = new Date(now), day = date.getUTCDate();
  date.setUTCDate(1); date.setUTCMonth(date.getUTCMonth() - months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay)); date.setUTCHours(0, 0, 0, 0);
  return date.getTime();
}

export function historicalLows(candles: Candle[], price: number, now: number): LowHistory {
  const windows: LowHistory['windows'] = {};
  for (const tf of bottomTimeframes) {
    const start = tf==='14d'?Math.floor(now/DAY)*DAY-13*DAY:calendarStart(now,Number(tf.slice(0,-1))), period = candles.filter(k => k.time >= start && k.time <= now);
    if (!period.length) continue;
    const lowest = period.reduce((a, b) => b.low < a.low ? b : a);
    const complete = period[0].time === start && period.at(-1)!.time === Math.floor(now / DAY) * DAY && period.every((k, i) => i === 0 || k.time - period[i - 1].time === DAY);
    const broken = price < lowest.low;
    const low = Math.min(price, lowest.low);
    windows[tf] = { low, time: broken ? now : lowest.time, start, days: period.length, complete, distance: percentChange(price, low), broken };
  }
  return { windows, updatedAt: now, dailySignal: evaluateSignal(candles, now, 'bottoms', DAY) };
}

export function matchingLows(history: LowHistory | undefined, timeframes: BottomTimeframe[], maxDistance: number): BottomTimeframe[] {
  if (!history || !Number.isFinite(maxDistance) || maxDistance < 0) return [];
  return timeframes.filter(tf => { const w = history.windows[tf]; return w?.complete && Number.isFinite(w.distance) && w.distance >= 0 && w.distance <= maxDistance + 1e-10; });
}
