import React, { useEffect, useRef, useState } from 'react';
import { Eye, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';

interface A4PreviewViewportProps {
  children: React.ReactNode;
  sheetWidthPx?: number;
  titleHint?: string;
}

/**
 * Responsive A4 Print Preview viewport:
 * - On desktop (>= sheetWidthPx + padding), renders the A4 document at natural 100% size.
 * - On phones / narrow screens, scales the full 794px A4 sheet cleanly to fit screen width
 *   so the customer name, all item columns, prices, totals, and signatures are clearly
 *   readable before printing, with Fit / Zoom-In / Zoom-Out controls.
 * - During @media print and html2canvas PDF capture, all preview scaling is stripped.
 */
export const A4PreviewViewport: React.FC<A4PreviewViewportProps> = ({
  children,
  sheetWidthPx = 794,
  titleHint = 'معاينة قبل الطباعة — راجع اسم العميل والأصناف ثم اضغط طباعة',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [fitScale, setFitScale] = useState(1);
  const [zoomMode, setZoomMode] = useState<'fit' | 'custom'>('fit');
  const [customScale, setCustomScale] = useState(1);
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateScale = () => {
      const available = el.clientWidth - 16;
      if (available <= 0) return;
      const next = available < sheetWidthPx ? Math.max(0.32, available / sheetWidthPx) : 1;
      setFitScale(next);
    };

    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    window.addEventListener('orientationchange', updateScale);
    return () => {
      ro.disconnect();
      window.removeEventListener('orientationchange', updateScale);
    };
  }, [sheetWidthPx]);

  useEffect(() => {
    const inner = sheetRef.current;
    if (!inner) return;
    const updateHeight = () => {
      const h = inner.scrollHeight || inner.offsetHeight;
      if (h > 0) setMeasuredHeight(h);
    };
    updateHeight();
    const ro = new ResizeObserver(updateHeight);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [children]);

  const activeScale = zoomMode === 'fit' ? fitScale : customScale;
  const isScaledDown = activeScale < 0.99;

  const handleZoomIn = () => {
    const base = zoomMode === 'fit' ? fitScale : customScale;
    setZoomMode('custom');
    setCustomScale(Math.min(1.25, Number((base + 0.15).toFixed(2))));
  };

  const handleZoomOut = () => {
    const base = zoomMode === 'fit' ? fitScale : customScale;
    setZoomMode('custom');
    setCustomScale(Math.max(0.32, Number((base - 0.15).toFixed(2))));
  };

  const handleResetFit = () => {
    setZoomMode('fit');
    setCustomScale(fitScale);
  };

  return (
    <div ref={containerRef} className="print-paper-tray bg-slate-200/85 p-2 sm:p-5 overflow-x-auto">
      {/* Mobile / Narrow-Screen Print Preview Banner & Zoom Bar (Hidden when printing) */}
      {fitScale < 0.99 && (
        <div className="no-print mb-2 flex items-center justify-between gap-2 rounded-xl border border-sky-200 bg-white/95 px-2.5 py-1.5 text-[11px] shadow-2xs">
          <div className="flex items-center gap-1.5 text-slate-700 font-bold min-w-0">
            <Eye className="h-3.5 w-3.5 text-sky-600 shrink-0" />
            <span className="truncate">{titleHint}</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleZoomOut}
              aria-label="تصغير المعاينة"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 active:bg-slate-200"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetFit}
              className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 font-mono text-[10.5px] font-bold ${
                zoomMode === 'fit'
                  ? 'border-sky-600 bg-sky-600 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              <Maximize2 className="h-3 w-3" />
              {Math.round(activeScale * 100)}%
            </button>
            <button
              type="button"
              onClick={handleZoomIn}
              aria-label="تكبير المعاينة"
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 active:bg-slate-200"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Scaled A4 Stage */}
      <div
        data-a4-preview-outer="true"
        className="a4-preview-scale-outer mx-auto"
        style={
          isScaledDown
            ? {
                width: `${Math.round(sheetWidthPx * activeScale)}px`,
                height: measuredHeight ? `${Math.ceil(measuredHeight * activeScale) + 8}px` : undefined,
                overflow: 'visible',
              }
            : undefined
        }
      >
        <div
          ref={sheetRef}
          data-a4-preview-inner="true"
          className="a4-preview-scale-inner"
          style={
            isScaledDown
              ? {
                  width: `${sheetWidthPx}px`,
                  transform: `scale(${activeScale})`,
                  transformOrigin: 'top right',
                }
              : undefined
          }
        >
          {children}
        </div>
      </div>
    </div>
  );
};
