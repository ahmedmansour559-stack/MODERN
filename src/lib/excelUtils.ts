import * as XLSX from 'xlsx';
import { classifyProductNature } from '../data/catalog';
import type { ProductCategory } from '../types';

export interface ImportedProductRow {
  name: string;
  brand: string;
  category: ProductCategory;
  price: number;
  costPrice: number;
  stockQty: number;
  warranty: string;
  specs: string;
}

export interface ImportedPartyRow {
  name: string;
  phone: string;
  company: string;
  email: string;
  address: string;
  openingBalance: number;
}

export type ProductFieldKey =
  | 'name'
  | 'brand'
  | 'category'
  | 'price'
  | 'costPrice'
  | 'stockQty'
  | 'warranty'
  | 'specs';

export type PartyFieldKey =
  | 'name'
  | 'phone'
  | 'company'
  | 'email'
  | 'address'
  | 'openingBalance'
  | 'debit'
  | 'credit';

export interface SheetRowEntry {
  rowNumber: number; // 1-based Excel row number
  cells: string[];
}

export interface ParsedSheetData {
  name: string;
  rows: SheetRowEntry[];
  colCount: number;
}

export interface LoadedExcelWorkbook {
  fileName: string;
  sheets: ParsedSheetData[];
}

export interface SkippedExcelRow {
  sheet: string;
  rowNumber: number;
  reason: string;
  preview: string;
}

export interface ExcelExtractionResult<T, K extends string> {
  rows: T[];
  totalNonEmptyRows: number;
  skippedRows: SkippedExcelRow[];
  headerRowIdx: number; // 0-based index into sheet.rows, or -1 if headerless
  colMap: Partial<Record<K, number>>;
  sheetsProcessed: number;
}

export interface ExcelExtractOverride<K extends string> {
  sheetMode?: 'all' | number;
  headerRowIdx?: number; // -1 means no header row (start from row 0)
  colMap?: Partial<Record<K, number>>;
  includeAllNonEmpty?: boolean;
}

function toWesternDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

