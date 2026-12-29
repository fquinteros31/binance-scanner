import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeStock, type StockRow } from '../src/bstocks/analysis';
import { usSession } from '../src/bstocks/session';
import { parseCatalog, initialCatalog, catalogOriginLabel } from '../src/bstocks/catalog';
import { mergeWatchList, partitionWatchSymbols } from '../src/utils/watchLists';
import { stockReport } from '../src/bstocks/report';
import { usRegularWindow } from '../src/openMarkets/customForecast';
import type { Candle } from '../src/utils/analysis';
import { reboundReading, periods } from '../src/bstocks/rebound';
import { rollingLows, lowPeriods } from '../src/utils/rollingLows';
import { drawdowns } from '../src/bstocks/drawdown';
import { unusualBaseline, readUnusual } from '../src/utils/unusual';
import type { ProcessedCoin } from '../src/types';
const now = Date.parse('2026-09-14T16:01:00Z');
function candles(count: number, size: number, price = 100): Candle[] {
  const end = Math.floor(now / size) * size;
  return Array.from({ length: count }, (_, i) => { const time = end - (count - i) * size; return { time, closeTime: time + size - 1, open: price, close: price, high: price + 0.1, low: price - 0.1, volume: 10, quoteVolume: price * 10, buyQuoteVolume: price * 5 }; });
}
function fixture(): StockRow {
  const intraday = candles(1000, 900_000), hourly = candles(240, 3_600_000), daily = candles(120, 86_400_000, 110);
  hourly.forEach((k, i) => { const p = 98 + i * .005; Object.assign(k, { open: p, close: p, high: p + .1, low: p - .1 }); });
  hourly[200].high = 108;
  Object.assign(intraday.at(-1)!, { close: 100.15, high: 100.2, quoteVolume: 3000, volume: 3000 / 100.1, buyQuoteVolume: 2400 });
  return { asset: { symbol: 'TESTBUSDT', asset: 'TESTB', underlying: 'TEST', conflict: false }, trading: true, tickSize: .01, quote: { price: 100.15, change24h: .15, high24h: 101, low24h: 99, volume24h: 1e6, at: now }, book: { bid: 100.14, ask: 100.16, bidQty: 10, askQty: 10, at: now }, bars: { intraday, hourly, daily, fetchedAt: now } };
}
test('NYSE calendar handles DST, holidays, early closes, weekends and unknown years', () => {
  assert.equal(usSession(Date.parse('2026-03-06T14:30Z')).regular, true);
  assert.equal(usSession(Date.parse('2026-03-09T13:30Z')).regular, true);
  assert.equal(usSession(Date.parse('2026-07-03T15:00Z')).regular, false);
  assert.equal(usSession(Date.parse('2026-11-27T17:59Z')).regular, true);
  assert.equal(usSession(Date.parse('2026-11-27T18:00Z')).regular, false);
  assert.equal(usSession(Date.parse('2026-09-13T15:00Z')).regular, false);
  assert.equal(usSession(Date.parse('2029-09-14T15:00Z')).known, true);
});
test('catalog classification is explicit, deduplicated and conflicting metadata cannot confirm', () => {
  const row = { type: 3, cs: 'TESTBUSDT', ticker: 'TEST', multiplier: '1', contractAddress: '0x' + 'a'.repeat(40), chainId: '56' };
  assert.equal(parseCatalog([row, row]).length, 1);
  assert.equal(parseCatalog([row, { ...row, multiplier: '2' }])[0].conflict, true);
  assert.throws(() => parseCatalog([{ ...row, type: 1 }]));
  assert.ok(initialCatalog().assets.length > 10);
});
test('G02 catalog origin, conflicting duplicate identity and watch lists keep symbols apart', () => {
  const row = (cs: string, ticker: string, contract: string) => ({ type: 3, cs, ticker, multiplier: '1', contractAddress: contract, chainId: '56' });
  const a = row('AAAUSDT', 'AAA', '0x' + 'a'.repeat(40));
  const b = row('BBBUSDT', 'BBB', '0x' + 'b'.repeat(40));
  const parsed = parseCatalog([a, b, { ...a, contractAddress: '0x' + 'c'.repeat(40) }]);
  assert.equal(parsed.length, 2);
  const conflicted = parsed.find(item => item.symbol === 'AAAUSDT')!;
  const other = parsed.find(item => item.symbol === 'BBBUSDT')!;
  assert.equal(conflicted.conflict, true);
  assert.equal(conflicted.contract, undefined);
  assert.equal(conflicted.multiplier, undefined);
  assert.equal(other.conflict, false);
  assert.equal(other.underlying, 'BBB');
  assert.equal(other.contract, b.contractAddress);
  assert.equal(catalogOriginLabel({ assets: parsed, fetchedAt: 1, fallback: false, source: 'network' }), 'consulta en esta sesión');
  assert.equal(catalogOriginLabel({ assets: parsed, fetchedAt: 1, fallback: true, source: 'cache' }), 'caché local verificada');
  assert.equal(catalogOriginLabel({ assets: parsed, fetchedAt: 1, fallback: true }), 'copia incluida en la app');

  const first = partitionWatchSymbols(['AAAUSDT', 'BTCUSDT', 'AAAUSDT', 'bad'], new Set(['AAAUSDT']));
  assert.deepEqual(first, { stocks: ['AAAUSDT'], crypto: ['BTCUSDT'] });
  const moved = partitionWatchSymbols(['AAAUSDT', 'BTCUSDT'], new Set(['AAAUSDT', 'BTCUSDT']));
  assert.deepEqual(moved, { stocks: ['AAAUSDT', 'BTCUSDT'], crypto: [] });
  assert.deepEqual(mergeWatchList(['BTCUSDT'], ['AAAUSDT', 'NVDABUSDT']), ['BTCUSDT', 'AAAUSDT', 'NVDABUSDT']);
  assert.deepEqual(mergeWatchList(['BTCUSDT', 'AAAUSDT'], []), ['BTCUSDT', 'AAAUSDT']);
});
test('G02 general report bounds coverage, time and limitations', () => {
  const first = fixture();
  const second: StockRow = { ...fixture(), asset: { ...fixture().asset, symbol: 'TEST2USDT', asset: 'TEST2B', underlying: 'TEST2', conflict: true }, trading: false, error: 'offline' };
  const catalog = { assets: [first.asset, second.asset], fetchedAt: now - 1e6, fallback: true, source: 'cache' as const };
  const report = stockReport([first, second], catalog, now, .1);
  assert.match(report, /Cobertura: 2 activos; 1 con Spot verificado; 1 sin datos o no operables; 1 con conflicto de catálogo\./);
  assert.match(report, /origen: caché local verificada/);
  assert.match(report, /Exportado: 2026-09-14T16:01:00\.000Z/);
  assert.match(report, /Limitaciones: datos públicos del token/);
  assert.match(report, /No ejecutar|exportar no ejecuta consultas/);
});
test('G04 NYSE calendar distinguishes explicit dates from rule estimates and known range', () => {
  const explicit = usSession(Date.parse('2026-07-03T15:00:00Z'));
  assert.equal(explicit.regular, false); assert.equal(explicit.calendarBasis, 'explicit');
  const early = usSession(Date.parse('2026-11-27T17:59:00Z'));
  assert.equal(early.regular, true); assert.equal(early.closeMinute, 780); assert.equal(early.calendarBasis, 'explicit');
  const rule = usSession(Date.parse('2029-07-04T15:00:00Z'));
  assert.equal(rule.businessDay, false); assert.equal(rule.calendarBasis, 'rule');
  const weekend = usSession(Date.parse('2026-09-13T15:00:00Z'));
  assert.equal(weekend.calendarBasis, 'weekend');
  const unknown = usSession(Date.parse('2019-07-03T15:00:00Z'));
  assert.equal(unknown.known, false); assert.equal(unknown.calendarBasis, 'unknown');
  assert.equal(usRegularWindow('2026-09-30')?.basis, 'rule');
  assert.equal(usRegularWindow('2026-11-27')?.basis, 'explicit');
});
test('favorable setup requires session-confirmed volume, fresh data, structural levels and net RR', () => {
  const r = fixture(), a = analyzeStock(r, now, .1);
  assert.equal(a.favorable, true, a.reasons.join('; '));
  assert.equal(a.strength, 100);
  assert.equal(a.sessions.rvol, 3);
  assert.ok(a.sessions.volumeSessions >= 3);
  assert.ok(a.entry! < r.quote!.price && a.stop! < a.entry! && a.target! > a.entry!);
  const buy = a.purchase!, f = .001;
  assert.ok(Math.abs(a.rr! - (a.target! * (1-f) - buy * (1+f)) / (buy * (1+f) - a.stop! * (1-f))) < 1e-9);
  assert.equal(analyzeStock({ ...r, book: { ...r.book!, at: now - 31_000 } }, now).favorable, false);
  assert.equal(analyzeStock({ ...r, quote: { ...r.quote!, at: now - 31_000 } }, now).favorable, false);
  assert.equal(analyzeStock({ ...r, asset: { ...r.asset, conflict: true } }, now).favorable, false);
  assert.equal(analyzeStock({ ...r, error: 'HTTP 503' }, now).favorable, false);
  assert.equal(analyzeStock({ ...r, book: { ...r.book!, ask: 101 } }, now).favorable, false);
});
test('open candles never confirm and incomplete histories or zero volume do not create favorable signals', () => {
  const r = fixture(), before = analyzeStock(r, now);
  const future = { ...r.bars!.intraday.at(-1)!, time: Math.floor(now / 900_000) * 900_000, closeTime: now + 800_000, close: 150, high: 150, quoteVolume: 1e9 };
  r.bars!.intraday.push(future);
  assert.equal(analyzeStock(r, now).entry, before.entry);
  assert.equal(analyzeStock(r, now).strength, before.strength);
  r.bars!.intraday.splice(980, 1);
  assert.equal(analyzeStock(r, now).favorable, false);
  const zero = fixture(); zero.bars!.intraday.forEach(k => { k.quoteVolume = 0; k.volume = 0; k.buyQuoteVolume = 0; });
  assert.equal(analyzeStock(zero, now).favorable, false);
});
test('comparable volume ignores overnight spikes and missing regular-session starts invalidate VWAP', () => {
  const r = fixture(); r.bars!.intraday.forEach(k => { if (!usSession(k.time).regular) k.quoteVolume = 1e10; });
  assert.equal(analyzeStock(r, now).sessions.rvol, 3);
  r.bars!.intraday = r.bars!.intraday.filter(k => !(usSession(k.time).date === '2026-09-14' && usSession(k.time).minute === 570));
  const a = analyzeStock(r, now);
  assert.equal(a.sessions.vwap, undefined);
  assert.equal(a.favorable, false);
});
test('failed refresh preserves numerical readings but cannot remain a favorable signal', () => {
  const r = fixture(), before = analyzeStock(r, now), after = analyzeStock({ ...r, error: 'offline' }, now + 31_000);
  assert.equal(after.entry, before.entry); assert.equal(after.strength, before.strength);
  assert.equal(after.state, 'Actualizando'); assert.equal(after.favorable, false);
});
test('Markdown contains timestamps, exact method, fees, stale status, identity and OHLC for LLM review', () => {
  const r = fixture(); r.quote!.at -= 100_000;
  const report = stockReport([r], { assets: [r.asset], fetchedAt: now - 1e6, fallback: true }, now, .1);
  for (const text of ['TESTBUSDT', '2026-09-14T16:01:00.000Z', 'No hay cotización externa', '0.1%', 'Velas cerradas', 'Compras USDT', 'copia guardada']) assert.ok(report.includes(text), text);
  for (const text of ['Fuerza', 'REBOTE PRINCIPAL', 'Plan de rebote', 'ESTRATEGIA', 'Instrucciones para el LLM', 'B/R neto', 'Entrada temprana', 'favorable']) assert.ok(!report.includes(text), text);
  assert.ok(!report.includes('NaN')); assert.ok(!report.includes('Infinity'));
});

