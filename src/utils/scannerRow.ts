import type { ProcessedCoin } from '../types';
import { InputMemo } from './inputMemo';

export type ScannerRow = ProcessedCoin;

// Estabiliza las filas: una fila solo se reconstruye cuando cambian sus entradas reales.
// Reutiliza InputMemo para compartir la misma regla de comparación por identidad/valor.
export class ScannerRowCache {
  private readonly memo: InputMemo;
  constructor(onReuse?: (reused: boolean) => void, limit = 500) { this.memo = new InputMemo(onReuse, limit); }
  resolve(symbol: string, dependencies: readonly unknown[], build: () => ScannerRow): ScannerRow {
    return this.memo.get(symbol, dependencies, build);
  }
  clear() { this.memo.clear(); }
}
