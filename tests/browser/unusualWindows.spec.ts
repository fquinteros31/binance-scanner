import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule, openScannerPanel } from './fixtures/navigation';

test('D06: perfiles de inusuales por tabla, modo apagado sin ocultar columna y enlaces de ayuda', async ({ page }) => {
  test.setTimeout(90_000);
  const network = await fixture(page);
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  const scannerHeader = main.getByRole('columnheader', { name: /^Inusual/ });
  await expect(scannerHeader).toContainText('Inusual · 1m / 5m / 15m / 30m / 1h');

  // Apagar los avisos no oculta la columna ni la lectura de inusuales.
  await openScannerPanel(page, 'Alertas');
  await page.getByLabel('Dirección de avisos inusuales').selectOption('off');
  await expect(scannerHeader).toBeVisible();
  await expect(main.locator('[data-testid="unusual"]').first()).toBeVisible();

  await page.getByRole('button', { name: 'Ajustes de alertas', exact: true }).click();
  await expect(page.getByText('Tres motivos de alarma automática del escáner')).toBeVisible();
  await expect(page.getByText(/Estos tres motivos corresponden al/)).toContainText('escáner activo');
  await expect(page.getByText('Movimiento observado', { exact: false }).first()).toBeVisible();
  await expect(page.getByText(/Inusual frente a su historial/).first()).toBeVisible();
  await expect(page.getByText(/Caída rápida según tu umbral/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Ir a los controles de Caídas rápidas' }).click();
  const dropPanel = page.locator('#rapid-drop-crypto');
  await expect(dropPanel).toBeVisible();
  await expect(dropPanel).toBeFocused();

  // bStocks normal no calcula 1m: su cabecera debe reflejar solo 5m/15m/30m/1h.
  await openModule(page, 'bStocks');
  const bstocksTable = page.getByRole('table', { name: 'Tabla de bStocks' });
  await expect(bstocksTable).toBeVisible();
  await expect(bstocksTable.getByRole('columnheader', { name: /^Inusuales/ })).toContainText('Inusuales 5m / 15m / 30m / 1h');
  await expect(bstocksTable.getByRole('columnheader', { name: /^Inusuales/ })).not.toContainText('1m');

  // Mi seguimiento separa bStocks (hasta 1h) de cripto (hasta 2h).
  await openModule(page, 'Mi seguimiento');
  const watchSections = page.locator('section[aria-label="Mi seguimiento"]');
  await expect(watchSections).toHaveCount(2);
  const watchStocks = watchSections.filter({ has: page.getByRole('heading', { name: /bStocks/ }) }).first();
  const watchCrypto = watchSections.filter({ has: page.getByRole('heading', { name: /criptomonedas/ }) }).first();
  await expect(watchStocks.getByRole('columnheader', { name: /^Inusuales/ })).toContainText('Inusuales 1m / 5m / 15m / 30m / 1h');
  await expect(watchStocks.getByRole('columnheader', { name: /^Inusuales/ })).not.toContainText('2h');
  await expect(watchCrypto.getByRole('columnheader', { name: /^Inusuales/ })).toContainText('Inusuales 1m / 5m / 15m / 30m / 1h / 2h');
  await expect(watchCrypto.getByRole('columnheader', { name: /^Inusuales/ })).not.toContainText('4h');
  expect(network.errors).toEqual([]);
});
