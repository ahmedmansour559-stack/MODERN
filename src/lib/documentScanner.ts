import type { Product, Supplier } from '../types';
import { auth } from './firebase';

async function getApiAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = auth.currentUser ? await auth.currentUser.getIdToken() : '';
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch {
    // offline local session uses HttpOnly cookie on localhost
  }
  return headers;
}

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

export interface ScannedQuotationItem {
  matchedProductId?: string;
  name: string;
  unit?: string;
  qty: number;
  unitPrice: number;
}

export interface ScannedQuotationResult {
  customerName?: string;
  customerPhone?: string;
  customerCompany?: string;
  notes?: string;
  items: ScannedQuotationItem[];
}

export interface AnalyzedQuotationPdfItem {
  matchedProductId?: string;
  name: string;
  category?: string;
  unit?: string;
  qty: number;
  unitPrice: number;
  specsNote?: string;
}

export interface AnalyzedQuotationPdfResult {
  documentTitle: string;
  customerName?: string;
  customerPhone?: string;
  customerCompany?: string;
  referenceNumber?: string;
  deadlineDate?: string;
  executiveSummary: string;
  keyRequirements: string[];
  warningsOrNotes: string[];
  items: AnalyzedQuotationPdfItem[];
}

export interface ScannedExpenseResult {
  title: string;
  category: string;
  amount: number;
  referenceNumber?: string;
  beneficiary?: string;
  expenseDate?: string;
  taxAmount?: number;
  taxNumber?: string;
  matchedSupplierId?: string;
  supplierName?: string;
  notes?: string;
}

export interface ScanCatalogContext {
  suppliers?: { id: string; name: string; company?: string }[];
  products?: { id: string; name: string; brand?: string }[];
}

// Purge any legacy client-stored Gemini API key on module load (keys must remain strictly server-side)
try {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem('mtc_gemini_api_key_v1');
  }
} catch {
  // ignore storage errors
}

export function getSavedGeminiKey(): string {
  return '';
}

export function saveLocalGeminiKey(_key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('mtc_gemini_api_key_v1');
    }
  } catch {
    // ignore
  }
}

