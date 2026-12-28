import { test, expect } from '@playwright/test';

test('C02: un error del servidor se muestra sin borrar el resto del formulario y los símbolos no se alteran', async ({ page }) => {
  test.setTimeout(90000);
  await page.routeWebSocket(/binance\.vision/, socket => socket.close());
  await page.route('https://www.binance.com/bapi/**', route => route.fulfill({ json: { code: '000000', data: [] } }));
  await page.route('https://data-api.binance.vision/**', route => route.fulfill({ json: route.request().url().includes('exchangeInfo') ? { symbols: [] } : [] }));
  let submitted: any = null;
  await page.route('**/api/historical-reports**', route => {
    if (route.request().method() === 'POST' && route.request().url().endsWith('/start')) {
      submitted = route.request().postDataJSON();
      return route.fulfill({ status: 400, json: { error: 'Fecha final no válida (AAAA-MM-DD)', code: 'invalid_config', issues: [{ field: 'end', message: 'Fecha final no válida (AAAA-MM-DD)' }] } });
    }
    return route.fulfill({ json: { directory: 'reportes_historicos/actual', batch: null } });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: /Reportería histórica/ }).click();
  const section = page.getByRole('region', { name: 'Reportería histórica' });
  await expect(section).toBeVisible();
  await section.getByRole('checkbox', { name: 'Usar todos los activos correspondientes al reporte' }).uncheck();
  const symbolInput = section.getByPlaceholder('INTWBUSDT, CRCLBUSDT, BTCUSDT');
  await symbolInput.fill('btcusdt, ethusdt, BTCUSDT');
  const seconds = section.getByRole('spinbutton', { name: 'Intervalo OHLC bStocks en segundos' });
  await seconds.fill('30');
  await section.getByRole('button', { name: 'Generar reporte' }).click();
  await expect(section.getByRole('alert')).toContainText('Fecha final no válida');
  // El borrador sigue intacto tras el rechazo y los símbolos viajan normalizados sin perder entradas.
  await expect(symbolInput).toHaveValue('btcusdt, ethusdt, BTCUSDT');
  await expect(seconds).toHaveValue('30');
  expect(submitted.config.symbols).toEqual(['BTCUSDT', 'ETHUSDT']);
  expect(submitted.config.bstocksIntervalSeconds).toBe(30);
});
