import React, { useEffect, useRef, useState } from 'react';
import { TrendingDown, TrendingUp, Target, Sparkles, Gauge, Building2, FileText, Clock3, Volume2, VolumeX, ChevronDown, ChevronUp } from 'lucide-react';
import type { ScannerModule } from '../types';
import { getScreenCapabilities, scannerDestination, type Destination } from '../navigation';
import { Button } from './ui/Button';

type Props = {
  destination: Destination;
  lastScannerModule: ScannerModule;
  onNavigate: (next: Destination) => void;
  count: number;
  alarms: Record<ScannerModule, boolean>;
  onToggleAlarm: (module: ScannerModule) => void;
};

type Item = { key: string; title: string; subtitle: string; destination: Destination; Icon?: React.ComponentType<{ className?: string }>; color?: string; scanner?: ScannerModule };

export function ModuleSelector({ destination, lastScannerModule, onNavigate, count, alarms, onToggleAlarm }: Props) {
  const capabilities = getScreenCapabilities(destination, lastScannerModule);
  const { activeModule, scannerActive, watchActive, bstocksActive, reportsPageActive, marketsActive, largeCandlesActive } = capabilities;
  const activeKey = destination.kind === 'scanner' ? destination.module : destination.kind;
  const [openMenu, setOpenMenu] = useState(false);
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches);
  const [focusKey, setFocusKey] = useState(activeKey);
  const tabRefs = useRef(new Map<string, HTMLButtonElement | null>());
  const stripRef = useRef<HTMLDivElement | null>(null);
  const items: Item[] = [
    { key: 'dips', title: 'Caídas', subtitle: 'Retrocesos y señales de rebote', destination: scannerDestination('dips'), Icon: TrendingDown, color: 'text-rose-300', scanner: 'dips' },
    { key: 'pumps', title: 'Subidas', subtitle: 'Bases laterales, rupturas e impulso', destination: scannerDestination('pumps'), Icon: TrendingUp, color: 'text-emerald-300', scanner: 'pumps' },
    { key: 'bottoms', title: 'Mínimos', subtitle: 'Mínimos de 14 días a 12 meses', destination: scannerDestination('bottoms'), Icon: Target, color: 'text-sky-300', scanner: 'bottoms' },
    { key: 'opportunities', title: 'Oportunidades', subtitle: 'Señales destacadas en ambos sentidos', destination: scannerDestination('opportunities'), Icon: Sparkles, color: 'text-violet-300', scanner: 'opportunities' },
    { key: 'pace', title: 'Ritmos', subtitle: 'Movimiento del minuto y dirección', destination: scannerDestination('pace'), Icon: Gauge, color: 'text-orange-300', scanner: 'pace' },
    { key: 'bstocks', title: 'bStocks', subtitle: 'Acciones y ETF · todos visibles', destination: { kind: 'bstocks' }, Icon: Building2, color: 'text-cyan-300' },
    { key: 'watch', title: 'Mi seguimiento', subtitle: 'Tus monedas · rebotes por período', destination: { kind: 'watch' }, color: 'text-emerald-300' },
    { key: 'largeCandles', title: 'Velas grandes', subtitle: 'Historial, frecuencia y cierre', destination: { kind: 'largeCandles' }, color: 'text-orange-300' },
    { key: 'reports', title: 'Reportería histórica', subtitle: 'Binance Spot → archivos .md', destination: { kind: 'reports' }, Icon: FileText, color: 'text-fuchsia-300' },
    { key: 'markets', title: 'Mercados abiertos', subtitle: 'Horarios y señales', destination: { kind: 'markets' }, Icon: Clock3, color: 'text-amber-300' },
  ];
  useEffect(() => {
    const media = window.matchMedia('(max-width: 639px)');
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => { setOpenMenu(false); setFocusKey(activeKey); }, [activeKey]);
  useEffect(() => {
    const strip = stripRef.current, tab = tabRefs.current.get(activeKey);
    if (!strip || !tab || strip.scrollWidth <= strip.clientWidth + 1) return;
    const left = tab.offsetLeft, right = left + tab.offsetWidth;
    if (left < strip.scrollLeft) strip.scrollLeft = left;
    else if (right > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = right - strip.clientWidth;
  }, [activeKey, mobile, openMenu]);
  const selectedOf = (item: Item) => activeKey === item.key;
  const selectedItem = items.find(selectedOf) ?? items[0];
  const scannerAlarms = items.filter(item => item.scanner);
  const activate = (item: Item) => {
    onNavigate(item.destination);
    if (mobile) setOpenMenu(false);
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!mobile || openMenu) {
      let target = -1;
      if (event.key === 'ArrowRight') target = (index + 1) % items.length;
      else if (event.key === 'ArrowLeft') target = (index - 1 + items.length) % items.length;
      else if (event.key === 'Home') target = 0;
      else if (event.key === 'End') target = items.length - 1;
      if (target >= 0) {
        event.preventDefault();
        const next = items[target];
        setFocusKey(next.key);
        tabRefs.current.get(next.key)?.focus();
        return;
      }
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      activate(items[index]);
    }
  };
  const trigger = <Button variant="secondary" size="sm" className="min-h-11 shrink-0" aria-expanded={openMenu} aria-controls="scanner-tab-list" onClick={() => setOpenMenu(value => !value)}>
    Todos los módulos {openMenu ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
  </Button>;
  return <div className="min-w-0 space-y-2" data-testid="module-selector">
    <div className={`flex min-w-0 items-center gap-2 ${mobile && !openMenu ? 'rounded-xl border border-slate-800 bg-slate-900/60 p-2' : 'flex-wrap'}`}>
      <div ref={stripRef} id="scanner-tab-list" role="tablist" aria-label="Módulos del escáner" className={`relative min-w-0 flex-1 ${mobile && !openMenu ? 'flex overflow-x-auto' : openMenu ? 'grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5' : 'flex overflow-x-auto pb-1'}`}>
        {items.map((item, index) => {
          const selected = selectedOf(item);
          const hidden = mobile && !openMenu && !selected;
          const { Icon, color } = item;
          return <button
            key={item.key}
            ref={element => { tabRefs.current.set(item.key, element); }}
            id={`module-tab-${item.key}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`module-panel-${item.key}`}
            tabIndex={mobile && !openMenu ? (selected ? 0 : -1) : focusKey === item.key ? 0 : -1}
            hidden={hidden}
            onClick={() => activate(item)}
            onFocus={() => setFocusKey(item.key)}
            onKeyDown={event => onKeyDown(event, index)}
            className={`flex min-h-11 shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors ${selected ? 'border-amber-400/70 bg-slate-800 text-amber-200' : 'border-transparent text-slate-300 hover:border-slate-700 hover:bg-slate-900'} ${mobile && openMenu ? 'w-full' : ''}`}
          >
            {Icon && <Icon className={`h-4 w-4 shrink-0 ${color ?? ''}`} />}
            <strong className="flex-1 whitespace-nowrap font-medium">{item.title}</strong>
            <span className="sr-only"> {item.subtitle}</span>
            {selected && scannerActive && item.scanner === activeModule && <span className="rounded-full bg-amber-400/15 px-1.5 text-xs text-amber-200">{count}</span>}
          </button>;
        })}
      </div>
      {trigger}
    </div>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400" data-testid="destination-summary">
      <h2 className="text-base font-semibold text-slate-100">{selectedItem.title}</h2>
      <span>{scannerActive ? `${count} coincidencias` : 'Sin escaneo detallado en esta pantalla'}</span>
      <span className="text-slate-500">{openMenu ? 'Lista completa de destinos abierta; elige uno con Enter o toque.' : selectedItem.subtitle}</span>
    </div>
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Alarmas de módulos del escáner">
      {scannerAlarms.map(item => <button key={item.key} type="button" aria-label={`Alarma de ${item.title}`} aria-pressed={alarms[item.scanner!]} onClick={() => onToggleAlarm(item.scanner!)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-800 px-2 py-1 text-xs text-slate-300 hover:border-slate-600">
        {alarms[item.scanner!] ? <Volume2 className="h-4 w-4 text-emerald-300" /> : <VolumeX className="h-4 w-4 text-slate-500" />}<span>{item.title}</span>
      </button>)}
    </div>
  </div>;
}
