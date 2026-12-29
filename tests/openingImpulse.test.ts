import assert from 'node:assert/strict';
import test from 'node:test';
import type { Candle } from '../src/utils/analysis';
import { advanceOpeningAlerts,evaluateOpeningImpulse,firstMinuteSeconds,openingPriority,openingVisibilityRule } from '../src/openMarkets/openingImpulse';
import { expandMinutes } from '../src/openMarkets/eventBars';

const start=Date.parse('2026-09-28T13:30:00Z');
const bar=(second:number,open:number,high:number,low:number,close:number,size=1000):Candle=>({time:start+second*1000,closeTime:start+second*1000+size-1,open,high,low,close,volume:1,quoteVolume:100,buyQuoteVolume:50});
const minute=(i:number,open:number,high:number,low:number,close:number)=>bar(i*60,open,high,low,close,60000);
const config={triggerPct:.8,filterPct:-.2};
const evaluate=(minutes:Candle[],events:Candle[],current:number)=>evaluateOpeningImpulse(minutes,events,current,start,start+5*60000,config)!;

test('clean impulse uses the observed order at one-second precision and never loses later percentages',()=>{
  const minutes=[minute(0,100,100.9,99.9,100.9),minute(1,100.9,102.1,100.5,102)];
  const events=[bar(0,100,100,100,100),bar(1,100,100.5,100,100.5),bar(2,100.5,100.81,100.5,100.81),bar(3,100.81,100.9,100.8,100.9),minute(1,100.9,102.1,100.5,102)];
  const reading=evaluate(minutes,events,102);
  assert.equal(reading.setup,'IMPULSO LIMPIO');assert.equal(reading.status,'EXTENSION FUERTE');assert.equal(reading.triggerTime,start+2000);
  assert.equal(reading.timeTo[.8],2);assert.equal(reading.timeTo[2],60);assert.equal(reading.timeFromTriggerTo200,58);
  assert.equal(reading.secondsAboveTrigger,2);
  assert.equal(reading.first60?.aboveOpen,3);assert.equal(reading.first60?.directionChanges,0);
  assert.ok(Math.abs((reading.firstMinute?.rangePct??0)-1)<1e-10);
});

test('filter before trigger rejects only clean setup; later +1 and +2 remain observable',()=>{
  const minutes=[minute(0,100,100.1,99.7,99.8),minute(1,99.8,101,99.8,100.9),minute(2,100.9,102.1,100.8,102)];
  const r=evaluate(minutes,minutes,102);
  assert.equal(r.setup,'IMPULSO LIMPIO DESCARTADO');assert.equal(r.status,'IMPULSO LIMPIO DESCARTADO');
  assert.ok(Math.abs(r.currentPct-2)<1e-10);assert.equal(r.reached[1],start+60000);assert.equal(r.reached[2],start+120000);
});

test('same-minute opposing thresholds stay unresolved unless seconds reveal order',()=>{
  const minutes=[minute(0,100,101,99.7,100.9)];
  assert.equal(evaluate(minutes,minutes,100.9).setup,'ORDEN NO VERIFICABLE');
  const seconds=[bar(0,100,100,100,100),bar(1,100,100,99.7,99.75),bar(2,99.75,100.81,99.75,100.81)];
  assert.equal(evaluate(minutes,seconds,100.81).setup,'IMPULSO LIMPIO DESCARTADO');
  const reversed=[bar(0,100,100,100,100),bar(1,100,100.81,100,100.81),bar(2,100.81,100.81,99.7,99.7)];
  assert.equal(evaluate(minutes,reversed,99.7).setup,'IMPULSO LIMPIO');
});

