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

export const PRODUCT_PHOTOS = {
  laptopBusiness: '/products/laptop_business.webp',
  laptopGaming: '/products/laptop_gaming.webp',
  laptopThinkpad: '/products/laptop_thinkpad.webp',
  laptopMacbook: '/products/laptop_macbook.webp',
  desktopPc: '/products/desktop_pc.webp',
  monitor4k: '/products/monitor_4k.webp',
  printerLaser: '/products/printer_laser.webp',
  printerInkjet: '/products/printer_inkjet.webp',
  printerThermal: '/products/printer_thermal.webp',
  inkToner: '/products/ink_toner.webp',
  routerMesh: '/products/router_mesh.webp',
  routerWifi: '/products/router_wifi.webp',
  networkSwitch: '/products/network_switch.webp',
  cctvCamera: '/products/cctv_camera.webp',
  ssdNvme: '/products/ssd_nvme.webp',
  ramMemory: '/products/ram_memory.webp',
  externalSsd: '/products/external_ssd.webp',
  usbFlash: '/products/usb_flash.webp',
  mouseWireless: '/products/mouse_wireless.webp',
  keyboardMech: '/products/keyboard_mech.webp',
  headsetAudio: '/products/headset_audio.webp',
  chargerAdapter: '/products/charger_adapter.webp',
  upsBattery: '/products/ups_battery.webp',
  cableHub: '/products/cable_hub.webp',
  projector: '/products/projector.webp',
  laptopBag: '/products/laptop_bag.webp',
};

export const IMAGES = {
  heroStudio: '/src/assets/images/hero_tech_studio_1798409584660.jpg',
  laptopPro: PRODUCT_PHOTOS.laptopBusiness,
  gamingLaptop: PRODUCT_PHOTOS.laptopGaming,
  gamingPc: PRODUCT_PHOTOS.desktopPc,
  monitor4k: PRODUCT_PHOTOS.monitor4k,
  partsNvme: PRODUCT_PHOTOS.ssdNvme,
  printerPro: PRODUCT_PHOTOS.printerLaser,
  inkToner: PRODUCT_PHOTOS.inkToner,
  wifiRouter: PRODUCT_PHOTOS.routerMesh,
  cctvCamera: PRODUCT_PHOTOS.cctvCamera,
  accessoriesKit: PRODUCT_PHOTOS.mouseWireless,
  repairLab: '/src/assets/images/service_repair_lab_1798409587529.jpg',
};

