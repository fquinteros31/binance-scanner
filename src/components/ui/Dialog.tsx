import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export type DialogWidth = 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl' | '5xl' | '6xl';

const widthClass: Record<DialogWidth, string> = {
  sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-lg', xl: 'max-w-xl', '2xl': 'max-w-2xl', '3xl': 'max-w-3xl', '4xl': 'max-w-4xl', '5xl': 'max-w-5xl', '6xl': 'max-w-6xl',
};

export type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  actions?: React.ReactNode;
  side?: boolean;
  width?: DialogWidth;
  closeLabel?: string;
  hideClose?: boolean;
  initialFocus?: 'title' | 'first-field';
  returnFocusTo?: HTMLElement | null;
  headerExtra?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
};

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Dialog({
  open, onClose, title, description, children, actions, side = false, width = 'lg', closeLabel = 'Cerrar', hideClose = false,
  initialFocus = 'title', returnFocusTo = null, headerExtra, className = '', bodyClassName = '',
}: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const returnFocusRef = useRef(returnFocusTo);
  returnFocusRef.current = returnFocusTo;
  const previousFocus = useRef<HTMLElement | null>(null);
  const previousOverflow = useRef('');
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const titleId = `${baseId}-title`;
  const descriptionId = `${baseId}-description`;

  const restore = () => {
    document.body.style.overflow = previousOverflow.current;
    const preferred = returnFocusRef.current;
    const captured = previousFocus.current;
    const target = preferred && preferred.isConnected ? preferred : captured && captured.isConnected && captured !== document.body && captured.getClientRects().length > 0 ? captured : null;
    previousFocus.current = null;
    if (target && !target.hasAttribute('disabled')) target.focus({ preventScroll: true });
    else document.getElementById('resultados')?.focus({ preventScroll: true });
  };
  const focusInitial = () => {
    const element = dialogRef.current;
    if (!element) return;
    const marked = element.querySelector<HTMLElement>('[data-dialog-initial-focus]');
    const firstField = element.querySelector<HTMLElement>('input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])');
    const target = initialFocus === 'first-field' ? (marked ?? firstField) : (marked ?? titleRef.current);
    (target ?? titleRef.current)?.focus({ preventScroll: true });
  };

  useEffect(() => {
    const element = dialogRef.current;
    if (!element || !open) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previousOverflow.current = document.body.style.overflow;
    if (!element.open) {
      if (typeof element.showModal === 'function') element.showModal();
      else element.setAttribute('open', '');
    }
    document.body.style.overflow = 'hidden';
    focusInitial();
    return () => {
      if (element.open) element.close();
      restore();
    };
  }, [open]);

  const onCancel = (event: React.SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    onClose();
  };
  const onBackdrop = (event: React.MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) onClose();
  };
  const onKeyDown = (event: React.KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Tab') return;
    const element = dialogRef.current;
    if (!element) return;
    const focusables: HTMLElement[] = Array.from(element.querySelectorAll(FOCUSABLE)).filter((item): item is HTMLElement => item instanceof HTMLElement && item.getClientRects().length > 0 && !item.hasAttribute('hidden'));
    if (!focusables.length) {
      event.preventDefault();
      titleRef.current?.focus();
      return;
    }
    const first = focusables[0], last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === titleRef.current || !element.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  if (!open) return null;
  return createPortal(
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={onCancel}
      onClick={onBackdrop}
      onKeyDown={onKeyDown}
      className={`m-auto w-full overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-2xl backdrop:bg-slate-950/80 backdrop:backdrop-blur-sm ${side ? 'ml-auto mr-0 my-auto h-[92dvh] max-h-[92dvh] rounded-r-none border-y-0 border-r-0' : 'max-h-[92dvh]'} ${widthClass[width]} ${className}`}
    >
      <div className={`flex max-h-[92dvh] min-h-0 flex-col ${side ? 'h-full' : ''}`}>
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-800 bg-slate-950/80 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 ref={titleRef} id={titleId} tabIndex={-1} className="text-base font-semibold text-white outline-none">{title}</h2>
            {description && <div id={descriptionId} className="mt-1 text-xs text-slate-400">{description}</div>}
            {headerExtra}
          </div>
          {!hideClose && <button type="button" aria-label={closeLabel} onClick={onClose} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-slate-700 p-1.5 text-slate-300 transition hover:border-amber-300 hover:text-white"><X className="h-4 w-4" aria-hidden="true" /></button>}
        </header>
        <div className={`min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5 ${bodyClassName}`}>{children}</div>
        {actions && <footer className="shrink-0 border-t border-slate-800 bg-slate-950/80 px-4 py-3 sm:px-5">{actions}</footer>}
      </div>
    </dialog>,
    document.body,
  );
}
