import {
  BUILT_IN_CATEGORY_KEYS,
  CATEGORY_LABELS,
  type Product,
  type ProductCategory,
  type StoreCategory,
} from '../types';

export const SHOP_INFO = {
  name: 'مركز التقنية الحديثة',
  legalNameAr: 'مركز التقنية الحديثة ش.م.م',
  nameEn: 'Modern Technology Center',
  legalNameEn: 'MODERN TECHNOLOGY CENTER L.L.C',
  crNumber: '1464308',
  crLabelAr: 'سجل تجاري: 1464308',
  crLabelEn: 'CR: 1464308',
  vatNumber: 'OM1100447014',
  poBox: '212/211',
  bankAccountOab: 'OAB: 3109739669500',
  branch: 'صلالة، سلطنة عُمان',
  branchEn: 'Salalah, Sultanate of Oman',
  addressAr: '23 يوليو مقابل المدخل الرئيسي للولو القديم بجوار محل الخطيب — صلالة',
  addressEn: '23 July St., Opposite Old Lulu Main Entrance, Next to Al-Khatib Shop, Salalah',
  fullTitle: 'مركز التقنية الحديثة - صلالة',
  fullTitleEn: 'Modern Technology Center - Salalah',
  email: 'Ghadmush@gmail.com',
  phones: ['99500475', '91716612', '98804507'],
  phonesLine: '99500475 - 91716612 - 98804507',
  phoneDisplay: '99500475',
  phoneFormatted: '+968 9950 0475',
  phoneHref: 'tel:+96899500475',
  whatsappBase: 'https://wa.me/96899500475',
  facebookUrl: 'https://www.facebook.com/search/top?q=%D9%85%D8%B1%D9%83%D8%B2%20%D8%A7%D9%84%D8%AA%D9%82%D9%86%D9%8A%D8%A9%20%D8%A7%D9%84%D8%AD%D8%AF%D9%8A%D8%AB%D8%A9%20%D8%B5%D9%84%D8%A7%D9%84%D8%A9',
  instagramUrl: 'https://www.instagram.com/explore/tags/%D9%85%D8%B1%D9%83%D8%B2_%D8%A7%D9%84%D8%AA%D9%82%D9%86%D9%8A%D8%A9_%D8%A7%D9%84%D8%AD%D8%AF%D9%8A%D8%AB%D8%A9/',
  hours: 'السبت - الخميس · 9:00 صباحاً - 10:00 مساءً',
  hoursEn: 'Sat - Thu · 9:00 AM - 10:00 PM',
  fridayHours: 'الجمعة · 4:30 عصراً - 10:00 مساءً',
  fridayHoursEn: 'Friday · 4:30 PM - 10:00 PM',
};

export const IMAGES = {
  heroStudio: '/src/assets/images/hero_tech_studio_1798409584660.jpg',
  laptopPro: '/src/assets/images/product_laptop_pro_1798409583567.jpg',
  gamingLaptop: '/src/assets/images/product_gaming_laptop_1798424707644.jpg',
  gamingPc: '/src/assets/images/product_gaming_pc_1798409584494.jpg',
  monitor4k: '/src/assets/images/product_monitor_4k_1798409585044.jpg',
  partsNvme: '/src/assets/images/product_parts_nvme_1798409585452.jpg',
  printerPro: '/src/assets/images/product_business_printer_1798424707202.jpg',
  inkToner: '/src/assets/images/product_ink_toner_1798456237808.jpg',
  wifiRouter: '/src/assets/images/product_wifi_router_1798424708056.jpg',
  cctvCamera: '/src/assets/images/product_cctv_camera_1798456239726.jpg',
  accessoriesKit: '/src/assets/images/product_accessories_kit_1798456239260.jpg',
  repairLab: '/src/assets/images/service_repair_lab_1798409587529.jpg',
};

