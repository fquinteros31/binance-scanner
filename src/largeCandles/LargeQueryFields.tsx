import type { ReactNode } from 'react';
import { largeTimeframes, type LargeTimeframe } from './analysis';

export type LargeQueryFormFields = {
  thresholdPct: number;
  timeframe: LargeTimeframe;
  period: 'custom' | number;
  start: string;
  end: string;
  scope: 'crypto' | 'custom';
  symbols: string;
  minVolumeUSDT: number;
  basis?: 'open' | 'low';
  retentionPct?: number;
  reboundHours?: number;
};

export function LargeQueryFields<T extends LargeQueryFormFields>({ kind, form, onChange, today, disabled = false, extra }: {
  kind: 'rises' | 'drops';
  form: T;
  onChange: <K extends keyof T>(key: K, value: T[K]) => void;
  today: string;
  disabled?: boolean;
  extra?: ReactNode;
}) {
  const inputClass = 'rounded border border-slate-700 bg-slate-950 p-2';
  const label = kind === 'rises' ? 'velas grandes' : 'caídas grandes';
  const thresholdLabel = kind === 'rises' ? 'Subida mayor que (%)' : 'Caída mayor que (%)';
  return <fieldset disabled={disabled} className={`${kind === 'rises' ? 'rounded-xl border border-slate-800 p-4 flex flex-wrap gap-4' : 'flex flex-wrap gap-4 rounded-xl border border-slate-800 p-4'} text-sm disabled:opacity-60`}>
    <label>{thresholdLabel} <input aria-label={`Umbral ${label}`} type="number" min="0.01" max={kind === 'drops' ? '99.99' : undefined} step="0.1" className={`${inputClass} w-24`} value={form.thresholdPct} onChange={e => onChange('thresholdPct', Number(e.target.value) as T['thresholdPct'])} /></label>
    <label>Timeframe <select aria-label={`Timeframe ${label}`} className={inputClass} value={form.timeframe} onChange={e => onChange('timeframe', e.target.value as T['timeframe'])}>{Object.keys(largeTimeframes).map(value => <option key={value}>{value}</option>)}</select></label>
    {extra}
    <label>Período <select aria-label={`Período ${label}`} className={inputClass} value={form.period} onChange={e => onChange('period', (e.target.value === 'custom' ? 'custom' : Number(e.target.value)) as T['period'])}>{[1, 3, 7, 15, 30, 90].map(days => <option key={days} value={days}>{days === 1 ? 'Hoy' : `últimos ${days} días`}</option>)}<option value="custom">Fechas personalizadas</option></select></label>
    {form.period === 'custom' && <>
      <label>Desde <input aria-label={`Fecha inicial ${label}`} type="date" className={inputClass} value={form.start} max={kind === 'drops' ? today : undefined} onChange={e => onChange('start', e.target.value as T['start'])} /></label>
      <label>Hasta <input aria-label={`Fecha final ${label}`} type="date" className={inputClass} value={form.end} max={kind === 'drops' ? today : undefined} onChange={e => onChange('end', e.target.value as T['end'])} /></label>
    </>}
    <label>Activos <select aria-label={`Activos ${label}`} className={inputClass} value={form.scope} onChange={e => onChange('scope', e.target.value as T['scope'])}><option value="crypto">Criptomonedas Spot USDT</option><option value="custom">Mis símbolos</option></select></label>
    {form.scope === 'custom'
      ? <label>Símbolos {kind === 'drops' ? '' : 'USDT '}<input aria-label={`Símbolos ${label}`} className={inputClass} value={form.symbols} placeholder={kind === 'rises' ? 'BTCUSDT, SOLUSDT' : undefined} onChange={e => onChange('symbols', e.target.value as T['symbols'])} /></label>
      : <label>Volumen mínimo actual 24h (USDT) <input aria-label={`Volumen mínimo ${label}`} type="number" min="0" step="100000" className={`${inputClass} ${kind === 'rises' ? 'w-36' : ''}`} value={form.minVolumeUSDT} onChange={e => onChange('minVolumeUSDT', Number(e.target.value) as T['minVolumeUSDT'])} /></label>}
    {kind === 'rises' && <>
      <label>Medir subida <select aria-label="Base de subida velas grandes" className={inputClass} value={form.basis} onChange={e => onChange('basis', e.target.value as T['basis'])}><option value="open">Apertura → máximo</option><option value="low">Mínimo → máximo</option></select></label>
      <label>Mantenida si conserva al menos (%) <input aria-label="Conservación mínima velas grandes" type="number" min="0" max="100" className={`${inputClass} w-24`} value={form.retentionPct} onChange={e => onChange('retentionPct', Number(e.target.value) as T['retentionPct'])} /></label>
    </>}
  </fieldset>;
}
