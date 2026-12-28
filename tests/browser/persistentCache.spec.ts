import { test,expect } from '@playwright/test';

test('closed history survives reload; open candles are fetched again and performance is visible',async({page})=>{
  const calls:URL[]=[],errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  const now=Date.parse('2026-10-22T15:35:20Z'),start=Date.parse('2026-10-22T13:30:00Z');
  await page.clock.install({time:new Date(now)});await page.clock.pauseAt(new Date(now));
  await page.routeWebSocket(/binance\.vision/,socket=>socket.close());
  await page.route('https://www.binance.com/bapi/**',route=>route.fulfill({json:{code:'000000',data:[{type:3,cs:'MSTRBUSDT',ticker:'MSTR'}]}}));
  await page.route('https://data-api.binance.vision/api/v3/**',async route=>{
    const url=new URL(route.request().url());calls.push(url);
    if(url.pathname.endsWith('exchangeInfo'))return route.fulfill({json:{symbols:[{symbol:'MSTRBUSDT',baseAsset:'MSTRB',quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}]}});
    if(url.pathname.endsWith('ticker/24hr'))return route.fulfill({json:[{symbol:'MSTRBUSDT',lastPrice:'101',closeTime:now}]});
    if(url.pathname.endsWith('klines')){
      const interval=url.searchParams.get('interval'),size=interval==='1s'?1000:60000;
      if(interval==='1h'||!url.searchParams.has('startTime'))return route.fulfill({json:[]});
      const first=Number(url.searchParams.get('startTime')),last=Number(url.searchParams.get('endTime'));
      const bars=[];for(let time=first;time<=last&&bars.length<1000;time+=size)bars.push([time,100,102,99,101,10,time+size-1,1000,1,5,500,0]);
      return route.fulfill({json:bars});
    }
    return route.fulfill({json:[]});
  });
  await page.goto('/');
  const table=page.getByRole('table',{name:'Tabla Rebotes',exact:true});
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await page.evaluate(async()=>{const modulePath='/src/services/market.ts';const {marketClient}=await import(modulePath);await marketClient.storage.flush();});
  expect(calls.some(url=>url.searchParams.get('interval')==='1m'&&Number(url.searchParams.get('startTime'))===start)).toBeTruthy();
  const before=calls.length;await page.reload();await expect(table.locator('tbody tr')).toHaveCount(1);
  const reloadBars=calls.slice(before).filter(url=>url.searchParams.get('interval')==='1m'&&url.searchParams.get('symbol')==='MSTRBUSDT'&&url.searchParams.has('startTime'));
  expect(reloadBars.length).toBeGreaterThan(0);
  expect(reloadBars.every(url=>Number(url.searchParams.get('startTime'))>=Math.floor(now/60000)*60000)).toBeTruthy();
  await page.getByRole('button',{name:'Rendimiento',exact:true}).click();
  const panel=page.getByRole('region',{name:'Rendimiento de la aplicación'});await expect(panel).toBeVisible();
  await expect(panel.getByText('Velas recuperadas del guardado local')).toBeVisible();
  const restored=await page.evaluate(async()=>{const modulePath='/src/services/market.ts';return (await import(modulePath)).marketClient.metrics.snapshot().restoredCandles;});
  expect(restored).toBeGreaterThan(0);expect(errors).toEqual([]);
});

test('disk cache validates closed data, enforces its limit and falls back when storage is unavailable',async({page})=>{
  await page.routeWebSocket(/binance\.vision/,socket=>socket.close());
  await page.route('https://**/*',route=>route.fulfill({json:[]}));
  await page.goto('/');
  const results=await page.evaluate(async()=>{
    const storePath='/src/services/candleStore.ts',metricsPath='/src/services/performanceMetrics.ts';
    const {IndexedCandleStore}=await import(storePath),{PerformanceMetrics}=await import(metricsPath);
    const metrics=new PerformanceMetrics(),now=Math.floor(Date.now()/3600000)*3600000;
    const store=new IndexedCandleStore(metrics,()=>now,'test_limited_candles',2);
    const candle=(time:number)=>({time,closeTime:time+3599999,open:100,high:101,low:99,close:100,volume:1,quoteVolume:100,buyQuoteVolume:50});
    store.write('AAAUSDT','1h',[candle(now-3600000),candle(now),{...candle(now-7200000),close:999}],now);
    await store.flush();
    const valid=await store.read('AAAUSDT','1h',now-7200000,now+3600000);
    store.write('BBBUSDT','1h',[candle(now-3600000),candle(now-7200000)],now);await store.flush();
    const after=await store.read('AAAUSDT','1h',now-7200000,now);
    const blocked=new IndexedCandleStore(new PerformanceMetrics(),()=>now,'test_blocked_candles');
    Object.defineProperty(globalThis,'indexedDB',{configurable:true,get:()=>{throw new Error('Storage denied');}});
    const fallback=await blocked.read('AAAUSDT','1h',now-3600000,now);
    blocked.write('AAAUSDT','1h',[candle(now-3600000)],now);await blocked.flush();
    return {valid:valid.length,remaining:after.length,count:metrics.storedCandles,fallback:fallback.length};
  });
  expect(results).toEqual({valid:1,remaining:0,count:2,fallback:0});
});
