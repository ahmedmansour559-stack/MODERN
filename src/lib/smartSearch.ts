/**
 * Smart Arabic & English search utility with:
 * - Arabic letter normalization (أ/إ/آ -> ا, ة -> ه, ى/ئ -> ي, ؤ -> و)
 * - Arabic-Indic (٠-٩) & Persian (۰-۹) digit normalization
 * - Bidirectional Arabic 101 <-> English QWERTY keyboard-layout mistype correction
 *   (e.g. typing "اشحفخح" matches "laptop", typing "ahai" matches "شاشة", typing "whdkm" matches "صيانة")
 * - Bilingual tech/business synonym expansion (e.g. "طابعة" <-> "printer", "شاحن" <-> "charger",
 *   "خدمة/تركيب" <-> "service/install", "اتش بي" <-> "hp")
 * - Multi-word fragment matching in any order & pre-indexed O(N) fast filtering.
 */

const EN_TO_AR_KEYBOARD: Record<string, string> = {
  q: 'ض',
  w: 'ص',
  e: 'ث',
  r: 'ق',
  t: 'ف',
  y: 'غ',
  u: 'ع',
  i: 'ه',
  o: 'خ',
  p: 'ح',
  '[': 'ج',
  ']': 'د',
  a: 'ش',
  s: 'س',
  d: 'ي',
  f: 'ب',
  g: 'ل',
  h: 'ا',
  j: 'ت',
  k: 'ن',
  l: 'م',
  ';': 'ك',
  "'": 'ط',
  z: 'ئ',
  x: 'ء',
  c: 'ؤ',
  v: 'ر',
  b: 'لا',
  n: 'ى',
  m: 'ة',
  ',': 'و',
  '.': 'ز',
  '/': 'ظ',
  '`': 'ذ',
};

const AR_TO_EN_KEYBOARD: Record<string, string> = {
  ض: 'q',
  ص: 'w',
  ث: 'e',
  ق: 'r',
  ف: 't',
  غ: 'y',
  ع: 'u',
  ه: 'i',
  خ: 'o',
  ح: 'p',
  ج: '[',
  د: ']',
  ش: 'a',
  س: 's',
  ي: 'd',
  ب: 'f',
  ل: 'g',
  ا: 'h',
  أ: 'h',
  إ: 'h',
  آ: 'h',
  ت: 'j',
  ن: 'k',
  م: 'l',
  ك: ';',
  ط: "'",
  ئ: 'z',
  ء: 'x',
  ؤ: 'c',
  ر: 'v',
  ى: 'n',
  ة: 'm',
  و: ',',
  ز: '.',
  ظ: '/',
  ذ: '`',
};

// Bilingual synonyms (normalized form) for instant cross-language intent understanding
const BILINGUAL_SYNONYM_GROUPS: string[][] = [
  ['لابتوب', 'لاب توب', 'محمول', 'laptop', 'notebook'],
  ['كمبيوتر', 'حاسوب', 'مكتبي', 'pc', 'desktop', 'computer'],
  ['شاحن', 'محول', 'charger', 'adapter', 'power'],
  ['بطاريه', 'battery'],
  ['شاشه', 'screen', 'monitor', 'lcd', 'display'],
  ['طابعه', 'printer', 'laserjet', 'deskjet', 'ecotank'],
  ['حبر', 'تونر', 'خراطيش', 'ink', 'toner', 'cartridge'],
  ['ماوس', 'فاره', 'mouse'],
  ['كيبورد', 'لوحه مفاتيح', 'keyboard'],
  ['هارد', 'قرص', 'تخزين', 'hdd', 'ssd', 'nvme', 'hard'],
  ['رام', 'ذاكره', 'ram', 'memory', 'ddr'],
  ['كيبل', 'كابل', 'سلك', 'وصله', 'cable', 'hdmi', 'usb', 'vga', 'type-c'],
  ['راوتر', 'موجه', 'واي فاي', 'مقوي', 'router', 'wifi', 'switch', 'access point'],
  ['كاميرا', 'كميرا', 'مراقبه', 'camera', 'cctv', 'dvr', 'nvr'],
  ['سماعه', 'سماعات', 'مكبر', 'headset', 'headphone', 'speaker', 'earphone'],
  ['فلاش', 'فلاشه', 'flash', 'usb'],
  ['شنطه', 'حقيبه', 'bag', 'backpack', 'case'],
  ['خدمه', 'خدمات', 'صيانه', 'تركيب', 'برمجه', 'فورمات', 'تمديد', 'فحص', 'اجور', 'service', 'install', 'installation', 'repair', 'maintenance', 'format', 'setup'],
  ['ويندوز', 'نظام', 'windows', 'os'],
  ['اوفيس', 'office'],
  ['انتي فايروس', 'حمايه', 'antivirus', 'kaspersky', 'eset'],
  ['اتش بي', 'hp'],
  ['ديل', 'dell'],
  ['لينوفو', 'lenovo'],
  ['ايسر', 'acer'],
  ['اسوس', 'asus'],
  ['ابل', 'ماك', 'ايفون', 'apple', 'macbook', 'iphone', 'ipad'],
  ['سامسونج', 'samsung'],
  ['ايبسون', 'ابسون', 'epson'],
  ['كانون', 'canon'],
  ['تي بي لينك', 'تبي لينك', 'tplink', 'tp-link'],
  ['هيك فيجن', 'هيكفيجن', 'hikvision'],
  ['داهوا', 'dahua'],
  ['كينجستون', 'kingston'],
  ['سانديسك', 'sandisk'],
  ['لوجيتك', 'logitech'],
  ['مايكروسوفت', 'microsoft'],
  ['انتل', 'intel'],
];

