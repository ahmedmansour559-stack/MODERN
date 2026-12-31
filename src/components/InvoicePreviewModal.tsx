import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FileDown,
  FileSpreadsheet,
  Loader2,
  MessageCircle,
  Palette,
  Pencil,
  PenLine,
  Printer,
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
  amountToArabicOMR,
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
    setSignerName(
      invoice.staffSignedName ||
        linkedTicket?.assignedTechName ||
        actorName ||
        'إدارة المركز',
    );
    setCustomerSignerName(
      invoice.customerSignedName || linkedTicket?.customerSignedName || invoice.customerName || '',
    );
  }, [invoice?.id, invoice?.customerTaxNumber, linkedTicket?.assignedTechName, actorName]);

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

  const taxRate = Math.max(0, Number(invoice.taxPercent) || 0);
  const amountInWordsAr = amountToArabicOMR(invoice.totalAmount);
  const paidAmountDisplay =
    typeof paidAmountOverride === 'number'
      ? Math.max(0, paidAmountOverride)
      : invoice.status === 'paid'
        ? invoice.totalAmount
        : 0;
  const creditAmountDisplay = Math.max(0, Number((invoice.totalAmount - paidAmountDisplay).toFixed(3)));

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
          ? `فاتورة ${invoice.invoiceCode} — ${SHOP_INFO.fullTitle}\nالإجمالي: ${formatOMR(invoice.totalAmount)}`
          : [
              `مرحباً ${invoice.customerName}،`,
              `فاتورة رقم ${invoice.invoiceCode} من ${SHOP_INFO.fullTitle}`,
              itemsLines,
              `الإجمالي: ${formatOMR(invoice.totalAmount)}`,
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
  // SIGNATURE OFFICIAL MTC INVOICE (faithful, polished edition of user's design)
  // =========================================================================
  const renderMtcSignatureInvoice = () => (
    <div className="flex flex-1 flex-col justify-between">
      <div className="space-y-3">
        {/* Clean White Stationery Letterhead (zero top margin, compact height for larger items area) */}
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
              {isPurchaseDoc ? 'PURCHASE INVOICE' : 'INVOICE'}
            </p>
            <div className="mx-auto mt-1.5 h-[2px] w-18 bg-gradient-to-l from-[#0E4B8A] to-[#991B1B]" />
          </div>
        </div>

        {/* Compact Single-Line Two-Column Metadata Grid (each field strictly on 1 crisp row with ultra-light shading) */}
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

        {/* Clean Horizontal-Ruled Open Corporate Table (exact style of user's invoice) */}
        <div className="pt-1">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-t-[2px] border-b-[1.5px] border-[#0E4B8A] bg-slate-50/70 text-slate-950">
                <th className="py-2.5 px-2.5 text-center w-12 font-extrabold font-mono">NO.</th>
                <th className="py-2.5 px-3 text-start font-extrabold">
                  Item Title / البيان والمواصفات
                </th>
                <th className="py-2.5 px-2.5 text-center w-16 font-extrabold font-mono">Qty</th>
                <th className="py-2.5 px-2.5 text-end w-24 font-extrabold font-mono">U.Price</th>
                <th className="py-2.5 px-2.5 text-end w-24 font-extrabold font-mono">
                  {taxRate > 0 ? `VAT ${taxRate}%` : 'VAT'}
                </th>
                <th className="py-2.5 px-2.5 text-end w-28 font-extrabold font-mono">T.Price</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 border-b border-slate-300">
              {invoice.items.map((item, idx) => {
                const lineBase = item.qty * item.unitPrice;
                const lineVat = taxRate > 0 ? (lineBase * taxRate) / 100 : 0;
                const lineTotal = lineBase + lineVat;
                return (
                  <tr key={idx} className="bg-white">
                    <td className="py-3 px-2.5 text-center font-mono text-slate-600 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-3 font-semibold text-slate-900 leading-relaxed">
                      {item.description}
                    </td>
                    <td className="py-3 px-2.5 text-center font-mono font-semibold text-slate-800 tabular-nums">
                      {item.qty}
                    </td>
                    <td className="py-3 px-2.5 text-end font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {item.unitPrice.toFixed(3)}
                    </td>
                    <td className="py-3 px-2.5 text-end font-mono text-slate-600 tabular-nums whitespace-nowrap">
                      {lineVat.toFixed(3)}
                    </td>
                    <td className="py-3 px-2.5 text-end font-mono font-bold text-slate-950 tabular-nums whitespace-nowrap">
                      {lineTotal.toFixed(3)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Amount in Arabic Words ("Due" + التفقيط) + Ruled Totals Block */}
        <div className="grid grid-cols-12 gap-5 items-end pt-4">
          {/* Arabic Amount in Words + Warranty */}
          <div className="col-span-7 space-y-3 text-xs">
            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-stone-50/90 px-3.5 py-2.5">
              <span className="shrink-0 rounded-xs bg-stone-200 px-2.5 py-1 text-[11px] font-black text-[#0E4B8A]">
                {invoice.status === 'paid' ? 'Paid / مدفوع' : 'Due / المستحق'}
              </span>
              <p className="text-[13px] font-black text-[#0E3F73] leading-snug">
                {amountInWordsAr}
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-[#0E4B8A]">شروط الضمان / Warranty</span>
                <span className="font-semibold text-slate-700">
                  {invoice.warrantyPeriod || 'حسب الاتفاق'}
                </span>
              </div>
              <p className="text-[10.5px] text-slate-600 leading-relaxed">{INVOICE_WARRANTY_CLAUSE}</p>
              {invoice.notes && (
                <p className="text-[10.5px] text-slate-500 pt-0.5">ملاحظة: {invoice.notes}</p>
              )}
            </div>
          </div>

          {/* Clean Double-Ruled Financial Summary Table */}
          <div className="col-span-5 text-xs">
            <div className="border-t-[1.5px] border-[#0E4B8A] divide-y divide-slate-200">
              <div className="flex items-center justify-between py-1.5 px-2">
                <span className="font-mono text-slate-600">Subtotal / الفرعي</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatOMR(invoice.subtotal)}
                </span>
              </div>
              {invoice.taxAmount > 0 && (
                <div className="flex items-center justify-between py-1.5 px-2">
                  <span className="font-mono text-slate-600">VAT ({taxRate}%)</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatOMR(invoice.taxAmount)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between py-1.5 px-2">
                <span className="font-mono text-slate-600">Discount / الخصم</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatOMR(invoice.discount || 0)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 px-2">
                <span className="font-mono text-slate-600">Paid / المدفوع</span>
                <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                  {formatOMR(paidAmountDisplay)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 px-2">
                <span className="font-mono text-slate-600">Credit / المتبقي</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatOMR(creditAmountDisplay)}
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5 px-2.5 bg-slate-100/90 border-t-[1.5px] border-b-[2.5px] border-[#0E4B8A]">
                <span className="font-extrabold text-[#0E4B8A] text-sm">TOTAL / الإجمالي</span>
                <span className="font-mono text-base font-black text-slate-950 tabular-nums">
                  {formatOMR(invoice.totalAmount)}
                </span>
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* Bottom Signatures: Seller's Signature + Stamp Side-by-Side | Customer Approval Signature */}
      <div className="print-avoid-break mt-6 pt-4 border-t border-slate-200">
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
                <div className="min-h-[68px] border-b border-slate-400 px-2 py-1 flex items-end justify-start max-w-[230px]">
                  <SignatureImage
                    src={effectiveCustomerSignature}
                    alt={`توقيع ${effectiveCustomerSignedName}`}
                    className="block h-16 w-auto max-w-full object-contain"
                  />
                </div>
                <p className="text-[11px] font-bold text-slate-900">
                  {effectiveCustomerSignedName}
                </p>
                <p className="text-[10px] text-emerald-700 font-semibold">
                  موافقة وتوقيع إلكتروني معتمد
                  {linkedTicket ? ` · ${linkedTicket.ticketCode}` : ''}
                </p>
              </div>
            ) : (
              <div className="pt-12">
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
                      ? `توقيع إلكتروني معتمد · ${formatShortDate(effectiveStaffSignedAt)}`
                      : 'توقيع إلكتروني معتمد'
                  }
                  align="end"
                />
              ) : (
                <div className="pt-12">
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
    </div>
  );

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
                  {isPurchaseDoc ? 'فاتورة مشتريات رسمية' : 'فاتورة مبيعات وصيانة رسمية'}
                </span>
                <span className={`text-[11px] font-semibold tracking-widest uppercase opacity-75 ${spec.headerSubText}`}>
                  {isPurchaseDoc ? 'OFFICIAL PURCHASE INVOICE' : 'OFFICIAL INVOICE'}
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
                {isPurchaseDoc ? 'فاتورة مشتريات رسمية معتمدة' : 'فاتورة بيع رسمية معتمدة'}
              </p>
              <div className={`mt-2.5 inline-flex items-center gap-3 rounded-lg px-3.5 py-2 ${spec.docCodeBg} ${spec.docCodeText}`}>
                <span className="font-mono text-sm font-black tracking-wide">
                  {invoice.invoiceCode}
                </span>
                <span className="opacity-40">|</span>
                <span className="text-xs font-bold tabular-nums">
                  {formatOMR(invoice.totalAmount)}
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
                {isPurchaseDoc ? 'فاتورة مشتريات رسمية' : 'فاتورة بيع رسمية'}
              </span>
              <span className="text-[11px] font-semibold tracking-[0.18em] uppercase text-neutral-400">
                {isPurchaseDoc ? 'PURCHASE INVOICE' : 'COMMERCIAL INVOICE'}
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
                ? 'فاتورة مشتريات معتمدة · OFFICIAL PURCHASE INVOICE'
                : 'فاتورة مبيعات وصيانة معتمدة · OFFICIAL TAX / SALES INVOICE'}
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
                        ? 'معاينة وطباعة فاتورة المشتريات — 10 تصاميم احترافية معتمدة'
                        : 'معاينة وطباعة الفاتورة — 10 تصاميم احترافية معتمدة'}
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
                  exportSalesInvoiceToExcel({ ...invoice, templateId });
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

        {/* Actual Printable A4 Invoice Surface (210mm × 297mm) with Mobile Fit/Zoom Preview */}
        <A4PreviewViewport
          titleHint={`معاينة الفاتورة (${invoice.customerName}) · ${invoice.items.length} صنف`}
        >
          <div
            id="printable-invoice"
            className="a4-sheet bg-white text-slate-900 rounded-sm border border-slate-300 shadow-lg pt-0 px-5 pb-5 sm:pt-0 sm:px-[8mm] sm:pb-[8mm]"
          >
            {spec.layout === 'mtc_signature' ? (
              renderMtcSignatureInvoice()
            ) : (
              <div
                className={
                  spec.isFramedPage
                    ? `flex flex-1 flex-col justify-between border-2 ${spec.frameColor} p-4 sm:p-5`
                    : 'flex flex-1 flex-col justify-between'
                }
              >
                <div className="space-y-5">
                  {/* Architectural Letterhead */}
                  {renderLetterhead()}

                  {/* Structured Bill-To & Invoice Metadata Grid */}
                  <div className={`grid grid-cols-12 rounded-xl border ${spec.metaBorder} ${spec.metaBg} overflow-hidden text-xs`}>
                    {/* Customer Details (Right 6 cols) */}
                    <div className={`col-span-6 p-4 border-l ${spec.metaBorder} space-y-1`}>
                      <p className={`text-[10.5px] font-extrabold tracking-wide uppercase ${spec.metaLabel}`}>
                        {isPurchaseDoc ? 'بيانات المورد · SUPPLIER' : 'فاتورة إلى العميل · BILL TO'}
                      </p>
                      <p className="text-[15px] font-black text-slate-950 leading-snug pt-0.5">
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
                      <p className="text-[11px] text-slate-500 pt-1">
                        المرجع / Ref:{' '}
                        <strong className="text-slate-800">{referenceLabel}</strong>
                      </p>
                    </div>

                    {/* Invoice Structured Ledger Specs (Left 6 cols) */}
                    <div className="col-span-6 p-4 grid grid-cols-2 gap-x-4 gap-y-2">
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

                  {/* Precision Corporate Line Items Ledger */}
                  <div className={`overflow-hidden rounded-lg border ${spec.tableBorder}`}>
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className={`${spec.tableHeadBg} ${spec.tableHeadText} border-b-2 ${spec.tableHeadBorder}`}>
                          <th className="py-3 px-2.5 text-center w-10 font-bold">#</th>
                          <th className="py-3 px-3 text-start font-bold">
                            البيان والمواصفات / Item Title
                          </th>
                          <th className="py-3 px-2.5 text-center w-16 font-bold">الكمية / Qty</th>
                          <th className="py-3 px-2.5 text-end w-24 font-bold">الوحدة / U.Price</th>
                          {taxRate > 0 && (
                            <th className="py-3 px-2.5 text-end w-20 font-bold">VAT {taxRate}%</th>
                          )}
                          <th className="py-3 px-2.5 text-end w-28 font-bold">الإجمالي / T.Price</th>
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
                              <td className="py-3 px-2.5 text-center font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                                {String(idx + 1).padStart(2, '0')}
                              </td>
                              <td className="py-3 px-3 font-semibold text-slate-900 leading-relaxed">
                                {item.description}
                              </td>
                              <td className="py-3 px-2.5 text-center font-mono font-semibold text-slate-800 tabular-nums">
                                {item.qty}
                              </td>
                              <td className="py-3 px-2.5 text-end font-mono text-slate-700 tabular-nums whitespace-nowrap">
                                {formatOMR(item.unitPrice)}
                              </td>
                              {taxRate > 0 && (
                                <td className="py-3 px-2.5 text-end font-mono text-slate-600 tabular-nums whitespace-nowrap">
                                  {lineVat.toFixed(3)}
                                </td>
                              )}
                              <td className="py-3 px-2.5 text-end font-mono font-bold text-slate-950 tabular-nums whitespace-nowrap">
                                {formatOMR(lineTotal)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Amount in Arabic Words Strip */}
                  <div className={`rounded-lg border ${spec.metaBorder} ${spec.metaBg} px-4 py-2 flex items-center justify-between gap-3 text-xs`}>
                    <span className={`font-bold shrink-0 ${spec.metaLabel}`}>المبلغ كتابةً:</span>
                    <span className="font-black text-slate-900">{amountInWordsAr}</span>
                  </div>

                  {/* Bottom Financial Summary & Warranty Terms */}
                  <div className="grid grid-cols-12 gap-5 items-start">
                    {/* Terms, Warranty & Payment Info (Right 7 cols) */}
                    <div className="col-span-7 space-y-3 text-xs">
                      <div className={`rounded-xl border ${spec.warrantyBorder} ${spec.warrantyBg} p-3.5 space-y-1.5`}>
                        <div className="flex items-center justify-between gap-2">
                          <p className={`text-[11px] font-extrabold ${spec.warrantyTitle}`}>
                            شروط الضمان / Warranty Terms
                          </p>
                          <span className="text-[11px] font-bold text-slate-800">
                            المدة: {invoice.warrantyPeriod || 'حسب الاتفاق'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-700 leading-relaxed font-medium">
                          {INVOICE_WARRANTY_CLAUSE}
                        </p>
                        <p dir="ltr" className="text-[10px] text-slate-500 leading-relaxed text-left">
                          {INVOICE_WARRANTY_CLAUSE_EN}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 space-y-1">
                        <p className="text-[11px] font-bold text-slate-900">
                          بيانات التحويل البنكي والملاحظات / Bank &amp; Notes
                        </p>
                        <p className="text-[11px] text-slate-600 leading-relaxed">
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
                      <div className="p-3.5 space-y-2 text-xs">
                        <div className={`flex items-center justify-between ${spec.totalLabelText}`}>
                          <span>المجموع الفرعي / Subtotal</span>
                          <span className={`font-mono font-semibold tabular-nums ${spec.totalValueText}`}>
                            {formatOMR(invoice.subtotal)}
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
                        {invoice.taxAmount > 0 && (
                          <div className={`flex items-center justify-between ${spec.totalLabelText}`}>
                            <span>الضريبة / VAT ({invoice.taxPercent}%)</span>
                            <span className={`font-mono font-semibold tabular-nums ${spec.totalValueText}`}>
                              {formatOMR(invoice.taxAmount)}
                            </span>
                          </div>
                        )}
                      </div>
                      <div className={`px-4 py-3 flex items-center justify-between ${spec.totalGrandBg}`}>
                        <div>
                          <p className={`text-[11px] font-bold ${spec.totalGrandText}`}>
                            الإجمالي المستحق
                          </p>
                          <p className={`text-[9.5px] uppercase tracking-wider opacity-80 ${spec.totalGrandText}`}>
                            GRAND TOTAL (OMR)
                          </p>
                        </div>
                        <span className={`font-mono text-lg font-black tabular-nums ${spec.totalGrandAmount}`}>
                          {formatOMR(invoice.totalAmount)}
                        </span>
                      </div>
                    </div>
                  </div>

                </div>

                {/* A4 Bottom Footer: Customer Approval Signature | Technician Signature + Official Circular Stamp ALWAYS Side-by-Side */}
                <div className="print-avoid-break mt-6 pt-4 border-t border-slate-200">
                  <div className="grid grid-cols-2 gap-6 items-end text-xs text-slate-600">
                    <div className="space-y-1.5">
                      <p className="font-bold text-slate-800">
                        {isPurchaseDoc
                          ? 'توقيع المورد / Supplier Signature'
                          : 'توقيع العميل بالموافقة / Customer Signature'}
                      </p>
                      {effectiveCustomerSignature ? (
                        <div className="space-y-1">
                          <div className="min-h-[68px] border-b border-slate-400 px-2 py-1 flex items-end justify-start max-w-[230px]">
                            <SignatureImage
                              src={effectiveCustomerSignature}
                              alt={`توقيع ${effectiveCustomerSignedName}`}
                              className="block h-16 w-auto max-w-full object-contain"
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
                        <div className="pt-12">
                          <div className="w-52 border-b border-slate-400" />
                          <p className="mt-1 text-[10px] text-slate-400">الاسم والتوقيع / Name &amp; Signature</p>
                        </div>
                      )}
                    </div>

                    <div className="flex items-end justify-end gap-4">
                      {showStamp && <CompanyStamp size="md" />}
                      <div className="text-end space-y-1.5 min-w-[160px]">
                        <p className="font-bold text-slate-800">
                          {isPurchaseDoc ? 'توقيع المستلم / مسؤول المشتريات' : 'توقيع الفني / الموظف المعتمد'}
                        </p>
                        {showElectronicSignature ? (
                          <ElectronicSignatureGraphic
                            src={effectiveStaffSignature}
                            signerName={effectiveStaffSignedName}
                            subtitle={
                              effectiveStaffSignedAt
                                ? `توقيع إلكتروني معتمد · ${formatShortDate(effectiveStaffSignedAt)}`
                                : 'توقيع إلكتروني معتمد'
                            }
                            align="end"
                          />
                        ) : (
                          <div className="pt-12">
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
              </div>
            )}
          </div>
        </A4PreviewViewport>
      </div>
    </div>,
    document.body,
  );
};
