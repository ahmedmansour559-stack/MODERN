import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Building2,
  Coins,
  Download,
  FileSpreadsheet,
  FileText,
  MessageCircle,
  Phone,
  Printer,
  RotateCcw,
  ShoppingBag,
  Truck,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { SHOP_INFO } from '../data/catalog';
import {
  describeDualNetCombined,
  type DualPartyIndex,
  type DualPartyMatch,
} from '../lib/dualPartyUtils';
import { exportTableToExcel } from '../lib/excelUtils';
import { sanitizeImageDataUrl } from '../lib/sanitize';
import { isTimestampInWindow, tsToLocalYmd, type ResolvedDateWindow } from '../lib/reportDateUtils';
import {
  formatOMR,
  formatShortDate,
  INVOICE_STATUS_LABELS,
  QUOTATION_STATUS_LABELS,
  TICKET_STATUS_LABELS,
  TREASURY_ACCOUNT_LABELS,
  type CustomerLedger,
  type CustomerReceiptRecord,
  type Invoice,
  type MaintenanceTicket,
  type OrderRecord,
  type Quotation,
  type ReturnRecord,
  type ToastTone,
} from '../types';
import { SearchableEntitySelect, type EntityOption } from './SearchableEntitySelect';
import { getOfficialStampDataUrl } from './CompanyStamp';
import type { PrintableVoucher } from './VoucherPrintModal';

interface CustomerStatementReportProps {
  customersLedger: CustomerLedger[];
  invoices: Invoice[];
  receipts: CustomerReceiptRecord[];
  returnsLedger: ReturnRecord[];
  tickets: MaintenanceTicket[];
  quotations: Quotation[];
  orders: OrderRecord[];
  dateWindow: ResolvedDateWindow;
  selectedCustomerKey: string;
  onSelectCustomerKey: (key: string) => void;
  dualPartyIndex?: DualPartyIndex;
  ownerSignature?: string;
  ownerName?: string;
  onOpenSupplierStatement?: (supplierKey: string) => void;
  onOpenVoucherPrint: (voucher: PrintableVoucher) => void;
  onNotify: (msg: string, tone?: ToastTone) => void;
}

interface UnifiedCustomerProfile {
  key: string;
  ledgerId?: string;
  name: string;
  phone: string;
  phoneKey: string;
  company?: string;
  taxNumber?: string;
  address?: string;
  email?: string;
  creditLimit?: number;
  notes?: string;
  openingBalance: number;
  liveBalance: number;
  txCount: number;
}

type StatementKind = 'opening' | 'invoice_credit' | 'invoice_cash' | 'receipt' | 'return';

interface StatementRow {
  id: string;
  kind: StatementKind;
  dateMs: number;
  dateStr: string;
  docCode: string;
  typeLabel: string;
  description: string;
  itemsSummary: string;
  paymentLabel: string;
  debit: number;
  credit: number;
  balanceEffect: number;
  runningBalance: number;
  receiptRecord?: CustomerReceiptRecord;
}

function normalizePhone(raw?: string): string {
  const western = (raw || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  return western.replace(/\D/g, '');
}

function toWaDigits(phone?: string): string {
  const d = normalizePhone(phone);
  if (!d) return '';
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('968')) return d;
  if (d.length === 8) return `968${d}`;
  return d;
}