export const MODEL_IMAGE_OPTIONS = [
  { labelAr: 'لابتوب أعمال احترافي', labelEn: 'Business Laptop', value: IMAGES.laptopPro },
  { labelAr: 'لابتوب ألعاب وتصميم', labelEn: 'Gaming & Pro Laptop', value: IMAGES.gamingLaptop },
  { labelAr: 'تجميعة مكتبية بيضاء', labelEn: 'White Desktop PC', value: IMAGES.gamingPc },
  { labelAr: 'طابعة مكتبية ليزر', labelEn: 'Office Laser Printer', value: IMAGES.printerPro },
  { labelAr: 'أحبار وتونر ومستهلكات', labelEn: 'Ink & Toner Cartridges', value: IMAGES.inkToner },
  { labelAr: 'شاشة 4K احترافية', labelEn: '4K Pro Monitor', value: IMAGES.monitor4k },
  { labelAr: 'راوتر Wi-Fi 6E شبكات', labelEn: 'Wi-Fi 6E Mesh Router', value: IMAGES.wifiRouter },
  { labelAr: 'قطع وتخزين NVMe / RAM', labelEn: 'NVMe & RAM Components', value: IMAGES.partsNvme },
  { labelAr: 'كاميرات مراقبة وأنظمة أمنية', labelEn: 'CCTV & Security', value: IMAGES.cctvCamera },
  { labelAr: 'إكسسوارات (كيبورد / ماوس / سماعة)', labelEn: 'Computer Accessories', value: IMAGES.accessoriesKit },
  { labelAr: 'معمل صيانة وقطع غيار', labelEn: 'Repair & Spare Parts', value: IMAGES.repairLab },
];

const BUILT_IN_IMAGES = new Set(Object.values(IMAGES));

function normalizeArabicText(raw: string): string {
  return raw
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase();
}

function matchesAny(text: string, keywords: string[]): boolean {
  return keywords.some((kw) => text.includes(kw));
}

/**
 * Classifies a product into its natural tech-store category based on name, specs, brand, and optional explicit category text.
 */
