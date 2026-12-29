import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule, openScannerPanel } from './fixtures/navigation';

test('F05 Mínimos 1h evita 1h hasta elegir 2d y Caídas con 2d no pide 1d', async ({ page }) => {
  test.setTimeout(120_000);
  const network = await fixture(page, { live: true, clock: { time: '2026-12-11T20:10:10Z', fixed: true } });
  await page.goto('/');
  await openModule(page, 'Mínimos');
  await expect(page.getByRole('region', { name: 'Tabla principal' }).getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => network.klines.some(entry => entry.interval === '1d')).toBe(true);
  expect(network.klines.some(entry => entry.interval === '1h')).toBe(false);

  await openScannerPanel(page, 'Columnas');
  await page.locator('#scanner-panel-columns').getByLabel('Período del rango de mínimos').selectOption('2d');
  await expect.poll(() => network.klines.some(entry => entry.interval === '1h')).toBe(true);

  const dailyBefore = network.klines.filter(entry => entry.interval === '1d').length;
  await openModule(page, 'Caídas');
  await expect(page.getByRole('region', { name: 'Tabla principal' }).getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1200);
  expect(network.klines.filter(entry => entry.interval === '1d').length).toBe(dailyBefore);
  expect(network.errors).toEqual([]);
});
