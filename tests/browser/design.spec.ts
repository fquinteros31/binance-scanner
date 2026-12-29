import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule } from './fixtures/navigation';

test('E02: escala visual compartida, fuentes locales y primitivas de interfaz', async ({ page }, testInfo) => {
  const fontRequests: string[] = [];
  page.on('request', request => { if (/fonts\.(googleapis|gstatic)\.com/.test(request.url())) fontRequests.push(request.url()); });
  const network = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  await expect(page.getByRole('region', { name: 'Tabla principal' }).getByTestId('price').first()).toBeVisible({ timeout: 20_000 });
  expect(fontRequests).toEqual([]);
  const tokens = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement), body = getComputedStyle(document.body);
    const price = document.querySelector('[data-testid="price"]')!;
    const priceStyle = getComputedStyle(price);
    const tiny = [...document.querySelectorAll('main *, header *')].filter(element => {
      if (!element.textContent?.trim() || element.children.length) return false;
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && parseFloat(getComputedStyle(element).fontSize) < 12;
    }).map(element => ({ tag: element.tagName, text: (element.textContent ?? '').trim().slice(0, 30), size: getComputedStyle(element).fontSize }));
    return {
      bodyFont: body.fontFamily,
      canvas: root.getPropertyValue('--color-canvas').trim(),
      accent: root.getPropertyValue('--color-accent').trim(),
      priceAlign: priceStyle.textAlign,
      priceNumeric: priceStyle.fontVariantNumeric,
      tiny,
    };
  });
  expect(tokens.bodyFont).toContain('system-ui');
  expect(tokens.bodyFont).not.toContain('Plus Jakarta');
  expect(tokens.canvas).toBe('#020617');
  expect(tokens.accent.toLowerCase()).toBe('#fbbf24');
  expect(tokens.priceAlign).toBe('right');
  expect(tokens.priceNumeric).toContain('tabular-nums');
  expect(tokens.tiny).toEqual([]);
  const primary = page.locator('#btn-refresh-manual');
  await expect(primary).toHaveAttribute('data-variant', 'primary');
  await expect(primary).toBeEnabled();
  const secondary = page.getByRole('button', { name: 'Probar sonido (manual)' });
  await expect(secondary).toHaveAttribute('data-variant', 'secondary');
  const ghost = page.getByRole('button', { name: 'Ajustes de alertas' });
  await expect(ghost).toHaveAttribute('data-variant', 'ghost');
  await secondary.focus();
  const focus = await secondary.evaluate(element => { const style = getComputedStyle(element); return { width: style.outlineWidth, color: style.outlineColor, offset: style.outlineOffset }; });
  expect(focus.width).toBe('2px');
  expect(focus.offset).toBe('2px');
  await primary.evaluate(element => { (element as HTMLButtonElement).disabled = true; });
  await expect(primary).toBeDisabled();
  await testInfo.attach('design-desktop', { body: await page.screenshot({ fullPage: false }), contentType: 'image/png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await testInfo.attach('design-mobile', { body: await page.screenshot({ fullPage: false }), contentType: 'image/png' });
  expect(network.errors).toEqual([]);
});
