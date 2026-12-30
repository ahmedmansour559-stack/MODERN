import React, {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileSpreadsheet,
  Keyboard,
  RefreshCw,
  Save,
  Search,
} from 'lucide-react';
import { exportTableToExcel } from '../lib/excelUtils';
import {
  buildSearchIndex,
  filterSearchIndex,
  generateSmartProductCode,
} from '../lib/smartSearch';
import {
  CATEGORY_LABELS,
  formatOMR,
  isServiceProduct,
  type Product,
  type StoreCategory,
} from '../types';

interface InventoryAuditPanelProps {
  products: Product[];
  customCategories?: StoreCategory[];
  canEditStock?: boolean;
  isActive?: boolean;
  onUpdateProductStock: (productId: string, newStockQty: number) => Promise<void>;
  onBulkUpdateProductStocks?: (
    updates: { productId: string; newStockQty: number }[],
  ) => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

interface PreparedAuditItem {
  product: Product;
  code: string;
  categoryLabel: string;
  unitCost: number;
}

interface AuditRowProps {
  idx: number;
  productId: string;
  code: string;
  name: string;
  categoryLabel: string;
  stockQty: number;
  unitCost: number;
  rawCount: string;
  isSelected: boolean;
  isActive: boolean;
  canEditStock: boolean;
  saving: boolean;
  registerRowRef: (idx: number, el: HTMLTableRowElement | null) => void;
  registerInputRef: (idx: number, el: HTMLInputElement | null) => void;
  onRowClick: (idx: number) => void;
  onToggleSelect: (productId: string) => void;
  onCountChange: (productId: string, value: string) => void;
  onInputFocus: (idx: number) => void;
  onQtyKeyDown: (
    e: React.KeyboardEvent<HTMLInputElement>,
    idx: number,
    productId: string,
    stockQty: number,
  ) => void;
  onSaveRow: (idx: number) => void;
}

const AuditRow = memo<AuditRowProps>(function AuditRow({
  idx,
  productId,
  code,
  name,
  categoryLabel,
  stockQty,
  unitCost,
  rawCount,
  isSelected,
  isActive,
  canEditStock,
  saving,
  registerRowRef,
  registerInputRef,
  onRowClick,
  onToggleSelect,
  onCountChange,
  onInputFocus,
  onQtyKeyDown,
  onSaveRow,
}) {
  const hasCount = rawCount.trim() !== '';
  const actualQty = hasCount ? Math.max(0, Number(rawCount) || 0) : stockQty;
  const diff = actualQty - stockQty;
  const isDiff = diff !== 0;
  const diffValue = isDiff ? Number((diff * unitCost).toFixed(3)) : 0;

  return (
    <tr
      ref={(el) => registerRowRef(idx, el)}
      onClick={() => onRowClick(idx)}
      className={`cursor-pointer ${
        isActive
          ? 'bg-indigo-50/90 ring-2 ring-inset ring-indigo-500/70'
          : diff < 0
            ? 'bg-rose-50/50'
            : diff > 0
              ? 'bg-emerald-50/50'
              : 'hover:bg-slate-50/70'
      }`}
    >
      <td className="p-1.5 text-center" onClick={(e) => e.stopPropagation()}>
        <input
          type="checkbox"
          checked={isSelected}
          onChange={() => onToggleSelect(productId)}
        />
      </td>
      <td className="p-1.5 text-center font-mono font-bold text-indigo-700">{code}</td>
      <td className="p-1.5 font-bold text-slate-900">
        {name}
        <span className="mr-1.5 text-[10px] font-normal text-slate-400">
          ({categoryLabel})
        </span>
      </td>
      <td className="p-1.5 text-center font-mono font-extrabold text-slate-700 tabular-nums">
        {stockQty}
      </td>
      <td className="p-1 text-center" onClick={(e) => e.stopPropagation()}>
        <input
          ref={(el) => registerInputRef(idx, el)}
          type="number"
          min="0"
          disabled={!canEditStock}
          placeholder={String(stockQty)}
          value={rawCount}
          onFocus={(e) => {
            onInputFocus(idx);
            e.currentTarget.select();
          }}
          onChange={(e) => onCountChange(productId, e.target.value)}
          onKeyDown={(e) => onQtyKeyDown(e, idx, productId, stockQty)}
          className={`w-20 h-8 rounded-md border px-2 text-center font-mono font-extrabold text-slate-900 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/25 focus:outline-none disabled:opacity-50 ${
            isActive ? 'border-indigo-500 bg-white' : 'border-slate-300 bg-white'
          }`}
        />
      </td>
      <td
        className={`p-1.5 text-center font-mono font-extrabold tabular-nums ${
          diff < 0 ? 'text-rose-700' : diff > 0 ? 'text-emerald-700' : 'text-slate-400'
        }`}
      >
        {diff > 0 ? `+${diff}` : diff}
      </td>
      <td
        className={`p-1.5 text-center font-mono font-bold tabular-nums ${
          diffValue < 0 ? 'text-rose-700' : diffValue > 0 ? 'text-emerald-700' : 'text-slate-400'
        }`}
      >
        {isDiff ? formatOMR(diffValue) : '—'}
      </td>
      <td className="p-1.5 text-center" onClick={(e) => e.stopPropagation()}>
        {canEditStock && isDiff && (
          <button
            type="button"
            disabled={saving}
            onClick={() => onSaveRow(idx)}
            className="rounded-md bg-indigo-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            حفظ
          </button>
        )}
      </td>
    </tr>
  );
});

export const InventoryAuditPanel: React.FC<InventoryAuditPanelProps> = ({
  products,
  customCategories = [],
  canEditStock = true,
  isActive = true,
  onUpdateProductStock,
  onBulkUpdateProductStocks,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [onlyVariance, setOnlyVariance] = useState(false);
  const [countedMap, setCountedMap] = useState<Record<string, string>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [activeRowIdx, setActiveRowIdx] = useState<number>(0);
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const qtyInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);

  const categoryLabelsMap = useMemo(() => {
    const map: Record<string, string> = { ...CATEGORY_LABELS };
    for (const c of customCategories) {
      map[c.id] = c.label;
    }
    return map;
  }, [customCategories]);

  // Pre-compute codes, category labels, and lookup map ONCE when products change (NOT on keystrokes!)
  const preparedItems = useMemo<PreparedAuditItem[]>(() => {
    const list: PreparedAuditItem[] = [];
    for (let i = 0; i < products.length; i += 1) {
      const p = products[i];
      if (isServiceProduct(p)) continue;
      list.push({
        product: p,
        code: generateSmartProductCode(p.name, p.brand),
        categoryLabel: categoryLabelsMap[p.category] || p.category,
        unitCost: Number(p.costPrice) || 0,
      });
    }
    return list;
  }, [products, categoryLabelsMap]);

  const itemById = useMemo(() => {
    const map = new Map<string, PreparedAuditItem>();
    for (let i = 0; i < preparedItems.length; i += 1) {
      map.set(preparedItems[i].product.id, preparedItems[i]);
    }
    return map;
  }, [preparedItems]);

  // Pre-built O(N) search index (rebuilt ONLY when catalog changes, never on typing!)
  const searchIndex = useMemo(
    () =>
      buildSearchIndex(preparedItems, (it) => [
        it.product.name,
        it.product.brand,
        it.product.category,
        it.categoryLabel,
        it.code,
      ]),
    [preparedItems],
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (let i = 0; i < preparedItems.length; i += 1) {
      const cat = preparedItems[i].product.category;
      if (cat) set.add(cat);
    }
    return Array.from(set);
  }, [preparedItems]);

