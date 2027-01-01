const EXPECTED_PROJECT_ID = 'hopeful-isotope-r4flp';
const EXPECTED_ISSUER = `https://securetoken.google.com/${EXPECTED_PROJECT_ID}`;
const ALLOWED_ORIGINS = new Set([
  'https://modern-pied-tau.vercel.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);
const rateBuckets = new Map<string, number[]>();
const verifiedTokenCache = new Map<string, { uid: string; email: string; expMs: number }>();

type VoiceMode = 'ticket' | 'sales' | 'expense' | 'quotation' | 'purchase' | 'global';
type FocusedMode = 'ticket' | 'sales' | 'expense' | 'quotation' | 'purchase';

interface VercelReq {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
  body?: unknown;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

function getHeader(req: VercelReq, name: string): string {
  const headers = req.headers || {};
  const val = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(val) ? String(val[0] || '') : String(val || '');
}

function applyApiSecurityHeaders(res: VercelRes): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}

function checkRateLimit(
  req: VercelReq,
  res: VercelRes,
  options: { bucket: string; limit: number; windowMs: number },
): { ok: true; remaining: number } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  const xff = getHeader(req, 'x-forwarded-for').split(',')[0]?.trim();
  const ip = xff || getHeader(req, 'x-real-ip').trim() || req.socket?.remoteAddress || 'unknown';
  const key = `${options.bucket}:${ip}`;
  const cutoff = now - options.windowMs;
  if (rateBuckets.size > 2000) {
    for (const [k, times] of rateBuckets.entries()) {
      const fresh = times.filter((t) => t > cutoff);
      if (fresh.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, fresh);
    }
  }
  const timestamps = (rateBuckets.get(key) || []).filter((t) => t > cutoff);
  if (timestamps.length >= options.limit) {
    const retryAfterSec = Math.max(1, Math.ceil(((timestamps[0] || now) + options.windowMs - now) / 1000));
    res.setHeader('X-RateLimit-Limit', String(options.limit));
    res.setHeader('X-RateLimit-Remaining', '0');
    res.setHeader('Retry-After', String(retryAfterSec));
    return { ok: false, retryAfterSec };
  }
  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  const remaining = Math.max(0, options.limit - timestamps.length);
  res.setHeader('X-RateLimit-Limit', String(options.limit));
  res.setHeader('X-RateLimit-Remaining', String(remaining));
  return { ok: true, remaining };
}

async function verifyApiAuth(
  req: VercelReq,
): Promise<{ ok: true; uid: string; email: string } | { ok: false; status: number; message: string }> {
  const origin = getHeader(req, 'origin').trim();
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    try {
      const u = new URL(origin);
      const allowed =
        u.hostname === 'localhost' ||
        u.hostname === '127.0.0.1' ||
        u.hostname.endsWith('.vercel.app') ||
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname);
      if (!allowed) return { ok: false, status: 403, message: 'مصدر الطلب غير مصرح به.' };
    } catch {
      return { ok: false, status: 403, message: 'مصدر الطلب غير مصرح به.' };
    }
  }
  const authHeader = getHeader(req, 'authorization').trim();
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return { ok: false, status: 401, message: 'يجب تسجيل الدخول أولاً لاستخدام هذه الخدمة.' };
  }
  const now = Date.now();
  const cached = verifiedTokenCache.get(token);
  if (cached && cached.expMs > now + 10_000) {
    return { ok: true, uid: cached.uid, email: cached.email };
  }
  let payload: Record<string, unknown> | null = null;
  try {
    const parts = token.split('.');
    if (parts.length === 3) {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as Record<string, unknown>;
    }
  } catch {
    payload = null;
  }
  const expSec = Number(payload?.exp || 0);
  const aud = String(payload?.aud || '');
  const iss = String(payload?.iss || '');
  const sub = String(payload?.sub || '');
  if (!payload || aud !== EXPECTED_PROJECT_ID || iss !== EXPECTED_ISSUER || !sub || expSec * 1000 <= now) {
    return { ok: false, status: 401, message: 'جلسة الدخول منتهية أو غير صالحة — يرجى تسجيل الدخول مجدداً.' };
  }
  const firebaseWebKey = (process.env.FIREBASE_WEB_API_KEY || '').trim();
  if (firebaseWebKey) {
    try {
      const verifyResp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: token }),
        },
      );
      if (!verifyResp.ok) {
        return { ok: false, status: 401, message: 'تعذّر التحقق من صلاحية الجلسة — أعد تسجيل الدخول.' };
      }
      const data = (await verifyResp.json()) as {
        users?: Array<{ localId?: string; email?: string; disabled?: boolean }>;
      };
      const user = data.users?.[0];
      if (!user || user.disabled || user.localId !== sub) {
        return { ok: false, status: 403, message: 'هذا الحساب غير نشط أو غير مصرح له.' };
      }
      if (verifiedTokenCache.size > 500) verifiedTokenCache.clear();
      verifiedTokenCache.set(token, {
        uid: user.localId,
        email: String(user.email || ''),
        expMs: Math.min(expSec * 1000, now + 5 * 60_000),
      });
      return { ok: true, uid: user.localId, email: String(user.email || '') };
    } catch {
      return { ok: false, status: 503, message: 'تعذّر التحقق من المصادقة حالياً، حاول مجدداً.' };
    }
  }
  const email = String(payload.email || '');
  if (verifiedTokenCache.size > 500) verifiedTokenCache.clear();
  verifiedTokenCache.set(token, {
    uid: sub,
    email,
    expMs: Math.min(expSec * 1000, now + 5 * 60_000),
  });
  return { ok: true, uid: sub, email };
}

