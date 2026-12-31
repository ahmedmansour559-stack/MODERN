import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  Plus,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  Sparkles,
  Trash2,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import {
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

interface ScannedPageItem {
  id: string;
  file: File;
  previewUrl: string;
}

interface CameraDeviceInfo {
  deviceId: string;
  label: string;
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
  const nativeCameraRef = useRef<HTMLInputElement | null>(null);
  const galleryMultiRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const isMobileDevice = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
  }, []);

  const isInsecureLanHttp = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const host = window.location.hostname;
    return !window.isSecureContext && host !== 'localhost' && host !== '127.0.0.1';
  }, []);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [pages, setPages] = useState<ScannedPageItem[]>([]);
  const [enhanceDocument, setEnhanceDocument] = useState(true);
  const [batchMode, setBatchMode] = useState<'merge' | 'separate'>('merge');
  // Wide rectangular (16:9) viewfinder by default on PC for easy document/invoice scanning
  const [frameShape, setFrameShape] = useState<'wide' | 'portrait'>('wide');

  // Live Camera state (with device enumeration + readiness & permission detection)
  const [activeStream, setActiveStream] = useState<MediaStream | null>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [blackFrameHint, setBlackFrameHint] = useState(false);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [cameraDevices, setCameraDevices] = useState<CameraDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [liveCameraError, setLiveCameraError] = useState<string | null>(null);
  const [flashEffect, setFlashEffect] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState('');

  const [queuedResults, setQueuedResults] = useState<
    Array<ScannedPurchaseResult | ScannedExpenseResult>
  >([]);
  const [queuedIdx, setQueuedIdx] = useState(0);

  const liveCameraActive = Boolean(activeStream);

  const stopLiveCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setActiveStream(null);
    setVideoReady(false);
    setBlackFrameHint(false);
  }, []);

  useEffect(() => {
    return () => {
      stopLiveCamera();
    };
  }, [stopLiveCamera]);

  // Attach MediaStream cleanly AFTER React mounts <video>, and verify real frames are flowing
  useEffect(() => {
    const video = videoRef.current;
    if (!activeStream || !video) return;

    let cancelled = false;
    setVideoReady(false);
    setBlackFrameHint(false);

    video.srcObject = activeStream;
    video.muted = true;
    video.playsInline = true;

    const markReadyIfHasFrames = () => {
      if (cancelled) return;
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setVideoReady(true);
        setBlackFrameHint(false);
      }
    };

    const tryPlay = () => {
      void video
        .play()
        .then(() => markReadyIfHasFrames())
        .catch(() => {});
    };

    video.addEventListener('loadedmetadata', tryPlay);
    video.addEventListener('loadeddata', markReadyIfHasFrames);
    video.addEventListener('playing', markReadyIfHasFrames);
    video.addEventListener('canplay', markReadyIfHasFrames);
    tryPlay();

    const blackCheckTimer = window.setTimeout(() => {
      if (cancelled) return;
      if (!video.videoWidth || !video.videoHeight) {
        setBlackFrameHint(true);
        return;
      }
      setVideoReady(true);
      try {
        const c = document.createElement('canvas');
        c.width = 32;
        c.height = 24;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, 32, 24);
          const pixels = ctx.getImageData(0, 0, 32, 24).data;
          let sumLuma = 0;
          for (let i = 0; i < pixels.length; i += 4) {
            sumLuma += pixels[i] + pixels[i + 1] + pixels[i + 2];
          }
          if (sumLuma / (32 * 24 * 3) < 4) {
            setBlackFrameHint(true);
          }
        }
      } catch {
        // ignore canvas read error
      }
    }, 2200);

    return () => {
      cancelled = true;
      window.clearTimeout(blackCheckTimer);
      video.removeEventListener('loadedmetadata', tryPlay);
      video.removeEventListener('loadeddata', markReadyIfHasFrames);
      video.removeEventListener('playing', markReadyIfHasFrames);
      video.removeEventListener('canplay', markReadyIfHasFrames);
    };
  }, [activeStream]);

  const refreshCameraList = useCallback(async () => {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== 'function') {
      return [] as CameraDeviceInfo[];
    }
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const vids = all
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `كاميرا ${idx + 1}`,
        }));
      setCameraDevices(vids);
      return vids;
    } catch {
      return [] as CameraDeviceInfo[];
    }
  }, []);

  const startLiveCamera = useCallback(
    async (explicitDeviceId?: string) => {
      setLiveCameraError(null);
      setBlackFrameHint(false);
      setPermissionBlocked(false);

      // On HTTP LAN phones, browsers block getUserMedia — open native phone camera immediately instead!
      if (isInsecureLanHttp || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        if (isMobileDevice) {
          nativeCameraRef.current?.click();
          onNotify?.(
            'تم فتح كاميرا الهاتف مباشرة (تعمل على الشبكة المحلية بدون الحاجة لإذن المتصفح).',
            'info',
          );
          return;
        }
        setLiveCameraError(
          'الكاميرا المباشرة داخل المتصفح تحتاج رابط آمن (HTTPS أو localhost) — استخدم زر «تصوير بكاميرا الهاتف» أو «اختيار صور متعددة» أدناه.',
        );
        return;
      }

      stopLiveCamera();

      let targetDeviceId = explicitDeviceId ?? selectedDeviceId;
      if (!targetDeviceId) {
        const list = await refreshCameraList();
        const nonIr =
          list.find(
            (d) =>
              d.label &&
              !/\b(ir|infrared|virtual|obs|snap|manycam)\b/i.test(d.label) &&
              /back|rear|environment/i.test(d.label),
          ) ||
          list.find(
            (d) => d.label && !/\b(ir|infrared|virtual|obs|snap|manycam)\b/i.test(d.label),
          );
        if (nonIr?.deviceId) {
          targetDeviceId = nonIr.deviceId;
        }
      }

      const attempts: MediaStreamConstraints[] = [];
      if (targetDeviceId) {
        attempts.push({
          video: {
            deviceId: { exact: targetDeviceId },
            width: { ideal: 1280 },
            height: { ideal: 720 },
            aspectRatio: { ideal: 16 / 9 },
          },
          audio: false,
        });
        attempts.push({
          video: { deviceId: { exact: targetDeviceId } },
          audio: false,
        });
      }
      attempts.push({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          aspectRatio: { ideal: 16 / 9 },
        },
        audio: false,
      });
      attempts.push({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      attempts.push({ video: true, audio: false });

      let stream: MediaStream | null = null;
      let lastErr: unknown = null;
      for (const constraints of attempts) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
          if (stream && stream.getVideoTracks().length > 0) break;
        } catch (err) {
          lastErr = err;
          const errName = (err as { name?: string })?.name || '';
          if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
            break;
          }
        }
      }

      if (!stream) {
        const errName = (lastErr as { name?: string })?.name || '';
        const msg = lastErr instanceof Error ? lastErr.message : '';
        if (
          errName === 'NotAllowedError' ||
          errName === 'PermissionDeniedError' ||
          msg.toLowerCase().includes('permission') ||
          msg.toLowerCase().includes('denied')
        ) {
          setPermissionBlocked(true);
          setLiveCameraError(null);
        } else {
          setLiveCameraError(
            msg.toLowerCase().includes('notfound') || msg.toLowerCase().includes('device')
              ? 'لا توجد كاميرا متصلة بهذا الجهاز — يمكنك اختيار صور الفواتير من الجهاز مباشرة.'
              : msg.toLowerCase().includes('notreadable') || msg.toLowerCase().includes('in use')
                ? 'الكاميرا مستخدمة حالياً في برنامج آخر — أغلقه أو اختر كاميرا أخرى.'
                : 'تعذّر فتح الكاميرا المباشرة — يمكنك استخدام زر «كاميرا الهاتف» أو «اختيار صور متعددة».',
          );
        }
        return;
      }

      streamRef.current = stream;
      const trackSettings = stream.getVideoTracks()[0]?.getSettings?.();
      if (trackSettings?.deviceId) {
        setSelectedDeviceId(trackSettings.deviceId);
      }
      setActiveStream(stream);
      void refreshCameraList();
    },
    [selectedDeviceId, stopLiveCamera, refreshCameraList, isInsecureLanHttp, isMobileDevice, onNotify],
  );

  const appendFilesToQueue = useCallback((files: FileList | File[]) => {
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (arr.length === 0) return;
    const additions: ScannedPageItem[] = arr.map((file) => ({
      id: `pg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setPages((prev) => [...prev, ...additions].slice(0, 12));
  }, []);

  const handleSnapFromLiveVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      onNotify?.('الكاميرا لا تعرض صورة بعد — انتظر ثانية أو بدّل الكاميرا من القائمة.', 'warning');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (enhanceDocument && 'filter' in ctx) {
      ctx.filter = 'contrast(1.22) brightness(1.05) saturate(0.85)';
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    if ('filter' in ctx) ctx.filter = 'none';

    setFlashEffect(true);
    window.setTimeout(() => setFlashEffect(false), 180);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `scan-page-${Date.now()}.jpg`, { type: 'image/jpeg' });
        appendFilesToQueue([file]);
        onNotify?.('تم التقاط الصفحة بنجاح — يمكنك التقاط فاتورة/صفحة أخرى أو الضغط على «قراءة الفاتورة».', 'info');
      },
      'image/jpeg',
      0.9,
    );
  }, [enhanceDocument, appendFilesToQueue, onNotify]);

  const removePage = (id: string) => {
    setPages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const clearAllPages = useCallback(() => {
    setPages((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return [];
    });
  }, []);

  const handleCloseScanner = () => {
    stopLiveCamera();
    setScannerOpen(false);
  };

  const applyResult = useCallback(
    (res: ScannedPurchaseResult | ScannedExpenseResult) => {
      if (mode === 'purchase') {
        onScannedPurchase?.(res as ScannedPurchaseResult);
      } else {
        onScannedExpense?.(res as ScannedExpenseResult);
      }
    },
    [mode, onScannedPurchase, onScannedExpense],
  );

  const handleAnalyzePages = async () => {
    if (pages.length === 0) {
      onNotify?.('التقط أو اختر صورة فاتورة واحدة على الأقل أولاً.', 'warning');
      return;
    }
    stopLiveCamera();
    setScanning(true);
    try {
      if (batchMode === 'merge' || pages.length === 1) {
        setScanProgress(
          pages.length > 1
            ? `جارٍ قراءة ودمج ${pages.length} صفحات بالذكاء الاصطناعي...`
            : 'جارٍ قراءة الفاتورة بالذكاء الاصطناعي...',
        );
        const res = await scanDocumentWithAI<ScannedPurchaseResult | ScannedExpenseResult>(
          mode,
          pages.map((p) => p.file),
          catalogContext,
          { enhanceDocument },
        );
        if (!res.ok) {
          onNotify?.(res.message || 'تعذّر قراءة الفاتورة، حاول مرة أخرى.', 'error');
          return;
        }
        applyResult(res.data);
        clearAllPages();
        setScannerOpen(false);
      } else {
        const results: Array<ScannedPurchaseResult | ScannedExpenseResult> = [];
        for (let i = 0; i < pages.length; i++) {
          setScanProgress(`جارٍ مسح الفاتورة ${i + 1} من ${pages.length}...`);
          const res = await scanDocumentWithAI<ScannedPurchaseResult | ScannedExpenseResult>(
            mode,
            pages[i].file,
            catalogContext,
            { enhanceDocument },
          );
          if (res.ok) {
            results.push(res.data);
          } else {
            onNotify?.(`تعذّر قراءة الصفحة #${i + 1}: ${res.message}`, 'warning');
          }
        }
        if (results.length === 0) {
          onNotify?.('تعذّر قراءة أي فاتورة من الصور المحددة — تأكد من وضوح التصوير.', 'error');
          return;
        }
        applyResult(results[0]);
        if (results.length > 1) {
          setQueuedResults(results);
          setQueuedIdx(0);
          onNotify?.(
            `تم مسح ${results.length} فواتير بنجاح! تم إدراج الفاتورة 1 من ${results.length} — بعد حفظها اضغط «الفاتورة التالية».`,
            'success',
          );
        }
        clearAllPages();
        setScannerOpen(false);
      }
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'حدث خطأ أثناء قراءة الفواتير.',
        'error',
      );
    } finally {
      setScanning(false);
      setScanProgress('');
    }
  };

  const handleApplyNextQueued = () => {
    const nextIdx = queuedIdx + 1;
    if (nextIdx >= queuedResults.length) {
      setQueuedResults([]);
      setQueuedIdx(0);
      return;
    }
    setQueuedIdx(nextIdx);
    applyResult(queuedResults[nextIdx]);
    if (nextIdx === queuedResults.length - 1) {
      onNotify?.(`تم إدراج آخر فاتورة (${nextIdx + 1} من ${queuedResults.length}).`, 'success');
    } else {
      onNotify?.(
        `تم إدراج الفاتورة ${nextIdx + 1} من ${queuedResults.length} — بعد حفظها اضغط «الفاتورة التالية».`,
        'info',
      );
    }
  };

  const buttonText =
    label || (mode === 'purchase' ? 'اسكانر فواتير' : 'اسكانر إيصال');

  return (
    <div className="relative inline-flex items-center gap-1.5 flex-wrap">
      <input
        ref={nativeCameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          if (e.target.files) appendFilesToQueue(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={galleryMultiRef}
        type="file"
        accept="image/*"
        multiple
        onChange={(e) => {
          if (e.target.files) appendFilesToQueue(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      <button
        type="button"
        disabled={scanning}
        onClick={() => {
          setScannerOpen(true);
          setLiveCameraError(null);
          setPermissionBlocked(false);
        }}
        title="اسكانر الفواتير الذكي — تصوير فاتورة أو عدة فواتير متتالية بالكاميرا أو من الجهاز"
        className={
          compact
            ? 'inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-gradient-to-l from-violet-600 to-indigo-600 px-2 text-[11px] font-extrabold text-white shadow-xs hover:from-violet-700 hover:to-indigo-700 disabled:opacity-60 whitespace-nowrap'
            : 'inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-l from-violet-600 to-indigo-600 px-3 py-1.5 text-xs font-extrabold text-white shadow-xs hover:from-violet-700 hover:to-indigo-700 disabled:opacity-60 whitespace-nowrap'
        }
      >
        {scanning ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
        ) : (
          <ScanLine className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{scanning ? 'جارٍ المسح...' : buttonText}</span>
      </button>

      {queuedResults.length > 1 && queuedIdx < queuedResults.length - 1 && (
        <div className="inline-flex items-center gap-1 rounded-lg border border-violet-300 bg-violet-50 px-2 py-1 text-[11px] font-extrabold text-violet-900">
          <span>
            مسح {queuedIdx + 1}/{queuedResults.length}
          </span>
          <button
            type="button"
            onClick={handleApplyNextQueued}
            className="inline-flex items-center gap-0.5 rounded-md bg-violet-600 px-2 py-0.5 text-white hover:bg-violet-700"
          >
            الفاتورة التالية
            <ChevronLeft className="h-3 w-3" />
          </button>
          <button
            type="button"
            title="إغلاق قائمة الفواتير الممسوحة"
            onClick={() => {
              setQueuedResults([]);
              setQueuedIdx(0);
            }}
            className="rounded p-0.5 text-violet-700 hover:bg-violet-100"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {scannerOpen && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-2 sm:p-4"
          onClick={handleCloseScanner}
        >
          <div
            className="w-full max-w-4xl max-h-[94vh] flex flex-col rounded-2xl border border-indigo-200 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 border-b border-indigo-100 bg-gradient-to-l from-indigo-50 to-violet-50 px-4 py-3 shrink-0">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-l from-violet-600 to-indigo-600 text-white">
                  <ScanLine className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                    الماسح الضوئي الذكي (اسكانر الفواتير)
                    <Sparkles className="h-3.5 w-3.5 text-violet-600" />
                  </h3>
                  <p className="text-[11px] font-semibold text-slate-600">
                    صوّر فاتورة أو عدة صفحات/فواتير متتالية كالاسكانر ليتم قراءتها وإدراجها تلقائياً
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseScanner}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
              {/* Smart Capture Buttons — Phone prioritizes native camera (zero browser permission block!) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {isMobileDevice ? (
                  <>
                    <button
                      type="button"
                      onClick={() => nativeCameraRef.current?.click()}
                      className="flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-violet-600 to-indigo-600 px-3 py-3 text-xs font-extrabold text-white shadow-sm hover:from-violet-700 hover:to-indigo-700"
                    >
                      <Camera className="h-4 w-4" />
                      كاميرا الهاتف مباشرة (+صفحة)
                    </button>
                    <button
                      type="button"
                      onClick={() => galleryMultiRef.current?.click()}
                      className="flex items-center justify-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-3 py-2.5 text-xs font-extrabold text-sky-900 hover:bg-sky-100"
                    >
                      <ImageIcon className="h-4 w-4 text-sky-700" />
                      اختيار صور متعددة من المعرض
                    </button>
                    {!isInsecureLanHttp && (
                      <button
                        type="button"
                        onClick={() => {
                          if (liveCameraActive) stopLiveCamera();
                          else void startLiveCamera();
                        }}
                        className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-extrabold transition-colors ${
                          liveCameraActive
                            ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
                            : 'border-violet-300 bg-violet-50 text-violet-900 hover:bg-violet-100'
                        }`}
                      >
                        {liveCameraActive ? (
                          <>
                            <VideoOff className="h-4 w-4" />
                            إيقاف البث المباشر
                          </>
                        ) : (
                          <>
                            <Video className="h-4 w-4" />
                            اسكانر مباشر داخل المتصفح
                          </>
                        )}
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (liveCameraActive) stopLiveCamera();
                        else void startLiveCamera();
                      }}
                      className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-extrabold transition-colors ${
                        liveCameraActive
                          ? 'border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100'
                          : 'bg-gradient-to-l from-violet-600 to-indigo-600 border-violet-700 text-white hover:from-violet-700 hover:to-indigo-700'
                      }`}
                    >
                      {liveCameraActive ? (
                        <>
                          <VideoOff className="h-4 w-4" />
                          إيقاف كاميرا الكمبيوتر
                        </>
                      ) : (
                        <>
                          <Video className="h-4 w-4" />
                          فتح كاميرا الكمبيوتر (مستطيلة)
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => galleryMultiRef.current?.click()}
                      className="flex items-center justify-center gap-2 rounded-xl border border-sky-300 bg-sky-50 px-3 py-2.5 text-xs font-extrabold text-sky-900 hover:bg-sky-100"
                    >
                      <ImageIcon className="h-4 w-4 text-sky-700" />
                      اختيار صور متعددة من الجهاز
                    </button>
                    <button
                      type="button"
                      onClick={() => nativeCameraRef.current?.click()}
                      className="flex items-center justify-center gap-2 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-2.5 text-xs font-extrabold text-indigo-900 hover:bg-indigo-100"
                    >
                      <Camera className="h-4 w-4 text-indigo-700" />
                      التقاط صورة سريعة (+صفحة)
                    </button>
                  </>
                )}
              </div>

              {/* Dedicated Phone/Browser Camera Permission Helper Card */}
              {permissionBlocked && (
                <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5 text-xs space-y-2">
                  <div className="flex items-center gap-2 font-extrabold text-amber-950">
                    <ShieldAlert className="h-4 w-4 text-amber-700 shrink-0" />
                    الكاميرا المباشرة تحتاج إذن المتصفح — أو استخدم كاميرا الهاتف مباشرة الآن:
                  </div>
                  <ul className="list-disc pr-5 space-y-1 text-[11.5px] font-semibold text-amber-900">
                    <li>
                      <strong>على أندرويد (Chrome):</strong> اضغط أيقونة القفل/الإعدادات بجانب رابط الموقع في الأعلى ← <strong>الأذونات</strong> ← <strong>الكاميرا</strong> ← <strong>سماح</strong>.
                    </li>
                    <li>
                      <strong>على آيفون (Safari):</strong> الإعدادات ← <strong>Safari</strong> ← <strong>الكاميرا</strong> ← <strong>سماح</strong>.
                    </li>
                  </ul>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => nativeCameraRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-violet-700"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      افتح كاميرا الهاتف مباشرة الآن (بدون إذن المتصفح)
                    </button>
                    <button
                      type="button"
                      onClick={() => void startLiveCamera()}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-100"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      إعادة طلب الإذن
                    </button>
                  </div>
                </div>
              )}

              {liveCameraError && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900">
                  {liveCameraError}
                </div>
              )}

              {/* Live Wide Rectangular Scanner Viewfinder */}
              {liveCameraActive && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50/70 px-3 py-1.5 text-xs">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-extrabold text-violet-950">شكل الإطار:</span>
                      <button
                        type="button"
                        onClick={() => setFrameShape('wide')}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                          frameShape === 'wide'
                            ? 'bg-violet-700 text-white'
                            : 'bg-white border border-violet-200 text-violet-900'
                        }`}
                      >
                        <Maximize2 className="h-3 w-3" />
                        مستطيل عريض (كمبيوتر)
                      </button>
                      <button
                        type="button"
                        onClick={() => setFrameShape('portrait')}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                          frameShape === 'portrait'
                            ? 'bg-violet-700 text-white'
                            : 'bg-white border border-violet-200 text-violet-900'
                        }`}
                      >
                        عمودي (A4)
                      </button>
                    </div>

                    {cameraDevices.length > 1 && (
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-violet-900">الكاميرا:</span>
                        <select
                          value={selectedDeviceId}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            setSelectedDeviceId(nextId);
                            void startLiveCamera(nextId);
                          }}
                          className="rounded-lg border border-violet-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-800 max-w-[200px]"
                        >
                          {cameraDevices.map((d) => (
                            <option key={d.deviceId} value={d.deviceId}>
                              {d.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          title="إعادة تشغيل الكاميرا"
                          onClick={() => void startLiveCamera(selectedDeviceId)}
                          className="rounded-lg border border-violet-300 bg-white p-1 text-violet-800 hover:bg-violet-100"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Rectangular 16:9 Viewfinder Container */}
                  <div
                    className={`relative rounded-2xl overflow-hidden bg-slate-950 border-2 border-violet-500 flex items-center justify-center ${
                      frameShape === 'wide'
                        ? 'w-full aspect-[16/9]'
                        : 'w-full max-w-md mx-auto aspect-[3/4]'
                    }`}
                  >
                    <video
                      ref={videoRef}
                      playsInline
                      autoPlay
                      muted
                      className="w-full h-full object-cover bg-black"
                    />
                    {!videoReady && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/70 text-white text-xs font-bold">
                        <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
                        <span>جارٍ تشغيل عدسة الكاميرا...</span>
                      </div>
                    )}
                    {/* Clean Rectangular Document Scanner Corner Guides */}
                    <div className="pointer-events-none absolute inset-5">
                      <span className="absolute top-0 right-0 h-7 w-7 border-t-4 border-r-4 border-emerald-400 rounded-tr-lg" />
                      <span className="absolute top-0 left-0 h-7 w-7 border-t-4 border-l-4 border-emerald-400 rounded-tl-lg" />
                      <span className="absolute bottom-0 right-0 h-7 w-7 border-b-4 border-r-4 border-emerald-400 rounded-br-lg" />
                      <span className="absolute bottom-0 left-0 h-7 w-7 border-b-4 border-l-4 border-emerald-400 rounded-bl-lg" />
                    </div>
                    {flashEffect && (
                      <div className="pointer-events-none absolute inset-0 bg-white/80" />
                    )}
                    <div className="absolute bottom-3 inset-x-0 flex items-center justify-center gap-2 px-3">
                      <button
                        type="button"
                        disabled={!videoReady}
                        onClick={handleSnapFromLiveVideo}
                        className="inline-flex items-center gap-2 rounded-full bg-emerald-500 px-6 py-2.5 text-xs sm:text-sm font-black text-white shadow-lg hover:bg-emerald-600 active:scale-95 disabled:opacity-50"
                      >
                        <Camera className="h-4 w-4" />
                        التقاط صفحة ({pages.length + 1})
                      </button>
                    </div>
                  </div>

                  {blackFrameHint && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11.5px] font-bold text-amber-950 space-y-1">
                      <p>
                        تنبيه: الكاميرا المختارة تعرض صورة سوداء — قد يكون غطاء كاميرا اللابتوب مغلقاً، أو تم اختيار كاميرا IR/وهمية.
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {cameraDevices.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const idx = cameraDevices.findIndex((d) => d.deviceId === selectedDeviceId);
                              const next = cameraDevices[(idx + 1) % cameraDevices.length];
                              if (next) {
                                setSelectedDeviceId(next.deviceId);
                                void startLiveCamera(next.deviceId);
                              }
                            }}
                            className="rounded-lg bg-amber-600 px-2.5 py-1 text-white hover:bg-amber-700"
                          >
                            جرّب الكاميرا الأخرى
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => galleryMultiRef.current?.click()}
                          className="rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-amber-900 hover:bg-amber-100"
                        >
                          اختيار صورة من الجهاز بدلاً من ذلك
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                <label className="inline-flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enhanceDocument}
                    onChange={(e) => setEnhanceDocument(e.target.checked)}
                    className="h-4 w-4 accent-violet-600"
                  />
                  تحسين تباين الاسكانر (توضيح النص والأرقام)
                </label>

                {pages.length > 1 && (
                  <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setBatchMode('merge')}
                      className={`rounded-md px-2.5 py-1 transition-colors ${
                        batchMode === 'merge'
                          ? 'bg-violet-600 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      دمج كفاتورة واحدة ({pages.length} صفحات)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBatchMode('separate')}
                      className={`rounded-md px-2.5 py-1 transition-colors ${
                        batchMode === 'separate'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      فواتير منفصلة ({pages.length} فواتير)
                    </button>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                    <Layers className="h-4 w-4 text-violet-600" />
                    الصفحات / الفواتير الملتقطة ({pages.length})
                  </span>
                  {pages.length > 0 && (
                    <button
                      type="button"
                      onClick={clearAllPages}
                      className="text-[11px] font-bold text-rose-600 hover:underline"
                    >
                      مسح الكل
                    </button>
                  )}
                </div>

                {pages.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 py-6 px-4 text-center space-y-1.5">
                    <ScanLine className="h-7 w-7 text-slate-400 mx-auto" />
                    <p className="text-xs font-bold text-slate-600">
                      لا توجد صفحات ملتقطة بعد
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {isMobileDevice
                        ? 'اضغط «كاميرا الهاتف مباشرة (+صفحة)» للتصوير السريع بدون إذن المتصفح، أو اختر عدة صور من المعرض.'
                        : 'افتح كاميرا الكمبيوتر المستطيلة لالتقاط الفواتير بالتتابع، أو اختر عدة صور من الجهاز.'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {pages.map((pg, idx) => (
                      <div
                        key={pg.id}
                        className="relative group rounded-xl border border-slate-200 overflow-hidden bg-slate-100 aspect-[4/3]"
                      >
                        <img
                          src={pg.previewUrl}
                          alt={`صفحة ${idx + 1}`}
                          className={`w-full h-full object-cover ${
                            enhanceDocument ? 'contrast-125 brightness-105' : ''
                          }`}
                        />
                        <span className="absolute top-1 right-1 rounded-md bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                          #{idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => removePage(pg.id)}
                          title="حذف الصفحة"
                          className="absolute top-1 left-1 rounded-md bg-rose-600/90 p-1 text-white hover:bg-rose-700"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    {pages.length < 12 && (
                      <button
                        type="button"
                        onClick={() =>
                          liveCameraActive
                            ? handleSnapFromLiveVideo()
                            : nativeCameraRef.current?.click()
                        }
                        className="flex flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-violet-300 bg-violet-50/50 aspect-[4/3] text-violet-700 hover:bg-violet-100/70"
                      >
                        <Plus className="h-5 w-5" />
                        <span className="text-[11px] font-extrabold">إضافة صفحة</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                disabled={scanning}
                onClick={handleCloseScanner}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                إغلاق
              </button>
              <button
                type="button"
                disabled={scanning || pages.length === 0}
                onClick={() => void handleAnalyzePages()}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-l from-violet-600 to-indigo-600 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-sm hover:from-violet-700 hover:to-indigo-700 disabled:opacity-50"
              >
                {scanning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{scanProgress || 'جارٍ المسح...'}</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {pages.length <= 1
                        ? 'قراءة الفاتورة وإدراجها'
                        : batchMode === 'merge'
                          ? `قراءة ودمج ${pages.length} صفحات`
                          : `مسح ${pages.length} فواتير بالتتابع`}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
