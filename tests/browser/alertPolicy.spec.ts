import { test, expect, type Page } from '@playwright/test';
import { fixture, observeAudio } from './fixtures/scanner';
import { openMonitors } from './fixtures/navigation';

async function installSpies(page: Page) {
  await observeAudio(page);
  await page.addInitScript(() => {
    const w = window as any;
    w.__notifications = []; w.__vibrations = []; w.__permissionRequests = 0;
    class SpyNotification {
      static permission = 'granted';
      static requestPermission = async () => { w.__permissionRequests++; return 'granted'; };
      onclick: (() => void) | null = null;
      constructor(title: string, options?: NotificationOptions) { w.__notifications.push({ title, options }); }
      close() {}
    }
    Object.defineProperty(window, 'Notification', { configurable: true, writable: true, value: SpyNotification });
    try { Object.defineProperty(navigator, 'vibrate', { configurable: true, value: (pattern: unknown) => { w.__vibrations.push(pattern); return true; } }); } catch { /* opcional */ }
  });
  await page.addInitScript(() => localStorage.setItem('binance_scanner_notifications', JSON.stringify({ browserPushEnabled: true, vibrateMobile: true, notifyOnNewDip: true, notifyOnRebound: false, minDropForPush: -10 })));
}
const counts = (page: Page) => page.evaluate(() => ({
  audio: (window as any).__alarmOscillators as number,
  notifications: ((window as any).__notifications as unknown[]).length,
  vibrations: ((window as any).__vibrations as unknown[]).filter(pattern => pattern !== 0 && !(Array.isArray(pattern) && pattern.every(value => value === 0))).length,
  permissionRequests: (window as any).__permissionRequests as number,
}));

test('D01: caída rápida bajo silencio conserva el evento visual y al reactivar no reproduce la cola vieja', async ({ page }) => {
  test.setTimeout(90000);
  await installSpies(page);
  await page.clock.install({ time: new Date('2026-09-29T13:30:00Z') });
  const { update, errors } = await fixture(page, { live: true });
  await page.goto('/');
  await page.getByRole('tab', { name: /^Caídas/ }).click();
  await openMonitors(page);
  const alerts = page.getByRole('region', { name: 'Caídas rápidas Cripto' });
  await expect(alerts).toBeVisible();
  await alerts.getByRole('spinbutton', { name: 'Alertar desde caídas rápidas Cripto' }).fill('1');
  const mute = page.getByRole('button', { name: 'Silenciar todas las alertas', exact: true });
  await expect(mute).toHaveAttribute('aria-pressed', 'false');
  await mute.click();
  const unmute = page.getByRole('button', { name: 'Reactivar alertas', exact: true });
  await expect(unmute).toHaveAttribute('aria-pressed', 'true');
  await page.clock.fastForward(1000);
  await update('98.8', '-9');
  await expect(alerts.getByText(/cayó 1\.20%/)).toBeVisible({ timeout: 15000 });
  const muted = await counts(page);
  expect(muted).toEqual({ audio: 0, notifications: 0, vibrations: 0, permissionRequests: 0 });

  await unmute.click();
  await expect(page.getByRole('button', { name: 'Silenciar todas las alertas', exact: true })).toHaveAttribute('aria-pressed', 'false');
  expect(await counts(page)).toEqual(muted);
  await page.clock.fastForward(31000);
  await page.clock.fastForward(1);
  await update('97.7', '-10');
  await page.clock.runFor(12000);
  await expect(alerts.getByText(/cayó 2\.30%/)).toBeVisible({ timeout: 15000 });
  const live = await counts(page);
  expect(live.audio).toBeGreaterThan(0);
  expect(live.notifications).toBe(1);
  expect(live.vibrations).toBe(1);
  expect(live.permissionRequests).toBe(0);
  expect(errors).toEqual([]);
});

