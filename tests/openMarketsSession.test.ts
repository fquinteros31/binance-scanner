import assert from 'node:assert/strict';
import test from 'node:test';
import type { Candle } from '../src/utils/analysis';
import { compareSortValues,evaluateSessionMetrics } from '../src/openMarkets/sessionMetrics';
import { advancePremarketAlerts,premarketStatus } from '../src/openMarkets/premarketAlerts';
import type { PremarketReading } from '../src/openMarkets/premarket';
import { sessionEnd,sessionStart,marketOwnerKey,mergeCatalogSymbols,newCatalogSymbols } from '../src/openMarkets/useOpenMarketData';
import { bounceWindowStart,bounceWindowEnd,nextBounceBoundary,normalizeBounceWindow } from '../src/openMarkets/bounceWindow';
import { historicalSessionWindows,historicalSelectionExplanation } from '../src/openMarkets/historySessions';
import { marketSessionPhase,sessionSpanLabel } from '../src/openMarkets/marketSession';
import { averageCustomDays,averageExtremeMinute,filterCustomDays,customDates,customWindows,summarizeCustomDay,type CustomDateConfig,type CustomDay } from '../src/openMarkets/customDate';
import { evaluateNextWindow,nextUsSessionDate,usRegularWindow } from '../src/openMarkets/customForecast';
import { chileDate,chileTime,chileToUtc } from '../src/historical/time';
import { evaluateOpening,initialStrengthPoints,recoveryPoints } from '../src/openMarkets/calculations';

const start=Date.parse('2026-09-29T07:30:00Z');

test('custom rebound windows use the most recent chosen start and do not switch presets automatically',()=>{
  for(const startTime of ['05:00','10:30','16:00','17:00','22:30','14:15']){
    const config={startTime,endTime:'16:00',live:true};
    const at=chileToUtc('2026-10-21',startTime);
    assert.equal(bounceWindowStart(at,config),at);
    assert.equal(chileDate(bounceWindowStart(at-1,config)),'2026-10-20');
    assert.equal(bounceWindowEnd(at,config)+1,chileToUtc('2026-10-22',startTime));
    assert.equal(nextBounceBoundary(at,config),bounceWindowEnd(at,config)+1);
    assert.equal(sessionStart('bounce',at,config),at);
  }
  const sixteen={startTime:'16:00',endTime:'16:00',live:true};
  assert.equal(sessionStart('bounce',chileToUtc('2026-10-21','17:01'),sixteen),chileToUtc('2026-10-21','16:00'));
});

test('fixed rebound end is exclusive, crosses midnight when needed and applies to historical sessions',()=>{
  const config={startTime:'17:00',endTime:'16:00',live:false},start=chileToUtc('2026-10-21','17:00');
  assert.equal(bounceWindowEnd(start,config),chileToUtc('2026-10-22','16:00')-1);
  assert.equal(bounceWindowEnd(start,{...config,endTime:'18:00'}),chileToUtc('2026-10-21','18:00')-1);
  assert.equal(bounceWindowEnd(start,{...config,endTime:'17:00'}),chileToUtc('2026-10-22','17:00')-1);
  assert.equal(bounceWindowEnd(start,{...config,endTime:'00:00'})+1,chileToUtc('2026-10-22','00:00'));
  const history=historicalSessionWindows('bounce','previous1',chileToUtc('2026-10-22','18:00'),config);
  assert.equal(history[0].start,start);assert.equal(history[0].end,bounceWindowEnd(start,config));
  const dst=chileToUtc('2026-09-05','22:30');
  assert.equal(bounceWindowEnd(dst,{startTime:'22:30',endTime:'04:30',live:false})+1,chileToUtc('2026-09-06','04:30'));
  assert.deepEqual(normalizeBounceWindow({startTime:'no',endTime:'16:00',live:true}),{startTime:'10:30',endTime:'10:30',live:true});
});

