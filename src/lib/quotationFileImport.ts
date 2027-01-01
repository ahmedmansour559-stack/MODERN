import * as XLSX from 'xlsx';
import { getCategoryLabel, resolveProductCategory } from '../data/catalog';
import type { Product, StoreCategory } from '../types';
import { findBestCatalogProduct } from './documentScanner';

export interface ImportedQuotationItem {
  description: string;
  qty: number;
  unitPrice: number;
  categoryHint?: string;
  specsNote?: string;
  matchedProductId?: string;
}

export interface CategorizedImportReviewItem {
  uid: string;
  selected: boolean;
  description: string;
  qty: number;
  unitPrice: number;
  categoryKey: string;
  categoryLabel: string;
  matchedProductId: string;
  matchedProductName?: string;
  catalogPrice?: number;
  stockQty?: number;
  specsNote?: string;
}

export interface ImportedQuotationPayload {
  customerName?: string;
  customerPhone?: string;
  notes?: string;
  items: ImportedQuotationItem[];
  sourceType: 'excel' | 'word';
}

const NOISE_ONLY_PATTERN =
  /^(ملاحظات|ملاحظة|التوقيع|الختم|التاريخ|رقم|صفحة|page|signature|stamp|terms|conditions|thank you|شكراً|شكرا|مجموع|الاجمالي|الإجمالي|subtotal|total|vat|ضريبة|الضريبة|خصم|discount|مرفق|عنوان|هاتف|ايميل|email|tel|fax|cr\.?|س\.ت)\b/i;

