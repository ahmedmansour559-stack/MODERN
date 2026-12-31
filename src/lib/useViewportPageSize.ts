import { useEffect, useState } from 'react';

/**
 * Dynamically computes the number of compact table rows that comfortably fit
 * inside the current viewport height, updating smoothly on window resize.
 */
export function useViewportPageSize(options?: {
  rowHeight?: number;
  chromeOffset?: number;
  minRows?: number;
  maxRows?: number;
}): number {
  const rowHeight = options?.rowHeight ?? 38;
  const chromeOffset = options?.chromeOffset ?? 360;
  const minRows = options?.minRows ?? 8;
  const maxRows = options?.maxRows ?? 25;

  const compute = () => {
    if (typeof window === 'undefined') return 15;
    const available = Math.max(240, window.innerHeight - chromeOffset);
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
  }, [rowHeight, chromeOffset, minRows, maxRows]);

  return pageSize;
}

/**
 * Scrolls the currently highlighted table row smoothly into the visible viewport
 * so the keyboard cursor never disappears above or below the fold when moving rows or pages.
 */
export function scrollActiveRowIntoView(
  container: HTMLElement | null,
  attrValue: string,
): void {
  if (!container) return;
  window.requestAnimationFrame(() => {
    const el = container.querySelector<HTMLElement>(`[data-kbd-active-row="${attrValue}"]`);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const topMargin = 110;
    const bottomMargin = 70;
    if (rect.top < topMargin || rect.bottom > window.innerHeight - bottomMargin) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  });
}
