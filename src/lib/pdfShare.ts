import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';

export type PdfPaperSize = 'a4' | 'a5';

function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile|Silk/i.test(navigator.userAgent || '');
}

export function normalizeWaPhone(raw: string): string {
  const digits = (raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('968')) return digits;
  if (digits.length === 8) return `968${digits}`;
  return digits;
}

export async function generatePdfFileFromElement(
  elementId: string,
  fileName: string,
  paperSize: PdfPaperSize = 'a4',
): Promise<File | null> {
  const el = document.getElementById(elementId);
  if (!el) return null;

  const mobile = isMobileBrowser();
  const isA5 = paperSize === 'a5';
  const targetWidthPx = isA5 ? 559 : 794;
  const targetMinHeightPx = isA5 ? 740 : 1060;

  const canvas = await html2canvas(el, {
    scale: mobile ? 1.5 : 2,
    useCORS: true,
    allowTaint: true,
    backgroundColor: '#ffffff',
    logging: false,
    windowWidth: isA5 ? 640 : 1024,
    ignoreElements: (node) => node.classList?.contains('no-print'),
    onclone: (clonedDoc) => {
      clonedDoc.documentElement.style.fontSize = isA5 ? '11.5px' : '13px';
      // Strip any mobile preview zoom transforms so PDF renders crisp 100% A4/A5
      clonedDoc
        .querySelectorAll<HTMLElement>('[data-a4-preview-outer], [data-a4-preview-inner]')
        .forEach((wrapper) => {
          wrapper.style.transform = 'none';
          wrapper.style.width = `${targetWidthPx}px`;
          wrapper.style.height = 'auto';
          wrapper.style.overflow = 'visible';
        });
      const target = clonedDoc.getElementById(elementId);
      if (target) {
        target.style.width = `${targetWidthPx}px`;
        target.style.maxWidth = `${targetWidthPx}px`;
        target.style.minHeight = `${targetMinHeightPx}px`;
        target.style.padding = isA5 ? '8px 12px' : '12px 24px';
        target.style.margin = '0';
        target.style.boxSizing = 'border-box';
        target.style.borderRadius = '0';
        target.style.boxShadow = 'none';
        target.style.border = 'none';
        target.style.transform = 'none';
        target.style.overflow = 'visible';
        target.style.display = 'flex';
        target.style.flexDirection = 'column';
        target.style.justifyContent = 'flex-start';
      }
    },
  });

  const imgData = canvas.toDataURL('image/jpeg', mobile ? 0.88 : 0.94);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: isA5 ? [148, 210] : 'a4',
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth(); // 210mm (A4) or 148mm (A5)
  const pageHeight = pdf.internal.pageSize.getHeight(); // 297mm (A4) or 210mm (A5)
  const imgHeight = (canvas.height * pageWidth) / canvas.width;

  if (imgHeight <= pageHeight + 2) {
    pdf.addImage(
      imgData,
      'JPEG',
      0,
      0,
      pageWidth,
      Math.min(imgHeight, pageHeight),
      undefined,
      'FAST',
    );
  } else {
    const ratio = pageHeight / imgHeight;
    if (ratio >= 0.68) {
      const scaledW = pageWidth * ratio;
      const offsetX = (pageWidth - scaledW) / 2;
      pdf.addImage(imgData, 'JPEG', offsetX, 0, scaledW, pageHeight, undefined, 'FAST');
    } else {
      let heightLeft = imgHeight;
      let position = 0;
      pdf.addImage(imgData, 'JPEG', 0, position, pageWidth, imgHeight, undefined, 'FAST');
      heightLeft -= pageHeight;
      while (heightLeft > 0) {
        pdf.addPage(isA5 ? 'a5' : 'a4', 'portrait');
        position = -(imgHeight - heightLeft);
        pdf.addImage(imgData, 'JPEG', 0, position, pageWidth, imgHeight, undefined, 'FAST');
        heightLeft -= pageHeight;
      }
    }
  }

  const blob = pdf.output('blob');
  const safeName = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  return new File([blob], safeName, { type: 'application/pdf' });
}

export async function sharePdfToWhatsApp(options: {
  elementId: string;
  fileName: string;
  phone: string;
  caption: string;
  paperSize?: PdfPaperSize;
  onStatus?: (msg: string) => void;
}): Promise<boolean> {
  const { elementId, fileName, phone, caption, paperSize = 'a4', onStatus } = options;
  const mobile = isMobileBrowser();
  const safeName = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  const waPhone = normalizeWaPhone(phone);
  const waUrl = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(caption)}`
    : `https://wa.me/?text=${encodeURIComponent(caption)}`;

  try {
    const file = await generatePdfFileFromElement(elementId, safeName, paperSize);

    // 1. Native Web Share API with actual PDF file (opens WhatsApp directly on Android/iOS with PDF attached)
    if (file && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const canShareFiles =
        typeof navigator.canShare === 'function'
          ? (() => {
              try {
                return navigator.canShare({ files: [file] });
              } catch {
                return false;
              }
            })()
          : false;

      if (canShareFiles) {
        try {
          await navigator.share({
            files: [file],
            title: file.name,
            text: caption,
          });
          onStatus?.('تمت مشاركة ملف PDF بنجاح.');
          return true;
        } catch (err) {
          if ((err as { name?: string })?.name === 'AbortError') {
            return false;
          }
          // Fall through to direct WhatsApp handoff below
        }
      }
    }

    // 2. Mobile (Android / iOS) direct WhatsApp redirect — NEVER trigger browser file download ("جاري التنزيل")
    if (mobile) {
      onStatus?.('جارٍ التحويل إلى واتساب مباشرة...');
      window.location.href = waUrl;
      return true;
    }

    // 3. Desktop fallback: download the PDF & open WhatsApp Web / Desktop chat
    if (file) {
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    }

    const link = document.createElement('a');
    link.href = waUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    onStatus?.(
      file
        ? `تم تنزيل ملف ${file.name} وفتح محادثة واتساب — اسحب الملف مباشرة داخل المحادثة لإرساله.`
        : 'تم فتح محادثة واتساب مباشرة.',
    );
    return true;
  } catch {
    if (mobile) {
      window.location.href = waUrl;
      return true;
    }
    onStatus?.('حدث خطأ أثناء تجهيز ملف PDF، يمكنك استخدام زر الطباعة وحفظ كـ PDF.');
    return false;
  }
}
