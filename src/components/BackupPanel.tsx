import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  Database,
  Download,
  FolderOpen,
  HardDrive,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';

interface BackupPanelProps {
  collectionsData: Record<string, { id: string; [key: string]: unknown }[]>;
  onClearRecords?: (collections: string[]) => Promise<number>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

const RESTORABLE_COLLECTIONS = [
  'products',
  'orders',
  'maintenance',
  'technicians',
  'invoices',
  'quotations',
  'suppliers',
  'customers_ledger',
  'purchases',
  'expenses',
  'customer_receipts',
  'returns_ledger',
  'treasury_transfers',
  'feedback',
];

function serializeValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.toDate === 'function') {
      return { __mtcTimestamp: (obj.toDate as () => Date)().toISOString() };
    }
    if (Array.isArray(val)) return val.map(serializeValue);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) out[k] = serializeValue(v);
    }
    return out;
  }
  return val;
}

function deserializeValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.__mtcTimestamp === 'string') {
      return new Date(obj.__mtcTimestamp);
    }
    if (Array.isArray(val)) return val.map(deserializeValue);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = deserializeValue(v);
    }
    return out;
  }
  return val;
}

const CLEARABLE_TARGETS: { key: string; label: string; defaultChecked: boolean }[] = [
  { key: 'products', label: 'جميع الأصناف والمنتجات', defaultChecked: true },
  { key: 'invoices', label: 'جميع الفواتير', defaultChecked: true },
  { key: 'customers_ledger', label: 'جميع سجلات العملاء', defaultChecked: true },
  { key: 'maintenance', label: 'جميع كروت الصيانة', defaultChecked: true },
  { key: 'orders', label: 'جميع طلبات المتجر', defaultChecked: true },
  { key: 'customer_receipts', label: 'سندات قبض العملاء (اختياري)', defaultChecked: false },
  { key: 'quotations', label: 'عروض الأسعار (اختياري)', defaultChecked: false },
];

