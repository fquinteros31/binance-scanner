import { percentChange, rollingBase, rsiWilder, type Candle } from '../utils/analysis';
import { usSession } from './session';
import type { BStock } from './catalog';
import type { Pace } from '../utils/pace';
import type { Momentum } from '../utils/momentum';
import { closedCalculation } from '../utils/closedCalculation';

export type StockBars = { fast?: Candle[]; intraday: Candle[]; hourly: Candle[]; daily: Candle[]; fetchedAt: number };
export type StockQuote = { price: number; change24h: number; high24h: number; low24h: number; volume24h: number; at: number };
export type StockBook = { bid: number; ask: number; bidQty: number; askQty: number; at: number };
export type StockRow = { asset: BStock; trading?: boolean; quote?: StockQuote; book?: StockBook; bars?: StockBars; error?: string; tickSize?: number; pace?: Pace; momentum?: Momentum; observedLow?: { price: number; at: number }; watchCandles?: Candle[]; watchFetchedAt?: number };
export const policy = { maxSpread: 0.3, minRvol: 1.3, minRR: 1.5, maxExtensionATR: 1, maxQuoteAge: 30_000, maxBookAge: 30_000, maxAnalysisAge: 180_000 };
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
const pct = (a?: number, b?: number) => a && b ? percentChange(a, b) : undefined;
export function ema(v: number[], n: number): number | undefined {
  if (v.length < n) return undefined;
  let e = sum(v.slice(0, n)) / n;
  for (const x of v.slice(n)) e += 2 / (n + 1) * (x - e);
  return e;
}
export function atr(v: Candle[]) {
  if (v.length < 15) return undefined;
  const tr = v.slice(1).map((k, i) => Math.max(k.high - k.low, Math.abs(k.high - v[i].close), Math.abs(k.low - v[i].close)));
  let value = sum(tr.slice(0, 14)) / 14;
  for (const x of tr.slice(14)) value = (value * 13 + x) / 14;
  return value;
}
export function continuous(bars: Candle[], size: number, count: number) {
  const v = bars.slice(-count);
  return v.length >= count && v.every((k, i) => k.closeTime === k.time + size - 1 && (!i || k.time - v[i - 1].time === size));
}
function sessionData(bars: Candle[], now: number) {
  const today = usSession(now), tagged = bars.map(k => ({ k, s: usSession(k.time) })).filter(x => x.s.regular);
  const dates = [...new Set(tagged.map(x => x.s.date))].sort();
  const date = dates.at(-1);
  const current = tagged.filter(x => x.s.date === date).map(x => x.k);
  const completeStart = current.length > 0 && usSession(current[0].time).minute === 570 && continuous(current, 900_000, current.length);
  const volume = sum(current.map(k => k.volume));
  const previousDate = dates.filter(d => d < today.date).at(-1);
  const previous = tagged.filter(x => x.s.date === previousDate).map(x => x.k);
  const previousComplete = previous.length > 0 && usSession(previous[0].time).minute === 570 && usSession(previous.at(-1)!.time).minute + 15 === usSession(previous[0].time).closeMinute && continuous(previous, 900_000, previous.length);
  const opening = tagged.find(x => x.s.date === today.date && x.s.minute === 570)?.k;
  const last = bars.at(-1), slot = last ? usSession(last.time) : undefined;
  // Same 15-minute slot on previous regular sessions, never an overnight baseline.
  const peers = slot?.regular ? tagged.filter(x => x.s.date < slot.date && x.s.minute === slot.minute).slice(-8).map(x => x.k.quoteVolume) : [];
  const average = peers.length >= 3 ? sum(peers) / peers.length : 0;
  return { date, isToday: date === today.date, vwap: completeStart && volume > 0 ? sum(current.map(k => k.quoteVolume)) / volume : undefined,
    high: completeStart ? Math.max(...current.map(k => k.high)) : undefined, low: completeStart ? Math.min(...current.map(k => k.low)) : undefined,
    previousDate, previousHigh: previousComplete ? Math.max(...previous.map(k => k.high)) : undefined, previousLow: previousComplete ? Math.min(...previous.map(k => k.low)) : undefined,
    previousClose: previousComplete ? previous.at(-1)!.close : undefined, gap: previousComplete && opening ? pct(opening.open, previous.at(-1)!.close) : undefined,
    rvol: average > 0 && last ? last.quoteVolume / average : undefined, volumeSessions: peers.length };
}
function sessionBehavior(bars:Candle[]){
  const grouped=new Map<string,Candle[]>();
  for(const k of bars){const s=usSession(k.time);if(!s.regular)continue;const list=grouped.get(s.date)??[];list.push(k);grouped.set(s.date,list);}
  const days=[...grouped.entries()].sort(([a],[b])=>a.localeCompare(b)).slice(-12).map(([date,v])=>{const net=(v.at(-1)!.close/v[0].open-1)*100,high=Math.max(...v.map(k=>k.high)),low=Math.min(...v.map(k=>k.low)),range=(high/low-1)*100;return {date,net,range,unstable:Math.abs(net)<Math.max(.2,range*.25)};});
  const last=days.at(-1);if(!last)return {days:[],streak:0,direction:'Sin datos' as const};
  const sign=last.unstable?0:last.net>.2?1:last.net<-.2?-1:0;let streak=0;if(sign)for(let i=days.length-1;i>=0;i--){const d=days[i],s=d.unstable?0:d.net>.2?1:d.net<-.2?-1:0;if(s!==sign)break;streak++;}
  return {days,latest:last,streak,direction:(last.unstable?'Inestable':sign>0?'Subiendo':sign<0?'Bajando':'Indefinido') as 'Inestable'|'Subiendo'|'Bajando'|'Indefinido'};
}
export function analyzeStock(row: StockRow, now: number, feePct = 0.1) {
  const q = row.quote, book = row.book, session = usSession(now);
  const bars = row.bars?.intraday.filter(k => k.closeTime < now) ?? [], hourly = row.bars?.hourly.filter(k => k.closeTime < now) ?? [], daily = row.bars?.daily.filter(k => k.closeTime < now) ?? [];
  const last = bars.at(-1), price = q?.price, closes = bars.map(k => k.close);
  const [e20,e50] = closedCalculation(hourly,'hourly-ema',()=>[ema(hourly.map(k=>k.close),20),ema(hourly.map(k=>k.close),50)]);
  const dailyEma = closedCalculation(daily,'daily-ema',()=>ema(daily.map(k=>k.close),20));
  const a = closedCalculation(bars,'atr',()=>atr(bars)), rsi = closedCalculation(bars,'rsi',()=>rsiWilder(closes));
  const sessions = {...closedCalculation(bars,`sessions:${session.date}`,()=>sessionData(bars,now))};
  const behavior=closedCalculation(bars,'session-behavior',()=>sessionBehavior(bars));
  const spread = book && book.bid > 0 && book.ask >= book.bid ? (book.ask - book.bid) / ((book.ask + book.bid) / 2) * 100 : undefined;
  const recent = bars.slice(-13, -1);
  const resistance = recent.length === 12 ? Math.max(...recent.map(k => k.high)) : undefined;
  const support = bars.length >= 8 ? Math.min(...bars.slice(-8).map(k => k.low)) : undefined;
  const tick = row.tickSize && row.tickSize > 0 ? row.tickSize : undefined;
  const round = (n: number, up: boolean) => tick ? (up ? Math.ceil(n / tick - 1e-9) : Math.floor(n / tick + 1e-9)) * tick : n;
  const entry = resistance && a ? round(resistance + a * 0.1, true) : undefined;
  const stop = support && a && support > a * 0.1 ? round(support - a * 0.1, false) : undefined;
  // Target is an observed historical high, not a made-up multiple of risk.
  const purchase = entry ? Math.max(entry, book?.ask ?? price ?? entry) : undefined;
  const targets = [...hourly.slice(-120, -1), ...daily.slice(-20)].map(k => k.high).filter(v => purchase && v > purchase);
  const target = targets.length ? round(Math.min(...targets), false) : undefined;
  const cost = Math.max(0, Math.min(2, feePct)) / 100;
  const risk = purchase && stop ? purchase * (1 + cost) - stop * (1 - cost) : undefined;
  const reward = purchase && target ? target * (1 - cost) - purchase * (1 + cost) : undefined;
  const rr = risk && risk > 0 && reward !== undefined ? reward / risk : undefined;
  const up = e20 !== undefined && e50 !== undefined && e20 > e50 && (hourly.at(-1)?.close ?? 0) > e20;
  const breakout = !!(last && entry && last.close >= entry);
  const buyers = last && last.quoteVolume > 0 ? last.buyQuoteVolume / last.quoteVolume * 100 : undefined;
  const vwapUp = !!(last && sessions.isToday && sessions.vwap && last.close > sessions.vwap);
  const volumeUp = sessions.rvol !== undefined && sessions.rvol >= policy.minRvol;
  const strength = continuous(bars, 900_000, 55) && continuous(hourly, 3_600_000, 55) ? [up, breakout, vwapUp, volumeUp, (buyers ?? 0) >= 55].filter(Boolean).length * 20 : undefined;
  const freshQuote = !!(q && q.at <= now + 5000 && now - q.at <= policy.maxQuoteAge);
  const freshBook = !!(book && book.at <= now + 5000 && now - book.at <= policy.maxBookAge);
  const freshBars = !!(row.bars && now - row.bars.fetchedAt <= policy.maxAnalysisAge && last && now - last.closeTime <= 900_000 + 60_000 && hourly.at(-1) && now - hourly.at(-1)!.closeTime <= 3_600_000 + 60_000);
  const reasons: string[] = [];
  if (!row.trading) reasons.push(row.trading === false ? 'Par no disponible en Binance Spot USDT' : 'Verificando disponibilidad Spot');
  if (row.asset.conflict) reasons.push('Identidad del catálogo en conflicto');
  if (!freshQuote || !freshBook || !freshBars || row.error) reasons.push('Actualizar cotización, spread o velas antes de decidir');
  if (!session.regular) reasons.push('Esperar sesión regular de EE. UU.');
  if (strength === undefined) reasons.push('Falta historial continuo: 55 velas de 15 min y de 1 h');
  if (!up) reasons.push('Esperar tendencia alcista de 1 h (EMA20 > EMA50 y cierre > EMA20)');
  if (!breakout) reasons.push('Esperar cierre de 15 min sobre la entrada de ruptura');
  if (!vwapUp) reasons.push('Esperar cierre sobre VWAP de la sesión actual');
  if (!volumeUp) reasons.push(sessions.rvol === undefined ? 'Faltan 3 sesiones comparables de volumen' : 'Volumen insuficiente frente a la misma hora bursátil');
  if ((buyers ?? 0) < 55) reasons.push('Compras agresoras por debajo de 55%');
  if (spread === undefined || spread > policy.maxSpread) reasons.push('Spread no verificado o superior a 0,30%');
  if (!entry || !price || price < entry || !a || price - entry > a * policy.maxExtensionATR) reasons.push('Precio fuera de la zona: desde entrada hasta entrada + 1 ATR');
  if (!rr || rr < policy.minRR || !stop || !purchase || stop >= purchase) reasons.push('Sin objetivo estructural con beneficio/riesgo neto ≥ 1,5');
  const state = !row.trading ? 'No operable / verificando' : !freshQuote || !freshBook || !freshBars || row.error ? 'Actualizando' : reasons.length === 0 ? 'Configuración favorable' : !session.regular ? 'Fuera de sesión' : !up ? 'Esperar tendencia' : 'Esperar confirmación';
  return { state,behavior, favorable: reasons.length === 0, reasons, strength, session, sessions, spread, freshQuote, freshBook, freshBars, entry, stop, target, purchase, rr, support, resistance, atr: a, atrPct: pct((price ?? 0) + (a ?? 0), price), rsi, ema20h: e20, ema50h: e50, dailyEma20: dailyEma, trend: e20 && e50 ? up ? 'Alcista' : e20 < e50 ? 'Bajista' : 'Lateral' : undefined, buyers,
    change15m: pct(price, rollingBase(bars, now, 15, 900_000)), change1h: pct(price, rollingBase(bars, now, 60, 900_000)), closedAt: last?.closeTime, bars, hourly, daily };
}
export type StockAnalysis = ReturnType<typeof analyzeStock>;