export function normalizeForFuzzy(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    // Normalize common Arabic phonetic letter spellings for model codes (e.g. "زد ام 03" -> "zm 03")
    .replace(/زد\s*ا?م/g, 'zm')
    .replace(/اتش\s*بي|إتش\s*بي/g, 'hp')
    .replace(/ديل/g, 'dell')
    .replace(/لينوفو/g, 'lenovo')
    .replace(/اسوس|آسوس/g, 'asus')
    .replace(/ايسر|أيسر/g, 'acer')
    .replace(/توشيبا/g, 'toshiba')
    .replace(/هيك\s*فيجن|هيكفيجن/g, 'hikvision')
    .replace(/داهوا|داهاوا/g, 'dahua')
    .replace(/دي\s*في\s*ار/g, 'dvr')
    .replace(/ان\s*في\s*ار/g, 'nvr')
    .replace(/اكس\s*في\s*ار/g, 'xvr')
    .replace(/يو\s*تي\s*بي/g, 'utp')
    .replace(/كوي?كس[ي]?ل|كوكسيال/g, 'coaxial')
    .replace(/باور\s*سبلاي|بور\s*سبلاي/g, 'power supply')
    .replace(/ك[اي]?بل\s*باور|سلك\s*باور/g, 'power cable')
    .replace(/تيرا\s*بايت|تيرا/g, 'tb')
    .replace(/جيجا\s*بايت|جيجا/g, 'gb')
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const GENERIC_SPEC_CODES = new Set([
  '1tb', '2tb', '4tb', '6tb', '8tb', '128gb', '256gb', '512gb', '16gb', '8gb', '4gb', '32gb', '64gb',
  '2mp', '4mp', '5mp', '8mp', '1080p', '4k', '12v', '19v', '20v', '5a', '10a', '20a', '45w', '65w', '90w',
  '4ch', '8ch', '16ch', '32ch', 'cat5', 'cat5e', 'cat6', 'ddr3', 'ddr4', 'ddr5', 'usb2', 'usb3',
]);

export function extractModelCodes(text: string): string[] {
  const norm = normalizeForFuzzy(text);
  // Join adjacent short alpha + digit pairs like "zm 03" -> "zm03", "g 5" -> "g5", "hp 85 a" -> "85a"
  const compact = norm.replace(/\b([a-z]{1,4})\s+([0-9]{2,5}[a-z]?)\b/g, '$1$2');
  const codes = new Set<string>();

  const alphaNum = compact.match(/\b(?:[a-z]+[0-9]+[a-z0-9]*|[0-9]+[a-z]+[a-z0-9]*)\b/g) || [];
  for (const c of alphaNum) {
    if (c.length >= 2) codes.add(c);
  }

  // Also capture standalone 3–6 digit model numbers (e.g. 5420, 7490, 840, 1102, 3510)
  const pureNums = norm.match(/\b[0-9]{3,6}\b/g) || [];
  for (const n of pureNums) {
    // Skip common years or resolution/voltage specs
    if (n === '1080' || n === '2024' || n === '2025' || n === '2026' || n === '1000' || n === '2000') continue;
    codes.add(n);
  }

  return Array.from(codes);
}

/**
 * Checks whether a candidate product violates a specific spoken model code.
 * Example: query asks for "Dell 5420" (strict code "5420"), candidate is "Dell 7490" (code "7490") -> conflict!
 */
function hasStrictModelConflict(queryCodes: string[], candidateText: string): boolean {
  const strictQueryCodes = queryCodes.filter((c) => !GENERIC_SPEC_CODES.has(c));
  if (strictQueryCodes.length === 0) return false;

  const candNorm = normalizeForFuzzy(candidateText);
  const candCompact = candNorm.replace(/\s+/g, '');
  const candCodes = extractModelCodes(candidateText).filter((c) => !GENERIC_SPEC_CODES.has(c));

  // If ANY strict query model code is present in the candidate, no conflict
  for (const qc of strictQueryCodes) {
    if (candCodes.includes(qc) || candCompact.includes(qc)) {
      return false;
    }
  }
  // Strict query code was NOT found in candidate -> conflict!
  return true;
}

/**
 * Local token & model-code fallback matcher when AI didn't already return an exact matchedProductId.
 * When `strictModelMatch` is true (e.g. voice orders), never substitutes a different model number!
 */
export function findBestCatalogProduct(
  scannedName: string,
  products: Product[],
  aiMatchedId?: string,
  options?: { strictModelMatch?: boolean; modelCodeHint?: string },
): Product | undefined {
  const strict = Boolean(options?.strictModelMatch);
  const combinedQuery = options?.modelCodeHint
    ? `${scannedName} ${options.modelCodeHint}`
    : scannedName;
  const queryCodes = extractModelCodes(combinedQuery);

  if (aiMatchedId) {
    const byId = products.find((p) => p.id === aiMatchedId);
    if (byId) {
      const candidateText = `${byId.name} ${byId.brand && byId.brand !== '0' ? byId.brand : ''} ${byId.specs || ''}`;
      if (!strict || !hasStrictModelConflict(queryCodes, candidateText)) {
        return byId;
      }
      // If AI picked a product with a conflicting model code, fall through to exact model search!
    }
  }

  const clean = normalizeForFuzzy(combinedQuery);
  if (!clean) return undefined;

  // 1. Exact normalized match
  const exact = products.find((p) => normalizeForFuzzy(p.name) === clean);
  if (exact) return exact;

  // 2. Score by shared tokens + strong weight for shared model codes (e.g. zm03, 5420, 85a, 512gb)
  const queryTokens = clean.split(' ').filter((t) => t.length >= 2);
  if (queryTokens.length === 0) return undefined;

  let best: Product | undefined;
  let bestScore = 0;

  for (const p of products) {
    const candidateText = `${p.name} ${p.brand && p.brand !== '0' ? p.brand : ''} ${p.specs || ''}`;
    if (strict && hasStrictModelConflict(queryCodes, candidateText)) {
      continue;
    }

    const pNorm = normalizeForFuzzy(candidateText);
    if (!pNorm) continue;
    const pCompact = pNorm.replace(/\s+/g, '');
    const pTokens = new Set(pNorm.split(' ').filter((t) => t.length >= 2));
    const pCodes = extractModelCodes(candidateText);

    let score = 0;
    for (const qt of queryTokens) {
      if (pTokens.has(qt)) score += 2;
      else if (pNorm.includes(qt) && qt.length >= 3) score += 1;
    }
    for (const code of queryCodes) {
      if (pCodes.includes(code) || pCompact.includes(code)) {
        score += GENERIC_SPEC_CODES.has(code) ? 4 : 12;
      }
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
 * with optional document-scanner contrast enhancement (CamScanner-style crispness).
 */
export async function compressImageForOcr(
  file: File,
  options?: { enhanceDocument?: boolean },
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
        if (options?.enhanceDocument !== false && 'filter' in ctx) {
          ctx.filter = 'contrast(1.22) brightness(1.05) saturate(0.85)';
        }
        ctx.drawImage(img, 0, 0, width, height);
        if ('filter' in ctx) ctx.filter = 'none';
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.84);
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
  mode: 'purchase' | 'expense' | 'quotation',
  filesInput: File | File[],
  context?: ScanCatalogContext,
  options?: { enhanceDocument?: boolean },
): Promise<ScanApiResponse<T>> {
  const fileList = Array.isArray(filesInput) ? filesInput : [filesInput];
  if (fileList.length === 0) {
    return { ok: false, code: 'MISSING_IMAGE', message: 'يرجى التقاط أو اختيار صورة واضحة للفاتورة.' };
  }

  const prepared = await Promise.all(
    fileList.slice(0, 10).map((f) => compressImageForOcr(f, { enhanceDocument: options?.enhanceDocument })),
  );

  // Use server-side GEMINI_API_KEY directly (do not send stale localStorage keys that could override or trigger prompts)
  const payload: Record<string, unknown> = {
    mode,
    ...(prepared.length === 1
      ? { imageBase64: prepared[0].base64, mimeType: prepared[0].mimeType }
      : {
          images: prepared.map((p) => ({ base64: p.base64, mimeType: p.mimeType })),
        }),
    ...(context?.suppliers?.length ? { existingSuppliers: context.suppliers.slice(0, 200) } : {}),
    ...(context?.products?.length ? { existingProducts: context.products.slice(0, 350) } : {}),
  };

  let resp: Response;
  try {
    resp = await fetch('/api/scan-document', {
      method: 'POST',
      credentials: 'same-origin',
      headers: await getApiAuthHeaders(),
      body: JSON.stringify(payload),
    });
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      message: 'تعذّر الوصول إلى الخادم — تحقق من اتصال الشبكة ثم أعد المحاولة.',
    };
  }

  const text = await resp.text();
  try {
    const json = JSON.parse(text) as ScanApiResponse<T>;
    return json;
  } catch {
    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        code: 'UNAUTHORIZED',
        message: 'يرجى تسجيل الدخول بحساب السحابة أولاً لتفعيل قراءة الفواتير بالكاميرا.',
      };
    }
    if (resp.status === 429) {
      return {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'تم إرسال طلبات كثيرة — يرجى الانتظار قليلاً ثم المحاولة.',
      };
    }
    return {
      ok: false,
      code: 'SERVER_ERROR',
      message: `تعذّر تحليل الصورة مؤقتاً (رمز ${resp.status}) — يرجى إعادة المحاولة بعد ثوانٍ.`,
    };
  }
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّر قراءة ملف PDF.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const idx = dataUrl.indexOf(',');
      resolve(idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl);
    };
    reader.readAsDataURL(file);
  });
}