export const BackupPanel: React.FC<BackupPanelProps> = ({
  collectionsData,
  onClearRecords,
  onToast,
}) => {
  const [busy, setBusy] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [selectedToClear, setSelectedToClear] = useState<string[]>([
    'products',
    'invoices',
    'customers_ledger',
    'maintenance',
    'orders',
  ]);
  const [lastBackupLabel, setLastBackupLabel] = useState(() => {
    try {
      return window.localStorage.getItem('mtc_last_backup_at') || '';
    } catch {
      return '';
    }
  });
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const toggleClearTarget = (key: string) => {
    setConfirmClear(false);
    setSelectedToClear((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleExecuteClear = async () => {
    if (!onClearRecords || selectedToClear.length === 0) return;
    setClearing(true);
    try {
      await onClearRecords(selectedToClear);
      setConfirmClear(false);
    } finally {
      setClearing(false);
    }
  };

  const buildBackupJson = () => {
    const payload = {
      app: 'Modern Technology Center - Salalah',
      version: '2.0',
      exportedAt: new Date().toISOString(),
      collections: serializeValue(collectionsData),
    };
    return JSON.stringify(payload, null, 2);
  };

  const recordBackupStamp = () => {
    const nowLabel = new Date().toLocaleString('ar-OM');
    setLastBackupLabel(nowLabel);
    try {
      window.localStorage.setItem('mtc_last_backup_at', nowLabel);
    } catch {
      // ignore
    }
  };

  const handleSaveToWindowsFolder = async () => {
    const json = buildBackupJson();
    const suggestedName = `mtc-salalah-backup-${new Date().toISOString().slice(0, 10)}.json`;

    // File System Access API (Chrome / Edge on Windows lets owner choose ANY folder path!)
    const picker = (
      window as unknown as {
        showSaveFilePicker?: (opts: unknown) => Promise<{
          createWritable: () => Promise<{ write: (d: string) => Promise<void>; close: () => Promise<void> }>;
        }>;
      }
    ).showSaveFilePicker;

    if (typeof picker === 'function') {
      try {
        const handle = await picker({
          suggestedName,
          types: [
            {
              description: 'MTC Database Backup (JSON)',
              accept: { 'application/json': ['.json'] },
            },
          ],
        });
        const writable = await handle.createWritable();
        await writable.write(json);
        await writable.close();
        recordBackupStamp();
        onToast('تم حفظ النسخة الاحتياطية بنجاح في المسار الذي اخترته على الجهاز.', 'success');
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }

    // Standard browser download fallback
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = suggestedName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    recordBackupStamp();
    onToast(`تم تنزيل ملف النسخة الاحتياطية (${suggestedName}) بنجاح.`, 'success');
  };

  const handleSaveAndOpenGoogleDrive = async () => {
    await handleSaveToWindowsFolder();
    const a = document.createElement('a');
    a.href = 'https://drive.google.com/drive/my-drive';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    onToast('تم حفظ النسخة الاحتياطية وفتح Google Drive لرفعها مباشرة على حسابك السحابي.', 'info');
  };

  const restoreFromText = async (rawText: string) => {
    setBusy(true);
    try {
      const parsed = JSON.parse(rawText) as {
        collections?: Record<string, { id: string; [key: string]: unknown }[]>;
      };
      if (!parsed || typeof parsed !== 'object' || !parsed.collections) {
        onToast('ملف النسخة الاحتياطية غير صالح أو تالف.', 'error');
        return;
      }

      let restoredCount = 0;
      for (const colName of RESTORABLE_COLLECTIONS) {
        const rows = parsed.collections[colName];
        if (!Array.isArray(rows)) continue;
        for (const row of rows) {
          if (!row || typeof row.id !== 'string' || !row.id) continue;
          const { id, ...rest } = row;
          const clean = deserializeValue(rest) as Record<string, unknown>;
          await setDoc(doc(db, colName, id), clean, { merge: true });
          restoredCount += 1;
        }
      }
      onToast(`تم استرجاع ${restoredCount} سجل بنجاح من النسخة الاحتياطية!`, 'success');
    } catch {
      onToast('حدث خطأ أثناء استرجاع النسخة الاحتياطية. تأكد من اختيار ملف JSON صحيح.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePickRestoreFile = async () => {
    const picker = (
      window as unknown as {
        showOpenFilePicker?: (opts: unknown) => Promise<
          { getFile: () => Promise<File> }[]
        >;
      }
    ).showOpenFilePicker;

    if (typeof picker === 'function') {
      try {
        const [handle] = await picker({
          multiple: false,
          types: [
            {
              description: 'MTC Database Backup (JSON)',
              accept: { 'application/json': ['.json'] },
            },
          ],
        });
        const file = await handle.getFile();
        await restoreFromText(await file.text());
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    fileInputRef.current?.click();
  };

  const totalRecords = Object.values(collectionsData).reduce((s, arr) => s + arr.length, 0);

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <Database className="h-5 w-5 text-sky-600" />
          النسخ الاحتياطي واسترجاع قاعدة البيانات (Windows / Google Drive)
        </h3>
        <p className="text-xs text-slate-500 mt-0.5">
          احفظ نسخة كاملة من بيانات المركز في أي مجلد تحدده على جهازك في ويندوز أو على Google Drive، واسترجعها في أي وقت.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Local Windows Path Save */}
        <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-600 text-white">
              <HardDrive className="h-5 w-5" />
            </div>
            <h4 className="text-sm font-bold text-slate-900">حفظ نسخة محلية على Windows</h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              تتيح لك اختيار المجلد والمسار المحدد على القرص (D:\ أو Desktop أو فلاش USB) لحفظ ملف النسخة الاحتياطية.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleSaveToWindowsFolder}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-sky-700"
          >
            <Download className="h-4 w-4" />
            تحديد المسار وحفظ النسخة
          </button>
        </div>

        {/* Google Drive Backup */}
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <Cloud className="h-5 w-5" />
            </div>
            <h4 className="text-sm font-bold text-slate-900">نسخة سحابية على Google Drive</h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              يقوم بتجهيز وحفظ نسخة كاملة من قاعدة البيانات وفتح Google Drive مباشرة لرفعها والاحتفاظ بها سحابياً.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleSaveAndOpenGoogleDrive}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
          >
            <Upload className="h-4 w-4" />
            حفظ ورفع إلى Google Drive
          </button>
        </div>

        {/* Restore from Old Backup */}
        <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-600 text-white">
              <FolderOpen className="h-5 w-5" />
            </div>
            <h4 className="text-sm font-bold text-slate-900">استرجاع نسخة احتياطية قديمة</h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              اختر ملف النسخة الاحتياطية (.json) من جهازك لاسترجاع المنتجات والفواتير وعروض الأسعار والمحاسبة بأمان.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handlePickRestoreFile}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderOpen className="h-4 w-4" />}
            {busy ? 'جارٍ استرجاع البيانات...' : 'اختيار ملف واسترجاع النسخة'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) await restoreFromText(await f.text());
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {/* Live Snapshot Summary */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
        <span>
          إجمالي السجلات المشمولة في النسخة الاحتياطية الحالية:{' '}
          <strong className="text-slate-900 tabular-nums">{totalRecords}</strong> سجل (المتجر،
          الطلبات، الصيانة، الفواتير، عروض الأسعار، الموردون، المحاسبة، الخزينة).
        </span>
        {lastBackupLabel && (
          <span className="text-emerald-700 font-semibold">آخر نسخة محفوظة: {lastBackupLabel}</span>
        )}
      </div>

      {/* Owner-Only Bulk Clear Records (Products, Invoices, Customers) */}
      {onClearRecords && (
        <div className="rounded-2xl border-2 border-rose-200 bg-rose-50/50 p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white">
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-rose-950">
                حذف وتصفير السجلات (الأصناف · الفواتير · العملاء · الصيانة · طلبات المتجر)
              </h4>
              <p className="text-xs text-rose-800 mt-0.5 leading-relaxed">
                يمكنك حذف كافة السجلات المحددة نهائياً من قاعدة البيانات للبدء بسجلات نظيفة. يُنصح
                بحفظ نسخة احتياطية أعلاه قبل الحذف.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {CLEARABLE_TARGETS.map((item) => {
              const checked = selectedToClear.includes(item.key);
              const count = collectionsData[item.key]?.length ?? 0;
              return (
                <label
                  key={item.key}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold cursor-pointer transition-colors ${
                    checked
                      ? 'border-rose-400 bg-white text-rose-950'
                      : 'border-rose-200/70 bg-white/60 text-slate-600 hover:bg-white'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={clearing}
                      onChange={() => toggleClearTarget(item.key)}
                      className="h-4 w-4 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                    />
                    <span>{item.label}</span>
                  </span>
                  <span className="rounded-md bg-rose-100 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-800 tabular-nums">
                    {count}
                  </span>
                </label>
              );
            })}
          </div>

          {!confirmClear ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={clearing || selectedToClear.length === 0}
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50 min-h-[42px]"
              >
                <Trash2 className="h-4 w-4" />
                حذف السجلات المحددة نهائياً
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-rose-300 bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-xs font-bold text-rose-900">
                <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                هل أنت متأكد من حذف جميع السجلات المحددة نهائياً؟ لا يمكن التراجع بعد التنفيذ.
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={clearing}
                  onClick={handleExecuteClear}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60 min-h-[40px]"
                >
                  {clearing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  {clearing ? 'جارٍ الحذف...' : 'تأكيد الحذف النهائي'}
                </button>
                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => setConfirmClear(false)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[40px]"
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
