type VoiceMode = 'ticket' | 'sales' | 'expense' | 'quotation' | 'global';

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
    mode?: VoiceMode;
    audioBase64?: string;
    mimeType?: string;
    textCommand?: string;
    customApiKey?: string;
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

  const apiKey = (process.env.GEMINI_API_KEY || body.customApiKey || '').trim();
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

  let prompt = '';
  let responseSchema: Record<string, unknown> = {};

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

  if (mode === 'global') {
    prompt = [
      'أنت المساعد الصوتي الشامل (Global AI Assistant) لبرنامج إدارة «مركز التقنية الحديثة - صلالة» بسلطنة عمان (الريال العماني OMR).',
      'يمكن للمستخدم من أي مكان داخل أو خارج البرنامج أن يطلب منك التنقل لأي شاشة وتنفيذ عملية مباشرة!',
      'استمع للأمر الصوتي (بالعربية أو الإنجليزية أو اللهجة العمانية/المصرية/الخليجية) وأعد JSON فقط يحدد النية (intent) والشاشة المستهدفة (targetTab) والبيانات المطلوبة:',
      '',
      'قائمة الشاشات المتاحة (targetTab):',
      '- "sales": المبيعات / فاتورة بيع / كاشير',
      '- "purchases": المشتريات / فاتورة شراء / توريد بضاعة',
      '- "quotations": عروض الأسعار / عرض سعر',
      '- "tickets": الصيانة / كرت صيانة / تيكت صيانة / تذكرة صيانة',
      '- "payment_voucher": سندات الصرف / المصروفات / سداد مورد',
      '- "receipt_voucher": سندات القبض / تحصيل من عميل',
      '- "products": البضاعة / الأصناف / المخزن',
      '- "stocktake": جرد المخزون',
      '- "shortages": النواقص',
      '- "customers_dir": العملاء / كشف حساب عميل',
      '- "suppliers_dir": الموردين',
      '- "treasury": الخزينة / الصندوق / البنوك',
      '- "reports": التقارير / الأرباح',
      '- "daily_report": التقرير اليومي',
      '- "technicians": الفنيين',
      '- "orders": طلبات المتجر',
      '- "users": المستخدمين والصلاحيات',
      '- "backup": النسخ الاحتياطي',
      '',
      'قواعد تحديد intent:',
      '- إذا طلب فقط فتح/الذهاب لشاشة بدون تفاصيل عملية (مثلاً "افتح الخزينة" أو "ادخل على التقارير") -> intent: "navigate" مع targetTab المناسب.',
      '- إذا طلب تسجيل تذكرة/تيكت صيانة -> intent: "ticket"، targetTab: "tickets"، وعبّئ كائن ticket (customerName, customerPhone, deviceType, deviceBrand بالموديل الدقيق، issueSummary, serviceMode, area, address, quoteAmount, quoteNote, matchedTechId).',
      '- إذا طلب فاتورة مبيعات/بيع -> intent: "sales"، targetTab: "sales"، وعبّئ كائن sales (matchedCustomerId, customerName, customerPhone, paymentChoice, discount, notes, excludeAccessories, items) مع تطبيق قواعد الذكاء والملحقات أدناه!',
      '- إذا طلب عرض سعر -> intent: "quotation"، targetTab: "quotations"، وعبّئ كائن quotation (matchedCustomerId, customerName, customerPhone, customerCompany, discount, validDays, notes, excludeAccessories, items) مع تطبيق قواعد الذكاء والملحقات أدناه!',
      '- إذا طلب تسجيل مصروف / سند صرف -> intent: "expense"، targetTab: "payment_voucher"، وعبّئ كائن expense (title, category من القائمة المعتمدة، amount, paymentAccount, matchedSupplierId, supplierName, notes).',
      '- إذا طلب فاتورة مشتريات / شراء من مورد -> intent: "purchase"، targetTab: "purchases"، وعبّئ كائن purchase (matchedSupplierId, supplierName, supplierPhone, paymentType: "cash"|"credit"|"bank", discount, notes, items: [{ matchedProductId, name, qty, unitCost }]).',
      `- بنود المصروفات المعتمدة لـ expense.category: ${EXPENSE_CATEGORY_LIST.join(' ، ')}.`,
      '- summaryAr: جملة عربية قصيرة وواضحة تصف ما سيتم فعله (مثلاً: "فتح المبيعات وتعبئة فاتورة لابتوب ديل 5420 مع ملحقاته").',
      '',
      smartBundleRules,
      customersHint ? `\nقائمة العملاء (id|الاسم):\n${customersHint}` : '',
      suppliersHint ? `\nقائمة الموردين (id|الاسم):\n${suppliersHint}` : '',
      techHint ? `\nقائمة الفنيين (id|الاسم):\n${techHint}` : '',
      productsHint ? `\nقائمة الأصناف المسجلة بالنظام (id|الاسم [الماركة] {القسم} (المواصفات) =السعر):\n${productsHint}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const bundleItemSchema = {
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
    };

    responseSchema = {
      type: 'OBJECT',
      properties: {
        transcript: { type: 'STRING' },
        intent: { type: 'STRING' },
        targetTab: { type: 'STRING' },
        summaryAr: { type: 'STRING' },
        ticket: {
          type: 'OBJECT',
          properties: {
            customerName: { type: 'STRING' },
            customerPhone: { type: 'STRING' },
            deviceType: { type: 'STRING' },
            deviceBrand: { type: 'STRING' },
            issueSummary: { type: 'STRING' },
            serviceMode: { type: 'STRING' },
            area: { type: 'STRING' },
            address: { type: 'STRING' },
            quoteAmount: { type: 'NUMBER' },
            quoteNote: { type: 'STRING' },
            matchedTechId: { type: 'STRING' },
          },
        },
        sales: {
          type: 'OBJECT',
          properties: {
            matchedCustomerId: { type: 'STRING' },
            customerName: { type: 'STRING' },
            customerPhone: { type: 'STRING' },
            paymentChoice: { type: 'STRING' },
            discount: { type: 'NUMBER' },
            notes: { type: 'STRING' },
            excludeAccessories: { type: 'BOOLEAN' },
            items: { type: 'ARRAY', items: bundleItemSchema },
          },
        },
        quotation: {
          type: 'OBJECT',
          properties: {
            matchedCustomerId: { type: 'STRING' },
            customerName: { type: 'STRING' },
            customerPhone: { type: 'STRING' },
            customerCompany: { type: 'STRING' },
            discount: { type: 'NUMBER' },
            validDays: { type: 'NUMBER' },
            notes: { type: 'STRING' },
            excludeAccessories: { type: 'BOOLEAN' },
            items: { type: 'ARRAY', items: bundleItemSchema },
          },
        },
        expense: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            category: { type: 'STRING' },
            amount: { type: 'NUMBER' },
            paymentAccount: { type: 'STRING' },
            matchedSupplierId: { type: 'STRING' },
            supplierName: { type: 'STRING' },
            notes: { type: 'STRING' },
          },
        },
        purchase: {
          type: 'OBJECT',
          properties: {
            matchedSupplierId: { type: 'STRING' },
            supplierName: { type: 'STRING' },
            supplierPhone: { type: 'STRING' },
            paymentType: { type: 'STRING' },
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
        },
      },
      required: ['transcript', 'intent', 'targetTab', 'summaryAr'],
    };
  } else if (mode === 'ticket') {
    prompt = [
      'أنت مساعد ذكي لمركز صيانة كمبيوتر وطابعات في صلالة بسلطنة عمان (الريال العماني OMR).',
      'استمع للتسجيل الصوتي (بالعربية أو الإنجليزية أو اللهجة العمانية/المصرية/الخليجية) واستخرج بيانات تذكرة الصيانة بدقة وبصيغة JSON فقط:',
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
      .join('\n');

    responseSchema = {
      type: 'OBJECT',
      properties: {
        transcript: { type: 'STRING' },
        customerName: { type: 'STRING' },
        customerPhone: { type: 'STRING' },
        deviceType: { type: 'STRING' },
        deviceBrand: { type: 'STRING' },
        issueSummary: { type: 'STRING' },
        serviceMode: { type: 'STRING' },
        area: { type: 'STRING' },
        address: { type: 'STRING' },
        quoteAmount: { type: 'NUMBER' },
        quoteNote: { type: 'STRING' },
        matchedTechId: { type: 'STRING' },
      },
      required: ['transcript', 'customerName', 'issueSummary'],
    };
  } else if (mode === 'sales') {
    prompt = [
      'أنت كاشير ومساعد مبيعات ذكي خبير في الكمبيوتر واللابتوبات وكاميرات المراقبة لمركز في صلالة (الريال العماني OMR).',
      'استمع للأمر الصوتي واستخرج بيانات فاتورة المبيعات بدقة وبصيغة JSON فقط:',
      '- transcript: النص الكامل لما قاله المتحدث.',
      '- matchedCustomerId: طابق اسم العميل المذكور مع قائمة العملاء المسجلين أدناه وأعد معرّفه (id) إن تطابق، وإلا "".',
      '- customerName: اسم العميل (أو "عميل نقدي" إن لم يذكر اسماً).',
      '- customerPhone: رقم الهاتف بالأرقام الإنجليزية إن ذُكر.',
      '- paymentChoice: "credit" إذا آجل/دين، "bank_muscat" إذا بنك مسقط، "oman_arab_bank" إذا بنك عمان العربي، وإلا "cash".',
      '- discount: قيمة الخصم بالريال إن ذُكر، وإلا 0.',
      '- notes: أي ملاحظة إضافية.',
      '- excludeAccessories: true فقط إذا طلب المتحدث صراحةً "بدون ملحقات" أو "فقط"، وإلا false.',
      '- items: قائمة الأصناف المطلوبة + الملحقات المتوافقة التلقائية. لكل صنف: matchedProductId (من القائمة أدناه بشرط تطابق الموديل بدقة)، modelCode (رقم الموديل المذكور إن وجد مثل 5420 أو ZM-03 أو 4CH)، name، qty (الكمية، افتراضي 1)، unitPrice (السعر إن ذكره المتحدث، وإلا 0 ليأخذ سعر الكتالوج)، isAutoAccessory (true للملحقات المضافة تلقائياً، false للأصناف التي ذكرها المتحدث).',
      smartBundleRules,
      customersHint ? `\nقائمة العملاء (id|الاسم):\n${customersHint}` : '',
      productsHint ? `\nقائمة الأصناف المسجلة بالنظام (id|الاسم [الماركة] {القسم} (المواصفات) =السعر):\n${productsHint}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    responseSchema = {
      type: 'OBJECT',
      properties: {
        transcript: { type: 'STRING' },
        matchedCustomerId: { type: 'STRING' },
        customerName: { type: 'STRING' },
        customerPhone: { type: 'STRING' },
        paymentChoice: { type: 'STRING' },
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
    };
  } else if (mode === 'expense') {
    prompt = [
      'أنت محاسب ذكي لتسجيل سندات الصرف والمصروفات في سلطنة عمان (الريال العماني OMR).',
      'استمع للأمر الصوتي واستخرج بيانات سند الصرف بدقة وبصيغة JSON فقط:',
      '- transcript: النص الكامل لما قاله المتحدث.',
      '- title: بيان المصروف واضحاً بالعربية.',
      `- category: اختر الأنسب من هذه البنود فقط: ${EXPENSE_CATEGORY_LIST.join(' ، ')}.`,
      '- amount: المبلغ بالريال العماني كرقم موجب.',
      '- paymentAccount: "bank_muscat" إذا بنك مسقط، "oman_arab_bank" إذا بنك عمان العربي، وإلا "cash".',
      '- matchedSupplierId: إذا ذكر سداد لمورد موجود بالقائمة أدناه فأعد معرّفه (id)، وإلا "".',
      '- supplierName: اسم المورد إن ذُكر.',
      '- notes: ملاحظات إضافية.',
      suppliersHint ? `\nقائمة الموردين (id|الاسم):\n${suppliersHint}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    responseSchema = {
      type: 'OBJECT',
      properties: {
        transcript: { type: 'STRING' },
        title: { type: 'STRING' },
        category: { type: 'STRING' },
        amount: { type: 'NUMBER' },
        paymentAccount: { type: 'STRING' },
        matchedSupplierId: { type: 'STRING' },
        supplierName: { type: 'STRING' },
        notes: { type: 'STRING' },
      },
      required: ['transcript', 'title', 'category', 'amount'],
    };
  } else {
    // quotation
    prompt = [
      'أنت مهندس ومساعد ذكي خبير لإعداد عروض الأسعار للكمبيوتر واللابتوبات وكاميرات المراقبة في مركز بصلالة (الريال العماني OMR).',
      'استمع للأمر الصوتي واستخرج بيانات عرض السعر بدقة وبصيغة JSON فقط:',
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
      productsHint ? `\nقائمة الأصناف المسجلة بالنظام (id|الاسم [الماركة] {القسم} (المواصفات) =السعر):\n${productsHint}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    responseSchema = {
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
    };
  }

  const parts: Record<string, unknown>[] = [{ text: prompt }];
  if (rawAudio) {
    parts.push({ inlineData: { mimeType, data: rawAudio } });
  }
  if (textCommand) {
    parts.push({ text: `أمر المستخدم:\n${textCommand}` });
  }

  try {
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
      console.error('Gemini voice upstream error:', upstream.status, rawText.slice(0, 400));
      return res.status(502).json({
        ok: false,
        code: 'VOICE_ERROR',
        message: `تعذّر تحليل التسجيل الصوتي (${upstream.status})، حاول التحدث بوضوح وأعد المحاولة.`,
      });
    }

    const apiJson = JSON.parse(rawText) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const modelText = apiJson.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(modelText);

    return res.status(200).json({ ok: true, mode, data: parsed });
  } catch (err) {
    console.error('Voice handler exception:', err);
    return res.status(500).json({
      ok: false,
      code: 'VOICE_ERROR',
      message: 'حدث خطأ أثناء معالجة الصوت، يرجى المحاولة مرة أخرى.',
    });
  }
}
