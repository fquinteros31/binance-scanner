import { rollingLows, lowPeriods } from '../utils/rollingLows';
import { analyzeStock, type StockRow } from './analysis';
import { catalogOriginLabel, catalogUrl, type Catalog } from './catalog';
import { calendarSource } from './session';
import { reboundReading, periods } from './rebound';
const formatters = new Map<number, Intl.NumberFormat>();
export const number = (n?: number, digits = 6) => {
  if (n === undefined || !Number.isFinite(n)) return 'No disponible';
  let formatter = formatters.get(digits);
  if (!formatter) { formatter = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: digits }); formatters.set(digits, formatter); }
  return formatter.format(n);
};
const iso = (n?: number) => n && Number.isFinite(n) ? new Date(n).toISOString() : 'No disponible';
export function stockReport(rows: StockRow[], catalog: Catalog, now: number, feePct: number): string {
  const analyses = rows.map(row => { const a = analyzeStock(row, now, feePct); return { row, a, b: reboundReading(row, a, now, feePct) }; });
  const out = [
    '# bStocks — datos actuales del mercado', '', `Exportado: ${iso(now)}. Precios en USDT por token.`,
    `Catálogo: ${iso(catalog.fetchedAt)}; ${catalog.fallback ? 'copia guardada' : 'consulta en esta sesión'}; origen: ${catalogOriginLabel(catalog)}; ${rows.length} activos.`,
    `Cobertura: ${rows.length} activos; ${rows.filter(r => r.trading === true).length} con Spot verificado; ${rows.filter(r => r.trading !== true).length} sin datos o no operables; ${rows.filter(r => r.asset.conflict).length} con conflicto de catálogo.`,
    'Limitaciones: datos públicos del token en Binance; sin cotización externa del subyacente; calendario NYSE 2026-2028; sin ajuste por acciones corporativas ni suspensiones; exportar no ejecuta consultas.',
    'Captura de los últimos datos recibidos; exportar no ejecuta una consulta nueva. Cada fuente conserva su hora. No hay cotización externa del subyacente en este archivo.',
    '', '## Método de las mediciones',
    'Cambios = (precio / cierre de referencia − 1) × 100. Se usa el último cierre anterior o igual al inicio del período; resolución 5m hasta 12h y 1h en días. 24h procede del ticker móvil de Binance. Mínimos: ventana aproximada alineada a velas de 5m hasta 24h y 1h en días, incluida la vela en curso. Fecha del mínimo = apertura de su vela, no instante exacto del extremo.',
    'Indicadores sobre velas cerradas: EMA20/50 horarias, EMA20 diaria UTC, RSI14 y ATR14 Wilder 15m y ATR14 5m. VWAP = volumen USDT / volumen token de la sesión regular completa desde 09:30 Nueva York. RVOL compara la misma franja 15m en 3–8 sesiones previas. Calendario NYSE 2026–2028; sin ajuste independiente por acciones corporativas ni suspensiones.',
    'Rango y neto 60s y neto 3m provienen de cotizaciones observadas continuas. Eficiencia = avance neto / recorrido absoluto. Días UTC no equivalen a sesiones bursátiles. Datos del TOKEN.',
    `Comisión configurada por lado: ${number(feePct)}%; no verificada con la cuenta.`,
  ];
  for (const { row: r, a, b } of analyses) {
    const lows = rollingLows(r.bars ? { fast: r.bars.fast ?? [], hourly: r.bars.hourly, daily: r.bars.daily } : undefined, r.quote?.price ?? 0, now, r.bars?.fetchedAt ?? 0, r.observedLow);
    out.push('', `## ${r.asset.symbol} — ${r.asset.underlying}`, '',
      `- Spot verificado: ${r.trading === undefined ? 'pendiente' : r.trading ? 'sí' : 'no disponible'}. Conflicto en catálogo: ${r.asset.conflict ? 'sí' : 'no'}.`,
      `- Contrato: ${r.asset.contract ?? 'no verificado'}; chainId: ${r.asset.chain ?? 'no disponible'}; multiplicador del catálogo: ${number(r.asset.multiplier,12)}.`,
      `- Precio: ${number(r.quote?.price)}; hora cotización: ${iso(r.quote?.at)}; reciente: ${a.freshQuote}.`,
      `- Timeframes: ${periods.map(p => `${p}: ${number(b.changes[p],4)}%`).join('; ')}.`,
      `- Mínimo observado entre cotizaciones de los últimos 15min: ${number(r.observedLow?.price)} a las ${iso(r.observedLow?.at)}. Complementa las velas para conservar un mínimo intrabar durante una recuperación rápida.`,
      `- Ritmo: rango60s ${number(r.pace?.range)}%; neto60s ${number(r.pace?.net)}%; hora ${iso(r.pace?.updatedAt)}. Impulso3m: neto ${number(r.momentum?.net)}%, eficiencia ${number(r.momentum?.efficiency)}, retroceso máximo ${number(r.momentum?.drawdown)}%, hora ${iso(r.momentum?.updatedAt)}.`,
      `- 24h: máximo ${number(r.quote?.high24h)}, mínimo ${number(r.quote?.low24h)}, cambio ${number(r.quote?.change24h)}%, volumen ${number(r.quote?.volume24h)} USDT.`,
      `- Bid ${number(r.book?.bid)} × ${number(r.book?.bidQty)} tokens; ask ${number(r.book?.ask)} × ${number(r.book?.askQty)} tokens; spread ${number(a.spread)}%; recepción libro ${iso(r.book?.at)}; reciente: ${a.freshBook}.`,
      `- EMA20 1h ${number(a.ema20h)}; EMA50 1h ${number(a.ema50h)}; EMA20 diaria ${number(a.dailyEma20)}; ATR14 5m ${number(b.atr)}; tick ${number(r.tickSize)}.`,
      `- RSI14 15m ${number(a.rsi)}; ATR14 15m ${number(a.atr)} (${number(a.atrPct)}% del precio); compras agresoras ${number(a.buyers)}%.`,
      `- Horario: ${a.session.label}, fecha NY ${a.session.date}; VWAP sesión ${a.sessions.date ?? 'no disponible'}: ${number(a.sessions.vwap)}, máximo ${number(a.sessions.high)}, mínimo ${number(a.sessions.low)}.`,
      `- Sesión anterior ${a.sessions.previousDate ?? 'no disponible'}: máximo ${number(a.sessions.previousHigh)}, mínimo ${number(a.sessions.previousLow)}, cierre ${number(a.sessions.previousClose)}. Gap hoy ${number(a.sessions.gap)}%.`,
      `- RVOL misma franja regular: ${number(a.sessions.rvol)}×, ${a.sessions.volumeSessions} sesiones de referencia.`,
      `- Última vela 15m cerrada: ${iso(a.closedAt)}. Consulta de velas: ${iso(r.bars?.fetchedAt)}; recientes: ${a.freshBars}.`,
      '- Lectura del gráfico: la trayectoria OHLC siguiente permite verificar tendencia, mechas, rupturas y retrocesos. No se infieren figuras visuales no verificadas.',
    );
    out.push('', '| Ventana de mínimo | Precio mínimo | Distancia % | Apertura de vela UTC |', '|---|---:|---:|---|', ...lowPeriods.map(p => `| ${p} | ${number(lows[p]?.low,12)} | ${number(lows[p]?.distance)} | ${iso(lows[p]?.at)} |`));
    for (const [label, bars] of [['5 min (últimas 36)', b.fast.slice(-36)], ['15 min (últimas 8)', a.bars.slice(-8)], ['1 hora (últimas 24)', a.hourly.slice(-24)], ['1 día UTC (últimas 14)', a.daily.slice(-14)]] as const) {
      out.push('', `### Velas cerradas: ${label}`, '| Apertura UTC | Open | High | Low | Close | Vol. token | Vol. USDT | Compras USDT |', '|---|---:|---:|---:|---:|---:|---:|---:|');
      for (const k of bars) out.push(`| ${iso(k.time)} | ${number(k.open)} | ${number(k.high)} | ${number(k.low)} | ${number(k.close)} | ${number(k.volume)} | ${number(k.quoteVolume)} | ${number(k.buyQuoteVolume)} |`);
      if (!bars.length) out.push('Historial aún no disponible.');
    }
  }
  out.push('', '## Fuentes', `- Catálogo: ${catalogUrl}`, '- Mercado: https://data-api.binance.vision/api/v3/exchangeInfo ; /ticker/24hr ; /ticker/bookTicker ; /klines', `- Calendario: ${calendarSource}`, '- Producto: https://www.binance.com/en/academy/articles/what-are-bstocks-a-guide-to-tokenized-stocks-on-binance', '- Condiciones / multiplicador: https://www.binance.com/en-AU/support/faq/detail/f0c03cd6509a4085b4cce1636f16be38', '');
  return out.join('\n');
}
export function downloadReport(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
