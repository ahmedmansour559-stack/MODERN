import * as XLSX from 'xlsx';
import { SHOP_INFO } from '../data/catalog';
import { amountToArabicOMR } from '../components/DocumentStationery';
import {
  formatShortDate,
  INVOICE_STATUS_LABELS,
  INVOICE_TEMPLATES,
  PAYMENT_METHOD_LABELS,
  TREASURY_ACCOUNT_LABELS,
  type Invoice,
  type PurchaseItem,
  type TreasuryAccount,
} from '../types';

const ROUND3 = (n: number) => Number((Number(n) || 0).toFixed(3));

/**
 * Exports a Sales Invoice into a structured, RTL, print-ready Excel sheet
 * matching the official Modern Technology Center (MTC) invoice layout.
 */
export function exportSalesInvoiceToExcel(invoice: Invoice): void {
  const taxRate = Math.max(0, Number(invoice.taxPercent) || 0);
  const templateName =
    INVOICE_TEMPLATES.find((t) => t.id === (invoice.templateId || 'classic_blue'))?.nameAr ||
    'التصميم الرسمي';
  const accountLabel =
    TREASURY_ACCOUNT_LABELS[invoice.paymentAccount || 'cash']?.ar || 'الخزينة النقدية';
  const paymentLabel = PAYMENT_METHOD_LABELS[invoice.paymentMethod] || 'نقداً';
  const statusLabel = INVOICE_STATUS_LABELS[invoice.status] || 'صادرة';
  const paidAmount = invoice.status === 'paid' ? invoice.totalAmount : 0;
  const remainingAmount = invoice.status === 'paid' ? 0 : invoice.totalAmount;

  const rows: (string | number)[][] = [
    [SHOP_INFO.legalNameAr, '', '', '', '', '', ''],
    [SHOP_INFO.legalNameEn, '', '', '', '', '', ''],
    [
      `سجل تجاري: ${SHOP_INFO.crNumber}   |   الرقم الضريبي: ${SHOP_INFO.vatNumber}   |   الهواتف: ${SHOP_INFO.phonesLine}`,
      '',
      '',
      '',
      '',
      '',
      '',
    ],
    [SHOP_INFO.addressAr, '', '', '', '', '', ''],
    [],
    [`فاتورة مبيعات ضريبية / SALES TAX INVOICE — (${templateName})`, '', '', '', '', '', ''],
    [],
    ['بيانات العميل / BILL TO', '', '', '', 'بيانات الفاتورة / INVOICE DETAILS', '', ''],
    ['اسم العميل:', invoice.customerName, '', '', 'رقم الفاتورة:', invoice.invoiceCode, ''],
    [
      'رقم الهاتف:',
      invoice.customerPhone,
      '',
      '',
      'التاريخ:',
      formatShortDate(invoice.createdAt),
      '',
    ],
    [
      'المرجع:',
      invoice.linkedCode || 'فاتورة مبيعات مباشرة',
      '',
      '',
      'الحالة:',
      statusLabel,
      '',
    ],
    [
      'طريقة الدفع:',
      `${paymentLabel} — ${accountLabel}`,
      '',
      '',
      'المحرر / الموظف:',
      invoice.createdByName || 'إدارة المركز',
      '',
    ],
    [],
    [
      '#',
      'البيان / اسم الصنف والمواصفات',
      'الكمية',
      'سعر الوحدة (ر.ع.)',
      `الضريبة (${taxRate}%)`,
      'الإجمالي (ر.ع.)',
      'الضمان',
    ],
  ];

  const headerRowIdx = rows.length - 1;

  invoice.items.forEach((item, idx) => {
    const qty = Math.max(1, Number(item.qty) || 1);
    const unitPrice = ROUND3(item.unitPrice);
    const lineBase = ROUND3(qty * unitPrice);
    const lineVat = taxRate > 0 ? ROUND3((lineBase * taxRate) / 100) : 0;
    const lineTotal = ROUND3(lineBase + lineVat);
    rows.push([
      idx + 1,
      item.description,
      qty,
      unitPrice,
      lineVat,
      lineTotal,
      invoice.warrantyPeriod || 'حسب الاتفاق',
    ]);
  });

  const totalQty = invoice.items.reduce((s, i) => s + Math.max(1, Number(i.qty) || 1), 0);
  rows.push([
    'المجموع',
    `إجمالي عدد البنود: ${invoice.items.length}`,
    totalQty,
    '',
    ROUND3(invoice.taxAmount || 0),
    ROUND3(invoice.subtotal + (invoice.taxAmount || 0)),
    '',
  ]);

  rows.push([]);
  const summaryStartRow = rows.length;
  rows.push([
    'شروط الضمان:',
    'الضمان ضد عيوب الصناعة فقط ولا يشمل سوء الاستخدام أو الكسر أو السوائل.',
    '',
    '',
    'المجموع الفرعي:',
    ROUND3(invoice.subtotal),
    'ر.ع.',
  ]);
  rows.push([
    'مدة الضمان:',
    invoice.warrantyPeriod || 'حسب الاتفاق',
    '',
    '',
    'الخصم:',
    ROUND3(invoice.discount || 0),
    'ر.ع.',
  ]);
  rows.push([
    'ملاحظات الفاتورة:',
    invoice.notes || '—',
    '',
    '',
    `ضريبة القيمة المضافة (${taxRate}%):`,
    ROUND3(invoice.taxAmount || 0),
    'ر.ع.',
  ]);
  rows.push([
    'المبلغ كتابةً:',
    amountToArabicOMR(invoice.totalAmount),
    '',
    '',
    'الإجمالي النهائي:',
    ROUND3(invoice.totalAmount),
    'ر.ع.',
  ]);
  rows.push([
    '',
    '',
    '',
    '',
    'المدفوع / المتبقي:',
    `مدفوع: ${ROUND3(paidAmount)} | متبقي: ${ROUND3(remainingAmount)}`,
    'ر.ع.',
  ]);

  rows.push([]);
  const signRow = rows.length;
  rows.push([
    'توقيع البائع / المحرر:',
    invoice.staffSignedName || invoice.createdByName || 'إدارة المركز',
    '',
    '',
    'توقيع العميل بالموافقة والاستلام:',
    invoice.customerSignedName || invoice.customerName,
    '',
  ]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!views'] = [{ rightToLeft: true }];
  ws['!cols'] = [
    { wch: 16 },
    { wch: 44 },
    { wch: 10 },
    { wch: 16 },
    { wch: 22 },
    { wch: 22 },
    { wch: 16 },
  ];
  ws['!rows'] = rows.map((_, i) => {
    if (i === 0) return { hpt: 28 };
    if (i === 5) return { hpt: 24 };
    if (i === headerRowIdx) return { hpt: 24 };
    if (i === summaryStartRow + 3) return { hpt: 22 };
    return { hpt: 19 };
  });

  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 6 } },
    { s: { r: 3, c: 0 }, e: { r: 3, c: 6 } },
    { s: { r: 5, c: 0 }, e: { r: 5, c: 6 } },
    { s: { r: 7, c: 0 }, e: { r: 7, c: 3 } },
    { s: { r: 7, c: 4 }, e: { r: 7, c: 6 } },
    { s: { r: 8, c: 1 }, e: { r: 8, c: 3 } },
    { s: { r: 8, c: 5 }, e: { r: 8, c: 6 } },
    { s: { r: 9, c: 1 }, e: { r: 9, c: 3 } },
    { s: { r: 9, c: 5 }, e: { r: 9, c: 6 } },
    { s: { r: 10, c: 1 }, e: { r: 10, c: 3 } },
    { s: { r: 10, c: 5 }, e: { r: 10, c: 6 } },
    { s: { r: 11, c: 1 }, e: { r: 11, c: 3 } },
    { s: { r: 11, c: 5 }, e: { r: 11, c: 6 } },
    { s: { r: summaryStartRow, c: 1 }, e: { r: summaryStartRow, c: 3 } },
    { s: { r: summaryStartRow + 1, c: 1 }, e: { r: summaryStartRow + 1, c: 3 } },
    { s: { r: summaryStartRow + 2, c: 1 }, e: { r: summaryStartRow + 2, c: 3 } },
    { s: { r: summaryStartRow + 3, c: 1 }, e: { r: summaryStartRow + 3, c: 3 } },
    { s: { r: signRow, c: 1 }, e: { r: signRow, c: 3 } },
    { s: { r: signRow, c: 5 }, e: { r: signRow, c: 6 } },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'فاتورة المبيعات');
  XLSX.writeFile(wb, `${invoice.invoiceCode || 'Sales-Invoice'}.xlsx`);
}