const bar=(index:number,open:number,high:number,low:number,close:number):Candle=>({time:start+index*60_000,closeTime:start+(index+1)*60_000-1,open,high,low,close,volume:10,quoteVolume:1000,buyQuoteVolume:500});
test('common session percentages and high/low times use the actual session start price',()=>{
  const result=evaluateSessionMetrics([bar(-1,200,220,190,200),bar(0,100,101.2,99,100),bar(1,100,100,97.8,98.7)],98.7,start,start+120_000);
  assert.ok(result);assert.equal(result.startPrice,100);assert.ok(Math.abs(result.changePct+1.3)<1e-9);
  assert.ok(Math.abs(result.highPct-1.2)<1e-9);assert.ok(Math.abs(result.lowPct+2.2)<1e-9);
  assert.ok(Math.abs(result.recoveryPct-(98.7/97.8-1)*100)<1e-9);
  assert.ok(Math.abs(result.belowHighPct-(98.7/101.2-1)*100)<1e-9);
  assert.equal(result.highTime,start);assert.equal(result.lowTime,start+60_000);
});

test('numeric and chronological sorting keeps missing values last in both directions',()=>{
  for(const direction of ['asc','desc'] as const){
    const numbers=[2,10,1.5,undefined].sort((a,b)=>compareSortValues(a,b,direction));
    assert.deepEqual(numbers,direction==='asc'?[1.5,2,10,undefined]:[10,2,1.5,undefined]);
    const times=[6*60+15,10*60,undefined,5*60+30].sort((a,b)=>compareSortValues(a,b,direction));
    assert.deepEqual(times,direction==='asc'?[330,375,600,undefined]:[600,375,330,undefined]);
  }
});

test('premarket alerts fire on crossings and strict new lows, then rearm',()=>{
  const base={symbol:'MSTRBUSDT',eventActive:true,eventStartTime:start,eventPeakTime:start,numberOfNewLows:0,dropFromEventPeakPct:-.8,recoveryPct:.2,maxRecoveryPctSinceDynamicLow:.2,dynamicLowPrice:99} as PremarketReading;
  const config={dropPct:1,recoveryPct:.5};
  const first=advancePremarketAlerts(undefined,base,config);assert.deepEqual(first.alerts,[]);
  const drop=advancePremarketAlerts(first.state,{...base,dropFromEventPeakPct:-1.2},config);assert.deepEqual(drop.alerts,['caída']);
  const steady=advancePremarketAlerts(drop.state,{...base,dropFromEventPeakPct:-1.4},config);assert.deepEqual(steady.alerts,[]);
  const recovery=advancePremarketAlerts(steady.state,{...base,dropFromEventPeakPct:-1.1,recoveryPct:.6,maxRecoveryPctSinceDynamicLow:.6},config);assert.deepEqual(recovery.alerts,['recuperación']);
  const low=advancePremarketAlerts(recovery.state,{...base,numberOfNewLows:1,dynamicLowPrice:98,recoveryPct:0,maxRecoveryPctSinceDynamicLow:0},config);assert.deepEqual(low.alerts,['nuevo mínimo']);
  const next=advancePremarketAlerts(low.state,{...base,numberOfNewLows:1,dynamicLowPrice:98,recoveryPct:0,maxRecoveryPctSinceDynamicLow:0},config);assert.deepEqual(next.alerts,[]);
  const rearmed=advancePremarketAlerts(next.state,{...base,numberOfNewLows:1,dynamicLowPrice:98,recoveryPct:.6,maxRecoveryPctSinceDynamicLow:.6},config);assert.deepEqual(rearmed.alerts,['recuperación']);
  assert.equal(premarketStatus({...base,recoveryPct:.6},start+120_000,config).action,'REVISAR ENTRADA');
});

