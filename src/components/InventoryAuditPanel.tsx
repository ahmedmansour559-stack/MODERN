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
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileSpreadsheet,
  FolderPlus,
  Keyboard,
  RefreshCw,
  Save,
  Search,
  Trash2,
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

interface AuditSessionRecord {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  countedMap: Record<string, string>;
  auditedMap: Record<string, string>; // productId -> ISO timestamp when marked audited
}

type AuditSortKey = 'code' | 'name' | 'stock' | 'actual' | 'diff' | 'value' | 'status';
type AuditStatusFilter = 'all' | 'pending' | 'audited' | 'variance';

const AUDIT_SESSIONS_STORAGE_KEY = 'mtc_inventory_audit_sessions_v1';
const AUDIT_COL_WIDTHS_STORAGE_KEY = 'mtc_inventory_audit_col_widths_v1';

const DEFAULT_COL_WIDTHS: Record<string, number> = {
  select: 38,
  code: 90,
  name: 300,
  stock: 92,
  actual: 112,
  diff: 78,
  value: 100,
  status: 138,
};

function createFreshSession(label?: string): AuditSessionRecord {
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 5);
  return {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: label || `جلسة جرد ${dateStr} (${timeStr})`,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    countedMap: {},
    auditedMap: {},
  };
}

function loadSavedSessions(): { sessions: AuditSessionRecord[]; activeId: string } {
  try {
    const raw = localStorage.getItem(AUDIT_SESSIONS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { sessions?: AuditSessionRecord[]; activeId?: string };
      if (Array.isArray(parsed.sessions) && parsed.sessions.length > 0) {
        const activeId =
          parsed.activeId && parsed.sessions.some((s) => s.id === parsed.activeId)
            ? parsed.activeId
            : parsed.sessions[0].id;
        return { sessions: parsed.sessions, activeId };
      }
    }
  } catch {
    // ignore storage parse error
  }
  const initial = createFreshSession();
  return { sessions: [initial], activeId: initial.id };
}

