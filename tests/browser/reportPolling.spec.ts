import { test, expect, type Page } from '@playwright/test';

const config = {
  types: ['bstocks'] as const, periodDays: 1 as const, start: '2026-10-16', end: '2026-10-16', weekends: 1 as const,
  openingEndTime: '10:35', allAssets: false, separateBySymbol: true, symbols: ['COINBUSDT'], includeBTC: false, includeETH: false,
};
const runningBatch = {
  format: 'binance-historical-batch-v1', id: 'lote-run', createdAt: Date.parse('2026-12-12T15:00:00Z'), updatedAt: Date.parse('2026-12-12T15:00:00Z'),
  state: 'running', config: { ...config, types: ['bstocks'] }, progress: { done: 0, total: 1, message: 'Generando COINBUSDT' },
  jobs: [{ id: '1', title: 'COINBUSDT · OHLC 15s', start: config.start, end: config.end, state: 'running', assets: [{ symbol: 'COINBUSDT', state: 'running' }] }],
};

async function prepare(page: Page) {
  await page.routeWebSocket(/binance\.vision/, socket => socket.close());
  await page.route('https://www.binance.com/bapi/**', route => route.fulfill({ json: { code: '000000', data: [] } }));
  await page.route('https://data-api.binance.vision/**', route => route.fulfill({ json: route.request().url().includes('exchangeInfo') ? { symbols: [] } : [] }));
}

test('C06: en reposo consulta cada 30 s (3 GET por minuto), mantiene 1,5 s en ejecución, pausa en pestaña oculta y actualiza al volver o pulsar', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-12T15:00:00Z') });
  await prepare(page);
  let gets = 0, state: 'idle' | 'running' = 'idle';
  await page.route('**/api/historical-reports**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/historical-reports' && route.request().method() === 'GET') {
      gets++;
      return route.fulfill({ json: { directory: 'reportes_historicos/actual', batch: state === 'running' ? runningBatch : null } });
    }
    return route.fulfill({ json: { directory: 'reportes_historicos/actual', batch: null } });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: /Reportería histórica/ }).click();
  const section = page.getByRole('region', { name: 'Reportería histórica' });
  await expect(section).toBeVisible();
  await expect.poll(() => gets).toBe(1);
  await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 5_000);

  await page.clock.runFor(30_000);
  await expect.poll(() => gets).toBe(2);
  await page.clock.runFor(30_000);
  await expect.poll(() => gets).toBe(3);

  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(120_000);
  expect(gets).toBe(3);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => gets).toBe(4);

  await section.getByRole('button', { name: 'Actualizar estado', exact: true }).click();
  await expect.poll(() => gets).toBe(5);

  state = 'running';
  await section.getByRole('button', { name: 'Actualizar estado', exact: true }).click();
  await expect.poll(() => gets).toBe(6);
  await expect(section.locator('article[data-report-state="running"]')).toContainText('COINBUSDT');
  let expected = gets;
  for (let poll = 0; poll < 4; poll++) {
    await page.clock.runFor(1_500);
    expected++;
    await expect.poll(() => gets).toBe(expected);
  }
});

test('C06: HTML estático muestra aviso con Volver a comprobar sin bucle y recuperar la lectura no borra el error del formulario', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-12T15:00:00Z') });
  await prepare(page);
  let gets = 0, mode: 'html' | 'fail' | 'ok' = 'html';
  await page.route('**/api/historical-reports**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/historical-reports' && route.request().method() === 'GET') {
      gets++;
      if (mode === 'html') return route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>estático</body></html>' });
      if (mode === 'fail') return route.fulfill({ status: 503, json: { error: 'Lectura fallida simulada', code: 'simulated_failure' } });
      return route.fulfill({ json: { directory: 'reportes_historicos/actual', batch: null } });
    }
    return route.fulfill({ json: { directory: 'reportes_historicos/actual', batch: null } });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: /Reportería histórica/ }).click();
  const section = page.getByRole('region', { name: 'Reportería histórica' });
  const staticAlert = section.locator('[role="alert"]').filter({ hasText: 'El servidor local de reportes no está disponible' });
  await expect(staticAlert).toBeVisible({ timeout: 20_000 });
  await expect(staticAlert).toContainText('Guardar en carpeta requiere el servidor local');
  await expect(staticAlert.getByRole('button', { name: 'Volver a comprobar', exact: true })).toBeVisible();
  await expect(section.getByRole('button', { name: 'Generar reporte', exact: true })).toBeDisabled();
  expect(gets).toBe(1);
  await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 5_000);

  await staticAlert.getByRole('button', { name: 'Volver a comprobar', exact: true }).click();
  await expect.poll(() => gets).toBe(2);
  await page.clock.runFor(5_000);
  expect(gets).toBe(2);
  await expect(staticAlert).toBeVisible();

  mode = 'ok';
  await staticAlert.getByRole('button', { name: 'Volver a comprobar', exact: true }).click();
  await expect.poll(() => gets).toBe(3);
  await expect(staticAlert).toHaveCount(0);
  await expect(section.getByRole('button', { name: 'Generar reporte', exact: true })).toBeEnabled();

  await section.getByLabel('Usar todos los activos correspondientes al reporte').uncheck();
  await section.getByLabel('Símbolos separados por coma o espacio').fill('');
  await section.getByRole('button', { name: 'Generar reporte', exact: true }).click();
  const formAlert = section.locator('[role="alert"]').filter({ hasText: 'Escribe al menos un símbolo' });
  await expect(formAlert).toBeVisible();

  mode = 'fail';
  await section.getByRole('button', { name: 'Actualizar estado', exact: true }).click();
  await expect.poll(() => gets).toBe(4);
  const readAlert = section.locator('[role="alert"]').filter({ hasText: 'Lectura fallida simulada' });
  await expect(readAlert).toBeVisible();
  await expect(formAlert).toBeVisible();

  mode = 'ok';
  await readAlert.getByRole('button', { name: 'Volver a comprobar', exact: true }).click();
  await expect.poll(() => gets).toBe(5);
  await expect(readAlert).toHaveCount(0);
  await expect(formAlert).toBeVisible();
});
