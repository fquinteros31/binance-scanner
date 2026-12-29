import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

test('E10: objetivos táctiles de 44 px en cabecera, barra y diálogo', async ({ page }) => {
  test.setTimeout(90_000);
  const network = await fixture(page);
  await page.goto('/');
  const size = async (locator: ReturnType<typeof page.locator>) => locator.evaluate(element => { const rect = element.getBoundingClientRect(); return { width: rect.width, height: rect.height }; });
  const settings = page.getByRole('button', { name: 'Ajustes de alertas' });
  expect((await size(settings)).height).toBeGreaterThanOrEqual(44);
  expect((await size(settings)).width).toBeGreaterThanOrEqual(44);
  await settings.tap();
  const dialog = page.getByRole('dialog', { name: /Configuración de Alarmas/ });
  const close = dialog.getByRole('button', { name: 'Cerrar', exact: true });
  expect((await size(close)).height).toBeGreaterThanOrEqual(44);
  expect((await size(close)).width).toBeGreaterThanOrEqual(44);
  const save = dialog.getByRole('button', { name: 'Guardar y Continuar', exact: true });
  expect((await size(save)).height).toBeGreaterThanOrEqual(44);
  await close.tap();
  await expect(dialog).toHaveCount(0);
  expect(network.errors).toEqual([]);
});