test('other open-market sessions retain their times and existing mathematical rules',()=>{
  const now=Date.parse('2026-09-29T14:00:00Z'),us=sessionStart('opening',now),asia=sessionStart('asia',now),crypto=sessionStart('crypto',now);
  assert.equal(chileTime(us),'11:30:00');assert.equal(chileTime(asia),'21:00:00');assert.equal(chileTime(crypto),'21:00:00');
  assert.equal(chileDate(asia),'2026-09-28');assert.equal(asia,crypto);
  assert.equal(chileDate(crypto),'2026-09-28');assert.equal(chileTime(sessionEnd('crypto',crypto)+1),'11:30:00');
  assert.equal(chileTime(sessionEnd('asia',asia)+1),'05:00:00');
  assert.equal(chileTime(sessionEnd('opening',us)+1),'19:00:00');
  assert.equal(evaluateOpening([bar(0,100,100.1,99.7,99.8),bar(1,99.8,101,99.8,100.8)],{triggerPct:.5,invalidationPct:-.2})?.status,'INVALIDADO');
  assert.equal(initialStrengthPoints(3),20);assert.equal(recoveryPoints(.8),25);
});

test('Asia starts at 21:00 Chile and keeps the same session through 05:00',()=>{
  const evening=chileToUtc('2026-09-28','21:00');
  assert.equal(sessionStart('asia',evening),evening);
  assert.equal(sessionStart('asia',chileToUtc('2026-09-29','00:00')),evening);
  assert.equal(sessionStart('asia',chileToUtc('2026-09-29','04:59')),evening);
  assert.equal(sessionEnd('asia',evening)+1,chileToUtc('2026-09-29','05:00'));
  assert.equal(sessionStart('asia',chileToUtc('2026-09-29','20:59')),evening);
  assert.equal(sessionStart('asia',chileToUtc('2026-09-29','21:00')),chileToUtc('2026-09-29','21:00'));
});

test('10:30+ rebounds retain their opening through next-day 10:29 in Chile',()=>{
  const opening=chileToUtc('2026-09-29','10:30'),nextOpening=chileToUtc('2026-09-30','10:30');
  assert.equal(sessionStart('bounce',opening),opening);
  assert.equal(sessionStart('bounce',chileToUtc('2026-09-29','23:59')),opening);
  assert.equal(sessionStart('bounce',chileToUtc('2026-09-30','00:01')),opening);
  assert.equal(sessionStart('bounce',nextOpening-1),opening);
  assert.equal(sessionEnd('bounce',opening)+1,nextOpening);
  assert.equal(sessionStart('bounce',nextOpening),nextOpening);
  assert.equal(chileTime(sessionEnd('bounce',opening)),'10:29:59');
  assert.equal(chileTime(sessionEnd('opening',sessionStart('opening',opening))+1),'19:00:00');
  const beforeDst=chileToUtc('2026-09-05','10:30');
  assert.equal(sessionEnd('bounce',beforeDst)+1,chileToUtc('2026-09-06','10:30'));
});

test('previous sessions and four-day range use each Chile date and daylight-saving offset',()=>{
  const now=chileToUtc('2026-09-30','12:00');
  const yesterday=historicalSessionWindows('bounce','previous1',now);
  assert.equal(yesterday.length,1);
  assert.equal(chileDate(yesterday[0].start),'2026-09-29');
  assert.equal(chileTime(yesterday[0].start),'10:30:00');
  assert.equal(chileTime(yesterday[0].end),'10:29:59');
  const range=historicalSessionWindows('asia','range4',now);
  assert.deepEqual(range.map(window=>window.date),['2026-09-26','2026-09-27','2026-09-28','2026-09-29']);
  assert.equal(range.at(-1)!.end,chileToUtc('2026-09-30','05:00')-1);
  const beforeOpen=chileToUtc('2026-09-30','09:00');
  assert.equal(historicalSessionWindows('opening','previous1',beforeOpen)[0].date,'2026-09-29');
  const dst=historicalSessionWindows('bounce','range4',chileToUtc('2026-09-07','12:00'));
  assert.equal(dst[2].end+1,chileToUtc('2026-09-06','10:30'));
});

