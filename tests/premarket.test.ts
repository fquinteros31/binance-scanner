import assert from 'node:assert/strict';
import test from 'node:test';
import type { Candle } from '../src/utils/analysis';
import { evaluateCryptoContext,evaluatePremarket } from '../src/openMarkets/premarket';
import { premarketPriority } from '../src/openMarkets/premarketAlerts';
import { sessionStart, sessionEnd } from '../src/openMarkets/useOpenMarketData';
import { marketSessionDefinition, marketSessionPhase } from '../src/openMarkets/marketSession';
import { chileDate,chileTime,chileToUtc } from '../src/historical/time';

const start=Date.parse('2026-09-29T07:30:00Z');
const bar=(minute:number,high:number,low:number,close:number,volume=10):Candle=>({
  time:start+minute*60_000,closeTime:start+(minute+1)*60_000-1,
  open:close,high,low,close,volume,quoteVolume:volume*close,buyQuoteVolume:volume*close/2,
});

test('premarket runs from previous Chile 21:00 across midnight until 10:29',()=>{
  const beforeMidnight=chileToUtc('2026-09-28','23:59'),afterMidnight=chileToUtc('2026-09-29','00:00');
  const beforeOpening=chileToUtc('2026-09-29','10:29'),afterOpening=chileToUtc('2026-09-29','10:30');
  const session=sessionStart('crypto',beforeMidnight);
  assert.equal(session,sessionStart('crypto',afterMidnight));
  assert.equal(session,sessionStart('crypto',beforeOpening));
  assert.equal(session,sessionStart('crypto',afterOpening));
  assert.equal(chileDate(session),'2026-09-28');
  assert.equal(chileTime(session),'21:00:00');
  assert.equal(sessionStart('crypto',chileToUtc('2026-09-29','20:59')),session);
  assert.equal(sessionStart('crypto',chileToUtc('2026-09-29','21:00')),chileToUtc('2026-09-29','21:00'));
});

test('G04 central session labels expose real Chile windows and boundary phases',()=>{
  const premarket=marketSessionDefinition('crypto'),opening=marketSessionDefinition('opening'),asia=marketSessionDefinition('asia');
  assert.match(premarket.schedule,/21:00–11:30/);
  assert.match(premarket.schedule,/cruza medianoche/);
  assert.match(premarket.schedule,/11:29:59/);
  assert.match(opening.schedule,/11:30–19:00/);
  assert.match(opening.schedule,/18:59:59/);
  assert.match(asia.schedule,/21:00–05:00/);
  assert.match(asia.schedule,/cruza medianoche/);
  assert.equal(premarket.crossesMidnight,true);
  assert.equal(opening.crossesMidnight,false);
  assert.equal(marketSessionDefinition('bounce',{startTime:'22:30',endTime:'05:00',live:false}).crossesMidnight,true);
  assert.equal(marketSessionDefinition('bounce',{startTime:'10:30',endTime:'10:30',live:true}).detail.includes('Inicio más reciente'),true);

  const at=(date:string,time:string)=>chileToUtc(date,time);
  // Premarket conserva 21:00–11:29:59 y 11:30:00 ya es Apertura.
  const preStart=sessionStart('crypto',at('2026-09-29','11:29'));
  assert.equal(preStart,at('2026-09-28','21:00'));
  assert.equal(sessionEnd('crypto',preStart),at('2026-09-29','11:30')-1);
  assert.equal(marketSessionPhase(at('2026-09-29','11:30')-1,preStart,sessionEnd('crypto',preStart)),'En curso');
  assert.equal(marketSessionPhase(at('2026-09-29','11:30'),preStart,sessionEnd('crypto',preStart)),'Cerrada');

  // Apertura: 11:29:59 pendiente; 11:30:00 y 18:59:59 en curso; 19:00:00 cerrada.
  const openAt=at('2026-09-29','11:29'),openStart=sessionStart('opening',openAt),openEnd=sessionEnd('opening',openStart);
  assert.equal(openStart,at('2026-09-29','11:30'));
  assert.equal(openEnd,at('2026-09-29','19:00')-1);
  assert.equal(marketSessionPhase(at('2026-09-29','11:30')-1000,openStart,openEnd),'Pendiente');
  assert.equal(marketSessionPhase(at('2026-09-29','11:30'),openStart,openEnd),'En curso');
  assert.equal(marketSessionPhase(at('2026-09-29','19:00')-1000,openStart,openEnd),'En curso');
  assert.equal(marketSessionPhase(at('2026-09-29','19:00'),openStart,openEnd),'Cerrada');

  // Asia cruza medianoche, solapa con Premarket hasta las 05:00 y cambia de día a las 21:00.
  const night=at('2026-10-19','22:30'),asiaStart=sessionStart('asia',night),asiaEnd=sessionEnd('asia',asiaStart);
  assert.equal(asiaStart,at('2026-10-19','21:00'));
  assert.equal(asiaEnd,at('2026-10-20','05:00')-1);
  assert.equal(sessionStart('asia',at('2026-10-20','02:00')),asiaStart);
  assert.equal(sessionStart('crypto',at('2026-10-20','02:00')),asiaStart);
  assert.ok(asiaEnd<sessionEnd('crypto',asiaStart));
  assert.equal(marketSessionPhase(at('2026-10-20','02:00'),asiaStart,asiaEnd),'En curso');
  assert.equal(marketSessionPhase(at('2026-10-20','05:00'),asiaStart,asiaEnd),'Cerrada');
  assert.equal(sessionStart('asia',at('2026-10-20','21:00')),at('2026-10-20','21:00'));
});