export function classifyProductNature(
  name: string,
  specs = '',
  brand = '',
  explicitCategory = '',
): ProductCategory {
  const exp = normalizeArabicText(explicitCategory);
  if (exp) {
    if (matchesAny(exp, ['ink', 'toner', 'حبر', 'احبار', 'تونر', 'مستهلك'])) return 'inks';
    if (matchesAny(exp, ['print', 'scan', 'طابع', 'برنتر', 'سكانر', 'ناسخ'])) return 'printers';
    if (matchesAny(exp, ['net', 'wifi', 'rout', 'شبك', 'راوتر', 'مودم'])) return 'networking';
    if (matchesAny(exp, ['sec', 'cctv', 'cam', 'كاميرا', 'مراقب', 'امن'])) return 'security';
    if (matchesAny(exp, ['monit', 'screen', 'شاش', 'بروجكت'])) return 'monitors';
    if (matchesAny(exp, ['desk', 'pc', 'مكتب', 'تجميع', 'سيرفر'])) return 'desktops';
    if (matchesAny(exp, ['comp', 'part', 'قطع', 'تخزين', 'هارد', 'رام', 'ssd', 'ram'])) return 'components';
    if (matchesAny(exp, ['acc', 'اكسس', 'ملحق'])) return 'accessories';
    if (matchesAny(exp, ['laptop', 'لابتوب', 'لاب توب', 'محمول'])) return 'laptops';
  }

  const hay = normalizeArabicText(`${name} ${brand} ${specs}`);

  // 1. Inks & Toners first (so "حبر طابعة HP 85A" goes to inks, not printers)
  if (
    matchesAny(hay, [
      'حبر',
      'احبار',
      'تونر',
      'بودره',
      'خرطوش',
      'خراطيش',
      'كارتريدج',
      'ورق تصوير',
      'ورق طباع',
      'رول حراري',
      'ink',
      'toner',
      'cartridge',
      'drum unit',
      'ribbon',
      'cf2',
      'ce2',
      'ce3',
      'ce4',
      'w110',
      'w136',
      'w142',
      'w150',
      'tn-',
      'tk-',
      'pgi-',
      'cli-',
      'gt52',
      'gt53',
      't664',
      '664',
      '652',
      '650',
      '123',
      '17a',
      '19a',
      '26a',
      '30a',
      '44a',
      '59a',
      '79a',
      '80a',
      '83a',
      '85a',
      '05a',
      '106a',
      '150a',
      '057',
      '051',
      '045',
      '054',
    ])
  ) {
    return 'inks';
  }

  // 2. Printers, Scanners & Copiers
  if (
    matchesAny(hay, [
      'طابع',
      'برنتر',
      'سكانر',
      'ماسح ضو',
      'ناسخ',
      'ماكينه تصوير',
      'باركود',
      'printer',
      'laserjet',
      'deskjet',
      'officejet',
      'smart tank',
      'ecotank',
      'pixma',
      'imageclass',
      'scanner',
      'mfp',
      'copier',
      'plotter',
      'thermal',
      'barcode',
      'epson l',
      'epson m',
      'brother hl',
      'brother dcp',
      'brother mfc',
      'canon lbp',
      'canon mf',
      'canon g',
      'kyocera',
      'ricoh',
      'xerox',
      'zebra',
      'pos printer',
    ])
  ) {
    return 'printers';
  }

  // 3. Networking & Routers
  if (
    matchesAny(hay, [
      'راوتر',
      'مودم',
      'سويتش',
      'سوتش',
      'اكسس بوينت',
      'واي فاي',
      'شبك',
      'مقوي',
      'هوائي',
      'كيبل نت',
      'كابل نت',
      'router',
      'modem',
      'switch',
      'access point',
      'repeater',
      'extender',
      'mesh',
      'deco',
      'archer',
      'tp-link',
      'tplink',
      'mikrotik',
      'ubiquiti',
      'unifi',
      'd-link',
      'linksys',
      'netgear',
      'cisco',
      'ruijie',
      'tenda',
      'mercusys',
      'wifi',
      'wi-fi',
      'cpe',
      'rj45',
      'cat6',
      'cat5',
      'patch cord',
      'patch panel',
    ])
  ) {
    return 'networking';
  }

  // 4. Security & CCTV Cameras
  if (
    matchesAny(hay, [
      'كاميرا',
      'كاميرات',
      'مراقب',
      'امني',
      'انتركم',
      'بصمه',
      'حضور وانصراف',
      'cctv',
      'hikvision',
      'dahua',
      'ezviz',
      'imou',
      'reolink',
      'dvr',
      'nvr',
      'xvr',
      'ip cam',
      'dome',
      'bullet',
      'ptz',
      'biometric',
      'zkteco',
      'access control',
    ])
  ) {
    return 'security';
  }

  // 5. Laptops (check before monitors/components because laptops mention "شاشة 14 بوصة" & "SSD" in specs)
  if (
    matchesAny(hay, [
      'لابتوب',
      'لاب توب',
      'حاسب محمول',
      'كمبيوتر محمول',
      'ماك بوك',
      'نوت بوك',
      'laptop',
      'notebook',
      'macbook',
      'latitude',
      'inspiron',
      'vostro',
      'xps',
      'precision',
      'elitebook',
      'probook',
      'pavilion',
      'envy',
      'spectre',
      'victus',
      'omen',
      'thinkpad',
      'ideapad',
      'thinkbook',
      'legion',
      'yoga',
      'zenbook',
      'vivobook',
      'rog ',
      'zephyrus',
      'tuf gaming',
      'aspire',
      'predator',
      'nitro',
      'swift',
      'surface',
      'matebook',
      'chromebook',
      'katana',
      'cyborg',
    ])
  ) {
    return 'laptops';
  }

  // 6. Desktops, All-in-One & Servers
  if (
    matchesAny(hay, [
      'مكتبي',
      'تجميع',
      'كمبيوتر كامل',
      'اول ان ون',
      'الكل في واحد',
      'سيرفر',
      'خادم',
      'كيسه',
      'desktop',
      'all-in-one',
      'all in one',
      'aio',
      'optiplex',
      'prodesk',
      'elitedesk',
      'thinkcentre',
      'workstation',
      'tower pc',
      'mini pc',
      'nuc',
      'server',
      'proliant',
      'poweredge',
      'imac',
      'mac mini',
    ])
  ) {
    return 'desktops';
  }

  // 7. Monitors & Projectors
  if (
    matchesAny(hay, [
      'شاشه',
      'بروجكت',
      'عارض ضو',
      'monitor',
      'ultrafine',
      'ultragear',
      'projector',
      'display',
      'curved',
      '22 بوص',
      '24 بوص',
      '27 بوص',
      '32 بوص',
      '24"',
      '27"',
      '32"',
    ])
  ) {
    return 'monitors';
  }

  // 8. Components, Storage, Power & Spare Parts
  if (
    matchesAny(hay, [
      'هارد',
      'قرص',
      'تخزين',
      'رام',
      'ذاكره',
      'معالج',
      'كرت شاش',
      'لوحه ام',
      'مذربورد',
      'باور',
      'بطاري',
      'شاحن لابتوب',
      'شاحن ',
      'مروح',
      'تبريد',
      'فلاش',
      'ميموري',
      'يو بي اس',
      'بطاريه',
      'ssd',
      'nvme',
      'hdd',
      'm.2',
      'ram',
      'ddr4',
      'ddr5',
      'ddr3',
      'cpu',
      'gpu',
      'rtx',
      'gtx',
      'motherboard',
      'psu',
      'power supply',
      'ups',
      'battery',
      'adapter',
      'charger',
      'cooler',
      'fan',
      'flash',
      'pendrive',
      'sd card',
      'microsd',
      'sandisk',
      'kingston',
      'crucial',
      'seagate',
      'western digital',
      'wd ',
      'lexar',
      'corsair',
      'thermal paste',
    ])
  ) {
    return 'components';
  }

  // 9. Accessories & Peripherals
  if (
    matchesAny(hay, [
      'ماوس',
      'فاره',
      'كيبورد',
      'لوحه مفاتيح',
      'سماع',
      'شنط',
      'حقيب',
      'كابل',
      'كيبل',
      'وصل',
      'محول',
      'مايك',
      'حامل',
      'قاعده',
      'توصيل',
      'مشترك',
      'اكسسوار',
      'ملحق',
      'مكبر صوت',
      'سبيكر',
      'mouse',
      'keyboard',
      'combo',
      'headset',
      'headphone',
      'earphone',
      'airpod',
      'speaker',
      'bag',
      'backpack',
      'sleeve',
      'case',
      'cable',
      'hdmi',
      'vga',
      'displayport',
      'usb',
      'type-c',
      'hub',
      'dock',
      'webcam',
      'mic',
      'mousepad',
      'stand',
      'cooling pad',
      'logitech',
      'ugreen',
      'anker',
      'baseus',
      'havit',
      'redragon',
      'razer',
      'hyperx',
    ])
  ) {
    return 'accessories';
  }

  return 'accessories';
}

