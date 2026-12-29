import test from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../src/utils/analysis';
import { largeEvent,summarizeLargeCandles,filteredEvents,type LargeSettings } from '../src/largeCandles/analysis';
import { eventReportWindow,generateLargeCandleReport } from '../src/largeCandles/report';
import { scanLargeSymbol,scanLargeCandles,validateLargeQuery,clearLargeHistoryCache,type LargeQuery } from '../src/largeCandles/service';
import { marketClient } from '../src/services/market';
import { MarketError, isRateLimitError } from '../src/services/marketError';
import { largeCoverageStatus, resolveLargeDateRange } from '../src/largeCandles/validation';

test.beforeEach(()=>{clearLargeHistoryCache();marketClient.releaseHistoryData();});

const settings:LargeSettings={thresholdPct:5,retentionPct:50,basis:'open',timeframe:'1m'};
const candle=(time=0,high=106,close=100):Candle=>({time,closeTime:time+59999,open:100,high,low:99,close,volume:10,quoteVolume:1000,buyQuoteVolume:500});
const query:LargeQuery={...settings,start:0,end:86400000,scope:'custom',symbols:['AAAUSDT'],minVolumeUSDT:0};
const raw=(bar:Candle)=>[bar.time,bar.open,bar.high,bar.low,bar.close,bar.volume,bar.closeTime,bar.quoteVolume,1,5,bar.buyQuoteVolume,0];

test('event report paginates seconds, merges overlapping windows and keeps each event separate',async()=>{
  const original=marketClient.cached,at=Date.parse('2026-10-01T03:10:00Z'),requests:URL[]=[];
  const events=[largeEvent(candle(at),settings)!,largeEvent(candle(at+600000),settings)!];
  marketClient.cached=async(path)=>{
    const url=new URL(path,'https://example.test');requests.push(url);
    assert.equal(url.searchParams.get('interval'),'1s');
    assert.equal(url.searchParams.get('symbol'),'AAAUSDT');
    const start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
    return Array.from({length:Math.min(1000,(end-start)/1000+1)},(_,i)=>raw({...candle(start+i*1000),closeTime:start+i*1000+999}));
  };
  try{
    assert.deepEqual(eventReportWindow(events[0]),{start:at-600000,end:at+599000});
    const file=await generateLargeCandleReport('AAAUSDT',[...events,events[0]],settings,new AbortController().signal);
    assert.ok(file.name.startsWith('AAAUSDT_velas_grandes_1m_'));
    assert.equal(requests.length,2);
    assert.equal(Number(requests[0].searchParams.get('startTime')),at-600000);
    assert.equal(Number(requests[1].searchParams.get('endTime')),at+1199000);
    assert.equal((file.content.match(/^- Cobertura: 1200\/1200/gm)??[]).length,2);
    assert.equal((file.content.match(/^\| 2026-/gm)??[]).length,2400);
    assert.match(file.content,/\| -600 \|/);assert.match(file.content,/\| 599 \|/);
    assert.equal((file.content.match(/^- Estado: COMPLETO/gm)??[]).length,2);
  }finally{marketClient.cached=original;}
});

test('event reports flag missing seconds, future seconds and API failures and honor cancellation',async()=>{
  const original=marketClient.cached,originalNow=Date.now,at=Date.parse('2026-10-01T03:10:00Z');
  const event=largeEvent(candle(at),settings)!;
  Date.now=()=>at+60000;
  marketClient.cached=async(path)=>{
    const url=new URL(path,'https://example.test'),start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
    assert.ok(end< Date.now());
    return Array.from({length:(end-start)/1000+1},(_,i)=>raw({...candle(start+i*1000),closeTime:start+i*1000+999})).filter((_,i)=>i!==5);
  };
  try{
    const file=await generateLargeCandleReport('AAAUSDT',[event],settings,new AbortController().signal);
    assert.match(file.content,/659\/660.*faltantes: 1; pendientes futuros: 540/);
    assert.match(file.content,/Estado: DATOS_INCOMPLETOS/);
    marketClient.releaseHistoryData();
    marketClient.cached=async()=>{throw new Error('Fallo Binance');};
    const failed=await generateLargeCandleReport('AAAUSDT',[event],settings,new AbortController().signal);
    assert.match(failed.content,/Estado: ERROR_API/);assert.match(failed.content,/Fallo Binance/);
    const controller=new AbortController();controller.abort();
    await assert.rejects(generateLargeCandleReport('AAAUSDT',[event],settings,controller.signal));
    await assert.rejects(generateLargeCandleReport('AAAUSDT',[],settings,new AbortController().signal),/No hay eventos/);
  }finally{marketClient.cached=original;Date.now=originalNow;}
});

