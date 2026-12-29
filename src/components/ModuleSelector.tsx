import React from 'react';
import { TrendingDown, TrendingUp, Target, Sparkles, Building2, Gauge, FileText, Clock3, Volume2, VolumeX } from 'lucide-react';
import type { ScannerModule } from '../types';
import { getScreenCapabilities, scannerDestination, type Destination } from '../navigation';

type Props = {
  destination: Destination;
  lastScannerModule: ScannerModule;
  onNavigate: (next: Destination) => void;
  count: number;
  alarms: Record<ScannerModule, boolean>;
  onToggleAlarm: (module: ScannerModule) => void;
};

export function ModuleSelector({ destination, lastScannerModule, onNavigate, count, alarms, onToggleAlarm }: Props) {
  const capabilities = getScreenCapabilities(destination, lastScannerModule);
  const { activeModule, scannerActive, watchActive, bstocksActive, reportsPageActive, marketsActive, largeCandlesActive } = capabilities;
  const modules = [
    { id: 'dips' as const, title: 'Caídas', subtitle: 'Retrocesos y señales de rebote', Icon: TrendingDown, color: 'text-rose-300' },
    { id: 'pumps' as const, title: 'Subidas', subtitle: 'Bases laterales, rupturas e impulso', Icon: TrendingUp, color: 'text-emerald-300' },
    { id: 'bottoms' as const, title: 'Mínimos', subtitle: 'Mínimos de 14 días a 12 meses', Icon: Target, color: 'text-sky-300' },
    { id: 'opportunities' as const, title: 'Oportunidades', subtitle: 'Señales destacadas en ambos sentidos', Icon: Sparkles, color: 'text-violet-300' },
    { id: 'pace' as const, title: 'Ritmos', subtitle: 'Movimiento del minuto y dirección', Icon: Gauge, color: 'text-orange-300' },
  ];
  const tabProps = (selected: boolean) => ({ role: 'tab' as const, 'aria-selected': selected });
  const card = (selected: boolean, color: string) => `rounded-xl border p-2 ${selected ? `${color} border-slate-500 bg-slate-900 shadow-lg` : 'border-slate-800 bg-slate-900/40'}`;
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Módulos del escáner">
      {modules.map(({ id, title, subtitle, Icon, color }) => {
        const selected = scannerActive && activeModule === id;
        return <div key={id} className={`${card(selected, 'border-amber-400/60')} flex items-center gap-1`}>
          <button {...tabProps(selected)} onClick={() => onNavigate(scannerDestination(id))} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-left">
            <Icon className={`w-5 h-5 shrink-0 ${color}`} />
            <span><strong className={color}>{title}</strong><span className="sr-only"> {subtitle}</span></span>
          </button>
          <button aria-label={`Alarma de ${title}`} aria-pressed={alarms[id]} onClick={() => onToggleAlarm(id)} className="flex min-h-9 items-center rounded-lg p-1 text-slate-300">
            {alarms[id] ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </div>;
      })}
      <div className={`${card(bstocksActive, 'border-cyan-400/60')} flex items-center`}>
        <button {...tabProps(bstocksActive)} onClick={() => onNavigate({ kind: 'bstocks' })} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-left"><Building2 className="w-5 h-5 text-cyan-300" /><strong className="text-cyan-300">bStocks</strong></button>
      </div>
      <div className={`${card(watchActive, 'border-emerald-400/60')} flex items-center`}>
        <button {...tabProps(watchActive)} onClick={() => onNavigate({ kind: 'watch' })} className="flex min-h-11 items-center rounded-lg px-2 text-left"><strong className="text-emerald-300">Mi seguimiento</strong></button>
      </div>
      <div className={`${card(largeCandlesActive, 'border-orange-400/60')} flex items-center`}>
        <button {...tabProps(largeCandlesActive)} onClick={() => onNavigate({ kind: 'largeCandles' })} className="flex min-h-11 items-center rounded-lg px-2 text-left"><strong className="text-orange-300">Velas grandes</strong></button>
      </div>
      <div className={`${card(reportsPageActive, 'border-fuchsia-400/60')} flex items-center`}>
        <button {...tabProps(reportsPageActive)} onClick={() => onNavigate({ kind: 'reports' })} className="flex min-h-11 items-center gap-1 rounded-lg px-2 text-left"><FileText className="w-5 h-5 text-fuchsia-300" /><strong className="text-fuchsia-300">Reportería histórica</strong></button>
      </div>
      <div className={`${card(marketsActive, 'border-amber-400/60')} flex items-center`}>
        <button {...tabProps(marketsActive)} onClick={() => onNavigate({ kind: 'markets' })} className="flex min-h-11 items-center gap-1 rounded-lg px-2 text-left"><Clock3 className="w-5 h-5 text-amber-300" /><strong className="text-amber-300">Mercados abiertos</strong></button>
      </div>
    </div>
    <p className="text-xs text-slate-500">{scannerActive ? `${count} coincidencias en ${modules.find(module => module.id === activeModule)?.title}. ` : 'Sin escaneo detallado en esta pantalla. '}Solo el módulo activo hace análisis detallado. La vigilancia global de caídas y subidas rápidas sigue activa en todas las pantallas. Reportería histórica descarga velas solo al presionar Generar reporte.</p>
  </div>;
}
