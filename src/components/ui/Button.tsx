import React, { forwardRef } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'icon';

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
};

const variants: Record<ButtonVariant, string> = {
  primary: 'border-amber-300 bg-amber-400 text-slate-950 hover:bg-amber-300',
  secondary: 'border-slate-600 bg-slate-800 text-slate-100 hover:border-amber-300/70 hover:bg-slate-700',
  danger: 'border-rose-500/60 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25',
  ghost: 'border-transparent bg-transparent text-slate-300 hover:bg-slate-800 hover:text-white',
};
const sizes: Record<ButtonSize, string> = {
  sm: 'min-h-9 px-2.5 py-1.5 text-xs',
  md: 'min-h-11 px-3.5 py-2 text-sm',
  icon: 'min-h-9 min-w-9 p-2',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'sm', loading = false, type = 'button', className = '', disabled, children, ...props },
  ref,
) {
  return <button
    {...props}
    ref={ref}
    type={type}
    disabled={disabled || loading}
    aria-busy={loading || undefined}
    data-variant={variant}
    data-loading={loading ? 'true' : undefined}
    className={`inline-flex items-center justify-center gap-1.5 rounded-lg border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${variants[variant]} ${sizes[size]} ${className}`}
  >
    {loading && <span aria-hidden="true" className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />}
    {children}
  </button>;
});
