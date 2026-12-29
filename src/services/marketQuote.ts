import type { BinanceTicker } from '../types';

// Contrato del flujo público !miniTicker@arr de Binance. El evento no trae P, p ni n:
// el cambio de 24 h se deriva de la apertura y el último precio, y el conteo REST se conserva.
export const MAX_QUOTE_FUTURE_SKEW_MS = 60_000;

export type MinimalQuote = { symbol: string; lastPrice: string | number; closeTime: number; [key: string]: unknown };

// Tiempo aceptable compartido por el feed en vivo y el validador de tickers REST.
export function quoteTimeAcceptable(closeTime: unknown, now: number): boolean {
  const time = typeof closeTime === 'number' ? closeTime : Number(closeTime);
  return Number.isFinite(time) && time <= now + MAX_QUOTE_FUTURE_SKEW_MS;
}

// Cotización mínima válida para consultar un precio (no apta por sí sola para análisis técnico).
export function isMinimalQuote(item: unknown, now: number): item is MinimalQuote {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const quote = item as Record<string, unknown>;
  const symbol = typeof quote.symbol === 'string' ? quote.symbol.trim() : '';
  const price = finiteNumber(quote.lastPrice);
  return !!symbol && price !== undefined && price > 0 && quoteTimeAcceptable(quote.closeTime, now);
}

// Ticker completo y verificado para análisis: mismos campos e invariantes que exige MarketService.tickers.
export function isCompleteTicker(item: unknown, now: number): item is BinanceTicker {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
  const ticker = item as Record<string, unknown>;
  if (typeof ticker.symbol !== 'string' || !ticker.symbol) return false;
  const fields = ['lastPrice', 'highPrice', 'lowPrice', 'priceChangePercent', 'quoteVolume', 'volume', 'closeTime'];
  if (!fields.every(key => ticker[key] !== undefined && ticker[key] !== null && Number.isFinite(Number(ticker[key])))) return false;
  return Number(ticker.lastPrice) > 0 && Number(ticker.lowPrice) > 0 && Number(ticker.highPrice) >= Number(ticker.lastPrice)
    && Number(ticker.lowPrice) <= Number(ticker.lastPrice) && Number(ticker.quoteVolume) > 0 && Number(ticker.volume) > 0
    && quoteTimeAcceptable(ticker.closeTime, now);
}

export type MiniTickerQuote = {
  symbol: string;
  lastPrice: string;
  openPrice: string;
  highPrice: string;
  lowPrice: string;
  priceChange: string;
  priceChangePercent: string;
  quoteVolume: string;
  volume: string;
  closeTime: number;
};

export type ExchangeSymbol = {
  symbol: string;
  status?: string;
  isSpotTradingAllowed?: boolean;
  quoteAsset?: string;
  baseAsset?: string;
  filters: Array<{ filterType?: string; tickSize?: string; [key: string]: unknown }>;
  [key: string]: unknown;
};

// Convierte respuestas REST sin tipar en registros; undefined indica que la raíz no es un arreglo.
export function parseObjectArray(raw: unknown): Array<Record<string, unknown>> | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.flatMap(item => item && typeof item === 'object' && !Array.isArray(item) ? [item as Record<string, unknown>] : []);
}

// Valida la forma de /exchangeInfo; conserva los campos originales para los consumidores existentes.
export function parseExchangeInfo(raw: unknown): ExchangeSymbol[] | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const list = (raw as { symbols?: unknown }).symbols;
  if (!Array.isArray(list)) return undefined;
  return list.flatMap(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    if (typeof record.symbol !== 'string' || !record.symbol) return [];
    const filters = Array.isArray(record.filters) ? record.filters.flatMap(filter => {
      if (!filter || typeof filter !== 'object' || Array.isArray(filter)) return [];
      const value = filter as Record<string, unknown>;
      return [{
        ...value,
        filterType: typeof value.filterType === 'string' ? value.filterType : undefined,
        tickSize: typeof value.tickSize === 'string' ? value.tickSize : undefined,
      }];
    }) : [];
    return [{
      ...record,
      symbol: record.symbol,
      status: typeof record.status === 'string' ? record.status : undefined,
      isSpotTradingAllowed: record.isSpotTradingAllowed === true,
      quoteAsset: typeof record.quoteAsset === 'string' ? record.quoteAsset : undefined,
      baseAsset: typeof record.baseAsset === 'string' ? record.baseAsset : undefined,
      filters,
    }];
  });
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function originalText(value: unknown, parsed: number): string {
  return typeof value === 'string' ? value : String(parsed);
}

export function parseMiniTicker(raw: unknown, now: number): MiniTickerQuote | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const event = raw as Record<string, unknown>;
  if (event.e !== '24hrMiniTicker') return undefined;
  const symbol = typeof event.s === 'string' ? event.s.trim() : '';
  if (!symbol) return undefined;
  const open = finiteNumber(event.o), close = finiteNumber(event.c), high = finiteNumber(event.h), low = finiteNumber(event.l);
  const volume = finiteNumber(event.v), quoteVolume = finiteNumber(event.q), eventTime = finiteNumber(event.E);
  if (open === undefined || close === undefined || high === undefined || low === undefined || volume === undefined || quoteVolume === undefined || eventTime === undefined) return undefined;
  if (open <= 0 || close <= 0 || high <= 0 || low <= 0) return undefined;
  if (low > close || close > high) return undefined;
  if (volume < 0 || quoteVolume < 0) return undefined;
  if (eventTime <= 0 || eventTime > now + MAX_QUOTE_FUTURE_SKEW_MS) return undefined;
  return {
    symbol,
    lastPrice: originalText(event.c, close),
    openPrice: originalText(event.o, open),
    highPrice: originalText(event.h, high),
    lowPrice: originalText(event.l, low),
    // Se conserva la precisión del cálculo; el redondeo es solo de presentación.
    priceChange: String(close - open),
    priceChangePercent: String((close / open - 1) * 100),
    quoteVolume: originalText(event.q, quoteVolume),
    volume: originalText(event.v, volume),
    closeTime: eventTime,
  };
}
