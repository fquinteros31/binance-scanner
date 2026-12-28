import type { BottomTimeframe, ProcessedCoin, ScannerModule } from '../types';
import { signalForCoin } from './scanner';
import { formatPrice } from './binance';

export type EntryLevel = { label: string; price: number; distance: number; condition: string };
export type DecisionState = 'waiting' | 'confirmed' | 'extended' | 'invalidated' | 'unavailable';
export type EntryPlan = { status: string; state: DecisionState; missing: string[]; closeInSeconds?: number; levels: EntryLevel[]; confirmed: boolean };

export function entryPlan(coin: ProcessedCoin, module: ScannerModule, timeframes: BottomTimeframe[], now: number): EntryPlan {
  const s = signalForCoin(coin, now);
  const unavailable = (status: string): EntryPlan => ({ status, state: 'unavailable', missing: [status], levels: [], confirmed: false });
  // Retention describes filter membership, not technical validity. A rebound may
  // confirm precisely after price recovers enough to leave the dip filter.
  if (s.status === 'insufficient') return unavailable('Esperar datos recientes');
  const { support, resistance, atr } = s;
  if (![support, resistance, atr, coin.lastPrice].every(v => Number.isFinite(v) && v! > 0) || resistance! < support!) return unavailable('Sin niveles técnicos válidos');
  const price = coin.lastPrice, buffer = atr! * 0.1;
  const reclaim = price < support!;
  // Anchors come from closed candles, never from a percentage added to the live price.
  const trigger = (reclaim ? support! : resistance!) + buffer;
  const dailyReady = module !== 'bottoms' || coin.history?.dailySignal.status === 'recovering';
  const closedConfirmation = !reclaim && (s.lastClose ?? 0) > trigger && s.status === 'recovering' && (s.relativeVolume ?? 0) >= 1.2 && (s.buyerRatio ?? 0) >= 55;
  const extended = price > trigger + atr! || (s.ema20 !== undefined && price - s.ema20 > 3 * atr!);
  const confirmed = closedConfirmation && dailyReady && price >= trigger && !extended;
  const invalidated = reclaim || ((s.lastClose ?? 0) > trigger && price < trigger);
  const missing: string[] = [];
  const lacksClose = (s.lastClose ?? 0) <= trigger;
  if (invalidated) missing.push(reclaim ? `Recuperar ${formatPrice(trigger)} en cierre; soporte perdido` : `Precio bajo el nivel de ruptura: recuperar ${formatPrice(trigger)}`);
  else if (extended) missing.push('Esperar retroceso; el precio se alejó del nivel');
  if (lacksClose) missing.push(`Falta cierre de 5 min sobre ${formatPrice(trigger)}`);
  if ((s.relativeVolume ?? 0) < 1.2) missing.push(`Falta volumen: ${(s.relativeVolume ?? 0).toFixed(2)}× / 1,20×`);
  if ((s.buyerRatio ?? 0) < 55) missing.push(`Faltan compras: ${(s.buyerRatio ?? 0).toFixed(1)}% / 55%`);
  if (s.status !== 'recovering') missing.push('Falta estructura de recuperación');
  if (!dailyReady) missing.push('Recuperación diaria pendiente');
  const levels: EntryLevel[] = [];
  const add = (label: string, target: number, condition: string) => levels.push({ label, price: target, distance: (target / price - 1) * 100, condition });
  add(reclaim ? 'Recuperar soporte' : confirmed ? 'Nivel de ruptura confirmado' : price >= trigger ? 'Confirmar cierre sobre' : 'Superar resistencia', trigger,
    'Cierre de 5 min por encima + volumen ≥1,2× + compras ≥55% + estructura de recuperación.' + (reclaim ? ' Recuperar este nivel es solo el primer paso.' : ''));
  if (!reclaim) {
    const lows = module === 'bottoms' ? timeframes.map(tf => coin.history?.windows[tf]).filter(w => w?.complete && !w.broken) : [];
    const historicalFloor = lows.length ? Math.max(...lows.map(w => w!.low)) : undefined;
    const floor = closedConfirmation ? resistance! : historicalFloor ?? support!;
    if (floor < price) add(closedConfirmation ? 'Esperar retroceso a' : 'Alternativa: rebote en', floor,
      'Zona de vigilancia, sin compra automática: esperar rechazo bajista y cierre de recuperación sobre EMA20. Si pierde el soporte, descartar el rebote.');
  }
  const status = reclaim ? 'Soporte perdido: esperar recuperación' : invalidated ? 'Señal invalidada: precio perdió el nivel de ruptura' : extended ? 'Precio extendido: esperar retroceso' : confirmed ? 'Ruptura confirmada; evaluar entrada' : 'Esperar confirmación';
  return { levels, confirmed, missing, state: confirmed ? 'confirmed' : invalidated ? 'invalidated' : extended ? 'extended' : 'waiting',
    closeInSeconds: lacksClose ? Math.ceil((300_000 - now % 300_000) / 1000) : undefined,
    status: status + (!dailyReady ? ' · Giro diario pendiente' : '') };
}
