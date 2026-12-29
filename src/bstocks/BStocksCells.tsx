import type { ReactNode } from 'react';
import type { Catalog } from './catalog';
import type { StockAnalysis, StockRow } from './analysis';
import type { ReboundReading, StockPeriod } from './rebound';
import { reboundFrames } from './reboundFrames';
import type { RecoveryReading } from '../utils/sustainedRecovery';
import type { LastDrop } from '../utils/lastUnusualDrop';
import type { WindowLows, LowPeriod } from '../utils/rollingLows';
import type { RangeReading } from '../utils/customRange';
import type { UnusualCapabilityProfile, UnusualReading } from '../utils/unusual';
import type { Pace } from '../utils/pace';
import { number } from './report';
import { PositionCell, SignalTiming, LiquidityBadge } from '../components/TradeInsights';
import { ReboundCell } from '../components/ReboundCell';
import { RecoveryBadge } from '../components/RecoveryBadge';
import { LastDropCell } from '../components/LastDropCell';
import { UnusualBadge } from '../components/UnusualBadge';
import { PaceBadge } from '../components/PaceBadge';
import { LowCell } from '../components/LowColumns';
import { intensity } from '../utils/ranking';

export type BStocksEntry = {
  row: StockRow;
  a: StockAnalysis;
  rebound: ReboundReading & { state: string; changes: Partial<Record<StockPeriod, number>> };
  visual: { pace?: Pace; lows?: WindowLows; unusual?: UnusualReading };
  multi: ReturnType<typeof reboundFrames>;
  alarmReading: UnusualReading;
  recovery?: RecoveryReading;
  lastDrop?: LastDrop;
  customRange?: RangeReading;
};

export type BStocksCellContext = {
  catalog: Catalog;
  rowAlerts: Record<string, { at: number; reason: string; kind: 'unusual' | 'risk' }>;
  now: number;
  watching: boolean;
  pins: string[];
  togglePin: (symbol: string) => void;
  unusualProfile: UnusualCapabilityProfile;
  shown: StockPeriod[];
  lowColumns: LowPeriod[];
  toggleDetail: (symbol: string) => void;
};

const value = (n?: number, digits = 2) => n === undefined || !Number.isFinite(n) ? 'Pendiente' : number(n, digits);
const percent = (n?: number) => n === undefined || !Number.isFinite(n) ? 'Pendiente' : `${n > 0 ? '+' : ''}${number(n, 2)}%`;
export const stateRanks = { 'No operable / verificando': 0, 'Actualizando': 1, 'Fuera de sesión': 2, 'No perseguir': 3, 'Esperar': 4, 'Entrada temprana · provisional': 5, 'Rebote confirmado 5m': 6 } as const;

