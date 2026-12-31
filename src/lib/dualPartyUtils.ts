import type {
  CustomerLedger,
  CustomerReceiptRecord,
  ExpenseRecord,
  Invoice,
  PurchaseRecord,
  Supplier,
} from '../types';

export interface DualPartyMatch {
  key: string;
  customer: CustomerLedger;
  supplier: Supplier;
  /** Positive = customer owes us (عليه لنا), Negative = customer has credit with us (له عندنا) */
  customerNetDebt: number;
  /** Positive = we owe supplier (له عندنا), Negative = supplier owes us (عليه لنا) */
  supplierNetPayable: number;
  /**
   * Combined financial reconciliation (المقاصة الموحدة):
   * customerNetDebt - supplierNetPayable
   * > 0 => Net receivable for us (لنا عليه)
   * < 0 => Net payable to party (له عندنا)
   * = 0 => Fully offset / settled (متقاص / خالص)
   */
  netCombined: number;
  customerTotalDealings: number;
  supplierTotalBought: number;
}

export interface DualPartyIndex {
  dualParties: DualPartyMatch[];
  byCustomerId: Map<string, DualPartyMatch>;
  bySupplierId: Map<string, DualPartyMatch>;
}

export function normalizeDualPhone(raw?: string): string {
  if (!raw) return '';
  const western = raw.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const digits = western.replace(/\D/g, '');
  if (digits.length >= 8) return digits.slice(-8);
  return digits;
}

