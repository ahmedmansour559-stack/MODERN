import { GoogleGenAI, Type } from '@google/genai';

type ScanMode = 'purchase' | 'expense';

interface VercelReq {
  method?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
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
    return res.status(400).json({ ok: false, code: 'MISSING_IMAGE', message: 'يرجى التقاط أو اختيار صورة واضحة للفاتورة.' });
  }

  const apiKey = (process.env.GEMINI_API_KEY || body.customApiKey || '').trim();
  if (!apiKey) {
    return res.status(400).json({
      ok: false,
      code: 'MISSING_API_KEY',
      message: 'مفتاح الذكاء الاصطناعي GEMINI_API_KEY غير مضاف بعد. أضفه من الزر أدناه أو من إعدادات Vercel.',
    });
  }

  try {
    const isVertexExpressKey = apiKey.startsWith('AQ.');
    const ai = new GoogleGenAI(isVertexExpressKey ? { vertexai: true, apiKey } : { apiKey });

    if (mode === 'purchase') {
      const prompt = [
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
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inlineData: { data: rawBase64, mimeType } },
            ],
          },
        ],
        config: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              supplierName: { type: Type.STRING },
              supplierPhone: { type: Type.STRING },
              invoiceNumber: { type: Type.STRING },
              paymentType: { type: Type.STRING },
              taxPercent: { type: Type.NUMBER },
              taxInclusive: { type: Type.BOOLEAN },
              discount: { type: Type.NUMBER },
              notes: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    unit: { type: Type.STRING },
                    qty: { type: Type.NUMBER },
                    unitCost: { type: Type.NUMBER },
                    discount: { type: Type.NUMBER },
                  },
                  required: ['name', 'qty', 'unitCost'],
                },
              },
            },
            required: ['supplierName', 'items'],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}');
      return res.status(200).json({ ok: true, mode: 'purchase', data: parsed });
    }

    // mode === 'expense'
    const prompt = [
      'أنت محاسب خبير لقراءة إيصالات وفواتير المصروفات باللغة العربية والإنجليزية في سلطنة عمان (الريال العماني OMR).',
      'استخرج من الصورة بيانات سند الصرف بدقة وبصيغة JSON فقط:',
      '- title: وصف واضح ومختصر للمصروف (مثلاً: فاتورة كهرباء شهر ديسمبر، مستلزمات مكتبية، إيجار المحل، وقود وتوصيل، أو اسم الجهة).',
      `- category: اختر الأنسب من هذه البنود فقط: ${EXPENSE_CATEGORY_LIST.join(' ، ')}.`,
      '- amount: المبلغ الإجمالي المدفوع كرقم موجب (بالريال العماني).',
      '- supplierName: اسم الجهة أو المورد إن وُجد (أو نص فارغ).',
      '- notes: رقم الإيصال وتاريخه وأي تفاصيل مفيدة مختصرة.',
    ].join('\n');

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            { inlineData: { data: rawBase64, mimeType } },
          ],
        },
      ],
      config: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            category: { type: Type.STRING },
            amount: { type: Type.NUMBER },
            supplierName: { type: Type.STRING },
            notes: { type: Type.STRING },
          },
          required: ['title', 'category', 'amount'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    return res.status(200).json({ ok: true, mode: 'expense', data: parsed });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isAuthKeyError =
      rawMsg.includes('API_KEY_INVALID') ||
      rawMsg.includes('API key not valid') ||
      rawMsg.includes('401') ||
      rawMsg.includes('403');
    return res.status(isAuthKeyError ? 401 : 500).json({
      ok: false,
      code: isAuthKeyError ? 'INVALID_API_KEY' : 'OCR_ERROR',
      message: isAuthKeyError
        ? 'مفتاح Gemini API غير صالح — يرجى التحقق منه وإعادة إدخاله.'
        : 'تعذّر قراءة الفاتورة من الصورة — تأكد من وضوح التصوير والإضاءة وأعد المحاولة.',
    });
  }
}
