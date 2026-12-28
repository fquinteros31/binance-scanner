import type { StockRow } from './analysis';
import type { Candle } from '../utils/analysis';
export const reboundWindows = { '15m': 15, '30m': 30, '1h': 60, '2h': 120, '4h': 240, '8h': 480, '12h': 720, '24h': 1440, '2d': 2880, '4d': 5760, '7d': 10080, '14d': 20160 };
export function drawdowns(row: StockRow, now: number) {
  const fast = (row.bars?.fast ?? []).filter(k => k.time <= now);
  const boundary = Math.ceil((fast[0]?.time ?? now) / 3600000) * 3600000;
  const hourly = (row.bars?.hourly ?? []).filter(k => k.closeTime < boundary);
  const all = [...hourly, ...fast.filter(k => k.time >= boundary)];
  return Object.entries(reboundWindows).flatMap(([period, minutes]) => {
    const start = now - minutes * 60000;
    const source = (minutes <= 1440 ? fast : all).filter(k => k.closeTime >= start && k.time <= now);
    if (!source.length || source[0].time > start || now - source.at(-1)!.closeTime > 300000 || source.some((k,i) => i > 0 && k.time > source[i-1].closeTime + 1)) return [];
    let peak: Candle | undefined, low: Candle | undefined, highBefore: Candle | undefined, fall = 0;
    for (const k of source) {
      // Same-candle high/low ordering is unknown, so never infer its drawdown.
      if (peak && k.low <= peak.high && (1-k.low/peak.high)*100 >= fall) { fall=(1-k.low/peak.high)*100; low=k; highBefore=peak; }
      if (!peak || k.high >= peak.high) peak=k;
    }
    if (!low || !highBefore || !row.quote) return [];
    let lowPrice=low.low, lowAt=low.time;
    if (row.observedLow && row.observedLow.at >= lowAt && now-row.observedLow.at <= 900000 && row.observedLow.price < lowPrice) { lowPrice=row.observedLow.price; lowAt=row.observedLow.at; }
    if (row.quote.price < lowPrice) { lowPrice=row.quote.price; lowAt=row.quote.at; }
    fall=(1-lowPrice/highBefore.high)*100;
    const distance=(row.quote.price/lowPrice-1)*100;
    // A high in the same candle as the low has unknown ordering. Only later
    // candles (and the current quote) can prove that a rebound already happened.
    const later = source.filter(k => k.time > lowAt);
    const highAfter = later.reduce<Candle | undefined>((best,k)=>!best || k.high >= best.high ? k : best, undefined);
    const reboundHigh = Math.max(lowPrice, row.quote.price, highAfter?.high ?? 0);
    const reboundHighAt = row.quote.price >= (highAfter?.high ?? 0) ? row.quote.at : highAfter!.time;
    const maxRebound = (reboundHigh/lowPrice-1)*100;
    return [{ period, minutes, low: lowPrice, lowAt, peak: highBefore, fall, distance, maxRebound, reboundHigh, reboundHighAt, beforeLow: source.filter(k=>k.closeTime<lowAt) }];
  });
}

export type Drawdown = ReturnType<typeof drawdowns>[number];
export function reboundLifecycle(windows: Drawdown[], local: Drawdown | undefined, atr?: number) {
  if (!local || !atr) return { blocked: false, retest: false, context: undefined as Drawdown | undefined, resetRequired: undefined as number | undefined, newLeg: false };
  // Broad context must contain a substantial decline AND an observed recovery.
  // It is not an age-only veto: a low can take days to begin recovering.
  const context = windows.filter(w => w.lowAt < local.lowAt && w.fall >= Math.max(3, 3*atr/w.low*100) && w.maxRebound >= Math.max(5, 3*atr/w.low*100))
    .sort((a,b)=>b.fall-a.fall || a.minutes-b.minutes)[0];
  const earlyLimit = Math.min(2, Math.max(.6, 1.5*atr/local.low*100));
  const recoveredPeakShare = (local.reboundHigh-local.low)/(local.peak.high-local.low);
  const retest = local.maxRebound > earlyLimit && local.distance <= earlyLimit && recoveredPeakShare > .5;
  const resetRequired = context ? Math.max(3, context.maxRebound*.35, 2*atr/local.low*100) : undefined;
  // A minor pullback cannot reset the old move. A new, material decline must
  // start after the earlier low and reach a later low after its recovery peak.
  const newLeg = !!(context && local.peak.time > context.lowAt && local.lowAt > context.reboundHighAt && local.fall >= resetRequired!);
  return { blocked: (!!context && !newLeg) || retest, retest, context, resetRequired, newLeg };
}
