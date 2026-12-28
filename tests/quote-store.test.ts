import test from 'node:test';
import assert from 'node:assert/strict';
import type { BinanceTicker } from '../src/types';
import { QuoteStore, type QuoteFeed, type QuoteSource } from '../src/services/quoteStore';
import { isCompleteTicker, isMinimalQuote } from '../src/services/marketQuote';
import { MarketError } from '../src/services/marketError';
import type { MarketQuote } from '../src/services/marketFeed';
import { FRESHNESS_MS, isQuoteFresh } from '../src/utils/freshness';

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

class FakeClock {
  time = 5000;
  private timers = new Map<number, { at: number; run: () => void }>();
  private nextId = 1;
  now = () => this.time;
  setTimer = (run: () => void, ms: number) => { const id = this.nextId++; this.timers.set(id, { at: this.time + Math.max(0, ms), run }); return id as unknown as ReturnType<typeof setTimeout>; };
  clearTimer = (timer: ReturnType<typeof setTimeout>) => { this.timers.delete(timer as unknown as number); };
  pending() { return [...this.timers.values()].map(timer => timer.at - this.time).sort((a, b) => a - b); }
  advance(ms: number) {
    const target = this.time + ms;
    for (;;) {
      let chosen: [number, { at: number; run: () => void }] | undefined;
      for (const entry of this.timers) {
        if (entry[1].at > target) continue;
        if (!chosen || entry[1].at < chosen[1].at || (entry[1].at === chosen[1].at && entry[0] < chosen[0])) chosen = entry;
      }
      if (!chosen) break;
      this.timers.delete(chosen[0]); this.time = chosen[1].at; chosen[1].run();
    }
    this.time = target;
  }
}

class FakeClient implements QuoteSource {
  allowed = new Set<string>();
  data: BinanceTicker[] = [];
  tickersCalls: Array<boolean | undefined> = [];
  symbolsCalls: Array<boolean | undefined> = [];
  gate?: Promise<void>;
  async tickers(signal?: AbortSignal, force?: boolean) {
    this.tickersCalls.push(force);
    if (this.gate) await this.gate;
    signal?.throwIfAborted();
    return this.data.filter(ticker => this.allowed.has(ticker.symbol));
  }
  async symbols(_signal?: AbortSignal, force?: boolean) { this.symbolsCalls.push(force); return new Set(this.allowed); }
}

class FakeFeed implements QuoteFeed {
  listener?: (items: MarketQuote[], live: boolean) => void;
  offCount = 0;
  subscribe(listener: (items: MarketQuote[], live: boolean) => void) {
    this.listener = listener;
    return () => { this.offCount++; if (this.listener === listener) this.listener = undefined; };
  }
  emit(items: MarketQuote[], live = true) { this.listener?.(items, live); }
}

const ticker = (symbol: string, price: string, closeTime: number): BinanceTicker => ({
  symbol, lastPrice: price, openPrice: price, highPrice: String(Number(price) + 1), lowPrice: String(Math.max(0.01, Number(price) - 1)),
  priceChange: '0', priceChangePercent: '0', quoteVolume: '1000', volume: '10', closeTime, count: 10, isSpot: true,
} as BinanceTicker);
const liveItem = (symbol: string, price: string, closeTime: number) => ({
  symbol, lastPrice: price, openPrice: price, highPrice: String(Number(price) + 1), lowPrice: String(Math.max(0.01, Number(price) - 1)),
  priceChange: '0', priceChangePercent: '0', quoteVolume: '1000', volume: '10', closeTime,
}) as MarketQuote;

test('B03: separa cotización mínima de ticker completo y comparte el criterio temporal', () => {
  const now = 100_000;
  assert.equal(isMinimalQuote({ symbol: 'AAAUSDT', lastPrice: '100', closeTime: now }, now), true);
  assert.equal(isMinimalQuote({ symbol: 'AAAUSDT', lastPrice: '', closeTime: now }, now), false);
  assert.equal(isMinimalQuote({ symbol: 'AAAUSDT', lastPrice: '0', closeTime: now }, now), false);
  assert.equal(isMinimalQuote({ symbol: 'AAAUSDT', lastPrice: '100', closeTime: now + 60_001 }, now), false);
  const full = ticker('AAAUSDT', '100', now);
  assert.equal(isCompleteTicker(full, now), true);
  assert.equal(isCompleteTicker({ ...full, volume: undefined }, now), false);
  assert.equal(isCompleteTicker({ ...full, quoteVolume: '0' }, now), false);
  assert.equal(isCompleteTicker({ ...full, highPrice: '90' }, now), false);
  assert.equal(isCompleteTicker({ ...full, closeTime: now + 60_001 }, now), false);
});

