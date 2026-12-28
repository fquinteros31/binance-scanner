import { drawdowns, reboundLifecycle } from './drawdown';
import { atr, continuous, type StockAnalysis, type StockBars, type StockRow } from './analysis';
import { sampledBase, percentChange, type Candle } from '../utils/analysis';
import { unusualBaseline, readUnusual, type UnusualBaseline } from '../utils/unusual';
import type { ProcessedCoin } from '../types';

export const periods = ['5m','15m','30m','1h','2h','4h','8h','12h','24h','4d','7d','14d','Desde máximo 24h','Desde mínimo 24h'] as const;
export type StockPeriod = typeof periods[number];
const minutes = { '5m': 5, '15m': 15, '30m': 30, '1h': 60, '2h': 120, '4h': 240, '8h': 480, '12h': 720, '4d': 5760, '7d': 10080, '14d': 20160 };
const cache = new WeakMap<StockBars, { bucket: number; fast: Candle[]; samples: Array<[number, number]>; hourly: Array<[number, number]>; baseline: UnusualBaseline; atr?: number }>();
function prepared(bars: StockBars | undefined, now: number) {
  if (!bars) return { fast: [] as Candle[], samples: [] as Array<[number, number]>, hourly: [] as Array<[number, number]>, baseline: {} as UnusualBaseline, atr: undefined };
  const bucket = Math.floor(now / 300_000), saved = cache.get(bars);
  if (saved?.bucket === bucket) return saved;
  const fast = (bars.fast ?? []).filter(k => k.closeTime < now);
  const result = { bucket, fast, samples: fast.map(k => [k.closeTime, k.close] as [number,number]), hourly: bars.hourly.filter(k => k.closeTime < now).map(k => [k.closeTime,k.close] as [number,number]), baseline: unusualBaseline(fast, now, 'bstocks'), atr: atr(fast) };
  cache.set(bars, result); return result;
}
export function reboundReading(row: StockRow, context: StockAnalysis, now: number, feePct: number, profile: 'bstocks' | 'crypto' = 'bstocks') {
  const p = prepared(row.bars, now), price = row.quote?.price, q = row.quote;
  const changes: Partial<Record<StockPeriod, number>> = {};
  if (price) for (const [period, min] of Object.entries(minutes)) {
    const base = sampledBase(min >= 1440 ? p.hourly : p.samples, now, min, min >= 1440 ? 3_600_000 : 300_000);
    if (base) changes[period] = percentChange(price, base);
  }
  changes['24h'] = q?.change24h;
  if (price && q) { changes['Desde máximo 24h'] = percentChange(price, q.high24h); changes['Desde mínimo 24h'] = percentChange(price, q.low24h); }
  const rawCoin = { priceUpdatedAt: q?.at, analysisUpdatedAt: row.bars?.fetchedAt, analysisError: row.error, ...Object.fromEntries(['5m','15m','30m','1h','2h','4h'].map(s => [`priceChange${s}`, changes[s]])) } as ProcessedCoin;
  const unusual = readUnusual(rawCoin, profile === 'bstocks' ? p.baseline : unusualBaseline(p.fast, now), now, p.samples, profile);
  const last = p.fast.at(-1), previous = p.fast.at(-2), a = p.atr;
  const windows = drawdowns(row, now);
  // Prioritize substantial declines whose lows remain near the live price.
  const local = [...windows].sort((a,b) => b.fall/(1+Math.max(0,b.distance)*3) - a.fall/(1+Math.max(0,a.distance)*3) || a.minutes-b.minutes)[0];
  const lifecycle = reboundLifecycle(windows, local, a);
  const lifecycleBlocked = lifecycle.blocked;
  const selected = lifecycleBlocked && lifecycle.context ? lifecycle.context : local;
  const low = selected?.low, lowAt = selected?.lowAt, peakCandle = selected?.peak;
  const beforeLow = selected?.beforeLow ?? [], peak = peakCandle?.high;
  const fall = selected?.fall, distance = selected?.distance, lowPeriod = selected?.period;
  const atrPct = a && low ? a / low * 100 : undefined;
  const drop = fall !== undefined && fall >= Math.max(.6, (atrPct ?? Infinity) * 1.5);
  const descending = beforeLow.slice(-12), downShare = descending.length > 3 ? descending.slice(1).filter((k, i) => k.close < descending[i].close).length / (descending.length - 1) : 0;
  const kind = peakCandle && lowAt && lowAt - peakCandle.time <= 900_000 ? 'Caída rápida' : downShare >= .6 ? 'Caída constante' : 'Retroceso';
  const tick = row.tickSize && row.tickSize > 0 ? row.tickSize : undefined;
  const round = (n: number, up: boolean) => tick ? (up ? Math.ceil(n / tick - 1e-9) : Math.floor(n / tick + 1e-9)) * tick : n;
  const trigger = low && a ? round(low + Math.max(low * .002, a * .25), true) : undefined;
  const stop = low && a ? round(Math.max(0, low - Math.max(a * .1, (tick ?? 0) * 2)), false) : undefined;
  // A reference at 50% retracement of the observed decline, not guaranteed profit.
  const target = drop && peak && low ? round(low + (peak - low) * .5, false) : undefined;
  const purchase = trigger ? Math.max(trigger, row.book?.ask ?? price ?? trigger) : undefined;
  const f = Math.min(2, Math.max(0, feePct)) / 100;
  const risk = purchase && stop ? purchase * (1 + f) - stop * (1 - f) : undefined;
  const reward = purchase && target ? target * (1 - f) - purchase * (1 + f) : undefined;
  const rr = risk && risk > 0 && reward !== undefined ? reward / risk : undefined;
  const recoveredShare = peak && low && peak > low && price ? (price - low) / (peak - low) : undefined;
  const extended = !!(distance !== undefined && (distance > Math.min(2, Math.max(.6, (atrPct ?? 0) * 1.5)) || (recoveredShare ?? 0) > .5));
  const paceFresh = !!(row.pace?.updatedAt && now - row.pace.updatedAt <= (row.pace.closedMinute ? 120000 : 15000));
  const advancing = paceFresh && (row.pace?.net ?? 0) >= Math.max(.05, (atrPct ?? 0) * .1);
  const lifting = !!(price && trigger && price >= trigger && advancing && last && price > last.close);
  const buyers = last && last.quoteVolume > 0 ? last.buyQuoteVolume / last.quoteVolume * 100 : undefined;
  const closedRebound = !!(last && previous && lowAt && last.closeTime > lowAt && last.close > last.open && last.close > previous.close && last.low >= previous.low && last.close >= (trigger ?? Infinity) && (buyers ?? 0) >= 55);
  const validHistory = continuous(p.fast, 300_000, 55);
  const fresh = context.freshQuote && context.freshBook && !!(row.bars && now - row.bars.fetchedAt <= 180_000 && last && now - last.closeTime <= 360_000) && !row.error;
  const liquid = context.spread !== undefined && context.spread <= .3;
  const score = validHistory ? [drop, !!(price && trigger && price >= trigger), advancing, closedRebound, liquid].filter(Boolean).length * 20 : undefined;
  const reasons: string[] = [];
  if (lifecycleBlocked) reasons.push(lifecycle.context ? `Rebote ya desarrollado: llegó a +${lifecycle.context.maxRebound.toFixed(2)}% desde el mínimo de ${lifecycle.context.period}. El retroceso local de ${local!.fall.toFixed(2)}% no reinicia el rebote; nueva caída mínima de referencia ${lifecycle.resetRequired!.toFixed(2)}%.` : 'Retesteo: este mínimo ya tuvo una recuperación; volver cerca de él no reinicia un rebote temprano.');
  if (!row.trading || row.asset.conflict) reasons.push('Verificar identidad y disponibilidad Spot');
  if (!fresh || !validHistory) reasons.push('Esperar datos recientes y 55 velas continuas de 5 min');
  if (!drop) reasons.push('Sin caída previa suficiente (≥0,6% y ≥1,5 ATR)');
  if (!context.session.regular) reasons.push('Fuera de horario regular: menor respaldo del mercado subyacente');
  if (!liquid) reasons.push('Spread no verificado o >0,30%');
  if (!price || !trigger || price < trigger) reasons.push('Precio todavía bajo la entrada de recuperación');
  if (!lifting && !closedRebound) reasons.push('Esperar recuperación del nivel de entrada y avance observado');
  if (!paceFresh) reasons.push('Falta un minuto continuo de cotizaciones');
  if (paceFresh && !advancing) reasons.push('El último minuto aún no avanza lo suficiente');
  if (extended) reasons.push('Recuperación extendida: esperar otra oportunidad');
  if (!rr || rr < 1.2 || !stop || !price || price <= stop) reasons.push('Beneficio/riesgo neto inferior a 1,2 o niveles incompletos');
  const eligible = reasons.length === 0;
  const phase = !validHistory ? 'Midiendo caída' : lifecycleBlocked ? lifecycle.context ? 'Rebote ya desarrollado' : 'Retesteo del mínimo' : !drop ? 'Sin caída previa' : price && low && price <= low * 1.0001 ? 'Caída activa' : extended ? 'Rebote extendido' : closedRebound ? 'Rebote cerrado 5m' : lifting ? 'Recuperación temprana' : price && trigger && price >= trigger ? 'Rebote debilitado' : 'Esperar giro';
  const state = !row.trading ? 'No operable / verificando' : !fresh ? 'Actualizando' : lifecycleBlocked ? 'No perseguir' : eligible ? closedRebound ? 'Rebote confirmado 5m' : 'Entrada temprana · provisional' : !context.session.regular ? 'Fuera de sesión' : extended ? 'No perseguir' : 'Esperar';
  const priority = score === undefined ? undefined : lifecycleBlocked || !fresh || !row.trading || row.asset.conflict ? 0 : !drop ? 5 : extended ? 10 : eligible ? Math.min(100, (closedRebound ? 90 : 80) + score / 10) : Math.min(69, 20 + score * .4 + (lifting || closedRebound ? 9 : 0));
  return { lifecycleBlocked, lifecycle, local, priority, windows, lowPeriod, phase, state, eligible, provisional: eligible && !closedRebound, reasons, score, kind, fall, low, lowAt, distance, recoveredShare, trigger, stop, target, purchase, rr, atr: a, atrPct, buyers, closedRebound, extended, advancing, changes, unusual, fast: p.fast, fresh, paceFresh };
}
export type ReboundReading = ReturnType<typeof reboundReading>;
