import assert from 'node:assert/strict';
import test from 'node:test';
import type { Candle } from '../src/utils/analysis';
import { latestMinuteDrop } from '../src/openMarkets/lastMinuteDrop';
import { rememberHistoricalDrop,rememberLastDrop } from '../src/utils/lastUnusualDrop';
import type { UnusualReading } from '../src/utils/unusual';

const start=Date.parse('2026-09-29T13:30:00Z');
const bar=(minute:number,open:number,low:number,close:number):Candle=>({time:start+minute*60000,closeTime:start+(minute+1)*60000-1,open,high:Math.max(open,close),low,close,volume:10,quoteVolume:1000,buyQuoteVolume:500});

test('last unusual drop retains the actual low, period and original event time',()=>{
  const bars=[bar(0,100,100,100),bar(1,100,97.5,99),bar(2,99,99,99),bar(3,99,99,99),bar(4,99,99,99),bar(5,99,95,96)];
  const first=latestMinuteDrop(bars.slice(0,2),start+2*60000);
  assert.ok(first);assert.equal(first.period,'1m');assert.ok(first.change<=-2.5);assert.equal(first.at,bars[1].closeTime);
  const latest=latestMinuteDrop(bars,start+6*60000);
  assert.ok(latest);assert.equal(latest.at,bars[5].closeTime);assert.equal(latest.period,'5m');assert.equal(latest.basis,'low');
  const saved=rememberHistoricalDrop('openmarkets-test','LASTDROPTESTUSDT',latest);
  assert.deepEqual(rememberHistoricalDrop('openmarkets-test','LASTDROPTESTUSDT',undefined),saved);
  assert.deepEqual(rememberHistoricalDrop('openmarkets-test','LASTDROPTESTUSDT',first),saved);
});

test('does not invent multi-minute drops across missing candles or from open candles',()=>{
  const gap=[bar(0,100,100,100),bar(5,97,97,97)];
  assert.equal(latestMinuteDrop(gap,start+6*60000),undefined);
  assert.equal(latestMinuteDrop([bar(0,100,97,97)],start+30000),undefined);
});

test('a worsening active unusual fall updates its percentage without resetting its age',()=>{
  const reading=(change:number):UnusualReading=>({windows:[],events:[{period:'1m',change,ratio:Math.abs(change)/2,direction:'down',unusual:true,threshold:2,typical:0,samples:1}]});
  const first=rememberLastDrop('last-drop-test','DEEPTESTUSDT',reading(-2.1),start);
  const deeper=rememberLastDrop('last-drop-test','DEEPTESTUSDT',reading(-3.7),start+60000);
  assert.ok(first&&deeper);assert.equal(deeper.at,first.at);assert.equal(deeper.change,-3.7);
  assert.equal(rememberLastDrop('last-drop-test','DEEPTESTUSDT',reading(-2.8),start+120000)?.change,-3.7);
});