test('counts upward wicks even when the candle closes red, with a strict threshold',()=>{
  assert.equal(largeEvent(candle(0,105),settings),undefined);
  const event=largeEvent({...candle(0,106,98),low:97},settings)!;
  assert.ok(event.risePct>5);
  assert.equal(event.outcome,'consumed');
  assert.ok(event.retainedPct<0);
  assert.equal(largeEvent({...candle(),volume:0},settings),undefined);
  assert.equal(largeEvent({...candle(0,104,100),low:90},settings),undefined);
  assert.ok(largeEvent({...candle(0,104,100),low:90},{...settings,basis:'low'}));
});

test('classifies consumption and conservation at that candle close, with configurable retention',()=>{
  assert.equal(largeEvent(candle(0,110,104),settings)!.outcome,'consumed');
  assert.equal(largeEvent(candle(0,110,105),settings)!.outcome,'maintained');
  assert.equal(largeEvent(candle(0,110,110),settings)!.outcome,'atHigh');
  assert.equal(largeEvent(candle(0,110,105),{...settings,retentionPct:60})!.outcome,'consumed');
  assert.equal(largeEvent(candle(0,110,109.995),{...settings,retentionPct:100})!.outcome,'consumed');
});

test('frequency deduplicates timestamps and handles same-day bursts, absent events and single events',()=>{
  const events=[largeEvent(candle(86400000,110,105),settings)!,largeEvent(candle(0,106,100),settings)!,largeEvent(candle(2*86400000,110,110),settings)!];
  const summary=summarizeLargeCandles('AAAUSDT',[...events,events[0]],4320,4320,'1m');
  assert.equal(summary.events.length,3);
  assert.equal(summary.averageGapDays,1);
  assert.equal(summary.eventsPerDay,1);
  assert.deepEqual(summary.counts,{consumed:1,maintained:1,atHigh:1});
  assert.equal(filteredEvents(summary,'maintained').length,2);
  assert.equal(filteredEvents(summary,'consumed').length,1);
  assert.equal(summarizeLargeCandles('AAAUSDT',[],0,1440,'1m').eventsPerDay,undefined);
  assert.equal(summarizeLargeCandles('AAAUSDT',[events[0]],1440,1440,'1m').averageGapDays,undefined);
  const burst=summarizeLargeCandles('AAAUSDT',[largeEvent(candle(60000),settings)!,largeEvent(candle(120000),settings)!],1440,1440,'1m');
  assert.ok(burst.averageGapDays!<.001);
  assert.equal(burst.eventDays,1);
});

test('history pagination counts only closed complete candles and continues beyond 1000 bars',async()=>{
  const original=marketClient.cached,calls:string[]=[];
  marketClient.cached=async(path)=>{
    calls.push(path);
    if(path.includes('interval=1d'))return [];
    const url=new URL(path,'https://example.test'),start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
    return Array.from({length:Math.min(1000,(end-start)/60000+1)},(_,i)=>raw(candle(start+i*60000,106,i%2?105:100)));
  };
  try{
    const row=await scanLargeSymbol('AAAUSDT',query,86400000,new AbortController().signal,()=>{});
    assert.equal(calls.length,3);assert.equal(row.observed,1440);assert.equal(row.expected,1440);assert.equal(row.events.length,1440);
    const partial=await scanLargeSymbol('AAAUSDT',{...query,start:30000,end:180000},150000,new AbortController().signal,()=>{});
    assert.equal(partial.expected,1);assert.equal(partial.observed,1);
    assert.equal(partial.events[0].at,60000);
    assert.ok(partial.events.every(event=>event.closeAt<150000));
  }finally{marketClient.cached=original;}
});

