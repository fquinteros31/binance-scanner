import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule } from './fixtures/navigation';

test('E10: movimiento reducido, foco visible, contraste de tokens y reflujo a 200 %', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 640, height: 450 });
  const network = await fixture(page, { live: true });
  await page.goto('/');
  await openModule(page, 'Caídas');
  const main = page.getByRole('region', { name: 'Tabla principal' });
  await expect(main.getByRole('button', { name: 'AAA', exact: true })).toBeVisible({ timeout: 20_000 });

  const reduced = await page.evaluate(() => {
    const button = document.querySelector('header button[data-variant]')!;
    const style = getComputedStyle(button);
    const motion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = (value: string) => Math.max(...value.split(',').map(part => part.trim().endsWith('ms') ? parseFloat(part) / 1000 : parseFloat(part) || 0));
    return { motion, animation: duration(style.animationDuration), transition: duration(style.transitionDuration), overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  expect(reduced.motion).toBe(true);
  expect(reduced.animation).toBeLessThanOrEqual(0.001);
  expect(reduced.transition).toBeLessThanOrEqual(0.001);
  expect(reduced.overflow).toBeLessThanOrEqual(1);

  const tokens = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255).map(value => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string) => { const l1 = luminance(a), l2 = luminance(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    return {
      ink: ratio(style.getPropertyValue('--color-ink').trim(), style.getPropertyValue('--color-canvas').trim()),
      muted: ratio(style.getPropertyValue('--color-muted').trim(), style.getPropertyValue('--color-canvas').trim()),
      accent: ratio(style.getPropertyValue('--color-accent').trim(), style.getPropertyValue('--color-surface').trim()),
    };
  });
  expect(tokens.ink).toBeGreaterThanOrEqual(4.5);
  expect(tokens.muted).toBeGreaterThanOrEqual(4.5);
  expect(tokens.accent).toBeGreaterThanOrEqual(3);

  // Foco visible y operable con teclado en la barra de herramientas.
  const filterButton = page.getByTestId('scanner-toolbar').getByRole('button', { name: /^Filtros/ });
  await filterButton.focus();
  const focus = await filterButton.evaluate(element => { const style = getComputedStyle(element); return { width: style.outlineWidth, color: style.outlineColor }; });
  expect(focus.width).toBe('2px');
  expect(focus.color).not.toBe('rgba(0, 0, 0, 0)');
  await page.keyboard.press('Enter');
  await expect(filterButton).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#scanner-panel-filters').getByRole('group', { name: 'Universo', exact: true })).toBeVisible();

  // Zoom 200 % equivalente (320 px CSS) sin desborde horizontal del documento.
  await page.setViewportSize({ width: 320, height: 640 });
  const zoomed = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
  expect(zoomed.scrollWidth).toBeLessThanOrEqual(zoomed.clientWidth + 1);
  expect(network.errors).toEqual([]);
});
