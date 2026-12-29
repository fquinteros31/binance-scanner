import { test, expect, type Page } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule } from './fixtures/navigation';

const CLOCK = { time: '2026-12-11T20:10:10Z', fixed: true } as const;

async function expectNoDocumentOverflow(page: Page, viewport: number, view: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
    scrollX: window.scrollX,
  }));
  const offenders = metrics.scrollWidth > metrics.clientWidth + 1 ? await page.evaluate(() => [...document.querySelectorAll('body *')].map(element => {
    const rect = element.getBoundingClientRect();
    return { tag: element.tagName, cls: (element.getAttribute('class') ?? '').slice(0, 80), right: Math.round(rect.right), width: Math.round(rect.width), text: (element.textContent ?? '').trim().slice(0, 30) };
  }).filter(item => item.right > document.documentElement.clientWidth + 1 && item.width > 0).slice(0, 12)) : [];
  expect(metrics.scrollWidth, `${view} a ${viewport}px (documento ${metrics.scrollWidth} > ${metrics.clientWidth}) ${JSON.stringify(offenders)}`).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.bodyScrollWidth, `${view} a ${viewport}px body`).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.scrollX).toBe(0);
}

test('E01: ninguna tabla ensancha el documento en 360, 390, 768 y 1440 px y cada región desplaza sus columnas', async ({ page }) => {
  test.setTimeout(180000);
  await page.addInitScript(() => {
    localStorage.setItem('binance_market_views', JSON.stringify({ 'Tabla Rebotes': 'table', 'Tabla Apertura 11:30': 'table', 'Tabla Asia': 'table', 'Tabla Custom-date': 'table', 'Sesiones anteriores': 'table' }));
    localStorage.setItem('binance_bstocks_views', JSON.stringify({ bstocks: 'table', watch_stocks: 'table', watch_crypto: 'table' }));
  });
  const network = await fixture(page, { clock: CLOCK });
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await openModule(page, 'Caídas');
    if (width < 640) await page.locator('#btn-view-table').click();
    const main = page.getByRole('region', { name: 'Tabla principal' });
    await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
    await expectNoDocumentOverflow(page, width, 'Caídas');
    const caidasViewport = page.getByRole('region', { name: 'Desplazar columnas de Caídas' });
    await expect(caidasViewport).toBeVisible();
    await expect(caidasViewport).toHaveAttribute('data-testid', 'table-scroll');
    const caidasBox = await caidasViewport.evaluate(element => ({
      scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, overflowX: getComputedStyle(element).overflowX,
      tabIndex: element.getAttribute('tabindex'),
    }));
    if (width < 1024) {
      expect(caidasBox.overflowX).toBe('auto');
      expect(caidasBox.scrollWidth).toBeGreaterThan(caidasBox.clientWidth);
      expect(caidasBox.tabIndex).toBe('0');
      // Desplazar la región hasta la última columna no desplaza el documento ni la cabecera global.
      await caidasViewport.evaluate(element => { element.scrollLeft = element.scrollWidth; element.dispatchEvent(new Event('scroll')); });
      expect(await caidasViewport.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
      expect(await page.evaluate(() => window.scrollX)).toBe(0);
      await expectNoDocumentOverflow(page, width, 'Caídas tras desplazar tabla');
    }

    await openModule(page, 'Mínimos');
    await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible();
    await expectNoDocumentOverflow(page, width, 'Mínimos');

    await openModule(page, 'bStocks');
    const bstocksSection = page.getByRole('region', { name: 'Módulo bStocks' });
    await expect(bstocksSection.getByRole('table', { name: 'Tabla de bStocks' })).toBeVisible();
    await expectNoDocumentOverflow(page, width, 'bStocks');
    const bstocksViewport = bstocksSection.getByTestId('bstocks-table-scroll');
    await expect(bstocksViewport).toHaveAttribute('role', 'region');
    await expect(bstocksViewport).toHaveAttribute('aria-label', 'Desplazar columnas de bStocks');
    if (width < 1024) {
      expect(await bstocksViewport.evaluate(element => element.scrollWidth)).toBeGreaterThan(await bstocksViewport.evaluate(element => element.clientWidth));
      expect(await bstocksViewport.getAttribute('tabindex')).toBe('0');
    }

    await openModule(page, 'Mi seguimiento');
    const watchSections = page.locator('section[aria-label="Mi seguimiento"]');
    await expect(watchSections).toHaveCount(2);
    await expectNoDocumentOverflow(page, width, 'Mi seguimiento');
    for (const index of [0, 1]) {
      const watchSection = watchSections.nth(index);
      await expect(watchSection.getByRole('table', { name: /^Mi seguimiento/ }).first()).toBeVisible();
      const watchViewport = watchSection.getByTestId('bstocks-table-scroll');
      await expect(watchViewport).toHaveAttribute('role', 'region');
      await expect(watchViewport).toHaveAttribute('aria-label', /^Desplazar columnas de Mi seguimiento/);
    }
  }
  expect(network.errors).toEqual([]);
});
