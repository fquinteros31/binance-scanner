import test from 'node:test';
import assert from 'node:assert/strict';
import { MarketFeed, type MarketFeedOptions } from '../src/services/marketFeed';
import { parseMiniTicker } from '../src/services/marketQuote';
import { marketClient } from '../src/services/market';

const E = 1797019810000;
const example = { e: '24hrMiniTicker', E, s: 'AAAUSDT', o: '100', c: '105', h: '110', l: '90', v: '10', q: '1000' };
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

class FakeClock {
  time = 1_800_000_000_000;
  private timers = new Map<number, { at: number; run: () => void }>();
  private nextId = 1;
  now = () => this.time;
  setTimer = (run: () => void, ms: number) => {
    const id = this.nextId++;
    this.timers.set(id, { at: this.time + Math.max(0, ms), run });
    return id as unknown as ReturnType<typeof setTimeout>;
  };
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
      this.timers.delete(chosen[0]);
      this.time = chosen[1].at;
      chosen[1].run();
    }
    this.time = target;
  }
}

class ControlledSocket {
  static instances: ControlledSocket[] = [];
  static reset() { ControlledSocket.instances = []; }
  closed = false;
  onopen?: () => void; onmessage?: (event: { data: string }) => void; onerror?: () => void; onclose?: () => void;
  constructor(public url: string) { ControlledSocket.instances.push(this); }
  open() { this.onopen?.(); }
  message(data: unknown) { this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) }); }
  error() { this.onerror?.(); }
  serverClose() { this.closed = true; this.onclose?.(); }
  close() { const wasClosed = this.closed; this.closed = true; if (!wasClosed) this.onclose?.(); }
  send() { /* el feed solo recibe en estas pruebas */ }
}

function controlledFeed(clock: FakeClock, extra: Partial<MarketFeedOptions> = {}) {
  ControlledSocket.reset();
  return new MarketFeed({
    WebSocket: ControlledSocket as unknown as typeof WebSocket,
    now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, random: () => 0.5,
    ...extra,
  });
}

function restQuote(symbol = 'AAAUSDT', closeTime = 1_800_000_000_000) {
  return { symbol, lastPrice: '100', openPrice: '100', highPrice: '110', lowPrice: '90', priceChange: '0', priceChangePercent: '0', quoteVolume: '1000', volume: '10', closeTime, count: 10 };
}

function tickerMessage(price: string, at: number, symbol = 'AAAUSDT') {
  return [{ e: '24hrMiniTicker', E: at, s: symbol, o: '100', c: price, h: '120', l: '90', v: '10', q: '1000' }];
}

test('parseMiniTicker valida el contrato del flujo y deriva los campos de 24 h', () => {
  const quote = parseMiniTicker(example, E);
  assert.ok(quote);
  assert.deepEqual(
    { symbol: quote.symbol, lastPrice: quote.lastPrice, openPrice: quote.openPrice, highPrice: quote.highPrice, lowPrice: quote.lowPrice, quoteVolume: quote.quoteVolume, volume: quote.volume, closeTime: quote.closeTime },
    { symbol: 'AAAUSDT', lastPrice: '105', openPrice: '100', highPrice: '110', lowPrice: '90', quoteVolume: '1000', volume: '10', closeTime: E },
  );
  assert.equal(+quote.priceChange, 5);
  assert.ok(Math.abs(+quote.priceChangePercent - 5) < 1e-9);
  assert.equal('count' in quote, false);

  assert.equal(parseMiniTicker({ ...example, e: '24hrTicker' }, E), undefined);
  assert.equal(parseMiniTicker({ ...example, s: '' }, E), undefined);
  assert.equal(parseMiniTicker({ ...example, o: '0' }, E), undefined);
  assert.equal(parseMiniTicker({ ...example, c: '' }, E), undefined);
  assert.equal(parseMiniTicker({ ...example, o: undefined }, E), undefined);
  assert.equal(parseMiniTicker({ ...example, h: '104' }, E), undefined);
  assert.equal(parseMiniTicker({ ...example, l: '106' }, E), undefined);
  assert.equal(parseMiniTicker({ ...example, v: '-1' }, E), undefined);
  assert.equal(parseMiniTicker({ ...example, q: '' }, E), undefined);
  assert.equal(parseMiniTicker({ ...example, E: E + 60_001 }, E), undefined);
  assert.equal(parseMiniTicker({ ...example, E: ' ' }, E), undefined);
  assert.equal(parseMiniTicker(null, E), undefined);
  assert.equal(parseMiniTicker([example], E), undefined);
  // Acepta números además de cadenas, sin redondear el cambio derivado.
  const numeric = parseMiniTicker({ e: '24hrMiniTicker', E: E + 60_000, s: 'BBBUSDT', o: 3, c: 4, h: 4, l: 3, v: 0, q: 0 }, E);
  assert.equal(numeric?.closeTime, E + 60_000);
  assert.equal(+numeric!.priceChangePercent, (4 / 3 - 1) * 100);
});

