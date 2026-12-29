import { useEffect } from 'react';

const FOCUSABLE = 'a,button,input,select,textarea,summary,[tabindex],[contenteditable]';

// A horizontal table scroller prevents CSS sticky from following the page's
// vertical scroll. This viewport copy keeps the real table and its sorting
// controls as the single source of truth.
export function StickyTableHeaders() {
  useEffect(() => {
    const root = document.querySelector('main');
    if (!root) return;
    const overlay = document.createElement('div');
    overlay.dataset.stickyTableHeader = '';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.setAttribute('role', 'presentation');
    Object.assign(overlay.style, { position: 'fixed', top: '0', left: '0', zIndex: '35', overflow: 'hidden', display: 'none', background: '#0f172a', boxShadow: '0 6px 18px rgba(0,0,0,.4)' });
    document.body.appendChild(overlay);

    let active: HTMLTableElement | null = null;
    let clone: HTMLTableElement | null = null;
    let frame = 0;
    let tables: HTMLTableElement[] = [];
    let signature = '';
    let rootObserver: MutationObserver | null = null;
    let tableResize: ResizeObserver | null = null;

    const horizontalScroller = (table: HTMLTableElement) => {
      let parent = table.parentElement;
      while (parent && parent !== root && parent !== document.body) {
        const overflow = getComputedStyle(parent).overflowX;
        if (parent.scrollWidth > parent.clientWidth + 1 && (overflow === 'auto' || overflow === 'scroll')) return parent;
        parent = parent.parentElement;
      }
      return null;
    };
    const scanTables = () => {
      tables = Array.from(root.querySelectorAll<HTMLTableElement>('table')).filter(table => {
        const style = getComputedStyle(table);
        return !!table.tHead && !!table.querySelector('tbody') && style.display !== 'none' && table.getClientRects().length > 0;
      });
    };
    const modalOpen = () => Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"], dialog[open], .fixed.inset-0')).some(element => {
      if (element === overlay || element.dataset.stickyTableHeader !== undefined) return false;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = element.getBoundingClientRect();
      return rect.width >= window.innerWidth * 0.5 && rect.height >= window.innerHeight * 0.5;
    });
    const headerSignature = (head: HTMLTableSectionElement) => Array.from(head.rows[0]?.cells ?? []).map(cell => `${cell.getAttribute('aria-sort') ?? ''}:${cell.textContent?.trim() ?? ''}:${cell.colSpan}`).join('|');
    const sanitizeClone = (node: HTMLElement) => {
      node.removeAttribute('id');
      node.querySelectorAll('[id]').forEach(child => child.removeAttribute('id'));
      node.querySelectorAll<HTMLElement>(FOCUSABLE).forEach(control => {
        control.tabIndex = -1;
        control.setAttribute('tabindex', '-1');
      });
    };
    const rebuild = () => {
      if (!active?.tHead) return;
      const head = active.tHead;
      const original = Array.from(head.querySelectorAll<HTMLTableCellElement>('th'));
      const table = document.createElement('table');
      table.className = active.className;
      table.dataset.stickyClone = '';
      table.setAttribute('aria-hidden', 'true');
      table.style.tableLayout = 'fixed';
      table.style.width = `${active.getBoundingClientRect().width}px`;
      const copied = head.cloneNode(true) as HTMLTableSectionElement;
      sanitizeClone(copied);
      const copiedCells = Array.from(copied.querySelectorAll<HTMLTableCellElement>('th'));
      original.forEach((cell, index) => {
        const target = copiedCells[index];
        if (!target) return;
        const width = cell.getBoundingClientRect().width;
        target.style.width = `${width}px`;
        target.style.minWidth = `${width}px`;
        target.style.maxWidth = `${width}px`;
        const background = getComputedStyle(cell).backgroundColor;
        target.style.backgroundColor = background === 'rgba(0, 0, 0, 0)' ? '#0f172a' : background;
        const cellStyle = getComputedStyle(cell);
        if (cellStyle.position === 'sticky') {
          target.style.position = 'sticky';
          target.style.left = cell.style.left || cellStyle.left;
          target.style.zIndex = cellStyle.zIndex;
        }
      });
      table.appendChild(copied);
      overlay.replaceChildren(table);
      clone = table;
      signature = headerSignature(head);
    };
    const changeActive = (next: HTMLTableElement | null) => {
      if (active === next) return;
      tableResize?.disconnect();
      active = next;
      clone = null;
      signature = '';
      if (!active) {
        overlay.style.display = 'none';
        overlay.replaceChildren();
        document.documentElement.style.removeProperty('--sticky-table-offset');
        return;
      }
      rebuild();
      tableResize = new ResizeObserver(() => schedule());
      tableResize.observe(active);
    };
    const refresh = () => {
      frame = 0;
      // Lecturas de geometría antes de escribir estilos.
      const globalHeader = document.querySelector<HTMLElement>('header');
      let globalTop = 0;
      if (globalHeader) {
        const headerStyle = getComputedStyle(globalHeader);
        if ((headerStyle.position === 'fixed' || headerStyle.position === 'sticky') && globalHeader.getBoundingClientRect().top <= 1) globalTop = Math.max(0, globalHeader.getBoundingClientRect().bottom);
      }
      const blockedByModal = modalOpen();
      let next: HTMLTableElement | null = null;
      let geometry: { left: number; width: number; height: number; scrollLeft: number } | null = null;
      let nextSignature = '';
      if (!blockedByModal) {
        for (const table of tables) {
          const head = table.tHead;
          if (!head) continue;
          const headRect = head.getBoundingClientRect();
          const bodyRect = table.getBoundingClientRect();
          if (headRect.bottom <= globalTop && bodyRect.bottom > headRect.height + globalTop + 2) { next = table; break; }
        }
        if (next?.tHead) {
          const scroller = horizontalScroller(next);
          const rect = (scroller ?? next).getBoundingClientRect();
          const headRect = next.tHead.getBoundingClientRect();
          geometry = { left: Math.max(0, rect.left), width: Math.max(0, Math.min(rect.width, window.innerWidth - Math.max(0, rect.left))), height: headRect.height, scrollLeft: scroller?.scrollLeft ?? 0 };
          nextSignature = headerSignature(next.tHead);
        }
      }
      if (next !== active) changeActive(next);
      if (!next || !active || !clone || !geometry) {
        overlay.style.display = 'none';
        document.documentElement.style.removeProperty('--sticky-table-offset');
        return;
      }
      if (nextSignature !== signature) rebuild();
      overlay.style.top = `${globalTop}px`;
      overlay.style.left = `${geometry.left}px`;
      overlay.style.width = `${geometry.width}px`;
      overlay.style.height = `${geometry.height}px`;
      overlay.style.display = 'block';
      clone.style.transform = `translateX(${-geometry.scrollLeft}px)`;
      document.documentElement.style.setProperty('--sticky-table-offset', `${globalTop + geometry.height}px`);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(refresh); };
    const onStructureChange = () => { scanTables(); schedule(); };
    const onScroll = () => schedule();
    const onClickDocument = () => schedule();
    const onFocusDocument = () => schedule();
    const preventPressFocus = (event: Event) => { event.preventDefault(); };
    const onCloneClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const cell = target?.closest('th');
      if (!cell || !active?.tHead || !clone?.tHead) return;
      const cells = Array.from(clone.tHead.querySelectorAll('th'));
      const index = cells.indexOf(cell as HTMLTableCellElement);
      if (index < 0) return;
      const realCell = active.tHead.querySelectorAll('th')[index];
      const control = realCell?.querySelector<HTMLElement>('button, a, [tabindex]');
      if (!control) return;
      event.preventDefault();
      event.stopPropagation();
      control.click();
    };
    overlay.addEventListener('pointerdown', preventPressFocus);
    overlay.addEventListener('mousedown', preventPressFocus);
    overlay.addEventListener('click', onCloneClick);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    document.addEventListener('click', onClickDocument, true);
    document.addEventListener('focusin', onFocusDocument, true);
    rootObserver = new MutationObserver(onStructureChange);
    rootObserver.observe(document.body, { childList: true, subtree: true });
    scanTables();
    schedule();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      rootObserver?.disconnect();
      tableResize?.disconnect();
      overlay.removeEventListener('pointerdown', preventPressFocus);
      overlay.removeEventListener('mousedown', preventPressFocus);
      overlay.removeEventListener('click', onCloneClick);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
      document.removeEventListener('click', onClickDocument, true);
      document.removeEventListener('focusin', onFocusDocument, true);
      overlay.remove();
      document.documentElement.style.removeProperty('--sticky-table-offset');
    };
  }, []);
  return null;
}
