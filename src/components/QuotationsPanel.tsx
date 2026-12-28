import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  FileSpreadsheet,
  Loader2,
  MessageCircle,
  Palette,
  Pencil,
  PenLine,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { SHOP_INFO } from '../data/catalog';
import { sharePdfToWhatsApp } from '../lib/pdfShare';
import { smartMatch } from '../lib/smartSearch';
import {
  formatOMR,
  formatShortDate,
  generateCode,
  QUOTATION_STATUS_LABELS,
  type CustomerLedger,
  type InvoiceItem,
  type Product,
  type Quotation,
  type QuotationStatus,
} from '../types';
import { CompanyStamp } from './CompanyStamp';
import {
  MtcBrandCrest,
  QUOTATION_THEMES,
  StationeryFooterBar,
  type QuotationThemeId,
} from './DocumentStationery';
import { SearchableEntitySelect, type EntityOption } from './SearchableEntitySelect';
import { SignatureImage } from './SignatureImage';
import { SignaturePadBox, type SignaturePayload } from './SignaturePadBox';

interface QuotationsPanelProps {
  quotations: Quotation[];
  products: Product[];
  customersLedger?: CustomerLedger[];
  actorUid: string;
  actorName: string;
  approvedStaffSignature?: string;
  maxPrintCount?: number;
  canDeleteRecords?: boolean;
  onSaveQuotation: (
    payload: Omit<Quotation, 'id' | 'createdAt' | 'updatedAt'>,
    editingId?: string,
  ) => Promise<void>;
  onDeleteQuotation: (id: string) => Promise<void>;
  onRecordQuotationPrint: (quotation: Quotation) => Promise<boolean>;
  onConvertToInvoice: (quotation: Quotation) => Promise<void>;
  onSignQuotationCustomer: (quotation: Quotation, payload: SignaturePayload) => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const QuotationsPanel: React.FC<QuotationsPanelProps> = ({
  quotations,
  products,
  customersLedger = [],
  actorUid,
  actorName,
  approvedStaffSignature = '',
  maxPrintCount,
  canDeleteRecords = false,
  onSaveQuotation,
  onDeleteQuotation,
  onRecordQuotationPrint,
  onConvertToInvoice,
  onSignQuotationCustomer,
  onToast,
}) => {
  const customerOptions = useMemo<EntityOption[]>(
    () =>
      customersLedger.map((c) => ({
        id: c.id,
        label: c.name,
        sublabel: [c.phone, c.company].filter(Boolean).join(' · ') || undefined,
        searchText: `${c.phone || ''} ${c.company || ''} ${c.address || ''}`,
      })),
    [customersLedger],
  );

  const productOptions = useMemo<EntityOption[]>(
    () =>
      products.map((p) => ({
        id: p.id,
        label: p.name,
        sublabel: `${p.brand} · متوفر: ${p.stockQty}`,
        badge: formatOMR(p.price),
        searchText: `${p.brand} ${p.specs || ''}`,
      })),
    [products],
  );

  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [previewQuotationState, setPreviewQuotation] = useState<Quotation | null>(null);
  const previewQuotation = previewQuotationState
    ? quotations.find((q) => q.id === previewQuotationState.id) || previewQuotationState
    : null;

  useEffect(() => {
    if (!previewQuotation) return;
    document.body.classList.add('has-print-modal');
    return () => {
      document.body.classList.remove('has-print-modal');
    };
  }, [Boolean(previewQuotation)]);
  const [showCustSignPad, setShowCustSignPad] = useState(false);
  const [custSignerName, setCustSignerName] = useState('');
  const [savingSign, setSavingSign] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [quoteThemeId, setQuoteThemeId] = useState<QuotationThemeId>(() => {
    try {
      const saved = localStorage.getItem('mtc_quotation_theme_v1') as QuotationThemeId | null;
      if (saved && QUOTATION_THEMES.some((th) => th.id === saved)) return saved;
    } catch {
      // Ignore storage access failures
    }
    return 'emerald_gold';
  });

  const activeQuoteTheme =
    QUOTATION_THEMES.find((th) => th.id === quoteThemeId) || QUOTATION_THEMES[0];

  const handleSelectQuoteTheme = (id: QuotationThemeId) => {
    setQuoteThemeId(id);
    try {
      localStorage.setItem('mtc_quotation_theme_v1', id);
    } catch {
      // Ignore storage access failures
    }
  };

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerCompany, setCustomerCompany] = useState('');
  const [validUntil, setValidUntil] = useState(() => {
    const d = new Date(Date.now() + 7 * 86400000);
    return d.toISOString().slice(0, 10);
  });
  const [items, setItems] = useState<InvoiceItem[]>([
    { description: '', qty: 1, unitPrice: 0 },
  ]);
  const [discount, setDiscount] = useState('0');
  const [taxPercent, setTaxPercent] = useState('0');
  const [status, setStatus] = useState<QuotationStatus>('sent');
  const [notes, setNotes] = useState('الأسعار سارية لمدة 7 أيام من تاريخ إصدار عرض السعر.');
  const [saving, setSaving] = useState(false);
  const [convertingId, setConvertingId] = useState<string | null>(null);