test('D01: alerta de apertura bajo silencio no suena ni notifica; al reactivar solo entrega lo nuevo', async ({ page }) => {
  test.setTimeout(120000);
  await installSpies(page);
  await page.clock.install({ time: new Date('2026-09-29T14:35:00Z') });
  const { errors } = await fixture(page, { live: true });
  const sessionStart = Date.parse('2026-09-29T14:30:00Z');
  const headers = { 'Access-Control-Allow-Origin': '*' };
  await page.route('https://www.binance.com/bapi/**', route => route.fulfill({ headers, json: { code: '000000', data: [{ type: 3, cs: 'MSTRBUSDT', ticker: 'MSTR', chainId: '56' }] } }));
  await page.route('https://data-api.binance.vision/api/v3/**', async route => {
    const url = new URL(route.request().url());
    const now = await page.evaluate(() => Date.now());
    if (url.pathname.endsWith('exchangeInfo')) return route.fulfill({ headers, json: { symbols: [{ symbol: 'MSTRBUSDT', baseAsset: 'MSTR', quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true }] } });
    if (url.pathname.endsWith('24hr')) return route.fulfill({ headers, json: [{ symbol: 'MSTRBUSDT', lastPrice: '100', openPrice: '100', highPrice: '104', lowPrice: '99', priceChangePercent: '0', quoteVolume: '1000000', volume: '10000', closeTime: now, count: 100 }] });
    if (url.pathname.endsWith('klines')) {
      if (url.searchParams.get('interval') !== '1m') return route.fulfill({ headers, json: [] });
      const start = Number(url.searchParams.get('startTime')), end = Number(url.searchParams.get('endTime'));
      const bars = [];
      for (let at = Math.max(start, sessionStart); at <= end && at - sessionStart <= 10 * 60_000; at += 60_000) {
        const minutes = (at - sessionStart) / 60_000;
        let high = 100.3, low = 99.9, close = 100;
        if (minutes === 5 && now >= Date.parse('2026-09-29T14:35:20Z')) { high = 100.9; close = 100.9; low = 100; }
        if (minutes === 6 && now >= Date.parse('2026-09-29T14:36:00Z')) { high = 103.1; close = 102.9; low = 100; }
        bars.push([at, '100', String(high), String(low), String(close), '10', at + 59_999, '1000', 1, '5', '500', '0']);
      }
      return route.fulfill({ headers, json: bars });
    }
    return route.fulfill({ headers, json: [] });
  });
  await page.goto('/');
  await page.getByRole('tab', { name: /Mercados abiertos/ }).click();
  await page.getByRole('tab', { name: /Apertura.*11:30/ }).click();
  const opening = page.getByRole('table', { name: 'Tabla Apertura 11:30' });
  await expect(opening.locator('tbody tr')).toHaveCount(1, { timeout: 30000 });
  await expect(opening.locator('tbody tr')).toContainText('MSTRBUSDT');
  await expect(opening.locator('tbody tr')).toContainText('ESPERANDO');
  await page.getByRole('checkbox', { name: 'Sonido extensión +2%', exact: true }).check();
  await page.getByRole('button', { name: 'Activar alertas de sonido', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Test sonido', exact: true })).toBeVisible();
  const beforeMute = await counts(page);
  await page.getByRole('button', { name: 'Silenciar todas las alertas', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reactivar alertas', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const mutedCounts = await counts(page);

  await page.clock.runFor(20_000);
  await expect(page.getByText(/MSTRBUSDT · IMPULSO CONFIRMADO/)).toBeVisible({ timeout: 20000 });
  const afterMutedOpening = await counts(page);
  expect(afterMutedOpening.audio).toBe(mutedCounts.audio);
  expect(afterMutedOpening.notifications).toBe(beforeMute.notifications);
  expect(afterMutedOpening.vibrations).toBe(beforeMute.vibrations);

  await page.getByRole('button', { name: 'Reactivar alertas', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Silenciar todas las alertas', exact: true })).toHaveAttribute('aria-pressed', 'false');
  expect(await counts(page)).toEqual(afterMutedOpening);
  await page.clock.runFor(20_000);
  await page.waitForTimeout(150);
  expect((await counts(page)).notifications).toBe(afterMutedOpening.notifications);
  await page.clock.runFor(20_000);
  await expect(page.getByText(/MSTRBUSDT · EXTENSION FUERTE/)).toBeVisible({ timeout: 20000 });
  const live = await counts(page);
  expect(live.audio).toBeGreaterThan(afterMutedOpening.audio);
  expect(live.notifications).toBe(afterMutedOpening.notifications + 1);
  expect(live.vibrations).toBe(afterMutedOpening.vibrations + 1);
  expect(errors).toEqual([]);
});
