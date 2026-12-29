import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule } from './fixtures/navigation';

test('F01: recorrer los diez destinos mantiene un único destino activo y conserva monitores', async ({ page }) => {
  test.setTimeout(120_000);
  const network = await fixture(page, { live: true });
  await page.goto('/');
  const tablist = page.getByRole('tablist', { name: 'Módulos del escáner' });
  const destinations = ['Caídas', 'Subidas', 'Mínimos', 'Oportunidades', 'Ritmos', 'bStocks', 'Mi seguimiento', 'Velas grandes', 'Reportería histórica', 'Mercados abiertos'];
  for (let pass = 0; pass < 2; pass++) {
    for (const destination of destinations) {
      await openModule(page, destination);
      await expect(tablist.locator('[role="tab"][aria-selected="true"]')).toHaveCount(1);
      await expect(tablist.locator('[role="tab"][aria-selected="true"]')).toContainText(destination);
      await expect(page.locator('#rapid-drop-crypto')).toHaveCount(1);
    }
  }
  await openModule(page, 'bStocks');
  await expect(page.getByRole('region', { name: 'Módulo bStocks' })).toBeVisible();
  await openModule(page, 'Caídas');
  await expect(page.getByRole('region', { name: 'Tabla principal' }).getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  expect(network.errors).toEqual([]);
});
