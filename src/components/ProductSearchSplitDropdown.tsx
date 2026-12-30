import React, { useEffect, useRef, useState } from 'react';
import { generateSmartProductCode } from '../lib/smartSearch';
import { formatOMR, isServiceProduct, type Product } from '../types';

interface ProductSearchSplitDropdownProps {
  products: Product[];
  highlightIdx: number;
  accent: 'rose' | 'emerald' | 'blue';
  mode: 'purchase' | 'sales';
  canViewCost?: boolean;
  onHighlight?: (idx: number) => void;
  onSelect: (product: Product) => void;
}

const INITIAL_BATCH = 45;
const BATCH_STEP = 55;

export const ProductSearchSplitDropdown: React.FC<ProductSearchSplitDropdownProps> = React.memo(
  ({ products, highlightIdx, accent, mode, canViewCost = true, onHighlight, onSelect }) => {
    const [renderLimit, setRenderLimit] = useState(INITIAL_BATCH);
    const listRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
      setRenderLimit(Math.max(INITIAL_BATCH, highlightIdx + 15));
      if (listRef.current && highlightIdx <= 0) {
        listRef.current.scrollTop = 0;
      }
    }, [products]);

    useEffect(() => {
      if (highlightIdx >= renderLimit - 5 && highlightIdx < products.length) {
        setRenderLimit((prev) => Math.min(products.length, Math.max(prev, highlightIdx + BATCH_STEP)));
      }
      const container = listRef.current;
      if (!container || highlightIdx < 0) return;
      const target = container.querySelector<HTMLElement>(`[data-prod-idx="${highlightIdx}"]`);
      if (target) {
        target.scrollIntoView({ block: 'nearest' });
      }
    }, [highlightIdx, products.length, renderLimit]);

    const safeIdx = products.length > 0 ? Math.min(Math.max(0, highlightIdx), products.length - 1) : -1;
    const visibleProducts = products.slice(0, renderLimit);
    const remainingCount = Math.max(0, products.length - visibleProducts.length);

    const headBg =
      accent === 'emerald'
        ? 'bg-emerald-50/95 text-emerald-950 border-emerald-200'
        : accent === 'blue'
          ? 'bg-sky-50/95 text-sky-950 border-sky-200'
          : 'bg-rose-50/95 text-rose-950 border-rose-200';

    // High-contrast unmistakably clear active highlight before pressing Enter
    const activeRowClass =
      accent === 'emerald'
        ? 'bg-emerald-600 text-white shadow-xs ring-2 ring-inset ring-emerald-700'
        : accent === 'blue'
          ? 'bg-sky-600 text-white shadow-xs ring-2 ring-inset ring-sky-700'
          : 'bg-rose-700 text-white shadow-xs ring-2 ring-inset ring-rose-800';

    const hoverRowClass =
      accent === 'emerald'
        ? 'bg-white text-slate-800 hover:bg-emerald-50'
        : accent === 'blue'
          ? 'bg-white text-slate-800 hover:bg-sky-50'
          : 'bg-white text-slate-800 hover:bg-rose-50';

    const handleScroll: React.UIEventHandler<HTMLDivElement> = (e) => {
      if (remainingCount <= 0) return;
      const el = e.currentTarget;
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 160) {
        setRenderLimit((prev) => Math.min(products.length, prev + BATCH_STEP));
      }
    };

    return (
      <div className="absolute left-0 right-0 top-full z-50 mt-0.5 rounded-xl border border-slate-300 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[390px]">
        <div
          className={`shrink-0 px-2.5 py-1 flex items-center justify-between text-[11px] font-extrabold border-b ${headBg}`}
        >
          <span>قائمة الأصناف ({products.length} صنف)</span>
          <span>
            {mode === 'sales'
              ? canViewCost
                ? 'سعر البيع · التكلفة · المتاح'
                : 'سعر البيع · المتاح'
              : 'سعر الشراء (التكلفة) · البيع · المتاح'}
          </span>
        </div>

        <div
          ref={listRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto divide-y divide-slate-100"
        >
          {products.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500">
              لا يوجد صنف مطابق — اضغط «أضف» أو Enter لإدخال صنف حر جديد.
            </div>
          ) : (
            <>
              {visibleProducts.map((p, idx) => {
                const costVal = Number(p.costPrice) > 0 ? Number(p.costPrice) : Number(p.price) || 0;
                const isHighlighted = idx === safeIdx;
                const isSvc = isServiceProduct(p);
                const smartCode = generateSmartProductCode(p.name, p.brand);
                return (
                  <button
                    key={p.id}
                    data-prod-idx={idx}
                    type="button"
                    onMouseEnter={() => onHighlight?.(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onSelect(p);
                    }}
                    className={`w-full px-2.5 py-1.5 text-start flex items-center justify-between gap-2 text-xs transition-colors ${
                      isHighlighted ? activeRowClass : hoverRowClass
                    }`}
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-1.5 overflow-hidden">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-extrabold shrink-0 tabular-nums ${
                          isHighlighted
                            ? 'bg-white/20 border-white/40 text-white'
                            : 'bg-slate-100 border-slate-200 text-slate-600'
                        }`}
                      >
                        {smartCode}
                      </span>
                      <span
                        className={`font-bold text-[13px] truncate ${
                          isHighlighted ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {p.name}
                      </span>
                      {p.brand && p.brand !== 'متنوع' && (
                        <span
                          className={`hidden md:inline text-[10.5px] shrink-0 ${
                            isHighlighted ? 'text-white/80' : 'text-slate-400'
                          }`}
                        >
                          ({p.brand})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0 tabular-nums">
                      {mode === 'sales' ? (
                        <>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[11px] font-extrabold ${
                              isHighlighted
                                ? 'bg-white text-slate-950 border-white'
                                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            }`}
                          >
                            البيع: {formatOMR(p.price)}
                          </span>
                          {canViewCost && (
                            <span
                              className={`hidden sm:inline rounded border px-1.5 py-0.5 text-[11px] font-bold ${
                                isHighlighted
                                  ? 'bg-white/20 border-white/40 text-white'
                                  : 'bg-amber-50 border-amber-200 text-amber-900'
                              }`}
                            >
                              التكلفة: {formatOMR(Number(p.costPrice) || 0)}
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[11px] font-extrabold ${
                              isHighlighted
                                ? 'bg-white text-slate-950 border-white'
                                : 'bg-rose-50 border-rose-200 text-rose-900'
                            }`}
                          >
                            التكلفة: {formatOMR(costVal)}
                          </span>
                          <span
                            className={`hidden sm:inline rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                              isHighlighted
                                ? 'bg-white/20 border-white/40 text-white'
                                : 'bg-slate-50 border-slate-200 text-slate-600'
                            }`}
                          >
                            البيع: {formatOMR(p.price)}
                          </span>
                        </>
                      )}
                      {isSvc ? (
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[11px] font-bold ${
                            isHighlighted
                              ? 'bg-white/25 border-white/40 text-white'
                              : 'border-indigo-200 bg-indigo-50 text-indigo-700'
                          }`}
                        >
                          خدمة
                        </span>
                      ) : (
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[11px] font-bold ${
                            isHighlighted
                              ? 'bg-white/20 border-white/40 text-white'
                              : p.stockQty <= 0
                                ? 'bg-rose-100 border-rose-300 text-rose-800'
                                : 'bg-slate-100 border-slate-200 text-slate-800'
                          }`}
                        >
                          المتاح: {p.stockQty}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
              {remainingCount > 0 && (
                <div className="p-1.5 text-center bg-slate-50">
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setRenderLimit((prev) => Math.min(products.length, prev + 100));
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    عرض المزيد ({remainingCount} صنف متبقٍ)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  },
);
