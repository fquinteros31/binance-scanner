import { unusualScore } from '../utils/ranking';
import { unusualCapabilities, type UnusualCapabilityProfile, type UnusualReading } from '../utils/unusual';
import { formatPercent } from '../utils/scanner';

export function UnusualBadge({ reading, showWindows = false, profile }: {
  reading?: UnusualReading;
  showWindows?: boolean;
  profile?: UnusualCapabilityProfile;
}) {
  const capabilities = unusualCapabilities(profile ?? reading?.profile ?? 'crypto');
  const windows = reading?.windows ?? [];
  const events = reading?.events ?? [];
  const missing = capabilities.windows.filter(period => !windows.some(window => window.period === period));
  if (!windows.length && !showWindows) {
    const text = reading?.reason?.startsWith('Midiendo') ? 'Midiendo historial' : reading?.stale ? 'Última lectura · sin señal activa' : 'Sin datos suficientes';
    return <div className="text-[10px] text-slate-500 min-w-32" data-testid="unusual" data-active="false" title={reading?.reason}>{text}</div>;
  }
  const mixed = new Set(events.map(event => event.direction)).size > 1;
  return <div data-testid="unusual" data-active={events.length > 0} className={`min-w-36 max-w-52 text-xs ${events.length ? 'rounded-lg border border-violet-500/40 bg-violet-500/5 p-2' : ''}`}>
    {showWindows && <div className="text-[10px] text-slate-400">{capabilities.historyBased ? 'Referencia 24 h (velas de 5m) · ' : 'Cambio móvil (velas de 1m) · '}{capabilities.label}</div>}
    {showWindows && <div className="grid grid-cols-2 gap-x-2 mb-1">{capabilities.windows.map(period => {
      const window = windows.find(item => item.period === period);
      return <span key={period} className={window?.unusual ? 'font-semibold text-violet-200' : 'text-slate-400'} title={window ? `Umbral ±${window.threshold.toFixed(2)}%` : `Midiendo: faltan muestras (mínimo ${capabilities.samplesByWindow[period] ?? capabilities.minimumSamples})`}>
        {period}: {window ? formatPercent(window.change) : 'Midiendo'}
      </span>;
    })}</div>}
    {windows.length > 0 && <div className={events.length ? 'font-semibold text-violet-200' : 'text-slate-500'}>{reading!.maxRatio !== undefined && `${unusualScore(reading!.maxRatio)}/100 · `}{events.length ? mixed ? 'Giro entre períodos' : events[0].direction === 'up' ? '↑ Subida inusual' : '↓ Caída inusual' : reading?.stale ? 'Última lectura · sin señal activa' : 'Sin movimiento inusual'}</div>}
    {!windows.length && showWindows && <div className="text-slate-500">Midiendo historial</div>}
    {events.map(event => <div key={event.period} className={`font-mono mt-1 ${event.direction === 'up' ? 'text-sky-300' : 'text-rose-300'}`}>{event.period}: {formatPercent(event.change)}{event.context && <div data-testid="drop-context" className="font-sans text-[10px] text-amber-200" title={`${event.context.reason} Cambio previo: ${formatPercent(event.context.priorChange)}. Rango previo: ${formatPercent(event.context.priorRange)}.`}>{event.context.label} {event.context.priorChange !== undefined && <span className="text-slate-400">· antes {formatPercent(event.context.priorChange)} / 1 h</span>}</div>}</div>)}
    <details className="text-[10px] text-slate-400 mt-1"><summary className="cursor-pointer">Ver cambios y umbrales</summary>
      {capabilities.windows.map(period => {
        const window = windows.find(item => item.period === period);
        return window
          ? <p key={period} className="mt-1">{period}: {formatPercent(window.change)} · umbral ±{window.threshold.toFixed(2)}%{capabilities.historyBased && ` · habitual ${window.typical.toFixed(2)}%`}</p>
          : <p key={period} className="mt-1">{period}: Midiendo — faltan muestras (mínimo {capabilities.samplesByWindow[period] ?? capabilities.minimumSamples})</p>;
      })}
      <p className="mt-1">{capabilities.description}</p>
      <p className="mt-1">{capabilities.historyBased ? 'Índice de intensidad: 50/100 alcanza el umbral; 100 es el límite de la escala.' : 'Umbral seleccionado para subidas y caídas; 1m usa 2 %. Índice de intensidad: 50/100 alcanza el umbral; 100 es el límite de la escala.'} No confirma compra.</p>
      {reading?.reason && <p>{reading.reason}</p>}
    </details>
  </div>;
}
