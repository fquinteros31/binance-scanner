import { LowColumns } from '../components/LowColumns';
import { CustomRangeControl } from '../components/CustomRangeControl';
import { NumberField } from '../components/ui/NumberField';
import type { RangeSelection, useCustomRange } from '../utils/customRange';
import type { LowPeriod } from '../utils/rollingLows';
import type { UnusualAlertMode } from '../utils/unusualMode';
import { unusualModeLabels } from '../utils/unusualMode';
import { periods, type StockPeriod } from './rebound';

const button = 'rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs hover:border-amber-300/60';

export function BStocksFilters({ shown, onShownChange, alertsEnabled, onToggleAlerts, weaknessAlertsEnabled, onWeaknessChange, alertMode, onAlertModeChange, title, watching, watchKind, onlyEarly, onToggleOnlyEarly, lowColumns, onLowColumnsChange, rangeSelection, onRangeChange, customRange, fee, onFeeChange }: {
  shown: StockPeriod[];
  onShownChange: (update: (old: StockPeriod[]) => StockPeriod[]) => void;
  alertsEnabled: boolean;
  onToggleAlerts: () => void;
  weaknessAlertsEnabled: boolean;
  onWeaknessChange: (enabled: boolean) => void;
  alertMode: UnusualAlertMode;
  onAlertModeChange: (mode: UnusualAlertMode) => void;
  title?: string;
  watching: boolean;
  watchKind: 'stocks' | 'crypto';
  onlyEarly: boolean;
  onToggleOnlyEarly: () => void;
  lowColumns: LowPeriod[];
  onLowColumnsChange: (value: LowPeriod[]) => void;
  rangeSelection: RangeSelection;
  onRangeChange: (value: RangeSelection) => void;
  customRange: ReturnType<typeof useCustomRange>;
  fee: number;
  onFeeChange: (value: number) => void;
}) {
  return <>
    <div className="rounded-xl border border-slate-800 p-3 text-xs flex flex-wrap gap-3 items-center"><strong>Mostrar timeframes</strong>{periods.map(p => <label className="flex gap-1 items-center" key={p}><input type="checkbox" checked={shown.includes(p)} onChange={() => onShownChange(old => periods.filter(x => x === p ? !old.includes(x) : old.includes(x)))} />{p}</label>)}<span className="text-slate-500">Solo cambia columnas; todas las monedas siguen visibles.</span></div>
    <div className="flex flex-wrap gap-3 text-xs"><button className={`${button} ${alertsEnabled ? 'border-emerald-500 text-emerald-300' : 'border-rose-500 text-rose-300'}`} aria-pressed={alertsEnabled} onClick={onToggleAlerts}>{alertsEnabled ? 'Alertas activadas · desactivar' : 'Alertas desactivadas · activar'}</button><label className="flex items-center gap-2"><input type="checkbox" checked={weaknessAlertsEnabled} onChange={e => onWeaknessChange(e.target.checked)} />Avisar «rebote pierde fuerza»</label><label className="flex items-center gap-2">Avisos inusuales <select aria-label={`Dirección de avisos inusuales ${title ?? 'bStocks'}`} className="bg-slate-900 border border-slate-700 rounded p-2" value={alertMode} onChange={e => onAlertModeChange(e.target.value as UnusualAlertMode)}>{(Object.entries(unusualModeLabels) as [UnusualAlertMode, string][]).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}</select></label></div>
    {(!watching || watchKind === 'stocks') && <p className="text-xs text-slate-400">Mínimo perdido bStocks: primero debe intentar rebotar +0,6% desde el mínimo de la señal, o cerrar dos velas verdes de 1m con al menos +0,3%. Un cruce en vivo bajo el mínimo se avisa como provisional; un cierre 1m bajo él, como confirmado. Se exige un margen mínimo de 0,15% o dos veces el diferencial de compra y venta (spread). El aviso indica si también perdió los mínimos de 4 h o 24 h cuando hay datos completos.</p>}
    <p className="text-xs text-slate-400">Entrada temprana: recuperación menor de 1/3 de la caída y menor de 3% desde el mínimo, con giro observado. Una subida previa fuerte bloquea pequeños retrocesos. Mejor rebote prioriza los períodos elegibles y añade coincidencia entre períodos; no es probabilidad.</p>
    <button className={button} aria-pressed={onlyEarly} onClick={onToggleOnlyEarly}>{onlyEarly ? 'Mostrar todas' : 'Recuperación sostenida ≥70'}</button>
    <LowColumns selected={lowColumns} onChange={onLowColumnsChange} />
    <CustomRangeControl value={rangeSelection} onChange={onRangeChange} status={customRange.status} failed={customRange.counts.failed} onRetry={customRange.retryFailed} />
    <div className="flex flex-wrap gap-3 items-center text-xs">
      <NumberField label="Comisión por lado (%)" value={fee} onChange={value => onFeeChange(Math.min(2, Math.max(0, value)))} min={0} max={2} help="Comisión por lado; 0,1 equivale a 0,1 %." className="w-36" inputClassName="w-20" />
    </div>
  </>;
}