const EXPENSE_CATEGORY_LIST = [
  'إيجار المحل',
  'كهرباء ومياه',
  'رواتب وعمولات',
  'صيانة وتشغيل',
  'مستلزمات مكتبية',
  'نقل وتوصيل',
  'دفعات موردين',
  'مصروفات أخرى',
];

const VALID_ADMIN_TABS = [
  'sales',
  'purchases',
  'quotations',
  'tickets',
  'payment_voucher',
  'receipt_voucher',
  'products',
  'stocktake',
  'shortages',
  'customers_dir',
  'suppliers_dir',
  'treasury',
  'reports',
  'daily_report',
  'technicians',
  'orders',
  'users',
  'backup',
];

const MODEL_NAME = 'gemini-3.5-flash-lite';

async function callGeminiStructured(
  apiKey: string,
  parts: Record<string, unknown>[],
  responseSchema: Record<string, unknown>,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; status: number; detail: string }> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const upstream = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema,
      },
    }),
  });

  const rawText = await upstream.text();
  if (!upstream.ok) {
    return { ok: false, status: upstream.status, detail: rawText.slice(0, 400) };
  }

  const apiJson = JSON.parse(rawText) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const modelText = apiJson.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  return { ok: true, data: JSON.parse(modelText) as Record<string, unknown> };
}

