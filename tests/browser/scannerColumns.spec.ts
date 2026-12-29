import { test, expect, type Locator } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule, openScannerPanel } from './fixtures/navigation';

async function cellCounts(table: Locator) {
  return table.evaluate(element => {
    const html = element as HTMLTableElement;
    return {
      headers: html.tHead?.rows[0]?.cells.length ?? 0,
      rows: [...html.tBodies].flatMap(body => [...body.rows].map(row => row.cells.length)),
    };
  });
}

test('E06: columnas por descriptores, compacta/completa, alineación, aria-sort y Moneda fija', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const { errors } = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  const table = main.locator('table');

  // Igual número de celdas en encabezado y cada fila.
  const fullCounts = await cellCounts(table);
  expect(fullCounts.headers).toBeGreaterThan(12);
  expect(fullCounts.rows.length).toBeGreaterThan(0);
  expect(fullCounts.rows.every(count => count === fullCounts.headers)).toBe(true);
  await expect(table.locator('thead th').last()).toContainText('Rebote desde mínimo ~15m');
  const fullIds = await table.locator('thead th').evaluateAll(headers => headers.map(header => header.getAttribute('data-col')));
  expect(fullIds.indexOf('unusual')).toBeLessThan(fullIds.indexOf('price'));
  for (const id of ['score', 'momentum', 'pace', 'metric:24hChange', 'entryWatch', 'entryDistance', 'invalidation']) expect(fullIds).toContain(id);
  await testInfo.attach('columns-full-desktop', { body: await page.screenshot({ fullPage: false }), contentType: 'image/png' });

  // Etiquetas: Sin calcular y Última lectura · N s.
  await expect(table.locator('tbody td[data-col="customRange"]').first()).toContainText('Sin calcular');
  await expect(table.locator('tbody td[data-col="updated"]').first()).toContainText(/Última lectura · \d+ s/);

  // aria-sort sólo en la columna ordenada.
  await expect(table.locator('thead th[aria-sort]')).toHaveCount(1);
  const arrivalHeader = table.getByRole('columnheader', { name: /^Nº/ });
  const priceHeader = table.getByRole('columnheader', { name: /^Precio USDT/ });
  await expect(arrivalHeader).toHaveAttribute('aria-sort', 'ascending');
  expect(await priceHeader.getAttribute('aria-sort')).toBeNull();
  await priceHeader.getByRole('button').click();
  await expect(priceHeader).toHaveAttribute('aria-sort', 'descending');
  await expect(table.locator('thead th[aria-sort]')).toHaveCount(1);
  expect(await arrivalHeader.getAttribute('aria-sort')).toBeNull();

  // Importes, porcentajes y cantidades alineados a la derecha.
  const aligns = await table.evaluate(element => {
    const price = element.querySelector('tbody td[data-col="price"]')!;
    const metric = element.querySelector('tbody td[data-metric="24hChange"]')!;
    const header = element.querySelector('thead th[data-col="price"]')!;
    return { price: getComputedStyle(price).textAlign, metric: getComputedStyle(metric).textAlign, header: getComputedStyle(header).textAlign };
  });
  expect(aligns).toEqual({ price: 'right', metric: 'right', header: 'right' });

  // Moneda fija en ancho suficiente: se mide el desplazamiento real y se mantiene al desplazar.
  await expect(table).toHaveAttribute('data-sticky-coin', 'true');
  const scroller = main.getByTestId('table-scroll');
  const before = await scroller.evaluate(element => {
    const head = element.querySelector('thead th[data-col="coin"]')!;
    return { left: head.getBoundingClientRect().left, position: getComputedStyle(head).position, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth };
  });
  expect(before.position).toBe('sticky');
  expect(before.scrollWidth).toBeGreaterThan(before.clientWidth);
  const moved = await scroller.evaluate(element => { element.scrollLeft = Math.min(260, element.scrollWidth - element.clientWidth); element.dispatchEvent(new Event('scroll')); return element.scrollLeft; });
  expect(moved).toBeGreaterThan(0);
  const after = await scroller.evaluate(element => ({ left: element.querySelector('thead th[data-col="coin"]')!.getBoundingClientRect().left, cellLeft: element.querySelector('tbody td[data-col="coin"]')!.getBoundingClientRect().left }));
  expect(Math.abs(after.left - before.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.cellLeft - before.left)).toBeLessThanOrEqual(1);
  await scroller.evaluate(element => { element.scrollLeft = 0; element.dispatchEvent(new Event('scroll')); });

  // Columna elegida por el usuario se conserva al pasar a compacta y volver a completa.
  await openScannerPanel(page, 'Columnas');
  const columnsPanel = page.locator('#scanner-panel-columns');
  const showColumns = columnsPanel.getByRole('region', { name: 'Mostrar columnas' });
  await showColumns.getByRole('button', { name: '5 min', exact: true }).click();
  await expect(table.locator('thead th[data-col="metric:5mChange"]')).toBeVisible();
  expect((await cellCounts(table)).headers).toBe(fullCounts.headers + 1);
  await columnsPanel.getByRole('button', { name: 'Vista compacta', exact: true }).click();
  await expect(table.locator('thead th[data-col="principal"]')).toBeVisible();
  const compactIds = await table.locator('thead th').evaluateAll(headers => headers.map(header => header.getAttribute('data-col')));
  expect(compactIds).toEqual(['arrival', 'pin', 'coin', 'price', 'state', 'principal', 'updated', 'detail']);
  const compactCounts = await cellCounts(table);
  expect(compactCounts.headers).toBe(8);
  expect(compactCounts.rows.every(count => count === 8)).toBe(true);
  for (const hidden of ['score', 'momentum', 'pace', 'unusual', 'entryWatch', 'invalidation', 'metric:24hChange', 'metric:5mChange', 'recentRebound']) await expect(table.locator(`thead th[data-col="${hidden}"]`)).toHaveCount(0);
  await expect(table.locator('[data-metric]')).toHaveCount(0);
  await expect(table.locator('tbody td[data-col="principal"]').first()).toBeVisible();
  await expect(table.locator('tbody td[data-col="updated"]').first()).toContainText(/Última lectura · \d+ s/);
  await expect(table.locator('tbody td[data-col="detail"] button').first()).toBeVisible();
  await testInfo.attach('columns-compact-desktop', { body: await page.screenshot({ fullPage: false }), contentType: 'image/png' });

  await columnsPanel.getByRole('button', { name: 'Ver métricas', exact: true }).click();
  await expect(table.locator('thead th[data-col="metric:24hChange"]')).toBeVisible();
  await expect(table.locator('thead th[data-col="metric:5mChange"]')).toBeVisible();
  expect((await cellCounts(table)).headers).toBe(fullCounts.headers + 1);
  expect(errors).toEqual([]);
});