export async function analyzeQuotationPdfWithAI(
  file: File,
  context?: ScanCatalogContext,
): Promise<ScanApiResponse<AnalyzedQuotationPdfResult>> {
  if (!file) {
    return { ok: false, code: 'MISSING_FILE', message: 'يرجى اختيار ملف PDF صالح.' };
  }
  if (file.size > 18 * 1024 * 1024) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: 'حجم ملف PDF يتجاوز 18 ميجابايت — يرجى ضغط الملف أو تقسيمه ثم إعادة المحاولة.',
    };
  }

  const pdfBase64 = await readFileAsBase64(file);
  const payload: Record<string, unknown> = {
    mode: 'quotation_pdf',
    imageBase64: pdfBase64,
    mimeType: 'application/pdf',
    ...(context?.products?.length ? { existingProducts: context.products.slice(0, 350) } : {}),
  };

  let resp: Response;
  try {
    resp = await fetch('/api/scan-document', {
      method: 'POST',
      credentials: 'same-origin',
      headers: await getApiAuthHeaders(),
      body: JSON.stringify(payload),
    });
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      message: 'تعذّر الوصول إلى الخادم — تحقق من اتصال الشبكة ثم أعد المحاولة.',
    };
  }

  const text = await resp.text();
  try {
    return JSON.parse(text) as ScanApiResponse<AnalyzedQuotationPdfResult>;
  } catch {
    if (resp.status === 401 || resp.status === 403) {
      return {
        ok: false,
        code: 'UNAUTHORIZED',
        message: 'يرجى تسجيل الدخول بحساب السحابة أولاً لتحليل ملفات PDF.',
      };
    }
    return {
      ok: false,
      code: 'SERVER_ERROR',
      message: `تعذّر تحليل ملف PDF مؤقتاً (رمز ${resp.status}) — يرجى إعادة المحاولة بعد ثوانٍ.`,
    };
  }
}
