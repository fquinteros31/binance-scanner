import { marketClient } from './market';
import { MarketError } from './marketError';
import { isMinimalQuote, parseMiniTicker, parseObjectArray, type MiniTickerQuote } from './marketQuote';

export type MarketQuote = { symbol: string; lastPrice: string; closeTime: number; [key: string]: unknown };
type Listener = (items: MarketQuote[], live: boolean) => void;
type Timer = ReturnType<typeof setTimeout>;

export type MarketFeedOptions = {
  WebSocket?: typeof WebSocket;
  now?: () => number;
  random?: () => number;
  setTimer?: (callback: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
  reconnectDelaysMs?: readonly number[];
  connectTimeoutMs?: number;
  silenceMs?: number;
};

export type MarketFeedStatus = {
  kind: 'idle' | 'connecting' | 'live' | 'reconnecting' | 'rest' | 'stale';
  label: string;
  attempt: number;
  retryAt?: number;
  retryInMs?: number;
  connectedAt?: number;
  lastValidMessageAt?: number;
  lastRestAt?: number;
  restAgeMs?: number;
};

const STREAM_URL = 'wss://data-stream.binance.vision:443/ws/!miniTicker@arr';
const DEFAULT_RECONNECT_MS = [1000, 2000, 4000, 8000, 16000, 30000] as const;

// One socket and one REST fallback for every active consumer in this tab.
export class MarketFeed {
  private listeners = new Map<Listener, Set<string> | undefined>();
  private quotes = new Map<string, MarketQuote>();
  private rawSnapshot: unknown;
  private controller?: AbortController;
  private socket?: WebSocket;
  private watchdog?: Timer;
  private retry?: Timer;
  private pollTimer?: Timer;
  private running = false;
  private generation = 0;
  private attempts = 0;
  private socketCreatedAt = 0;
  private connectedAt?: number;
  private lastValidMessageAt = 0;
  private lastRestAt = 0;
  private retryAt?: number;
  private readonly SocketClass?: typeof WebSocket;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly setTimer: (callback: () => void, ms: number) => Timer;
  private readonly clearTimer: (timer: Timer) => void;
  private readonly reconnectDelays: readonly number[];
  private readonly connectTimeoutMs: number;
  private readonly silenceMs: number;

  constructor(options: MarketFeedOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.random = options.random ?? Math.random;
    this.setTimer = options.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
    this.clearTimer = options.clearTimer ?? (timer => clearTimeout(timer));
    this.SocketClass = options.WebSocket ?? (typeof WebSocket === 'undefined' ? undefined : WebSocket);
    this.reconnectDelays = options.reconnectDelaysMs?.length ? [...options.reconnectDelaysMs] : [...DEFAULT_RECONNECT_MS];
    this.connectTimeoutMs = options.connectTimeoutMs ?? 15_000;
    this.silenceMs = options.silenceMs ?? 30_000;
  }

  private accept(items: MarketQuote[]): MarketQuote[] {
    const accepted: MarketQuote[] = [], now = this.now();
    for (const item of items) {
      if (!isMinimalQuote(item, now)) continue;
      const old = this.quotes.get(item.symbol);
      if (old && old.closeTime > +item.closeTime) continue;
      const next: MarketQuote = { ...old, ...item, closeTime: +item.closeTime };
      if (old && Object.keys(next).every(key => Object.is(old[key], next[key]))) continue;
      this.quotes.set(item.symbol, next); accepted.push(next);
    }
    return accepted;
  }

  async snapshot(signal?: AbortSignal): Promise<ReadonlyMap<string, MarketQuote>> {
    const raw = await marketClient.cached('/ticker/24hr', 10000, signal);
    const rows = parseObjectArray(raw);
    if (!rows) throw new MarketError('Respuesta de mercado inválida', 'incoherent');
    if (raw !== this.rawSnapshot) {
      const now = this.now();
      this.accept(rows.flatMap(row => isMinimalQuote(row, now) ? [{
        ...row, symbol: row.symbol, lastPrice: String(row.lastPrice), closeTime: Number(row.closeTime),
      }] : []));
      this.rawSnapshot = raw;
    }
    return this.quotes;
  }

  status(now = this.now()): MarketFeedStatus {
    if (!this.running) return { kind: 'idle', label: 'Sin conexión', attempt: 0 };
    const base = {
      attempt: this.attempts,
      connectedAt: this.connectedAt,
      lastValidMessageAt: this.lastValidMessageAt || undefined,
      lastRestAt: this.lastRestAt || undefined,
    };
    if (this.retry !== undefined && this.retryAt !== undefined) {
      const retryInMs = Math.max(0, this.retryAt - now);
      return { ...base, kind: 'reconnecting', label: `Reconectando en ${Math.ceil(retryInMs / 1000)} s`, retryAt: this.retryAt, retryInMs };
    }
    if (this.socket && this.connectedAt === undefined) return { ...base, kind: 'connecting', label: 'Conectando' };
    if (this.socket && this.connectedAt !== undefined && this.lastValidMessageAt > 0 && now - this.lastValidMessageAt <= this.silenceMs) {
      return { ...base, kind: 'live', label: 'En vivo' };
    }
    if (this.lastRestAt > 0) {
      const dataAt = Math.max(this.lastValidMessageAt, this.lastRestAt);
      const ageMs = Math.max(0, now - dataAt);
      return { ...base, kind: 'rest', label: `Respaldo REST · último dato hace ${Math.floor(ageMs / 1000)} s`, restAgeMs: ageMs };
    }
    return { ...base, kind: 'stale', label: 'Sin datos recientes' };
  }

  subscribe(listener: Listener, symbols?: Iterable<string>): () => void {
    const wanted = symbols ? new Set(symbols) : undefined;
    this.listeners.set(listener, wanted);
    if (this.quotes.size) listener(wanted ? [...wanted].flatMap(symbol => { const quote = this.quotes.get(symbol); return quote ? [quote] : []; }) : [...this.quotes.values()], false);
    if (!this.running) this.start();
    return () => {
      if (!this.listeners.delete(listener)) return;
      if (!this.listeners.size) this.stop();
    };
  }

  private emit(items: MarketQuote[], live: boolean) {
    const changed = new Map(items.map(item => [item.symbol, item]));
    for (const [listener, wanted] of this.listeners) listener(wanted ? [...wanted].flatMap(symbol => { const quote = changed.get(symbol); return quote ? [quote] : []; }) : items, live);
  }

  private isCurrent(generation: number) {
    return this.running && this.generation === generation;
  }

  private clearWatchdog() {
    if (this.watchdog !== undefined) { this.clearTimer(this.watchdog); this.watchdog = undefined; }
  }

  private armWatchdog(generation: number) {
    this.clearWatchdog();
    if (!this.isCurrent(generation)) return;
    const pending = this.connectedAt === undefined;
    const anchor = pending ? this.socketCreatedAt : (this.lastValidMessageAt || this.connectedAt!);
    const deadline = anchor + (pending ? this.connectTimeoutMs : this.silenceMs);
    const delay = Math.max(0, deadline - this.now());
    this.watchdog = this.setTimer(() => {
      this.watchdog = undefined;
      if (this.isCurrent(generation)) this.dropSocket(generation);
    }, delay);
  }

  private dropSocket(generation: number) {
    if (!this.isCurrent(generation)) return;
    const socket = this.socket;
    this.generation++;
    this.socket = undefined;
    this.connectedAt = undefined;
    this.clearWatchdog();
    if (socket) {
      socket.onopen = null; socket.onmessage = null; socket.onerror = null; socket.onclose = null;
      try { socket.close(); } catch { /* already closed */ }
    }
    this.scheduleReconnect();
  }

  private scheduleReconnect() {
    if (!this.running || this.retry !== undefined) return;
    const base = this.reconnectDelays[Math.min(this.attempts, this.reconnectDelays.length - 1)];
    // Variación pequeña (±10 %) inyectable para las pruebas.
    const delay = Math.max(0, Math.round(base * (0.9 + this.random() * 0.2)));
    this.attempts++;
    this.retryAt = this.now() + delay;
    this.retry = this.setTimer(() => {
      this.retry = undefined; this.retryAt = undefined;
      this.openSocket();
    }, delay);
  }

  private openSocket() {
    if (!this.running || this.controller?.signal.aborted) return;
    const generation = ++this.generation;
    this.connectedAt = undefined;
    this.lastValidMessageAt = 0;
    this.socketCreatedAt = this.now();
    this.armWatchdog(generation);
    if (!this.SocketClass) { this.dropSocket(generation); return; }
    let socket: WebSocket;
    try {
      socket = new this.SocketClass(STREAM_URL);
    } catch {
      // Un fallo síncrono del constructor no debe detener el respaldo REST.
      this.dropSocket(generation);
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      if (!this.isCurrent(generation)) return;
      this.connectedAt = this.now();
      this.armWatchdog(generation);
    };
    socket.onmessage = event => {
      if (!this.isCurrent(generation)) return;
      let parsed: unknown;
      try { parsed = JSON.parse(String(event.data)); } catch { return; }
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && (parsed as { e?: unknown }).e === 'serverShutdown') {
        this.dropSocket(generation);
        return;
      }
      if (!Array.isArray(parsed)) return;
      const now = this.now();
      // Cada elemento se valida por separado: uno inválido no descarta al resto.
      const items = parsed.map(entry => parseMiniTicker(entry, now)).filter((item): item is MiniTickerQuote => !!item);
      if (!items.length) return;
      this.lastValidMessageAt = now;
      this.attempts = 0;
      this.armWatchdog(generation);
      const accepted = this.accept(items);
      if (accepted.length) this.emit(accepted, true);
    };
    socket.onerror = () => { if (this.isCurrent(generation)) this.dropSocket(generation); };
    socket.onclose = () => { if (this.isCurrent(generation)) this.dropSocket(generation); };
  }

  private start() {
    this.running = true;
    this.attempts = 0;
    this.lastValidMessageAt = 0;
    this.lastRestAt = 0;
    this.connectedAt = undefined;
    this.retryAt = undefined;
    const controller = new AbortController();
    this.controller = controller;
    const poll = async () => {
      try {
        // Periodic snapshots also cover quiet symbols omitted by the stream.
        const quotes = await this.snapshot(controller.signal);
        if (!controller.signal.aborted) {
          // Si la pausa devolvió caché, la fecha mostrada es la de la lectura original.
          this.lastRestAt = marketClient.cachedAt('/ticker/24hr') ?? this.now();
          this.emit([...quotes.values()], false);
        }
      } catch { /* Preserve timestamps; retry after the normal interval. */ }
      finally {
        if (!controller.signal.aborted) {
          const live = this.lastValidMessageAt > 0 && this.now() - this.lastValidMessageAt < 15_000;
          this.pollTimer = this.setTimer(() => { this.pollTimer = undefined; void poll(); }, live ? 20_000 : 10_000);
        }
      }
    };
    void poll();
    this.openSocket();
  }

  private stop() {
    this.running = false;
    this.generation++;
    this.clearWatchdog();
    if (this.retry !== undefined) { this.clearTimer(this.retry); this.retry = undefined; }
    if (this.pollTimer !== undefined) { this.clearTimer(this.pollTimer); this.pollTimer = undefined; }
    this.retryAt = undefined;
    this.controller?.abort(); this.controller = undefined;
    const socket = this.socket; this.socket = undefined;
    this.connectedAt = undefined; this.lastValidMessageAt = 0; this.lastRestAt = 0; this.attempts = 0;
    if (socket) {
      socket.onopen = null; socket.onmessage = null; socket.onerror = null; socket.onclose = null;
      try { socket.close(); } catch { /* already closed */ }
    }
  }
}

export const marketFeed = new MarketFeed();
