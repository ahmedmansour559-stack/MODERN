import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  Loader2,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import {
  excelColLetter,
  extractPartiesFromWorkbook,
  extractProductsFromWorkbook,
  type ImportedPartyRow,
  type ImportedProductRow,
  type LoadedExcelWorkbook,
  type PartyFieldKey,
  type ProductFieldKey,
} from '../lib/excelUtils';

export interface BulkSaveResult {
  saved: number;
  failed: number;
  firstError?: string;
}

export type BulkImportProgressCb = (savedSoFar: number, total: number) => void;

type ImportKind = 'products' | 'customers' | 'suppliers';

interface ExcelImportModalProps {
  kind: ImportKind;
  workbook: LoadedExcelWorkbook;
  onClose: () => void;
  onConfirmProducts?: (
    rows: ImportedProductRow[],
    onProgress: BulkImportProgressCb,
  ) => Promise<BulkSaveResult>;
  onConfirmParties?: (
    rows: ImportedPartyRow[],
    onProgress: BulkImportProgressCb,
  ) => Promise<BulkSaveResult>;
}

const PRODUCT_FIELD_META: { key: ProductFieldKey; label: string; required?: boolean }[] = [
  { key: 'name', label: 'اسم الصنف', required: true },
  { key: 'price', label: 'سعر البيع' },
  { key: 'costPrice', label: 'سعر التكلفة' },
  { key: 'stockQty', label: 'الكمية / المخزون' },
  { key: 'brand', label: 'الماركة' },
  { key: 'category', label: 'الفئة / التصنيف' },
  { key: 'warranty', label: 'الضمان' },
  { key: 'specs', label: 'المواصفات / الوصف' },
];

const PARTY_FIELD_META: { key: PartyFieldKey; label: string; required?: boolean }[] = [
  { key: 'name', label: 'الاسم', required: true },
  { key: 'phone', label: 'رقم الهاتف' },
  { key: 'openingBalance', label: 'الرصيد / المديونية' },
  { key: 'debit', label: 'مدين (عليه)' },
  { key: 'credit', label: 'دائن (له)' },
  { key: 'company', label: 'الشركة / المؤسسة' },
  { key: 'address', label: 'العنوان' },
  { key: 'email', label: 'البريد الإلكتروني' },
];

