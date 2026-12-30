export interface ScannedPurchaseItem {
  name: string;
  unit?: string;
  qty: number;
  unitCost: number;
  discount?: number;
}

export interface ScannedPurchaseResult {
  supplierName: string;
  supplierPhone?: string;
  invoiceNumber?: string;
  paymentType?: 'cash' | 'credit' | 'bank';
  taxPercent?: number;
  taxInclusive?: boolean;
  discount?: number;
  notes?: string;
  items: ScannedPurchaseItem[];
}

export interface ScannedExpenseResult {
  title: string;
  category: string;
  amount: number;
  supplierName?: string;
  notes?: string;
}

const LOCAL_GEMINI_KEY_STORAGE = 'mtc_gemini_api_key_v1';

export function getSavedGeminiKey(): string {
  try {
    return localStorage.getItem(LOCAL_GEMINI_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function saveLocalGeminiKey(key: string): void {
  try {
    const trimmed = key.trim();
    if (trimmed) localStorage.setItem(LOCAL_GEMINI_KEY_STORAGE, trimmed);
    else localStorage.removeItem(LOCAL_GEMINI_KEY_STORAGE);
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Compresses large phone camera photos (5–12MB) down to ~180–350KB JPEG (max 1600px)
 * so upload is fast over mobile 4G and stays well under Vercel's request size limit.
 */
export async function compressImageForOcr(
  file: File,
): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّر قراءة ملف الصورة.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('الملف المختار ليس صورة صالحة.'));
      img.onload = () => {
        const MAX_DIM = 1600;
        let { width, height } = img;
        if (width > MAX_DIM || height > MAX_DIM) {
          if (width >= height) {
            height = Math.round((height * MAX_DIM) / width);
            width = MAX_DIM;
          } else {
            width = Math.round((width * MAX_DIM) / height);
            height = MAX_DIM;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('تعذّر معالجة الصورة على هذا المتصفح.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.82);
        const base64 = compressedUrl.replace(/^data:image\/jpeg;base64,/, '');
        resolve({ base64, mimeType: 'image/jpeg', previewUrl: compressedUrl });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export type ScanApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string };

export async function scanDocumentWithAI<T>(
  mode: 'purchase' | 'expense',
  file: File,
  overrideKey?: string,
): Promise<ScanApiResponse<T>> {
  const { base64, mimeType } = await compressImageForOcr(file);
  const customApiKey = (overrideKey ?? getSavedGeminiKey()).trim();

  const resp = await fetch('/api/scan-document', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode,
      imageBase64: base64,
      mimeType,
      ...(customApiKey ? { customApiKey } : {}),
    }),
  });

  const text = await resp.text();
  try {
    const json = JSON.parse(text) as ScanApiResponse<T>;
    return json;
  } catch {
    return {
      ok: false,
      code: 'BAD_RESPONSE',
      message: 'تعذّر الاتصال بخدمة قراءة الفواتير، حاول مرة أخرى.',
    };
  }
}