test('custom-date business presets and ranges select Chile calendar dates',()=>{
  const now=chileToUtc('2026-09-28','14:00');
  const config:CustomDateConfig={preset:'5',date:'2026-09-28',fromDate:'2026-09-25',toDate:'2026-09-28',weekdaysOnly:true,startTime:'10:30',endTime:'10:31'};
  assert.deepEqual(customDates(config,now),['2026-09-22','2026-09-23','2026-09-24','2026-09-25','2026-09-28']);
  assert.deepEqual(customDates({...config,preset:'last'},now),['2026-09-25']);
  assert.deepEqual(customDates({...config,preset:'range'},now),['2026-09-25','2026-09-28']);
  assert.equal(customWindows(config,now)[0].start,chileToUtc('2026-09-22','10:30'));
  const overnight=customWindows({...config,startTime:'18:00',endTime:'05:00'},now)[0];
  assert.equal(overnight.start,chileToUtc('2026-09-22','18:00'));
  assert.equal(overnight.end,chileToUtc('2026-09-23','05:00')+59999);
});

test('custom-date overnight windows include the next calendar day and respect Chile DST',()=>{
  const now=chileToUtc('2026-09-30','12:00');
  const base:CustomDateConfig={preset:'single',date:'2026-09-25',fromDate:'2026-09-25',toDate:'2026-09-25',weekdaysOnly:true,startTime:'18:00',endTime:'05:00'};
  const friday=customWindows(base,now)[0];
  assert.equal(friday.start,chileToUtc('2026-09-25','18:00'));
  assert.equal(friday.end,chileToUtc('2026-09-26','05:00')+59999);
  assert.equal(chileDate(friday.end),'2026-09-26');
  const spring=customWindows({...base,date:'2026-09-05'},now)[0];
  assert.equal(spring.end,chileToUtc('2026-09-06','05:00')+59999);
  assert.equal((spring.end+1-spring.start)/3600000,10+1/60);
  assert.throws(()=>customWindows({...base,date:'2026-09-05',endTime:'00:30'},now),/no existe en Chile/);
});

test('custom-date seconds mode evaluates exact 30, 60 and 120 second windows',()=>{
  const now=chileToUtc('2026-09-29','11:00');
  const base:CustomDateConfig={preset:'single',date:'2026-09-29',fromDate:'2026-09-29',toDate:'2026-09-29',weekdaysOnly:true,startTime:'10:30',endTime:'13:30',secondsMode:true,durationSeconds:60};
  for(const duration of [30,60,120]){
    const window=customWindows({...base,durationSeconds:duration},now)[0];
    assert.equal(window.resolution,'1s');assert.equal(window.end-window.start+1,duration*1000);
    assert.equal(chileTime(window.end+1),duration===30?'10:30:30':duration===60?'10:31:00':'10:32:00');
    const bars=Array.from({length:duration},(_,index):Candle=>{const time=window.start+index*1000;return {time,closeTime:time+999,open:100,high:index===duration-1?110:101,low:index===1?90:99,close:index===duration-1?105:100,volume:1,quoteVolume:100,buyQuoteVolume:50};});
    const result=summarizeCustomDay(window,bars,now);
    assert.equal(result.quality,'OK');assert.ok(Math.abs(result.changePct!-5)<1e-9);
    assert.equal(result.lowTime,window.start+1000);assert.equal(result.highTime,window.start+(duration-1)*1000);
    assert.equal(summarizeCustomDay(window,bars.filter(bar=>bar.time!==window.start+1000),now).quality,'GAP_API');
  }
  assert.throws(()=>customWindows({...base,durationSeconds:0},now),/entre 1 y 600/);
  assert.throws(()=>customWindows({...base,durationSeconds:601},now),/entre 1 y 600/);
});

