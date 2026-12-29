import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule } from './fixtures/navigation';

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

test('E09: paneles a 360 px se abren y cierran con toque y respetan 92dvh', async ({ page }) => {
  test.setTimeout(120_000);
  const network = await fixture(page, { live: true });
  await page.goto('/');
  const overflow = () => page.evaluate(() => document.body.style.overflow);
  const dialogBox = (dialog: ReturnType<typeof page.getByRole>) => dialog.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const header = element.querySelector('header')?.getBoundingClientRect();
    const footer = element.querySelector('footer')?.getBoundingClientRect();
    return { height: rect.height, viewport: window.innerHeight, top: rect.top, bottom: rect.bottom, headerTop: header?.top ?? 0, footerBottom: footer?.bottom ?? 0 };
  });

  // Simulador desde Herramientas con toque.
  await page.getByText('Herramientas', { exact: true }).tap();
  const simulatorButton = page.getByRole('button', { name: 'Simulador', exact: true });
  await expect(simulatorButton).toBeVisible();
  await simulatorButton.tap();
  const simulator = page.getByRole('dialog', { name: 'Simulador Spot' });
  await expect(simulator).toBeVisible();
  expect(await overflow()).toBe('hidden');
  const simBox = await dialogBox(simulator);
  expect(simBox.height).toBeLessThanOrEqual(simBox.viewport * 0.92 + 1);
  expect(simBox.top).toBeGreaterThanOrEqual(0);
  expect(simBox.bottom).toBeLessThanOrEqual(simBox.viewport + 1);
  await simulator.getByRole('button', { name: 'Cerrar', exact: true }).tap();
  await expect(simulator).toHaveCount(0);
  expect(await overflow()).toBe('');
  await page.getByText('Herramientas', { exact: true }).tap();

  // Ajustes: cabecera fija, cuerpo desplazable y cierre tocando fuera del panel.
  const settingsButton = page.getByRole('button', { name: 'Ajustes de alertas' });
  await settingsButton.tap();
  const settings = page.getByRole('dialog', { name: /Configuración de Alarmas/ });
  await expect(settings).toBeVisible();
  const settingsBox = await dialogBox(settings);
  expect(settingsBox.height).toBeLessThanOrEqual(settingsBox.viewport * 0.92 + 1);
  expect(settingsBox.headerTop).toBeGreaterThanOrEqual(settingsBox.top - 1);
  expect(await settings.evaluate(element => { const body = element.querySelector('header')?.nextElementSibling; return body ? getComputedStyle(body).overflowY : ''; })).toBe('auto');
  await page.touchscreen.tap(4, 4);
  await expect(settings).toHaveCount(0);
  expect(await overflow()).toBe('');

  // Historial lateral con toque y cierre con botón.
  const historyButton = page.getByRole('button', { name: 'Historial de alertas' });
  await historyButton.tap();
  const history = page.getByRole('dialog', { name: 'Historial de Alarmas' });
  await expect(history).toBeVisible();
  const historyBox = await dialogBox(history);
  expect(historyBox.height).toBeLessThanOrEqual(historyBox.viewport * 0.92 + 1);
  await history.getByRole('button', { name: 'Cerrar', exact: true }).tap();
  await expect(history).toHaveCount(0);

  // Detalle de moneda a 360 px.
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  const coin = main.getByRole('button', { name: 'AAA', exact: true });
  await expect(coin).toBeVisible({ timeout: 20_000 });
  await coin.tap();
  const detail = page.getByRole('dialog');
  await expect(detail).toBeVisible();
  const detailBox = await dialogBox(detail);
  expect(detailBox.height).toBeLessThanOrEqual(detailBox.viewport * 0.92 + 1);
  expect(detailBox.headerTop).toBeGreaterThanOrEqual(detailBox.top - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.keyboard.press('Escape');
  await expect(detail).toHaveCount(0);
  expect(await overflow()).toBe('');
  expect(network.errors).toEqual([]);
});
