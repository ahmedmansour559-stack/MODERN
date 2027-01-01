import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { normalizeSmartText, smartMatch } from '../lib/smartSearch';

export interface EntityOption {
  id: string;
  label: string;
  sublabel?: string;
  badge?: string;
  secondaryBadge?: string;
  searchText?: string;
}

interface SearchableEntitySelectProps {
  value: string;
  onChange: (value: string) => void;
  onSelectOption?: (option: EntityOption) => void;
  options: EntityOption[];
  placeholder?: string;
  emptyLabel?: string;
  required?: boolean;
  disabled?: boolean;
  maxLength?: number;
  className?: string;
  inputClassName?: string;
  allowCustom?: boolean;
  autoFocus?: boolean;
}

export const SearchableEntitySelect: React.FC<SearchableEntitySelectProps> = ({
  value,
  onChange,
  onSelectOption,
  options,
  placeholder = 'اختر من القائمة...',
  emptyLabel = 'لا توجد عناصر مسجّلة في القائمة',
  required = false,
  disabled = false,
  maxLength = 160,
  className = '',
  inputClassName = '',
  allowCustom = true,
  autoFocus = false,
}) => {
  const [open, setOpen] = useState(false);
  const [hasTyped, setHasTyped] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!autoFocus || disabled) return;
    const t = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(t);
  }, [autoFocus, disabled]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setHasTyped(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const deferredValue = useDeferredValue(value);

  const filtered = useMemo(() => {
    if (!open) return [];
    const q = hasTyped ? deferredValue.trim() : '';
    if (!q) return options;
    return options.filter((opt) =>
      smartMatch(q, opt.label, opt.sublabel, opt.badge, opt.searchText),
    );
  }, [open, options, deferredValue, hasTyped]);

  useEffect(() => {
    setHighlightedIdx(0);
  }, [filtered.length, open]);

  const handleChoose = (opt: EntityOption) => {
    onChange(opt.label);
    onSelectOption?.(opt);
    setOpen(false);
    setHasTyped(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (!open) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) =>
        filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0,
      );
    } else if (e.key === 'Enter' && filtered[highlightedIdx]) {
      e.preventDefault();
      handleChoose(filtered[highlightedIdx]);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setHasTyped(false);
    }
  };

  const normCurrent = normalizeSmartText(value);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          required={required}
          disabled={disabled}
          maxLength={maxLength}
          value={value}
          placeholder={placeholder}
          onFocus={() => {
            if (!disabled) {
              setOpen(true);
              setHasTyped(false);
            }
          }}
          onClick={() => {
            if (!disabled) {
              setOpen(true);
            }
          }}
          onChange={(e) => {
            const next = e.target.value;
            setHasTyped(true);
            setOpen(true);
            if (allowCustom) {
              onChange(next);
            } else {
              onChange(next);
            }
          }}
          onKeyDown={handleKeyDown}
          className={`w-full rounded-xl border border-slate-200 bg-white pr-3 pl-12 py-1 text-xs text-slate-900 min-h-[30px] focus:border-sky-500 focus:outline-none disabled:opacity-60 ${inputClassName}`}
        />
        <div className="absolute left-1 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
          {value && !disabled && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="مسح"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
                setHasTyped(false);
                setOpen(true);
                inputRef.current?.focus();
              }}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label="فتح القائمة"
            onClick={(e) => {
              e.stopPropagation();
              if (disabled) return;
              setOpen((prev) => {
                const next = !prev;
                if (next) setHasTyped(false);
                return next;
              });
              inputRef.current?.focus();
            }}
            className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {open && !disabled && (
        <div className="absolute left-0 right-0 z-50 mt-1 max-h-[230px] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg divide-y divide-slate-100">
          {filtered.length > 0 && filtered[highlightedIdx]?.secondaryBadge && (
            <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 bg-amber-50/95 backdrop-blur-xs border-b border-amber-200 px-2.5 py-1.5 text-[11px]">
              <span className="font-bold text-slate-900 truncate max-w-[55%]">
                {filtered[highlightedIdx].label}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="rounded-md bg-amber-100 border border-amber-300 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-900 tabular-nums">
                  {filtered[highlightedIdx].secondaryBadge}
                </span>
                {filtered[highlightedIdx].badge && (
                  <span className="rounded-md bg-sky-100 border border-sky-200 px-1.5 py-0.5 text-[10px] font-bold text-sky-900 tabular-nums">
                    {filtered[highlightedIdx].badge}
                  </span>
                )}
              </div>
            </div>
          )}
          {filtered.length === 0 ? (
            <div className="px-2.5 py-2 text-[11px] text-slate-500 text-center">
              {options.length === 0
                ? emptyLabel
                : allowCustom
                  ? 'لا توجد نتيجة مطابقة — يمكنك إكمال الكتابة كاسم جديد'
                  : 'لا توجد نتيجة مطابقة'}
            </div>
          ) : (
            filtered.slice(0, 50).map((opt, idx) => {
              const isSelected = normCurrent !== '' && normalizeSmartText(opt.label) === normCurrent;
              const isHighlighted = idx === highlightedIdx;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleChoose(opt);
                  }}
                  onMouseEnter={() => setHighlightedIdx(idx)}
                  className={`w-full px-2.5 py-1.5 text-start flex items-center justify-between gap-2 text-[11px] leading-tight transition-colors ${
                    isHighlighted
                      ? 'bg-sky-600 text-white font-bold shadow-xs'
                      : isSelected
                        ? 'bg-emerald-50/80 text-emerald-950'
                        : 'text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className={`font-semibold truncate ${isHighlighted ? 'text-white' : ''}`}>{opt.label}</p>
                      {opt.secondaryBadge && (
                        <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold tabular-nums shrink-0 ${
                          isHighlighted
                            ? 'bg-white/20 border-white/40 text-white'
                            : 'bg-amber-50 border-amber-200 text-amber-800'
                        }`}>
                          {opt.secondaryBadge}
                        </span>
                      )}
                    </div>
                    {opt.sublabel && (
                      <p className={`text-[10px] truncate ${isHighlighted ? 'text-sky-100' : 'text-slate-500'}`}>
                        {opt.sublabel}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {opt.badge && (
                      <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        isHighlighted
                          ? 'bg-white text-slate-900'
                          : 'bg-slate-100 text-slate-700'
                      }`}>
                        {opt.badge}
                      </span>
                    )}
                    {isSelected && <Check className={`h-3 w-3 ${isHighlighted ? 'text-white' : 'text-emerald-600'}`} />}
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
