import { useState } from 'react';
import { readPreference } from '../services/preferences';
import { usePersistedPreference } from '../services/usePersistedPreference';
import { lowPeriods, type LowPeriod, type WindowLows } from '../utils/rollingLows';
export function useLowColumns(key: string) {
  const [selected, setSelected] = useState<LowPeriod[]>(() => readPreference(key, value => Array.isArray(value) ? lowPeriods.filter(p => value.includes(p)) : undefined, []));
  usePersistedPreference(key, selected);
  return [selected, setSelected] as const;
}
export function LowColumns({ selected, onChange }: { selected: LowPeriod[]; onChange: (v: LowPeriod[]) => void }) {
  return <div role="group" aria-label="Distancias a mínimos visibles" className="flex flex-wrap items-center gap-3 p-3 text-xs border border-slate-800 rounded-xl"><strong>Mostrar distancia al mínimo</strong>{lowPeriods.map(p => <label key={p} className="flex gap-1"><input type="checkbox" checked={selected.includes(p)} onChange={() => onChange(lowPeriods.filter(x => x === p ? !selected.includes(x) : selected.includes(x)))} />{p}</label>)}<span className="text-slate-500">Solo columnas; no filtra monedas.</span></div>;
}
export function LowCell({ lows, period, now }: { lows?: WindowLows; period: LowPeriod; now: number }) {
  const v = lows?.[period];
  return <span className="tabular-nums whitespace-nowrap text-sky-300" title={v ? `Mínimo ${v.low}; ${v.observed ? 'cotización recibida' : 'vela desde'} ${new Date(v.at).toLocaleString('es-CL')}; resolución ${v.resolution / 60000} min. Ventana aproximada ${period}.` : 'Esperando historial continuo de este período'}>{v ? `+${v.distance.toFixed(2)}%` : 'Pendiente'}{v && now - v.updatedAt > 180000 && <small className="block text-amber-300">Última lectura</small>}</span>;
}
