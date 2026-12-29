import React from 'react';
import { CircleAlert, Clock, DatabaseZap, HardDrive, LoaderCircle, SearchX, TriangleAlert } from 'lucide-react';
import { Button } from './Button';

export type AsyncStateVariant = 'initial' | 'partial' | 'empty' | 'no-coverage' | 'stale' | 'limited' | 'storage';

export type AsyncStateProps = {
  variant: AsyncStateVariant;
  title?: string;
  detail?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  progress?: { done: number; total: number };
  errors?: number;
  compact?: boolean;
  className?: string;
  role?: 'status' | 'alert';
  busy?: boolean;
};

const defaults: Record<AsyncStateVariant, { title: string; detail?: string; action?: string }> = {
  initial: { title: 'Verificando pares Spot.', detail: 'Indicaremos el progreso cuando esté disponible.' },
  partial: { title: 'Analizando pares', detail: 'Algunos pares aún no tienen resultado.', action: 'Ver errores y reintentar fallidos' },
  empty: { title: 'Ningún par cumple estos filtros', detail: 'Ajusta o quita los filtros de vista para ampliar la búsqueda.', action: 'Quitar filtros de vista' },
  'no-coverage': { title: 'Faltan 3 velas para calcular el mínimo', detail: 'Revisa el período y vuelve a consultar cuando haya historial completo.', action: 'Ver período y volver a consultar' },
  stale: { title: 'Última lectura válida hace 2 min', detail: 'Los datos vencidos no generan alertas. Muestra la fecha y vuelve a intentar.', action: 'Mostrar fecha y reintentar' },
  limited: { title: 'Reintento disponible en 01:12', detail: 'La pausa rige solo esta pestaña y no repite anuncios cada segundo.' },
  storage: { title: 'El servidor local de reportes no está disponible', detail: 'Inicia la aplicación con npm run dev, npm start o npm run preview y comprueba de nuevo.', action: 'Ver instrucciones y comprobar de nuevo' },
};

const icons: Record<AsyncStateVariant, React.ComponentType<{ className?: string }>> = {
  initial: LoaderCircle,
  partial: TriangleAlert,
  empty: SearchX,
  'no-coverage': DatabaseZap,
  stale: Clock,
  limited: CircleAlert,
  storage: HardDrive,
};

export function AsyncState({ variant, title, detail, actionLabel, onAction, actionDisabled = false, progress, errors = 0, compact = false, className = '', role, busy = false }: AsyncStateProps) {
  const preset = defaults[variant];
  const Icon = icons[variant];
  const resolvedTitle = title ?? (variant === 'partial' && progress ? `${progress.done} de ${progress.total} analizados · ${errors} con error` : preset.title);
  const resolvedDetail = detail ?? preset.detail;
  const resolvedAction = actionLabel ?? preset.action;
  const resolvedRole = role ?? (variant === 'storage' ? 'alert' : 'status');
  const live = variant === 'limited' ? 'off' : 'polite';
  return <div role={resolvedRole} aria-live={live} aria-busy={busy || variant === 'initial' || undefined} className={`flex min-w-0 flex-wrap items-start gap-3 rounded-xl border border-slate-700 bg-slate-900/70 px-3 ${compact ? 'py-2' : 'py-3'} text-xs text-slate-300 ${className}`}>
    <Icon className={`mt-0.5 h-4 w-4 shrink-0 text-amber-300 ${variant === 'initial' ? 'animate-spin' : ''}`} aria-hidden="true" />
    <div className="min-w-0 flex-1 space-y-1">
      <p className="font-medium text-slate-100">{resolvedTitle}</p>
      {resolvedDetail && <p className="break-words text-slate-400">{resolvedDetail}</p>}
      {progress && progress.total > 0 && <progress className="h-2 w-full max-w-sm accent-amber-400" max={progress.total} value={progress.done} aria-label={`${progress.done} de ${progress.total} procesados`} />}
      {resolvedAction && onAction && <div className="pt-1"><Button variant="secondary" size="sm" onClick={onAction} disabled={actionDisabled}>{resolvedAction}</Button></div>}
    </div>
  </div>;
}