/**
 * Returns the Arabic display label for any built-in or user-created custom store category.
 */
export function getCategoryLabel(
  category: ProductCategory | 'all',
  customCategories: StoreCategory[] = [],
): string {
  if (category in CATEGORY_LABELS) {
    return CATEGORY_LABELS[category];
  }
  const found = customCategories.find((c) => c.slug === category);
  if (found) return found.label;
  return category;
}

/**
 * Returns the best studio product photo for a given category and product name/specs.
 */
export function getCategoryDefaultImage(
  category: ProductCategory,
  name = '',
  specs = '',
  customCategories: StoreCategory[] = [],
): string {
  const customCat = customCategories.find((c) => c.slug === category);
  if (customCat?.imageUrl) {
    return customCat.imageUrl;
  }
  const hay = normalizeArabicText(`${name} ${specs}`);
  switch (category) {
    case 'laptops':
      if (matchesAny(hay, ['rog', 'tuf', 'legion', 'omen', 'victus', 'predator', 'nitro', 'rtx', 'gaming', 'العاب', 'مونتاج'])) {
        return IMAGES.gamingLaptop;
      }
      return IMAGES.laptopPro;
    case 'desktops':
      return IMAGES.gamingPc;
    case 'printers':
      return IMAGES.printerPro;
    case 'inks':
      return IMAGES.inkToner;
    case 'monitors':
      return IMAGES.monitor4k;
    case 'networking':
      return IMAGES.wifiRouter;
    case 'components':
      return IMAGES.partsNvme;
    case 'security':
      return IMAGES.cctvCamera;
    case 'accessories':
      return IMAGES.accessoriesKit;
    default:
      return IMAGES.accessoriesKit;
  }
}