function fallingFixture(): StockRow {
  const r = fixture();
  r.bars!.fast = candles(360, 300_000, 109);
  for (let i = 0; i < 10; i++) {
    const k = r.bars!.fast.at(-10 + i)!, close = 109 - i;
    Object.assign(k, { open: close + .4, close: close + .1, high: close + .5, low: close, quoteVolume: 1000, buyQuoteVolume: 450 });
  }
  r.quote!.price = 100.4; r.book!.bid = 100.39; r.book!.ask = 100.41;
  r.pace = { label: 'Moderado', range: .4, net: .2, direction: 'up', updatedAt: now, seconds: 60, reason: 'Observed fixture' };
  return r;
}
test('early rebound enters before hourly trend confirmation, but never from a single unobserved wick', () => {
  const r = fallingFixture();
  // Deliberately bearish hourly trend: this must remain context, not a gate.
  r.bars!.hourly.forEach((k,i) => { const price = 120-i*.05; Object.assign(k,{open:price,close:price,high:price+.1,low:price-.1}); });
  const context = analyzeStock(r,now), b = reboundReading(r,context,now,.1);
  assert.equal(context.trend,'Bajista');
  assert.equal(b.state,'Entrada temprana · provisional', b.reasons.join('; '));
  assert.equal(b.provisional,true); assert.equal(b.closedRebound,false);
  assert.ok(b.distance! < 1); assert.ok(b.rr! >= 1.2); assert.equal(b.kind,'Caída constante');
  assert.equal(reboundReading({...r,pace:undefined},context,now,.1).eligible,false);
  assert.equal(reboundReading({...r,pace:{...r.pace!,net:-.2}},context,now,.1).eligible,false);
  assert.equal(reboundReading({...r,quote:{...r.quote!,price:100.1}},context,now,.1).eligible,false);
});
test('closed 5m rebound confirms only while current price, freshness and risk conditions still hold', () => {
  const r = fallingFixture();
  Object.assign(r.bars!.fast!.at(-2)!, {open:101,close:100.15,high:101.1,low:100});
  Object.assign(r.bars!.fast!.at(-1)!, {open:100.2,close:100.45,high:100.5,low:100.05,buyQuoteVolume:800});
  r.quote!.price=100.45; r.book!.ask=100.46;
  const b=reboundReading(r,analyzeStock(r,now),now,.1);
  assert.equal(b.state,'Rebote confirmado 5m',b.reasons.join('; '));
  const dipped={...r,quote:{...r.quote!,price:100.1}};
  assert.equal(reboundReading(dipped,analyzeStock(dipped,now),now,.1).eligible,false);
  const stale={...r,quote:{...r.quote!,at:now-31_000}};
  assert.equal(reboundReading(stale,analyzeStock(stale,now),now,.1).eligible,false);
  const extended={...r,quote:{...r.quote!,price:104},book:{...r.book!,ask:104.1}};
  assert.equal(reboundReading(extended,analyzeStock(extended,now),now,.1).state,'No perseguir');
});
test('all display periods and both unusual directions use own bStock history, never old-module analysis', () => {
  const r=fallingFixture(); r.bars!.hourly=candles(340,3_600_000,110);
  const b=reboundReading(r,analyzeStock(r,now),now,.1);
  for(const period of periods) assert.ok(Number.isFinite(b.changes[period]),period);
  assert.ok(b.unusual.events.some(w=>w.direction==='down'));
  const rise={...r,quote:{...r.quote!,price:120}};
  assert.ok(reboundReading(rise,analyzeStock(rise,now),now,.1).unusual.events.some(w=>w.direction==='up'));
  assert.equal(reboundReading({...r,error:'503'},analyzeStock(r,now),now,.1).unusual.events.length,0);
});
test('an observed intrabar low survives price recovery before the next candle download', () => {
  const r=fallingFixture(); r.observedLow={price:99.8,at:now-20_000};
  const b=reboundReading(r,analyzeStock(r,now),now,.1);
  assert.equal(b.low,99.8); assert.equal(b.lowAt,now-20_000);
  assert.equal(b.closedRebound,false,'a close before the observed new low cannot confirm');
  assert.ok(b.distance! > .6);
});

