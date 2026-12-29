import { useState, type FormEvent } from 'react';
import { validBounceTime, type BounceWindowConfig } from './bounceWindow';
import { readPreference, writePreference } from '../services/preferences';

type Preset = { id: string; name: string; window: BounceWindowConfig };
const key = 'open_markets_bounce_presets';
const field = 'rounded border border-slate-700 bg-slate-950 p-2';
function parsePresets(value: unknown): Preset[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter(item => typeof item?.id === 'string' && typeof item.name === 'string' && item.name.trim() && validBounceTime(item.window?.startTime) && validBounceTime(item.window.endTime) && typeof item.window.live === 'boolean');
}
function load(): Preset[] {
  return readPreference('open_markets_bounce_presets', parsePresets, []);
}
const sameWindow = (a: BounceWindowConfig, b: BounceWindowConfig) => a.startTime === b.startTime && a.endTime === b.endTime && a.live === b.live;

export function BouncePresets({ window, onApply, buttonClass }: { window: BounceWindowConfig; onApply: (value: BounceWindowConfig) => void; buttonClass: string }) {
  const [presets, setPresets] = useState(load), [draft, setDraft] = useState<Preset>(), [error, setError] = useState('');
  const [undoDeleted, setUndoDeleted] = useState<{ preset: Preset; index: number } | null>(null);
  function persist(next: Preset[]) {
    const ok = writePreference('open_markets_bounce_presets', next);
    if (!ok) setError('El navegador no pudo guardar el horario.');
    return ok;
  }
  function edit(preset: Preset) { setDraft(preset); setError(''); }
  function save(event: FormEvent) {
    event.preventDefault();
    if (!draft?.name.trim() || !validBounceTime(draft.window.startTime) || !validBounceTime(draft.window.endTime)) return;
    const item = { ...draft, name: draft.name.trim() };
    const next = presets.some(preset => preset.id === item.id) ? presets.map(preset => preset.id === item.id ? item : preset) : [...presets, item];
    if (!persist(next)) return;
    setPresets(next); setDraft(undefined); setUndoDeleted(null); onApply(item.window);
  }
  function duplicate(preset: Preset) {
    const base = `${preset.name} (copia)`;
    let name = base, copyNumber = 2;
    while (presets.some(item => item.name === name)) name = `${base} ${copyNumber++}`;
    const copy = { id: crypto.randomUUID(), name, window: { ...preset.window } };
    const next = [...presets, copy];
    if (!persist(next)) return;
    setPresets(next); setDraft(copy); setError('');
  }
  function remove(preset: Preset) {
    const index = presets.findIndex(item => item.id === preset.id);
    const next = presets.filter(item => item.id !== preset.id);
    if (!persist(next)) return;
    setPresets(next); setUndoDeleted({ preset, index: Math.max(0, index) });
    if (draft?.id === preset.id) setDraft(undefined);
  }
  function undoDelete() {
    if (!undoDeleted) return;
    if (!presets.some(item => item.id === undoDeleted.preset.id)) {
      const next = [...presets];
      next.splice(Math.min(undoDeleted.index, next.length), 0, undoDeleted.preset);
      if (!persist(next)) return;
      setPresets(next);
    }
    setUndoDeleted(null);
  }
  const appliedId = presets.find(item => sameWindow(item.window, window))?.id ?? '';
  return <div className="space-y-2 border-t border-slate-700 pt-2 text-xs">
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-1">Horarios guardados
        <select aria-label="Horarios guardados" className={field} value={appliedId} onChange={event => { const chosen = presets.find(item => item.id === event.target.value); if (chosen) onApply({ ...chosen.window }); }}>
          <option value="">Horario personalizado</option>
          {presets.map(preset => <option key={preset.id} value={preset.id}>{preset.name} · {preset.window.startTime}–{preset.window.live ? 'En vivo' : preset.window.endTime}</option>)}
        </select>
      </label>
      <button type="button" className={buttonClass} onClick={() => edit({ id: crypto.randomUUID(), name: '', window: { ...window } })}>Agregar horario</button>
      {undoDeleted && <button type="button" className={buttonClass} onClick={undoDelete}>Deshacer eliminación de {undoDeleted.preset.name}</button>}
    </div>
    {presets.length > 0 && <div className="flex flex-wrap items-center gap-2">
      {presets.map(preset => <span key={preset.id} className="inline-flex flex-wrap items-center gap-1 rounded border border-slate-700 p-1">
        <button type="button" className={buttonClass} onClick={() => onApply({ ...preset.window })}>{preset.name} · {preset.window.startTime}–{preset.window.live ? 'En vivo' : preset.window.endTime}</button>
        <button type="button" className={buttonClass} aria-label={'Editar horario ' + preset.name} onClick={() => edit(preset)}>Editar</button>
        <button type="button" className={buttonClass} aria-label={'Duplicar horario ' + preset.name} onClick={() => duplicate(preset)}>Duplicar</button>
        <button type="button" className={buttonClass} aria-label={'Eliminar horario ' + preset.name} onClick={() => remove(preset)}>Eliminar</button>
      </span>)}
    </div>}
    {draft && <form onSubmit={save} className="flex flex-wrap items-end gap-2" aria-label="Editar horario guardado">
      <label className="grid gap-1">Nombre del horario<input className={field} required maxLength={60} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      <label className="grid gap-1">Inicio guardado<input type="time" className={field} required value={draft.window.startTime} onChange={event => setDraft({ ...draft, window: { ...draft.window, startTime: event.target.value } })} /></label>
      <label className="grid gap-1">Término guardado<select className={field} value={draft.window.live ? 'live' : 'fixed'} onChange={event => setDraft({ ...draft, window: { ...draft.window, live: event.target.value === 'live' } })}><option value="live">En vivo</option><option value="fixed">Hora fija</option></select></label>
      {!draft.window.live && <label className="grid gap-1">Hora final guardada<input type="time" className={field} required value={draft.window.endTime} onChange={event => setDraft({ ...draft, window: { ...draft.window, endTime: event.target.value } })} /></label>}
      <button className={buttonClass} disabled={!draft.name.trim()}>Guardar horario</button>
      <button type="button" className={buttonClass} onClick={() => setDraft(undefined)}>Cancelar</button>
      {error && <p role="alert">{error}</p>}
    </form>}
  </div>;
}
