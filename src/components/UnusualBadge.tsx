import { unusualScore } from '../utils/ranking';
import type { UnusualReading } from '../utils/unusual';
import { formatPercent } from '../utils/scanner';

export function UnusualBadge({ reading, showWindows = false }: { reading?: UnusualReading; showWindows?: boolean }) {
  if (!reading?.windows.length) return <div className="text-[10px] text-slate-500 min-w-32" data-testid="unusual" title={reading?.reason}>Sin datos suficientes</div>;
  const events = reading.events, mixed = new Set(events.map(e => e.direction)).size > 1;
  return <div data-testid="unusual" data-active={events.length > 0} className={`min-w-36 max-w-52 text-xs ${events.length ? 'rounded-lg border border-violet-500/40 bg-violet-500/5 p-2' : ''}`}>
    {showWindows && <div className="text-[10px] text-slate-400">Base ±2% · ajustada a volatilidad</div>}
    {showWindows && <div className="grid grid-cols-2 gap-x-2 mb-1">{['1m','5m','15m','30m','1h'].map(period=>{const w=reading.windows.find(w=>w.period===period);return <span key={period} className={w?.unusual?'font-semibold text-violet-200':'text-slate-400'} title={w?`Umbral ±${w.threshold.toFixed(2)}%`:undefined}>{period}: {w?formatPercent(w.change):'Pendiente'}</span>;})}</div>}
    <div className={events.length ? 'font-semibold text-violet-200' : 'text-slate-500'}>{reading.maxRatio !== undefined && `${unusualScore(reading.maxRatio)}/100 · `}{events.length ? mixed ? 'Giro entre períodos' : events[0].direction === 'up' ? '↑ Subida inusual' : '↓ Caída inusual' : reading.stale ? 'Última lectura · sin señal activa' : 'Sin movimiento inusual'}</div>
    {events.map(e => <div key={e.period} className={`font-mono mt-1 ${e.direction === 'up' ? 'text-sky-300' : 'text-rose-300'}`}>{e.period}: {formatPercent(e.change)}{e.context && <div data-testid="drop-context" className="font-sans text-[10px] text-amber-200" title={`${e.context.reason} Cambio previo: ${formatPercent(e.context.priorChange)}. Rango previo: ${formatPercent(e.context.priorRange)}.`}>{e.context.label} {e.context.priorChange !== undefined && <span className="text-slate-400">· antes {formatPercent(e.context.priorChange)} / 1 h</span>}</div>}</div>)}
    <details className="text-[10px] text-slate-400 mt-1"><summary className="cursor-pointer">Ver cambios y umbrales</summary>{reading.windows.map(w => <p key={w.period} className="mt-1">{w.period}: {formatPercent(w.change)} · umbral ±{w.threshold.toFixed(2)}%{w.profile !== 'watch' && ` · habitual ${w.typical.toFixed(2)}%`}</p>)}<p className="mt-1">{reading.windows[0]?.profile === 'watch' ? 'Umbral seleccionado para subidas y caídas.' : reading.windows[0]?.profile ? 'Umbrales configurados para este grupo; habitual = mediana de movimientos anteriores de la misma duración.' : 'Comparación con las 24 h anteriores al movimiento, usando velas de 5 min.'} Índice de intensidad: 50/100 alcanza el umbral; 100 es el límite de la escala. No confirma compra.</p>{reading.reason && <p>{reading.reason}</p>}</details>
  </div>;
}
