import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule, openScannerPanel } from './fixtures/navigation';

test('E10: carga inicial, actualización con filas previas y estado vacío con acción', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const network = await fixture(page, { live: true, delay: { endpoint: '/ticker/24hr', ms: 3000, times: 1 } });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const initial = page.locator('[role="status"]').filter({ hasText: 'Verificando pares Spot.' });
  await expect(initial).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#resultados')).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#resultados')).not.toHaveAttribute('aria-busy', 'true');

  // Un filtro de vista sin coincidencias muestra el estado vacío con acción para limpiarlo.
  await openScannerPanel(page, 'Filtros');
  await page.getByRole('group', { name: 'Vista', exact: true }).getByRole('button', { name: /^Solo confirmadas/ }).click();
  await page.getByRole('button', { name: /^Filtros/ }).click();
  const empty = page.locator('[role="status"]').filter({ hasText: 'Sin coincidencias verificadas' });
  await expect(empty).toBeVisible();
  await expect(empty).toContainText('Ningún par cumple estos filtros');
  await empty.getByRole('button', { name: 'Quitar filtros de vista', exact: true }).click();
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  expect(network.errors).toEqual([]);
});

test('E10: error de actualización conserva filas previas y muestra última lectura válida', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const network = await fixture(page, { live: true, failEndpoints: { '/ticker/24hr': 503 } });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const stale = page.locator('[role="status"]').filter({ hasText: 'Última lectura válida' });
  await expect(stale).toBeVisible({ timeout: 20_000 });
  await expect(stale).toContainText('Los datos vencidos no generan alertas.');
  await expect(stale.getByRole('button', { name: 'Reintentar', exact: true })).toBeVisible();
  expect(network.errors).toEqual([]);
});

test('E10: carga parcial con error y pausa limitada sin repetir anuncios', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const network = await fixture(page, { fail: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const partial = page.locator('[role="status"]').filter({ hasText: /analizados · \d+ con error/ });
  await expect(partial).toBeVisible({ timeout: 20_000 });
  await expect(partial).toContainText('3 de 3 analizados · 3 con error');
  await expect(page.getByText(/Analizados: 3\/3 · Fallidos: 3/)).toBeVisible();
  expect(network.errors).toEqual([]);
});

test('E10: pausa limitada usa cuenta atrás sin repetir anuncios', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:09.500Z') });
  const network = await fixture(page, { rateLimit: { responses: [{ status: 429, retryAfter: 90 }, { status: 418 }] } });
  await page.goto('/');
  const loadedAt = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(loadedAt + 5_000);
  await openModule(page, 'Caídas');
  const limited = page.locator('[role="status"][aria-live="off"]').filter({ hasText: 'Binance solicita una pausa' });
  await expect(limited).toBeVisible();
  await expect(limited).toContainText('reintento en');
  await expect(page.getByRole('button', { name: 'Reintentar', exact: true })).toBeDisabled();
  await page.clock.runFor(30_000);
  await expect(limited).toContainText('reintento en');
  expect(network.errors).toEqual([]);
});

test('E10: almacenamiento local ausente muestra estado con acción de comprobación', async ({ page }) => {
  test.setTimeout(90_000);
  await fixture(page);
  await page.route('**/api/historical-reports**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<html></html>' }));
  await page.goto('/');
  await openModule(page, 'Reportería histórica');
  const storage = page.locator('[role="alert"]').filter({ hasText: 'El servidor local de reportes no está disponible' });
  await expect(storage).toBeVisible({ timeout: 20_000 });
  await expect(storage).toContainText('requiere iniciar esta aplicación');
  await storage.getByRole('button', { name: 'Ver instrucciones y comprobar de nuevo', exact: true }).click();
  await expect(storage).toBeVisible();
});

test('E10: entradas numéricas permiten borrar, aceptan coma o punto y validan borradores ambiguos', async ({ page }) => {
  test.setTimeout(90_000);
  await fixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Simulador', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Simulador Spot' });
  await expect(dialog).toBeVisible();
  const cost = dialog.getByLabel('Coste por operación %', { exact: true });
  const helpId = await cost.getAttribute('aria-describedby');
  expect(helpId).toBeTruthy();
  const before = await dialog.locator('p').filter({ hasText: 'Beneficio/riesgo' }).textContent();
  await cost.fill('');
  await expect(cost).toHaveValue('');
  await cost.blur();
  await expect(dialog.getByText('Ingresa un valor.')).toBeVisible();
  await expect(cost).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.locator('p').filter({ hasText: 'Beneficio/riesgo' })).toHaveText(before ?? '');
  await cost.fill('1,5.2');
  await expect(dialog.getByText(/Usa un solo separador decimal/)).toBeVisible();
  await expect(cost).toHaveAttribute('aria-invalid', 'true');
  await cost.fill('2%');
  await expect(cost).toHaveValue('2%');
  await expect(cost).not.toHaveAttribute('aria-invalid', 'true');
  expect(before).toBeDefined();
  await cost.fill('150');
  await expect(dialog.getByText(/El valor máximo es 100/)).toBeVisible();
  await cost.fill('0,5');
  await expect(cost).not.toHaveAttribute('aria-invalid', 'true');
  await dialog.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // Campo de porcentaje del escáner: vaciar no convierte a cero y un valor válido actualiza el chip.
  await openModule(page, 'Oportunidades');
  const toolbar = page.getByTestId('scanner-toolbar');
  const force = toolbar.getByLabel('Fuerza mínima principal', { exact: true });
  await force.fill('');
  await expect(force).toHaveValue('');
  await expect(toolbar.getByRole('button', { name: /Quitar Fuerza/ })).toHaveCount(0);
  await force.fill('55');
  await expect(toolbar.getByRole('button', { name: 'Quitar Fuerza ≥ 55 /100' })).toBeVisible();
});
