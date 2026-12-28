import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';

test('D03: movimiento observado avisa aunque el minuto cerrado permanezca inalterado', async ({ page }) => {
  test.setTimeout(90000);
  await page.clock.install({ time: new Date('2026-09-29T13:30:00Z') });
  const { update, errors } = await fixture(page, { live: true });
  await page.goto('/');
  await page.getByRole('tab', { name: /^Caídas/ }).click();
  const row = page.getByRole('region', { name: 'Tabla principal' }).locator('tbody tr').filter({ has: page.getByRole('button', { name: 'AAA', exact: true }) });
  await expect(row.getByTestId('decision')).toHaveAttribute('data-state', 'waiting');
  await page.getByRole('button', { name: 'Silenciar todas las alertas', exact: true }).click();
  for (let i = 0; i < 7; i++) {
    await page.clock.fastForward(10_000);
    await update('100', '-8');
    await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  }
  const paceCell = row.getByTestId('pace');
  // La columna es el minuto cerrado (velas del fixture: rango 2,02 %), no el movimiento observado plano.
  await expect(paceCell).toContainText('Ritmo · minuto cerrado');
  await expect(paceCell).toContainText('2.02%');
  await expect(paceCell).not.toContainText('Lento');
  await page.clock.fastForward(1_000);
  await update('101', '-8');
  await expect(paceCell).toContainText('2.02%');
  await page.clock.fastForward(11_000);
  await update('101.05', '-8');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').filter((a: any) => a.kind === 'movement').length)).toBe(1);
  const alert = await page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').find((a: any) => a.kind === 'movement'));
  expect(alert.movementRange).toBeGreaterThan(0.5);
  expect(alert.movementRange).toBeLessThan(2);
  expect(alert.symbol).toBe('AAAUSDT');
  // El minuto cerrado siguió igual; el texto visible distingue la lectura observada.
  await expect(paceCell).toContainText('2.02%');
  await expect(page.getByRole('status').filter({ hasText: 'Movimiento observado · últimos 60 s: AAAUSDT · rango' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'AAA', exact: true }).click();
  await expect(page.getByTestId('observed-pace')).toContainText('Movimiento observado · últimos 60 s');
  await expect(page.getByTestId('observed-pace')).toContainText(/Rápido|Muy rápido/);
  expect(errors).toEqual([]);
});
