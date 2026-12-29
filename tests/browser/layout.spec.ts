import { test, expect, type Locator, type Page } from '@playwright/test';
import { fixture, fixtureDiagnostics, type ScannerFixtureOptions } from './fixtures/scanner';
import { openModule } from './fixtures/navigation';

test.beforeEach(() => { fixtureDiagnostics.length = 0; });
test.afterEach(() => { expect(fixtureDiagnostics, 'Diagnóstico de la fixture de red').toEqual([]); });

const EMPTY_TABLE = 'No hay activos que cumplan los filtros.';
const CLOCK = { time: '2026-12-11T20:10:10Z', fixed: true } as const;
const viewports = [
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];

async function documentMetrics(page: Page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    scrollHeight: document.documentElement.scrollHeight,
    viewportHeight: window.innerHeight,
  }));
}

async function box(locator: Locator) {
  return locator.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return {
      top: Math.round((rect.top + window.scrollY) * 100) / 100,
      left: Math.round((rect.left + window.scrollX) * 100) / 100,
      width: Math.round(rect.width * 100) / 100,
      height: Math.round(rect.height * 100) / 100,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    };
  });
}

async function waitForRowsOrEmpty(table: Locator) {
  await expect(table).toBeVisible();
  await expect.poll(async () => {
    const rows = await table.locator('tbody tr').count();
    const empty = await table.locator('xpath=..').getByText(EMPTY_TABLE, { exact: true }).count();
    return rows > 0 || empty > 0;
  }).toBe(true);
}

async function measureView(page: Page, target: Locator, name: string) {
  return { view: name, page: await documentMetrics(page), target: await box(target) };
}

for (const viewport of viewports) {
  test(`medidas base de interfaz a ${viewport.width}px`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    await page.addInitScript(() => {
      localStorage.setItem('binance_scanner_view', JSON.stringify({ dips: 'table', pumps: 'table', bottoms: 'table', opportunities: 'table', pace: 'table' }));
      localStorage.setItem('binance_market_views', JSON.stringify({ 'Tabla Rebotes': 'table', 'Tabla Apertura 11:30': 'table', 'Tabla Asia': 'table', 'Tabla Custom-date': 'table', 'Sesiones anteriores': 'table' }));
      localStorage.setItem('binance_bstocks_views', JSON.stringify({ bstocks: 'table', watch_stocks: 'table', watch_crypto: 'table' }));
    });
    const network = await fixture(page, { clock: CLOCK });
    await page.goto('/');
    const selector = page.getByRole('tablist', { name: 'Módulos del escáner' });
    await expect(selector).toBeVisible();
    const measurements: Record<string, unknown>[] = [];
    measurements.push({
      view: 'Selector de módulos',
      page: await documentMetrics(page),
      target: await box(selector),
    });

    // Vista inicial: Mercados abiertos → Rebotes.
    const rebotes = page.getByRole('table', { name: 'Tabla Rebotes' });
    await waitForRowsOrEmpty(rebotes);
    measurements.push(await measureView(page, rebotes, 'Rebotes'));

    await openModule(page, 'Caídas');
    const main = page.getByRole('region', { name: 'Tabla principal' });
    const aaa = main.getByRole('button', { name: 'AAA', exact: true });
    await expect(aaa).toBeVisible();
    const mainTable = main.locator('table');
    measurements.push(await measureView(page, main, 'Caídas · región Tabla principal'));
    measurements.push(await measureView(page, mainTable, 'Caídas · tabla'));

    await openModule(page, 'Mínimos');
    await expect(main).toBeVisible();
    await expect.poll(async () => (await main.locator('tbody tr').count()) > 0 || (await main.getByText(/Sin coincidencias verificadas/).count()) > 0).toBe(true);
    measurements.push(await measureView(page, main, 'Mínimos · región Tabla principal'));

    await openModule(page, 'bStocks');
    const bstocksSection = page.getByRole('region', { name: 'Módulo bStocks' });
    const bstocksTable = page.getByRole('table', { name: 'Tabla de bStocks' });
    await expect(bstocksSection).toBeVisible();
    await expect(bstocksTable).toBeVisible();
    measurements.push(await measureView(page, bstocksSection, 'bStocks · sección'));
    measurements.push(await measureView(page, bstocksTable, 'bStocks · tabla'));

    await openModule(page, 'Mi seguimiento');
    const watchSection = page.locator('section[aria-label="Mi seguimiento"]').first();
    const watchTable = page.getByRole('table', { name: /^Mi seguimiento/ }).first();
    await expect(watchSection).toBeVisible();
    await expect(watchTable).toBeVisible();
    measurements.push(await measureView(page, watchSection, 'Mi seguimiento · sección'));
    measurements.push(await measureView(page, watchTable, 'Mi seguimiento · tabla'));

    await testInfo.attach(`layout-${viewport.width}.json`, {
      body: JSON.stringify({ width: viewport.width, height: viewport.height, measurements }, null, 2),
      contentType: 'application/json',
    });
    expect(network.errors).toEqual([]);
    expect(network.unexpectedRequests).toEqual([]);
    expect(network.localApiCalls).toEqual([]);
  });
}

test('dos ejecuciones con el mismo reloj y universo producen las mismas filas', async ({ page, context }, testInfo) => {
  test.setTimeout(90_000);
  const snapshot = async (target: Page, options: ScannerFixtureOptions) => {
    const network = await fixture(target, options);
    await target.goto('/');
    await openModule(target, 'Caídas');
    const section = target.getByRole('region', { name: 'Tabla principal' });
    await expect(section.getByTestId('price').first()).toBeVisible();
    const rows = (await section.locator('tbody tr').allInnerTexts()).map(text => text.replace(/\s+/g, ' ').trim()).filter(Boolean);
    expect(network.errors).toEqual([]);
    expect(network.unexpectedRequests).toEqual([]);
    return rows;
  };
  const first = await snapshot(page, { clock: CLOCK });
  const secondPage = await context.newPage();
  await secondPage.setViewportSize({ width: 1440, height: 900 });
  const second = await snapshot(secondPage, { clock: CLOCK });
  await testInfo.attach('deterministic-rows.json', {
    body: JSON.stringify({ first, second }, null, 2),
    contentType: 'application/json',
  });
  expect(first.length).toBeGreaterThan(0);
  expect(second).toEqual(first);
  await secondPage.close();
});
