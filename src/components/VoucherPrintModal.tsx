import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, MessageCircle, Palette, Printer, X } from 'lucide-react';
import { SHOP_INFO } from '../data/catalog';
import { sharePdfToWhatsApp } from '../lib/pdfShare';
import { printDocumentReliably } from '../lib/printDocument';
import {
  formatOMR,
  formatShortDate,
  getExpenseDetails,
  TREASURY_ACCOUNT_LABELS,
  type CustomerReceiptRecord,
  type ExpenseRecord,
} from '../types';
import { A4PreviewViewport } from './A4PreviewViewport';
import { CompanyStamp } from './CompanyStamp';
import { ElectronicSignatureGraphic } from './SignatureImage';
import {
  amountToArabicOMR,
  MtcBrandCrest,
  MtcCircuitLogo,
  StationeryFooterBar,
} from './DocumentStationery';

export type PaymentVoucherDesignId = 'classic' | 'modern' | 'executive';

const PAYMENT_VOUCHER_DESIGNS: {
  id: PaymentVoucherDesignId;
  label: string;
  swatch: string;
}[] = [
  { id: 'classic', label: '1. رسمي كلاسيكي', swatch: 'bg-[#0E4B8A]' },
  { id: 'modern', label: '2. حديث ومختصر', swatch: 'bg-slate-800' },
  { id: 'executive', label: '3. مؤسسي ثنائي اللون', swatch: 'bg-rose-800' },
];

export type PrintableVoucher =
  | { kind: 'payment'; record: ExpenseRecord }
  | { kind: 'receipt'; record: CustomerReceiptRecord; initialShowStamp?: boolean };

interface VoucherPrintModalProps {
  voucher: PrintableVoucher | null;
  approvedStaffSignature?: string;
  onClose: () => void;
}

