import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule } from './fixtures/navigation';

const CLOCK = { time: '2026-12-11T20:10:10Z', fixed: true } as const;

test('H01 conserva JSON dañado al cargar, migra el umbral anterior y persiste cambios tras recargar', async ({ page }) => {
  test.setTimeout(90_000);
  const network = await fixture(page, { clock: CLOCK, live: true });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('h01-seeded')) return;
    sessionStorage.setItem('h01-seeded', '1');
    localStorage.setItem('binance_scanner_pins', JSON.stringify(['BBBUSDT']));
    localStorage.setItem('binance_scanner_sound', '{roto');
    localStorage.setItem('binance_scanner_rapid_drop_pct', '2.5');
    localStorage.removeItem('binance_scanner_rapid_drops_v2');
  });
  await page.goto('/');
  await openModule(page, 'Caídas');
  await expect(page.getByRole('button', { name: 'Seguir AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  const stored = await page.evaluate(() => ({
    sound: localStorage.getItem('binance_scanner_sound'),
    pins: JSON.parse(localStorage.getItem('binance_scanner_pins') || '[]'),
    legacy: localStorage.getItem('binance_scanner_rapid_drop_pct'),
    drops: JSON.parse(localStorage.getItem('binance_scanner_rapid_drops_v2') || 'null'),
  }));
  expect(stored.sound).toBe('{roto');
  expect(stored.pins).toEqual(['BBBUSDT']);
  expect(stored.legacy).toBe('2.5');
  expect(stored.drops?.crypto?.thresholdPct).toBe(2.5);
  expect(stored.drops?.crypto?.enabled).toBe(true);
  expect(stored.drops?.bstocks?.thresholdPct).toBe(1);

  await page.getByRole('button', { name: 'Seguir AAA', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Dejar de seguir AAA', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_pins') || '[]'))).toEqual(['BBBUSDT', 'AAAUSDT']);
  await page.reload();
  await openModule(page, 'Caídas');
  await expect(page.getByRole('button', { name: 'Dejar de seguir AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  expect(await page.evaluate(() => localStorage.getItem('binance_scanner_sound'))).toBe('{roto');
  expect(network.errors).toEqual([]);
});

test('H01 muestra un solo aviso cuando el almacenamiento está deshabilitado y conserva los cambios en memoria', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await fixture(page, { clock: CLOCK, live: true });
  await page.addInitScript(() => {
    const fail = () => { throw new DOMException('Almacenamiento bloqueado', 'SecurityError'); };
    Storage.prototype.getItem = fail;
    Storage.prototype.setItem = fail;
    Storage.prototype.removeItem = fail;
  });
  await page.goto('/');
  const notice = page.getByTestId('storage-session-notice');
  await expect(notice).toBeVisible();
  await expect(notice).toHaveText('Los cambios se conservarán solo en esta sesión.');
  await expect(page.getByText('Los cambios se conservarán solo en esta sesión.')).toHaveCount(1);
  await openModule(page, 'Caídas');
  await expect(page.getByRole('button', { name: 'Seguir AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Seguir AAA', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Dejar de seguir AAA', exact: true })).toBeVisible();
  await expect(page.getByTestId('storage-session-notice')).toHaveCount(1);
  expect(pageErrors).toEqual([]);
  await page.reload();
  await openModule(page, 'Caídas');
  await expect(page.getByRole('button', { name: 'Seguir AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('storage-session-notice')).toHaveCount(1);
});
