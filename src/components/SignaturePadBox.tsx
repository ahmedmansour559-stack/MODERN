import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenLine } from 'lucide-react';

export interface SignaturePayload {
  signatureDataUrl: string;
  signedName: string;
}

interface SignaturePadBoxProps {
  title: string;
  nameLabel: string;
  namePlaceholder?: string;
  signerName: string;
  onSignerNameChange: (val: string) => void;
  submitLabel?: string;
  saving?: boolean;
  onSave?: (payload: SignaturePayload) => void | Promise<void>;
  onCancel?: () => void;
  placeholderText?: string;
  accent?: 'sky' | 'indigo' | 'emerald';
  helperNote?: string;
  nameOptions?: string[];
  nameOptionsPlaceholder?: string;
  /** Optional ref-exposed helper for inline form mode where parent reads signature */
  onSignatureChange?: (dataUrl: string) => void;
}

const ACCENT_STYLES = {
  sky: {
    box: 'border-sky-300 bg-sky-50/40',
    icon: 'text-sky-600',
    pad: 'border-sky-300',
    btn: 'bg-sky-600 hover:bg-sky-700',
  },
  indigo: {
    box: 'border-indigo-300 bg-indigo-50/40',
    icon: 'text-indigo-600',
    pad: 'border-indigo-300',
    btn: 'bg-indigo-600 hover:bg-indigo-700',
  },
  emerald: {
    box: 'border-emerald-300 bg-emerald-50/40',
    icon: 'text-emerald-600',
    pad: 'border-emerald-300',
    btn: 'bg-emerald-600 hover:bg-emerald-700',
  },
};