/**
 * Resolves the effective category of a product so legacy items imported before the expanded categories
 * automatically appear under their true section, while always preserving custom user-created categories.
 */
export function resolveProductCategory(
  product: Pick<Product, 'name' | 'specs' | 'brand' | 'category'>,
  customCategories: StoreCategory[] = [],
): ProductCategory {
  const isCustomSlug =
    Boolean(product.category) &&
    (customCategories.some((c) => c.slug === product.category) ||
      product.category.startsWith('cat_'));
  if (isCustomSlug) {
    return product.category;
  }

  const validBuiltIn: string[] = BUILT_IN_CATEGORY_KEYS;
  const detected = classifyProductNature(product.name, product.specs, product.brand);

  // If the stored category isn't valid, use detected
  if (!validBuiltIn.includes(product.category)) {
    return detected;
  }
  // If an item was previously forced into default 'laptops' or 'accessories' on import,
  // auto-upgrade its display category when keywords clearly identify a specific nature
  if (
    (product.category === 'laptops' || product.category === 'accessories') &&
    detected !== product.category &&
    detected !== 'accessories'
  ) {
    return detected;
  }
  return product.category;
}

/**
 * Resolves the most appropriate display photo for a product.
 * Preserves custom user-uploaded/custom URLs, while replacing mismatched default placeholder photos
 * (such as IMAGES.laptopPro stamped on a printer or ink during Excel import) with the matching studio photo.
 */
export function resolveProductImage(
  product: Pick<Product, 'name' | 'specs' | 'brand' | 'category' | 'imageUrl'>,
  customCategories: StoreCategory[] = [],
): string {
  const effectiveCategory = resolveProductCategory(product, customCategories);
  const url = (product.imageUrl || '').trim();
  if (!url) {
    return getCategoryDefaultImage(effectiveCategory, product.name, product.specs, customCategories);
  }
  // If the user provided a custom external/uploaded image not in our generic defaults, keep it!
  if (!BUILT_IN_IMAGES.has(url)) {
    return url;
  }
  // If a built-in default (especially IMAGES.laptopPro) was applied to a non-laptop item, swap to the right category photo
  if (url === IMAGES.laptopPro && effectiveCategory !== 'laptops') {
    return getCategoryDefaultImage(effectiveCategory, product.name, product.specs, customCategories);
  }
  if (url === IMAGES.accessoriesKit && effectiveCategory !== 'accessories') {
    return getCategoryDefaultImage(effectiveCategory, product.name, product.specs, customCategories);
  }
  return url;
}

export const SALALAH_AREAS = [
  'السعادة',
  'صلالة الجديدة',
  'صلالة الوسطى',
  'عوقد الشمالية',
  'عوقد الجنوبية',
  'الدهاريز',
  'الحصيلة',
  'الوادي',
  'الحافة',
  'ريسوت',
  'صحنوت',
  'طاقة / مرباط (بتنسيق مسبق)',
];

export const DEVICE_TYPES = [
  'لابتوب',
  'كمبيوتر مكتبي',
  'جهاز All-in-One',
  'طابعة / سكانر',
  'شبكة وراوتر',
  'شاشة عرض',
];

