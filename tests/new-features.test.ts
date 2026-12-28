import assert from 'node:assert/strict';
import test from 'node:test';
import type { Candle } from '../src/utils/analysis';
import type { ProcessedCoin } from '../src/types';
import { sustainedRecovery } from '../src/utils/sustainedRecovery';
import { readUnusual, type UnusualReading } from '../src/utils/unusual';
import { watchChanges } from '../src/utils/watchUnusual';
import { usSession } from '../src/bstocks/session';
import { unusualForMode } from '../src/utils/unusualMode';
import { TradeJournal } from '../src/utils/tradeJournal';

const now=Date.parse('2026-09-28T15:00:00Z');
const minuteBars=(count:number):Candle[]=>Array.from({length:count},(_,i)=>{const time=now-(count-i)*60_000;return {time,closeTime:time+59_999,open:100,high:100.1,low:99.9,close:100,volume:10,quoteVolume:1000,buyQuoteVolume:500};});

test('1m ±2% is unusual in every profile and watched bStocks stop at 1h',()=>{
  const coin={analysisUpdatedAt:now,priceUpdatedAt:now,pace:{closedMinute:true,net:-2,range:2.1,label:'Muy rápido',reason:'test',updatedAt:now-1}} as ProcessedCoin;
  assert.deepEqual(readUnusual(coin,{},now).events.map(e=>[e.period,e.direction]),[['1m','down']]);
  const periods=watchChanges(minuteBars(260),102.1,now,now,1.5,now,60).map(w=>w.period);
  assert.deepEqual(periods,['1m','5m','15m','30m','1h']);
});

test('unusual alert mode keeps only the selected direction without changing table readings',()=>{
  const reading:UnusualReading={windows:[
    {period:'1m' as const,change:2.5,ratio:1.25,direction:'up' as const,unusual:true,threshold:2,typical:0,samples:1},
    {period:'5m' as const,change:-3,ratio:1.5,direction:'down' as const,unusual:true,threshold:2,typical:0,samples:1},
  ],events:[],maxRatio:1.5};
  reading.events=[...reading.windows];
  assert.deepEqual(unusualForMode(reading,'up')!.events.map(e=>e.direction),['up']);
  assert.deepEqual(unusualForMode(reading,'down')!.events.map(e=>e.direction),['down']);
  assert.equal(unusualForMode(reading,'off')!.events.length,0);
  assert.equal(reading.windows.length,2);
});

test('sustained recovery rewards a fresh early turn after a broad decline',()=>{
  const count=168;
  const fast:Array<Candle>=Array.from({length:count},(_,i)=>{const time=now-(count-i)*300_000;const close=i<count-3?100-i*.07:88.45+(i-(count-3))*.25;return {time,closeTime:time+299_999,open:close+.04,high:close+.08,low:close-.08,close,volume:10,quoteVolume:1000,buyQuoteVolume:500};});
  const reading=sustainedRecovery({fast},fast.at(-1)!.close,{closedMinute:true,label:'Moderado',reason:'test',range:.2,net:.1,trendNet:.5,direction:'up',updatedAt:now-1},.2,now);
  assert.ok(reading && reading.score>=75,JSON.stringify(reading));
  assert.equal(reading.contextRed,true);
  assert.match(reading.label,/Recuperación/);
});

test('NYSE time uses New York DST and generated holiday/early-close rules',()=>{
  assert.equal(usSession(Date.parse('2029-03-12T13:30:00Z')).regular,true);
  assert.equal(usSession(Date.parse('2029-11-23T18:00:00Z')).regular,false);
  assert.equal(usSession(Date.parse('2026-07-02T16:59:00Z')).regular,true);
  assert.equal(usSession(Date.parse('2026-07-02T17:00:00Z')).regular,false);
});

test('watch weakness warning can be disabled without disabling minimum-loss warnings',()=>{
  const journal=new TradeJournal(),base={symbol:'BTCUSDT',price:100,at:now,fresh:true,kind:'Rebote temprano',score:80,low:90,weak:false};
  assert.deepEqual(journal.observe('watch',[base],now,{weaknessAlerts:false}),[]);
  assert.deepEqual(journal.observe('watch',[{...base,at:now+10_000,score:60,weak:true}],now+10_000,{weaknessAlerts:false}),[]);
  assert.deepEqual(journal.observe('watch',[{...base,at:now+20_000,score:60,weak:true}],now+20_000,{weaknessAlerts:true}),['BTCUSDT: Rebote pierde fuerza']);
  const second=new TradeJournal();second.observe('watch',[base],now,{weaknessAlerts:false});
  assert.deepEqual(second.observe('watch',[{...base,price:89,at:now+10_000}],now+10_000,{weaknessAlerts:false}),['BTCUSDT: Mínimo perdido']);
});

test('bStock minimum loss needs a rebound, then distinguishes live break from closed 1m confirmation',()=>{
  const journal=new TradeJournal();
  const base={symbol:'COINUSDT',price:100.2,at:now,fresh:true,kind:'Rebote temprano',score:80,low:100,min4h:100,min24h:99};
  const options={minimumMode:'stock' as const,weaknessAlerts:false};
  assert.deepEqual(journal.observe('bstocks',[base],now,options),[]);
  assert.deepEqual(journal.observe('bstocks',[{...base,price:99.7,at:now+10_000}],now+10_000,options),[]);
  assert.deepEqual(journal.observe('bstocks',[{...base,price:100.7,at:now+20_000}],now+20_000,options),[]);
  assert.deepEqual(journal.observe('bstocks',[{...base,price:99.9,at:now+30_000}],now+30_000,options),[]);
  const provisional=journal.observe('bstocks',[{...base,price:99.7,at:now+40_000}],now+40_000,options);
  assert.match(provisional[0],/Mínimo perdido · provisional.*rebote \+0\.70%.*mínimo 4 h/);
  assert.deepEqual(journal.observe('bstocks',[{...base,price:99.6,at:now+50_000}],now+50_000,options),[]);
  const minute={time:now+10_000,closeTime:now+69_999,open:100,close:99.7};
  const confirmed=journal.observe('bstocks',[{...base,price:99.6,at:now+70_000,minuteBars:[minute],minuteFetchedAt:now+70_000}],now+70_000,options);
  assert.match(confirmed[0],/Mínimo perdido · confirmado cierre 1m/);
  assert.deepEqual(journal.observe('bstocks',[{...base,price:99.5,at:now+80_000,minuteBars:[minute],minuteFetchedAt:now+80_000}],now+80_000,options),[]);
  const changed=new TradeJournal();
  changed.observe('bstocks',[{...base,price:100.7}],now,options);
  assert.match(changed.observe('bstocks',[{...base,kind:'Inusual',price:99.7,at:now+20_000}],now+20_000,options)[0],/provisional/);
  assert.match(changed.observe('bstocks',[{...base,kind:'Inusual',price:99.6,at:now+70_000,minuteBars:[minute],minuteFetchedAt:now+70_000}],now+70_000,options)[0],/confirmado cierre 1m/);
});
