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
  const now=Math.floor(Date.now()/3600000)*3600000,klinesCalls:string[]=[];
  await page.routeWebSocket(/binance\.vision/,socket=>socket.close());
  await page.route('https://**/*',route=>{
    const url=new URL(route.request().url());
    if(url.pathname.endsWith('/klines')){
      klinesCalls.push(url.search);
      if(url.searchParams.get('symbol')==='BADUSDT'&&url.searchParams.get('interval')==='1h'){
        const time=now-3600000;
        return route.fulfill({json:[[time,100,101,99,100,1,time+3599999,100,1,50,50,0]]});
      }
    }
    return route.fulfill({json:[]});
  });
  await page.goto('/');
  const results=await page.evaluate(async(now)=>{
    const storePath='/src/services/candleStore.ts',metricsPath='/src/services/performanceMetrics.ts',marketPath='/src/services/market.ts';
    const {IndexedCandleStore}=await import(storePath),{PerformanceMetrics}=await import(metricsPath),{marketClient}=await import(marketPath);
    const metrics=new PerformanceMetrics();
    const store=new IndexedCandleStore(metrics,()=>now,'test_limited_candles',2);
    const candle=(time:number)=>({time,closeTime:time+3599999,open:100,high:101,low:99,close:100,volume:1,quoteVolume:100,buyQuoteVolume:50});
    store.write('AAAUSDT','1h',[candle(now-3600000),candle(now),{...candle(now-7200000),close:999}],now);
    await store.flush();
    const valid=await store.read('AAAUSDT','1h',now-7200000,now+3600000);
    store.write('BBBUSDT','1h',[candle(now-3600000),candle(now-7200000)],now);await store.flush();
    const after=await store.read('AAAUSDT','1h',now-7200000,now);
    store.write('SECUSDT','1s',[{...candle(now-1000),time:now-1000,closeTime:now-1}],now);await store.flush();
    const restored=await new Promise<{valid:number;seconds:number}>((resolve,reject)=>{
      const request=indexedDB.open('test_limited_candles',1);
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result,tx=db.transaction('chunks','readwrite');
        tx.objectStore('chunks').put({id:'CCCUSDT:1h:0',series:'CCCUSDT:1h',start:0,touchedAt:now,bars:[
          candle(now-3600000),
          {...candle(now-7200000),closeTime:now-7200000+1000},
          {...candle(now-10800000),buyQuoteVolume:101},
          {...candle(now-14400000),buyQuoteVolume:100.00005},
          {...candle(now-18000000),close:150},
        ]});
        tx.onerror=()=>{db.close();reject(tx.error);};
        tx.oncomplete=()=>{
          db.close();
          store.read('CCCUSDT','1h',0,now).then(bars=>{
            const count=new Promise<number>((done,fail)=>{
              const check=indexedDB.open('test_limited_candles',1);
              check.onerror=()=>fail(check.error);
              check.onsuccess=()=>{
                const db2=check.result,read=db2.transaction('chunks').objectStore('chunks').getAll();
                read.onerror=()=>{db2.close();fail(read.error);};
                read.onsuccess=()=>{const seconds=(read.result as Array<{series:string}>).filter(chunk=>chunk.series.endsWith(':1s')).length;db2.close();done(seconds);};
              };
            });
            count.then(seconds=>resolve({valid:bars.length,seconds})).catch(reject);
          },reject);
        };
      };
    });
    // Cuota agotada al escribir: se aísla, se cierra la conexión y se notifica el estado.
    const quotaMetrics=new PerformanceMetrics(),quotaStatuses:Array<{available:boolean;reason:string}>=[];
    const quota=new IndexedCandleStore(quotaMetrics,()=>now,'test_quota_candles');
    quota.subscribe(status=>quotaStatuses.push(status));
    await quota.read('AAAUSDT','1h',now-3600000,now);
    quota.write('AAAUSDT','1h',[candle(now-3600000)],now);
    const originalTransaction=IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction=(function(this:IDBDatabase,...args:unknown[]){
      if(this.name==='test_quota_candles'&&args[1]==='readwrite')throw new DOMException('Cuota simulada','QuotaExceededError');
      return (originalTransaction as any).apply(this,args);
    }) as typeof IDBDatabase.prototype.transaction;
    try{await quota.flush();}finally{IDBDatabase.prototype.transaction=originalTransaction;}
    const quotaAfter={status:quota.getStatus(),errors:quotaMetrics.storageErrors,read:(await quota.read('AAAUSDT','1h',now-3600000,now)).length,notified:quotaStatuses.at(-1)};
    // Versión nueva abierta por otra pestaña: se cierra la conexión y se informa.
    const versionStore=new IndexedCandleStore(new PerformanceMetrics(),()=>now,'test_version_candles');
    await versionStore.read('AAAUSDT','1h',now-3600000,now);
    await new Promise<void>((resolve,reject)=>{
      const request=indexedDB.open('test_version_candles',2);
      request.onupgradeneeded=()=>{};
      request.onsuccess=()=>{request.result.close();resolve();};
      request.onerror=()=>reject(request.error);
      request.onblocked=()=>reject(new Error('La versión quedó bloqueada'));
    });
    const versionAfter=versionStore.getStatus();
    // Una vela inválida guardada en disco se descarta al leer y se recupera desde la red.
    await new Promise<void>((resolve,reject)=>{
      const request=indexedDB.open('market_candles_v1',1);
      request.onupgradeneeded=()=>{
        const chunks=request.result.createObjectStore('chunks',{keyPath:'id'});
        chunks.createIndex('range',['series','start']);
        request.result.createObjectStore('usage',{keyPath:'id'});
      };
      request.onsuccess=()=>{
        const db=request.result,bucket=7*86400000,start=Math.floor((now-3600000)/bucket)*bucket;
        const tx=db.transaction('chunks','readwrite');
        tx.objectStore('chunks').put({id:`BADUSDT:1h:${start}`,series:'BADUSDT:1h',start,touchedAt:now,bars:[{...candle(now-3600000),close:999}]});
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onerror=()=>{db.close();reject(tx.error);};
      };
      request.onerror=()=>reject(request.error);
    });
    const beforeBad=await marketClient.storage.read('BADUSDT','1h',now-3600000,now-1);
    const recovered=await marketClient.candleCache.range('BADUSDT','1h',now-3600000,now-1,new AbortController().signal);
    await marketClient.storage.flush();
    const storedBad=await marketClient.storage.read('BADUSDT','1h',now-3600000,now-1);
    const blocked=new IndexedCandleStore(new PerformanceMetrics(),()=>now,'test_blocked_candles');
    Object.defineProperty(globalThis,'indexedDB',{configurable:true,get:()=>{throw new Error('Storage denied');}});
    const fallback=await blocked.read('AAAUSDT','1h',now-3600000,now);
    blocked.write('AAAUSDT','1h',[candle(now-3600000)],now);await blocked.flush();
    return {valid:valid.length,remaining:after.length,count:metrics.storedCandles,fallback:fallback.length,restored,quotaAfter,versionAfter,beforeBad:beforeBad.length,recovered:recovered.length,storedBad:storedBad.length};
  },now);
  expect(results).toEqual({
    valid:1,remaining:0,count:2,fallback:0,restored:{valid:2,seconds:0},
    quotaAfter:{status:{available:false,reason:'quota'},errors:1,read:0,notified:{available:false,reason:'quota'}},
    versionAfter:{available:false,reason:'version'},
    beforeBad:0,recovered:1,storedBad:1,
  });
  expect(klinesCalls.some(search=>search.includes('symbol=BADUSDT')&&search.includes('interval=1h'))).toBe(true);
});