export function buildBStocksCells(entry: BStocksEntry, context: BStocksCellContext): Record<string, ReactNode> {
  const { row: r, a, rebound: b, visual, multi, alarmReading, recovery, lastDrop, customRange: range } = entry;
  const { catalog, rowAlerts, now, watching, pins, togglePin, unusualProfile, shown, lowColumns, toggleDetail } = context;
  const cells: Record<string, ReactNode> = {};
  const alert = rowAlerts[r.asset.symbol];
  const alertActive = !!alert && now - alert.at < 20000;
  cells.number = catalog.assets.findIndex(x => x.symbol === r.asset.symbol) + 1;
  cells.pin = <button aria-label={`Estrella ${r.asset.symbol}`} aria-pressed={pins.includes(r.asset.symbol)} onClick={() => togglePin(r.asset.symbol)} className={pins.includes(r.asset.symbol) ? 'text-amber-300' : 'text-slate-500'}>★</button>;
  cells.symbol = <>
    <a className="font-bold text-cyan-200 hover:underline" href={`https://www.binance.com/en/trade/${r.asset.asset}_USDT?type=spot`} target="_blank" rel="noreferrer">{r.asset.symbol} ↗</a>
    <span className="block text-slate-400">Subyacente: {r.asset.underlying} · Activo: {r.asset.asset}{r.asset.conflict ? ' · Conflicto de catálogo' : ''}</span>
    {alertActive && <div role="status" className="mt-2 rounded border border-current p-1 text-xs font-semibold">🔔 {alert.reason}<span className="block font-normal">Visible durante 20 s</span></div>}
  </>;
  if (watching) cells.position = <PositionCell symbol={r.asset.symbol} price={r.quote?.price ?? 0} at={r.quote?.at ?? 0} now={now} />;
  cells.rebound = <ReboundCell reading={multi.combined} />;
  cells.recovery = <RecoveryBadge reading={recovery} />;
  cells.sessionMove = <><strong>{intensity(Math.abs(a.behavior.latest?.net ?? NaN), 1) ?? '—'}/100 · {a.behavior.direction}</strong>{a.behavior.latest && <><small className="block">Sesión {a.behavior.latest.net >= 0 ? '+' : ''}{a.behavior.latest.net.toFixed(2)}% · rango {a.behavior.latest.range.toFixed(2)}%</small><small className="block">{a.behavior.streak ? `${a.behavior.streak} día(s) seguido(s) ${a.behavior.direction.toLowerCase()}` : 'Sin racha definida'}</small></>}</>;
  cells.state = <><button className={`text-left ${b.eligible ? 'text-emerald-300' : 'text-amber-200'}`} onClick={() => toggleDetail(r.asset.symbol)}>{Math.round((stateRanks[b.state as keyof typeof stateRanks] ?? 0) / 6 * 100)}/100 · {b.state}</button><small className="block text-slate-400">{!b.fresh && 'Lectura anterior; sin confirmar entrada. '}{b.reasons[0] ?? (b.provisional ? 'Giro observado; aún sin cierre de confirmación' : 'Cierre 5m y avance observado')}</small>{r.bars && <small className="block text-slate-500">Cálculo {new Date(r.bars.fetchedAt).toLocaleTimeString('es-CL')}</small>}</>;
  cells.signalAge = <SignalTiming scope={watching ? 'watch' : 'bstocks'} symbol={r.asset.symbol} now={now} />;
  cells.lastDrop = <LastDropCell drop={lastDrop} now={now} />;
  cells.customRange = range ? <><strong>{range.distance === undefined ? 'Sin precio' : `${range.distance >= 0 ? '+' : ''}${range.distance.toFixed(2)}%`}</strong><small className="block">mín. {value(range.low, 6)}{range.coverage === 'partial' && ' · parcial'}</small></> : <span className="text-slate-500">Sin calcular</span>;
  cells.execution = <LiquidityBadge volume={r.quote?.volume24h} spread={a.freshBook ? a.spread : undefined} />;
  cells.unusual = <UnusualBadge reading={watching ? alarmReading : visual.unusual} showWindows={!watching} profile={unusualProfile} />;
  cells.price = <>{value(r.quote?.price, 6)}{r.quote && !a.freshQuote && <small className="block text-amber-300">Último precio</small>}</>;
  cells.strength = <>{value(b.score, 0)}{b.score !== undefined ? '/100' : ''}<small className="block text-slate-500">RSI 15m {value(a.rsi, 1)}</small></>;
  cells.pace = <PaceBadge pace={visual.pace} />;
  for (const p of shown) cells[p] = <span className={(b.changes[p] ?? 0) < 0 ? 'text-rose-300' : (b.changes[p] ?? 0) > 0 ? 'text-emerald-300' : 'text-slate-400'}>{percent(b.changes[p])}</span>;
  for (const p of lowColumns) cells[`low:${p}`] = <LowCell lows={visual.lows} period={p} now={now} />;
  cells.entry = <><span className="block">Entrada {value(b.trigger, 6)}</span><span className="block text-rose-300">Invalida {value(b.stop, 6)}</span><span className="block text-emerald-300">Objetivo {value(b.target, 6)}</span></>;
  cells.rr = value(b.rr);
  cells.trend = <>{a.trend ?? 'Pendiente'}<small className="block text-slate-500">Solo contexto</small></>;
  cells.spread = <>{value(a.spread, 3)}{a.spread !== undefined ? '%' : ''}{r.book && !a.freshBook && <small className="block text-amber-300">Último libro</small>}</>;
  cells.rvol = <>{value(a.sessions.rvol)}{a.sessions.rvol !== undefined ? '×' : ''}<small className="block text-slate-500">{a.sessions.volumeSessions} {watching ? 'velas de 15m' : 'sesiones'}</small></>;
  return cells;
}
