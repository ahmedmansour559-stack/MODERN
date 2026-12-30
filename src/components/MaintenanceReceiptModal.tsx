import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Eraser,
  Loader2,
  MessageCircle,
  PenLine,
  Printer,
  ShieldAlert,
  X,
} from 'lucide-react';
import { SHOP_INFO } from '../data/catalog';
import { prewarmPdfForElement, sharePdfToWhatsApp } from '../lib/pdfShare';
import { printDocumentReliably } from '../lib/printDocument';
import {
  formatOMR,
  formatShortDate,
  TICKET_STATUS_LABELS,
  type MaintenanceTicket,
} from '../types';
import { A4PreviewViewport } from './A4PreviewViewport';
import { CompanyStamp } from './CompanyStamp';
import { SignatureImage } from './SignatureImage';
import { SignaturePadBox, type SignaturePayload } from './SignaturePadBox';

export type ReceiptSignaturePayload = SignaturePayload;

interface MaintenanceReceiptModalProps {
  ticket: MaintenanceTicket | null;
  receiverName: string;
  approvedTechSignature?: string;
  technicianNames?: string[];
  mode?: 'view' | 'sign';
  viewerRole?: 'admin' | 'customer';
  canStaffSign?: boolean;
  onApproveWithSignature?: (payload?: ReceiptSignaturePayload) => Promise<void>;
  onStaffSign?: (payload: ReceiptSignaturePayload) => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
  onClose: () => void;
}

