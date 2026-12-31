import type { Product, Supplier } from '../types';

export interface ScannedPurchaseItem {
  matchedProductId?: string;
  name: string;
  unit?: string;
  qty: number;
  unitCost: number;
  discount?: number;
}

export interface ScannedPurchaseResult {
  matchedSupplierId?: string;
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
  matchedSupplierId?: string;
  supplierName?: string;
  notes?: string;
}

export interface ScanCatalogContext {
  suppliers?: { id: string; name: string; company?: string }[];
  products?: { id: string; name: string; brand?: string }[];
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

function normalizeForFuzzy(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .trim();
}

function extractModelCodes(text: string): string[] {
  const matches = normalizeForFuzzy(text).match(/[a-z]+[0-9]+[a-z0-9]*|[0-9]+[a-z]+[a-z0-9]*/g);
  return matches ? Array.from(new Set(matches)) : [];
}

/**
 * Local token & model-code fallback matcher when AI didn't already return an exact matchedProductId.
 */
export function findBestCatalogProduct(
  scannedName: string,
  products: Product[],
  aiMatchedId?: string,
): Product | undefined {
  if (aiMatchedId) {
    const byId = products.find((p) => p.id === aiMatchedId);
    if (byId) return byId;
  }
  const clean = normalizeForFuzzy(scannedName);
  if (!clean) return undefined;

  // 1. Exact normalized match
  const exact = products.find((p) => normalizeForFuzzy(p.name) === clean);
  if (exact) return exact;

  // 2. Score by shared tokens + strong weight for shared model codes (e.g. 26a, 85a, 512gb, ddr4)
  const queryTokens = clean.split(' ').filter((t) => t.length >= 2);
  const queryCodes = extractModelCodes(clean);
  if (queryTokens.length === 0) return undefined;

  let best: Product | undefined;
  let bestScore = 0;

  for (const p of products) {
    const pNorm = normalizeForFuzzy(`${p.name} ${p.brand && p.brand !== '0' ? p.brand : ''}`);
    if (!pNorm) continue;
    const pTokens = new Set(pNorm.split(' ').filter((t) => t.length >= 2));
    const pCodes = extractModelCodes(pNorm);

    let score = 0;
    for (const qt of queryTokens) {
      if (pTokens.has(qt)) score += 2;
      else if (pNorm.includes(qt) && qt.length >= 3) score += 1;
    }
    for (const code of queryCodes) {
      if (pCodes.includes(code)) score += 5;
    }

    const ratio = score / Math.max(2, queryTokens.length * 2);
    if (score >= 4 && ratio >= 0.55 && score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

/**
 * Local fallback supplier matcher when AI didn't already return an exact matchedSupplierId.
 */
export function findBestSupplier(
  scannedName: string,
  suppliers: Supplier[],
  aiMatchedId?: string,
  scannedPhone?: string,
): Supplier | undefined {
  if (aiMatchedId) {
    const byId = suppliers.find((s) => s.id === aiMatchedId);
    if (byId) return byId;
  }
  const cleanPhone = (scannedPhone || '').replace(/\D/g, '');
  if (cleanPhone.length >= 7) {
    const phoneMatch = suppliers.find((s) => {
      const sp = (s.phone || '').replace(/\D/g, '');
      return sp.length >= 7 && (sp.endsWith(cleanPhone.slice(-8)) || cleanPhone.endsWith(sp.slice(-8)));
    });
    if (phoneMatch) return phoneMatch;
  }

  const clean = normalizeForFuzzy(scannedName);
  if (!clean) return undefined;

  const exact = suppliers.find(
    (s) => normalizeForFuzzy(s.name) === clean || normalizeForFuzzy(s.company || '') === clean,
  );
  if (exact) return exact;

  const tokens = clean.split(' ').filter((t) => t.length >= 2);
  let best: Supplier | undefined;
  let bestScore = 0;
  for (const s of suppliers) {
    const sNorm = normalizeForFuzzy(`${s.name} ${s.company || ''}`);
    if (!sNorm) continue;
    let hits = 0;
    for (const t of tokens) {
      if (sNorm.includes(t)) hits += 1;
    }
    const ratio = hits / Math.max(1, tokens.length);
    if (hits >= 1 && ratio >= 0.6 && hits > bestScore) {
      bestScore = hits;
      best = s;
    }
  }
  return best;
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
  context?: ScanCatalogContext,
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
      ...(context?.suppliers?.length ? { existingSuppliers: context.suppliers.slice(0, 200) } : {}),
      ...(context?.products?.length ? { existingProducts: context.products.slice(0, 350) } : {}),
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