test('F07 borrar solo la caché de velas conserva estrellas, horarios, diario, alertas, archivos y otras bases; IndexedDB denegado muestra aviso', async ({ page }) => {
  const preserved:Record<string,string>={
    binance_scanner_pins:JSON.stringify(['AAAUSDT']),
    open_markets_bounce_presets:JSON.stringify([{id:'horario-1',name:'Apertura',window:{start:'09:30',end:'16:00'}}]),
    scanner_trade_journal_v1:JSON.stringify({records:[] ,positions:{AAAUSDT:{price:100,openedAt:1,fee:0.1,high:101,lastAt:1}},fee:0.1,episodes:[]}),
    binance_scanner_history:JSON.stringify([{id:'alerta-1',symbol:'AAAUSDT',source:'scanner',observedAt:1000,priceAtTrigger:1}]),
  };
  await page.routeWebSocket(/binance\.vision/, socket => socket.close());
  await page.route('https://**/*', route => route.fulfill({ json: [] }));
  await page.addInitScript(values => { for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value); }, preserved);
  await page.goto('/');
  const seeded = await page.evaluate(async () => {
    const modulePath = '/src/services/market.ts'; const { marketClient } = await import(modulePath);
    const now = Math.floor(Date.now() / 3600000) * 3600000;
    const candle = { time: now - 3600000, closeTime: now - 1, open: 100, high: 101, low: 99, close: 100, volume: 1, quoteVolume: 100, buyQuoteVolume: 50 };
    marketClient.storage.write('AAAUSDT', '1h', [candle], now); await marketClient.storage.flush();
    await new Promise<void>((resolve, reject) => { const request = indexedDB.open('otra_base', 1); request.onupgradeneeded = () => request.result.createObjectStore('datos'); request.onsuccess = () => { request.result.close(); resolve(); }; request.onerror = () => reject(request.error); });
    await new Promise<void>((resolve, reject) => { const request = indexedDB.open('archivos_reportes', 1); request.onupgradeneeded = () => request.result.createObjectStore('datos'); request.onsuccess = () => { const db = request.result; const tx = db.transaction('datos', 'readwrite'); tx.objectStore('datos').put('reporte-guardado', 'archivo-1'); tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => { db.close(); reject(tx.error); }; }; request.onerror = () => reject(request.error); });
    return { stored: marketClient.metrics.snapshot().storedCandles, status: marketClient.storage.getStatus() };
  });
  expect(seeded.status.available).toBe(true);
  expect(seeded.stored).toBe(1);
  const before = await page.evaluate(keys => Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])), Object.keys(preserved));
  expect(JSON.parse(before.binance_scanner_history ?? '[]')).toHaveLength(1);
  expect(JSON.parse(before.binance_scanner_pins ?? '[]')).toEqual(['AAAUSDT']);
  await page.getByRole('button', { name: 'Rendimiento', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Rendimiento de la aplicación' });
  await panel.getByRole('button', { name: 'Borrar solo caché de velas', exact: true }).click();
  await expect(panel.getByRole('alert')).toContainText('¿Borrar 1 velas guardadas');
  await panel.getByRole('button', { name: 'Confirmar borrado de caché', exact: true }).click();
  await expect(panel).toContainText('Caché de velas borrada.');
  const after = await page.evaluate(async (keys) => {
    const modulePath = '/src/services/market.ts'; const { marketClient } = await import(modulePath);
    const databases = await indexedDB.databases();
    const file = await new Promise<string | null>((resolve, reject) => { const request = indexedDB.open('archivos_reportes', 1); request.onerror = () => reject(request.error); request.onsuccess = () => { const db = request.result; const read = db.transaction('datos').objectStore('datos').get('archivo-1'); read.onsuccess = () => { db.close(); resolve((read.result as string | undefined) ?? null); }; read.onerror = () => { db.close(); reject(read.error); }; }; });
    return {
      localStorage: Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])),
      databases: databases.map(item => item.name), stored: marketClient.metrics.snapshot().storedCandles, file,
    };
  }, Object.keys(preserved));
  expect(after.localStorage).toEqual(before);
  expect(after.databases).toContain('otra_base');
  expect(after.databases).toContain('archivos_reportes');
  expect(after.databases).not.toContain('market_candles_v1');
  expect(after.stored).toBe(0);
  expect(after.file).toBe('reporte-guardado');

  const denied = await page.context().newPage();
  await denied.addInitScript(() => { Object.defineProperty(window, 'indexedDB', { configurable: true, get() { throw new Error('Storage denied'); } }); });
  await denied.routeWebSocket(/binance\.vision/, socket => socket.close());
  await denied.route('https://**/*', route => route.fulfill({ json: [] }));
  await denied.goto('/');
  await denied.getByRole('button', { name: 'Rendimiento', exact: true }).click();
  await expect(denied.getByTestId('local-cache-unavailable')).toContainText('Caché local no disponible');
  await expect(denied.getByRole('button', { name: 'Borrar solo caché de velas', exact: true })).toBeVisible();
  await denied.close();
});
