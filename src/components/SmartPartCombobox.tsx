import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { generateSmartProductCode, smartMatch } from '../lib/smartSearch';
import { formatOMR, isServiceProduct, type Product } from '../types';

interface SmartPartComboboxProps {
  products: Product[];
  selectedProductId: string;
  onSelectProduct: (productId: string) => void;
  onCommitAdd?: (product: Product) => void;
  placeholder?: string;
}

export const SmartPartCombobox: React.FC<SmartPartComboboxProps> = ({
  products,
  selectedProductId,
  onSelectProduct,
  onCommitAdd,
  placeholder = 'ابحث واختر قطعة غيار أو خدمة من المخزون (يدعم العربي والإنجليزي)...',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || null,
    [products, selectedProductId],
  );

  const [query, setQuery] = useState(selectedProduct?.name || '');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  // Sync display text whenever parent clears or changes selectedProductId
  useEffect(() => {
    if (!selectedProductId) {
      setQuery('');
    } else if (selectedProduct) {
      setQuery(selectedProduct.name);
    }
  }, [selectedProductId, selectedProduct]);

  useEffect(() => {
    const handleOutside = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const matches = useMemo(() => {
    const q = query.trim();
    if (!q || (selectedProduct && q === selectedProduct.name)) {
      return products.slice(0, 40);
    }
    return products
      .filter((p) => {
        const smartCode = generateSmartProductCode(p.name, p.brand);
        return smartMatch(q, p.name, p.brand, p.category, p.specs, smartCode);
      })
      .slice(0, 40);
  }, [products, query, selectedProduct]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  const handlePick = (prod: Product) => {
    onSelectProduct(prod.id);
    setQuery(prod.name);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setActiveIndex((prev) => (matches.length > 0 ? (prev + 1) % matches.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      setActiveIndex((prev) =>
        matches.length > 0 ? (prev - 1 + matches.length) % matches.length : 0,
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && matches[activeIndex]) {
        const picked = matches[activeIndex];
        handlePick(picked);
      } else if (selectedProduct && onCommitAdd) {
        onCommitAdd(selectedProduct);
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative flex-1 min-w-[220px]">
      <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-indigo-500" />
      <input
        ref={inputRef}
        type="text"
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          const val = e.target.value;
          setQuery(val);
          setOpen(true);
          if (selectedProductId) {
            onSelectProduct('');
          }
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        className="w-full rounded-xl border border-indigo-200 bg-white pr-9 pl-8 py-2 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none min-h-[38px]"
      />
      {query && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="مسح البحث"
          onClick={() => {
            setQuery('');
            onSelectProduct('');
            setOpen(true);
            inputRef.current?.focus();
          }}
          className="absolute left-2 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}

      {open && (
        <div className="absolute right-0 left-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-xl border border-indigo-200 bg-white shadow-xl">
          {matches.length === 0 ? (
            <div className="px-3 py-3 text-center text-xs text-slate-500">
              لا توجد أصناف مطابقة للبحث في المخزون
            </div>
          ) : (
            matches.map((p, idx) => {
              const isHighlighted = idx === activeIndex;
              const isSvc = isServiceProduct(p);
              const smartCode = generateSmartProductCode(p.name, p.brand);
              return (
                <button
                  key={p.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handlePick(p);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-start text-xs border-b border-slate-100 last:border-b-0 transition-colors ${
                    isHighlighted
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white text-slate-800 hover:bg-indigo-50'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-extrabold shrink-0 ${
                        isHighlighted
                          ? 'bg-white/20 text-white'
                          : 'bg-indigo-50 text-indigo-700 border border-indigo-100'
                      }`}
                    >
                      {smartCode}
                    </span>
                    <span className="font-bold truncate">{p.name}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span
                      className={`text-[10.5px] font-semibold ${
                        isHighlighted
                          ? 'text-indigo-100'
                          : isSvc
                            ? 'text-emerald-700'
                            : p.stockQty <= 0
                              ? 'text-rose-600'
                              : 'text-slate-500'
                      }`}
                    >
                      {isSvc ? 'خدمة' : `متوفر: ${p.stockQty}`}
                    </span>
                    <span
                      className={`font-extrabold ${
                        isHighlighted ? 'text-white' : 'text-indigo-700'
                      }`}
                    >
                      {formatOMR(p.price)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