test('partial one-second coverage falls back to unresolved minute candle',()=>{
  const minutes=[minute(0,100,100.9,99.7,100.8)],partial=[bar(0,100,100,100,100),bar(1,100,100.81,100,100.81)];
  const samples={[`TESTUSDT:${start}`]:partial};
  assert.deepEqual(expandMinutes(minutes,samples,'TESTUSDT',start+60000),minutes);
  assert.equal(evaluate(minutes,expandMinutes(minutes,samples,'TESTUSDT',start+60000),100.8).setup,'ORDEN NO VERIFICABLE');
  const complete=[...partial,bar(2,100.81,100.9,100.81,100.9),bar(3,100.9,100.9,99.7,99.7),...Array.from({length:56},(_,i)=>bar(i+4,99.7,99.7,99.7,99.7))];
  assert.equal(expandMinutes(minutes,{[`TESTUSDT:${start}`]:complete},'TESTUSDT',start+60000).length,60);
});

test('round trip requires a prior +1% candle and marks rebound candidate without changing rebound score',()=>{
  const minutes=[minute(0,100,101.2,100,101.1),minute(1,101.1,101.3,99.9,100),minute(2,100,100.2,99.5,99.6)];
  const reading=evaluate(minutes,minutes,99.6);
  assert.equal(reading.roundTrip,true);assert.equal(reading.status,'CANDIDATO REBOTE');assert.equal(reading.action,'VIGILAR REBOTE');
  const completed=evaluate(minutes,minutes,100.1);
  assert.equal(completed.status,'REBOTE COMPLETADO');assert.equal(completed.action,'SEGUIR OBSERVANDO');
  assert.ok(openingPriority(reading)!>openingPriority(completed)!);
  assert.ok(Math.abs((reading.highestPctBeforeRoundTrip??0)-1.2)<1e-10);assert.ok(Math.abs((reading.lowestPctAfterRoundTrip??0)+.5)<1e-10);
  assert.equal(evaluate([minute(0,100,101.2,99.9,100)], [minute(0,100,101.2,99.9,100)],100).roundTrip,false);
});

test('first-minute direction ignores flat closes and alerts only at real transitions',()=>{
  const seconds=[bar(0,100,100,100,100),bar(1,100,100.5,100,100.5),bar(2,100.5,100.5,100.5,100.5),bar(3,100.5,100.5,100.2,100.2),bar(4,100.2,100.8,100.2,100.8)];
  assert.equal(firstMinuteSeconds(seconds,100)?.directionChanges,2);
  const baseline=evaluate([minute(0,100,100.4,100,100.4)],[bar(0,100,100.4,100,100.4)],100.4);
  const confirmed=evaluate([minute(0,100,100.9,100,100.9)],[bar(0,100,100.4,100,100.4),bar(1,100.4,100.81,100.4,100.81)],100.81);
  const first=advanceOpeningAlerts(undefined,baseline);assert.deepEqual(first.alerts,[]);
  const crossed=advanceOpeningAlerts(first.state,confirmed);assert.deepEqual(crossed.alerts,['formación','confirmado']);
  assert.deepEqual(advanceOpeningAlerts(crossed.state,confirmed).alerts,[]);
});

test('G04 visibility rule names the active condition and partial seconds never invent missing samples',()=>{
  const minutes=[minute(0,100,100.9,99.9,100.9),minute(1,100.9,102.1,100.5,102)];
  const minuteOnly=evaluate(minutes,minutes,102);
  assert.equal(minuteOnly.precision,'1m');
  assert.match(openingVisibilityRule(minuteOnly),/Extensión fuerte/);
  const partial=[bar(0,100,100,100,100),bar(1,100,100.81,100,100.81)];
  const partialReading=evaluate(minutes,partial,100.81)!;
  assert.equal(partialReading.precision,'1s');
  assert.equal(partialReading.first60?.observedSeconds,2);
  assert.equal(partialReading.first60?.aboveOpen,1);
  assert.equal(partialReading.first60?.belowOpen,0);
  const discarded=evaluate(minutes,[bar(0,100,100,100,100),bar(1,100,100,99.7,99.75),bar(2,99.75,100.81,99.75,100.81)],100.81)!;
  assert.match(openingVisibilityRule(discarded),/filtro/i);
  assert.match(openingVisibilityRule(undefined),/Sin datos/);
});
