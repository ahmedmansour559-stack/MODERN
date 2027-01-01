import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Keyboard,
  Loader2,
  MessageCircle,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { exportTableToExcel } from '../lib/excelUtils';
import { smartMatch } from '../lib/smartSearch';
import {
  formatShortDate,
  type Product,
  type ShortageItem,
  type Supplier,
} from '../types';
import { SearchableEntitySelect, type EntityOption } from './SearchableEntitySelect';

interface ShortagesPanelProps {
  shortages: ShortageItem[];
  products: Product[];
  suppliers?: Supplier[];
  actorId: string;
  actorName: string;
  canDelete?: boolean;
  onAddShortage: (data: Omit<ShortageItem, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdateShortage: (id: string, patch: Partial<ShortageItem>) => Promise<void>;
  onDeleteShortage: (id: string) => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

const STATUS_LABELS: Record<ShortageItem['status'], string> = {
  open: 'مطلوب توفيره',
  ordered: 'تم الطلب',
  done: 'تم التوفير',
};

const STATUS_STYLES: Record<ShortageItem['status'], string> = {
  open: 'bg-rose-50 text-rose-800 border-rose-200',
  ordered: 'bg-amber-50 text-amber-800 border-amber-200',
  done: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

const STATUS_CYCLE: ShortageItem['status'][] = ['open', 'ordered', 'done'];

export const ShortagesPanel: React.FC<ShortagesPanelProps> = ({
  shortages,
  products,
  suppliers = [],
  actorId,
  actorName,
  canDelete = false,
  onAddShortage,
  onUpdateShortage,
  onDeleteShortage,
  onToast,
}) => {
  const [itemName, setItemName] = useState('');
  const [productId, setProductId] = useState('');
  const [requiredQty, setRequiredQty] = useState('1');
  const [priority, setPriority] = useState<'urgent' | 'normal'>('normal');
  const [supplierName, setSupplierName] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [importingFile, setImportingFile] = useState(false);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ShortageItem['status']>('open');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [activeRowIdx, setActiveRowIdx] = useState<number>(-1);

  const formRef = useRef<HTMLFormElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const productOptions = useMemo<EntityOption[]>(
    () =>
      products.map((p) => ({
        id: p.id,
        label: p.name,
        sublabel: `متوفر: ${p.stockQty}`,
        searchText: `${p.brand} ${p.specs || ''}`,
      })),
    [products],
  );

  const supplierOptions = useMemo<EntityOption[]>(
    () =>
      suppliers.map((s) => ({
        id: s.id,
        label: s.name,
        sublabel: s.phone || undefined,
      })),
    [suppliers],
  );

  const filtered = useMemo(() => {
    return shortages.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (search.trim() && !smartMatch(search, s.name, s.supplierName, s.notes, s.createdByName)) {
        return false;
      }
      return true;
    });
  }, [shortages, statusFilter, search]);

  const focusFirstFormInput = useCallback(() => {
    const first = formRef.current?.querySelector<HTMLInputElement>('input:not([disabled])');
    if (first) {
      first.focus();
      first.select();
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = itemName.trim().slice(0, 160);
    if (!cleanName) {
      onToast('يرجى كتابة اسم الصنف أو القطعة المطلوبة.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await onAddShortage({
        name: cleanName,
        productId: productId || '',
        qty: Math.max(1, Number(requiredQty) || 1),
        priority,
        supplierName: supplierName.trim().slice(0, 120),
        notes: notes.trim().slice(0, 300),
        status: 'open',
        createdBy: actorId,
        createdByName: actorName,
      });
      setItemName('');
      setProductId('');
      setRequiredQty('1');
      setPriority('normal');
      setSupplierName('');
      setNotes('');
      requestAnimationFrame(() => focusFirstFormInput());
    } finally {
      setSaving(false);
    }
  };

  const handleExportExcel = useCallback(() => {
    const chosen = filtered.filter((s) => selectedIds.has(s.id));
    const target = chosen.length > 0 ? chosen : filtered;
    if (target.length === 0) return onToast('لا توجد نواقص للتصدير.', 'warning');
    exportTableToExcel({
      fileName: `shortages-${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: 'قائمة النواقص',
      headers: ['التاريخ', 'الصنف المطلوب', 'الكمية المطلوبة', 'الأولوية', 'المورد المقترح', 'الحالة', 'ملاحظات', 'بواسطة'],
      rows: target.map((s) => [
        formatShortDate(s.createdAt),
        s.name,
        s.qty,
        s.priority === 'urgent' ? 'عاجل' : 'عادي',
        s.supplierName || '',
        STATUS_LABELS[s.status],
        s.notes || '',
        s.createdByName || '',
      ]),
    });
    onToast(`تم تصدير ${target.length} صنف من النواقص إلى Excel`, 'success');
  }, [filtered, selectedIds, onToast]);

  const handleCopyShareList = () => {
    const chosen = filtered.filter((s) => selectedIds.has(s.id));
    const target = chosen.length > 0 ? chosen : filtered;
    if (target.length === 0) return onToast('لا توجد نواقص للمشاركة.', 'warning');
    const lines = target.map(
      (s, i) =>
        `${i + 1}. ${s.name} (الكمية: ${s.qty})${s.priority === 'urgent' ? ' [عاجل]' : ''}${
          s.supplierName ? ` — المورد: ${s.supplierName}` : ''
        }`,
    );
    const text = `قائمة النواقص المطلوبة:\n${lines.join('\n')}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => {
        onToast('تم نسخ قائمة النواقص للمشاركة عبر واتساب.', 'success');
      });
    } else {
      onToast('تعذر النسخ التلقائي من المتصفح.', 'warning');
    }
  };

  const handleImportCsvOrExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingFile(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array', codepage: 65001 });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
      if (!rows.length) {
        onToast('الملف فارغ — لم يتم العثور على أصناف نواقص.', 'warning');
        return;
      }
      const existingNames = new Set(
        shortages.map((s) => String(s.name || '').trim().toLowerCase()),
      );
      let added = 0;
      let skipped = 0;
      for (const row of rows) {
        const entries = Object.entries(row);
        const findCol = (re: RegExp) => {
          const hit = entries.find(([k]) => re.test(k.trim()));
          return hit ? String(hit[1] ?? '').trim() : '';
        };
        const rawName =
          findCol(/القطعة|الصنف|اسم|name|item/i) || String(entries[0]?.[1] ?? '').trim();
        const cleanName = rawName.slice(0, 160);
        if (!cleanName) continue;
        if (existingNames.has(cleanName.toLowerCase())) {
          skipped += 1;
          continue;
        }
        existingNames.add(cleanName.toLowerCase());
        const rawQty = findCol(/الكمية|qty|quantity|العدد/i) || String(entries[1]?.[1] ?? '1');
        const qty = Math.max(1, Math.min(99999, Number(rawQty) || 1));
        const rawDevice = findCol(/جهاز|device|ticket/i);
        const rawStatus = findCol(/الحالة|status/i);
        const rawNotes = findCol(/ملاحظ|مورد|notes|supplier/i);
        const noteParts: string[] = [];
        if (rawDevice && rawDevice !== 'عام') noteParts.push(`جهاز: ${rawDevice}`);
        if (rawNotes) noteParts.push(rawNotes);
        const status: ShortageItem['status'] = /تم التوفير|مكتمل|done/i.test(rawStatus)
          ? 'done'
          : /تم الطلب|ordered/i.test(rawStatus)
            ? 'ordered'
            : 'open';
        const matchedProd = products.find(
          (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase(),
        );
        await onAddShortage({
          name: cleanName,
          ...(matchedProd ? { productId: matchedProd.id } : {}),
          qty,
          priority: 'normal',
          supplierName: '',
          notes: noteParts.join(' | ').slice(0, 400),
          status,
          createdBy: actorId || 'owner',
          createdByName: (actorName || 'إدارة المركز').slice(0, 100),
        });
        added += 1;
      }
      onToast(
        added > 0
          ? `تم استيراد ${added} صنف نواقص بنجاح${skipped > 0 ? ` (تم تخطي ${skipped} مكرر)` : ''}`
          : 'جميع الأصناف في الملف مسجلة بالفعل في النواقص.',
        added > 0 ? 'success' : 'info',
      );
    } catch {
      onToast('تعذّر قراءة ملف النواقص — تأكد من صيغة CSV أو Excel.', 'error');
    } finally {
      setImportingFile(false);
    }
  };

  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!rootRef.current || rootRef.current.offsetParent === null) return;

      if (
        ((e.ctrlKey || e.metaKey) && (e.code === 'KeyE' || e.key.toLowerCase() === 'e')) ||
        e.key === 'F8'
      ) {
        e.preventDefault();
        handleExportExcel();
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        focusFirstFormInput();
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.code === 'KeyS' || e.key.toLowerCase() === 's' || e.key === 'س')
      ) {
        e.preventDefault();
        formRef.current?.requestSubmit();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (inInput) return;

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (e.key === 'ArrowDown' && filtered.length > 0) {
        e.preventDefault();
        setActiveRowIdx((prev) => Math.min(filtered.length - 1, prev + 1));
      } else if (e.key === 'ArrowUp' && filtered.length > 0) {
        e.preventDefault();
        setActiveRowIdx((prev) => Math.max(0, prev - 1));
      } else if (e.key === ' ' && activeRowIdx >= 0 && filtered[activeRowIdx]) {
        e.preventDefault();
        const id = filtered[activeRowIdx].id;
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
      } else if (e.key === 'Enter' && activeRowIdx >= 0 && filtered[activeRowIdx]) {
        e.preventDefault();
        const row = filtered[activeRowIdx];
        const nextStatus =
          STATUS_CYCLE[(STATUS_CYCLE.indexOf(row.status) + 1) % STATUS_CYCLE.length];
        onUpdateShortage(row.id, { status: nextStatus });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleExportExcel, focusFirstFormInput, filtered, activeRowIdx, onUpdateShortage]);

  return (
    <div ref={rootRef} className="space-y-2.5">
      {/* Header */}
      <div className="rounded-xl border border-amber-200 border-r-4 border-r-amber-600 bg-white p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertCircle className="h-5 w-5 text-amber-600 shrink-0" />
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">
              دفتر النواقص اليدوي ({shortages.filter((s) => s.status === 'open').length} مفتوح)
            </h3>
            <p className="text-[11px] text-slate-500">
              تسجيل سريع بالكيبورد مع تصدير إلى Excel ومشاركة قائمة المورد.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={importFileRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={handleImportCsvOrExcel}
          />
          <button
            type="button"
            disabled={importingFile}
            onClick={() => importFileRef.current?.click()}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
          >
            {importingFile ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            <span>استيراد CSV / Excel</span>
          </button>
          <button
            type="button"
            onClick={handleCopyShareList}
            className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-800 hover:bg-sky-100"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            نسخ للمشاركة
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            title="اختصار: Ctrl+E أو F8"
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            {selectedIds.size > 0 ? `تصدير المحدد (${selectedIds.size}) Excel` : 'تصدير Excel'}
          </button>
        </div>
      </div>

      {/* Keyboard Shortcuts Strip */}
      <div className="rounded-lg border border-amber-100 bg-amber-50/60 px-2.5 py-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] font-bold text-amber-900 select-none">
        <span className="inline-flex items-center gap-1 text-amber-700">
          <Keyboard className="h-3.5 w-3.5" />
          اختصارات:
        </span>
        <span><kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-amber-200">F2</kbd> إضافة ناقص</span>
        <span><kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-amber-200">Ctrl+S</kbd> حفظ</span>
        <span><kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-amber-200">↑↓</kbd> تنقل الجدول</span>
        <span><kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-amber-200">Enter</kbd> تبديل الحالة</span>
        <span><kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-amber-200">Space</kbd> تحديد</span>
        <span><kbd className="rounded bg-white px-1 py-0.5 font-mono text-[10px] border border-amber-200">Ctrl+E</kbd> إكسل</span>
      </div>

      {/* Manual Entry Form */}
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-2.5 grid grid-cols-12 gap-2 text-xs"
      >
        <div className="col-span-12 sm:col-span-4">
          <SearchableEntitySelect
            required
            placeholder="اكتب اسم الصنف الناقص أو اختر من القائمة *"
            emptyLabel="اكتب اسم الصنف يدوياً"
            value={itemName}
            onChange={(val) => {
              setItemName(val);
              setProductId('');
            }}
            options={productOptions}
            inputClassName="rounded-lg py-1.5 text-xs min-h-[36px]"
            onSelectOption={(opt) => {
              setProductId(opt.id);
              setItemName(opt.label);
            }}
          />
        </div>
        <input
          type="number"
          min="1"
          value={requiredQty}
          onChange={(e) => setRequiredQty(e.target.value)}
          placeholder="الكمية"
          className="col-span-4 sm:col-span-1 h-9 rounded-lg border border-slate-300 bg-white px-2 text-center font-bold"
        />
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value as 'urgent' | 'normal')}
          className="col-span-8 sm:col-span-2 h-9 rounded-lg border border-slate-300 bg-white px-2 font-bold text-slate-700"
        >
          <option value="normal">أولوية: عادي</option>
          <option value="urgent">أولوية: عاجل 🔥</option>
        </select>
        <div className="col-span-12 sm:col-span-3">
          <SearchableEntitySelect
            placeholder="المورد المقترح (اختياري)"
            emptyLabel="لا يوجد موردون"
            value={supplierName}
            onChange={setSupplierName}
            options={supplierOptions}
            inputClassName="rounded-lg py-1.5 text-xs min-h-[36px]"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="col-span-12 sm:col-span-2 h-9 inline-flex items-center justify-center gap-1 rounded-lg bg-amber-600 px-3 text-xs font-extrabold text-white hover:bg-amber-700 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          {saving ? 'جارٍ الإضافة...' : 'إضافة للنواقص'}
        </button>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="ملاحظات إضافية (مواصفات، عميل بانتظار القطعة...)"
          className="col-span-12 h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
        />
      </form>

      {/* Filter & Bulk Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['open', 'ordered', 'done', 'all'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setActiveRowIdx(-1);
              }}
              className={`rounded-lg px-2.5 py-1.5 font-bold transition-colors ${
                statusFilter === st
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {st === 'all' ? `الكل (${shortages.length})` : `${STATUS_LABELS[st]} (${shortages.filter((s) => s.status === st).length})`}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 flex-1 sm:flex-none">
          <div className="relative flex-1 sm:w-56">
            <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              ref={searchInputRef}
              data-primary-search="true"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearch('');
                  e.currentTarget.blur();
                } else if (e.key === 'ArrowDown' && filtered.length > 0) {
                  e.preventDefault();
                  e.currentTarget.blur();
                  setActiveRowIdx(0);
                }
              }}
              placeholder="بحث في النواقص... (/)"
              className="w-full h-8 rounded-lg border border-slate-300 bg-slate-50 pr-8 pl-2 text-xs focus:border-amber-500 focus:bg-white focus:outline-none"
            />
          </div>
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={async () => {
                for (const id of selectedIds) {
                  await onUpdateShortage(id, { status: 'done' });
                }
                setSelectedIds(new Set());
                onToast('تم تحديد النواقص المختارة كـ «تم التوفير».', 'success');
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              تم التوفير ({selectedIds.size})
            </button>
          )}
        </div>
      </div>

      {/* Shortages Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-extrabold">
              <tr>
                <th className="p-2 w-8 text-center">
                  <input
                    type="checkbox"
                    checked={filtered.length > 0 && filtered.every((s) => selectedIds.has(s.id))}
                    onChange={(e) => {
                      if (e.target.checked) setSelectedIds(new Set(filtered.map((s) => s.id)));
                      else setSelectedIds(new Set());
                    }}
                  />
                </th>
                <th className="p-2 text-right">الصنف المطلوب</th>
                <th className="p-2 text-center w-20">الكمية</th>
                <th className="p-2 text-center w-20">الأولوية</th>
                <th className="p-2 text-right">المورد</th>
                <th className="p-2 text-right">ملاحظات</th>
                <th className="p-2 text-center w-32">الحالة</th>
                {canDelete && <th className="p-2 text-center w-12">حذف</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    لا توجد نواقص مسجلة في هذا التصنيف.
                  </td>
                </tr>
              ) : (
                filtered.map((s, idx) => (
                  <tr
                    key={s.id}
                    onClick={() => setActiveRowIdx(idx)}
                    className={`cursor-pointer transition-colors ${
                      idx === activeRowIdx
                        ? 'bg-amber-50/90 ring-2 ring-inset ring-amber-400'
                        : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <td className="p-2 text-center" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(s.id)}
                        onChange={() =>
                          setSelectedIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(s.id)) next.delete(s.id);
                            else next.add(s.id);
                            return next;
                          })
                        }
                      />
                    </td>
                    <td className="p-2 font-bold text-slate-900">
                      {s.name}
                      <span className="block text-[10px] font-normal text-slate-400">
                        {formatShortDate(s.createdAt)} · {s.createdByName}
                      </span>
                    </td>
                    <td className="p-2 text-center font-mono font-extrabold text-slate-900">{s.qty}</td>
                    <td className="p-2 text-center">
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold border ${
                          s.priority === 'urgent'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        {s.priority === 'urgent' ? 'عاجل' : 'عادي'}
                      </span>
                    </td>
                    <td className="p-2 text-slate-700">{s.supplierName || '—'}</td>
                    <td className="p-2 text-slate-500 max-w-[200px] truncate">{s.notes || '—'}</td>
                    <td className="p-2 text-center" onClick={(e) => e.stopPropagation()}>
                      <select
                        value={s.status}
                        onChange={(e) =>
                          onUpdateShortage(s.id, { status: e.target.value as ShortageItem['status'] })
                        }
                        className={`rounded-md border px-2 py-1 text-[11px] font-bold ${STATUS_STYLES[s.status]}`}
                      >
                        <option value="open">مطلوب توفيره</option>
                        <option value="ordered">تم الطلب</option>
                        <option value="done">تم التوفير</option>
                      </select>
                    </td>
                    {canDelete && (
                      <td className="p-2 text-center" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => onDeleteShortage(s.id)}
                          className="rounded p-1 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
