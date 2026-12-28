// Contrato del flujo público !miniTicker@arr de Binance. El evento no trae P, p ni n:
// el cambio de 24 h se deriva de la apertura y el último precio, y el conteo REST se conserva.
export const MAX_QUOTE_FUTURE_SKEW_MS = 60_000;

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