export const ExcelImportModal: React.FC<ExcelImportModalProps> = ({
  kind,
  workbook,
  onClose,
  onConfirmProducts,
  onConfirmParties,
}) => {
  const isProducts = kind === 'products';
  const kindLabel =
    kind === 'products' ? 'الأصناف' : kind === 'customers' ? 'العملاء' : 'الموردين';
  const singularLabel =
    kind === 'products' ? 'صنف' : kind === 'customers' ? 'عميل' : 'مورد';

  // Auto-detect initial settings from the workbook
  const initialDetection = useMemo(() => {
    if (isProducts) {
      const res = extractProductsFromWorkbook(workbook);
      return { headerRowIdx: res.headerRowIdx, colMap: res.colMap as Record<string, number | undefined> };
    }
    const res = extractPartiesFromWorkbook(workbook);
    return { headerRowIdx: res.headerRowIdx, colMap: res.colMap as Record<string, number | undefined> };
  }, [workbook, isProducts]);

  const [sheetMode, setSheetMode] = useState<'all' | number>('all');
  const [headerRowIdx, setHeaderRowIdx] = useState<number>(initialDetection.headerRowIdx);
  const [colMap, setColMap] = useState<Record<string, number | undefined>>(initialDetection.colMap);
  const [showMapping, setShowMapping] = useState<boolean>(false);
  const [showSkipped, setShowSkipped] = useState<boolean>(false);

  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [saveReport, setSaveReport] = useState<BulkSaveResult | null>(null);

  const activeSheet = useMemo(() => {
    if (typeof sheetMode === 'number' && workbook.sheets[sheetMode]) {
      return workbook.sheets[sheetMode];
    }
    return workbook.sheets[0];
  }, [workbook, sheetMode]);

  const maxColCount = useMemo(() => {
    if (typeof sheetMode === 'number') {
      return workbook.sheets[sheetMode]?.colCount ?? 0;
    }
    return workbook.sheets.reduce((m, s) => Math.max(m, s.colCount), 0);
  }, [workbook, sheetMode]);

  const columnOptions = useMemo(() => {
    const headerCells =
      headerRowIdx >= 0 && activeSheet?.rows[headerRowIdx]
        ? activeSheet.rows[headerRowIdx].cells
        : [];
    const sampleCells =
      activeSheet?.rows[headerRowIdx >= 0 ? headerRowIdx + 1 : 0]?.cells ?? [];
    return Array.from({ length: maxColCount }, (_, idx) => {
      const letter = excelColLetter(idx);
      const headerLabel = headerCells[idx] || '';
      const sampleVal = sampleCells[idx] || '';
      const desc = headerLabel
        ? `${letter} — ${headerLabel.slice(0, 32)}`
        : sampleVal
          ? `${letter} (مثال: ${sampleVal.slice(0, 26)})`
          : `عمود ${letter}`;
      return { idx, label: desc };
    });
  }, [activeSheet, headerRowIdx, maxColCount]);

  const extraction = useMemo(() => {
    if (isProducts) {
      return extractProductsFromWorkbook(workbook, {
        sheetMode,
        headerRowIdx,
        colMap: colMap as Partial<Record<ProductFieldKey, number>>,
        includeAllNonEmpty: true,
      });
    }
    return extractPartiesFromWorkbook(workbook, {
      sheetMode,
      headerRowIdx,
      colMap: colMap as Partial<Record<PartyFieldKey, number>>,
      includeAllNonEmpty: true,
    });
  }, [workbook, isProducts, sheetMode, headerRowIdx, colMap]);

  const handleSheetChange = (nextMode: 'all' | number) => {
    setSheetMode(nextMode);
    const reDetected = isProducts
      ? extractProductsFromWorkbook(workbook, { sheetMode: nextMode })
      : extractPartiesFromWorkbook(workbook, { sheetMode: nextMode });
    setHeaderRowIdx(reDetected.headerRowIdx);
    setColMap(reDetected.colMap as Record<string, number | undefined>);
  };

  const handleFieldColChange = (fieldKey: string, rawVal: string) => {
    setColMap((prev) => ({
      ...prev,
      [fieldKey]: rawVal === '' ? undefined : Number(rawVal),
    }));
  };

  const handleConfirm = async () => {
    if (saving || extraction.rows.length === 0) return;
    setSaving(true);
    setSaveReport(null);
    setProgress({ done: 0, total: extraction.rows.length });
    try {
      let result: BulkSaveResult;
      if (isProducts && onConfirmProducts) {
        result = await onConfirmProducts(
          extraction.rows as ImportedProductRow[],
          (done, total) => setProgress({ done, total }),
        );
      } else if (!isProducts && onConfirmParties) {
        result = await onConfirmParties(
          extraction.rows as ImportedPartyRow[],
          (done, total) => setProgress({ done, total }),
        );
      } else {
        result = { saved: 0, failed: extraction.rows.length, firstError: 'معالج الحفظ غير متاح' };
      }
      setSaveReport(result);
    } catch (err) {
      setSaveReport({
        saved: 0,
        failed: extraction.rows.length,
        firstError: err instanceof Error ? err.message : 'حدث خطأ غير متوقع أثناء الحفظ',
      });
    } finally {
      setSaving(false);
    }
  };

  const fieldMeta = isProducts ? PRODUCT_FIELD_META : PARTY_FIELD_META;
  const previewHead = extraction.rows.slice(0, 5);
  const previewTail = extraction.rows.length > 8 ? extraction.rows.slice(-3) : [];
  const pct =
    progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <FileSpreadsheet className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 truncate">
                معاينة وتأكيد استيراد {kindLabel} من Excel
              </h3>
              <p className="text-xs text-slate-500 truncate" dir="ltr">
                {workbook.fileName}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-slate-900 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          {/* 4-stat KPI summary */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-semibold text-slate-500">أوراق العمل المقروءة</p>
              <p className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                {extraction.sheetsProcessed} / {workbook.sheets.length}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-semibold text-slate-500">إجمالي الصفوف بالملف</p>
              <p className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                {extraction.totalNonEmptyRows}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
              <p className="text-[11px] font-semibold text-emerald-700">سجلات جاهزة للاستيراد</p>
              <p className="text-xl font-bold text-emerald-800 tabular-nums mt-0.5">
                {extraction.rows.length} {singularLabel}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSkipped((v) => !v)}
              className={`rounded-2xl border p-3 text-start transition-colors ${
                extraction.skippedRows.length > 0
                  ? 'border-amber-200 bg-amber-50 hover:bg-amber-100/70'
                  : 'border-slate-200 bg-slate-50'
              }`}
            >
              <p className="text-[11px] font-semibold text-amber-800 flex items-center justify-between">
                <span>صفوف متخطاة</span>
                {extraction.skippedRows.length > 0 &&
                  (showSkipped ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />)}
              </p>
              <p className="text-xl font-bold text-amber-900 tabular-nums mt-0.5">
                {extraction.skippedRows.length}
              </p>
            </button>
          </div>

          {/* Skipped rows details (expandable) */}
          {showSkipped && extraction.skippedRows.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  تفاصيل الصفوف المتخطاة (أول {Math.min(25, extraction.skippedRows.length)} من {extraction.skippedRows.length})
                </p>
                <button
                  type="button"
                  onClick={() => setShowMapping(true)}
                  className="text-[11px] font-bold text-sky-700 hover:underline"
                >
                  تعديل ربط الأعمدة
                </button>
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1 text-xs">
                {extraction.skippedRows.slice(0, 25).map((sk, idx) => (
                  <div
                    key={`${sk.sheet}-${sk.rowNumber}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/90 px-2.5 py-1.5 border border-amber-100"
                  >
                    <span className="font-semibold text-slate-800">
                      ورقة "{sk.sheet}" — صف {sk.rowNumber}:{' '}
                      <span className="text-amber-700">{sk.reason}</span>
                    </span>
                    <span className="text-[11px] text-slate-500 truncate max-w-xs">
                      {sk.preview || '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Sheet + Header Row + Column Mapping Controls */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {workbook.sheets.length > 1 && (
                  <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                    <span>الورقة:</span>
                    <select
                      value={sheetMode === 'all' ? 'all' : String(sheetMode)}
                      disabled={saving}
                      onChange={(e) =>
                        handleSheetChange(e.target.value === 'all' ? 'all' : Number(e.target.value))
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                    >
                      <option value="all">جميع الأوراق ({workbook.sheets.length})</option>
                      {workbook.sheets.map((s, idx) => (
                        <option key={s.name} value={idx}>
                          {s.name} ({s.rows.length} صف)
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                  <span>صف العناوين:</span>
                  <select
                    value={headerRowIdx}
                    disabled={saving}
                    onChange={(e) => setHeaderRowIdx(Number(e.target.value))}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 max-w-[260px]"
                  >
                    <option value={-1}>بدون صف عناوين (ابدأ من الصف 1)</option>
                    {(activeSheet?.rows.slice(0, 20) ?? []).map((r, idx) => (
                      <option key={r.rowNumber} value={idx}>
                        صف {r.rowNumber}: {r.cells.filter(Boolean).slice(0, 3).join(' | ').slice(0, 40)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <button
                type="button"
                onClick={() => setShowMapping((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-50"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {showMapping ? 'إخفاء ربط الأعمدة' : 'تخصيص ربط الأعمدة يدوياً'}
              </button>
            </div>

            {showMapping && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-200">
                {fieldMeta.map((field) => (
                  <label key={field.key} className="space-y-1">
                    <span className="block text-[11px] font-bold text-slate-700">
                      {field.label}
                      {field.required && <span className="text-rose-600"> *</span>}
                    </span>
                    <select
                      value={colMap[field.key] === undefined ? '' : String(colMap[field.key])}
                      disabled={saving}
                      onChange={(e) => handleFieldColChange(field.key, e.target.value)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-800"
                    >
                      <option value="">— غير محدد —</option>
                      {columnOptions.map((opt) => (
                        <option key={opt.idx} value={opt.idx}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Preview table (first 5 + last 3 rows) */}
          {extraction.rows.length > 0 ? (
            <div className="rounded-2xl border border-slate-200 overflow-hidden">
              <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 flex items-center justify-between text-xs">
                <span className="font-bold text-slate-800">
                  معاينة البيانات (أول وآخر السجلات قبل الحفظ)
                </span>
                <span className="text-slate-500">
                  تحقق من العمود الأول والأخير للتأكد من شمول جميع السجلات
                </span>
              </div>
              <div className="overflow-x-auto">
                {isProducts ? (
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">#</th>
                        <th className="py-2 px-3">اسم الصنف</th>
                        <th className="py-2 px-3">سعر البيع</th>
                        <th className="py-2 px-3">التكلفة</th>
                        <th className="py-2 px-3">الكمية</th>
                        <th className="py-2 px-3">الماركة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(previewHead as ImportedProductRow[]).map((row, idx) => (
                        <tr key={`h-${idx}`}>
                          <td className="py-2 px-3 text-slate-400 tabular-nums">{idx + 1}</td>
                          <td className="py-2 px-3 font-semibold text-slate-900">{row.name}</td>
                          <td className="py-2 px-3 tabular-nums">{row.price.toFixed(3)}</td>
                          <td className="py-2 px-3 tabular-nums text-slate-600">{row.costPrice.toFixed(3)}</td>
                          <td className="py-2 px-3 tabular-nums font-bold">{row.stockQty}</td>
                          <td className="py-2 px-3 text-slate-600">{row.brand}</td>
                        </tr>
                      ))}
                      {previewTail.length > 0 && (
                        <>
                          <tr className="bg-slate-50/70">
                            <td colSpan={6} className="py-1.5 text-center text-[11px] text-slate-500 font-semibold">
                              ... وعدد {extraction.rows.length - previewHead.length - previewTail.length} صنف إضافي ...
                            </td>
                          </tr>
                          {(previewTail as ImportedProductRow[]).map((row, idx) => {
                            const rowNum = extraction.rows.length - previewTail.length + idx + 1;
                            return (
                              <tr key={`t-${idx}`}>
                                <td className="py-2 px-3 text-slate-400 tabular-nums">{rowNum}</td>
                                <td className="py-2 px-3 font-semibold text-slate-900">{row.name}</td>
                                <td className="py-2 px-3 tabular-nums">{row.price.toFixed(3)}</td>
                                <td className="py-2 px-3 tabular-nums text-slate-600">{row.costPrice.toFixed(3)}</td>
                                <td className="py-2 px-3 tabular-nums font-bold">{row.stockQty}</td>
                                <td className="py-2 px-3 text-slate-600">{row.brand}</td>
                              </tr>
                            );
                          })}
                        </>
                      )}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-xs text-right">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">#</th>
                        <th className="py-2 px-3">الاسم</th>
                        <th className="py-2 px-3">الهاتف</th>
                        <th className="py-2 px-3">الشركة</th>
                        <th className="py-2 px-3">الرصيد</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(previewHead as ImportedPartyRow[]).map((row, idx) => (
                        <tr key={`h-${idx}`}>
                          <td className="py-2 px-3 text-slate-400 tabular-nums">{idx + 1}</td>
                          <td className="py-2 px-3 font-semibold text-slate-900">{row.name}</td>
                          <td className="py-2 px-3 tabular-nums" dir="ltr">{row.phone || '—'}</td>
                          <td className="py-2 px-3 text-slate-600">{row.company || '—'}</td>
                          <td className="py-2 px-3 tabular-nums font-bold">{row.openingBalance.toFixed(3)}</td>
                        </tr>
                      ))}
                      {previewTail.length > 0 && (
                        <>
                          <tr className="bg-slate-50/70">
                            <td colSpan={5} className="py-1.5 text-center text-[11px] text-slate-500 font-semibold">
                              ... وعدد {extraction.rows.length - previewHead.length - previewTail.length} {singularLabel} إضافي ...
                            </td>
                          </tr>
                          {(previewTail as ImportedPartyRow[]).map((row, idx) => {
                            const rowNum = extraction.rows.length - previewTail.length + idx + 1;
                            return (
                              <tr key={`t-${idx}`}>
                                <td className="py-2 px-3 text-slate-400 tabular-nums">{rowNum}</td>
                                <td className="py-2 px-3 font-semibold text-slate-900">{row.name}</td>
                                <td className="py-2 px-3 tabular-nums" dir="ltr">{row.phone || '—'}</td>
                                <td className="py-2 px-3 text-slate-600">{row.company || '—'}</td>
                                <td className="py-2 px-3 tabular-nums font-bold">{row.openingBalance.toFixed(3)}</td>
                              </tr>
                            );
                          })}
                        </>
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-center space-y-2">
              <p className="text-sm font-bold text-amber-900">
                لم يتم استخراج سجلات صالحة وفق ربط الأعمدة الحالي
              </p>
              <p className="text-xs text-amber-800">
                اضغط على «تخصيص ربط الأعمدة يدوياً» واختر عمود الاسم الصحيح وصف العناوين المناسب.
              </p>
            </div>
          )}

          {/* Live progress bar during saving */}
          {saving && (
            <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-sky-900">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
                  جاري حفظ السجلات في قاعدة البيانات — لا تغلق الصفحة...
                </span>
                <span className="tabular-nums">
                  {progress.done} / {progress.total} ({pct}%)
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-sky-200 overflow-hidden">
                <div
                  className="h-full bg-sky-600 transition-all duration-200"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )}

          {/* Save result report */}
          {saveReport && !saving && (
            <div
              className={`rounded-2xl border p-4 space-y-1.5 ${
                saveReport.failed === 0
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : saveReport.saved > 0
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-bold">
                {saveReport.failed === 0 ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                )}
                <span>
                  تم حفظ {saveReport.saved} {singularLabel} بنجاح
                  {saveReport.failed > 0 ? ` — وتعذّر حفظ ${saveReport.failed} سجل` : ' بالكامل!'}
                </span>
              </div>
              {saveReport.saved > 15 && (
                <p className="text-xs opacity-90">
                  ملاحظة: يعرض الجدول 15 سجلاً في كل صفحة لسرعة التصفح — يمكنك التنقل بين جميع السجلات المحفوظة عبر أزرار «التالي / السابق» أو البحث الذكي مباشرة.
                </p>
              )}
              {saveReport.firstError && (
                <p className="text-xs opacity-90 font-mono" dir="ltr">
                  سبب الرفض: {saveReport.firstError}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 bg-slate-50">
          <p className="text-xs text-slate-500">
            يتم الحفظ على دفعات سريعة ومتتابعة لضمان عدم فقدان أي سجل.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              {saveReport ? 'إغلاق' : 'إلغاء'}
            </button>
            {!saveReport && (
              <button
                type="button"
                disabled={saving || extraction.rows.length === 0}
                onClick={handleConfirm}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                تأكيد واستيراد جميع السجلات ({extraction.rows.length})
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
