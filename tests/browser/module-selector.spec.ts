import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';

test('E03: tira de módulos, teclado WAI, móvil desplegable y paneles ARIA', async ({ page }) => {
  test.setTimeout(90_000);
  const network = await fixture(page, { live: true });
  await page.goto('/');
  const selector = page.getByTestId('module-selector');
  const tablist = selector.getByRole('tablist', { name: 'Módulos del escáner' });
  await expect(tablist).toBeVisible();
  const stripHeight = await tablist.evaluate(element => element.getBoundingClientRect().height);
  expect(stripHeight).toBeLessThanOrEqual(64);
  await expect(selector.getByRole('tab')).toHaveCount(10);
  await expect(selector.getByRole('group', { name: 'Alarmas de módulos del escáner' }).getByRole('button')).toHaveCount(5);
  await expect(tablist.getByRole('button')).toHaveCount(0);

  const dips = selector.getByRole('tab', { name: /^Caídas/ });
  await dips.click();
  await expect(dips).toHaveAttribute('aria-selected', 'true');
  await expect(dips).toHaveAttribute('aria-controls', 'module-panel-dips');
  const panel = page.locator('#module-panel-dips');
  await expect(panel).toHaveAttribute('role', 'tabpanel');
  await expect(panel).toHaveAttribute('aria-labelledby', 'module-tab-dips');
  await expect(panel).toBeVisible();
  await expect(page.locator('[role="tab"][aria-selected="true"]')).toHaveCount(1);

  // Flechas mueven foco sin activar; Enter activa el destino enfocado.
  await expect(page.getByText(/Analizados: 3\/3/)).toBeVisible({ timeout: 20000 });
  await dips.focus();
  const requestsBefore = network.calls.length;
  await page.keyboard.press('ArrowRight');
  await expect(dips).toHaveAttribute('aria-selected', 'true');
  const pumps = selector.getByRole('tab', { name: /^Subidas/ });
  await expect(pumps).toBeFocused();
  expect(network.calls.length).toBe(requestsBefore);
  await page.keyboard.press('Enter');
  await expect(pumps).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#module-panel-pumps')).toBeVisible();
  await page.keyboard.press('End');
  await expect(selector.getByRole('tab', { name: /^Mercados abiertos/ })).toBeFocused();
  await expect(pumps).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(dips).toBeFocused();
  await page.keyboard.press(' ');

  // Enlace de salto visible al foco y dirige el foco a resultados.
  await page.locator('.skip-link').focus();
  await expect(page.locator('.skip-link')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('#resultados')).toBeFocused();

  // Móvil: control cerrado compacto, solo una representación navegable, panel completo al abrir.
  await page.setViewportSize({ width: 390, height: 844 });
  const controlHeight = await selector.locator('> div').first().evaluate(element => element.getBoundingClientRect().height);
  expect(controlHeight).toBeLessThanOrEqual(64);
  await expect(selector.getByRole('tab', { name: /^Caídas/ })).toBeVisible();
  await expect(selector.getByRole('tab', { name: /^Subidas/ })).toHaveCount(0);
  const toggle = selector.getByRole('button', { name: /^Todos los módulos/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(selector.getByRole('tab')).toHaveCount(10);
  await expect(selector.getByRole('tablist', { name: 'Módulos del escáner' })).toHaveCount(1);
  await selector.getByRole('tab', { name: /^Oportunidades/ }).click();
  await expect(page.locator('#module-panel-opportunities')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(selector.getByRole('tab', { name: /^Caídas/ })).toHaveCount(0);
  await expect(page.locator('[role="tab"][aria-selected="true"]')).toHaveCount(1);
  expect(network.errors).toEqual([]);
});