test('overnight custom-date summary and average extreme hours use the whole window',()=>{
  const now=chileToUtc('2026-09-28','10:00');
  const config:CustomDateConfig={preset:'single',date:'2026-09-25',fromDate:'2026-09-25',toDate:'2026-09-25',weekdaysOnly:true,startTime:'18:00',endTime:'05:00'};
  const window=customWindows(config,now)[0];
  const count=Math.floor((window.end-window.start)/60000)+1;
  const bars=Array.from({length:count},(_,index):Candle=>{const time=window.start+index*60000,low=index===300?90:99,high=index===600?115:110,close=index===count-1?105:100;return {time,closeTime:time+59999,open:100,high,low,close,volume:1,quoteVolume:100,buyQuoteVolume:50};});
  const result=summarizeCustomDay(window,bars,now);
  assert.equal(result.quality,'OK');assert.ok(Math.abs(result.changePct!-5)<1e-9);
  assert.equal(chileTime(result.lowTime!),'23:00:00');
  assert.equal(chileTime(result.highTime!),'04:00:00');
  assert.equal(result.extremeOrder,'MIN_THEN_MAX');
  const next={...result,date:'2026-09-26',start:chileToUtc('2026-09-26','18:00'),lowTime:chileToUtc('2026-09-27','02:00')};
  assert.equal(averageExtremeMinute([result,next],'lowTime'),24*60+30);
});

test('custom-date live end spans from a prior date to the current Chile minute',()=>{
  const first=chileToUtc('2026-09-28','10:35');
  const config:CustomDateConfig={preset:'today',date:'2026-09-28',fromDate:'2026-09-28',toDate:'2026-09-28',weekdaysOnly:true,startTime:'10:30',endTime:'10:31',live:true};
  assert.equal(customWindows(config,first)[0].end,chileToUtc('2026-09-28','10:35')+59999);
  assert.equal(customWindows(config,first+60000)[0].end,chileToUtc('2026-09-28','10:36')+59999);
  const yesterday=customWindows({...config,preset:'single',date:'2026-09-27',startTime:'18:00'},first);
  assert.equal(yesterday.length,1);assert.equal(yesterday[0].start,chileToUtc('2026-09-27','18:00'));
  assert.equal(yesterday[0].end,chileToUtc('2026-09-28','10:35')+59999);
  const range=customWindows({...config,preset:'range',fromDate:'2026-09-26',toDate:'2026-09-28',weekdaysOnly:false,startTime:'18:00'},first);
  assert.equal(range.length,1);assert.equal(range[0].start,chileToUtc('2026-09-26','18:00'));
  assert.equal(range[0].end,yesterday[0].end);
  const last=customWindows({...config,preset:'last'},first);
  assert.equal(last.length,1);assert.equal(last[0].start,chileToUtc('2026-09-25','10:30'));
});

test('custom-date averages only complete minute windows and preserves daily explanation',()=>{
  const first={date:'2026-09-25',start:chileToUtc('2026-09-25','10:30'),end:chileToUtc('2026-09-25','10:31')+59999};
  const second={date:'2026-09-28',start:chileToUtc('2026-09-28','10:30'),end:chileToUtc('2026-09-28','10:31')+59999};
  const candle=(time:number,open:number,close:number):Candle=>({time,closeTime:time+59999,open,high:Math.max(open,close),low:Math.min(open,close),close,volume:1,quoteVolume:100,buyQuoteVolume:50});
  const a=summarizeCustomDay(first,[candle(first.start,100,101),candle(first.start+60000,101,102)],chileToUtc('2026-09-29','12:00'));
  const b=summarizeCustomDay(second,[candle(second.start,100,99),candle(second.start+60000,99,98)],chileToUtc('2026-09-29','12:00'));
  assert.ok(Math.abs(a.changePct!-2)<1e-9);assert.ok(Math.abs(b.changePct!+2)<1e-9);
  assert.ok(Math.abs(averageCustomDays([a,b]).changePct!)<1e-9);
  const gap=summarizeCustomDay(second,[candle(second.start,100,99)],chileToUtc('2026-09-29','12:00'));
  assert.equal(gap.quality,'GAP_API');assert.equal(gap.changePct,undefined);
  assert.ok(Math.abs(averageCustomDays([a,gap]).changePct!-2)<1e-9);
  const partial=summarizeCustomDay(first,[candle(first.start,100,101)],first.start+90000);
  assert.equal(partial.quality,'EN_CURSO');assert.ok(Math.abs(partial.changePct!-1)<1e-9);
});