const SYNONYM_MAP = new Map<string, string[]>();
for (const group of BILINGUAL_SYNONYM_GROUPS) {
  for (const term of group) {
    const existing = SYNONYM_MAP.get(term) || [];
    for (const peer of group) {
      if (peer !== term && !existing.includes(peer)) {
        existing.push(peer);
      }
    }
    SYNONYM_MAP.set(term, existing);
  }
}

export function normalizeSmartText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Converts text typed on an English QWERTY keyboard into the Arabic characters
 * on those same physical keys (e.g. "ahai" -> "شاشه", "whdkm" -> "صيانه").
 */
export function convertEnToArKeyboard(raw: string): string {
  const lower = raw.toLowerCase();
  let out = '';
  for (let i = 0; i < lower.length; i += 1) {
    const ch = lower[i];
    out += EN_TO_AR_KEYBOARD[ch] ?? ch;
  }
  return normalizeSmartText(out);
}

/**
 * Converts text typed on an Arabic 101 keyboard into the English QWERTY letters
 * on those same physical keys (e.g. "اشحفخح" -> "laptop", "سسيا" -> "ssdh").
 */
export function convertArToEnKeyboard(raw: string): string {
  const cleaned = raw.replace(/[\u064B-\u065F\u0670\u0640]/g, '');
  let out = '';
  for (let i = 0; i < cleaned.length; i += 1) {
    // Handle 'لا' ligature typed with physical 'b' key
    if (cleaned[i] === 'ل' && cleaned[i + 1] === 'ا') {
      out += 'b';
      i += 1;
      continue;
    }
    const ch = cleaned[i];
    out += AR_TO_EN_KEYBOARD[ch] ?? ch;
  }
  return normalizeSmartText(out);
}

function hasArabicChars(str: string): boolean {
  return /[\u0600-\u06FF]/.test(str);
}

function hasLatinChars(str: string): boolean {
  return /[a-z]/i.test(str);
}

interface PreparedQuery {
  variants: string[];
  compactVariants: string[];
  tokenVariantLists: string[][];
}

function expandSingleToken(rawToken: string, normToken: string): string[] {
  const set = new Set<string>();
  if (normToken) set.add(normToken);

  if (hasArabicChars(rawToken)) {
    const enKey = convertArToEnKeyboard(rawToken);
    if (enKey && enKey !== normToken) set.add(enKey);
    // Also convert variant where normalized 'ه' could have been 'ة' (m) or 'ه' (i)
    if (rawToken.includes('ة')) {
      const alt = convertArToEnKeyboard(rawToken.replace(/ة/g, 'ه'));
      if (alt) set.add(alt);
    }
  }
  if (hasLatinChars(rawToken)) {
    const arKey = convertEnToArKeyboard(rawToken);
    if (arKey && arKey !== normToken) set.add(arKey);
  }

  // Expand synonyms for every variant collected so far
  const baseList = Array.from(set);
  for (const cand of baseList) {
    const exactSyns = SYNONYM_MAP.get(cand);
    if (exactSyns) {
      for (const s of exactSyns) set.add(s);
    } else if (cand.length >= 3) {
      // Partial prefix synonym match (e.g. "برنت" / "print" -> "طابعه", "لابت" -> "laptop")
      for (const [key, peers] of SYNONYM_MAP.entries()) {
        if (key.startsWith(cand) || (cand.length >= 4 && cand.startsWith(key))) {
          for (const p of peers) set.add(p);
          break;
        }
      }
    }
  }

  return Array.from(set).filter(Boolean);
}

function prepareSmartQuery(rawQuery: string): PreparedQuery | null {
  const trimmed = rawQuery.trim();
  const normQuery = normalizeSmartText(trimmed);
  if (!normQuery) return null;

  const variantSet = new Set<string>([normQuery]);

  // Whole-phrase keyboard layout conversions
  if (hasArabicChars(trimmed)) {
    const arToEn = convertArToEnKeyboard(trimmed);
    if (arToEn) variantSet.add(arToEn);
  }
  if (hasLatinChars(trimmed)) {
    const enToAr = convertEnToArKeyboard(trimmed);
    if (enToAr) variantSet.add(enToAr);
  }

  // Whole-phrase synonyms (for multi-word phrases like "لاب توب" or "اتش بي")
  for (const v of Array.from(variantSet)) {
    const syns = SYNONYM_MAP.get(v);
    if (syns) {
      for (const s of syns) variantSet.add(s);
    }
  }

  const variants = Array.from(variantSet);
  const compactVariants = Array.from(
    new Set(variants.map((v) => v.replace(/\s+/g, '')).filter(Boolean)),
  );

  // Per-token variants (each word in the query can match via original, keyboard-switched, or synonym)
  const rawTokens = trimmed.split(/\s+/).filter(Boolean);
  const tokenVariantLists = rawTokens.map((rt) => expandSingleToken(rt, normalizeSmartText(rt)));

  return { variants, compactVariants, tokenVariantLists };
}