export const STARTER_PRODUCTS: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[] = [
  {
    name: 'Dell Latitude 5440 — للأعمال والدراسة',
    category: 'laptops',
    brand: 'Dell',
    price: 345,
    costPrice: 285,
    stockQty: 6,
    status: 'in_stock',
    warranty: 'ضمان سنة كاملة',
    specs: 'Core i7 الجيل 13 · رام 16GB · تخزين 512GB NVMe · شاشة 14 بوصة FHD',
    imageUrl: IMAGES.laptopPro,
    featured: true,
  },
  {
    name: 'ASUS ROG Zephyrus G16 — للألعاب والمونتاج',
    category: 'laptops',
    brand: 'ASUS',
    price: 590,
    costPrice: 495,
    stockQty: 3,
    status: 'low_stock',
    warranty: 'ضمان سنة كاملة',
    specs: 'Core Ultra 7 · كرت RTX 4060 · رام 16GB · تخزين 1TB SSD · شاشة 165Hz',
    imageUrl: IMAGES.gamingLaptop,
    featured: true,
  },
  {
    name: 'تجميعة احترافية White Studio RTX 4060',
    category: 'desktops',
    brand: 'تجميع المركز',
    price: 540,
    costPrice: 445,
    stockQty: 2,
    status: 'low_stock',
    warranty: 'ضمان سنتين على القطع والتركيب',
    specs: 'Core i5-14400F · كرت RTX 4060 8GB · رام 32GB DDR5 · تبريد سائل أبيض',
    imageUrl: IMAGES.gamingPc,
    featured: true,
  },
  {
    name: 'طابعة HP LaserJet Pro MFP — طباعة ومسح ضوئي',
    category: 'printers',
    brand: 'HP',
    price: 112,
    costPrice: 88,
    stockQty: 4,
    status: 'in_stock',
    warranty: 'ضمان سنة',
    specs: 'ليزر سريعة 30 صفحة/دقيقة · واي فاي · طباعة من الجوال والكمبيوتر',
    imageUrl: IMAGES.printerPro,
    featured: true,
  },
  {
    name: 'طقم أحبار ليزر وتعبئة أصلية HP / Epson',
    category: 'inks',
    brand: 'HP / Epson',
    price: 18,
    costPrice: 11,
    stockQty: 18,
    status: 'in_stock',
    warranty: 'ضمان الجودة',
    specs: 'أحبار أصلية ومتوافقة عالية النقاء لطابعات الليزر وEcoTank',
    imageUrl: IMAGES.inkToner,
    featured: false,
  },
  {
    name: 'شاشة LG UltraFine 27" بدقة 4K IPS',
    category: 'monitors',
    brand: 'LG',
    price: 158,
    costPrice: 125,
    stockQty: 5,
    status: 'in_stock',
    warranty: 'ضمان سنة',
    specs: '27 بوصة · 3840x2160 · ألوان sRGB 99% · منفذ USB-C للشحن والعرض',
    imageUrl: IMAGES.monitor4k,
    featured: true,
  },
  {
    name: 'راوتر TP-Link Deco Wi-Fi 6E Mesh للمنازل والمكاتب',
    category: 'networking',
    brand: 'TP-Link',
    price: 54,
    costPrice: 39,
    stockQty: 7,
    status: 'in_stock',
    warranty: 'ضمان سنة',
    specs: 'تغطية عالية السرعة حتى 5400Mbps · دعم حتى 150 جهاز · إعداد مجاني',
    imageUrl: IMAGES.wifiRouter,
    featured: true,
  },
  {
    name: 'Samsung 990 Pro 1TB NVMe مع التركيب',
    category: 'components',
    brand: 'Samsung',
    price: 49,
    costPrice: 36,
    stockQty: 14,
    status: 'in_stock',
    warranty: 'ضمان 3 سنوات',
    specs: 'سرعة قراءة حتى 7450 MB/s · مثالي لتسريع اللابتوب والأجهزة المكتبية',
    imageUrl: IMAGES.partsNvme,
    featured: false,
  },
];
