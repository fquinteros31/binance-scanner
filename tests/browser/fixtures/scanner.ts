import type { Page } from '@playwright/test';

export const DAY = 86_400_000;
export const MAX_KLINE_PAGE = 1000;
export const MAX_REPEATED_KLINE_REQUESTS = 10;
export const fixtureDiagnostics: string[] = [];
export const symbols = ['AAAUSDT', 'BBBUSDT', 'CCCUSDT'];
const quoteSymbols = ['UUSDT', 'USDCUSDT', 'EURUSDT', 'BTTCUSDT', 'XUSDUSDT', 'BFUSDUSDT', 'KGSTUSDT'];

export type CatalogEntry = string | { symbol: string; baseAsset?: string; quoteAsset?: string; status?: string; isSpotTradingAllowed?: boolean };
export type ScannerFixtureOptions = {
  fail?: boolean;
  failEndpoints?: Record<string, number>;
  delay?: { endpoint?: string; symbol?: string; interval?: string; ms?: number; times?: number };
  delayFirstCandles?: boolean;
  live?: boolean;
  recovering?: boolean;
  initialPrice?: string;
  riseBase?: boolean;
  priorTrend?: 'rise' | 'fall' | 'range';
  maxRepeatedKlines?: number;
  clock?: Date | number | string | { time: Date | number | string; fixed?: boolean };
  pairCount?: number;
  catalog?: CatalogEntry[];
  rateLimit?: { endpoint?: string; responses: Array<{ status: 418 | 429; retryAfter?: number }> };
  customKlines?: (url: URL, bars: Array<Array<string | number>>) => Array<Array<string | number>>;
  now?: () => number;
};

export async function observeAudio(page: Page) {
  await page.addInitScript(() => {
    (window as any).__alarmOscillators = 0;
    const original = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      (window as any).__alarmOscillators++;
      return original.call(this);
    };
  });
}

// Aísla los detectores rápidos para que una prueba de movimiento/inusuales pueda
// atribuir cada entrega de audio a su propio detector.
export async function isolateRapidAlerts(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('binance_scanner_rapid_drops_v2', JSON.stringify({ crypto: { enabled: false }, bstocks: { enabled: false } }));
    localStorage.setItem('binance_scanner_rapid_rises_v1', JSON.stringify({ crypto: { enabled: false }, bstocks: { enabled: false } }));
  });
}

export async function audioDeliveries(page: Page) {
  return page.evaluate(async () => {
    const modulePath = '/src/utils/audio.ts';
    const audio = await import(modulePath);
    return Number(audio.alertSoundDeliveries());
  });
}

const intervalSize = (interval: string) => interval === '1d' ? DAY : interval === '1h' ? 3_600_000 : interval === '1m' ? 60_000 : 300_000;
export function rawCandles(symbol: string, interval: string, limit: number, observedAt = Date.now(), range?: { start: number; end: number }) {
  const size = intervalSize(interval);
  const pageSize = Math.min(MAX_KLINE_PAGE, Math.max(1, Number.isFinite(limit) ? Math.floor(limit) : 500));
  const count = range
    ? Math.min(MAX_KLINE_PAGE, Math.max(0, Math.floor((range.end - range.start) / size) + 1))
    : interval === '1d' && symbol === 'CCCUSDT' ? Math.min(MAX_KLINE_PAGE, 110) : pageSize;
  const end = Math.floor(observedAt / size) * size;
  return Array.from({ length: count }, (_, i) => {
    const time = range ? range.start + i * size : end - (count - 1 - i) * size;
    const price = interval === '1d' ? 110 : symbol === 'BBBUSDT' ? 120 : symbol === 'CCCUSDT' ? 105 : 100;
    return [time, String(price), String(price + 1), interval === '1d' ? '100' : String(price - 1), String(price), '10', time + size - 1, '1000', 10, '5', '500', '0'];
  });
}