  // Step 1: Filter by search & category (completely independent of countedMap typing!)
  const baseFilteredItems = useMemo(() => {
    const searched = deferredSearch.trim()
      ? filterSearchIndex(searchIndex, deferredSearch)
      : preparedItems;
    if (categoryFilter === 'all') return searched;
    return searched.filter((it) => it.product.category === categoryFilter);
  }, [searchIndex, preparedItems, deferredSearch, categoryFilter]);

  // Step 2: Apply "onlyVariance" filter ONLY when toggled ON (avoids touching baseFilteredItems on every keystroke)
  const visibleItems = useMemo(() => {
    if (!onlyVariance) return baseFilteredItems;
    return baseFilteredItems.filter((it) => {
      const raw = countedMap[it.product.id];
      if (raw === undefined || raw.trim() === '') return false;
      const actualQty = Math.max(0, Number(raw) || 0);
      return actualQty !== it.product.stockQty;
    });
  }, [baseFilteredItems, onlyVariance, countedMap]);

  // Compute all changed items across the entire catalog in O(K) where K = edited items only!
  const allChangedEntries = useMemo(() => {
    const changed: { item: PreparedAuditItem; actualQty: number; diff: number }[] = [];
    for (const [id, raw] of Object.entries(countedMap)) {
      if (raw.trim() === '') continue;
      const item = itemById.get(id);
      if (!item) continue;
      const actualQty = Math.max(0, Math.trunc(Number(raw) || 0));
      const diff = actualQty - item.product.stockQty;
      if (diff !== 0) {
        changed.push({ item, actualQty, diff });
      }
    }
    return changed;
  }, [countedMap, itemById]);

