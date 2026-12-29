import { test, expect } from '@playwright/test';
import { fixture } from './fixtures/scanner';
import { openModule, openMonitors } from './fixtures/navigation';

const CLOCK = { time: '2026-12-11T20:10:10Z', fixed: true } as const;

test('D05 carga 101 entradas anteriores con malformadas, adapta el formato y conserva 100 válidas', async ({ page }) => {
  test.setTimeout(90_000);
  const now = Date.parse('2026-12-11T20:10:10Z');
  await fixture(page, { clock: CLOCK, live: true });
  await page.addInitScript(({ now }) => {
    const legacy = Array.from({ length: 101 }, (_, index) => ({
      id: `old-${index}`, kind: index % 2 ? 'unusual' : 'confirmation', module: 'dips', symbol: index === 0 ? 'AAAUSDT' : `OLD${index}USDT`,
      baseAsset: index === 0 ? 'AAA' : `OLD${index}`, quoteAsset: 'USDT', timestamp: now - index * 1000, priceAtTrigger: 100 + index, currentPrice: 100 + index,
      dropPercent: -5, dropMetric: '24hChange', highPrice24h: 110, lowPrice24h: 90, volumeUSDT: 1000, reboundPercent: 1, isNew: true,
    }));
    localStorage.setItem('binance_scanner_history', JSON.stringify([null, { foo: 'bar' }, 'roto', ...legacy]));
  }, { now });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').length)).toBe(100);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]'));
  expect(stored[0].id).toBe('old-0');
  expect(stored[0].source).toBe('scanner');
  expect(stored[0].observedAt).toBe(now);
  expect(stored[0].reasons).toEqual([{ code: 'confirmation', label: 'Entrada confirmada' }]);
  expect(stored[0].delivery.status).toBe('log-only');
  expect(stored[99].id).toBe('old-99');
  await page.getByRole('button', { name: 'Historial de alertas', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Historial de Alarmas' });
  await expect(drawer).toContainText('100 alertas guardadas');
  await expect(drawer.getByTestId('history-filter-count')).toHaveText('100 de 100 alertas');
  await expect(drawer.getByTestId('alert-card')).toHaveCount(100);
});

test('D05 JSON dañado no rompe la carga ni se sobrescribe al iniciar', async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await fixture(page, { clock: CLOCK });
  await page.addInitScript(() => localStorage.setItem('binance_scanner_history', '{roto'));
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('binance_scanner_history'))).toBe('{roto');
  await page.getByRole('button', { name: 'Historial de alertas', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Historial de Alarmas' });
  await expect(drawer).toContainText('No hay alertas registradas todavía');
  expect(pageErrors).toEqual([]);
});

