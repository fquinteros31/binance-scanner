import { useEffect, useState } from 'react';
import type { RapidDropEvent } from '../utils/rapidDrop';
import { latestRapidEvents } from '../utils/rapidEvents';

export type RapidDropConfig = { enabled: boolean; thresholdPct: number; windowMinutes: number; retentionMinutes: number; priorMinutes: number; priorMaxPct: number };
type Field = Exclude<keyof RapidDropConfig, 'enabled'>;
type Props = {
  kind: 'crypto' | 'bstocks';
  config: RapidDropConfig;
  onChange: (field: Field, value: number) => void;
  onToggle: (enabled: boolean) => void;
  events: RapidDropEvent[];
  now: number;
};

const limits: Record<Field, [number, number]> = {
  thresholdPct: [0.1, 99], windowMinutes: [1, 60], retentionMinutes: [2, 60], priorMinutes: [0, 1440], priorMaxPct: [0, 99],
};

export function RapidDropPanel({ kind, config, onChange, onToggle, events, now }: Props) {
  const [draft, setDraft] = useState<Record<Field, string>>({
    thresholdPct: String(config.thresholdPct),
    windowMinutes: String(config.windowMinutes),
    retentionMinutes: String(config.retentionMinutes),
    priorMinutes: String(config.priorMinutes),
    priorMaxPct: String(config.priorMaxPct),
  });
  useEffect(() => setDraft({ thresholdPct: String(config.thresholdPct), windowMinutes: String(config.windowMinutes), retentionMinutes: String(config.retentionMinutes), priorMinutes: String(config.priorMinutes), priorMaxPct: String(config.priorMaxPct) }), [config]);
  const edit = (field: Field, value: string) => {
    setDraft(previous => ({ ...previous, [field]: value }));
    const number = Number(value);
    if (value.trim() && Number.isFinite(number) && number >= limits[field][0] && number <= limits[field][1] && (field !== 'priorMinutes' || Number.isInteger(number))) onChange(field, number);
  };
  const input = (field: Field, label: string, unit: string, step: string) => <label className="flex items-center gap-1 text-xs text-slate-300">
    {label}<input aria-label={`${label} caídas rápidas ${kind === 'crypto' ? 'Cripto' : 'bStocks'}`} type="number" min={limits[field][0]} max={limits[field][1]} step={step}
      className="w-20 rounded border border-rose-500/40 bg-slate-950 px-2 py-1 text-slate-100"
      value={draft[field]} onChange={event => edit(field, event.target.value)} onBlur={() => setDraft(previous => ({ ...previous, [field]: String(config[field]) }))} />{unit}
  </label>;
  const visible = config.enabled ? latestRapidEvents(events,now,config.retentionMinutes) : [];
  return <section id={`rapid-drop-${kind}`} tabIndex={-1} aria-label={`Caídas rápidas ${kind === 'crypto' ? 'Cripto' : 'bStocks'}`} className="rounded-xl border border-rose-500/40 bg-rose-950/20 p-3 text-sm space-y-2">
    <div className="flex flex-wrap justify-between gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs text-rose-200"><input aria-label={`Activar caídas rápidas ${kind === 'crypto' ? 'Cripto' : 'bStocks'}`} type="checkbox" checked={config.enabled} onChange={event => onToggle(event.target.checked)} />{config.enabled ? 'Activado' : 'Desactivado'}</label>
        <strong className="text-rose-200">Caídas rápidas · {kind === 'crypto' ? 'Cripto' : 'bStocks'} · ≥{config.thresholdPct}% en hasta {config.windowMinutes} min</strong>
        {input('thresholdPct', 'Alertar desde', '%', '0.1')}
        {input('windowMinutes', 'Ventana', 'min', '1')}
        {input('retentionMinutes', 'Mostrar durante', 'min', '1')}
        {input('priorMinutes', 'Período previo', 'min', '1')}
        {input('priorMaxPct', 'Subida máxima previa', '%', '0.1')}
      </div>
      <span className="text-xs text-slate-400">Vigilancia global Spot · sonido sujeto al silencio general</span>
    </div>
    {visible.map(event => <div key={`${event.symbol}:${event.at}`} role="status" className={`flex flex-wrap gap-2 items-center ${now - event.at < 20000 ? 'rounded bg-rose-800/50 p-2 text-rose-100' : 'text-slate-300'}`}>
      <a className="font-semibold underline" href={`https://www.binance.com/en/trade/${event.symbol.slice(0, -4)}_USDT?type=spot`} target="_blank" rel="noreferrer">{event.symbol}</a>
      <span>cayó {Math.abs(event.dropPct).toFixed(2)}% en {event.seconds < 60 ? `${event.seconds} s` : `${Math.round(event.seconds / 60)} min`}</span>
      <span>de {event.peakPrice.toLocaleString('en-US', { maximumFractionDigits: 8 })} a {event.price.toLocaleString('en-US', { maximumFractionDigits: 8 })}</span>
      {event.priorRisePct!==undefined&&<span>subida previa {event.priorMinutes} min: {event.priorRisePct.toFixed(2)}%</span>}
      <span className="text-xs text-slate-400">{new Date(event.at).toLocaleTimeString('es-CL', { timeZone: 'America/Santiago' })} · causa no verificada</span>
    </div>)}
    {!visible.length && <p className="text-xs text-slate-400">{config.enabled ? 'Sin caídas rápidas recientes.' : 'Vigilancia y alertas desactivadas.'}</p>}
    <p className="text-xs text-slate-500">Muestra caídas de al menos {config.thresholdPct}% desde un precio anterior dentro de los últimos {config.windowMinutes} min, usando el historial cargado y los precios en vivo. Período previo 0 min o subida máxima previa 0% desactiva el filtro. Con ambos mayores que 0, descarta caídas si hubo una subida superior a {config.priorMaxPct}% en los {config.priorMinutes} min anteriores al inicio de la caída. Si falta ese historial, espera a completarlo.</p>
  </section>;
}
