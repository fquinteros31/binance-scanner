import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';

test('D02: Ritmos y Oportunidades guardan alarmas separadas y migran la preferencia antigua', async ({ page }) => {
  test.setTimeout(90000);
  await page.addInitScript(() => {
    if (!localStorage.getItem('binance_scanner_sound')) localStorage.setItem('binance_scanner_sound', JSON.stringify({
      enabled: true, dipAlarmEnabled: true, pumpAlarmEnabled: true, bottomAlarmEnabled: true,
      opportunityAlarmEnabled: false, volume: 0.5, tone: 'siren', repeatIntervalSec: 0, muteAll: false,
    }));
  });
  const { errors } = await fixture(page);
  await page.goto('/');
  const alarm = (name: string) => page.getByRole('button', { name: `Alarma de ${name}`, exact: true });
  await expect(alarm('Caídas')).toHaveAttribute('aria-pressed', 'true');
  await expect(alarm('Subidas')).toHaveAttribute('aria-pressed', 'true');
  await expect(alarm('Mínimos')).toHaveAttribute('aria-pressed', 'true');
  await expect(alarm('Oportunidades')).toHaveAttribute('aria-pressed', 'false');
  await expect(alarm('Ritmos')).toHaveAttribute('aria-pressed', 'false');
  const mute = page.getByRole('button', { name: 'Silenciar todas las alertas', exact: true });
  await expect(mute).toHaveAttribute('aria-pressed', 'false');

  await alarm('Ritmos').click();
  await expect(alarm('Ritmos')).toHaveAttribute('aria-pressed', 'true');
  await expect(alarm('Oportunidades')).toHaveAttribute('aria-pressed', 'false');
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_sound')!).paceAlarmEnabled)).toBe(true);
  await page.reload();
  await expect(alarm('Ritmos')).toHaveAttribute('aria-pressed', 'true');
  await expect(alarm('Oportunidades')).toHaveAttribute('aria-pressed', 'false');
  await expect(alarm('Caídas')).toHaveAttribute('aria-pressed', 'true');
  await expect(alarm('Subidas')).toHaveAttribute('aria-pressed', 'true');
  await expect(alarm('Mínimos')).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Ajustes de alertas', exact: true }).click();
  await expect(page.getByRole('button', { name: /^RITMOS ON$/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /^OPORTUNIDADES OFF$/ })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: /^OPORTUNIDADES OFF$/ }).click();
  await expect(page.getByRole('button', { name: /^OPORTUNIDADES ON$/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /^RITMOS ON$/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: /^RITMOS ON$/ }).click();
  await expect(page.getByRole('button', { name: /^RITMOS OFF$/ })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: /^OPORTUNIDADES ON$/ })).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('binance_scanner_sound')!);
    return [saved.paceAlarmEnabled, saved.opportunityAlarmEnabled];
  })).toEqual([false, true]);
  await page.getByRole('button', { name: /Guardar y Continuar/ }).click();
  await page.reload();
  await expect(alarm('Oportunidades')).toHaveAttribute('aria-pressed', 'true');
  await expect(alarm('Ritmos')).toHaveAttribute('aria-pressed', 'false');
  await expect(alarm('Caídas')).toHaveAttribute('aria-pressed', 'true');
  await expect(alarm('Subidas')).toHaveAttribute('aria-pressed', 'true');
  await expect(alarm('Mínimos')).toHaveAttribute('aria-pressed', 'true');
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});
