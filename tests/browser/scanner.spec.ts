import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fixture, observeAudio, fixtureDiagnostics, audioDeliveries, isolateRapidAlerts } from './fixtures/scanner';
import { openModule, openMonitors, openScannerPanel } from './fixtures/navigation';

type MinuteShape = { open: number; high: number; low: number; close: number };
const FAST_UP_MINUTE: MinuteShape = { open: 100, high: 100.8, low: 99.8, close: 100.4 };
const SLOW_MINUTE: MinuteShape = { open: 100, high: 100.03, low: 99.98, close: 100 };
const controlledMinute = (shape: MinuteShape, symbol = 'AAAUSDT') => (url: URL, bars: Array<Array<string | number>>) => {
  if (url.searchParams.get('symbol') === symbol && url.searchParams.get('interval') === '1m' && bars.length >= 2) {
    const bar = bars[bars.length - 2];
    bar[1] = String(shape.open); bar[2] = String(shape.high); bar[3] = String(shape.low); bar[4] = String(shape.close);
  }
  return bars;
};

const mainPrice = (page: Page, asset: string) => page.getByRole('region', { name: 'Tabla principal' }).locator('tbody tr').filter({ has: page.getByRole('button', { name: asset, exact: true }) }).getByTestId('price');
const settleRequests = async (network: { pendingRequests: () => number }) => {
  await expect.poll(() => network.pendingRequests()).toBe(0);
  await new Promise(resolve => setTimeout(resolve, 50));
};

test.beforeEach(() => { fixtureDiagnostics.length = 0; });
test.afterEach(() => { expect(fixtureDiagnostics, 'Diagnóstico de la fixture de red').toEqual([]); });

