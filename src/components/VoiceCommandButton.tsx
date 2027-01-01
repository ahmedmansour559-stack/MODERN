import React, { useEffect, useRef, useState } from 'react';
import { GripVertical, Loader2, Mic, Send, Square, X } from 'lucide-react';
import { auth } from '../lib/firebase';

import type { ScannedPurchaseResult } from '../lib/documentScanner';

export type VoiceCommandMode = 'ticket' | 'sales' | 'expense' | 'quotation' | 'global';

export interface VoiceGlobalResult {
  transcript?: string;
  intent: 'navigate' | 'ticket' | 'sales' | 'quotation' | 'expense' | 'purchase';
  targetTab: string;
  summaryAr?: string;
  ticket?: VoiceTicketResult;
  sales?: VoiceSalesResult;
  quotation?: VoiceQuotationResult;
  expense?: VoiceExpenseResult;
  purchase?: ScannedPurchaseResult;
}

export interface VoiceTicketResult {
  transcript?: string;
  customerName: string;
  customerPhone?: string;
  deviceType?: string;
  deviceBrand?: string;
  issueSummary: string;
  serviceMode?: 'in_shop' | 'on_site';
  area?: string;
  address?: string;
  quoteAmount?: number;
  quoteNote?: string;
  matchedTechId?: string;
}

export interface VoiceSalesResult {
  transcript?: string;
  matchedCustomerId?: string;
  customerName?: string;
  customerPhone?: string;
  paymentChoice?: 'cash' | 'credit' | 'bank_muscat' | 'oman_arab_bank';
  discount?: number;
  notes?: string;
  excludeAccessories?: boolean;
  items: {
    matchedProductId?: string;
    modelCode?: string;
    name: string;
    qty: number;
    unitPrice?: number;
    isAutoAccessory?: boolean;
  }[];
}

export interface VoiceExpenseResult {
  transcript?: string;
  title: string;
  category: string;
  amount: number;
  paymentAccount?: 'cash' | 'bank_muscat' | 'oman_arab_bank';
  matchedSupplierId?: string;
  supplierName?: string;
  notes?: string;
}

export interface VoiceQuotationResult {
  transcript?: string;
  matchedCustomerId?: string;
  customerName?: string;
  customerPhone?: string;
  customerCompany?: string;
  discount?: number;
  validDays?: number;
  notes?: string;
  excludeAccessories?: boolean;
  items: {
    matchedProductId?: string;
    modelCode?: string;
    name: string;
    qty: number;
    unitPrice?: number;
    isAutoAccessory?: boolean;
  }[];
}

export interface VoiceContextHints {
  customers?: { id: string; name: string; phone?: string }[];
  products?: {
    id: string;
    name: string;
    brand?: string;
    category?: string;
    specs?: string;
    price?: number;
    stockQty?: number;
  }[];
  suppliers?: { id: string; name: string; company?: string }[];
  technicians?: { id: string; name: string }[];
}

interface VoiceCommandButtonProps {
  mode: VoiceCommandMode;
  variant?: 'button' | 'fab';
  fabOffsetClass?: string;
  compact?: boolean;
  label?: string;
  context?: VoiceContextHints;
  onResult: (data: unknown) => void | Promise<void>;
  onNotify?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

const MODE_EXAMPLES: Record<VoiceCommandMode, string> = {
  global: 'تحدث بأي أمر من أي شاشة! مثال: «ادخل على المبيعات واعمل فاتورة لابتوب ديل 5420» أو «افتح عروض الأسعار واعمل عرض لـ 4 كاميرات» أو «سجل تيكت صيانة لأحمد 99123456» أو «افتح الخزينة»',
  ticket: 'مثال: «سجل كرت صيانة لمحمد البلوشي رقم 99123456 لابتوب ديل 5420 الشاشة مكسورة السعر المتوقع 25 ريال»',
  sales: 'مثال: «فاتورة بيع لأحمد لابتوب ديل 5420 كاش» (يضيف تلقائياً الموديل بدقة + ماوس ZM-03 + شاحن متوافق + كابل باور!)',
  expense: 'مثال: «سجل مصروف كهرباء المحل 42 ريال ونصف من الكاش»',
  quotation: 'مثال: «عرض سعر لشركة النور لـ 4 كاميرات مراقبة» (يضيف تلقائياً DVR + هاردسك 1 تيرا + باور سبلاي + كابلات!)',
};

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore
    }
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّر قراءة التسجيل الصوتي.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      resolve(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl);
    };
    reader.readAsDataURL(blob);
  });
}