export interface PurchaseExcelPayload {
  purchaseCode: string;
  dateStr: string;
  timeStr?: string;
  supplierName: string;
  paymentModeLabel: string;
  paymentAccount: TreasuryAccount;
  notes?: string;
  items: (PurchaseItem & {
    availableQty?: number;
    rowTotal?: number;
    rowVat?: number;
    rowFinal?: number;
  })[];
  subtotal: number;
  discount: number;
  additionAmount?: number;
  shippingCost?: number;
  taxPercent: number;
  taxAmount: number;
  grandTotal: number;
  paidAmount: number;
  remainingAmount: number;
}

/**
 * Exports a Purchase Invoice into a structured, RTL, print-ready Excel sheet
 * matching the official Modern Technology Center (MTC) purchase invoice layout.
 */
export function exportPurchaseInvoiceToExcel(payload: PurchaseExcelPayload): void {
  const accountLabel = TREASURY_ACCOUNT_LABELS[payload.paymentAccount]?.ar || 'الخزينة النقدية';

  const rows: (string | number)[][] = [
    [SHOP_INFO.legalNameAr, '', '', '', '', '', '', '', '', '', ''],
    [SHOP_INFO.legalNameEn, '', '', '', '', '', '', '', '', '', ''],
    [
      `سجل تجاري: ${SHOP_INFO.crNumber}   |   الرقم الضريبي: ${SHOP_INFO.vatNumber}   |   الهواتف: ${SHOP_INFO.phonesLine}`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
    ],
    [],
    ['فاتورة مشتريات رسمية / PURCHASE INVOICE', '', '', '', '', '', '', '', '', '', ''],
    [],
    [
      'رقم الفاتورة:',
      payload.purchaseCode,
      '',
      'المورد / الحساب:',
      payload.supplierName || 'مورد نقدي',
      '',
      'التاريخ:',
      `${payload.dateStr}${payload.timeStr ? ` ${payload.timeStr}` : ''}`,
      '',
      'طريقة الدفع:',
      `${payload.paymentModeLabel} (${accountLabel})`,
    ],
    [
      'ملاحظات:',
      payload.notes || '—',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      'العملة:',
      'ريال عماني (ر.ع.)',
    ],
    [],
    [
      'رقم الصنف',
      'اسم الصنف',
      'وحدة',
      'المتاح',
      'الكمية',
      'سعر الشراء',
      'الإجمالي',
      'الخصم',
      'نسبة الضريبة %',
      'ض. القيمة المضافة',
      'النهائي (ر.ع.)',
    ],
  ];

  const headerRowIdx = rows.length - 1;
  let totalQty = 0;
  let totalBase = 0;
  let totalDisc = 0;
  let totalVat = 0;
  let totalFin = 0;

  payload.items.forEach((item, idx) => {
    const qty = Math.max(1, Number(item.qty) || 1);
    const price = ROUND3(item.unitCost);
    const disc = ROUND3(item.discount || 0);
    const rate = Number(item.taxPercent ?? payload.taxPercent) || 0;
    const base = ROUND3(item.rowTotal ?? qty * price);
    const net = Math.max(0, base - disc);
    const vat = ROUND3(item.rowVat ?? (net * rate) / 100);
    const fin = ROUND3(item.rowFinal ?? net + vat);
    totalQty += qty;
    totalBase += base;
    totalDisc += disc;
    totalVat += vat;
    totalFin += fin;

    rows.push([
      item.sku || `ITM-${String(idx + 1).padStart(3, '0')}`,
      item.name,
      item.unit || 'قطعة',
      item.availableQty ?? 0,
      qty,
      price,
      base,
      disc,
      rate,
      vat,
      fin,
    ]);
  });

  rows.push([
    'الإجمالي',
    `عدد الأصناف: ${payload.items.length}`,
    '',
    '',
    totalQty,
    '',
    ROUND3(totalBase),
    ROUND3(totalDisc),
    '',
    ROUND3(totalVat),
    ROUND3(totalFin),
  ]);

  rows.push([]);
  rows.push([
    'المبلغ كتابةً:',
    amountToArabicOMR(payload.grandTotal),
    '',
    '',
    '',
    '',
    '',
    'المجموع الفرعي:',
    ROUND3(payload.subtotal),
    'الخصم:',
    ROUND3(payload.discount),
  ]);
  rows.push([
    'الشحن والإضافات:',
    ROUND3((payload.shippingCost || 0) + (payload.additionAmount || 0)),
    '',
    '',
    '',
    '',
    '',
    `ض. القيمة المضافة (${payload.taxPercent}%):`,
    ROUND3(payload.taxAmount),
    'النهائي:',
    ROUND3(payload.grandTotal),
  ]);
  rows.push([
    'المدفوع:',
    ROUND3(payload.paidAmount),
    '',
    'المتبقي (آجل):',
    ROUND3(payload.remainingAmount),
    '',
    '',
    'حساب الخزينة:',
    accountLabel,
    '',
    '',
  ]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!views'] = [{ rightToLeft: true }];
  ws['!cols'] = [
    { wch: 14 },
    { wch: 36 },
    { wch: 10 },
    { wch: 10 },
    { wch: 10 },
    { wch: 13 },
    { wch: 13 },
    { wch: 11 },
    { wch: 14 },
    { wch: 15 },
    { wch: 15 },
  ];
  ws['!rows'] = rows.map((_, i) => {
    if (i === 0) return { hpt: 28 };
    if (i === 4 || i === headerRowIdx) return { hpt: 24 };
    return { hpt: 19 };
  });

  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 10 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 10 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 10 } },
    { s: { r: 4, c: 0 }, e: { r: 4, c: 10 } },
    { s: { r: 7, c: 1 }, e: { r: 7, c: 8 } },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'فاتورة المشتريات');
  XLSX.writeFile(wb, `${payload.purchaseCode || 'Purchase-Invoice'}.xlsx`);
}
