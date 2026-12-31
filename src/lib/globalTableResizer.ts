import { useEffect } from 'react';

const STORAGE_KEY = 'mtc_global_table_col_widths_v1';

type SavedWidthsMap = Record<string, Record<number, number>>;

function loadSavedWidths(): SavedWidthsMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedWidthsMap) : {};
  } catch {
    return {};
  }
}

function saveWidth(tableSig: string, colIdx: number, width: number | null) {
  try {
    const all = loadSavedWidths();
    if (!all[tableSig]) all[tableSig] = {};
    if (width === null) {
      delete all[tableSig][colIdx];
    } else {
      all[tableSig][colIdx] = Math.round(width);
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore quota errors
  }
}

function getTableSignature(table: HTMLTableElement): string {
  const explicit = table.getAttribute('data-resize-key');
  if (explicit) return explicit;
  const ths = Array.from(table.querySelectorAll('thead tr:first-child th'));
  const labels = ths
    .map((th) => (th.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 18))
    .join('|');
  return `tbl:${ths.length}:${labels.slice(0, 120)}`;
}

function attachTableResizers(root: ParentNode, savedAll: SavedWidthsMap) {
  const tables = Array.from(root.querySelectorAll('table')) as HTMLTableElement[];
  for (const table of tables) {
    // Skip tables that manage their own React column resizer (e.g., Sahl Sales/Purchases & Inventory Audit)
    if (
      table.getAttribute('data-no-auto-resize') === 'true' ||
      table.closest('[data-no-auto-resize="true"]')
    ) {
      continue;
    }
    const headerRow = table.querySelector('thead tr:first-child');
    if (!headerRow) continue;
    const ths = Array.from(headerRow.children).filter(
      (el): el is HTMLTableCellElement => el.tagName === 'TH',
    );
    if (ths.length < 2) continue;

    const sig = getTableSignature(table);
    const savedForTable = savedAll[sig];

    ths.forEach((th, colIdx) => {
      // Restore saved width if available
      if (savedForTable && typeof savedForTable[colIdx] === 'number' && !th.dataset.mtcWidthApplied) {
        const w = Math.max(44, Math.min(900, savedForTable[colIdx]));
        th.style.width = `${w}px`;
        th.style.minWidth = `${w}px`;
        th.dataset.mtcWidthApplied = '1';
      }

      if (th.querySelector('.mtc-col-resizer')) return;
      // Don't put a resize handle on tiny checkbox-only first column
      if (colIdx === 0 && th.querySelector('input[type="checkbox"]') && !(th.textContent || '').trim()) {
        return;
      }

      const computedPos = window.getComputedStyle(th).position;
      if (computedPos === 'static') {
        th.style.position = 'relative';
      }

      const handle = document.createElement('span');
      handle.className = 'mtc-col-resizer';
      handle.title = 'اسحب لتغيير عرض العمود (نقرة مزدوجة للاستعادة)';
      handle.setAttribute('aria-hidden', 'true');
      handle.style.cssText = [
        'position:absolute',
        'top:0',
        'bottom:0',
        'left:0',
        'width:8px',
        'cursor:col-resize',
        'user-select:none',
        'touch-action:none',
        'z-index:10',
        'display:flex',
        'align-items:center',
        'justify-content:center',
      ].join(';');

      const bar = document.createElement('span');
      bar.style.cssText = [
        'width:2px',
        'height:60%',
        'border-radius:2px',
        'background:rgba(148,163,184,0.35)',
        'transition:background 0.15s,width 0.15s',
        'pointer-events:none',
      ].join(';');
      handle.appendChild(bar);

      handle.addEventListener('mouseenter', () => {
        bar.style.background = '#0284c7';
        bar.style.width = '3px';
      });
      handle.addEventListener('mouseleave', () => {
        bar.style.background = 'rgba(148,163,184,0.35)';
        bar.style.width = '2px';
      });

      handle.addEventListener('click', (e) => {
        e.stopPropagation();
      });

      handle.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        th.style.width = '';
        th.style.minWidth = '';
        saveWidth(sig, colIdx, null);
      });

      const startDrag = (startX: number) => {
        const isRtl = window.getComputedStyle(table).direction === 'rtl';
        const startWidth = th.getBoundingClientRect().width;
        bar.style.background = '#0369a1';
        bar.style.width = '3px';
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';

        const onMove = (clientX: number) => {
          const dx = clientX - startX;
          // In RTL, left edge is the trailing edge: moving left (dx < 0) widens the column
          const nextWidth = Math.max(44, Math.min(900, startWidth + (isRtl ? -dx : dx)));
          th.style.width = `${Math.round(nextWidth)}px`;
          th.style.minWidth = `${Math.round(nextWidth)}px`;
        };

        const onMouseMove = (ev: MouseEvent) => onMove(ev.clientX);
        const onTouchMove = (ev: TouchEvent) => {
          if (ev.touches[0]) onMove(ev.touches[0].clientX);
        };

        const cleanup = () => {
          document.body.style.cursor = '';
          document.body.style.userSelect = '';
          bar.style.background = 'rgba(148,163,184,0.35)';
          bar.style.width = '2px';
          const finalW = th.getBoundingClientRect().width;
          saveWidth(sig, colIdx, finalW);
          window.removeEventListener('mousemove', onMouseMove);
          window.removeEventListener('mouseup', cleanup);
          window.removeEventListener('touchmove', onTouchMove);
          window.removeEventListener('touchend', cleanup);
        };

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', cleanup);
        window.addEventListener('touchmove', onTouchMove, { passive: true });
        window.addEventListener('touchend', cleanup);
      };

      handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        startDrag(e.clientX);
      });

      handle.addEventListener(
        'touchstart',
        (e) => {
          if (!e.touches[0]) return;
          e.stopPropagation();
          startDrag(e.touches[0].clientX);
        },
        { passive: true },
      );

      th.appendChild(handle);
    });
  }
}

/**
 * Automatically enables drag-to-resize column widths on every HTML table across all screens
 * (Reports, Invoices, Inventory, Accounting, Maintenance, Quotations, Daily Journal, etc.)
 * with automatic localStorage persistence and RTL support.
 */
export function useGlobalTableColumnResize() {
  useEffect(() => {
    let timerId: number | null = null;
    const run = () => {
      timerId = null;
      attachTableResizers(document, loadSavedWidths());
    };
    const schedule = (mutations: MutationRecord[]) => {
      let hasTableRelevantNode = false;
      for (let i = 0; i < mutations.length; i++) {
        const added = mutations[i].addedNodes;
        for (let j = 0; j < added.length; j++) {
          const node = added[j];
          if (node.nodeType !== 1) continue;
          const el = node as HTMLElement;
          const tag = el.tagName;
          if (tag === 'TABLE' || tag === 'THEAD' || tag === 'TH' || el.querySelector?.('table')) {
            hasTableRelevantNode = true;
            break;
          }
        }
        if (hasTableRelevantNode) break;
      }
      if (!hasTableRelevantNode) return;
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(run, 250);
    };

    run();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, []);
}
