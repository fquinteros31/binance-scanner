import { expect, test } from '@playwright/test';
import { openMonitors } from './fixtures/navigation';

test('minimum panel detects a falling stock, persists periods and disables alerts', async ({ page }) => {
  let price = '104';
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.clock.install({ time: new Date('2026-09-29T13:35:00Z') });
  await page.routeWebSocket(/binance\.vision/, socket => socket.close());
  await page.route('https://www.binance.com/bapi/**', route => route.fulfill({ json: { code: '000000', data: [{ type: 3, cs: 'MSTRBUSDT', ticker: 'MSTR', chainId: '56' }] } }));
  await page.route('https://data-api.binance.vision/api/v3/**', async route => {
    const url = new URL(route.request().url()), now = await page.evaluate(() => Date.now());
    if (url.pathname.endsWith('exchangeInfo')) return route.fulfill({ json: { symbols: [{ symbol: 'MSTRBUSDT', baseAsset: 'MSTRB', quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true }] } });
    if (url.pathname.endsWith('ticker/24hr')) return route.fulfill({ json: [{ symbol: 'MSTRBUSDT', lastPrice: price, closeTime: now, highPrice: '112', lowPrice: '99', priceChangePercent: '-5', quoteVolume: '1000000', volume: '10000' }] });
    if (url.pathname.endsWith('klines')) {
      const hour = 3600000, size = url.searchParams.get('interval') === '1h' ? hour : 60000;
      const start = Number(url.searchParams.get('startTime') ?? Math.floor(now/size)*size-60*size), end = Number(url.searchParams.get('endTime') ?? now), limit = Number(url.searchParams.get('limit') ?? 1000);
      const bars = [];
      for (let at=start; at<=end && bars.length<limit; at+=size) bars.push([at,'110','112','100','110','10',at+size-1,'1100',10,'5','550','0']);
      return route.fulfill({ json: bars });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: /Mercados abiertos/ }).click();
  await openMonitors(page);
  const panel = page.getByRole('region', { name: 'Rompe mínimos bStocks', exact: true });
  await expect(panel).toBeVisible();
  await expect(panel.getByText(/Mínimos cargados 1\/1/)).toBeVisible();
  await page.clock.fastForward(11000);
  await expect(panel.getByText('7d · 14d · 30d · 60d · Cerca del mínimo', { exact: true })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'MSTRBUSDT' })).toHaveCount(1);
  price = '99';
  await page.clock.fastForward(11000);
  await expect(panel.getByText('7d · 14d · 30d · 60d · Rompió el mínimo', { exact: true })).toBeVisible();
  await expect(panel.getByRole('link', { name: 'MSTRBUSDT' })).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').some((entry: any) => entry.source === 'low-break' && entry.symbol === 'MSTRBUSDT'))).toBe(true);
  await panel.getByRole('spinbutton', { name: 'Período 1 (días) rompe mínimos bStocks', exact: true }).fill('9');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('bstocks_low_break_v1')!).days[0])).toBe(9);
  await panel.getByRole('checkbox', { name: 'Activar rompe mínimos bStocks' }).uncheck();
  await expect(panel.getByText('Vigilancia desactivada.', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