  const subtotal = items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0), 0);
  const discNum = Math.max(0, Math.min(subtotal, Number(discount) || 0));
  const taxPct = Math.max(0, Math.min(30, Number(taxPercent) || 0));
  const taxable = Math.max(0, subtotal - discNum);
  const taxAmount = Number(((taxable * taxPct) / 100).toFixed(2));
  const totalAmount = Number((taxable + taxAmount).toFixed(2));

  const filtered = useMemo(() => {
    if (!search.trim()) return quotations;
    return quotations.filter((item) =>
      smartMatch(
        search,
        item.quotationCode,
        item.customerName,
        item.customerPhone,
        item.customerCompany,
        item.notes,
        item.totalAmount,
        item.items.map((it) => it.description).join(' '),
      ),
    );
  }, [quotations, search]);

  const resetForm = () => {
    setEditingId(null);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerCompany('');
    setItems([{ description: '', qty: 1, unitPrice: 0 }]);
    setDiscount('0');
    setTaxPercent('0');
    setStatus('sent');
    setNotes('الأسعار سارية لمدة 7 أيام من تاريخ إصدار عرض السعر.');
    setShowForm(false);
  };

  const openEdit = (q: Quotation) => {
    setEditingId(q.id);
    setCustomerName(q.customerName);
    setCustomerPhone(q.customerPhone);
    setCustomerCompany(q.customerCompany || '');
    setValidUntil(q.validUntil || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
    setItems(q.items.length > 0 ? q.items : [{ description: '', qty: 1, unitPrice: 0 }]);
    setDiscount(String(q.discount || 0));
    setTaxPercent(String(q.taxPercent || 0));
    setStatus(q.status);
    setNotes(q.notes || '');
    setShowForm(true);
  };

  const handleAddProductLine = (productId: string) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;
    setItems((prev) => {
      const cleaned = prev.filter((it) => it.description.trim() !== '' || it.unitPrice > 0);
      return [
        ...cleaned,
        {
          productId: prod.id,
          description: prod.name,
          qty: 1,
          unitPrice: prod.price,
          unitCost: prod.costPrice || 0,
        },
      ];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validItems = items.filter((it) => it.description.trim().length > 0 && it.qty > 0);
    if (!customerName.trim() || validItems.length === 0) {
      onToast('يرجى إدخال اسم العميل وإضافة صنف واحد على الأقل.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const existing = editingId ? quotations.find((q) => q.id === editingId) : undefined;
      await onSaveQuotation(
        {
          quotationCode: existing?.quotationCode || generateCode('QUO'),
          customerName: customerName.trim().slice(0, 100),
          customerPhone: customerPhone.trim().slice(0, 24) || '99000000',
          customerCompany: customerCompany.trim().slice(0, 120),
          validUntil,
          items: validItems,
          subtotal,
          discount: discNum,
          taxPercent: taxPct,
          taxAmount,
          totalAmount,
          status,
          notes: notes.trim().slice(0, 500),
          staffSignature: existing?.staffSignature || approvedStaffSignature || '',
          staffSignedName: existing?.staffSignedName || actorName,
          customerSignature: existing?.customerSignature || '',
          customerSignedName: existing?.customerSignedName || '',
          printCount: existing?.printCount || 0,
          lastPrintedBy: existing?.lastPrintedBy || '',
          createdBy: existing?.createdBy || actorUid,
          createdByName: existing?.createdByName || actorName,
        },
        editingId || undefined,
      );
      resetForm();
    } finally {
      setSaving(false);
    }
  };

  const handlePrintPreview = async (q: Quotation) => {
    const prints = q.printCount || 0;
    if (typeof maxPrintCount === 'number' && maxPrintCount > 0 && prints >= maxPrintCount) {
      onToast(`تجاوزت الحد المسموح للطباعة (${maxPrintCount} مرات) لهذا العرض.`, 'error');
      return;
    }
    const ok = await onRecordQuotationPrint(q);
    if (!ok) return;
    window.print();
  };

  const handleSharePdf = async (q: Quotation) => {
    setSharingPdf(true);
    try {
      await sharePdfToWhatsApp({
        elementId: 'printable-quotation',
        fileName: `${q.quotationCode}.pdf`,
        phone: q.customerPhone,
        caption: `عرض سعر رقم ${q.quotationCode} من ${SHOP_INFO.fullTitle} بقيمة ${formatOMR(q.totalAmount)}`,
        onStatus: (msg) => onToast(msg, 'info'),
      });
    } finally {
      setSharingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
            إدارة عروض الأسعار (Quotations)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            إصدار، تعديل، توقيع إلكتروني، تتبّع عدد مرات الطباعة، وتحويل مباشر إلى فاتورة بضغطة واحدة.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            resetForm();
            setShowForm(true);
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 min-h-[44px] shadow-xs"
        >
          <Plus className="h-4 w-4" />
          إنشاء عرض سعر جديد
        </button>
      </div>

      {/* Create / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/30 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-emerald-950">
              {editingId ? 'تعديل عرض السعر' : 'عرض سعر جديد بتصميم رسمي مستقل'}
            </h4>
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <SearchableEntitySelect
              required
              maxLength={100}
              placeholder="اختر اسم العميل من القائمة *"
              emptyLabel="لا يوجد عملاء مسجّلون بعد"
              value={customerName}
              onChange={setCustomerName}
              inputClassName="py-2.5 min-h-[44px]"
              options={customerOptions}
              onSelectOption={(opt) => {
                const found = customersLedger.find((c) => c.id === opt.id);
                if (found) {
                  if (found.phone) setCustomerPhone(found.phone);
                  if (found.company) setCustomerCompany(found.company);
                }
              }}
            />
            <input
              type="tel"
              placeholder="رقم الهاتف (واتساب)"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
            />
            <input
              type="text"
              placeholder="الشركة / الجهة (اختياري)"
              value={customerCompany}
              onChange={(e) => setCustomerCompany(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
            />
            <input
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm min-h-[44px]"
            />
          </div>

          {/* Quick Add from Catalog */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) {
                  handleAddProductLine(e.target.value);
                  e.target.value = '';
                }
              }}
              className="rounded-xl border border-emerald-300 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-900 min-h-[40px]"
            >
              <option value="">+ إضافة صنف من المتجر مباشرة...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatOMR(p.price)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setItems((prev) => [...prev, { description: '', qty: 1, unitPrice: 0 }])}
              className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px]"
            >
              + بند مخصص
            </button>
          </div>

          <div className="space-y-2">
            {items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <SearchableEntitySelect
                  placeholder="اختر الصنف من القائمة أو اكتب خدمة..."
                  emptyLabel="لا توجد أصناف مسجّلة بعد"
                  value={it.description}
                  onChange={(val) =>
                    setItems((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, description: val } : row)),
                    )
                  }
                  options={productOptions}
                  className="col-span-12 sm:col-span-6"
                  onSelectOption={(opt) => {
                    const prod = products.find((p) => p.id === opt.id);
                    if (prod) {
                      setItems((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                description: prod.name,
                                productId: prod.id,
                                unitPrice: prod.price,
                                unitCost: Number(prod.costPrice) || 0,
                              }
                            : row,
                        ),
                      );
                    }
                  }}
                />
                <input
                  type="number"
                  min={1}
                  placeholder="الكمية"
                  value={it.qty}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, qty: Math.max(1, Number(e.target.value) || 1) } : row,
                      ),
                    )
                  }
                  className="col-span-4 sm:col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  placeholder="السعر ر.ع."
                  value={it.unitPrice}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, unitPrice: Math.max(0, Number(e.target.value) || 0) } : row,
                      ),
                    )
                  }
                  className="col-span-6 sm:col-span-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-2 sm:col-span-1 flex h-10 items-center justify-center rounded-xl border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">الخصم (ر.ع.)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">الضريبة (%)</label>
              <input
                type="number"
                step="0.5"
                min={0}
                max={30}
                value={taxPercent}
                onChange={(e) => setTaxPercent(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">الحالة</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as QuotationStatus)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              >
                {Object.entries(QUOTATION_STATUS_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div className="rounded-xl bg-emerald-900 text-white p-3 flex flex-col justify-center">
              <span className="text-[11px] text-emerald-200">إجمالي عرض السعر</span>
              <span className="text-lg font-extrabold tabular-nums">{formatOMR(totalAmount)}</span>
            </div>
          </div>

          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="شروط وملاحظات عرض السعر..."
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={resetForm}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving ? 'جارٍ الحفظ...' : editingId ? 'حفظ التعديلات' : 'حفظ وإصدار عرض السعر'}
            </button>
          </div>
        </form>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="ابحث برقم العرض أو اسم العميل أو الشركة..."
          className="w-full rounded-xl border border-slate-200 bg-white pr-10 pl-4 py-2.5 text-sm"
        />
      </div>

      {/* Quotations List (Compact Single-Row Strips) */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
          لا توجد عروض أسعار مسجّلة حتى الآن. اضغط «إنشاء عرض سعر جديد» للبدء.
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden shadow-2xs">
          {filtered.map((q) => (
            <div
              key={q.id}
              className="px-3 py-2 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 hover:bg-slate-50/70 transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                <span className="font-mono text-xs font-extrabold text-emerald-800 shrink-0">
                  {q.quotationCode}
                </span>
                <span className="rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 shrink-0">
                  {QUOTATION_STATUS_LABELS[q.status]}
                </span>
                {q.convertedInvoiceCode && (
                  <span className="rounded-md bg-sky-50 border border-sky-200 px-1.5 py-0.5 text-[10px] font-mono font-bold text-sky-800 shrink-0">
                    {q.convertedInvoiceCode}
                  </span>
                )}
                <span className="text-xs font-bold text-slate-900 truncate">
                  {q.customerName}
                  {q.customerCompany ? ` — ${q.customerCompany}` : ''}
                </span>
                <span className="hidden md:inline text-[11px] text-slate-500 truncate">
                  · <span dir="ltr">{q.customerPhone}</span> · {q.items.length} أصناف ·{' '}
                  {formatShortDate(q.createdAt)} · طباعة: {q.printCount || 0}
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-xs sm:text-sm font-extrabold text-emerald-700 tabular-nums ml-1.5 whitespace-nowrap">
                  {formatOMR(q.totalAmount)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewQuotation(q);
                    setShowCustSignPad(false);
                    setCustSignerName(q.customerSignedName || q.customerName);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
                >
                  <Printer className="h-3.5 w-3.5" />
                  معاينة / PDF
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(q)}
                  title="تعديل"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  تعديل
                </button>
                <button
                  type="button"
                  disabled={convertingId === q.id || q.status === 'converted'}
                  onClick={async () => {
                    setConvertingId(q.id);
                    try {
                      await onConvertToInvoice(q);
                    } finally {
                      setConvertingId(null);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-700 disabled:opacity-50 whitespace-nowrap"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  {q.status === 'converted' ? 'محوّل' : 'لفاتورة'}
                </button>
                {canDeleteRecords && (
                  confirmDeleteId === q.id ? (
                    <span className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onDeleteQuotation(q.id);
                        }}
                        className="rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-rose-700 whitespace-nowrap"
                      >
                        تأكيد الحذف
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-[11px] text-slate-600 hover:bg-slate-50"
                      >
                        إلغاء
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      title="حذف عرض السعر"
                      onClick={() => setConfirmDeleteId(q.id)}
                      className="inline-flex items-center rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Distinct Executive Commercial Proposal Print / PDF / Sign Preview Modal */}
      {previewQuotation &&
        createPortal(
          <div
            className="print-modal-backdrop fixed inset-0 z-50 flex items-start justify-center bg-slate-900/65 backdrop-blur-xs p-2 sm:p-5 overflow-y-auto"
            onClick={() => setPreviewQuotation(null)}
          >
          <div
            className="print-modal-card w-full max-w-[228mm] rounded-2xl bg-white shadow-2xl overflow-hidden my-2 sm:my-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Preview Toolbar + 4 Executive Proposal Designs Selector */}
            <div className="no-print border-b border-slate-200 bg-slate-50 px-4 sm:px-6 py-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                    <span>معاينة عرض السعر الاحترافي — {previewQuotation.quotationCode}</span>
                    <span className="text-xs font-mono font-bold text-emerald-700">· A4</span>
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    عدد مرات الطباعة: <strong className="text-slate-900">{previewQuotation.printCount || 0}</strong>
                    {previewQuotation.lastPrintedBy
                      ? ` · آخر طباعة بواسطة: ${previewQuotation.lastPrintedBy}`
                      : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!custSignerName.trim()) {
                        setCustSignerName(
                          previewQuotation.customerSignedName || previewQuotation.customerName || '',
                        );
                      }
                      setShowCustSignPad((p) => !p);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 min-h-[38px] whitespace-nowrap"
                  >
                    <PenLine className="h-3.5 w-3.5" />
                    {previewQuotation.customerSignature ? 'تحديث توقيع العميل' : 'توقيع العميل بالموافقة'}
                  </button>
                  <button
                    type="button"
                    disabled={sharingPdf}
                    onClick={() => handleSharePdf(previewQuotation)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 min-h-[38px] whitespace-nowrap"
                  >
                    {sharingPdf ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <MessageCircle className="h-4 w-4" />
                    )}
                    إرسال PDF واتساب
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrintPreview(previewQuotation)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 min-h-[38px] whitespace-nowrap"
                  >
                    <Printer className="h-4 w-4" />
                    طباعة / PDF
                  </button>
                  <button
                    type="button"
                    aria-label="إغلاق المعاينة"
                    onClick={() => setPreviewQuotation(null)}
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-200"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* 4 Distinct Executive Quotation Designs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 shrink-0 pl-1">
                  <Palette className="h-3.5 w-3.5 text-emerald-700" />
                  تصميم العرض:
                </span>
                {QUOTATION_THEMES.map((th) => (
                  <button
                    key={th.id}
                    type="button"
                    onClick={() => handleSelectQuoteTheme(th.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-colors shrink-0 border whitespace-nowrap ${
                      quoteThemeId === th.id
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                    }`}
                  >
                    <span className={`h-2.5 w-2.5 rounded-full ring-1 ring-black/15 ${th.swatch}`} />
                    {th.nameAr}
                  </button>
                ))}
              </div>
            </div>

            {/* Interactive Customer Approval Signature Drawer (Immediately Visible Under Toolbar) */}
            {showCustSignPad && (
              <div className="no-print border-b border-emerald-200 bg-emerald-50/60 px-4 sm:px-6 py-4">
                <SignaturePadBox
                  title="التوقيع الإلكتروني للعميل بالموافقة على عرض السعر"
                  nameLabel="اسم العميل / المفوّض"
                  namePlaceholder="اكتب الاسم الكامل"
                  signerName={custSignerName}
                  onSignerNameChange={setCustSignerName}
                  submitLabel="اعتماد توقيع العميل بالموافقة"
                  saving={savingSign}
                  accent="sky"
                  onCancel={() => setShowCustSignPad(false)}
                  onSave={async (payload) => {
                    setSavingSign(true);
                    try {
                      await onSignQuotationCustomer(previewQuotation, payload);
                      setPreviewQuotation((prev) =>
                        prev
                          ? {
                              ...prev,
                              customerSignature: payload.signatureDataUrl,
                              customerSignedName: payload.signedName,
                              status: 'approved',
                            }
                          : null,
                      );
                      setShowCustSignPad(false);
                    } finally {
                      setSavingSign(false);
                    }
                  }}
                />
              </div>
            )}

            {/* Executive Commercial Proposal A4 Layout (210mm × 297mm) */}
            <div className="print-paper-tray bg-slate-200/80 p-2 sm:p-5 overflow-x-auto">
              <div
                id="printable-quotation"
                className="a4-sheet rounded-sm border border-slate-300 shadow-lg p-6 sm:p-[11mm] bg-white text-slate-900"
              >
                <div className="space-y-5">
                  {/* Proposal Executive Header Banner (Distinct Proposal Architecture) */}
                  <div
                    className={`overflow-hidden rounded-xl ${activeQuoteTheme.bannerBg} ${
                      activeQuoteTheme.isLightBanner ? 'border-2 border-neutral-900' : ''
                    }`}
                  >
                    <div className={`h-1.5 w-full ${activeQuoteTheme.bannerAccentBar}`} />
                    <div className="px-6 py-5 space-y-4">
                      {/* Top Row: Brand Identity + Proposal Label */}
                      <div className="flex items-start justify-between gap-5">
                        <div className="flex items-start gap-3.5">
                          <MtcBrandCrest
                            bg={activeQuoteTheme.crestBg}
                            stroke={activeQuoteTheme.crestStroke}
                            text={activeQuoteTheme.crestText}
                            size={56}
                          />
                          <div className="space-y-0.5">
                            <h1 className={`text-[21px] font-black leading-tight ${activeQuoteTheme.bannerTitle}`}>
                              {SHOP_INFO.name}
                            </h1>
                            <p
                              dir="ltr"
                              className={`text-xs font-extrabold uppercase tracking-wider text-right ${activeQuoteTheme.bannerGoldText}`}
                            >
                              {SHOP_INFO.nameEn}
                            </p>
                            <p className={`text-[10.5px] pt-0.5 ${activeQuoteTheme.bannerSub}`}>
                              {SHOP_INFO.crLabelAr} · <span dir="ltr" className="font-mono">{SHOP_INFO.crLabelEn}</span>
                            </p>
                          </div>
                        </div>

                        <div dir="ltr" className="text-left shrink-0">
                          <p className={`text-[10px] font-extrabold tracking-[0.22em] uppercase ${activeQuoteTheme.bannerGoldText}`}>
                            COMMERCIAL PROPOSAL
                          </p>
                          <p className={`text-[22px] font-black tracking-tight leading-tight mt-0.5 ${activeQuoteTheme.bannerTitle}`}>
                            QUOTATION
                          </p>
                          <p dir="rtl" className={`text-xs font-bold mt-0.5 text-left ${activeQuoteTheme.bannerSub}`}>
                            عرض سعر فني ومالي معتمد
                          </p>
                        </div>
                      </div>

                      {/* Bottom Contact Strip inside Proposal Header */}
                      <div
                        className={`pt-3 border-t ${
                          activeQuoteTheme.isLightBanner ? 'border-neutral-200' : 'border-white/15'
                        } flex flex-wrap items-center justify-between gap-3 text-[10.5px] ${activeQuoteTheme.bannerSub}`}
                      >
                        <span>{SHOP_INFO.addressAr}</span>
                        <span dir="ltr" className="font-mono tabular-nums font-semibold">
                          Tel: {SHOP_INFO.phonesLine} · {SHOP_INFO.email}
                        </span>
                      </div>
                    </div>
                    <div className={`h-1 w-full ${activeQuoteTheme.bannerAccentBar}`} />
                  </div>

                  {/* 4-Column Proposal KPI Strip (Quotation-Exclusive Signature Element) */}
                  <div
                    className={`grid grid-cols-4 divide-x divide-x-reverse rounded-xl border ${activeQuoteTheme.kpiStripBorder} ${activeQuoteTheme.kpiStripBg} overflow-hidden text-xs`}
                  >
                    <div className="px-3.5 py-2.5">
                      <p className="text-[10px] font-bold text-slate-500">رقم العرض / Quote No</p>
                      <p dir="ltr" className={`mt-0.5 font-mono text-sm font-black text-right ${activeQuoteTheme.kpiAccent}`}>
                        {previewQuotation.quotationCode}
                      </p>
                    </div>
                    <div className="px-3.5 py-2.5">
                      <p className="text-[10px] font-bold text-slate-500">تاريخ الإصدار / Issued</p>
                      <p className="mt-0.5 text-xs font-bold text-slate-900 tabular-nums">
                        {formatShortDate(previewQuotation.createdAt)}
                      </p>
                    </div>
                    <div className="px-3.5 py-2.5">
                      <p className="text-[10px] font-bold text-slate-500">صالح حتى / Valid Until</p>
                      <p className={`mt-0.5 text-xs font-extrabold tabular-nums ${activeQuoteTheme.kpiAccent}`}>
                        {previewQuotation.validUntil || '7 أيام من الإصدار'}
                      </p>
                    </div>
                    <div className="px-3.5 py-2.5">
                      <p className="text-[10px] font-bold text-slate-500">إجمالي العرض / Total</p>
                      <p className={`mt-0.5 font-mono text-sm font-black tabular-nums ${activeQuoteTheme.kpiAccent}`}>
                        {formatOMR(previewQuotation.totalAmount)}
                      </p>
                    </div>
                  </div>

                  {/* Client & Proposal Preparation Grid */}
                  <div className="grid grid-cols-12 gap-4 text-xs">
                    <div
                      className={`col-span-7 rounded-xl border ${activeQuoteTheme.clientCardBorder} ${activeQuoteTheme.clientCardBg} p-4 space-y-1`}
                    >
                      <p className={`text-[10.5px] font-extrabold tracking-wide uppercase ${activeQuoteTheme.kpiAccent}`}>
                        مقدّم إلى السادة / PREPARED FOR
                      </p>
                      <p className="text-[15px] font-black text-slate-950 leading-snug pt-0.5">
                        {previewQuotation.customerName}
                      </p>
                      {previewQuotation.customerCompany && (
                        <p className="text-xs font-semibold text-slate-700">
                          {previewQuotation.customerCompany}
                        </p>
                      )}
                      <p dir="ltr" className="font-mono text-xs font-semibold text-slate-600 text-right tabular-nums">
                        {previewQuotation.customerPhone}
                      </p>
                    </div>

                    <div
                      className={`col-span-5 rounded-xl border ${activeQuoteTheme.clientCardBorder} ${activeQuoteTheme.kpiStripBg} p-4 space-y-1.5`}
                    >
                      <p className={`text-[10.5px] font-extrabold tracking-wide uppercase ${activeQuoteTheme.kpiAccent}`}>
                        تفاصيل الإعداد / PROPOSAL INFO
                      </p>
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-slate-500">حالة العرض:</span>
                        <span className="font-bold text-slate-900">
                          {QUOTATION_STATUS_LABELS[previewQuotation.status]}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500">معدّ العرض:</span>
                        <span className="font-bold text-slate-900 truncate">
                          {previewQuotation.createdByName}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-slate-500 pt-1 leading-snug">
                        عرض سعر رسمي قابل للتحويل الفوري إلى فاتورة ضريبية / مبيعات عند الاعتماد.
                      </p>
                    </div>
                  </div>

                  {/* Technical & Financial Line Items Table */}
                  <div className="overflow-hidden rounded-lg border border-slate-200">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr
                          className={`${activeQuoteTheme.tableHeadBg} ${activeQuoteTheme.tableHeadText} border-b-2 ${activeQuoteTheme.tableHeadBorder}`}
                        >
                          <th className="py-3 px-3 text-center w-10 font-bold">#</th>
                          <th className="py-3 px-3 text-start font-bold">
                            البند والمواصفات الفنية / Scope &amp; Specifications
                          </th>
                          <th className="py-3 px-3 text-center w-20 font-bold">الكمية / Qty</th>
                          <th className="py-3 px-3 text-end w-28 font-bold">سعر الوحدة / Unit</th>
                          <th className="py-3 px-3 text-end w-32 font-bold">الإجمالي / Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {previewQuotation.items.map((it, idx) => (
                          <tr
                            key={idx}
                            className={idx % 2 === 1 ? activeQuoteTheme.tableStripeBg : 'bg-white'}
                          >
                            <td className="py-3 px-3 text-center font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                              {String(idx + 1).padStart(2, '0')}
                            </td>
                            <td className="py-3 px-3 font-semibold text-slate-900 leading-relaxed">
                              {it.description}
                            </td>
                            <td className="py-3 px-3 text-center font-mono font-semibold text-slate-800 tabular-nums">
                              {it.qty}
                            </td>
                            <td className="py-3 px-3 text-end font-mono text-slate-700 tabular-nums whitespace-nowrap">
                              {formatOMR(it.unitPrice)}
                            </td>
                            <td className="py-3 px-3 text-end font-mono font-bold text-slate-950 tabular-nums whitespace-nowrap">
                              {formatOMR(it.qty * it.unitPrice)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Terms & Financial Summary */}
                  <div className="grid grid-cols-12 gap-5 items-start pt-1">
                    <div
                      className={`col-span-7 rounded-xl border ${activeQuoteTheme.termsBorder} ${activeQuoteTheme.termsBg} p-4 text-xs space-y-2`}
                    >
                      <p className={`text-[11px] font-extrabold ${activeQuoteTheme.termsTitle}`}>
                        الشروط التجارية وملاحظات العرض / Commercial Terms &amp; Validity
                      </p>
                      <p className="text-[11px] text-slate-700 leading-relaxed">
                        {previewQuotation.notes ||
                          'الأسعار سارية خلال فترة صلاحية العرض المحددة أعلاه وتشمل التجهيز والفحص الفني في المركز.'}
                      </p>
                      <p className="text-[10.5px] text-slate-500 pt-1 border-t border-slate-200/80">
                        هذا المستند عرض سعر رسمي وليس فاتورة نهائية؛ يتم إصدار الفاتورة الرسمية فور موافقة وتوقيع العميل.
                      </p>
                    </div>

                    <div
                      className={`col-span-5 overflow-hidden rounded-xl border ${activeQuoteTheme.totalCardBorder} ${activeQuoteTheme.totalCardBg}`}
                    >
                      <div className="p-3.5 space-y-2 text-xs">
                        <div className="flex items-center justify-between text-slate-600">
                          <span>المجموع الفرعي / Subtotal</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatOMR(previewQuotation.subtotal)}
                          </span>
                        </div>
                        {previewQuotation.discount > 0 && (
                          <div className="flex items-center justify-between text-rose-700">
                            <span>الخصم الخاص / Discount</span>
                            <span className="font-mono font-semibold tabular-nums">
                              -{formatOMR(previewQuotation.discount)}
                            </span>
                          </div>
                        )}
                        {previewQuotation.taxAmount > 0 && (
                          <div className="flex items-center justify-between text-slate-600">
                            <span>الضريبة / VAT ({previewQuotation.taxPercent}%)</span>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">
                              {formatOMR(previewQuotation.taxAmount)}
                            </span>
                          </div>
                        )}
                      </div>
                      <div
                        className={`px-4 py-3 flex items-center justify-between ${activeQuoteTheme.grandBarBg}`}
                      >
                        <div>
                          <p className={`text-[11px] font-bold ${activeQuoteTheme.grandBarText}`}>
                            إجمالي عرض السعر
                          </p>
                          <p className={`text-[9.5px] uppercase tracking-wider opacity-80 ${activeQuoteTheme.grandBarText}`}>
                            QUOTATION TOTAL (OMR)
                          </p>
                        </div>
                        <span className={`font-mono text-lg font-black tabular-nums ${activeQuoteTheme.grandAmountText}`}>
                          {formatOMR(previewQuotation.totalAmount)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* A4 Bottom Footer: Formal Client Acceptance + Technician Signature & Official Circular Stamp */}
                <div className="print-avoid-break mt-6 pt-4 border-t border-slate-200">
                  <div className="grid grid-cols-2 gap-6 items-end text-xs">
                    <div className="space-y-1.5">
                      <p className="font-bold text-slate-800">
                        توقيع العميل بالموافقة / Client Acceptance
                      </p>
                      <p className="text-[10px] text-slate-500">
                        أوافق على الأسعار والمواصفات المذكورة أعلاه وأفوّض المركز بالتنفيذ.
                      </p>
                      {previewQuotation.customerSignature ? (
                        <div className="space-y-1">
                          <div className="min-h-[68px] border-b border-slate-400 flex items-end max-w-[230px]">
                            <SignatureImage
                              src={previewQuotation.customerSignature}
                              alt="توقيع العميل"
                              className="h-16 w-auto object-contain"
                            />
                          </div>
                          <p className="text-[11px] font-bold text-slate-900">
                            {previewQuotation.customerSignedName || previewQuotation.customerName}
                          </p>
                        </div>
                      ) : (
                        <div className="pt-11">
                          <div className="w-52 border-b border-slate-400" />
                          <p className="mt-1 text-[10px] text-slate-400">
                            الاسم والتوقيع والختم / Authorized Signature
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="flex items-end justify-end gap-4">
                      <CompanyStamp size="md" />
                      <div className="text-end space-y-1.5 min-w-[160px]">
                        <p className="font-bold text-slate-800">
                          توقيع الفني / الموظف المعتمد
                        </p>
                        {previewQuotation.staffSignature || approvedStaffSignature ? (
                          <div className="space-y-1">
                            <div className="min-h-[68px] border-b border-slate-400 flex items-end justify-end">
                              <SignatureImage
                                src={previewQuotation.staffSignature || approvedStaffSignature}
                                alt="توقيع المركز"
                                className="h-16 w-auto object-contain"
                              />
                            </div>
                            <p className="text-[11px] font-bold text-slate-900">
                              {previewQuotation.staffSignedName || previewQuotation.createdByName}
                            </p>
                          </div>
                        ) : (
                          <div className="pt-12">
                            <div className="mr-auto w-44 border-b border-slate-400" />
                            <p className="mt-1 text-[10px] text-slate-400">
                              {previewQuotation.createdByName}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <StationeryFooterBar />
                </div>
              </div>
            </div>
          </div>
        </div>,
          document.body,
        )}
    </div>
  );
};