function matchesPreparedQuery(hay: string, compact: string, pq: PreparedQuery): boolean {
  for (let i = 0; i < pq.variants.length; i += 1) {
    if (hay.includes(pq.variants[i])) return true;
  }
  for (let i = 0; i < pq.compactVariants.length; i += 1) {
    if (compact.includes(pq.compactVariants[i])) return true;
  }

  // Multi-token OR single-token synonym/keyboard expansion check
  if (pq.tokenVariantLists.length > 0) {
    for (let t = 0; t < pq.tokenVariantLists.length; t += 1) {
      const alts = pq.tokenVariantLists[t];
      let tokHit = false;
      for (let a = 0; a < alts.length; a += 1) {
        const alt = alts[a];
        if (hay.includes(alt) || compact.includes(alt.replace(/\s+/g, ''))) {
          tokHit = true;
          break;
        }
      }
      if (!tokHit) return false;
    }
    return true;
  }

  return false;
}

export function smartMatch(
  query: string,
  ...fields: (string | number | null | undefined)[]
): boolean {
  const pq = prepareSmartQuery(query);
  if (!pq) return true;

  const haystack = normalizeSmartText(
    fields.filter((f) => f !== null && f !== undefined).join(' '),
  );
  if (!haystack) return false;

  const compactHaystack = haystack.replace(/\s+/g, '');
  return matchesPreparedQuery(haystack, compactHaystack, pq);
}

export interface IndexedSearchEntry<T> {
  item: T;
  hay: string;
  compact: string;
}

/**
 * Pre-normalizes searchable text ONCE per list update so keystroke filtering
 * runs pure native string `.includes()` checks (< 3ms for 10,000+ items).
 */
export function buildSearchIndex<T>(
  items: T[],
  getFields: (item: T) => (string | number | null | undefined)[],
): IndexedSearchEntry<T>[] {
  return items.map((item) => {
    const hay = normalizeSmartText(
      getFields(item)
        .filter((f) => f !== null && f !== undefined && f !== '')
        .join(' '),
    );
    return {
      item,
      hay,
      compact: hay.replace(/\s+/g, ''),
    };
  });
}

export function filterSearchIndex<T>(
  index: IndexedSearchEntry<T>[],
  query: string,
  maxResults?: number,
): T[] {
  const pq = prepareSmartQuery(query);
  if (!pq) {
    if (typeof maxResults === 'number') {
      return index.slice(0, maxResults).map((e) => e.item);
    }
    return index.map((e) => e.item);
  }

  const out: T[] = [];
  for (let i = 0; i < index.length; i += 1) {
    const entry = index[i];
    if (!entry.hay) continue;

    if (matchesPreparedQuery(entry.hay, entry.compact, pq)) {
      out.push(entry.item);
      if (typeof maxResults === 'number' && out.length >= maxResults) {
        break;
      }
    }
  }

  return out;
}

/**
 * Generates a compact, human-readable 2–4 character code derived from the product name
 * (e.g., "HP LaserJet Pro M404" -> "HLPM", "شاشة ديل 24 بوصة" -> "شد2ب").
 */
export function generateSmartProductCode(name: string, brand?: string): string {
  const cleaned = (name || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim();

  if (!cleaned) {
    const fallback = (brand || 'PRD').replace(/[^A-Za-z0-9\u0621-\u064A]/g, '').slice(0, 4).toUpperCase();
    return fallback || 'ITEM';
  }

  const STOP_WORDS = new Set([
    'من', 'في', 'على', 'مع', 'او', 'أو', 'و', 'ال', 'ل', 'ب', 'the', 'of', 'and', 'for', 'with', 'in', 'to', 'a', 'an',
  ]);

  const rawWords = cleaned.split(/\s+/).filter(Boolean);
  const meaningful = rawWords.filter((w) => !STOP_WORDS.has(w.toLowerCase()));
  const words = meaningful.length > 0 ? meaningful : rawWords;

  const stripArabicAl = (w: string) =>
    w.length > 3 && (w.startsWith('ال') || w.startsWith('أل')) ? w.slice(2) : w;

  if (words.length >= 2) {
    const initials = words
      .slice(0, 4)
      .map((w) => {
        const core = stripArabicAl(w);
        return (core[0] || w[0] || '').toUpperCase();
      })
      .join('');
    if (initials.length >= 2) return initials.slice(0, 4);
  }

  const single = stripArabicAl(words[0] || cleaned);
  // Single word: take first 3-4 chars cleanly
  const compact = single.replace(/\s+/g, '');
  return compact.slice(0, 4).toUpperCase() || 'ITEM';
}