test('Subidas shows bases before a breakout and promotes it when the live price breaks its ceiling', async ({ page }) => {
  test.setTimeout(75_000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const { update, errors } = await fixture(page, { live: true, riseBase: true });
  await page.goto('/');
  const tab = page.getByRole('tab', { name: /^Subidas / });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  const panel = page.getByRole('region', { name: 'Bases y rupturas' });
  const phase = panel.getByRole('combobox', { name: 'Fase', exact: true });
  await expect(phase).toHaveValue('watch');
  await panel.getByRole('combobox', { name: 'Duración de la base' }).selectOption('15 min');
  const row = panel.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'AAAUSDT', exact: true }) });
  await expect(row).toContainText('Base lateral', { timeout: 25_000 });
  const otherBase = panel.getByRole('button', { name: 'BBBUSDT', exact: true });
  await expect(otherBase).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tabla principal' }).getByRole('button', { name: 'AAA', exact: true })).toHaveCount(0);
  await update('100.6', '0.6');
  await expect(row).toHaveCount(0, { timeout: 15_000 });
  await expect(otherBase).toBeVisible();
  await phase.selectOption('breaks');
  await expect(row).toContainText('Ruptura en vivo', { timeout: 15_000 });
  const volume = panel.getByRole('combobox', { name: 'Volumen 24 h de bases', exact: true });
  await volume.selectOption('500000');
  await expect(row).toHaveCount(0);
  await volume.selectOption('100000');
  await expect(row).toContainText('Ruptura en vivo');
  await page.getByLabel('Buscar moneda').fill('BBB');
  await expect(row).toHaveCount(0);
  await page.getByRole('tab', { name: /^Mínimos / }).click();
  await expect(panel).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('rapid drops show an existing five minute fall using history and reevaluate settings',async({page})=>{
  await page.clock.install({time:new Date('2026-09-29T13:30:00Z')});
  await page.addInitScript(()=>localStorage.setItem('binance_scanner_rapid_drops_v2',JSON.stringify({crypto:{thresholdPct:5,windowMinutes:30,priorMinutes:60,priorMaxPct:1}})));
  const {errors}=await fixture(page,{initialPrice:'97'});
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await openMonitors(page);
  const alerts=page.getByRole('region',{name:'Caídas rápidas Cripto'});
  await expect(page.getByText(/3 pares verificados/)).toBeVisible();
  await expect(page.getByRole('table').first().getByRole('button',{name:'AAA',exact:true})).toBeVisible();
  await alerts.getByRole('spinbutton',{name:'Alertar desde caídas rápidas Cripto'}).fill('2');
  await expect(alerts.getByText(/cayó 3\.00%/)).toBeVisible();
  await expect(alerts.getByText(/subida previa 60 min: 0\.00%/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('rapid rise panels use an independent prior-rise filter and persist their settings',async({page})=>{
  // Con el reloj falso, cada avance dispara varios renders de desarrollo; en equipos lentos supera 90 s.
  test.setTimeout(300_000);
  await page.clock.install({time:new Date('2026-09-29T13:30:00Z')});
  const network=await fixture(page,{live:true,initialPrice:'101'});
  const {update,errors}=network;
  await page.goto('/');
  await openModule(page, 'Caídas');
  await openMonitors(page);
  const crypto=page.getByRole('region',{name:'Subidas rápidas Cripto'});
  const bstocks=page.getByRole('region',{name:'Subidas rápidas bStocks'});
  const price=mainPrice(page,'AAA');
  await expect(crypto).toBeVisible();
  // K2: bStocks no aplica en una pantalla solo cripto.
  await expect(bstocks).toHaveCount(0);
  await crypto.getByRole('spinbutton',{name:'Período previo subidas rápidas Cripto'}).fill('1');
  await crypto.getByRole('spinbutton',{name:'Subida máxima previa subidas rápidas Cripto'}).fill('2');
  await expect(price).toHaveText('101.00');
  // Reloj congelado: cada muestra se confirma en la tabla antes de avanzar.
  // Los saltos largos envían cotizaciones intermedias (precio constante) para no
  // simular un socket mudo de más de 30 s que el feed cerraría por inactividad.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  for (let i = 0; i < 3; i++) { await page.clock.runFor(20_000); await update('101','-8'); }
  await page.clock.runFor(1000);
  await settleRequests(network);
  await update('100.5','0.5');
  await expect(price).toHaveText('100.50');
  for (let i = 0; i < 3; i++) { await page.clock.runFor(20_000); await update('100.5','0.5'); }
  await page.clock.runFor(1000);
  await settleRequests(network);
  await update('100.2','0.2');
  await expect(price).toHaveText('100.20');
  await page.clock.runFor(1000);
  await update('105.5','5');
  await expect(crypto.getByText(/subió 5\.29%/)).toBeVisible();
  await expect(crypto.getByText(/subida previa 1 min: 0\.00%/)).toBeVisible();
  await page.clock.runFor(15_000);
  await update('105.5','5');
  await page.clock.runFor(15_000);
  await update('105.5','5');
  await page.clock.runFor(1000);
  await settleRequests(network);
  await update('111.5','11');
  await expect(crypto.getByText(/subió 11\.28%/)).toBeVisible();
  await expect(crypto.getByRole('link',{name:'AAAUSDT',exact:true})).toHaveCount(1);
  await expect(crypto.getByText(/subió 5\.29%/)).toHaveCount(0);

  // Los controles bStocks sí existen fuera de una pantalla solo cripto y son independientes.
  await page.clock.resume();
  await openModule(page, 'bStocks');
  await expect(bstocks).toBeVisible();
  const bstocksPrior=bstocks.getByRole('spinbutton',{name:'Período previo subidas rápidas bStocks'});
  const bstocksMaximum=bstocks.getByRole('spinbutton',{name:'Subida máxima previa subidas rápidas bStocks'});
  await expect(bstocksPrior).toHaveValue('60');
  await expect(bstocksMaximum).toHaveValue('2');
  await bstocksPrior.fill('5');
  await bstocksMaximum.fill('1');
  await expect(crypto.getByRole('spinbutton',{name:'Período previo subidas rápidas Cripto'})).toHaveValue('1');
  await expect(crypto.getByRole('spinbutton',{name:'Subida máxima previa subidas rápidas Cripto'})).toHaveValue('2');

  await page.reload();
  await openModule(page, 'bStocks');
  await openMonitors(page);
  await expect(bstocksPrior).toHaveValue('5');
  await expect(bstocksMaximum).toHaveValue('1');
  await expect(crypto.getByRole('spinbutton',{name:'Período previo subidas rápidas Cripto'})).toHaveValue('1');
  await expect(crypto.getByRole('spinbutton',{name:'Subida máxima previa subidas rápidas Cripto'})).toHaveValue('2');
  await openModule(page, 'Caídas');
  await expect(bstocks).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('rapid Spot drop remains active across crypto, bStocks and open markets',async({page})=>{
  test.setTimeout(90_000);
  await page.clock.install({time:new Date('2026-09-29T13:30:00Z')});
  const {update,errors}=await fixture(page,{live:true});
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await openMonitors(page);
  const alerts=page.getByRole('region',{name:'Caídas rápidas Cripto'});
  await expect(alerts).toBeVisible();
  await expect(page.getByText(/3 pares verificados/)).toBeVisible();
  await alerts.getByRole('spinbutton',{name:'Alertar desde caídas rápidas Cripto'}).fill('1');
  await page.clock.fastForward(1000);
  await update('98.8','-9');
  await expect(alerts.getByText(/cayó 1\.20%/)).toBeVisible();
  await page.getByRole('tab',{name:/bStocks/}).first().click();
  await expect(alerts.getByText(/cayó 1\.20%/)).toBeVisible();
  for(let i=0;i<3;i++){
    await page.clock.fastForward(10000);
    await update('98.8','-9');
  }
  await page.clock.fastForward(1000);
  await update('97.7','-10');
  await page.clock.runFor(12000);
  await expect(alerts.getByText(/cayó 2\.30%/)).toBeVisible();
  await expect(alerts.getByRole('link',{name:'AAAUSDT',exact:true})).toHaveCount(1);
  await expect(alerts.getByText(/cayó 1\.20%/)).toHaveCount(0);
  await page.getByRole('tab',{name:/Mercados abiertos/}).click();
  await expect(alerts.getByText(/cayó 2\.30%/)).toBeVisible();
  await page.waitForTimeout(500);
  await page.clock.fastForward(31000);
  await page.clock.fastForward(1);
  await update('96.6','-11');
  await page.clock.runFor(12000);
  await expect(alerts.getByText(/cayó 3\.40%/)).toBeVisible();
  await expect(alerts.getByRole('link',{name:'AAAUSDT',exact:true})).toHaveCount(1);
  await expect(alerts.getByText(/cayó 2\.30%/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('rapid drop threshold can be changed and persists across reloads',async({page})=>{
  test.setTimeout(90_000);
  await page.clock.install({time:new Date('2026-09-29T13:30:00Z')});
  const {update,errors}=await fixture(page,{live:true});
  await page.goto('/');
  await openModule(page, 'Caídas');
  await openMonitors(page);
  const alerts=page.getByRole('region',{name:'Caídas rápidas Cripto'});
  const threshold=alerts.getByRole('spinbutton',{name:'Alertar desde caídas rápidas Cripto'});
  const price=mainPrice(page,'AAA');
  await expect(page.getByText(/3 pares verificados/)).toBeVisible();
  await expect(price).toHaveText('100.00');
  await threshold.fill('2');
  await expect(alerts.getByText('Caídas rápidas · Cripto · ≥2% en hasta 3 min')).toBeVisible();
  // Reloj congelado: las muestras solo avanzan cuando la prueba lo indica.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await page.clock.runFor(1000);
  await update('100','-8');
  await page.clock.runFor(1000);
  await update('98.8','-9');
  await expect(price).toHaveText('98.80');
  // Caída de 1,20 %: es dato apto pero no alcanza el umbral de 2 %.
  await expect(alerts.getByText(/cayó/)).toHaveCount(0);
  await page.clock.runFor(1000);
  await update('97.9','-10');
  await expect(alerts.getByText(/cayó 2\.10% en 2 s/)).toBeVisible();
  await expect(alerts.getByText(/de 100 a 97\.9/)).toBeVisible();
  await expect(alerts.getByRole('link',{name:'AAAUSDT',exact:true})).toBeVisible();
  await expect(alerts.getByText(/subida previa/)).toHaveCount(0);
  await page.clock.resume();
  await page.reload();
  await openModule(page, 'Caídas');
  await openMonitors(page);
  await expect(threshold).toHaveValue('2');
  expect(errors).toEqual([]);
});

test('rapid drop checks are independent and persist across reloads',async({page})=>{
  await page.clock.install({time:new Date('2026-09-29T13:30:00Z')});
  const {update,errors}=await fixture(page,{live:true});
  await page.goto('/');
  await openModule(page, 'Caídas');
  await openMonitors(page);
  const crypto=page.getByRole('region',{name:'Caídas rápidas Cripto'});
  const bstocks=page.getByRole('region',{name:'Caídas rápidas bStocks'});
  const cryptoCheck=crypto.getByRole('checkbox',{name:'Activar caídas rápidas Cripto'});
  await expect(cryptoCheck).toBeChecked();
  await expect(bstocks).toHaveCount(0);
  await cryptoCheck.uncheck();
  await update('97','-11');
  await expect(crypto.getByText('Vigilancia y alertas desactivadas.')).toBeVisible();
  await expect(crypto.getByText(/cayó/)).toHaveCount(0);

  await openModule(page, 'bStocks');
  const bstockCheck=bstocks.getByRole('checkbox',{name:'Activar caídas rápidas bStocks'});
  const bstockThreshold=bstocks.getByRole('spinbutton',{name:'Alertar desde caídas rápidas bStocks'});
  await expect(bstockCheck).toBeChecked();
  await bstockThreshold.fill('3');
  await expect(cryptoCheck).not.toBeChecked();
  await page.reload();
  await openModule(page, 'bStocks');
  await openMonitors(page);
  await expect(bstockCheck).toBeChecked();
  await expect(bstockThreshold).toHaveValue('3');
  await expect(cryptoCheck).not.toBeChecked();
  await openModule(page, 'Caídas');
  await expect(cryptoCheck).not.toBeChecked();
  await expect(bstocks).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('rapid drop prior-rise controls are independent and allow zero',async({page})=>{
  await page.clock.install({time:new Date('2026-09-29T13:30:00Z')});
  const {errors}=await fixture(page,{live:true});
  await page.goto('/');
  await openModule(page, 'Caídas');
  await openMonitors(page);
  const crypto=page.getByRole('region',{name:'Caídas rápidas Cripto'});
  const bstocks=page.getByRole('region',{name:'Caídas rápidas bStocks'});
  const prior=crypto.getByRole('spinbutton',{name:'Período previo caídas rápidas Cripto'});
  const maximum=crypto.getByRole('spinbutton',{name:'Subida máxima previa caídas rápidas Cripto'});
  await expect(maximum).toHaveValue('0');
  await expect(bstocks).toHaveCount(0);
  await prior.fill('15');
  await maximum.fill('2');
  await expect(crypto.getByText(/subida superior a 2% en los 15 min anteriores/)).toBeVisible();

  await openModule(page, 'bStocks');
  const bstocksPrior=bstocks.getByRole('spinbutton',{name:'Período previo caídas rápidas bStocks'});
  const bstocksMaximum=bstocks.getByRole('spinbutton',{name:'Subida máxima previa caídas rápidas bStocks'});
  await expect(bstocksPrior).toHaveValue('60');
  await expect(bstocksMaximum).toHaveValue('0');
  await bstocksPrior.fill('30');
  await bstocksMaximum.fill('1');
  await expect(prior).toHaveValue('15');
  await expect(maximum).toHaveValue('2');

  await page.reload();
  await openModule(page, 'bStocks');
  await openMonitors(page);
  await expect(bstocksPrior).toHaveValue('30');
  await expect(bstocksMaximum).toHaveValue('1');
  await expect(prior).toHaveValue('15');
  await expect(maximum).toHaveValue('2');
  await openModule(page, 'Caídas');
  await expect(prior).toHaveValue('15');
  await expect(maximum).toHaveValue('2');
  await expect(bstocks).toHaveCount(0);
  await maximum.fill('0');
  await expect(crypto.getByText(/subida máxima previa 0% desactiva el filtro/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('visible scanner table downloads as Markdown with its current rows',async({page})=>{
  await fixture(page);
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await expect(page.getByRole('table')).toContainText('AAA');
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Descargar .md tabla'}).click();
  const download=await pending;
  const markdown=await readFile(await download.path(),'utf8');
  expect(download.suggestedFilename()).toMatch(/^tabla_dips_\d{8}_h\d{4}\.md$/);
  expect(markdown).toContain('Filas visibles:');
  expect(markdown).toContain('AAA');
  expect(markdown).toContain('| Moneda ');
});

test('custom-date Markdown download includes applied date, hours and table rows',async({page})=>{
  await page.clock.install({time:new Date('2026-09-29T17:00:00Z')});
  await fixture(page);
  await page.route('https://data-api.binance.vision/api/v3/exchangeInfo',route=>route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{symbols:[{symbol:'COINBUSDT',baseAsset:'COIN',quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}]}}));
  await page.route('https://data-api.binance.vision/api/v3/klines?*',route=>{
    const url=new URL(route.request().url());
    if(url.searchParams.get('symbol')!=='COINBUSDT'||url.searchParams.get('interval')!=='1m')return route.fallback();
    const startParam=url.searchParams.get('startTime'),endParam=url.searchParams.get('endTime'),limitParam=url.searchParams.get('limit');
    const cap=Date.parse('2026-09-29T16:59:59Z');
    const start=startParam===null?null:Number(startParam);
    const end=endParam===null?cap:Math.min(Number(endParam),cap);
    const limit=limitParam===null?500:Math.floor(Number(limitParam));
    const limitValid=limitParam===null||(limitParam!==''&&Number.isFinite(limit)&&limit>=1);
    if((start!==null&&(startParam===''||!Number.isFinite(start)))||(endParam!==null&&(endParam===''||!Number.isFinite(Number(endParam))))||!limitValid){
      return route.fulfill({status:400,headers:{'Access-Control-Allow-Origin':'*'},json:{msg:'Parámetros de velas no válidos'}});
    }
    const pageLimit=Math.min(1000,limit);
    const first=start===null?Math.floor(end/60000)*60000-(pageLimit-1)*60000:start;
    const count=start===null?pageLimit:Math.min(1000,Math.max(0,Math.floor((end-start)/60000)+1));
    const bars=Array.from({length:count},(_,index)=>{const at=first+index*60000;return [at,'100','101','99','100.5','1',at+59999,'100',1,'.5','50','0'];});
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:bars});
  });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await page.getByRole('tab',{name:/Mercados abiertos/}).click();
  await page.getByRole('tab',{name:/Custom-date/}).click();
  const table=page.getByRole('table',{name:'Tabla Custom-date'});
  await expect(table).toContainText('COINBUSDT');
  await expect(table.getByRole('columnheader',{name:/29\/09\/2026 10:30–13:30/})).toBeVisible();
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Descargar .md tabla'}).click();
  const markdown=await readFile(await (await pending).path(),'utf8');
  expect(markdown).toContain('Fechas: 29/09/2026');
  expect(markdown).toContain('Horario: 10:30–13:30');
  expect(markdown).toContain('| 29/09/2026 10:30–13:30 |');
  expect(markdown).toContain('COINBUSDT');
  expect(markdown).toContain('| Ahora % |');
});

test('custom-date accepts a range ending the next morning and labels the exported dates',async({page})=>{
  await page.clock.install({time:new Date('2026-09-30T12:00:00Z')});
  await fixture(page);
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await page.getByRole('tab',{name:/Mercados abiertos/}).click();
  await page.getByRole('tab',{name:/Custom-date/}).click();
  await page.getByRole('button',{name:'Fecha específica'}).click();
  await page.getByLabel('Fecha específica').fill('2026-09-29');
  await page.getByLabel('Hora inicial custom-date').fill('18:00');
  await page.getByLabel('Hora final custom-date').fill('05:00');
  await page.getByRole('button',{name:'Aplicar',exact:true}).click();
  await expect(page.getByText(/Horario aplicado: 18:00–05:00 \(\+1 día\)/)).toBeVisible();
  await expect(page.getByRole('table',{name:'Tabla Custom-date'}).getByRole('columnheader',{name:/29\/09\/2026 18:00–30\/09\/2026 05:00/})).toBeVisible();
  await expect(page.getByRole('alert').filter({hasText:'El horario final'})).toHaveCount(0);
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Descargar .md tabla'}).click();
  const markdown=await readFile(await (await pending).path(),'utf8');
  expect(markdown).toContain('Ventanas: 29/09/2026 18:00–30/09/2026 05:00');
  expect(markdown).toContain('| 29/09/2026 18:00–30/09/2026 05:00 |');
});

test('custom-date live can start on an earlier date and continue through today',async({page})=>{
  await page.clock.install({time:new Date('2026-09-30T12:00:00Z')});
  await fixture(page);
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await page.getByRole('tab',{name:/Mercados abiertos/}).click();
  await page.getByRole('tab',{name:/Custom-date/}).click();
  await page.getByRole('button',{name:/Fecha espec/}).click();
  await page.getByLabel(/Fecha espec/).fill('2026-09-29');
  await page.getByLabel('Hora inicial custom-date').fill('18:00');
  await page.getByRole('checkbox',{name:'Hasta hora actual en vivo'}).check();
  await page.getByRole('button',{name:'Aplicar',exact:true}).click();
  await expect(page.getByText(/Horario aplicado: 29\/09\/2026 18:00 → 30\/09\/2026 09:00/)).toBeVisible();
  await expect(page.getByRole('table',{name:'Tabla Custom-date'}).getByRole('columnheader',{name:/29\/09\/2026 18:00–30\/09\/2026 09:00/})).toBeVisible();
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Descargar .md tabla'}).click();
  const markdown=await readFile(await (await pending).path(),'utf8');
  expect(markdown).toContain('Ventanas: 29/09/2026 18:00–30/09/2026 09:00');
});

test('custom-date seconds mode loads 1s candles and shares sortable stars with other market tables',async({page})=>{
  await page.clock.install({time:new Date('2026-09-29T17:00:00Z')});
  await fixture(page);
  await page.route('https://data-api.binance.vision/api/v3/exchangeInfo',route=>route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{symbols:[{symbol:'COINBUSDT',baseAsset:'COIN',quoteAsset:'USDT',status:'TRADING',isSpotTradingAllowed:true}]}}));
  const secondsRequests:number[]=[];
  await page.route('https://data-api.binance.vision/api/v3/klines?*',route=>{
    const url=new URL(route.request().url());
    if(url.searchParams.get('symbol')!=='COINBUSDT'||url.searchParams.get('interval')!=='1s')return route.fallback();
    const start=Number(url.searchParams.get('startTime')),end=Number(url.searchParams.get('endTime'));
    secondsRequests.push(start);
    const bars=Array.from({length:Math.max(0,Math.floor((end-start)/1000)+1)},(_,index)=>{const at=start+index*1000;return [at,'100',index===29?'105':'101','99',index===29?'105':'100','1',at+999,'100',1,'.5','50','0'];});
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:bars});
  });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await page.getByRole('tab',{name:/Mercados abiertos/}).click();
  await page.getByRole('tab',{name:/Custom-date/}).click();
  await page.getByRole('button',{name:'Fecha específica'}).click();
  await page.getByLabel('Fecha específica').fill('2026-09-29');
  await page.getByRole('checkbox',{name:'Activar segundos'}).check();
  await page.getByLabel('Duración en segundos custom-date').fill('30');
  await page.getByRole('button',{name:'Aplicar',exact:true}).click();
  const table=page.getByRole('table',{name:'Tabla Custom-date'});
  await expect(table.getByRole('columnheader',{name:/29\/09\/2026 10:30:00–10:30:30 \(30 s\)/})).toBeVisible();
  await expect(table.getByRole('row').filter({hasText:'COINBUSDT'})).toContainText('+5.00%');
  expect(secondsRequests.length).toBeGreaterThan(0);
  await table.getByRole('button',{name:'Estrella COINBUSDT'}).click();
  await expect(table.getByRole('button',{name:'Estrella COINBUSDT'})).toHaveAttribute('aria-pressed','true');
  await table.getByRole('columnheader',{name:/★/}).click();
  const pending=page.waitForEvent('download');
  await page.getByRole('button',{name:'Descargar .md tabla'}).click();
  const markdown=await readFile(await (await pending).path(),'utf8');
  expect(markdown).toContain('29/09/2026 10:30:00–10:30:30 (30 s)');
  await table.getByRole('button',{name:/Ver detalle COINBUSDT/}).click();
  await expect(page.getByRole('dialog')).toContainText('Velas 1s');
  await expect(page.getByRole('dialog')).toContainText('Velas del horario: 30');
  await page.getByRole('button',{name:'Cerrar detalle'}).click();
  await page.getByRole('tab',{name:/Apertura/}).click();
  await expect(page.getByRole('table',{name:'Tabla Apertura 11:30'}).getByRole('button',{name:'Estrella COINBUSDT'})).toHaveAttribute('aria-pressed','true');
});

test('rolling low selections appear in every scanner and recent rebound stays at the end',async({page})=>{
  await fixture(page);await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await page.getByRole('button',{name:'Seguir AAA',exact:true}).click();
  await openScannerPanel(page, 'Columnas');
  await page.getByRole('group',{name:'Distancias a mínimos visibles'}).getByRole('checkbox',{name:'30m',exact:true}).check();
  for(const name of [/^Caídas/,/^Subidas/,/Mínimos/,/Oportunidades/]){
    await page.getByRole('tab',{name}).click();
    const table=page.getByRole('table');
    await expect(table.getByRole('columnheader',{name:/Dist. mínimo 30m/})).toBeVisible();
    await expect(table.locator('th').last()).toContainText('Rebote desde mínimo');
    const heads=await table.locator('th').allTextContents();
    expect(heads.findIndex(h=>h.startsWith('Inusual'))).toBeLessThan(heads.findIndex(h=>h.startsWith('Precio USDT')));
  }
});

test('each scanner module keeps its own rebound weakness alert switch',async({page})=>{
  await fixture(page);await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await openScannerPanel(page, 'Alertas');
  const weakness=page.getByRole('checkbox',{name:'Avisar «rebote pierde fuerza»'});
  await expect(weakness).toBeChecked();
  await weakness.uncheck();
  for(const name of [/^Subidas/,/Mínimos/,/Oportunidades/,/Ritmos/]){
    await page.getByRole('tab',{name}).click();
    await expect(weakness).toBeChecked();
  }
  await page.getByRole('tab',{name:/^Caídas/}).click();
  await expect(weakness).not.toBeChecked();
  await page.reload();await page.getByRole('tab',{name:/^Caídas/}).click();
  await openScannerPanel(page, 'Alertas');
  await expect(weakness).not.toBeChecked();
});

test('live exit retains updated price without alerts, reentry cancels exit and timeout removes row', async ({ page }) => {
  await isolateRapidAlerts(page);
  await page.clock.install();
  const { update, errors } = await fixture(page, { live: true });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  const row = page.getByRole('row').filter({ has: page.getByRole('button', { name: 'AAA', exact: true }) });
  await expect(row).toBeVisible();
  await expect(row.getByTestId('entry-watch')).toContainText('101.2');
  await expect(row.locator('[data-metric="24hChange"]')).toHaveText('-8.00%');
  await update('101.8', '1');

  await expect(row.locator('[data-metric="24hChange"]')).toHaveText('+1.00%');
  await expect(row.getByTestId('retention')).toContainText('Ya no cumple');
  await expect(row.getByTestId('entry-watch')).toContainText('101.2');
  await update('101.9', '2');
  await expect(row.locator('[data-testid="price"]')).toContainText('101.9');
  await page.clock.fastForward(5000);
  await expect(row.getByTestId('retention')).toContainText(/11[0-5] s/);
  await update('100', '-8');
  await expect(row.getByTestId('retention')).toHaveCount(0);
  await update('101.8', '1');
  await expect(row.getByTestId('retention')).toContainText(/12[0] s/);
  await page.clock.fastForward(121_000);
  await expect(row).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]'))).toEqual([]);
  expect(errors).toEqual([]);
});

test('retained rows can show confirmed entry and lose confirmation without sending filter alerts', async ({ page }) => {
  const { update, errors } = await fixture(page, { live: true, recovering: true });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  const row = page.getByRole('row').filter({ has: page.getByRole('button', { name: 'AAA', exact: true }) });
  const entry = row.getByTestId('decision');
  await expect(entry).toHaveAttribute('data-state', 'invalidated');
  await update('101.5', '-4');
  await expect(row.getByTestId('retention')).toContainText('Ya no cumple');
  await expect(entry).toHaveAttribute('data-state', 'confirmed');
  await expect(entry).toHaveClass(/text-emerald-300/);
  await update('100', '-4');
  await expect(entry).toHaveAttribute('data-state', 'invalidated');
  await expect(entry).not.toHaveAttribute('data-state', 'confirmed');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]'))).toEqual([]);
  expect(errors).toEqual([]);
});

test('all three modules run through direct Binance requests with no own API', async ({ page }) => {
  const { calls, errors, localApiCalls } = await fixture(page);
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: /^Fuerza técnica/ })).toBeVisible();
  await expect(page.locator('[data-metric="24hChange"]')).toHaveCount(1);
  await expect(page.locator('[data-metric="15mChange"]')).toHaveCount(0);
  await expect(page.getByRole('table').getByText(/^\d+\/100 fuerza técnica/)).toBeVisible();
  await openScannerPanel(page, 'Columnas');
  await page.getByRole('button', { name: 'Vista compacta', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: /^Fuerza técnica/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Ver métricas', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: /^Fuerza técnica/ })).toBeVisible();
  expect(calls.some(url => url.searchParams.get('interval') === '1d')).toBe(false);
  await expect(page.getByRole('button', { name: 'BBB', exact: true })).toHaveCount(0);
  await page.getByRole('tab', { name: /^Subidas / }).click();
  await expect(page.getByRole('button', { name: 'BBB', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toHaveCount(0);
  await page.getByRole('tab', { name: /Mínimos/ }).click();
  await expect(page.getByRole('button', { name: 'CCC', exact: true })).toBeVisible();
  for (const asset of ['U', 'USDC', 'EUR', 'BTTC', 'XUSD', 'BFUSD', 'KGST']) await expect(page.getByRole('button', { name: asset, exact: true })).toHaveCount(0);
  expect(calls.some(url => ['UUSDT', 'USDCUSDT', 'EURUSDT', 'BTTCUSDT', 'XUSDUSDT', 'BFUSDUSDT', 'KGSTUSDT'].includes(url.searchParams.get('symbol') ?? ''))).toBe(false);
  await expect(page.getByText('Historial insuficiente (110 días)')).toHaveCount(2);
  await openScannerPanel(page, 'Filtros');
  await page.getByRole('button', { name: 'En el mínimo', exact: true }).click();
  await expect(page.getByRole('button', { name: 'CCC', exact: true })).toHaveCount(0);
  await page.getByLabel('Solo recuperación con confirmación intradía y diaria').check();
  await expect(page.getByText('Sin coincidencias verificadas')).toBeVisible();
  expect(localApiCalls).toEqual([]); expect(errors).toEqual([]);
});
test('switching cancels direct candle requests and never resumes the inactive scan', async ({ page }) => {
  await page.addInitScript(()=>{
    const cancelled:string[]=[];(window as any).__cancelledMarketRequests=cancelled;
    const original=window.fetch.bind(window);
    window.fetch=(input,options)=>{
      const url=typeof input==='string'?input:input instanceof Request?input.url:String(input);
      options?.signal?.addEventListener('abort',()=>cancelled.push(url),{once:true});
      return original(input,options);
    };
  });
  const {calls,errors,localApiCalls,isDelayed,releaseDelayed}=await fixture(page,{delayFirstCandles:true});
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await expect.poll(isDelayed).toBe(true);
  await page.getByRole('tab',{name:/Mínimos/}).click();
  await expect.poll(()=>page.evaluate(()=>(window as any).__cancelledMarketRequests.some((url:string)=>url.includes('symbol=AAAUSDT')&&url.includes('interval=5m')))).toBe(true);
  releaseDelayed();
  await expect(page.getByText(/^Analizados: 3\/3/)).toBeVisible({timeout:20000});
  const hourlyCalls=calls.filter(url=>url.searchParams.get('interval')==='1h').length;
  await page.waitForTimeout(1800);
  expect(calls.filter(url=>url.searchParams.get('interval')==='1h').length).toBe(hourlyCalls);
  await expect(page.getByRole('tab',{name:/Mínimos/})).toHaveAttribute('aria-selected','true');
  expect(localApiCalls).toEqual([]);expect(errors).toEqual([]);
});

test('Binance failure cannot manufacture scores or historical matches', async ({ page }) => {
  const { errors, localApiCalls } = await fixture(page, { fail: true });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  await expect(page.getByTestId('decision')).toHaveAttribute('data-state', 'unavailable');
  await expect(page.getByRole('table').getByText('50%', { exact: true })).toHaveCount(0);
  await page.getByRole('tab', { name: /Mínimos/ }).click();
  await expect(page.getByText('Sin coincidencias verificadas')).toBeVisible();
  expect(localApiCalls).toEqual([]); expect(errors).toEqual([]);
});
test('mobile detail and local technical reading work without a server or AI credentials', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const { errors, localApiCalls } = await fixture(page);
  const chartRequests: URL[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.endsWith('/klines') && url.searchParams.get('limit') === '80') chartRequests.push(url);
  });
  await page.goto('/');
  await page.getByRole('tab', { name: /^Caídas/ }).click();
  await page.getByRole('tab', { name: /Mínimos/ }).click();
  const main = page.getByRole('region', { name: 'Tabla principal' });
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  await expect(page.getByText(/^Analizados: 3\/3/)).toBeVisible({ timeout: 20000 });
  await testInfo.attach('bottoms-vite-desktop', { body: await page.screenshot({ path: testInfo.outputPath('bottoms-vite-desktop.png'), fullPage: true }), contentType: 'image/png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await testInfo.attach('bottoms-vite-mobile', { body: await page.screenshot({ path: testInfo.outputPath('bottoms-vite-mobile.png'), fullPage: true }), contentType: 'image/png' });
  const layout = await page.getByTestId('table-scroll').evaluate(element => {
    const body = element.querySelector('tbody');
    return {
      overflowX: getComputedStyle(element).overflowX,
      documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      viewportOverflow: element.scrollHeight - element.clientHeight,
      bodyOverflowY: body ? getComputedStyle(body).overflowY : 'missing',
      bodyOverflow: body ? body.scrollHeight - body.clientHeight : 0,
      scrollX: window.scrollX,
    };
  });
  expect(layout.overflowX).toBe('auto');
  expect(layout.documentOverflow).toBeLessThanOrEqual(1);
  expect(layout.viewportOverflow).toBeLessThanOrEqual(1);
  expect(layout.bodyOverflowY).toBe('visible');
  expect(layout.bodyOverflow).toBeLessThanOrEqual(1);
  expect(layout.scrollX).toBe(0);
  await main.getByRole('button', { name: 'AAA', exact: true }).click();
  await expect(page.getByLabel('Coste por operación')).toBeVisible();
  expect(chartRequests).toHaveLength(0);
  await page.getByRole('button', { name: /Gráfico Velas/ }).click();
  await expect.poll(() => chartRequests.length).toBe(1);
  expect(chartRequests[0].searchParams.get('symbol')).toBe('AAAUSDT');
  expect(chartRequests[0].searchParams.get('interval')).toBe('1h');
  expect(chartRequests[0].searchParams.get('limit')).toBe('80');
  await expect(page.getByTestId('candle-chart')).toBeVisible();
  expect(Number(await page.getByTestId('candle-chart').getAttribute('data-bars'))).toBeGreaterThan(0);
  await page.getByRole('button', { name: '30m', exact: true }).click();
  await expect.poll(() => chartRequests.length).toBe(2);
  expect(chartRequests[1].searchParams.get('symbol')).toBe('AAAUSDT');
  expect(chartRequests[1].searchParams.get('interval')).toBe('30m');
  expect(chartRequests[1].searchParams.get('limit')).toBe('80');
  await expect.poll(async () => Number(await page.getByTestId('candle-chart').getAttribute('data-bars').catch(() => '0'))).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Lectura técnica' }).click();
  await expect(page.getByRole('heading', { name: 'Lectura técnica de AAAUSDT' })).toBeVisible();
  await page.waitForTimeout(2200);
  expect(chartRequests).toHaveLength(2);
  expect(localApiCalls).toEqual([]);
  expect(errors).toEqual([]);
});

test('starred coins survive filters and expiry, persist on reload, and appear in every module', async ({ page }) => {
  await page.clock.install();
  const { update, errors } = await fixture(page, { live: true });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await page.getByRole('button', { name: 'Seguir AAA', exact: true }).click();
  // Below the 5m unusual threshold: this test checks removal after unpin.
  await update('101', '1');
  await expect(page.getByRole('button', { name: 'Dejar de seguir AAA', exact: true })).toBeVisible();
  await expect(page.getByText('En seguimiento · fuera del filtro', { exact: true })).toBeVisible();
  await page.clock.fastForward(130_000);
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  for (const module of [/^Subidas /, /Mínimos/, /Oportunidades/]) {
    await page.getByRole('tab', { name: module }).click();
    await expect(page.getByRole('button', { name: 'Dejar de seguir AAA', exact: true })).toBeVisible();
  }

  await page.reload();await page.getByRole('tab',{name:/^Caídas/}).click();
  await expect(page.getByRole('button', { name: 'Dejar de seguir AAA', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Dejar de seguir AAA', exact: true }).click();
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('confirmed-only view and distinct confirmation history work for a watched coin outside the filter', async ({ page }) => {
  await observeAudio(page);
  await page.clock.install();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  const { update, errors } = await fixture(page, { live: true, recovering: true });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await expect(page.getByTestId('decision')).toHaveAttribute('data-state', 'invalidated');
  expect(await page.evaluate(() => (window as any).__alarmOscillators)).toBe(0);
  await page.getByRole('button', { name: 'Seguir AAA', exact: true }).click();
  await openScannerPanel(page, 'Filtros');
  await page.getByRole('button', { name: /^Solo confirmadas/ }).click();
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  await page.clock.fastForward(1); await update('101.5', '-4');
  await expect(page.getByTestId('decision')).toHaveAttribute('data-state', 'confirmed');
  await page.clock.fastForward(11_000);
  await page.clock.fastForward(1); await update('101.6', '-4');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').filter((a: any) => a.kind === 'confirmation').length)).toBe(1);
  await expect(page.getByTestId('alert-notice')).toContainText('Entrada confirmada: AAAUSDT');
  const row = page.getByRole('region', { name: 'Tabla principal' }).locator('tbody tr').filter({ has: page.getByRole('button', { name: 'AAA', exact: true }) });
  await expect(row).toHaveAttribute('data-alert-active', 'true');
  await expect(row.getByTestId('row-alert')).toContainText('Entrada confirmada: AAAUSDT');
  await expect.poll(() => audioDeliveries(page)).toBe(1);
  await page.clock.fastForward(1); await update('101.7', '-4');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').length)).toBe(1);
  await page.clock.fastForward(1); await update('100', '-4');
  await expect(page.getByTestId('decision')).toHaveAttribute('data-state', 'invalidated');
  await expect(page.getByTestId('retention')).toHaveCount(0);
  for (let i = 0; i < 11; i++) { await page.clock.fastForward(10_000); await page.clock.fastForward(1); await update('100', '-4'); }
  await page.clock.fastForward(9000);
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  await page.clock.fastForward(2000);
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  await page.clock.fastForward(1); await update('100', '-4');
  await openScannerPanel(page, 'Filtros');
  await page.getByRole('button', { name: /^Solo confirmadas/ }).click();
  await expect(page.getByTestId('decision')).not.toHaveAttribute('data-state', 'confirmed');
  expect(errors).toEqual([]);
});

test('stars have their own column and stay visible without overriding another column or old preferences', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('binance_scanner_pin_order', JSON.stringify({ value: 'first' })));
  const { errors } = await fixture(page);
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await page.getByRole('tab', { name: /Mínimos/ }).click();
  await page.getByRole('button', { name: 'Seguir CCC', exact: true }).click();
  const rows = page.locator('tbody tr');
  const nameIn = (index: number) => rows.nth(index).getByRole('button', { name: /^(AAA|CCC)$/ });
  await expect(nameIn(0)).toHaveText('AAA');
  await expect(nameIn(1)).toHaveText('CCC');
  await expect(page.getByLabel('Posición de las estrellas')).toHaveCount(0);
  const star = page.getByRole('button', { name: 'Ordenar por estrellas', exact: true });
  await star.click();
  await expect(nameIn(0)).toHaveText('CCC');
  await star.click();
  await expect(nameIn(1)).toHaveText('CCC');
  await page.getByRole('columnheader', { name: /^Precio USDT/ }).getByRole('button').click();
  await expect(nameIn(0)).toHaveText('CCC');
  await page.getByRole('columnheader', { name: /^Precio USDT/ }).getByRole('button').click();
  await expect(nameIn(0)).toHaveText('AAA');
  await page.reload();await page.getByRole('tab',{name:/^Caídas/}).click();
  await page.getByRole('tab', { name: /Mínimos/ }).click();
  await expect(page.getByRole('button', { name: 'Dejar de seguir CCC', exact: true })).toBeVisible();
  await expect(nameIn(0)).toHaveText('AAA');
  expect(errors).toEqual([]);
});

for (const enabled of [true, false]) test(`weak new matches stay silent; movement sound enabled=${enabled}`, async ({ page }) => {
  await isolateRapidAlerts(page);
  await observeAudio(page);
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const { update, errors } = await fixture(page, { live: true });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20000 });
  const row = page.getByRole('region', { name: 'Tabla principal' }).locator('tbody tr').filter({ has: page.getByRole('button', { name: 'AAA', exact: true }) });
  const pace = row.getByTestId('pace');
  await expect(page.getByTestId('decision')).toHaveAttribute('data-state', 'waiting');
  if (!enabled) { await openScannerPanel(page, 'Alertas'); await page.getByLabel('Avisar movimiento rápido').uncheck(); }
  await expect(pace).toContainText('Ritmo · minuto cerrado');
  await expect(pace).toContainText('2.02%');
  for (let i = 0; i < 7; i++) {
    await page.clock.fastForward(10_000); await update('100', '-8');
    await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  }
  // La columna sigue siendo el minuto cerrado; el movimiento observado no la sobrescribe.
  await expect(pace).toContainText('2.02%');
  expect(await audioDeliveries(page)).toBe(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]'))).toEqual([]);
  await update('101', '-8');
  await expect(pace).toContainText('2.02%');
  await page.clock.fastForward(11_000); await update('101.1', '-8');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').filter((a: any) => a.kind === 'movement').length)).toBe(1);
  await expect(page.getByTestId('decision')).not.toHaveAttribute('data-state', 'confirmed');
  const deliveries = await audioDeliveries(page);
  if (enabled) expect(deliveries).toBe(1); else expect(deliveries).toBe(0);
  await update('101.2', '-8');
  expect(await audioDeliveries(page)).toBe(deliveries);
  await expect(pace).toContainText('2.02%');
  expect(errors).toEqual([]);
});

test('pace shows a closed minute with controlled candles and is independent from entry confirmation', async ({ page }) => {
  test.setTimeout(90000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const { update, errors } = await fixture(page, { live: true, customKlines: controlledMinute(FAST_UP_MINUTE) });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  const row = page.getByRole('region', { name: 'Tabla principal' }).locator('tbody tr').filter({ has: page.getByRole('button', { name: 'AAA', exact: true }) });
  const pace = row.getByTestId('pace');
  await expect(pace).toContainText('Ritmo · minuto cerrado', { timeout: 20000 });
  await expect(pace).toContainText('Rápido');
  await expect(pace).toContainText('1.00%');
  await expect(pace).toContainText('Neto: +0.40%');
  await expect(pace).toContainText('Dirección 5m +0.40%');
  await expect(page.getByTestId('decision')).not.toHaveAttribute('data-state', 'confirmed');
  for (const price of ['100.1', '100.3', '101', '100.8']) {
    await page.clock.fastForward(10_000);
    await update(price, '-8');
    await expect(pace).toContainText('1.00%');
  }
  expect(errors).toEqual([]);
});

for (const scenario of [
  { price: '110', change: '1', direction: 'Subida', enabled: true },
  { price: '90', change: '-15', direction: 'Caída', enabled: true },
  { price: '110', change: '1', direction: 'Subida', enabled: false },
]) test(`unusual ${scenario.direction} is visible, grouped and sound enabled=${scenario.enabled}`, async ({ page }, testInfo) => {
  test.setTimeout(90000);
  await isolateRapidAlerts(page);
  await observeAudio(page);
  await page.clock.install();
  const { update, errors, calls, localApiCalls } = await fixture(page, { live: true });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  const main = page.getByRole('region', { name: 'Tabla principal', exact: true });
  await expect(main.getByTestId('unusual')).toHaveAttribute('data-active', 'false', { timeout: 20000 });
  await openScannerPanel(page, 'Alertas');
  if (!scenario.enabled) await page.getByRole('combobox', { name: 'Dirección de avisos inusuales' }).selectOption('off');
  await page.getByLabel('Avisar movimiento rápido').uncheck();
  await update(scenario.price, scenario.change);
  const unusualRegion = scenario.direction === 'Subida'
    ? page.getByRole('region', { name: 'Inusuales fuera del filtro', exact: true })
    : main;
  await expect(unusualRegion.getByTestId('unusual')).toContainText(`${scenario.direction} inusual`, { timeout: 20000 });
  for (const period of ['5m:', '15m:', '30m:', '1h:']) await expect(unusualRegion.getByTestId('unusual')).toContainText(period);
  await expect(page.getByTestId('decision')).not.toHaveAttribute('data-state', 'confirmed');
  if (scenario.direction === 'Subida') await expect(page.getByText('Inusual · fuera del filtro', { exact: true })).toBeVisible();
  await openScannerPanel(page, 'Filtros');
  await page.getByRole('button', { name: 'Solo inusuales (1)', exact: true }).click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  expect(await audioDeliveries(page)).toBe(0);
  await page.clock.fastForward(11_000); await update(scenario.price, scenario.change);
  await page.clock.fastForward(11_000); await update(scenario.price, scenario.change);
  if (scenario.enabled) {
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').filter((a: any) => a.kind === 'unusual').length)).toBe(1);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]')[0]);
    expect(saved.unusualWindows).toHaveLength(4);
    await expect.poll(() => audioDeliveries(page)).toBe(1);
  } else {
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').filter((a: any) => a.kind === 'unusual').length)).toBe(0);
    expect(await audioDeliveries(page)).toBe(0);
  }
  await page.clock.fastForward(11_000); await update(scenario.price, scenario.change);
  expect(await audioDeliveries(page)).toBe(scenario.enabled ? 1 : 0);
  if (scenario.direction === 'Subida') {
    const external = page.getByRole('region', { name: 'Inusuales fuera del filtro', exact: true });
    const header = external.getByRole('columnheader', { name: /^Inusual/ });
    const beforeSort = await header.getAttribute('aria-sort');
    await header.getByRole('button').click();
    await expect(header).not.toHaveAttribute('aria-sort', beforeSort ?? 'none');
    await expect(page.locator('select').filter({ has: page.locator('option[value="unusual"]') })).not.toHaveValue('unusual');
  } else {
    const header = main.getByRole('columnheader', { name: /^Inusual/ });
    await header.getByRole('button').click();
    await expect(page.locator('select').filter({ has: page.locator('option[value="unusual"]') })).toHaveValue('unusual');
  }
  if (scenario.enabled && scenario.direction === 'Subida') await testInfo.attach('unusual-desktop', { body: await page.screenshot({ path: testInfo.outputPath('unusual-desktop.png'), fullPage: true }), contentType: 'image/png' });
  await page.getByRole('button', { name: 'Historial de alertas', exact: true }).click();
  if (scenario.enabled) await expect(page.locator('span').filter({ hasText: /^Movimiento inusual$/ })).toBeVisible();
  else await expect(page.locator('span').filter({ hasText: /^Movimiento inusual$/ })).toHaveCount(0);
  expect(calls.some(url => url.searchParams.get('interval') === '1d')).toBe(false);
  const fiveMinuteCalls = calls.filter(url => url.searchParams.get('interval') === '5m' && ['AAAUSDT', 'BBBUSDT', 'CCCUSDT'].includes(url.searchParams.get('symbol') ?? ''));
  expect(fiveMinuteCalls.some(url => url.searchParams.get('limit') === '320')).toBe(true);
  expect(fiveMinuteCalls.every(url => url.searchParams.has('startTime')
    ? url.searchParams.get('limit') === '1000' && url.searchParams.has('endTime')
    : url.searchParams.get('limit') === '320')).toBe(true);
  expect(errors).toEqual([]); expect(localApiCalls).toEqual([]);
});

test('arrival order appends new matches; hover holds row order and expiry while prices remain live', async ({ page }) => {
  await page.clock.install();
  const { update, updateOther, errors } = await fixture(page, { live: true });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  const names = () => page.locator('tbody tr').getByRole('button', { name: /^(AAA|BBB|CCC)$/ }).allTextContents();
  await expect.poll(names).toEqual(['AAA']);
  await updateOther('BBBUSDT', '120', '-8');
  await expect.poll(names).toEqual(['AAA', 'BBB']);
  await updateOther('CCCUSDT', '105', '-8');
  await expect.poll(names).toEqual(['AAA', 'BBB', 'CCC']);
  await expect(page.getByTestId('arrival-number')).toHaveText(['1', '2', '3']);
  await page.getByRole('columnheader', { name: /^Precio USDT/ }).getByRole('button').click();
  await expect.poll(names).toEqual(['BBB', 'CCC', 'AAA']);
  await page.getByRole('button', { name: 'CCC', exact: true }).hover();
  await updateOther('CCCUSDT', '99', '-8');
  await update('101.8', '1');
  await page.clock.fastForward(11_000);
  await expect.poll(names).toEqual(['BBB', 'CCC', 'AAA']);
  await expect(page.getByTestId('layout-status')).toContainText('Filas quietas');
  const ccc = page.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'CCC', exact: true }) });
  await expect(ccc.locator('[data-testid="price"]')).toContainText('99');
  await page.clock.fastForward(121_000);
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toHaveCount(0);
  await expect.poll(names).toEqual(['BBB', 'CCC']);
  expect(errors).toEqual([]);
});

test('last valid values survive an interrupted feed; manual filters remove only unstarred rows immediately', async ({ page }) => {
  test.setTimeout(90000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const { update, omit, errors } = await fixture(page, { live: true, customKlines: controlledMinute(FAST_UP_MINUTE) });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  const row = page.getByRole('region', { name: 'Tabla principal' }).locator('tbody tr').filter({ has: page.getByRole('button', { name: 'AAA', exact: true }) });
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20000 });
  await expect(row.getByTestId('decision')).toHaveAttribute('data-state', 'waiting');
  const pace = row.getByTestId('pace');
  await expect(pace).toContainText('Ritmo · minuto cerrado', { timeout: 20000 });
  await expect(pace).toContainText('Rápido');
  await expect(pace).toContainText('1.00%');
  await page.clock.fastForward(1); await update('101', '-8');
  await expect(pace).toContainText('1.00%');
  await expect(pace).toContainText('Neto: +0.40%');
  await page.getByRole('button', { name: 'Seguir AAA', exact: true }).click();
  await page.mouse.move(0, 0);
  omit('AAAUSDT');
  await page.clock.fastForward(200_000);
  await expect(pace).toContainText('1.00%');
  await expect(pace).toContainText('Neto: +0.40%');
  await expect(row.getByTestId('decision')).toHaveAttribute('data-state', 'waiting');
  await expect(row.getByTestId('last-reading')).toBeVisible();
  await openScannerPanel(page, 'Filtros');
  await page.getByLabel('Filtrar velocidad').selectOption('slow');
  await expect(row).toBeVisible();
  await page.getByRole('button', { name: 'Dejar de seguir AAA', exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.clock.fastForward(1); await update('100', '-8');
  await page.clock.fastForward(10_000);
  await openScannerPanel(page, 'Filtros');
  await page.getByLabel('Filtrar velocidad').selectOption('all');
  await expect(row).toBeVisible();
  await expect(row.getByTestId('arrival-number')).toHaveText('1');
  await openScannerPanel(page, 'Filtros');
  await page.getByLabel('Filtrar velocidad').selectOption('slow');
  await expect(row).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('speed and direction filters retain changing rows, and missing starred pace sorts last', async ({ page }) => {
  test.setTimeout(90000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  let aaaShape: MinuteShape = FAST_UP_MINUTE;
  const customKlines = (url: URL, bars: Array<Array<string | number>>) => {
    if (url.searchParams.get('symbol') === 'CCCUSDT' && url.searchParams.get('interval') === '1m') return [];
    if (url.searchParams.get('symbol') === 'AAAUSDT' && url.searchParams.get('interval') === '1m') return controlledMinute(aaaShape)(url, bars);
    return bars;
  };
  const { update, updateOther, errors } = await fixture(page, { live: true, customKlines });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20000 });
  await updateOther('CCCUSDT', '105', '-8');
  await page.getByRole('button', { name: 'Seguir CCC', exact: true }).click();
  await page.mouse.move(0, 0);
  const rowAAA = page.getByRole('region', { name: 'Tabla principal' }).locator('tbody tr').filter({ has: page.getByRole('button', { name: 'AAA', exact: true }) });
  await expect(rowAAA.getByTestId('pace')).toContainText('Rápido', { timeout: 20000 });
  await expect(rowAAA.getByTestId('pace')).toContainText('1.00%');
  const names = () => page.locator('tbody tr').getByRole('button', { name: /^(AAA|CCC)$/ }).allTextContents();
  for (let i = 0; i < 2; i++) {
    await page.getByRole('columnheader', { name: /^Ritmo/ }).getByRole('button').click();
    await expect.poll(names).toEqual(['AAA', 'CCC']);
    await page.mouse.move(0, 0);
  }
  await openScannerPanel(page, 'Filtros');
  await page.getByLabel('Filtrar velocidad').selectOption('fast');
  await page.getByLabel('Filtrar dirección').selectOption('up');
  await page.mouse.move(0, 0);
  await expect.poll(names).toEqual(['AAA', 'CCC']);
  aaaShape = SLOW_MINUTE;
  await page.clock.fastForward(46_000);
  await update('99', '-8');
  // Cambiar el volumen reinicia el ciclo del escáner con el nuevo minuto cerrado.
  await page.locator('#select-min-volume').selectOption('0');
  await expect(rowAAA.getByTestId('pace')).toContainText('Lento', { timeout: 20000 });
  await expect(rowAAA.getByTestId('retention')).toContainText(/sale en 1\d\d s/);
  await page.clock.fastForward(119_000);
  await expect(rowAAA).toBeVisible();
  await page.clock.fastForward(2000);
  await expect(rowAAA).toHaveCount(0);
  await expect.poll(names).toEqual(['CCC']);
  expect(errors).toEqual([]);
});

test('early sustained rise shows momentum in table, compact mode and cards without added audio', async ({ page }) => {
  test.setTimeout(90000);
  await page.clock.install();
  await observeAudio(page);
  const { update, errors } = await fixture(page, { live: true });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20000 });
  const main = page.getByRole('region', { name: 'Tabla principal' });
  const header = main.getByRole('columnheader', { name: /^Impulso/ });
  await expect(header).toBeVisible();
  for (let i = 1; i <= 20; i++) {
    await page.clock.fastForward(10_000); await update(String(100 + i * 0.05), '-8');
  }
  const row = main.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'AAA', exact: true }) });
  await expect(row.getByTestId('momentum')).toHaveAttribute('data-stage', 'early');
  await expect(row.getByTestId('momentum')).toContainText('Impulso temprano');
  await header.getByRole('button').click();
  await expect(header).toHaveAttribute('aria-sort', 'descending');
  await expect(row.getByTestId('momentum')).toHaveAttribute('data-stage', 'early');
  await openScannerPanel(page, 'Columnas');
  await page.getByRole('button', { name: 'Vista compacta', exact: true }).click();
  await expect(main.getByRole('columnheader', { name: /^Impulso/ })).toHaveCount(0);
  await expect(main.getByTestId('momentum')).toHaveCount(0);
  await page.getByRole('button', { name: 'Ver métricas', exact: true }).click();
  await expect(main.getByRole('columnheader', { name: /^Impulso/ })).toBeVisible();
  await page.locator('#btn-view-cards').click();
  const card = main.locator('article').filter({ hasText: 'AAA' });
  await expect(card.getByTestId('momentum')).toHaveAttribute('data-stage', 'early');
  await page.locator('#btn-view-table').click();
  await expect(main.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'AAA', exact: true }) }).getByTestId('momentum')).toHaveAttribute('data-stage', 'early');
  expect(await page.evaluate(() => (window as any).__alarmOscillators)).toBe(0);
  expect(await audioDeliveries(page)).toBe(0);
  expect(errors).toEqual([]);
});