test('sustained 12h and multi-day declines remain visible after a flat last hour', () => {
  const r=fallingFixture();
  r.bars!.fast!.forEach((k,i)=>{const p=i<216?110:Math.max(100,110-(i-216)*.1);Object.assign(k,{open:p,close:p,high:p+.05,low:p-.05});});
  const b=reboundReading(r,analyzeStock(r,now),now,.1);
  assert.notEqual(b.phase,'Sin caída previa'); assert.ok(b.fall!>8);
  for(const p of ['15m','30m','1h','4h','8h','12h','24h']) assert.ok(b.windows.some(w=>w.period===p),p);
  assert.ok(['12h','24h','2d','4d','7d'].includes(b.lowPeriod!));
  r.bars!.hourly=candles(340,3600000,115);
  const windows=drawdowns(r,now);
  assert.ok(windows.some(w=>w.period==='7d'&&w.fall>12));
  assert.ok(windows.every(w=>w.peak.closeTime<w.lowAt));
});

test('selectable rolling lows cover all windows, reject gaps and use the live price for new lows',()=>{
  const fast=candles(360,300000), hourly=candles(340,3600000), daily=candles(220,86400000);
  const lows=rollingLows({fast,hourly,daily},101,now,now);
  for(const p of lowPeriods) { assert.ok(lows[p],p); assert.ok(Math.abs(lows[p]!.distance-(101/99.9-1)*100)<1e-9); }
  const broken=rollingLows({fast,hourly},98,now,now);
  assert.equal(broken['30m']!.low,98);assert.equal(broken['30m']!.distance,0);
  const rebound=rollingLows({fast,hourly},99,now,now,{price:98,at:now-10000});
  assert.equal(rebound['30m']!.low,98);assert.ok(Math.abs(rebound['30m']!.distance-(99/98-1)*100)<1e-9);
  assert.equal(rebound['30m']!.observed,true);
  const gap=fast.filter((_,i)=>i!==fast.length-3);
  assert.equal(rollingLows({fast:gap,hourly},101,now,now)['30m'],undefined);
});

