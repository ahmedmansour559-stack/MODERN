import type { Product } from '../types';
import { extractModelCodes, findBestCatalogProduct, normalizeForFuzzy } from './documentScanner';

export interface VoiceRequestedItem {
  matchedProductId?: string;
  modelCode?: string;
  name: string;
  qty: number;
  unitPrice?: number;
  isAutoAccessory?: boolean;
}

export interface ResolvedVoiceLine {
  product?: Product;
  name: string;
  qty: number;
  unitPrice: number;
  isAutoAccessory: boolean;
}

const KNOWN_BRANDS = [
  'dell',
  'hp',
  'lenovo',
  'asus',
  'acer',
  'apple',
  'macbook',
  'toshiba',
  'msi',
  'sony',
  'samsung',
  'huawei',
  'fujitsu',
  'hikvision',
  'dahua',
  'hilook',
  'uniview',
  'ezviz',
  'imou',
  'tp link',
  'canon',
  'epson',
  'brother',
];

function prodSearchText(p: Product): string {
  return normalizeForFuzzy(
    `${p.name} ${p.brand && p.brand !== '0' ? p.brand : ''} ${p.category || ''} ${p.specs || ''}`,
  );
}

function detectBrand(text: string): string {
  const norm = normalizeForFuzzy(text);
  for (const b of KNOWN_BRANDS) {
    if (norm.includes(b)) return b === 'macbook' ? 'apple' : b;
  }
  return '';
}

function isLaptopText(text: string, category?: string): boolean {
  if (category === 'laptops') return true;
  const n = normalizeForFuzzy(text);
  if (/(شاحن|charger|adapter|بطاريه|battery|كابل|كبل|cable|شنطه|حقيبه|bag|ماوس|mouse|كيبورد|keyboard|شاشه|screen|lcd)/.test(n)) {
    return false;
  }
  return /(لابتوب|لاب\s*توب|laptop|notebook|macbook|latitude|elitebook|probook|thinkpad|ideapad|inspiron|vostro|pavilion|zenbook|vivobook|aspire)/.test(
    n,
  );
}

function isCameraText(text: string, category?: string): boolean {
  const n = normalizeForFuzzy(text);
  if (/(dvr|nvr|xvr|هارد|hard|hdd|ssd|باور\s*سبلاي|power\s*supply|كابل|كبل|cable|utp|coaxial|rg59|bnc|سويتش|switch|شاشه|monitor|ماوس|mouse)/.test(n)) {
    return false;
  }
  if (/(كاميرا|كاميرات|camera|cctv|bullet|dome|ptz)/.test(n)) return true;
  return category === 'security' && /(mp|2mp|4mp|5mp|8mp|عدسه|مراقبه)/.test(n);
}

function isMouseText(text: string): boolean {
  const n = normalizeForFuzzy(text);
  return /(ماوس|فاره|mouse|zm03|zm\s*03)/.test(n);
}

function isChargerText(text: string): boolean {
  const n = normalizeForFuzzy(text);
  return /(شاحن|charger|adapter|ادابتر|محول\s*لابتوب)/.test(n) && !/(باور\s*سبلاي|power\s*supply)/.test(n);
}

function isPowerCableText(text: string): boolean {
  const n = normalizeForFuzzy(text);
  return /(power\s*cable|power\s*cord|كابل\s*باور|كبل\s*باور|كيبل\s*باور|سلك\s*باور|سلك\s*كهرباء)/.test(n);
}

function isRecorderText(text: string): boolean {
  const n = normalizeForFuzzy(text);
  return /\b(dvr|nvr|xvr)\b/.test(n) || /(جهاز\s*تسجيل|مسجل\s*كاميرات)/.test(n);
}

function isStorageText(text: string): boolean {
  const n = normalizeForFuzzy(text);
  return /(هارد|hard\s*disk|hdd|purple|skyhawk|تخزين|قرص\s*صلب)/.test(n);
}

function isPowerSupplyText(text: string): boolean {
  const n = normalizeForFuzzy(text);
  return /(power\s*supply|باور\s*سبلاي|بور\s*سبلاي|محول\s*كاميرات|poe\s*switch|سويتش\s*poe)/.test(n);
}