type KlineBar = Array<string | number>;
type KlineRequestLog = { symbol: string; interval: string; start: number | null; end: number | null; limit: number | null; count: number; repeat: number };
function parseKlineRequest(url: URL, observedAt: number):
  | { error: string; summary: string }
  | { bars: KlineBar[]; key: string; summary: string; log: Omit<KlineRequestLog, 'repeat'> } {
  const symbol = url.searchParams.get('symbol') ?? '';
  const interval = url.searchParams.get('interval') ?? '';
  const readBound = (name: 'startTime' | 'endTime') => {
    if (!url.searchParams.has(name)) return { present: false, raw: null as string | null, value: null as number | null, valid: true };
    const raw = url.searchParams.get(name) ?? '';
    const parsed = Number(raw);
    return { present: true, raw, value: Number.isFinite(parsed) ? parsed : null, valid: raw !== '' && Number.isFinite(parsed) };
  };
  const start = readBound('startTime'), end = readBound('endTime');
  const limitPresent = url.searchParams.has('limit');
  const limitRaw = url.searchParams.get('limit');
  const limitNumber = limitPresent ? Number(limitRaw) : null;
  const limitValid = !limitPresent || (limitRaw !== null && limitRaw !== '' && Number.isFinite(limitNumber) && limitNumber > 0);
  const summary = `símbolo=${symbol || '(vacío)'} intervalo=${interval || '(vacío)'} inicio=${start.raw ?? '—'} fin=${end.raw ?? '—'} limit=${limitRaw ?? '—'}`;
  if (!symbol || !interval) return { error: `Solicitud de velas sin símbolo o intervalo: ${summary}`, summary };
  if (!start.valid || !end.valid || !limitValid) return { error: `Solicitud de velas con parámetro no finito o inválido: ${summary}`, summary };
  const limit = limitPresent ? Math.min(MAX_KLINE_PAGE, Math.floor(limitNumber!)) : 500;
  const range = start.present && end.present ? { start: start.value!, end: end.value! } : undefined;
  const bars = range ? rawCandles(symbol, interval, limit, observedAt, range) : rawCandles(symbol, interval, limit, observedAt);
  const key = `${symbol}|${interval}|${start.raw ?? '-'}|${end.raw ?? '-'}|${limitRaw ?? '-'}`;
  return { bars, key, summary, log: { symbol, interval, start: start.value, end: end.value, limit: limitPresent ? limit : null, count: bars.length } };
}

function pairUniverse(pairCount: number) {
  const count = Math.max(1, Math.min(300, Math.floor(Number.isFinite(pairCount) ? pairCount : symbols.length)));
  const list = symbols.slice(0, Math.min(count, symbols.length));
  for (let index = symbols.length + 1; list.length < count; index++) list.push(`PAIR${index}USDT`);
  return list;
}

function matchesEndpoint(url: URL, endpoint: string) {
  if (endpoint === 'all') return true;
  return url.pathname.endsWith(endpoint.startsWith('/') ? endpoint : `/${endpoint}`);
}

// Genera un evento real del flujo !miniTicker@arr: la apertura se deriva del
// precio y del cambio pedido, y máximo/mínimo siempre incluyen apertura y cierre.
function miniTicker(symbol: string, price: string, change: string, floorHigh: number, floorLow: number, volume: string, quoteVolume: string, E: number) {
  const close = Number(price), percent = Number(change);
  if (!Number.isFinite(close) || close <= 0) throw new Error(`Precio inválido para ${symbol}: ${price}`);
  if (!Number.isFinite(percent) || percent <= -100) throw new Error(`Cambio porcentual imposible para ${symbol}: ${change}`);
  const open = close / (1 + percent / 100);
  if (!Number.isFinite(open) || open <= 0) throw new Error(`Apertura inválida para ${symbol}`);
  return {
    e: '24hrMiniTicker', E, s: symbol,
    o: String(open), c: String(close),
    h: String(Math.max(floorHigh, open, close)), l: String(Math.min(floorLow, open, close)),
    v: volume, q: quoteVolume,
  };
}

