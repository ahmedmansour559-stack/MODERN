import { applyApiSecurityHeaders, checkRateLimit, verifyApiAuth } from './_security';

type ScanMode = 'purchase' | 'expense' | 'quotation' | 'quotation_pdf';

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

interface CatalogSupplierHint {
  id: string;
  name: string;
  company?: string;
}

interface CatalogProductHint {
  id: string;
  name: string;
  brand?: string;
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

const MODEL_NAME = 'gemini-3.5-flash-lite';

export default async function handler(req: VercelReq, res: VercelRes) {
  applyApiSecurityHeaders(res);

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' });
  }

  const rl = checkRateLimit(req, res, { bucket: 'scan-document', limit: 20, windowMs: 60_000 });
  if (!rl.ok) {
    return res.status(429).json({
      ok: false,
      code: 'RATE_LIMITED',
      message: `تم تجاوز الحد المسموح لطلبات المسح — حاول مرة أخرى بعد ${rl.retryAfterSec} ثانية.`,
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
    mode?: ScanMode;
    imageBase64?: string;
    mimeType?: string;
    images?: Array<{ base64?: string; mimeType?: string }>;
    existingSuppliers?: CatalogSupplierHint[];
    existingProducts?: CatalogProductHint[];
  } = {};

  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : ((req.body || {}) as typeof body);
  } catch {
    return res.status(400).json({ ok: false, code: 'INVALID_BODY', message: 'صيغة البيانات غير صالحة.' });
  }

  const mode: ScanMode =
    body.mode === 'expense'
      ? 'expense'
      : body.mode === 'quotation_pdf'
        ? 'quotation_pdf'
        : body.mode === 'quotation'
          ? 'quotation'
          : 'purchase';
  const normalizedImages: Array<{ mimeType: string; data: string }> = [];
  if (Array.isArray(body.images) && body.images.length > 0) {
    for (const img of body.images.slice(0, 10)) {
      const cleaned = (img?.base64 || '').replace(/^data:[^;]+;base64,/, '').trim();
      if (cleaned.length >= 100) {
        normalizedImages.push({
          mimeType: (img?.mimeType || 'image/jpeg').trim(),
          data: cleaned,
        });
      }
    }
  } else {
    const rawBase64 = (body.imageBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
    if (rawBase64.length >= 100) {
      normalizedImages.push({
        mimeType: (body.mimeType || 'image/jpeg').trim(),
        data: rawBase64,
      });
    }
  }

  if (normalizedImages.length === 0) {
    return res.status(400).json({
      ok: false,
      code: 'MISSING_IMAGE',
      message: 'يرجى التقاط أو اختيار صورة واضحة للفاتورة.',
    });
  }

  // Strictly use server-only GEMINI_API_KEY environment variable (never accept client-supplied keys)
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(400).json({
      ok: false,
      code: 'MISSING_API_KEY',
      message: 'خدمة قراءة الفواتير بالذكاء الاصطناعي غير مفعّلة على الخادم حالياً.',
    });
  }

  const suppliersList = Array.isArray(body.existingSuppliers)
    ? body.existingSuppliers
        .slice(0, 200)
        .map((s) => `${s.id}|${s.name}${s.company ? ` (${s.company})` : ''}`)
        .join('\n')
    : '';

  const productsList =
    (mode === 'purchase' || mode === 'quotation' || mode === 'quotation_pdf') &&
    Array.isArray(body.existingProducts)
      ? body.existingProducts
          .slice(0, 350)
          .map((p) => `${p.id}|${p.name}${p.brand && p.brand !== '0' ? ` [${p.brand}]` : ''}`)
          .join('\n')
      : '';

  const prompt =
    mode === 'quotation_pdf'
      ? [
          'أنت مهندس مبيعات ومحلل مناقصات وطلبات عروض أسعار (RFQ/RFP) في مركز التقنية الحديثة — صلالة، سلطنة عمان (الريال العماني OMR).',
          'اقرأ ملف الـ PDF المرفق بالكامل (جميع الصفحات والجداول والشروط والمواصفات الفنية) بدقة عالية وأعد تقريراً تحليلياً وتلخيصاً تنفيذياً بالعربية وبصيغة JSON فقط:',
          '- documentTitle: عنوان واضح للمستند أو المناقصة أو طلب التسعير.',
          '- customerName: اسم العميل أو الجهة الطالبة إن وُجد.',
          '- customerPhone: رقم الهاتف أو التواصل إن وُجد.',
          '- customerCompany: اسم الشركة أو الوزارة أو المدرسة أو الجهة إن وُجد.',
          '- referenceNumber: رقم المناقصة أو الطلب أو المرجع إن وُجد.',
          '- deadlineDate: آخر موعد لتقديم عرض السعر إن وُجد.',
          '- executiveSummary: ملخص تنفيذي واضح ووافٍ بالعربية (2 إلى 4 جمل) يشرح المطلوب في الملف بالكامل ونطاق العمل.',
          '- keyRequirements: قائمة من النقاط المختصرة بأهم الشروط الفنية والتجارية المطلوبة (مدة الضمان، التركيب، التوريد، الشهادات، المواصفات الإلزامية، طريقة الدفع).',
          '- warningsOrNotes: أي تنبيهات أو بنود غامضة أو شروط جزائية أو نقاط مهمة ينبغي الانتباه لها قبل التسعير.',
          '- items: قائمة جميع الأصناف والأجهزة والخدمات المطلوب تسعيرها في الملف (استبعد العناوين الفارغة والنصوص الإدارية غير القابلة للتسعير)، لكل صنف:',
          '  * matchedProductId: طابق الصنف بذكاء مع قائمة أصناف المخزن أدناه إن وُجد تطابق حقيقي، وأعد معرّفه (id) بالضبط، وإلا "".',
          '  * name: وصف الصنف ومواصفاته الفنية الكاملة بوضوح.',
          '  * category: التصنيف الأنسب بالعربية (مثل: لابتوب، ديسك توب، طابعات، كاميرات مراقبة، شبكات، تخزين وقطع غيار، بطاريات، أحبار، ملحقات، صيانة وتركيب).',
          '  * unit: قطعة/حبة/طقم/متر/علبة/خدمة.',
          '  * qty: الكمية المطلوبة كرقم > 0 (الافتراضي 1).',
          '  * unitPrice: السعر إن ذُكر في الملف كرقم، وإلا 0.',
          '  * specsNote: ملاحظة فنية مختصرة إن وُجدت مواصفة خاصة للبند.',
          productsList ? `\nقائمة أصناف المخزن المسجلة (id|اسم الصنف [الماركة]):\n${productsList}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : mode === 'quotation'
      ? [
          'أنت خبير مبيعات وعروض أسعار لقراءة طلبات الأسعار وقوائم الأصناف والفواتير باللغة العربية والإنجليزية في سلطنة عمان (الريال العماني OMR، 3 خانات عشرية).',
          normalizedImages.length > 1
            ? `مرفق ${normalizedImages.length} صور — اقرأ جميع الصور بالكامل واجمع كل الأصناف المطلوبة بدون تكرار.`
            : '',
          'استخرج من الصورة تفاصيل عرض السعر المطلوب بدقة عالية وبصيغة JSON فقط:',
          '- customerName: اسم العميل أو الشركة أو الجهة إن وُجد في الصورة (وإلا "").',
          '- customerPhone: رقم هاتف العميل إن وُجد (وإلا "").',
          '- customerCompany: اسم الشركة أو الوزارة أو الجهة إن وُجد (وإلا "").',
          '- notes: أي ملاحظات أو شروط مختصرة مذكورة في الصورة.',
          '- items: قائمة جميع الأصناف أو الخدمات المطلوبة في الصورة، لكل صنف:',
          '  * matchedProductId: طابق الصنف بذكاء دلالي مع قائمة أصناف المخزن أدناه إن وُجد تطابق حقيقي، وأعد معرّفه (id) بالضبط، وإلا أعد "".',
          '  * name: وصف الصنف ومواصفاته كاملة بوضوح.',
          '  * unit: قطعة/حبة/علبة/طقم/متر/خدمة.',
          '  * qty: الكمية كرقم > 0 (الافتراضي 1).',
          '  * unitPrice: سعر الوحدة إن كان مذكوراً في الصورة كرقم (وإلا 0).',
          productsList ? `\nقائمة أصناف المخزن المسجلة (id|اسم الصنف [الماركة]):\n${productsList}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : mode === 'purchase'
      ? [
          'أنت محاسب خبير لقراءة فواتير المشتريات باللغة العربية والإنجليزية في سلطنة عمان (الريال العماني OMR، 3 خانات عشرية).',
          normalizedImages.length > 1
            ? `مرفق ${normalizedImages.length} صفحات من الفاتورة — اقرأ جميع الصفحات بالكامل واجمع كل الأصناف بدون تكرار.`
            : '',
          'استخرج من صورة الفاتورة كل البيانات بدقة عالية وبصيغة JSON فقط:',
          '- matchedSupplierId: قارن اسم المورد/الشركة في الفاتورة (سواء بالإنجليزية أو العربية أو باختصار أو اختلاف بسيط) مع قائمة الموردين المسجلين أدناه، وإذا كان نفس المورد فأعد معرّفه (id) بالضبط، وإلا أعد نصاً فارغاً "".',
          '- supplierName: اسم المورد كما هو في الفاتورة (أو الاسم المسجّل إذا تم الربط).',
          '- supplierPhone: رقم هاتف المورد إن وُجد.',
          '- invoiceNumber: رقم الفاتورة إن وُجد.',
          '- paymentType: cash إذا نقدي، credit إذا آجل، bank إذا تحويل بنكي أو بطاقة.',
          '- taxPercent: نسبة الضريبة المئوية (مثلاً 5 إذا كانت VAT 5% أو 0 إذا لا توجد).',
          '- taxInclusive: true إذا كانت أسعار الأصناف شاملة للضريبة، وإلا false.',
          '- discount: إجمالي الخصم على الفاتورة إن وُجد (رقم، وإلا 0).',
          '- notes: تاريخ الفاتورة أو ملاحظة مختصرة.',
          '- items: قائمة جميع الأصناف في الفاتورة، لكل صنف:',
          '  * matchedProductId: طابق الصنف بذكاء دلالي مع قائمة أصناف المخزن أدناه (حتى لو الفاتورة بالإنجليزية والكتالوج بالعربية أو العكس، أو اختصار للموديل مثل HP 85A = حبر اتش بي 85A، أو SSD 512GB = هارد SSD 512 جيجا، أو ماوس لوجيتك = Logitech Mouse). إذا كان يطابق صنفاً مسجلاً فأعد معرّفه (id) بالضبط! ولا تتركه فارغاً "" إلا إذا كان الصنف جديداً تماماً وغير موجود بالكتالوج.',
          '  * name: اسم الصنف واضحاً.',
          '  * unit: قطعة/حبة/علبة/كرتون/طقم/خدمة.',
          '  * qty: الكمية كرقم > 0.',
          '  * unitCost: سعر شراء الوحدة كرقم (إذا ذُكر الإجمالي فقط اقسمه على الكمية).',
          '  * discount: خصم السطر أو 0.',
          suppliersList ? `\nقائمة الموردين المسجلين (id|الاسم):\n${suppliersList}` : '',
          productsList ? `\nقائمة أصناف المخزن المسجلة (id|اسم الصنف [الماركة]):\n${productsList}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : [
          'أنت محاسب خبير لقراءة إيصالات وفواتير المصروفات باللغة العربية والإنجليزية في سلطنة عمان (الريال العماني OMR).',
          'استخرج من الصورة بيانات سند الصرف بدقة وبصيغة JSON فقط:',
          '- title: وصف واضح ومختصر للمصروف بالعربية (مثلاً: فاتورة كهرباء، مستلزمات مكتبية، إيجار المحل، وقود وتوصيل، أو اسم الجهة).',
          `- category: اختر الأنسب من هذه البنود فقط: ${EXPENSE_CATEGORY_LIST.join(' ، ')}.`,
          '- amount: المبلغ الإجمالي المدفوع كرقم موجب (بالريال العماني).',
          '- referenceNumber: رقم الفاتورة أو الإيصال أو رقم المعاملة البنكية إن وُجد (نص مختصر).',
          '- beneficiary: اسم الجهة أو المتجر أو المستفيد المذكور في الإيصال.',
          '- expenseDate: تاريخ الفاتورة بصيغة YYYY-MM-DD إن وُجد.',
          '- taxAmount: مبلغ ضريبة القيمة المضافة VAT كرقم إن وُجد (وإلا 0).',
          '- taxNumber: الرقم الضريبي VAT Number للجهة إن وُجد.',
          '- matchedSupplierId: إذا كانت الفاتورة تخص أحد الموردين المسجلين أدناه (سواء بالعربية أو الإنجليزية) فأعد معرّفه (id) بالضبط، وإلا "".',
          '- supplierName: اسم الجهة أو المورد إن وُجد (أو نص فارغ).',
          '- notes: رقم الإيصال وتاريخه وأي تفاصيل مفيدة مختصرة.',
          suppliersList ? `\nقائمة الموردين المسجلين (id|الاسم):\n${suppliersList}` : '',
        ]
          .filter(Boolean)
          .join('\n');

  const responseSchema =
    mode === 'quotation_pdf'
      ? {
          type: 'OBJECT',
          properties: {
            documentTitle: { type: 'STRING' },
            customerName: { type: 'STRING' },
            customerPhone: { type: 'STRING' },
            customerCompany: { type: 'STRING' },
            referenceNumber: { type: 'STRING' },
            deadlineDate: { type: 'STRING' },
            executiveSummary: { type: 'STRING' },
            keyRequirements: { type: 'ARRAY', items: { type: 'STRING' } },
            warningsOrNotes: { type: 'ARRAY', items: { type: 'STRING' } },
            items: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  matchedProductId: { type: 'STRING' },
                  name: { type: 'STRING' },
                  category: { type: 'STRING' },
                  unit: { type: 'STRING' },
                  qty: { type: 'NUMBER' },
                  unitPrice: { type: 'NUMBER' },
                  specsNote: { type: 'STRING' },
                },
                required: ['name', 'qty', 'unitPrice'],
              },
            },
          },
          required: ['documentTitle', 'executiveSummary', 'items'],
        }
      : mode === 'quotation'
      ? {
          type: 'OBJECT',
          properties: {
            customerName: { type: 'STRING' },
            customerPhone: { type: 'STRING' },
            customerCompany: { type: 'STRING' },
            notes: { type: 'STRING' },
            items: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  matchedProductId: { type: 'STRING' },
                  name: { type: 'STRING' },
                  unit: { type: 'STRING' },
                  qty: { type: 'NUMBER' },
                  unitPrice: { type: 'NUMBER' },
                },
                required: ['name', 'qty', 'unitPrice'],
              },
            },
          },
          required: ['items'],
        }
      : mode === 'purchase'
      ? {
          type: 'OBJECT',
          properties: {
            matchedSupplierId: { type: 'STRING' },
            supplierName: { type: 'STRING' },
            supplierPhone: { type: 'STRING' },
            invoiceNumber: { type: 'STRING' },
            paymentType: { type: 'STRING' },
            taxPercent: { type: 'NUMBER' },
            taxInclusive: { type: 'BOOLEAN' },
            discount: { type: 'NUMBER' },
            notes: { type: 'STRING' },
            items: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  matchedProductId: { type: 'STRING' },
                  name: { type: 'STRING' },
                  unit: { type: 'STRING' },
                  qty: { type: 'NUMBER' },
                  unitCost: { type: 'NUMBER' },
                  discount: { type: 'NUMBER' },
                },
                required: ['name', 'qty', 'unitCost'],
              },
            },
          },
          required: ['supplierName', 'items'],
        }
      : {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            category: { type: 'STRING' },
            amount: { type: 'NUMBER' },
            referenceNumber: { type: 'STRING' },
            beneficiary: { type: 'STRING' },
            expenseDate: { type: 'STRING' },
            taxAmount: { type: 'NUMBER' },
            taxNumber: { type: 'STRING' },
            matchedSupplierId: { type: 'STRING' },
            supplierName: { type: 'STRING' },
            notes: { type: 'STRING' },
          },
          required: ['title', 'category', 'amount'],
        };

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              ...normalizedImages.map((img) => ({
                inlineData: { mimeType: img.mimeType, data: img.data },
              })),
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema,
        },
      }),
    });

    const rawText = await upstream.text();
    if (!upstream.ok) {
      const isAuthErr =
        upstream.status === 401 ||
        upstream.status === 403 ||
        rawText.includes('API_KEY_INVALID') ||
        rawText.includes('API key not valid');
      return res.status(isAuthErr ? 401 : 502).json({
        ok: false,
        code: isAuthErr ? 'INVALID_API_KEY' : 'OCR_ERROR',
        message: isAuthErr
          ? 'مفتاح Gemini API غير صالح — يرجى التحقق منه وإعادة إدخاله.'
          : 'تعذّر قراءة الفاتورة من الصورة — تأكد من وضوح التصوير والإضاءة وأعد المحاولة.',
      });
    }

    const apiJson = JSON.parse(rawText) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const modelText = apiJson.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(modelText);

    return res.status(200).json({ ok: true, mode, data: parsed });
  } catch {
    return res.status(500).json({
      ok: false,
      code: 'OCR_ERROR',
      message: 'تعذّر قراءة الفاتورة من الصورة — تأكد من وضوح التصوير والإضاءة وأعد المحاولة.',
    });
  }
}