test('bStocks and majors thresholds are independent of crypto and work in both directions',()=>{
  const bars=candles(360,300000);
  const stock=unusualBaseline(bars,now,'bstocks'), major=unusualBaseline(bars,now,'majors'), crypto=unusualBaseline(bars,now);
  for(const [period,floor] of Object.entries({'5m':2,'15m':2,'30m':2,'1h':2})) {
    assert.equal(stock[period]!.threshold,floor);
    for(const sign of [-1,1]) {
      const coin={priceUpdatedAt:now,analysisUpdatedAt:now,[`priceChange${period}`]:sign*floor} as unknown as ProcessedCoin;
      assert.equal(readUnusual(coin,stock,now).events.length,1);
      coin[`priceChange${period}`]=sign*(floor-.001);
      assert.equal(readUnusual(coin,stock,now).events.length,0);
    }
  }
  assert.equal(major['15m']!.threshold,1.5);assert.equal(crypto['15m']!.threshold,3);assert.equal(crypto['2h'],undefined);
});

test('rebound priority ranks eligible early signals above waiting and extended signals',()=>{
  const r=fallingFixture(), early=reboundReading(r,analyzeStock(r,now),now,.1);
  const waiting={...r,pace:undefined}, extended={...r,quote:{...r.quote!,price:104},book:{...r.book!,ask:104.1}};
  const w=reboundReading(waiting,analyzeStock(waiting,now),now,.1), e=reboundReading(extended,analyzeStock(extended,now),now,.1);
  assert.ok(early.priority!>w.priority!);assert.ok(w.priority!>e.priority!);
  assert.equal(reboundReading({...r,error:'offline'},analyzeStock(r,now),now,.1).priority,0);
});
