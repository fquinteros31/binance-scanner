import { chileDate, chileTime, displayDate } from '../historical/time';
import { defaultBounceWindow, type BounceWindowConfig } from './bounceWindow';
import type { OpenMarketTab } from './useOpenMarketData';

export const OPENING_START = '11:30', OPENING_END = '19:00', OPENING_LAST_MINUTE = '18:59';
export type MarketViewTab = OpenMarketTab | 'custom-date';
export const marketTabNames: Record<MarketViewTab, string> = {
  crypto: 'Premarket',
  opening: 'Apertura',
  bounce: 'Rebotes',
  asia: 'Asia',
  'custom-date': 'Fechas personalizadas',
};
export type MarketSessionPhase = 'Pendiente' | 'En curso' | 'Cerrada' | 'Parcial';
export type MarketSessionDefinition = {
  tab: OpenMarketTab;
  label: string;
  startTime: string;
  endTime: string;
  live: boolean;
  overnight: boolean;
  crossesMidnight: boolean;
  schedule: string;
  detail: string;
};

// Definición centralizada de las ventanas de Chile; las vistas y pruebas consumen esta única fuente.
export function marketSessionDefinition(tab: OpenMarketTab, bounceWindow: BounceWindowConfig = defaultBounceWindow): MarketSessionDefinition {
  if (tab === 'bounce') {
    const crossesMidnight = bounceWindow.live || bounceWindow.endTime <= bounceWindow.startTime;
    return {
      tab, label: 'Rebotes', startTime: bounceWindow.startTime, endTime: bounceWindow.endTime, live: bounceWindow.live,
      overnight: true, crossesMidnight,
      schedule: `${bounceWindow.startTime}–${bounceWindow.live ? 'en vivo hasta ahora' : bounceWindow.endTime} (hora de Chile${crossesMidnight ? ', cruza medianoche' : ''})`,
      detail: bounceWindow.live ? 'Inicio más reciente; el término sigue la hora actual hasta cambiar a hora fija.' : 'La hora final es exclusiva; el tramo conserva su cierre al terminar.',
    };
  }
  if (tab === 'opening') {
    return {
      tab, label: 'Apertura', startTime: OPENING_START, endTime: OPENING_END, live: false, overnight: false, crossesMidnight: false,
      schedule: `${OPENING_START}–${OPENING_END} hora de Chile (abre 11:30:00; último segundo 18:59:59)`,
      detail: 'Ventana regular de Nueva York separada de la configuración de otros submódulos.',
    };
  }
  if (tab === 'asia') {
    return {
      tab, label: 'Asia', startTime: '21:00', endTime: '05:00', live: false, overnight: true, crossesMidnight: true,
      schedule: '21:00–05:00 (+1 día, hora de Chile; cruza medianoche)',
      detail: 'Solapa con Premarket entre 21:00 y 05:00; comparte la misma sesión de datos al mostrarse juntos.',
    };
  }
  return {
    tab: 'crypto', label: 'Premarket', startTime: '21:00', endTime: OPENING_START, live: false, overnight: true, crossesMidnight: true,
    schedule: `21:00–${OPENING_START} (+1 día, hora de Chile; cruza medianoche; conserva hasta 11:29:59, antes de Apertura ${OPENING_START})`,
    detail: 'Conserva 21:00 hasta 11:29:59 del día siguiente; 11:30:00 pertenece a Apertura.',
  };
}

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
