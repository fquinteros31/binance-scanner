import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { openModule } from './fixtures/navigation';
test.setTimeout(90000);
async function fixture(page: Page, majors = false, options: { failCatalog?: boolean } = {}) {
  const errors: string[] = [], calls: URL[] = [];
  let failBars = false;
  let firstPrice = 100;
  const marketSymbols = majors ? ['BTC','ETH','SOL'] : ['NVDAB','TSLAB'];
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.install({ time: new Date('2026-09-14T16:01:00Z') });
  await page.routeWebSocket(/binance\.vision/, socket => socket.close());
  await page.route('https://www.binance.com/bapi/**', route => options.failCatalog ? route.fulfill({ status: 502, json: {} }) : route.fulfill({ json: { code: '000000', data: ['NVDAB','TSLAB','FAKEB'].map(s => ({ type: 3, cs: s + 'USDT', ticker: s.slice(0, -1), symbol: s, multiplier: '1', chainId: '56' })) } }));
  await page.route('https://data-api.binance.vision/api/v3/**', async route => {
    const url = new URL(route.request().url()); calls.push(url);
    let now:number;try{now=await page.evaluate(()=>Date.now());}catch{await route.abort().catch(()=>{});return;}
    if (url.pathname.endsWith('exchangeInfo')) return route.fulfill({ json: { symbols: marketSymbols.map(s => ({ symbol: s+'USDT', baseAsset: s, quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true, filters: [{ filterType: 'PRICE_FILTER', tickSize: '.01' }] })) } });
    if (url.pathname.endsWith('24hr')) return route.fulfill({ json: marketSymbols.map((s,i) => ({ symbol: s+'USDT', lastPrice: String(firstPrice+i), openPrice: '110', highPrice: '120', lowPrice: '90', priceChangePercent: '-8', quoteVolume: '3000000', volume: '30000', closeTime: now, count: 100 })) });
    if (url.pathname.endsWith('bookTicker')) return route.fulfill({ json: ['NVDAB','TSLAB'].map((s,i) => ({ symbol: s+'USDT', bidPrice: String(99.99+i), askPrice: String(100.01+i), bidQty: '10', askQty: '10' })) });
    if (url.pathname.endsWith('klines')) {
      if (failBars) return route.fulfill({ status: 503, json: {} });
      const interval=url.searchParams.get('interval')!,size=({'1s':1000,'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'1d':86400000} as Record<string,number>)[interval];
      const limit=Number(url.searchParams.get('limit')??1000),end=Math.min(now,Number(url.searchParams.get('endTime')??now));
      const first=url.searchParams.has('startTime')?Math.ceil(Number(url.searchParams.get('startTime'))/size)*size:Math.floor(end/size)*size-(limit-1)*size;
      const count=Math.max(0,Math.min(limit,Math.floor((end-first)/size)+1));
      return route.fulfill({json:Array.from({length:count},(_,i)=>{const t=first+i*size;return [t,'100','101','99','100','10',t+size-1,'1000',10,'5','500','0'];})});
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto('/');
  await page.getByRole('tab',{name:/^Caídas/}).click();
  return { errors, calls, fail: () => { failBars = true; }, price: (v:number) => { firstPrice=v; } };
}
test('bStocks live numeric sorting follows strength changes and selectable lows preserve every row', async ({page})=>{
  const f=await fixture(page);
  await page.getByRole('tab',{name:/bStocks/}).click();
  const table=page.getByRole('table',{name:'Tabla de bStocks'});
  await expect(page.getByText('Analizados 2/2',{exact:false})).toBeVisible({timeout:20000});
  await table.getByRole('button',{name:/^Fuerza técnica/}).click();
  await page.mouse.move(5,5);
  const values=async()=>{const index=await table.locator('th').evaluateAll(h=>h.findIndex(e=>e.textContent?.startsWith('Fuerza técnica')));return table.locator('tbody > tr').evaluateAll((rows,i)=>rows.map(r=>parseFloat(r.children[i].textContent ?? '')).filter(Number.isFinite),index);};
  f.price(99);await page.clock.fastForward(10000);
  await expect(table.locator('tbody > tr').first()).toHaveAttribute('id','bstock-TSLABUSDT');
  expect(await values()).toEqual([40,20]);
  await table.getByRole('button',{name:/^Fuerza técnica/}).click();await page.mouse.move(5,5);
  expect(await values()).toEqual([20,40]);
  const lows=page.getByRole('group',{name:'Distancias a mínimos visibles'});
  await lows.getByRole('checkbox',{name:'30m',exact:true}).check();await lows.getByRole('checkbox',{name:'7d',exact:true}).check();
  await expect(table.getByRole('columnheader',{name:/Dist. mínimo 30m/})).toBeVisible();
  await expect(table.getByRole('columnheader',{name:/Dist. mínimo 7d/})).toBeVisible();
  await expect(table.locator('tbody > tr')).toHaveCount(3);
  await page.getByRole('button',{name:'Priorizar rebotes'}).click();
  await expect(table.getByRole('columnheader',{name:/Mejor rebote/})).toHaveAttribute('aria-sort','descending');
  await expect(table.locator('#bstock-NVDABUSDT')).toContainText(/15m.*caída/);
  expect(f.errors).toEqual([]);
});

test('bStocks exposes and remembers its rebound weakness alert switch',async({page})=>{
  await fixture(page);
  await page.getByRole('tab',{name:/bStocks/}).click();
  const weakness=page.getByRole('checkbox',{name:'Avisar «rebote pierde fuerza»'});
  await expect(weakness).toBeChecked();
  await weakness.uncheck();
  await page.reload();
  await page.getByRole('tab',{name:/bStocks/}).click();
  await expect(weakness).not.toBeChecked();
});

test('market overview remains available when switching from crypto to bStocks',async({page})=>{
  const f=await fixture(page,true),panel=page.getByRole('region',{name:'Panorama del mercado'});
  await expect(panel).toBeVisible();await expect(panel.getByRole('heading',{name:/Cripto.*BTC/})).toBeVisible();
  await page.getByRole('tab',{name:/bStocks/}).click();await expect(panel).toBeVisible();
  await expect(page.getByRole('table',{name:'Tabla de bStocks'}).locator('tbody > tr')).toHaveCount(3);
  expect(f.errors).toEqual([]);
});

test('bStocks always shows the catalog, isolates scans, shares stars and exports actual Markdown', async ({ page }) => {
  const f = await fixture(page);
  await page.getByRole('tab', { name: /bStocks/ }).click();
  const table = page.getByRole('table', { name: 'Tabla de bStocks' });
  await expect(table.locator('tbody > tr')).toHaveCount(3);
  await expect(page.getByText('Analizados 2/2', { exact: false })).toBeVisible({timeout:20000});
  await expect(table.locator('#bstock-FAKEBUSDT')).toContainText('No operable');
  const head = await table.locator('th').allTextContents();
  expect(head[2]).toBe('bStock');
  for(const label of ['Mejor rebote','Precio','5m ≈','15m ≈','30m ≈','1h ≈','24h'])expect(head).toContain(label);
  for(const label of ['Mejor rebote','Fuerza técnica','Estado','Ritmo'])expect(head).toContain(label);
  expect(head.some(label=>label.startsWith('Inusuales'))).toBeTruthy();
  await page.getByText('Mostrar timeframes',{exact:true}).locator('..').getByRole('checkbox',{name:'14d',exact:true}).check();
  await expect(table.getByRole('columnheader',{name:'14d ≈'})).toBeVisible();
  await expect(table.locator('tbody > tr')).toHaveCount(3);
  await expect(page.getByRole('button',{name:/Descargar informe /})).toHaveCount(0);
  const first = table.locator('#bstock-NVDABUSDT');
  await first.getByRole('button', { name: 'Estrella NVDABUSDT' }).click();
  await page.getByRole('button', { name: 'Estrellas primero' }).click();
  await expect(table.locator('tbody > tr').first()).toHaveAttribute('id','bstock-NVDABUSDT');
  await table.getByRole('button', { name: /^Spread/ }).click();
  await expect(table.locator('tbody > tr').last()).toHaveAttribute('id','bstock-FAKEBUSDT');
  await table.getByRole('button', { name: /^Spread/ }).click();
  await expect(table.locator('tbody > tr').last()).toHaveAttribute('id','bstock-FAKEBUSDT');
  const oldScanCount = f.calls.filter(u => u.searchParams.get('interval') === '5m' && u.searchParams.get('limit') === '320').length;
  await page.clock.fastForward(35_000);
  await expect(table.locator('tbody > tr')).toHaveCount(3);
  expect(f.calls.filter(u => u.searchParams.get('interval') === '5m' && u.searchParams.get('limit') === '320').length).toBe(oldScanCount);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar actual .md' }).click();
  const file = await download, content = await readFile((await file.path())!, 'utf8');
  expect(file.suggestedFilename()).toMatch(/\.md$/);
  expect(content).toContain('NVDABUSDT'); expect(content).toContain('TSLABUSDT'); expect(content).toContain('FAKEBUSDT');
  expect(content).toContain('Velas cerradas'); expect(content).toContain('EMA20 1h'); expect(content).not.toContain('Fuerza'); expect(content).not.toContain('Plan de rebote');
  const ownScroll = await table.evaluate(t => { let e: HTMLElement | null = t as HTMLElement; while (e && e !== document.body) { if (['auto','scroll'].includes(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight) return true; e = e.parentElement; } return false; });
  expect(ownScroll).toBe(false);
  await page.getByRole('tab', { name: /^Caídas/ }).click();
  await expect(page.getByRole('table').getByText('NVDAB',{exact:true})).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_pins') || '[]'))).toContain('NVDABUSDT');
  const bstockCount = f.calls.filter(u => u.searchParams.get('interval') === '15m').length;
  await page.clock.fastForward(65_000);
  expect(f.calls.filter(u => u.searchParams.get('interval') === '15m').length).toBe(bstockCount);
  expect(f.errors).toEqual([]);
});
test('bStocks keeps last computed values and every row through failed refreshes', async ({ page }) => {
  const f = await fixture(page);
  await page.getByRole('tab', { name: /bStocks/ }).click();
  await expect(page.getByText('Analizados 2/2', { exact: false })).toBeVisible({timeout:20000});
  const row = page.locator('#bstock-NVDABUSDT'), plan = row.getByTestId('bstock-plan');
  const before = await plan.textContent();
  expect(before).toMatch(/Entrada [0-9]/);
  expect(before).toMatch(/Invalida [0-9]/);
  f.fail();
  await page.clock.fastForward(65_000);
  await page.clock.fastForward(35_000);
  await expect(row).toContainText(/actualizando/i);
  await expect(plan).toHaveText(before!);
  await expect(page.getByRole('table').locator('tbody > tr')).toHaveCount(3);
  expect(f.errors).toEqual([]);
});

test('bStocks keeps favorites and live prices through reload and shares its Binance links',async({page})=>{
  const f=await fixture(page);await page.getByRole('tab',{name:/bStocks/}).click();
  const row=page.locator('#bstock-NVDABUSDT'),star=row.getByRole('button',{name:'Estrella NVDABUSDT'});
  await expect(row).toBeVisible();await star.click();await expect(star).toHaveAttribute('aria-pressed','true');
  await expect(row.getByRole('link',{name:'NVDABUSDT ↗'})).toHaveAttribute('href','https://www.binance.com/en/trade/NVDAB_USDT?type=spot');
  f.price(99.4);await page.clock.fastForward(11000);await expect(row.getByRole('cell',{name:'99.4',exact:true})).toBeVisible();
  await page.reload();await expect(page.getByRole('tab',{name:/Mercados abiertos/})).toHaveAttribute('aria-selected','true');
  await page.getByRole('tab',{name:/bStocks/}).click();await expect(star).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('binance_scanner_pins')??'[]'))).toContain('NVDABUSDT');
  expect(f.errors).toEqual([]);
});

test('G02 bStocks shows catalog origin, coverage counts, distinct identifiers and separated detail', async ({ page }) => {
  const f = await fixture(page);
  await page.getByRole('tab', { name: /bStocks/ }).click();
  await expect(page.getByText('Analizados 2/2', { exact: false })).toBeVisible({ timeout: 20000 });
  const summary = page.getByTestId('bstocks-catalog-summary');
  await expect(summary).toBeVisible();
  await expect(summary).toContainText(/Origen: (consulta en esta sesión|caché local verificada|copia incluida en la app)/);
  await expect(summary).toContainText('Verificados: 2');
  await expect(summary).toContainText('Sin datos: 1');
  await expect(summary).toContainText('Conflictos: 0');
  const session = page.getByTestId('bstocks-session-summary');
  await expect(session).toContainText('Sesión regular de referencia');
  await expect(session).toContainText('horario 09:30–16:00');
  await expect(session).toContainText('última vela 5m cerrada');
  const row = page.locator('#bstock-NVDABUSDT');
  await expect(row.getByRole('link', { name: 'NVDABUSDT ↗' })).toBeVisible();
  await expect(row).toContainText('Subyacente: NVDA');
  await expect(row).toContainText('Activo: NVDAB');
  await row.locator('button').filter({ hasText: /\/100 · / }).first().click();
  const dialog = page.getByRole('dialog', { name: /recuperación desde mínimos recientes/ });
  await expect(dialog).toBeVisible();
  for (const heading of ['Fuerza técnica', 'Puntuación de rebote', 'Requisitos pendientes', 'Sesión regular de referencia', 'Identidad']) await expect(dialog.getByRole('heading', { name: heading, exact: true })).toBeVisible();
  await expect(dialog).toContainText('Par Spot: NVDABUSDT');
  await expect(dialog).toContainText('Subyacente: NVDA');
  await expect(dialog).toContainText('Última vela 5m cerrada');
  await expect(dialog).toContainText('Diferencial de compra y venta (spread)');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(f.errors).toEqual([]);
});

test('G02 watchlist distinguishes star from add, reports unavailable symbols, undoes removal and preserves both lists', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('scanner_watch_symbols')) localStorage.setItem('scanner_watch_symbols', JSON.stringify(['NVDABUSDT', 'BTCUSDT'])); });
  const f = await fixture(page);
  await openModule(page, 'Mi seguimiento');
  const sections = page.locator('section[aria-label="Mi seguimiento"]');
  await expect(sections).toHaveCount(2);
  const stocks = sections.filter({ has: page.getByRole('heading', { name: 'Mi seguimiento · bStocks' }) }).first();
  const crypto = sections.filter({ has: page.getByRole('heading', { name: 'Mi seguimiento · criptomonedas' }) }).first();
  await expect(stocks.getByTestId('watch-manager')).toContainText('marca un favorito en la tabla');
  await expect(stocks.getByTestId('watch-manager')).toContainText('«Añadir a seguimiento»');
  await expect(stocks.getByTestId('watch-manager')).toContainText('NVDABUSDT');
  await expect(crypto.getByTestId('watch-manager')).toContainText('BTCUSDT');
  await expect(crypto.getByTestId('watch-manager')).toContainText('sin par Spot disponible');
  const input = stocks.getByLabel('Añadir moneda a seguimiento');
  await input.fill('NVDA');
  await expect(stocks.getByTestId('watch-already')).toHaveText('Ya en seguimiento');
  await expect(stocks.getByRole('button', { name: 'Añadir a seguimiento', exact: true })).toBeDisabled();
  await input.fill('TSLA');
  await stocks.getByRole('button', { name: 'Añadir a seguimiento', exact: true }).click();
  await expect(stocks.getByTestId('watch-manager')).toContainText('TSLABUSDT');
  await expect(crypto.getByTestId('watch-manager')).toContainText('BTCUSDT');
  await stocks.getByRole('button', { name: 'Quitar TSLABUSDT de seguimiento' }).click();
  await expect(stocks.getByRole('button', { name: 'Quitar TSLABUSDT de seguimiento' })).toHaveCount(0);
  await expect(crypto.getByTestId('watch-manager')).toContainText('BTCUSDT');
  await stocks.getByRole('button', { name: 'Deshacer quitar TSLABUSDT' }).click();
  await expect(stocks.getByRole('button', { name: 'Quitar TSLABUSDT de seguimiento' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('scanner_watch_symbols') ?? '[]').slice().sort())).toEqual(['BTCUSDT', 'NVDABUSDT', 'TSLABUSDT']);
  await page.reload();
  await openModule(page, 'Mi seguimiento');
  await expect(sections).toHaveCount(2);
  await expect(stocks.getByTestId('watch-manager')).toContainText('NVDABUSDT');
  await expect(stocks.getByTestId('watch-manager')).toContainText('TSLABUSDT');
  await expect(crypto.getByTestId('watch-manager')).toContainText('BTCUSDT');
  expect(f.errors).toEqual([]);
});

test('G02 catalog failure keeps the complete bundled catalog and reports its origin', async ({ page }) => {
  const f = await fixture(page, false, { failCatalog: true });
  await page.getByRole('tab', { name: /bStocks/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Catálogo guardado' })).toBeVisible();
  const summary = page.getByTestId('bstocks-catalog-summary');
  await expect(summary).toContainText('Catálogo guardado');
  await expect(summary).toContainText(/Origen: (copia incluida en la app|caché local verificada)/);
  const table = page.getByRole('table', { name: 'Tabla de bStocks' });
  await expect(table.locator('tbody > tr').first()).toBeVisible();
  expect(await table.locator('tbody > tr').count()).toBeGreaterThan(10);
  expect(f.errors).toEqual([]);
});
