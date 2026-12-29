import React, { useEffect, useId, useState } from 'react';
import { parseDecimalDraft } from '../../utils/numericInput';

export type NumberFieldProps = {
  key?: React.Key;
  label: React.ReactNode;
  value: number | undefined;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  help?: React.ReactNode;
  unit?: string;
  id?: string;
  ariaLabel?: string;
  hideLabel?: boolean;
  required?: boolean;
  className?: string;
  inputClassName?: string;
  placeholder?: string;
};

export function NumberField({ label, value, onChange, min, max, step, help, unit, id, ariaLabel, hideLabel = false, required = false, className = '', inputClassName = '', placeholder }: NumberFieldProps) {
  const autoId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const inputId = id ?? `${autoId}-input`;
  const helpId = `${autoId}-help`;
  const errorId = `${autoId}-error`;
  const [draft, setDraft] = useState(value === undefined ? '' : String(value));
  const [error, setError] = useState('');

  useEffect(() => {
    setDraft(previous => {
      const parsed = parseDecimalDraft(previous, { min, max });
      return !parsed.error && parsed.value === value ? previous : value === undefined ? '' : String(value);
    });
  }, [value, min, max]);

  const validate = (raw: string) => {
    const parsed = parseDecimalDraft(raw, { min, max });
    if (parsed.empty) { setError(required ? 'Ingresa un valor.' : ''); return undefined; }
    if (parsed.error) { setError(parsed.error); return undefined; }
    setError('');
    return parsed.value!;
  };
  const handleChange = (raw: string) => {
    setDraft(raw);
    const parsed = parseDecimalDraft(raw, { min, max });
    if (parsed.empty) { setError(''); return; }
    if (parsed.error) { setError(parsed.error); return; }
    setError('');
    onChange(parsed.value!);
  };
  const describedBy = [help ? helpId : '', error ? errorId : ''].filter(Boolean).join(' ') || undefined;

  return <div className={`min-w-0 space-y-1 ${className}`}>
    <label htmlFor={inputId} className={hideLabel ? 'sr-only' : 'block text-xs text-slate-400'}>{label}</label>
    <div className="flex min-w-0 items-center gap-1.5">
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        aria-label={ariaLabel}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        aria-required={required || undefined}
        placeholder={placeholder}
        step={step}
        value={draft}
        onChange={event => handleChange(event.target.value)}
        onBlur={() => validate(draft)}
        onKeyDown={event => { if (event.key === 'Enter') { validate(draft); event.currentTarget.blur(); } }}
        className={`min-h-9 w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm text-white ${error ? 'border-rose-400' : ''} ${inputClassName}`}
      />
      {unit && <span className="shrink-0 text-xs text-slate-400">{unit}</span>}
    </div>
    {help && <p id={helpId} className="text-xs text-slate-400">{help}</p>}
    {error && <p id={errorId} className="text-xs text-rose-300">{error}</p>}
  </div>;
}
