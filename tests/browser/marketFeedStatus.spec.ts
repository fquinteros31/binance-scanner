import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';

test('B02: la cabecera distingue el respaldo REST del flujo en vivo con datos válidos', async ({ page }) => {
  test.setTimeout(90000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const { update, errors } = await fixture(page, { live: true });
  await page.goto('/');
  await page.getByRole('tab', { name: /^Caídas/ }).click();
  const headerStatus = page.locator('header p').first();
  // El socket puede estar abierto, pero sin un mensaje válido no se anuncia «En vivo».
  await expect(headerStatus).not.toContainText('En vivo');
  await expect(headerStatus).toContainText(/Conectando|Respaldo REST|Sin datos recientes/);
  await update('101', '1');
  await expect(headerStatus).toContainText('En vivo');
  expect(errors).toEqual([]);
});
