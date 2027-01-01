import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  FileDown,
  FileSpreadsheet,
  GripVertical,
  Loader2,
  MessageCircle,
  Move,
  Palette,
  Pencil,
  PenLine,
  Printer,
  RotateCcw,
  X,
} from 'lucide-react';
import { SHOP_INFO } from '../data/catalog';
import { exportSalesInvoiceToExcel } from '../lib/invoiceExcelExport';
import { sharePdfToWhatsApp } from '../lib/pdfShare';
import { printDocumentReliably } from '../lib/printDocument';
import {
  formatOMR,
  formatShortDate,
  INVOICE_STATUS_LABELS,
  INVOICE_TEMPLATES,
  PAYMENT_METHOD_LABELS,
  TREASURY_ACCOUNT_LABELS,
  type Invoice,
  type InvoiceTemplateId,
  type MaintenanceTicket,
} from '../types';
import { A4PreviewViewport } from './A4PreviewViewport';
import { CompanyStamp } from './CompanyStamp';
import {
  amountToEnglishOMR,
  INVOICE_DESIGN_SPECS,
  MtcBrandCrest,
  MtcCircuitLogo,
  StationeryFooterBar,
} from './DocumentStationery';
import { ElectronicSignatureGraphic, SignatureImage } from './SignatureImage';
import { SignaturePadBox, type SignaturePayload } from './SignaturePadBox';

export const INVOICE_WARRANTY_CLAUSE =
  'الضمان ضد عيوب الصناعة فقط ولا يشمل سوء الاستخدام أو الكسر أو السوائل.';

export const INVOICE_WARRANTY_CLAUSE_EN =
  'Warranty covers manufacturing defects only and excludes misuse, breakage, or liquid damage.';

type InvoiceSectionKey = 'header' | 'meta' | 'items' | 'totals' | 'signatures';
const DEFAULT_INVOICE_SECTION_ORDER: InvoiceSectionKey[] = [
  'header',
  'meta',
  'items',
  'totals',
  'signatures',
];
const INVOICE_SECTION_LABELS: Record<InvoiceSectionKey, string> = {
  header: 'الترويسة والعنوان',
  meta: 'بيانات العميل والفاتورة',
  items: 'جدول الأصناف',
  totals: 'الإجماليات والضمان',
  signatures: 'التوقيعات والختم',
};
const INVOICE_LAYOUT_STORAGE_KEY = 'mtc_invoice_layout_order_v1';