export const MaintenanceReceiptModal: React.FC<MaintenanceReceiptModalProps> = ({
  ticket,
  receiverName,
  approvedTechSignature = '',
  technicianNames = [],
  mode = 'view',
  viewerRole = 'admin',
  canStaffSign = false,
  onApproveWithSignature,
  onStaffSign,
  onToast,
  onClose,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  const [localMode, setLocalMode] = useState<'view' | 'sign'>(mode);
  const [signedName, setSignedName] = useState('');
  const [hasStroke, setHasStroke] = useState(false);
  const [agreedTerms, setAgreedTerms] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [formError, setFormError] = useState('');
  const [justSigned, setJustSigned] = useState<{
    signatureDataUrl: string;
    signedName: string;
    approvedLabel: string;
  } | null>(null);

  const [showStaffPad, setShowStaffPad] = useState(false);
  const [staffSignerName, setStaffSignerName] = useState('');
  const [savingStaffSign, setSavingStaffSign] = useState(false);
  const [justStaffSigned, setJustStaffSigned] = useState<{
    signatureDataUrl: string;
    signedName: string;
    signedLabel: string;
  } | null>(null);

  useEffect(() => {
    if (!ticket) return;
    setLocalMode(mode);
    setSignedName(ticket.customerSignedName || ticket.customerName || '');
    setHasStroke(false);
    setAgreedTerms(true);
    setFormError('');
    setJustSigned(null);
    setShowStaffPad(false);
    setStaffSignerName(ticket.staffSignedName || ticket.assignedTechName || receiverName || '');
    setJustStaffSigned(null);
  }, [ticket?.id, mode, receiverName]);

  const canCustomerApprove =
    Boolean(ticket) && Boolean(onApproveWithSignature) && ticket!.status !== 'cancelled';
  const canSignNow = localMode === 'sign' && canCustomerApprove;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canSignNow) return;
    const preventTouchScroll = (ev: TouchEvent) => {
      ev.preventDefault();
    };
    const handleWindowUp = () => {
      drawingRef.current = false;
      lastPointRef.current = null;
    };
    canvas.addEventListener('touchmove', preventTouchScroll, { passive: false });
    window.addEventListener('pointerup', handleWindowUp);
    window.addEventListener('pointercancel', handleWindowUp);
    return () => {
      canvas.removeEventListener('touchmove', preventTouchScroll);
      window.removeEventListener('pointerup', handleWindowUp);
      window.removeEventListener('pointercancel', handleWindowUp);
    };
  }, [canSignNow]);

  useEffect(() => {
    if (!ticket) return;
    document.body.classList.add('has-print-modal');
    return () => {
      document.body.classList.remove('has-print-modal');
    };
  }, [Boolean(ticket)]);

  if (!ticket) return null;

  const effectiveSignature = justSigned?.signatureDataUrl || ticket.customerSignature || '';
  const effectiveSignedName = justSigned?.signedName || ticket.customerSignedName || '';
  const effectiveApprovedDate = justSigned
    ? justSigned.approvedLabel
    : ticket.customerApprovedAt
      ? formatShortDate(ticket.customerApprovedAt)
      : '';

  // Auto-attach approved technician signature everywhere (including customer print!)
  const effectiveStaffSignature =
    justStaffSigned?.signatureDataUrl || ticket.staffSignature || approvedTechSignature || '';
  const effectiveStaffSignedName =
    justStaffSigned?.signedName ||
    ticket.staffSignedName ||
    ticket.assignedTechName ||
    receiverName ||
    'إدارة المركز';
  const effectiveStaffSignedDate = justStaffSigned
    ? justStaffSigned.signedLabel
    : ticket.staffSignedAt
      ? formatShortDate(ticket.staffSignedAt)
      : '';

  const allowStaffSigning = viewerRole === 'admin' && canStaffSign && Boolean(onStaffSign);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      prewarmPdfForElement('printable-receipt', `Receipt-${ticket.ticketCode}.pdf`);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [ticket.id, ticket.ticketCode, justStaffSigned]);

  const handleSharePdfWhatsApp = async () => {
    setSharingPdf(true);
    try {
      const caption =
        viewerRole === 'customer'
          ? `إيصال صيانة رقم ${ticket.ticketCode} — ${SHOP_INFO.fullTitle}`
          : `إيصال استلام وعرض سعر صيانة رقم ${ticket.ticketCode} للعميل ${ticket.customerName} — ${SHOP_INFO.fullTitle}`;
      await sharePdfToWhatsApp({
        elementId: 'printable-receipt',
        fileName: `Receipt-${ticket.ticketCode}.pdf`,
        phone: viewerRole === 'customer' ? '96899500475' : ticket.customerPhone,
        caption,
        onStatus: (msg) => onToast?.(msg, 'info'),
      });
    } finally {
      setSharingPdf(false);
    }
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (saving) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Safe fallback when pointer capture is unavailable
    }
    const point = getCanvasPoint(e);
    drawingRef.current = true;
    lastPointRef.current = point;

    ctx.strokeStyle = '#1d4ed8';
    ctx.fillStyle = '#1d4ed8';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(point.x, point.y, 1.3, 0, Math.PI * 2);
    ctx.fill();
    setHasStroke(true);
    if (formError) setFormError('');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPointRef.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const point = getCanvasPoint(e);
    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    lastPointRef.current = point;
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPointRef.current = null;
  };

  const handleClearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
    setFormError('');
  };

  const handleConfirmApproval = async () => {
    if (!onApproveWithSignature) return;
    const trimmedName = signedName.trim();
    if (trimmedName.length < 2) {
      setFormError('يرجى كتابة الاسم الكامل للموقّع (حرفان على الأقل).');
      return;
    }
    if (!hasStroke || !canvasRef.current) {
      setFormError('يرجى رسم التوقيع داخل المربع المخصص قبل التأكيد.');
      return;
    }
    if (!agreedTerms) {
      setFormError('يرجى تأكيد الموافقة على عرض السعر وشروط الاستلام.');
      return;
    }

    const renderScaled = (scale: number) => {
      const out = document.createElement('canvas');
      out.width = Math.round(canvasRef.current!.width * scale);
      out.height = Math.round(canvasRef.current!.height * scale);
      const outCtx = out.getContext('2d');
      if (outCtx) {
        outCtx.fillStyle = '#ffffff';
        outCtx.fillRect(0, 0, out.width, out.height);
        outCtx.drawImage(canvasRef.current!, 0, 0, out.width, out.height);
        return out.toDataURL('image/png');
      }
      return canvasRef.current!.toDataURL('image/png');
    };
    let signatureDataUrl = renderScaled(1);
    if (signatureDataUrl.length > 95000) signatureDataUrl = renderScaled(0.75);
    if (signatureDataUrl.length > 95000) signatureDataUrl = renderScaled(0.55);
    if (signatureDataUrl.length > 100000) {
      setFormError('حجم التوقيع كبير جداً، يرجى مسح التوقيع وإعادة المحاولة بخط أبسط.');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      await onApproveWithSignature({
        signatureDataUrl,
        signedName: trimmedName,
      });
      setJustSigned({
        signatureDataUrl,
        signedName: trimmedName,
        approvedLabel: new Date().toLocaleDateString('ar-OM', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        }),
      });
      setLocalMode('view');
    } catch {
      setFormError('تعذر حفظ التوقيع والموافقة. تحقق من الاتصال وحاول مرة أخرى.');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="print-modal-backdrop fixed inset-0 z-50 flex items-start justify-center bg-slate-900/60 backdrop-blur-xs p-2 sm:p-5 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="print-modal-card w-full max-w-[228mm] rounded-3xl bg-white shadow-2xl overflow-hidden my-2 sm:my-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Action bar hidden on print */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
          <p className="text-sm font-bold text-slate-900 flex items-center gap-2 flex-wrap">
            <span>
              {canSignNow
                ? 'مراجعة الإيصال والتوقيع على عرض السعر'
                : effectiveSignature
                  ? 'إيصال الصيانة الموقّع (PDF)'
                  : 'معاينة إيصال استلام الصيانة (PDF)'}
            </span>
            <span className="rounded-md bg-sky-100 px-2 py-0.5 text-[10px] font-extrabold text-sky-800">
              A4
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {canCustomerApprove && ticket.status === 'quoted' && (
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  if (!onApproveWithSignature) return;
                  setSaving(true);
                  try {
                    await onApproveWithSignature(undefined);
                    setLocalMode('view');
                  } finally {
                    setSaving(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60 min-h-[38px]"
              >
                <CheckCircle2 className="h-4 w-4" />
                {saving ? 'جارٍ الاعتماد...' : 'موافقة بدون توقيع'}
              </button>
            )}
            {canCustomerApprove && (
              <button
                type="button"
                onClick={() => {
                  setShowStaffPad(false);
                  setLocalMode((prev) => (prev === 'sign' ? 'view' : 'sign'));
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 min-h-[38px]"
              >
                <PenLine className="h-4 w-4" />
                {canSignNow
                  ? 'إخفاء لوحة التوقيع'
                  : effectiveSignature
                    ? 'تحديث توقيع العميل (اختياري)'
                    : 'توقيع العميل (اختياري)'}
              </button>
            )}
            {allowStaffSigning && (
              <button
                type="button"
                onClick={() => {
                  setLocalMode('view');
                  setShowStaffPad((prev) => !prev);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 min-h-[38px]"
              >
                <PenLine className="h-4 w-4" />
                {effectiveStaffSignature ? 'تحديث توقيع الفني' : 'توقيع الفني'}
              </button>
            )}
            <button
              type="button"
              disabled={sharingPdf}
              onClick={handleSharePdfWhatsApp}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 min-h-[38px]"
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
              onClick={() =>
                void printDocumentReliably({
                  elementId: 'printable-receipt',
                  fileName: `Receipt-${ticket.ticketCode}.pdf`,
                  title: `إيصال صيانة ${ticket.ticketCode}`,
                  onStatus: (msg, tone) => onToast?.(msg, tone),
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 min-h-[38px]"
            >
              <Printer className="h-4 w-4" />
              طباعة / حفظ PDF
            </button>
            <button
              type="button"
              aria-label="إغلاق المعاينة"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Instant success banner after customer signs */}
        {justSigned && (
          <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-emerald-200 bg-emerald-50 px-5 py-3.5 text-emerald-950">
            <div className="flex items-start gap-2.5 text-xs leading-relaxed">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              <p>
                <strong>تم التوقيع والموافقة بنجاح!</strong> يمكنك الآن إرسال الإيصال بصيغة PDF إلى واتساب أو طباعته.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSharePdfWhatsApp}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap min-h-[38px]"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              إرسال نسختي PDF واتساب
            </button>
          </div>
        )}

        {/* Interactive Customer Approval Signing Panel (Immediately Visible Under Toolbar) */}
        {canSignNow && (
          <div className="no-print border-b border-emerald-200 bg-emerald-50/50 px-5 py-4">
            <div className="rounded-2xl border-2 border-emerald-300 bg-white p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <PenLine className="h-4 w-4 text-emerald-600" />
                  توقيع العميل بالموافقة الإلكترونية
                </p>
                <button
                  type="button"
                  onClick={handleClearCanvas}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 min-h-[34px]"
                >
                  <Eraser className="h-3.5 w-3.5" />
                  مسح التوقيع
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  الاسم الكامل للموقّع
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={signedName}
                  onChange={(e) => {
                    setSignedName(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder="اكتب اسمك الكامل كما سيظهر في الإيصال"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-hidden min-h-[44px]"
                />
              </div>

              <div>
                <p className="text-xs font-medium text-slate-600 mb-1.5">
                  ارسم توقيعك بإصبعك أو بالماوس داخل الإطار أدناه:
                </p>
                <div className="relative rounded-xl border-2 border-dashed border-emerald-300 bg-white overflow-hidden">
                  <canvas
                    ref={canvasRef}
                    width={400}
                    height={130}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    className="block w-full h-36 touch-none select-none cursor-crosshair"
                    aria-label="لوحة التوقيع الإلكتروني"
                  />
                  {!hasStroke && (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                      وقّع هنا بالموافقة
                    </span>
                  )}
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed cursor-pointer">
                <input
                  type="checkbox"
                  checked={agreedTerms}
                  onChange={(e) => {
                    setAgreedTerms(e.target.checked);
                    if (formError) setFormError('');
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 shrink-0"
                />
                <span>
                  {ticket.quoteAmount > 0 ? (
                    <>
                      أوافق على عرض السعر بقيمة{' '}
                      <strong className="tabular-nums">{formatOMR(ticket.quoteAmount)}</strong>{' '}
                      وعلى شروط الاستلام وإخلاء المسؤولية الموضّحة أدناه.
                    </>
                  ) : (
                    <>أوافق على شروط الاستلام والفحص وإخلاء المسؤولية الموضّحة في الإيصال.</>
                  )}
                </span>
              </label>

              {formError && (
                <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
                  {formError}
                </p>
              )}

              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmApproval}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60 min-h-[48px] shadow-xs"
              >
                <CheckCircle2 className="h-4.5 w-4.5" />
                {saving ? 'جارٍ حفظ التوقيع والموافقة...' : 'اعتماد توقيع العميل بالموافقة'}
              </button>
            </div>
          </div>
        )}

        {/* Interactive Staff / Technician Signing Pad */}
        {allowStaffSigning && showStaffPad && (
          <div className="no-print border-b border-indigo-200 bg-indigo-50/50 px-5 py-4">
            <SignaturePadBox
              title="التوقيع الإلكتروني للفني / الموظف على الإيصال"
              nameLabel="اسم الفني أو الموظف المستلِم"
              namePlaceholder="اكتب اسم الفني أو الموظف"
              nameOptions={technicianNames}
              signerName={staffSignerName}
              onSignerNameChange={setStaffSignerName}
              submitLabel="حفظ توقيع الفني على الإيصال"
              saving={savingStaffSign}
              accent="indigo"
              placeholderText="توقيع الفني هنا"
              onCancel={() => setShowStaffPad(false)}
              onSave={async (payload) => {
                if (!onStaffSign) return;
                setSavingStaffSign(true);
                try {
                  await onStaffSign(payload);
                  setJustStaffSigned({
                    signatureDataUrl: payload.signatureDataUrl,
                    signedName: payload.signedName,
                    signedLabel: new Date().toLocaleDateString('ar-OM', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                  });
                  setShowStaffPad(false);
                } finally {
                  setSavingStaffSign(false);
                }
              }}
            />
          </div>
        )}

        {/* Printable A4 Receipt Body (210mm × 297mm) with Mobile Fit/Zoom Preview */}
        <A4PreviewViewport titleHint={`معاينة إيصال الصيانة (${ticket.customerName})`}>
          <div
            id="printable-receipt"
            className="a4-sheet rounded-lg border border-slate-200 shadow-md p-6 sm:p-[12mm] bg-white text-slate-900"
          >
            <div className="space-y-5">
              {/* Symmetrical Bilingual Corporate Letterhead */}
              <div className="border-b-2 border-sky-600 pb-4">
                <div className="grid grid-cols-2 items-start gap-6">
                  <div dir="rtl" className="text-right space-y-1">
                    <h1 className="text-xl font-black text-slate-900 leading-tight">
                      {SHOP_INFO.name}
                    </h1>
                    <p className="text-xs font-bold text-sky-700">{SHOP_INFO.crLabelAr}</p>
                    <p className="text-[11px] text-slate-600 leading-snug">{SHOP_INFO.addressAr}</p>
                  </div>
                  <div dir="ltr" className="text-left space-y-1">
                    <p className="text-base font-extrabold uppercase tracking-wide text-slate-900 leading-tight">
                      {SHOP_INFO.nameEn}
                    </p>
                    <p className="text-xs font-bold text-sky-700">{SHOP_INFO.crLabelEn}</p>
                    <p className="text-[11px] text-slate-600 leading-snug">{SHOP_INFO.addressEn}</p>
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-sky-100 flex items-center justify-between gap-4 text-[11px] font-semibold">
                  <span dir="ltr" className="tabular-nums text-slate-900">
                    Tel: {SHOP_INFO.phonesLine}
                  </span>
                  <span dir="ltr" className="text-slate-600">
                    Email: {SHOP_INFO.email}
                  </span>
                </div>
              </div>

              {/* Clean Receipt Title & Metadata Strip */}
              <div className="flex items-center justify-between gap-4 rounded-xl bg-sky-50/70 border border-sky-200 px-4 py-2.5">
                <div className="flex items-center gap-3">
                  <span className="inline-block rounded-lg bg-sky-600 px-3 py-1 text-xs font-extrabold text-white">
                    {ticket.quoteAmount > 0 ? 'إيصال صيانة وعرض سعر' : 'إيصال استلام جهاز للصيانة'}
                  </span>
                  <span className="font-mono text-sm font-black text-slate-900">
                    {ticket.ticketCode}
                  </span>
                </div>
                <div className="flex items-center gap-2.5 text-xs text-slate-600">
                  <span>
                    الاستلام: <strong className="text-slate-900">{formatShortDate(ticket.createdAt)}</strong>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="font-bold text-sky-900">
                    {justSigned ? 'تمت الموافقة وبدء الإصلاح' : TICKET_STATUS_LABELS[ticket.status]}
                  </span>
                </div>
              </div>

              {/* Customer & Device Summary */}
              <div className="grid grid-cols-2 gap-4 rounded-2xl bg-slate-50 border border-slate-200 p-4 text-xs">
                <div className="space-y-1">
                  <p className="text-slate-500">بيانات العميل / Customer</p>
                  <p className="text-sm font-bold text-slate-900">{ticket.customerName}</p>
                  <p className="font-mono text-slate-700" dir="ltr">
                    {ticket.customerPhone}
                  </p>
                  <p className="text-slate-500">
                    {ticket.area} — {ticket.address}
                  </p>
                </div>
                <div className="text-end space-y-1">
                  <p className="text-slate-500">بيانات الجهاز المستلَم / Device</p>
                  <p className="text-sm font-bold text-slate-900">
                    {ticket.deviceType} — {ticket.deviceBrand}
                  </p>
                  {ticket.assignedTechName && (
                    <p className="text-slate-600">الفني المكلّف: {ticket.assignedTechName}</p>
                  )}
                  {ticket.quoteAmount > 0 && (
                    <p className="font-bold text-sky-700 tabular-nums text-sm">
                      التكلفة المقدّرة: {formatOMR(ticket.quoteAmount)}
                    </p>
                  )}
                </div>
              </div>

          {/* Issue & Quote Details */}
          <div className="rounded-2xl border border-slate-200 p-4 space-y-2 text-xs">
            <p className="font-bold text-slate-900">وصف العطل / الخدمة المطلوبة:</p>
            <p className="text-sm leading-relaxed text-slate-700">{ticket.issueSummary}</p>
            {ticket.quoteNote && (
              <p className="pt-2 border-t border-slate-100 text-slate-700 leading-relaxed">
                <strong>تفاصيل وملاحظات عرض السعر:</strong> {ticket.quoteNote}
              </p>
            )}
            {ticket.partsUsed && ticket.partsUsed.length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <p className="font-bold text-slate-800 mb-1">قطع الغيار المرتبطة بالتذكرة:</p>
                <ul className="space-y-1 text-slate-700">
                  {ticket.partsUsed.map((p, idx) => (
                    <li key={idx} className="flex justify-between">
                      <span>
                        {p.name} × {p.qty}
                      </span>
                      <span className="tabular-nums font-semibold">
                        {formatOMR(p.qty * p.unitPrice)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Highlighted Quote Amount Box */}
          {ticket.quoteAmount > 0 && (
            <div className="rounded-2xl border-2 border-sky-200 bg-sky-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-sky-800">
                  إجمالي عرض السعر المعتمد للصيانة
                </p>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  يتم البدء في الإصلاح فور موافقة العميل (التوقيع الإلكتروني اختياري).
                </p>
              </div>
              <p className="text-2xl font-bold text-slate-900 tabular-nums">
                {formatOMR(ticket.quoteAmount)}
              </p>
            </div>
          )}

          {/* Mandatory Liability Disclaimer */}
          <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 space-y-2 text-xs text-amber-950">
            <p className="font-bold flex items-center gap-1.5 text-sm text-amber-900">
              <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
              شروط الاستلام وإخلاء المسؤولية / Terms &amp; Disclaimer
            </p>
            <ul className="list-disc pr-5 space-y-1.5 leading-relaxed font-medium">
              <li>
                المركز غير مسؤول عن البيانات أو الملفات أو البرامج الموجودة على الجهاز، ويُنصح بأخذ نسخة احتياطية قبل تسليم الجهاز للصيانة.
              </li>
              <li>
                المركز غير مسؤول عن الجهاز بعد مرور <strong>30 يوماً</strong> من تاريخ استلامه في حال الصيانة داخل المحل.
              </li>
              <li>
                يجب إبراز هذا الإيصال أو رقم التذكرة ({ticket.ticketCode}) عند استلام الجهاز.
              </li>
            </ul>
          </div>

            </div>

            {/* A4 Bottom Footer: Customer Signature | Technician Signature + Official Circular Stamp ALWAYS Side-by-Side */}
            <div className="print-avoid-break mt-6 pt-4 border-t border-slate-200 grid grid-cols-2 gap-6 items-end text-xs text-slate-600">
              <div className="space-y-1.5">
                <p className="font-semibold text-slate-800">توقيع العميل (اختياري)</p>
                {effectiveSignature ? (
                  <div className="space-y-1">
                    <div className="min-h-[72px] rounded-lg bg-white border-b border-slate-400 px-2 py-1 flex items-end max-w-[230px]">
                      <SignatureImage
                        src={effectiveSignature}
                        alt={`توقيع العميل ${effectiveSignedName || ticket.customerName}`}
                        className="block h-16 w-auto max-w-full object-contain"
                      />
                    </div>
                    <p className="text-[11px] font-semibold text-slate-900">
                      {effectiveSignedName || ticket.customerName}
                    </p>
                    {effectiveApprovedDate && (
                      <p className="text-[10px] text-emerald-700 font-medium">
                        توقيع وموافقة إلكترونية · {effectiveApprovedDate}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="mt-12 w-48 border-b border-slate-400" />
                )}
              </div>

              <div className="flex items-end justify-end gap-3.5">
                <CompanyStamp size="md" />
                <div className="text-end space-y-1.5 min-w-[155px]">
                  <p className="font-semibold text-slate-800">
                    الموظف / الفني المعتمد
                  </p>
                  {effectiveStaffSignature ? (
                    <div className="space-y-1">
                      <div className="min-h-[72px] rounded-lg bg-white border-b border-slate-400 px-2 py-1 flex items-end justify-end">
                        <SignatureImage
                          src={effectiveStaffSignature}
                          alt={`توقيع الفني ${effectiveStaffSignedName}`}
                          className="block h-16 w-auto max-w-full object-contain"
                        />
                      </div>
                      <p className="text-[11px] font-semibold text-slate-900">
                        {effectiveStaffSignedName}
                      </p>
                      <p className="text-[10px] text-indigo-700 font-medium">
                        توقيع معتمد تلقائياً
                        {effectiveStaffSignedDate ? ` · ${effectiveStaffSignedDate}` : ''}
                      </p>
                    </div>
                  ) : (
                    <div className="mt-12 mr-auto w-44 border-b border-slate-400" />
                  )}
                </div>
              </div>
            </div>
          </div>
        </A4PreviewViewport>
      </div>
    </div>,
    document.body,
  );
};