export const MODEL_IMAGE_OPTIONS = [
  { labelAr: 'لابتوب أعمال (Dell Latitude)', labelEn: 'Dell Latitude Laptop', value: PRODUCT_PHOTOS.laptopBusiness },
  { labelAr: 'لابتوب ألعاب (ASUS ROG)', labelEn: 'ASUS ROG Gaming Laptop', value: PRODUCT_PHOTOS.laptopGaming },
  { labelAr: 'لابتوب (Lenovo ThinkPad)', labelEn: 'Lenovo ThinkPad', value: PRODUCT_PHOTOS.laptopThinkpad },
  { labelAr: 'لابتوب (MacBook Pro)', labelEn: 'Apple MacBook Pro', value: PRODUCT_PHOTOS.laptopMacbook },
  { labelAr: 'كمبيوتر مكتبي / تجميعة', labelEn: 'Desktop Gaming PC', value: PRODUCT_PHOTOS.desktopPc },
  { labelAr: 'شاشة عرض 4K IPS', labelEn: '4K ProArt Monitor', value: PRODUCT_PHOTOS.monitor4k },
  { labelAr: 'طابعة ليزر (HP LaserJet)', labelEn: 'HP LaserJet Printer', value: PRODUCT_PHOTOS.printerLaser },
  { labelAr: 'طابعة خزان حبر (Epson EcoTank)', labelEn: 'Epson EcoTank Printer', value: PRODUCT_PHOTOS.printerInkjet },
  { labelAr: 'طابعة فواتير / باركود حرارية', labelEn: 'Thermal POS Printer', value: PRODUCT_PHOTOS.printerThermal },
  { labelAr: 'أحبار وتونر أصلية', labelEn: 'HP Toner Cartridges', value: PRODUCT_PHOTOS.inkToner },
  { labelAr: 'راوتر واي فاي Mesh (TP-Link Deco)', labelEn: 'TP-Link Deco Mesh', value: PRODUCT_PHOTOS.routerMesh },
  { labelAr: 'راوتر واي فاي 6 (TP-Link Archer)', labelEn: 'TP-Link Archer Router', value: PRODUCT_PHOTOS.routerWifi },
  { labelAr: 'سويتش شبكات جيجابت', labelEn: 'Gigabit Network Switch', value: PRODUCT_PHOTOS.networkSwitch },
  { labelAr: 'كاميرا مراقبة Hikvision', labelEn: 'Hikvision CCTV Dome', value: PRODUCT_PHOTOS.cctvCamera },
  { labelAr: 'قرص NVMe SSD (Samsung 990 Pro)', labelEn: 'Samsung NVMe SSD', value: PRODUCT_PHOTOS.ssdNvme },
  { labelAr: 'ذاكرة رام DDR5 / DDR4', labelEn: 'Kingston DDR5 RAM', value: PRODUCT_PHOTOS.ramMemory },
  { labelAr: 'هارد خارجي محمول SSD', labelEn: 'SanDisk Portable SSD', value: PRODUCT_PHOTOS.externalSsd },
  { labelAr: 'فلاش ميموري USB', labelEn: 'USB Flash Drive', value: PRODUCT_PHOTOS.usbFlash },
  { labelAr: 'ماوس لاسلكي احترافي', labelEn: 'Logitech Wireless Mouse', value: PRODUCT_PHOTOS.mouseWireless },
  { labelAr: 'كيبورد ميكانيكي احترافي', labelEn: 'Mechanical Keyboard', value: PRODUCT_PHOTOS.keyboardMech },
  { labelAr: 'سماعة رأس احترافية', labelEn: 'Pro Headset', value: PRODUCT_PHOTOS.headsetAudio },
  { labelAr: 'شاحن ومحول لابتوب', labelEn: 'Laptop Power Adapter', value: PRODUCT_PHOTOS.chargerAdapter },
  { labelAr: 'جهاز UPS مانع انقطاع الكهرباء', labelEn: 'APC UPS Backup', value: PRODUCT_PHOTOS.upsBattery },
  { labelAr: 'موزع USB-C / كابل HDMI', labelEn: 'USB-C Hub & Cable', value: PRODUCT_PHOTOS.cableHub },
  { labelAr: 'بروجكتور عرض ضوئي', labelEn: 'Epson Projector', value: PRODUCT_PHOTOS.projector },
  { labelAr: 'حقيبة ظهر لابتوب', labelEn: 'Dell Pro Backpack', value: PRODUCT_PHOTOS.laptopBag },
];

const BUILT_IN_IMAGES = new Set<string>([
  ...Object.values(IMAGES),
  ...Object.values(PRODUCT_PHOTOS),
]);

export function isLegacyProductImageUrl(url?: string | null): boolean {
  const clean = (url || '').trim();
  if (!clean) return true;
  if (
    clean.includes('/assets/images/product_') ||
    clean.includes('/assets/images/store_') ||
    clean.includes('/assets/images/service_repair_lab') ||
    clean.includes('/assets/images/hero_tech_studio') ||
    /unsplash\.com|picsum\.photos|placeholder\.com|via\.placeholder/i.test(clean)
  ) {
    return true;
  }
  return false;
}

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
 * Bilingual Arabic <-> English tech concept dictionary used to intelligently match
 * products (in Arabic or English) to any user-created Custom Categories FIRST
 * (e.g. "Battery HP HT03XL" -> custom category "بطاريات", "Charger Dell 65W" -> "شواحن").
 */