test('five-minute columns and recent rebound work across all modules without extra candle intervals', async ({ page }) => {
  const { update, calls, errors } = await fixture(page, { live: true });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await page.getByRole('button', { name: 'Seguir AAA', exact: true }).click();
  await openScannerPanel(page, 'Filtros');
  await page.locator('#btn-metric-5m').click();
  await openScannerPanel(page, 'Columnas');
  await page.getByRole('region', { name: 'Mostrar columnas' }).getByRole('button', { name: '5 min', exact: true }).click();
  await expect(page.locator('[data-metric="5mChange"]')).toHaveText('0.00%');
  await expect(page.getByTestId('recent-low')).toContainText('99.00');
  await update('90', '-10');
  await expect(page.getByTestId('recent-low')).toContainText('0.00%');
  await update('94.5', '-5.5');
  await expect(page.getByTestId('recent-low')).toContainText('+5.00%');
  await expect(page.locator('[data-metric="5mChange"]')).toHaveText('-5.50%');
  for (const name of [/^Subidas /, /Mínimos/, /Oportunidades/]) {
    await page.getByRole('tab', { name }).click();
    await openScannerPanel(page, 'Columnas');
  await page.getByRole('region', { name: 'Mostrar columnas' }).getByRole('button', { name: '5 min', exact: true }).click();
    const row = page.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'AAA', exact: true }) });
    await expect(row.locator('[data-metric="5mChange"]')).toHaveText('-5.50%');
    await expect(row.getByTestId('recent-low')).toContainText('+5.00%');
  }
  const intervals = [...new Set(calls.filter(u => u.pathname.endsWith('/klines')).map(u => u.searchParams.get('interval')!))];
  expect(intervals).toEqual(expect.arrayContaining(['1m', '5m']));
  expect(intervals).not.toContain('1h');
  expect(intervals.every(interval => ['1m', '5m', '1h', '1d'].includes(interval))).toBe(true);
  expect(errors).toEqual([]);
});

