import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fixture } from './fixtures/scanner';
import { openModule } from './fixtures/navigation';

test('E07: lista móvil por defecto a 390/320 con estrella, orden, detalle, foco y exportación', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const network = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  const list = main.getByTestId('scanner-list');
  const items = main.getByTestId('scanner-list-item');
  await expect(list).toBeVisible();
  await expect(main.locator('table')).toHaveCount(0);
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText('Última lectura ·');
  await expect(items.first()).toContainText('24 h');
  await expect(items.first()).toContainText('Ver detalle');
  expect(await main.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

  await items.first().getByRole('button', { name: 'Seguir AAA', exact: true }).click();
  await expect(items.first().getByRole('button', { name: 'Dejar de seguir AAA', exact: true })).toBeVisible();
  await page.mouse.move(2, 2);
  await network.updateOther('BBBUSDT', '110', '-8');
  await expect(main.getByRole('button', { name: 'BBB', exact: true })).toBeVisible();

  const order = () => items.evaluateAll(elements => elements.map(element => element.getAttribute('data-list-symbol')));
  await main.getByLabel('Ordenar lista por').selectOption('symbol');
  await expect.poll(order).toEqual(['AAAUSDT', 'BBBUSDT']);
  await main.getByRole('button', { name: /Cambiar sentido/ }).click();
  await expect.poll(order).toEqual(['BBBUSDT', 'AAAUSDT']);

  const toolbar = page.getByTestId('scanner-toolbar');
  await toolbar.locator('#btn-view-table').click();
  await expect(main.locator('table')).toBeVisible();
  await expect(list).toHaveCount(0);
  const tableOrder = await main.locator('tbody tr').evaluateAll(rows => rows.map(row => row.querySelector('td[data-col="coin"] button')?.textContent?.trim() ?? ''));
  expect(tableOrder).toEqual(['BBB', 'AAA']);
  await toolbar.locator('#btn-view-cards').click();
  await expect(list).toBeVisible();
  await expect(main.locator('table')).toHaveCount(0);
  await expect.poll(order).toEqual(['BBBUSDT', 'AAAUSDT']);

  const bbb = main.getByRole('button', { name: 'BBB', exact: true });
  await bbb.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('BBB/USDT');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(bbb).toBeFocused();

  const hold = main.getByRole('checkbox', { name: 'Fijar filas' });
  await hold.check();
  await expect(hold).toBeChecked();
  await hold.uncheck();

  const pending = page.waitForEvent('download');
  await main.getByRole('button', { name: 'Descargar .md tabla', exact: true }).click();
  const markdown = await readFile(await (await pending).path()!, 'utf8');
  const rows = markdown.split('\n').filter(line => line.startsWith('| ') && !line.startsWith('| Nº') && !line.startsWith('| ---'));
  expect(rows).toHaveLength(2);
  expect(rows[0]).toContain('BBBUSDT');
  expect(rows[1]).toContain('AAAUSDT');

  await page.setViewportSize({ width: 320, height: 640 });
  await expect(list).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  expect(await main.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  await main.getByRole('button', { name: 'BBB', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(main.getByRole('button', { name: 'BBB', exact: true })).toBeFocused();
  expect(network.errors).toEqual([]);
});

test('E07: los cinco módulos usan lista en móvil con contenido por módulo y acceso a bases', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const network = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  await expect(main.getByTestId('scanner-list-item').first()).toBeVisible({ timeout: 20_000 });
  await main.getByRole('button', { name: 'Seguir AAA', exact: true }).click();
  const checks: Array<[string, RegExp]> = [
    ['Subidas', /15 min|1 h|24 h|Sin calcular/],
    ['Mínimos', /Mín\.|Sin cobertura/],
    ['Oportunidades', /Fuerza/],
    ['Ritmos', /Ritmo/],
  ];
  for (const [module, pattern] of checks) {
    await openModule(page, module);
    const list = main.getByTestId('scanner-list');
    await expect(list).toBeVisible();
    const item = list.locator('[data-testid="scanner-list-item"]').filter({ hasText: 'AAA' }).first();
    await expect(item).toBeVisible();
    await expect(item).toContainText(pattern);
    await expect(item).toContainText('Última lectura ·');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  }
  // Subidas conserva el acceso a bases y rupturas.
  await openModule(page, 'Subidas');
  await expect(page.getByRole('region', { name: 'Bases y rupturas' })).toBeVisible();
  expect(network.errors).toEqual([]);
});

test('E07: la elección Lista/Tabla se guarda por módulo y un redimensionado no la fuerza', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const network = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const toolbar = page.getByTestId('scanner-toolbar');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  // A 1280 px la vista inicial sigue siendo tabla.
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('scanner-list')).toHaveCount(0);
  await toolbar.locator('#btn-view-cards').click();
  await expect(page.getByTestId('scanner-list')).toBeVisible();

  await openModule(page, 'Subidas');
  await expect(page.getByTestId('scanner-list')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Tabla principal' }).locator('table')).toBeVisible();
  await openModule(page, 'Caídas');
  await expect(page.getByTestId('scanner-list')).toBeVisible();

  await page.reload();
  await openModule(page, 'Caídas');
  await expect(page.getByTestId('scanner-list')).toBeVisible();
  // Reducir a ancho móvil no cambia la vista elegida para Caídas.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('scanner-list')).toBeVisible();
  await openModule(page, 'Subidas');
  await expect(page.getByTestId('scanner-list')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Tabla principal' }).locator('table')).toBeVisible();
  expect(network.errors).toEqual([]);
});