const BILINGUAL_CONCEPT_GROUPS: readonly string[][] = [
  ['بطاري', 'بطاريه', 'بطاريات', 'battery', 'batteries', 'batt', 'cmos', 'li-ion', 'lithium', 'ups battery'],
  ['شاحن', 'شواحن', 'محول طاقه', 'ادابتر', 'charger', 'chargers', 'adapter', 'adaptor', 'ac adapter', 'power adapter'],
  ['كابل', 'كابلات', 'كيبل', 'كيبلات', 'سلك', 'اسلاك', 'وصله', 'وصلات', 'cable', 'cables', 'cord', 'wire', 'hdmi', 'vga', 'displayport', 'patch cord', 'power cable', 'usb cable', 'coaxial', 'utp', 'cat6', 'cat5'],
  ['ماوس', 'ماوسات', 'فاره', 'mouse', 'mice', 'wireless mouse', 'gaming mouse'],
  ['كيبورد', 'كيبوردات', 'لوحه مفاتيح', 'keyboard', 'keyboards', 'keypad'],
  ['سماعه', 'سماعات', 'مكبر صوت', 'صوتيات', 'مايك', 'headset', 'headphone', 'headphones', 'earphone', 'earbuds', 'speaker', 'speakers', 'microphone', 'mic', 'audio'],
  ['هارد', 'هاردات', 'قرص صلب', 'اقراص', 'تخزين', 'ssd', 'nvme', 'hdd', 'hard disk', 'hard drive', 'm.2', 'external ssd', 'external hdd'],
  ['فلاش', 'فلاشات', 'فلاشه', 'ميموري', 'كارت ميموري', 'flash', 'flash drive', 'pendrive', 'usb drive', 'sd card', 'microsd', 'memory card'],
  ['رام', 'رامات', 'ذاكره عشوائيه', 'ram', 'ddr3', 'ddr4', 'ddr5', 'sodimm', 'dimm'],
  ['حبر', 'احبار', 'تونر', 'خرطوشه', 'خراطيش', 'كارتريدج', 'ink', 'toner', 'cartridge', 'drum unit', 'ribbon'],
  ['طابعه', 'طابعات', 'برنتر', 'سكانر', 'ماسح ضوئي', 'باركود', 'printer', 'printers', 'laserjet', 'ecotank', 'pixma', 'scanner', 'thermal', 'barcode'],
  ['كاميرا', 'كاميرات', 'مراقبه', 'امني', 'بصمه', 'انتركم', 'camera', 'cameras', 'cctv', 'dvr', 'nvr', 'xvr', 'hikvision', 'dahua', 'ezviz', 'imou', 'webcam', 'biometric', 'zkteco'],
  ['راوتر', 'راوترات', 'مودم', 'شبكات', 'شبكه', 'سويتش', 'واي فاي', 'مقوي', 'router', 'modem', 'switch', 'access point', 'wifi', 'wi-fi', 'mesh', 'repeater', 'extender', 'tp-link', 'mikrotik', 'unifi'],
  ['شاشه', 'شاشات', 'monitor', 'monitors', 'screen', 'lcd', 'led panel', 'display'],
  ['بروجكتور', 'بروجكتر', 'عارض ضوئي', 'projector', 'projectors'],
  ['حقيبه', 'حقائب', 'شنطه', 'شنط', 'bag', 'bags', 'backpack', 'sleeve'],
  ['يو بي اس', 'باور سبلاي', 'مانع انقطاع', 'طاقه', 'ups', 'psu', 'power supply', 'inverter', 'surge'],
  ['مروحه', 'مراوح', 'تبريد', 'معجون حراري', 'fan', 'fans', 'cooler', 'cooling pad', 'heatsink', 'thermal paste'],
  ['موزع', 'هاب', 'تحويله', 'hub', 'dock', 'dongle', 'converter', 'splitter', 'otg'],
  ['ورق', 'رول', 'رولات', 'ملصقات', 'استيكر', 'paper', 'roll', 'label', 'sticker'],
  ['مذربورد', 'لوحه ام', 'معالج', 'كرت شاشه', 'motherboard', 'cpu', 'processor', 'gpu', 'graphics card', 'rtx', 'gtx'],
  ['صيانه', 'خدمات', 'خدمه', 'فورمات', 'تركيب', 'برمجه', 'maintenance', 'repair', 'service', 'format', 'install'],
  ['لابتوب', 'لابتوبات', 'لاب توب', 'لابات', 'محمول', 'laptop', 'laptops', 'notebook', 'macbook'],
  ['ديسك توب', 'ديسكتوب', 'دسك توب', 'دسكتوب', 'مكتبي', 'كمبيوتر', 'تجميعه', 'سيرفر', 'desktop', 'desktops', 'workstation', 'server', 'all-in-one', 'mini pc'],
];

