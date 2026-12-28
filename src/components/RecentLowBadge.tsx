import type { RecentLow } from '../utils/recentLow';
import { formatPercent } from '../utils/scanner';
import { formatPrice } from '../utils/binance';
export function RecentLowBadge({ reading, now }: { reading?: RecentLow; now: number }) {
  if (!reading) return <span data-testid="recent-low" className="text-slate-500">Midiendo mínimo reciente</span>;
  const lower = Math.max(0, Math.floor((now - reading.latest) / 60_000)), upper = Math.max(lower, Math.ceil((now - reading.earliest) / 60_000));
  return <div data-testid="recent-low" className="min-w-36" title="(Precio / mínimo reciente − 1) × 100. Ventana aproximada de 15–20 min por resolución de velas de 5 min. La antigüedad de un mínimo de vela es un intervalo, no la hora exacta de la operación. No confirma una entrada.">
    <div className="font-mono text-sky-300">{formatPercent(reading.rebound)}</div><div className="text-[10px] text-slate-400">Desde {formatPrice(reading.low)} · mínimo hace {reading.earliest === reading.latest ? `${lower} min` : `${lower}–${upper} min`}</div>
  </div>;
}
