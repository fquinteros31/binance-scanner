import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fixture } from './fixtures/scanner';
import { openModule, openScannerPanel } from './fixtures/navigation';

const readDownload = async (pending: Promise<import('@playwright/test').Download>) => readFile(await (await pending).path()!, 'utf8');
const tableRows = (markdown: string) => markdown.split('\n').filter(line => line.startsWith('| ') && !line.startsWith('| Nº') && !line.startsWith('| ---') && /\b(?:AAAUSDT|BBBUSDT|CCCUSDT)\b/.test(line));

test('H05: exportación congela filas, orden, columnas elegidas, cero y ausencias sin controles', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const network = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await network.updateOther('BBBUSDT', '110', '-8');
  await expect(main.getByRole('button', { name: 'BBB', exact: true })).toBeVisible();
  await openScannerPanel(page, 'Columnas');
  await page.locator('#scanner-panel-columns').getByRole('region', { name: 'Mostrar columnas' }).getByRole('button', { name: '5 min', exact: true }).click();
  await page.getByRole('button', { name: /^Columnas/ }).click();
  // Orden visible antes de descargar: precio descendente (BBB 110, AAA 100).
  await main.getByRole('columnheader', { name: /^Precio USDT/ }).getByRole('button').click();
  const visibleOrder = await main.locator('tbody tr').evaluateAll(rows => rows.map(row => row.querySelector('button[class*="text-amber-200"]')?.textContent?.trim() ?? ''));
  expect(visibleOrder).toEqual(['BBB', 'AAA']);
  const pending = page.waitForEvent('download');
  await main.getByRole('button', { name: 'Descargar .md tabla', exact: true }).click();
  // Un precio nuevo llega mientras el archivo ya fue congelado.
  await network.updateOther('BBBUSDT', '90', '-8');
  const markdown = await readDownload(pending);
  const lines = markdown.split('\n');
  const headerIndex = lines.findIndex(line => line.startsWith('| Nº |'));
  expect(headerIndex).toBeGreaterThan(0);
  const headers = lines[headerIndex].split('|').map(value => value.trim()).filter(Boolean);
  for (const expected of ['Nº', '★', 'Moneda', 'Precio USDT', 'Fuerza técnica /100', '5 min (%)', 'Rebote desde mínimo ~15m']) expect(headers).toContain(expected);
  const data = tableRows(markdown);
  expect(data).toHaveLength(2);
  expect(data[0].split('|').map(value => value.trim()).filter(Boolean)[2]).toBe('BBBUSDT');
  expect(data[1].split('|').map(value => value.trim()).filter(Boolean)[2]).toBe('AAAUSDT');
  for (const row of data) expect(row.split('|').length).toBe(lines[headerIndex].split('|').length);
  expect(markdown).toContain('| 0.00% |');
  expect(markdown).not.toMatch(/Descargar|Ver detalle|Seguir AAA|Dejar de seguir|↑|↓/);
  expect(markdown).toContain('- Módulo: dips.');
  expect(markdown).toMatch(/-America\/Santiago|\(America\/Santiago\)/);
  expect(markdown).toMatch(/\(America\/Santiago\) \/ .*Z\./);
});

test('H05: descargas sucesivas reflejan búsqueda y funcionan también en tarjetas', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const network = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await network.updateOther('BBBUSDT', '110', '-8');
  await expect(main.getByRole('button', { name: 'BBB', exact: true })).toBeVisible();
  await openScannerPanel(page, 'Columnas');
  await page.locator('#scanner-panel-columns').getByRole('region', { name: 'Mostrar columnas' }).getByRole('button', { name: '5 min', exact: true }).click();
  await page.getByRole('button', { name: /^Columnas/ }).click();

  const firstPending = page.waitForEvent('download');
  await main.getByRole('button', { name: 'Descargar .md tabla', exact: true }).click();
  const first = await readDownload(firstPending);
  expect(tableRows(first)).toHaveLength(2);
  expect(first).toContain('5 min (%)');
  expect(first).toContain('| 0.00% |');

  const toolbar = page.getByTestId('scanner-toolbar');
  await toolbar.getByRole('searchbox', { name: 'Buscar moneda' }).fill('BBB');
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toHaveCount(0);
  const secondPending = page.waitForEvent('download');
  await main.getByRole('button', { name: 'Descargar .md tabla', exact: true }).click();
  const second = await readDownload(secondPending);
  expect(tableRows(second)).toHaveLength(1);
  expect(second).toContain('| BBBUSDT |');
  expect(second).not.toMatch(/AAAUSDT/);
  expect(tableRows(first)).toHaveLength(2);

  // La descarga en tarjetas usa las mismas filas y columnas visibles.
  await toolbar.locator('#btn-view-cards').click();
  const cardsDownload = page.getByRole('button', { name: 'Descargar .md tabla', exact: true });
  await expect(cardsDownload).toBeVisible();
  const thirdPending = page.waitForEvent('download');
  await cardsDownload.click();
  const third = await readDownload(thirdPending);
  expect(third).toContain('| BBBUSDT |');
  expect(third).toContain('5 min (%)');
  expect(third).not.toMatch(/AAAUSDT/);
  expect(network.errors).toEqual([]);
});

test('H05: la tabla de inusuales externos exporta solo sus filas y sin duplicar encabezados de control', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const network = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await network.updateOther('BBBUSDT', '130', '1');
  const unusual = page.getByRole('region', { name: 'Inusuales fuera del filtro', exact: true });
  await expect(unusual.getByRole('button', { name: 'BBB', exact: true })).toBeVisible({ timeout: 20_000 });
  const pending = page.waitForEvent('download');
  await unusual.getByRole('button', { name: 'Descargar .md tabla', exact: true }).click();
  const markdown = await readDownload(pending);
  expect(tableRows(markdown)).toHaveLength(1);
  expect(markdown).toContain('| BBBUSDT |');
  expect(markdown).not.toMatch(/AAAUSDT/);
  expect(markdown).not.toContain('Sin movimiento inusual');
  expect(network.errors).toEqual([]);
});
