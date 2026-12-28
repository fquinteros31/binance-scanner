// Errores tipados del cliente de mercado: permiten distinguir pausas de Binance,
// fallos recuperables, respuestas incoherentes y cancelaciones sin analizar textos.

export type MarketErrorKind = 'rate-limit' | 'recoverable' | 'http' | 'incoherent';

export type MarketErrorOptions = {
  status?: number;
  retryAt?: number;
  cause?: unknown;
};

export class MarketError extends Error {
  readonly kind: MarketErrorKind;
  readonly status?: number;
  readonly retryAt?: number;

  constructor(message: string, kind: MarketErrorKind, options: MarketErrorOptions = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'MarketError';
    this.kind = kind;
    this.status = options.status;
    this.retryAt = options.retryAt;
  }
}

export function isMarketError(error: unknown): error is MarketError {
  return error instanceof MarketError || (!!error && typeof error === 'object'
    && (error as { name?: unknown }).name === 'MarketError'
    && typeof (error as { kind?: unknown }).kind === 'string');
}

export function isRateLimitError(error: unknown): error is MarketError & { kind: 'rate-limit'; retryAt: number } {
  return isMarketError(error) && error.kind === 'rate-limit';
}

export function isRecoverableError(error: unknown): error is MarketError {
  return isMarketError(error) && error.kind === 'recoverable';
}

export function isIncoherentError(error: unknown): error is MarketError {
  return isMarketError(error) && error.kind === 'incoherent';
}

// Una cancelación voluntaria conserva su AbortError original y no es un fallo de red.
export function isCancellation(error: unknown): boolean {
  return !!error && typeof error === 'object' && (error as { name?: unknown }).name === 'AbortError';
}

// Un reintento por pausa espera al instante permitido; el margen evita adelantarse al reloj.
export function resumeDelay(error: unknown, now: number, fallbackMs: number, marginMs = 250): number {
  if (isRateLimitError(error)) return Math.max(marginMs, (error.retryAt ?? now + 60_000) - now + marginMs);
  return Math.max(0, fallbackMs);
}

export function formatCountdown(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function pauseMessage(retryAt: number, now = Date.now()): string {
  return `Binance solicita una pausa · reintento en ${formatCountdown(retryAt - now)}`;
}