test('custom-date extrema identify their order and recovery from the minimum',()=>{
  const start=chileToUtc('2026-09-28','10:30'),window={date:'2026-09-28',start,end:start+119999},now=start+86400000;
  const candle=(at:number,open:number,high:number,low:number,close:number):Candle=>({time:at,closeTime:at+59999,open,high,low,close,volume:1,quoteVolume:100,buyQuoteVolume:50});
  const lowFirst=summarizeCustomDay(window,[candle(start,100,101,90,94),candle(start+60000,94,105,93,95)],now);
  assert.equal(lowFirst.extremeOrder,'MIN_THEN_MAX');
  assert.ok(Math.abs(lowFirst.lowPct!+10)<1e-9);assert.ok(Math.abs(lowFirst.highPct!-5)<1e-9);
  assert.ok(Math.abs(lowFirst.recoveryPct!-(95/90-1)*100)<1e-9);
  assert.ok(Math.abs(lowFirst.recoveredDropSharePct!-50)<1e-9);
  const highFirst=summarizeCustomDay(window,[candle(start,100,105,99,103),candle(start+60000,103,104,90,95)],now);
  assert.equal(highFirst.extremeOrder,'MAX_THEN_MIN');
  const sameMinute=summarizeCustomDay(window,[candle(start,100,105,90,94),candle(start+60000,94,100,93,95)],now);
  assert.equal(sameMinute.extremeOrder,'SAME_MINUTE');
});

test('custom-date average extrema hours use Chile wall-clock time and ignore invalid days',()=>{
  const first={date:'2026-09-05',start:chileToUtc('2026-09-05','10:30'),end:chileToUtc('2026-09-05','11:30'),changePct:1,lowTime:chileToUtc('2026-09-05','10:30'),highTime:chileToUtc('2026-09-05','11:00'),quality:'OK'} as CustomDay;
  const second={...first,date:'2026-09-07',start:chileToUtc('2026-09-07','10:30'),end:chileToUtc('2026-09-07','11:30'),lowTime:chileToUtc('2026-09-07','10:34'),highTime:chileToUtc('2026-09-07','11:04')};
  const missing={...first,changePct:undefined,lowTime:chileToUtc('2026-09-05','08:00'),quality:'GAP_API'} as CustomDay;
  assert.equal(averageExtremeMinute([first,second,missing],'lowTime'),10*60+32);
  assert.equal(averageExtremeMinute([first,second,missing],'highTime'),11*60+2);
  assert.equal(averageExtremeMinute([missing],'lowTime'),undefined);
});

test('regular New York window follows its DST, holidays and early close',()=>{
  const september=usRegularWindow('2026-09-30');
  assert.ok(september);
  assert.equal(chileTime(september.start),'10:30:00');
  assert.equal(chileTime(september.end+1),'17:00:00');
  assert.equal(usRegularWindow('2026-09-07'),undefined);
  assert.equal(nextUsSessionDate('2026-09-04'),'2026-09-08');
  const early=usRegularWindow('2026-11-27');
  assert.ok(early);assert.equal(early.end-early.start+1,210*60000);
});

test('next-window scores use preceding sessions only and distinguish selected hours from full-session outcomes',()=>{
  const dates=['2026-09-28','2026-09-29','2026-09-30','2026-10-01','2026-10-02','2026-10-05'];
  const returns=[1,-1,.1,2,-2,1];
  const selected=dates.map((date,index)=>({date,start:chileToUtc(date,'10:30'),end:chileToUtc(date,'13:30'),changePct:returns[index],quality:'OK'} as CustomDay));
  const full=selected.map(day=>({...day,changePct:1}));
  const same=evaluateNextWindow(selected),regular=evaluateNextWindow(selected,full);
  assert.equal(same.status,'READY');assert.equal(regular.status,'READY');
  assert.equal(same.targetDate,'2026-10-06');assert.equal(same.sample,5);assert.equal(regular.sample,5);
  assert.equal(regular.counts?.UP,5);assert.ok(regular.scores!.UP>same.scores!.UP);
  assert.equal(Object.values(same.scores!).reduce((sum,value)=>sum+value,0),100);
  assert.equal(evaluateNextWindow([...selected.slice(0,-1),{...selected.at(-1)!,quality:'EN_CURSO'}]).status,'IN_PROGRESS');
  const future={...full.at(-1)!,date:'2026-10-06',changePct:-100};
  assert.deepEqual(evaluateNextWindow(selected,[...full,future]).scores,regular.scores);
});