test('missing bars and errors preserve partial results without calling them complete',async()=>{
  const original=marketClient.cached;let requests=0;
  marketClient.cached=async(path)=>{if(path.includes('interval=1d'))return [];requests++;if(requests===1)return [raw(candle(0))];throw new Error('Binance respondió HTTP 503');};
  try{
    const row=await scanLargeSymbol('AAAUSDT',{...query,end:180000},180000,new AbortController().signal,()=>{});
    assert.equal(row.events.length,1);assert.equal(row.observed,1);assert.equal(row.expected,3);
    assert.match(row.error!,/503/);
    const c=new AbortController();c.abort();
    await assert.rejects(()=>scanLargeSymbol('AAAUSDT',query,86400000,c.signal,()=>{}));
    const retryAt=Date.now()+90_000;
    marketClient.cached=async()=>{throw new MarketError('Binance solicita una pausa · reintento en 01:30','rate-limit',{status:429,retryAt});};
    await assert.rejects(()=>scanLargeSymbol('AAAUSDT',query,86400000,new AbortController().signal,()=>{}),(error:unknown)=>isRateLimitError(error)&&error.retryAt===retryAt);
  }finally{marketClient.cached=original;}
});

test('B04: los errores tipados separan pausa (detiene el análisis) de fallo recuperable (queda en la fila)',async()=>{
  const original=marketClient.cached;
  try{
    marketClient.cached=async path=>{
      if(path.includes('interval=1d'))return [];
      throw new MarketError('No se pudo conectar con Binance','recoverable');
    };
    const row=await scanLargeSymbol('AAAUSDT',{...query,end:180000},180000,new AbortController().signal,()=>{});
    assert.match(row.error??'',/No se pudo conectar con Binance/);
    assert.equal(row.observed,0);
    const retryAt=180000+60_000;
    marketClient.cached=async()=>{throw new MarketError('Binance solicita una pausa · reintento en 01:00','rate-limit',{status:418,retryAt});};
    await assert.rejects(()=>scanLargeSymbol('AAAUSDT',{...query,end:180000},180000,new AbortController().signal,()=>{}),(error:unknown)=>isRateLimitError(error)&&error.retryAt===retryAt);
  }finally{marketClient.cached=original;}
});

test('custom universe validates symbols; broad universe applies the current volume filter',async()=>{
  const original=marketClient.cached,originalFetch=globalThis.fetch;const rows:string[]=[];
  globalThis.fetch=async()=>new Response(JSON.stringify({code:'000000',data:[{type:3,cs:'TESTBUSDT',ticker:'TEST',chainId:56}]}),{status:200});
  marketClient.cached=async(path)=>{
    if(path==='/exchangeInfo')return {symbols:['AAAUSDT','BBBUSDT','TESTBUSDT','COINBUSDT'].map(symbol=>({symbol,baseAsset:symbol.slice(0,-4),quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}))};
    if(path==='/ticker/24hr')return [{symbol:'AAAUSDT',quoteVolume:'1000000'},{symbol:'BBBUSDT',quoteVolume:'100'},{symbol:'TESTBUSDT',quoteVolume:'2000000'},{symbol:'COINBUSDT',quoteVolume:'2000000'}];
    return [];
  };
  try{
    await scanLargeCandles({...query,scope:'crypto',minVolumeUSDT:500000},row=>rows.push(row.symbol),()=>{},new AbortController().signal);
    assert.deepEqual(rows,['AAAUSDT']);
    rows.length=0;
    await scanLargeCandles({...query,symbols:['AAAUSDT','TESTBUSDT','COINBUSDT']},row=>rows.push(row.symbol),()=>{},new AbortController().signal);
    assert.deepEqual(rows,['AAAUSDT']);
    await assert.rejects(()=>scanLargeCandles({...query,symbols:['MISSINGUSDT']},()=>{},()=>{},new AbortController().signal),/No disponibles/);
    assert.throws(()=>validateLargeQuery({...query,thresholdPct:0}),/umbral/);
    assert.throws(()=>validateLargeQuery({...query,start:query.end}),/período/);
    assert.throws(()=>validateLargeQuery({...query,retentionPct:101}),/conservación/);
  }finally{marketClient.cached=original;globalThis.fetch=originalFetch;}
});

