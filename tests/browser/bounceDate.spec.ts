import { test,expect } from '@playwright/test';

test('rebound session calendar selects exact Chile dates and retains live mode',async({page})=>{
  test.setTimeout(90000);
  const errors:string[]=[],transition=Date.parse('2026-10-21T20:00:00Z');
  let quoteNow=transition-10000,catalogCalls=0;
  const calls:URL[]=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.install({time:new Date(transition-60000)});
  await page.clock.pauseAt(new Date(transition-10000));
  await page.routeWebSocket(/binance\.vision/,socket=>socket.close());
  await page.route('https://www.binance.com/bapi/**',route=>{catalogCalls++;return route.fulfill({json:{code:'000000',data:[{type:3,cs:'MSTRBUSDT',ticker:'MSTR',chainId:'56'}]}});});
  await page.route('https://data-api.binance.vision/api/v3/**',async route=>{
    const url=new URL(route.request().url()),now=quoteNow;calls.push(url);
    if(url.pathname.endsWith('exchangeInfo'))return route.fulfill({json:{symbols:[{symbol:'MSTRBUSDT',baseAsset:'MSTRB',quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}]}});
    if(url.pathname.endsWith('ticker/24hr'))return route.fulfill({json:[{symbol:'MSTRBUSDT',lastPrice:now<transition?'110':'201',closeTime:now}]});
    if(url.pathname.endsWith('klines')){
      if(url.searchParams.get('interval')==='1h')return route.fulfill({json:[]});
      const start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime')),size=url.searchParams.get('interval')==='1s'?1000:60000;
      if(!start)return route.fulfill({json:[]});
      const bars=[];
      for(let at=start;at<=end&&bars.length<1000;at+=size){const after=at>=transition,before=at<transition-3600000;bars.push([at,after?'200':before?'50':'100',after?'202':before?'60':'120',after?'198':before?'40':'80',after?'201':before?'55':'110','10',at+size-1,'1000',1,'5','500','0']);}
      return route.fulfill({json:bars});
    }
    return route.fulfill({json:[]});
  });
  await page.goto('/');
  const selector=page.getByRole('combobox',{name:'Ver sesión de Mercados abiertos',exact:true});
  await expect(selector.locator('option')).toHaveText(['Sesión actual','Fecha específica']);
  await page.getByRole('button',{name:'Editar horario',exact:true}).click();
  await page.getByLabel('Hora inicial de rebotes',{exact:true}).fill('22:30');
  await page.getByRole('combobox',{name:'Fin de rebotes',exact:true}).selectOption('fixed');
  await page.getByLabel('Hora final de rebotes',{exact:true}).fill('05:00');
  await selector.selectOption({label:'Fecha específica'});
  const date=page.getByLabel('Fecha de sesión de Rebotes',{exact:true});
  await expect(date).toHaveAttribute('max','2026-10-21');
  await expect(page.getByTestId('history-date-explanation')).toContainText('Selecciona una fecha válida cuya hora de inicio ya haya pasado en Chile. 21/10/2026 aún no comienza a las 22:30 en Chile.');
  await date.fill('2026-10-19');
  const table=page.getByRole('table',{name:'Sesiones anteriores',exact:true});
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(table.locator('tbody tr')).toContainText('19/10/2026');
  await expect(page.getByText('19/10/2026: 19/10, 22:30 → 20/10, 04:59',{exact:true})).toBeVisible();
  await date.fill('2026-10-20');
  await expect(table.locator('tbody tr')).toHaveCount(1);
  await expect(table.locator('tbody tr')).toContainText('20/10/2026');
  await expect(table.locator('tbody tr')).not.toContainText('19/10/2026');
  await page.getByRole('tab',{name:/Apertura/}).click();
  await expect(selector).toHaveValue('live');
  await page.getByRole('tab',{name:/Rebotes/}).click();
  await expect(date).toHaveValue('2026-10-20');
  await selector.selectOption('live');
  await expect(date).toHaveCount(0);
  await expect(page.getByRole('table',{name:'Tabla Rebotes',exact:true}).locator('tbody tr')).toHaveCount(1);
  expect(errors).toEqual([]);
});