test('specific rebound dates use the selected Chile day, configured overnight end and current cutoff',()=>{
  const config={startTime:'22:30',endTime:'05:00',live:false};
  const now=chileToUtc('2026-10-21','16:00');
  assert.deepEqual(historicalSessionWindows('bounce','date:2026-10-19',now,config),[{
    date:'2026-10-19',start:chileToUtc('2026-10-19','22:30'),end:chileToUtc('2026-10-20','05:00')-1
  }]);
  const live={startTime:'05:00',endTime:'05:00',live:true};
  assert.deepEqual(historicalSessionWindows('bounce','date:2026-10-21',now,live),[{
    date:'2026-10-21',start:chileToUtc('2026-10-21','05:00'),end:now-1
  }]);
  for(const date of ['2026-10-21','2026-10-22','2026-02-30','','invalid']){
    assert.deepEqual(historicalSessionWindows('bounce',`date:${date}`,now,config),[]);
  }
  const dst=historicalSessionWindows('bounce','date:2026-09-05',now,config);
  assert.equal(dst[0].end+1,chileToUtc('2026-09-06','05:00'));
});


test('custom-date drop filtering masks nonmatching dates without affecting the original history',()=>{
  const first={date:'2026-10-19',start:chileToUtc('2026-10-19','10:30'),end:chileToUtc('2026-10-19','13:30'),changePct:2,lowPct:-3,highPct:5,lowTime:chileToUtc('2026-10-19','11:00'),highTime:chileToUtc('2026-10-19','12:00'),quality:'OK'} as CustomDay;
  const second={...first,date:'2026-10-20',changePct:10,lowPct:-2,highPct:20};
  const third={...first,date:'2026-10-21',changePct:-4,lowPct:-5,quality:'EN_CURSO'} as CustomDay;
  const missing={date:'2026-10-22',start:first.start,end:first.end,quality:'GAP_API'} as CustomDay;
  const days=[first,second,third,missing];
  const result=filterCustomDays(days,-3);
  assert.equal(result.length,4);
  assert.equal(result[0],first);assert.equal(result[2],third);assert.equal(result[3],missing);
  assert.deepEqual(result[1],{date:second.date,start:second.start,end:second.end,quality:'FILTRADO'});
  assert.equal(averageCustomDays(result).valid,2);
  assert.equal(averageCustomDays(result).changePct,-1);
  assert.equal(averageCustomDays(result).lowPct,-4);
  assert.equal(averageExtremeMinute(result,'lowTime'),11*60);
  assert.equal(second.changePct,10);
  assert.equal(filterCustomDays(days,0),days);
  assert.equal(filterCustomDays([first],-3.1)[0].quality,'FILTRADO');
});


test('custom-date recovery filtering combines thresholds on the same day and includes exact boundaries',()=>{
  const base={date:'2026-10-19',start:1,end:2,changePct:1,quality:'OK'} as CustomDay;
  const days=[{...base,lowPct:-4,recoveryPct:1},{...base,date:'2026-10-20',lowPct:-1,recoveryPct:3},{...base,date:'2026-10-21',lowPct:-3,recoveryPct:2},{...base,date:'2026-10-22',lowPct:-5,recoveryPct:undefined}];
  assert.deepEqual(filterCustomDays(days,-3,2).map(day=>day.quality),['FILTRADO','FILTRADO','OK','FILTRADO']);
  assert.deepEqual(filterCustomDays(days,0,2).map(day=>day.quality),['FILTRADO','OK','OK','FILTRADO']);
  assert.deepEqual(filterCustomDays(days,-3,0).map(day=>day.quality),['OK','FILTRADO','OK','OK']);
  assert.equal(filterCustomDays(days,0,0),days);
  assert.equal(filterCustomDays([days[2]],0,2.1)[0].quality,'FILTRADO');
  assert.equal(filterCustomDays([{...base,recoveryPct:NaN}],0,2)[0].quality,'FILTRADO');
  assert.equal(filterCustomDays([{...base,recoveryPct:(102/100-1)*100}],0,2)[0].quality,'OK');
});