  const totalPages = Math.max(1, Math.ceil(visibleItems.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const pageItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return visibleItems.slice(start, start + pageSize);
  }, [visibleItems, safePage, pageSize]);

  // Keep refs updated for zero-thrash callbacks & keyboard handlers
  const pageItemsRef = useRef(pageItems);
  pageItemsRef.current = pageItems;
  const activeRowIdxRef = useRef(activeRowIdx);
  activeRowIdxRef.current = activeRowIdx;
  const safePageRef = useRef(safePage);
  safePageRef.current = safePage;
  const totalPagesRef = useRef(totalPages);
  totalPagesRef.current = totalPages;
  const countedMapRef = useRef(countedMap);
  countedMapRef.current = countedMap;
  const savingRef = useRef(saving);
  savingRef.current = saving;

  // Trim ref arrays when page size shrinks
  useEffect(() => {
    qtyInputRefs.current.length = pageItems.length;
    rowRefs.current.length = pageItems.length;
  }, [pageItems.length]);

  const registerRowRef = useCallback((idx: number, el: HTMLTableRowElement | null) => {
    rowRefs.current[idx] = el;
  }, []);

  const registerInputRef = useCallback((idx: number, el: HTMLInputElement | null) => {
    qtyInputRefs.current[idx] = el;
  }, []);

  const focusRow = useCallback((idx: number) => {
    const list = pageItemsRef.current;
    if (list.length === 0) return;
    const clamped = Math.max(0, Math.min(list.length - 1, idx));
    setActiveRowIdx(clamped);
    requestAnimationFrame(() => {
      const tr = rowRefs.current[clamped];
      if (tr) {
        tr.scrollIntoView({ block: 'nearest', behavior: 'auto' });
      }
      const input = qtyInputRefs.current[clamped];
      if (input && !input.disabled) {
        input.focus();
        input.select();
      }
    });
  }, []);

  const moveRowDelta = useCallback(
    (delta: number) => {
      const len = pageItemsRef.current.length;
      if (len === 0) return;
      const next = activeRowIdxRef.current + delta;
      if (next >= 0 && next < len) {
        focusRow(next);
        return;
      }
      if (next >= len && safePageRef.current < totalPagesRef.current) {
        setPage((p) => p + 1);
        setActiveRowIdx(0);
        requestAnimationFrame(() => {
          const input = qtyInputRefs.current[0];
          if (input && !input.disabled) {
            input.focus();
            input.select();
          }
        });
      } else if (next < 0 && safePageRef.current > 1) {
        setPage((p) => Math.max(1, p - 1));
        setActiveRowIdx(0);
      }
    },
    [focusRow],
  );

  const handleToggleSelect = useCallback((productId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  }, []);

  const handleCountChange = useCallback((productId: string, value: string) => {
    setCountedMap((prev) => {
      if (prev[productId] === value) return prev;
      return { ...prev, [productId]: value };
    });
  }, []);

  const handleInputFocus = useCallback((idx: number) => {
    setActiveRowIdx(idx);
  }, []);

  const handleSaveSingleRow = useCallback(
    async (rowIndex: number, advanceAfter = true) => {
      const item = pageItemsRef.current[rowIndex];
      if (!item || !canEditStock || savingRef.current) return;
      const raw = countedMapRef.current[item.product.id] ?? '';
      const hasCount = raw.trim() !== '';
      const actualQty = hasCount ? Math.max(0, Math.trunc(Number(raw) || 0)) : item.product.stockQty;
      if (actualQty === item.product.stockQty) {
        if (advanceAfter) moveRowDelta(1);
        return;
      }
      setSaving(true);
      try {
        await onUpdateProductStock(item.product.id, actualQty);
        setCountedMap((prev) => {
          if (!(item.product.id in prev)) return prev;
          const next = { ...prev };
          delete next[item.product.id];
          return next;
        });
        onToast(`تم تعديل رصيد «${item.product.name}» إلى ${actualQty}`, 'success');
        if (advanceAfter) moveRowDelta(1);
      } catch {
        onToast('تعذّر تحديث رصيد الصنف.', 'error');
      } finally {
        setSaving(false);
      }
    },
    [canEditStock, onUpdateProductStock, onToast, moveRowDelta],
  );

