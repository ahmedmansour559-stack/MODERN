import { generatePdfFileFromElement, type PdfPaperSize } from './pdfShare';
import { escapeHtml } from './sanitize';

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const iOSUa = /iPad|iPhone|iPod/.test(ua);
  const iPadOSDesktopMode =
    navigator.platform === 'MacIntel' &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1;
  return iOSUa || iPadOSDesktopMode;
}

export interface PrintDocumentOptions {
  elementId: string;
  fileName: string;
  title?: string;
  paperSize?: PdfPaperSize;
  preferPdfOnIOS?: boolean;
  onStatus?: (msg: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

/**
 * Reliable cross-platform printing:
 * - On iPhone / iPad (iOS Safari / PWA), iOS WebKit's direct window.print() on complex
 *   SPA portals frequently clips table rows or customer metadata blocks. Generating the
 *   exact 794px A4 PDF and handing it to iOS native PDF viewer / Share-to-Print guarantees
 *   that customer name, all line items, totals, logo, stamp, and signatures print 100% faithfully.
 * - On Desktop / Android, uses native window.print() with clean print-modal CSS isolation.
 */
export async function printDocumentReliably(options: PrintDocumentOptions): Promise<void> {
  const {
    elementId,
    fileName,
    title = 'معاينة للطباعة',
    paperSize = 'a4',
    preferPdfOnIOS = true,
    onStatus,
  } = options;

  if (preferPdfOnIOS && isIOSDevice()) {
    // Open tab synchronously inside user gesture so iOS Safari never blocks it
    let previewTab: Window | null = null;
    try {
      previewTab = window.open('', '_blank');
      if (previewTab && !previewTab.closed) {
        previewTab.document.write(
          `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${escapeHtml(title)}</title><style>body{font-family:-apple-system,BlinkMacSystemFont,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f8fafc;color:#0f172a;text-align:center;padding:24px}</style></head><body><div><h2 style="margin:0 0 8px">جاري تجهيز نسخة الطباعة (PDF)...</h2><p style="margin:0;color:#475569;font-size:14px">تُعرض الفاتورة كاملة بالعميل والأصناف خلال لحظات.</p></div></body></html>`,
        );
        previewTab.document.close();
      }
    } catch {
      previewTab = null;
    }

    try {
      onStatus?.('جاري تجهيز نسخة طباعة متوافقة مع الآيفون (PDF)...', 'info');
      const pdfFile = await generatePdfFileFromElement(elementId, fileName, paperSize);
      if (pdfFile) {
        const pdfUrl = URL.createObjectURL(pdfFile);
        if (previewTab && !previewTab.closed) {
          previewTab.location.replace(pdfUrl);
          onStatus?.('تم فتح الفاتورة كاملة (PDF) — اضغط زر المشاركة ثم «طباعة» من الآيفون.', 'success');
          window.setTimeout(() => URL.revokeObjectURL(pdfUrl), 120_000);
          return;
        }

        // PWA standalone mode fallback: iOS native Share sheet includes "Print / طباعة"
        if (
          typeof navigator.share === 'function' &&
          typeof navigator.canShare === 'function' &&
          navigator.canShare({ files: [pdfFile] })
        ) {
          try {
            await navigator.share({
              files: [pdfFile],
              title,
            });
            URL.revokeObjectURL(pdfUrl);
            return;
          } catch (err) {
            if ((err as { name?: string })?.name === 'AbortError') {
              URL.revokeObjectURL(pdfUrl);
              return;
            }
          }
        }

        // Final iOS fallback: open PDF URL directly in current tab or trigger download
        const a = document.createElement('a');
        a.href = pdfUrl;
        a.download = pdfFile.name;
        a.target = '_blank';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(pdfUrl), 60_000);
        return;
      }
    } catch {
      if (previewTab && !previewTab.closed) {
        previewTab.close();
      }
    }
  }

  // Standard direct print (Desktop / Android / fallback with dynamic A4/A5 @page rule)
  let dynamicStyleEl: HTMLStyleElement | null = null;
  if (paperSize === 'a5' && typeof document !== 'undefined') {
    try {
      dynamicStyleEl = document.createElement('style');
      dynamicStyleEl.id = 'mtc-dynamic-page-size';
      dynamicStyleEl.textContent = '@page { size: A5 portrait; margin: 2mm; }';
      document.head.appendChild(dynamicStyleEl);
    } catch {
      dynamicStyleEl = null;
    }
  }
  const cleanupDynamicStyle = () => {
    if (dynamicStyleEl && dynamicStyleEl.parentNode) {
      dynamicStyleEl.parentNode.removeChild(dynamicStyleEl);
      dynamicStyleEl = null;
    }
  };
  if (dynamicStyleEl) {
    window.addEventListener('afterprint', cleanupDynamicStyle, { once: true });
    window.setTimeout(cleanupDynamicStyle, 30_000);
  }
  try {
    window.scrollTo(0, 0);
  } catch {
    // ignore
  }
  window.print();
}
