import { test,expect } from '@playwright/test';

test('market overview stays visible across all modules and refreshes in reports',async({page})=>{
  test.setTimeout(180000);
  const stocks=['COINBUSDT','MSTRBUSDT','CRCLBUSDT','HOODBUSDT','INTCBUSDT'],symbols=['BTCUSDT',...stocks],errors:string[]=[];
  let change=2;
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.install();
  await page.routeWebSocket(/binance\.vision/,socket=>socket.close());
  await page.route('https://www.binance.com/bapi/**',route=>route.fulfill({json:{code:'000000',data:stocks.map(cs=>({type:3,cs,ticker:cs.slice(0,-5),multiplier:'1',chainId:'56'}))}}));
  await page.route('https://data-api.binance.vision/api/v3/**',async route=>{
    const url=new URL(route.request().url()),now=await page.evaluate(()=>Date.now());
    if(url.pathname.endsWith('exchangeInfo'))return route.fulfill({json:{symbols:symbols.map(symbol=>({symbol,baseAsset:symbol.slice(0,-4),quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}))}});
    if(url.pathname.endsWith('24hr'))return route.fulfill({json:symbols.map(symbol=>({symbol,lastPrice:'100',openPrice:'100',highPrice:'103',lowPrice:'97',priceChangePercent:String(change),quoteVolume:'1000000',volume:'10000',closeTime:now,count:100}))});
    if(url.pathname.endsWith('klines')){
      const size=url.searchParams.get('interval')==='1d'?86400000:url.searchParams.get('interval')==='1h'?3600000:url.searchParams.get('interval')==='1m'?60000:300000;
      const count=Number(url.searchParams.get('limit')??55),end=Math.floor(now/size)*size;
      return route.fulfill({json:Array.from({length:count},(_,i)=>{const at=end-(count-1-i)*size;return [at,'100','101','99','100','10',at+size-1,'1000',1,'5','500','0'];})});
    }
    return route.fulfill({json:[]});
  });
  await page.goto('/');
  const overview=page.getByRole('region',{name:'Panorama del mercado'});
  await expect(overview.getByRole('heading',{name:'Cripto · BTC: Neutro',exact:true})).toBeVisible({timeout:60000});
  await expect(overview.getByRole('heading',{name:'bStocks: Al alza',exact:true})).toBeVisible();
  for(const name of [/^Caídas /,/^Subidas /,/Mínimos/,/Oportunidades/,/Ritmos/,/^bStocks /,/Mi seguimiento/,/Mercados abiertos/,/Velas grandes/,/Reportería histórica/]){
    await page.getByRole('tab',{name}).click();
    await expect(overview).toBeVisible();
    await expect(overview.getByRole('heading',{name:/^Cripto · BTC:/})).toBeVisible();
    await expect(overview.getByRole('heading',{name:/^bStocks:/})).toBeVisible();
  }
  change=-2;
  await page.clock.fastForward(12000);
  await expect(overview.getByRole('heading',{name:'bStocks: En baja',exact:true})).toBeVisible({timeout:30000});
  expect(errors).toEqual([]);
});