test('unusual outsiders have a separate table and sorting without entering dips or bottoms',async({page})=>{
  const {updateOther,errors}=await fixture(page,{live:true});
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  const principal=page.getByRole('region',{name:'Tabla principal',exact:true});
  const unusual=page.getByRole('region',{name:'Inusuales fuera del filtro',exact:true});
  await expect(principal.getByRole('button',{name:'AAA',exact:true})).toBeVisible();
  await expect(page.getByText(/Analizados: 3\/3 · Fallidos: 0/)).toBeVisible({timeout:60000});
  await expect(unusual).toHaveCount(0);
  await updateOther('BBBUSDT','130','1');
  await expect(unusual.getByRole('button',{name:'BBB',exact:true})).toBeVisible();
  await expect(principal.getByRole('button',{name:'BBB',exact:true})).toHaveCount(0);
  await expect(principal.getByRole('button',{name:'AAA',exact:true})).toBeVisible();
  await unusual.getByRole('columnheader',{name:/Precio USDT/}).getByRole('button').click();
  await expect(unusual.getByRole('columnheader',{name:/Precio USDT/})).toHaveAttribute('aria-sort','descending');
  await expect(principal.getByRole('columnheader',{name:/Nº/})).toHaveAttribute('aria-sort','ascending');
  await page.getByRole('tab',{name:/Mínimos/}).click();
  await expect(principal.getByRole('button',{name:'AAA',exact:true})).toBeVisible();
  await expect(unusual.getByRole('button',{name:'BBB',exact:true})).toBeVisible({timeout:60000});
  await expect(principal.getByRole('button',{name:'BBB',exact:true})).toHaveCount(0);
  const pending=page.waitForEvent('download');
  await unusual.getByRole('button',{name:'Descargar .md tabla',exact:true}).click();
  const file=await pending,content=await readFile((await file.path())!,'utf8');
  expect(content).toContain('BBB');expect(content).not.toMatch(/\| AAA \|/);
  await unusual.getByRole('button',{name:'Seguir BBB',exact:true}).click();
  await expect(principal.getByRole('button',{name:'BBB',exact:true})).toBeVisible();
  await expect(unusual).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('bottoms supports shorter lows, configurable ranges and persists both selections',async({page})=>{
  const {errors}=await fixture(page);
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await page.getByRole('tab',{name:/Mínimos/}).click();
  await openScannerPanel(page, 'Filtros');
  await openScannerPanel(page, 'Columnas');
  const filters=page.getByRole('group',{name:'Filtrar mínimos de',exact:true});
  const columns=page.getByRole('group',{name:'Columnas de mínimos',exact:true});
  for(const label of ['14 días UTC','1 mes','2 meses']){
    await filters.getByRole('button',{name:label,exact:true}).click();
    await expect(filters.getByRole('button',{name:label,exact:true})).toHaveAttribute('aria-pressed','true');
    await columns.getByRole('button',{name:label,exact:true}).click();
    await expect(page.getByRole('columnheader',{name:new RegExp(`^Mínimo ${label} /`)})).toBeVisible();
  }
  const row=page.locator('tbody tr').filter({has:page.getByRole('button',{name:'AAA',exact:true})});
  await expect(row).toContainText('2.02% de amplitud');
  await expect(row).toContainText('Media · 50.0% del rango');
  const range=page.getByLabel('Período del rango de mínimos');
  await expect(range).toHaveValue('4h');
  await range.selectOption('8h');
  await expect(page.getByRole('columnheader',{name:'Rango 8h / posición',exact:true})).toBeVisible();
  await range.selectOption('2d');
  await expect(page.getByRole('columnheader',{name:'Rango 2d / posición',exact:true})).toBeVisible();
  await expect(row).toContainText('2.02% de amplitud');
  await page.reload();await page.getByRole('tab',{name:/^Caídas/}).click();
  await page.getByRole('tab',{name:/Mínimos/}).click();
  await openScannerPanel(page, 'Filtros');
  await openScannerPanel(page, 'Columnas');
  await expect(range).toHaveValue('2d');
  for(const label of ['14 días UTC','1 mes','2 meses']){
    await expect(filters.getByRole('button',{name:label,exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(columns.getByRole('button',{name:label,exact:true})).toHaveAttribute('aria-pressed','true');
  }
  expect(errors).toEqual([]);
});

test('display periods do not change filters and four/fourteen days work including bottoms', async ({ page }) => {
  const { errors, calls } = await fixture(page);
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await openScannerPanel(page, 'Columnas');
  const columns = page.getByRole('region', { name: 'Mostrar columnas' });
  const aaa = page.getByRole('button', { name: 'AAA', exact: true });
  await expect(aaa).toBeVisible();
  await columns.getByRole('button', { name: '4 días', exact: true }).click();
  await columns.getByRole('button', { name: '14 días', exact: true }).click();
  await columns.getByRole('button', { name: '24 h', exact: true }).click();
  await expect(page.locator('[data-metric="4dChange"]')).toHaveText('0.00%');
  await expect(page.locator('[data-metric="14dChange"]')).toHaveText('0.00%');
  await expect(page.locator('[data-metric="24hChange"]')).toHaveCount(0);
  await expect(aaa).toBeVisible();
  await expect(page.getByRole('button', { name: 'BBB', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Seguir AAA', exact: true }).click();
  await page.getByRole('tab', { name: /Mínimos/ }).click();
  await columns.getByRole('button', { name: '14 días', exact: true }).click();
  const row = page.locator('tbody tr').filter({ has: aaa });
  await expect(row.locator('[data-metric="14dChange"]')).toHaveText('0.00%');
  await columns.getByRole('button', { name: '12 meses', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: /^Mínimo 12 meses/ })).toHaveCount(0);
  await openScannerPanel(page, 'Filtros');
  await expect(page.getByRole('group', { name: 'Filtrar mínimos de', exact: true }).getByRole('button', { name: '12 meses', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();await page.getByRole('tab',{name:/^Caídas/}).click();
  await expect(page.locator('[data-metric="4dChange"]')).toHaveCount(1);
  await expect(page.locator('[data-metric="24hChange"]')).toHaveCount(0);
  expect(calls.filter(u => u.searchParams.get('interval') === '1h').every(u => u.searchParams.get('limit') === '340')).toBe(true);
  expect(errors).toEqual([]);
});

for (const scenario of [
  { priorTrend: 'rise' as const, label: 'Tras una subida', filter: 'afterRise' },
  { priorTrend: 'range' as const, label: 'Ruptura de lateral', filter: 'fromRange' },
  { priorTrend: 'fall' as const, label: 'Aceleración bajista', filter: 'acceleratingDown' },
]) test(`unusual drop explains its prior context: ${scenario.priorTrend}`, async ({ page }) => {
  const { update, errors } = await fixture(page, { live: true, priorTrend: scenario.priorTrend });
  await page.goto('/');await page.getByRole('tab',{name:/^Caídas/}).click();
  await expect(page.getByRole('table').getByTestId('unusual')).toContainText('Ver cambios y umbrales');
  await update('90', '-10');
  await expect(page.getByTestId('drop-context').first()).toContainText(scenario.label);
  await openScannerPanel(page, 'Filtros');
  await page.getByLabel('Filtrar contexto de caída').selectOption(scenario.filter);
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  await openScannerPanel(page, 'Filtros');
  await page.getByLabel('Filtrar contexto de caída').selectOption('unknown');
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
