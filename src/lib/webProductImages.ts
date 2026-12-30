import { PRODUCT_PHOTOS, resolveProductImage } from '../data/catalog';
import type { Product, StoreCategory } from '../types';

export type WebImageSizePreset = 'compact' | 'balanced' | 'sharp';

export interface WebImageSizeConfig {
  id: WebImageSizePreset;
  labelAr: string;
  widthPx: number;
  approxKb: string;
}

export const WEB_IMAGE_SIZE_PRESETS: Record<WebImageSizePreset, WebImageSizeConfig> = {
  compact: {
    id: 'compact',
    labelAr: 'خفيف جداً (320px)',
    widthPx: 320,
    approxKb: '~5-10 KB',
  },
  balanced: {
    id: 'balanced',
    labelAr: 'متوازن (420px)',
    widthPx: 420,
    approxKb: '~8-16 KB',
  },
  sharp: {
    id: 'sharp',
    labelAr: 'دقة أعلى (560px)',
    widthPx: 560,
    approxKb: '~18-30 KB',
  },
};

export interface WebProductImageResult {
  url: string;
  title: string;
  source: 'curated' | 'wikipedia' | 'openverse';
  sizeHint: string;
}

const MAX_FIRESTORE_IMAGE_URL_LENGTH = 295;

export function isSafeCompactImageUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed || trimmed.length > MAX_FIRESTORE_IMAGE_URL_LENGTH) return false;
  if (trimmed.startsWith('/products/') && trimmed.endsWith('.webp')) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (/unsplash\.com|picsum\.photos|placeholder\.com|via\.placeholder/i.test(parsed.hostname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

const ARABIC_TO_EN_TERMS: Array<[RegExp, string]> = [
  [/لابتوب|لاب\s*توب|محمول/g, 'laptop'],
  [/ماك\s*بوك/g, 'macbook pro'],
  [/كمبيوتر\s*مكتبي|تجميعه|تجميعة|كيسه|كيسة/g, 'desktop gaming pc'],
  [/شاشه|شاشة/g, 'computer monitor'],
  [/بروجكتور|بروجكتر|عارض/g, 'projector'],
  [/طابعه\s*ليزر|طابعة\s*ليزر/g, 'hp laserjet printer'],
  [/طابعه\s*حراريه|طابعة\s*حرارية|باركود/g, 'thermal receipt printer'],
  [/طابعه|طابعة|برنتر/g, 'printer'],
  [/حبر|احبار|أحبار|تونر|خرطوشة/g, 'printer toner cartridge'],
  [/راوتر|مودم|واي\s*فاي/g, 'wifi router'],
  [/سويتش|سوتش/g, 'network switch'],
  [/كاميرا\s*مراقبه|كاميرا\s*مراقبة|كاميرات/g, 'cctv security camera'],
  [/هارد\s*خارجي|قرص\s*خارجي/g, 'external portable ssd'],
  [/هارد|قرص/g, 'nvme ssd'],
  [/رام|ذاكره|ذاكرة/g, 'ddr5 ram memory'],
  [/فلاش|ميموري/g, 'usb flash drive'],
  [/ماوس|فاره|فأرة/g, 'wireless mouse'],
  [/كيبورد|لوحه\s*مفاتيح|لوحة\s*مفاتيح/g, 'mechanical keyboard'],
  [/سماعه|سماعة|سماعات/g, 'headset headphones'],
  [/شاحن|محول\s*طاقه|محول\s*طاقة/g, 'laptop charger power adapter'],
  [/يو\s*بي\s*اس|مانع\s*انقطاع/g, 'apc ups battery backup'],
  [/شنطه|شنطة|حقيبه|حقيبة/g, 'laptop backpack'],
  [/كيبل|كابل|وصله|وصلة/g, 'usb c hub hdmi cable'],
];

export function buildEnglishProductSearchQuery(rawQuery: string): string {
  let q = (rawQuery || '').trim().toLowerCase();
  for (const [pattern, replacement] of ARABIC_TO_EN_TERMS) {
    q = q.replace(pattern, ` ${replacement} `);
  }
  // Keep Latin letters, digits, hyphens, spaces
  const cleaned = q
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/[^a-z0-9\s-]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'computer hardware';
  return cleaned.split(' ').slice(0, 5).join(' ');
}

interface CuratedEntry {
  url: string;
  title: string;
  keywords: string[];
}

const CURATED_ENTRIES: CuratedEntry[] = [
  { url: PRODUCT_PHOTOS.laptopBusiness, title: 'لابتوب أعمال (Dell Latitude)', keywords: ['laptop', 'dell', 'latitude', 'hp', 'elitebook', 'probook', 'inspiron', 'vostro', 'لابتوب'] },
  { url: PRODUCT_PHOTOS.laptopGaming, title: 'لابتوب ألعاب (ASUS ROG)', keywords: ['gaming', 'rog', 'asus', 'rtx', 'legion', 'tuf', 'omen', 'victus', 'msi', 'العاب', 'لابتوب'] },
  { url: PRODUCT_PHOTOS.laptopThinkpad, title: 'لابتوب Lenovo ThinkPad', keywords: ['thinkpad', 'lenovo', 'ideapad', 'thinkbook', 'لابتوب'] },
  { url: PRODUCT_PHOTOS.laptopMacbook, title: 'لابتوب Apple MacBook Pro', keywords: ['macbook', 'apple', 'ماك'] },
  { url: PRODUCT_PHOTOS.desktopPc, title: 'كمبيوتر مكتبي / تجميعة ألعاب', keywords: ['desktop', 'pc', 'tower', 'workstation', 'server', 'مكتبي', 'تجميعة', 'تجميعه'] },
  { url: PRODUCT_PHOTOS.monitor4k, title: 'شاشة عرض 4K IPS', keywords: ['monitor', 'screen', 'display', 'ultrafine', 'proart', 'lg', 'شاشة', 'شاشه'] },
  { url: PRODUCT_PHOTOS.printerLaser, title: 'طابعة ليزر مكتبية HP LaserJet', keywords: ['laserjet', 'laser', 'printer', 'hp', 'canon', 'brother', 'mfp', 'طابعة', 'طابعه'] },
  { url: PRODUCT_PHOTOS.printerInkjet, title: 'طابعة خزان حبر Epson EcoTank', keywords: ['ecotank', 'epson', 'inkjet', 'pixma', 'smart tank', 'deskjet', 'طابعة'] },
  { url: PRODUCT_PHOTOS.printerThermal, title: 'طابعة فواتير وباركود حرارية', keywords: ['thermal', 'pos', 'receipt', 'barcode', 'zebra', 'حرارية', 'باركود'] },
  { url: PRODUCT_PHOTOS.inkToner, title: 'أحبار وتونر طابعات أصلية', keywords: ['ink', 'toner', 'cartridge', 'حبر', 'احبار', 'تونر', '85a', '26a', '17a'] },
  { url: PRODUCT_PHOTOS.routerMesh, title: 'نظام واي فاي TP-Link Deco Mesh', keywords: ['deco', 'mesh', 'wifi', 'router', 'راوتر', 'ميش'] },
  { url: PRODUCT_PHOTOS.routerWifi, title: 'راوتر واي فاي 6 هوائيات', keywords: ['router', 'archer', 'tp-link', 'modem', 'wifi', 'راوتر', 'مودم'] },
  { url: PRODUCT_PHOTOS.networkSwitch, title: 'سويتش شبكات جيجابت 8 منافذ', keywords: ['switch', 'ethernet', 'lan', 'gigabit', 'سويتش', 'سوتش', 'شبكات'] },
  { url: PRODUCT_PHOTOS.cctvCamera, title: 'كاميرا مراقبة Hikvision Dome', keywords: ['cctv', 'camera', 'hikvision', 'dahua', 'ezviz', 'dome', 'كاميرا', 'مراقبة'] },
  { url: PRODUCT_PHOTOS.ssdNvme, title: 'قرص Samsung 990 PRO NVMe SSD', keywords: ['ssd', 'nvme', 'm.2', 'samsung', 'storage', 'هارد', 'قرص'] },
  { url: PRODUCT_PHOTOS.ramMemory, title: 'ذاكرة رام Kingston DDR5 / DDR4', keywords: ['ram', 'ddr4', 'ddr5', 'memory', 'kingston', 'crucial', 'رام', 'ذاكرة'] },
  { url: PRODUCT_PHOTOS.externalSsd, title: 'هارد خارجي محمول SanDisk SSD', keywords: ['external', 'portable', 'hdd', 'sandisk', 'seagate', 'wd', 'خارجي', 'هارد'] },
  { url: PRODUCT_PHOTOS.usbFlash, title: 'فلاش ميموري USB SanDisk', keywords: ['flash', 'usb', 'pendrive', 'thumb', 'فلاش', 'ميموري'] },
  { url: PRODUCT_PHOTOS.mouseWireless, title: 'ماوس لاسلكي احترافي Logitech', keywords: ['mouse', 'logitech', 'wireless', 'ماوس', 'فأرة', 'فاره'] },
  { url: PRODUCT_PHOTOS.keyboardMech, title: 'كيبورد ميكانيكي احترافي', keywords: ['keyboard', 'mechanical', 'combo', 'كيبورد', 'مفاتيح'] },
  { url: PRODUCT_PHOTOS.headsetAudio, title: 'سماعة رأس ومايك احترافية', keywords: ['headset', 'headphone', 'audio', 'mic', 'سماعة', 'سماعه'] },
  { url: PRODUCT_PHOTOS.chargerAdapter, title: 'شاحن ومحول طاقة لابتوب', keywords: ['charger', 'adapter', 'power', '65w', 'battery', 'شاحن', 'بطارية'] },
  { url: PRODUCT_PHOTOS.upsBattery, title: 'جهاز UPS مانع انقطاع الكهرباء', keywords: ['ups', 'apc', 'backup', 'power', 'يو بي اس'] },
  { url: PRODUCT_PHOTOS.cableHub, title: 'موزع USB-C وكابل HDMI', keywords: ['hub', 'cable', 'hdmi', 'usb-c', 'type-c', 'ugreen', 'كيبل', 'كابل', 'وصلة'] },
  { url: PRODUCT_PHOTOS.projector, title: 'بروجكتور عارض ضوئي Epson', keywords: ['projector', 'epson', 'بروجكتور', 'بروجكتر', 'عارض'] },
  { url: PRODUCT_PHOTOS.laptopBag, title: 'حقيبة ظهر لابتوب Dell Pro', keywords: ['bag', 'backpack', 'sleeve', 'case', 'شنطة', 'شنطه', 'حقيبة'] },
];

export function matchCuratedProductImages(query: string, limit = 6): WebProductImageResult[] {
  const hay = (query || '').toLowerCase();
  const scored = CURATED_ENTRIES.map((entry) => {
    let score = 0;
    for (const kw of entry.keywords) {
      if (hay.includes(kw)) score += kw.length >= 4 ? 3 : 1;
    }
    return { entry, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return scored.map(({ entry }) => ({
    url: entry.url,
    title: entry.title,
    source: 'curated',
    sizeHint: 'WebP ~7 KB · 420×315',
  }));
}

async function searchWikipediaImages(
  englishQuery: string,
  widthPx: number,
  signal?: AbortSignal,
): Promise<WebProductImageResult[]> {
  try {
    const endpoint =
      `https://en.wikipedia.org/w/api.php?action=query&generator=search` +
      `&gsrsearch=${encodeURIComponent(englishQuery)}` +
      `&gsrlimit=6&prop=pageimages&pithumbsize=${widthPx}&format=json&origin=*`;
    const res = await fetch(endpoint, { signal });
    if (!res.ok) return [];
    const data = await res.json();
    const pages = Object.values(data?.query?.pages || {}) as Array<{
      title?: string;
      thumbnail?: { source?: string; width?: number; height?: number };
    }>;
    const out: WebProductImageResult[] = [];
    for (const page of pages) {
      const rawUrl = page.thumbnail?.source || '';
      // Strip tracking query string so URL stays super compact (< 295 chars)
      const cleanUrl = rawUrl.split('?')[0];
      if (!isSafeCompactImageUrl(cleanUrl)) continue;
      if (/\.svg(\.png)?$/i.test(cleanUrl)) continue;
      out.push({
        url: cleanUrl,
        title: page.title || englishQuery,
        source: 'wikipedia',
        sizeHint: `${page.thumbnail?.width || widthPx}px · ويب مضغوط`,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function searchOpenverseImages(
  englishQuery: string,
  widthPx: number,
  signal?: AbortSignal,
): Promise<WebProductImageResult[]> {
  try {
    const endpoint =
      `https://api.openverse.org/v1/images/?q=${encodeURIComponent(englishQuery)}` +
      `&page_size=6&aspect_ratio=wide,square`;
    const res = await fetch(endpoint, { signal });
    if (!res.ok) return [];
    const data = await res.json();
    const items = (data?.results || []) as Array<{
      thumbnail?: string;
      title?: string;
    }>;
    const out: WebProductImageResult[] = [];
    for (const item of items) {
      const thumb = (item.thumbnail || '').trim();
      if (!isSafeCompactImageUrl(thumb)) continue;
      out.push({
        url: thumb,
        title: (item.title || englishQuery).slice(0, 60),
        source: 'openverse',
        sizeHint: `≤${widthPx}px · Openverse`,
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Searches real product images:
 * 1) Instant compressed official product photos matched to the exact item (~7 KB WebP)
 * 2) Live web thumbnails from Wikipedia + Openverse sized according to user preset (320 / 420 / 560 px)
 */
export async function searchWebProductImages(
  rawQuery: string,
  sizePreset: WebImageSizePreset = 'balanced',
  signal?: AbortSignal,
): Promise<WebProductImageResult[]> {
  const { widthPx } = WEB_IMAGE_SIZE_PRESETS[sizePreset];
  const curated = matchCuratedProductImages(rawQuery, 4);
  const enQuery = buildEnglishProductSearchQuery(rawQuery);

  const [wiki, openverse] = await Promise.all([
    searchWikipediaImages(enQuery, widthPx, signal),
    searchOpenverseImages(enQuery, widthPx, signal),
  ]);

  const seen = new Set<string>();
  const merged: WebProductImageResult[] = [];
  for (const item of [...curated, ...wiki, ...openverse]) {
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    merged.push(item);
    if (merged.length >= 9) break;
  }
  return merged;
}

/**
 * Picks the best realistic compressed image for a store product during bulk sync.
 * Prefers our verified ~7 KB official compressed WebP catalog first (zero broken links, ultra-fast),
 * and optionally queries the live web (Wikipedia/Openverse) when liveWebFallback is enabled for custom items.
 */
export async function resolveBestWebPhotoForProduct(
  product: Pick<Product, 'name' | 'specs' | 'brand' | 'category' | 'imageUrl'>,
  customCategories: StoreCategory[] = [],
  options: { sizePreset?: WebImageSizePreset; liveWebSearch?: boolean } = {},
): Promise<string> {
  const curatedBest = resolveProductImage(
    { ...product, imageUrl: '' },
    customCategories,
  );
  if (!options.liveWebSearch) {
    return curatedBest;
  }

  const { widthPx } = WEB_IMAGE_SIZE_PRESETS[options.sizePreset || 'balanced'];
  const enQuery = buildEnglishProductSearchQuery(`${product.brand || ''} ${product.name}`);
  const wiki = await searchWikipediaImages(enQuery, widthPx);
  if (wiki.length > 0 && isSafeCompactImageUrl(wiki[0].url)) {
    return wiki[0].url;
  }
  return curatedBest;
}
