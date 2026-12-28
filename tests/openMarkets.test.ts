import assert from 'node:assert/strict';
import test from 'node:test';
import type { Candle } from '../src/utils/analysis';
import { activityPoints,advanceBounceAlert,evaluateBounce,evaluateOpening,initialStrengthPoints,minimumBounceGainPct,recoveryPoints,roundTripPoints,type BounceReading } from '../src/openMarkets/calculations';
import { largestObservedMovement,meetsMinimumMovement,meetsMaximumDrop } from '../src/openMarkets/minimumMovement';
import { accumulatedPercent,accumulatedReference,accumulatedValue } from '../src/openMarkets/accumulatedDays';

const base=Date.parse('2026-09-28T13:30:00Z');
const candle=(index:number,open:number,high:number,low:number,close:number,volume=10):Candle=>({time:base+index*60000,closeTime:base+(index+1)*60000-1,open,high,low,close,volume,quoteVolume:volume*close,buyQuoteVolume:volume*close/2});
test('accumulated days compound from the last closed reference without inventing a missing price',()=>{
  const anchor=base+3*60000;
  assert.deepEqual(accumulatedReference([candle(3,100,101,99,100),candle(1,100,101,99,95),candle(2,95,101,94,100)],anchor),{price:100,at:anchor-1});
  assert.equal(accumulatedReference([candle(-100,100,101,99,100)],anchor),null);
  assert.ok(Math.abs((accumulatedPercent(110,100)??0)-10)<1e-9);
  assert.ok(Math.abs((accumulatedPercent(90,100)??0)+10)<1e-9);
  assert.equal(accumulatedPercent(100,undefined),undefined);
  const snapshot={days:1,anchor,now:anchor,references:{TESTUSDT:{price:100,at:anchor-1}},quotes:{TESTUSDT:{price:110,at:anchor-1000}}};
  assert.ok(Math.abs((accumulatedValue(snapshot,'TESTUSDT')??0)-10)<1e-9);
  assert.equal(accumulatedValue({...snapshot,now:anchor+31000},'TESTUSDT'),undefined);
});
test('minimum movement accepts any meaningful excursion and leaves missing data out',()=>{
  assert.equal(meetsMinimumMovement(undefined,0),true);
  assert.equal(meetsMinimumMovement(undefined,1),false);
  assert.equal(meetsMinimumMovement({highPct:.8,lowPct:-.7,recoveryPct:.2,highPrice:100.8,lowPrice:99.3},1),true);
  assert.equal(meetsMinimumMovement({highPct:.5,lowPct:-.4,recoveryPct:.3,highPrice:100.5,lowPrice:99.6},1),false);
  assert.equal(meetsMinimumMovement({highPct:.2,lowPct:-1.1,recoveryPct:.1},1),true);
  assert.equal(meetsMinimumMovement({highPct:.2,lowPct:-.3,recoveryPct:1.2},1),true);
  assert.ok((largestObservedMovement({highPrice:102,lowPrice:100})??0)>=2);
});
test('exact score point boundaries',()=>{
  assert.equal(minimumBounceGainPct,.3);
  assert.equal(initialStrengthPoints(.3),0);
  assert.ok(initialStrengthPoints(.5)>0);
  assert.equal(initialStrengthPoints(1),5);
  assert.equal(initialStrengthPoints(3),20);
  assert.equal(roundTripPoints(true,1),10);
  assert.equal(recoveryPoints(.5),12);
  assert.equal(recoveryPoints(.8),25);
  assert.equal(recoveryPoints(1),35);
  const bars=Array.from({length:35},(_,i)=>candle(i,100,101,99,100,i<30?10:15));
  assert.deepEqual(activityPoints(bars),{nonzeroMinutes:5,activityPresencePoints:5,volumeRatio:1.5,volumePoints:5,activityPoints:10});
});
test('round trip requires an initial rise and a later return to opening',()=>{
  assert.equal(evaluateBounce('TESTUSDT',[candle(0,100,100.29,100,100.2),candle(1,100.2,100.2,99,99.5)],99.5,base+3*60000),undefined);
  assert.equal(evaluateBounce('TESTUSDT',[candle(0,100,102,99,101)],100,base+2*60000),undefined);
  const modest=evaluateBounce('TESTUSDT',[candle(0,100,100.3,100,100.2),candle(1,100.2,100.2,99,99.5)],99.5,base+3*60000);
  assert.ok(modest);assert.ok(Math.abs(modest.initialGainPct-.3)<1e-10);
  const noPriorRise=[candle(0,100,100,99.8,99.8),candle(1,99.8,99.9,99,99.5)];
  assert.equal(evaluateBounce('TESTUSDT',noPriorRise,99.5,base+3*60000),undefined);
  assert.equal(evaluateBounce('TESTUSDT',noPriorRise,99.5,base+3*60000,noPriorRise,0)?.initialGainPct,0);
  assert.equal(evaluateBounce('TESTUSDT',[candle(0,100,100.3,100,100.2),candle(1,100.2,100.2,99,99.5)],99.5,base+3*60000,undefined,1),undefined);
  const bars=[candle(0,100,103,100,102),candle(1,102,102.5,99,99.5),candle(2,99.5,100,99.2,99.7)];
  const reading=evaluateBounce('TESTUSDT',bars,99.7,base+3*60000);
  assert.ok(reading);assert.equal(reading.open1030,100);assert.ok(Math.abs(reading.initialGainPct-3)<1e-10);assert.equal(reading.dynamicLowPrice,99);assert.equal(reading.dynamicLowTime,bars[1].time);
  const lower=evaluateBounce('TESTUSDT',[...bars,candle(3,99.7,99.8,98,98.5)],98.5,base+4*60000);
  assert.ok(lower);assert.equal(lower.dynamicLowPrice,98);assert.equal(lower.dynamicLowTime,base+3*60000);assert.ok(lower.recoveryPct<reading.recoveryPct);
});

