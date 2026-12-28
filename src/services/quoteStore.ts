import type { BinanceTicker } from '../types';
import { FRESHNESS_MS } from '../utils/freshness';
import { marketClient } from './market';
import { marketFeed, type MarketQuote } from './marketFeed';
import { isCompleteTicker, isMinimalQuote } from './marketQuote';

type Timer = ReturnType<typeof setTimeout>;

export type QuoteTiming = { eventAt: number; receivedAt: number };
export type QuoteSnapshot = {
  tickers: ReadonlyMap<string, BinanceTicker>;
  symbols: ReadonlySet<string>;
  timings: ReadonlyMap<string, QuoteTiming>;
  loading: boolean;
  error: string;
  updatedAt: number;
  revision: number;
};

export type QuoteSource = {
  tickers(signal?: AbortSignal, force?: boolean): Promise<BinanceTicker[]>;
  symbols(signal?: AbortSignal, force?: boolean): Promise<Set<string>>;
};
export type QuoteFeed = {
  subscribe(listener: (items: MarketQuote[], live: boolean) => void): () => void;
};
export type QuoteStoreOptions = {
  client?: QuoteSource;
  feed?: QuoteFeed;
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
  pollMs?: number;
};

// Almacén estable de cotizaciones verificadas compartido por la interfaz. Mantiene la última
// lectura con su hora de evento aunque REST omita el símbolo, retira símbolos deslistados cuando
// exchangeInfo válido ya no los contiene y separa eventAt de receivedAt.
export class QuoteStore {
  private listeners = new Set<() => void>();
  private snapshot: QuoteSnapshot = { tickers: new Map(), symbols: new Set(), timings: new Map(), loading: true, error: '', updatedAt: 0, revision: 0 };
  private running = false;
  private controller?: AbortController;
  private timer?: Timer;
  private inFlight?: Promise<void>;
  private unsubscribeFeed?: () => void;

  constructor(private readonly options: QuoteStoreOptions = {}) {}

  private now() { return (this.options.now ?? Date.now)(); }
  private createTimer(callback: () => void, ms: number) { return (this.options.setTimer ?? ((cb, wait) => setTimeout(cb, wait)))(callback, ms); }
  private clearTimer(timer: Timer) { (this.options.clearTimer ?? (value => clearTimeout(value)))(timer); }

  getSnapshot = (): QuoteSnapshot => this.snapshot;

  private emit(patch: Partial<QuoteSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch, revision: this.snapshot.revision + 1 };
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    if (!this.running) this.start();
    return () => {
      if (!this.listeners.delete(listener)) return;
      if (!this.listeners.size) this.stop();
    };
  }

  private start() {
    this.running = true;
    const feed = this.options.feed ?? marketFeed;
    this.unsubscribeFeed = feed.subscribe(items => this.mergeLive(items));
    void this.startLoad(false);
  }

  private stop() {
    this.running = false;
    if (this.timer !== undefined) { this.clearTimer(this.timer); this.timer = undefined; }
    // La carga abortada ya no es la carga en curso: un montaje inmediato (StrictMode) debe iniciar una nueva.
    const pending = this.inFlight;
    this.inFlight = undefined;
    const controller = this.controller;
    this.controller = undefined;
    controller?.abort();
    this.unsubscribeFeed?.(); this.unsubscribeFeed = undefined;
    void pending;
  }

  /** Refresco manual deduplicado: si ya hay una carga en curso, comparte la misma promesa. */
  refresh(): Promise<void> {
    if (!this.running) return Promise.resolve();
    return this.startLoad(true);
  }

  private startLoad(force: boolean): Promise<void> {
    if (this.inFlight) return this.inFlight;
    const controller = new AbortController();
    this.controller = controller;
    const client = this.options.client ?? marketClient;
    const run = async (): Promise<void> => {
      try {
        const [data, allowed] = await Promise.all([
          client.tickers(controller.signal, force),
          client.symbols(controller.signal, force),
        ]);
        if (controller.signal.aborted || !this.running) return;
        const receivedAt = this.now();
        const previous = this.snapshot.tickers, previousTimings = this.snapshot.timings;
        const next = new Map<string, BinanceTicker>(), timings = new Map<string, QuoteTiming>();
        // Conservar la última lectura de símbolos aún verificados aunque REST los omita; su hora de evento no cambia.
        for (const [symbol, ticker] of previous) {
          if (!allowed.has(symbol)) continue;
          next.set(symbol, ticker);
          timings.set(symbol, previousTimings.get(symbol) ?? { eventAt: ticker.closeTime, receivedAt });
        }
        for (const raw of data) {
          if (!allowed.has(raw.symbol) || !isCompleteTicker(raw, receivedAt)) continue;
          const old = previous.get(raw.symbol);
          if (old && old.closeTime > raw.closeTime) {
            // Un snapshot REST más antiguo no pisa una lectura en vivo más nueva.
            next.set(raw.symbol, old);
            timings.set(raw.symbol, previousTimings.get(raw.symbol) ?? { eventAt: old.closeTime, receivedAt });
          } else {
            next.set(raw.symbol, { ...raw, isSpot: true });
            timings.set(raw.symbol, { eventAt: raw.closeTime, receivedAt });
          }
        }
        this.emit({ tickers: next, symbols: new Set(allowed), timings, loading: false, error: '', updatedAt: receivedAt });
      } catch (error) {
        if (controller.signal.aborted || !this.running) return;
        this.emit({ loading: false, error: error instanceof Error ? error.message : 'Error de conexión' });
      } finally {
        if (this.controller === controller) {
          this.controller = undefined;
          if (this.running) this.schedule();
        }
      }
    };
    const flight = run().finally(() => { if (this.inFlight === flight) this.inFlight = undefined; });
    this.inFlight = flight;
    return flight;
  }

  private schedule() {
    if (!this.running) return;
    if (this.timer !== undefined) { this.clearTimer(this.timer); this.timer = undefined; }
    const delay = this.options.pollMs ?? FRESHNESS_MS.sourcePoll;
    this.timer = this.createTimer(() => { this.timer = undefined; void this.startLoad(false); }, delay);
  }

  private mergeLive(items: MarketQuote[]) {
    if (!this.running) return;
    const now = this.now();
    const previous = this.snapshot.tickers, previousTimings = this.snapshot.timings;
    let next: Map<string, BinanceTicker> | undefined, timings: Map<string, QuoteTiming> | undefined;
    for (const item of items) {
      if (!isMinimalQuote(item, now)) continue;
      const old = (next ?? previous).get(item.symbol);
      if (!old || old.closeTime > +item.closeTime) continue;
      if (![item.highPrice, item.lowPrice, item.priceChangePercent, item.quoteVolume, item.volume].every(value => value != null && Number.isFinite(+value))) continue;
      if (Object.keys(item).every(key => Object.is(old[key as keyof BinanceTicker], item[key]))) continue;
      if (!next) { next = new Map(previous); timings = new Map(previousTimings); }
      const merged = { ...old, ...item } as BinanceTicker;
      next.set(item.symbol, merged);
      timings!.set(item.symbol, { eventAt: +item.closeTime, receivedAt: now });
    }
    if (next && timings) this.emit({ tickers: next, timings, updatedAt: now });
  }
}

export const emptyQuoteSnapshot: QuoteSnapshot = Object.freeze({
  tickers: new Map<string, BinanceTicker>(), symbols: new Set<string>(), timings: new Map<string, QuoteTiming>(),
  loading: true, error: '', updatedAt: 0, revision: 0,
});

export const quoteStore = new QuoteStore();
