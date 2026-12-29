import React from 'react';
import { History, Sliders, Volume2, VolumeX, Wrench } from 'lucide-react';
import type { SoundConfig } from '../types';
import { Button } from './ui/Button';
import { StatusBadge } from './ui/StatusBadge';
import { PerformancePanel } from './PerformancePanel';

type Props = {
  feedLabel: string;
  live: boolean;
  marketsActive: boolean;
  pairs: number;
  lastValidAt?: number;
  now: number;
  pauseLabel?: string;
  rateLimited: boolean;
  sound: SoundConfig;
  historyCount: number;
  historyUnread?: number;
  onToggleMute: () => void;
  onOpenSettings: () => void;
  onOpenHistory: () => void;
  onOpenPlanner: () => void;
  onPlayTest: () => void;
};

function timeLabel(at: number | undefined) {
  return at ? new Date(at).toLocaleTimeString('es-CL', { hour12: false }) : 'sin lectura válida';
}

export function AppHeader({ feedLabel, live, marketsActive, pairs, lastValidAt, now, pauseLabel, rateLimited, sound, historyCount, historyUnread = 0, onToggleMute, onOpenSettings, onOpenHistory, onOpenPlanner, onPlayTest }: Props) {
  const tools = <>
    <Button variant="secondary" title="Prueba manual de sonido; no es una alerta de mercado" onClick={onPlayTest}>Probar sonido (manual)</Button>
    <PerformancePanel />
    <Button variant="primary" onClick={onOpenPlanner}>Simulador</Button>
  </>;
  return <header className="border-b border-slate-800 bg-slate-950/95 px-3 sm:px-6 lg:px-8 py-1.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold tracking-tight text-slate-50">Spot Scanner</h1>
          <StatusBadge tone={live ? 'up' : rateLimited ? 'pending' : 'neutral'}>{live ? 'En vivo' : marketsActive ? 'Mercados abiertos' : feedLabel}</StatusBadge>
        </div>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
          <span>{marketsActive ? 'Datos del submódulo activo' : `${pairs} pares verificados`}</span>
          <span>Última lectura válida: {timeLabel(lastValidAt)}</span>
          {rateLimited && pauseLabel && <span role="status" className="text-amber-300">{pauseLabel}</span>}
          {!rateLimited && now > 0 && <span className="sr-only">Reloj de mercado activo</span>}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <StatusBadge tone={sound.muteAll ? 'pending' : 'neutral'}>{sound.muteAll ? 'Silencio global' : 'Sonido activo'}</StatusBadge>
        <Button variant="ghost" size="icon" title={sound.muteAll ? 'Reactivar todas las alertas' : 'Silenciar todas las alertas'} onClick={onToggleMute} aria-label={sound.muteAll ? 'Reactivar alertas' : 'Silenciar todas las alertas'} aria-pressed={sound.muteAll}>
          {sound.muteAll ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </Button>
        <Button variant="ghost" size="icon" onClick={onOpenSettings} aria-label="Ajustes de alertas"><Sliders size={16} /></Button>
        <Button variant="ghost" size="sm" onClick={onOpenHistory} aria-label="Historial de alertas" title={historyUnread > 0 ? `${historyUnread} alertas sin leer de ${historyCount}` : `${historyCount} alertas guardadas`}><History size={16} />{historyUnread > 0 && <span data-testid="history-unread" className="rounded-full bg-amber-400 px-1 text-[10px] font-semibold text-slate-950">{historyUnread > 99 ? '99+' : historyUnread}</span>}<span aria-hidden="true" className={historyUnread > 0 ? 'sr-only' : undefined}>{historyCount > 99 ? '99+' : historyCount}</span></Button>
        <div className="hidden md:flex items-center gap-1.5">{tools}</div>
        <details className="relative md:hidden">
          <summary className="inline-flex min-h-9 list-none cursor-pointer items-center gap-1 rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-100"><Wrench className="h-4 w-4" />Herramientas</summary>
          <div className="absolute right-0 z-50 mt-2 flex w-64 flex-col gap-2 rounded-xl border border-slate-700 bg-slate-950 p-3 shadow-xl">{tools}</div>
        </details>
      </div>
    </div>
  </header>;
}