export async function fixture(page: Page, options: ScannerFixtureOptions = {}) {
  if (options.clock !== undefined) {
    const clock = typeof options.clock === 'object' && !(options.clock instanceof Date) ? options.clock : { time: options.clock };
    await page.clock.install({ time: new Date(clock.time) });
    if ('fixed' in clock && clock.fixed) await page.clock.setFixedTime(new Date(clock.time));
  }
  const calls: URL[] = [], errors: string[] = [], localApiCalls: string[] = [], unexpectedRequests: string[] = [], klines: KlineRequestLog[] = [];
  const inFlightApi = new Set<unknown>();
  const isExternalApi = (url: string) => url.startsWith('https://data-api.binance.vision/api/v3/') || url.startsWith('https://www.binance.com/bapi/');
  page.on('request', request => { if (isExternalApi(request.url())) inFlightApi.add(request); });
  page.on('requestfinished', request => inFlightApi.delete(request));
  page.on('requestfailed', request => inFlightApi.delete(request));
  const repeatedKlines = new Map<string, number>();
  const maxRepeatedKlines = options.maxRepeatedKlines ?? MAX_REPEATED_KLINE_REQUESTS;
  const pairs = pairUniverse(options.pairCount ?? symbols.length);
  const catalogSymbols = options.catalog
    ? options.catalog.map(entry => typeof entry === 'string'
      ? { symbol: entry, baseAsset: entry.replace(/USDT$/, ''), quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true }
      : { symbol: entry.symbol, baseAsset: entry.baseAsset ?? entry.symbol.replace(/USDT$/, ''), quoteAsset: entry.quoteAsset ?? 'USDT', status: entry.status ?? 'TRADING', isSpotTradingAllowed: entry.isSpotTradingAllowed ?? true })
    : [...pairs, ...quoteSymbols].map(symbol => ({ symbol, baseAsset: symbol.slice(0, -4), quoteAsset: 'USDT', status: 'TRADING', isSpotTradingAllowed: true }));
  let delayed = false, releaseDelayed: (() => void) | undefined;
  let configuredDelayRemaining = options.delay ? (options.delay.times ?? 1) : 0;
  const sockets: Array<{ send: (data: string) => void; close: () => void }> = [];
  let offline = false;
  const send = (data: string) => { for (const socket of sockets) try { socket.send(data); } catch { /* closed socket */ } };
  let firstPrice = options.initialPrice ?? '100', firstChange = '-8';
  const firstVolume = options.riseBase ? '180000' : '3000000';
  const patches = new Map<string, Record<string, string>>();
  const omitted = new Set<string>();
  let socketOpened = 0, socketClosed = 0, socketPeak = 0;
  const activeSockets = new Set<unknown>();
  const socketUrls: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.url().startsWith('http://localhost:3000/api/')) localApiCalls.push(request.url()); });
  await page.routeWebSocket(/binance\.vision/, socket => {
    socketOpened++; socketUrls.push('wss://data-stream.binance.vision:443/ws/!miniTicker@arr');
    if (options.live && !offline) {
      sockets.push(socket); activeSockets.add(socket); socketPeak = Math.max(socketPeak, activeSockets.size);
      socket.onClose(() => { if (activeSockets.delete(socket)) socketClosed++; });
    } else {
      socketClosed++; void socket.close();
    }
  });
  await page.route('https://www.binance.com/bapi/**', route => {
    const failure = options.failEndpoints?.bapi ?? options.failEndpoints?.catalog;
    if (failure) return route.fulfill({ status: failure, headers: { 'Access-Control-Allow-Origin': '*' }, json: { msg: 'Unavailable' } });
    return route.fulfill({ json: { code: '000000', data: [{ type: 3, cs: 'COINBUSDT', ticker: 'COIN' }] } });
  });
  await page.route('https://data-api.binance.vision/api/v3/**', async route => {
    const url = new URL(route.request().url()); calls.push(url);
    const failure = options.fail && url.pathname.endsWith('/klines') ? 503 : Object.entries(options.failEndpoints ?? {}).find(([endpoint]) => matchesEndpoint(url, endpoint))?.[1];
    if (failure) return route.fulfill({ status: failure, headers: { 'Access-Control-Allow-Origin': '*' }, json: { msg: 'Unavailable' } });
    if (options.rateLimit && matchesEndpoint(url, options.rateLimit.endpoint ?? '/ticker/24hr') && options.rateLimit.responses.length) {
      const limit = options.rateLimit.responses.shift()!;
      return route.fulfill({
        status: limit.status,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Expose-Headers': 'Retry-After',
          ...(limit.retryAfter === undefined ? {} : { 'Retry-After': String(limit.retryAfter) }),
        },
        json: { code: limit.status, msg: 'Rate limit' },
      });
    }
    if (options.delay && configuredDelayRemaining > 0
      && (!options.delay.endpoint || matchesEndpoint(url, options.delay.endpoint))
      && (!options.delay.symbol || url.searchParams.get('symbol') === options.delay.symbol)
      && (!options.delay.interval || url.searchParams.get('interval') === options.delay.interval)) {
      configuredDelayRemaining--;
      await new Promise<void>(resolve => setTimeout(resolve, options.delay?.ms ?? 500));
    }
    let observedAt: number;
    try { observedAt = options.now ? options.now() : await page.evaluate(() => Date.now()); }
    catch (error) {
      const message = String(error);
      if (!message.includes('Execution context was destroyed') && !message.includes('Target page, context or browser has been closed')) throw error;
      // Reloading or closing the page cancels in-flight fixture requests with it.
      await route.abort().catch(() => {}); return;
    }
    const fulfill = (data: unknown) => route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: data });
    if (url.pathname.endsWith('/exchangeInfo')) return fulfill({ symbols: catalogSymbols });
    if (url.pathname.endsWith('/ticker/bookTicker')) return fulfill(pairs.map(symbol => ({ symbol, bidPrice: '99.99', bidQty: '100', askPrice: '100.01', askQty: '100' })));
    if (url.pathname.endsWith('/ticker/24hr')) return fulfill([
      ...(pairs.includes('AAAUSDT') ? [{ symbol: 'AAAUSDT', lastPrice: firstPrice, openPrice: '109', highPrice: '120', lowPrice: String(Math.min(100, Number(firstPrice))), priceChangePercent: firstChange, quoteVolume: firstVolume, volume: '30000', closeTime: observedAt, count: 100 }] : []),
      ...(pairs.includes('BBBUSDT') ? [{ symbol: 'BBBUSDT', lastPrice: '120', openPrice: '105', highPrice: '125', lowPrice: '110', priceChangePercent: '12', quoteVolume: '2000000', volume: '20000', closeTime: observedAt, count: 100 }] : []),
      ...(pairs.includes('CCCUSDT') ? [{ symbol: 'CCCUSDT', lastPrice: '105', openPrice: '104', highPrice: '108', lowPrice: '103', priceChangePercent: '1', quoteVolume: '1000000', volume: '10000', closeTime: observedAt, count: 100 }] : []),
      ...pairs.filter(symbol => !symbols.includes(symbol)).map(symbol => ({ symbol, lastPrice: firstPrice, openPrice: '109', highPrice: '120', lowPrice: String(Math.min(100, Number(firstPrice))), priceChangePercent: firstChange, quoteVolume: firstVolume, volume: '30000', closeTime: observedAt, count: 100 })),
      ...quoteSymbols.map(symbol => ({ symbol, lastPrice: '100', openPrice: '109', highPrice: '120', lowPrice: '100', priceChangePercent: '-8', quoteVolume: '3000000', volume: '30000', closeTime: observedAt, count: 100 })),
    ].filter(t => !omitted.has(t.symbol)).map(t => ({ ...t, ...patches.get(t.symbol) })));
    if (url.pathname.endsWith('/klines')) {
      const parsed = parseKlineRequest(url, observedAt);
      if ('error' in parsed) {
        fixtureDiagnostics.push(parsed.error);
        return route.fulfill({ status: 400, headers: { 'Access-Control-Allow-Origin': '*' }, json: { msg: parsed.error } });
      }
      const repeat = (repeatedKlines.get(parsed.key) ?? 0) + 1;
      repeatedKlines.set(parsed.key, repeat);
      klines.push({ ...parsed.log, repeat });
      if (process.env.SCANNER_FIXTURE_LOG === '1') console.log(`[klines] #${repeat} ${parsed.summary} cantidad=${parsed.log.count}`);
      if (repeat > maxRepeatedKlines) {
        const diagnostic = `Solicitud de velas repetida ${repeat} veces (máximo ${maxRepeatedKlines}): ${parsed.summary}`;
        fixtureDiagnostics.push(diagnostic);
        return route.fulfill({ status: 500, headers: { 'Access-Control-Allow-Origin': '*' }, json: { msg: diagnostic } });
      }
      if (options.delayFirstCandles && !delayed && url.searchParams.get('symbol') === 'AAAUSDT' && url.searchParams.get('interval') === '5m') {
        delayed = true;
        await new Promise<void>(resolve => { releaseDelayed = resolve; });
      }
      let bars = parsed.bars;
      const symbol = url.searchParams.get('symbol') ?? '', interval = url.searchParams.get('interval') ?? '';
      if (options.riseBase && ['AAAUSDT', 'BBBUSDT'].includes(symbol) && interval === '1m') {
        for (const bar of bars) { bar[2] = String(Number(bar[1]) + 0.25); bar[3] = String(Number(bar[1]) - 0.2); }
      }
      if (options.priorTrend && symbol === 'AAAUSDT' && interval === '5m') {
        for (let i = 0; i <= 12; i++) {
          const price = options.priorTrend === 'rise' ? 80 + i * 20 / 12 : options.priorTrend === 'fall' ? 102.4 - i * 0.2 : 100;
          const bar = bars[bars.length - 15 + i];
          bar[1] = bar[4] = String(price); bar[2] = String(price + 1); bar[3] = String(price - 1);
        }
      }
      if (options.recovering && symbol === 'AAAUSDT' && interval === '5m') {
        for (let i = 0; i < 3; i++) {
          const bar = bars[bars.length - 4 + i];
          if (!bar) continue;
          bar[2] = String([100.6, 100.8, 101.8][i]);
          bar[3] = String(99.1 + i * 0.1);
          bar[4] = String([100.2, 100.4, 101.5][i]);
          bar[7] = i === 2 ? '1500' : '1000';
          bar[10] = i === 2 ? '975' : '650';
        }
      }
      if (options.customKlines) bars = options.customKlines(url, bars);
      return fulfill(bars).catch(() => {});
    }
    unexpectedRequests.push(url.href);
    fixtureDiagnostics.push(`Solicitud API inesperada: ${url.pathname}${url.search}`);
    return route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, json: { msg: 'Endpoint no simulado' } });
  });
  return {
    calls, errors, localApiCalls, unexpectedRequests, klines,
    pendingRequests: () => inFlightApi.size,
    sockets: {
      get opened() { return socketOpened; },
      get closed() { return socketClosed; },
      get active() { return activeSockets.size; },
      get peak() { return socketPeak; },
      urls: socketUrls,
    },
    isDelayed: () => delayed,
    releaseDelayed: () => releaseDelayed?.(),
    omit: (symbol: string) => omitted.add(symbol),
    updateOther: async (symbol: string, price: string, change: string) => {
      const quote = miniTicker(symbol, price, change, 130, 90, '20000', '2000000', options.now ? options.now() : await page.evaluate(() => Date.now()));
      patches.set(symbol, { lastPrice: quote.c, priceChangePercent: change, lowPrice: quote.l, highPrice: quote.h, openPrice: quote.o });
      send(JSON.stringify([quote]));
    },
    update: async (price: string, change: string, eventTime?: number) => {
      firstPrice = price; firstChange = change; omitted.delete('AAAUSDT');
      const observedAt = eventTime ?? (options.now ? options.now() : await page.evaluate(() => Date.now()));
      send(JSON.stringify([miniTicker('AAAUSDT', price, change, 120, 100, '30000', firstVolume, observedAt)]));
    },
    updateMany: async (items: Array<{ symbol: string; price: string; change: string }>) => {
      const E = options.now ? options.now() : await page.evaluate(() => Date.now());
      const quotes = items.map(item => miniTicker(item.symbol, item.price, item.change, 130, 90, '20000', '2000000', E));
      for (let index = 0; index < quotes.length; index++) {
        const item = items[index], quote = quotes[index];
        patches.set(item.symbol, { lastPrice: quote.c, priceChangePercent: item.change, lowPrice: quote.l, highPrice: quote.h, openPrice: quote.o });
      }
      send(JSON.stringify(quotes));
    },
    setOffline: (value: boolean) => {
      offline = value;
      if (value) {
        for (const socket of sockets.splice(0)) {
          if (activeSockets.delete(socket)) socketClosed++;
          try { socket.close(); } catch { /* closed socket */ }
        }
      }
    },
  };
}