test('daily bounds safely prune quiet days without losing consumed wicks and reuse completed history',async()=>{
  const original=marketClient.cached,day=86400000,calls:string[]=[];
  marketClient.cached=async(path)=>{
    calls.push(path);
    if(path.includes('interval=1d'))return Array.from({length:7},(_,i)=>raw({...candle(i*day,i===3?110:101,100),closeTime:(i+1)*day-1,low:i===3?90:99}));
    const url=new URL(path,'https://example.test'),start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
    assert.ok(start>=3*day&&end<4*day,'fine requests only visit the day that can contain a qualifying candle');
    return Array.from({length:Math.min(1000,(end-start)/60000+1)},(_,i)=>raw(candle(start+i*60000,start+i*60000===3*day+600000?110:101,100)));
  };
  try{
    const result=await scanLargeSymbol('AAAUSDT',{...query,end:7*day},8*day,new AbortController().signal,()=>{});
    assert.equal(calls.length,3); // Full 1m history would need eleven pages.
    assert.equal(result.events.length,1);assert.equal(result.events[0].outcome,'consumed');
    assert.equal(result.observed,1440);assert.equal(result.screened,8640);assert.equal(result.expected,10080);
    assert.equal(result.eventsPerDay,1/7);
    const again=await scanLargeSymbol('AAAUSDT',{...query,end:7*day,thresholdPct:6},8*day,new AbortController().signal,()=>{});
    assert.equal(calls.length,3,'repeated analysis makes no new history requests');
    assert.equal(again.events.length,1);
  }finally{marketClient.cached=original;}
});

test('daily screening does not discard a day containing an exactly qualifying low-to-high bound',async()=>{
  const original=marketClient.cached;
  marketClient.cached=async(path)=>path.includes('interval=1d')?[raw({...candle(0,106,100),low:100,closeTime:86400000-1})]:[raw({...candle(0,106,100),low:100})];
  try{
    const result=await scanLargeSymbol('AAAUSDT',{...query,end:60000},86400000,new AbortController().signal,()=>{});
    assert.equal(result.screened,0);assert.equal(result.events.length,1);
  }finally{marketClient.cached=original;}
});


test('event second details compact quiet spans but preserve an intrasecond round trip',async()=>{
  const original=marketClient.cached,at=Date.parse('2026-10-01T03:10:00Z');
  marketClient.cached=async path=>{
    const url=new URL(path,'https://example.test'),start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
    return Array.from({length:Math.min(1000,(end-start)/1000+1)},(_,i)=>{
      const time=start+i*1000,move=time===at;
      return [time,100,move?105:100,move?95:100,100,1,time+999,10,1,.5,5,0];
    });
  };
  try{
    const report=await generateLargeCandleReport('AAAUSDT',[largeEvent(candle(at),settings)!],settings,new AbortController().signal);
    assert.match(report.content,/Cobertura: 1200\/1200/);
    assert.equal(report.content.match(/^\| 2026-/gm)?.length,3);
    assert.match(report.content,/SIN_MOVIMIENTO × 600/);assert.match(report.content,/SIN_MOVIMIENTO × 599/);
    assert.match(report.content,/100 \| 105 \| 95 \| 100/);
    assert.match(report.content,/600 \| 6000/);
  }finally{marketClient.cached=original;}
});

test('G06 shared validation and summary expose differentiated coverage counts', () => {
  const partial = summarizeLargeCandles('AAAUSDT', [], 100, 150, '1m');
  assert.equal(partial.observedCandles, 100);
  assert.equal(partial.discardedDaily, 0);
  assert.equal(partial.expectedCandles, 150);
  assert.equal(partial.missingCandles, 50);
  assert.equal(partial.coverageComplete, false);
  const complete = summarizeLargeCandles('AAAUSDT', [], 0, 100, '1m', undefined, 100);
  assert.equal(complete.missingCandles, 0);
  assert.equal(complete.coverageComplete, true);
  assert.equal(largeCoverageStatus([complete], 0), 'Sin eventos, cobertura completa.');
  assert.equal(largeCoverageStatus([partial], 0), 'No se pudo verificar todo el periodo.');
  assert.equal(largeCoverageStatus([complete], 2), 'Cobertura completa.');
  const now = Date.parse('2026-10-02T15:00:00Z');
  assert.throws(() => resolveLargeDateRange({ period: 'custom', start: '2026-10-03', end: '2026-10-02' }, now), /rango/);
  assert.throws(() => resolveLargeDateRange({ period: 'custom', start: '2026-02-30', end: '2026-03-01' }, now), /fechas/);
  assert.throws(() => resolveLargeDateRange({ period: 'custom', start: '2026-10-01', end: '2026-10-03' }, now), /hasta hoy/);
  assert.equal(resolveLargeDateRange({ period: 'custom', start: '2026-10-01', end: '2026-10-03' }, now, { allowFuture: true }).endDate, '2026-10-03');
});
