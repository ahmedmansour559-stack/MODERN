import { useEffect, useState } from 'react';

/**
 * Dynamically computes the number of compact table rows that comfortably fit
 * inside the current viewport height, differentiating Phone vs Laptop vs Desktop monitors.
 */
export function useViewportPageSize(options?: {
  rowHeight?: number;
  chromeOffset?: number;
  minRows?: number;
  maxRows?: number;
  phoneRows?: number;
}): number {
  const rowHeight = options?.rowHeight ?? 38;
  const chromeOffset = options?.chromeOffset ?? 360;
  const minRows = options?.minRows ?? 7;
  const maxRows = options?.maxRows ?? 24;
  const phoneRows = options?.phoneRows ?? 12;

  const compute = () => {
    if (typeof window === 'undefined') return 14;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 768;

    // On phones (< 768px), users scroll by touch; keep a clean fixed page size
    if (vw < 768) {
      return phoneRows;
    }

    // Laptops (typically 600-820px viewport height at 100-125% scaling) have tighter vertical space
    const effectiveChrome = vh <= 820 ? chromeOffset + 45 : chromeOffset;
    const available = Math.max(200, vh - effectiveChrome);
    return Math.max(minRows, Math.min(maxRows, Math.floor(available / rowHeight)));
  };

  const [pageSize, setPageSize] = useState<number>(compute);

  useEffect(() => {
    let timer: number | undefined;
    const onResize = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setPageSize(compute());
      }, 120);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      if (timer) window.clearTimeout(timer);
    };
  }, [rowHeight, chromeOffset, minRows, maxRows, phoneRows]);

  return pageSize;
}

/**
 * Deterministically scrolls the window so the active keyboard-highlighted row
 * is ALWAYS visible inside the viewport (never trapped inside overflow-x-auto wrappers
 * and never lagging behind rapid ArrowUp/ArrowDown keypresses).
 */
export function scrollActiveRowIntoView(
  container: HTMLElement | null,
  attrValue: string,
  options?: { forceCenter?: boolean },
): void {
  const root: ParentNode = container || document;
  window.requestAnimationFrame(() => {
    const el =
      root.querySelector<HTMLElement>(`[data-kbd-active-row="${attrValue}"]`) ||
      document.querySelector<HTMLElement>(`[data-kbd-active-row="${attrValue}"]`);
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;
    const isPhone = (window.innerWidth || 1280) < 768;
    const topSafe = isPhone ? 95 : 130;
    const bottomSafe = isPhone ? 95 : 85;

    const outAbove = rect.top < topSafe;
    const outBelow = rect.bottom > vh - bottomSafe;
    if (!options?.forceCenter && !outAbove && !outBelow) return;

    const currentScrollY = window.scrollY || document.documentElement.scrollTop || 0;
    let nextScrollY = currentScrollY;

    if (options?.forceCenter) {
      // On page flip, position the row comfortably in the upper third of the viewport
      const targetTop = Math.min(vh * 0.34, topSafe + 60);
      nextScrollY = currentScrollY + rect.top - targetTop;
    } else if (outAbove) {
      nextScrollY = currentScrollY + rect.top - (topSafe + 18);
    } else if (outBelow) {
      nextScrollY = currentScrollY + rect.bottom - (vh - bottomSafe - 18);
    }

    // Use 'instant' so CSS `scroll-behavior: smooth` never lags or cancels rapid arrow navigation
    window.scrollTo({
      top: Math.max(0, Math.round(nextScrollY)),
      behavior: 'instant' as ScrollBehavior,
    });
  });
}