  const handleSaveRowClick = useCallback(
    (idx: number) => {
      void handleSaveSingleRow(idx, true);
    },
    [handleSaveSingleRow],
  );

  const handleApplyChanges = useCallback(
    async (onlySelected = false) => {
      if (!canEditStock) {
        onToast('ليست لديك صلاحية اعتماد وتعديل الجرد.', 'error');
        return;
      }
      if (savingRef.current) return;
      const target = onlySelected
        ? allChangedEntries.filter((e) => selectedIds.has(e.item.product.id))
        : allChangedEntries;
      if (target.length === 0) {
        onToast('لا توجد فروقات جرد مدخلة لحفظها.', 'info');
        return;
      }
      setSaving(true);
      try {
        const updates = target.map((e) => ({
          productId: e.item.product.id,
          newStockQty: e.actualQty,
        }));
        if (onBulkUpdateProductStocks) {
          await onBulkUpdateProductStocks(updates);
        } else {
          for (const u of updates) {
            await onUpdateProductStock(u.productId, u.newStockQty);
          }
        }
        setCountedMap((prev) => {
          const next = { ...prev };
          target.forEach((e) => delete next[e.item.product.id]);
          return next;
        });
        if (onlySelected) setSelectedIds(new Set());
        onToast(`تم اعتماد الجرد وتحديث كميات ${target.length} صنف بنجاح.`, 'success');
      } catch {
        onToast('حدث خطأ أثناء حفظ فروقات الجرد.', 'error');
      } finally {
        setSaving(false);
      }
    },
    [
      canEditStock,
      allChangedEntries,
      selectedIds,
      onBulkUpdateProductStocks,
      onUpdateProductStock,
      onToast,
    ],
  );