export default async function handler(req: VercelReq, res: VercelRes) {
  applyApiSecurityHeaders(res);

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' });
  }

  const rl = checkRateLimit(req, res, { bucket: 'voice-command', limit: 30, windowMs: 60_000 });
  if (!rl.ok) {
    return res.status(429).json({
      ok: false,
      code: 'RATE_LIMITED',
      message: `تم تجاوز الحد المسموح للأوامر الصوتية — حاول مرة أخرى بعد ${rl.retryAfterSec} ثانية.`,
    });
  }

  const authCheck = await verifyApiAuth(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status).json({
      ok: false,
      code: 'UNAUTHORIZED',
      message: authCheck.message,
    });
  }

  let body: {
    mode?: VoiceMode;
    audioBase64?: string;
    mimeType?: string;
    textCommand?: string;
    existingCustomers?: { id: string; name: string; phone?: string }[];
    existingProducts?: {
      id: string;
      name: string;
      brand?: string;
      category?: string;
      specs?: string;
      price?: number;
      stockQty?: number;
    }[];
    existingSuppliers?: { id: string; name: string; company?: string }[];
    existingTechnicians?: { id: string; name: string }[];
  } = {};

  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : ((req.body || {}) as typeof body);
  } catch {
    return res.status(400).json({ ok: false, code: 'INVALID_BODY', message: 'صيغة البيانات غير صالحة.' });
  }

  const mode: VoiceMode =
    body.mode === 'sales' ||
    body.mode === 'expense' ||
    body.mode === 'quotation' ||
    body.mode === 'purchase' ||
    body.mode === 'global'
      ? body.mode
      : 'ticket';

  const rawAudioRaw = (body.audioBase64 || '').trim();
  const rawAudio = (
    rawAudioRaw.includes(',') ? rawAudioRaw.slice(rawAudioRaw.indexOf(',') + 1) : rawAudioRaw
  )
    .replace(/\s+/g, '')
    .trim();

  const rawMime = (body.mimeType || 'audio/webm').split(';')[0].trim().toLowerCase();
  const mimeType =
    rawMime === 'video/webm'
      ? 'audio/webm'
      : rawMime === 'video/mp4' || rawMime === 'audio/x-m4a' || rawMime === 'audio/m4a'
        ? 'audio/mp4'
        : rawMime.startsWith('audio/')
          ? rawMime
          : 'audio/webm';
  const textCommand = (body.textCommand || '').trim();

  if (!rawAudio && !textCommand) {
    return res.status(400).json({
      ok: false,
      code: 'MISSING_AUDIO',
      message: 'لم يتم استلام صوت أو نص واضح، حاول التحدث مرة أخرى.',
    });
  }

  // Strictly use server-only GEMINI_API_KEY environment variable (never accept client-supplied keys)
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(400).json({
      ok: false,
      code: 'MISSING_API_KEY',
      message: 'مفتاح GEMINI_API_KEY غير مضاف في الخادم.',
    });
  }

  const customersHint = Array.isArray(body.existingCustomers)
    ? body.existingCustomers
        .slice(0, 200)
        .map((c) => `${c.id}|${c.name}${c.phone ? ` (${c.phone})` : ''}`)
        .join('\n')
    : '';

  const productsHint = Array.isArray(body.existingProducts)
    ? body.existingProducts
        .slice(0, 600)
        .map(
          (p) =>
            `${p.id}|${p.name}${p.brand && p.brand !== '0' ? ` [${p.brand}]` : ''}${p.category ? ` {${p.category}}` : ''}${p.specs ? ` (${String(p.specs).slice(0, 48)})` : ''}${typeof p.price === 'number' ? ` =${p.price}` : ''}`,
        )
        .join('\n')
    : '';

  const suppliersHint = Array.isArray(body.existingSuppliers)
    ? body.existingSuppliers
        .slice(0, 180)
        .map((s) => `${s.id}|${s.name}${s.company ? ` (${s.company})` : ''}`)
        .join('\n')
    : '';

  const techHint = Array.isArray(body.existingTechnicians)
    ? body.existingTechnicians
        .slice(0, 50)
        .map((t) => `${t.id}|${t.name}`)
        .join('\n')
    : '';

  const smartBundleRules = [
    'قواعد الذكاء والالتزام بالموديل والملحقات التلقائية (مهم جداً):',
    '1) الالتزام الصارم برقم الموديل: إذا ذكر المتحدث رقم موديل معين (مثلاً "لابتوب ديل 5420"، "اتش بي 840 جي 5"، "ماوس زد إم 03" = ZM-03، "طابعة 1102") فيجب الالتزام بنفس رقم الموديل حرفياً في modelCode و name، ومطابقته بـ matchedProductId فقط إذا كان الصنف في القائمة يحمل نفس رقم الموديل فعلاً! يُمنع تماماً استبدال موديل بموديل مختلف من القائمة.',
    '2) حزمة اللابتوب الذكية (تلقائياً عند طلب أي لابتوب، ما لم يقل المتحدث "بدون ملحقات" أو "فقط"):',
    '   - أضف اللابتوب بالموديل المذكور بالضبط.',
    '   - وأضف تلقائياً (isAutoAccessory: true) بنفس كمية اللابتوب من قائمة الأصناف المسجلة إن وُجدت:',
    '     أ) ماوس ZM-03 (ابحث في القائمة عن ZM-03 أو ZM03 أولاً).',
    '     ب) شاحن لابتوب متوافق مع نفس ماركة وموديل اللابتوب من القائمة (مثلاً شاحن Dell للابتوب ديل، شاحن HP للابتوب اتش بي).',
    '     ج) كابل باور (Power Cable) من القائمة.',
    '3) حزمة كاميرات المراقبة الذكية (تلقائياً عند طلب كاميرات مراقبة، ما لم يقل "بدون ملحقات" أو "كاميرات فقط"):',
    '   - أضف الكاميرات بالعدد والموديل المذكور (مثلاً 4 كاميرات أو 8 كاميرات).',
    '   - وأضف تلقائياً (isAutoAccessory: true) من قائمة الأصناف المسجلة إن وُجدت:',
    '     أ) جهاز تسجيل DVR (أو NVR إذا كانت كاميرات IP) متوافق مع عدد الكاميرات (4 قنوات حتى 4 كاميرات، 8 قنوات لـ 5-8 كاميرات، 16 قناة لـ 9-16 كاميرا) ومن نفس الماركة إن وجدت.',
    '     ب) وحدة تخزين / هاردسك مناسب (1 تيرا لـ 4 كاميرات، 2 تيرا لـ 8 كاميرات، 4 تيرا لـ 16 كاميرا — أو السعة التي ذكرها المتحدث).',
    '     ج) باور سبلاي مناسب (Power Supply 12V أو PoE Switch لكاميرات IP).',
    '     د) كابل باور (Power Cable).',
    '     هـ) كابلات التوصيل المناسبة: كابل كوكسيال (Coaxial / RG59) لكاميرات DVR، أو كابل شبكة UTP Cat6 لكاميرات IP أو إذا طلب UTP.',
    '4) إذا ذكر المتحدث صراحةً "بدون ملحقات" أو "فقط"، ضع excludeAccessories: true ولا تضف ملحقات تلقائية. ولا تكرر أي ملحق ذكره المتحدث بنفسه.',
  ].join('\n');

  const buildFocusedSpec = (
    targetMode: FocusedMode,
  ): { prompt: string; schema: Record<string, unknown> } => {
    if (targetMode === 'ticket') {
      return {
        prompt: [
          'أنت مساعد ذكي لمركز صيانة كمبيوتر وطابعات في صلالة بسلطنة عمان (الريال العماني OMR).',
          'استخرج بيانات تذكرة الصيانة بدقة وبصيغة JSON فقط:',
          '- transcript: النص الكامل لما قاله المتحدث بالعربية.',
          '- customerName: اسم العميل (حرفان على الأقل إن ذُكر).',
          '- customerPhone: رقم هاتف العميل بالأرقام الإنجليزية فقط (مثلاً 99123456) إن ذُكر.',
          '- deviceType: نوع الجهاز (مثل: لابتوب، كمبيوتر مكتبي، طابعة، شاشة، جوال، راوتر، كاميرا مراقبة).',
          '- deviceBrand: ماركة وموديل الجهاز بدقة وبنفس رقم الموديل الذي قاله المتحدث (مثل Dell Latitude 5420، HP EliteBook 840 G5، Canon MF3010).',
          '- issueSummary: وصف العطل أو الخدمة المطلوبة بوضوح.',
          '- serviceMode: "on_site" إذا طلب زيارة خارجية/في موقع العميل، وإلا "in_shop".',
          '- area: المنطقة في صلالة إن ذُكرت (افتراضي "صلالة").',
          '- address: العنوان التفصيلي إن ذُكر (افتراضي "داخل المحل").',
          '- quoteAmount: التكلفة أو السعر المتفق عليه بالريال العماني كرقم (أو 0 إن لم يُذكر).',
          '- quoteNote: ملاحظة إضافية إن ذُكرت.',
          '- matchedTechId: إذا ذكر اسم أحد الفنيين أدناه فأعد معرّفه (id) وإلا "".',
          techHint ? `\nقائمة الفنيين (id|الاسم):\n${techHint}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        schema: {
          type: 'OBJECT',
          properties: {
            transcript: { type: 'STRING' },
            customerName: { type: 'STRING' },
            customerPhone: { type: 'STRING' },
            deviceType: { type: 'STRING' },
            deviceBrand: { type: 'STRING' },
            issueSummary: { type: 'STRING' },
            serviceMode: { type: 'STRING', enum: ['in_shop', 'on_site'] },
            area: { type: 'STRING' },
            address: { type: 'STRING' },
            quoteAmount: { type: 'NUMBER' },
            quoteNote: { type: 'STRING' },
            matchedTechId: { type: 'STRING' },
          },
          required: ['transcript', 'customerName', 'issueSummary'],
        },
      };
    }

    if (targetMode === 'sales') {
      return {
        prompt: [
          'أنت كاشير ومساعد مبيعات ذكي خبير في الكمبيوتر واللابتوبات وكاميرات المراقبة لمركز في صلالة (الريال العماني OMR).',
          'استخرج بيانات فاتورة المبيعات بدقة وبصيغة JSON فقط:',
          '- transcript: النص الكامل لما قاله المتحدث.',
          '- matchedCustomerId: طابق اسم العميل المذكور مع قائمة العملاء المسجلين أدناه وأعد معرّفه (id) إن تطابق، وإلا "".',
          '- customerName: اسم العميل (أو "عميل نقدي" إن لم يذكر اسماً).',
          '- customerPhone: رقم الهاتف بالأرقام الإنجليزية إن ذُكر.',
          '- paymentChoice: اختر قيمة واحدة فقط من: "cash" | "credit" | "bank_muscat" | "oman_arab_bank".',
          '- discount: قيمة الخصم بالريال إن ذُكر، وإلا 0.',
          '- notes: أي ملاحظة إضافية.',
          '- excludeAccessories: true فقط إذا طلب المتحدث صراحةً "بدون ملحقات" أو "فقط"، وإلا false.',
          '- items: قائمة الأصناف المطلوبة + الملحقات المتوافقة التلقائية. لكل صنف: matchedProductId (من القائمة أدناه بشرط تطابق الموديل بدقة)، modelCode (رقم الموديل المذكور إن وجد مثل 5420 أو ZM-03 أو 4CH)، name، qty (الكمية، افتراضي 1)، unitPrice (السعر إن ذكره المتحدث، وإلا 0 ليأخذ سعر الكتالوج)، isAutoAccessory (true للملحقات المضافة تلقائياً، false للأصناف التي ذكرها المتحدث).',
          smartBundleRules,
          customersHint ? `\nقائمة العملاء (id|الاسم):\n${customersHint}` : '',
          productsHint
            ? `\nقائمة الأصناف المسجلة بالنظام (id|الاسم [الماركة] {القسم} (المواصفات) =السعر):\n${productsHint}`
            : '',
        ]
          .filter(Boolean)
          .join('\n'),
        schema: {
          type: 'OBJECT',
          properties: {
            transcript: { type: 'STRING' },
            matchedCustomerId: { type: 'STRING' },
            customerName: { type: 'STRING' },
            customerPhone: { type: 'STRING' },
            paymentChoice: {
              type: 'STRING',
              enum: ['cash', 'credit', 'bank_muscat', 'oman_arab_bank'],
            },
            discount: { type: 'NUMBER' },
            notes: { type: 'STRING' },
            excludeAccessories: { type: 'BOOLEAN' },
            items: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  matchedProductId: { type: 'STRING' },
                  modelCode: { type: 'STRING' },
                  name: { type: 'STRING' },
                  qty: { type: 'NUMBER' },
                  unitPrice: { type: 'NUMBER' },
                  isAutoAccessory: { type: 'BOOLEAN' },
                },
                required: ['name', 'qty'],
              },
            },
          },
          required: ['transcript', 'items'],
        },
      };
    }

    if (targetMode === 'expense') {
      return {
        prompt: [
          'أنت محاسب ذكي لتسجيل سندات الصرف والمصروفات في سلطنة عمان (الريال العماني OMR).',
          'استخرج بيانات سند الصرف بدقة وبصيغة JSON فقط:',
          '- transcript: النص الكامل لما قاله المتحدث.',
          '- title: بيان المصروف واضحاً بالعربية.',
          `- category: اختر الأنسب من هذه البنود فقط: ${EXPENSE_CATEGORY_LIST.join(' ، ')}.`,
          '- amount: المبلغ بالريال العماني كرقم موجب.',
          '- paymentAccount: قيمة واحدة فقط من "cash" | "bank_muscat" | "oman_arab_bank".',
          '- matchedSupplierId: إذا ذكر سداد لمورد موجود بالقائمة أدناه فأعد معرّفه (id)، وإلا "".',
          '- supplierName: اسم المورد إن ذُكر.',
          '- notes: ملاحظات إضافية.',
          suppliersHint ? `\nقائمة الموردين (id|الاسم):\n${suppliersHint}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        schema: {
          type: 'OBJECT',
          properties: {
            transcript: { type: 'STRING' },
            title: { type: 'STRING' },
            category: { type: 'STRING' },
            amount: { type: 'NUMBER' },
            paymentAccount: { type: 'STRING', enum: ['cash', 'bank_muscat', 'oman_arab_bank'] },
            matchedSupplierId: { type: 'STRING' },
            supplierName: { type: 'STRING' },
            notes: { type: 'STRING' },
          },
          required: ['transcript', 'title', 'category', 'amount'],
        },
      };
    }

    if (targetMode === 'purchase') {
      return {
        prompt: [
          'أنت محاسب مشتريات ذكي لمركز كمبيوتر وصيانة في صلالة (الريال العماني OMR).',
          'استخرج بيانات فاتورة المشتريات بدقة وبصيغة JSON فقط:',
          '- matchedSupplierId: طابق اسم المورد مع القائمة أدناه وأعد معرّفه (id) إن وجد، وإلا "".',
          '- supplierName: اسم المورد.',
          '- supplierPhone: رقم هاتف المورد إن ذُكر.',
          '- paymentType: قيمة واحدة فقط من "cash" | "credit" | "bank".',
          '- discount: الخصم إن ذُكر، وإلا 0.',
          '- notes: ملاحظات إضافية.',
          '- items: قائمة الأصناف المشتراة. لكل صنف: matchedProductId (من القائمة أدناه بشرط تطابق الموديل بدقة)، name، qty، unitCost (سعر الشراء للوحدة إن ذُكر وإلا 0).',
          suppliersHint ? `\nقائمة الموردين (id|الاسم):\n${suppliersHint}` : '',
          productsHint
            ? `\nقائمة الأصناف المسجلة بالنظام (id|الاسم [الماركة] {القسم}):\n${productsHint}`
            : '',
        ]
          .filter(Boolean)
          .join('\n'),
        schema: {
          type: 'OBJECT',
          properties: {
            matchedSupplierId: { type: 'STRING' },
            supplierName: { type: 'STRING' },
            supplierPhone: { type: 'STRING' },
            paymentType: { type: 'STRING', enum: ['cash', 'credit', 'bank'] },
            discount: { type: 'NUMBER' },
            notes: { type: 'STRING' },
            items: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  matchedProductId: { type: 'STRING' },
                  name: { type: 'STRING' },
                  qty: { type: 'NUMBER' },
                  unitCost: { type: 'NUMBER' },
                },
                required: ['name', 'qty'],
              },
            },
          },
          required: ['items'],
        },
      };
    }

    // quotation
    return {
      prompt: [
        'أنت مهندس ومساعد ذكي خبير لإعداد عروض الأسعار للكمبيوتر واللابتوبات وكاميرات المراقبة في مركز بصلالة (الريال العماني OMR).',
        'استخرج بيانات عرض السعر بدقة وبصيغة JSON فقط:',
        '- transcript: النص الكامل لما قاله المتحدث.',
        '- matchedCustomerId: طابق اسم العميل مع قائمة العملاء المسجلين أدناه وأعد معرّفه (id) إن وجد، وإلا "".',
        '- customerName: اسم العميل أو الجهة.',
        '- customerPhone: رقم الهاتف إن ذُكر.',
        '- customerCompany: اسم الشركة أو المؤسسة إن ذُكر.',
        '- discount: الخصم إن ذُكر، وإلا 0.',
        '- validDays: عدد أيام صلاحية العرض إن ذُكر (افتراضي 7).',
        '- notes: ملاحظات إضافية.',
        '- excludeAccessories: true فقط إذا طلب المتحدث صراحةً "بدون ملحقات" أو "فقط"، وإلا false.',
        '- items: قائمة الأصناف/الخدمات في العرض + الملحقات المتوافقة التلقائية. لكل بند: matchedProductId (من القائمة أدناه بشرط تطابق الموديل بدقة)، modelCode (رقم الموديل المذكور إن وجد)، name، qty (افتراضي 1)، unitPrice (السعر إن ذُكر، وإلا 0 ليأخذ سعر الكتالوج)، isAutoAccessory (true للملحقات المضافة تلقائياً).',
        smartBundleRules,
        customersHint ? `\nقائمة العملاء (id|الاسم):\n${customersHint}` : '',
        productsHint
          ? `\nقائمة الأصناف المسجلة بالنظام (id|الاسم [الماركة] {القسم} (المواصفات) =السعر):\n${productsHint}`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
      schema: {
        type: 'OBJECT',
        properties: {
          transcript: { type: 'STRING' },
          matchedCustomerId: { type: 'STRING' },
          customerName: { type: 'STRING' },
          customerPhone: { type: 'STRING' },
          customerCompany: { type: 'STRING' },
          discount: { type: 'NUMBER' },
          validDays: { type: 'NUMBER' },
          notes: { type: 'STRING' },
          excludeAccessories: { type: 'BOOLEAN' },
          items: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                matchedProductId: { type: 'STRING' },
                modelCode: { type: 'STRING' },
                name: { type: 'STRING' },
                qty: { type: 'NUMBER' },
                unitPrice: { type: 'NUMBER' },
                isAutoAccessory: { type: 'BOOLEAN' },
              },
              required: ['name', 'qty'],
            },
          },
        },
        required: ['transcript', 'items'],
      },
    };
  };

  try {
    if (mode === 'global') {
      // Step 1: Fast, ultra-accurate intent & navigation router + audio transcription
      const routerPrompt = [
        'أنت الموجه الصوتي الشامل لبرنامج «مركز التقنية الحديثة - صلالة».',
        'استمع للتسجيل الصوتي (أو اقرأ النص) وأعد JSON يحدد بدقة:',
        '- transcript: النص الكامل لما قاله المتحدث حرفياً مع الحفاظ على كل أرقام الموديلات والهواتف والكميات والأسعار.',
        '- intent: اختر قيمة واحدة فقط:',
        '  * "navigate": إذا طلب فقط فتح/الذهاب لشاشة بدون طلب إنشاء فاتورة/تذكرة/مصروف/عرض سعر.',
        '  * "sales": إذا طلب عمل فاتورة مبيعات / بيع أصناف.',
        '  * "quotation": إذا طلب عمل عرض سعر.',
        '  * "ticket": إذا طلب تسجيل تيكت / كرت / تذكرة صيانة.',
        '  * "expense": إذا طلب تسجيل مصروف / سند صرف / سداد لمورد.',
        '  * "purchase": إذا طلب تسجيل فاتورة مشتريات / شراء بضاعة من مورد.',
        '- targetTab: الشاشة المستهدفة من القائمة المعتمدة فقط:',
        '  sales (المبيعات) | purchases (المشتريات) | quotations (عروض الأسعار) | tickets (الصيانة) | payment_voucher (سندات الصرف/المصروفات) | receipt_voucher (سندات القبض) | products (البضاعة/الأصناف) | stocktake (الجرد) | shortages (النواقص) | customers_dir (العملاء) | suppliers_dir (الموردين) | treasury (الخزينة) | reports (التقارير) | daily_report (التقرير اليومي) | technicians (الفنيين) | orders (طلبات المتجر) | users (المستخدمين) | backup (النسخ الاحتياطي).',
        '- summaryAr: جملة عربية قصيرة ومفيدة توضح الإجراء.',
      ].join('\n');

      const routerSchema = {
        type: 'OBJECT',
        properties: {
          transcript: { type: 'STRING' },
          intent: {
            type: 'STRING',
            enum: ['navigate', 'ticket', 'sales', 'quotation', 'expense', 'purchase'],
          },
          targetTab: {
            type: 'STRING',
            enum: VALID_ADMIN_TABS,
          },
          summaryAr: { type: 'STRING' },
        },
        required: ['transcript', 'intent', 'targetTab', 'summaryAr'],
      };

      const step1Parts: Record<string, unknown>[] = [{ text: routerPrompt }];
      if (rawAudio) step1Parts.push({ inlineData: { mimeType, data: rawAudio } });
      if (textCommand) step1Parts.push({ text: `أمر المستخدم:\n${textCommand}` });

      const step1 = await callGeminiStructured(apiKey, step1Parts, routerSchema);
      if (!step1.ok) {
        console.error('Gemini global router error:', step1.status, step1.detail);
        return res.status(502).json({
          ok: false,
          code: 'VOICE_ERROR',
          message: `تعذّر تحليل الأمر الصوتي (${step1.status})، حاول التحدث بوضوح وأعد المحاولة.`,
        });
      }

      const routeData = step1.data;
      const transcript = String(routeData.transcript || textCommand || '').trim();
      const intent = String(routeData.intent || 'navigate') as
        | 'navigate'
        | FocusedMode;
      const targetTab = String(routeData.targetTab || 'sales');
      const summaryAr = String(routeData.summaryAr || '');

      if (intent === 'navigate') {
        return res.status(200).json({
          ok: true,
          mode: 'global',
          data: { transcript, intent, targetTab, summaryAr },
        });
      }

      // Step 2: Focused extraction with full catalog + smart bundling rules on the exact transcript
      const focused = buildFocusedSpec(intent);
      const step2 = await callGeminiStructured(
        apiKey,
        [{ text: focused.prompt }, { text: `أمر المستخدم:\n${transcript}` }],
        focused.schema,
      );
      if (!step2.ok) {
        console.error('Gemini global step2 error:', step2.status, step2.detail);
        return res.status(502).json({
          ok: false,
          code: 'VOICE_ERROR',
          message: `تعذّر استخراج تفاصيل الأمر الصوتي (${step2.status})، أعد المحاولة.`,
        });
      }

      return res.status(200).json({
        ok: true,
        mode: 'global',
        data: {
          transcript,
          intent,
          targetTab,
          summaryAr,
          [intent]: step2.data,
        },
      });
    }

    // Direct single-screen mode
    const focused = buildFocusedSpec(mode);
    const parts: Record<string, unknown>[] = [{ text: focused.prompt }];
    if (rawAudio) parts.push({ inlineData: { mimeType, data: rawAudio } });
    if (textCommand) parts.push({ text: `أمر المستخدم:\n${textCommand}` });

    const result = await callGeminiStructured(apiKey, parts, focused.schema);
    if (!result.ok) {
      console.error('Gemini voice upstream error:', result.status, result.detail);
      return res.status(502).json({
        ok: false,
        code: 'VOICE_ERROR',
        message: `تعذّر تحليل التسجيل الصوتي (${result.status})، حاول التحدث بوضوح وأعد المحاولة.`,
      });
    }

    return res.status(200).json({ ok: true, mode, data: result.data });
  } catch (err) {
    console.error('Voice handler exception:', err);
    return res.status(500).json({
      ok: false,
      code: 'VOICE_ERROR',
      message: 'حدث خطأ أثناء معالجة الصوت، يرجى المحاولة مرة أخرى.',
    });
  }
}
