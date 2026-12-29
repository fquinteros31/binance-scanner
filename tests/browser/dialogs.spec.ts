import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule } from './fixtures/navigation';

test('E09: simulador, ajustes e historial comparten Dialog con foco, Escape y bloqueo de scroll', async ({ page }) => {
  test.setTimeout(120_000);
  const network = await fixture(page);
  await page.goto('/');
  const overflow = () => page.evaluate(() => document.body.style.overflow);
  expect(await overflow()).toBe('');

  // Simulador: ratón, foco inicial en primer campo, trampa Tab, Escape y retorno de foco.
  const simulatorButton = page.getByRole('button', { name: 'Simulador', exact: true });
  await simulatorButton.click();
  const simulator = page.getByRole('dialog', { name: 'Simulador Spot' });
  await expect(simulator).toBeVisible();
  await expect(page.getByLabel('Capital USDT')).toBeFocused();
  expect(await overflow()).toBe('hidden');
  await page.keyboard.press('Shift+Tab');
  await expect(simulator.getByRole('button', { name: 'Cerrar', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByLabel('Coste por operación %')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(simulator.getByRole('button', { name: 'Cerrar', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(simulator).toHaveCount(0);
  await expect(simulatorButton).toBeFocused();
  expect(await overflow()).toBe('');
  // Cierre con ratón en el botón Cerrar y en el fondo.
  await simulatorButton.click();
  await expect(simulator).toBeVisible();
  await simulator.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(simulator).toHaveCount(0);
  await simulatorButton.click();
  await expect(simulator).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(simulator).toHaveCount(0);

  // Ajustes: descripción enlazada, foco en título, Escape y guardar con ratón.
  const settingsButton = page.getByRole('button', { name: 'Ajustes de alertas', exact: true });
  await settingsButton.click();
  const settings = page.getByRole('dialog', { name: /Configuración de Alarmas/ });
  await expect(settings).toBeVisible();
  const titleId = await settings.getAttribute('aria-labelledby');
  const descriptionId = await settings.getAttribute('aria-describedby');
  expect(titleId).toBeTruthy();
  expect(descriptionId).toBeTruthy();
  await expect(page.locator(`#${titleId}`)).toBeFocused();
  await expect(page.locator(`#${descriptionId}`)).toContainText('Personaliza cómo y cuándo');
  expect(await overflow()).toBe('hidden');
  await page.keyboard.press('Escape');
  await expect(settings).toHaveCount(0);
  await expect(settingsButton).toBeFocused();
  expect(await overflow()).toBe('');
  await settingsButton.click();
  await settings.getByRole('button', { name: /Guardar y Continuar/ }).click();
  await expect(settings).toHaveCount(0);
  await expect(settingsButton).toBeFocused();

  // Historial: panel lateral, descripción, cierre con botón y retorno de foco.
  const historyButton = page.getByRole('button', { name: 'Historial de alertas', exact: true });
  await historyButton.click();
  const history = page.getByRole('dialog', { name: 'Historial de Alarmas' });
  await expect(history).toBeVisible();
  await expect(history).toHaveAttribute('aria-describedby', /./);
  await expect(history).toContainText('No hay alertas registradas todavía');
  const historyBox = await history.evaluate(element => { const rect = element.getBoundingClientRect(); return { height: rect.height, viewport: window.innerHeight, viewportWidth: window.innerWidth, right: rect.right, width: rect.width }; });
  expect(historyBox.height).toBeLessThanOrEqual(historyBox.viewport * 0.92 + 1);
  expect(Math.abs(historyBox.right - historyBox.viewportWidth)).toBeLessThanOrEqual(1);
  await history.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(history).toHaveCount(0);
  await expect(historyButton).toBeFocused();
  expect(network.errors).toEqual([]);
});

test('E09: detalle de moneda y detalle bStocks usan Dialog, restauran foco y caen a resultados si el disparador desaparece', async ({ page }) => {
  test.setTimeout(120_000);
  const network = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  const coinButton = main.getByRole('button', { name: 'AAA', exact: true });
  await expect(coinButton).toBeVisible({ timeout: 20_000 });
  await coinButton.click();
  const coinDialog = page.getByRole('dialog');
  await expect(coinDialog).toBeVisible();
  await expect(coinDialog).toContainText('BINANCE SPOT');
  await expect(coinDialog).toContainText('Última lectura');
  await expect(coinDialog).toContainText('Estado');
  await expect(coinDialog).toContainText('Precio');
  const coinTitleId = await coinDialog.getAttribute('aria-labelledby');
  await expect(page.locator(`#${coinTitleId}`)).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  await page.keyboard.press('Escape');
  await expect(coinDialog).toHaveCount(0);
  await expect(coinButton).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('');

  // Si la fila/trigger desaparece mientras el diálogo está abierto, el foco cae a resultados.
  await coinButton.click();
  await expect(coinDialog).toBeVisible();
  await page.evaluate(() => [...document.querySelectorAll('section[aria-label="Tabla principal"] tbody button')].find(button => button.textContent?.trim() === 'AAA')?.remove());
  await page.keyboard.press('Escape');
  await expect(coinDialog).toHaveCount(0);
  await expect(page.locator('#resultados')).toBeFocused();

  // Detalle bStocks: ya no inserta una fila extra en la tabla; abre Dialog y restaura foco.
  await openModule(page, 'bStocks');
  const bstocks = page.getByRole('table', { name: 'Tabla de bStocks' });
  await expect(bstocks).toBeVisible();
  const stateButton = bstocks.locator('tbody button').filter({ hasText: /\/100 · / }).first();
  await expect(stateButton).toBeVisible({ timeout: 20_000 });
  const counts = await bstocks.evaluate(element => { const html = element as HTMLTableElement; const headers = html.tHead?.rows[0]?.cells.length ?? 0; return [...html.tBodies].flatMap(body => [...body.rows].map(row => row.cells.length)).every(cells => cells === headers); });
  expect(counts).toBe(true);
  await stateButton.click();
  const stockDialog = page.getByRole('dialog', { name: /recuperación desde mínimos recientes/ });
  await expect(stockDialog).toBeVisible();
  await expect(stockDialog.locator('svg')).toHaveCount(1);
  await expect(stockDialog).toContainText('Últimos 64 cierres de 5 min');
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  await page.keyboard.press('Escape');
  await expect(stockDialog).toHaveCount(0);
  await expect(stateButton).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
  expect(network.errors).toEqual([]);
});

test('E09: cerrar el detalle aborta la descarga de velas sin interrumpir la vigilancia', async ({ page }) => {
  test.setTimeout(120_000);
  const network = await fixture(page, { live: true });
  const requests: string[] = [];
  const failed: string[] = [];
  page.on('request', request => { if (request.url().includes('/klines') && request.url().includes('limit=80')) requests.push(request.url()); });
  page.on('requestfailed', request => { if (request.url().includes('/klines') && request.url().includes('limit=80')) failed.push(request.failure()?.errorText ?? 'failed'); });
  await page.route('**/klines?*', async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('symbol') === 'AAAUSDT' && url.searchParams.get('interval') === '30m' && url.searchParams.get('limit') === '80') {
      await new Promise(resolve => setTimeout(resolve, 4000));
      await route.fulfill({ json: [] }).catch(() => {});
      return;
    }
    await route.fallback();
  });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await main.getByRole('button', { name: 'AAA', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: /Gráfico Velas/ }).click();
  await dialog.getByRole('button', { name: '30m', exact: true }).click();
  await expect.poll(() => requests.some(url => url.includes('symbol=AAAUSDT') && url.includes('interval=30m'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => failed.length).toBeGreaterThan(0);
  await network.update('99', '-8');
  await expect(main.locator('tbody td[data-col="price"]').first()).toContainText('99');
  expect(network.errors).toEqual([]);
});