test('one feed shares one mini ticker socket, isolates invalid entries and keeps REST provenance', async () => {
  const originalSocket = globalThis.WebSocket, originalCached = marketClient.cached, originalNow = Date.now;
  const sockets: FakeSocket[] = [];
  class FakeSocket {
    onmessage?: (event: { data: string }) => void; onerror?: () => void; onclose?: () => void; closed = false;
    constructor(public url: string) { sockets.push(this); }
    close() { this.closed = true; this.onclose?.(); }
    send(items: unknown) { this.onmessage?.({ data: JSON.stringify(items) }); }
  }
  globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
  Date.now = () => E;
  const restQuote = { symbol: 'AAAUSDT', lastPrice: '100', openPrice: '97', highPrice: '110', lowPrice: '90', priceChange: '3', priceChangePercent: '3.09', quoteVolume: '900', volume: '9', closeTime: E - 5000, count: 100, isSpot: true };
  let raw: Array<Record<string, unknown>> = [restQuote];
  marketClient.cached = async () => raw;
  const feed = new MarketFeed(), seen: string[] = [], other: string[] = [];
  let off = () => {}, offOther = () => {};
  try {
    off = feed.subscribe(items => seen.push(...items.map(item => `${item.symbol}:${item.lastPrice}`)), ['AAAUSDT']);
    offOther = feed.subscribe(items => other.push(...items.map(item => `${item.symbol}:${item.lastPrice}`)), ['BBBUSDT']);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sockets.length, 1);
    assert.equal(sockets[0].url, 'wss://data-stream.binance.vision:443/ws/!miniTicker@arr');
    assert.deepEqual(seen, ['AAAUSDT:100']);
    assert.deepEqual(other, []);

    sockets[0].send([
      example,
      { e: '24hrMiniTicker', E, s: 'BBBUSDT', o: '50', c: '55', h: '60', l: '45', v: '2', q: '110' },
      { e: '24hrMiniTicker', E, s: 'BADUSDT', o: '0', c: '105', h: '110', l: '90', v: '10', q: '1000' },
    ]);
    assert.equal(seen.at(-1), 'AAAUSDT:105');
    assert.deepEqual(other, ['BBBUSDT:55']);

    const quotes = await feed.snapshot();
    const aaa = quotes.get('AAAUSDT')!;
    assert.equal(aaa.lastPrice, '105');
    assert.equal(aaa.openPrice, '100');
    assert.equal(aaa.highPrice, '110');
    assert.equal(aaa.lowPrice, '90');
    assert.equal(+aaa.priceChange, 5);
    assert.ok(Math.abs(+aaa.priceChangePercent - 5) < 1e-9);
    assert.equal(aaa.quoteVolume, '1000');
    assert.equal(aaa.volume, '10');
    assert.equal(aaa.closeTime, E);
    assert.equal(aaa.count, 100, 'el conteo REST no se sobrescribe con undefined');
    assert.equal(aaa.isSpot, true, 'conserva la procedencia REST');
    assert.equal(quotes.has('BADUSDT'), false);

    // Un snapshot REST con timestamp anterior no revierte el valor en vivo.
    raw = [{ ...restQuote, lastPrice: '99', closeTime: E - 1000 }];
    assert.equal((await feed.snapshot()).get('AAAUSDT')?.lastPrice, '105');

    // Un evento que omite BBB conserva la última cotización y su hora original.
    sockets[0].send([{ ...example, E: E + 2000, c: '106' }]);
    const after = await feed.snapshot();
    assert.equal(after.get('BBBUSDT')?.lastPrice, '55');
    assert.equal(after.get('BBBUSDT')?.closeTime, E);
    assert.equal(after.get('AAAUSDT')?.lastPrice, '106');

    // Un evento con hora futura más allá de la tolerancia se descarta.
    sockets[0].send([{ ...example, E: E + 61_000, s: 'CCCUSDT' }]);
    assert.equal((await feed.snapshot()).has('CCCUSDT'), false);

    off(); assert.equal(sockets[0].closed, false); offOther(); assert.equal(sockets[0].closed, true);
  } finally {
    off(); offOther();
    globalThis.WebSocket = originalSocket; marketClient.cached = originalCached; Date.now = originalNow;
  }
});