export const VoiceCommandButton: React.FC<VoiceCommandButtonProps> = ({
  mode,
  variant = 'button',
  fabOffsetClass = 'bottom-4 left-3 lg:bottom-6 lg:left-6',
  compact = false,
  label = 'تسجيل صوتي',
  context,
  onResult,
  onNotify,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [textFallback, setTextFallback] = useState('');

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const stopTracks = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopTracks();
    };
  }, []);

  const sendToVoiceApi = async (payload: { audioBase64?: string; mimeType?: string; textCommand?: string }) => {
    setProcessing(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      try {
        const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
        if (token) headers.Authorization = `Bearer ${token}`;
      } catch {
        // offline local session uses HttpOnly cookie
      }
      const resp = await fetch('/api/voice-command', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          mode,
          ...payload,
          ...(context?.customers?.length ? { existingCustomers: context.customers.slice(0, 200) } : {}),
          ...(context?.products?.length ? { existingProducts: context.products.slice(0, 600) } : {}),
          ...(context?.suppliers?.length ? { existingSuppliers: context.suppliers.slice(0, 180) } : {}),
          ...(context?.technicians?.length ? { existingTechnicians: context.technicians.slice(0, 50) } : {}),
        }),
      });
      const json = (await resp.json()) as
        | { ok: true; data: unknown }
        | { ok: false; message?: string };
      if (!json.ok) {
        onNotify?.(json.message || 'تعذّر فهم التسجيل الصوتي، حاول مرة أخرى.', 'error');
        return;
      }
      setModalOpen(false);
      setTextFallback('');
      await onResult(json.data);
    } catch {
      onNotify?.('تعذّر الاتصال بخدمة التحليل الصوتي، تحقق من الإنترنت.', 'error');
    } finally {
      setProcessing(false);
    }
  };

  const startRecording = async () => {
    if (recording || processing) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      onNotify?.('المتصفح لا يدعم التسجيل الصوتي — يمكنك كتابة الأمر بالأسفل.', 'warning');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const mimeType = pickSupportedAudioMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const rawMime = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0].trim();
        const finalMime =
          rawMime === 'video/webm'
            ? 'audio/webm'
            : rawMime === 'video/mp4' || rawMime === 'audio/x-m4a' || rawMime === 'audio/m4a'
              ? 'audio/mp4'
              : rawMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        stopTracks();
        setRecording(false);
        if (blob.size < 200) {
          onNotify?.('التسجيل قصير جداً، تحدث بوضوح ثم اضغط إيقاف.', 'warning');
          return;
        }
        try {
          const audioBase64 = await blobToBase64(blob);
          await sendToVoiceApi({ audioBase64, mimeType: finalMime });
        } catch {
          onNotify?.('تعذّر قراءة التسجيل الصوتي.', 'error');
        }
      };

      recorder.start(250);
      setRecording(true);
      setSeconds(0);
      timerRef.current = window.setInterval(() => {
        setSeconds((s) => {
          if (s >= 44) {
            try {
              recorder.stop();
            } catch {
              // ignore
            }
            return 45;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      stopTracks();
      setRecording(false);
      onNotify?.('يرجى السماح للمتصفح بالوصول إلى الميكروفون (أو اكتب الأمر بالأسفل).', 'warning');
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        if (
          recorderRef.current.state === 'recording' &&
          typeof recorderRef.current.requestData === 'function'
        ) {
          recorderRef.current.requestData();
        }
        recorderRef.current.stop();
      } catch {
        stopTracks();
        setRecording(false);
      }
    } else {
      stopTracks();
      setRecording(false);
    }
  };

  const handleCloseModal = () => {
    if (recording) {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.onstop = null;
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      stopTracks();
      setRecording(false);
    }
    if (!processing) setModalOpen(false);
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');

  // Draggable floating FAB state (mouse + touch, persisted in localStorage, clamped to viewport)
  const fabRef = useRef<HTMLButtonElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const [fabPos, setFabPos] = useState<{ x: number; y: number } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem('mtc_voice_fab_pos_v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { x?: number; y?: number };
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        return {
          x: Math.max(8, Math.min(window.innerWidth - 68, parsed.x)),
          y: Math.max(8, Math.min(window.innerHeight - 68, parsed.y)),
        };
      }
    } catch {
      // ignore
    }
    return null;
  });
  const [draggingFab, setDraggingFab] = useState(false);

  useEffect(() => {
    if (variant !== 'fab' || typeof window === 'undefined') return;
    const onResize = () => {
      setFabPos((prev) => {
        if (!prev) return null;
        const rect = fabRef.current?.getBoundingClientRect();
        const w = rect?.width || 130;
        const h = rect?.height || 48;
        return {
          x: Math.max(8, Math.min(window.innerWidth - w - 8, prev.x)),
          y: Math.max(8, Math.min(window.innerHeight - h - 8, prev.y)),
        };
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [variant]);

  const handleFabPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = fabRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleFabPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startClientX;
    const dy = e.clientY - st.startClientY;
    if (!st.moved && Math.hypot(dx, dy) < 6) return;
    st.moved = true;
    setDraggingFab(true);
    const rect = fabRef.current?.getBoundingClientRect();
    const w = rect?.width || 130;
    const h = rect?.height || 48;
    const nextX = Math.max(8, Math.min(window.innerWidth - w - 8, st.originX + dx));
    const nextY = Math.max(8, Math.min(window.innerHeight - h - 8, st.originY + dy));
    setFabPos({ x: nextX, y: nextY });
  };

  const handleFabPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const wasMoved = st.moved;
    dragStateRef.current = null;
    setDraggingFab(false);
    try {
      fabRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    if (wasMoved) {
      const rect = fabRef.current?.getBoundingClientRect();
      if (rect) {
        try {
          localStorage.setItem(
            'mtc_voice_fab_pos_v1',
            JSON.stringify({ x: Math.round(rect.left), y: Math.round(rect.top) }),
          );
        } catch {
          // ignore
        }
      }
      return;
    }
    setModalOpen(true);
    void startRecording();
  };

  return (
    <>
      {variant === 'fab' ? (
        <button
          ref={fabRef}
          type="button"
          onPointerDown={handleFabPointerDown}
          onPointerMove={handleFabPointerMove}
          onPointerUp={handleFabPointerUp}
          onPointerCancel={() => {
            dragStateRef.current = null;
            setDraggingFab(false);
          }}
          style={
            fabPos
              ? { left: `${fabPos.x}px`, top: `${fabPos.y}px`, right: 'auto', bottom: 'auto' }
              : undefined
          }
          title="المساعد الصوتي الشامل — اسحب لتحريك الزر لأي مكان واضغط للتحدث"
          aria-label="المساعد الصوتي الشامل"
          className={`no-print fixed ${fabPos ? '' : fabOffsetClass} z-[90] touch-none select-none inline-flex h-12 items-center justify-center gap-1.5 rounded-full bg-gradient-to-l from-rose-600 via-pink-600 to-indigo-600 px-3.5 text-xs font-extrabold text-white shadow-2xl ring-4 ring-rose-500/25 ${
            draggingFab ? 'cursor-grabbing scale-105 opacity-95' : 'cursor-grab hover:scale-105 active:scale-95 transition-transform'
          }`}
        >
          <GripVertical className="h-3.5 w-3.5 opacity-75 shrink-0" />
          <Mic className="h-5 w-5 shrink-0" />
          <span className="hidden sm:inline whitespace-nowrap">{label}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => {
            setModalOpen(true);
            void startRecording();
          }}
          title="تسجيل صوتي ذكي بالذكاء الاصطناعي"
          className={
            compact
              ? 'inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-gradient-to-l from-rose-600 to-pink-600 px-2 text-[11px] font-extrabold text-white shadow-xs hover:from-rose-700 hover:to-pink-700 whitespace-nowrap'
              : 'inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-l from-rose-600 to-pink-600 px-3 py-1.5 text-xs font-extrabold text-white shadow-xs hover:from-rose-700 hover:to-pink-700 whitespace-nowrap'
          }
        >
          <Mic className="h-3.5 w-3.5 shrink-0" />
          <span>{label}</span>
        </button>
      )}

      {modalOpen && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4"
          onClick={handleCloseModal}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <Mic className="h-4 w-4 text-rose-600" />
                الأمر الصوتي الذكي
              </h3>
              <button
                type="button"
                disabled={processing}
                onClick={handleCloseModal}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11.5px] text-slate-600 leading-relaxed">
              {MODE_EXAMPLES[mode]}
            </p>

            {/* Mic Recorder Control */}
            <div className="flex flex-col items-center justify-center py-3 gap-3">
              {processing ? (
                <div className="flex flex-col items-center gap-2 text-indigo-700">
                  <Loader2 className="h-12 w-12 animate-spin" />
                  <span className="text-xs font-extrabold">جارٍ تحليل الصوت وتعبئة البيانات تلقائياً...</span>
                </div>
              ) : recording ? (
                <>
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="flex h-20 w-20 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg ring-8 ring-rose-100 animate-pulse hover:bg-rose-700"
                    aria-label="إيقاف التسجيل وإرسال"
                  >
                    <Square className="h-7 w-7 fill-white" />
                  </button>
                  <div className="text-center">
                    <p className="font-mono text-base font-black text-rose-700 tabular-nums">
                      {mm}:{ss}
                    </p>
                    <p className="text-xs font-bold text-slate-600">
                      تحدث الآن... ثم اضغط المربع الأحمر للتحليل والتسجيل
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void startRecording()}
                    className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg ring-8 ring-emerald-50 hover:bg-emerald-700"
                    aria-label="بدء التسجيل الصوتي"
                  >
                    <Mic className="h-8 w-8" />
                  </button>
                  <p className="text-xs font-bold text-slate-600">اضغط الميكروفون وابدأ بالتحدث</p>
                </>
              )}
            </div>

            {/* Optional Quick Text Command Fallback */}
            {!recording && !processing && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!textFallback.trim()) return;
                  void sendToVoiceApi({ textCommand: textFallback.trim() });
                }}
                className="pt-2 border-t border-slate-100 flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={textFallback}
                  onChange={(e) => setTextFallback(e.target.value)}
                  placeholder="أو اكتب الأمر هنا (إملاء بالكيبورد)..."
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-rose-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!textFallback.trim()}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                  تنفيذ
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
};
