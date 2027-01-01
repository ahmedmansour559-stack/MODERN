import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Database,
  Download,
  FolderOpen,
  HardDrive,
  Loader2,
  RefreshCw,
  Server,
  Trash2,
  Upload,
} from 'lucide-react';
import { doc, setDoc } from 'firebase/firestore';
import { db, signInWithGoogle } from '../lib/firebase';
import { sanitizeFormPayload } from '../lib/sanitize';
import {
  createLocalServerSnapshot,
  fetchLocalConflicts,
  fetchLocalServerHealth,
  getConfiguredLocalServerUrl,
  getLocalAuthHeaders,
  resolveLocalConflict,
  setConfiguredLocalServerUrl,
  triggerLocalDeltaSync,
  type LocalConflictItem,
  type LocalServerHealth,
} from '../lib/localSyncClient';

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
  { key: 'expenses', label: 'سندات الصرف والمصروفات (اختياري)', defaultChecked: false },
  { key: 'purchases', label: 'فواتير المشتريات (اختياري)', defaultChecked: false },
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

  // Local LAN Server & Delta Sync state
  const [localServerUrl, setLocalServerUrl] = useState<string>(() => getConfiguredLocalServerUrl());
  const [localHealth, setLocalHealth] = useState<LocalServerHealth | null>(null);
  const [localConflicts, setLocalConflicts] = useState<LocalConflictItem[]>([]);
  const [checkingLocal, setCheckingLocal] = useState(false);
  const [syncingLocal, setSyncingLocal] = useState(false);

  const refreshLocalServerStatus = async (overrideUrl?: string) => {
    const target = (overrideUrl ?? localServerUrl).trim();
    if (!target) {
      setLocalHealth(null);
      setLocalConflicts([]);
      return;
    }
    setCheckingLocal(true);
    try {
      const h = await fetchLocalServerHealth(target);
      setLocalHealth(h);
      if (h) {
        const c = await fetchLocalConflicts(target);
        setLocalConflicts(c);
      } else {
        setLocalConflicts([]);
      }
    } finally {
      setCheckingLocal(false);
    }
  };

  useEffect(() => {
    if (localServerUrl) {
      void refreshLocalServerStatus(localServerUrl);
    }
  }, []);

  const handleSaveLocalUrl = () => {
    setConfiguredLocalServerUrl(localServerUrl);
    void refreshLocalServerStatus(localServerUrl);
    onToast('تم تحديث رابط السيرفر المحلي وجارٍ التحقق من الاتصال.', 'info');
  };

  const handleTriggerDeltaSync = async () => {
    setSyncingLocal(true);
    try {
      const target = localServerUrl.trim().replace(/\/+$/, '');
      let mirroredUpserted = 0;
      let mirroredDeleted = 0;
      let mirrorDone = false;
      // 1) Instantly mirror ALL currently loaded online collections (including emptied [] collections so deletions sync!)
      if (target && Object.keys(collectionsData).length > 0 && navigator.onLine) {
        try {
          const serialized: Record<string, unknown[]> = {};
          const partialCollections: string[] = [];
          const queryLimits: Record<string, number> = {
            invoices: 300,
            quotations: 120,
            maintenance: 100,
            orders: 100,
            customers_ledger: 1500,
            suppliers: 1000,
            purchases: 200,
            expenses: 250,
            customer_receipts: 250,
            returns_ledger: 120,
            treasury_transfers: 80,
            shortages: 200,
            feedback: 80,
          };
          for (const [k, arr] of Object.entries(collectionsData)) {
            if (!Array.isArray(arr)) continue;
            serialized[k] = arr.map((item) => serializeValue(item));
            if (queryLimits[k] && arr.length >= queryLimits[k]) {
              partialCollections.push(k);
            }
          }
          if (Object.keys(serialized).length > 0) {
            const headers = await getLocalAuthHeaders(true);
            const mResp = await fetch(`${target}/api/local/mirror-from-app`, {
              method: 'POST',
              credentials: 'same-origin',
              headers,
              body: JSON.stringify({ collections: serialized, partialCollections }),
            });
            if (mResp.ok) {
              const mJson = (await mResp.json()) as {
                upserted?: number;
                deleted?: number;
                mirroredCount?: number;
              };
              mirroredUpserted = mJson.upserted || 0;
              mirroredDeleted = mJson.deleted || 0;
              mirrorDone = true;
            }
          }
        } catch {
          // continue to delta sync
        }
      }

      // 2) Run cloud delta sync (pushes any local outbox changes + pulls cloud updates & deletions)
      const res = await triggerLocalDeltaSync(localServerUrl);
      if (res.ok || mirrorDone) {
        const totalUpdated = mirroredUpserted + (res.pulled || 0) + (res.pushed || 0);
        const totalDeleted = mirroredDeleted + (res.deleted || 0);
        const summaryParts: string[] = [];
        if (totalUpdated > 0) summaryParts.push(`تحديث ${totalUpdated} سجل`);
        if (totalDeleted > 0) summaryParts.push(`حذف/تصفير ${totalDeleted} سجل`);
        onToast(
          summaryParts.length > 0
            ? `تمت المزامنة بنجاح — ${summaryParts.join(' و')} في قاعدة البيانات المحلية!`
            : 'قاعدة البيانات المحلية متطابقة بالكامل مع السحابة الآن!',
          'success',
        );
      } else if (res.reason === 'no_internet') {
        onToast('الإنترنت غير متصل حالياً — السيرفر المحلي يحفظ كل التعديلات وسيزامنها فور عودة النت.', 'warning');
      } else if (res.reason === 'waiting_for_owner_browser_token') {
        onToast(
          'أنت داخل بالوضع المحلي فقط — اضغط «ربط حساب السحابة للمزامنة (Google)» لتفويض السيرفر بالمزامنة مع Firebase.',
          'warning',
        );
      } else {
        onToast(res.error || 'تعذّر إتمام المزامنة، تأكد من تشغيل السيرفر المحلي.', 'error');
      }
      await refreshLocalServerStatus(localServerUrl);
    } finally {
      setSyncingLocal(false);
    }
  };

  const handleLinkCloudForSync = async () => {
    setSyncingLocal(true);
    try {
      const cred = await signInWithGoogle();
      const token = await cred.user.getIdToken(true);
      const target = localServerUrl.trim().replace(/\/+$/, '');
      if (target && token) {
        await fetch(`${target}/api/local/auth-token`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const res = await triggerLocalDeltaSync(target);
        if (res.ok) {
          onToast(
            `تم ربط السحابة والمزامنة بنجاح — تم سحب ${res.pulled || 0} سجل ورفع ${res.pushed || 0} سجل إلى قاعدة البيانات المحلية!`,
            'success',
          );
        } else {
          onToast(res.error || 'تم ربط الحساب — اضغط مزامنة مرة أخرى.', 'info');
        }
        await refreshLocalServerStatus(target);
      }
    } catch {
      onToast('تعذّر ربط حساب Google للسحابة — تأكد من اتصال الإنترنت والسماح بالنوافذ المنبثقة.', 'error');
    } finally {
      setSyncingLocal(false);
    }
  };

  const handleLocalSnapshot = async () => {
    const res = await createLocalServerSnapshot(localServerUrl);
    if (res.ok) {
      onToast(`تم حفظ نسخة احتياطية فورية على السيرفر المحلي (${res.filePath || 'snapshots'}).`, 'success');
    } else {
      onToast('تعذّر حفظ النسخة على السيرفر المحلي.', 'error');
    }
  };

  const handleResolveConflictItem = async (
    id: string,
    choice: 'keep_current' | 'restore_local' | 'apply_remote',
  ) => {
    const ok = await resolveLocalConflict(id, choice, localServerUrl);
    if (ok) {
      onToast('تم حل التعارض وتحديث السجل بنجاح.', 'success');
      await refreshLocalServerStatus(localServerUrl);
    }
  };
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
          const clean = sanitizeFormPayload(
            deserializeValue(rest) as Record<string, unknown>,
          );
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

      {/* Local LAN Server & Delta Cloud Sync Panel */}
      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Server className="h-5 w-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-indigo-950">
                السيرفر المحلي للمحل + المزامنة التلقائية للجديد فقط (LAN Offline + Delta Sync)
              </h4>
              <p className="text-xs text-indigo-800/90 mt-0.5 leading-relaxed">
                يعمل تلقائياً وفورياً مع التغييرات والحذف عند توفر الإنترنت (وبالضغط على زر المزامنة عند الرغبة). شغّل <code className="font-mono bg-white px-1.5 py-0.5 rounded">local-server\start-local-server.bat</code> على كمبيوتر المحل، أو <code className="font-mono bg-white px-1.5 py-0.5 rounded">install-autostart.bat</code> للتشغيل التلقائي مع ويندوز.
              </p>
            </div>
          </div>
          {localHealth ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5" />
              متصل بالسيرفر المحلي ({localHealth.engine})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-200/80 px-3 py-1 text-xs font-bold text-slate-700">
              الوضع السحابي المباشر (Firebase)
            </span>
          )}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="url"
            dir="ltr"
            value={localServerUrl}
            onChange={(e) => setLocalServerUrl(e.target.value)}
            placeholder="http://192.168.1.50:3000"
            className="flex-1 rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={checkingLocal}
            onClick={handleSaveLocalUrl}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {checkingLocal ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            فحص / ربط السيرفر
          </button>
        </div>

        {localHealth && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
              <div className="rounded-xl border border-indigo-100 bg-white p-2.5">
                <p className="text-[11px] text-slate-500">السجلات المحلية</p>
                <p className="text-base font-black text-slate-900 tabular-nums">{localHealth.totalDocs}</p>
              </div>
              <div className="rounded-xl border border-indigo-100 bg-white p-2.5">
                <p className="text-[11px] text-slate-500">بانتظار المزامنة</p>
                <p className="text-base font-black text-amber-700 tabular-nums">{localHealth.pendingSync}</p>
              </div>
              <div className="rounded-xl border border-indigo-100 bg-white p-2.5">
                <p className="text-[11px] text-slate-500">تعارضات مفتوحة</p>
                <p className="text-base font-black text-rose-700 tabular-nums">{localHealth.unresolvedConflicts}</p>
              </div>
              <div className="rounded-xl border border-indigo-100 bg-white p-2.5">
                <p className="text-[11px] text-slate-500">حالة الإنترنت</p>
                <p className={`text-xs font-extrabold mt-1 ${localHealth.online ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {localHealth.online ? 'متصل بالسحابة' : 'محلي (أوفلاين)'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!localHealth.hasCloudAuthToken && localHealth.online && (
                <button
                  type="button"
                  disabled={syncingLocal}
                  onClick={handleLinkCloudForSync}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-amber-700 disabled:opacity-50 shadow-xs"
                >
                  {syncingLocal ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
                  ربط حساب السحابة للمزامنة (Google)
                </button>
              )}
              <button
                type="button"
                disabled={syncingLocal}
                onClick={handleTriggerDeltaSync}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {syncingLocal ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
                مزامنة الجديد فقط الآن (يدوي)
              </button>
              <button
                type="button"
                onClick={handleLocalSnapshot}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-white px-4 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-50"
              >
                <HardDrive className="h-3.5 w-3.5" />
                حفظ لقطة احتياطية على السيرفر
              </button>
              {localHealth.lanUrls.length > 0 && (
                <span className="text-[11px] text-slate-600">
                  روابط الواي فاي:{' '}
                  <strong className="font-mono text-indigo-900" dir="ltr">
                    {localHealth.lanUrls.join(' · ')}
                  </strong>
                </span>
              )}
            </div>

            {localConflicts.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                <p className="text-xs font-extrabold text-amber-950 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  تعارضات متزامنة بين مستخدمَين تحتاج مراجعة المالك ({localConflicts.length}):
                </p>
                {localConflicts.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-lg border border-amber-200 bg-white p-2.5 text-xs space-y-1.5"
                  >
                    <p className="font-bold text-slate-800">
                      {c.collection} / <span className="font-mono">{c.docId}</span> — الحقل: <strong>{c.field}</strong>
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded bg-slate-50 p-1.5">
                        القيمة السابقة ({c.localActor}): <code className="font-mono">{JSON.stringify(c.localValue)}</code>
                      </div>
                      <div className="rounded bg-indigo-50 p-1.5">
                        القيمة الواردة ({c.remoteActor}): <code className="font-mono">{JSON.stringify(c.remoteValue)}</code>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleResolveConflictItem(c.id, 'keep_current')}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                      >
                        اعتماد الحالي
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveConflictItem(c.id, 'restore_local')}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700"
                      >
                        استرجاع السابق
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveConflictItem(c.id, 'apply_remote')}
                        className="rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-800"
                      >
                        تطبيق الوارد
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
