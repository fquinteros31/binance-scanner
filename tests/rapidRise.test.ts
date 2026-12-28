import assert from 'node:assert/strict';
import test from 'node:test';
import { RapidRiseMonitor } from '../src/utils/rapidRise';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RapidRisePanel } from '../src/components/RapidRisePanel';

const start=Date.parse('2026-09-29T13:30:00Z');
const quote=(price:number,seconds:number,symbol='COINUSDT')=>({symbol,price,at:start+seconds*1000});

test('rise panel shows one row per symbol even with existing unordered duplicates',()=>{
  const event=(symbol:string,seconds:number,risePct:number)=>({symbol,at:start+seconds*1000,risePct,seconds:60,startPrice:100,price:100+risePct});
  const events=[event('RADUSDT',30,5),event('EDUUSDT',200,6),event('RADUSDT',180,11),event('RADUSDT',90,7)];
  const markup=renderToStaticMarkup(createElement(RapidRisePanel,{kind:'bstocks',config:{enabled:true,thresholdPct:5,windowMinutes:60,retentionMinutes:6,priorMinutes:240,priorMaxPct:30},events,now:start+240000,onChange:()=>{},onToggle:()=>{}}));
  assert.equal((markup.match(/>RADUSDT<\/a>/g)??[]).length,1);
  assert.ok(markup.includes('11.00%'));
  assert.ok(!markup.includes('5.00%'));
  assert.ok(!markup.includes('7.00%'));
  assert.ok(markup.indexOf('>EDUUSDT</a>')<markup.indexOf('>RADUSDT</a>'));
});

test('alerts a fresh rapid rise only after a full stable prior period',()=>{
  const monitor=new RapidRiseMonitor(5,3,2,5);
  assert.equal(monitor.update(quote(100,0),start),undefined);
  for(let minute=1;minute<=5;minute++)assert.equal(monitor.update(quote(100,minute*60),start+minute*60000),undefined);
  const event=monitor.update(quote(105,310),start+310000);
  assert.ok(event);assert.ok(Math.abs(event.risePct-5)<1e-9);assert.equal(event.seconds,10);
  assert.equal(event.priorRisePct,0);assert.equal(event.priorMinutes,5);
  assert.equal(monitor.update(quote(105.2,311),start+311000),undefined);
});

test('filters a pump when the preceding period already moved more than allowed',()=>{
  const monitor=new RapidRiseMonitor(5,3,2,5);
  monitor.update(quote(100,0),start);
  monitor.update(quote(103,60),start+60000);
  monitor.update(quote(100,120),start+120000);
  monitor.update(quote(100,180),start+180000);
  monitor.update(quote(100,240),start+240000);
  monitor.update(quote(100,300),start+300000);
  assert.equal(monitor.update(quote(105,310),start+310000),undefined);
});

test('does not infer a quiet period from a fresh quote or a data gap',()=>{
  const monitor=new RapidRiseMonitor(5,3,2,5);
  assert.equal(monitor.update(quote(100,0),start),undefined);
  assert.equal(monitor.update(quote(100,300),start+300000),undefined);
  assert.equal(monitor.update(quote(105,301),start+301000),undefined);
  assert.equal(monitor.update(quote(106,302),start+330000),undefined);
});

test('separate symbols and custom alert windows do not share state',()=>{
  const monitor=new RapidRiseMonitor(3,2,1,1);
  monitor.update(quote(100,0,'COINUSDT'),start);
  monitor.update(quote(100,60,'COINUSDT'),start+60000);
  monitor.update(quote(100,60,'BTCUSDT'),start+60000);
  assert.ok(monitor.update(quote(103,62,'COINUSDT'),start+62000));
  assert.equal(monitor.update(quote(103,62,'BTCUSDT'),start+62000),undefined);
  assert.throws(()=>new RapidRiseMonitor(5,3,2,-1));
});

test('zero prior minutes bypasses the prior rise filter even when its maximum is configured',()=>{
  const monitor=new RapidRiseMonitor(5,3,2,0);
  assert.equal(monitor.update(quote(100,0),start),undefined);
  const event=monitor.update(quote(105,2),start+2000);
  assert.ok(event);assert.equal(event.priorRisePct,undefined);assert.equal(event.priorMinutes,undefined);
});