export const SignaturePadBox: React.FC<SignaturePadBoxProps> = ({
  title,
  nameLabel,
  namePlaceholder = 'اكتب الاسم الكامل',
  signerName,
  onSignerNameChange,
  submitLabel,
  saving = false,
  onSave,
  onCancel,
  placeholderText = 'وقّع هنا',
  accent = 'sky',
  helperNote,
  nameOptions,
  nameOptionsPlaceholder = 'اختر الفني من القائمة (أو اكتب الاسم بالأسفل)',
  onSignatureChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const onSignatureChangeRef = useRef(onSignatureChange);
  onSignatureChangeRef.current = onSignatureChange;

  const [hasStroke, setHasStroke] = useState(false);
  const [error, setError] = useState('');

  const styles = ACCENT_STYLES[accent];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const preventTouchScroll = (ev: TouchEvent) => {
      ev.preventDefault();
    };
    const handleWindowUp = () => {
      if (!drawingRef.current) return;
      drawingRef.current = false;
      lastPointRef.current = null;
      if (onSignatureChangeRef.current && canvasRef.current) {
        const dataUrl = exportCrispPng(canvasRef.current);
        if (dataUrl.length <= 100000) {
          onSignatureChangeRef.current(dataUrl);
        }
      }
    };
    canvas.addEventListener('touchmove', preventTouchScroll, { passive: false });
    window.addEventListener('pointerup', handleWindowUp);
    window.addEventListener('pointercancel', handleWindowUp);
    return () => {
      canvas.removeEventListener('touchmove', preventTouchScroll);
      window.removeEventListener('pointerup', handleWindowUp);
      window.removeEventListener('pointercancel', handleWindowUp);
    };
  }, []);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const exportCrispPng = (canvas: HTMLCanvasElement): string => {
    const renderScaled = (scale: number) => {
      const out = document.createElement('canvas');
      out.width = Math.round(canvas.width * scale);
      out.height = Math.round(canvas.height * scale);
      const outCtx = out.getContext('2d');
      if (outCtx) {
        outCtx.fillStyle = '#ffffff';
        outCtx.fillRect(0, 0, out.width, out.height);
        outCtx.drawImage(canvas, 0, 0, out.width, out.height);
        return out.toDataURL('image/png');
      }
      return canvas.toDataURL('image/png');
    };
    let png = renderScaled(1);
    if (png.length > 95000) png = renderScaled(0.75);
    if (png.length > 95000) png = renderScaled(0.55);
    return png;
  };

  const emitChange = () => {
    if (!onSignatureChange || !canvasRef.current) return;
    const dataUrl = exportCrispPng(canvasRef.current);
    if (dataUrl.length <= 100000) {
      onSignatureChange(dataUrl);
    } else {
      setError('حجم التوقيع كبير جداً، يرجى مسح التوقيع وإعادة المحاولة بخط أبسط.');
    }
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
      // Some browsers/synthetic events disallow pointer capture; drawing still works via window listener
    }
    const point = getPoint(e);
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
    if (error) setError('');
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPointRef.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const point = getPoint(e);
    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    lastPointRef.current = point;
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    emitChange();
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
    setError('');
    if (onSignatureChange) onSignatureChange('');
  };

  const handleSubmit = async () => {
    if (!onSave) return;
    const cleanName = signerName.trim();
    if (cleanName.length < 2) {
      setError('يرجى كتابة الاسم الكامل للموقّع (حرفان على الأقل).');
      return;
    }
    if (!hasStroke || !canvasRef.current) {
      setError('يرجى رسم التوقيع داخل الإطار المخصص.');
      return;
    }
    const dataUrl = exportCrispPng(canvasRef.current);
    if (dataUrl.length > 100000) {
      setError('حجم التوقيع كبير جداً، يرجى مسح التوقيع وإعادة المحاولة بخط أبسط.');
      return;
    }
    setError('');
    try {
      await onSave({ signatureDataUrl: dataUrl, signedName: cleanName });
    } catch {
      setError('تعذّر حفظ التوقيع، تحقق من الاتصال والصلاحيات وحاول مرة أخرى.');
    }
  };

  return (
    <div className={`no-print rounded-2xl border-2 p-4 space-y-3 ${styles.box}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-900">
          <PenLine className={`h-4 w-4 shrink-0 ${styles.icon}`} />
          {title}
        </p>
        <button
          type="button"
          onClick={handleClear}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 min-h-[34px]"
        >
          <Eraser className="h-3.5 w-3.5" />
          مسح
        </button>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-700 mb-1">
          {nameLabel}
        </label>
        {nameOptions && nameOptions.length > 0 && (
          <select
            value={nameOptions.includes(signerName) ? signerName : ''}
            onChange={(e) => {
              if (e.target.value) {
                onSignerNameChange(e.target.value);
                if (error) setError('');
              }
            }}
            className="mb-2 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-hidden min-h-[42px]"
          >
            <option value="">{nameOptionsPlaceholder}</option>
            {nameOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        )}
        <input
          type="text"
          maxLength={100}
          value={signerName}
          onChange={(e) => {
            onSignerNameChange(e.target.value);
            if (error) setError('');
          }}
          placeholder={namePlaceholder}
          className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-hidden min-h-[42px]"
        />
      </div>

      <div>
        <p className="text-[11px] font-medium text-slate-600 mb-1">
          ارسم التوقيع بإصبعك أو بالماوس داخل الإطار أدناه:
        </p>
        <div className={`relative rounded-xl border-2 border-dashed bg-white overflow-hidden ${styles.pad}`}>
          <canvas
            ref={canvasRef}
            width={400}
            height={130}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="block w-full h-32 touch-none select-none cursor-crosshair"
            aria-label={title}
          />
          {!hasStroke && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
              {placeholderText}
            </span>
          )}
        </div>
      </div>

      {helperNote && <p className="text-[11px] text-slate-600 leading-relaxed">{helperNote}</p>}

      {error && (
        <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
          {error}
        </p>
      )}

      {onSave && submitLabel && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={handleSubmit}
            className={`flex-1 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold text-white disabled:opacity-60 min-h-[44px] ${styles.btn}`}
          >
            {saving ? 'جارٍ حفظ التوقيع...' : submitLabel}
          </button>
          {onCancel && (
            <button
              type="button"
              disabled={saving}
              onClick={onCancel}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
            >
              إلغاء
            </button>
          )}
        </div>
      )}
    </div>
  );
};
