import { test, expect, type Request } from '@playwright/test';

type KlineRecord = { phase: string; symbol: string; interval: string; url: string; cancelled: boolean };

test('crypto modules exclude known and newly catalogued bStocks, including starred rows', async ({ page }, testInfo) => {
  test.setTimeout(180000);
  const symbols = ['AAAUSDT', 'COINBUSDT', 'TOKENXUSDT'];
  const bStocks = ['COINBUSDT', 'TOKENXUSDT'];
  const cryptoPhases = ['Caídas', 'Subidas', 'Oportunidades'];
  const initialPhase = 'inicio: Mercados abiertos';
  const klines: KlineRecord[] = [];
  const pending = new Map<Request, KlineRecord>();
  const errors: string[] = [];
  let phase = initialPhase;
  page.on('request', request => {
    const url = new URL(request.url());
    if (!url.pathname.endsWith('klines')) return;
    const record: KlineRecord = {
      phase,
      symbol: url.searchParams.get('symbol') ?? '',
      interval: url.searchParams.get('interval') ?? '',
      url: url.href,
      cancelled: false,
    };
    klines.push(record);
    pending.set(request, record);
  });
  page.on('requestfailed', request => {
    const record = pending.get(request);
    if (record) record.cancelled = true;
    pending.delete(request);
  });
  page.on('requestfinished', request => pending.delete(request));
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
  await page.addInitScript(() => localStorage.setItem('binance_scanner_pins', JSON.stringify(['COINBUSDT', 'TOKENXUSDT'])));
  await page.goto('/');
  // Mercados abiertos es la pantalla inicial y sí consulta velas de bStocks.
  await expect(page.getByRole('table', { name: 'Tabla Rebotes', exact: true })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect.poll(() => klines.filter(k => k.phase === initialPhase && bStocks.includes(k.symbol)).length).toBeGreaterThan(0);
  for (const name of ['Caídas', 'Subidas', 'Oportunidades']) {
    phase = name;
    await page.getByRole('tab', { name: new RegExp(`^${name} `) }).click();
    await expect(page.getByText(/Analizados: 1\/1 · Fallidos: 0/)).toBeVisible({ timeout: 60000 });
    await expect(page.getByRole('button', { name: 'COINB', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'TOKENX', exact: true })).toHaveCount(0);
  }
  phase = 'bStocks';
  const initialBStocks = klines.filter(k => k.phase === initialPhase && bStocks.includes(k.symbol));
  const cryptoBStocks = klines.filter(k => cryptoPhases.includes(k.phase) && bStocks.includes(k.symbol));
  const cancelled = klines.filter(k => k.cancelled);
  await testInfo.attach('kline-phases.json', {
    body: JSON.stringify({ initialBStocks: initialBStocks.length, cryptoBStocks, cancelled: cancelled.map(k => ({ phase: k.phase, symbol: k.symbol, interval: k.interval })), klines }, null, 2),
    contentType: 'application/json',
  });
  expect(initialBStocks.length, 'Mercados abiertos debe consultar velas de bStocks al arrancar').toBeGreaterThan(0);
  expect(cryptoBStocks, 'Caídas, Subidas y Oportunidades no deben iniciar velas de bStocks').toEqual([]);
  await page.getByRole('tab', { name: /^bStocks / }).click();
  await expect(page.getByRole('table', { name: 'Tabla de bStocks', exact: true })).toContainText('TOKENX', { timeout: 60000 });
  expect(errors).toEqual([]);
});
