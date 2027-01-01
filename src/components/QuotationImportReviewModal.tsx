import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  FileSpreadsheet,
  FileText,
  Layers,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import type { CategorizedImportReviewItem } from '../lib/quotationFileImport';
import { formatOMR } from '../types';

export interface QuotationImportReportState {
  sourceType: 'pdf' | 'excel' | 'word';
  fileName: string;
  documentTitle: string;
  customerName?: string;
  customerPhone?: string;
  customerCompany?: string;
  referenceNumber?: string;
  deadlineDate?: string;
  executiveSummary: string;
  keyRequirements: string[];
  warningsOrNotes: string[];
  items: CategorizedImportReviewItem[];
}

interface QuotationImportReviewModalProps {
  report: QuotationImportReportState | null;
  onClose: () => void;
  onConfirmAdd: (payload: {
    items: CategorizedImportReviewItem[];
    customerName?: string;
    customerPhone?: string;
    customerCompany?: string;
    appendRequirementsNote?: string;
  }) => void;
}

export const QuotationImportReviewModal: React.FC<QuotationImportReviewModalProps> = ({
  report,
  onClose,
  onConfirmAdd,
}) => {
  const [items, setItems] = useState<CategorizedImportReviewItem[]>(() => report?.items || []);
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [includeReqsInNotes, setIncludeReqsInNotes] = useState<boolean>(
    Boolean(report && report.sourceType === 'pdf' && report.keyRequirements.length > 0),
  );

  // Sync whenever a new report object arrives
  React.useEffect(() => {
    if (!report) return;
    setItems(report.items);
    setActiveCategory('all');
    setIncludeReqsInNotes(report.sourceType === 'pdf' && report.keyRequirements.length > 0);
  }, [report]);

  const categoryStats = useMemo(() => {
    const map = new Map<string, { label: string; total: number; selected: number }>();
    for (const it of items) {
      const lbl = it.categoryLabel || 'أصناف متنوعة';
      const cur = map.get(lbl) || { label: lbl, total: 0, selected: 0 };
      cur.total += 1;
      if (it.selected) cur.selected += 1;
      map.set(lbl, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [items]);

  const visibleItems = useMemo(() => {
    if (activeCategory === 'all') return items;
    return items.filter((it) => (it.categoryLabel || 'أصناف متنوعة') === activeCategory);
  }, [items, activeCategory]);

  const selectedItems = useMemo(() => items.filter((it) => it.selected), [items]);
  const selectedTotal = useMemo(
    () =>
      Number(
        selectedItems
          .reduce((s, it) => s + Math.max(0, it.qty) * Math.max(0, it.unitPrice), 0)
          .toFixed(3),
      ),
    [selectedItems],
  );

  if (!report) return null;

  const updateItem = (uid: string, patch: Partial<CategorizedImportReviewItem>) => {
    setItems((prev) => prev.map((it) => (it.uid === uid ? { ...it, ...patch } : it)));
  };

  const handleConfirm = () => {
    const chosen = items
      .filter((it) => it.selected && it.description.trim().length > 0)
      .sort((a, b) => {
        const c = (a.categoryLabel || '').localeCompare(b.categoryLabel || '', 'ar');
        if (c !== 0) return c;
        return a.description.localeCompare(b.description, 'ar');
      });

    const reqNote =
      includeReqsInNotes && report.keyRequirements.length > 0
        ? `ملخص متطلبات ${report.documentTitle || report.fileName}: ${report.keyRequirements.join(' | ')}`
        : undefined;

    onConfirmAdd({
      items: chosen,
      customerName: report.customerName,
      customerPhone: report.customerPhone,
      customerCompany: report.customerCompany,
      appendRequirementsNote: reqNote,
    });
  };

  const sourceBadge =
    report.sourceType === 'pdf'
      ? { label: 'تحليل وتلخيص ملف PDF', cls: 'bg-rose-100 text-rose-900 border-rose-300', icon: <FileText className="h-4 w-4 text-rose-700" /> }
      : report.sourceType === 'word'
        ? { label: 'استيراد وتصنيف ملف Word', cls: 'bg-indigo-100 text-indigo-900 border-indigo-300', icon: <FileText className="h-4 w-4 text-indigo-700" /> }
        : { label: 'استيراد وتصنيف ملف Excel', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300', icon: <FileSpreadsheet className="h-4 w-4 text-emerald-700" /> };

  return createPortal(
    <div
      dir="rtl"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="shrink-0 border-b border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-extrabold ${sourceBadge.cls}`}>
              {sourceBadge.icon}
              {sourceBadge.label}
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-slate-900 truncate">
                {report.documentTitle || report.fileName}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                الملف: <span dir="ltr" className="font-mono">{report.fileName}</span> · تم استخراج{' '}
                <strong>{items.length}</strong> بند مصنّفة ضمن{' '}
                <strong>{categoryStats.length}</strong> تصنيفات
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
          {/* 1. Executive Summary & Requirements Report Card */}
          <div className="rounded-xl border border-sky-200 bg-gradient-to-l from-sky-50/80 via-white to-indigo-50/50 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-black text-sky-950 flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-sky-600" />
                تقرير وتلخيص المطلوب في الملف قبل الإضافة لعرض السعر
              </p>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-700">
                {report.customerName && (
                  <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-bold">
                    العميل/الجهة: {report.customerName}
                  </span>
                )}
                {report.customerCompany && report.customerCompany !== report.customerName && (
                  <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-bold">
                    {report.customerCompany}
                  </span>
                )}
                {report.referenceNumber && (
                  <span dir="ltr" className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono font-bold">
                    Ref: {report.referenceNumber}
                  </span>
                )}
                {report.deadlineDate && (
                  <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 font-bold text-amber-900">
                    آخر موعد: {report.deadlineDate}
                  </span>
                )}
              </div>
            </div>

            <p className="text-xs font-semibold text-slate-800 leading-relaxed bg-white/90 rounded-lg border border-sky-100 p-2.5">
              {report.executiveSummary}
            </p>

            {report.keyRequirements.length > 0 && (
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-extrabold text-indigo-950 flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600" />
                    المتطلبات والشروط الرئيسية المستخرجة:
                  </p>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeReqsInNotes}
                      onChange={(e) => setIncludeReqsInNotes(e.target.checked)}
                      className="h-3.5 w-3.5 accent-indigo-600"
                    />
                    إضافة الملخص لملاحظات عرض السعر
                  </label>
                </div>
                <ul className="list-disc pr-5 space-y-0.5 text-[11px] text-slate-700">
                  {report.keyRequirements.map((req, idx) => (
                    <li key={idx}>{req}</li>
                  ))}
                </ul>
              </div>
            )}

            {report.warningsOrNotes.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-2.5 space-y-1">
                <p className="text-[11px] font-extrabold text-amber-950 flex items-center gap-1">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                  تنبيهات وملاحظات هامة قبل التسعير:
                </p>
                <ul className="list-disc pr-5 space-y-0.5 text-[11px] text-amber-900">
                  {report.warningsOrNotes.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* 2. Category Filter Bar & Selection Shortcuts */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-slate-600">
                <Layers className="h-3.5 w-3.5 text-sky-600" />
                التصنيفات:
              </span>
              <button
                type="button"
                onClick={() => setActiveCategory('all')}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  activeCategory === 'all'
                    ? 'border-sky-600 bg-sky-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300'
                }`}
              >
                الكل ({selectedItems.length}/{items.length})
              </button>
              {categoryStats.map((cat) => (
                <button
                  key={cat.label}
                  type="button"
                  onClick={() => setActiveCategory(cat.label)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${
                    activeCategory === cat.label
                      ? 'border-sky-600 bg-sky-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300'
                  }`}
                >
                  {cat.label} ({cat.selected}/{cat.total})
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() =>
                  setItems((prev) =>
                    prev.map((it) =>
                      activeCategory === 'all' || (it.categoryLabel || 'أصناف متنوعة') === activeCategory
                        ? { ...it, selected: true }
                        : it,
                    ),
                  )
                }
                className="font-bold text-sky-700 hover:underline"
              >
                تحديد الكل
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() =>
                  setItems((prev) =>
                    prev.map((it) =>
                      activeCategory === 'all' || (it.categoryLabel || 'أصناف متنوعة') === activeCategory
                        ? { ...it, selected: Boolean(it.matchedProductId) }
                        : it,
                    ),
                  )
                }
                className="font-bold text-emerald-700 hover:underline"
              >
                المطابقة بالمخزن فقط
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() =>
                  setItems((prev) =>
                    prev.map((it) =>
                      activeCategory === 'all' || (it.categoryLabel || 'أصناف متنوعة') === activeCategory
                        ? { ...it, selected: false }
                        : it,
                    ),
                  )
                }
                className="font-bold text-rose-700 hover:underline"
              >
                إلغاء التحديد
              </button>
            </div>
          </div>

          {/* 3. Categorized Review Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-extrabold">
                <tr>
                  <th className="p-2 text-center w-9">اختيار</th>
                  <th className="p-2 text-right w-36">التصنيف</th>
                  <th className="p-2 text-right">الصنف والمواصفات</th>
                  <th className="p-2 text-center w-20">الكمية</th>
                  <th className="p-2 text-center w-28">سعر الوحدة (ر.ع.)</th>
                  <th className="p-2 text-left w-24">الإجمالي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      لا توجد بنود في هذا التصنيف.
                    </td>
                  </tr>
                ) : (
                  visibleItems.map((it) => (
                    <tr
                      key={it.uid}
                      className={it.selected ? 'bg-white hover:bg-sky-50/40' : 'bg-slate-50/70 opacity-60'}
                    >
                      <td className="p-2 text-center">
                        <input
                          type="checkbox"
                          checked={it.selected}
                          onChange={(e) => updateItem(it.uid, { selected: e.target.checked })}
                          className="h-4 w-4 accent-sky-600 cursor-pointer"
                        />
                      </td>
                      <td className="p-2">
                        <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10.5px] font-extrabold text-sky-900 whitespace-nowrap">
                          <Tag className="h-3 w-3 text-sky-600" />
                          {it.categoryLabel}
                        </span>
                      </td>
                      <td className="p-2 space-y-1">
                        <input
                          type="text"
                          value={it.description}
                          onChange={(e) => updateItem(it.uid, { description: e.target.value })}
                          className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-900 focus:border-sky-500 focus:outline-none"
                        />
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          {it.matchedProductId ? (
                            <span className="rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 font-bold text-emerald-800">
                              ✓ مطابق بالمخزن (المتاح: {it.stockQty ?? 0})
                            </span>
                          ) : (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-600">
                              صنف جديد / خدمة مخصصة
                            </span>
                          )}
                          {it.specsNote && (
                            <span className="text-slate-500 truncate max-w-[360px]" title={it.specsNote}>
                              · {it.specsNote}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-2 text-center">
                        <input
                          type="number"
                          min="0.1"
                          step="any"
                          value={it.qty}
                          onChange={(e) =>
                            updateItem(it.uid, { qty: Math.max(0.1, Number(e.target.value) || 1) })
                          }
                          className="w-16 rounded-md border border-slate-300 bg-white px-1.5 py-1 text-center font-mono font-bold tabular-nums focus:border-sky-600 focus:outline-none"
                        />
                      </td>
                      <td className="p-2 text-center">
                        <input
                          type="number"
                          min="0"
                          step="0.001"
                          value={it.unitPrice}
                          onChange={(e) =>
                            updateItem(it.uid, {
                              unitPrice: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-24 rounded-md border border-slate-300 bg-white px-1.5 py-1 text-center font-mono font-bold tabular-nums focus:border-sky-600 focus:outline-none"
                        />
                      </td>
                      <td className="p-2 text-left font-mono font-black text-slate-900 tabular-nums whitespace-nowrap">
                        {formatOMR(it.qty * it.unitPrice)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Footer Confirm Bar */}
        <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-700">
            تم اختيار <strong className="text-sky-900">{selectedItems.length}</strong> من{' '}
            <strong>{items.length}</strong> بند · الإجمالي التقديري:{' '}
            <strong className="font-mono text-sm text-sky-950 tabular-nums">
              {formatOMR(selectedTotal)}
            </strong>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={selectedItems.length === 0}
              onClick={handleConfirm}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <CheckSquare className="h-4 w-4" />
              إضافة المحدد لعرض السعر (مرتّب حسب التصنيف)
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