function cleanCell(val: unknown): string {
  if (val === undefined || val === null) return '';
  return String(val)
    .replace(/[\uFEFF\u200B-\u200F\u202A-\u202E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeHeader(raw: string): string {
  return toWesternDigits(cleanCell(raw))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/[_\-/:*().[\]#،,|\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatNumericCell(n: number): string {
  if (!Number.isFinite(n)) return '';
  if (Number.isInteger(n)) {
    // Avoid scientific notation for integers up to 15 digits (e.g. phone numbers / barcodes)
    return n.toFixed(0);
  }
  return String(Number(n.toFixed(6)));
}

function extractCellText(cell: XLSX.CellObject | undefined): string {
  if (!cell) return '';
  if (cell.t === 'n' && typeof cell.v === 'number') {
    // Never return Excel's "###" narrow-column placeholder or scientific notation for phones
    return cleanCell(formatNumericCell(cell.v));
  }
  if (cell.t === 'd') {
    return cleanCell(cell.w ?? cell.v);
  }
  if (cell.t === 'b') {
    return cell.v ? 'true' : 'false';
  }
  if (cell.t === 'e') {
    return '';
  }
  const rawVal = cell.v !== undefined && cell.v !== null ? cell.v : cell.w;
  const cleaned = cleanCell(rawVal);
  if (cleaned && /^#+$/.test(cleaned) && cell.v !== undefined) {
    return cleanCell(cell.v);
  }
  return cleaned;
}

function parseNum(raw: string, fallback = 0): number {
  if (!raw) return fallback;
  let western = toWesternDigits(raw).trim();
  const isParenNegative = /^\(.*\)$/.test(western);
  const unwrapped = western.replace(/[()]/g, '').trim();
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(unwrapped)) {
    western = unwrapped.replace(/,/g, '');
  } else if (/^-?\d+,\d{1,3}$/.test(unwrapped)) {
    western = unwrapped.replace(',', '.');
  } else {
    western = unwrapped;
  }
  const cleaned = western.replace(/[^\d.-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return fallback;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return fallback;
  return isParenNegative ? -Math.abs(n) : n;
}

function cleanPhone(raw: string): string {
  const s = toWesternDigits(cleanCell(raw));
  if (!s) return '';
  const trimmedFloat = s.replace(/\.0+$/, '');
  return trimmedFloat.slice(0, 24);
}

function looksLikeEmail(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function looksLikePhone(s: string): boolean {
  const w = toWesternDigits(s).trim();
  if (!w) return false;
  if (/[a-zA-Z\u0600-\u06FF]/.test(w)) return false;
  const digits = w.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 && /^[+\d\s().-]+$/.test(w);
}

function hasLetters(s: string): boolean {
  return /[a-zA-Z\u0600-\u06FF]/.test(s);
}

function isPureInteger(s: string): boolean {
  const w = toWesternDigits(s).trim();
  return /^\d+$/.test(w);
}

function isSummaryOrTotalLabel(raw: string): boolean {
  const norm = normalizeHeader(raw);
  if (!norm) return true;
  const exactSummaries = new Set([
    'الاجمالي',
    'اجمالي',
    'المجموع',
    'مجموع',
    'الاجمالي العام',
    'المجموع الكلي',
    'اجمالي الرصيد',
    'المجموع العام',
    'الصافي',
    'total',
    'grand total',
    'subtotal',
    'sub total',
    'sum',
    'summary',
  ]);
  return exactSummaries.has(norm);
}

function matchesPhraseSmart(normHeader: string, phrase: string): boolean {
  if (!phrase) return false;
  if (normHeader === phrase) return true;
  // For short single words (<= 4 chars, e.g. "id", "له", "dr", "cr", "رقم", "كود"),
  // require whole-word token match so "له" never matches "الهاتف" and "id" never matches "provider".
  if (!phrase.includes(' ') && phrase.length <= 4) {
    const tokens = normHeader.split(' ');
    return tokens.includes(phrase);
  }
  return normHeader.includes(phrase);
}

async function readWorkbookRaw(file: File): Promise<XLSX.WorkBook> {
  const buffer = await file.arrayBuffer();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'csv' || ext === 'txt') {
    const bytes = new Uint8Array(buffer);
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      try {
        text = new TextDecoder('windows-1256').decode(bytes);
      } catch {
        text = new TextDecoder('utf-8').decode(bytes);
      }
    }
    text = text.replace(/^\uFEFF/, '');
    return XLSX.read(text, { type: 'string', raw: true });
  }
  return XLSX.read(buffer, { type: 'array', cellDates: false });
}

/**
 * Computes the TRUE cell bounds by scanning every cell key in the sheet rather than
 * trusting sheet['!ref'], because many Arabic ERP/accounting exports write a truncated !ref.
 */
function sheetToRowEntries(sheet: XLSX.WorkSheet): { rows: SheetRowEntry[]; colCount: number } {
  let minR = Number.POSITIVE_INFINITY;
  let minC = Number.POSITIVE_INFINITY;
  let maxR = -1;
  let maxC = -1;

  if (sheet['!ref']) {
    try {
      const refRange = XLSX.utils.decode_range(sheet['!ref']);
      minR = Math.min(minR, refRange.s.r);
      minC = Math.min(minC, refRange.s.c);
      maxR = Math.max(maxR, refRange.e.r);
      maxC = Math.max(maxC, refRange.e.c);
    } catch {
      // ignore invalid !ref
    }
  }

  for (const key of Object.keys(sheet)) {
    if (key.startsWith('!')) continue;
    if (!/^[A-Z]+[0-9]+$/i.test(key)) continue;
    try {
      const pos = XLSX.utils.decode_cell(key);
      if (pos.r < minR) minR = pos.r;
      if (pos.c < minC) minC = pos.c;
      if (pos.r > maxR) maxR = pos.r;
      if (pos.c > maxC) maxC = pos.c;
    } catch {
      // ignore non-cell key
    }
  }

  if (maxR < 0 || maxC < 0 || !Number.isFinite(minR) || !Number.isFinite(minC)) {
    return { rows: [], colCount: 0 };
  }

  // Cap pathological empty-formatting columns at 60 while keeping all rows
  const safeMaxC = Math.min(maxC, minC + 59);
  const colCount = safeMaxC - minC + 1;
  const rows: SheetRowEntry[] = [];

  for (let r = minR; r <= maxR; r++) {
    const cells: string[] = new Array(colCount).fill('');
    let hasAny = false;
    for (let c = minC; c <= safeMaxC; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const text = extractCellText(sheet[addr] as XLSX.CellObject | undefined);
      if (text) {
        cells[c - minC] = text;
        hasAny = true;
      }
    }
    if (hasAny) {
      rows.push({ rowNumber: r + 1, cells });
    }
  }

  // Trim trailing completely-empty columns across all rows
  let usedMaxCol = 0;
  for (const row of rows) {
    for (let c = row.cells.length - 1; c >= 0; c--) {
      if (row.cells[c]) {
        if (c + 1 > usedMaxCol) usedMaxCol = c + 1;
        break;
      }
    }
  }
  const finalColCount = Math.max(1, usedMaxCol);
  for (const row of rows) {
    if (row.cells.length > finalColCount) {
      row.cells = row.cells.slice(0, finalColCount);
    }
  }

  return { rows, colCount: finalColCount };
}

export async function loadExcelWorkbook(file: File): Promise<LoadedExcelWorkbook> {
  const wb = await readWorkbookRaw(file);
  const sheets: ParsedSheetData[] = [];
  for (const name of wb.SheetNames) {
    const sheet = wb.Sheets[name];
    if (!sheet) continue;
    const { rows, colCount } = sheetToRowEntries(sheet);
    if (rows.length > 0) {
      sheets.push({ name, rows, colCount });
    }
  }
  return { fileName: file.name, sheets };
}

export function excelColLetter(colIndex: number): string {
  let n = colIndex + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

interface FieldSpec {
  exact: string[];
  contains: string[];
  exclude?: string[];
}

function isDataLikeCell(raw: string): boolean {
  if (!raw) return false;
  if (raw.length > 55) return true;
  if (looksLikeEmail(raw) || looksLikePhone(raw)) return true;
  // Decimals, negative amounts, or large numbers (> 9999) are data values; small integers (e.g., year 2025 or col numbers 1, 2) may appear in headers
  const w = toWesternDigits(raw).trim();
  if (!hasLetters(w) && /^[(\s-]*\d[\d,.\s)]*$/.test(w)) {
    const cleaned = w.replace(/[^\d.-]/g, '');
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return false;
    if (cleaned.includes('.') || n < 0 || n > 9999) return true;
  }
  return false;
}

function scoreHeaderMatch(rawCell: string, spec: FieldSpec): number {
  if (!rawCell || isDataLikeCell(rawCell)) return 0;
  const normHeader = normalizeHeader(rawCell);
  if (!normHeader) return 0;

  // Exact match always wins before excludes
  if (spec.exact.includes(normHeader)) return 100;

  // Header cells shouldn't be long sentences
  const wordCount = normHeader.split(' ').length;
  if (normHeader.length > 40 || wordCount > 6) return 0;

  if (spec.exclude?.some((ex) => matchesPhraseSmart(normHeader, ex))) {
    return 0;
  }

  for (const phrase of spec.contains) {
    if (normHeader === phrase) return 95;
    if (matchesPhraseSmart(normHeader, phrase)) {
      return 70 + Math.min(20, phrase.length);
    }
  }
  return 0;
}

function detectHeaderMapping<K extends string>(
  rows: SheetRowEntry[],
  specs: Record<K, FieldSpec>,
): { headerRowIdx: number; colMap: Partial<Record<K, number>>; matchedCount: number } {
  const maxScan = Math.min(rows.length, 30);
  let bestRowIdx = -1;
  let bestMap: Partial<Record<K, number>> = {};
  let bestScore = 0;
  let bestCount = 0;
  let bestExactCount = 0;

  const keys = Object.keys(specs) as K[];

  for (let r = 0; r < maxScan; r++) {
    const row = rows[r]?.cells;
    if (!row || row.every((c) => !c)) continue;

    // Count how many cells in this row look like actual data (phones, emails, large/decimal numbers, long text)
    let dataLikeCount = 0;
    let nonEmptyCount = 0;
    for (const c of row) {
      if (!c) continue;
      nonEmptyCount++;
      if (isDataLikeCell(c)) dataLikeCount++;
    }

    const usedCols = new Set<number>();
    const currentMap: Partial<Record<K, number>> = {};
    let rowScore = 0;
    let count = 0;
    let exactCount = 0;

    for (const field of keys) {
      let bestCol = -1;
      let bestColScore = 0;
      for (let c = 0; c < row.length; c++) {
        if (usedCols.has(c)) continue;
        const sc = scoreHeaderMatch(row[c], specs[field]);
        if (sc > bestColScore) {
          bestColScore = sc;
          bestCol = c;
        }
      }
      if (bestCol !== -1 && bestColScore > 0) {
        currentMap[field] = bestCol;
        usedCols.add(bestCol);
        rowScore += bestColScore;
        count += 1;
        if (bestColScore >= 95) exactCount += 1;
      }
    }

    if (count === 0) continue;
    // Reject data rows that accidentally contain 1 header-like word alongside 2+ data values
    if (dataLikeCount >= 2 && count < 2) continue;
    // Reject weak single-match rows that also have a data cell or look like a customer/item row
    if (count === 1 && (dataLikeCount > 0 || exactCount === 0)) continue;
    // Reject single-column title banner when later rows have more columns (unless single-col file)
    if (count === 1 && nonEmptyCount === 1 && rows.length > r + 1) {
      const nextNonEmpty = rows[r + 1].cells.filter(Boolean).length;
      if (nextNonEmpty >= 2) continue;
    }

    // Strongly prefer earlier clean header rows; only override if strictly more fields matched
    // (or equal fields with significantly higher exact header score)
    const isStrictlyBetter =
      count > bestCount ||
      (count === bestCount && exactCount > bestExactCount) ||
      (count === bestCount && exactCount === bestExactCount && rowScore > bestScore + 15);

    if (isStrictlyBetter) {
      bestRowIdx = r;
      bestMap = currentMap;
      bestScore = rowScore;
      bestCount = count;
      bestExactCount = exactCount;
    }
  }

  return { headerRowIdx: bestRowIdx, colMap: bestMap, matchedCount: bestCount };
}

function isSerialColumn(grid: string[][], colIdx: number): boolean {
  let numericCount = 0;
  let seqCount = 0;
  let prev: number | null = null;
  const sampleLimit = Math.min(grid.length, 30);
  for (let r = 0; r < sampleLimit; r++) {
    const val = grid[r]?.[colIdx] ?? '';
    if (!val) continue;
    const w = toWesternDigits(val).trim();
    if (!/^\d{1,5}$/.test(w)) return false;
    const n = Number(w);
    numericCount++;
    if (prev !== null && n === prev + 1) seqCount++;
    prev = n;
  }
  return numericCount >= 2 && seqCount >= Math.max(1, numericCount - 2);
}

const PRODUCT_SPECS: Record<ProductFieldKey, FieldSpec> = {
  name: {
    exact: [
      'اسم الصنف',
      'الصنف',
      'اسم المنتج',
      'المنتج',
      'اسم الماده',
      'الماده',
      'اسم السلعه',
      'السلعه',
      'اسم البضاعه',
      'البضاعه',
      'اسم الجهاز',
      'الجهاز',
      'اسم القطعه',
      'القطعه',
      'الاسم',
      'البيان',
      'اسم الصنف عربي',
      'اسم الصنف انجليزي',
      'اسم الصنف العربي',
      'اسم الصنف الانجليزي',
      'وصف الصنف',
      'بيان الصنف',
      'name',
      'product',
      'product name',
      'item',
      'item name',
      'item description',
      'product description',
      'part name',
      'article',
      'title',
    ],
    contains: [
      'اسم الصنف',
      'اسم المنتج',
      'اسم الماده',
      'اسم السلعه',
      'اسم البضاعه',
      'اسم الجهاز',
      'وصف الصنف',
      'بيان الصنف',
      'الصنف',
      'المنتج',
      'الماده',
      'السلعه',
      'product name',
      'item name',
      'item description',
      'part name',
      'item',
      'product',
      'البيان',
    ],
    exclude: [
      'كود الصنف',
      'رقم الصنف',
      'باركود',
      'سعر',
      'تكلفه',
      'كميه',
      'مخزون',
      'رصيد',
      'ضمان',
      'فئه الصنف',
      'تصنيف الصنف',
      'مجموعه الصنف',
      'ماركه',
      'code',
      'barcode',
      'sku',
      'price',
      'cost',
      'qty',
      'quantity',
      'stock',
      'category',
      'brand',
      'رقم',
      'كود',
    ],
  },
  price: {
    exact: [
      'السعر',
      'سعر البيع',
      'سعر',
      'سعر الوحده',
      'سعر المفرد',
      'سعر القطعه',
      'سعر المستهلك',
      'سعر البيع ر ع',
      'القيمه',
      'price',
      'sell price',
      'sale price',
      'selling price',
      'unit price',
      'retail price',
      'retail',
      'rate',
      'mrp',
    ],
    contains: ['سعر البيع', 'سعر الوحده', 'سعر المفرد', 'السعر', 'سعر', 'sell price', 'sale price', 'unit price', 'price', 'rate'],
    exclude: ['التكلفه', 'تكلفه', 'الشراء', 'شراء', 'الجمله', 'cost', 'purchase', 'buy'],
  },
  costPrice: {
    exact: [
      'التكلفه',
      'تكلفه',
      'سعر الشراء',
      'سعر التكلفه',
      'تكلفه الوحده',
      'متوسط التكلفه',
      'سعر الجمله',
      'cost',
      'cost price',
      'unit cost',
      'avg cost',
      'purchase price',
      'buy price',
      'buying price',
    ],
    contains: ['التكلفه', 'تكلفه', 'الشراء', 'شراء', 'cost', 'purchase', 'buying'],
  },
  stockQty: {
    exact: [
      'الكميه',
      'كميه',
      'الكميه المتوفره',
      'المخزون',
      'مخزون',
      'الرصيد',
      'رصيد',
      'الرصيد الحالي',
      'رصيد المخزون',
      'العدد',
      'عدد',
      'المتوفر',
      'المتاح',
      'الجرد',
      'الباقي',
      'qty',
      'quantity',
      'stock',
      'on hand',
      'available',
      'balance',
      'closing stock',
      'current stock',
      'in stock',
      'count',
      'units',
    ],
    contains: ['الكميه', 'كميه', 'المخزون', 'مخزون', 'المتوفر', 'رصيد', 'quantity', 'qty', 'stock', 'on hand', 'available'],
  },
  brand: {
    exact: [
      'الماركه',
      'ماركه',
      'الشركه',
      'الشركه المصنعه',
      'العلامه التجاريه',
      'العلامه',
      'المصنع',
      'brand',
      'manufacturer',
      'make',
    ],
    contains: ['الماركه', 'ماركه', 'العلامه', 'المصنع', 'brand', 'manufacturer'],
  },
  category: {
    exact: [
      'الفئه',
      'فئه',
      'التصنيف',
      'تصنيف',
      'القسم',
      'قسم',
      'المجموعه',
      'مجموعه',
      'النوع',
      'نوع',
      'category',
      'group',
      'type',
      'department',
    ],
    contains: ['الفئه', 'التصنيف', 'القسم', 'المجموعه', 'category', 'department'],
  },
  warranty: {
    exact: ['الضمان', 'ضمان', 'فتره الضمان', 'مده الضمان', 'warranty', 'guarantee'],
    contains: ['الضمان', 'ضمان', 'warranty', 'guarantee'],
  },
  specs: {
    exact: [
      'المواصفات',
      'مواصفات',
      'الوصف',
      'وصف',
      'التفاصيل',
      'ملاحظات',
      'الموديل',
      'specs',
      'specifications',
      'description',
      'details',
      'notes',
      'model',
    ],
    contains: ['المواصفات', 'الوصف', 'التفاصيل', 'description', 'specs', 'specifications'],
  },
};

function inferHeaderlessProductMapping(
  grid: string[][],
): Partial<Record<ProductFieldKey, number>> {
  const maxCols = grid.reduce((m, r) => Math.max(m, r.length), 0);
  if (maxCols === 0) return {};

  const sample = grid.slice(0, Math.min(grid.length, 60));
  const stats = Array.from({ length: maxCols }, (_, col) => {
    let nonEmpty = 0;
    let textCells = 0;
    let totalTextLen = 0;
    let numberCells = 0;
    let intCells = 0;

    for (const row of sample) {
      const val = row[col] ?? '';
      if (!val) continue;
      nonEmpty++;
      if (hasLetters(val) && val.length >= 2) {
        textCells++;
        totalTextLen += val.length;
      } else {
        const n = parseNum(val, Number.NaN);
        if (Number.isFinite(n)) {
          numberCells++;
          if (Number.isInteger(n)) intCells++;
        }
      }
    }

    return {
      col,
      nonEmpty,
      textCells,
      avgTextLen: textCells > 0 ? totalTextLen / textCells : 0,
      numberCells,
      intCells,
      isSerial: isSerialColumn(sample, col),
    };
  });

  const colMap: Partial<Record<ProductFieldKey, number>> = {};
  const used = new Set<number>();

  // Pick the column with the most descriptive text (avoiding short SKU/code columns when a longer name column exists)
  const textCandidates = stats
    .filter((s) => !s.isSerial && s.textCells > 0 && s.textCells >= s.nonEmpty * 0.35)
    .sort((a, b) => b.textCells * Math.min(30, b.avgTextLen) - a.textCells * Math.min(30, a.avgTextLen));

  const nameCol = textCandidates[0] ?? stats.find((s) => !s.isSerial && s.nonEmpty > 0);
  if (nameCol) {
    colMap.name = nameCol.col;
    used.add(nameCol.col);
  }

  const numCols = stats.filter(
    (s) => !used.has(s.col) && !s.isSerial && s.numberCells > 0 && s.numberCells >= s.nonEmpty * 0.35,
  );
  if (numCols.length >= 1) {
    colMap.price = numCols[0].col;
    used.add(numCols[0].col);
  }
  if (numCols.length >= 2) {
    colMap.stockQty = numCols[1].col;
    used.add(numCols[1].col);
  }

  return colMap;
}

function findFallbackTextInRow(
  cells: string[],
  preferredCols: (number | undefined)[],
  skipCols: Set<number>,
): string {
  for (const col of preferredCols) {
    if (col === undefined) continue;
    const val = cells[col] ?? '';
    if (val && hasLetters(val) && !looksLikeEmail(val) && !looksLikePhone(val) && !isSummaryOrTotalLabel(val)) {
      return val;
    }
  }
  for (let c = 0; c < cells.length; c++) {
    if (skipCols.has(c)) continue;
    const val = cells[c] ?? '';
    if (
      val &&
      val.length >= 2 &&
      hasLetters(val) &&
      !looksLikeEmail(val) &&
      !looksLikePhone(val) &&
      !isSummaryOrTotalLabel(val)
    ) {
      return val;
    }
  }
  return '';
}

export function extractProductsFromWorkbook(
  wb: LoadedExcelWorkbook,
  override?: ExcelExtractOverride<ProductFieldKey>,
): ExcelExtractionResult<ImportedProductRow, ProductFieldKey> {
  const out: ImportedProductRow[] = [];
  const skippedRows: SkippedExcelRow[] = [];
  let totalNonEmptyRows = 0;
  let primaryHeaderRowIdx = -1;
  let primaryColMap: Partial<Record<ProductFieldKey, number>> = {};
  let sheetsProcessed = 0;

  const targetSheets =
    typeof override?.sheetMode === 'number'
      ? wb.sheets[override.sheetMode]
        ? [wb.sheets[override.sheetMode]]
        : []
      : wb.sheets;

  targetSheets.forEach((sheet, idx) => {
    if (sheet.rows.length === 0) return;
    sheetsProcessed += 1;

    let headerRowIdx: number;
    let colMap: Partial<Record<ProductFieldKey, number>>;

    if (override?.headerRowIdx !== undefined || override?.colMap !== undefined) {
      const detected = detectHeaderMapping(sheet.rows, PRODUCT_SPECS);
      headerRowIdx =
        override.headerRowIdx !== undefined ? override.headerRowIdx : detected.headerRowIdx;
      colMap = override.colMap ? { ...override.colMap } : { ...detected.colMap };
    } else {
      const detected = detectHeaderMapping(sheet.rows, PRODUCT_SPECS);
      headerRowIdx = detected.headerRowIdx;
      colMap = detected.colMap;

      if (detected.matchedCount === 0 || colMap.name === undefined) {
        const dataSlice = (headerRowIdx >= 0 ? sheet.rows.slice(headerRowIdx + 1) : sheet.rows).map(
          (r) => r.cells,
        );
        const inferred = inferHeaderlessProductMapping(dataSlice);
        if (inferred.name !== undefined) {
          colMap = { ...inferred, ...colMap, name: colMap.name ?? inferred.name };
          if (detected.matchedCount === 0) {
            headerRowIdx = -1;
          }
        }
      }
    }

    if (idx === 0) {
      primaryHeaderRowIdx = headerRowIdx;
      primaryColMap = colMap;
    }

    if (colMap.name === undefined) {
      skippedRows.push({
        sheet: sheet.name,
        rowNumber: 1,
        reason: 'لم يتم تحديد عمود اسم الصنف في هذه الورقة',
        preview: sheet.rows[0]?.cells.filter(Boolean).slice(0, 3).join(' | ') || '',
      });
      return;
    }

    const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
    const nameHeaderNorm =
      headerRowIdx >= 0 ? normalizeHeader(sheet.rows[headerRowIdx]?.cells[colMap.name] ?? '') : '';

    const skipFallbackCols = new Set<number>();
    if (colMap.price !== undefined) skipFallbackCols.add(colMap.price);
    if (colMap.costPrice !== undefined) skipFallbackCols.add(colMap.costPrice);
    if (colMap.stockQty !== undefined) skipFallbackCols.add(colMap.stockQty);
    if (colMap.warranty !== undefined) skipFallbackCols.add(colMap.warranty);

    for (let r = startRow; r < sheet.rows.length; r++) {
      const entry = sheet.rows[r];
      const row = entry.cells;
      totalNonEmptyRows += 1;
      const rowPreview = row.filter(Boolean).slice(0, 4).join(' | ').slice(0, 90);

      const primaryName = row[colMap.name] ?? '';
      const brandCell = colMap.brand !== undefined ? row[colMap.brand] ?? '' : '';
      const rawSpecsCell = colMap.specs !== undefined ? row[colMap.specs] ?? '' : '';
      const rawPriceCell = colMap.price !== undefined ? row[colMap.price] ?? '' : '';
      const rawCostCell = colMap.costPrice !== undefined ? row[colMap.costPrice] ?? '' : '';
      const rawStockCell = colMap.stockQty !== undefined ? row[colMap.stockQty] ?? '' : '';

      let name = primaryName;
      if (!name) {
        name = findFallbackTextInRow(row, [colMap.specs, colMap.brand], skipFallbackCols);
      }

      if (!name) {
        skippedRows.push({
          sheet: sheet.name,
          rowNumber: entry.rowNumber,
          reason: 'اسم الصنف فارغ في هذا الصف',
          preview: rowPreview,
        });
        continue;
      }

      if (nameHeaderNorm && normalizeHeader(name) === nameHeaderNorm) {
        skippedRows.push({
          sheet: sheet.name,
          rowNumber: entry.rowNumber,
          reason: 'صف عنوان مكرر',
          preview: rowPreview,
        });
        continue;
      }

      if (isSummaryOrTotalLabel(name)) {
        skippedRows.push({
          sheet: sheet.name,
          rowNumber: entry.rowNumber,
          reason: 'صف إجمالي / ملخص',
          preview: rowPreview,
        });
        continue;
      }

      const hasOtherData = Boolean(rawPriceCell || rawCostCell || rawStockCell || brandCell || rawSpecsCell);

      // Keep numeric-only model names like ink "650" / "901" if the row has price/stock/brand/specs!
      if (isPureInteger(name) && !hasOtherData) {
        skippedRows.push({
          sheet: sheet.name,
          rowNumber: entry.rowNumber,
          reason: 'رقم تسلسلي فقط بدون بيانات صنف',
          preview: rowPreview,
        });
        continue;
      }

      if (name.length < 2) {
        if (brandCell && brandCell.length >= 2) {
          name = `${brandCell} ${name}`;
        } else if (override?.includeAllNonEmpty !== false && hasOtherData) {
          name = `صنف ${name}`;
        } else {
          skippedRows.push({
            sheet: sheet.name,
            rowNumber: entry.rowNumber,
            reason: 'اسم الصنف أقصر من حرفين',
            preview: rowPreview,
          });
          continue;
        }
      }

      const price = Math.max(0, parseNum(rawPriceCell, 0));
      const costPrice = Math.max(0, parseNum(rawCostCell, 0));
      const stockQty = Math.max(0, Math.trunc(parseNum(rawStockCell, rawStockCell === '' ? 1 : 0)));
      const brand = brandCell || 'متنوع';
      const warranty =
        (colMap.warranty !== undefined ? row[colMap.warranty] : '') || 'ضمان سنة كاملة';
      const specs = rawSpecsCell.length >= 2 ? rawSpecsCell : `${brand} — ${name}`;
      const explicitCategory = colMap.category !== undefined ? row[colMap.category] ?? '' : '';
      const category = classifyProductNature(name, specs, brand, explicitCategory);

      out.push({
        name: name.slice(0, 120),
        brand: brand.slice(0, 60),
        category,
        price: Math.min(50000, price),
        costPrice: Math.min(50000, costPrice),
        stockQty: Math.min(9999, stockQty),
        warranty: warranty.slice(0, 80),
        specs: specs.slice(0, 400),
      });
    }
  });

  return {
    rows: out,
    totalNonEmptyRows,
    skippedRows,
    headerRowIdx: primaryHeaderRowIdx,
    colMap: primaryColMap,
    sheetsProcessed,
  };
}

export async function parseProductsExcel(file: File): Promise<ImportedProductRow[]> {
  const wb = await loadExcelWorkbook(file);
  return extractProductsFromWorkbook(wb).rows;
}

const PARTY_SPECS: Record<PartyFieldKey, FieldSpec> = {
  name: {
    exact: [
      'الاسم',
      'اسم',
      'اسم العميل',
      'العميل',
      'اسم الزبون',
      'الزبون',
      'اسم المورد',
      'المورد',
      'اسم الحساب',
      'الحساب',
      'اسم الحساب العربي',
      'اسم الحساب الانجليزي',
      'الاسم العربي',
      'الاسم الانجليزي',
      'الاسم الكامل',
      'الاسم التجاري',
      'الاسم الثلاثي',
      'صاحب الحساب',
      'اسم الجهه',
      'اسم الشخص',
      'اسم المشتري',
      'المشتري',
      'العملاء',
      'الموردين',
      'الموردون',
      'الطرف',
      'البيان',
      'name',
      'full name',
      'display name',
      'customer',
      'customer name',
      'client',
      'client name',
      'supplier',
      'supplier name',
      'vendor',
      'vendor name',
      'account',
      'account name',
      'ledger',
      'ledger name',
      'particulars',
      'party',
      'party name',
      'contact',
      'contact name',
      'arabic name',
      'english name',
    ],
    contains: [
      'اسم العميل',
      'اسم الزبون',
      'اسم المورد',
      'اسم الحساب',
      'اسم الجهه',
      'اسم الشخص',
      'العميل',
      'الزبون',
      'المورد',
      'الاسم',
      'customer name',
      'client name',
      'supplier name',
      'vendor name',
      'account name',
      'ledger name',
      'party name',
      'full name',
      'customer',
      'client',
      'supplier',
      'vendor',
      'name',
    ],
    exclude: [
      'رقم العميل',
      'كود العميل',
      'رقم الحساب',
      'كود الحساب',
      'رقم المورد',
      'كود المورد',
      'رقم الهاتف',
      'اسم الشركه',
      'اسم المؤسسه',
      'هاتف',
      'جوال',
      'تليفون',
      'تلفون',
      'موبايل',
      'بريد',
      'ايميل',
      'عنوان',
      'رصيد',
      'مديونيه',
      'customer id',
      'client id',
      'supplier id',
      'vendor id',
      'account no',
      'account number',
      'account code',
      'company name',
      'phone',
      'mobile',
      'email',
      'address',
      'balance',
      'code',
      'id',
      'رقم',
      'كود',
    ],
  },
  phone: {
    exact: [
      'الهاتف',
      'هاتف',
      'رقم الهاتف',
      'التليفون',
      'تليفون',
      'التلفون',
      'تلفون',
      'رقم التليفون',
      'رقم التلفون',
      'الجوال',
      'جوال',
      'رقم الجوال',
      'الموبايل',
      'موبايل',
      'رقم الموبايل',
      'النقال',
      'نقال',
      'رقم النقال',
      'واتساب',
      'واتس اب',
      'رقم التواصل',
      'التواصل',
      'الاتصال',
      'رقم الاتصال',
      'phone',
      'phone number',
      'phone no',
      'mobile',
      'mobile number',
      'mobile no',
      'tel',
      'telephone',
      'whatsapp',
      'contact number',
      'contact no',
      'cell',
    ],
    contains: [
      'هاتف',
      'جوال',
      'تليفون',
      'تلفون',
      'موبايل',
      'نقال',
      'واتس',
      'التواصل',
      'الاتصال',
      'phone',
      'mobile',
      'tel',
      'whatsapp',
      'cell',
    ],
  },
  company: {
    exact: [
      'الشركه',
      'شركه',
      'اسم الشركه',
      'المؤسسه',
      'مؤسسه',
      'اسم المؤسسه',
      'الجهه',
      'جهه العمل',
      'النشاط',
      'المكتب',
      'الفرع',
      'company',
      'company name',
      'organization',
      'organisation',
      'org',
      'business',
      'business name',
      'firm',
      'entity',
    ],
    contains: ['الشركه', 'المؤسسه', 'الجهه', 'company', 'organization', 'business', 'firm'],
  },
  email: {
    exact: [
      'الايميل',
      'ايميل',
      'البريد',
      'البريد الالكتروني',
      'بريد الكتروني',
      'email',
      'e mail',
      'mail',
      'email address',
    ],
    contains: ['ايميل', 'البريد', 'بريد', 'email', 'e mail', 'mail'],
  },
  address: {
    exact: [
      'العنوان',
      'عنوان',
      'المدينه',
      'المنطقه',
      'الموقع',
      'الولايه',
      'المحافظه',
      'الدوله',
      'address',
      'location',
      'city',
      'area',
      'region',
      'street',
    ],
    contains: ['العنوان', 'عنوان', 'المدينه', 'المنطقه', 'الموقع', 'الولايه', 'address', 'location', 'city'],
  },
  openingBalance: {
    exact: [
      'الرصيد',
      'رصيد',
      'المديونيه',
      'مديونيه',
      'الرصيد الافتتاحي',
      'رصيد افتتاحي',
      'الرصيد الحالي',
      'رصيد حالي',
      'رصيد سابق',
      'الرصيد السابق',
      'الرصيد الختامي',
      'رصيد اخر المده',
      'رصيد اول المده',
      'صافي المديونيه',
      'اجمالي المديونيه',
      'الذمم',
      'المستحق',
      'المبلغ المستحق',
      'الدين',
      'المتبقي',
      'صافي الرصيد',
      'اجمالي الرصيد',
      'المبلغ',
      'balance',
      'opening balance',
      'current balance',
      'closing balance',
      'net balance',
      'debt',
      'due',
      'total due',
      'amount due',
      'receivable',
      'payable',
      'outstanding',
      'amount',
    ],
    contains: [
      'الرصيد',
      'رصيد',
      'المديونيه',
      'مديونيه',
      'المستحق',
      'المتبقي',
      'الذمم',
      'balance',
      'debt',
      'due',
      'receivable',
      'payable',
      'outstanding',
    ],
  },
  debit: {
    exact: ['مدين', 'المدين', 'عليه', 'debit', 'dr'],
    contains: ['مدين', 'عليه', 'debit', 'dr'],
  },
  credit: {
    exact: ['دائن', 'الدائن', 'له', 'credit', 'cr'],
    // Note: matchesPhraseSmart enforces whole-word token match for short words like "له" and "cr"
    contains: ['دائن', 'له', 'credit', 'cr'],
  },
};

function inferHeaderlessPartyMapping(grid: string[][]): Partial<Record<PartyFieldKey, number>> {
  const maxCols = grid.reduce((m, r) => Math.max(m, r.length), 0);
  if (maxCols === 0) return {};

  const sample = grid.slice(0, Math.min(grid.length, 60));
  const stats = Array.from({ length: maxCols }, (_, col) => {
    let nonEmpty = 0;
    let textCells = 0;
    let totalTextLen = 0;
    let phoneCells = 0;
    let emailCells = 0;
    let numberCells = 0;

    for (const row of sample) {
      const val = row[col] ?? '';
      if (!val) continue;
      nonEmpty++;
      if (looksLikeEmail(val)) {
        emailCells++;
      } else if (looksLikePhone(val)) {
        phoneCells++;
      } else if (hasLetters(val) && val.length >= 2) {
        textCells++;
        totalTextLen += val.length;
      } else if (Number.isFinite(parseNum(val, Number.NaN))) {
        numberCells++;
      }
    }

    return {
      col,
      nonEmpty,
      textCells,
      avgTextLen: textCells > 0 ? totalTextLen / textCells : 0,
      phoneCells,
      emailCells,
      numberCells,
      isSerial: isSerialColumn(sample, col),
    };
  });

  const colMap: Partial<Record<PartyFieldKey, number>> = {};
  const used = new Set<number>();

  const emailCol = stats.find((s) => s.emailCells > 0 && s.emailCells >= s.nonEmpty * 0.35);
  if (emailCol) {
    colMap.email = emailCol.col;
    used.add(emailCol.col);
  }

  const phoneCol = stats.find(
    (s) => !used.has(s.col) && !s.isSerial && s.phoneCells > 0 && s.phoneCells >= s.nonEmpty * 0.35,
  );
  if (phoneCol) {
    colMap.phone = phoneCol.col;
    used.add(phoneCol.col);
  }

  const textCandidates = stats
    .filter((s) => !used.has(s.col) && !s.isSerial && s.textCells > 0 && s.textCells >= s.nonEmpty * 0.35)
    .sort((a, b) => b.textCells * Math.min(30, b.avgTextLen) - a.textCells * Math.min(30, a.avgTextLen));

  const nameCol = textCandidates[0];
  if (nameCol) {
    colMap.name = nameCol.col;
    used.add(nameCol.col);
  }

  const companyCol = textCandidates[1];
  if (companyCol) {
    colMap.company = companyCol.col;
    used.add(companyCol.col);
  }

  const balCol = stats.find(
    (s) => !used.has(s.col) && !s.isSerial && s.numberCells > 0 && s.numberCells >= s.nonEmpty * 0.35,
  );
  if (balCol) {
    colMap.openingBalance = balCol.col;
    used.add(balCol.col);
  }

  return colMap;
}

function clampBalance(val: number): number {
  if (!Number.isFinite(val)) return 0;
  const clamped = Math.max(-500000, Math.min(500000, val));
  return Number(clamped.toFixed(3));
}

export function extractPartiesFromWorkbook(
  wb: LoadedExcelWorkbook,
  override?: ExcelExtractOverride<PartyFieldKey>,
): ExcelExtractionResult<ImportedPartyRow, PartyFieldKey> {
  const out: ImportedPartyRow[] = [];
  const skippedRows: SkippedExcelRow[] = [];
  let totalNonEmptyRows = 0;
  let primaryHeaderRowIdx = -1;
  let primaryColMap: Partial<Record<PartyFieldKey, number>> = {};
  let sheetsProcessed = 0;

  const targetSheets =
    typeof override?.sheetMode === 'number'
      ? wb.sheets[override.sheetMode]
        ? [wb.sheets[override.sheetMode]]
        : []
      : wb.sheets;

  targetSheets.forEach((sheet, idx) => {
    if (sheet.rows.length === 0) return;
    sheetsProcessed += 1;

    let headerRowIdx: number;
    let colMap: Partial<Record<PartyFieldKey, number>>;

    if (override?.headerRowIdx !== undefined || override?.colMap !== undefined) {
      const detected = detectHeaderMapping(sheet.rows, PARTY_SPECS);
      headerRowIdx =
        override.headerRowIdx !== undefined ? override.headerRowIdx : detected.headerRowIdx;
      colMap = override.colMap ? { ...override.colMap } : { ...detected.colMap };
    } else {
      const detected = detectHeaderMapping(sheet.rows, PARTY_SPECS);
      headerRowIdx = detected.headerRowIdx;
      colMap = detected.colMap;

      if (colMap.name === undefined) {
        if (colMap.company !== undefined && headerRowIdx >= 0) {
          colMap = { ...colMap, name: colMap.company, company: undefined };
        } else {
          const dataSlice = (headerRowIdx >= 0 ? sheet.rows.slice(headerRowIdx + 1) : sheet.rows).map(
            (r) => r.cells,
          );
          const inferred = inferHeaderlessPartyMapping(dataSlice);
          if (headerRowIdx >= 0 && inferred.name !== undefined) {
            colMap = { ...inferred, ...colMap, name: inferred.name };
          } else if (inferred.name !== undefined) {
            colMap = inferred;
            headerRowIdx = -1;
          }
        }
      }
    }

    if (idx === 0) {
      primaryHeaderRowIdx = headerRowIdx;
      primaryColMap = colMap;
    }

    if (colMap.name === undefined) {
      skippedRows.push({
        sheet: sheet.name,
        rowNumber: 1,
        reason: 'لم يتم تحديد عمود الاسم في هذه الورقة',
        preview: sheet.rows[0]?.cells.filter(Boolean).slice(0, 3).join(' | ') || '',
      });
      return;
    }

    const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
    const headerNameNorm =
      headerRowIdx >= 0 ? normalizeHeader(sheet.rows[headerRowIdx]?.cells[colMap.name] ?? '') : '';

    const skipFallbackCols = new Set<number>();
    if (colMap.phone !== undefined) skipFallbackCols.add(colMap.phone);
    if (colMap.email !== undefined) skipFallbackCols.add(colMap.email);
    if (colMap.openingBalance !== undefined) skipFallbackCols.add(colMap.openingBalance);
    if (colMap.debit !== undefined) skipFallbackCols.add(colMap.debit);
    if (colMap.credit !== undefined) skipFallbackCols.add(colMap.credit);

    for (let r = startRow; r < sheet.rows.length; r++) {
      const entry = sheet.rows[r];
      const row = entry.cells;
      totalNonEmptyRows += 1;
      const rowPreview = row.filter(Boolean).slice(0, 4).join(' | ').slice(0, 90);

      const rawName = row[colMap.name] ?? '';
      const companyVal = colMap.company !== undefined ? row[colMap.company] ?? '' : '';
      let name = rawName.length >= 2 ? rawName : companyVal;
      if (!name || name.length < 2) {
        const fb = findFallbackTextInRow(row, [colMap.company, colMap.address], skipFallbackCols);
        if (fb) name = fb;
        else if (rawName.length === 1 && override?.includeAllNonEmpty !== false) {
          name = `حساب ${rawName}`;
        }
      }

      if (!name || name.length < 2) {
        skippedRows.push({
          sheet: sheet.name,
          rowNumber: entry.rowNumber,
          reason: 'الاسم فارغ أو أقصر من حرفين',
          preview: rowPreview,
        });
        continue;
      }

      const phone = cleanPhone(colMap.phone !== undefined ? row[colMap.phone] ?? '' : '');
      const rawBalCell = colMap.openingBalance !== undefined ? row[colMap.openingBalance] ?? '' : '';
      const rawDebitCell = colMap.debit !== undefined ? row[colMap.debit] ?? '' : '';
      const rawCreditCell = colMap.credit !== undefined ? row[colMap.credit] ?? '' : '';
      const hasPartyData = Boolean(phone || companyVal || rawBalCell || rawDebitCell || rawCreditCell);

      if (!hasLetters(name) && isPureInteger(name) && !hasPartyData) {
        skippedRows.push({
          sheet: sheet.name,
          rowNumber: entry.rowNumber,
          reason: 'رقم تسلسلي فقط بدون بيانات',
          preview: rowPreview,
        });
        continue;
      }

      const normName = normalizeHeader(name);
      if (headerNameNorm && normName === headerNameNorm) {
        skippedRows.push({
          sheet: sheet.name,
          rowNumber: entry.rowNumber,
          reason: 'صف عنوان مكرر',
          preview: rowPreview,
        });
        continue;
      }

      if (isSummaryOrTotalLabel(name)) {
        skippedRows.push({
          sheet: sheet.name,
          rowNumber: entry.rowNumber,
          reason: 'صف إجمالي / ملخص',
          preview: rowPreview,
        });
        continue;
      }

      // Skip repeated table header rows where the row looks like column headings (no phone/amount)
      if (PARTY_SPECS.name.exact.includes(normName) && !hasPartyData) {
        skippedRows.push({
          sheet: sheet.name,
          rowNumber: entry.rowNumber,
          reason: 'صف ترويسة جدول مكرر',
          preview: rowPreview,
        });
        continue;
      }

      const company = rawName.length >= 2 ? companyVal : '';
      const email = colMap.email !== undefined ? row[colMap.email] ?? '' : '';
      const address = colMap.address !== undefined ? row[colMap.address] ?? '' : '';

      let openingBalance = 0;
      if (colMap.openingBalance !== undefined && rawBalCell !== '') {
        openingBalance = parseNum(rawBalCell, 0);
      } else if (colMap.debit !== undefined || colMap.credit !== undefined) {
        const debit = colMap.debit !== undefined ? parseNum(rawDebitCell, 0) : 0;
        const credit = colMap.credit !== undefined ? parseNum(rawCreditCell, 0) : 0;
        openingBalance = debit - credit;
      }

      out.push({
        name: name.slice(0, 100),
        phone: phone.slice(0, 24),
        company: company.slice(0, 120),
        email: email.slice(0, 160),
        address: address.slice(0, 240),
        openingBalance: clampBalance(openingBalance),
      });
    }
  });

  return {
    rows: out,
    totalNonEmptyRows,
    skippedRows,
    headerRowIdx: primaryHeaderRowIdx,
    colMap: primaryColMap,
    sheetsProcessed,
  };
}

export async function parsePartiesExcel(file: File): Promise<ImportedPartyRow[]> {
  const wb = await loadExcelWorkbook(file);
  return extractPartiesFromWorkbook(wb).rows;
}

export function downloadExcelTemplate(kind: 'products' | 'customers' | 'suppliers'): void {
  const wb = XLSX.utils.book_new();
  const data =
    kind === 'products'
      ? [
          {
            'اسم الصنف': 'HP EliteBook 840 G9',
            'الماركة': 'HP',
            'الفئة': 'laptops',
            'سعر البيع': 320,
            'سعر التكلفة': 260,
            'الكمية المتوفرة': 5,
            'الضمان': 'سنة كاملة',
            'المواصفات': 'Core i7 · 16GB RAM · 512GB NVMe',
          },
        ]
      : kind === 'customers'
        ? [
            {
              'الاسم': 'أحمد سالم المعمري',
              'رقم الهاتف': '99123456',
              'الشركة': 'مؤسسة صلالة للتجارة',
              'العنوان': 'السعادة - صلالة',
              'المديونية': 0,
            },
          ]
        : [
            {
              'الاسم': 'شركة الخليج لتوريد التقنية',
              'رقم الهاتف': '92345678',
              'الشركة': 'الخليج للتوريد',
              'العنوان': 'مسقط / صلالة',
              'الرصيد': 0,
            },
          ];

  const ws = XLSX.utils.json_to_sheet(data);
  XLSX.utils.book_append_sheet(wb, ws, 'Template');
  XLSX.writeFile(wb, `mtc-${kind}-template.xlsx`);
}

export interface ExcelTableExportOptions {
  fileName: string;
  sheetName?: string;
  headers: string[];
  rows: (string | number)[][];
  totalsRow?: (string | number)[];
}

export function exportTableToExcel({
  fileName,
  sheetName = 'Report',
  headers,
  rows,
  totalsRow,
}: ExcelTableExportOptions): void {
  const wb = XLSX.utils.book_new();
  const aoa: (string | number)[][] = [headers, ...rows];
  if (totalsRow && totalsRow.length > 0) {
    aoa.push(totalsRow);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);

  const colCount = headers.length;
  ws['!cols'] = Array.from({ length: colCount }, (_, colIdx) => {
    let maxLen = String(headers[colIdx] ?? '').length;
    for (let r = 1; r < aoa.length; r++) {
      const len = String(aoa[r]?.[colIdx] ?? '').length;
      if (len > maxLen) maxLen = len;
    }
    return { wch: Math.min(Math.max(maxLen + 4, 12), 45) };
  });
  ws['!views'] = [{ RTL: true }];

  const safeSheet = sheetName.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Report';
  XLSX.utils.book_append_sheet(wb, ws, safeSheet);
  const safeFile = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  XLSX.writeFile(wb, safeFile);
}

