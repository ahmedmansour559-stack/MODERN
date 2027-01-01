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
  VideoOff,
  X,
  Zap,
} from 'lucide-react';
import {
  scanDocumentWithAI,
  type ScanCatalogContext,
  type ScannedExpenseResult,
  type ScannedPurchaseResult,
  type ScannedQuotationResult,
} from '../lib/documentScanner';

interface CameraScanButtonProps {
  mode: 'purchase' | 'expense' | 'quotation';
  compact?: boolean;
  label?: string;
  catalogContext?: ScanCatalogContext;
  onScannedPurchase?: (data: ScannedPurchaseResult) => void;
  onScannedExpense?: (data: ScannedExpenseResult) => void;
  onScannedQuotation?: (data: ScannedQuotationResult) => void;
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
  onScannedQuotation,
  onNotify,
}) => {
  const nativeCameraRef = useRef<HTMLInputElement | null>(null);
  const galleryMultiRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const prevFrameLumaRef = useRef<Uint8Array | null>(null);
  const steadyTicksRef = useRef<number>(0);
  const autoCaptureTriggeredRef = useRef<boolean>(false);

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
  const [autoCapture, setAutoCapture] = useState(true);
  const [batchMode, setBatchMode] = useState<'merge' | 'separate'>('merge');
  const [frameShape, setFrameShape] = useState<'wide' | 'portrait'>(() =>
    typeof navigator !== 'undefined' && /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent)
      ? 'portrait'
      : 'wide',
  );

  // Live Camera state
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
  const [clarityStatus, setClarityStatus] = useState<'searching' | 'aligning' | 'ready' | 'capturing'>('searching');
  const [clarityPercent, setClarityPercent] = useState(0);

  const [queuedResults, setQueuedResults] = useState<
    Array<ScannedPurchaseResult | ScannedExpenseResult | ScannedQuotationResult>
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
    prevFrameLumaRef.current = null;
    steadyTicksRef.current = 0;
    setActiveStream(null);
    setVideoReady(false);
    setBlackFrameHint(false);
    setClarityStatus('searching');
    setClarityPercent(0);
  }, []);

  useEffect(() => {
    return () => {
      stopLiveCamera();
    };
  }, [stopLiveCamera]);

  const applyResult = useCallback(
    (res: ScannedPurchaseResult | ScannedExpenseResult | ScannedQuotationResult) => {
      if (mode === 'purchase') {
        onScannedPurchase?.(res as ScannedPurchaseResult);
      } else if (mode === 'quotation') {
        onScannedQuotation?.(res as ScannedQuotationResult);
      } else {
        onScannedExpense?.(res as ScannedExpenseResult);
      }
    },
    [mode, onScannedPurchase, onScannedExpense, onScannedQuotation],
  );

  const clearAllPages = useCallback(() => {
    setPages((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.previewUrl));
      return [];
    });
  }, []);

  // Immediately analyze 1 or more files and populate the invoice automatically for review
  const analyzeFilesDirectly = useCallback(
    async (filesToScan: File[]) => {
      if (filesToScan.length === 0) return;
      stopLiveCamera();
      setScanning(true);
      try {
        if (batchMode === 'merge' || filesToScan.length === 1) {
          setScanProgress(
            filesToScan.length > 1
              ? `جارٍ قراءة ودمج ${filesToScan.length} صفحات وإدراجها تلقائياً...`
              : 'جارٍ قراءة بيانات الفاتورة وإضافتها تلقائياً للمراجعة...',
          );
          const res = await scanDocumentWithAI<
            ScannedPurchaseResult | ScannedExpenseResult | ScannedQuotationResult
          >(
            mode,
            filesToScan,
            catalogContext,
            { enhanceDocument },
          );
          if (!res.ok) {
            onNotify?.(res.message || 'تعذّر قراءة الفاتورة — جرّب تقريباً أوضح وأعد المحاولة.', 'error');
            autoCaptureTriggeredRef.current = false;
            return;
          }
          applyResult(res.data);
          clearAllPages();
          setScannerOpen(false);
          onNotify?.('تم التقاط الفاتورة وإدراج بياناتها تلقائياً — راجعها ثم احفظ.', 'success');
        } else {
          const results: Array<
            ScannedPurchaseResult | ScannedExpenseResult | ScannedQuotationResult
          > = [];
          for (let i = 0; i < filesToScan.length; i++) {
            setScanProgress(`جارٍ مسح المستند ${i + 1} من ${filesToScan.length}...`);
            const res = await scanDocumentWithAI<
              ScannedPurchaseResult | ScannedExpenseResult | ScannedQuotationResult
            >(
              mode,
              filesToScan[i],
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
            autoCaptureTriggeredRef.current = false;
            return;
          }
          applyResult(results[0]);
          if (results.length > 1) {
            setQueuedResults(results);
            setQueuedIdx(0);
            onNotify?.(
              `تم مسح ${results.length} فواتير! أُدرجت الفاتورة 1 من ${results.length} — بعد حفظها اضغط «الفاتورة التالية».`,
              'success',
            );
          }
          clearAllPages();
          setScannerOpen(false);
        }
      } catch (err) {
        autoCaptureTriggeredRef.current = false;
        onNotify?.(
          err instanceof Error ? err.message : 'حدث خطأ أثناء قراءة الفواتير.',
          'error',
        );
      } finally {
        setScanning(false);
        setScanProgress('');
      }
    },
    [mode, batchMode, catalogContext, enhanceDocument, stopLiveCamera, applyResult, clearAllPages, onNotify],
  );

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
      autoCaptureTriggeredRef.current = false;
      steadyTicksRef.current = 0;
      prevFrameLumaRef.current = null;

      if (isInsecureLanHttp || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        if (isMobileDevice) {
          nativeCameraRef.current?.click();
          return;
        }
        setLiveCameraError(
          'الكاميرا المباشرة تحتاج HTTPS أو localhost — استخدم اختيار صورة من الجهاز أدناه.',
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
            width: { ideal: 1600 },
            height: { ideal: 900 },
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
          width: { ideal: 1600 },
          height: { ideal: 900 },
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
              ? 'لا توجد كاميرا متصلة بهذا الجهاز — يمكنك اختيار صورة الفاتورة من الجهاز.'
              : msg.toLowerCase().includes('notreadable') || msg.toLowerCase().includes('in use')
                ? 'الكاميرا مستخدمة حالياً في برنامج آخر — أغلقه أو اختر كاميرا أخرى.'
                : 'تعذّر فتح الكاميرا المباشرة — يمكنك التقاط صورة أو اختيارها من الجهاز.',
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
    [selectedDeviceId, stopLiveCamera, refreshCameraList, isInsecureLanHttp, isMobileDevice],
  );

  const captureFrameBlob = useCallback(
    (autoScanNow: boolean) => {
      const video = videoRef.current;
      if (!video || !video.videoWidth || !video.videoHeight) {
        if (!autoScanNow) {
          onNotify?.('الكاميرا لا تعرض صورة بعد — انتظر لحظة.', 'warning');
        }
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
          if (!blob) {
            autoCaptureTriggeredRef.current = false;
            return;
          }
          const file = new File([blob], `scan-invoice-${Date.now()}.jpg`, { type: 'image/jpeg' });
          if (autoScanNow) {
            void analyzeFilesDirectly([file]);
          } else {
            const item: ScannedPageItem = {
              id: `pg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              file,
              previewUrl: URL.createObjectURL(file),
            };
            setPages((prev) => [...prev, item].slice(0, 12));
          }
        },
        'image/jpeg',
        0.92,
      );
    },
    [enhanceDocument, analyzeFilesDirectly, onNotify],
  );

  // Automatic real-time clarity + stability detector (auto-captures & populates invoice as soon as text is clear & steady!)
  useEffect(() => {
    if (!scannerOpen || !liveCameraActive || !videoReady || !autoCapture || scanning || blackFrameHint) {
      return;
    }

    const probeCanvas = document.createElement('canvas');
    const W = 160;
    const H = 120;
    probeCanvas.width = W;
    probeCanvas.height = H;
    const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
    if (!probeCtx) return;

    // Give camera 900ms to auto-expose & auto-focus before checking clarity
    const startDelay = window.setTimeout(() => {
      const intervalId = window.setInterval(() => {
        const video = videoRef.current;
        if (!video || !video.videoWidth || !video.videoHeight || autoCaptureTriggeredRef.current) {
          return;
        }
        try {
          probeCtx.drawImage(video, 0, 0, W, H);
          const data = probeCtx.getImageData(0, 0, W, H).data;
          const luma = new Uint8Array(W * H);
          let lumaSum = 0;
          let brightPaperPixels = 0;
          for (let i = 0, p = 0; i < data.length; i += 4, p++) {
            const y = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
            luma[p] = y;
            lumaSum += y;
            if (y >= 115) brightPaperPixels++;
          }
          const meanLuma = lumaSum / (W * H);
          const paperRatio = brightPaperPixels / (W * H);

          // Edge sharpness in the central document zone (detects crisp text/lines)
          let edgeSum = 0;
          let edgeCount = 0;
          const xStart = Math.floor(W * 0.14);
          const xEnd = Math.floor(W * 0.86);
          const yStart = Math.floor(H * 0.14);
          const yEnd = Math.floor(H * 0.86);
          for (let y = yStart; y < yEnd; y++) {
            const row = y * W;
            for (let x = xStart; x < xEnd; x++) {
              const c = luma[row + x];
              const gx = Math.abs(luma[row + x + 1] - c);
              const gy = Math.abs(luma[row + x + W] - c);
              const g = gx + gy;
              if (g > 18) edgeSum += g;
              edgeCount++;
            }
          }
          const sharpness = edgeCount > 0 ? edgeSum / edgeCount : 0;

          // Frame-to-frame stability check
          let frameDiff = 99;
          const prev = prevFrameLumaRef.current;
          if (prev && prev.length === luma.length) {
            let diffSum = 0;
            for (let i = 0; i < luma.length; i += 2) {
              diffSum += Math.abs(luma[i] - prev[i]);
            }
            frameDiff = diffSum / (luma.length / 2);
          }
          prevFrameLumaRef.current = luma;

          const goodLighting = meanLuma >= 55 && meanLuma <= 242 && paperRatio >= 0.22;
          const sharpText = sharpness >= 5.2;
          const isSteady = frameDiff <= 7.5;

          if (goodLighting && sharpText && isSteady) {
            steadyTicksRef.current += 1;
            const pct = Math.min(100, Math.round((steadyTicksRef.current / 3) * 100));
            setClarityPercent(pct);
            setClarityStatus(steadyTicksRef.current >= 3 ? 'capturing' : 'ready');
            if (steadyTicksRef.current >= 3 && !autoCaptureTriggeredRef.current) {
              autoCaptureTriggeredRef.current = true;
              captureFrameBlob(true);
            }
          } else {
            steadyTicksRef.current = Math.max(0, steadyTicksRef.current - 1);
            setClarityPercent(Math.round((steadyTicksRef.current / 3) * 100));
            setClarityStatus(goodLighting && sharpText ? 'aligning' : 'searching');
          }
        } catch {
          // ignore read failure
        }
      }, 320);

      cleanupIntervalRef.current = intervalId;
    }, 900);

    const cleanupIntervalRef = { current: 0 as unknown as number };
    return () => {
      window.clearTimeout(startDelay);
      if (cleanupIntervalRef.current) window.clearInterval(cleanupIntervalRef.current);
    };
  }, [scannerOpen, liveCameraActive, videoReady, autoCapture, scanning, blackFrameHint, captureFrameBlob]);

  const handleOpenDirectCamera = () => {
    setLiveCameraError(null);
    setPermissionBlocked(false);
    autoCaptureTriggeredRef.current = false;

    // On HTTP LAN phones (non-secure context), launch native phone camera directly with 0 menus!
    if (isInsecureLanHttp && isMobileDevice) {
      nativeCameraRef.current?.click();
      return;
    }

    setScannerOpen(true);
    void startLiveCamera();
  };

  const handleCloseScanner = () => {
    stopLiveCamera();
    setScannerOpen(false);
  };

  const removePage = (id: string) => {
    setPages((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleFilesSelected = (files: FileList | null) => {
    if (!files) return;
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (arr.length === 0) return;

    // Instant auto-scan when capturing/picking directly in auto mode!
    if (autoCapture && pages.length === 0) {
      setScannerOpen(true);
      void analyzeFilesDirectly(arr);
      return;
    }

    const additions: ScannedPageItem[] = arr.map((file) => ({
      id: `pg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setPages((prev) => [...prev, ...additions].slice(0, 12));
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
    label ||
    (mode === 'purchase'
      ? 'مسح فاتورة بالكاميرا'
      : mode === 'quotation'
        ? 'استيراد من صورة'
        : 'مسح إيصال بالكاميرا');

  return (
    <div className="relative inline-flex items-center gap-1.5 flex-wrap">
      <input
        ref={nativeCameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          handleFilesSelected(e.target.files);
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
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      <button
        type="button"
        disabled={scanning}
        onClick={handleOpenDirectCamera}
        title="فتح الكاميرا مباشرة — تلتقط الفاتورة تلقائياً عند وضوح البيانات وتضيفها للمراجعة"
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
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/85 backdrop-blur-xs p-2 sm:p-4"
          onClick={handleCloseScanner}
        >
          <div
            className="w-full max-w-4xl max-h-[95vh] flex flex-col rounded-2xl border border-indigo-300/60 bg-slate-950 text-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Slim Top Status Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/95 px-3 py-2 shrink-0">
              <div className="flex items-center gap-2">
                <ScanLine className="h-4 w-4 text-emerald-400 shrink-0" />
                <span className="text-xs sm:text-sm font-extrabold text-white">
                  {scanning
                    ? scanProgress || 'جارٍ تحليل الفاتورة وإضافتها...'
                    : autoCapture
                      ? 'وجّه الفاتورة للإطار — سيتم الالتقاط والإدراج تلقائياً فور الوضوح'
                      : 'الوضع اليدوي — اضغط التقاط لالتقاط عدة صفحات'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setAutoCapture((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                    autoCapture
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-800 text-slate-300 border border-slate-700'
                  }`}
                >
                  <Zap className="h-3 w-3" />
                  {autoCapture ? 'التقاط تلقائي: مفعّل' : 'التقاط يدوي (متعدد)'}
                </button>
                {cameraDevices.length > 1 && liveCameraActive && (
                  <select
                    value={selectedDeviceId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedDeviceId(nextId);
                      void startLiveCamera(nextId);
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-bold text-white max-w-[150px]"
                  >
                    {cameraDevices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  disabled={scanning}
                  onClick={handleCloseScanner}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                  aria-label="إغلاق"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Direct Full Live Viewfinder (ZERO extra menu!) */}
            <div className="flex-1 overflow-y-auto p-2.5 sm:p-3 space-y-2.5 bg-slate-950">
              {scanning ? (
                <div className="flex flex-col items-center justify-center py-20 gap-3 text-center">
                  <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-600/20 border border-indigo-400/50">
                    <Loader2 className="h-9 w-9 animate-spin text-emerald-400" />
                  </div>
                  <p className="text-sm font-extrabold text-white">
                    {scanProgress || 'جارٍ قراءة الفاتورة بالذكاء الاصطناعي...'}
                  </p>
                  <p className="text-xs text-slate-400">
                    يتم مطابقة المورد والأصناف تلقائياً وإضافتها للفاتورة لمراجعتها
                  </p>
                </div>
              ) : (
                <>
                  {permissionBlocked && (
                    <div className="rounded-xl border border-amber-400/60 bg-amber-950/60 p-3 text-xs space-y-2 text-amber-100">
                      <div className="flex items-center gap-2 font-extrabold text-amber-300">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        الكاميرا المباشرة تحتاج السماح بالإذن — أو صوّر بكاميرا الهاتف مباشرة:
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => nativeCameraRef.current?.click()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          تصوير بكاميرا الهاتف مباشرة
                        </button>
                        <button
                          type="button"
                          onClick={() => void startLiveCamera()}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-400/60 bg-slate-900 px-3 py-1.5 text-xs font-bold text-amber-200 hover:bg-slate-800"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          إعادة طلب الإذن
                        </button>
                      </div>
                    </div>
                  )}

                  {liveCameraError && (
                    <div className="rounded-xl border border-amber-400/50 bg-amber-950/50 px-3 py-2 text-xs font-bold text-amber-200 flex flex-wrap items-center justify-between gap-2">
                      <span>{liveCameraError}</span>
                      <button
                        type="button"
                        onClick={() => galleryMultiRef.current?.click()}
                        className="rounded-lg bg-sky-600 px-3 py-1 text-white hover:bg-sky-700"
                      >
                        اختر صورة من الجهاز
                      </button>
                    </div>
                  )}

                  {/* Live Camera Viewfinder */}
                  <div
                    className={`relative rounded-2xl overflow-hidden bg-black border-2 transition-colors flex items-center justify-center ${
                      clarityStatus === 'capturing' || clarityStatus === 'ready'
                        ? 'border-emerald-400 shadow-[0_0_24px_rgba(16,185,129,0.4)]'
                        : clarityStatus === 'aligning'
                          ? 'border-amber-400'
                          : 'border-violet-500/80'
                    } ${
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

                    {!videoReady && !permissionBlocked && !liveCameraError && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/80 text-white text-xs font-bold">
                        <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
                        <span>جارٍ تشغيل الكاميرا مباشرة...</span>
                      </div>
                    )}

                    {/* Smart Auto-Focus / Clarity Corner Guides */}
                    <div className="pointer-events-none absolute inset-4 sm:inset-6">
                      <span
                        className={`absolute top-0 right-0 h-8 w-8 border-t-4 border-r-4 rounded-tr-lg transition-colors ${
                          clarityStatus === 'ready' || clarityStatus === 'capturing'
                            ? 'border-emerald-400'
                            : clarityStatus === 'aligning'
                              ? 'border-amber-400'
                              : 'border-white/70'
                        }`}
                      />
                      <span
                        className={`absolute top-0 left-0 h-8 w-8 border-t-4 border-l-4 rounded-tl-lg transition-colors ${
                          clarityStatus === 'ready' || clarityStatus === 'capturing'
                            ? 'border-emerald-400'
                            : clarityStatus === 'aligning'
                              ? 'border-amber-400'
                              : 'border-white/70'
                        }`}
                      />
                      <span
                        className={`absolute bottom-0 right-0 h-8 w-8 border-b-4 border-r-4 rounded-br-lg transition-colors ${
                          clarityStatus === 'ready' || clarityStatus === 'capturing'
                            ? 'border-emerald-400'
                            : clarityStatus === 'aligning'
                              ? 'border-amber-400'
                              : 'border-white/70'
                        }`}
                      />
                      <span
                        className={`absolute bottom-0 left-0 h-8 w-8 border-b-4 border-l-4 rounded-bl-lg transition-colors ${
                          clarityStatus === 'ready' || clarityStatus === 'capturing'
                            ? 'border-emerald-400'
                            : clarityStatus === 'aligning'
                              ? 'border-amber-400'
                              : 'border-white/70'
                        }`}
                      />
                    </div>

                    {/* Top Live Clarity Indicator Pill */}
                    {videoReady && autoCapture && (
                      <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-2 rounded-full bg-slate-950/80 border border-white/15 px-3.5 py-1 text-[11px] font-extrabold text-white shadow-lg">
                        <Sparkles
                          className={`h-3.5 w-3.5 ${
                            clarityStatus === 'ready' || clarityStatus === 'capturing'
                              ? 'text-emerald-400'
                              : clarityStatus === 'aligning'
                                ? 'text-amber-400'
                                : 'text-sky-400'
                          }`}
                        />
                        <span>
                          {clarityStatus === 'capturing'
                            ? 'تم التأكد من الوضوح — جارٍ الالتقاط...'
                            : clarityStatus === 'ready'
                              ? `البيانات واضحة! اثبت قليلاً (${clarityPercent}%)`
                              : clarityStatus === 'aligning'
                                ? 'أمسك الفاتورة بثبات داخل الإطار...'
                                : 'قرّب الفاتورة حتى تتضح الكتابة...'}
                        </span>
                      </div>
                    )}

                    {flashEffect && (
                      <div className="pointer-events-none absolute inset-0 bg-white/85" />
                    )}

                    {/* Bottom Instant Manual Capture + Frame Shape */}
                    <div className="absolute bottom-3 inset-x-0 flex items-center justify-center gap-2 px-3">
                      <button
                        type="button"
                        disabled={!videoReady}
                        onClick={() => {
                          if (autoCapture && pages.length === 0) {
                            autoCaptureTriggeredRef.current = true;
                            captureFrameBlob(true);
                          } else {
                            captureFrameBlob(false);
                          }
                        }}
                        className="inline-flex items-center gap-2 rounded-full bg-emerald-500 px-5 py-2 text-xs sm:text-sm font-black text-white shadow-lg hover:bg-emerald-600 active:scale-95 disabled:opacity-50"
                      >
                        <Camera className="h-4 w-4" />
                        {autoCapture && pages.length === 0
                          ? 'التقاط وإدراج فوراً'
                          : `التقاط صفحة (${pages.length + 1})`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setFrameShape((f) => (f === 'wide' ? 'portrait' : 'wide'))}
                        title="تبديل شكل الإطار"
                        className="inline-flex items-center gap-1 rounded-full bg-slate-900/85 border border-white/20 px-3 py-2 text-[11px] font-bold text-white hover:bg-slate-800"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                        {frameShape === 'wide' ? 'عمودي' : 'مستطيل'}
                      </button>
                    </div>
                  </div>

                  {blackFrameHint && (
                    <div className="rounded-xl border border-amber-400/60 bg-amber-950/60 px-3 py-2 text-[11.5px] font-bold text-amber-200 flex flex-wrap items-center justify-between gap-2">
                      <span>الكاميرا تعرض صورة سوداء — تأكد من الغطاء أو بدّل العدسة.</span>
                      <div className="flex items-center gap-2">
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
                            جرّب كاميرا أخرى
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => galleryMultiRef.current?.click()}
                          className="rounded-lg bg-sky-600 px-2.5 py-1 text-white hover:bg-sky-700"
                        >
                          صورة من الجهاز
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Captured multi-page strip (shown only when manual multi-page mode captures pages) */}
                  {pages.length > 0 && (
                    <div className="rounded-xl border border-slate-800 bg-slate-900 p-2.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-slate-200 flex items-center gap-1.5">
                          <Layers className="h-4 w-4 text-emerald-400" />
                          الصفحات الملتقطة ({pages.length})
                        </span>
                        <div className="flex items-center gap-2">
                          {pages.length > 1 && (
                            <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-[10.5px] font-bold">
                              <button
                                type="button"
                                onClick={() => setBatchMode('merge')}
                                className={`rounded px-2 py-0.5 ${batchMode === 'merge' ? 'bg-violet-600 text-white' : 'text-slate-300'}`}
                              >
                                دمج كفاتورة
                              </button>
                              <button
                                type="button"
                                onClick={() => setBatchMode('separate')}
                                className={`rounded px-2 py-0.5 ${batchMode === 'separate' ? 'bg-indigo-600 text-white' : 'text-slate-300'}`}
                              >
                                فواتير منفصلة
                              </button>
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={clearAllPages}
                            className="text-[11px] font-bold text-rose-400 hover:underline"
                          >
                            مسح
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                        {pages.map((pg, idx) => (
                          <div
                            key={pg.id}
                            className="relative rounded-lg border border-slate-700 overflow-hidden bg-slate-800 aspect-[4/3]"
                          >
                            <img src={pg.previewUrl} alt={`صفحة ${idx + 1}`} className="w-full h-full object-cover" />
                            <span className="absolute top-1 right-1 rounded bg-black/75 px-1 text-[10px] font-bold text-white">
                              #{idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => removePage(pg.id)}
                              className="absolute top-1 left-1 rounded bg-rose-600/90 p-0.5 text-white"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                        {pages.length < 12 && (
                          <button
                            type="button"
                            onClick={() => captureFrameBlob(false)}
                            className="flex flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed border-slate-600 bg-slate-800/60 aspect-[4/3] text-slate-300 hover:bg-slate-800"
                          >
                            <Plus className="h-4 w-4" />
                            <span className="text-[10px] font-bold">صفحة</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Compact Footer Fallback Actions */}
            <div className="border-t border-slate-800 bg-slate-900 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => galleryMultiRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-slate-700"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-sky-400" />
                  اختيار صورة من الجهاز
                </button>
                {isMobileDevice && (
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={() => nativeCameraRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-slate-700"
                  >
                    <Camera className="h-3.5 w-3.5 text-emerald-400" />
                    كاميرا الهاتف
                  </button>
                )}
                <label className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-300 cursor-pointer mr-1">
                  <input
                    type="checkbox"
                    checked={enhanceDocument}
                    onChange={(e) => setEnhanceDocument(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-500"
                  />
                  تحسين الوضوح
                </label>
              </div>
              <div className="flex items-center gap-1.5">
                {pages.length > 0 && !scanning && (
                  <button
                    type="button"
                    onClick={() => void analyzeFilesDirectly(pages.map((p) => p.file))}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    قراءة وإدراج ({pages.length})
                  </button>
                )}
                <button
                  type="button"
                  disabled={scanning}
                  onClick={handleCloseScanner}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-[11px] font-bold text-slate-300 hover:bg-slate-700"
                >
                  {liveCameraActive && <VideoOff className="h-3.5 w-3.5" />}
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