export function normalizeDualName(raw?: string): string {
  if (!raw) return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Matches parties that exist in BOTH Customers and Suppliers ledgers
 * (by normalized phone >= 7 digits or normalized Arabic/English name)
 * and computes exact receivable, payable, and net combined offset (المقاصة).
 */
export function buildDualPartyIndex(params: {
  customersLedger: CustomerLedger[];
  suppliers: Supplier[];
  invoices: Invoice[];
  receipts: CustomerReceiptRecord[];
  purchases: PurchaseRecord[];
  expenses: ExpenseRecord[];
}): DualPartyIndex {
  const { customersLedger, suppliers, invoices, receipts, purchases, expenses } = params;

  // 1. Compute live customer balances & total dealings
  const custEntries = customersLedger.map((c) => ({
    ledger: c,
    phoneFull: (c.phone || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, ''),
    phone8: normalizeDualPhone(c.phone),
    nameNorm: normalizeDualName(c.name),
    nameLower: c.name.trim().toLowerCase(),
    netDebt: Number(c.openingBalance) || 0,
    totalDealings: 0,
  }));

  const custById = new Map<string, (typeof custEntries)[number]>();
  const custByPhone = new Map<string, (typeof custEntries)[number]>();
  const custByName = new Map<string, (typeof custEntries)[number]>();
  custEntries.forEach((e) => {
    custById.set(e.ledger.id, e);
    if (e.phoneFull.length >= 6 && !custByPhone.has(e.phoneFull)) custByPhone.set(e.phoneFull, e);
    if (e.phone8.length >= 7 && !custByPhone.has(e.phone8)) custByPhone.set(e.phone8, e);
    if (e.nameLower && !custByName.has(e.nameLower)) custByName.set(e.nameLower, e);
    if (e.nameNorm && !custByName.has(e.nameNorm)) custByName.set(e.nameNorm, e);
  });

  const matchCust = (id?: string, phone?: string, name?: string) => {
    if (id && custById.has(id)) return custById.get(id);
    const pFull = (phone || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, '');
    if (pFull.length >= 6 && custByPhone.has(pFull)) return custByPhone.get(pFull);
    const p8 = normalizeDualPhone(phone);
    if (p8.length >= 7 && custByPhone.has(p8)) return custByPhone.get(p8);
    const nl = (name || '').trim().toLowerCase();
    if (nl && custByName.has(nl)) return custByName.get(nl);
    const nn = normalizeDualName(name);
    if (nn && custByName.has(nn)) return custByName.get(nn);
    return undefined;
  };

  invoices.forEach((inv) => {
    if (inv.status === 'draft') return;
    const e = matchCust(undefined, inv.customerPhone, inv.customerName);
    if (!e) return;
    const amt = Number(inv.totalAmount) || 0;
    e.totalDealings += amt;
    if (inv.status === 'issued') {
      e.netDebt += amt;
    }
  });

  receipts.forEach((r) => {
    const e = matchCust(r.customerId, r.customerPhone, r.customerName);
    if (e) {
      e.netDebt -= Number(r.amount) || 0;
    }
  });

  // 2. Compute live supplier payables
  const supEntries = suppliers.map((s) => {
    const normLower = s.name.trim().toLowerCase();
    const normAr = normalizeDualName(s.name);
    const relatedPurchases = purchases.filter(
      (p) =>
        p.supplierId === s.id ||
        p.supplierName.trim().toLowerCase() === normLower ||
        normalizeDualName(p.supplierName) === normAr,
    );
    const relatedVouchers = expenses.filter(
      (e) =>
        e.isSupplierPayment &&
        ((e.supplierId && e.supplierId === s.id) ||
          (e.supplierName &&
            (e.supplierName.trim().toLowerCase() === normLower ||
              normalizeDualName(e.supplierName) === normAr))),
    );
    const totalBought = relatedPurchases.reduce((sum, p) => sum + (Number(p.totalAmount) || 0), 0);
    const paidOnPurchases = relatedPurchases.reduce((sum, p) => sum + (Number(p.paidAmount) || 0), 0);
    const paidViaVouchers = relatedVouchers.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const netPayable = Number(
      ((Number(s.openingBalance) || 0) + (totalBought - (paidOnPurchases + paidViaVouchers))).toFixed(3),
    );
    return {
      supplier: s,
      phone8: normalizeDualPhone(s.phone),
      nameNorm: normAr,
      totalBought: Number(totalBought.toFixed(3)),
      netPayable,
    };
  });

  // 3. Match Suppliers <-> Customers (1-to-1)
  const supByPhone = new Map<string, (typeof supEntries)[number]>();
  const supByName = new Map<string, (typeof supEntries)[number]>();
  supEntries.forEach((se) => {
    if (se.phone8.length >= 7 && !supByPhone.has(se.phone8)) supByPhone.set(se.phone8, se);
    if (se.nameNorm.length >= 2 && !supByName.has(se.nameNorm)) supByName.set(se.nameNorm, se);
  });

  const dualParties: DualPartyMatch[] = [];
  const byCustomerId = new Map<string, DualPartyMatch>();
  const bySupplierId = new Map<string, DualPartyMatch>();

  custEntries.forEach((ce) => {
    let matchedSup =
      (ce.phone8.length >= 7 ? supByPhone.get(ce.phone8) : undefined) ||
      (ce.nameNorm.length >= 2 ? supByName.get(ce.nameNorm) : undefined);

    if (!matchedSup) return;
    if (bySupplierId.has(matchedSup.supplier.id)) return;

    const cDebt = Number(ce.netDebt.toFixed(3));
    const sPay = Number(matchedSup.netPayable.toFixed(3));
    const netCombined = Number((cDebt - sPay).toFixed(3));

    const match: DualPartyMatch = {
      key: `${ce.ledger.id}::${matchedSup.supplier.id}`,
      customer: ce.ledger,
      supplier: matchedSup.supplier,
      customerNetDebt: cDebt,
      supplierNetPayable: sPay,
      netCombined,
      customerTotalDealings: Number(ce.totalDealings.toFixed(3)),
      supplierTotalBought: matchedSup.totalBought,
    };

    dualParties.push(match);
    byCustomerId.set(ce.ledger.id, match);
    bySupplierId.set(matchedSup.supplier.id, match);
  });

  dualParties.sort((a, b) => Math.abs(b.netCombined) - Math.abs(a.netCombined));

  return { dualParties, byCustomerId, bySupplierId };
}

export function describeDualNetCombined(netCombined: number): {
  label: string;
  shortLabel: string;
  tone: 'receivable' | 'payable' | 'settled';
} {
  if (netCombined > 0.001) {
    return {
      label: 'الصافي لنا عليه (مدين)',
      shortLabel: 'صافي لنا',
      tone: 'receivable',
    };
  }
  if (netCombined < -0.001) {
    return {
      label: 'الصافي له عندنا (دائن)',
      shortLabel: 'صافي له',
      tone: 'payable',
    };
  }
  return {
    label: 'خالص بعد المقاصة',
    shortLabel: 'متقاص',
    tone: 'settled',
  };
}
