import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule, openMonitors } from './fixtures/navigation';

test('E04: cabecera compacta, resumen de monitores plegado y evento persistente', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.install({ time: new Date('2026-09-29T13:30:00Z') });
  await page.addInitScript(() => {
    localStorage.setItem('binance_scanner_rapid_drops_v2', JSON.stringify({ crypto: { enabled: true, thresholdPct: 1, windowMinutes: 3, retentionMinutes: 6, priorMinutes: 0, priorMaxPct: 0 } }));
  });
  const network = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const header = page.locator('header');
  const overview = page.getByTestId('market-overview');
  const summary = page.getByTestId('monitor-summary');
  const toggle = summary.getByRole('button', { name: /^Monitores/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#monitor-panels')).toBeHidden();
  await expect(page.locator('#low-break-bstocks')).toHaveCount(1);
  const desktopHeight = await page.evaluate(() => ['header', '[data-testid="market-overview"]', '[data-testid="monitor-summary"]'].reduce((sum, selector) => sum + (document.querySelector(selector)?.getBoundingClientRect().height ?? 0), 0));
  expect(desktopHeight).toBeLessThanOrEqual(160);
  await expect(page.getByRole('button', { name: 'Silenciar todas las alertas', exact: true })).toBeVisible();
  await expect(header).toContainText('Última lectura válida');
  await expect(header).toContainText('Sonido activo');
  await expect(header.getByRole('button', { name: 'Historial de alertas' })).toBeVisible();

  await openMonitors(page);
  const drop = page.getByRole('region', { name: 'Caídas rápidas Cripto' });
  await expect(drop).toBeVisible();
  await expect(page.getByRole('region', { name: 'Caídas rápidas bStocks' })).toHaveCount(0);
  await page.clock.fastForward(1000);
  await network.update('98', '-2');
  await expect(drop.getByText(/cayó 2\.00%/)).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#monitor-panels')).toBeHidden();
  const latest = page.getByTestId('monitor-latest');
  await expect(latest).toContainText('AAAUSDT');
  await expect(latest).toContainText('Cayó 2.00%');
  await expect(toggle).toBeFocused();
  await latest.getByRole('link', { name: 'Ver evento' }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#rapid-drop-crypto')).toBeVisible();
  await expect(page.locator('#rapid-drop-crypto')).toBeFocused();

  await openModule(page, 'bStocks');
  await expect(page.getByRole('region', { name: 'Caídas rápidas bStocks' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  const mobileParts = await page.evaluate(() => ['header', '[data-testid="market-overview"]', '[data-testid="monitor-summary"]'].map(selector => [selector, document.querySelector(selector)?.getBoundingClientRect().height ?? 0]));
  const mobileHeight = mobileParts.reduce((sum, part) => sum + Number(part[1]), 0);
  expect(mobileHeight, JSON.stringify(mobileParts)).toBeLessThanOrEqual(224);
  await expect(page.getByText('Herramientas')).toBeVisible();
  await page.getByText('Herramientas').click();
  await expect(page.getByRole('button', { name: 'Simulador', exact: true })).toBeVisible();
  expect(network.errors).toEqual([]);
});
