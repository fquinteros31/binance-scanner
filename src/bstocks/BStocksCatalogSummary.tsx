import { catalogOriginLabel, type Catalog } from './catalog';
import { usSession } from './session';

export function BStocksCatalogSummary({ catalog, now, progress, notice, watching, watchKind, title, counts, lastCandleAt }: {
  catalog: Catalog;
  now: number;
  progress: { done: number; total: number };
  notice: string;
  watching: boolean;
  watchKind: 'stocks' | 'crypto';
  title?: string;
  counts: { verified: number; withoutData: number; conflicts: number };
  lastCandleAt?: number;
}) {
  const session = usSession(now);
  return <div className="rounded-xl border border-cyan-800 bg-slate-900 p-4 space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-semibold text-cyan-300 text-lg">{title ?? (watching ? 'Mi seguimiento' : 'bStocks · rebotes tempranos')}</h2>
      <span className="text-sm">{watching && watchKind === 'crypto' ? 'Mercado cripto · 24/7' : `${session.label} · Nueva York`}</span>
    </div>
    <p className="text-xs text-slate-400">{catalog.assets.length} activos siempre visibles · Analizados {progress.done}/{progress.total} pares Spot · señales de rebote con condiciones de entrada. Precios en vivo; libro cada 10 s; recálculo conservando lecturas.</p>
    <p className="text-xs text-slate-300" data-testid="bstocks-catalog-summary">
      Catálogo {catalog.fallback ? 'guardado' : 'renovado'}: {new Date(catalog.fetchedAt).toLocaleString('es-CL')} · Origen: {catalogOriginLabel(catalog)} · Verificados: {counts.verified} · Sin datos: {counts.withoutData} · Conflictos: {counts.conflicts}.
    </p>
    <p className="text-xs text-slate-400" data-testid="bstocks-session-summary">
      Sesión regular de referencia: {session.label} · fecha Nueva York {session.date} · horario 09:30–16:00 (cierres anticipados según calendario) · última vela 5m cerrada: {lastCandleAt ? new Date(lastCandleAt).toLocaleTimeString('es-CL') : 'pendiente'}.
    </p>
    <p className="text-xs text-slate-400">Recuperación tras caída rápida o constante. «Entrada temprana» es provisional; «Rebote confirmado 5m» exige cierre. La tendencia de 1 h aporta contexto y no bloquea un giro temprano.</p>
    {notice && <p role="status" className="text-xs text-amber-300">{notice}</p>}
  </div>;
}
