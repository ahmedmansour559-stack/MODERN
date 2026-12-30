type ScanMode = 'purchase' | 'expense';

interface VercelReq {
  method?: string;
  body?: unknown;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (data: unknown) => void;
  setHeader: (name: string, value: string) => void;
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
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' });
  }

  let body: {
    mode?: ScanMode;
    imageBase64?: string;
    mimeType?: string;
    customApiKey?: string;
  } = {};

  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : ((req.body || {}) as typeof body);
  } catch {
    return res.status(400).json({ ok: false, code: 'INVALID_BODY', message: 'صيغة البيانات غير صالحة.' });
  }

  const mode: ScanMode = body.mode === 'expense' ? 'expense' : 'purchase';
  const rawBase64 = (body.imageBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  const mimeType = (body.mimeType || 'image/jpeg').trim();

  if (!rawBase64 || rawBase64.length < 100) {
    return res.status(400).json({
      ok: false,
      code: 'MISSING_IMAGE',
      message: 'يرجى التقاط أو اختيار صورة واضحة للفاتورة.',
    });
  }

  const apiKey = (process.env.GEMINI_API_KEY || body.customApiKey || '').trim();
  if (!apiKey) {
    return res.status(400).json({
      ok: false,
      code: 'MISSING_API_KEY',
      message: 'مفتاح الذكاء الاصطناعي GEMINI_API_KEY غير مضاف بعد. أضفه من الزر أدناه أو من إعدادات Vercel.',
    });
  }

  const prompt =
    mode === 'purchase'
      ? [
          'أنت محاسب خبير لقراءة فواتير المشتريات باللغة العربية والإنجليزية في سلطنة عمان (الريال العماني OMR، 3 خانات عشرية).',
          'استخرج من صورة الفاتورة كل البيانات بدقة عالية وبصيغة JSON فقط:',
          '- supplierName: اسم المورد أو الشركة أو المحل البائع.',
          '- supplierPhone: رقم هاتف المورد إن وُجد.',
          '- invoiceNumber: رقم الفاتورة إن وُجد.',
          '- paymentType: cash إذا نقدي، credit إذا آجل، bank إذا تحويل بنكي أو بطاقة.',
          '- taxPercent: نسبة الضريبة المئوية (مثلاً 5 إذا كانت VAT 5% أو 0 إذا لا توجد).',
          '- taxInclusive: true إذا كانت أسعار الأصناف شاملة للضريبة، وإلا false.',
          '- discount: إجمالي الخصم على الفاتورة إن وُجد (رقم، وإلا 0).',
          '- notes: تاريخ الفاتورة أو ملاحظة مختصرة.',
          '- items: قائمة جميع الأصناف في الفاتورة، لكل صنف: name (اسم الصنف واضحاً)، unit (قطعة/حبة/علبة/كرتون/طقم/خدمة)، qty (الكمية كرقم > 0)، unitCost (سعر الوحدة كرقم)، discount (خصم السطر أو 0).',
          'إذا كان السعر الإجمالي للسطر فقط مذكوراً فاقسمه على الكمية لاستخراج unitCost. تجاهل السطور الفارغة أو الإجماليات ضمن items.',
        ].join('\n')
      : [
          'أنت محاسب خبير لقراءة إيصالات وفواتير المصروفات باللغة العربية والإنجليزية في سلطنة عمان (الريال العماني OMR).',
          'استخرج من الصورة بيانات سند الصرف بدقة وبصيغة JSON فقط:',
          '- title: وصف واضح ومختصر للمصروف بالعربية (مثلاً: فاتورة كهرباء، مستلزمات مكتبية، إيجار المحل، وقود وتوصيل، أو اسم الجهة).',
          `- category: اختر الأنسب من هذه البنود فقط: ${EXPENSE_CATEGORY_LIST.join(' ، ')}.`,
          '- amount: المبلغ الإجمالي المدفوع كرقم موجب (بالريال العماني).',
          '- supplierName: اسم الجهة أو المورد إن وُجد (أو نص فارغ).',
          '- notes: رقم الإيصال وتاريخه وأي تفاصيل مفيدة مختصرة.',
        ].join('\n');

  const responseSchema =
    mode === 'purchase'
      ? {
          type: 'OBJECT',
          properties: {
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
              { inlineData: { mimeType, data: rawBase64 } },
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
