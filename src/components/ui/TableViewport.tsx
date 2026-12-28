import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';

type TableViewportProps = {
  label: string;
  children: React.ReactNode;
  testId?: string;
  className?: string;
};

// Contenedor horizontal para tablas anchas: contiene el desborde dentro de la región
// sin tocar el scroll vertical de la página y conserva la etiqueta real de la tabla.
export const TableViewport = forwardRef<HTMLDivElement, TableViewportProps>(function TableViewport({ label, children, testId, className = '' }, forwardedRef) {
  const ref = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [atEnd, setAtEnd] = useState(true);
  useImperativeHandle(forwardedRef, () => ref.current as HTMLDivElement);

  const measure = useCallback(() => {
    const node = ref.current;
    if (!node) return;
    const hasOverflow = node.scrollWidth > node.clientWidth + 1;
    setOverflow(hasOverflow);
    setAtEnd(!hasOverflow || node.scrollLeft + node.clientWidth >= node.scrollWidth - 1);
  }, []);

  useEffect(() => {
    measure();
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    const table = node.querySelector('table');
    if (table) observer.observe(table);
    return () => observer.disconnect();
  }, [measure]);

  return <div
    ref={ref}
    role="region"
    aria-label={label}
    tabIndex={overflow ? 0 : undefined}
    data-testid={testId}
    data-overflow={overflow ? 'true' : 'false'}
    onScroll={measure}
    className={`min-w-0 w-full max-w-full overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400 ${overflow && !atEnd ? '[box-shadow:inset_-14px_0_12px_-12px_rgba(56,189,248,0.35)]' : ''} ${className}`}
  >
    {children}
  </div>;
});
