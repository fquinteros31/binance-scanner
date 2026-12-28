import { test, expect } from '@playwright/test';

type KlineRecord = { phase: string; symbol: string; interval: string; url: string; cancelled: boolean };

test('crypto modules exclude known and newly catalogued bStocks, including starred rows', async ({ page }, testInfo) => {
  test.setTimeout(180000);
  const symbols = ['AAAUSDT', 'COINBUSDT', 'TOKENXUSDT'];
  const bStocks = ['COINBUSDT', 'TOKENXUSDT'];
  const cryptoPhases = ['Caídas', 'Subidas', 'Oportunidades'];
  const initialPhase = 'Mercados abiertos';
  const errors: string[] = [];
  // La fase se toma de la pestaña activa en el momento exacto de cada fetch, no de un
  // marcador de la prueba que pueda solaparse con el cambio de pantalla.
  await page.addInitScript(() => {
    const store = window as unknown as { __klineCalls: KlineRecord[] };
    store.__klineCalls = [];
    const originalFetch = window.fetch;
    window.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
      let record: KlineRecord | undefined;
      try {
        const input = args[0];
        const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const url = new URL(raw, location.href);
        if (url.pathname.endsWith('klines')) {
          const active = document.querySelector('[role="tab"][aria-selected="true"] strong')?.textContent?.trim() || document.title;
          record = {
            phase: active,
            symbol: url.searchParams.get('symbol') ?? '',
            interval: url.searchParams.get('interval') ?? '',
            url: url.href,
            cancelled: false,
          };
          store.__klineCalls.push(record);
        }
      } catch { /* Una URL no analizable no es una petición de velas. */ }
      const pending = originalFetch.apply(this, args);
      if (record) pending.then(() => {}, () => { record!.cancelled = true; });
      return pending;
    };
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.routeWebSocket(/binance\.vision/, socket => socket.close());
  await page.route('https://www.binance.com/bapi/**', route => route.fulfill({ json: { code: '000000', data: [{ type: 3, cs: 'TOKENXUSDT', ticker: 'TOKENX', chainId: '56' }] } }));
  await page.route('https://data-api.binance.vision/api/v3/**', async route => {
    const url = new URL(route.request().url());
    const now = await page.evaluate(() => Date.now());
    if (url.pathname.endsWith('exchangeInfo')) return route.fulfill({ json: { symbols: [...symbols, 'BTCUSDT'].map(symbol => ({ symbol, baseAsset: symbol.slice(0, -4), quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true })) } });
    if (url.pathname.endsWith('24hr')) return route.fulfill({ json: symbols.map(symbol => ({ symbol, lastPrice: '100', openPrice: '110', highPrice: '115', lowPrice: '95', priceChangePercent: '-10', quoteVolume: '2000000', volume: '20000', closeTime: now, count: 100 })) });
    if (url.pathname.endsWith('klines')) {
      const size = url.searchParams.get('interval') === '1d' ? 86400000 : url.searchParams.get('interval') === '1h' ? 3600000 : url.searchParams.get('interval') === '1m' ? 60000 : 300000;
      const count = Math.min(1000, Math.max(0, Number(url.searchParams.get('limit')) || 0)), end = Math.floor(now / size) * size;
      return route.fulfill({ json: Array.from({ length: count }, (_, i) => { const at = end - (count - i - 1) * size; return [at, '100', '101', '99', '100', '10', at + size - 1, '1000', 1, '5', '500', '0']; }) });
    }
    return route.fulfill({ json: [] });
  });
  const klineCalls = () => page.evaluate(() => (window as unknown as { __klineCalls: KlineRecord[] }).__klineCalls);
  await page.addInitScript(() => localStorage.setItem('binance_scanner_pins', JSON.stringify(['COINBUSDT', 'TOKENXUSDT'])));
  await page.goto('/');
  // Mercados abiertos es la pantalla inicial y sí consulta velas de bStocks.
  await expect(page.getByRole('table', { name: 'Tabla Rebotes', exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect.poll(async () => (await klineCalls()).filter(k => k.phase === initialPhase && bStocks.includes(k.symbol)).length).toBeGreaterThan(0);
  for (const name of ['Caídas', 'Subidas', 'Oportunidades']) {
    const tab = page.getByRole('tab', { name: new RegExp(`^${name} `) });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText(/Analizados: 1\/1 · Fallidos: 0/)).toBeVisible({ timeout: 60000 });
    await expect(page.getByRole('button', { name: 'COINB', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'TOKENX', exact: true })).toHaveCount(0);
  }
  const bStocksTab = page.getByRole('tab', { name: /^bStocks / });
  await bStocksTab.click();
  await expect(bStocksTab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('table', { name: 'Tabla de bStocks', exact: true })).toContainText('TOKENX', { timeout: 60000 });
  await expect.poll(async () => (await klineCalls()).some(k => k.phase === 'bStocks' && bStocks.includes(k.symbol))).toBe(true);
  const klines = await klineCalls();
  const initialBStocks = klines.filter(k => k.phase === initialPhase && bStocks.includes(k.symbol));
  const cryptoBStocks = klines.filter(k => cryptoPhases.includes(k.phase) && bStocks.includes(k.symbol));
  const cancelled = klines.filter(k => k.cancelled);
  const phaseCounts = klines.reduce<Record<string, number>>((counts, k) => { counts[k.phase] = (counts[k.phase] ?? 0) + 1; return counts; }, {});
  await testInfo.attach('kline-phases.json', {
    body: JSON.stringify({ initialBStocks: initialBStocks.length, cryptoBStocks, phaseCounts, cancelled: cancelled.map(k => ({ phase: k.phase, symbol: k.symbol, interval: k.interval })), klines }, null, 2),
    contentType: 'application/json',
  });
  expect(initialBStocks.length, 'Mercados abiertos debe consultar velas de bStocks al arrancar').toBeGreaterThan(0);
  expect(cryptoBStocks, 'Caídas, Subidas y Oportunidades no deben iniciar velas de bStocks').toEqual([]);
  expect(klines.some(k => k.phase === 'bStocks' && bStocks.includes(k.symbol)), 'bStocks debe consultar velas al activarse').toBe(true);
  expect(errors).toEqual([]);
});
