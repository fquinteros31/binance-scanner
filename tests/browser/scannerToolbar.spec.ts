import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule, openScannerPanel } from './fixtures/navigation';

test('E05: barra única, chips, columnas sin efectos y altura de Caídas', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const { updateOther, errors } = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const toolbar = page.getByTestId('scanner-toolbar');
  const summary = toolbar.getByTestId('toolbar-summary');
  await expect(page.getByRole('region', { name: 'Tabla principal' }).getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(summary).toContainText(/Analizados: 3\/3 · Fallidos: 0/, { timeout: 20_000 });
  await expect(summary).toContainText(/Caída = 5 % en 24 h · Volumen = 500\.000 USDT/);

  const desktop = await page.evaluate(() => {
    const top = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().top ?? -1;
    return { title: top('h1'), selector: top('[data-testid="module-selector"] > div:first-child'), tableHead: top('section[aria-label="Tabla principal"] thead'), summary: top('[data-testid="toolbar-summary"]'), results: top('#resultados') };
  });
  expect(desktop.title, JSON.stringify(desktop)).toBeLessThan(300);
  expect(desktop.selector, JSON.stringify(desktop)).toBeLessThan(300);
  expect(desktop.summary, JSON.stringify(desktop)).toBeLessThan(650);
  expect(desktop.tableHead, JSON.stringify(desktop)).toBeGreaterThan(0);
  expect(desktop.tableHead, JSON.stringify(desktop)).toBeLessThan(650);

  // Paneles cerrados por defecto y controles principales visibles.
  await expect(toolbar.getByRole('button', { name: /^Filtros/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(toolbar.getByRole('button', { name: /^Columnas/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(toolbar.getByRole('button', { name: /^Alertas/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#scanner-panel-filters')).toBeHidden();
  await expect(page.locator('#scanner-panel-columns')).toBeHidden();
  await expect(page.locator('#scanner-panel-alerts')).toBeHidden();
  await expect(toolbar.getByRole('searchbox', { name: 'Buscar moneda' })).toBeVisible();
  await expect(toolbar.getByRole('combobox', { name: 'Umbral de caída principal' })).toBeVisible();
  await expect(toolbar.getByRole('combobox', { name: 'Período principal' })).toBeVisible();
  await expect(toolbar.locator('#select-min-volume')).toBeVisible();

  // Búsqueda sin resultados; el chip elimina la condición sin abrir el panel.
  await toolbar.getByRole('searchbox', { name: 'Buscar moneda' }).fill('NOEXISTE');
  await expect(page.getByText('Sin coincidencias verificadas')).toBeVisible();
  await expect(toolbar.getByRole('button', { name: /^Filtros/ })).toContainText('(1)');
  const searchChip = toolbar.getByRole('button', { name: /Quitar Búsqueda: "NOEXISTE"/ });
  await expect(searchChip).toBeVisible();
  await searchChip.click();
  await expect(toolbar.getByRole('searchbox', { name: 'Buscar moneda' })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();

  // Cambiar el parámetro principal desde la barra actualiza el contador y produce un chip con unidad.
  await toolbar.getByRole('combobox', { name: 'Umbral de caída principal' }).selectOption('-15');
  await expect(toolbar.getByRole('button', { name: /^Filtros/ })).toContainText('(1)');
  await expect(toolbar.getByRole('button', { name: 'Quitar Caída = 15 %' })).toBeVisible();
  await expect(page.getByText('Sin coincidencias verificadas')).toBeVisible();
  await toolbar.getByRole('button', { name: 'Quitar Caída = 15 %' }).click();
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  await expect(toolbar.getByRole('button', { name: /^Filtros/ })).not.toContainText('(');

  // Filtro que deja solo favoritos; quitar filtros de vista conserva la estrella.
  await page.getByRole('button', { name: 'Seguir AAA', exact: true }).click();
  await page.mouse.move(0, 0);
  await updateOther('BBBUSDT', '110', '-8');
  await expect(page.getByRole('button', { name: 'BBB', exact: true })).toBeVisible();
  await openScannerPanel(page, 'Filtros');
  await page.getByRole('group', { name: 'Vista', exact: true }).getByRole('button', { name: /^En seguimiento/ }).click();
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'BBB', exact: true })).toHaveCount(0);
  await expect(toolbar.getByRole('button', { name: 'Quitar En seguimiento' })).toBeVisible();
  await page.getByRole('button', { name: 'Quitar filtros de vista', exact: true }).click();
  await expect(page.getByRole('button', { name: 'BBB', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dejar de seguir AAA', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_pins') ?? '[]'))).toEqual(['AAAUSDT']);

  // Restaurar criterios del módulo conserva estrellas, historial y alarmas.
  await toolbar.getByRole('combobox', { name: 'Umbral de caída principal' }).selectOption('-15');
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Restaurar criterios del módulo', exact: true }).click();
  await expect(toolbar.getByRole('combobox', { name: 'Umbral de caída principal' })).toHaveValue('-5');
  await expect(page.getByRole('button', { name: 'Dejar de seguir AAA', exact: true })).toBeVisible();

  // Mostrar columnas y cambiar densidad no altera filtros, coincidencias ni alertas.
  const historyBefore = await page.evaluate(() => localStorage.getItem('binance_scanner_history') ?? '[]');
  const filtersBefore = await page.evaluate(() => localStorage.getItem('binance_scanner_filters') ?? '{}');
  const summaryBefore = await summary.textContent();
  const alertCountBefore = await toolbar.getByRole('button', { name: /^Alertas/ }).textContent();
  await openScannerPanel(page, 'Columnas');
  const columnsPanel = page.locator('#scanner-panel-columns');
  await columnsPanel.getByRole('region', { name: 'Mostrar columnas' }).getByRole('button', { name: '5 min', exact: true }).click();
  await expect(page.locator('[data-metric="5mChange"]').first()).toBeVisible();
  await expect(toolbar.getByRole('button', { name: /^Columnas/ })).toContainText('(1)');
  await columnsPanel.getByRole('button', { name: 'Vista compacta', exact: true }).click();
  await expect(page.locator('[data-metric="5mChange"]')).toHaveCount(0);
  await expect(page.locator('[data-metric="24hChange"]')).toHaveCount(0);
  await expect(page.getByTestId('price').first()).toBeVisible();
  await expect(toolbar.getByRole('button', { name: /^Columnas/ })).toContainText('(2)');
  await expect(summary).toHaveText(summaryBefore ?? '');
  await expect(toolbar.getByRole('button', { name: /^Alertas/ })).toHaveText(alertCountBefore ?? 'Alertas');
  expect(await page.evaluate(() => localStorage.getItem('binance_scanner_history') ?? '[]')).toBe(historyBefore);
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('binance_scanner_filters') ?? '{}'))).toEqual(JSON.parse(filtersBefore));
  // Restaurar columnas y densidad para no dejar estado residual.
  await columnsPanel.getByRole('button', { name: 'Ver métricas', exact: true }).click();
  await columnsPanel.getByRole('region', { name: 'Mostrar columnas' }).getByRole('button', { name: '5 min', exact: true }).click();
  await expect(toolbar.getByRole('button', { name: /^Columnas/ })).not.toContainText('(');
  expect(errors).toEqual([]);
});

test('E05: los cinco módulos comparten barra, grupos Universo/Vista y chip del criterio principal', async ({ page }) => {
  test.setTimeout(120_000);
  const network = await fixture(page, { live: true });
  await page.goto('/');
  const toolbar = page.getByTestId('scanner-toolbar');
  const modules: Array<[string, string]> = [
    ['Caídas', 'Umbral de caída principal'],
    ['Subidas', 'Subida mínima principal'],
    ['Mínimos', 'Distancia máxima principal'],
    ['Oportunidades', 'Fuerza mínima principal'],
    ['Ritmos', 'Ritmo mínimo principal'],
  ];
  for (const [tab, mainLabel] of modules) {
    await openModule(page, tab);
    await expect(toolbar).toBeVisible();
    await expect(toolbar.getByRole('searchbox', { name: 'Buscar moneda' })).toBeVisible();
    await expect(toolbar.locator('#select-min-volume')).toBeVisible();
    const main = tab === 'Oportunidades'
      ? toolbar.getByRole('spinbutton', { name: mainLabel })
      : toolbar.getByRole('combobox', { name: mainLabel });
    await expect(main).toBeVisible();
    await openScannerPanel(page, 'Filtros');
    const filters = page.locator('#scanner-panel-filters');
    await expect(filters.getByRole('group', { name: 'Universo', exact: true })).toBeVisible();
    await expect(filters.getByRole('group', { name: 'Vista', exact: true })).toBeVisible();
    if (tab === 'Caídas') {
      await main.selectOption('-10');
      await expect(toolbar.getByRole('button', { name: 'Quitar Caída = 10 %' })).toBeVisible();
      await toolbar.getByRole('button', { name: 'Quitar Caída = 10 %' }).click();
    } else if (tab === 'Subidas') {
      await main.selectOption('10');
      await expect(toolbar.getByRole('button', { name: 'Quitar Subida = 10 %' })).toBeVisible();
      await toolbar.getByRole('button', { name: 'Quitar Subida = 10 %' }).click();
    } else if (tab === 'Mínimos') {
      await main.selectOption('10');
      await expect(toolbar.getByRole('button', { name: 'Quitar Distancia ≤ 10 %' })).toBeVisible();
      await toolbar.getByRole('button', { name: 'Quitar Distancia ≤ 10 %' }).click();
    } else if (tab === 'Oportunidades') {
      await main.fill('55');
      await expect(toolbar.getByRole('button', { name: 'Quitar Fuerza ≥ 55 /100' })).toBeVisible();
      await toolbar.getByRole('button', { name: 'Quitar Fuerza ≥ 55 /100' }).click();
    } else {
      await main.selectOption('0.5');
      await expect(toolbar.getByRole('button', { name: 'Quitar Ritmo ≥ 0.5 %' })).toBeVisible();
      await toolbar.getByRole('button', { name: 'Quitar Ritmo ≥ 0.5 %' }).click();
    }
  }
  expect(network.errors).toEqual([]);
});

test('E05: objetivos de altura de Caídas en móvil con paneles cerrados', async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install({ time: new Date('2026-12-11T20:10:10Z') });
  const network = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  await expect(page.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  const mobile = await page.evaluate(() => {
    const top = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().top ?? -1;
    const visible = (selector: string) => { const el = document.querySelector(selector) as HTMLElement | null; return !!el && getComputedStyle(el).display !== 'none'; };
    return {
      title: top('h1'), selector: top('[data-testid="module-selector"] > div:first-child'), summary: top('[data-testid="toolbar-summary"]'), results: top('#resultados'),
      orderVisible: visible('#scanner-order-row'), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  expect(mobile.title, JSON.stringify(mobile)).toBeLessThan(400);
  expect(mobile.selector, JSON.stringify(mobile)).toBeLessThan(400);
  expect(mobile.summary, JSON.stringify(mobile)).toBeLessThan(780);
  expect(mobile.results, JSON.stringify(mobile)).toBeLessThan(780);
  expect(mobile.orderVisible).toBe(false);
  expect(mobile.overflow).toBeLessThanOrEqual(1);
  // Los controles secundarios de orden se agrupan en móvil y se abren a petición.
  const toolbar = page.getByTestId('scanner-toolbar');
  const order = toolbar.getByRole('button', { name: 'Orden', exact: true });
  await expect(order).toHaveAttribute('aria-expanded', 'false');
  await order.click();
  await expect(toolbar.getByRole('checkbox', { name: 'Fijar filas' })).toBeVisible();
  expect(network.errors).toEqual([]);
});
