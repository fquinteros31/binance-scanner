import { test,expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('large drops submodule classifies rebounds, filters reports, retains both tabs and marks ongoing observations',async({page})=>{
  test.setTimeout(120000);
  const now=Date.parse('2026-10-03T15:00:00Z'),errors:string[]=[];
  let eventAt=Date.parse('2026-10-01T10:00:00Z');
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.install({time:new Date(now-1000)});await page.clock.pauseAt(new Date(now));
  await page.routeWebSocket(/binance\.vision/,socket=>socket.close());
  await page.route('https://www.binance.com/bapi/**',route=>route.fulfill({json:{code:'000000',data:[{type:3,cs:'COINBUSDT',ticker:'COIN',chainId:56}]}}));
  await page.route('https://data-api.binance.vision/api/v3/**',route=>{
    const url=new URL(route.request().url());
    const symbols=['AAAUSDT','BBBUSDT','CCCUSDT','DDDUSDT','COINBUSDT'];
    if(url.pathname.endsWith('exchangeInfo'))return route.fulfill({json:{symbols:symbols.map(symbol=>({symbol,baseAsset:symbol.slice(0,-4),quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}))}});
    if(url.pathname.endsWith('24hr'))return route.fulfill({json:symbols.map(symbol=>({symbol,lastPrice:'100',quoteVolume:'1000000',closeTime:now}))});
    if(url.pathname.endsWith('klines')){
      const start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime')),symbol=url.searchParams.get('symbol');
      if(!start)return route.fulfill({json:[]});
      const interval=url.searchParams.get('interval');
      if(interval==='1d'){
        const first=Math.floor(start/86400000)*86400000;
        return route.fulfill({json:Array.from({length:Math.min(1000,Math.floor((end-first)/86400000)+1)},(_,i)=>{const time=first+i*86400000,active=eventAt>=time&&eventAt<time+86400000&&symbol!=='DDDUSDT';return [time,'100','101',active?'90':'99','100','10',time+86400000-1,'1000',1,'5','500','0'];})});
      }
      if(interval!=='1m')return route.fulfill({json:[]});
      return route.fulfill({json:Array.from({length:Math.min(1000,Math.floor((end-start)/60000)+1)},(_,i)=>{
        const time=start+i*60000,drop=time===eventAt&&symbol!=='DDDUSDT',after=time>eventAt&&symbol!=='DDDUSDT',none=symbol==='CCCUSDT';
        return [time,drop?'100':after?(none?'90':'92'):'100',drop?'101':after?(none?'90':symbol==='AAAUSDT'&&time===eventAt+30*60000?'100':'95'):'101',drop?'90':after?(none?'90':'91'):'99',drop?(none?'90':'92'):after?(none?'90':'93'):'100','10',time+59999,'1000',1,'5','500','0'];
      })});
    }
    return route.fulfill({json:[]});
  });
  await page.goto('/');await page.getByRole('tab',{name:/Velas grandes/}).click();
  await page.getByRole('tab',{name:'Caídas grandes',exact:true}).click();
  const module=page.getByRole('region',{name:'Caídas grandes',exact:true});
  await expect(module.getByLabel('Horas de rebote caídas grandes')).toHaveValue('24');
  await module.getByLabel('Timeframe caídas grandes').selectOption('1m');
  await module.getByLabel('Horas de rebote caídas grandes').fill('1');
  await module.getByLabel('Activos caídas grandes').selectOption('custom');
  await module.getByLabel('Símbolos caídas grandes').fill('AAAUSDT BBBUSDT CCCUSDT DDDUSDT COINBUSDT');
  await module.getByLabel('Período caídas grandes').selectOption('custom');
  await module.getByLabel('Fecha inicial caídas grandes').fill('2026-10-01');
  await module.getByLabel('Fecha final caídas grandes').fill('2026-10-01');
  await module.getByRole('button',{name:'Analizar caídas',exact:true}).click();
  await expect(module.getByRole('status')).toContainText('Análisis de caídas completado',{timeout:30000});
  await expect(module.getByTestId('scan-elapsed')).toContainText('Tiempo transcurrido');
  await expect(module.getByTestId('scan-partial-summary')).toContainText(/Resultados parciales: 0 de \d+/);
  await expect(module.getByTestId('large-coverage-status')).toContainText('Cobertura completa.');
  const table=module.getByRole('table',{name:'Ranking de caídas grandes',exact:true});
  await expect(table.locator('tbody tr')).toHaveCount(3);
  const aaa=table.locator('tbody tr').filter({hasText:'AAAUSDT'}),bbb=table.locator('tbody tr').filter({hasText:'BBBUSDT'}),ccc=table.locator('tbody tr').filter({hasText:'CCCUSDT'});
  await expect(aaa.locator('td').nth(2)).toHaveText('1');await expect(bbb.locator('td').nth(3)).toHaveText('1');await expect(ccc.locator('td').nth(4)).toHaveText('1');
  await expect(table).not.toContainText('COINBUSDT');await expect(table).not.toContainText('DDDUSDT');
  await module.getByLabel('Resultado caídas grandes').selectOption('partial');
  await expect(table.locator('tbody tr')).toHaveCount(1);await expect(table).toContainText('BBBUSDT');
  await module.getByRole('button',{name:'Ver caídas BBBUSDT',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Caídas BBBUSDT',exact:true});
  await expect(dialog).toContainText('Rebote incompleto');await expect(dialog).toContainText('50.000%');
  await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
  const pending=page.waitForEvent('download');await module.getByRole('button',{name:'Descargar reporte de caídas .md',exact:true}).click();
  const download=await pending,content=await readFile((await download.path())!,'utf8');
  expect(download.suggestedFilename()).toMatch(/^caidas_grandes_1m_/);
  expect(content).toContain('BBBUSDT');expect(content).not.toContain('## [AAAUSDT]');expect(content).toContain('Rebote incompleto');expect(content).toContain('50.000%');
  await module.getByLabel('Resultado caídas grandes').selectOption('all');
  await page.getByRole('tab',{name:'Subidas grandes',exact:true}).click();
  await expect(page.getByRole('region',{name:'Velas grandes',exact:true})).toBeVisible();
  await page.getByRole('tab',{name:'Caídas grandes',exact:true}).click();
  await expect(table.locator('tbody tr')).toHaveCount(3);await expect(module.getByLabel('Horas de rebote caídas grandes')).toHaveValue('1');
  eventAt=now-10*60000;
  await module.getByLabel('Período caídas grandes').selectOption('1');
  await module.getByRole('button',{name:'Analizar caídas',exact:true}).click();
  await expect(module.getByRole('status')).toContainText('Análisis de caídas completado',{timeout:30000});
  await module.getByLabel('Resultado caídas grandes').selectOption('watching');
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await expect(table.locator('tbody tr').first().locator('td').nth(5)).toHaveText('1');
  expect(errors).toEqual([]);
});
