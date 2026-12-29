import type { SelectionExplanation as SelectionExplanationData } from '../utils/moduleSelection';

export function SelectionExplanation({ title, reasons, excludedBy, missingData, pinned, testId, className = '' }: SelectionExplanationData & { testId?: string; className?: string }) {
  const hasReasons = reasons.length > 0;
  const hasExcluded = excludedBy.length > 0;
  const hasMissing = missingData.length > 0;
  if (!hasReasons && !hasExcluded && !hasMissing && !pinned) return null;
  return <section aria-label={title} data-testid={testId} className={`min-w-0 space-y-2 rounded-xl border border-slate-700 bg-slate-950/70 p-3 text-xs text-slate-300 ${className}`}>
    <h3 className="font-semibold text-slate-100">{title}</h3>
    {pinned && <p className="font-medium text-amber-300">Aparece por la estrella.</p>}
    {hasReasons && <ul className="list-disc space-y-1 pl-4">{reasons.map((reason, index) => <li key={`${reason}-${index}`}>{reason}</li>)}</ul>}
    {hasExcluded && <div className="space-y-1">
      <p className="font-medium text-rose-200">No cumple:</p>
      <ul className="list-disc space-y-1 pl-4">{excludedBy.map((reason, index) => <li key={`${reason}-${index}`}>{reason}</li>)}</ul>
    </div>}
    {hasMissing && <div className="space-y-1">
      <p className="font-medium text-amber-200">Datos faltantes:</p>
      <ul className="list-disc space-y-1 pl-4">{missingData.map((reason, index) => <li key={`${reason}-${index}`}>{reason}</li>)}</ul>
    </div>}
  </section>;
}