test('D05 historial unificado: dos motivos, módulos, Chile, entrega separada, filtros, instantánea y limpieza confirmada', async ({ page }) => {
  test.setTimeout(90_000);
  const now = Date.parse('2026-12-11T20:10:10Z');
  await fixture(page, { clock: CLOCK });
  await page.addInitScript(({ now }) => {
    const ts = now - 60_000;
    const delivered = { channels: { record: true, visual: true, audio: true, notification: false, vibration: false }, suppressedBy: ['notificationsDisabled'], status: 'delivered' };
    const common = { quoteAsset: 'USDT', observedAt: ts, quoteAt: ts, timestamp: ts, episode: 'ep', priceAtTrigger: 100, dropPercent: -5, dropMetric: '24hChange', highPrice24h: 110, lowPrice24h: 90, volumeUSDT: 1000, reboundPercent: 1, isNew: true };
    const entries = [
      { ...common, id: 'double-reason', source: 'scanner', sourceLabel: 'Caídas', module: 'dips', kind: 'confirmation', episode: 'dips:confirmation', symbol: 'AAAUSDT', baseAsset: 'AAA', reasons: [{ code: 'confirmation', label: 'Entrada confirmada' }, { code: 'movement', label: 'Movimiento observado', detail: 'rango 0.80% en ~60 s' }], delivery: delivered },
      { ...common, id: 'muted-rapid', source: 'rapid-drop', sourceLabel: 'Caídas rápidas · Cripto', kind: 'rapid-drop', episode: 'rapid-drop:crypto', symbol: 'BBBUSDT', baseAsset: 'BBB', observedAt: ts - 1000, timestamp: ts - 1000, priceAtTrigger: 50, reasons: [{ code: 'rapid-drop', label: 'Caída rápida 2.30% en 3 min' }], delivery: { channels: { record: true, visual: true, audio: false, notification: false, vibration: false }, suppressedBy: ['muteAll', 'notificationsDisabled'], status: 'muted' } },
      { ...common, id: 'no-permission', source: 'rapid-rise', sourceLabel: 'Subidas rápidas · Cripto', kind: 'rapid-rise', episode: 'rapid-rise:crypto', symbol: 'CCCUSDT', baseAsset: 'CCC', observedAt: ts - 2000, timestamp: ts - 2000, reasons: [{ code: 'rapid-rise', label: 'Subida rápida 1.25% en 2 min' }], delivery: { channels: { record: true, visual: true, audio: false, notification: false, vibration: false }, suppressedBy: ['audioDisabled', 'permissionDenied'], status: 'no-permission' } },
      { ...common, id: 'old-pair', source: 'open-markets', sourceLabel: 'Mercados abiertos · Apertura', module: 'markets', kind: 'open-markets', episode: 'Apertura:confirmado', symbol: 'VERYOLDUSDT', baseAsset: 'VERYOLD', observedAt: ts - 3000, timestamp: ts - 3000, priceAtTrigger: 12.34, reasons: [{ code: 'open-markets', label: 'Apertura · confirmado' }], delivery: { channels: { record: true, visual: true, audio: false, notification: false, vibration: false }, suppressedBy: ['legacy'], status: 'log-only' } },
      { id: 'legacy-watch', kind: 'unusual', module: 'watch', symbol: 'BBBUSDT', baseAsset: 'BBB', quoteAsset: 'USDT', timestamp: ts - 5000, priceAtTrigger: 55, currentPrice: 56, dropPercent: -3, dropMetric: '24hChange', highPrice24h: 60, lowPrice24h: 50, volumeUSDT: 500, reboundPercent: 0, isNew: true },
    ];
    localStorage.setItem('binance_scanner_history', JSON.stringify(entries));
  }, { now });
  await page.goto('/');
  await openModule(page, 'Caídas');
  await expect(page.getByRole('button', { name: 'Seguir AAA', exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Historial de alertas', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Historial de Alarmas' });
  const cards = drawer.getByTestId('alert-card');
  await expect(cards).toHaveCount(5);

  const doubleCard = cards.filter({ hasText: 'Entrada confirmada' });
  await expect(doubleCard.getByTestId('alert-reason')).toHaveText(['Entrada confirmada', 'Movimiento observado']);
  await expect(doubleCard.getByTestId('alert-module')).toHaveText('Caídas');
  const expectedDate = await page.evaluate(ts => new Date(ts).toLocaleString('es-CL', { timeZone: 'America/Santiago' }), now - 60_000);
  await expect(doubleCard.getByTestId('alert-time')).toContainText(expectedDate);
  await expect(doubleCard.getByTestId('alert-delivery')).toContainText('Entregada');
  await expect(doubleCard).toContainText('Precio actual');
  await expect(doubleCard).not.toContainText('No disponible');

  const mutedCard = cards.filter({ hasText: 'Caída rápida 2.30%' });
  await expect(mutedCard.getByTestId('alert-delivery')).toContainText('Silenciada');
  await expect(mutedCard.getByTestId('alert-delivery')).toContainText('Audio: no');
  await expect(mutedCard.getByTestId('alert-module')).toHaveText('Caídas rápidas · Cripto');
  const noPermissionCard = cards.filter({ hasText: 'Subida rápida 1.25%' });
  await expect(noPermissionCard.getByTestId('alert-delivery')).toContainText('Sin permiso');
  const oldPairCard = cards.filter({ hasText: 'VERYOLD/USDT' });
  await expect(oldPairCard.getByTestId('alert-delivery')).toContainText('Solo registro');
  await expect(oldPairCard).toContainText('Precio al disparar');
  await expect(oldPairCard).toContainText('12.34');
  await expect(oldPairCard).toContainText('Instantánea del aviso');
  await expect(oldPairCard).toContainText('Par sin cotización actual');
  await expect(oldPairCard.getByRole('button', { name: /Ver Calculadora/ })).toHaveCount(0);
  const legacyCard = cards.filter({ hasText: 'Movimiento inusual' });
  await expect(legacyCard.getByTestId('alert-module')).toHaveText('Mi seguimiento');
  await expect(legacyCard.getByTestId('alert-delivery')).toContainText('Solo registro');
  await expect(legacyCard.getByTestId('alert-delivery')).toContainText('Historial anterior');

  await drawer.getByLabel('Filtrar historial por texto').fill('apertura');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('VERYOLD/USDT');
  await drawer.getByLabel('Filtrar historial por texto').fill('');
  await drawer.getByLabel('Filtrar historial por motivo').selectOption('rapid-drop');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Caída rápida');
  await drawer.getByLabel('Filtrar historial por motivo').selectOption('all');
  await expect(cards).toHaveCount(5);

  await drawer.getByRole('button', { name: 'Limpiar registro de alarmas', exact: true }).click();
  await expect(drawer.getByRole('alert')).toContainText('¿Borrar las 5 alertas guardadas?');
  await drawer.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(cards).toHaveCount(5);
  await drawer.getByRole('button', { name: 'Limpiar registro de alarmas', exact: true }).click();
  await drawer.getByRole('button', { name: 'Confirmar limpieza', exact: true }).click();
  await expect(drawer).toContainText('No hay alertas registradas todavía');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').length)).toBe(0);
});

test('D05 una caída rápida silenciada queda en el historial como Silenciada y suma no leídas', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.install({ time: new Date('2026-09-29T13:30:00Z') });
  const { update, errors } = await fixture(page, { live: true });
  await page.goto('/');
  await page.getByRole('tab', { name: /^Caídas/ }).click();
  await openMonitors(page);
  const alerts = page.getByRole('region', { name: 'Caídas rápidas Cripto' });
  await expect(alerts).toBeVisible();
  await alerts.getByRole('spinbutton', { name: 'Alertar desde caídas rápidas Cripto' }).fill('1');
  await page.getByRole('button', { name: 'Silenciar todas las alertas', exact: true }).click();
  await page.clock.fastForward(1000);
  await update('98.8', '-9');
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('binance_scanner_history') || '[]').some((entry: any) => entry.source === 'rapid-drop'))).toBe(true);
  await expect(page.getByTestId('history-unread')).toBeVisible();
  await page.getByRole('button', { name: 'Historial de alertas', exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Historial de Alarmas' });
  const card = drawer.getByTestId('alert-card').filter({ hasText: 'Caída rápida' }).first();
  await expect(card).toBeVisible();
  await expect(card.getByTestId('alert-module')).toContainText('Caídas rápidas · Cripto');
  await expect(card.getByTestId('alert-delivery')).toContainText('Silenciada');
  await expect(page.getByTestId('history-unread')).toHaveCount(0);
  expect(errors).toEqual([]);
});
