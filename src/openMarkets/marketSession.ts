import { chileDate, chileTime, displayDate } from '../historical/time';
import type { OpenMarketTab } from './useOpenMarketData';

export type MarketViewTab = OpenMarketTab | 'custom-date';
export const marketTabNames: Record<MarketViewTab, string> = {
  crypto: 'Premarket',
  opening: 'Apertura',
  bounce: 'Rebotes',
  asia: 'Asia',
  'custom-date': 'Fechas personalizadas',
};
export type MarketSessionPhase = 'Pendiente' | 'En curso' | 'Cerrada' | 'Parcial';

export function marketSessionPhase(now: number, start: number, end: number, partial = false): MarketSessionPhase {
  if (now < start) return 'Pendiente';
  if (now <= end) return partial ? 'Parcial' : 'En curso';
  return partial ? 'Parcial' : 'Cerrada';
}

// Etiqueta de ventana en hora de Chile; incluye la fecha completa en ambos extremos si cruza medianoche.
export function sessionSpanLabel(start: number, end: number) {
  const startDate = chileDate(start), endExclusive = end + 1, endDate = chileDate(endExclusive);
  const startText = `${displayDate(startDate)} ${chileTime(start, false)}`;
  const endText = endDate === startDate ? chileTime(endExclusive, false) : `${displayDate(endDate)} ${chileTime(endExclusive, false)}`;
  return `${startText} → ${endText}`;
}
