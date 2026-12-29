import test,{beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import type { Candle } from '../src/utils/analysis';
import { marketClient } from '../src/services/market';
import { MarketError, isRateLimitError } from '../src/services/marketError';
import { clearLargeHistoryCache } from '../src/largeCandles/service';
import { dropEvent,evaluateDropRebound,summarizeDrops } from '../src/largeCandles/drops';
import { scanDropSymbol,scanLargeDrops,validateDropQuery,type DropQuery } from '../src/largeCandles/dropService';
import { dropReportFiles } from '../src/largeCandles/dropReport';

const at=Date.parse('2026-10-01T10:00:00Z');
const bar=(time=at,low=90,close=92):Candle=>({time,closeTime:time+59999,open:100,high:110,low,close,volume:1,quoteVolume:100,buyQuoteVolume:50});
const event=()=>dropEvent(bar(),5)!;
const minutes=(high=95,close=93)=>Array.from({length:60},(_,i)=>({...bar(at+(i+1)*60000),open:92,high,low:90,close}));
const query:DropQuery={thresholdPct:5,timeframe:'1m',reboundHours:1,start:at,end:at+300000,scope:'custom',symbols:['AAAUSDT'],minVolumeUSDT:0};
const raw=(c:Candle)=>[c.time,c.open,c.high,c.low,c.close,c.volume,c.closeTime,c.quoteVolume,1,.5,50,0];
beforeEach(()=>{clearLargeHistoryCache();marketClient.releaseHistoryData();});

test('large drops use opening to minimum, strict threshold and positive volume, including recovered wicks',()=>{
  assert.equal(dropEvent(bar(at,95),5),undefined);
  assert.equal(dropEvent({...bar(),volume:0},5),undefined);
  assert.equal(dropEvent({...bar(),low:0},5),undefined);
  assert.equal(dropEvent({...bar(),close:NaN},5),undefined);
  const recovered=dropEvent(bar(at,90,101),5)!;
  assert.ok(Math.abs(recovered.dropPct-10)<1e-9);assert.ok(Math.abs(recovered.closePct-1)<1e-9);
});

test('rebound evaluation ignores the earlier candle high and distinguishes completed, partial and absent rebounds',()=>{
  const partial=evaluateDropRebound(event(),minutes(),1,at+7200000);
  assert.equal(partial.outcome,'partial');assert.equal(partial.maximumPrice,95);assert.equal(partial.recoveredPct,50);assert.equal(partial.observed,60);
  const none=evaluateDropRebound({...event(),close:90},minutes(90,90).map(c=>({...c,open:90,low:90})),1,at+7200000);
  assert.equal(none.outcome,'none');assert.equal(none.recoveredPct,0);
  const inCandle=evaluateDropRebound({...event(),close:100},[],1,at+60000);
  assert.equal(inCandle.outcome,'full');assert.equal(inCandle.recoveredAt,event().closeAt);
  const returns=minutes();returns[10]={...returns[10],high:100};returns[59]={...returns[59],close:91};
  const full=evaluateDropRebound(event(),returns,1,at+7200000);
  assert.equal(full.outcome,'full');assert.equal(full.recoveredPct,100);assert.equal(full.latestRecoveredPct,10);
  assert.equal(full.recoveredAt,returns[10].time);
});

test('unfinished windows and missing minutes never become an asserted failed recovery',()=>{
  assert.equal(evaluateDropRebound(event(),minutes(),1,at+31*60000).outcome,'watching');
  const gapped=minutes().filter((_,i)=>i!==10);
  assert.equal(evaluateDropRebound(event(),gapped,1,at+7200000).outcome,'incomplete');
  assert.equal(evaluateDropRebound(event(),minutes(),1,at+7200000,'HTTP 503').outcome,'incomplete');
  gapped[0]={...gapped[0],high:100};
  const proven=evaluateDropRebound(event(),gapped,1,at+7200000,'HTTP 503');
  assert.equal(proven.outcome,'full');assert.equal(proven.error,'HTTP 503');
  const laterLower=minutes();laterLower[1]={...laterLower[1],low:80};
  const reading=evaluateDropRebound(event(),laterLower,1,at+7200000);
  assert.equal(reading.subsequentLow,80);assert.equal(reading.recoveredPct,50);
});

test('drop scanning reuses cached history, merges recovery windows and observes past the selected fall period',async t=>{
  const original=marketClient.cached,calls:URL[]=[];t.after(()=>{marketClient.cached=original;});
  marketClient.cached=async path=>{
    const url=new URL(path,'https://example.test');calls.push(url);
    const start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
    if(url.searchParams.get('interval')==='1d'){const time=Math.floor(start/86400000)*86400000;return [raw({...bar(time,80),closeTime:time+86400000-1})];}
    return Array.from({length:Math.min(1000,(end-start)/60000+1)},(_,i)=>{const time=start+i*60000;return raw(time===at||time===at+120000?bar(time):{...bar(time),open:92,high:time===at+20*60000?100:95,low:91,close:92});});
  };
  const result=await scanDropSymbol('AAAUSDT',query,at+172800000,new AbortController().signal,()=>{});
  assert.equal(result.events.length,2);assert.equal(result.events[0].outcome,'full');assert.equal(result.events[0].observed,60);
  assert.equal(result.counts.full,2);assert.equal(result.observed,5);assert.equal(result.expected,5);
  assert.ok(calls.some(url=>Number(url.searchParams.get('endTime'))>query.end));
  assert.ok(calls.every(url=>url.searchParams.get('interval')!=='1s'));
  const before=calls.length;
  await scanDropSymbol('AAAUSDT',query,at+172800000,new AbortController().signal,()=>{});assert.equal(calls.length,before);
});

test('drop daily screening uses the downward bound and invalid settings fail before network calls',async t=>{
  const original=marketClient.cached;t.after(()=>{marketClient.cached=original;});
  marketClient.cached=async path=>{assert.match(path,/interval=1d/);const start=Number(new URL(path,'https://example.test').searchParams.get('startTime'));return [raw({...bar(start,95,95),high:100,closeTime:start+86400000-1})];};
  const result=await scanDropSymbol('AAAUSDT',query,at+7200000,new AbortController().signal,()=>{});
  assert.equal(result.events.length,0);assert.equal(result.screened,5);assert.equal(result.observed,0);
  for(const reboundHours of [0,169,1.5,NaN])assert.throws(()=>validateDropQuery({...query,reboundHours}),/1 a 168/);
  assert.throws(()=>validateDropQuery({...query,thresholdPct:100}),/menor que 100/);
  const c=new AbortController();c.abort();await assert.rejects(scanDropSymbol('AAAUSDT',query,at+7200000,c.signal,()=>{}));
});

test('B04: una pausa tipada detiene el escaneo de caídas en lugar de guardar fallos parciales',async t=>{
  const original=marketClient.cached,retryAt=at+60_000,statuses:string[]=[];
  t.after(()=>{marketClient.cached=original;});
  marketClient.cached=async path=>{
    statuses.push(path);
    throw new MarketError('Binance solicita una pausa · reintento en 01:00','rate-limit',{status:429,retryAt});
  };
  await assert.rejects(()=>scanDropSymbol('AAAUSDT',query,at+172800000,new AbortController().signal,()=>{}),(error:unknown)=>isRateLimitError(error)&&error.retryAt===retryAt);
  assert.equal(statuses.length,1);
});

test('drop reports contain recovery evidence, apply the visible filter and retain ordered byte cuts',async()=>{
  const partial=evaluateDropRebound(event(),minutes(),1,at+7200000),full={...partial,outcome:'full' as const,recoveredPct:100};
  const events=Array.from({length:40},(_,i)=>({...partial,at:at+i*60000,closeAt:at+(i+1)*60000-1}));
  const row=summarizeDrops('AAAUSDT',[...events,{...full,at:at+40*60000}],41,0,41,'1m');
  const files=await dropReportFiles([row],query,'partial',at+7200000,4096);
  assert.ok(files.length>1);
  for(const [i,file] of files.entries()){assert.ok(Buffer.byteLength(file.content)<=4096);assert.ok(file.name.endsWith('parte_'+String(i+1).padStart(6,'0')+'.md'));}
  const all=files.map(file=>file.content).join('\n');
  assert.match(all,/Caída recuperada máxima/);assert.match(all,/Rebote incompleto/);assert.match(all,/50.000%/);
  assert.equal(all.match(/^\| 01\/10\/2026/gm)?.length,40);
});


test('the drops universe excludes stock tokens even in a manual selection',async t=>{
  const original=marketClient.cached,originalFetch=globalThis.fetch;t.after(()=>{marketClient.cached=original;globalThis.fetch=originalFetch;});
  globalThis.fetch=async()=>new Response(JSON.stringify({code:'000000',data:[{type:3,cs:'TESTBUSDT',ticker:'TEST',chainId:56}]}));
  marketClient.cached=async path=>{
    if(path==='/exchangeInfo')return {symbols:['AAAUSDT','BBBUSDT','COINBUSDT','TESTBUSDT'].map(symbol=>({symbol,baseAsset:symbol.slice(0,-4),quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}))};
    if(path==='/ticker/24hr')return [{symbol:'AAAUSDT',quoteVolume:'1000000'},{symbol:'BBBUSDT',quoteVolume:'100'}];
    const start=Number(new URL(path,'https://example.test').searchParams.get('startTime'));
    return [raw({...bar(start,99,100),high:101,closeTime:start+86400000-1})];
  };
  const seen:string[]=[];
  await scanLargeDrops({...query,symbols:['AAAUSDT','COINBUSDT','TESTBUSDT']},row=>seen.push(row.symbol),()=>{},new AbortController().signal);
  assert.deepEqual(seen,['AAAUSDT']);
  await assert.rejects(scanLargeDrops({...query,symbols:['UNKNOWNUSDT']},()=>{},()=>{},new AbortController().signal),/No disponibles/);
});

test('G06 drop summary separates coverage counts and reports declare ongoing observation', async () => {
  assert.equal(dropEvent(bar(at, 95), 5), undefined);
  assert.ok(dropEvent(bar(at, 94), 5));
  const atClose = at + 59_999;
  const observing = evaluateDropRebound(event(), [], 1, atClose + 60_000);
  assert.equal(observing.outcome, 'watching');
  assert.equal(observing.maximumPrice, event().close);
  const summary = summarizeDrops('AAAUSDT', [observing], 100, 100, 250, '1m');
  assert.equal(summary.observedCandles, 100);
  assert.equal(summary.discardedDaily, 100);
  assert.equal(summary.expectedCandles, 250);
  assert.equal(summary.missingCandles, 50);
  assert.equal(summary.coverageComplete, false);
  const files = await dropReportFiles([summary], query, 'all', atClose + 60_000);
  assert.match(files[0].content, /Observación: en curso \(resultados parciales/);
  assert.match(files[0].content, /Cobertura parcial: 1 de 1 filas/);
  assert.match(files[0].content, /Solo se exportan las filas y eventos visibles/);
  const complete = summarizeDrops('AAAUSDT', [], 0, 100, 100, '1m');
  assert.equal(complete.coverageComplete, true);
  assert.equal(complete.missingCandles, 0);
});