test('B02: conexión pendiente, respaldo REST visible y vigilante independiente del sondeo', async () => {
  const clock = new FakeClock(), T0 = clock.time, originalCached = marketClient.cached;
  marketClient.cached = async () => [restQuote('AAAUSDT', T0)];
  const feed = controlledFeed(clock);
  const prices: string[] = [];
  const off = feed.subscribe(items => { for (const item of items) prices.push(`${item.symbol}:${item.lastPrice}@${item.closeTime}`); }, ['AAAUSDT']);
  try {
    await flush();
    assert.equal(ControlledSocket.instances.length, 1);
    assert.equal(ControlledSocket.instances[0].url, 'wss://data-stream.binance.vision:443/ws/!miniTicker@arr');
    assert.deepEqual([feed.status(clock.now()).kind, feed.status(clock.now()).label], ['connecting', 'Conectando']);
    assert.deepEqual(prices, [`AAAUSDT:100@${T0}`]);

    // 15 s sin abrir: vence el límite de conexión pendiente y programa un reintento de 1 s.
    clock.advance(14_999); await flush();
    assert.equal(feed.status(clock.now()).kind, 'connecting');
    assert.equal(ControlledSocket.instances.length, 1);
    clock.advance(1);
    assert.equal(ControlledSocket.instances[0].closed, true);
    const waiting = feed.status(clock.now());
    assert.equal(waiting.kind, 'reconnecting');
    assert.equal(waiting.label, 'Reconectando en 1 s');
    assert.equal(waiting.attempt, 1);
    assert.equal(waiting.retryInMs, 1000);
    assert.equal(ControlledSocket.instances.length, 1);
    clock.advance(999);
    assert.equal(ControlledSocket.instances.length, 1);
    clock.advance(1);
    assert.equal(ControlledSocket.instances.length, 2);
    assert.equal(feed.status(clock.now()).kind, 'connecting');

    // Socket abierto sin datos válidos: nunca es «En vivo»; se muestra el respaldo REST con su antigüedad.
    const second = ControlledSocket.instances[1];
    second.open();
    const backup = feed.status(clock.now());
    assert.equal(backup.kind, 'rest');
    assert.equal(backup.label, 'Respaldo REST · último dato hace 1 s');
    clock.advance(7000);
    assert.equal(feed.status(clock.now()).label, 'Respaldo REST · último dato hace 8 s');

    // Primer mensaje válido: recién ahora está «En vivo».
    second.message(tickerMessage('105', clock.now()));
    assert.deepEqual([feed.status(clock.now()).kind, feed.status(clock.now()).label], ['live', 'En vivo']);
    assert.equal(prices.at(-1), `AAAUSDT:105@${clock.time}`);

    // El vigilante reinicia su plazo con datos válidos: 29,999 s después sigue en vivo.
    clock.advance(29_999); await flush();
    assert.equal(feed.status(clock.now()).kind, 'live');
    // Al cumplirse 30 s sin datos válidos cierra el socket y reintenta en 1 s (el intento se reinició).
    clock.advance(1);
    assert.equal(second.closed, true);
    const reconnect = feed.status(clock.now());
    assert.equal(reconnect.kind, 'reconnecting');
    assert.equal(reconnect.label, 'Reconectando en 1 s');
    assert.equal(reconnect.attempt, 1);
    assert.equal(ControlledSocket.instances.length, 2);
    // La cotización conserva su precio y hora originales mientras se reconecta.
    const held = (await feed.snapshot()).get('AAAUSDT')!;
    assert.equal(held.lastPrice, '105');
    assert.equal(held.closeTime, T0 + 23_000);
    clock.advance(1000);
    assert.equal(ControlledSocket.instances.length, 3);
    assert.equal(feed.status(clock.now()).kind, 'connecting');
    off();
    assert.equal(feed.status(clock.now()).kind, 'idle');
    clock.advance(120_000);
    assert.equal(ControlledSocket.instances.length, 3, 'sin suscriptores no quedan reintentos');
  } finally {
    off(); marketClient.cached = originalCached;
  }
});

