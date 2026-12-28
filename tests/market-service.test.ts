import test from 'node:test';
import assert from 'node:assert/strict';
import { MarketService } from '../src/services/market';
import { knownBStockSymbols } from '../src/utils/scannerUniverse';

test('known stock exclusions preserve bundled symbols when the updated catalogue is smaller',()=>{
  const symbols=knownBStockSymbols({assets:[{symbol:'TOKENXUSDT',asset:'TOKENX',underlying:'TOKENX',conflict:false}],fetchedAt:Date.now(),fallback:false});
  assert.ok(symbols.has('COINBUSDT'));assert.ok(symbols.has('TOKENXUSDT'));assert.ok(!symbols.has('BTCUSDT'));
});

test('crypto scanner modules reject bStocks before any candle request even when explicitly requested',async()=>{
  const calls:string[]=[];
  const service=new MarketService((async(url:string)=>{
    calls.push(url);
    const data=url.includes('exchangeInfo')?{symbols:[{symbol:'COINBUSDT',baseAsset:'COINB',quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}]}:[{symbol:'COINBUSDT',lastPrice:'100',highPrice:'110',lowPrice:'90',quoteVolume:'1000',volume:'10',priceChangePercent:'-10',closeTime:Date.now()}];
    return new Response(JSON.stringify(data));
  }) as typeof fetch);
  for(const module of ['dips','pumps','opportunities'] as const)assert.deepEqual(await service.scan(['COINBUSDT'],module),[]);
  assert.equal(calls.some(url=>url.includes('klines')),false);
});

test('stable/fiat bases are excluded before ticker display and candle scanning, even when volatile', async () => {
  const calls: string[] = [];
  const bases = ['U', 'USDC', 'USD1', 'RLUSD', 'FDUSD', 'EUR', 'USDT', 'BTTC', 'XUSD', 'BFUSD', 'KGST', 'BTC', 'USUAL'];
  const service = new MarketService((async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify(url.includes('exchangeInfo') ? { symbols: bases.map(baseAsset => ({ baseAsset, symbol: `${baseAsset}USDT`, quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true })) } : bases.map(base => ({ symbol: `${base}USDT`, lastPrice: '100', highPrice: '110', lowPrice: '90', quoteVolume: '1000', volume: '10', priceChangePercent: '-10', closeTime: Date.now() }))));
  }) as typeof fetch);
  assert.deepEqual((await service.tickers()).map(t => t.symbol), ['BTCUSDT', 'USUALUSDT']);
  assert.deepEqual(await service.scan(['UUSDT', 'EURUSDT', 'USDCUSDT', 'BTTCUSDT', 'XUSDUSDT', 'BFUSDUSDT', 'KGSTUSDT'], 'bottoms'), []);
  assert.equal(calls.some(url => url.includes('klines')), false);
});

