// Umbrales de frescura con nombre por finalidad. No existe un TTL universal:
// cada consumidor decide según el dato y la función que cumple (K3, B03).
export const FRESHNESS_MS = {
  /** Movimiento observado: muestra reciente para el detector de ritmo rápido. */
  observedMovement: 15_000,
  /** Cotización mostrada en tablas/resumen de varios módulos. */
  quoteAcrossModules: 30_000,
  /** Lectura de ritmo de minuto cerrado (vela de 1m ya cerrada). */
  closedMinutePace: 120_000,
  /** Antigüedad máxima del análisis técnico del escáner. */
  scannerAnalysis: 180_000,
  /** Evita reanalizar el mismo símbolo/módulo antes de este tiempo. */
  scannerReload: 45_000,
  /** Sondeo de la fuente de cotizaciones (compartido por los consumidores). */
  sourcePoll: 10_000,
  /** Sondeo REST de respaldo de MarketFeed según haya mensajes recientes o no. */
  feedPollLive: 20_000,
  feedPollIdle: 10_000,
  /** Un mensaje en vivo se considera reciente para fines de sondeo adaptativo. */
  feedMessageFresh: 15_000,
  /** Tolerancia de reloj para aceptar un evento ligeramente adelantado. */
  futureTolerance: 60_000,
  /** Tolerancia de desfase al evaluar frescura de una cotización ya recibida. */
  clockSkew: 1_000,
} as const;

export function isQuoteFresh(eventAt: number | undefined | null, now: number, limitMs: number): boolean {
  return typeof eventAt === 'number' && Number.isFinite(eventAt) && eventAt <= now + FRESHNESS_MS.clockSkew && now - eventAt <= limitMs;
}
