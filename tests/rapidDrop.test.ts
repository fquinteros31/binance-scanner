import assert from 'node:assert/strict';
import test from 'node:test';
import { RapidDropMonitor, rapidDropHistory, type RapidDropSample } from '../src/utils/rapidDrop';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RapidDropPanel } from '../src/components/RapidDropPanel';

const start=Date.parse('2026-09-29T13:30:00Z');
const quote=(price:number,seconds:number,symbol='COINUSDT')=>({symbol,price,at:start+seconds*1000});

test('drop panel removes existing duplicate rows and keeps the newest timestamp, like the RADUSDT example',()=>{
  const now=start+360000;
  const event=(symbol:string,seconds:number,dropPct=-3.13)=>({symbol,at:start+seconds*1000,dropPct,seconds:3360,peakPrice:.032,price:.031});
  const events=[event('RADUSDT',30),event('EDUUSDT',330,-6.02),event('RADUSDT',200),event('GTCUSDT',180,-3.09),event('RADUSDT',100),event('EXPIREDUSDT',0),event('RADUSDT',400,-9)];
  const markup=renderToStaticMarkup(createElement(RapidDropPanel,{kind:'crypto',config:{enabled:true,thresholdPct:3,windowMinutes:60,retentionMinutes:6,priorMinutes:240,priorMaxPct:30},events,now,onChange:()=>{},onToggle:()=>{}}));
  assert.equal((markup.match(/>RADUSDT<\/a>/g)??[]).length,1);
  assert.ok(markup.indexOf('>EDUUSDT</a>')<markup.indexOf('>RADUSDT</a>'));
  assert.ok(markup.indexOf('>RADUSDT</a>')<markup.indexOf('>GTCUSDT</a>'));
  const timestamp=new Date(start+200000).toLocaleTimeString('es-CL',{timeZone:'America/Santiago'});
  assert.ok(markup.includes(timestamp));
  assert.ok(!markup.includes('EXPIREDUSDT'));
  assert.ok(!markup.includes('9.00%'));
});

test('alerts a fresh 1% fall promptly, once, then a further 1% leg',()=>{
  const monitor=new RapidDropMonitor();
  assert.equal(monitor.update(quote(100,0),start),undefined);
  const event=monitor.update(quote(98.9,2),start+2000);
  assert.ok(event);assert.ok(event.dropPct<-1);assert.equal(event.seconds,2);
  assert.equal(monitor.update(quote(98.8,4),start+4000),undefined);
  assert.equal(monitor.update(quote(98.8,5),start+5000),undefined);
  assert.ok(monitor.update(quote(97.7,33),start+33000));
  assert.equal(monitor.update(quote(97.6,35),start+35000),undefined);
});

test('does not alert on first quote, stale gaps, or stale source times',()=>{
  const monitor=new RapidDropMonitor();
  assert.equal(monitor.update(quote(90,0),start),undefined);
  assert.equal(monitor.update(quote(88,1),start+20000),undefined);
  assert.equal(monitor.update(quote(80,200),start+200000),undefined);
  assert.equal(monitor.update(quote(79,201),start+230000),undefined);
});

test('custom threshold applies to initial and additional drops',()=>{
  const monitor=new RapidDropMonitor(2);
  assert.equal(monitor.update(quote(100,0),start),undefined);
  assert.equal(monitor.update(quote(98.8,2),start+2000),undefined);
  assert.ok(monitor.update(quote(97.9,3),start+3000));
  assert.equal(monitor.update(quote(96.9,35),start+35000),undefined);
  assert.ok(monitor.update(quote(95.9,36),start+36000));
});

test('changing threshold starts a fresh observation window',()=>{
  const initial=new RapidDropMonitor(1);
  initial.update(quote(100,0),start);
  assert.ok(initial.update(quote(98.8,2),start+2000));
  const changed=new RapidDropMonitor(2);
  assert.equal(changed.update(quote(98.8,3),start+3000),undefined);
  assert.equal(changed.update(quote(97.9,4),start+4000),undefined);
  assert.ok(changed.update(quote(96.8,5),start+5000));
  assert.throws(()=>new RapidDropMonitor(0));
});

test('each monitor respects its own configurable observation window',()=>{
  const crypto=new RapidDropMonitor(1.5,2);
  const bstocks=new RapidDropMonitor(1,5);
  crypto.update(quote(100,0,'BTCUSDT'),start);
  bstocks.update(quote(100,0),start);
  assert.equal(crypto.update(quote(98.5,150,'BTCUSDT'),start+150000),undefined);
  const stockDrop=bstocks.update(quote(98.8,150),start+150000);
  assert.ok(stockDrop);
  assert.equal(stockDrop.seconds,150);
  assert.throws(()=>new RapidDropMonitor(1,0));
});

test('prior rise filter admits a fresh drop after a quiet period',()=>{
  const monitor=new RapidDropMonitor(1,3,2,5);
  for(let minute=0;minute<=5;minute++)assert.equal(monitor.update(quote(100,minute*60),start+minute*60000),undefined);
  const event=monitor.update(quote(98.9,310),start+310000);
  assert.ok(event);assert.equal(event.priorRisePct,0);assert.equal(event.priorMinutes,5);
});