test('verified spot symbols come only from exchangeInfo, never inferred from tickers', async () => {
  const calls: string[] = [];
  const service = new MarketService((async (url: string) => {
    calls.push(url);
    return new Response(JSON.stringify(url.includes('exchangeInfo') ? { symbols: [
      { symbol: 'AAAUSDT', quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true },
      { symbol: 'BBBUSDT', quoteAsset: 'USDT', status: 'BREAK', isSpotTradingAllowed: true },
      { symbol: 'CCCUSDT', quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: false },
    ] } : ['AAAUSDT', 'BBBUSDT', 'FAKEUSDT'].map(symbol => ({ symbol, lastPrice: '100', quoteVolume: '1000', volume: '10', highPrice: '105', lowPrice: '99', priceChangePercent: '0', closeTime: Date.now() }))));
  }) as typeof fetch);
  assert.deepEqual((await service.tickers()).map(t => t.symbol), ['AAAUSDT']);
  await service.tickers(); assert.equal(calls.length, 2);
  assert.ok(calls.every(url => url.startsWith('https://data-api.binance.vision/')));
});
test('429 cooldown honors Retry-After and does not try other exchanges', async () => {
  let now = 1000, calls = 0;
  const service = new MarketService((async () => { calls++; return new Response('{}', { status: 429, headers: { 'Retry-After': '120' } }); }) as typeof fetch, () => now);
  await assert.rejects(service.cached('/test', 0), /429/);
  await assert.rejects(service.cached('/other', 0), /pausa/); assert.equal(calls, 1);
  now += 120_001;
  await assert.rejects(service.cached('/other', 0), /429/); assert.equal(calls, 2);
});
test('aborted queued scans never start another upstream request', async () => {
  const controllers = Array.from({ length: 8 }, () => new AbortController());
  let started = 0;
  const service = new MarketService((async (_url, options) => {
    started++;
    return new Promise<Response>((_resolve, reject) => options!.signal!.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  }) as typeof fetch);
  const requests = controllers.map((controller, i) => service.cached(`/test-${i}`, 0, controller.signal));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(started, 4);
  controllers.forEach(c => c.abort());
  const results = await Promise.allSettled(requests);
  assert.equal(started, 4); assert.ok(results.every(r => r.status === 'rejected'));
});
test('shared requests deduplicate and failures are not cached as successful data', async () => {
  let calls = 0;
  const service = new MarketService((async () => { calls++; await Promise.resolve(); return new Response('{}', { status: 502 }); }) as typeof fetch);
  await Promise.allSettled([service.cached('/test', 1000), service.cached('/test', 1000)]);
  assert.equal(calls, 1);
  await assert.rejects(service.cached('/test', 1000)); assert.equal(calls, 2);
});

test('abortable consumers share downloads without cancelling another consumer', async () => {
  let calls=0, upstream: AbortSignal | undefined, finish!:()=>void;
  const service=new MarketService((async(_url,options)=>{
    calls++;upstream=options!.signal!;
    await new Promise<void>(resolve=>{finish=resolve;});
    return new Response('{"ok":true}');
  }) as typeof fetch);
  const a=new AbortController(),b=new AbortController();
  const first=service.cached('/shared',1000,a.signal),second=service.cached('/shared',1000,b.signal);
  a.abort();await assert.rejects(first,{name:'AbortError'});
  assert.equal(upstream?.aborted,false);finish();
  assert.deepEqual(await second,{ok:true});assert.equal(calls,1);
});

test('all consumers leaving cancels the shared download and a new consumer retries', async () => {
  let calls=0;
  const service=new MarketService((async(_url,options)=>{
    calls++;
    if(calls>1)return new Response('{}');
    return new Promise<Response>((_resolve,reject)=>options!.signal!.addEventListener('abort',()=>reject(options!.signal!.reason),{once:true}));
  }) as typeof fetch);
  const a=new AbortController(),b=new AbortController();
  const first=service.cached('/shared',1000,a.signal),second=service.cached('/shared',1000,b.signal);
  await new Promise(resolve=>setImmediate(resolve));
  a.abort();b.abort();await Promise.allSettled([first,second]);
  await service.cached('/shared',1000);assert.equal(calls,2);
});

test('symbol indexes are reused until exchangeInfo expires',async()=>{
  let now=1000,calls=0;
  const service=new MarketService((async()=>{calls++;return new Response(JSON.stringify({symbols:[{symbol:'AAAUSDT',quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}]}));}) as typeof fetch,()=>now);
  const first=await service.symbols();assert.equal(await service.symbols(),first);
  now+=900001;assert.notEqual(await service.symbols(),first);assert.equal(calls,2);
});

test('live analysis reuses closed candles previously loaded for a historical range',async()=>{
  const hour=3600000,now=10*hour+60000,paths:string[]=[];
  const service=new MarketService((async url=>{
    const path=new URL(String(url));paths.push(path.search);
    const start=Number(path.searchParams.get('startTime'));
    const bars=Array.from({length:11-start/hour},(_,i)=>{const time=start+i*hour;return [time,100,101,99,100,1,time+hour-1,100,1,1,50,0];});
    return new Response(JSON.stringify(bars));
  }) as typeof fetch,()=>now);
  await service.candleCache.range('AAAUSDT','1h',7*hour,10*hour-1,new AbortController().signal);
  const bars=await service.candles('AAAUSDT','1h',4);
  assert.equal(bars.length,4);assert.equal(paths.length,2);
  assert.equal(new URLSearchParams(paths[1]).get('startTime'),String(10*hour));
});

test('B03: scan reutiliza un índice verificado de tickers y no vuelve a descargar /ticker/24hr', async () => {
  const urls: string[] = [], now = 1_800_000_000_000;
  const restTicker = { symbol: 'AAAUSDT', lastPrice: '100', openPrice: '100', highPrice: '101', lowPrice: '99', priceChange: '0', priceChangePercent: '0', quoteVolume: '1000', volume: '10', closeTime: now, count: 10 };
  const service = new MarketService((async (url: string) => {
    urls.push(url);
    if (url.includes('/exchangeInfo')) return new Response(JSON.stringify({ symbols: [{ symbol: 'AAAUSDT', baseAsset: 'AAA', quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true }] }));
    if (url.includes('/ticker/24hr')) return new Response(JSON.stringify([restTicker]));
    const parsed = new URL(url), interval = parsed.searchParams.get('interval');
    const size = interval === '1m' ? 60_000 : interval === '1h' ? 3_600_000 : 300_000;
    const start = Number(parsed.searchParams.get('startTime')), end = Number(parsed.searchParams.get('endTime'));
    const bars = []; for (let at = start; at <= end && bars.length < 1000; at += size) bars.push([at, '100', '101', '99', '100', '10', at + size - 1, '1000', 1, '5', '500', '0']);
    return new Response(JSON.stringify(bars));
  }) as typeof fetch, () => now);
  const index = new Map([['AAAUSDT', { ...restTicker, openTime: 0, weightedAvgPrice: '0', prevClosePrice: '0', lastQty: '0', bidPrice: '0', bidQty: '0', askPrice: '0', askQty: '0', openPrice: '100', firstId: 0, lastId: 0 } as any]]);
  const result = await service.scan(['AAAUSDT'], 'dips', undefined, false, index);
  assert.equal(result.length, 1);
  assert.equal(result[0].symbol, 'AAAUSDT');
  assert.equal(result[0].error, undefined);
  assert.equal(urls.some(url => url.includes('/ticker/24hr')), false, 'con índice no pide tickers');
  assert.ok(urls.some(url => url.includes('/klines')));
  // Sin índice conserva el camino original.
  urls.length = 0;
  const legacy = await service.scan(['AAAUSDT'], 'dips');
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].error, undefined);
  assert.equal(urls.filter(url => url.includes('/ticker/24hr')).length, 1);
});

test('B03: cached con force renueva la instantánea sin romper la deduplicación en curso', async () => {
  let calls = 0;
  const service = new MarketService((async () => { calls++; return new Response(JSON.stringify({ call: calls })); }) as typeof fetch);
  assert.equal((await service.cached('/force-test', 100_000)).call, 1);
  assert.equal((await service.cached('/force-test', 100_000)).call, 1);
  assert.equal((await service.cached('/force-test', 100_000, undefined, undefined, true)).call, 2);
  assert.equal(calls, 2);
});