function loadColWidths(): Record<string, number> {
  try {
    const raw = localStorage.getItem(AUDIT_COL_WIDTHS_STORAGE_KEY);
    if (raw) {
      return { ...DEFAULT_COL_WIDTHS, ...(JSON.parse(raw) as Record<string, number>) };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_COL_WIDTHS };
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
  isAudited: boolean;
  isSelected: boolean;
  isActive: boolean;
  canEditStock: boolean;
  saving: boolean;
  registerRowRef: (idx: number, el: HTMLTableRowElement | null) => void;
  registerInputRef: (idx: number, el: HTMLInputElement | null) => void;
  onRowClick: (idx: number) => void;
  onToggleSelect: (productId: string) => void;
  onToggleAudited: (productId: string) => void;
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
  isAudited,
  isSelected,
  isActive,
  canEditStock,
  saving,
  registerRowRef,
  registerInputRef,
  onRowClick,
  onToggleSelect,
  onToggleAudited,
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
      className={`cursor-pointer transition-colors ${
        isActive
          ? 'bg-indigo-50/90 ring-2 ring-inset ring-indigo-500/70'
          : diff < 0
            ? 'bg-rose-50/60'
            : diff > 0
              ? 'bg-emerald-50/60'
              : isAudited
                ? 'bg-teal-50/55'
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
      <td className="p-1.5 text-center font-mono font-bold text-indigo-700 truncate">{code}</td>
      <td className="p-1.5 font-bold text-slate-900 truncate" title={name}>
        {isAudited && (
          <span className="ml-1.5 inline-flex items-center rounded-full bg-teal-600 px-1.5 py-0.5 text-[9.5px] font-extrabold text-white">
            ✓ تم
          </span>
        )}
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
        <div className="inline-flex items-center justify-center gap-1">
          <button
            type="button"
            onClick={() => onToggleAudited(productId)}
            title={isAudited ? 'تم جرده — اضغط لإلغاء التمييز' : 'تمييز الصنف كـ «تم جرده» بدون تغيير الكمية'}
            className={`inline-flex items-center gap-0.5 rounded-md px-2 py-1 text-[10px] font-extrabold transition-colors ${
              isAudited
                ? 'bg-teal-600 text-white hover:bg-teal-700'
                : 'border border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100'
            }`}
          >
            <Check className="h-3 w-3" />
            <span>{isAudited ? 'تم جرده' : 'تأكيد'}</span>
          </button>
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
        </div>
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
  const initialData = useMemo(() => loadSavedSessions(), []);
  const [sessions, setSessions] = useState<AuditSessionRecord[]>(initialData.sessions);
  const [activeSessionId, setActiveSessionId] = useState<string>(initialData.activeId);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) || sessions[0],
    [sessions, activeSessionId],
  );

  const countedMap = activeSession?.countedMap || {};
  const auditedMap = activeSession?.auditedMap || {};

  const updateActiveSession = useCallback(
    (updater: (curr: AuditSessionRecord) => AuditSessionRecord) => {
      setSessions((prev) =>
        prev.map((s) => (s.id === activeSessionId ? { ...updater(s), updatedAt: new Date().toISOString() } : s)),
      );
    },
    [activeSessionId],
  );

  // Auto-persist multi-day audit sessions to localStorage on every update
  useEffect(() => {
    try {
      localStorage.setItem(
        AUDIT_SESSIONS_STORAGE_KEY,
        JSON.stringify({ sessions, activeId: activeSessionId }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [sessions, activeSessionId]);

  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<AuditStatusFilter>('all');
  const [sortBy, setSortBy] = useState<AuditSortKey>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [colWidths, setColWidths] = useState<Record<string, number>>(() => loadColWidths());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [activeRowIdx, setActiveRowIdx] = useState<number>(0);
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const qtyInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);

  useEffect(() => {
    try {
      localStorage.setItem(AUDIT_COL_WIDTHS_STORAGE_KEY, JSON.stringify(colWidths));
    } catch {
      // ignore
    }
  }, [colWidths]);

  const startResizeColumn = (colKey: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = colWidths[colKey] || DEFAULT_COL_WIDTHS[colKey] || 100;
    const onMove = (ev: MouseEvent) => {
      // RTL table: dragging left expands width, dragging right shrinks width
      const delta = startX - ev.clientX;
      setColWidths((prev) => ({ ...prev, [colKey]: Math.max(54, Math.min(540, startW + delta)) }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const toggleSort = (key: AuditSortKey) => {
    if (sortBy === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortDir(key === 'name' || key === 'code' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const categoryLabelsMap = useMemo(() => {
    const map: Record<string, string> = { ...CATEGORY_LABELS };
    for (const c of customCategories) {
      map[c.id] = c.label;
    }
    return map;
  }, [customCategories]);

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

  const baseFilteredItems = useMemo(() => {
    const searched = deferredSearch.trim()
      ? filterSearchIndex(searchIndex, deferredSearch)
      : preparedItems;
    if (categoryFilter === 'all') return searched;
    return searched.filter((it) => it.product.category === categoryFilter);
  }, [searchIndex, preparedItems, deferredSearch, categoryFilter]);

  const visibleItems = useMemo(() => {
    let list = baseFilteredItems;
    if (statusFilter === 'audited') {
      list = list.filter((it) => Boolean(auditedMap[it.product.id]));
    } else if (statusFilter === 'pending') {
      list = list.filter((it) => !auditedMap[it.product.id]);
    } else if (statusFilter === 'variance') {
      list = list.filter((it) => {
        const raw = countedMap[it.product.id];
        if (raw === undefined || raw.trim() === '') return false;
        return Math.max(0, Number(raw) || 0) !== it.product.stockQty;
      });
    }

    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const rawA = countedMap[a.product.id] ?? '';
      const rawB = countedMap[b.product.id] ?? '';
      const actA = rawA.trim() !== '' ? Math.max(0, Number(rawA) || 0) : a.product.stockQty;
      const actB = rawB.trim() !== '' ? Math.max(0, Number(rawB) || 0) : b.product.stockQty;
      const diffA = actA - a.product.stockQty;
      const diffB = actB - b.product.stockQty;
      if (sortBy === 'code') return a.code.localeCompare(b.code) * dir;
      if (sortBy === 'name') return a.product.name.localeCompare(b.product.name, 'ar') * dir;
      if (sortBy === 'stock') return (a.product.stockQty - b.product.stockQty) * dir;
      if (sortBy === 'actual') return (actA - actB) * dir;
      if (sortBy === 'diff') return (diffA - diffB) * dir;
      if (sortBy === 'value') return (diffA * a.unitCost - diffB * b.unitCost) * dir;
      const stA = auditedMap[a.product.id] ? 1 : 0;
      const stB = auditedMap[b.product.id] ? 1 : 0;
      return (stA - stB) * dir;
    });
  }, [baseFilteredItems, statusFilter, auditedMap, countedMap, sortBy, sortDir]);

  const auditedCount = useMemo(
    () => preparedItems.filter((it) => Boolean(auditedMap[it.product.id])).length,
    [preparedItems, auditedMap],
  );
  const progressPercent =
    preparedItems.length > 0 ? Math.round((auditedCount / preparedItems.length) * 100) : 0;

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

  useEffect(() => {
    qtyInputRefs.current.length = pageItems.length;
    rowRefs.current.length = pageItems.length;
  }, [pageItems.length]);

  // Deterministically keep highlighted audit row visible when flipping pages or moving rows
  const prevAuditPageRef = useRef<number>(safePage);
  useEffect(() => {
    const pageChanged = prevAuditPageRef.current !== safePage;
    prevAuditPageRef.current = safePage;
    if (activeRowIdx < 0 && !pageChanged) return;
    window.requestAnimationFrame(() => {
      const tr = rowRefs.current[Math.max(0, activeRowIdx)];
      if (!tr) return;
      const rect = tr.getBoundingClientRect();
      const vh = window.innerHeight || 768;
      const topSafe = (window.innerWidth || 1280) < 768 ? 95 : 130;
      const bottomSafe = (window.innerWidth || 1280) < 768 ? 95 : 85;
      if (!pageChanged && rect.top >= topSafe && rect.bottom <= vh - bottomSafe) return;
      const currentY = window.scrollY || document.documentElement.scrollTop || 0;
      const nextY = pageChanged
        ? currentY + rect.top - Math.min(vh * 0.34, topSafe + 60)
        : rect.top < topSafe
          ? currentY + rect.top - (topSafe + 18)
          : currentY + rect.bottom - (vh - bottomSafe - 18);
      window.scrollTo({ top: Math.max(0, Math.round(nextY)), behavior: 'instant' as ScrollBehavior });
    });
  }, [safePage, activeRowIdx]);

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
      if (tr) tr.scrollIntoView({ block: 'nearest', behavior: 'auto' });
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

  const markItemAudited = useCallback(
    (productId: string) => {
      updateActiveSession((curr) => ({
        ...curr,
        auditedMap: { ...curr.auditedMap, [productId]: new Date().toISOString() },
      }));
    },
    [updateActiveSession],
  );

  const handleToggleAudited = useCallback(
    (productId: string) => {
      updateActiveSession((curr) => {
        const nextAudited = { ...curr.auditedMap };
        if (nextAudited[productId]) delete nextAudited[productId];
        else nextAudited[productId] = new Date().toISOString();
        return { ...curr, auditedMap: nextAudited };
      });
    },
    [updateActiveSession],
  );

  const handleCountChange = useCallback(
    (productId: string, value: string) => {
      updateActiveSession((curr) => ({
        ...curr,
        countedMap: { ...curr.countedMap, [productId]: value },
        auditedMap:
          value.trim() !== ''
            ? { ...curr.auditedMap, [productId]: new Date().toISOString() }
            : curr.auditedMap,
      }));
    },
    [updateActiveSession],
  );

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
      markItemAudited(item.product.id);
      if (actualQty === item.product.stockQty) {
        onToast(`تم تأكيد جرد «${item.product.name}» (الكمية مطابقة: ${actualQty})`, 'success');
        if (advanceAfter) moveRowDelta(1);
        return;
      }
      setSaving(true);
      try {
        await onUpdateProductStock(item.product.id, actualQty);
        updateActiveSession((curr) => {
          const nextCounted = { ...curr.countedMap };
          delete nextCounted[item.product.id];
          return {
            ...curr,
            countedMap: nextCounted,
            auditedMap: { ...curr.auditedMap, [item.product.id]: new Date().toISOString() },
          };
        });
        onToast(`تم تعديل رصيد «${item.product.name}» إلى ${actualQty} وتمييزه كمجرد`, 'success');
        if (advanceAfter) moveRowDelta(1);
      } catch {
        onToast('تعذّر تحديث رصيد الصنف.', 'error');
      } finally {
        setSaving(false);
      }
    },
    [canEditStock, onUpdateProductStock, onToast, moveRowDelta, markItemAudited, updateActiveSession],
  );

  const handleSaveRowClick = useCallback(
    (idx: number) => {
      void handleSaveSingleRow(idx, true);
    },
    [handleSaveSingleRow],
  );

  const handleSaveSessionOnly = useCallback(() => {
    try {
      localStorage.setItem(
        AUDIT_SESSIONS_STORAGE_KEY,
        JSON.stringify({ sessions, activeId: activeSessionId }),
      );
      onToast(
        `تم حفظ جلسة الجرد «${activeSession?.name || ''}» (${auditedCount} صنف تم جرده) — يمكنك استكمالها في أي يوم.`,
        'success',
      );
    } catch {
      onToast('تعذّر حفظ الجلسة محلياً.', 'error');
    }
  }, [sessions, activeSessionId, activeSession, auditedCount, onToast]);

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
        handleSaveSessionOnly();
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
        const nowIso = new Date().toISOString();
        updateActiveSession((curr) => {
          const nextCounted = { ...curr.countedMap };
          const nextAudited = { ...curr.auditedMap };
          target.forEach((e) => {
            delete nextCounted[e.item.product.id];
            nextAudited[e.item.product.id] = nowIso;
          });
          return { ...curr, countedMap: nextCounted, auditedMap: nextAudited };
        });
        if (onlySelected) setSelectedIds(new Set());
        onToast(`تم اعتماد الجرد وتحديث كميات ${target.length} صنف وحفظ الجلسة بنجاح.`, 'success');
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
      updateActiveSession,
      handleSaveSessionOnly,
    ],
  );

  const handleCreateNewSession = () => {
    const fresh = createFreshSession();
    setSessions((prev) => [fresh, ...prev].slice(0, 20));
    setActiveSessionId(fresh.id);
    setSelectedIds(new Set());
    setStatusFilter('all');
    onToast(`تم فتح جلسة جرد جديدة مستقلة: ${fresh.name}`, 'success');
  };

  const handleDeleteCurrentSession = () => {
    if (sessions.length <= 1) {
      updateActiveSession((curr) => ({ ...curr, countedMap: {}, auditedMap: {} }));
      onToast('تم تصفير الجلسة الحالية.', 'info');
      return;
    }
    const remaining = sessions.filter((s) => s.id !== activeSessionId);
    setSessions(remaining);
    setActiveSessionId(remaining[0].id);
    onToast('تم حذف جلسة الجرد المحددة.', 'info');
  };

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
        'حالة الجرد',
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
          auditedMap[it.product.id] ? 'تم الجرد' : 'لم يُجرد',
          Number(it.unitCost.toFixed(3)),
          diffValue,
        ];
      }),
    });
    onToast(`تم تصدير ${target.length} صنف من تقرير الجرد إلى Excel`, 'success');
  }, [visibleItems, selectedIds, auditedMap, onToast]);

  const handleApplyRef = useRef(handleApplyChanges);
  handleApplyRef.current = handleApplyChanges;
  const handleExportRef = useRef(handleExport);
  handleExportRef.current = handleExport;

  // Global keyboard shortcuts — uses e.code so Ctrl+S works in BOTH Arabic (س) & English (S)!
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyS' || e.key.toLowerCase() === 's' || e.key === 'س')) {
        e.preventDefault();
        e.stopPropagation();
        void handleApplyRef.current(false);
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        void handleApplyRef.current(false);
        return;
      }
      if (((e.ctrlKey || e.metaKey) && (e.code === 'KeyE' || e.key.toLowerCase() === 'e')) || e.key === 'F8') {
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
        setStatusFilter((prev) => (prev === 'variance' ? 'all' : 'variance'));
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
      if (!inInput && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && totalPagesRef.current > 1) {
        if (e.key === 'ArrowLeft' && safePageRef.current < totalPagesRef.current) {
          e.preventDefault();
          setPage((p) => Math.min(totalPagesRef.current, p + 1));
          setActiveRowIdx(0);
          return;
        }
        if (e.key === 'ArrowRight' && safePageRef.current > 1) {
          e.preventDefault();
          setPage((p) => Math.max(1, p - 1));
          setActiveRowIdx(0);
          return;
        }
      }
      if (!inInput && e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (!inInput && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        moveRowDelta(e.key === 'ArrowDown' ? 1 : -1);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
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
        // Passing over an item with Enter automatically marks it audited even if qty is unchanged!
        markItemAudited(productId);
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
        updateActiveSession((curr) => ({
          ...curr,
          countedMap: { ...curr.countedMap, [productId]: String(stockQty) },
          auditedMap: { ...curr.auditedMap, [productId]: new Date().toISOString() },
        }));
        moveRowDelta(1);
        return;
      }
      if (e.key === '+' || e.key === 'Add') {
        e.preventDefault();
        updateActiveSession((curr) => {
          const cur =
            curr.countedMap[productId] !== undefined && curr.countedMap[productId] !== ''
              ? Number(curr.countedMap[productId]) || 0
              : stockQty;
          return {
            ...curr,
            countedMap: { ...curr.countedMap, [productId]: String(cur + 1) },
            auditedMap: { ...curr.auditedMap, [productId]: new Date().toISOString() },
          };
        });
        return;
      }
      if (e.key === '-' || e.key === 'Subtract') {
        e.preventDefault();
        updateActiveSession((curr) => {
          const cur =
            curr.countedMap[productId] !== undefined && curr.countedMap[productId] !== ''
              ? Number(curr.countedMap[productId]) || 0
              : stockQty;
          return {
            ...curr,
            countedMap: { ...curr.countedMap, [productId]: String(Math.max(0, cur - 1)) },
            auditedMap: { ...curr.auditedMap, [productId]: new Date().toISOString() },
          };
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
    [handleSaveSingleRow, moveRowDelta, handleToggleSelect, markItemAudited, updateActiveSession],
  );

  const allOnPageSelected =
    pageItems.length > 0 && pageItems.every((it) => selectedIds.has(it.product.id));

  const renderResizableSortTh = (
    colKey: string,
    label: string,
    sortKey: AuditSortKey,
    align: 'text-center' | 'text-right' = 'text-center',
  ) => (
    <th
      style={{ width: colWidths[colKey], minWidth: colWidths[colKey] }}
      className={`relative p-2 ${align} select-none group`}
    >
      <button
        type="button"
        onClick={() => toggleSort(sortKey)}
        className="inline-flex items-center gap-1 font-extrabold text-indigo-950 hover:text-indigo-700"
      >
        <span>{label}</span>
        <ArrowUpDown
          className={`h-3 w-3 ${sortBy === sortKey ? 'text-indigo-600' : 'text-indigo-300'}`}
        />
      </button>
      <span
        onMouseDown={(e) => startResizeColumn(colKey, e)}
        title="اسحب لتغيير عرض العمود"
        className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-indigo-400/70"
      />
    </th>
  );

  return (
    <div className="space-y-2.5">
      {/* Top Toolbar: Sessions + Clear Save Buttons */}
      <div className="rounded-xl border border-indigo-200 border-r-4 border-r-indigo-600 bg-white p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-indigo-600 shrink-0" />
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                جرد المخزون بالجلسات ({auditedCount} / {preparedItems.length} تم جرده · {progressPercent}%)
              </h3>
              <div className="mt-1 h-1.5 w-48 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-teal-600 transition-all"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleSaveSessionOnly}
              className="inline-flex items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-xs font-extrabold text-teal-900 hover:bg-teal-100"
            >
              <Save className="h-3.5 w-3.5" />
              حفظ الجلسة
            </button>
            {canEditStock && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleApplyChanges(false)}
                title="اختصار: Ctrl+S أو F2"
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-indigo-700 disabled:opacity-45"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {saving
                  ? 'جارٍ الحفظ...'
                  : `اعتماد وحفظ بالمخزن (${allChangedEntries.length}) · Ctrl+S`}
              </button>
            )}
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel
            </button>
          </div>
        </div>

        {/* Multi-Day Audit Sessions Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-slate-600">جلسة الجرد:</span>
            <select
              value={activeSessionId}
              onChange={(e) => {
                setActiveSessionId(e.target.value);
                setSelectedIds(new Set());
                setPage(1);
              }}
              className="h-8 rounded-lg border border-indigo-200 bg-indigo-50/50 px-2 text-xs font-bold text-indigo-950"
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({Object.keys(s.auditedMap || {}).length} مجرد)
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleCreateNewSession}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-xs font-bold text-indigo-800 hover:bg-indigo-50"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              جلسة جديدة
            </button>
            <button
              type="button"
              onClick={handleDeleteCurrentSession}
              title="تصفير أو حذف الجلسة الحالية"
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              تصفير/حذف
            </button>
          </div>
          <button
            type="button"
            onClick={() => setColWidths({ ...DEFAULT_COL_WIDTHS })}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
          >
            <RefreshCw className="h-3 w-3" />
            إعادة عرض الأعمدة
          </button>
        </div>
      </div>

      {/* Keyboard Shortcuts Bar */}
      <div className="rounded-lg border border-indigo-100 bg-indigo-50/70 px-2.5 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-bold text-indigo-900 select-none">
        <span className="inline-flex items-center gap-1 text-indigo-700">
          <Keyboard className="h-3.5 w-3.5" />
          اختصارات:
        </span>
        <span>
          <kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-indigo-200">Enter</kbd> تمييز كمجرد والانتقال للتالي
        </span>
        <span>
          <kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-indigo-200">Ctrl+S</kbd> حفظ واعتماد الجرد (عربي/إنجليزي)
        </span>
        <span>
          <kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-indigo-200">+ / -</kbd> تعديل سريع
        </span>
        <span>اضغط رأس العمود للفرز واسحب حدوده لتغيير العرض</span>
      </div>

      {/* Filters & Status Tabs */}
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
            placeholder="بحث ذكي بالاسم أو الكود... (Enter للبدء بالجرد)"
            className="w-full h-9 rounded-lg border border-slate-300 bg-slate-50 pr-8 pl-3 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
          {(
            [
              { id: 'all', label: `الكل (${preparedItems.length})` },
              { id: 'pending', label: `لم يُجرد (${preparedItems.length - auditedCount})` },
              { id: 'audited', label: `تم جرده ✓ (${auditedCount})` },
              { id: 'variance', label: `فروقات (${allChangedEntries.length})` },
            ] as { id: AuditStatusFilter; label: string }[]
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setStatusFilter(f.id);
                setPage(1);
                setActiveRowIdx(0);
              }}
              className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                statusFilter === f.id
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              {f.label}
            </button>
          ))}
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
          className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-700"
        >
          <option value={50}>50 / صفحة</option>
          <option value={100}>100 / صفحة</option>
          <option value={200}>200 / صفحة</option>
        </select>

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

      {/* Resizable & Sortable Audit Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
        <div className="overflow-x-auto max-h-[60vh]">
          <table data-no-auto-resize="true" className="w-full table-fixed text-xs">
            <thead className="sticky top-0 z-10 bg-indigo-50/95 border-b border-indigo-200 text-indigo-950 font-extrabold">
              <tr>
                <th style={{ width: colWidths.select }} className="p-2 text-center">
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
                {renderResizableSortTh('code', 'الكود', 'code')}
                {renderResizableSortTh('name', 'اسم الصنف', 'name', 'text-right')}
                {renderResizableSortTh('stock', 'الدفتري', 'stock')}
                {renderResizableSortTh('actual', 'الجرد الفعلي', 'actual')}
                {renderResizableSortTh('diff', 'الفرق', 'diff')}
                {renderResizableSortTh('value', 'قيمة الفرق', 'value')}
                {renderResizableSortTh('status', 'حالة الجرد', 'status')}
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
                    isAudited={Boolean(auditedMap[it.product.id])}
                    isSelected={selectedIds.has(it.product.id)}
                    isActive={idx === activeRowIdx}
                    canEditStock={canEditStock}
                    saving={saving}
                    registerRowRef={registerRowRef}
                    registerInputRef={registerInputRef}
                    onRowClick={focusRow}
                    onToggleSelect={handleToggleSelect}
                    onToggleAudited={handleToggleAudited}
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
