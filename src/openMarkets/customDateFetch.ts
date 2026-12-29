import { historicalCandles } from '../historical/binance';
import type { Candle } from '../utils/analysis';

export const DEFAULT_SECONDS_CHUNK_MS = 60_000;
export const MAX_SECONDS_CANDLES = 60_000;

export type SecondBarsOptions = {
  onProgress?: (progress: { done: number; total: number; bars: number }) => void;
  chunkMs?: number;
  maxBars?: number;
  fetcher?: typeof historicalCandles;
};

// Descarga velas de 1 segundo por tramos, cancelable por señal y acotada en memoria.
export async function fetchSecondBars(symbol: string, start: number, end: number, signal: AbortSignal, options: SecondBarsOptions = {}): Promise<Candle[]> {
  const { onProgress, chunkMs = DEFAULT_SECONDS_CHUNK_MS, maxBars = MAX_SECONDS_CANDLES, fetcher = historicalCandles } = options;
  if (end < start) return [];
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
  const total = Math.max(1, Math.ceil((end - start + 1) / chunkMs));
  let done = 0, bars: Candle[] = [];
  for (let chunkStart = start; chunkStart <= end; chunkStart += chunkMs) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const chunkEnd = Math.min(end, chunkStart + chunkMs - 1);
    const incoming = await fetcher(symbol, '1s', chunkStart, chunkEnd, signal, undefined, end < Date.now() - 1000 ? 300_000 : 0);
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    bars = bars.concat(incoming);
    if (bars.length > maxBars) throw new RangeError(`La descarga de segundos supera el tope de memoria de ${maxBars.toLocaleString('es-CL')} velas por activo.`);
    done++;
    onProgress?.({ done, total, bars: bars.length });
  }
  return bars;
}
