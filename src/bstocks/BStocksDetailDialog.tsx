import { Dialog } from '../components/ui/Dialog';
import { number } from './report';
import type { BStocksEntry } from './BStocksCells';

const value = (n?: number, digits = 2) => n === undefined || !Number.isFinite(n) ? 'Pendiente' : number(n, digits);
const percent = (n?: number) => n === undefined || !Number.isFinite(n) ? 'Pendiente' : `${n > 0 ? '+' : ''}${number(n, 2)}%`;

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span>Gráfico pendiente</span>;
  const low = Math.min(...values), high = Math.max(...values), range = high - low || 1;
  return <svg viewBox="0 0 600 100" className="w-full max-w-2xl h-28" role="img" aria-label="Trayectoria de los últimos 64 cierres de 5 minutos"><polyline fill="none" stroke="currentColor" strokeWidth="2" points={values.map((v, i) => `${i / (values.length - 1) * 596 + 2},${96 - (v - low) / range * 92}`).join(' ')} /></svg>;
}

export function BStocksDetailDialog({ detail, onClose }: { detail?: BStocksEntry; onClose: () => void }) {
  if (!detail) return <Dialog open={false} onClose={onClose} title="">{null}</Dialog>;
  const { row: r, a, rebound: b, recovery } = detail;
  const lastClosed = b.fast.at(-1);
  const schedule = a.session.closeMinute === 780 ? '09:30–13:00' : '09:30–16:00';
  return <Dialog
    open={true}
    onClose={onClose}
    width="2xl"
    title={`${r.asset.asset} · recuperación desde mínimos recientes`}
    description="Últimos 64 cierres de 5 min y contexto de la recuperación observada."
    actions={<a className="text-cyan-300 underline" href={`https://www.binance.com/en/trade/${r.asset.asset}_USDT?type=spot`} target="_blank" rel="noreferrer">Abrir gráfico en Binance ↗</a>}
  >
    <div className="space-y-4 text-xs text-slate-300">
      <section aria-label="Identidad" className="grid gap-x-4 gap-y-1 rounded-xl border border-slate-800 bg-slate-950/60 p-3 sm:grid-cols-2">
        <h3 className="font-semibold text-slate-100 sm:col-span-2">Identidad</h3>
        <p><strong className="text-slate-100">Par Spot:</strong> {r.asset.symbol}</p>
        <p><strong className="text-slate-100">Subyacente:</strong> {r.asset.underlying}</p>
        <p><strong className="text-slate-100">Activo tokenizado:</strong> {r.asset.asset}</p>
        <p><strong className="text-slate-100">Contrato / multiplicador:</strong> {r.asset.contract ?? 'no verificado'} · {r.asset.multiplier ?? 'no verificado'} {r.asset.conflict ? '· Conflicto de catálogo' : ''}</p>
      </section>

      <section aria-label="Sesión de referencia" className="space-y-1 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
        <h3 className="font-semibold text-slate-100">Sesión regular de referencia</h3>
        <p>{a.session.label} · fecha Nueva York {a.session.date} · horario {schedule} (cierres anticipados según calendario) · {a.session.regular ? 'sesión regular en curso' : 'fuera de sesión regular'}.</p>
        <p>Última vela 5m cerrada: {lastClosed ? `${new Date(lastClosed.time).toLocaleString('es-CL')} (apertura) · cierre ${new Date(lastClosed.closeTime).toLocaleString('es-CL')}` : 'pendiente'}.</p>
        <p>Diferencial de compra y venta (spread): {a.spread !== undefined ? `${a.spread.toFixed(3)}% · ${a.freshBook ? 'libro reciente' : 'libro desactualizado'}` : 'No disponible (libro ausente o incompleto)'}.</p>
      </section>

      <div className="grid gap-3 md:grid-cols-3">
        <section aria-label="Fuerza técnica" className="space-y-1 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <h3 className="font-semibold text-slate-100">Fuerza técnica</h3>
          <p className="font-mono text-slate-200">{a.strength ?? 'Pendiente'}/100 · {a.state}</p>
          {a.reasons.length ? <ul className="list-disc space-y-1 pl-4 text-slate-400">{a.reasons.map((reason, index) => <li key={`${reason}-${index}`}>{reason}</li>)}</ul> : <p className="text-emerald-300">Sin requisitos técnicos pendientes.</p>}
        </section>
        <section aria-label="Puntuación de rebote" className="space-y-1 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <h3 className="font-semibold text-slate-100">Puntuación de rebote</h3>
          <p className="font-mono text-slate-200">{b.score !== undefined ? `${b.score}/100` : 'Pendiente'} · {b.state}</p>
          <p className="text-slate-400">{b.phase ?? b.reasons[0] ?? 'Sin fase calculada'}{b.provisional ? ' · provisional' : ''}</p>
          <p className="text-slate-400">Mejor rebote: {detail.multi.combined ? `${detail.multi.combined.score}/100 · ${detail.multi.combined.period}` : 'pendiente'}.</p>
        </section>
        <section aria-label="Requisitos pendientes" className="space-y-1 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <h3 className="font-semibold text-slate-100">Requisitos pendientes</h3>
          {b.reasons.length ? <ul className="list-disc space-y-1 pl-4 text-amber-200">{b.reasons.map((reason, index) => <li key={`${reason}-${index}`}>{reason}</li>)}</ul> : <p className="text-emerald-300">Sin requisitos pendientes: cumple las condiciones de entrada.</p>}
        </section>
      </div>

      <div className="text-cyan-300"><Sparkline values={b.fast.slice(-64).map(k => k.close)} /></div>
      <p className="text-slate-400">Últimos 64 cierres de 5 min. {b.reasons.join(' · ') || (b.provisional ? 'Recuperación temprana observada, todavía sin confirmación de cierre. Mayor posibilidad de giro fallido.' : 'Rebote con cierre de 5 minutos y avance observado; no garantiza continuidad.')}</p>
      <p>Mínimo del tramo ({b.lowPeriod ?? 'pendiente'}): {value(b.low, 6)} · Recuperado de la caída: {b.recoveredShare === undefined ? 'Pendiente' : percent(b.recoveredShare * 100)} · ATR 5m: {value(b.atr, 6)} · Compras agresoras 5m: {percent(b.buyers)} · VWAP sesión {a.sessions.date ?? 'pendiente'}: {value(a.sessions.vwap, 6)} · Gap del token: {percent(a.sessions.gap)} · Recuperación sostenida: {recovery ? `${recovery.score}/100 · ${recovery.label}` : 'Pendiente'}.</p>
      <details className="text-slate-400"><summary className="cursor-pointer">Caídas comparadas por ventana</summary>{b.windows.map(w => <p key={w.period}>{w.period}: caída {percent(-w.fall)} · desde mínimo {percent(w.distance)} · vela {new Date(w.lowAt).toLocaleString('es-CL')}</p>)}<p>Se elige la mayor caída ponderada por cercanía al mínimo: caída / (1 + 3 × distancia). Empates: ventana más corta. Cada máximo precede al mínimo; no se supone el orden de los extremos dentro de una misma vela.</p></details>
      <p className="text-slate-400">El objetivo es recuperar un tercio del descenso observado; es una referencia, no una previsión. La invalidación pertenece a esta lectura: si abres una posición, no la desplaces hacia abajo para seguir una nueva caída. El diferencial de compra y venta (spread) y el deslizamiento pueden impedir salir al precio esperado.</p>
    </div>
  </Dialog>;
}
