import React, { useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  Download,
  Loader2,
  MessageCircle,
  PenLine,
  Printer,
  ShieldAlert,
} from 'lucide-react';
import { SHOP_INFO } from '../data/catalog';
import { auth, db } from '../lib/firebase';
import { generatePdfFileFromElement, sharePdfToWhatsApp } from '../lib/pdfShare';
import { printDocumentReliably } from '../lib/printDocument';
import type { RemoteSignPayload } from '../lib/remoteSignLink';
import { formatOMR } from '../types';
import { CompanyStamp } from './CompanyStamp';
import { SignatureImage } from './SignatureImage';
import { SignaturePadBox, type SignaturePayload } from './SignaturePadBox';

interface PublicSignPageProps {
  data: RemoteSignPayload;
  onExitToStore: () => void;
}

export const PublicSignPage: React.FC<PublicSignPageProps> = ({ data, onExitToStore }) => {
  const isTicket = data.k === 't';
  const [signerName, setSignerName] = useState(data.cn || '');
  const [agreed, setAgreed] = useState(true);
  const [signed, setSigned] = useState<{
    signatureDataUrl: string;
    signedName: string;
    signedAtLabel: string;
  } | null>(null);
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const handleSaveSignature = async (payload: SignaturePayload) => {
    if (!agreed) {
      setStatusMsg('يرجى تفعيل خانة الموافقة أولاً.');
      return;
    }
    const nowLabel = new Date().toLocaleDateString('ar-OM', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    setSigned({
      signatureDataUrl: payload.signatureDataUrl,
      signedName: payload.signedName.trim(),
      signedAtLabel: nowLabel,
    });
    setStatusMsg('');

    // If the customer is already logged into their account and owns the maintenance ticket,
    // also persist the signature directly to Firestore in the background.
    if (isTicket && auth.currentUser && data.id) {
      try {
        await updateDoc(doc(db, 'maintenance', data.id), {
          customerSignature: payload.signatureDataUrl,
          customerSignedName: payload.signedName.trim().slice(0, 100),
          customerApprovedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking: customer can still send the signed PDF directly via WhatsApp
      }
    }
  };

  const handleSendSignedToShopWhatsApp = async () => {
    if (!signed) return;
    setSending(true);
    try {
      const docTypeAr = isTicket ? 'إيصال الصيانة' : 'عرض السعر';
      const caption = [
        `تم التوقيع والموافقة إلكترونياً على ${docTypeAr} رقم ${data.code}`,
        `العميل: ${signed.signedName}`,
        data.amt > 0 ? `المبلغ المعتمد: ${formatOMR(data.amt)}` : '',
        `تاريخ التوقيع: ${signed.signedAtLabel}`,
      ]
        .filter(Boolean)
        .join('\n');

      await sharePdfToWhatsApp({
        elementId: 'remote-signed-document',
        fileName: `Signed-${data.code}.pdf`,
        phone: '96899500475',
        caption,
        paperSize: isTicket ? 'a5' : 'a4',
        onStatus: (m) => setStatusMsg(m),
      });
    } finally {
      setSending(false);
    }
  };

  const handleDownloadPdf = async () => {
    setSending(true);
    try {
      const file = await generatePdfFileFromElement(
        'remote-signed-document',
        `Signed-${data.code}.pdf`,
        isTicket ? 'a5' : 'a4',
      );
      if (file) {
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        setStatusMsg('تم حفظ نسخة PDF الموقّعة على جهازك.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen bg-slate-100 py-4 px-3 sm:px-6">
      <div className="mx-auto max-w-2xl space-y-4">
        {/* Top Bar */}
        <div className="no-print flex items-center justify-between gap-2 rounded-2xl border border-sky-200 bg-white px-4 py-3 shadow-xs">
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-black text-slate-900 truncate">
              {isTicket ? 'التوقيع الإلكتروني على إيصال الصيانة' : 'التوقيع الإلكتروني على عرض السعر'}
            </h1>
            <p className="text-[11px] font-semibold text-sky-700">
              {SHOP_INFO.fullTitle} · <span className="font-mono">{data.code}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onExitToStore}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 shrink-0"
          >
            المتجر
          </button>
        </div>

        {/* Printable / Capturable Signed Document Sheet */}
        <div
          id="remote-signed-document"
          className={`${isTicket ? 'a5-sheet' : 'a4-sheet'} rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-md text-slate-900 space-y-4`}
        >
          <div className="space-y-3.5">
            {/* Header */}
            <div className="border-b-2 border-sky-600 pb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-slate-900">{SHOP_INFO.name}</h2>
                <p className="text-[11px] font-bold text-sky-700">{SHOP_INFO.crLabelAr}</p>
                <p className="text-[11px] text-slate-600">{SHOP_INFO.addressAr}</p>
              </div>
              <div className="text-left" dir="ltr">
                <p className="text-xs font-extrabold text-slate-900">{SHOP_INFO.nameEn}</p>
                <p className="text-[11px] text-slate-600">{SHOP_INFO.phonesLine}</p>
              </div>
            </div>

            {/* Document Badge */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-50 border border-sky-200 px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-sky-600 px-2.5 py-0.5 font-extrabold text-white">
                  {isTicket ? 'إيصال صيانة وموافقة' : 'عرض سعر رسمي'}
                </span>
                <span className="font-mono font-black text-slate-900">{data.code}</span>
              </div>
              <span className="text-slate-600 font-semibold">التاريخ: {data.dt}</span>
            </div>

            {/* Customer & Device / Quotation Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs">
              <div className="space-y-0.5">
                <p className="text-[10.5px] text-slate-500">العميل</p>
                <p className="text-sm font-bold text-slate-900">{data.cn}</p>
                {data.cp && (
                  <p dir="ltr" className="font-mono text-slate-700 text-right">
                    {data.cp}
                  </p>
                )}
                {data.cc && <p className="text-slate-600">{data.cc}</p>}
              </div>
              <div className="space-y-0.5 sm:text-end">
                {isTicket ? (
                  <>
                    <p className="text-[10.5px] text-slate-500">الجهاز</p>
                    <p className="text-sm font-bold text-slate-900">{data.dev || 'جهاز صيانة'}</p>
                    {data.area && <p className="text-slate-600">{data.area}</p>}
                  </>
                ) : (
                  <>
                    <p className="text-[10.5px] text-slate-500">صالح حتى</p>
                    <p className="text-sm font-bold text-slate-900">{data.vu || '7 أيام'}</p>
                  </>
                )}
              </div>
            </div>

            {/* Items / Parts Table */}
            {data.it && data.it.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      <th className="py-2 px-2.5 text-right font-bold">البند / الصنف</th>
                      <th className="py-2 px-2 text-center font-bold">الكمية</th>
                      <th className="py-2 px-2 text-left font-bold">السعر</th>
                      <th className="py-2 px-2.5 text-left font-bold">الإجمالي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.it.map((row, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 px-2.5 font-semibold text-slate-900">{row.d}</td>
                        <td className="py-1.5 px-2 text-center tabular-nums">{row.q}</td>
                        <td className="py-1.5 px-2 text-left tabular-nums">{formatOMR(row.p)}</td>
                        <td className="py-1.5 px-2.5 text-left font-bold tabular-nums">
                          {formatOMR(row.q * row.p)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Notes / Issue */}
            {data.note && (
              <div className="rounded-xl border border-slate-200 p-3 text-xs space-y-1">
                <p className="font-bold text-slate-800">
                  {isTicket ? 'وصف العطل وتفاصيل الصيانة:' : 'ملاحظات عرض السعر:'}
                </p>
                <p className="whitespace-pre-line text-slate-700 leading-relaxed">{data.note}</p>
              </div>
            )}

            {/* Total Box */}
            {data.amt > 0 && (
              <div className="rounded-xl border-2 border-sky-200 bg-sky-50 px-4 py-2.5 flex items-center justify-between">
                <span className="text-xs font-extrabold text-sky-900">
                  {isTicket ? 'إجمالي عرض السعر المعتمد للصيانة' : 'الإجمالي النهائي لعرض السعر'}
                </span>
                <strong className="text-xl font-black text-slate-900 tabular-nums">
                  {formatOMR(data.amt)}
                </strong>
              </div>
            )}

            {/* Maintenance Disclaimer */}
            {isTicket && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-[11px] text-amber-950 space-y-1">
                <p className="font-bold flex items-center gap-1 text-amber-900">
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                  شروط الاستلام وإخلاء المسؤولية:
                </p>
                <ul className="list-disc pr-4 space-y-0.5 leading-snug">
                  <li>المركز غير مسؤول عن البيانات أو الملفات على الجهاز، ويُنصح بأخذ نسخة احتياطية مسبقاً.</li>
                  <li>المركز غير مسؤول عن الجهاز بعد مرور 30 يوماً من تاريخ استلامه.</li>
                </ul>
              </div>
            )}
          </div>

          {/* Signed Footer */}
          <div className="pt-3 border-t border-slate-200 grid grid-cols-2 gap-4 items-end text-xs">
            <div className="space-y-1">
              <p className="font-bold text-slate-800">توقيع العميل بالموافقة</p>
              {signed ? (
                <div className="space-y-0.5">
                  <div className="min-h-[56px] rounded-lg border-b border-slate-400 bg-white px-2 py-1 flex items-end">
                    <SignatureImage
                      src={signed.signatureDataUrl}
                      alt={`توقيع ${signed.signedName}`}
                      className="h-14 w-auto max-w-full object-contain"
                    />
                  </div>
                  <p className="font-bold text-slate-900">{signed.signedName}</p>
                  <p className="text-[10px] font-semibold text-emerald-700">
                    تم التوقيع إلكترونياً · {signed.signedAtLabel}
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-slate-400 italic pt-4">بانتظار توقيع العميل بالأسفل...</p>
              )}
            </div>
            <div className="flex justify-end">
              <CompanyStamp size="sm" />
            </div>
          </div>
        </div>

        {/* Interactive Signing Card OR Post-Sign Send-to-WhatsApp Actions */}
        {!signed ? (
          <div className="no-print rounded-2xl border-2 border-emerald-300 bg-white p-4 shadow-sm space-y-3">
            <div className="flex items-center gap-2 text-emerald-900 font-extrabold text-sm">
              <PenLine className="h-4 w-4 text-emerald-600" />
              وقّع هنا بإصبعك لاعتماد {isTicket ? 'إيصال الصيانة' : 'عرض السعر'}
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-emerald-600 shrink-0"
              />
              <span>
                أقرّ بمراجعة بيانات {isTicket ? 'إيصال الصيانة وشروط الاستلام' : 'عرض السعر والأصناف'} وأوافق على الاعتماد والتوقيع الإلكتروني.
              </span>
            </label>

            <SignaturePadBox
              title="ارسم توقيعك داخل المربع"
              nameLabel="الاسم الكامل للموقّع"
              signerName={signerName}
              onSignerNameChange={setSignerName}
              accent="emerald"
              submitLabel="اعتماد التوقيع الآن"
              onSave={handleSaveSignature}
            />
          </div>
        ) : (
          <div className="no-print rounded-2xl border-2 border-emerald-400 bg-emerald-50 p-4 shadow-sm space-y-3">
            <div className="flex items-start gap-2 text-emerald-950">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-extrabold">تم اعتماد توقيعك بنجاح!</p>
                <p className="text-xs text-emerald-800 mt-0.5">
                  اضغط الزر الأخضر بالأسفل لإرسال النسخة الموقّعة مباشرةً إلى واتساب مركز التقنية الحديثة.
                </p>
              </div>
            </div>

            {statusMsg && (
              <p className="rounded-xl bg-white border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-900">
                {statusMsg}
              </p>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleSendSignedToShopWhatsApp()}
                className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-extrabold text-white hover:bg-emerald-700 shadow-xs disabled:opacity-60"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
                إرسال النسخة الموقّعة للواتساب
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleDownloadPdf()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-3 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" />
                حفظ PDF
              </button>
              <button
                type="button"
                onClick={() =>
                  void printDocumentReliably({
                    elementId: 'remote-signed-document',
                    fileName: `Signed-${data.code}.pdf`,
                    title: `نسخة موقعة ${data.code}`,
                    paperSize: isTicket ? 'a5' : 'a4',
                  })
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-3 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4" />
                طباعة
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSigned(null)}
              className="text-xs font-bold text-slate-500 hover:text-slate-800 underline"
            >
              إعادة رسم التوقيع
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
