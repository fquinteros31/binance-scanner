import { test, expect } from '@playwright/test';
import { fixture, observeAudio, audioDeliveries } from './fixtures/scanner';
import { openModule, openMonitors } from './fixtures/navigation';

const CLOCK = { time: '2026-12-11T20:10:10Z', fixed: true } as const;

test('H02 sincroniza estrellas, silencio y navegación independiente entre dos pestañas; recargar conserva ambos cambios', async ({ context }) => {
  test.setTimeout(120_000);
  const pageA = await context.newPage(), pageB = await context.newPage();
  const a = await fixture(pageA, { clock: CLOCK, live: true });
  const b = await fixture(pageB, { clock: CLOCK, live: true });
  await pageA.goto('/'); await pageB.goto('/');
  await openModule(pageA, 'Caídas'); await openModule(pageB, 'Caídas');
  await expect(pageA.getByRole('button', { name: 'Seguir AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(pageB.getByRole('button', { name: 'Seguir AAA', exact: true })).toBeVisible({ timeout: 20_000 });

  await pageA.getByRole('button', { name: 'Seguir AAA', exact: true }).click();
  await expect(pageA.getByRole('button', { name: 'Dejar de seguir AAA', exact: true })).toBeVisible();
  await expect(pageB.getByRole('button', { name: 'Dejar de seguir AAA', exact: true })).toBeVisible();
  expect(await pageB.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_pins') || '[]'))).toEqual(['AAAUSDT']);

  await pageB.getByRole('button', { name: 'Silenciar todas las alertas', exact: true }).click();
  await expect(pageB.getByRole('button', { name: 'Reactivar alertas', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(pageA.getByRole('button', { name: 'Reactivar alertas', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(pageA.getByText(/Silencio global/)).toBeVisible();

  await openModule(pageA, 'Oportunidades');
  await expect(pageA.getByRole('tab', { name: /^Oportunidades/ })).toHaveAttribute('aria-selected', 'true');
  await expect(pageB.getByRole('tab', { name: /^Caídas/ })).toHaveAttribute('aria-selected', 'true');

  await pageA.reload(); await pageB.reload();
  await openModule(pageA, 'Caídas'); await openModule(pageB, 'Caídas');
  await expect(pageA.getByRole('button', { name: 'Dejar de seguir AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(pageB.getByRole('button', { name: 'Dejar de seguir AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(pageA.getByRole('button', { name: 'Reactivar alertas', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(pageB.getByRole('button', { name: 'Reactivar alertas', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(a.sockets.urls.length).toBeGreaterThan(0); expect(b.sockets.urls.length).toBeGreaterThan(0);
  expect(a.errors).toEqual([]); expect(b.errors).toEqual([]);
  await pageA.close();
  await expect(pageB.getByRole('button', { name: 'Reactivar alertas', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await pageB.close();
});

test('H02 un mismo episodio suena una sola vez entre dos pestañas y el historial queda visible en ambas', async ({ context }) => {
  test.setTimeout(120_000);
  const pageA = await context.newPage(), pageB = await context.newPage();
  await observeAudio(pageA); await observeAudio(pageB);
  const start = new Date('2026-09-29T13:30:00Z');
  await pageA.clock.install({ time: start }); await pageB.clock.install({ time: start });
  const a = await fixture(pageA, { live: true }), b = await fixture(pageB, { live: true });
  await pageA.goto('/'); await pageB.goto('/');
  await openModule(pageA, 'Caídas'); await openModule(pageB, 'Caídas');
  await openMonitors(pageA); await openMonitors(pageB);
  const alertsA = pageA.getByRole('region', { name: 'Caídas rápidas Cripto' });
  const alertsB = pageB.getByRole('region', { name: 'Caídas rápidas Cripto' });
  await expect(alertsA).toBeVisible(); await expect(alertsB).toBeVisible();
  await alertsA.getByRole('spinbutton', { name: 'Alertar desde caídas rápidas Cripto' }).fill('1');
  await alertsB.getByRole('spinbutton', { name: 'Alertar desde caídas rápidas Cripto' }).fill('1');
  await pageA.clock.fastForward(1_000); await pageB.clock.fastForward(1_000);
  const eventTime = start.getTime() + 1_000;
  await a.update('98.8', '-9', eventTime);
  await expect(alertsA.getByText(/cayó 1\.20%/)).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => audioDeliveries(pageA)).toBe(1);
  const historyId = await pageA.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').find((item: any) => item.source === 'rapid-drop')?.id);
  expect(historyId).toBeTruthy();

  await b.update('98.8', '-9', eventTime);
  await expect(alertsB.getByText(/cayó 1\.20%/)).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => pageB.evaluate(id => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').some((item: any) => item.id === id), historyId)).toBe(true);
  expect(await audioDeliveries(pageA)).toBe(1);
  expect(await audioDeliveries(pageB)).toBe(0);
  const histories = await pageA.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').filter((item: any) => item.source === 'rapid-drop'));
  expect(histories).toHaveLength(1);
  await pageA.evaluate(() => {
    const element = document.querySelector('button[aria-label="Historial de alertas"]') as HTMLButtonElement | null;
    element?.click();
  });
  await pageB.evaluate(() => {
    const element = document.querySelector('button[aria-label="Historial de alertas"]') as HTMLButtonElement | null;
    element?.click();
  });
  await expect(pageA.getByTestId('alert-reason').filter({ hasText: 'Caída rápida 1.20%' })).toBeVisible();
  await expect(pageB.getByTestId('alert-reason').filter({ hasText: 'Caída rápida 1.20%' })).toBeVisible();
  expect(a.errors).toEqual([]); expect(b.errors).toEqual([]);
  await pageA.close(); await pageB.close();
});

test('H02 muestra la política de varias pestañas y avisa cuando no hay coordinación local', async ({ page }) => {
  test.setTimeout(90_000);
  await fixture(page, { clock: CLOCK, live: true });
  await page.addInitScript(() => {
    const fail = () => { throw new DOMException('Almacenamiento bloqueado', 'SecurityError'); };
    Storage.prototype.getItem = fail; Storage.prototype.setItem = fail; Storage.prototype.removeItem = fail;
  });
  await page.goto('/');
  const notice = page.getByTestId('multi-tab-policy-notice');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('dos pestañas pueden avisar');
  await page.getByRole('button', { name: 'Ajustes de alertas', exact: true }).click();
  const policy = page.getByTestId('multi-tab-policy');
  await expect(policy).toContainText('una sola vez');
  await expect(policy).toContainText('dos pestañas pueden avisar');
});