export const VoucherPrintModal: React.FC<VoucherPrintModalProps> = ({
  voucher,
  approvedStaffSignature = '',
  onClose,
}) => {
  const [designId, setDesignId] = useState<PaymentVoucherDesignId>(() => {
    try {
      const saved = localStorage.getItem('mtc_payment_voucher_design_v1') as PaymentVoucherDesignId | null;
      if (saved === 'classic' || saved === 'modern' || saved === 'executive') return saved;
    } catch {
      // ignore storage errors
    }
    return 'classic';
  });

  const [showStamp, setShowStamp] = useState<boolean>(true);
  const [showElectronicSignature, setShowElectronicSignature] = useState<boolean>(true);
  const [printingDoc, setPrintingDoc] = useState<boolean>(false);
  const [sharingPdf, setSharingPdf] = useState<boolean>(false);

  useEffect(() => {
    if (!voucher) return;
    if (voucher.kind === 'receipt' && typeof voucher.initialShowStamp === 'boolean') {
      setShowStamp(voucher.initialShowStamp);
      setShowElectronicSignature(voucher.initialShowStamp);
    } else {
      setShowStamp(true);
      setShowElectronicSignature(true);
    }
  }, [voucher]);

  useEffect(() => {
    if (!voucher) return;
    document.body.classList.add('has-print-modal');
    return () => {
      document.body.classList.remove('has-print-modal');
    };
  }, [Boolean(voucher)]);

  if (!voucher) return null;

  const handleSelectDesign = (id: PaymentVoucherDesignId) => {
    setDesignId(id);
    try {
      localStorage.setItem('mtc_payment_voucher_design_v1', id);
    } catch {
      // ignore storage errors
    }
  };

  const voucherCode =
    voucher.kind === 'payment'
      ? voucher.record.voucherCode || `PAY-${voucher.record.id.slice(0, 6).toUpperCase()}`
      : voucher.record.receiptCode;

  const handlePrint = async () => {
    setPrintingDoc(true);
    try {
      await printDocumentReliably({
        elementId: 'printable-receipt',
        fileName: `${voucherCode}.pdf`,
        title: voucher.kind === 'payment' ? `سند صرف ${voucherCode}` : `سند قبض ${voucherCode}`,
      });
    } finally {
      setPrintingDoc(false);
    }
  };

  const handleSharePdf = async () => {
    setSharingPdf(true);
    try {
      const phone = voucher.kind === 'receipt' ? voucher.record.customerPhone : '';
      const caption =
        voucher.kind === 'receipt'
          ? `سند قبض رقم ${voucherCode} للعميل ${voucher.record.customerName} بقيمة ${formatOMR(voucher.record.amount)} — ${SHOP_INFO.fullTitle}`
          : `سند صرف رقم ${voucherCode} بقيمة ${formatOMR(voucher.record.amount)} — ${SHOP_INFO.fullTitle}`;
      await sharePdfToWhatsApp({
        elementId: 'printable-receipt',
        fileName: `${voucherCode}.pdf`,
        phone,
        caption,
      });
    } finally {
      setSharingPdf(false);
    }
  };

  // =========================================================================
  // PAYMENT VOUCHER (سند صرف) — 3 PROFESSIONAL PRINT TEMPLATES
  // =========================================================================
  const renderPaymentVoucher = (exp: ExpenseRecord) => {
    const code = exp.voucherCode || `PAY-${exp.id.slice(0, 6).toUpperCase()}`;
    const det = getExpenseDetails(exp);
    const accountLabel = TREASURY_ACCOUNT_LABELS[exp.paymentAccount || 'cash'].ar;
    const dateText = det.expenseDate || formatShortDate(exp.createdAt);
    const amountWords = amountToArabicOMR(exp.amount);
    const payeeLabel =
      exp.isSupplierPayment && exp.supplierName
        ? exp.supplierName
        : det.beneficiary || exp.title;

    // DESIGN 1: CLASSIC OFFICIAL MTC STATIONERY
    if (designId === 'classic') {
      return (
        <div className="border-2 border-[#0E4B8A]/80 rounded-lg p-6 bg-white space-y-5 text-slate-900">
          {/* Official Header */}
          <div className="flex items-start justify-between gap-4 pb-4 border-b-2 border-[#0E4B8A]">
            <div className="space-y-1">
              <div className="flex items-center gap-3">
                <MtcCircuitLogo
                  stroke="#1E293B"
                  accent="#0E4B8A"
                  bg="#FFFFFF"
                  textColor="#0E4B8A"
                  width={90}
                />
                <div>
                  <h1 className="text-xl font-black text-[#0E4B8A] leading-tight">
                    {SHOP_INFO.legalNameAr}
                  </h1>
                  <p dir="ltr" className="text-xs font-extrabold tracking-wider uppercase text-[#8B1D1D] text-right">
                    {SHOP_INFO.legalNameEn}
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-slate-600 font-semibold">
                {SHOP_INFO.addressAr} · {SHOP_INFO.crLabelAr} · VAT: {SHOP_INFO.vatNumber}
              </p>
              <p dir="ltr" className="text-[11px] font-mono text-slate-700 text-right tabular-nums">
                TEL: {SHOP_INFO.phonesLine} | Email: {SHOP_INFO.email}
              </p>
            </div>

            <div className="text-center shrink-0 rounded-lg border-2 border-rose-800 bg-rose-50/70 px-4 py-2.5">
              <p className="text-lg font-black text-rose-900 leading-tight">سند صرف</p>
              <p dir="ltr" className="text-[11px] font-extrabold tracking-[0.16em] text-rose-800 uppercase">
                PAYMENT VOUCHER
              </p>
              <p dir="ltr" className="mt-1 font-mono text-xs font-black text-slate-900">
                {code}
              </p>
            </div>
          </div>

          {/* Key Metadata Strip */}
          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="block text-[10.5px] font-bold text-slate-500">التاريخ / Date</span>
              <strong className="text-slate-900 tabular-nums">{dateText}</strong>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="block text-[10.5px] font-bold text-slate-500">حساب الصرف / Account</span>
              <strong className="text-slate-900">{accountLabel}</strong>
            </div>
            <div className="rounded-lg border border-rose-300 bg-rose-50/80 px-3 py-2 text-center">
              <span className="block text-[10.5px] font-bold text-rose-700">المبلغ / Amount</span>
              <strong className="font-mono text-base font-black text-rose-950 tabular-nums">
                {formatOMR(exp.amount)}
              </strong>
            </div>
          </div>

          {/* Formal Voucher Lines */}
          <div className="rounded-lg border border-slate-300 divide-y divide-slate-200 text-sm">
            <div className="grid grid-cols-12 px-4 py-2.5">
              <span className="col-span-4 font-bold text-slate-600">
                {exp.isSupplierPayment ? 'اصرفوا للمورد / Pay to Supplier:' : 'اصرفوا لأمر / Paid To:'}
              </span>
              <span className="col-span-8 font-black text-slate-950">{payeeLabel}</span>
            </div>
            <div className="grid grid-cols-12 px-4 py-2.5 bg-slate-50/60">
              <span className="col-span-4 font-bold text-slate-600">بند المصروف / Account Head:</span>
              <span className="col-span-8 font-bold text-rose-900">
                {exp.category}
                {exp.isSupplierPayment ? ' (سداد مديونية مورد)' : ''}
              </span>
            </div>
            <div className="grid grid-cols-12 px-4 py-2.5">
              <span className="col-span-4 font-bold text-slate-600">مبلغ وقدره / Sum Of:</span>
              <span className="col-span-8 font-extrabold text-[#0E4B8A]">{amountWords}</span>
            </div>
            <div className="grid grid-cols-12 px-4 py-2.5 bg-slate-50/60">
              <span className="col-span-4 font-bold text-slate-600">وذلك عن / Description:</span>
              <span className="col-span-8 font-semibold text-slate-800">
                {exp.title}
                {det.cleanNotes ? ` — ${det.cleanNotes}` : ''}
              </span>
            </div>
            {(det.referenceNumber || det.taxAmount > 0 || det.taxNumber) && (
              <div className="grid grid-cols-12 px-4 py-2 text-xs bg-sky-50/40">
                <span className="col-span-4 font-bold text-slate-600">تفاصيل الفاتورة / Ref & VAT:</span>
                <span className="col-span-8 font-bold text-slate-900 flex flex-wrap gap-x-4 gap-y-1">
                  {det.referenceNumber && (
                    <span>رقم الفاتورة/المعاملة: <strong className="font-mono text-sky-900">{det.referenceNumber}</strong></span>
                  )}
                  {det.taxAmount > 0 && (
                    <span>ضريبة VAT: <strong className="font-mono text-emerald-800">{formatOMR(det.taxAmount)}</strong></span>
                  )}
                  {det.taxNumber && (
                    <span>الرقم الضريبي: <strong className="font-mono">{det.taxNumber}</strong></span>
                  )}
                </span>
              </div>
            )}
          </div>

          {/* Signatures + Optional Stamp */}
          <div className="pt-4 grid grid-cols-3 gap-4 items-end text-xs">
            <div className="text-center space-y-2">
              <p className="font-bold text-slate-700">المحاسب / المُصدر</p>
              {showElectronicSignature ? (
                <ElectronicSignatureGraphic
                  src={approvedStaffSignature}
                  signerName={exp.createdByName || 'الإدارة'}
                  align="center"
                  compact
                />
              ) : (
                <div className="pt-8">
                  <div className="border-b border-slate-400 mx-4" />
                  <p className="mt-1 text-[10.5px] text-slate-500">{exp.createdByName}</p>
                </div>
              )}
            </div>
            <div className="flex flex-col items-center justify-end">
              {showStamp ? (
                <CompanyStamp size="sm" />
              ) : (
                <div className="space-y-8 w-full text-center">
                  <p className="font-bold text-slate-700">اعتماد الإدارة</p>
                  <div>
                    <div className="border-b border-slate-400 mx-4" />
                    <p className="mt-1 text-[10.5px] text-slate-400">التوقيع</p>
                  </div>
                </div>
              )}
            </div>
            <div className="text-center space-y-8">
              <p className="font-bold text-slate-700">توقيع المستلم / Receiver</p>
              <div>
                <div className="border-b border-slate-400 mx-4" />
                <p className="mt-1 text-[10.5px] text-slate-500">الاسم والتوقيع</p>
              </div>
            </div>
          </div>

          <StationeryFooterBar />
        </div>
      );
    }

    // DESIGN 2: MODERN COMPACT MINIMAL
    if (designId === 'modern') {
      return (
        <div className="border border-slate-300 rounded-xl p-5 bg-white space-y-4 text-slate-900">
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2.5">
              <MtcBrandCrest bg="#0F172A" stroke="#38BDF8" text="#FFFFFF" size={44} />
              <div>
                <h1 className="text-base font-black text-slate-950">{SHOP_INFO.legalNameAr}</h1>
                <p className="text-[10.5px] text-slate-500">
                  {SHOP_INFO.addressAr} · {SHOP_INFO.crLabelAr} · <span dir="ltr" className="font-mono">{SHOP_INFO.phonesLine}</span>
                </p>
              </div>
            </div>
            <div className="text-left" dir="ltr">
              <span className="inline-block rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-black text-white tracking-wider">
                PAYMENT VOUCHER · سند صرف
              </span>
              <p className="mt-1 font-mono text-xs font-bold text-slate-700">{code}</p>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-3 items-center rounded-xl bg-slate-50 border border-slate-200 p-3.5">
            <div className="col-span-8 space-y-1 text-xs">
              <p className="text-slate-500 font-semibold">
                المستفيد / البيان:{' '}
                <strong className="text-sm font-black text-slate-950">{payeeLabel}</strong>
              </p>
              <p className="text-slate-600">
                البند: <strong className="text-slate-900">{exp.category}</strong> · الحساب:{' '}
                <strong className="text-slate-900">{accountLabel}</strong> · التاريخ:{' '}
                <strong className="tabular-nums text-slate-900">{dateText}</strong>
              </p>
              {(det.referenceNumber || det.taxAmount > 0 || det.taxNumber) && (
                <p className="text-slate-700 font-semibold">
                  {det.referenceNumber ? `رقم الفاتورة/المعاملة: ${det.referenceNumber}` : ''}
                  {det.referenceNumber && det.taxAmount > 0 ? ' · ' : ''}
                  {det.taxAmount > 0 ? `ضريبة VAT: ${formatOMR(det.taxAmount)}` : ''}
                  {det.taxNumber ? ` · ضريبي: ${det.taxNumber}` : ''}
                </p>
              )}
              {det.cleanNotes && <p className="text-slate-600">ملاحظات: {det.cleanNotes}</p>}
            </div>
            <div className="col-span-4 rounded-lg bg-rose-700 text-white p-3 text-center">
              <span className="block text-[10px] text-rose-100 font-bold">المبلغ المصروف</span>
              <strong className="font-mono text-lg font-black tabular-nums">
                {formatOMR(exp.amount)}
              </strong>
            </div>
          </div>

          <div className="rounded-lg border border-dashed border-slate-300 px-3.5 py-2 text-xs flex items-center justify-between gap-2">
            <span className="font-bold text-slate-500">المبلغ كتابةً:</span>
            <span className="font-extrabold text-slate-900">{amountWords}</span>
          </div>

          <div className="flex items-end justify-between gap-4 pt-3 border-t border-slate-200 text-xs">
            <div className="space-y-6 min-w-[150px]">
              <p className="font-bold text-slate-700">توقيع المستلم</p>
              <div className="border-b border-slate-400" />
            </div>
            {showStamp && <CompanyStamp size="sm" />}
            <div className="space-y-1.5 min-w-[160px] text-end">
              <p className="font-bold text-slate-700">أمين الصندوق / المحاسب</p>
              {showElectronicSignature ? (
                <ElectronicSignatureGraphic
                  src={approvedStaffSignature}
                  signerName={exp.createdByName || 'الإدارة'}
                  align="end"
                  compact
                />
              ) : (
                <div className="pt-6">
                  <div className="border-b border-slate-400" />
                  <p className="mt-1 text-[10.5px] text-slate-500">{exp.createdByName}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    // DESIGN 3: EXECUTIVE CRIMSON & SLATE BANNER
    return (
      <div className="overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-900">
        {/* Top Crimson-Slate Executive Banner */}
        <div className="bg-slate-900 text-white">
          <div className="h-2 w-full bg-rose-700" />
          <div className="px-6 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <MtcBrandCrest bg="#881337" stroke="#FDA4AF" text="#FFFFFF" size={50} />
              <div>
                <h1 className="text-lg font-black leading-tight">{SHOP_INFO.legalNameAr}</h1>
                <p dir="ltr" className="text-[11px] font-bold tracking-widest uppercase text-rose-200 text-right">
                  {SHOP_INFO.legalNameEn}
                </p>
                <p className="text-[10px] text-slate-300 mt-0.5">
                  {SHOP_INFO.crLabelAr} · VAT: {SHOP_INFO.vatNumber} · {SHOP_INFO.addressAr}
                </p>
              </div>
            </div>
            <div className="text-left shrink-0" dir="ltr">
              <p className="text-[10px] font-extrabold tracking-[0.2em] uppercase text-rose-300">
                OFFICIAL DISBURSEMENT
              </p>
              <p className="text-xl font-black tracking-tight">PAYMENT VOUCHER</p>
              <p dir="rtl" className="text-xs font-bold text-slate-200 text-left">
                سند صرف مالي رسمي
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-4">
          <div className="grid grid-cols-12 gap-3 text-xs">
            <div className="col-span-4 rounded-lg border border-slate-200 p-3 space-y-0.5">
              <span className="text-[10px] font-bold text-slate-500">رقم السند / Voucher No</span>
              <p dir="ltr" className="font-mono text-sm font-black text-slate-950 text-right">
                {code}
              </p>
            </div>
            <div className="col-span-4 rounded-lg border border-slate-200 p-3 space-y-0.5">
              <span className="text-[10px] font-bold text-slate-500">التاريخ والحساب / Date & Account</span>
              <p className="font-bold text-slate-900 tabular-nums">
                {dateText} · {accountLabel}
              </p>
            </div>
            <div className="col-span-4 rounded-lg border-2 border-rose-700 bg-rose-50 p-3 text-center">
              <span className="text-[10px] font-bold text-rose-700">الإجمالي المصروف / Total</span>
              <p className="font-mono text-base font-black text-rose-950 tabular-nums">
                {formatOMR(exp.amount)}
              </p>
            </div>
          </div>

          <table className="w-full border-collapse rounded-lg overflow-hidden border border-slate-200 text-xs">
            <thead>
              <tr className="bg-rose-800 text-white">
                <th className="py-2.5 px-3 text-right font-bold">البند / الحساب</th>
                <th className="py-2.5 px-3 text-right font-bold">البيان والتفاصيل</th>
                <th className="py-2.5 px-3 text-center font-bold w-32">المبلغ (ر.ع.)</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-slate-200">
                <td className="py-3 px-3 font-bold text-rose-900 align-top">
                  {exp.category}
                  {exp.isSupplierPayment && exp.supplierName && (
                    <span className="block text-[11px] text-slate-600 mt-0.5">
                      المورد: {exp.supplierName}
                    </span>
                  )}
                </td>
                <td className="py-3 px-3 font-semibold text-slate-800 align-top">
                  {exp.title}
                  {(det.referenceNumber || det.beneficiary || det.taxAmount > 0) && (
                    <p className="text-[11px] font-bold text-sky-900 mt-1">
                      {[
                        det.referenceNumber ? `رقم الفاتورة/المعاملة: ${det.referenceNumber}` : '',
                        det.beneficiary && !exp.isSupplierPayment ? `المستفيد: ${det.beneficiary}` : '',
                        det.taxAmount > 0 ? `ضريبة VAT: ${formatOMR(det.taxAmount)}` : '',
                        det.taxNumber ? `الرقم الضريبي: ${det.taxNumber}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {det.cleanNotes && (
                    <p className="text-[11px] text-slate-500 mt-1">{det.cleanNotes}</p>
                  )}
                </td>
                <td className="py-3 px-3 text-center font-mono text-sm font-black text-slate-950 tabular-nums align-top">
                  {formatOMR(exp.amount)}
                </td>
              </tr>
            </tbody>
          </table>

          <div className="rounded-lg bg-slate-100 px-4 py-2.5 text-xs flex items-center justify-between gap-3">
            <span className="font-bold text-slate-600">فقط مبلغ وقدره:</span>
            <strong className="font-extrabold text-slate-950">{amountWords}</strong>
          </div>

          <div className="pt-4 grid grid-cols-3 gap-4 items-end text-xs">
            <div className="text-center space-y-8">
              <p className="font-bold text-slate-700">توقيع المستلم</p>
              <div className="border-b border-slate-400 mx-4" />
            </div>
            <div className="flex justify-center">
              {showStamp && <CompanyStamp size="md" />}
            </div>
            <div className="text-center space-y-2">
              <p className="font-bold text-slate-700">الاعتماد والمحاسبة</p>
              {showElectronicSignature ? (
                <ElectronicSignatureGraphic
                  src={approvedStaffSignature}
                  signerName={exp.createdByName || 'الإدارة'}
                  align="center"
                  compact
                />
              ) : (
                <div className="pt-8">
                  <div className="border-b border-slate-400 mx-4" />
                  <p className="mt-1 text-[10.5px] text-slate-500">{exp.createdByName}</p>
                </div>
              )}
            </div>
          </div>

          <StationeryFooterBar />
        </div>
      </div>
    );
  };

  // =========================================================================
  // RECEIPT VOUCHER (سند قبض) — COMPACT OFFICIAL RECEIPT TEMPLATE
  // =========================================================================
  const renderCompactReceiptVoucher = (rec: CustomerReceiptRecord) => {
    const accountLabel = TREASURY_ACCOUNT_LABELS[rec.paymentAccount || 'cash'].ar;
    const dateText = formatShortDate(rec.createdAt);
    const amountWords = amountToArabicOMR(rec.amount);

    return (
      <div className="mx-auto max-w-[185mm] rounded-xl border-2 border-emerald-700/85 bg-white p-5 space-y-3.5 text-slate-900">
        {/* Compact Company Header */}
        <div className="flex items-start justify-between gap-4 pb-3 border-b-2 border-emerald-700">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2.5">
              <MtcCircuitLogo
                stroke="#1E293B"
                accent="#047857"
                bg="#FFFFFF"
                textColor="#047857"
                width={78}
              />
              <div>
                <h1 className="text-lg font-black text-emerald-950 leading-tight">
                  {SHOP_INFO.legalNameAr}
                </h1>
                <p dir="ltr" className="text-[11px] font-extrabold tracking-wider uppercase text-slate-600 text-right">
                  {SHOP_INFO.legalNameEn}
                </p>
              </div>
            </div>
            <p className="text-[10.5px] text-slate-600 font-semibold">
              {SHOP_INFO.addressAr} · {SHOP_INFO.crLabelAr} · VAT: {SHOP_INFO.vatNumber}
            </p>
            <p dir="ltr" className="text-[10.5px] font-mono text-slate-700 text-right tabular-nums">
              TEL: {SHOP_INFO.phonesLine} | {SHOP_INFO.email}
            </p>
          </div>

          <div className="shrink-0 text-center rounded-lg border-2 border-emerald-700 bg-emerald-50 px-3.5 py-2">
            <p className="text-base font-black text-emerald-900 leading-tight">سند قبض</p>
            <p dir="ltr" className="text-[10px] font-extrabold tracking-[0.14em] text-emerald-800 uppercase">
              RECEIPT VOUCHER
            </p>
            <p dir="ltr" className="mt-1 font-mono text-xs font-black text-slate-950">
              {rec.receiptCode}
            </p>
          </div>
        </div>

        {/* Compact Receipt Grid */}
        <div className="grid grid-cols-12 gap-2.5 items-stretch text-xs">
          <div className="col-span-8 rounded-lg border border-slate-200 divide-y divide-slate-200">
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <span className="font-bold text-slate-500">استلمنا من السيد / العميل:</span>
              <strong className="text-sm font-black text-slate-950">{rec.customerName}</strong>
            </div>
            <div className="px-3 py-2 flex items-center justify-between gap-2 bg-slate-50/70">
              <span className="font-bold text-slate-500">الهاتف / طريقة الإيداع:</span>
              <span className="font-bold text-slate-800 tabular-nums">
                <span dir="ltr" className="font-mono">{rec.customerPhone}</span> · {accountLabel}
              </span>
            </div>
            <div className="px-3 py-2 flex items-center justify-between gap-2">
              <span className="font-bold text-slate-500">وذلك عن / البيان:</span>
              <span className="font-semibold text-slate-800">
                {rec.referenceInvoiceCode ? `فاتورة مرجعية: ${rec.referenceInvoiceCode}` : 'دفعة من الحساب'}
                {rec.notes ? ` — ${rec.notes}` : ''}
              </span>
            </div>
          </div>

          <div className="col-span-4 rounded-lg border-2 border-emerald-600 bg-emerald-50/80 p-3 flex flex-col justify-between text-center">
            <span className="text-[10.5px] font-bold text-emerald-800">المبلغ المقبوض / Amount</span>
            <strong className="font-mono text-xl font-black text-emerald-950 tabular-nums my-1">
              {formatOMR(rec.amount)}
            </strong>
            <span className="text-[10px] font-semibold text-slate-600 tabular-nums border-t border-emerald-200 pt-1">
              التاريخ: {dateText}
            </span>
          </div>
        </div>

        {/* Arabic Amount in Words */}
        <div className="rounded-lg bg-emerald-50/50 border border-emerald-200 px-3 py-2 text-xs flex items-center justify-between gap-2">
          <span className="font-bold text-emerald-900 shrink-0">فقط مبلغ وقدره:</span>
          <strong className="font-extrabold text-slate-950">{amountWords}</strong>
        </div>

        {/* Compact Footer: Receiver + Optional Stamp + Customer */}
        <div className="pt-2 flex items-end justify-between gap-4 border-t border-slate-200 text-xs">
          <div className="min-w-[140px] space-y-7 text-center">
            <p className="font-bold text-slate-700">توقيع الدافع / العميل</p>
            <div className="border-b border-slate-400" />
          </div>

          <div className="flex items-center justify-center min-h-[72px]">
            {showStamp && <CompanyStamp size="sm" />}
          </div>

          <div className="min-w-[155px] space-y-1.5 text-center">
            <p className="font-bold text-slate-700">المستلم / المحاسب</p>
            {showElectronicSignature ? (
              <ElectronicSignatureGraphic
                src={approvedStaffSignature}
                signerName={rec.createdByName || 'الإدارة'}
                align="center"
                compact
              />
            ) : (
              <div className="pt-6">
                <div className="border-b border-slate-400" />
                <p className="mt-1 text-[10.5px] text-slate-500">{rec.createdByName}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return createPortal(
    <div
      dir="rtl"
      className="print-modal-backdrop fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/65 p-2 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="print-modal-card w-full max-w-4xl max-h-[95vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Toolbar (Hidden when printing — streamlined on Mobile) */}
        <div className="no-print sticky top-0 z-20 border-b border-slate-200 bg-slate-50/95 backdrop-blur-xs px-3 sm:px-4 py-2.5 sm:py-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center justify-between gap-2 w-full sm:w-auto">
              <div>
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">
                  {voucher.kind === 'payment' ? (
                    <>
                      <span className="sm:hidden">سند صرف</span>
                      <span className="hidden sm:inline">معاينة وطباعة سند الصرف (3 تصميمات احترافية)</span>
                    </>
                  ) : (
                    <>
                      <span className="sm:hidden">سند قبض · {voucher.record.receiptCode}</span>
                      <span className="hidden sm:inline">معاينة وطباعة سند القبض المختصر ({voucher.record.receiptCode})</span>
                    </>
                  )}
                </h3>
                <p className="hidden sm:block text-[11px] text-slate-500">
                  يشمل كافة بيانات {SHOP_INFO.legalNameAr} الرسمية وإمكانية إظهار أو إخفاء الختم قبل الطباعة.
                </p>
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
              <label className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold text-sky-900 cursor-pointer select-none min-h-[36px]">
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

              <label className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-bold text-indigo-900 cursor-pointer select-none min-h-[36px]">
                <input
                  type="checkbox"
                  checked={showElectronicSignature}
                  onChange={(e) => setShowElectronicSignature(e.target.checked)}
                  className="h-4 w-4 accent-indigo-600"
                />
                <span className="sm:hidden">التوقيع</span>
                <span className="hidden sm:inline">التوقيع الإلكتروني</span>
              </label>

              <button
                type="button"
                disabled={sharingPdf}
                onClick={handleSharePdf}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 min-h-[36px] text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
              >
                {sharingPdf ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
                <span className="sm:hidden">واتساب</span>
                <span className="hidden sm:inline">واتساب PDF</span>
              </button>

              <button
                type="button"
                disabled={printingDoc}
                onClick={handlePrint}
                className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-1.5 min-h-[36px] text-xs font-bold text-white shadow-xs disabled:opacity-60 whitespace-nowrap ${
                  voucher.kind === 'payment'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-sky-600 hover:bg-sky-700'
                }`}
              >
                {printingDoc ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
                <span className="sm:hidden">{printingDoc ? 'جاري التجهيز...' : 'طباعة'}</span>
                <span className="hidden sm:inline">{printingDoc ? 'جاري التجهيز...' : 'طباعة / PDF'}</span>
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

          {/* 3 Design Switcher for Payment Vouchers */}
          {voucher.kind === 'payment' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 pl-1">
                <Palette className="h-3.5 w-3.5 text-rose-700" />
                اختر تصميم سند الصرف:
              </span>
              {PAYMENT_VOUCHER_DESIGNS.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => handleSelectDesign(d.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-[11px] font-bold border transition-colors ${
                    designId === d.id
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                  }`}
                >
                  <span className={`h-2.5 w-2.5 rounded-full ${d.swatch}`} />
                  {d.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Printable Sheet Container with Mobile Fit/Zoom Preview */}
        <A4PreviewViewport
          sheetWidthPx={760}
          titleHint={
            voucher.kind === 'receipt'
              ? `معاينة سند القبض (${voucher.record.customerName})`
              : `معاينة سند الصرف (${voucherCode})`
          }
        >
          <div id="printable-receipt" className="mx-auto max-w-[210mm] bg-white rounded-lg shadow-md p-4 sm:p-6">
            {voucher.kind === 'payment'
              ? renderPaymentVoucher(voucher.record)
              : renderCompactReceiptVoucher(voucher.record)}
          </div>
        </A4PreviewViewport>
      </div>
    </div>,
    document.body,
  );
};
