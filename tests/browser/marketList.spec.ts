import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { openModule } from './fixtures/navigation';

async function marketFixture(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.install({ time: new Date('2026-09-14T16:01:00Z') });
  await page.routeWebSocket(/binance\.vision/, socket => socket.close());
  await page.route('https://www.binance.com/bapi/**', route => route.fulfill({ json: { code: '000000', data: ['NVDAB', 'TSLAB', 'FAKEB'].map(s => ({ type: 3, cs: s + 'USDT', ticker: s.slice(0, -1), symbol: s, multiplier: '1', chainId: '56' })) } }));
  await page.route('https://data-api.binance.vision/api/v3/**', async route => {
    const url = new URL(route.request().url());
    let now: number;
    try { now = await page.evaluate(() => Date.now()); } catch { await route.abort().catch(() => {}); return; }
    if (url.pathname.endsWith('exchangeInfo')) return route.fulfill({ json: { symbols: ['NVDAB', 'TSLAB'].map(s => ({ symbol: s + 'USDT', baseAsset: s, quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true, filters: [{ filterType: 'PRICE_FILTER', tickSize: '.01' }] })) } });
    if (url.pathname.endsWith('24hr')) return route.fulfill({ json: ['NVDAB', 'TSLAB'].map((s, i) => ({ symbol: s + 'USDT', lastPrice: String(100 + i), openPrice: '110', highPrice: '120', lowPrice: '90', priceChangePercent: '-8', quoteVolume: '3000000', volume: '30000', closeTime: now, count: 100 })) });
    if (url.pathname.endsWith('bookTicker')) return route.fulfill({ json: ['NVDAB', 'TSLAB'].map((s, i) => ({ symbol: s + 'USDT', bidPrice: String(99.99 + i), askPrice: String(100.01 + i), bidQty: '10', askQty: '10' })) });
    if (url.pathname.endsWith('klines')) {
      const interval = url.searchParams.get('interval')!;
      const size = ({ '1s': 1000, '1m': 60000, '5m': 300000, '15m': 900000, '1h': 3600000, '1d': 86400000 } as Record<string, number>)[interval] ?? 60000;
      const limit = Number(url.searchParams.get('limit') ?? 1000), end = Math.min(now, Number(url.searchParams.get('endTime') ?? now));
      const first = url.searchParams.has('startTime') ? Math.ceil(Number(url.searchParams.get('startTime')) / size) * size : Math.floor(end / size) * size - (limit - 1) * size;
      const count = Math.max(0, Math.min(limit, Math.floor((end - first) / size) + 1));
      return route.fulfill({ json: Array.from({ length: count }, (_, i) => { const t = first + i * size; return [t, '100', '101', '99', '100', '10', t + size - 1, '1000', 10, '5', '500', '0']; }) });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  return { errors };
}

test('E07: Mercados abiertos en móvil usa filas resumen expandibles y conserva la tabla', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const network = await marketFixture(page);
  await page.goto('/');
  await openModule(page, 'Mercados abiertos');
  await page.getByRole('tab', { name: /Rebotes.*horario configurable/ }).click();
  const list = page.getByTestId('market-list');
  const items = page.getByTestId('market-list-item');
  await expect(items.first()).toBeVisible({ timeout: 30_000 });
  await expect(list).toHaveCount(1);
  await expect(page.getByRole('table', { name: 'Tabla Rebotes' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  const initialKeys = await items.evaluateAll(elements => elements.map(element => element.getAttribute('data-row-key')));
  expect(initialKeys.length).toBeGreaterThanOrEqual(1);

  const first = items.first();
  const firstKey = initialKeys[0]!;
  await first.getByRole('button', { name: `Ver detalle de ${firstKey}` }).click();
  await expect(first.getByRole('button', { name: `Ocultar detalle de ${firstKey}` })).toHaveAttribute('aria-expanded', 'true');
  const detail = first.locator('dl');
  await expect(detail).toBeVisible();
  await expect(detail).toContainText('Acción');
  await expect(detail).toContainText('Máx subida %');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

  await first.getByRole('button', { name: /^Estrella / }).click();
  await expect(first.getByRole('button', { name: /^Estrella / })).toHaveAttribute('aria-pressed', 'true');

  const sort = page.getByLabel('Ordenar Tabla Rebotes por');
  await sort.selectOption('symbol');
  await expect.poll(() => items.evaluateAll(elements => elements.map(element => element.getAttribute('data-row-key')))).toEqual([...initialKeys].sort().reverse());
  await page.getByRole('button', { name: /Sentido del orden de Tabla Rebotes/ }).click();
  await expect.poll(() => items.evaluateAll(elements => elements.map(element => element.getAttribute('data-row-key')))).toEqual([...initialKeys].sort());

  await page.getByRole('button', { name: 'Vista de tabla de Tabla Rebotes' }).click();
  const table = page.getByRole('table', { name: 'Tabla Rebotes' });
  await expect(table).toBeVisible();
  await expect(items).toHaveCount(0);
  const tableSymbols = await table.locator('tbody tr td:first-child').allTextContents();
  expect(tableSymbols.map(text => text.trim()).sort()).toEqual([...initialKeys].sort());
  await expect(table.getByRole('button', { name: 'Estrella ' + firstKey })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Vista de lista de Tabla Rebotes' }).click();
  await expect(items.first()).toBeVisible();
  await expect(page.getByLabel('Ordenar Tabla Rebotes por')).toHaveValue('symbol');
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(items.first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  expect(await list.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  expect(network.errors).toEqual([]);
});

test('E07: bStocks en móvil muestra resumen por símbolo, detalle expandible, orden y exportación', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const network = await marketFixture(page);
  await page.goto('/');
  await openModule(page, 'Caídas');
  await openModule(page, 'bStocks');
  const section = page.getByRole('region', { name: 'Módulo bStocks' });
  const items = section.getByTestId('bstocks-list-item');
  await expect(section.getByText('Analizados 2/2', { exact: false })).toBeVisible({ timeout: 30_000 });
  await expect(items).toHaveCount(3);
  await expect(section.getByRole('table', { name: 'Tabla de bStocks' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  const first = items.first();
  const firstKey = await first.getAttribute('data-row-key');
  expect(firstKey).toBeTruthy();
  await expect(first).toContainText('USDT');
  await expect(first).toContainText('/100');
  await first.getByRole('button', { name: `Ver detalle de ${firstKey}` }).click();
  await expect(first.getByRole('button', { name: `Ocultar detalle de ${firstKey}` })).toHaveAttribute('aria-expanded', 'true');
  await expect(first.locator(`#bstocks-detail-bstocks-${firstKey}`)).toBeVisible();
  await expect(first.locator(`#bstocks-detail-bstocks-${firstKey}`)).toContainText('Plan de rebote');
  await expect(first.locator('[data-export-col="entry"]')).toContainText('Entrada');
  await expect(first.locator('[data-export-col="number"]')).toBeHidden();

  const sort = section.getByLabel('Ordenar bStocks por');
  await sort.selectOption('symbol');
  await expect.poll(() => items.evaluateAll(elements => elements.map(element => element.getAttribute('data-row-key')))).toEqual(['TSLABUSDT', 'NVDABUSDT', 'FAKEBUSDT']);
  await section.getByRole('button', { name: /Sentido del orden:/ }).click();
  await expect.poll(() => items.evaluateAll(elements => elements.map(element => element.getAttribute('data-row-key')))).toEqual(['FAKEBUSDT', 'NVDABUSDT', 'TSLABUSDT']);

  const pending = page.waitForEvent('download');
  await section.getByRole('button', { name: 'Descargar .md tabla', exact: true }).click();
  const markdown = await readFile(await (await pending).path()!, 'utf8');
  expect(markdown).toContain('# Tabla de bStocks');
  expect(markdown).toContain('- Filas visibles: 3.');
  expect(markdown).toContain('| bStock |');
  expect(markdown).toContain('NVDAB');
  expect(markdown).toContain('TSLAB');
  expect(markdown).toContain('Entrada');

  await section.getByRole('button', { name: 'Vista de tabla de bStocks' }).click();
  const table = section.getByRole('table', { name: 'Tabla de bStocks' });
  await expect(table).toBeVisible();
  await expect(items).toHaveCount(0);
  await expect(table.locator('tbody > tr')).toHaveCount(3);
  await page.getByRole('button', { name: 'Vista de lista de bStocks' }).click();
  await expect(items).toHaveCount(3);
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(items).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  expect(await section.getByTestId('bstocks-list').evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  await page.reload();
  await openModule(page, 'Caídas');
  await openModule(page, 'bStocks');
  await expect(section.getByTestId('bstocks-list-item')).toHaveCount(3);
  expect(network.errors).toEqual([]);
});