test('prior rise filter rejects a drop that follows an earlier strong rise',()=>{
  const monitor=new RapidDropMonitor(1,3,2,5);
  for(let minute=0;minute<=5;minute++)monitor.update(quote(minute===1?103:100,minute*60),start+minute*60000);
  assert.equal(monitor.update(quote(98.9,310),start+310000),undefined);
});

test('zero prior maximum disables the prior filter and preserves immediate alerts',()=>{
  const monitor=new RapidDropMonitor(1,3,0,1440);
  monitor.update(quote(100,0),start);
  const event=monitor.update(quote(98.9,2),start+2000);
  assert.ok(event);assert.equal(event.priorRisePct,undefined);
  assert.throws(()=>new RapidDropMonitor(1,3,-1,5));
  assert.throws(()=>new RapidDropMonitor(1,3,2,-1));
});

test('zero prior minutes bypasses the prior rise filter even when its maximum is configured',()=>{
  const monitor=new RapidDropMonitor(1,3,2,0);
  assert.equal(monitor.update(quote(100,0),start),undefined);
  const event=monitor.update(quote(98.9,2),start+2000);
  assert.ok(event);assert.equal(event.priorRisePct,undefined);assert.equal(event.priorMinutes,undefined);
});

test('already existing 2% drop in five minutes appears on first quote with a 30 minute window',()=>{
  const monitor=new RapidDropMonitor(2,30);
  const history:RapidDropSample[]=[[start-300000,100]];
  const event=monitor.update(quote(98,0),start,history);
  assert.ok(event);assert.equal(event.seconds,300);assert.ok(Math.abs(event.dropPct+2)<1e-9);
  assert.equal(monitor.update(quote(98,0),start,history),undefined);
});

test('a late history response evaluates an unchanged live quote',()=>{
  const monitor=new RapidDropMonitor(2,30);
  assert.equal(monitor.update(quote(97,0),start),undefined);
  assert.ok(monitor.update(quote(97,0),start,[[start-300000,100]]));
});

test('settings edits reuse observed prices and evaluate without another price tick',()=>{
  const monitor=new RapidDropMonitor(5,3);
  monitor.update(quote(100,0),start);
  monitor.update(quote(97,120),start+120000);
  monitor.configure(2,30,0,60);
  assert.ok(monitor.update(quote(97,120),start+120000));
});

test('historical prior filter only measures rises before the fall, not the fall itself',()=>{
  const history:RapidDropSample[]=Array.from({length:19},(_,i)=>[start-(90-i*5)*60000,100]);
  const event=new RapidDropMonitor(2,30,1,60).update(quote(98,0),start,history);
  assert.ok(event);assert.equal(event.priorRisePct,0);
  const rising:RapidDropSample[]=history.map(([t,p],i)=>[t,i===8?103:p]);
  assert.equal(new RapidDropMonitor(2,30,1,60).update(quote(98,0),start,rising),undefined);
});

test('prior rise that has expired before the requested previous period does not block',()=>{
  const history:RapidDropSample[]=[[start-420000,90],[start-360000,100],[start-300000,100],[start-240000,100],[start-180000,100],[start-120000,100],[start-60000,100]];
  assert.ok(new RapidDropMonitor(2,1,1,5).update(quote(98,0),start,history));
});

test('history cannot extend the drop window, use future closes or bypass missing prior data',()=>{
  assert.equal(new RapidDropMonitor(2,30).update(quote(97,0),start,[[start-1800001,100]]),undefined);
  assert.equal(new RapidDropMonitor(2,30).update(quote(97,0),start,[[start+1,100]]),undefined);
  assert.equal(new RapidDropMonitor(2,30,1,60).update(quote(97,0),start,[[start-300000,100]]),undefined);
});

test('an eligible lower peak can qualify when a higher peak has too much prior rise',()=>{
  const history:RapidDropSample[]=[[start-600000,100],[start-300000,110],[start-240000,100],[start-180000,100],[start-120000,100],[start-60000,100]];
  const event=new RapidDropMonitor(2,5,1,1).update(quote(98,0),start,history);
  assert.ok(event);assert.equal(event.peakPrice,100);
});

test('candle history uses known open and close times and never invents a high timestamp',()=>{
  const candles=[{time:start-300000,closeTime:start-1,open:100,high:120,low:90,close:98,volume:1,quoteVolume:100,buyQuoteVolume:50}];
  assert.deepEqual(rapidDropHistory(candles),[[start-300000,100],[start-1,98]]);
  assert.equal(rapidDropHistory(candles),rapidDropHistory(candles));
});

test('compacting older observations preserves an intra-minute rise before a later fall',()=>{
  const monitor=new RapidDropMonitor(5,1,20,60);
  for(let minute=0;minute<=90;minute++){
    if(minute===45){
      for(const [seconds,price] of [[0,200],[1,205],[2,100],[3,150],[4,90],[5,95]])monitor.update(quote(price,minute*60+seconds),start+(minute*60+seconds)*1000);
    }else monitor.update(quote(minute<45?100:95,minute*60),start+minute*60000);
  }
  assert.equal(monitor.update(quote(90,5401),start+5401000),undefined);
});
