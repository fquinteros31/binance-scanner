import { useEffect, useState } from 'react';
import type { RangeSelection } from '../utils/customRange';

export function CustomRangeControl({ value, onChange, status, failed = 0, onRetry }: {
  value: RangeSelection;
  onChange: (v: RangeSelection) => void;
  status?: string;
  failed?: number;
  onRetry?: () => void;
}) {
  const [draft, setDraft] = useState({ date: value.date, start: value.start, end: value.end });
  useEffect(() => { setDraft({ date: value.date, start: value.start, end: value.end }); }, [value.version, value.date, value.start, value.end, value.revision]);
  const input = 'bg-slate-900 border border-slate-700 rounded p-2';
  const dirty = draft.date !== value.date || draft.start !== value.start || draft.end !== value.end;
  const shown = status || 'Se calcula al pulsar; resolución 5 min y hora de Chile.';
  const apply = () => onChange({ ...value, version: 2, date: draft.date, start: draft.start, end: draft.end, revision: value.revision + 1 });
  return <div className="min-w-0 rounded-xl border border-slate-800 p-3 text-xs space-y-2">
    <div className="flex flex-wrap gap-2 items-center">
      <strong>Comparar con mínimo de fecha y horario</strong>
      <span className="text-slate-500">Hora de Chile (America/Santiago)</span>
      <input aria-label="Fecha del rango" type="date" className={input} value={draft.date} onChange={e => setDraft(old => ({ ...old, date: e.target.value }))} />
      <input aria-label="Inicio del rango" type="time" step={300} className={input} value={draft.start} onChange={e => setDraft(old => ({ ...old, start: e.target.value }))} />
      <span>a</span>
      <input aria-label="Fin del rango" type="time" step={300} className={input} value={draft.end} onChange={e => setDraft(old => ({ ...old, end: e.target.value }))} />
      <button className={input} onClick={apply}>Calcular rango</button>
      {failed > 0 && onRetry && <button className={input} onClick={onRetry}>Reintentar fallidos ({failed})</button>}
    </div>
    <p className="text-slate-400" role="status">{dirty ? 'Cambios sin aplicar; pulsa Calcular rango.' : shown}</p>
    <p className="text-slate-500">Intervalo semiabierto [inicio, fin) en hora de Chile. Solo velas cerradas de 5 min dentro del tramo; las horas deben ser múltiplos de 5 min y no se redondean automáticamente.</p>
  </div>;
}
