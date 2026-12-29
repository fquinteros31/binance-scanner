import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule } from './fixtures/navigation';

test('F04 las pantallas y diálogos pesados se cargan bajo demanda y conservan su estado al volver', async ({ page }) => {
  test.setTimeout(90_000);
  const requests: string[] = [];
  page.on('request', request => requests.push(request.url()));
  await fixture(page, { clock: { time: '2026-12-11T20:10:10Z', fixed: true } });
  await page.goto('/');
  await expect(page.getByTestId('destination-summary')).toBeVisible();
  const heavy = ['HistoricalReportsModule', 'LargeCandlesModule', 'BStocksModule', 'AppDialogs'];
  const requested = () => requests.map(url => heavy.find(name => url.includes(name))).filter(Boolean);
  expect(requested()).toEqual([]);

  await page.getByRole('button', { name: 'Ajustes de alertas', exact: true }).click();
  const settingsDialog = page.getByRole('dialog', { name: /Configuración de Alarmas/ });
  await expect(settingsDialog).toBeVisible();
  expect(requested()).toContain('AppDialogs');
  expect(requested()).not.toContain('HistoricalReportsModule');
  await settingsDialog.getByRole('button', { name: 'Cerrar', exact: true }).click();

  await openModule(page, 'Reportería histórica');
  const reports = page.getByRole('region', { name: 'Reportería histórica' });
  await expect(reports).toBeVisible();
  expect(requested()).toContain('HistoricalReportsModule');
  expect(requested()).not.toContain('LargeCandlesModule');
  await reports.getByLabel('Período general').selectOption('10');
  await openModule(page, 'Caídas');
  await openModule(page, 'Reportería histórica');
  await expect(reports.getByLabel('Período general')).toHaveValue('10');

  await openModule(page, 'Velas grandes');
  await expect(page.getByRole('region', { name: /Velas grandes/ }).first()).toBeVisible();
  expect(requested()).toContain('LargeCandlesModule');
  await openModule(page, 'bStocks');
  await expect(page.locator('#module-panel-bstocks')).toBeVisible();
  expect(requested()).toContain('BStocksModule');
  await openModule(page, 'Mi seguimiento');
  await expect(page.locator('#module-panel-watch')).toBeVisible();
});
