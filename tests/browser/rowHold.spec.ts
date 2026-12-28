import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';

test('D04: Fijar filas, teclado y toque mantienen posiciones y cubren pointercancel', async ({ page }) => {
  test.setTimeout(90000);
  await page.clock.install({ time: new Date('2026-09-29T13:30:00Z') });
  const { updateOther, errors } = await fixture(page, { live: true });
  await page.goto('/');
  await page.getByRole('tab', { name: /^Caídas/ }).click();
  const names = () => page.locator('section[aria-label="Tabla principal"] tbody tr').getByRole('button', { name: /^(AAA|BBB|CCC)$/ }).allTextContents();
  const status = page.getByTestId('layout-status');
  await expect.poll(names).toEqual(['AAA']);
  await updateOther('BBBUSDT', '120', '-8');
  await updateOther('CCCUSDT', '105', '-8');
  await expect.poll(names).toEqual(['AAA', 'BBB', 'CCC']);
  await page.getByRole('columnheader', { name: /^Precio USDT/ }).getByRole('button').click();
  await expect.poll(names).toEqual(['BBB', 'CCC', 'AAA']);
  const cccPrice = () => page.locator('section[aria-label="Tabla principal"] tbody tr').filter({ has: page.getByRole('button', { name: 'CCC', exact: true }) }).getByTestId('price');

  // Fijar filas manualmente.
  await page.getByRole('checkbox', { name: 'Fijar filas' }).check();
  await expect(status).toContainText('Filas quietas');
  await updateOther('CCCUSDT', '99', '-8');
  await page.clock.fastForward(11_000);
  await expect(cccPrice()).toContainText('99');
  await expect.poll(names).toEqual(['BBB', 'CCC', 'AAA']);
  await page.getByRole('checkbox', { name: 'Fijar filas' }).uncheck();
  await expect(status).not.toContainText('Filas quietas');
  const orderBeforeKeyboard = await names();

  // Foco por teclado dentro de las tablas (Tab real, no clic de ratón).
  await page.locator('h1').click();
  let focusedInside = false;
  for (let i = 0; i < 400 && !focusedInside; i++) {
    await page.keyboard.press('Tab');
    focusedInside = await page.evaluate(() => !!document.activeElement?.closest('section[aria-label="Tabla principal"]'));
  }
  expect(focusedInside).toBe(true);
  await expect(status).toContainText('Filas quietas');
  await updateOther('CCCUSDT', '99.2', '-8');
  await page.clock.fastForward(11_000);
  await expect(cccPrice()).toContainText('99.2');
  await expect.poll(names).toEqual(orderBeforeKeyboard);
  await page.locator('h1').click();
  await expect(status).not.toContainText('Filas quietas');

  // Toque: pointerdown mantiene, pointercancel limpia la interacción transitoria.
  const main = page.getByRole('region', { name: 'Tabla principal' });
  await main.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 7, isPrimary: true });
  await expect(status).toContainText('Filas quietas');
  await main.dispatchEvent('pointercancel', { pointerType: 'touch', pointerId: 7, isPrimary: true });
  await expect(status).not.toContainText('Filas quietas');
  expect(errors).toEqual([]);
});

test('D04: una moneda inusual que migra a la tabla principal con filas fijadas no se duplica', async ({ page }) => {
  test.setTimeout(90000);
  const { updateOther, errors } = await fixture(page, { live: true });
  await page.goto('/');
  await page.getByRole('tab', { name: /^Caídas/ }).click();
  const principal = page.getByRole('region', { name: 'Tabla principal', exact: true });
  const unusual = page.getByRole('region', { name: 'Inusuales fuera del filtro', exact: true });
  await expect(principal.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  await expect(page.getByText(/Analizados: 3\/3 · Fallidos: 0/)).toBeVisible({ timeout: 60000 });
  await updateOther('BBBUSDT', '130', '1');
  await expect(unusual.getByRole('button', { name: 'BBB', exact: true })).toBeVisible();
  // Con las filas fijadas, BBB migra de la tabla de inusuales a la principal al marcarla.
  await page.getByRole('checkbox', { name: 'Fijar filas' }).check();
  await unusual.getByRole('button', { name: 'Seguir BBB', exact: true }).click();
  await expect(principal.getByRole('button', { name: 'BBB', exact: true })).toBeVisible();
  await expect(unusual).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'BBB', exact: true })).toHaveCount(1);
  expect(errors).toEqual([]);
});
