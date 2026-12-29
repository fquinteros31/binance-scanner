import React, { forwardRef, useId } from 'react';

export type FieldProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> & {
  label: string;
  hint?: string;
  error?: string;
  inputClassName?: string;
};

export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, hint, error, id, className = '', inputClassName = '', 'aria-describedby': describedBy, ...props },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? `field-${autoId}`;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const description = [describedBy, hintId, errorId].filter(Boolean).join(' ') || undefined;
  return <div className={`space-y-1 ${className}`}>
    <label htmlFor={inputId} className="block text-xs text-slate-300">{label}</label>
    <input
      {...props}
      ref={ref}
      id={inputId}
      aria-describedby={description}
      aria-invalid={error ? true : props['aria-invalid']}
      className={`w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-slate-100 aria-invalid:border-rose-400 ${inputClassName}`}
    />
    {hint && <p id={hintId} className="text-xs text-slate-400">{hint}</p>}
    {error && <p id={errorId} role="alert" className="text-xs text-rose-300">{error}</p>}
  </div>;
});