function loadSavedInvoiceOrder(): InvoiceSectionKey[] {
  try {
    const raw = localStorage.getItem(INVOICE_LAYOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_INVOICE_SECTION_ORDER;
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.length === DEFAULT_INVOICE_SECTION_ORDER.length &&
      DEFAULT_INVOICE_SECTION_ORDER.every((k) => parsed.includes(k))
    ) {
      return parsed as InvoiceSectionKey[];
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_INVOICE_SECTION_ORDER;
}

export function buildInvoiceFromTicket(
  ticket: MaintenanceTicket,
  existingInvoice?: Invoice | null,
  fallbackStaffName = 'إدارة المركز',
  fallbackStaffSignature = '',
): Invoice {
  if (existingInvoice) return existingInvoice;
  const partsItems =
    ticket.partsUsed && ticket.partsUsed.length > 0
      ? ticket.partsUsed.map((p) => ({
          productId: p.productId,
          description: `قطعة غيار: ${p.name}`,
          qty: p.qty,
          unitPrice: p.unitPrice,
          unitCost: p.unitCost,
        }))
      : [];
  const partsTotal = partsItems.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const amount = Math.max(0, Number(ticket.quoteAmount) || 0);
  const serviceFee = Math.max(0, amount - partsTotal);

  const items =
    partsItems.length > 0
      ? [
          ...(serviceFee > 0
            ? [
                {
                  description: `أجور صيانة وفحص: ${ticket.deviceType} ${ticket.deviceBrand}${
                    ticket.quoteNote ? ` — ${ticket.quoteNote}` : ''
                  }`.slice(0, 160),
                  qty: 1,
                  unitPrice: serviceFee,
                },
              ]
            : []),
          ...partsItems,
        ]
      : [
          {
            description: `صيانة ${ticket.deviceType} ${ticket.deviceBrand}${
              ticket.quoteNote ? ` — ${ticket.quoteNote}` : ''
            }`.slice(0, 160),
            qty: 1,
            unitPrice: amount,
          },
        ];

  const finalTotal = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
  const shortSuffix = ticket.ticketCode.replace(/^MTC-?/i, '') || ticket.id.slice(0, 6);
  return {
    id: `ticket-inv-${ticket.id}`,
    invoiceCode: `INV-${shortSuffix}`,
    linkedType: 'maintenance',
    linkedId: ticket.id,
    linkedCode: ticket.ticketCode,
    customerName: ticket.customerName,
    customerPhone: ticket.customerPhone,
    items,
    subtotal: finalTotal,
    discount: 0,
    taxPercent: 0,
    taxAmount: 0,
    totalAmount: finalTotal,
    paymentMethod: 'cash',
    paymentAccount: 'cash',
    templateId: 'classic_blue',
    status: ticket.status === 'delivered' ? 'paid' : 'issued',
    warrantyPeriod: '3 أشهر',
    notes:
      ticket.quoteNote ||
      'الجهاز جاهز للتسليم بعد الفحص والاختبار لدى مركز التقنية الحديثة - صلالة.',
    staffSignature: ticket.staffSignature || fallbackStaffSignature || undefined,
    staffSignedName: ticket.staffSignedName || ticket.assignedTechName || fallbackStaffName,
    staffSignedAt: ticket.staffSignedAt,
    customerSignature: ticket.customerSignature,
    customerSignedName: ticket.customerSignedName,
    createdBy: ticket.ownerId,
    createdByName: ticket.assignedTechName || fallbackStaffName,
    createdAt: ticket.updatedAt || ticket.createdAt,
    updatedAt: ticket.updatedAt || ticket.createdAt,
  };
}

interface InvoicePreviewModalProps {
  invoice: Invoice | null;
  documentKind?: 'sales' | 'purchase';
  paidAmountOverride?: number;
  linkedTicket?: MaintenanceTicket;
  viewerRole?: 'admin' | 'customer';
  actorName?: string;
  approvedStaffSignature?: string;
  technicianNames?: string[];
  canEditInvoices?: boolean;
  maxPrintCount?: number;
  onStaffSign?: (invoice: Invoice, payload: SignaturePayload) => Promise<void>;
  onCustomerSign?: (invoice: Invoice, payload: SignaturePayload) => Promise<void>;
  onRecordPrint?: (invoice: Invoice) => Promise<boolean>;
  onChangeTemplate?: (invoice: Invoice, templateId: InvoiceTemplateId) => Promise<void>;
  onOpenEdit?: (invoice: Invoice) => void;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
  onClose: () => void;
}

export const InvoicePreviewModal: React.FC<InvoicePreviewModalProps> = ({
  invoice,
  documentKind = 'sales',
  paidAmountOverride,
  linkedTicket,
  viewerRole = 'admin',
  actorName = 'إدارة المركز',
  approvedStaffSignature = '',
  technicianNames = [],
  canEditInvoices = false,
  maxPrintCount,
  onStaffSign,
  onCustomerSign,
  onRecordPrint,
  onChangeTemplate,
  onOpenEdit,
  onToast,
  onClose,
}) => {
  const isPurchaseDoc = documentKind === 'purchase';
  const [showSignPad, setShowSignPad] = useState(false);
  const [signerName, setSignerName] = useState('');
  const [savingSign, setSavingSign] = useState(false);
  const [showCustomerSignPad, setShowCustomerSignPad] = useState(false);
  const [customerSignerName, setCustomerSignerName] = useState('');
  const [savingCustomerSign, setSavingCustomerSign] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [printingDoc, setPrintingDoc] = useState(false);
  const [templateId, setTemplateId] = useState<InvoiceTemplateId>('classic_blue');
  const [showStamp, setShowStamp] = useState(true);
  const [showElectronicSignature, setShowElectronicSignature] = useState(true);
  const [customerVatOverride, setCustomerVatOverride] = useState('');
  const [previewVatEnabled, setPreviewVatEnabled] = useState(false);
  const [previewVatPercent, setPreviewVatPercent] = useState(5);
  const [sectionOrder, setSectionOrder] = useState<InvoiceSectionKey[]>(() => loadSavedInvoiceOrder());
  const [reorderMode, setReorderMode] = useState(false);
  const [draggedSection, setDraggedSection] = useState<InvoiceSectionKey | null>(null);
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);
  const [localStaffSig, setLocalStaffSig] = useState<{
    signatureDataUrl: string;
    signedName: string;
  } | null>(null);
  const [localCustomerSig, setLocalCustomerSig] = useState<{
    signatureDataUrl: string;
    signedName: string;
  } | null>(null);

  useEffect(() => {
    if (!invoice) return;
    setShowSignPad(false);
    setShowCustomerSignPad(false);
    setLocalStaffSig(null);
    setLocalCustomerSig(null);
    setTemplateId(invoice.templateId || 'classic_blue');
    setCustomerVatOverride(invoice.customerTaxNumber || '');
    const initialTaxRate = Math.max(0, Number(invoice.taxPercent) || 0);
    const hasInitialVat = initialTaxRate > 0 || (Number(invoice.taxAmount) || 0) > 0;
    setPreviewVatEnabled(hasInitialVat);
    setPreviewVatPercent(initialTaxRate > 0 ? initialTaxRate : 5);
    setSignerName(
      invoice.staffSignedName ||
        linkedTicket?.assignedTechName ||
        actorName ||
        'إدارة المركز',
    );
    setCustomerSignerName(
      invoice.customerSignedName || linkedTicket?.customerSignedName || invoice.customerName || '',
    );
  }, [invoice?.id, invoice?.customerTaxNumber, invoice?.taxPercent, invoice?.taxAmount, linkedTicket?.assignedTechName, actorName]);

  useEffect(() => {
    if (!invoice) return;
    document.body.classList.add('has-print-modal');
    return () => {
      document.body.classList.remove('has-print-modal');
    };
  }, [Boolean(invoice)]);

  if (!invoice) return null;

  const spec = INVOICE_DESIGN_SPECS[templateId] || INVOICE_DESIGN_SPECS.classic_blue;

  const effectiveStaffSignature =
    localStaffSig?.signatureDataUrl ||
    invoice.staffSignature ||
    linkedTicket?.staffSignature ||
    approvedStaffSignature ||
    '';
  const effectiveStaffSignedName =
    localStaffSig?.signedName ||
    invoice.staffSignedName ||
    linkedTicket?.staffSignedName ||
    linkedTicket?.assignedTechName ||
    invoice.createdByName ||
    actorName;
  const effectiveStaffSignedAt = invoice.staffSignedAt || linkedTicket?.staffSignedAt;

  const effectiveCustomerSignature =
    localCustomerSig?.signatureDataUrl ||
    invoice.customerSignature ||
    linkedTicket?.customerSignature ||
    '';
  const effectiveCustomerSignedName =
    localCustomerSig?.signedName ||
    invoice.customerSignedName ||
    linkedTicket?.customerSignedName ||
    invoice.customerName;

  const referenceLabel = isPurchaseDoc
    ? 'مشتريات مخزنية / Purchase'
    : invoice.linkedCode
      ? `${
          invoice.linkedType === 'maintenance'
            ? 'تذكرة صيانة'
            : invoice.linkedType === 'quotation'
              ? 'عرض سعر'
              : 'طلب شراء'
        } · ${invoice.linkedCode}`
      : invoice.quotationCode
        ? `عرض سعر · ${invoice.quotationCode}`
        : 'بيع مباشر / Direct Sale';

  const accountLabel = invoice.paymentAccount
    ? TREASURY_ACCOUNT_LABELS[invoice.paymentAccount]?.ar
    : undefined;

  const updateSectionOrder = (next: InvoiceSectionKey[]) => {
    setSectionOrder(next);
    try {
      localStorage.setItem(INVOICE_LAYOUT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const moveSectionBy = (key: InvoiceSectionKey, delta: -1 | 1) => {
    const idx = sectionOrder.indexOf(key);
    if (idx < 0) return;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= sectionOrder.length) return;
    const next = [...sectionOrder];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    updateSectionOrder(next);
  };

  const reorderSectionTo = (fromKey: InvoiceSectionKey, toKey: InvoiceSectionKey) => {
    if (fromKey === toKey) return;
    const fromIdx = sectionOrder.indexOf(fromKey);
    const toIdx = sectionOrder.indexOf(toKey);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...sectionOrder];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    updateSectionOrder(next);
  };

  const isCustomLayoutOrder = sectionOrder.some(
    (k, i) => k !== DEFAULT_INVOICE_SECTION_ORDER[i],
  );

  const renderMovableSection = (key: InvoiceSectionKey, content: React.ReactNode) => {
    const idx = sectionOrder.indexOf(key);
    const isDragging = draggedSection === key;
    return (
      <div
        key={key}
        draggable
        onDragStart={(e) => {
          setDraggedSection(key);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', key);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
        }}
        onDrop={(e) => {
          e.preventDefault();
          const sourceKey = (draggedSection ||
            e.dataTransfer.getData('text/plain')) as InvoiceSectionKey;
          if (sourceKey && DEFAULT_INVOICE_SECTION_ORDER.includes(sourceKey)) {
            reorderSectionTo(sourceKey, key);
          }
          setDraggedSection(null);
        }}
        onDragEnd={() => setDraggedSection(null)}
        className={`group relative transition-all ${
          reorderMode
            ? 'rounded-lg border border-dashed border-sky-300/90 p-1.5 hover:border-sky-500 bg-sky-50/15'
            : 'hover:ring-1 hover:ring-sky-200/80 hover:rounded-lg'
        } ${isDragging ? 'opacity-45 scale-[0.99]' : ''}`}
      >
        <div
          className={`no-print absolute -top-2.5 left-2 z-20 flex items-center gap-1 rounded-full border border-sky-300 bg-white/95 px-2 py-0.5 text-[10px] font-bold text-sky-900 shadow-xs transition-opacity ${
            reorderMode ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <span className="inline-flex items-center gap-0.5 cursor-grab active:cursor-grabbing" title="اسحب لتغيير مكان القسم">
            <GripVertical className="h-3 w-3 text-sky-600" />
            <span>{INVOICE_SECTION_LABELS[key]}</span>
          </span>
          <button
            type="button"
            disabled={idx <= 0}
            onClick={(e) => {
              e.stopPropagation();
              moveSectionBy(key, -1);
            }}
            title="تحريك لأعلى"
            className="rounded p-0.5 hover:bg-sky-100 disabled:opacity-30"
          >
            <ArrowUp className="h-3 w-3" />
          </button>
          <button
            type="button"
            disabled={idx >= sectionOrder.length - 1}
            onClick={(e) => {
              e.stopPropagation();
              moveSectionBy(key, 1);
            }}
            title="تحريك لأسفل"
            className="rounded p-0.5 hover:bg-sky-100 disabled:opacity-30"
          >
            <ArrowDown className="h-3 w-3" />
          </button>
        </div>
        {content}
      </div>
    );
  };

  const taxRate = previewVatEnabled ? Math.max(0, Number(previewVatPercent) || 0) : 0;
  const computedSubtotal =
    Number(invoice.subtotal) > 0
      ? Number(invoice.subtotal)
      : (invoice.items || []).reduce((s, it) => s + Number(it.qty || 0) * Number(it.unitPrice || 0), 0);
  const netBeforeTax = Math.max(0, Number((computedSubtotal - (Number(invoice.discount) || 0)).toFixed(3)));
  const effectiveTaxAmount =
    taxRate > 0 ? Number(((netBeforeTax * taxRate) / 100).toFixed(3)) : 0;
  const effectiveTotalAmount = Number((netBeforeTax + effectiveTaxAmount).toFixed(3));
  const amountInWordsEn = amountToEnglishOMR(effectiveTotalAmount);
  const paidAmountDisplay =
    typeof paidAmountOverride === 'number'
      ? Math.max(0, paidAmountOverride)
      : invoice.status === 'paid'
        ? effectiveTotalAmount
        : 0;
  const creditAmountDisplay = Math.max(
    0,
    Number((effectiveTotalAmount - paidAmountDisplay).toFixed(3)),
  );

  const printCount = invoice.printCount || 0;
  const printLimitReached =
    viewerRole === 'admin' &&
    typeof maxPrintCount === 'number' &&
    maxPrintCount > 0 &&
    printCount >= maxPrintCount;

  const handlePrint = async () => {
    if (printLimitReached) {
      onToast?.(
        `وصلت هذه الفاتورة للحد الأقصى للطباعة المسموح به (${maxPrintCount} مرات). راجع مدير النظام.`,
        'error',
      );
      return;
    }
    setPrintingDoc(true);
    try {
      if (viewerRole === 'admin' && onRecordPrint) {
        const ok = await onRecordPrint(invoice);
        if (!ok) return;
      }
      await printDocumentReliably({
        elementId: 'printable-invoice',
        fileName: `${invoice.invoiceCode}.pdf`,
        title: `${isPurchaseDoc ? 'فاتورة مشتريات' : 'فاتورة بيع'} ${invoice.invoiceCode}`,
        onStatus: (msg, tone) => onToast?.(msg, tone),
      });
    } finally {
      setPrintingDoc(false);
    }
  };

  const handleSharePdfWhatsApp = async () => {
    setSharingPdf(true);
    try {
      const itemsLines = (invoice.items || [])
        .slice(0, 12)
        .map((it) => `• ${it.description} (${it.qty} × ${formatOMR(it.unitPrice)})`)
        .join('\n');
      const caption =
        viewerRole === 'customer'
          ? `فاتورة ${invoice.invoiceCode} — ${SHOP_INFO.fullTitle}\nالإجمالي: ${formatOMR(effectiveTotalAmount)}`
          : [
              `مرحباً ${invoice.customerName}،`,
              `فاتورة رقم ${invoice.invoiceCode} من ${SHOP_INFO.fullTitle}`,
              itemsLines,
              `الإجمالي: ${formatOMR(effectiveTotalAmount)}`,
            ]
              .filter(Boolean)
              .join('\n');

      await sharePdfToWhatsApp({
        elementId: 'printable-invoice',
        fileName: `${invoice.invoiceCode}.pdf`,
        phone: viewerRole === 'customer' ? '96899500475' : invoice.customerPhone,
        caption,
        onStatus: (msg) => onToast?.(msg, 'info'),
      });
    } finally {
      setSharingPdf(false);
    }
  };

  const handleTemplateSelect = async (next: InvoiceTemplateId) => {
    setTemplateId(next);
    if (viewerRole === 'admin' && canEditInvoices && onChangeTemplate) {
      await onChangeTemplate(invoice, next);
    }
  };

  const handleSaveSign = async (payload: SignaturePayload) => {
    if (!onStaffSign) return;
    setSavingSign(true);
    try {
      await onStaffSign(invoice, payload);
      setLocalStaffSig({
        signatureDataUrl: payload.signatureDataUrl,
        signedName: payload.signedName.trim().slice(0, 100),
      });
      setShowSignPad(false);
    } finally {
      setSavingSign(false);
    }
  };

  const handleSaveCustomerSign = async (payload: SignaturePayload) => {
    if (!onCustomerSign) return;
    setSavingCustomerSign(true);
    try {
      await onCustomerSign(invoice, payload);
      setLocalCustomerSig({
        signatureDataUrl: payload.signatureDataUrl,
        signedName: payload.signedName.trim().slice(0, 100),
      });
      setShowCustomerSignPad(false);
    } finally {
      setSavingCustomerSign(false);
    }
  };

  // =========================================================================
  // SIGNATURE OFFICIAL MTC INVOICE (movable sections, compact -20% rows, English words, live VAT)
  // =========================================================================
  const renderMtcSignatureInvoice = () => {
    const sectionsMap: Record<InvoiceSectionKey, React.ReactNode> = {
      header: (
        <div className="flex items-start justify-between gap-4 pb-2 border-b border-slate-200">
          {/* Right / Brand Identity Block */}
          <div className="space-y-0.5 max-w-[68%]">
            <div className="flex items-center gap-2.5">
              <MtcCircuitLogo
                stroke="#1E293B"
                accent="#0E4B8A"
                bg="#FFFFFF"
                textColor="#0E4B8A"
                width={92}
              />
              <h1 className="text-[21px] font-black text-[#0E4B8A] leading-tight tracking-tight">
                {SHOP_INFO.legalNameAr}
              </h1>
            </div>
            <p
              dir="ltr"
              className="text-[12.5px] font-black tracking-[0.06em] uppercase text-[#8B1D1D] text-right"
            >
              {SHOP_INFO.legalNameEn}
            </p>
            <div className="pt-0.5 space-y-0.5 text-[10.5px] text-slate-600 leading-tight">
              <p className="font-semibold text-slate-700">العنوان : {SHOP_INFO.addressAr}</p>
              <p className="flex flex-wrap items-center gap-2">
                <span>{SHOP_INFO.crLabelAr}</span>
                <span className="text-slate-300">|</span>
                <span dir="ltr" className="font-mono">
                  Email: {SHOP_INFO.email}
                </span>
                <span className="text-slate-300">|</span>
                <span dir="ltr" className="font-mono font-semibold text-slate-700 tabular-nums">
                  TEL: {SHOP_INFO.phonesLine}
                </span>
              </p>
            </div>
          </div>

          {/* Left / Clean Bold Invoice Title */}
          <div className="text-center shrink-0 pt-0.5 px-3">
            <p className="text-[20px] font-black text-[#123A63] leading-tight">
              {isPurchaseDoc ? 'فاتورة مشتريات' : 'فاتورة بيع'}
            </p>
            <p
              dir="ltr"
              className="mt-0.5 text-[15px] font-extrabold tracking-[0.14em] text-[#123A63] uppercase"
            >
              {isPurchaseDoc ? 'PURCHASE INVOICE' : 'SALES INVOICE'}
            </p>
            <div className="mx-auto mt-1.5 h-[2px] w-18 bg-gradient-to-l from-[#0E4B8A] to-[#991B1B]" />
          </div>
        </div>
      ),
      meta: (
        <div className="grid grid-cols-12 gap-4 text-[11px]">
          {/* Customer / Supplier & Date Side */}
          <div className="col-span-6 space-y-1">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-0.5">
              <span className="rounded-xs bg-slate-50/70 border border-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 whitespace-nowrap shrink-0">
                التاريخ / Date
              </span>
              <span className="font-bold text-slate-900 tabular-nums truncate">
                {formatShortDate(invoice.createdAt)}
              </span>
            </div>
            <div className="flex items-center gap-2 border-b border-slate-100 pb-0.5">
              <span className="rounded-xs bg-slate-50/70 border border-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 whitespace-nowrap shrink-0">
                {isPurchaseDoc ? 'المورد / Supplier' : 'العميل / Customer'}
              </span>
              <span className="text-[13px] font-black text-[#0E4B8A] truncate">
                {invoice.customerName}
              </span>
            </div>
            <div className="flex items-center gap-2 border-b border-slate-100 pb-0.5">
              <span className="rounded-xs bg-slate-50/70 border border-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 whitespace-nowrap shrink-0">
                الهاتف / Tel
              </span>
              <span dir="ltr" className="font-mono font-semibold text-slate-800 tabular-nums truncate">
                {invoice.customerPhone}
              </span>
            </div>
            {(!isPurchaseDoc || Boolean(customerVatOverride.trim())) && (
              <div className="flex items-center gap-2 border-b border-slate-100 pb-0.5">
                <span className="rounded-xs bg-slate-50/70 border border-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 whitespace-nowrap shrink-0">
                  الرقم الضريبي / VAT
                </span>
                <span dir="ltr" className="font-mono font-bold text-slate-800 tabular-nums truncate">
                  {customerVatOverride.trim() || '—'}
                </span>
              </div>
            )}
            <div className="flex items-center gap-2">
              <span className="rounded-xs bg-slate-50/70 border border-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 whitespace-nowrap shrink-0">
                المرجع / Ref
              </span>
              <span className="font-semibold text-slate-700 truncate">{referenceLabel}</span>
            </div>
          </div>

          {/* Invoice No, Payment, VAT No & Bank AC Side */}
          <div className="col-span-6 space-y-1">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-0.5">
              <span className="rounded-xs bg-slate-50/70 border border-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 whitespace-nowrap shrink-0">
                INV. No.
              </span>
              <span dir="ltr" className="font-mono text-xs font-black text-slate-950 truncate">
                {invoice.invoiceCode}
              </span>
            </div>
            <div className="flex items-center gap-2 border-b border-slate-100 pb-0.5">
              <span className="rounded-xs bg-slate-50/70 border border-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 whitespace-nowrap shrink-0">
                Payment
              </span>
              <span className="font-extrabold text-[#991B1B] truncate">
                {INVOICE_STATUS_LABELS[invoice.status]} — {PAYMENT_METHOD_LABELS[invoice.paymentMethod]}
              </span>
            </div>
            <div className="flex items-center gap-2 border-b border-slate-100 pb-0.5">
              <span className="rounded-xs bg-slate-50/70 border border-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 whitespace-nowrap shrink-0">
                VAT No.
              </span>
              <span dir="ltr" className="font-mono font-bold text-slate-800 truncate">
                {SHOP_INFO.vatNumber}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-xs bg-slate-50/70 border border-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 whitespace-nowrap shrink-0">
                Bank AC.
              </span>
              <span dir="ltr" className="font-mono font-bold text-slate-800 truncate">
                {SHOP_INFO.bankAccountOab}
              </span>
            </div>
          </div>
        </div>
      ),
      items: (
        <div className="pt-0.5">
          <table className="w-full border-collapse text-[11.5px]">
            <thead>
              <tr className="border-t-[2px] border-b-[1.5px] border-[#0E4B8A] bg-slate-50/70 text-slate-950">
                <th className="py-1.5 px-2 text-center w-10 font-extrabold font-mono">NO.</th>
                <th className="py-1.5 px-2.5 text-start font-extrabold">
                  Item Title / البيان والمواصفات
                </th>
                <th className="py-1.5 px-2 text-center w-14 font-extrabold font-mono">Qty</th>
                <th className="py-1.5 px-2 text-end w-22 font-extrabold font-mono">U.Price</th>
                {taxRate > 0 && (
                  <th className="py-1.5 px-2 text-end w-20 font-extrabold font-mono">
                    VAT {taxRate}%
                  </th>
                )}
                <th className="py-1.5 px-2 text-end w-24 font-extrabold font-mono">T.Price</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 border-b border-slate-300">
              {invoice.items.map((item, idx) => {
                const lineBase = item.qty * item.unitPrice;
                const lineVat = taxRate > 0 ? (lineBase * taxRate) / 100 : 0;
                const lineTotal = lineBase + lineVat;
                return (
                  <tr key={idx} className="bg-white">
                    <td className="py-1.5 px-2 text-center align-top font-mono text-slate-600 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-1.5 px-2.5 align-top font-semibold text-slate-900 leading-snug whitespace-normal break-words">
                      {item.description}
                    </td>
                    <td className="py-1.5 px-2 text-center align-top font-mono font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                      {item.qty}
                    </td>
                    <td className="py-1.5 px-2 text-end align-top font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {item.unitPrice.toFixed(3)}
                    </td>
                    {taxRate > 0 && (
                      <td className="py-1.5 px-2 text-end align-top font-mono text-slate-600 tabular-nums whitespace-nowrap">
                        {lineVat.toFixed(3)}
                      </td>
                    )}
                    <td className="py-1.5 px-2 text-end align-top font-mono font-bold text-slate-950 tabular-nums whitespace-nowrap">
                      {lineTotal.toFixed(3)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ),
      totals: (
        <div className="grid grid-cols-12 gap-5 items-end pt-2">
          {/* English Amount in Words + Warranty */}
          <div className="col-span-7 space-y-2.5 text-xs">
            <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2">
              <span className="shrink-0 rounded-xs border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10.5px] font-black text-[#0E4B8A]">
                {invoice.status === 'paid' ? 'Paid / مدفوع' : 'Amount / المبلغ'}
              </span>
              <p dir="ltr" className="text-[12px] font-extrabold text-[#0E3F73] leading-snug text-left flex-1">
                {amountInWordsEn}
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-[#0E4B8A]">شروط الضمان / Warranty</span>
                <span className="font-semibold text-slate-700">
                  {invoice.warrantyPeriod || 'حسب الاتفاق'}
                </span>
              </div>
              <p className="text-[10.5px] text-slate-600 leading-snug">{INVOICE_WARRANTY_CLAUSE}</p>
              {invoice.notes && (
                <p className="text-[10.5px] text-slate-500 pt-0.5">ملاحظة: {invoice.notes}</p>
              )}
            </div>
          </div>

          {/* Clean Double-Ruled Financial Summary Table */}
          <div className="col-span-5 text-xs">
            <div className="border-t-[1.5px] border-[#0E4B8A] divide-y divide-slate-200">
              <div className="flex items-center justify-between py-1 px-2">
                <span className="font-mono text-slate-600">Subtotal / الفرعي</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatOMR(computedSubtotal)}
                </span>
              </div>
              {effectiveTaxAmount > 0 && (
                <div className="flex items-center justify-between py-1 px-2">
                  <span className="font-mono text-slate-600">VAT ({taxRate}%)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatOMR(effectiveTaxAmount)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between py-1 px-2">
                <span className="font-mono text-slate-600">Discount / الخصم</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatOMR(invoice.discount || 0)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 px-2">
                <span className="font-mono text-slate-600">Paid / المدفوع</span>
                <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                  {formatOMR(paidAmountDisplay)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 px-2">
                <span className="font-mono text-slate-600">Credit / المتبقي</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatOMR(creditAmountDisplay)}
                </span>
              </div>
              <div className="flex items-center justify-between py-2 px-2.5 bg-slate-50 border-t-[1.5px] border-b-[2px] border-[#0E4B8A]">
                <span className="font-extrabold text-[#0E4B8A] text-sm">TOTAL / الإجمالي</span>
                <span className="font-mono text-base font-black text-slate-950 tabular-nums">
                  {formatOMR(effectiveTotalAmount)}
                </span>
              </div>
            </div>
          </div>
        </div>
      ),
      signatures: (
        <div className="print-avoid-break mt-4 pt-3 border-t border-slate-200">
          <div className="grid grid-cols-2 gap-6 items-end text-xs text-slate-700">
            {/* Customer's Approval Signature */}
            <div className="space-y-1.5">
              <p className="font-bold text-slate-800">
                {isPurchaseDoc
                  ? "توقيع المورد / Supplier's signature"
                  : "توقيع العميل بالموافقة / Customer's signature"}
              </p>
              {effectiveCustomerSignature ? (
                <div className="space-y-1">
                  <div className="min-h-[64px] border-b border-slate-400 px-2 py-1 flex items-end justify-start max-w-[230px]">
                    <SignatureImage
                      src={effectiveCustomerSignature}
                      alt={`توقيع ${effectiveCustomerSignedName}`}
                      className="block h-15 w-auto max-w-full object-contain"
                    />
                  </div>
                  <p className="text-[11px] font-bold text-slate-900">
                    {effectiveCustomerSignedName}
                  </p>
                  <p className="text-[10px] text-emerald-700 font-semibold">
                    موافقة وتوقيع إلكتروني
                    {linkedTicket ? ` · ${linkedTicket.ticketCode}` : ''}
                  </p>
                </div>
              ) : (
                <div className="pt-10">
                  <div className="w-52 border-b border-slate-400" />
                  <p className="mt-1 text-[10px] text-slate-400">
                    {invoice.customerName}
                  </p>
                </div>
              )}
            </div>

            {/* Seller's Signature + Optional Official Circular Stamp */}
            <div className="flex items-end justify-end gap-4">
              {showStamp && <CompanyStamp size="md" />}
              <div className="text-end space-y-1.5 min-w-[165px]">
                <p className="font-bold text-slate-800">
                  {isPurchaseDoc
                    ? "توقيع المستلم / Receiver's signature"
                    : "توقيع البائع / Seller's signature"}
                </p>
                {showElectronicSignature ? (
                  <ElectronicSignatureGraphic
                    src={effectiveStaffSignature}
                    signerName={effectiveStaffSignedName}
                    subtitle={
                      effectiveStaffSignedAt
                        ? `توقيع إلكتروني · ${formatShortDate(effectiveStaffSignedAt)}`
                        : 'توقيع إلكتروني'
                    }
                    align="end"
                  />
                ) : (
                  <div className="pt-10">
                    <div className="mr-auto w-44 border-b border-slate-400" />
                    <p className="mt-1 text-[10px] text-slate-400">
                      {effectiveStaffSignedName}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          <StationeryFooterBar />
        </div>
      ),
    };

    return (
      <div className="flex flex-1 flex-col justify-between gap-2.5">
        {sectionOrder.map((key) => renderMovableSection(key, sectionsMap[key]))}
      </div>
    );
  };

  // =========================================================================
  // LETTERHEADS FOR THE OTHER 9 EXECUTIVE TEMPLATES (all featuring MTC logo)
  // =========================================================================
  const renderLetterhead = () => {
    if (spec.layout === 'executive_banner') {
      return (
        <div className={`overflow-hidden rounded-xl ${spec.headerBg} shadow-xs`}>
          <div className={`h-1.5 w-full ${spec.topBarClass}`} />
          <div className="px-6 py-5 space-y-4">
            <div className="grid grid-cols-12 items-center gap-4">
              <div dir="rtl" className="col-span-5 text-right space-y-0.5">
                <h1 className={`text-[20px] font-black tracking-tight leading-tight ${spec.headerText}`}>
                  {SHOP_INFO.legalNameAr}
                </h1>
                <p className={`text-xs font-semibold ${spec.headerSubText}`}>
                  {SHOP_INFO.crLabelAr} · VAT: {SHOP_INFO.vatNumber}
                </p>
                <p className={`text-[10.5px] leading-snug opacity-85 ${spec.headerSubText}`}>
                  {SHOP_INFO.addressAr}
                </p>
              </div>

              <div className="col-span-2 flex flex-col items-center justify-center">
                <MtcBrandCrest
                  bg={spec.crestBg}
                  stroke={spec.crestStroke}
                  text={spec.crestText}
                  size={56}
                />
              </div>

              <div dir="ltr" className="col-span-5 text-left space-y-0.5">
                <p className={`text-[14px] font-extrabold tracking-wider uppercase leading-tight ${spec.headerText}`}>
                  {SHOP_INFO.legalNameEn}
                </p>
                <p className={`text-xs font-semibold ${spec.headerSubText}`}>
                  {SHOP_INFO.crLabelEn} · {SHOP_INFO.bankAccountOab}
                </p>
                <p className={`text-[10.5px] leading-snug opacity-85 ${spec.headerSubText}`}>
                  {SHOP_INFO.addressEn}
                </p>
              </div>
            </div>

            <div className={`pt-3 border-t ${spec.headerRule} flex items-center justify-between gap-4`}>
              <div className="flex items-center gap-3">
                <span className={`text-sm font-black tracking-wide ${spec.headerText}`}>
                  {isPurchaseDoc ? 'فاتورة مشتريات' : 'فاتورة بيع'}
                </span>
                <span className={`text-[11px] font-semibold tracking-widest uppercase opacity-75 ${spec.headerSubText}`}>
                  {isPurchaseDoc ? 'PURCHASE INVOICE' : 'SALES INVOICE'}
                </span>
              </div>
              <div className="flex items-center gap-4 text-[11px]">
                <span dir="ltr" className={`font-mono font-bold tabular-nums ${spec.headerText}`}>
                  {invoice.invoiceCode}
                </span>
                <span className={`opacity-40 ${spec.headerText}`}>|</span>
                <span dir="ltr" className={`font-mono tabular-nums ${spec.headerSubText}`}>
                  Tel: {SHOP_INFO.phonesLine}
                </span>
              </div>
            </div>
          </div>
          <div className={`h-1 w-full ${spec.topBarClass}`} />
        </div>
      );
    }

    if (spec.layout === 'split_asymmetric') {
      return (
        <div className="space-y-4">
          <div className={`h-2 w-full rounded-sm ${spec.topBarClass}`} />
          <div className={`grid grid-cols-12 items-start gap-5 pb-4 border-b-2 ${spec.headerRule}`}>
            <div className="col-span-7 flex items-start gap-3.5">
              <MtcBrandCrest
                bg={spec.crestBg}
                stroke={spec.crestStroke}
                text={spec.crestText}
                size={54}
              />
              <div className="space-y-0.5 min-w-0">
                <h1 className={`text-[19px] font-black leading-tight ${spec.headerText}`}>
                  {SHOP_INFO.legalNameAr}
                </h1>
                <p
                  dir="ltr"
                  className="text-xs font-extrabold tracking-wider uppercase text-slate-700 text-right"
                >
                  {SHOP_INFO.legalNameEn}
                </p>
                <p className="text-[10.5px] text-slate-600 pt-0.5">
                  {SHOP_INFO.crLabelAr} · <span dir="ltr" className="font-mono">VAT: {SHOP_INFO.vatNumber}</span>
                </p>
                <p className="text-[10.5px] text-slate-500">
                  {SHOP_INFO.addressAr} · <span dir="ltr" className="font-mono">{SHOP_INFO.phonesLine}</span>
                </p>
              </div>
            </div>

            <div className="col-span-5 text-left" dir="ltr">
              <p className={`text-[22px] font-black tracking-tight leading-none ${spec.docTitleText}`}>
                {isPurchaseDoc ? 'PURCHASE' : 'INVOICE'}
              </p>
              <p className="text-xs font-bold text-slate-500 mt-0.5" dir="rtl">
                {isPurchaseDoc ? 'فاتورة مشتريات' : 'فاتورة بيع'}
              </p>
              <div className={`mt-2.5 inline-flex items-center gap-3 rounded-lg px-3.5 py-2 ${spec.docCodeBg} ${spec.docCodeText}`}>
                <span className="font-mono text-sm font-black tracking-wide">
                  {invoice.invoiceCode}
                </span>
                <span className="opacity-40">|</span>
                <span className="text-xs font-bold tabular-nums">
                  {formatOMR(effectiveTotalAmount)}
                </span>
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (spec.layout === 'swiss_minimal') {
      return (
        <div className="space-y-4">
          <div className="space-y-1">
            <div className={`h-[3.5px] w-full ${spec.topBarClass}`} />
            <div className="h-[1px] w-full bg-neutral-300" />
          </div>

          <div className="grid grid-cols-12 items-start gap-4 py-1">
            <div dir="rtl" className="col-span-5 text-right space-y-0.5">
              <h1 className={`text-[19px] font-black tracking-tight leading-tight ${spec.headerText}`}>
                {SHOP_INFO.legalNameAr}
              </h1>
              <p className="text-[11px] font-semibold text-neutral-600">
                {SHOP_INFO.crLabelAr} · VAT: {SHOP_INFO.vatNumber}
              </p>
              <p className="text-[10.5px] text-neutral-500">{SHOP_INFO.addressAr}</p>
            </div>

            <div className="col-span-2 flex justify-center pt-0.5">
              <MtcBrandCrest
                bg={spec.crestBg}
                stroke={spec.crestStroke}
                text={spec.crestText}
                size={50}
              />
            </div>

            <div dir="ltr" className="col-span-5 text-left space-y-0.5">
              <p className={`text-[13px] font-extrabold tracking-widest uppercase leading-tight ${spec.headerText}`}>
                {SHOP_INFO.legalNameEn}
              </p>
              <p className="text-[11px] font-semibold text-neutral-600">
                {SHOP_INFO.crLabelEn} · {SHOP_INFO.bankAccountOab}
              </p>
              <p className="text-[10.5px] text-neutral-500">{SHOP_INFO.addressEn}</p>
            </div>
          </div>

          <div className={`border-y ${spec.headerRule} py-2.5 flex items-center justify-between gap-4`}>
            <div className="flex items-baseline gap-3">
              <span className={`text-base font-black ${spec.docTitleText}`}>
                {isPurchaseDoc ? 'فاتورة مشتريات' : 'فاتورة بيع'}
              </span>
              <span className="text-[11px] font-semibold tracking-[0.18em] uppercase text-neutral-400">
                {isPurchaseDoc ? 'PURCHASE INVOICE' : 'SALES INVOICE'}
              </span>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span dir="ltr" className="font-mono font-extrabold text-neutral-900 text-sm">
                {invoice.invoiceCode}
              </span>
              <span className="text-neutral-300">/</span>
              <span className="text-neutral-600 tabular-nums">{formatShortDate(invoice.createdAt)}</span>
            </div>
          </div>
        </div>
      );
    }

    if (spec.layout === 'bilingual_official') {
      return (
        <div className={`border ${spec.headerRule} rounded-lg overflow-hidden`}>
          <div className={`${spec.headerBg} px-5 py-4`}>
            <div className="grid grid-cols-12 items-center gap-4">
              <div dir="rtl" className="col-span-5 text-right space-y-0.5">
                <h1 className={`text-[18px] font-black leading-tight ${spec.headerText}`}>
                  {SHOP_INFO.legalNameAr}
                </h1>
                <p className="text-[11px] font-bold text-[#0C4A6E]">
                  {SHOP_INFO.crLabelAr} · VAT: {SHOP_INFO.vatNumber}
                </p>
                <p className="text-[10.5px] text-slate-600">{SHOP_INFO.addressAr}</p>
              </div>
              <div className="col-span-2 flex flex-col items-center justify-center">
                <MtcBrandCrest
                  bg={spec.crestBg}
                  stroke={spec.crestStroke}
                  text={spec.crestText}
                  size={54}
                />
              </div>
              <div dir="ltr" className="col-span-5 text-left space-y-0.5">
                <p className={`text-[13px] font-extrabold uppercase tracking-wide leading-tight ${spec.headerText}`}>
                  {SHOP_INFO.legalNameEn}
                </p>
                <p className="text-[11px] font-bold text-[#0C4A6E]">
                  {SHOP_INFO.crLabelEn} · {SHOP_INFO.bankAccountOab}
                </p>
                <p className="text-[10.5px] text-slate-600">{SHOP_INFO.addressEn}</p>
              </div>
            </div>
          </div>
          <div className="bg-[#0C4A6E] text-white px-5 py-2 flex items-center justify-between text-xs">
            <span className="font-black tracking-wide">
              {isPurchaseDoc
                ? 'فاتورة مشتريات · PURCHASE INVOICE'
                : 'فاتورة بيع · SALES INVOICE'}
            </span>
            <span dir="ltr" className="font-mono font-bold tracking-wider">
              NO: {invoice.invoiceCode}
            </span>
          </div>
          <div className="bg-white px-5 py-1.5 border-t border-[#CBDCE9] flex items-center justify-between text-[10.5px] text-slate-600">
            <span dir="ltr" className="font-mono tabular-nums font-semibold">
              Tel: {SHOP_INFO.phonesLine}
            </span>
            <span dir="ltr" className="font-medium">
              Email: {SHOP_INFO.email}
            </span>
          </div>
        </div>
      );
    }

    // ribbon_editorial (blue_red_duo)
    return (
      <div className="space-y-4">
        <div className="space-y-0.5">
          <div className={`h-2.5 w-full rounded-t-sm ${spec.topBarClass}`} />
          <div className="h-[1px] w-full bg-slate-200" />
        </div>

        <div className="grid grid-cols-12 items-center gap-4 px-1">
          <div dir="rtl" className="col-span-5 text-right space-y-0.5">
            <h1 className={`text-[20px] font-black leading-tight ${spec.headerText}`}>
              {SHOP_INFO.legalNameAr}
            </h1>
            <p className="text-xs font-bold text-slate-600">
              {SHOP_INFO.crLabelAr} · VAT: {SHOP_INFO.vatNumber}
            </p>
            <p className="text-[10.5px] text-slate-500 leading-snug">{SHOP_INFO.addressAr}</p>
          </div>

          <div className="col-span-2 flex flex-col items-center justify-center">
            <MtcBrandCrest
              bg={spec.crestBg}
              stroke={spec.crestStroke}
              text={spec.crestText}
              size={56}
            />
          </div>

          <div dir="ltr" className="col-span-5 text-left space-y-0.5">
            <p className={`text-[14px] font-extrabold uppercase tracking-wide leading-tight ${spec.headerText}`}>
              {SHOP_INFO.legalNameEn}
            </p>
            <p className="text-xs font-bold text-slate-600">
              {SHOP_INFO.crLabelEn} · {SHOP_INFO.bankAccountOab}
            </p>
            <p className="text-[10.5px] text-slate-500 leading-snug">{SHOP_INFO.addressEn}</p>
          </div>
        </div>

        <div
          className={`flex items-center justify-between gap-4 border-y ${spec.headerRule} bg-slate-50/70 px-4 py-2.5`}
        >
          <div className="flex items-center gap-3">
            <span className={`rounded-md px-3 py-1 text-xs font-extrabold tracking-wide ${spec.docCodeBg} ${spec.docCodeText}`}>
              {isPurchaseDoc ? 'فاتورة مشتريات · PURCHASE' : 'فاتورة بيع · INVOICE'}
            </span>
            <span dir="ltr" className="font-mono text-sm font-black text-slate-900">
              {invoice.invoiceCode}
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-600">
            <span dir="ltr" className="font-mono tabular-nums font-semibold text-slate-800">
              Tel: {SHOP_INFO.phonesLine}
            </span>
            <span className="text-slate-300">|</span>
            <span dir="ltr">{SHOP_INFO.email}</span>
          </div>
        </div>
      </div>
    );
  };

  return createPortal(
    <div
      className="print-modal-backdrop fixed inset-0 z-50 flex items-start justify-center bg-slate-900/65 backdrop-blur-xs p-2 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="print-modal-card w-full max-w-[228mm] rounded-2xl bg-white shadow-2xl overflow-hidden my-2 sm:my-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Action Bar (Hidden when printing — streamlined on Mobile) */}
        <div className="no-print border-b border-slate-200 bg-slate-50 px-3 sm:px-6 py-2.5 sm:py-3.5 space-y-2 sm:space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center justify-between gap-2 w-full sm:w-auto">
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5 flex-wrap truncate">
                  <span className="sm:hidden">
                    {isPurchaseDoc ? 'فاتورة شراء' : 'فاتورة بيع'} · {invoice.invoiceCode}
                  </span>
                  <span className="hidden sm:inline">
                    {viewerRole === 'customer'
                      ? 'فاتورة مركز التقنية الحديثة (A4 / PDF)'
                      : isPurchaseDoc
                        ? 'معاينة وطباعة فاتورة المشتريات — تصاميم قابلة للتحريك'
                        : 'معاينة وطباعة فاتورة البيع — تصاميم قابلة للتحريك'}
                  </span>
                  <span className="hidden sm:inline text-xs font-mono font-bold text-sky-700">· A4</span>
                </p>
                {viewerRole === 'admin' && (
                  <p className="hidden sm:block text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    عدد مرات الطباعة: <strong className="text-slate-900">{printCount}</strong>
                    {typeof maxPrintCount === 'number' && maxPrintCount > 0
                      ? ` / الحد المسموح: ${maxPrintCount}`
                      : ''}
                    {invoice.lastPrintedBy ? ` · آخر طباعة بواسطة: ${invoice.lastPrintedBy}` : ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="إغلاق المعاينة"
                onClick={onClose}
                className="sm:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-600 bg-white border border-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
              {!isPurchaseDoc && viewerRole === 'admin' && (
                <div className={`${mobileOptionsOpen ? 'inline-flex' : 'hidden'} sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 min-h-[38px]`}>
                  <span className="text-[11px] font-bold text-slate-600 whitespace-nowrap">
                    ضريبة العميل:
                  </span>
                  <input
                    type="text"
                    dir="ltr"
                    value={customerVatOverride}
                    onChange={(e) => setCustomerVatOverride(e.target.value)}
                    placeholder="OM..."
                    className="w-28 bg-transparent text-xs font-mono font-bold text-slate-900 focus:outline-none text-right"
                  />
                </div>
              )}
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50/90 px-2.5 py-1 text-[11px] sm:text-xs font-bold text-amber-950 min-h-[36px] sm:min-h-[38px] whitespace-nowrap">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={previewVatEnabled}
                    onChange={(e) => setPreviewVatEnabled(e.target.checked)}
                    className="h-4 w-4 accent-amber-600"
                  />
                  <span>ضريبة VAT</span>
                </label>
                {previewVatEnabled && (
                  <div className="inline-flex items-center gap-0.5 border-r border-amber-300/80 pr-1.5 mr-0.5">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={previewVatPercent}
                      onChange={(e) => setPreviewVatPercent(Math.max(0, Number(e.target.value) || 0))}
                      className="w-11 rounded border border-amber-300 bg-white px-1 py-0.5 text-center font-mono text-[11px] font-bold text-slate-900 focus:outline-none"
                    />
                    <span className="text-[10px] font-mono">%</span>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setReorderMode((p) => !p)}
                title="تفعيل أو إيقاف تحريك وترتيب أقسام الفاتورة"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] sm:text-xs font-bold min-h-[36px] sm:min-h-[38px] whitespace-nowrap transition-colors ${
                  reorderMode
                    ? 'border-sky-600 bg-sky-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:text-sky-700'
                }`}
              >
                <Move className="h-3.5 w-3.5" />
                <span>تحريك التصميم</span>
              </button>
              {isCustomLayoutOrder && (
                <button
                  type="button"
                  onClick={() => updateSectionOrder(DEFAULT_INVOICE_SECTION_ORDER)}
                  title="إعادة ترتيب الأقسام للوضع الافتراضي"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:text-rose-700 hover:border-rose-300 min-h-[36px] sm:min-h-[38px] whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  إعادة الترتيب
                </button>
              )}
              <label className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50/80 px-2.5 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-bold text-sky-900 cursor-pointer select-none min-h-[36px] sm:min-h-[38px] whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={showStamp}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setShowStamp(checked);
                    setShowElectronicSignature(checked);
                  }}
                  className="h-4 w-4 accent-sky-600"
                />
                <span className="sm:hidden">الختم</span>
                <span className="hidden sm:inline">إضافة الختم</span>
              </label>
              <label className={`${mobileOptionsOpen ? 'inline-flex' : 'hidden'} sm:inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3 py-2 text-xs font-bold text-indigo-900 cursor-pointer select-none min-h-[38px] whitespace-nowrap`}>
                <input
                  type="checkbox"
                  checked={showElectronicSignature}
                  onChange={(e) => setShowElectronicSignature(e.target.checked)}
                  className="h-4 w-4 accent-indigo-600"
                />
                التوقيع الإلكتروني
              </label>
              {viewerRole === 'admin' && canEditInvoices && onOpenEdit && (
                <button
                  type="button"
                  onClick={() => onOpenEdit(invoice)}
                  className={`${mobileOptionsOpen ? 'inline-flex' : 'hidden'} sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-700 min-h-[38px] whitespace-nowrap`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  تعديل
                </button>
              )}
              {onCustomerSign && (
                <button
                  type="button"
                  onClick={() => {
                    setShowSignPad(false);
                    setShowCustomerSignPad((prev) => !prev);
                  }}
                  className={`${mobileOptionsOpen ? 'inline-flex' : 'hidden'} sm:inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 min-h-[38px] whitespace-nowrap`}
                >
                  <PenLine className="h-4 w-4" />
                  {effectiveCustomerSignature ? 'تحديث توقيع العميل' : 'توقيع العميل بالموافقة'}
                </button>
              )}
              {viewerRole === 'admin' && canEditInvoices && onStaffSign && (
                <button
                  type="button"
                  onClick={() => {
                    setShowCustomerSignPad(false);
                    setShowSignPad((prev) => !prev);
                  }}
                  className={`${mobileOptionsOpen ? 'inline-flex' : 'hidden'} sm:inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 min-h-[38px] whitespace-nowrap`}
                >
                  <PenLine className="h-4 w-4" />
                  {effectiveStaffSignature ? 'تغيير توقيع الفني' : 'توقيع الفني'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  exportSalesInvoiceToExcel({
                    ...invoice,
                    templateId,
                    taxPercent: taxRate,
                    taxAmount: effectiveTaxAmount,
                    totalAmount: effectiveTotalAmount,
                  });
                  onToast?.(
                    `تم تصدير الفاتورة ${invoice.invoiceCode} إلى Excel بالتصميم الرسمي`,
                    'success',
                  );
                }}
                className={`${mobileOptionsOpen ? 'inline-flex' : 'hidden'} sm:inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 min-h-[40px] whitespace-nowrap`}
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                تصدير Excel
              </button>
              <button
                type="button"
                disabled={sharingPdf}
                onClick={handleSharePdfWhatsApp}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 sm:px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 min-h-[38px] sm:min-h-[40px] whitespace-nowrap"
              >
                {sharingPdf ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <MessageCircle className="h-4 w-4" />
                )}
                <span className="sm:hidden">واتساب</span>
                <span className="hidden sm:inline">إرسال PDF واتساب</span>
              </button>
              <button
                type="button"
                disabled={printLimitReached || printingDoc}
                onClick={handlePrint}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-600 px-3 sm:px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 min-h-[38px] sm:min-h-[40px] whitespace-nowrap"
              >
                {printingDoc ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : printLimitReached ? (
                  <FileDown className="h-4 w-4" />
                ) : (
                  <Printer className="h-4 w-4" />
                )}
                <span className="sm:hidden">
                  {printingDoc ? 'جاري التجهيز...' : printLimitReached ? 'الحد مكتمل' : 'طباعة'}
                </span>
                <span className="hidden sm:inline">
                  {printingDoc
                    ? 'جاري تجهيز الطباعة...'
                    : printLimitReached
                      ? 'تجاوزت حد الطباعة'
                      : 'طباعة / PDF'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMobileOptionsOpen((p) => !p)}
                className={`sm:hidden inline-flex items-center justify-center gap-1 rounded-xl border px-2.5 py-2 text-[11px] font-bold min-h-[38px] whitespace-nowrap ${
                  mobileOptionsOpen
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                <Palette className="h-3.5 w-3.5" />
                خيارات
              </button>
              <button
                type="button"
                aria-label="إغلاق المعاينة"
                onClick={onClose}
                className="hidden sm:flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* 10 Invoice Design Templates Selector (Always visible on sm+, toggleable via خيارات on mobile) */}
          <div className={`${mobileOptionsOpen ? 'flex' : 'hidden'} sm:flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar`}>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 shrink-0 pl-1">
              <Palette className="h-3.5 w-3.5 text-sky-600" />
              التصميم:
            </span>
            {INVOICE_TEMPLATES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTemplateSelect(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors shrink-0 border whitespace-nowrap ${
                  templateId === item.id
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                }`}
              >
                <span className={`h-2.5 w-2.5 rounded-full ring-1 ring-black/15 ${item.swatch}`} />
                {item.nameAr}
              </button>
            ))}
          </div>
        </div>

        {/* Interactive Signature Drawers Right Under Toolbar (Always Immediately Visible!) */}
        {showCustomerSignPad && onCustomerSign && (
          <div className="no-print border-b border-emerald-200 bg-emerald-50/60 px-4 sm:px-6 py-4">
            <SignaturePadBox
              title="توقيع العميل بالموافقة والاستلام على الفاتورة"
              nameLabel="اسم العميل / المستلِم"
              namePlaceholder="اكتب اسم العميل الكامل"
              signerName={customerSignerName}
              onSignerNameChange={setCustomerSignerName}
              submitLabel="اعتماد وحفظ توقيع العميل"
              saving={savingCustomerSign}
              accent="sky"
              placeholderText="وقّع هنا للموافقة"
              onCancel={() => setShowCustomerSignPad(false)}
              onSave={handleSaveCustomerSign}
            />
          </div>
        )}

        {viewerRole === 'admin' && canEditInvoices && showSignPad && onStaffSign && (
          <div className="no-print border-b border-indigo-200 bg-indigo-50/60 px-4 sm:px-6 py-4">
            <SignaturePadBox
              title="التوقيع الإلكتروني للفني / الموظف على الفاتورة"
              nameLabel="اسم الفني أو الموظف"
              namePlaceholder="اكتب اسم الفني أو اختره من القائمة"
              nameOptions={technicianNames}
              nameOptionsPlaceholder="اختر اسم الفني من قائمة الفنيين..."
              signerName={signerName}
              onSignerNameChange={setSignerName}
              submitLabel="حفظ التوقيع على الفاتورة"
              saving={savingSign}
              accent="indigo"
              placeholderText="توقيع الفني هنا"
              onCancel={() => setShowSignPad(false)}
              onSave={handleSaveSign}
            />
          </div>
        )}

        {/* Actual Printable A4 Invoice Surface (210mm × 297mm) with 2mm Top/Bottom Margins & Movable Sections */}
        <A4PreviewViewport
          titleHint={`معاينة الفاتورة (${invoice.customerName}) · ${invoice.items.length} صنف`}
        >
          <div
            id="printable-invoice"
            className="a4-sheet bg-white text-slate-900 rounded-sm border border-slate-300 shadow-lg py-[2mm] px-4 sm:py-[2mm] sm:px-[7mm]"
          >
            {spec.layout === 'mtc_signature' ? (
              renderMtcSignatureInvoice()
            ) : (() => {
              const genericSections: Record<InvoiceSectionKey, React.ReactNode> = {
                header: renderLetterhead(),
                meta: (
                  <div className={`grid grid-cols-12 rounded-xl border ${spec.metaBorder} ${spec.metaBg} overflow-hidden text-xs`}>
                    {/* Customer Details (Right 6 cols) */}
                    <div className={`col-span-6 p-3 border-l ${spec.metaBorder} space-y-1`}>
                      <p className={`text-[10.5px] font-extrabold tracking-wide uppercase ${spec.metaLabel}`}>
                        {isPurchaseDoc ? 'بيانات المورد · SUPPLIER' : 'فاتورة إلى العميل · BILL TO'}
                      </p>
                      <p className="text-[14.5px] font-black text-slate-950 leading-snug pt-0.5">
                        {invoice.customerName}
                      </p>
                      <p dir="ltr" className="font-mono text-xs font-semibold text-slate-700 text-right tabular-nums">
                        {invoice.customerPhone}
                      </p>
                      {(!isPurchaseDoc || Boolean(customerVatOverride.trim())) && (
                        <p className="text-[11px] text-slate-700 font-semibold">
                          الرقم الضريبي للعميل (VAT):{' '}
                          <span dir="ltr" className="font-mono font-bold text-slate-900">
                            {customerVatOverride.trim() || '—'}
                          </span>
                        </p>
                      )}
                      <p className="text-[11px] text-slate-500 pt-0.5">
                        المرجع / Ref:{' '}
                        <strong className="text-slate-800">{referenceLabel}</strong>
                      </p>
                    </div>

                    {/* Invoice Structured Ledger Specs (Left 6 cols) */}
                    <div className="col-span-6 p-3 grid grid-cols-2 gap-x-4 gap-y-1.5">
                      <div>
                        <p className={`text-[10px] font-bold ${spec.metaLabel}`}>رقم الفاتورة · INV. No</p>
                        <p dir="ltr" className="font-mono text-xs font-black text-slate-950 text-right mt-0.5">
                          {invoice.invoiceCode}
                        </p>
                      </div>
                      <div>
                        <p className={`text-[10px] font-bold ${spec.metaLabel}`}>التاريخ · Date</p>
                        <p className="text-xs font-bold text-slate-900 mt-0.5 tabular-nums">
                          {formatShortDate(invoice.createdAt)}
                        </p>
                      </div>
                      <div>
                        <p className={`text-[10px] font-bold ${spec.metaLabel}`}>الحالة والدفع · Payment</p>
                        <p className="text-xs font-bold text-slate-900 mt-0.5">
                          {INVOICE_STATUS_LABELS[invoice.status]} · {PAYMENT_METHOD_LABELS[invoice.paymentMethod]}
                        </p>
                      </div>
                      <div>
                        <p className={`text-[10px] font-bold ${spec.metaLabel}`}>الرقم الضريبي · VAT No</p>
                        <p dir="ltr" className="font-mono text-[11px] font-bold text-slate-900 text-right mt-0.5">
                          {SHOP_INFO.vatNumber}
                        </p>
                      </div>
                    </div>
                  </div>
                ),
                items: (
                  <div className={`overflow-hidden rounded-lg border ${spec.tableBorder}`}>
                    <table className="w-full border-collapse text-[11.5px]">
                      <thead>
                        <tr className={`${spec.tableHeadBg} ${spec.tableHeadText} border-b-2 ${spec.tableHeadBorder}`}>
                          <th className="py-1.5 px-2 text-center w-9 font-bold">#</th>
                          <th className="py-1.5 px-2.5 text-start font-bold">
                            البيان والمواصفات / Item Title
                          </th>
                          <th className="py-1.5 px-2 text-center w-14 font-bold">الكمية / Qty</th>
                          <th className="py-1.5 px-2 text-end w-22 font-bold">الوحدة / U.Price</th>
                          {taxRate > 0 && (
                            <th className="py-1.5 px-2 text-end w-20 font-bold">VAT {taxRate}%</th>
                          )}
                          <th className="py-1.5 px-2 text-end w-24 font-bold">الإجمالي / T.Price</th>
                        </tr>
                      </thead>
                      <tbody className={`divide-y ${spec.tableBorder}`}>
                        {invoice.items.map((item, idx) => {
                          const lineBase = item.qty * item.unitPrice;
                          const lineVat = taxRate > 0 ? (lineBase * taxRate) / 100 : 0;
                          const lineTotal = lineBase + lineVat;
                          return (
                            <tr
                              key={idx}
                              className={idx % 2 === 1 ? spec.tableStripeBg : 'bg-white'}
                            >
                              <td className="py-1.5 px-2 text-center align-top font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                                {String(idx + 1).padStart(2, '0')}
                              </td>
                              <td className="py-1.5 px-2.5 align-top font-semibold text-slate-900 leading-snug whitespace-normal break-words">
                                {item.description}
                              </td>
                              <td className="py-1.5 px-2 text-center align-top font-mono font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                                {item.qty}
                              </td>
                              <td className="py-1.5 px-2 text-end align-top font-mono text-slate-700 tabular-nums whitespace-nowrap">
                                {formatOMR(item.unitPrice)}
                              </td>
                              {taxRate > 0 && (
                                <td className="py-1.5 px-2 text-end align-top font-mono text-slate-600 tabular-nums whitespace-nowrap">
                                  {lineVat.toFixed(3)}
                                </td>
                              )}
                              <td className="py-1.5 px-2 text-end align-top font-mono font-bold text-slate-950 tabular-nums whitespace-nowrap">
                                {formatOMR(lineTotal)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ),
                totals: (
                  <div className="space-y-2.5">
                    {/* English Amount in Words Strip */}
                    <div className={`rounded-lg border ${spec.metaBorder} ${spec.metaBg} px-3.5 py-2 flex items-center justify-between gap-3 text-xs`}>
                      <span className={`font-bold shrink-0 ${spec.metaLabel}`}>Amount in Words / المبلغ:</span>
                      <span dir="ltr" className="font-extrabold text-slate-900 text-left">
                        {amountInWordsEn}
                      </span>
                    </div>

                    {/* Bottom Financial Summary & Warranty Terms */}
                    <div className="grid grid-cols-12 gap-4 items-start">
                      {/* Terms, Warranty & Payment Info (Right 7 cols) */}
                      <div className="col-span-7 space-y-2.5 text-xs">
                        <div className={`rounded-xl border ${spec.warrantyBorder} ${spec.warrantyBg} p-3 space-y-1`}>
                          <div className="flex items-center justify-between gap-2">
                            <p className={`text-[11px] font-extrabold ${spec.warrantyTitle}`}>
                              شروط الضمان / Warranty Terms
                            </p>
                            <span className="text-[11px] font-bold text-slate-800">
                              المدة: {invoice.warrantyPeriod || 'حسب الاتفاق'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-700 leading-snug font-medium">
                            {INVOICE_WARRANTY_CLAUSE}
                          </p>
                          <p dir="ltr" className="text-[10px] text-slate-500 leading-snug text-left">
                            {INVOICE_WARRANTY_CLAUSE_EN}
                          </p>
                        </div>

                        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 space-y-1">
                          <p className="text-[11px] font-bold text-slate-900">
                            بيانات التحويل البنكي والملاحظات / Bank &amp; Notes
                          </p>
                          <p className="text-[11px] text-slate-600 leading-snug">
                            {invoice.notes ||
                              'شكراً لتعاملكم مع مركز التقنية الحديثة - صلالة / Thank you for choosing Modern Technology Center.'}
                          </p>
                          <p className="text-[10.5px] font-semibold text-slate-700 pt-0.5 flex flex-wrap items-center gap-2">
                            <span dir="ltr" className="font-mono">
                              Bank AC: {SHOP_INFO.bankAccountOab}
                            </span>
                            {accountLabel && (
                              <>
                                <span className="text-slate-300">·</span>
                                <span>{accountLabel}</span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      {/* Executive Totals Box (Left 5 cols) */}
                      <div className={`col-span-5 overflow-hidden rounded-xl border ${spec.totalBoxBorder} ${spec.totalBoxBg}`}>
                        <div className="p-3 space-y-1.5 text-xs">
                          <div className={`flex items-center justify-between ${spec.totalLabelText}`}>
                            <span>المجموع الفرعي / Subtotal</span>
                            <span className={`font-mono font-semibold tabular-nums ${spec.totalValueText}`}>
                              {formatOMR(computedSubtotal)}
                            </span>
                          </div>
                          {invoice.discount > 0 && (
                            <div className="flex items-center justify-between text-rose-700">
                              <span>الخصم / Discount</span>
                              <span className="font-mono font-semibold tabular-nums">
                                -{formatOMR(invoice.discount)}
                              </span>
                            </div>
                          )}
                          {effectiveTaxAmount > 0 && (
                            <div className={`flex items-center justify-between ${spec.totalLabelText}`}>
                              <span>الضريبة / VAT ({taxRate}%)</span>
                              <span className={`font-mono font-semibold tabular-nums ${spec.totalValueText}`}>
                                {formatOMR(effectiveTaxAmount)}
                              </span>
                            </div>
                          )}
                        </div>
                        <div className={`px-3.5 py-2.5 flex items-center justify-between ${spec.totalGrandBg}`}>
                          <div>
                            <p className={`text-[11px] font-bold ${spec.totalGrandText}`}>
                              الإجمالي المستحق
                            </p>
                            <p className={`text-[9.5px] uppercase tracking-wider opacity-80 ${spec.totalGrandText}`}>
                              GRAND TOTAL (OMR)
                            </p>
                          </div>
                          <span className={`font-mono text-lg font-black tabular-nums ${spec.totalGrandAmount}`}>
                            {formatOMR(effectiveTotalAmount)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ),
                signatures: (
                  <div className="print-avoid-break mt-4 pt-3 border-t border-slate-200">
                    <div className="grid grid-cols-2 gap-6 items-end text-xs text-slate-600">
                      <div className="space-y-1.5">
                        <p className="font-bold text-slate-800">
                          {isPurchaseDoc
                            ? 'توقيع المورد / Supplier Signature'
                            : 'توقيع العميل بالموافقة / Customer Signature'}
                        </p>
                        {effectiveCustomerSignature ? (
                          <div className="space-y-1">
                            <div className="min-h-[64px] border-b border-slate-400 px-2 py-1 flex items-end justify-start max-w-[230px]">
                              <SignatureImage
                                src={effectiveCustomerSignature}
                                alt={`توقيع ${effectiveCustomerSignedName}`}
                                className="block h-15 w-auto max-w-full object-contain"
                              />
                            </div>
                            <p className="text-[11px] font-bold text-slate-900">
                              {effectiveCustomerSignedName}
                            </p>
                            {linkedTicket && (
                              <p className="text-[10px] text-emerald-700 font-semibold">
                                موافقة إلكترونية · {linkedTicket.ticketCode}
                              </p>
                            )}
                          </div>
                        ) : (
                          <div className="pt-10">
                            <div className="w-52 border-b border-slate-400" />
                            <p className="mt-1 text-[10px] text-slate-400">الاسم والتوقيع / Name &amp; Signature</p>
                          </div>
                        )}
                      </div>

                      <div className="flex items-end justify-end gap-4">
                        {showStamp && <CompanyStamp size="md" />}
                        <div className="text-end space-y-1.5 min-w-[160px]">
                          <p className="font-bold text-slate-800">
                            {isPurchaseDoc ? 'توقيع المستلم / مسؤول المشتريات' : 'توقيع الفني / الموظف'}
                          </p>
                          {showElectronicSignature ? (
                            <ElectronicSignatureGraphic
                              src={effectiveStaffSignature}
                              signerName={effectiveStaffSignedName}
                              subtitle={
                                effectiveStaffSignedAt
                                  ? `توقيع إلكتروني · ${formatShortDate(effectiveStaffSignedAt)}`
                                  : 'توقيع إلكتروني'
                              }
                              align="end"
                            />
                          ) : (
                            <div className="pt-10">
                              <div className="mr-auto w-44 border-b border-slate-400" />
                              <p className="mt-1 text-[10px] text-slate-400">
                                {effectiveStaffSignedName}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <StationeryFooterBar />
                  </div>
                ),
              };

              return (
                <div
                  className={
                    spec.isFramedPage
                      ? `flex flex-1 flex-col justify-between gap-2.5 border-2 ${spec.frameColor} p-3 sm:p-4`
                      : 'flex flex-1 flex-col justify-between gap-2.5'
                  }
                >
                  {sectionOrder.map((key) => renderMovableSection(key, genericSections[key]))}
                </div>
              );
            })()}
          </div>
        </A4PreviewViewport>
      </div>
    </div>,
    document.body,
  );
};
