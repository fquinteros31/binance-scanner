import { useEffect, useState } from 'react';
import type { LargeProgress } from './service';

export function ScanProgress({ progress, running, startedAt, onCancel, partialCount = 0, rowCount = 0, buttonClass }: {
  progress: LargeProgress;
  running: boolean;
  startedAt?: number;
  onCancel: () => void;
  partialCount?: number;
  rowCount?: number;
  buttonClass: string;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running]);
  const elapsed = startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
  const elapsedLabel = `${Math.floor(elapsed / 60)} min ${String(elapsed % 60).padStart(2, '0')} s`;
  return <div className="space-y-1">
    <div className="flex flex-wrap items-center gap-3">
      {running && <button type="button" className={buttonClass} onClick={onCancel}>Cancelar</button>}
      <span role="status" className="text-sm text-slate-300">{progress.message}{progress.total > 0 && ` · ${progress.done}/${progress.total} monedas · ${progress.requests} consultas`} · <span data-testid="scan-elapsed">Tiempo transcurrido: {elapsedLabel}</span></span>
      {rowCount > 0 && <span data-testid="scan-partial-summary" className="text-xs text-amber-300">Resultados parciales: {partialCount} de {rowCount}</span>}
    </div>
    {progress.total > 0 && <progress className="w-full" max={progress.total} value={progress.done} />}
  </div>;
}
