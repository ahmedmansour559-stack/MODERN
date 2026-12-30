import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';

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
): Promise<File | null> {
  const el = document.getElementById(elementId);
  if (!el) return null;

  const canvas = await html2canvas(el, {
    scale: 2,
    useCORS: true,
    allowTaint: true,
    backgroundColor: '#ffffff',
    logging: false,
    windowWidth: 1024,
    ignoreElements: (node) => node.classList?.contains('no-print'),
    onclone: (clonedDoc) => {
      clonedDoc.documentElement.style.fontSize = '13px';
      // Strip any mobile preview zoom transforms so PDF renders crisp 100% A4
      clonedDoc
        .querySelectorAll<HTMLElement>('[data-a4-preview-outer], [data-a4-preview-inner]')
        .forEach((wrapper) => {
          wrapper.style.transform = 'none';
          wrapper.style.width = '794px';
          wrapper.style.height = 'auto';
          wrapper.style.overflow = 'visible';
        });
      const target = clonedDoc.getElementById(elementId);
      if (target) {
        target.style.width = '794px';
        target.style.maxWidth = '794px';
        target.style.minHeight = '1060px';
        target.style.padding = '36px 40px';
        target.style.margin = '0';
        target.style.boxSizing = 'border-box';
        target.style.borderRadius = '0';
        target.style.boxShadow = 'none';
        target.style.border = 'none';
        target.style.transform = 'none';
        target.style.overflow = 'visible';
        target.style.display = 'flex';
        target.style.flexDirection = 'column';
        target.style.justifyContent = 'space-between';
      }
    },
  });

  const imgData = canvas.toDataURL('image/jpeg', 0.95);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth(); // 210mm
  const pageHeight = pdf.internal.pageSize.getHeight(); // 297mm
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
    if (ratio >= 0.7) {
      const scaledW = pageWidth * ratio;
      const offsetX = (pageWidth - scaledW) / 2;
      pdf.addImage(imgData, 'JPEG', offsetX, 0, scaledW, pageHeight, undefined, 'FAST');
    } else {
      let heightLeft = imgHeight;
      let position = 0;
      pdf.addImage(imgData, 'JPEG', 0, position, pageWidth, imgHeight, undefined, 'FAST');
      heightLeft -= pageHeight;
      while (heightLeft > 0) {
        pdf.addPage('a4', 'portrait');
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
  onStatus?: (msg: string) => void;
}): Promise<boolean> {
  const { elementId, fileName, phone, caption, onStatus } = options;
  try {
    const file = await generatePdfFileFromElement(elementId, fileName);
    if (!file) {
      onStatus?.('تعذّر تجهيز ملف PDF حالياً.');
      return false;
    }

    // 1. Try native Web Share API with actual PDF File (works directly with WhatsApp on Android/iOS/Windows/Mac)
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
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
        // fall through to download + WhatsApp chat open
      }
    }

    // 2. Fallback for desktop browsers: download the real PDF immediately & open WhatsApp chat
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);

    const waPhone = normalizeWaPhone(phone) || '96899500475';
    const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(caption)}`;
    const link = document.createElement('a');
    link.href = waUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    onStatus?.(
      `تم تنزيل ملف ${file.name} وفتح محادثة واتساب — اسحب الملف مباشرة داخل المحادثة لإرساله.`,
    );
    return true;
  } catch {
    onStatus?.('حدث خطأ أثناء تجهيز ملف PDF، يمكنك استخدام زر الطباعة وحفظ كـ PDF.');
    return false;
  }
}