function startsWithToken(text: string, token: string): boolean {
  if (!token || token.length < 2) return false;
  const trimmed = text.trim();
  if (/^[a-z0-9.\-+]+$/i.test(token)) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${escaped}(?:$|[^a-z0-9]|s|es|ies)`, 'i').test(trimmed);
  }
  return trimmed.startsWith(token) || trimmed.startsWith(`ال${token}`);
}

function stripArabicAffixes(word: string): string {
  let w = word.trim();
  if (w.startsWith('ال') && w.length >= 4) w = w.slice(2);
  if (w.endsWith('ات') && w.length >= 5) w = w.slice(0, -2);
  else if (w.endsWith('ه') && w.length >= 4) w = w.slice(0, -1);
  return w;
}

function tokenMatchesText(text: string, token: string): boolean {
  if (!token || token.length < 2) return false;
  if (/^[a-z0-9.\-+]+$/i.test(token)) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Match whole word or plural/prefix nicely (e.g. "battery" matches "battery"/"batteries")
    if (token.length <= 3) {
      return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(text);
    }
    return new RegExp(`(?:^|[^a-z0-9])${escaped}`, 'i').test(text);
  }
  return text.includes(token);
}

/**
 * Matches a product against user-created custom categories using BOTH:
 * 1) Bilingual Arabic/English tech concept groups (e.g. "بطاريات" <-> "battery")
 * 2) Direct normalized tokens from the custom category label itself
 * Prioritizes product NAME matches strongly over specs so a laptop mentioning "battery"
 * in its specs won't be stolen into "بطاريات", while "Battery HP ..." scores immediately!
 */
export function matchCustomCategory(
  name: string,
  specs = '',
  brand = '',
  customCategories: StoreCategory[] = [],
  explicitCategory = '',
): ProductCategory | null {
  if (!customCategories || customCategories.length === 0) return null;

  const normName = normalizeArabicText(name);
  const normBrand = normalizeArabicText(brand);
  const normSpecs = normalizeArabicText(specs);
  const normExp = normalizeArabicText(explicitCategory);

  let bestSlug: string | null = null;
  let bestScore = 0;

  for (const cat of customCategories) {
    const normLabel = normalizeArabicText(cat.label);
    if (!normLabel) continue;

    // 1. Direct match on explicitCategory text
    if (normExp && (normExp === normLabel || normExp.includes(normLabel) || normLabel.includes(normExp))) {
      return cat.slug;
    }

    let score = 0;

    // 2. Direct tokens from the custom category label (Arabic + English)
    const labelTokens = normLabel
      .split(/[\s/\-_،,&+()]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2 && !['و', 'من', 'في', 'مع', 'قسم', 'فئه', 'تصنيف'].includes(t));

    for (const rawTok of labelTokens) {
      const rootTok = stripArabicAffixes(rawTok);
      const variants = Array.from(new Set([rawTok, rootTok].filter((v) => v.length >= 2)));
      for (const v of variants) {
        if (startsWithToken(normName, v)) {
          score += 32;
          break;
        }
        if (tokenMatchesText(normName, v)) {
          score += 14;
          break;
        }
        if (tokenMatchesText(normBrand, v)) {
          score += 5;
          break;
        }
        if (tokenMatchesText(normSpecs, v)) {
          score += 2;
          break;
        }
      }
    }

    // 3. Bilingual concept group matching (e.g. category label "بطاريات" -> matches "battery" in product name!)
    for (const group of BILINGUAL_CONCEPT_GROUPS) {
      const labelInGroup = group.some((kw) => {
        const nk = normalizeArabicText(kw);
        return (
          tokenMatchesText(normLabel, nk) ||
          labelTokens.some((lt) => {
            const rl = stripArabicAffixes(lt);
            const rk = stripArabicAffixes(nk);
            return lt === nk || (rl.length >= 3 && rk.length >= 3 && (rl.includes(rk) || rk.includes(rl)));
          })
        );
      });
      if (!labelInGroup) continue;

      let leadingMatched = false;
      let nameMatched = false;
      let secondaryMatched = false;
      for (const kw of group) {
        const nk = normalizeArabicText(kw);
        if (startsWithToken(normName, nk)) {
          leadingMatched = true;
          nameMatched = true;
          break;
        }
        if (!nameMatched && tokenMatchesText(normName, nk)) {
          nameMatched = true;
        }
        if (!secondaryMatched && (tokenMatchesText(normBrand, nk) || tokenMatchesText(normSpecs, nk))) {
          secondaryMatched = true;
        }
      }

      if (leadingMatched) {
        // Product name explicitly starts with this category's keyword (e.g. "Battery ...", "Laptop ...", "Desktop ...")
        score += 36;
      } else if (nameMatched) {
        // Strong match inside product name!
        score += 16;
      } else if (secondaryMatched) {
        // Weak signal from specs alone (won't override a main device unless nothing else matches)
        score += 3;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestSlug = cat.slug;
    }
  }

  // Require at least a clear name/brand match (score >= 8) so specs-only incidental words don't misclassify
  return bestScore >= 8 ? bestSlug : null;
}

/**
 * Classifies a product into its natural tech-store category based on name, specs, brand,
 * optional explicit category text, AND user-created custom categories (checked FIRST!).
 */
export function classifyProductNature(
  name: string,
  specs = '',
  brand = '',
  explicitCategory = '',
  customCategories: StoreCategory[] = [],
): ProductCategory {
  // 0. Check user-created custom categories FIRST (bilingual Arabic <-> English smart matching!)
  const customMatch = matchCustomCategory(name, specs, brand, customCategories, explicitCategory);
  if (customMatch) return customMatch;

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

  const normName = normalizeArabicText(name);
  const hay = normalizeArabicText(`${name} ${brand} ${specs}`);

  // 0.4 Leading-keyword direct rules (if the product NAME begins with Laptop / Desktop / Battery, honor it strictly!)
  const partSuffixInName = matchesAny(normName, [
    'battery',
    'batteries',
    'batt ',
    'بطاري',
    'بطاريه',
    'charger',
    'adapter',
    'adaptor',
    'شاحن',
    'bag',
    'backpack',
    'شنط',
    'حقيب',
    'screen',
    'شاشه لابتوب',
    'keyboard',
    'كيبورد',
    'fan ',
    'مروح',
    'hinge',
    'مفصل',
  ]);
  if (
    !partSuffixInName &&
    ['لابتوب', 'لاب توب', 'لابتوبات', 'laptop', 'notebook', 'macbook'].some((kw) =>
      startsWithToken(normName, kw),
    )
  ) {
    return 'laptops';
  }
  if (
    !partSuffixInName &&
    ['ديسك توب', 'ديسكتوب', 'دسك توب', 'دسكتوب', 'مكتبي', 'desktop', 'all-in-one', 'mini pc', 'workstation'].some(
      (kw) => startsWithToken(normName, kw),
    )
  ) {
    return 'desktops';
  }

  // 0.5 Guard: Specific part/accessory explicitly in the product NAME (e.g. "Dell Latitude Battery" or "شاحن لابتوب HP")
  // must NOT be hijacked by "Dell Latitude" / "لابتوب" below!
  if (
    matchesAny(normName, [
      'battery',
      'batteries',
      'batt ',
      'cmos',
      'بطاري',
      'بطاريه',
      'charger',
      'adapter',
      'adaptor',
      'شاحن',
      'محول لابتوب',
      'ssd',
      'nvme',
      'hdd',
      'هارد',
      'ram ',
      'ddr3',
      'ddr4',
      'ddr5',
      'رام',
      'fan ',
      'cooler',
      'مروح',
      'hinge',
      'مفصل',
      'dc jack',
      'power supply',
      'psu',
      'ups',
    ]) &&
    !matchesAny(normName, ['لابتوب ', 'لاب توب ', 'laptop ', 'macbook '])
  ) {
    return 'components';
  }
  if (
    matchesAny(normName, [
      'mouse',
      'ماوس',
      'فاره',
      'keyboard',
      'كيبورد',
      'headset',
      'headphone',
      'سماع',
      'bag',
      'backpack',
      'شنط',
      'حقيب',
      'cable',
      'كابل',
      'كيبل',
      'usb hub',
      'موزع',
      'stand',
      'ستاند',
    ]) &&
    !matchesAny(normName, ['لابتوب ', 'لاب توب ', 'laptop ', 'macbook '])
  ) {
    return 'accessories';
  }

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
      'ديسك توب',
      'ديسكتوب',
      'دسك توب',
      'دسكتوب',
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
 * Returns the exact realistic compressed WebP photo (~7 KB) for a given category and product name/specs.
 */
export function getCategoryDefaultImage(
  category: ProductCategory,
  name = '',
  specs = '',
  customCategories: StoreCategory[] = [],
): string {
  const customCat = customCategories.find((c) => c.slug === category);
  if (customCat?.imageUrl && !isLegacyProductImageUrl(customCat.imageUrl)) {
    return customCat.imageUrl;
  }
  const hay = normalizeArabicText(`${name} ${specs}`);

  // Cross-category high-specificity hardware matches first
  if (matchesAny(hay, ['بروجكت', 'عارض ضو', 'projector', 'eb-e01'])) {
    return PRODUCT_PHOTOS.projector;
  }
  if (matchesAny(hay, ['يو بي اس', 'ups', 'apc', 'مانع انقطاع'])) {
    return PRODUCT_PHOTOS.upsBattery;
  }
  if (matchesAny(hay, ['شنط', 'حقيب', 'backpack', 'bag', 'sleeve'])) {
    return PRODUCT_PHOTOS.laptopBag;
  }

  switch (category) {
    case 'laptops':
      if (matchesAny(hay, ['macbook', 'ماك بوك', 'apple'])) {
        return PRODUCT_PHOTOS.laptopMacbook;
      }
      if (matchesAny(hay, ['thinkpad', 'lenovo', 'ideapad', 'thinkbook'])) {
        return PRODUCT_PHOTOS.laptopThinkpad;
      }
      if (
        matchesAny(hay, [
          'rog',
          'zephyrus',
          'tuf',
          'legion',
          'omen',
          'victus',
          'predator',
          'nitro',
          'rtx',
          'gaming',
          'العاب',
          'مونتاج',
        ])
      ) {
        return PRODUCT_PHOTOS.laptopGaming;
      }
      return PRODUCT_PHOTOS.laptopBusiness;

    case 'desktops':
      return PRODUCT_PHOTOS.desktopPc;

    case 'printers':
      if (matchesAny(hay, ['حراري', 'باركود', 'كاشير', 'thermal', 'barcode', 'receipt', 'pos', 'tm-t', 'zebra'])) {
        return PRODUCT_PHOTOS.printerThermal;
      }
      if (matchesAny(hay, ['ecotank', 'epson', 'inkjet', 'deskjet', 'smart tank', 'pixma', 'خزان', 'ملون', 'tank'])) {
        return PRODUCT_PHOTOS.printerInkjet;
      }
      return PRODUCT_PHOTOS.printerLaser;

    case 'inks':
      return PRODUCT_PHOTOS.inkToner;

    case 'monitors':
      return PRODUCT_PHOTOS.monitor4k;

    case 'networking':
      if (matchesAny(hay, ['سويتش', 'سوتش', 'switch', 'tl-sg', 'موزع شبك'])) {
        return PRODUCT_PHOTOS.networkSwitch;
      }
      if (matchesAny(hay, ['deco', 'mesh', 'ميش', 'تغطيه منزليه'])) {
        return PRODUCT_PHOTOS.routerMesh;
      }
      return PRODUCT_PHOTOS.routerWifi;

    case 'components':
      if (matchesAny(hay, ['رام', 'ذاكره', 'ram', 'ddr4', 'ddr5', 'ddr3', 'kingston fury', 'crucial'])) {
        return PRODUCT_PHOTOS.ramMemory;
      }
      if (matchesAny(hay, ['فلاش', 'flash', 'pendrive', 'thumb', 'cruzer', 'sd card', 'microsd'])) {
        return PRODUCT_PHOTOS.usbFlash;
      }
      if (matchesAny(hay, ['خارجي', 'محمول', 'external', 'portable', 'hdd', 'seagate', 'my passport'])) {
        return PRODUCT_PHOTOS.externalSsd;
      }
      if (matchesAny(hay, ['شاحن', 'بطاري', 'محول طاق', 'adapter', 'charger', 'battery', '65w', '90w'])) {
        return PRODUCT_PHOTOS.chargerAdapter;
      }
      return PRODUCT_PHOTOS.ssdNvme;

    case 'security':
      return PRODUCT_PHOTOS.cctvCamera;

    case 'accessories':
      if (matchesAny(hay, ['كيبورد', 'لوحه مفاتيح', 'keyboard', 'mechanical'])) {
        return PRODUCT_PHOTOS.keyboardMech;
      }
      if (matchesAny(hay, ['سماع', 'مايك', 'سبيكر', 'مكبر صوت', 'headset', 'headphone', 'earphone', 'speaker', 'mic'])) {
        return PRODUCT_PHOTOS.headsetAudio;
      }
      if (matchesAny(hay, ['كابل', 'كيبل', 'وصل', 'محول', 'موزع', 'hdmi', 'vga', 'usb-c', 'type-c', 'hub', 'dock', 'ugreen'])) {
        return PRODUCT_PHOTOS.cableHub;
      }
      if (matchesAny(hay, ['شاحن', 'charger', 'adapter'])) {
        return PRODUCT_PHOTOS.chargerAdapter;
      }
      if (matchesAny(hay, ['فلاش', 'flash', 'usb'])) {
        return PRODUCT_PHOTOS.usbFlash;
      }
      return PRODUCT_PHOTOS.mouseWireless;

    default:
      return PRODUCT_PHOTOS.mouseWireless;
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
  // Fast path: if product already has a specific valid built-in category (not generic laptops/accessories),
  // return immediately without running regex classification on every render/sort.
  if (
    validBuiltIn.includes(product.category) &&
    product.category !== 'laptops' &&
    product.category !== 'accessories'
  ) {
    return product.category;
  }

  const detected = classifyProductNature(product.name, product.specs, product.brand, '', customCategories);

  // If the stored category isn't valid, use detected
  if (!validBuiltIn.includes(product.category)) {
    return detected;
  }
  // If an item was previously forced into default 'laptops' or 'accessories' on import,
  // auto-upgrade its display category when keywords clearly identify a specific nature
  if (detected !== product.category && detected !== 'accessories') {
    return detected;
  }
  return product.category;
}

/**
 * Resolves the most appropriate realistic compressed display photo for a product.
 * Automatically upgrades legacy store_* / product_* / empty URLs to the exact matching product WebP photo,
 * while preserving user-selected /products/*.webp paths and verified HTTPS web URLs.
 */
export function resolveProductImage(
  product: Pick<Product, 'name' | 'specs' | 'brand' | 'category' | 'imageUrl'>,
  customCategories: StoreCategory[] = [],
): string {
  const effectiveCategory = resolveProductCategory(product, customCategories);
  const url = (product.imageUrl || '').trim();
  if (!url || isLegacyProductImageUrl(url)) {
    return getCategoryDefaultImage(effectiveCategory, product.name, product.specs, customCategories);
  }
  if (url.startsWith('/products/') && url.endsWith('.webp')) {
    return url;
  }
  if (/^https:\/\//i.test(url)) {
    return url;
  }
  return getCategoryDefaultImage(effectiveCategory, product.name, product.specs, customCategories);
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