test('E06: en móvil Moneda no se fija cuando tapa demasiado espacio', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const network = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  await page.locator('#btn-view-table').click();
  const main = page.getByRole('region', { name: 'Tabla principal' });
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(main.locator('table')).toHaveAttribute('data-sticky-coin', 'false');
  const position = await main.locator('thead th[data-col="coin"]').evaluate(element => getComputedStyle(element).position);
  expect(position).not.toBe('sticky');
  const counts = await cellCounts(main.locator('table'));
  expect(counts.rows.every(count => count === counts.headers)).toBe(true);
  expect(network.errors).toEqual([]);
});

test('E06: retención rotulada con Ya no cumple · mm:ss y aviso reciente con banda e icono', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install();
  const { update, errors } = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  const row = main.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'AAA', exact: true }) });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await update('101.8', '1');
  await expect(row.getByTestId('retention')).toContainText('Ya no cumple');
  await expect(row.getByTestId('retention')).toContainText(/Ya no cumple · 0[12]:\d{2} · sale en \d+ s/);
  expect(errors).toEqual([]);
});

test('E06: confirmación reciente usa banda lateral, icono y motivo sin fondo saturado', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.install();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  const { update, errors } = await fixture(page, { live: true, recovering: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  await expect(page.getByTestId('decision')).toHaveAttribute('data-state', 'invalidated');
  await page.getByRole('button', { name: 'Seguir AAA', exact: true }).click();
  await page.mouse.move(0, 0);
  await page.clock.fastForward(1); await update('101.5', '-4');
  await expect(page.getByTestId('decision')).toHaveAttribute('data-state', 'confirmed');
  await page.clock.fastForward(11_000);
  await page.clock.fastForward(1); await update('101.6', '-4');
  const row = page.getByRole('region', { name: 'Tabla principal' }).locator('tbody tr').filter({ has: page.getByRole('button', { name: 'AAA', exact: true }) });
  await expect(row).toHaveAttribute('data-alert-active', 'true');
  await expect(row).toHaveAttribute('data-alert-kind', 'confirmation');
  const alert = row.getByTestId('row-alert');
  await expect(alert).toContainText('Entrada confirmada: AAAUSDT');
  await expect(alert.locator('svg')).toHaveCount(1);
  const style = await row.evaluate(element => { const cells = (element as HTMLTableRowElement).cells; return { band: getComputedStyle(cells[0]).boxShadow, background: getComputedStyle(element).backgroundColor }; });
  expect(style.band).toContain('inset');
  expect(style.band).toContain('3px');
  expect(style.background).not.toBe('rgba(0, 0, 0, 0)');
  expect(errors).toEqual([]);
});
