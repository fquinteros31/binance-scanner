import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';

test('B04: pausa 429 con Retry-After 90, luego 418 sin cabecera, contador visible y reanudación única', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:09.500Z') });
  const network = await fixture(page, {
    rateLimit: { responses: [{ status: 429, retryAfter: 90 }, { status: 418 }] },
  });
  await page.goto('/');
  const loadedAt = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(loadedAt + 5_000);
  await page.getByRole('tab', { name: /^Caídas/ }).click();
  const headerStatus = page.locator('header p').first();
  const tickerCalls = () => network.calls.filter(url => url.pathname.endsWith('/ticker/24hr')).length;

  await expect(headerStatus).toContainText(/Binance solicita una pausa · reintento en (01:30|01:2[0-9])/);
  await expect(page.getByRole('button', { name: 'Reintentar', exact: true })).toBeDisabled();
  const refresh = page.locator('#btn-refresh-manual');
  await expect(refresh).toBeDisabled();
  await expect.poll(tickerCalls).toBe(1);
  const callsAtPause = network.calls.length;

  // Treinta segundos después el contador baja y no se ha hecho ninguna llamada física nueva.
  await page.clock.runFor(30_000);
  await expect(headerStatus).toContainText(/Binance solicita una pausa · reintento en (00:5[0-9]|01:00)/);
  expect(tickerCalls()).toBe(1);
  expect(network.calls.length).toBe(callsAtPause);
  await expect(refresh).toBeDisabled();

  // Al cumplirse los 90 s se permite una sola llamada de tickers: responde 418 sin cabecera y fija 60 s.
  await page.clock.runFor(60_500);
  await expect.poll(tickerCalls).toBe(2);
  await expect(headerStatus).toContainText(/Binance solicita una pausa · reintento en (01:00|00:5[0-9])/);
  await expect(page.getByRole('button', { name: 'Reintentar', exact: true })).toBeDisabled();
  const callsAtSecondPause = network.calls.length;

  await page.clock.runFor(30_000);
  expect(tickerCalls()).toBe(2);
  expect(network.calls.length).toBe(callsAtSecondPause);

  // Cumplidos los 60 s del mínimo, el siguiente ciclo reanuda una sola vez y los tickers vuelven a estar disponibles.
  for (let step = 0; step < 80 && tickerCalls() < 3; step++) await page.clock.runFor(500);
  expect(tickerCalls()).toBe(3);
  await expect(headerStatus).not.toContainText('Binance solicita una pausa');
  await expect(refresh).toBeEnabled();
  await expect(headerStatus).toContainText(/pares verificados/);

  await page.getByRole('button', { name: 'Rendimiento', exact: true }).click();
  const performance = page.getByRole('region', { name: 'Rendimiento de la aplicación' });
  await expect(performance).toContainText('independientes por pestaña y por worker');
  await expect(performance).toContainText('no comparte ni coordina su pausa con el worker de reportes');
  expect(network.errors).toEqual([]);
});