test('one event retains its fixed peak across recovery, failed bounce and new lows',()=>{
  const bars=[bar(0,100,100,100),bar(1,100,99.4,99.4),bar(2,99.8,99.4,99.8),bar(3,99.7,99.2,99.3),bar(4,99.6,99.2,99.5),bar(5,99.4,99.1,99.2),bar(6,99.5,99.1,99.4)];
  const reading=evaluatePremarket('MSTRBUSDT',bars,99.4,start+7*60_000);
  assert.ok(reading);assert.equal(reading.eventActive,true);
  assert.equal(reading.eventPeakPrice,100);assert.equal(reading.eventPeakTime,start);
  assert.equal(reading.dynamicLowPrice,99.1);assert.equal(reading.dynamicLowTime,start+5*60_000);
  assert.equal(reading.numberOfNewLows,2);assert.equal(reading.numberOfFailedRecoveries,2);
  assert.ok((reading.lastFailedRecoveryPct??0)>0);assert.ok((reading.maxFailedRecoveryPct??0)>0);
  assert.ok(Math.abs((reading.recoveryPct??0)-(99.4/99.1-1)*100)<1e-9);
  const aged=[...bars,...Array.from({length:70},(_,i)=>bar(i+7,99.6,99.1,99.4))];
  const later=evaluatePremarket('MSTRBUSDT',aged,99.4,start+77*60_000);
  assert.equal(later?.eventPeakPrice,100);assert.equal(later?.eventPeakTime,start);
  assert.ok((later?.rollingHigh60??0)<100);
});

test('premarket state priority increases with a deeper active drop',()=>{
  const now=start+4*60_000,config={dropPct:1,recoveryPct:.5};
  const shallow=evaluatePremarket('MSTRBUSDT',[bar(0,100,100,100),bar(1,100,99.4,99.4),bar(2,99.7,99.4,99.5)],99.5,now);
  const deep=evaluatePremarket('MSTRBUSDT',[bar(0,100,100,100),bar(1,100,97,97),bar(2,97.3,97,97.1)],97.1,now);
  assert.ok(shallow&&deep);assert.ok(premarketPriority(deep,now,config)!>premarketPriority(shallow,now,config)!);
});

test('premarket event closes at its fixed peak and a later decline starts a new event',()=>{
  const bars=[bar(0,100,100,100),bar(1,100,99.4,99.4),bar(2,100,99.4,100)];
  assert.equal(evaluatePremarket('MSTRBUSDT',bars,100,start+3*60_000)?.eventActive,false);
  const next=evaluatePremarket('MSTRBUSDT',[...bars,bar(3,101,100,101),bar(4,101,100.2,100.2)],100.2,start+5*60_000);
  assert.equal(next?.eventActive,true);assert.equal(next?.eventPeakPrice,101);assert.equal(next?.eventStartTime,start+4*60_000);
});

test('no event from a smaller dip; zero-volume candles remain observed but inactive',()=>{
  const bars=[bar(0,100,100,100,0),bar(1,100,99.7,99.7,0),bar(2,100,99.7,99.8,0)];
  const reading=evaluatePremarket('COINBUSDT',bars,99.8,start+3*60_000);
  assert.ok(reading);assert.equal(reading.eventActive,false);assert.equal(reading.activeMinutesLast5,0);
  assert.equal(reading.observedMinutesLast5,3);assert.equal(reading.volumeRatio,undefined);
});

test('activity and relative volume use closed observed minutes and include zero-volume candles',()=>{
  const bars=Array.from({length:35},(_,i)=>bar(i,100,100,100,i<30?10:15));
  const reading=evaluatePremarket('IRENBUSDT',bars,100,start+35*60_000);
  assert.ok(reading);assert.equal(reading.activeMinutesLast5,5);assert.equal(reading.activeMinutesLast30,30);
  assert.equal(reading.avgVolumeLast5,15);assert.equal(reading.medianVolumePrevious30,10);
  assert.equal(reading.volumeRatio,1.5);
  const missing=evaluatePremarket('IRENBUSDT',bars.filter((_,i)=>i!==33),100,start+35*60_000);
  assert.equal(missing?.observedMinutesLast5,4);assert.equal(missing?.volumeRatio,undefined);
});

test('BTC context changes require real prior candles and do not create a signal',()=>{
  const bars=Array.from({length:61},(_,i)=>bar(i,100+i/100,99,100+i/100));
  const reading=evaluateCryptoContext('BTCUSDT',bars,100.6,start+61*60_000);
  assert.ok(reading);assert.equal(reading.change5mPct!==undefined,true);
  assert.equal(reading.change15mPct!==undefined,true);
  assert.equal(reading.change30mPct!==undefined,true);
  assert.equal(reading.change60mPct!==undefined,true);
  assert.equal(evaluateCryptoContext('ETHUSDT',bars.slice(-3),100.6,start+61*60_000)?.change15mPct,undefined);
});