test('B02: reintentos progresivos, mensajes corruptos, cierre duplicado y evento tardío', async () => {
  const clock = new FakeClock(), originalCached = marketClient.cached;
  // El respaldo REST simulado conserva una hora anterior para no pisar los eventos en vivo.
  marketClient.cached = async () => [restQuote('AAAUSDT', clock.time - 60_000)];
  const feed = controlledFeed(clock);
  const off = feed.subscribe(() => {});
  try {
    await flush();
    const first = ControlledSocket.instances[0];
    first.open();
    first.message('{json corrupto');
    first.message([{ e: '24hrMiniTicker', E: clock.now(), s: 'AAAUSDT', o: '0', c: '105', h: '110', l: '90', v: '10', q: '1000' }]);
    assert.equal(feed.status(clock.now()).kind, 'rest', 'mensajes inválidos no cuentan como datos válidos');
    assert.equal(feed.status(clock.now()).label, 'Respaldo REST · último dato hace 0 s');

    // 30 s sin datos válidos desde la apertura.
    clock.advance(30_000);
    assert.equal(first.closed, true);
    assert.equal(feed.status(clock.now()).label, 'Reconectando en 1 s');
    clock.advance(1000);
    assert.equal(ControlledSocket.instances.length, 2);
    assert.equal(feed.status(clock.now()).kind, 'connecting');

    // No abre el segundo socket: vence el límite de conexión pendiente (15 s) y el reintento pasa a 2 s.
    clock.advance(15_000);
    assert.equal(ControlledSocket.instances.length, 2);
    assert.equal(ControlledSocket.instances[1].closed, true);
    const secondWait = feed.status(clock.now());
    assert.equal(secondWait.kind, 'reconnecting');
    assert.equal(secondWait.label, 'Reconectando en 2 s');
    assert.equal(secondWait.attempt, 2);
    clock.advance(1999);
    assert.equal(ControlledSocket.instances.length, 2);
    clock.advance(1);
    assert.equal(ControlledSocket.instances.length, 3);

    // El tercer socket entrega datos válidos: vuelve a «En vivo» y el contador de intentos se reinicia.
    const third = ControlledSocket.instances[2];
    const lateHandler = third.onmessage!;
    third.open();
    third.message(tickerMessage('105', clock.now()));
    assert.equal(feed.status(clock.now()).kind, 'live');
    assert.equal((await feed.snapshot()).get('AAAUSDT')?.lastPrice, '105');

    // serverShutdown: cierra el socket actual y programa un único reintento de 1 s.
    third.message({ e: 'serverShutdown' });
    assert.equal(third.closed, true);
    assert.equal(feed.status(clock.now()).label, 'Reconectando en 1 s');
    third.serverClose();
    third.onclose?.();
    clock.advance(999);
    assert.equal(ControlledSocket.instances.length, 3);
    clock.advance(1);
    assert.equal(ControlledSocket.instances.length, 4);
    const fourth = ControlledSocket.instances[3];
    fourth.open();
    fourth.message(tickerMessage('106', clock.now()));

    // Un callback del socket viejo que llegue tarde se ignora por generación.
    lateHandler({ data: JSON.stringify(tickerMessage('777', clock.now())) });
    assert.equal((await feed.snapshot()).get('AAAUSDT')?.lastPrice, '106');
    assert.equal(feed.status(clock.now()).kind, 'live');

    // Error seguido de cierres duplicados en el socket actual: un solo reintento y una sola conexión nueva.
    fourth.error();
    fourth.error();
    fourth.serverClose();
    fourth.onclose?.();
    assert.equal(fourth.closed, true);
    assert.equal(feed.status(clock.now()).label, 'Reconectando en 1 s');
    clock.advance(1000);
    assert.equal(ControlledSocket.instances.length, 5);
    assert.equal(ControlledSocket.instances.filter(socket => !socket.closed).length, 1);
  } finally {
    off(); marketClient.cached = originalCached;
  }
});

