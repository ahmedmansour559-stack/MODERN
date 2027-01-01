import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Columns3, CopyCheck, RotateCcw } from 'lucide-react';

export type InvoiceColumnId =
  | 'sku'
  | 'name'
  | 'unit'
  | 'available'
  | 'refPrice'
  | 'qty'
  | 'price'
  | 'gross'
  | 'discount'
  | 'taxPercent'
  | 'vatAmt'
  | 'finalTotal';

export interface InvoiceColumnDef {
  id: InvoiceColumnId;
  label: string;
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
  defaultVisible: boolean;
  locked?: boolean;
}

export const ALL_INVOICE_COLUMN_STORAGE_KEYS = [
  'mtc_sales_cols_v1',
  'mtc_purchase_cols_v1',
  'mtc_quotation_cols_v1',
] as const;

const COL_PREFS_SYNC_EVENT = 'mtc-invoice-col-prefs-sync';

export function buildInvoiceColumns(mode: 'purchase' | 'sales'): InvoiceColumnDef[] {
  return [
    { id: 'sku', label: 'رقم الصنف', defaultWidth: 78, minWidth: 52, maxWidth: 180, defaultVisible: true },
    { id: 'name', label: 'اسم الصنف', defaultWidth: 340, minWidth: 150, maxWidth: 700, defaultVisible: true, locked: true },
    { id: 'unit', label: 'وحدة', defaultWidth: 72, minWidth: 52, maxWidth: 140, defaultVisible: true },
    { id: 'available', label: 'المتاح', defaultWidth: 66, minWidth: 50, maxWidth: 130, defaultVisible: true },
    {
      id: 'refPrice',
      label: mode === 'sales' ? 'تكلفة الشراء' : 'سعر البيع',
      defaultWidth: 90,
      minWidth: 68,
      maxWidth: 160,
      defaultVisible: false,
    },
    { id: 'qty', label: 'الكمية', defaultWidth: 74, minWidth: 54, maxWidth: 140, defaultVisible: true },
    { id: 'price', label: mode === 'sales' ? 'سعر البيع' : 'السعر', defaultWidth: 94, minWidth: 68, maxWidth: 170, defaultVisible: true },
    { id: 'gross', label: 'الإجمالي', defaultWidth: 88, minWidth: 64, maxWidth: 170, defaultVisible: true },
    { id: 'discount', label: 'الخصم', defaultWidth: 74, minWidth: 54, maxWidth: 150, defaultVisible: true },
    { id: 'taxPercent', label: 'نسبة الضريبة', defaultWidth: 72, minWidth: 54, maxWidth: 140, defaultVisible: true },
    { id: 'vatAmt', label: 'ض. القيمة المضافة', defaultWidth: 86, minWidth: 64, maxWidth: 160, defaultVisible: true },
    { id: 'finalTotal', label: 'النهائي', defaultWidth: 96, minWidth: 72, maxWidth: 180, defaultVisible: true },
  ];
}

interface StoredColumnPrefs {
  widths: Partial<Record<InvoiceColumnId, number>>;
  visible: Partial<Record<InvoiceColumnId, boolean>>;
  updatedAt?: number;
}

function isLocalServerHost(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h.endsWith('.local') ||
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)
  );
}