test('bounce percentages use the 10:30 open, a later peak, and its subsequent low',()=>{
  const bars=[candle(0,100,100.3,100,100.2),candle(1,100.2,101,100.2,100.8),candle(2,100.8,100.8,99,99.5)];
  const reading=evaluateBounce('TESTUSDT',bars,99.5,base+3*60000);
  assert.ok(reading);
  assert.equal(reading.open1030,100);
  assert.equal(reading.initialPeakPrice,101);
  assert.equal(reading.initialPeakTime,base+60_000);
  assert.equal(reading.dynamicLowPrice,99);
  assert.equal(reading.dynamicLowTime,base+2*60_000);
  assert.ok(Math.abs(reading.initialGainPct-1)<1e-10);
  assert.ok(Math.abs(reading.dropFromPeakPct-(99/101-1)*100)<1e-10);
  assert.ok(Math.abs(reading.belowOpenPct-1)<1e-10);
});
test('completed rebound leaves the early-rebound states, while deeper falls rank higher',()=>{
  const trail=(low:number)=>[candle(0,100,101,100,100.8),candle(1,100.8,100.9,low,low),...Array.from({length:4},(_,i)=>candle(i+2,low,low+.4,low,low+.3))];
  const shallow=evaluateBounce('TESTUSDT',trail(99.5),99.8,base+7*60000);
  const deep=evaluateBounce('TESTUSDT',[candle(0,100,103,100,102),candle(1,102,102,97,97),...Array.from({length:4},(_,i)=>candle(i+2,97,97.4,97,97.3))],97.3,base+7*60000);
  assert.ok(shallow&&deep);assert.ok(deep.depthPoints>shallow.depthPoints);assert.ok(deep.score>shallow.score);
  const completed=evaluateBounce('TESTUSDT',trail(99.5),100.1,base+7*60000);
  assert.ok(completed);assert.equal(completed.status,'REBOTE COMPLETADO');assert.equal(completed.action,'ESPERAR');assert.ok(completed.score<40);
});
test('alert sounds once on a 74 to 75 crossing and rearms below 60 or on a new low',()=>{
  const reading=(score:number,low=99)=>({symbol:'TESTUSDT',score,dynamicLowPrice:low,dynamicLowTime:base} as BounceReading);
  const a=advanceBounceAlert(undefined,reading(74));assert.equal(a.triggered,false);
  const b=advanceBounceAlert(a.state,reading(75));assert.equal(b.triggered,true);assert.equal(b.state.alertArmed,false);
  const c=advanceBounceAlert(b.state,reading(80));assert.equal(c.triggered,false);
  const d=advanceBounceAlert(c.state,reading(59));assert.equal(d.state.alertArmed,true);assert.equal(d.triggered,false);
  const e=advanceBounceAlert(d.state,reading(75));assert.equal(e.triggered,true);
  const f=advanceBounceAlert(e.state,reading(80,98));assert.equal(f.newLow,true);assert.equal(f.triggered,false);assert.equal(f.state.alertArmed,true);
});
test('opening keeps the first event and leaves simultaneous thresholds unresolved',()=>{
  const config={triggerPct:.5,invalidationPct:-.2};
  assert.equal(evaluateOpening([candle(0,100,100.1,99.7,99.8),candle(1,99.8,101,99.8,100.8)],config)?.status,'INVALIDADO');
  assert.equal(evaluateOpening([candle(0,100,100.6,99.9,100.5),candle(1,100.5,100.6,99.7,99.8)],config)?.status,'ACTIVADO');
  assert.equal(evaluateOpening([candle(0,100,100.6,99.7,100)],config)?.status,'ORDEN_NO_VERIFICABLE');
});


test('maximum drop includes exact and deeper session falls, excludes missing data, and disables at zero',()=>{
  assert.equal(meetsMaximumDrop({lowPct:-3.0000000000000027},-3),true);
  assert.equal(meetsMaximumDrop({lowPct:-2.99999999999999},-3),true);
  assert.equal(meetsMaximumDrop({lowPct:-4},-3),true);
  assert.equal(meetsMaximumDrop({lowPct:-2.99},-3),false);
  assert.equal(meetsMaximumDrop({lowPct:1},-3),false);
  assert.equal(meetsMaximumDrop(undefined,-3),false);
  assert.equal(meetsMaximumDrop({lowPct:NaN},-3),false);
  assert.equal(meetsMaximumDrop(undefined,0),true);
  assert.equal(meetsMaximumDrop({lowPct:-3},-100),false);
});