test('B03: conserva la última lectura omitida por REST sin rejuvenecerla y retira el símbolo si sale de exchangeInfo', async () => {
  const clock = new FakeClock(), client = new FakeClient(), feed = new FakeFeed();
  client.allowed = new Set(['AAAUSDT', 'BBBUSDT']);
  client.data = [ticker('AAAUSDT', '100', 1000), ticker('BBBUSDT', '200', 1000)];
  const store = new QuoteStore({ client, feed, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  const notifications: number[] = [];
  const unsubscribe = store.subscribe(() => notifications.push(store.getSnapshot().revision));
  await flush();
  let snapshot = store.getSnapshot();
  assert.equal(snapshot.loading, false);
  assert.equal(snapshot.error, '');
  assert.deepEqual([...snapshot.symbols].sort(), ['AAAUSDT', 'BBBUSDT']);
  assert.equal(snapshot.tickers.get('AAAUSDT')?.lastPrice, '100');
  assert.deepEqual(snapshot.timings.get('AAAUSDT'), { eventAt: 1000, receivedAt: 5000 });
  assert.equal(client.tickersCalls.length, 1);

  // REST omite AAA pero exchangeInfo sigue siendo válido: se conserva con su hora original.
  client.data = [ticker('BBBUSDT', '201', 15_000)];
  clock.advance(10_000); await flush();
  snapshot = store.getSnapshot();
  assert.equal(client.tickersCalls.length, 2);
  assert.equal(snapshot.tickers.get('AAAUSDT')?.lastPrice, '100');
  assert.deepEqual(snapshot.timings.get('AAAUSDT'), { eventAt: 1000, receivedAt: 5000 });
  assert.equal(snapshot.tickers.get('BBBUSDT')?.lastPrice, '201');
  assert.deepEqual(snapshot.timings.get('BBBUSDT'), { eventAt: 15_000, receivedAt: 15_000 });
  clock.advance(10_000); await flush();
  clock.advance(10_000); await flush();
  assert.equal(clock.now(), 35_000);
  assert.equal(isQuoteFresh(snapshot.timings.get('AAAUSDT')?.eventAt, clock.now(), FRESHNESS_MS.quoteAcrossModules), false, 'la lectura omitida deja de ser fresca');

  // Si un exchangeInfo válido la retira, sale del universo y del mapa.
  client.allowed = new Set(['BBBUSDT']);
  clock.advance(10_000); await flush();
  snapshot = store.getSnapshot();
  assert.equal(snapshot.tickers.has('AAAUSDT'), false);
  assert.equal(snapshot.symbols.has('AAAUSDT'), false);
  assert.equal(snapshot.timings.has('AAAUSDT'), false);
  assert.equal(snapshot.tickers.get('BBBUSDT')?.lastPrice, '201');
  assert.ok(notifications.length >= 4);
  unsubscribe();
  assert.equal(feed.offCount, 1);
  assert.deepEqual(clock.pending(), []);
});

test('B03: un mensaje en vivo actualiza precio y tiempos sin duplicar el sondeo; refresh es deduplicado y cancelable por consumidor', async () => {
  const clock = new FakeClock(), client = new FakeClient(), feed = new FakeFeed();
  client.allowed = new Set(['AAAUSDT']);
  client.data = [ticker('AAAUSDT', '100', 1000)];
  const store = new QuoteStore({ client, feed, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  const events: number[] = [];
  const first = () => events.push(store.getSnapshot().revision);
  const second = () => events.push(store.getSnapshot().revision + 1000);
  const offFirst = store.subscribe(first), offSecond = store.subscribe(second);
  await flush();
  assert.equal(client.tickersCalls.length, 1);
  for (let i = 0; i < 6; i++) { clock.advance(10_000); await flush(); }
  assert.equal(clock.now(), 65_000);
  assert.equal(client.tickersCalls.length, 7, 'un sondeo lógico cada 10 s (inicial + 6)');

  feed.emit([liveItem('AAAUSDT', '101', clock.now())]);
  let snapshot = store.getSnapshot();
  assert.equal(snapshot.tickers.get('AAAUSDT')?.lastPrice, '101');
  assert.equal(snapshot.tickers.get('AAAUSDT')?.count, 10);
  assert.deepEqual(snapshot.timings.get('AAAUSDT'), { eventAt: clock.now(), receivedAt: clock.now() });
  const revisionAfterLive = snapshot.revision;
  feed.emit([liveItem('AAAUSDT', '101', clock.now())]);
  assert.equal(store.getSnapshot().revision, revisionAfterLive, 'sin cambios reales no emite');
  feed.emit([liveItem('ZZZUSDT', '5', clock.now())]);
  assert.equal(store.getSnapshot().tickers.has('ZZZUSDT'), false, 'no crea filas no verificadas');
  feed.emit([liveItem('AAAUSDT', '99', clock.now() - 1000)]);
  assert.equal(store.getSnapshot().tickers.get('AAAUSDT')?.lastPrice, '101', 'un evento más antiguo no pisa el actual');
  assert.equal(client.tickersCalls.length, 7, 'los mensajes en vivo no disparan REST extra');
  clock.advance(10_000); await flush();
  assert.equal(client.tickersCalls.length, 8);

  // Dos refresh simultáneos comparten la misma carga en curso.
  let release!: () => void;
  client.gate = new Promise<void>(resolve => { release = resolve; });
  const refreshA = store.refresh(), refreshB = store.refresh();
  assert.equal(refreshA, refreshB);
  assert.equal(client.tickersCalls.length, 9);
  release(); await refreshA; await flush();
  assert.equal(client.tickersCalls.at(-1), true, 'refresh fuerza la lectura');
  client.gate = undefined;

  offFirst();
  assert.equal(feed.offCount, 0, 'el segundo consumidor mantiene el almacén activo');
  clock.advance(10_000); await flush();
  assert.equal(client.tickersCalls.length, 10);
  offSecond();
  assert.equal(feed.offCount, 1);
  assert.deepEqual(clock.pending(), [], 'sin consumidores no quedan temporizadores');
  assert.ok(events.length >= 4);
});

test('B04: una pausa tipada conserva las cotizaciones previas, sus tiempos y no incrementa llamadas físicas', async () => {
  const clock = new FakeClock(), client = new FakeClient(), feed = new FakeFeed();
  client.allowed = new Set(['AAAUSDT']);
  client.data = [ticker('AAAUSDT', '100', 1000)];
  const originalTickers = client.tickers.bind(client);
  let paused = false;
  client.tickers = async (signal?: AbortSignal, force?: boolean) => {
    if (paused) throw new MarketError('Binance solicita una pausa · reintento en 01:00', 'rate-limit', { status: 429, retryAt: clock.now() + 60_000 });
    return originalTickers(signal, force);
  };
  const store = new QuoteStore({ client, feed, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer });
  const off = store.subscribe(() => {});
  await flush();
  const before = store.getSnapshot();
  assert.equal(before.error, '');
  assert.equal(client.tickersCalls.length, 1);

  paused = true;
  clock.advance(10_000); await flush();
  const during = store.getSnapshot();
  assert.match(during.error, /Binance solicita una pausa/);
  assert.equal(during.tickers.get('AAAUSDT')?.lastPrice, '100', 'conserva la última lectura verificada');
  assert.deepEqual(during.timings.get('AAAUSDT'), before.timings.get('AAAUSDT'), 'no rejuvenece eventAt');
  assert.equal(during.updatedAt, before.updatedAt);
  assert.equal(client.tickersCalls.length, 1, 'el intento en pausa no llegó al cliente físico');

  paused = false;
  clock.advance(10_000); await flush();
  const after = store.getSnapshot();
  assert.equal(after.error, '');
  assert.equal(client.tickersCalls.length, 2);
  assert.equal(after.timings.get('AAAUSDT')?.receivedAt, clock.now());
  off();
  assert.deepEqual(clock.pending(), []);
});