test('G03 overnight rebound keeps 04:59 as last minute and explains future or nonexistent dates',()=>{
  const config={startTime:'22:30',endTime:'05:00',live:false};
  const start=chileToUtc('2026-10-19','22:30');
  const end=bounceWindowEnd(start,config);
  assert.equal(chileDate(end),'2026-10-20');
  assert.equal(chileTime(end,false),'04:59');
  assert.equal(sessionSpanLabel(start,end),'19/10/2026 22:30 → 20/10/2026 05:00');
  const now=chileToUtc('2026-10-20','12:00');
  const windows=historicalSessionWindows('bounce','date:2026-10-19',now,config);
  assert.equal(windows.length,1);
  assert.equal(windows[0].start,start);
  assert.equal(windows[0].end,end);
  assert.equal(chileTime(windows[0].end,false),'04:59');
  assert.equal(historicalSessionWindows('bounce','date:2026-10-21',chileToUtc('2026-10-21','17:00'),config).length,0);
  assert.match(historicalSelectionExplanation('bounce','date:2026-10-21',chileToUtc('2026-10-21','17:00'),config)??'',/21\/10\/2026 aún no comienza a las 22:30 en Chile/);
  assert.equal(historicalSelectionExplanation('bounce','date:2026-10-19',now,config),null);
  // 00:30 del 6 de septiembre de 2026 no existe en Chile por el salto de horario.
  assert.match(historicalSelectionExplanation('bounce','date:2026-09-06',chileToUtc('2026-09-07','12:00'),{startTime:'00:30',endTime:'05:00',live:false})??'',/no existe en Chile/);
  assert.match(historicalSelectionExplanation('bounce','date:2026-02-30',now,config)??'',/no existe en Chile|no tiene un formato válido/);
  assert.equal(historicalSelectionExplanation('bounce','live',now,config),null);
});

test('G03 market owner key, session phases and catalog version guards stay isolated',()=>{
  const start=chileToUtc('2026-10-19','22:30'),end=bounceWindowEnd(start,{startTime:'22:30',endTime:'05:00',live:false});
  assert.notEqual(marketOwnerKey('bounce',start,end,0),marketOwnerKey('bounce',start,end,1));
  assert.notEqual(marketOwnerKey('bounce',start,end,1),marketOwnerKey('asia',start,end,1));
  assert.notEqual(marketOwnerKey('bounce',start,end,1),marketOwnerKey('bounce',start+1,end,1));
  assert.equal(marketSessionPhase(start-1,start,end),'Pendiente');
  assert.equal(marketSessionPhase(start,start,end),'En curso');
  assert.equal(marketSessionPhase(end,start,end),'En curso');
  assert.equal(marketSessionPhase(end+1,start,end),'Cerrada');
  assert.equal(marketSessionPhase(start,start,end,true),'Parcial');
  assert.deepEqual(mergeCatalogSymbols(['AAAUSDT','BBBUSDT'],['AAAUSDT'],true),['AAAUSDT','BBBUSDT'],'fallback incompleto no cierra la sesión');
  assert.deepEqual(mergeCatalogSymbols(['AAAUSDT','BBBUSDT'],['AAAUSDT'],false),['AAAUSDT']);
  assert.deepEqual(newCatalogSymbols(['AAAUSDT','BBBUSDT'],['AAAUSDT','BBBUSDT','CCCUSDT']),['CCCUSDT']);
  assert.deepEqual(mergeCatalogSymbols(['AAAUSDT','BBBUSDT'],['AAAUSDT','AAAUSDT'],true),['AAAUSDT','BBBUSDT']);
});