test('B02: una excepción síncrona del constructor de WebSocket no impide el respaldo REST', async () => {
  const clock = new FakeClock(), originalCached = marketClient.cached;
  let restCalls = 0, throwsLeft = 2;
  marketClient.cached = async () => { restCalls++; return [restQuote('AAAUSDT', clock.now())]; };
  ControlledSocket.reset();
  class FlakySocket {
    constructor(url: string) {
      if (throwsLeft-- > 0) throw new Error('WebSocket bloqueado');
      return new ControlledSocket(url);
    }
  }
  const feed = new MarketFeed({ WebSocket: FlakySocket as unknown as typeof WebSocket, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, random: () => 0.5 });
  const received: string[] = [];
  const off = feed.subscribe(items => received.push(...items.map(item => `${item.symbol}:${item.lastPrice}`)), ['AAAUSDT']);
  try {
    await flush();
    assert.equal(restCalls, 1);
    assert.deepEqual(received, ['AAAUSDT:100']);
    assert.equal(ControlledSocket.instances.length, 0);
    assert.equal(feed.status(clock.now()).kind, 'reconnecting');
    assert.equal(feed.status(clock.now()).label, 'Reconectando en 1 s');
    clock.advance(1000); await flush();
    assert.equal(feed.status(clock.now()).label, 'Reconectando en 2 s');
    assert.equal(feed.status(clock.now()).attempt, 2);
    clock.advance(2000); await flush();
    assert.equal(ControlledSocket.instances.length, 1);
    assert.equal(feed.status(clock.now()).kind, 'connecting');
    const socket = ControlledSocket.instances[0];
    socket.open();
    socket.message(tickerMessage('105', clock.now()));
    assert.equal(feed.status(clock.now()).kind, 'live');
  } finally {
    off(); marketClient.cached = originalCached;
  }
});

test('B02: desmontaje en StrictMode cancela vigilantes y reintentos sin dejar sockets activos', async () => {
  const clock = new FakeClock(), originalCached = marketClient.cached;
  marketClient.cached = async () => [restQuote('AAAUSDT', clock.time - 60_000)];
  const feed = controlledFeed(clock);
  let calls = 0;
  const off1 = feed.subscribe(() => { calls++; }, ['AAAUSDT']);
  try {
    await flush();
    const first = ControlledSocket.instances[0];
    first.open();
    first.message(tickerMessage('105', clock.now()));
    assert.equal(feed.status(clock.now()).kind, 'live');
    off1();
    assert.equal(first.closed, true);
    assert.equal(first.onmessage, null, 'los callbacks se desregistran al salir el último suscriptor');
    assert.equal(feed.status(clock.now()).kind, 'idle');
    const callsAfterStop = calls;
    clock.advance(120_000); await flush();
    assert.equal(ControlledSocket.instances.length, 1);
    assert.equal(calls, callsAfterStop);

    // Segundo montaje (StrictMode) y eventos retrasados del socket anterior.
    const off2 = feed.subscribe(() => { calls++; }, ['AAAUSDT']);
    await flush();
    assert.equal(ControlledSocket.instances.length, 2);
    const second = ControlledSocket.instances[1];
    second.open();
    second.message(tickerMessage('106', clock.now()));
    assert.equal(feed.status(clock.now()).kind, 'live');
    assert.equal((await feed.snapshot()).get('AAAUSDT')?.lastPrice, '106');

    // Desmontar y montar de nuevo deja exactamente una conexión activa y un solo vigilante.
    off2();
    const off3 = feed.subscribe(() => {}, ['AAAUSDT']);
    await flush();
    const third = ControlledSocket.instances[2];
    off3();
    assert.equal(third.closed, true);
    assert.equal(feed.status(clock.now()).kind, 'idle');
    const off4 = feed.subscribe(() => {}, ['AAAUSDT']);
    await flush();
    assert.equal(ControlledSocket.instances.length, 4);
    assert.equal(ControlledSocket.instances.filter(socket => !socket.closed).length, 1);
    off4();
    clock.advance(120_000);
    assert.equal(ControlledSocket.instances.length, 4);
  } finally {
    off1(); marketClient.cached = originalCached;
  }
});

test('B04: el respaldo REST conserva la fecha de la lectura en caché durante una pausa', async () => {
  const clock = new FakeClock(), originalCached = marketClient.cached, originalCachedAt = marketClient.cachedAt;
  const cachedAt = clock.time - 45_000;
  marketClient.cached = async () => [restQuote('AAAUSDT', cachedAt)];
  marketClient.cachedAt = () => cachedAt;
  const feed = controlledFeed(clock);
  const off = feed.subscribe(() => {});
  try {
    await flush();
    ControlledSocket.instances[0].open();
    const status = feed.status(clock.now());
    assert.equal(status.kind, 'rest');
    assert.equal(status.lastRestAt, cachedAt, 'la fecha mostrada es la de la lectura original, no la del intento');
    assert.equal(status.label, 'Respaldo REST · último dato hace 45 s');
  } finally {
    off(); marketClient.cached = originalCached; marketClient.cachedAt = originalCachedAt;
  }
});
