import React, { useRef, useState } from 'react';
import { Camera, Image as ImageIcon, KeyRound, Loader2, Sparkles, X } from 'lucide-react';
import {
  getSavedGeminiKey,
  saveLocalGeminiKey,
  scanDocumentWithAI,
  type ScanCatalogContext,
  type ScannedExpenseResult,
  type ScannedPurchaseResult,
} from '../lib/documentScanner';

interface CameraScanButtonProps {
  mode: 'purchase' | 'expense';
  compact?: boolean;
  label?: string;
  catalogContext?: ScanCatalogContext;
  onScannedPurchase?: (data: ScannedPurchaseResult) => void;
  onScannedExpense?: (data: ScannedExpenseResult) => void;
  onNotify?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const CameraScanButton: React.FC<CameraScanButtonProps> = ({
  mode,
  compact = false,
  label,
  catalogContext,
  onScannedPurchase,
  onScannedExpense,
  onNotify,
}) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [scanning, setScanning] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState(() => getSavedGeminiKey());

  const runScan = async (file: File, explicitKey?: string) => {
    setPickerOpen(false);
    setScanning(true);
    try {
      if (mode === 'purchase') {
        const res = await scanDocumentWithAI<ScannedPurchaseResult>(
          'purchase',
          file,
          catalogContext,
          explicitKey,
        );
        if (!res.ok) {
          if (res.code === 'MISSING_API_KEY' || res.code === 'INVALID_API_KEY') {
            setPendingFile(file);
            setKeyModalOpen(true);
            onNotify?.(res.message, 'warning');
          } else {
            onNotify?.(res.message, 'error');
          }
          return;
        }
        onScannedPurchase?.(res.data);
      } else {
        const res = await scanDocumentWithAI<ScannedExpenseResult>(
          'expense',
          file,
          catalogContext,
          explicitKey,
        );
        if (!res.ok) {
          if (res.code === 'MISSING_API_KEY' || res.code === 'INVALID_API_KEY') {
            setPendingFile(file);
            setKeyModalOpen(true);
            onNotify?.(res.message, 'warning');
          } else {
            onNotify?.(res.message, 'error');
          }
          return;
        }
        onScannedExpense?.(res.data);
      }
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'حدث خطأ أثناء قراءة الصورة.',
        'error',
      );
    } finally {
      setScanning(false);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void runScan(file);
  };

  const handleSaveKeyAndRetry = async () => {
    const cleaned = apiKeyInput.trim();
    if (cleaned.length < 15) {
      onNotify?.('يرجى لصق مفتاح Gemini API صحيح.', 'warning');
      return;
    }
    saveLocalGeminiKey(cleaned);
    setKeyModalOpen(false);
    if (pendingFile) {
      const f = pendingFile;
      setPendingFile(null);
      await runScan(f, cleaned);
    } else {
      onNotify?.('تم حفظ مفتاح الذكاء الاصطناعي — يمكنك الآن تصوير الفواتير مباشرة.', 'success');
    }
  };

  const buttonText =
    label || (mode === 'purchase' ? 'تصوير فاتورة' : 'تصوير إيصال');

  return (
    <div className="relative inline-flex">
      {/* Hidden native camera input (opens rear phone camera directly on Android/iOS) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />
      {/* Hidden gallery input (pick existing photo / screenshot) */}
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      <button
        type="button"
        disabled={scanning}
        onClick={() => setPickerOpen((v) => !v)}
        title="قراءة الفاتورة بالكاميرا تلقائياً بالذكاء الاصطناعي"
        className={
          compact
            ? 'inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-gradient-to-l from-violet-600 to-indigo-600 px-2 text-[11px] font-extrabold text-white shadow-xs hover:from-violet-700 hover:to-indigo-700 disabled:opacity-60 whitespace-nowrap'
            : 'inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-l from-violet-600 to-indigo-600 px-3 py-1.5 text-xs font-extrabold text-white shadow-xs hover:from-violet-700 hover:to-indigo-700 disabled:opacity-60 whitespace-nowrap'
        }
      >
        {scanning ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
        ) : (
          <Camera className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{scanning ? 'جارٍ القراءة...' : buttonText}</span>
      </button>

      {/* Quick Camera / Gallery Chooser */}
      {pickerOpen && !scanning && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setPickerOpen(false)}
          />
          <div
            dir="rtl"
            className="absolute left-0 top-full z-50 mt-1.5 w-52 rounded-xl border border-indigo-200 bg-white p-1.5 shadow-xl space-y-1"
          >
            <div className="px-2 py-1 text-[10.5px] font-extrabold text-indigo-800 flex items-center gap-1 border-b border-slate-100">
              <Sparkles className="h-3.5 w-3.5 text-violet-600" />
              قراءة ذكية تلقائية
            </div>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-bold text-slate-800 hover:bg-indigo-50 hover:text-indigo-900"
            >
              <Camera className="h-4 w-4 text-violet-600 shrink-0" />
              تصوير مباشر بالكاميرا
            </button>
            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-bold text-slate-800 hover:bg-indigo-50 hover:text-indigo-900"
            >
              <ImageIcon className="h-4 w-4 text-sky-600 shrink-0" />
              اختيار صورة من المعرض
            </button>
            <button
              type="button"
              onClick={() => {
                setPickerOpen(false);
                setKeyModalOpen(true);
              }}
              className="w-full flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-50 border-t border-slate-100"
            >
              <KeyRound className="h-3.5 w-3.5 text-amber-600 shrink-0" />
              إعداد مفتاح Gemini API
            </button>
          </div>
        </>
      )}

      {/* One-Time Gemini API Key Setup Modal (only appears if server env var not yet configured) */}
      {keyModalOpen && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 p-4"
          onClick={() => setKeyModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                <KeyRound className="h-4 w-4 text-violet-600" />
                تفعيل قراءة الفواتير بالذكاء الاصطناعي
              </h3>
              <button
                type="button"
                onClick={() => setKeyModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              لتشغيل قراءة فواتير المشتريات والمصروفات بالكاميرا، ألصق مفتاح{' '}
              <strong dir="ltr">Gemini API Key</strong> المجاني من{' '}
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="text-indigo-700 font-bold underline"
              >
                Google AI Studio
              </a>{' '}
              (يُحفظ مرة واحدة على جهازك، أو أضفه باسم{' '}
              <code dir="ltr" className="bg-slate-100 px-1 rounded">GEMINI_API_KEY</code> في Vercel ليعمل لكل الموظفين تلقائياً).
            </p>
            <input
              type="password"
              dir="ltr"
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder="AIzaSy..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs font-mono focus:border-violet-600 focus:outline-none"
            />
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setKeyModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => void handleSaveKeyAndRetry()}
                className="rounded-xl bg-violet-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-violet-700"
              >
                {pendingFile ? 'حفظ وقراءة الصورة الآن' : 'حفظ المفتاح'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
