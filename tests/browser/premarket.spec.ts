import { expect,test } from '@playwright/test';

test('premarket shows both bStock tables with BTC/ETH as context and numeric sorting',async({page})=>{
  test.setTimeout(90_000);
  const errors:string[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.install({time:new Date('2026-09-29T07:45:00Z')});
  await page.routeWebSocket(/binance\.vision/,socket=>socket.close());
  const symbols=['MSTRBUSDT','COINBUSDT','NVDABUSDT','BTCUSDT','ETHUSDT'];
  await page.route('https://www.binance.com/bapi/**',route=>route.fulfill({json:{code:'000000',data:[
    {type:3,cs:'MSTRBUSDT',ticker:'MSTR',chainId:'56'},
    {type:3,cs:'COINBUSDT',ticker:'COIN',chainId:'56'},
    {type:3,cs:'NVDABUSDT',ticker:'NVDA',chainId:'56'},
  ]}}));
  await page.route('https://data-api.binance.vision/api/v3/**',async route=>{
    const url=new URL(route.request().url()),now=await page.evaluate(()=>Date.now());
    if(url.pathname.endsWith('exchangeInfo'))return route.fulfill({json:{symbols:symbols.map(symbol=>({symbol,baseAsset:symbol.slice(0,-4),quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}))}});
    if(url.pathname.endsWith('ticker/24hr'))return route.fulfill({json:symbols.map(symbol=>({symbol,lastPrice:symbol==='BTCUSDT'?'100':symbol==='ETHUSDT'?'101':'99.4',closeTime:now}))});
    if(url.pathname.endsWith('klines')){
      if(url.searchParams.get('interval')==='1h')return route.fulfill({json:[]});
      if(!url.searchParams.has('startTime'))return route.fulfill({json:[]});
      const start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime')),symbol=url.searchParams.get('symbol'),size=url.searchParams.get('interval')==='1s'?1000:60000;
      const bars=[];for(let at=start;at<=end&&bars.length<1000;at+=size){const minute=Math.floor((at-Date.parse('2026-09-29T00:00:00Z'))/60_000),close=symbol==='BTCUSDT'?100:symbol==='ETHUSDT'?101:minute===1?99.4:minute===2?99.8:99.4,high=minute===0?100:Math.max(close,99.8),low=minute===1?97:minute===3?99.2:Math.min(close,99.4);bars.push([at,String(close),String(high),String(low),String(close),'10',at+size-1,'1000',10,'5','500','0']);}
      return route.fulfill({json:bars});
    }
    return route.fulfill({status:404,json:{}});
  });
  await page.goto('/');
  await page.getByRole('tab',{name:/Mercados abiertos/}).click();
  await page.getByRole('tab',{name:/Premarket.*21:00/}).click();
  const crypto=page.getByRole('table',{name:'Tabla CRYPTO BSTOCKS'}),stocks=page.getByRole('table',{name:'Tabla BSTOCKS premarket'});
  await expect(crypto).toBeVisible();await expect(stocks).toBeVisible();
  const status=page.getByTestId('market-session-status');
  await expect(status).toContainText('Cobertura Premarket: 21:00–11:30');
  await expect(status).toContainText('Estado: En curso');
  await expect(status).toContainText('Hora de Chile');
  await expect(status).toContainText('cruza medianoche');
  await expect(crypto.getByRole('columnheader',{name:'Última caída inusual'})).toBeVisible();
  await expect(stocks.getByRole('columnheader',{name:'Última caída inusual'})).toBeVisible();
  await expect(crypto.locator('tbody tr').first()).toContainText('-2.41% · 1m');
  await expect(page.getByText('BTC · referencia')).toBeVisible();
  await expect(page.getByText('ETH · referencia')).toBeVisible();
  await expect(crypto.getByRole('link',{name:'MSTRBUSDT'})).toBeVisible();
  await expect(page.getByRole('link',{name:'BTCUSDT'})).toHaveCount(0);
  await expect(stocks.getByRole('link',{name:'NVDABUSDT'})).toBeVisible();
  await expect(stocks.getByRole('link',{name:'MSTRBUSDT'})).toHaveCount(0);
  await stocks.getByRole('button',{name:'Ahora %'}).click();
  await expect(stocks.getByRole('button',{name:/Ahora %/})).toContainText('DESC');
  await stocks.getByRole('button',{name:/Ahora %/}).click();
  await expect(stocks.getByRole('button',{name:/Ahora %/})).toContainText('ASC');
  await page.getByRole('tab',{name:/Apertura.*11:30/}).click();
  await expect(status).toContainText('Cobertura Apertura: 11:30–19:00');
  await expect(status).toContainText('Estado: Pendiente');
  await expect(page.getByRole('table',{name:'Tabla Apertura 11:30'}).getByRole('columnheader',{name:/Máx caída %/})).toBeVisible();
  await expect(page.getByRole('table',{name:'Tabla Apertura 11:30'}).getByRole('columnheader',{name:'Última caída inusual'})).toBeVisible();
  await page.getByRole('tab',{name:/Rebotes.*horario configurable/}).click();
  await expect(page.getByRole('table',{name:'Tabla Rebotes'}).getByRole('columnheader',{name:/Score/})).toBeVisible();
  await expect(page.getByRole('table',{name:'Tabla Rebotes'}).getByRole('columnheader',{name:'Última caída inusual'})).toBeVisible();
  await page.getByRole('tab',{name:/Asia.*21:00/}).click();
  await expect(status).toContainText('Cobertura Asia: 21:00–05:00');
  await expect(status).toContainText('Estado: En curso');
  await expect(page.getByRole('table',{name:'Tabla Asia'}).getByRole('columnheader',{name:/Desde mínimo %/})).toBeVisible();
  await expect(page.getByRole('table',{name:'Tabla Asia'}).getByRole('columnheader',{name:'Última caída inusual'})).toBeVisible();
  expect(errors).toEqual([]);
});
