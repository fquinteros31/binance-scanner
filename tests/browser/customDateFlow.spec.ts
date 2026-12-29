import { test, expect } from '@playwright/test';

test.use({ timezoneId: 'America/New_York' });

test('G05 Custom-date shows applied/draft state, Chile query summary, seconds chunk progress and ignores cancelled results', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  const klines: URL[] = [];
  let slow = false;
  page.on('pageerror', error => errors.push(error.message));
  await page.clock.install({ time: new Date('2026-10-21T19:59:59Z') });
  await page.clock.pauseAt(new Date('2026-10-21T20:00:00Z'));
  await page.routeWebSocket(/binance\.vision/, socket => socket.close());
  await page.route('https://www.binance.com/bapi/**', route => route.fulfill({ json: { code: '000000', data: ['MSTR', 'AAPL'].map(ticker => ({ type: 3, cs: ticker + 'BUSDT', ticker, chainId: '56' })) } }));
  await page.route('https://data-api.binance.vision/api/v3/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('klines')) {
      klines.push(url);
      if (slow) await new Promise(resolve => setTimeout(resolve, 500));
      const interval = url.searchParams.get('interval');
      if (interval !== '1m' && interval !== '1s') return route.fulfill({ json: [] });
      const start = Number(url.searchParams.get('startTime')), end = Number(url.searchParams.get('endTime')), step = interval === '1s' ? 1000 : 60_000;
      if (!Number.isFinite(start) || !Number.isFinite(end)) return route.fulfill({ json: [] });
      const bars = [];
      for (let at = start; at <= end && bars.length < 1000; at += step) bars.push([at, '100', '101', '99', '100', '10', at + step - 1, '1000', 10, '5', '500', '0']);
      return route.fulfill({ json: bars });
    }
    if (url.pathname.endsWith('exchangeInfo')) return route.fulfill({ json: { symbols: ['MSTR', 'AAPL'].map(ticker => ({ symbol: ticker + 'BUSDT', baseAsset: ticker + 'B', quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true })) } });
    if (url.pathname.endsWith('ticker/24hr')) return route.fulfill({ json: ['MSTR', 'AAPL'].map(ticker => ({ symbol: ticker + 'BUSDT', lastPrice: '101', priceChangePercent: '1', closeTime: Date.parse('2026-10-21T20:00:00Z') })) });
    return route.fulfill({ json: [] });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: /Custom-date/ }).click();
  const draftStatus = page.getByTestId('custom-draft-status');
  const queryInfo = page.getByTestId('custom-query-info');
  await expect(draftStatus).toHaveText('Cambios aplicados');
  await expect(queryInfo).toContainText('21/10/2026');
  await expect(queryInfo).toContainText('precisión 1 min');
  await expect(queryInfo).toContainText('10:30–13:30');

  // Cambiar el borrador no altera la consulta aplicada hasta pulsar Aplicar.
  await page.getByRole('button', { name: 'Rango de fechas', exact: true }).click();
  await page.getByLabel('Fecha inicial', { exact: true }).fill('2026-10-19');
  await page.getByLabel('Fecha final', { exact: true }).fill('2026-10-20');
  await expect(draftStatus).toHaveText('Cambios sin aplicar');
  await expect(queryInfo).toContainText('21/10/2026');
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Consultas 4/4' })).toBeVisible();
  await expect(draftStatus).toHaveText('Cambios aplicados');
  await expect(queryInfo).toContainText('19/10/2026, 20/10/2026');
  await expect(queryInfo).toContainText('2 ventanas');
  await expect(queryInfo).toContainText('≈362 velas por activo');

  // Segundos: descarga por tramos con progreso y resumen de tamaño aproximado.
  await page.getByRole('button', { name: 'Fecha específica', exact: true }).click();
  await page.getByLabel('Fecha específica', { exact: true }).fill('2026-10-20');
  await page.getByLabel('Activar segundos', { exact: true }).check();
  await page.getByLabel('Duración en segundos custom-date', { exact: true }).fill('5');
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await expect(page.getByTestId('custom-seconds-progress')).toContainText('Segmentos 1s 2/2');
  await expect(queryInfo).toContainText('precisión 1 s');
  await expect(queryInfo).toContainText('10:30:00 + 5 s');
  await expect(queryInfo).toContainText('≈5 velas por activo');
  expect(klines.some(url => url.searchParams.get('interval') === '1s' && url.searchParams.get('startTime') === String(Date.parse('2026-10-20T13:30:00Z')))).toBeTruthy();

  // Una consulta lenta cancelada no debe actualizar la tabla de la consulta nueva.
  await page.getByLabel('Activar segundos', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Rango de fechas', exact: true }).click();
  await page.getByLabel('Fecha inicial', { exact: true }).fill('2026-10-19');
  await page.getByLabel('Fecha final', { exact: true }).fill('2026-10-20');
  slow = true;
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await page.getByRole('button', { name: 'Fecha específica', exact: true }).click();
  await page.getByLabel('Fecha específica', { exact: true }).fill('2026-10-15');
  slow = false;
  await page.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Consultas 2/2' })).toBeVisible();
  const table = page.getByRole('table', { name: 'Tabla Custom-date', exact: true });
  await expect(table.getByRole('columnheader', { name: /15\/10\/2026/ })).toBeVisible();
  await expect(table.getByRole('columnheader', { name: /19\/10\/2026/ })).toHaveCount(0);
  await expect(queryInfo).toContainText('15/10/2026');
  expect(errors).toEqual([]);
});