function isCctvCableText(text: string): boolean {
  const n = normalizeForFuzzy(text);
  if (isPowerCableText(n)) return false;
  return /(coaxial|rg59|rg6|utp|cat6|cat5|كابل\s*شبكه|كبل\s*شبكه|كابل\s*كاميرات|كبل\s*كاميرات|كوكسيال)/.test(n);
}

function pickBestCatalogMatch(
  products: Product[],
  scorer: (p: Product, text: string, compact: string) => number,
): Product | undefined {
  let best: Product | undefined;
  let bestScore = 0;
  for (const p of products) {
    const text = prodSearchText(p);
    const compact = text.replace(/\s+/g, '');
    const score = scorer(p, text, compact);
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return bestScore > 0 ? best : undefined;
}

function findZm03Mouse(products: Product[]): Product | undefined {
  // 1st priority: exact ZM-03 / ZM03 mouse in catalog
  const zm = pickBestCatalogMatch(products, (p, text, compact) => {
    let s = 0;
    if (compact.includes('zm03')) s += 30;
    if (isMouseText(text)) s += 10;
    if (p.stockQty > 0) s += 2;
    return compact.includes('zm03') ? s : 0;
  });
  if (zm) return zm;

  // 2nd priority: any standard mouse in catalog
  return pickBestCatalogMatch(products, (p, text) => {
    if (!isMouseText(text)) return 0;
    let s = 5;
    if (p.stockQty > 0) s += 2;
    if (p.category === 'accessories') s += 2;
    return s;
  });
}

function findCompatibleLaptopCharger(
  products: Product[],
  laptopBrand: string,
  laptopModelCodes: string[],
): Product | undefined {
  return pickBestCatalogMatch(products, (p, text, compact) => {
    if (!isChargerText(text)) return 0;
    let s = 4;
    if (laptopBrand) {
      if (text.includes(laptopBrand)) {
        s += 20;
      } else {
        // Penalize charger explicitly for a DIFFERENT laptop brand
        const otherBrand = detectBrand(text);
        if (otherBrand && otherBrand !== laptopBrand) return 0;
      }
    }
    for (const code of laptopModelCodes) {
      if (code.length >= 3 && (text.includes(code) || compact.includes(code))) {
        s += 15;
      }
    }
    if (p.stockQty > 0) s += 2;
    return s;
  });
}

function findPowerCable(products: Product[]): Product | undefined {
  return pickBestCatalogMatch(products, (p, text) => {
    if (!isPowerCableText(text)) return 0;
    let s = 10;
    if (p.stockQty > 0) s += 2;
    return s;
  });
}

function findCctvRecorder(
  products: Product[],
  channels: number,
  isIp: boolean,
  brand: string,
): Product | undefined {
  const chRegex = new RegExp(`\\b${channels}\\s*(ch|channel|قناه|قنوات|مخرج|مخارج)?\\b`);
  return pickBestCatalogMatch(products, (p, text, compact) => {
    if (!isRecorderText(text)) return 0;
    let s = 5;
    if (isIp && text.includes('nvr')) s += 14;
    else if (!isIp && (text.includes('dvr') || text.includes('xvr'))) s += 14;
    if (compact.includes(`${channels}ch`) || chRegex.test(text)) s += 22;
    else {
      // Avoid picking an undersized recorder (e.g. 4ch for 8 cameras)
      if (channels > 4 && compact.includes('4ch')) return 0;
      if (channels > 8 && compact.includes('8ch')) return 0;
    }
    if (brand && text.includes(brand)) s += 8;
    if (p.stockQty > 0) s += 2;
    return s;
  });
}

function findSurveillanceHdd(products: Product[], tb: number): Product | undefined {
  return pickBestCatalogMatch(products, (p, text, compact) => {
    if (!isStorageText(text)) return 0;
    let s = 5;
    if (compact.includes(`${tb}tb`) || text.includes(`${tb} tb`)) s += 24;
    if (/(purple|skyhawk|surveillance|كاميرات|مراقبه|wd)/.test(text)) s += 8;
    if (p.stockQty > 0) s += 2;
    return s;
  });
}

function findCctvPowerSupply(products: Product[], isIp: boolean): Product | undefined {
  return pickBestCatalogMatch(products, (p, text) => {
    if (!isPowerSupplyText(text)) return 0;
    let s = 8;
    if (isIp && /(poe|switch|سويتش)/.test(text)) s += 16;
    if (!isIp && /(power\s*supply|باور\s*سبلاي|12v|10a|5a|20a)/.test(text)) s += 14;
    if (p.stockQty > 0) s += 2;
    return s;
  });
}

function findCctvSignalCable(products: Product[], preferUtp: boolean): Product | undefined {
  return pickBestCatalogMatch(products, (p, text) => {
    if (!isCctvCableText(text)) return 0;
    let s = 6;
    if (preferUtp && /(utp|cat6|cat5|شبكه)/.test(text)) s += 18;
    if (!preferUtp && /(coaxial|rg59|rg6|كوكسيال|كاميرات)/.test(text)) s += 18;
    if (p.stockQty > 0) s += 2;
    return s;
  });
}

/**
 * Resolves AI-parsed voice items strictly against the product catalog (enforcing exact spoken model numbers),
 * and ensures compatible smart accessories are included for laptops and CCTV camera packages unless excluded.
 */
export function resolveSmartVoiceItems(
  items: VoiceRequestedItem[],
  products: Product[],
  options?: { excludeAccessories?: boolean; transcript?: string },
): { lines: ResolvedVoiceLine[]; autoAddedCount: number } {
  const transcriptNorm = normalizeForFuzzy(options?.transcript || '');
  const explicitlyExcluded =
    Boolean(options?.excludeAccessories) ||
    /(بدون\s*ملحقات|فقط\s*بدون|لوحده\s*بس|فقط$)/.test(transcriptNorm);

  const lines: ResolvedVoiceLine[] = [];
  let autoAddedCount = 0;

  for (const it of items.slice(0, 30)) {
    if (!it || !String(it.name || '').trim()) continue;
    const cleanName = String(it.name).trim().slice(0, 140);
    const modelHint = String(it.modelCode || '').trim();
    const matchedProd = findBestCatalogProduct(cleanName, products, it.matchedProductId, {
      strictModelMatch: true,
      modelCodeHint: modelHint || undefined,
    });
    const spokenPrice = Number(it.unitPrice) || 0;
    const resolvedPrice =
      spokenPrice > 0
        ? Number(spokenPrice.toFixed(3))
        : matchedProd
          ? Number(matchedProd.price) || 0
          : 0;

    // Ensure spoken model code stays visible if not matched to catalog
    let finalName = matchedProd ? matchedProd.name : cleanName;
    if (!matchedProd && modelHint && !normalizeForFuzzy(finalName).includes(normalizeForFuzzy(modelHint))) {
      finalName = `${finalName} ${modelHint}`.trim().slice(0, 140);
    }

    const isAuto = Boolean(it.isAutoAccessory);
    if (isAuto) autoAddedCount += 1;

    lines.push({
      product: matchedProd,
      name: finalName,
      qty: Math.max(0.1, Number(it.qty) || 1),
      unitPrice: resolvedPrice,
      isAutoAccessory: isAuto,
    });
  }

  if (explicitlyExcluded || lines.length === 0) {
    return { lines: lines.slice(0, 30), autoAddedCount };
  }

  const pushAccessory = (prod: Product | undefined, fallbackName: string, qty: number) => {
    const targetName = prod ? prod.name : fallbackName;
    // Prevent duplicate by productId or normalized name
    const dup = lines.some(
      (l) =>
        (prod && l.product?.id === prod.id) ||
        normalizeForFuzzy(l.name) === normalizeForFuzzy(targetName),
    );
    if (dup) return;
    lines.push({
      product: prod,
      name: targetName,
      qty: Math.max(1, Math.round(qty)),
      unitPrice: prod ? Number(prod.price) || 0 : 0,
      isAutoAccessory: true,
    });
    autoAddedCount += 1;
  };

  // --- SMART BUNDLE 1: LAPTOPS -> Mouse ZM-03 + Compatible Brand/Model Charger + Power Cable ---
  const laptopLines = lines.filter(
    (l) => !l.isAutoAccessory && isLaptopText(l.name, l.product?.category),
  );
  if (laptopLines.length > 0) {
    const totalLaptopQty = laptopLines.reduce((sum, l) => sum + Math.max(1, Math.round(l.qty)), 0);
    const hasMouse = lines.some((l) => isMouseText(l.name));
    const hasCharger = lines.some((l) => isChargerText(l.name));
    const hasPowerCable = lines.some((l) => isPowerCableText(l.name));

    if (!hasMouse) {
      const zmMouse = findZm03Mouse(products);
      pushAccessory(zmMouse, 'ماوس ZM-03', totalLaptopQty);
    }
    if (!hasCharger) {
      const firstLaptop = laptopLines[0];
      const brand = detectBrand(`${firstLaptop.name} ${firstLaptop.product?.brand || ''}`);
      const codes = extractModelCodes(`${firstLaptop.name} ${firstLaptop.product?.specs || ''}`);
      const charger = findCompatibleLaptopCharger(products, brand, codes);
      const brandLabel = brand ? ` ${brand.toUpperCase()}` : '';
      pushAccessory(charger, `شاحن لابتوب${brandLabel} متوافق`, totalLaptopQty);
    }
    if (!hasPowerCable) {
      const powerCable = findPowerCable(products);
      pushAccessory(powerCable, 'كابل باور', totalLaptopQty);
    }
  }

  // --- SMART BUNDLE 2: CCTV CAMERAS -> DVR/NVR + HDD + Power Supply + Power Cable + Coaxial/UTP Cable ---
  const cameraLines = lines.filter(
    (l) => !l.isAutoAccessory && isCameraText(l.name, l.product?.category),
  );
  if (cameraLines.length > 0) {
    const totalCameras = cameraLines.reduce((sum, l) => sum + Math.max(1, Math.round(l.qty)), 0);
    const camCombined = cameraLines
      .map((l) => `${l.name} ${l.product?.brand || ''} ${l.product?.specs || ''}`)
      .join(' ');
    const camNorm = normalizeForFuzzy(`${camCombined} ${transcriptNorm}`);
    const camBrand = detectBrand(camCombined);
    const isIp = /\b(ip|poe|nvr)\b/.test(camNorm);
    const preferUtp = isIp || /\b(utp|cat6|cat5)\b/.test(transcriptNorm);

    const channels = totalCameras <= 4 ? 4 : totalCameras <= 8 ? 8 : totalCameras <= 16 ? 16 : 32;
    const hddTb = totalCameras <= 4 ? 1 : totalCameras <= 8 ? 2 : totalCameras <= 16 ? 4 : 6;

    if (!lines.some((l) => isRecorderText(l.name))) {
      const recorder = findCctvRecorder(products, channels, isIp, camBrand);
      const recType = isIp ? 'NVR' : 'DVR';
      pushAccessory(recorder, `جهاز تسجيل ${recType} ${channels} قنوات`, 1);
    }
    if (!lines.some((l) => isStorageText(l.name))) {
      const hdd = findSurveillanceHdd(products, hddTb);
      pushAccessory(hdd, `هاردسك كاميرات ${hddTb} تيرا (HDD ${hddTb}TB)`, 1);
    }
    if (!lines.some((l) => isPowerSupplyText(l.name))) {
      const psu = findCctvPowerSupply(products, isIp);
      pushAccessory(psu, isIp ? `سويتش PoE ${channels} منافذ` : 'باور سبلاي كاميرات 12V', 1);
    }
    if (!lines.some((l) => isPowerCableText(l.name))) {
      const pCable = findPowerCable(products);
      pushAccessory(pCable, 'كابل باور', 1);
    }
    if (!lines.some((l) => isCctvCableText(l.name))) {
      const sigCable = findCctvSignalCable(products, preferUtp);
      pushAccessory(
        sigCable,
        preferUtp ? 'كابل شبكة UTP Cat6' : 'كابل كاميرات كوكسيال RG59',
        1,
      );
    }
  }

  return { lines: lines.slice(0, 30), autoAddedCount };
}
