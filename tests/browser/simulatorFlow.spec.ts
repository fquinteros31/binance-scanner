import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fixture } from './fixtures/scanner';
import { openModule } from './fixtures/navigation';

const CLOCK = { time: '2026-12-11T20:10:10Z', fixed: true } as const;

test('G08 simulator uses snapshot price, keeps drafts, uses current valid quote and validates fields', async ({ page }) => {
  test.setTimeout(120_000);
  const network = await fixture(page, { clock: CLOCK, live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await main.getByRole('button', { name: 'AAA', exact: true }).click();
  await page.getByRole('button', { name: 'Simular con este precio', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Simulador Spot' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByTestId('simulator-scenario')).toContainText('Escenario hipotético');
  await expect(dialog.getByTestId('simulator-scenario')).toContainText('USDT');
  await expect(dialog.getByTestId('simulator-snapshot')).toContainText('AAAUSDT');
  const entry = dialog.getByLabel('Precio de entrada USDT', { exact: true });
  await expect(entry).toHaveValue('100');
  // El precio de entrada no se mueve mientras se escribe aunque llegue una cotización nueva.
  await entry.fill('99');
  await network.update('120', '-8');
  await expect(entry).toHaveValue('99');
  await expect(dialog.getByRole('button', { name: /Usar precio actual \(120/ })).toBeVisible();
  await dialog.getByRole('button', { name: /Usar precio actual/ }).click();
  await expect(entry).toHaveValue('120');
  await entry.fill('100');
  const cost = dialog.getByLabel('Coste por operación %', { exact: true });
  await dialog.getByLabel('Capital USDT', { exact: true }).fill('500');
  await dialog.getByLabel('Objetivo de subida %', { exact: true }).fill('10');
  await dialog.getByLabel('Distancia al stop %', { exact: true }).fill('5');
  await cost.fill('0');
  await expect(dialog.getByTestId('simulator-quantity')).toContainText('5');
  await expect(dialog.getByTestId('simulator-target')).toContainText('50.00 USDT');
  await expect(dialog.getByTestId('simulator-stop')).toContainText('25.00 USDT');
  await expect(dialog.getByTestId('simulator-ratio')).toContainText('2.00');
  // Coma decimal y errores por campo.
  await cost.fill('0,2');
  await expect(cost).not.toHaveAttribute('aria-invalid', 'true');
  await entry.fill('');
  await expect(dialog.getByText('Ingresa un valor.')).toBeVisible();
  await expect(entry).toHaveAttribute('aria-invalid', 'true');
  await entry.fill('100');
  await dialog.getByLabel('Distancia al stop %', { exact: true }).fill('100');
  await expect(dialog.getByText(/mayor que 0 y menor que 100/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Cerrar', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  // El borrador del simulador persiste tras recarga.
  await page.reload();
  await page.getByRole('button', { name: 'Simulador', exact: true }).click();
  const reopened = page.getByRole('dialog', { name: 'Simulador Spot' });
  await expect(reopened.getByLabel('Coste por operación %', { exact: true })).toHaveValue('0,2');
  expect(network.errors).toEqual([]);
});

test('G08 signal journal shows stats, exports local records and asks before clearing', async ({ page }) => {
  test.setTimeout(90_000);
  const now = Date.parse('2026-12-11T20:10:10Z');
  const record = {
    id: 'dips:AAAUSDT:1', scope: 'dips', symbol: 'AAAUSDT', kind: 'Confirmada', score: 80, period: '1m', at: now, price: 100, fee: 0.1,
    high: 105, lowObserved: 98, lastAt: now + 60 * 60_000, gap: false,
    outcomes: { '5': { at: now + 5 * 60_000, price: 102, net: 1.8 }, '15': { at: now + 15 * 60_000, price: 101, net: 0.8 }, '30': { at: now + 30 * 60_000, price: 99, net: -1.2 }, '60': { at: now + 60 * 60_000, price: 103, net: 2.8 } },
  };
  await page.addInitScript(value => localStorage.setItem('scanner_trade_journal_v1', JSON.stringify(value)), { records: [record], positions: {}, fee: 0.1, episodes: [] });
  await fixture(page, { clock: CLOCK });
  await page.goto('/');
  await openModule(page, 'Caídas');
  await page.getByRole('button', { name: /Ver resultados de señales/ }).click();
  const stats = page.getByTestId('journal-stats');
  await expect(stats).toContainText('Muestra: 4 resultados');
  await expect(stats).toContainText('Episodios: 1 completos · 0 pendientes · 0 interrumpidos');
  await expect(stats).toContainText('Período observado');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar registros locales', exact: true }).click();
  const download = await pending;
  const content = await readFile(await download.path(), 'utf8');
  expect(content).toContain('AAAUSDT');
  expect(content).toContain('"samples": 4');
  await page.getByRole('button', { name: 'Limpiar historial', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: '¿Borrar los 1 registros locales?' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Ocultar resultados de señales (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Limpiar historial', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar limpieza', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Ocultar resultados de señales (0)' })).toBeVisible();
});