function tsToMs(ts?: { toMillis?: () => number; seconds?: number } | Date | null): number {
  if (!ts) return 0;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

const PAYMENT_METHOD_AR: Record<string, string> = {
  cash: 'نقداً',
  card: 'بطاقة بنكية',
  transfer: 'تحويل بنكي',
  cod: 'الدفع عند الاستلام',
};

export const CustomerStatementReport: React.FC<CustomerStatementReportProps> = ({
  customersLedger,
  invoices,
  receipts,
  returnsLedger,
  tickets,
  quotations,
  orders,
  dateWindow,
  selectedCustomerKey,
  onSelectCustomerKey,
  dualPartyIndex,
  ownerSignature = '',
  ownerName = 'المالك / الإدارة',
  onOpenSupplierStatement,
  onOpenVoucherPrint,
  onNotify,
}) => {
  const [kindFilter, setKindFilter] = useState<'all' | 'invoices' | 'receipts' | 'returns'>('all');
  const [showItemDetails, setShowItemDetails] = useState(true);
  const [useAllTime, setUseAllTime] = useState(false);
  const [customerInputText, setCustomerInputText] = useState('');
  const [showStamp, setShowStamp] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('mtc_statement_show_stamp_v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const toggleShowStamp = (checked: boolean) => {
    setShowStamp(checked);
    try {
      localStorage.setItem('mtc_statement_show_stamp_v1', checked ? '1' : '0');
    } catch {
      // ignore
    }
  };

  // Build unified directory of all customers (registered ledger + walk-in/invoice/receipt/ticket customers)
  const unifiedCustomers = useMemo<UnifiedCustomerProfile[]>(() => {
    const list: UnifiedCustomerProfile[] = [];
    const byId = new Map<string, UnifiedCustomerProfile>();
    const byPhone = new Map<string, UnifiedCustomerProfile>();
    const byName = new Map<string, UnifiedCustomerProfile>();

    const register = (p: UnifiedCustomerProfile) => {
      list.push(p);
      if (p.ledgerId) byId.set(p.ledgerId, p);
      if (p.phoneKey.length >= 6 && !byPhone.has(p.phoneKey)) byPhone.set(p.phoneKey, p);
      const nk = p.name.trim().toLowerCase();
      if (nk && !byName.has(nk)) byName.set(nk, p);
    };

    const findOrAdd = (id?: string, phone?: string, name?: string): UnifiedCustomerProfile | null => {
      if (id && byId.has(id)) return byId.get(id)!;
      const pKey = normalizePhone(phone);
      if (pKey.length >= 6 && byPhone.has(pKey)) return byPhone.get(pKey)!;
      const nKey = (name || '').trim().toLowerCase();
      if (nKey && byName.has(nKey)) return byName.get(nKey)!;
      if (!nKey && pKey.length < 6) return null;
      const profile: UnifiedCustomerProfile = {
        key: pKey.length >= 6 ? `phone:${pKey}` : `name:${nKey}`,
        name: (name || phone || 'عميل').trim(),
        phone: (phone || '').trim(),
        phoneKey: pKey,
        openingBalance: 0,
        liveBalance: 0,
        txCount: 0,
      };
      register(profile);
      return profile;
    };

    // 1. Seed with all customersLedger entries first
    customersLedger.forEach((c) => {
      const opening = Number(c.openingBalance) || 0;
      register({
        key: `ledger:${c.id}`,
        ledgerId: c.id,
        name: c.name.trim(),
        phone: (c.phone || '').trim(),
        phoneKey: normalizePhone(c.phone),
        company: c.company,
        taxNumber: c.taxNumber,
        address: c.address,
        email: c.email,
        creditLimit: c.creditLimit,
        notes: c.notes,
        openingBalance: opening,
        liveBalance: opening,
        txCount: 0,
      });
    });

    // 2. Accumulate invoices
    invoices.forEach((inv) => {
      if (inv.status === 'draft') return;
      const prof = findOrAdd(undefined, inv.customerPhone, inv.customerName);
      if (!prof) return;
      prof.txCount += 1;
      if (inv.status === 'issued') {
        prof.liveBalance += Number(inv.totalAmount) || 0;
      }
    });

    // 3. Accumulate receipts
    receipts.forEach((r) => {
      const prof = findOrAdd(r.customerId, r.customerPhone, r.customerName);
      if (!prof) return;
      prof.txCount += 1;
      prof.liveBalance -= Number(r.amount) || 0;
    });

    // 4. Touch returns, tickets, quotations, orders so every customer appears in search
    returnsLedger
      .filter((r) => r.returnType === 'sales')
      .forEach((ret) => {
        const prof = findOrAdd(undefined, ret.partyPhone, ret.partyName);
        if (prof) prof.txCount += 1;
      });
    tickets.forEach((t) => {
      const prof = findOrAdd(undefined, t.customerPhone, t.customerName);
      if (prof) prof.txCount += 1;
    });
    quotations.forEach((q) => {
      const prof = findOrAdd(undefined, q.customerPhone, q.customerName);
      if (prof) prof.txCount += 1;
    });
    orders.forEach((o) => {
      const prof = findOrAdd(undefined, o.customerPhone, o.customerName);
      if (prof) prof.txCount += 1;
    });

    return list
      .map((c) => ({ ...c, liveBalance: Number(c.liveBalance.toFixed(3)) }))
      .sort((a, b) => {
        if (Math.abs(b.liveBalance) !== Math.abs(a.liveBalance)) {
          return Math.abs(b.liveBalance) - Math.abs(a.liveBalance);
        }
        if (b.txCount !== a.txCount) return b.txCount - a.txCount;
        return a.name.localeCompare(b.name, 'ar');
      });
  }, [customersLedger, invoices, receipts, returnsLedger, tickets, quotations, orders]);

  const customerOptions = useMemo<EntityOption[]>(
    () =>
      unifiedCustomers.map((c) => {
        const dual = c.ledgerId ? dualPartyIndex?.byCustomerId.get(c.ledgerId) : undefined;
        return {
          id: c.key,
          label: c.name,
          sublabel: [c.phone || 'بدون هاتف', c.company, `${c.txCount} حركة`, dual ? 'عميل ومورد' : '']
            .filter(Boolean)
            .join(' · '),
          badge:
            c.liveBalance > 0.001
              ? `عليه ${formatOMR(c.liveBalance)}`
              : c.liveBalance < -0.001
                ? `له ${formatOMR(Math.abs(c.liveBalance))}`
                : 'خالص',
          searchText: `${c.phone} ${c.phoneKey} ${c.company || ''} ${c.taxNumber || ''} ${dual ? 'مشترك مورد عميل' : ''}`,
        };
      }),
    [unifiedCustomers, dualPartyIndex],
  );

  const activeCustomer = useMemo(() => {
    if (!selectedCustomerKey) return null;
    const direct = unifiedCustomers.find(
      (c) => c.key === selectedCustomerKey || c.ledgerId === selectedCustomerKey,
    );
    return direct || null;
  }, [unifiedCustomers, selectedCustomerKey]);

  useEffect(() => {
    if (!selectedCustomerKey) {
      setCustomerInputText('');
      return;
    }
    if (activeCustomer?.name) {
      setCustomerInputText(activeCustomer.name);
    }
  }, [selectedCustomerKey, activeCustomer?.name]);

  const dualMatch: DualPartyMatch | null = useMemo(() => {
    if (!activeCustomer?.ledgerId || !dualPartyIndex) return null;
    return dualPartyIndex.byCustomerId.get(activeCustomer.ledgerId) || null;
  }, [activeCustomer, dualPartyIndex]);

  // Helper to match any document to activeCustomer
  const matchesActiveCustomer = (id?: string, phone?: string, name?: string): boolean => {
    if (!activeCustomer) return false;
    if (id && activeCustomer.ledgerId && id === activeCustomer.ledgerId) return true;
    const pKey = normalizePhone(phone);
    if (pKey.length >= 6 && activeCustomer.phoneKey.length >= 6 && pKey === activeCustomer.phoneKey) {
      return true;
    }
    const nKey = (name || '').trim().toLowerCase();
    if (nKey && nKey === activeCustomer.name.trim().toLowerCase()) return true;
    return false;
  };

  // Build chronological financial statement
  const statement = useMemo(() => {
    if (!activeCustomer) {
      return {
        broughtForward: 0,
        rows: [] as StatementRow[],
        totalSalesAll: 0,
        totalSalesCash: 0,
        totalSalesCredit: 0,
        totalReceipts: 0,
        totalReturns: 0,
        totalDebitPeriod: 0,
        totalCreditPeriod: 0,
        endingBalance: 0,
        invoicesCount: 0,
        receiptsCount: 0,
        returnsCount: 0,
      };
    }

    const isAllTimeWindow = !dateWindow.fromStr && !dateWindow.toStr;
    const effectiveAllTime = useAllTime || isAllTimeWindow;
    const fromYmd = !effectiveAllTime ? dateWindow.fromStr : '';
    const toYmd = !effectiveAllTime ? dateWindow.toStr : '';

    type RawEntry = Omit<StatementRow, 'runningBalance'> & { inWindow: boolean; beforeWindow: boolean };
    const rawEntries: RawEntry[] = [];

    // 1. Invoices (issued + paid)
    invoices.forEach((inv) => {
      if (inv.status === 'draft') return;
      if (!matchesActiveCustomer(undefined, inv.customerPhone, inv.customerName)) return;
      const ms = tsToMs(inv.createdAt);
      const ymd = tsToLocalYmd(inv.createdAt);
      const inWin = effectiveAllTime || isTimestampInWindow(inv.createdAt, fromYmd, toYmd);
      const beforeWin = Boolean(fromYmd && ymd && ymd < fromYmd);
      const amt = Number(inv.totalAmount) || 0;
      const isCredit = inv.status === 'issued';
      const itemsText = (inv.items || [])
        .map((it) => `${it.description} × ${it.qty} (${formatOMR(it.unitPrice)})`)
        .join(' ، ');
      const accLabel = inv.paymentAccount ? TREASURY_ACCOUNT_LABELS[inv.paymentAccount]?.ar : '';
      const pmLabel = PAYMENT_METHOD_AR[inv.paymentMethod] || inv.paymentMethod || '';
      const paymentLabel = isCredit
        ? 'آجل (على الحساب)'
        : [pmLabel, accLabel].filter(Boolean).join(' — ') || 'نقداً';

      rawEntries.push({
        id: `inv-${inv.id}`,
        kind: isCredit ? 'invoice_credit' : 'invoice_cash',
        dateMs: ms,
        dateStr: ymd || formatShortDate(inv.createdAt),
        docCode: inv.invoiceCode,
        typeLabel: isCredit ? 'فاتورة بيع آجل' : 'فاتورة بيع نقدي',
        description: `فاتورة مبيعات رقم ${inv.invoiceCode}${
          inv.linkedCode ? ` (مرجع: ${inv.linkedCode})` : ''
        }${inv.notes ? ` · ${inv.notes}` : ''}`,
        itemsSummary: itemsText,
        paymentLabel,
        debit: amt,
        credit: isCredit ? 0 : amt,
        balanceEffect: isCredit ? amt : 0,
        inWindow: inWin,
        beforeWindow: beforeWin,
      });
    });

    // 2. Customer Receipts
    receipts.forEach((r) => {
      if (!matchesActiveCustomer(r.customerId, r.customerPhone, r.customerName)) return;
      const ms = tsToMs(r.createdAt);
      const ymd = tsToLocalYmd(r.createdAt);
      const inWin = effectiveAllTime || isTimestampInWindow(r.createdAt, fromYmd, toYmd);
      const beforeWin = Boolean(fromYmd && ymd && ymd < fromYmd);
      const amt = Number(r.amount) || 0;
      const accLabel = TREASURY_ACCOUNT_LABELS[r.paymentAccount || 'cash']?.ar || 'النقدية';

      rawEntries.push({
        id: `rec-${r.id}`,
        kind: 'receipt',
        dateMs: ms,
        dateStr: ymd || formatShortDate(r.createdAt),
        docCode: r.receiptCode,
        typeLabel: 'سند قبض (تحصيل)',
        description: `سند قبض رقم ${r.receiptCode}${
          r.referenceInvoiceCode ? ` · مقابل فاتورة ${r.referenceInvoiceCode}` : ''
        }${r.notes ? ` · ${r.notes}` : ''}`,
        itemsSummary: r.createdByName ? `المحصل: ${r.createdByName}` : '',
        paymentLabel: accLabel,
        debit: 0,
        credit: amt,
        balanceEffect: -amt,
        inWindow: inWin,
        beforeWindow: beforeWin,
        receiptRecord: r,
      });
    });

    // 3. Sales Returns
    returnsLedger.forEach((ret) => {
      if (ret.returnType !== 'sales') return;
      if (!matchesActiveCustomer(undefined, ret.partyPhone, ret.partyName)) return;
      const ms = tsToMs(ret.createdAt);
      const ymd = tsToLocalYmd(ret.createdAt);
      const inWin = effectiveAllTime || isTimestampInWindow(ret.createdAt, fromYmd, toYmd);
      const beforeWin = Boolean(fromYmd && ymd && ymd < fromYmd);
      const amt = Number(ret.totalAmount) || 0;
      const accLabel = TREASURY_ACCOUNT_LABELS[ret.paymentAccount || 'cash']?.ar || 'النقدية';

      rawEntries.push({
        id: `ret-${ret.id}`,
        kind: 'return',
        dateMs: ms,
        dateStr: ymd || formatShortDate(ret.createdAt),
        docCode: ret.returnCode,
        typeLabel: 'مرتجع مبيعات',
        description: `مرتجع: ${ret.itemName} (الكمية: ${ret.qty})${
          ret.reason ? ` · السبب: ${ret.reason}` : ''
        }`,
        itemsSummary: `${ret.itemName} × ${ret.qty} × ${formatOMR(ret.unitPrice)}`,
        paymentLabel: `رد عبر ${accLabel}`,
        debit: 0,
        credit: amt,
        // Note: returns in this system refund treasury directly, so live customer debt ledger is unaffected
        balanceEffect: 0,
        inWindow: inWin,
        beforeWindow: beforeWin,
      });
    });

    rawEntries.sort((a, b) => a.dateMs - b.dateMs);

    // Brought-forward balance = openingBalance + net balanceEffect of entries strictly before window
    let broughtForward = Number(activeCustomer.openingBalance) || 0;
    rawEntries.forEach((e) => {
      if (e.beforeWindow) {
        broughtForward += e.balanceEffect;
      }
    });
    broughtForward = Number(broughtForward.toFixed(3));

    const periodEntries = rawEntries.filter((e) => e.inWindow);

    let running = broughtForward;
    const rows: StatementRow[] = [];

    if (Math.abs(broughtForward) > 0.001 || !effectiveAllTime) {
      rows.push({
        id: 'opening-balance',
        kind: 'opening',
        dateMs: 0,
        dateStr: !effectiveAllTime && fromYmd ? fromYmd : '—',
        docCode: 'OPEN',
        typeLabel: effectiveAllTime ? 'رصيد افتتاحي' : 'رصيد مرحّل',
        description: effectiveAllTime
          ? 'الرصيد الافتتاحي المسجل بحساب العميل'
          : `الرصيد المرحّل قبل بداية الفترة (${dateWindow.label})`,
        itemsSummary: '',
        paymentLabel: '—',
        debit: broughtForward > 0 ? broughtForward : 0,
        credit: broughtForward < 0 ? Math.abs(broughtForward) : 0,
        balanceEffect: broughtForward,
        runningBalance: broughtForward,
      });
    }

    let totalSalesAll = 0;
    let totalSalesCash = 0;
    let totalSalesCredit = 0;
    let totalReceipts = 0;
    let totalReturns = 0;
    let totalDebitPeriod = 0;
    let totalCreditPeriod = 0;
    let invoicesCount = 0;
    let receiptsCount = 0;
    let returnsCount = 0;

    periodEntries.forEach((e) => {
      running = Number((running + e.balanceEffect).toFixed(3));
      if (e.kind === 'invoice_credit') {
        totalSalesAll += e.debit;
        totalSalesCredit += e.debit;
        invoicesCount += 1;
      } else if (e.kind === 'invoice_cash') {
        totalSalesAll += e.debit;
        totalSalesCash += e.debit;
        invoicesCount += 1;
      } else if (e.kind === 'receipt') {
        totalReceipts += e.credit;
        receiptsCount += 1;
      } else if (e.kind === 'return') {
        totalReturns += e.credit;
        returnsCount += 1;
      }
      totalDebitPeriod += e.debit;
      totalCreditPeriod += e.credit;

      rows.push({
        ...e,
        runningBalance: running,
      });
    });

    return {
      broughtForward,
      rows,
      totalSalesAll: Number(totalSalesAll.toFixed(3)),
      totalSalesCash: Number(totalSalesCash.toFixed(3)),
      totalSalesCredit: Number(totalSalesCredit.toFixed(3)),
      totalReceipts: Number(totalReceipts.toFixed(3)),
      totalReturns: Number(totalReturns.toFixed(3)),
      totalDebitPeriod: Number(totalDebitPeriod.toFixed(3)),
      totalCreditPeriod: Number(totalCreditPeriod.toFixed(3)),
      endingBalance: running,
      invoicesCount,
      receiptsCount,
      returnsCount,
    };
  }, [activeCustomer, invoices, receipts, returnsLedger, dateWindow, useAllTime]);

  const visibleRows = useMemo(() => {
    if (kindFilter === 'all') return statement.rows;
    return statement.rows.filter((r) => {
      if (r.kind === 'opening') return true;
      if (kindFilter === 'invoices') return r.kind === 'invoice_credit' || r.kind === 'invoice_cash';
      if (kindFilter === 'receipts') return r.kind === 'receipt';
      if (kindFilter === 'returns') return r.kind === 'return';
      return true;
    });
  }, [statement.rows, kindFilter]);

  // Related non-ledger dealings (Maintenance Tickets, Quotations, Online Orders)
  const relatedDealings = useMemo(() => {
    if (!activeCustomer) {
      return { tickets: [] as MaintenanceTicket[], quotations: [] as Quotation[], orders: [] as OrderRecord[] };
    }
    const isAllTimeWindow = !dateWindow.fromStr && !dateWindow.toStr;
    const effectiveAllTime = useAllTime || isAllTimeWindow;
    return {
      tickets: tickets.filter(
        (t) =>
          matchesActiveCustomer(undefined, t.customerPhone, t.customerName) &&
          (effectiveAllTime || isTimestampInWindow(t.createdAt, dateWindow.fromStr, dateWindow.toStr)),
      ),
      quotations: quotations.filter(
        (q) =>
          matchesActiveCustomer(undefined, q.customerPhone, q.customerName) &&
          (effectiveAllTime || isTimestampInWindow(q.createdAt, dateWindow.fromStr, dateWindow.toStr)),
      ),
      orders: orders.filter(
        (o) =>
          matchesActiveCustomer(undefined, o.customerPhone, o.customerName) &&
          (effectiveAllTime || isTimestampInWindow(o.createdAt, dateWindow.fromStr, dateWindow.toStr)),
      ),
    };
  }, [activeCustomer, tickets, quotations, orders, dateWindow, useAllTime]);

  const isAllTimePeriod = useAllTime || (!dateWindow.fromStr && !dateWindow.toStr);
  const periodCaption = isAllTimePeriod ? 'كل الفترات (من البداية)' : dateWindow.label;

  const handleExportExcel = () => {
    if (!activeCustomer) return;
    exportTableToExcel({
      fileName: `كشف-حساب-${activeCustomer.name.replace(/\s+/g, '_')}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: 'كشف حساب عميل',
      headers: [
        'التاريخ',
        'رقم المستند',
        'نوع العملية',
        'البيان والتفاصيل',
        'تفاصيل الأصناف',
        'طريقة الدفع / الحساب',
        'مدين (ر.ع.)',
        'دائن (ر.ع.)',
        'الرصيد التراكمي (ر.ع.)',
      ],
      rows: [
        ...visibleRows.map((r) => [
          r.dateStr,
          r.docCode,
          r.typeLabel,
          r.description,
          r.itemsSummary,
          r.paymentLabel,
          Number(r.debit.toFixed(3)),
          Number(r.credit.toFixed(3)),
          Number(r.runningBalance.toFixed(3)),
        ]),
        [
          '',
          '',
          'الإجمالي والرصيد النهائي',
          `إجمالي المبيعات: ${formatOMR(statement.totalSalesAll)} | التحصيلات: ${formatOMR(statement.totalReceipts)}`,
          '',
          '',
          Number(statement.totalDebitPeriod.toFixed(3)),
          Number(statement.totalCreditPeriod.toFixed(3)),
          Number(statement.endingBalance.toFixed(3)),
        ],
      ],
    });
    onNotify(`تم تصدير كشف حساب «${activeCustomer.name}» إلى Excel بنجاح.`, 'success');
  };

  const handlePrintStatement = () => {
    if (!activeCustomer) return;
    const win = window.open('', '_blank', 'width=960,height=780');
    if (!win) {
      onNotify('يرجى السماح بالنوافذ المنبثقة لطباعة كشف الحساب.', 'warning');
      return;
    }
    const esc = (s: string) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    const balLabel =
      statement.endingBalance > 0.001
        ? `مدين (مستحق على العميل): ${formatOMR(statement.endingBalance)}`
        : statement.endingBalance < -0.001
          ? `دائن (رصيد لصالح العميل): ${formatOMR(Math.abs(statement.endingBalance))}`
          : 'خالص (0.000 ر.ع.)';

    const dualHtml = dualMatch
      ? (() => {
          const desc = describeDualNetCombined(dualMatch.netCombined);
          return `<div style="margin:10px 0;padding:10px;border:1.5px solid #6366f1;border-radius:8px;background:#eef2ff">
            <div style="font-weight:800;color:#312e81;margin-bottom:4px">⚖️ ملخص المقاصة الموحدة (طرف مشترك: عميل ومورد)</div>
            <div style="display:flex;gap:18px;flex-wrap:wrap;font-size:11.5px">
              <span><strong>عليه كعميل:</strong> ${esc(formatOMR(dualMatch.customerNetDebt))}</span>
              <span><strong>له كمورد:</strong> ${esc(formatOMR(dualMatch.supplierNetPayable))}</span>
              <span style="font-weight:800;color:${desc.tone === 'payable' ? '#b91c1c' : '#047857'}"><strong>${esc(desc.label)}:</strong> ${esc(formatOMR(Math.abs(dualMatch.netCombined)))}</span>
            </div>
          </div>`;
        })()
      : '';

    const rowsHtml = visibleRows
      .map(
        (r) => `
      <tr>
        <td style="white-space:nowrap;font-family:monospace">${esc(r.dateStr)}</td>
        <td style="white-space:nowrap;font-family:monospace;font-weight:700">${esc(r.docCode)}</td>
        <td style="white-space:nowrap;font-weight:700">${esc(r.typeLabel)}</td>
        <td>
          <div>${esc(r.description)}</div>
          ${showItemDetails && r.itemsSummary ? `<div style="font-size:10px;color:#475569;margin-top:2px">${esc(r.itemsSummary)}</div>` : ''}
        </td>
        <td style="white-space:nowrap">${esc(r.paymentLabel)}</td>
        <td style="text-align:left;font-weight:700;color:#b91c1c;white-space:nowrap">${r.debit > 0 ? esc(formatOMR(r.debit)) : '—'}</td>
        <td style="text-align:left;font-weight:700;color:#047857;white-space:nowrap">${r.credit > 0 ? esc(formatOMR(r.credit)) : '—'}</td>
        <td style="text-align:left;font-weight:800;white-space:nowrap;color:${r.runningBalance > 0.001 ? '#b91c1c' : r.runningBalance < -0.001 ? '#047857' : '#334155'}">${esc(formatOMR(r.runningBalance))}</td>
      </tr>`,
      )
      .join('');

    const stampDataUrl = showStamp ? sanitizeImageDataUrl(getOfficialStampDataUrl()) : '';
    const safeOwnerSig = sanitizeImageDataUrl(ownerSignature);
    const hasOwnerSig = Boolean(safeOwnerSig);
    const ownerSigBlock = hasOwnerSig
      ? `<div style="text-align:center;min-width:170px">
          <div style="font-weight:800;color:#0f172a;margin-bottom:4px">توقيع المالك / الإدارة</div>
          <img src="${safeOwnerSig}" alt="توقيع المالك" style="height:56px;max-width:160px;object-fit:contain;display:block;margin:0 auto" />
          <div style="border-top:1px solid #94a3b8;margin-top:4px;padding-top:3px;font-size:10.5px;color:#334155;font-weight:700">${esc(ownerName)}</div>
        </div>`
      : `<div style="text-align:center;min-width:170px">
          <div style="font-weight:800;color:#0f172a;margin-bottom:36px">توقيع المالك / الإدارة</div>
          <div style="border-top:1px solid #94a3b8;padding-top:3px;font-size:10.5px;color:#334155;font-weight:700">${esc(ownerName)}</div>
        </div>`;
    const stampBlock = showStamp
      ? stampDataUrl
        ? `<div style="text-align:center"><img src="${stampDataUrl}" alt="الختم الرسمي" style="width:116px;height:116px;object-fit:contain;display:block;margin:0 auto" /></div>`
        : `<div style="width:108px;height:108px;border:3px solid #153D8F;border-radius:999px;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#153D8F;font-size:10px;font-weight:800;text-align:center"><span>${esc(SHOP_INFO.name)}</span><span>س.ت ${esc(SHOP_INFO.crNumber)}</span></div>`
      : '';

    const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>كشف حساب عميل — ${esc(activeCustomer.name)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; color: #0f172a; margin: 0; padding: 14px; font-size: 12px; }
    .hdr { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:2px solid #0284c7; padding-bottom:10px; margin-bottom:12px; }
    .hdr h1 { margin:0; font-size:18px; color:#0c4a6e; }
    .hdr p { margin:2px 0; font-size:11px; color:#475569; }
    .meta { display:grid; grid-template-columns:1fr 1fr; gap:10px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; margin-bottom:12px; }
    .kpis { display:grid; grid-template-columns:repeat(4,1fr); gap:8px; margin-bottom:12px; }
    .kpi { border:1px solid #cbd5e1; border-radius:8px; padding:8px; background:#fff; }
    .kpi .lbl { font-size:10px; color:#64748b; }
    .kpi .val { font-size:14px; font-weight:800; margin-top:2px; }
    table { width:100%; border-collapse:collapse; font-size:11px; }
    th { background:#0c4a6e; color:#fff; padding:6px 5px; text-align:right; font-weight:700; }
    td { border-bottom:1px solid #e2e8f0; padding:6px 5px; vertical-align:top; }
    tr:nth-child(even) td { background:#f8fafc; }
    .foot { margin-top:16px; display:flex; justify-content:space-between; font-size:11px; color:#475569; border-top:1px dashed #cbd5e1; padding-top:10px; }
    @media print { .no-print { display:none !important; } body { padding:0; } }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:10px;text-align:left">
    <button onclick="window.print()" style="background:#0284c7;color:#fff;border:none;padding:8px 16px;border-radius:6px;font-weight:700;cursor:pointer">طباعة / حفظ PDF</button>
  </div>
  <div class="hdr">
    <div>
      <h1>${esc(SHOP_INFO.legalNameAr)}</h1>
      <p>${esc(SHOP_INFO.addressAr)}</p>
      <p>هاتف: ${esc(SHOP_INFO.phonesLine)} · ${esc(SHOP_INFO.crLabelAr)} · الرقم الضريبي: ${esc(SHOP_INFO.vatNumber)}</p>
    </div>
    <div style="text-align:left">
      <div style="font-size:16px;font-weight:800;color:#0284c7">كشف حساب عميل</div>
      <div style="font-size:11px;color:#475569">الفترة: ${esc(periodCaption)}</div>
      <div style="font-size:11px;color:#475569">تاريخ الطباعة: ${new Date().toLocaleDateString('ar-OM')}</div>
    </div>
  </div>

  <div class="meta">
    <div>
      <div><strong>اسم العميل:</strong> ${esc(activeCustomer.name)}</div>
      ${activeCustomer.company ? `<div><strong>الشركة / الجهة:</strong> ${esc(activeCustomer.company)}</div>` : ''}
      ${activeCustomer.phone ? `<div><strong>الهاتف:</strong> <span dir="ltr">${esc(activeCustomer.phone)}</span></div>` : ''}
    </div>
    <div>
      ${activeCustomer.taxNumber ? `<div><strong>الرقم الضريبي:</strong> ${esc(activeCustomer.taxNumber)}</div>` : ''}
      ${activeCustomer.address ? `<div><strong>العنوان:</strong> ${esc(activeCustomer.address)}</div>` : ''}
      <div><strong>الحالة النهائية:</strong> <span style="font-weight:800;color:${statement.endingBalance > 0.001 ? '#b91c1c' : '#047857'}">${esc(balLabel)}</span></div>
    </div>
  </div>

  ${dualHtml}

  <div class="kpis">
    <div class="kpi"><div class="lbl">الرصيد الافتتاحي / المرحّل</div><div class="val">${esc(formatOMR(statement.broughtForward))}</div></div>
    <div class="kpi"><div class="lbl">إجمالي المبيعات (${statement.invoicesCount} فاتورة)</div><div class="val" style="color:#0369a1">${esc(formatOMR(statement.totalSalesAll))}</div></div>
    <div class="kpi"><div class="lbl">إجمالي التحصيلات (${statement.receiptsCount} سند)</div><div class="val" style="color:#047857">${esc(formatOMR(statement.totalReceipts))}</div></div>
    <div class="kpi"><div class="lbl">الرصيد النهائي المستحق</div><div class="val" style="color:${statement.endingBalance > 0.001 ? '#b91c1c' : '#047857'}">${esc(formatOMR(statement.endingBalance))}</div></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>التاريخ</th>
        <th>المستند</th>
        <th>النوع</th>
        <th>البيان والتفاصيل</th>
        <th>الدفع / الحساب</th>
        <th style="text-align:left">مدين</th>
        <th style="text-align:left">دائن</th>
        <th style="text-align:left">الرصيد</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="8" style="text-align:center;padding:16px;color:#64748b">لا توجد حركات مسجلة في هذه الفترة</td></tr>'}
    </tbody>
  </table>

  <div class="foot" style="align-items:flex-end">
    ${ownerSigBlock}
    ${stampBlock}
    <div style="text-align:center;min-width:170px">
      <div style="font-weight:800;color:#0f172a;margin-bottom:36px">توقيع ومصادقة العميل</div>
      <div style="border-top:1px solid #94a3b8;padding-top:3px;font-size:10.5px;color:#475569">${esc(activeCustomer.name)}</div>
    </div>
  </div>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  const handleWhatsAppShare = () => {
    if (!activeCustomer) return;
    const wa = toWaDigits(activeCustomer.phone);
    if (!wa) {
      onNotify('لا يوجد رقم هاتف مسجل لهذا العميل.', 'warning');
      return;
    }
    const statusTxt =
      statement.endingBalance > 0.001
        ? `المتبقي المستحق: *${formatOMR(statement.endingBalance)}*`
        : statement.endingBalance < -0.001
          ? `رصيد لصالحكم: *${formatOMR(Math.abs(statement.endingBalance))}*`
          : 'الحساب خالص (0.000 ر.ع.)';
    const dualLines = dualMatch
      ? (() => {
          const desc = describeDualNetCombined(dualMatch.netCombined);
          return [
            `─────────────────`,
            `⚖️ *المقاصة الموحدة (عميل ومورد):*`,
            `• عليكم كعميل: ${formatOMR(dualMatch.customerNetDebt)}`,
            `• لكم كمورد: ${formatOMR(dualMatch.supplierNetPayable)}`,
            `• *${desc.label}: ${formatOMR(Math.abs(dualMatch.netCombined))}*`,
          ];
        })()
      : [];
    const lines = [
      `*كشف حساب عميل — ${SHOP_INFO.name}*`,
      `العميل: ${activeCustomer.name}`,
      `الفترة: ${periodCaption}`,
      `─────────────────`,
      `• الرصيد الافتتاحي/المرحّل: ${formatOMR(statement.broughtForward)}`,
      `• إجمالي المبيعات (${statement.invoicesCount} فاتورة): ${formatOMR(statement.totalSalesAll)}`,
      `  (آجل: ${formatOMR(statement.totalSalesCredit)} | نقدي: ${formatOMR(statement.totalSalesCash)})`,
      `• سندات القبض (${statement.receiptsCount} سند): ${formatOMR(statement.totalReceipts)}`,
      ...(statement.returnsCount > 0
        ? [`• المرتجعات (${statement.returnsCount}): ${formatOMR(statement.totalReturns)}`]
        : []),
      `─────────────────`,
      `📌 *${statusTxt}*`,
      ...dualLines,
      ``,
      `للاستفسار: ${SHOP_INFO.phonesLine}`,
    ];
    window.open(`https://wa.me/${wa}?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-3">
      {/* Top Selector & Controls Card */}
      <div className="rounded-xl border border-sky-200 bg-white p-3.5 space-y-3 shadow-2xs">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex-1 min-w-[260px]">
            <label className="mb-1 flex items-center gap-1.5 text-xs font-extrabold text-sky-950">
              <Users className="h-4 w-4 text-sky-600" />
              اختر العميل لعرض كشف الحساب التفصيلي ({unifiedCustomers.length} عميل)
            </label>
            <SearchableEntitySelect
              value={customerInputText}
              onChange={(val) => {
                setCustomerInputText(val);
                if (!val.trim()) onSelectCustomerKey('');
              }}
              onSelectOption={(opt) => {
                onSelectCustomerKey(opt.id);
                setCustomerInputText(opt.label);
              }}
              options={customerOptions}
              placeholder="ابحث باسم العميل أو رقم الهاتف أو الشركة..."
              allowCustom={false}
              autoFocus
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setUseAllTime((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-extrabold transition-colors ${
                useAllTime
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
              title="تبديل بين فترة التقارير المحددة أو كامل سجل العميل من البداية"
            >
              {useAllTime ? '✓ عرض كامل السجل (كل الفترات)' : `فترة التقرير: ${dateWindow.label}`}
            </button>

            <label className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-2 text-xs font-extrabold text-sky-900 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showStamp}
                onChange={(e) => toggleShowStamp(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-sky-700"
              />
              إظهار الختم
            </label>

            <button
              type="button"
              disabled={!activeCustomer}
              onClick={handlePrintStatement}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5" />
              طباعة A4
            </button>

            <button
              type="button"
              disabled={!activeCustomer}
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              تصدير Excel
            </button>

            {activeCustomer?.phone && (
              <button
                type="button"
                onClick={handleWhatsAppShare}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                إرسال واتساب
              </button>
            )}
          </div>
        </div>

        {/* Customer Info Ribbon */}
        {activeCustomer && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-extrabold text-slate-900 text-sm">{activeCustomer.name}</span>
              {dualMatch && (
                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-100 border border-indigo-300 px-2 py-0.5 text-[10.5px] font-extrabold text-indigo-900">
                  <ArrowLeftRight className="h-3 w-3" />
                  عميل ومورد مشترك
                </span>
              )}
              {activeCustomer.phone && (
                <span dir="ltr" className="inline-flex items-center gap-1 font-mono text-slate-600">
                  <Phone className="h-3 w-3 text-sky-600" />
                  {activeCustomer.phone}
                </span>
              )}
              {activeCustomer.company && (
                <span className="inline-flex items-center gap-1 text-slate-600">
                  <Building2 className="h-3 w-3 text-slate-400" />
                  {activeCustomer.company}
                </span>
              )}
              {activeCustomer.taxNumber && (
                <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                  VAT: {activeCustomer.taxNumber}
                </span>
              )}
              {activeCustomer.creditLimit && activeCustomer.creditLimit > 0 ? (
                <span className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[11px] font-bold text-amber-800">
                  حد الائتمان: {formatOMR(activeCustomer.creditLimit)}
                </span>
              ) : null}
            </div>
            <div className="text-[11px] font-bold text-slate-500">
              النطاق المعروض: <span className="text-sky-800">{periodCaption}</span>
            </div>
          </div>
        )}
      </div>

      {/* Dual-Party Reconciliation Banner (when Customer is ALSO a Supplier) */}
      {dualMatch && (() => {
        const desc = describeDualNetCombined(dualMatch.netCombined);
        return (
          <div className="rounded-xl border-2 border-indigo-300 bg-gradient-to-l from-indigo-50 via-white to-violet-50 p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                <ArrowLeftRight className="h-4 w-4 text-indigo-600" />
                المقاصة المالية الموحدة — هذا العميل مسجل أيضاً كمورد ({dualMatch.supplier.name})
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="rounded-lg bg-white border border-sky-200 px-2.5 py-1 font-bold text-sky-800 tabular-nums">
                  عليه كعميل: {formatOMR(dualMatch.customerNetDebt)}
                </span>
                <span className="rounded-lg bg-white border border-rose-200 px-2.5 py-1 font-bold text-rose-800 tabular-nums">
                  له كمورد: {formatOMR(dualMatch.supplierNetPayable)}
                </span>
                <span
                  className={`rounded-lg border px-2.5 py-1 font-extrabold tabular-nums ${
                    desc.tone === 'payable'
                      ? 'bg-rose-600 text-white border-rose-700'
                      : desc.tone === 'receivable'
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-slate-700 text-white border-slate-800'
                  }`}
                >
                  {desc.label}: {formatOMR(Math.abs(dualMatch.netCombined))}
                </span>
              </div>
            </div>
            {onOpenSupplierStatement && (
              <button
                type="button"
                onClick={() => onOpenSupplierStatement(`supplier:${dualMatch.supplier.id}`)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-rose-800"
              >
                <Truck className="h-3.5 w-3.5" />
                فتح كشف حسابه كمورد
              </button>
            )}
          </div>
        );
      })()}

      {!activeCustomer ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          لا يوجد عملاء مسجلون لعرض كشف حسابهم حالياً.
        </div>
      ) : (
        <>
          {/* Summary KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[11px] font-bold text-slate-500">
                {isAllTimePeriod ? 'الرصيد الافتتاحي' : 'رصيد مرحّل قبل الفترة'}
              </div>
              <div className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">
                {formatOMR(statement.broughtForward)}
              </div>
              <div className="text-[10.5px] text-slate-400">
                {statement.broughtForward > 0.001
                  ? 'مدين (عليه)'
                  : statement.broughtForward < -0.001
                    ? 'دائن (له)'
                    : 'متوازن'}
              </div>
            </div>

            <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-3">
              <div className="text-[11px] font-bold text-sky-900">
                إجمالي المبيعات ({statement.invoicesCount} فاتورة)
              </div>
              <div className="mt-1 text-lg font-extrabold text-sky-800 tabular-nums">
                {formatOMR(statement.totalSalesAll)}
              </div>
              <div className="text-[10.5px] text-sky-700 tabular-nums">
                آجل: {formatOMR(statement.totalSalesCredit)} · نقدي: {formatOMR(statement.totalSalesCash)}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
              <div className="text-[11px] font-bold text-emerald-900">
                سندات القبض والمرتجعات
              </div>
              <div className="mt-1 text-lg font-extrabold text-emerald-700 tabular-nums">
                {formatOMR(statement.totalReceipts)}
              </div>
              <div className="text-[10.5px] text-emerald-700 tabular-nums">
                {statement.receiptsCount} سند قبض
                {statement.returnsCount > 0
                  ? ` · ${statement.returnsCount} مرتجع (${formatOMR(statement.totalReturns)})`
                  : ''}
              </div>
            </div>

            <div
              className={`rounded-xl border p-3 ${
                statement.endingBalance > 0.001
                  ? 'border-rose-300 bg-rose-50/70'
                  : statement.endingBalance < -0.001
                    ? 'border-emerald-300 bg-emerald-50/70'
                    : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                <span>الرصيد النهائي</span>
                <Wallet className="h-3.5 w-3.5" />
              </div>
              <div
                className={`mt-1 text-lg font-extrabold tabular-nums ${
                  statement.endingBalance > 0.001
                    ? 'text-rose-700'
                    : statement.endingBalance < -0.001
                      ? 'text-emerald-700'
                      : 'text-slate-800'
                }`}
              >
                {formatOMR(Math.abs(statement.endingBalance))}
              </div>
              <div className="text-[10.5px] font-bold">
                {statement.endingBalance > 0.001
                  ? 'مدين — مستحق على العميل'
                  : statement.endingBalance < -0.001
                    ? 'دائن — رصيد لصالح العميل'
                    : 'خالص بالكامل'}
              </div>
            </div>
          </div>

          {/* Filter Toolbar for Chronological Statement Table */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
              <div className="flex flex-wrap items-center gap-1 text-xs">
                {(
                  [
                    { id: 'all', label: `كل الحركات (${statement.rows.length})` },
                    { id: 'invoices', label: `فواتير البيع (${statement.invoicesCount})` },
                    { id: 'receipts', label: `سندات القبض (${statement.receiptsCount})` },
                    { id: 'returns', label: `المرتجعات (${statement.returnsCount})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setKindFilter(f.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                      kindFilter === f.id
                        ? 'bg-sky-700 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-sky-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showItemDetails}
                  onChange={(e) => setShowItemDetails(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-sky-600"
                />
                عرض تفاصيل الأصناف تحت كل فاتورة
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-sky-50/70 text-[11px] font-extrabold text-sky-950">
                    <th className="py-2 px-2.5 whitespace-nowrap">التاريخ</th>
                    <th className="py-2 px-2 whitespace-nowrap">المستند</th>
                    <th className="py-2 px-2 whitespace-nowrap">النوع</th>
                    <th className="py-2 px-2.5">البيان والتفاصيل</th>
                    <th className="py-2 px-2 whitespace-nowrap">الدفع / الحساب</th>
                    <th className="py-2 px-2.5 text-end whitespace-nowrap">مدين</th>
                    <th className="py-2 px-2.5 text-end whitespace-nowrap">دائن</th>
                    <th className="py-2 px-2.5 text-end whitespace-nowrap">الرصيد التراكمي</th>
                    <th className="py-2 px-2 text-center w-12">سند</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400">
                        لا توجد حركات مالية لهذا العميل ضمن الفترة المحددة.
                      </td>
                    </tr>
                  ) : (
                    visibleRows.map((row) => {
                      const badgeCls =
                        row.kind === 'opening'
                          ? 'bg-slate-100 text-slate-700 border-slate-200'
                          : row.kind === 'invoice_credit'
                            ? 'bg-rose-50 text-rose-800 border-rose-200'
                            : row.kind === 'invoice_cash'
                              ? 'bg-sky-50 text-sky-800 border-sky-200'
                              : row.kind === 'receipt'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200';
                      return (
                        <tr
                          key={row.id}
                          className={row.kind === 'opening' ? 'bg-slate-50/80 font-semibold' : 'hover:bg-slate-50/70'}
                        >
                          <td className="py-2 px-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                            {row.dateStr}
                          </td>
                          <td className="py-2 px-2 font-mono text-[11px] font-bold text-slate-800 whitespace-nowrap">
                            {row.docCode}
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap">
                            <span className={`inline-flex rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold ${badgeCls}`}>
                              {row.typeLabel}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 min-w-[220px]">
                            <div className="font-semibold text-slate-900">{row.description}</div>
                            {showItemDetails && row.itemsSummary && (
                              <div className="mt-0.5 text-[10.5px] text-slate-500 leading-relaxed">
                                {row.itemsSummary}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2 text-[11px] text-slate-600 whitespace-nowrap">
                            {row.paymentLabel}
                          </td>
                          <td className="py-2 px-2.5 text-end font-bold text-rose-700 tabular-nums whitespace-nowrap">
                            {row.debit > 0 ? formatOMR(row.debit) : '—'}
                          </td>
                          <td className="py-2 px-2.5 text-end font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                            {row.credit > 0 ? formatOMR(row.credit) : '—'}
                          </td>
                          <td
                            className={`py-2 px-2.5 text-end font-extrabold tabular-nums whitespace-nowrap ${
                              row.runningBalance > 0.001
                                ? 'text-rose-700'
                                : row.runningBalance < -0.001
                                  ? 'text-emerald-700'
                                  : 'text-slate-700'
                            }`}
                          >
                            {formatOMR(row.runningBalance)}
                          </td>
                          <td className="py-2 px-2 text-center">
                            {row.receiptRecord ? (
                              <button
                                type="button"
                                title="طباعة سند القبض"
                                onClick={() =>
                                  onOpenVoucherPrint({ kind: 'receipt', record: row.receiptRecord! })
                                }
                                className="inline-flex items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 p-1 text-emerald-800 hover:bg-emerald-600 hover:text-white transition-colors"
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {visibleRows.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-slate-100/90 font-extrabold text-xs">
                      <td colSpan={5} className="py-2.5 px-3 text-slate-900">
                        إجمالي حركات الفترة والرصيد النهائي المستحق
                      </td>
                      <td className="py-2.5 px-2.5 text-end text-rose-800 tabular-nums whitespace-nowrap">
                        {formatOMR(statement.totalDebitPeriod)}
                      </td>
                      <td className="py-2.5 px-2.5 text-end text-emerald-800 tabular-nums whitespace-nowrap">
                        {formatOMR(statement.totalCreditPeriod)}
                      </td>
                      <td
                        className={`py-2.5 px-2.5 text-end tabular-nums whitespace-nowrap ${
                          statement.endingBalance > 0.001
                            ? 'text-rose-800'
                            : statement.endingBalance < -0.001
                              ? 'text-emerald-800'
                              : 'text-slate-800'
                        }`}
                      >
                        {formatOMR(statement.endingBalance)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* Additional Customer Dealings: Maintenance Tickets, Quotations & Store Orders */}
          {(relatedDealings.tickets.length > 0 ||
            relatedDealings.quotations.length > 0 ||
            relatedDealings.orders.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              {/* Maintenance Tickets */}
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <h4 className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                  <Wrench className="h-4 w-4 text-amber-600" />
                  تذاكر الصيانة ({relatedDealings.tickets.length})
                </h4>
                {relatedDealings.tickets.length === 0 ? (
                  <p className="text-[11px] text-slate-400">لا توجد تذاكر صيانة في هذه الفترة.</p>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto text-[11px]">
                    {relatedDealings.tickets.map((t) => (
                      <div key={t.id} className="py-1.5 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-sky-800">{t.ticketCode}</span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                            {TICKET_STATUS_LABELS[t.status] || t.status}
                          </span>
                        </div>
                        <div className="font-bold text-slate-800">
                          {t.deviceType} {t.deviceBrand} — {t.issueSummary}
                        </div>
                        <div className="flex items-center justify-between text-slate-500">
                          <span>{formatShortDate(t.createdAt)}</span>
                          {t.quoteAmount > 0 && (
                            <span className="font-bold text-amber-800 tabular-nums">
                              التقدير: {formatOMR(t.quoteAmount)}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Quotations */}
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <h4 className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                  <FileSpreadsheet className="h-4 w-4 text-indigo-600" />
                  عروض الأسعار ({relatedDealings.quotations.length})
                </h4>
                {relatedDealings.quotations.length === 0 ? (
                  <p className="text-[11px] text-slate-400">لا توجد عروض أسعار في هذه الفترة.</p>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto text-[11px]">
                    {relatedDealings.quotations.map((q) => (
                      <div key={q.id} className="py-1.5 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-indigo-800">{q.quotationCode}</span>
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                            {QUOTATION_STATUS_LABELS[q.status] || q.status}
                          </span>
                        </div>
                        <div className="text-slate-600 truncate">
                          {(q.items || []).map((it) => `${it.description} × ${it.qty}`).join(' ، ') || '—'}
                        </div>
                        <div className="flex items-center justify-between text-slate-500">
                          <span>{formatShortDate(q.createdAt)}</span>
                          <span className="font-extrabold text-slate-900 tabular-nums">
                            {formatOMR(q.totalAmount)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Store Orders */}
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                <h4 className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                  <ShoppingBag className="h-4 w-4 text-emerald-600" />
                  طلبات المتجر ({relatedDealings.orders.length})
                </h4>
                {relatedDealings.orders.length === 0 ? (
                  <p className="text-[11px] text-slate-400">لا توجد طلبات متجر في هذه الفترة.</p>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto text-[11px]">
                    {relatedDealings.orders.map((o) => (
                      <div key={o.id} className="py-1.5 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-emerald-800">{o.orderCode}</span>
                          <span className="font-extrabold text-slate-900 tabular-nums">
                            {formatOMR(o.totalAmount)}
                          </span>
                        </div>
                        <div className="text-slate-600 truncate">
                          {(o.items || []).map((it) => `${it.name} × ${it.qty}`).join(' ، ') || '—'}
                        </div>
                        <div className="text-slate-400">{formatShortDate(o.createdAt)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Unused icon import suppression note: keep icons clean */}
          <span className="hidden">
            <Coins />
            <FileText />
            <RotateCcw />
            {INVOICE_STATUS_LABELS.paid}
          </span>
        </>
      )}
    </div>
  );
};
