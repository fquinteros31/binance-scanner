import test from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, LowBreakMonitor, lowReference } from '../src/utils/lowBreak';
import type { Candle } from '../src/utils/analysis';
const anchor=100*24*HOUR;
const bars:Candle[]=Array.from({length:24},(_,i)=>({time:anchor-(24-i)*HOUR,closeTime:anchor-(23-i)*HOUR-1,open:110,high:112,low:i===2?100:105,close:110,volume:1,quoteVolume:110,buyQuoteVolume:50}));
const ref={low:100,at:anchor-22*HOUR,previousClose:110,anchor};
test('references require the entire period and exclude the current hour',()=>{
  assert.equal(lowReference(bars,1,anchor)?.low,100);
  assert.equal(lowReference(bars.slice(1),1,anchor),undefined);
  assert.equal(lowReference(bars,2,anchor),undefined);
  assert.equal(lowReference([...bars,{...bars[0],time:anchor,closeTime:anchor+HOUR-1,low:90}],1,anchor)?.low,100);
  assert.equal(lowReference([...bars.slice(0,4),...bars.slice(5)],1,anchor),undefined);
});
test('proximity, touch and break escalate once, then rearm outside the zone',()=>{
  const monitor=new LowBreakMonitor();let at=anchor+1000;
  const update=(price:number)=>{at+=1000;return monitor.update('TEST',7,price,at,at,ref,5);};
  assert.equal(update(106),undefined);
  assert.equal(update(104)?.kind,'cerca');
  assert.equal(update(103),undefined);
  assert.equal(update(100)?.kind,'tocó');
  assert.equal(update(99)?.kind,'rompió');
  assert.equal(update(98),undefined);
  assert.equal(update(106),undefined);
  assert.equal(update(104)?.kind,'cerca');
});
test('rejects rebounds, stale quotes, old references and out of order quotes',()=>{
  const monitor=new LowBreakMonitor();
  assert.equal(monitor.update('TEST',7,104,anchor+1,anchor+40000,ref,5),undefined);
  assert.equal(monitor.update('TEST',7,104,anchor+HOUR,anchor+HOUR,ref,5),undefined);
  assert.equal(monitor.update('TEST',7,104,anchor+1,anchor+1,{...ref,previousClose:103},5),undefined);
  assert.equal(monitor.update('TEST',7,105,anchor+2,anchor+2,ref,5),undefined);
  assert.equal(monitor.update('TEST',7,102,anchor+1,anchor+2,ref,5),undefined);
  assert.equal(monitor.update('TEST',7,103,anchor+3,anchor+3,ref,5)?.kind,'cerca');
});
test('each symbol and horizon alerts independently',()=>{
  const monitor=new LowBreakMonitor(),at=anchor+1000;
  for(const [symbol,days] of [['A',7],['A',14],['B',7]] as const)assert.equal(monitor.update(symbol,days,99,at,at,ref,5)?.kind,'rompió');
});
test('includes the exact proximity boundary and supports zero proximity',()=>{
  const monitor=new LowBreakMonitor(),at=anchor+1000;
  assert.equal(monitor.update('A',7,105,at,at,ref,5)?.kind,'cerca');
  assert.equal(monitor.update('B',7,100.01,at,at,ref,0),undefined);
  assert.equal(monitor.update('B',7,100,at+1,at+1,ref,0)?.kind,'tocó');
});
