import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule, openScannerPanel } from './fixtures/navigation';

const CLOCK = { time: '2026-12-11T20:10:10Z', fixed: true } as const;

test('G01: detalle explica por qué aparece y la búsqueda sin coincidencias explica por qué no', async ({ page }) => {
  test.setTimeout(90_000);
  const network = await fixture(page, { clock: CLOCK });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await main.getByRole('button', { name: 'AAA', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const why = dialog.getByTestId('why-appears');
  await expect(why).toBeVisible();
  await expect(why).toContainText('Por qué aparece');
  expect(await why.textContent()).toMatch(/Volumen 24 h .* USDT ≥ mínimo 500\.000 USDT\./);
  await expect(why).toContainText('Caída de -8.00% en 24 h (umbral -5%).');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);

  const search = page.getByTestId('scanner-toolbar').getByRole('searchbox', { name: 'Buscar moneda' });
  await search.fill('BBB');
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toHaveCount(0);
  const whyNot = main.getByTestId('why-not-appears');
  await expect(whyNot).toBeVisible();
  await expect(whyNot).toContainText('Por qué no aparece BBBUSDT');
  await expect(whyNot).toContainText('Caída de +12.00% en 24 h no alcanza el umbral -5%.');

  await search.fill('ZZZ');
  await expect(whyNot).toContainText('Por qué no aparece «ZZZ»');
  await expect(whyNot).toContainText('No se encontró ningún par que coincida con «ZZZ» en el universo analizado.');

  await search.fill('');
  await openModule(page, 'Mínimos');
  await openScannerPanel(page, 'Filtros');
  await openScannerPanel(page, 'Columnas');
  await expect(page.getByRole('group', { name: 'Filtrar mínimos de', exact: true }).getByRole('button', { name: '1 mes', exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Columnas de mínimos', exact: true }).getByRole('button', { name: '2 meses', exact: true })).toBeVisible();
  expect(network.errors).toEqual([]);
});

test('G01: una estrella fuera del filtro aparece por la estrella y conserva el motivo de exclusión', async ({ page }) => {
  test.setTimeout(90_000);
  const network = await fixture(page, { clock: CLOCK });
  await page.addInitScript(() => localStorage.setItem('binance_scanner_pins', JSON.stringify(['CCCUSDT'])));
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  const ccc = main.getByRole('button', { name: 'CCC', exact: true });
  await expect(ccc).toBeVisible({ timeout: 20_000 });
  await ccc.click();
  const why = page.getByRole('dialog').getByTestId('why-appears');
  await expect(why).toBeVisible();
  await expect(why).toContainText('Aparece por la estrella.');
  await expect(why).toContainText('No cumple:');
  await expect(why).toContainText('Caída de +1.00% en 24 h no alcanza el umbral -5%.');
  expect(network.errors).toEqual([]);
});