function readStoredPrefs(storageKey: string): StoredColumnPrefs | null {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredColumnPrefs;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function persistPrefsToLocalServer(storageKey: string, payload: StoredColumnPrefs) {
  if (!isLocalServerHost()) return;
  void fetch(`/api/local/collections/ui_prefs/${encodeURIComponent(storageKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: payload, actor: 'ui_prefs' }),
  }).catch(() => {});
}

function writeStoredPrefs(
  storageKey: string,
  widths: Record<InvoiceColumnId, number>,
  visible: Record<InvoiceColumnId, boolean>,
  options?: { syncServer?: boolean; broadcast?: boolean },
) {
  const payload: StoredColumnPrefs = {
    widths: { ...widths },
    visible: { ...visible },
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
  if (options?.syncServer !== false) {
    persistPrefsToLocalServer(storageKey, payload);
  }
  if (options?.broadcast !== false && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(COL_PREFS_SYNC_EVENT, {
        detail: { storageKey, payload },
      }),
    );
  }
}

function mergeWidths(
  columnDefs: InvoiceColumnDef[],
  stored?: Partial<Record<InvoiceColumnId, number>>,
): Record<InvoiceColumnId, number> {
  const result = Object.fromEntries(
    columnDefs.map((c) => [c.id, c.defaultWidth]),
  ) as Record<InvoiceColumnId, number>;
  if (stored) {
    for (const def of columnDefs) {
      const val = stored[def.id];
      if (typeof val === 'number' && Number.isFinite(val)) {
        result[def.id] = Math.max(def.minWidth, Math.min(def.maxWidth, val));
      }
    }
  }
  return result;
}

function mergeVisible(
  columnDefs: InvoiceColumnDef[],
  stored?: Partial<Record<InvoiceColumnId, boolean>>,
): Record<InvoiceColumnId, boolean> {
  const result = Object.fromEntries(
    columnDefs.map((c) => [c.id, c.defaultVisible]),
  ) as Record<InvoiceColumnId, boolean>;
  if (stored) {
    for (const def of columnDefs) {
      if (!def.locked && typeof stored[def.id] === 'boolean') {
        result[def.id] = Boolean(stored[def.id]);
      }
    }
  }
  return result;
}

export function useInvoiceTableColumns(storageKey: string, mode: 'purchase' | 'sales') {
  const columnDefs = useMemo(() => buildInvoiceColumns(mode), [mode]);

  const [widths, setWidths] = useState<Record<InvoiceColumnId, number>>(() =>
    mergeWidths(columnDefs, readStoredPrefs(storageKey)?.widths),
  );

  const [visible, setVisible] = useState<Record<InvoiceColumnId, boolean>>(() =>
    mergeVisible(columnDefs, readStoredPrefs(storageKey)?.visible),
  );

  const widthsRef = useRef(widths);
  const visibleRef = useRef(visible);
  widthsRef.current = widths;
  visibleRef.current = visible;

  // Hydrate from Local Server SQLite on mount so prefs survive IP changes, cache clears, and reloads!
  useEffect(() => {
    if (!isLocalServerHost()) return;
    let active = true;
    const localStored = readStoredPrefs(storageKey);
    fetch(`/api/local/collections/ui_prefs/${encodeURIComponent(storageKey)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { ok?: boolean; item?: StoredColumnPrefs | null } | null) => {
        if (!active || !json?.ok || !json.item) return;
        const remote = json.item;
        const remoteTs = Number(remote.updatedAt) || 0;
        const localTs = Number(localStored?.updatedAt) || 0;
        // Apply remote if local has no saved prefs yet OR remote is newer
        if (!localStored || remoteTs > localTs) {
          const nextW = mergeWidths(columnDefs, remote.widths);
          const nextV = mergeVisible(columnDefs, remote.visible);
          widthsRef.current = nextW;
          visibleRef.current = nextV;
          setWidths(nextW);
          setVisible(nextV);
          try {
            localStorage.setItem(
              storageKey,
              JSON.stringify({ widths: nextW, visible: nextV, updatedAt: remoteTs || Date.now() }),
            );
          } catch {
            // ignore
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [storageKey, columnDefs]);

  // Listen for live updates from other open tabs/screens
  useEffect(() => {
    const onCustomSync = (ev: Event) => {
      const detail = (ev as CustomEvent<{ storageKey: string; payload: StoredColumnPrefs }>).detail;
      if (!detail || detail.storageKey !== storageKey) return;
      const nextW = mergeWidths(columnDefs, detail.payload?.widths);
      const nextV = mergeVisible(columnDefs, detail.payload?.visible);
      widthsRef.current = nextW;
      visibleRef.current = nextV;
      setWidths(nextW);
      setVisible(nextV);
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key !== storageKey || !ev.newValue) return;
      try {
        const parsed = JSON.parse(ev.newValue) as StoredColumnPrefs;
        const nextW = mergeWidths(columnDefs, parsed.widths);
        const nextV = mergeVisible(columnDefs, parsed.visible);
        widthsRef.current = nextW;
        visibleRef.current = nextV;
        setWidths(nextW);
        setVisible(nextV);
      } catch {
        // ignore
      }
    };
    window.addEventListener(COL_PREFS_SYNC_EVENT, onCustomSync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(COL_PREFS_SYNC_EVENT, onCustomSync);
      window.removeEventListener('storage', onStorage);
    };
  }, [storageKey, columnDefs]);

  const toggleColumn = useCallback(
    (id: InvoiceColumnId) => {
      const def = columnDefs.find((c) => c.id === id);
      if (!def || def.locked) return;
      setVisible((prev) => {
        const next = { ...prev, [id]: !prev[id] };
        visibleRef.current = next;
        writeStoredPrefs(storageKey, widthsRef.current, next);
        return next;
      });
    },
    [columnDefs, storageKey],
  );

  const applyToAllScreens = useCallback(() => {
    for (const key of ALL_INVOICE_COLUMN_STORAGE_KEYS) {
      writeStoredPrefs(key, widthsRef.current, visibleRef.current, {
        syncServer: true,
        broadcast: true,
      });
    }
  }, []);

  const resetColumns = useCallback(() => {
    const nextWidths = Object.fromEntries(
      columnDefs.map((c) => [c.id, c.defaultWidth]),
    ) as Record<InvoiceColumnId, number>;
    const nextVisible = Object.fromEntries(
      columnDefs.map((c) => [c.id, c.defaultVisible]),
    ) as Record<InvoiceColumnId, boolean>;
    widthsRef.current = nextWidths;
    visibleRef.current = nextVisible;
    setWidths(nextWidths);
    setVisible(nextVisible);
    writeStoredPrefs(storageKey, nextWidths, nextVisible);
  }, [columnDefs, storageKey]);

  // RTL Column Drag-Resize (handle is on the left edge of each TH: dragging left widens, dragging right narrows)
  const startResize = useCallback(
    (colId: InvoiceColumnId, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const def = columnDefs.find((c) => c.id === colId);
      if (!def) return;
      const startX = e.clientX;
      const startW = widthsRef.current[colId] ?? def.defaultWidth;

      const onMouseMove = (moveEvent: MouseEvent) => {
        const delta = startX - moveEvent.clientX;
        const nextW = Math.max(def.minWidth, Math.min(def.maxWidth, Math.round(startW + delta)));
        setWidths((prev) => {
          if (prev[colId] === nextW) return prev;
          const next = { ...prev, [colId]: nextW };
          widthsRef.current = next;
          return next;
        });
      };

      const onMouseUp = () => {
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        document.body.style.cursor = '';
        writeStoredPrefs(storageKey, widthsRef.current, visibleRef.current);
      };

      document.body.style.cursor = 'col-resize';
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [columnDefs, storageKey],
  );

  const visibleColumns = useMemo(
    () => columnDefs.filter((c) => visible[c.id]),
    [columnDefs, visible],
  );

  const totalTableWidth = useMemo(
    () => visibleColumns.reduce((sum, col) => sum + (widths[col.id] ?? col.defaultWidth), 56),
    [visibleColumns, widths],
  );

  return {
    columnDefs,
    visibleColumns,
    widths,
    visible,
    totalTableWidth,
    toggleColumn,
    applyToAllScreens,
    resetColumns,
    startResize,
  };
}

interface ColumnPickerButtonProps {
  columnDefs: InvoiceColumnDef[];
  visible: Record<InvoiceColumnId, boolean>;
  accent: 'rose' | 'emerald' | 'blue';
  onToggle: (id: InvoiceColumnId) => void;
  onApplyAll?: () => void;
  onReset: () => void;
}

export const ColumnPickerButton: React.FC<ColumnPickerButtonProps> = ({
  columnDefs,
  visible,
  accent,
  onToggle,
  onApplyAll,
  onReset,
}) => {
  const [open, setOpen] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const triggerSavedFlash = () => {
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1600);
  };

  const accentBtn =
    accent === 'emerald'
      ? 'border-emerald-300 bg-emerald-50/80 text-emerald-900 hover:bg-emerald-100'
      : accent === 'blue'
        ? 'border-sky-300 bg-sky-50/80 text-sky-900 hover:bg-sky-100'
        : 'border-rose-300 bg-rose-50/80 text-rose-900 hover:bg-rose-100';
  const accentCheck =
    accent === 'emerald'
      ? 'accent-emerald-600'
      : accent === 'blue'
        ? 'accent-sky-600'
        : 'accent-rose-700';

  const hiddenCount = columnDefs.filter((c) => !c.locked && !visible[c.id]).length;

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        title="إظهار أو إخفاء الأعمدة وتخصيص العرض (يُحفظ تلقائياً)"
        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-bold transition-colors whitespace-nowrap ${accentBtn}`}
      >
        <Columns3 className="h-3.5 w-3.5" />
        <span>الأعمدة{hiddenCount > 0 ? ` (${hiddenCount} مخفي)` : ''}</span>
      </button>

      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-64 rounded-xl border border-slate-300 bg-white p-2.5 shadow-2xl space-y-2 text-xs">
          <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
            <span className="font-extrabold text-slate-900">إظهار / إخفاء الأعمدة</span>
            <button
              type="button"
              onClick={() => {
                onReset();
                triggerSavedFlash();
              }}
              title="استعادة العرض والأعمدة الافتراضية"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-bold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <RotateCcw className="h-3 w-3" />
              افتراضي
            </button>
          </div>
          <div className="max-h-64 overflow-y-auto space-y-1">
            {columnDefs.map((col) => (
              <label
                key={col.id}
                className={`flex items-center justify-between gap-2 rounded-md px-2 py-1 select-none ${
                  col.locked
                    ? 'opacity-60 cursor-not-allowed bg-slate-50'
                    : 'cursor-pointer hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-2 font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={Boolean(visible[col.id])}
                    disabled={col.locked}
                    onChange={() => {
                      onToggle(col.id);
                      triggerSavedFlash();
                    }}
                    className={`h-3.5 w-3.5 ${accentCheck}`}
                  />
                  {col.label}
                </span>
                {col.locked && (
                  <span className="text-[10px] text-slate-400 font-semibold">أساسي</span>
                )}
              </label>
            ))}
          </div>

          {onApplyAll && (
            <button
              type="button"
              onClick={() => {
                onApplyAll();
                triggerSavedFlash();
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-2 py-1.5 text-[11px] font-extrabold text-sky-900 hover:bg-sky-100"
            >
              <CopyCheck className="h-3.5 w-3.5" />
              تطبيق وحفظ على كل الفواتير والعروض
            </button>
          )}

          <p className="border-t border-slate-100 pt-1.5 text-[10px] leading-snug flex items-center justify-between text-slate-500">
            <span>يُحفظ تلقائياً في المتصفح والسيرفر المحلي</span>
            {savedFlash && (
              <span className="inline-flex items-center gap-0.5 font-extrabold text-emerald-700">
                <Check className="h-3 w-3" />
                تم الحفظ
              </span>
            )}
          </p>
        </div>
      )}
    </div>
  );
};