export function classifyAndEnrichQuotationItems(
  rawItems: ImportedQuotationItem[],
  products: Product[],
  customCategories: StoreCategory[] = [],
): CategorizedImportReviewItem[] {
  const enriched: CategorizedImportReviewItem[] = [];

  rawItems.forEach((it, idx) => {
    const desc = String(it.description || '').trim();
    if (desc.length < 2) return;

    const matched = findBestCatalogProduct(desc, products, it.matchedProductId);

    const syntheticCategory = matched
      ? resolveProductCategory(matched, customCategories)
      : resolveProductCategory(
          {
            name: `${desc} ${it.categoryHint || ''}`.trim(),
            brand: '',
            specs: it.specsNote || '',
            category: 'accessories',
          },
          customCategories,
        );

    const categoryLabel =
      (it.categoryHint && it.categoryHint.trim()) ||
      getCategoryLabel(syntheticCategory, customCategories);

    const isLikelyNoise =
      NOISE_ONLY_PATTERN.test(desc) ||
      (desc.length < 4 && !matched && (Number(it.unitPrice) || 0) <= 0);

    const effectivePrice =
      Number(it.unitPrice) > 0
        ? Number(it.unitPrice)
        : matched
          ? Number(matched.price) || 0
          : 0;

    enriched.push({
      uid: `imp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      selected: !isLikelyNoise,
      description: matched ? matched.name : desc.slice(0, 180),
      qty: Math.max(0.1, Number(it.qty) || 1),
      unitPrice: Number(effectivePrice.toFixed(3)),
      categoryKey: syntheticCategory,
      categoryLabel,
      matchedProductId: matched?.id || '',
      matchedProductName: matched?.name,
      catalogPrice: matched ? Number(matched.price) || 0 : undefined,
      stockQty: matched ? Number(matched.stockQty) || 0 : undefined,
      specsNote: it.specsNote?.trim() || (matched && matched.name !== desc ? desc : undefined),
    });
  });

  // Group & sort cleanly by category so items of the same category stay together
  return enriched.sort((a, b) => {
    const catCmp = a.categoryLabel.localeCompare(b.categoryLabel, 'ar');
    if (catCmp !== 0) return catCmp;
    return a.description.localeCompare(b.description, 'ar');
  });
}

function normalizeDigits(raw: string): string {
  return String(raw || '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

function parseNumericCell(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const cleaned = normalizeDigits(String(val ?? ''))
    .replace(/OMR|ر\.ع|ريال|RO|,/gi, '')
    .trim();
  if (!cleaned) return null;
  const m = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

function isLikelyHeaderText(s: string): boolean {
  const low = normalizeDigits(s).toLowerCase().trim();
  return /^(#|م|رقم|no\.?|sr\.?|item|desc|description|product|name|qty|quantity|unit|price|u\.?price|rate|total|amount|الصنف|البيان|الاسم|الوصف|المواصفات|الكمية|الكميه|العدد|السعر|سعر\s*الوحدة|الإجمالي|الاجمالي|المجموع)$/.test(
    low,
  );
}

function isSummaryRow(text: string): boolean {
  const low = normalizeDigits(text).toLowerCase().trim();
  return /^(subtotal|total|grand\s*total|vat|tax|discount|net|الإجمالي|الاجمالي|المجموع|الضريبة|الضريبه|الخصم|الصافي|المتبقي|المدفوع)/.test(
    low,
  );
}

function extractItemsFromMatrix(matrix: string[][]): {
  customerName?: string;
  customerPhone?: string;
  items: ImportedQuotationItem[];
} {
  let customerName: string | undefined;
  let customerPhone: string | undefined;

  // Scan top 8 rows for optional Customer / Phone hints
  for (let r = 0; r < Math.min(8, matrix.length); r++) {
    const joined = matrix[r].map((c) => String(c || '').trim()).filter(Boolean).join(' ');
    if (!joined) continue;
    const custMatch = joined.match(/(?:العميل|السيد|الجهة|الشركة|customer|client|to)\s*[:：\-]\s*([^\n|]{2,80})/i);
    if (custMatch && !customerName) {
      customerName = custMatch[1].trim();
    }
    const phoneMatch = normalizeDigits(joined).match(/(?:\+?968)?\s*([79]\d{7}|2\d{7})/);
    if (phoneMatch && !customerPhone) {
      customerPhone = phoneMatch[1];
    }
  }

  // Locate header row if present
  let headerRowIdx = -1;
  let descCol = -1;
  let qtyCol = -1;
  let priceCol = -1;
  let totalCol = -1;

  for (let r = 0; r < Math.min(15, matrix.length); r++) {
    const row = matrix[r].map((c) => normalizeDigits(String(c || '')).toLowerCase().trim());
    let dIdx = -1;
    let qIdx = -1;
    let pIdx = -1;
    let tIdx = -1;
    row.forEach((cell, idx) => {
      if (!cell) return;
      if (dIdx < 0 && /(الصنف|البيان|الوصف|الاسم|المواصفات|البند|description|item|product|title|name|scope|details)/.test(cell)) {
        dIdx = idx;
      } else if (qIdx < 0 && /(الكمي|العدد|qty|quantity|count|pcs|units)/.test(cell)) {
        qIdx = idx;
      } else if (pIdx < 0 && /(سعر|الوحدة|unit\s*price|u\.?price|price|rate|cost)/.test(cell) && !/(اجمالي|إجمالي|total)/.test(cell)) {
        pIdx = idx;
      } else if (tIdx < 0 && /(اجمالي|إجمالي|المجموع|total|amount|t\.?price)/.test(cell)) {
        tIdx = idx;
      }
    });
    if (dIdx >= 0 && (qIdx >= 0 || pIdx >= 0 || tIdx >= 0)) {
      headerRowIdx = r;
      descCol = dIdx;
      qtyCol = qIdx;
      priceCol = pIdx;
      totalCol = tIdx;
      break;
    }
  }

  const items: ImportedQuotationItem[] = [];
  const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;

  for (let r = startRow; r < matrix.length; r++) {
    const rawRow = matrix[r].map((c) => String(c ?? '').trim());
    const nonEmpty = rawRow.filter(Boolean);
    if (nonEmpty.length === 0) continue;

    if (headerRowIdx >= 0 && descCol >= 0) {
      const desc = (rawRow[descCol] || '').trim();
      if (!desc || desc.length < 2 || isLikelyHeaderText(desc) || isSummaryRow(desc)) continue;
      // Skip pure row index numbers
      if (/^\d{1,3}$/.test(normalizeDigits(desc))) continue;
      const qtyRaw = qtyCol >= 0 ? parseNumericCell(rawRow[qtyCol]) : null;
      const qty = qtyRaw && qtyRaw > 0 ? qtyRaw : 1;
      let price = priceCol >= 0 ? parseNumericCell(rawRow[priceCol]) : null;
      const total = totalCol >= 0 ? parseNumericCell(rawRow[totalCol]) : null;
      if ((price === null || price <= 0) && total !== null && total > 0 && qty > 0) {
        price = Number((total / qty).toFixed(3));
      }
      items.push({
        description: desc,
        qty,
        unitPrice: price !== null && price >= 0 ? Number(price.toFixed(3)) : 0,
      });
    } else {
      // Heuristic row parsing when no formal header row exists
      const textCells = rawRow.filter(
        (c) => c.length >= 2 && parseNumericCell(c) === null && !isLikelyHeaderText(c),
      );
      if (textCells.length === 0) continue;
      const desc = textCells.sort((a, b) => b.length - a.length)[0];
      if (!desc || isSummaryRow(desc)) continue;

      const numericCells = rawRow
        .map((c) => parseNumericCell(c))
        .filter((n): n is number => n !== null && n >= 0);

      // Ignore leading serial number (1, 2, 3...) if it sits in col 0 and there are multiple numbers
      const firstCellNum = parseNumericCell(rawRow[0]);
      const nums =
        firstCellNum !== null &&
        Number.isInteger(firstCellNum) &&
        firstCellNum > 0 &&
        firstCellNum <= 500 &&
        rawRow[0] !== desc &&
        numericCells.length >= 2
          ? numericCells.slice(1)
          : numericCells;

      let qty = 1;
      let unitPrice = 0;
      if (nums.length === 1) {
        if (Number.isInteger(nums[0]) && nums[0] >= 1 && nums[0] <= 200) {
          qty = nums[0];
        } else {
          unitPrice = nums[0];
        }
      } else if (nums.length >= 2) {
        qty = nums[0] > 0 && nums[0] <= 1000 ? nums[0] : 1;
        unitPrice = nums[1];
      }
      items.push({
        description: desc,
        qty,
        unitPrice: Number(unitPrice.toFixed(3)),
      });
    }
  }

  return { customerName, customerPhone, items };
}

function parseLineToQuotationItem(line: string): ImportedQuotationItem | null {
  const cleaned = line
    .replace(/^[\s•●▪◦\-*–—]+\s*/, '')
    .replace(/^\d+[\)\.\-]\s*/, '')
    .trim();
  if (cleaned.length < 3 || isLikelyHeaderText(cleaned) || isSummaryRow(cleaned)) return null;
  // Skip metadata labels
  if (/^(التاريخ|date|العميل|customer|client|الهاتف|tel|phone|العنوان|address|عرض سعر|quotation|الموضوع|subject|الملاحظات|الشروط)\s*[:：]?/i.test(cleaned)) {
    return null;
  }

  const norm = normalizeDigits(cleaned);
  let qty = 1;
  let unitPrice = 0;
  let desc = cleaned;

  // Match explicit qty pattern like "x 3", "3x", "العدد 4", "كمية 2", "qty: 5"
  const qtyPattern =
    /(?:qty|quantity|الكمية|الكميه|العدد|عدد)\s*[:：=]?\s*(\d+(?:\.\d+)?)|(\d+)\s*[xX×]\b|\b[xX×]\s*(\d+)/i;
  const qm = norm.match(qtyPattern);
  if (qm) {
    const qVal = Number(qm[1] || qm[2] || qm[3]);
    if (Number.isFinite(qVal) && qVal > 0 && qVal <= 5000) {
      qty = qVal;
      desc = desc.replace(qm[0], ' ').trim();
    }
  }

  // Match explicit price pattern like "120 OMR", "45.500 ر.ع", "السعر 80"
  const pricePattern =
    /(?:السعر|price|rate)\s*[:：=]?\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:omr|ro|ر\.ع|ريال)/i;
  const pm = norm.match(pricePattern);
  if (pm) {
    const pVal = Number(pm[1] || pm[2]);
    if (Number.isFinite(pVal) && pVal >= 0) {
      unitPrice = Number(pVal.toFixed(3));
      desc = desc.replace(pm[0], ' ').trim();
    }
  }

  desc = desc.replace(/[\s\-–—|:：]+$/g, '').replace(/\s{2,}/g, ' ').trim();
  if (desc.length < 2) desc = cleaned;

  return { description: desc, qty, unitPrice };
}

/**
 * Pure-browser ZIP extractor for `.docx` files (reads `word/document.xml` using Web `DecompressionStream`).
 */
async function extractZipEntryUtf8(buffer: ArrayBuffer, targetFileName: string): Promise<string | null> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from the end of the file
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return null;

  const centralDirSize = view.getUint32(eocdOffset + 12, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');

  let cursor = centralDirOffset;
  const end = centralDirOffset + centralDirSize;

  while (cursor + 46 <= end && cursor + 46 <= bytes.length) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const compressionMethod = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const entryName = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    if (entryName.toLowerCase() !== targetFileName.toLowerCase()) continue;

    if (localHeaderOffset + 30 > bytes.length) return null;
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) return null;
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressedBytes = bytes.subarray(dataStart, dataStart + compressedSize);

    if (compressionMethod === 0) {
      return decoder.decode(compressedBytes);
    }
    if (compressionMethod === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      const writePromise = writer.write(compressedBytes).then(() => writer.close());
      const response = new Response(ds.readable);
      const decompressed = await response.arrayBuffer();
      await writePromise;
      return decoder.decode(decompressed);
    }
    return null;
  }

  return null;
}

async function parseDocxQuotation(file: File): Promise<ImportedQuotationPayload> {
  const buf = await file.arrayBuffer();
  const xmlText = await extractZipEntryUtf8(buf, 'word/document.xml');
  if (!xmlText) {
    throw new Error('تعذر قراءة محتوى ملف Word — تأكد أن الملف بصيغة .docx صالحة.');
  }

  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const getTextOfNode = (node: Element): string => {
    const tNodes = Array.from(node.getElementsByTagName('*')).filter(
      (el) => el.localName === 't',
    );
    return tNodes
      .map((t) => t.textContent || '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
  };

  let customerName: string | undefined;
  let customerPhone: string | undefined;
  const items: ImportedQuotationItem[] = [];

  // 1. Parse Word tables first (<w:tbl>)
  const tables = Array.from(doc.getElementsByTagName('*')).filter((el) => el.localName === 'tbl');
  for (const tbl of tables) {
    const rows = Array.from(tbl.childNodes).filter(
      (n): n is Element => n.nodeType === 1 && (n as Element).localName === 'tr',
    );
    const matrix: string[][] = rows.map((tr) => {
      const cells = Array.from(tr.childNodes).filter(
        (n): n is Element => n.nodeType === 1 && (n as Element).localName === 'tc',
      );
      return cells.map((tc) => getTextOfNode(tc));
    });
    const parsed = extractItemsFromMatrix(matrix);
    if (parsed.customerName && !customerName) customerName = parsed.customerName;
    if (parsed.customerPhone && !customerPhone) customerPhone = parsed.customerPhone;
    items.push(...parsed.items);
  }

  // 2. Scan top-level paragraphs for customer hints, and if no table items were found, extract bulleted/text items
  const body = Array.from(doc.getElementsByTagName('*')).find((el) => el.localName === 'body');
  const topParagraphs = body
    ? Array.from(body.childNodes)
        .filter((n): n is Element => n.nodeType === 1 && (n as Element).localName === 'p')
        .map((p) => getTextOfNode(p))
        .filter(Boolean)
    : [];

  for (const p of topParagraphs) {
    const custMatch = p.match(/(?:العميل|السيد|الجهة|الشركة|customer|client|to)\s*[:：\-]\s*([^\n|]{2,80})/i);
    if (custMatch && !customerName) customerName = custMatch[1].trim();
    const phoneMatch = normalizeDigits(p).match(/(?:\+?968)?\s*([79]\d{7}|2\d{7})/);
    if (phoneMatch && !customerPhone) customerPhone = phoneMatch[1];
  }

  if (items.length === 0) {
    for (const p of topParagraphs) {
      const parsedItem = parseLineToQuotationItem(p);
      if (parsedItem) items.push(parsedItem);
    }
  }

  if (items.length === 0) {
    throw new Error('لم يتم العثور على بنود أو جدول أصناف داخل ملف Word.');
  }

  return {
    customerName,
    customerPhone,
    items,
    sourceType: 'word',
  };
}

async function parseExcelQuotation(file: File): Promise<ImportedQuotationPayload> {
  const buf = await file.arrayBuffer();
  const workbook = XLSX.read(buf, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('ملف Excel فارغ ولا يحتوي على أي ورقة عمل.');
  }
  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  const matrix: string[][] = rawRows.map((row) =>
    Array.isArray(row) ? row.map((cell) => String(cell ?? '').trim()) : [],
  );

  const parsed = extractItemsFromMatrix(matrix);
  if (parsed.items.length === 0) {
    throw new Error('لم يتم العثور على أصناف صالحة في ملف Excel — تأكد من وجود عمود اسم الصنف/البيان.');
  }

  return {
    customerName: parsed.customerName,
    customerPhone: parsed.customerPhone,
    items: parsed.items,
    sourceType: 'excel',
  };
}

export async function parseQuotationFile(file: File): Promise<ImportedQuotationPayload> {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.docx')) {
    return parseDocxQuotation(file);
  }
  if (name.endsWith('.doc')) {
    throw new Error('صيغة .doc القديمة غير مدعومة مباشرة — يرجى حفظ الملف بصيغة .docx أو Excel ثم إعادة المحاولة.');
  }
  if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.csv')) {
    return parseExcelQuotation(file);
  }
  throw new Error('يرجى اختيار ملف Excel (.xlsx / .xls / .csv) أو Word (.docx).');
}