  const handleExport = useCallback(() => {
    const chosen = visibleItems.filter((it) => selectedIds.has(it.product.id));
    const target = chosen.length > 0 ? chosen : visibleItems;
    if (target.length === 0) return onToast('لا توجد أصناف للتصدير.', 'warning');
    exportTableToExcel({
      fileName: `inventory-audit-${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: 'الجرد المخزني',
      headers: [
        'الكود',
        'اسم الصنف',
        'الفئة',
        'الرصيد الدفتري',
        'الجرد الفعلي',
        'الفرق',
        'التكلفة للوحدة',
        'قيمة الفرق (ر.ع.)',
      ],
      rows: target.map((it) => {
        const raw = countedMapRef.current[it.product.id];
        const hasCount = raw !== undefined && raw.trim() !== '';
        const actualQty = hasCount ? Math.max(0, Number(raw) || 0) : it.product.stockQty;
        const diff = actualQty - it.product.stockQty;
        const diffValue = Number((diff * it.unitCost).toFixed(3));
        return [
          it.code,
          it.product.name,
          it.categoryLabel,
          it.product.stockQty,
          actualQty,
          diff,
          Number(it.unitCost.toFixed(3)),
          diffValue,
        ];
      }),
    });
    onToast(`تم تصدير ${target.length} صنف من تقرير الجرد إلى Excel`, 'success');
  }, [visibleItems, selectedIds, onToast]);

  const handleApplyRef = useRef(handleApplyChanges);
  handleApplyRef.current = handleApplyChanges;
  const handleExportRef = useRef(handleExport);
  handleExportRef.current = handleExport;

  // Global keyboard shortcuts — active ONLY when the Stocktake tab is visible!
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleApplyRef.current(false);
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        void handleApplyRef.current(false);
        return;
      }
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') || e.key === 'F8') {
        e.preventDefault();
        handleExportRef.current();
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (e.key === 'F6') {
        e.preventDefault();
        setOnlyVariance((v) => !v);
        setPage(1);
        return;
      }
      if (e.key === 'PageDown' && safePageRef.current < totalPagesRef.current) {
        e.preventDefault();
        setPage((p) => Math.min(totalPagesRef.current, p + 1));
        setActiveRowIdx(0);
        return;
      }
      if (e.key === 'PageUp' && safePageRef.current > 1) {
        e.preventDefault();
        setPage((p) => Math.max(1, p - 1));
        setActiveRowIdx(0);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (!inInput && e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (!inInput && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        moveRowDelta(e.key === 'ArrowDown' ? 1 : -1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isActive, moveRowDelta]);

  const handleQtyKeyDown = useCallback(
    (
      e: React.KeyboardEvent<HTMLInputElement>,
      idx: number,
      productId: string,
      stockQty: number,
    ) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void handleSaveSingleRow(idx, true);
        return;
      }
      if (e.key === 'Enter' && e.shiftKey) {
        e.preventDefault();
        moveRowDelta(-1);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (idx + 1 < pageItemsRef.current.length || safePageRef.current < totalPagesRef.current) {
          moveRowDelta(1);
        } else {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveRowDelta(1);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveRowDelta(-1);
        return;
      }
      if (e.key === '=' || e.key === 'F4') {
        e.preventDefault();
        setCountedMap((prev) => ({ ...prev, [productId]: String(stockQty) }));
        moveRowDelta(1);
        return;
      }
      if (e.key === '+' || e.key === 'Add') {
        e.preventDefault();
        setCountedMap((prev) => {
          const cur =
            prev[productId] !== undefined && prev[productId] !== ''
              ? Number(prev[productId]) || 0
              : stockQty;
          return { ...prev, [productId]: String(cur + 1) };
        });
        return;
      }
      if (e.key === '-' || e.key === 'Subtract') {
        e.preventDefault();
        setCountedMap((prev) => {
          const cur =
            prev[productId] !== undefined && prev[productId] !== ''
              ? Number(prev[productId]) || 0
              : stockQty;
          return { ...prev, [productId]: String(Math.max(0, cur - 1)) };
        });
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        handleToggleSelect(productId);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    },
    [handleSaveSingleRow, moveRowDelta, handleToggleSelect],
  );

  const allOnPageSelected =
    pageItems.length > 0 && pageItems.every((it) => selectedIds.has(it.product.id));

  return (
    <div className="space-y-2.5">
      {/* Compact Top Toolbar */}
      <div className="rounded-xl border border-indigo-200 border-r-4 border-r-indigo-600 bg-white p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardCheck className="h-5 w-5 text-indigo-600 shrink-0" />
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              جرد المخزون السريع بالكيبورد ({preparedItems.length} صنف)
            </h3>
            <p className="text-[11px] text-slate-500">
              تحرك بالأسهم أو Enter لإدخال العدد الفعلي مباشرة، ثم اضغط Ctrl+S لاعتماد كل الفروقات دفعة واحدة.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCountedMap({})}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            تصفير الإدخالات
          </button>
          <button
            type="button"
            onClick={handleExport}
            title="اختصار: Ctrl+E أو F8"
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            تصدير Excel
          </button>
          {canEditStock && (
            <button
              type="button"
              disabled={saving || allChangedEntries.length === 0}
              onClick={() => void handleApplyChanges(false)}
              title="اختصار: Ctrl+S أو F2"
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-45"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'جارٍ الاعتماد...' : `اعتماد الجرد (${allChangedEntries.length})`}
            </button>
          )}
        </div>
      </div>

      {/* Keyboard Shortcuts Bar */}
      <div className="rounded-lg border border-indigo-100 bg-indigo-50/70 px-2.5 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-bold text-indigo-900 select-none">
        <span className="inline-flex items-center gap-1 text-indigo-700">
          <Keyboard className="h-3.5 w-3.5" />
          اختصارات الكيبورد:
        </span>
        <span>
          <kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-indigo-200">
            Enter
          </kbd>{' '}
          الصنف التالي
        </span>
        <span>
          <kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-indigo-200">
            ↑↓
          </kbd>{' '}
          تنقل
        </span>
        <span>
          <kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-indigo-200">
            + / -
          </kbd>{' '}
          تعديل سريع
        </span>
        <span>
          <kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-indigo-200">
            =
          </kbd>{' '}
          مطابقة وتخطي
        </span>
        <span>
          <kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-indigo-200">
            Ctrl+Enter
          </kbd>{' '}
          حفظ الصنف
        </span>
        <span>
          <kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-indigo-200">
            Ctrl+S
          </kbd>{' '}
          اعتماد الكل
        </span>
        <span>
          <kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-indigo-200">
            /
          </kbd>{' '}
          بحث
        </span>
        <span>
          <kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-indigo-200">
            PgUp / PgDn
          </kbd>{' '}
          الصفحات
        </span>
      </div>

      {/* Filters Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-2 flex flex-wrap items-center gap-2 text-xs">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            ref={searchInputRef}
            data-primary-search="true"
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
              setActiveRowIdx(0);
            }}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === 'ArrowDown') && pageItemsRef.current.length > 0) {
                e.preventDefault();
                focusRow(0);
              } else if (e.key === 'Escape' && search) {
                e.preventDefault();
                setSearch('');
                setPage(1);
              }
            }}
            placeholder="بحث ذكي بالاسم أو الكود... (اضغط Enter للبدء بالجرد فوراً)"
            className="w-full h-9 rounded-lg border border-slate-300 bg-slate-50 pr-8 pl-3 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
            setActiveRowIdx(0);
          }}
          className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
        >
          <option value="all">جميع الفئات</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {categoryLabelsMap[cat] || cat}
            </option>
          ))}
        </select>
        <select
          value={pageSize}
          onChange={(e) => {
            setPageSize(Number(e.target.value) || 50);
            setPage(1);
            setActiveRowIdx(0);
          }}
          title="عدد الأصناف في كل صفحة"
          className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-700"
        >
          <option value={50}>50 / صفحة</option>
          <option value={100}>100 / صفحة</option>
          <option value={200}>200 / صفحة</option>
        </select>
        <label
          className="inline-flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer px-2"
          title="اختصار: F6"
        >
          <input
            type="checkbox"
            checked={onlyVariance}
            onChange={(e) => {
              setOnlyVariance(e.target.checked);
              setPage(1);
              setActiveRowIdx(0);
            }}
            className="h-4 w-4 accent-indigo-600"
          />
          الفروقات فقط (F6)
        </label>
        {selectedIds.size > 0 && canEditStock && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleApplyChanges(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            اعتماد المحدد ({selectedIds.size})
          </button>
        )}
      </div>

      {/* Audit Table (Memoized & Paginated for 60fps typing) */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
        <div className="overflow-x-auto max-h-[62vh]">
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10 bg-indigo-50/95 border-b border-indigo-200 text-indigo-950 font-extrabold">
              <tr>
                <th className="p-2 w-8 text-center">
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          pageItems.forEach((it) => next.add(it.product.id));
                          return next;
                        });
                      } else {
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          pageItems.forEach((it) => next.delete(it.product.id));
                          return next;
                        });
                      }
                    }}
                  />
                </th>
                <th className="p-2 text-center w-20">الكود</th>
                <th className="p-2 text-right">اسم الصنف</th>
                <th className="p-2 text-center w-24">الرصيد الدفتري</th>
                <th className="p-2 text-center w-28">الجرد الفعلي</th>
                <th className="p-2 text-center w-20">الفرق</th>
                <th className="p-2 text-center w-28">قيمة الفرق</th>
                <th className="p-2 text-center w-20">مطابقة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pageItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    لا توجد أصناف مطابقة للفلتر الحالي.
                  </td>
                </tr>
              ) : (
                pageItems.map((it, idx) => (
                  <AuditRow
                    key={it.product.id}
                    idx={idx}
                    productId={it.product.id}
                    code={it.code}
                    name={it.product.name}
                    categoryLabel={it.categoryLabel}
                    stockQty={it.product.stockQty}
                    unitCost={it.unitCost}
                    rawCount={countedMap[it.product.id] ?? ''}
                    isSelected={selectedIds.has(it.product.id)}
                    isActive={idx === activeRowIdx}
                    canEditStock={canEditStock}
                    saving={saving}
                    registerRowRef={registerRowRef}
                    registerInputRef={registerInputRef}
                    onRowClick={focusRow}
                    onToggleSelect={handleToggleSelect}
                    onCountChange={handleCountChange}
                    onInputFocus={handleInputFocus}
                    onQtyKeyDown={handleQtyKeyDown}
                    onSaveRow={handleSaveRowClick}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Compact Pagination Footer */}
        {visibleItems.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
            <span className="font-semibold">
              عرض {(safePage - 1) * pageSize + 1}–
              {Math.min(safePage * pageSize, visibleItems.length)} من {visibleItems.length} صنف
              {allChangedEntries.length > 0 && (
                <span className="mr-2 rounded bg-indigo-100 px-1.5 py-0.5 text-[11px] font-extrabold text-indigo-800">
                  فروقات جاهزة للاعتماد: {allChangedEntries.length}
                </span>
              )}
            </span>
            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => {
                    setPage((p) => Math.max(1, p - 1));
                    setActiveRowIdx(0);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-bold hover:bg-slate-100 disabled:opacity-40"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                  السابق
                </button>
                <span className="font-mono font-bold px-2">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => {
                    setPage((p) => Math.min(totalPages, p + 1));
                    setActiveRowIdx(0);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-bold hover:bg-slate-100 disabled:opacity-40"
                >
                  التالي
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
