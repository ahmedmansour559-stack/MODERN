import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  BarChart3,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Coins,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Landmark,
  Layers,
  MessageCircle,
  Package,
  Phone,
  Printer,
  Receipt,
  Search,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import type { Timestamp } from 'firebase/firestore';
import { computeTreasuryBalances } from './AccountingPanel';
import { SearchableEntitySelect, type EntityOption } from './SearchableEntitySelect';
import { VoucherPrintModal, type PrintableVoucher } from './VoucherPrintModal';
import {
  CategoryProfitsReport,
  ItemMovementReport,
  ServiceItemsCatalogBox,
} from './SmartCategoryAndItemReports';
import { CustomerStatementReport } from './CustomerStatementReport';
import { SupplierStatementReport } from './SupplierStatementReport';
import { buildDualPartyIndex, describeDualNetCombined } from '../lib/dualPartyUtils';
import {
  buildPeriodWindow,
  formatMonthLabel,
  isTimestampInWindow,
  tsToLocalYmd,
  type ReportPeriodPreset,
} from '../lib/reportDateUtils';
import { exportTableToExcel } from '../lib/excelUtils';
import { smartMatch } from '../lib/smartSearch';
import { scrollActiveRowIntoView, useViewportPageSize } from '../lib/useViewportPageSize';
import {
  formatOMR,
  formatShortDate,
  getExpenseDetails,
  INVOICE_STATUS_LABELS,
  isServiceProduct,
  isTreasuryOpeningRecord,
  parseTreasuryOpeningBalances,
  QUOTATION_STATUS_LABELS,
  TICKET_STATUS_LABELS,
  TREASURY_ACCOUNT_LABELS,
  type CustomerLedger,
  type CustomerReceiptRecord,
  type ExpenseRecord,
  type GranularPermissions,
  type Invoice,
  type MaintenanceTicket,
  type OrderRecord,
  type Product,
  type PurchaseRecord,
  type Quotation,
  type ReturnRecord,
  type StoreCategory,
  type Supplier,
  type ToastTone,
  type TreasuryAccount,
  type TreasuryTransfer,
} from '../types';

interface OwnerReportsPanelProps {
  isOwner?: boolean;
  granularPermissions?: GranularPermissions;
  canViewProfits?: boolean;
  orders: OrderRecord[];
  tickets: MaintenanceTicket[];
  invoices: Invoice[];
  quotations: Quotation[];
  products: Product[];
  customCategories?: StoreCategory[];
  suppliers: Supplier[];
  customersLedger: CustomerLedger[];
  purchases: PurchaseRecord[];
  expenses: ExpenseRecord[];
  receipts: CustomerReceiptRecord[];
  returnsLedger: ReturnRecord[];
  transfers: TreasuryTransfer[];
  approvedStaffSignature?: string;
  ownerSignature?: string;
  ownerName?: string;
  onConvertServiceToGoods?: (product: Product) => Promise<void>;
  onNotify: (msg: string, tone?: ToastTone) => void;
}

type ReportTab =
  | 'overview'
  | 'customer_statement'
  | 'supplier_statement'
  | 'categories'
  | 'item_movement'
  | 'services'
  | 'vouchers'
  | 'accounts'
  | 'sales'
  | 'purchases'
  | 'expenses'
  | 'debts'
  | 'maintenance'
  | 'quotations'
  | 'custom'
  | 'marketing';

interface MarketingCustomer {
  key: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  ordersCount: number;
  ordersTotal: number;
  ticketsCount: number;
  deliveredMaintenanceTotal: number;
  quotesTotal: number;
  hasOrder: boolean;
  hasTicket: boolean;
  lastActivityMs: number;
  lastActivityTs?: Timestamp | null;
}

type SourceFilter = 'all' | 'orders' | 'maintenance' | 'both';

function normalizePhoneDigits(raw: string): string {
  const western = raw.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  return western.replace(/\D/g, '');
}

function toWhatsAppNumber(digits: string): string {
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('968')) return digits;
  if (digits.length === 8) return `968${digits}`;
  return digits;
}

function tsToDateStr(ts?: Timestamp | null): string {
  return tsToLocalYmd(ts);
}

export const OwnerReportsPanel: React.FC<OwnerReportsPanelProps> = ({
  isOwner = true,
  granularPermissions,
  canViewProfits = true,
  orders,
  tickets,
  invoices,
  quotations,
  products,
  customCategories = [],
  suppliers,
  customersLedger,
  purchases,
  expenses,
  receipts,
  returnsLedger,
  transfers,
  approvedStaffSignature = '',
  ownerSignature = '',
  ownerName = 'المالك / الإدارة',
  onConvertServiceToGoods,
  onNotify,
}) => {
  const productOptions = useMemo<EntityOption[]>(
    () =>
      products.map((p) => ({
        id: p.id,
        label: p.name,
        sublabel: isServiceProduct(p) ? `${p.brand} · خدمة` : `${p.brand} · متوفر: ${p.stockQty}`,
        badge: formatOMR(p.price),
        searchText: `${p.brand} ${p.specs || ''} ${isServiceProduct(p) ? 'خدمة service' : ''}`,
      })),
    [products],
  );

  const [subTab, setSubTab] = useState<ReportTab>(() => (canViewProfits ? 'overview' : 'sales'));
  const [statementCustomerKey, setStatementCustomerKey] = useState<string>('');
  const [statementSupplierKey, setStatementSupplierKey] = useState<string>('');
  const openCustomerStatement = (customerKey: string) => {
    setStatementCustomerKey(customerKey);
    setSubTab('customer_statement');
    window.requestAnimationFrame(() => {
      reportsRootRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  };
  const openSupplierStatement = (supplierKey: string) => {
    setStatementSupplierKey(supplierKey);
    setSubTab('supplier_statement');
    window.requestAnimationFrame(() => {
      reportsRootRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  };

  // Dual-party reconciliation index (parties registered as BOTH Customer & Supplier)
  const dualPartyIndex = useMemo(
    () =>
      buildDualPartyIndex({
        customersLedger,
        suppliers,
        invoices,
        receipts,
        purchases,
        expenses,
      }),
    [customersLedger, suppliers, invoices, receipts, purchases, expenses],
  );
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [copiedAll, setCopiedAll] = useState(false);
  const [printableVoucher, setPrintableVoucher] = useState<PrintableVoucher | null>(null);
  const [selectedBySection, setSelectedBySection] = useState<Record<string, Set<string>>>({});

  const isRowSelected = (section: string, id: string) =>
    Boolean(selectedBySection[section]?.has(id));

  const toggleRowSelect = (section: string, id: string) => {
    setSelectedBySection((prev) => {
      const next = new Set(prev[section] ?? []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { ...prev, [section]: next };
    });
  };

  const toggleAllSelect = (section: string, ids: string[], checked: boolean) => {
    setSelectedBySection((prev) => ({
      ...prev,
      [section]: checked ? new Set(ids) : new Set(),
    }));
  };

  const clearSectionSelect = (section: string) => {
    setSelectedBySection((prev) => {
      if (!prev[section] || prev[section].size === 0) return prev;
      return { ...prev, [section]: new Set() };
    });
  };

  const pickSelectedOrAll = <T,>(
    section: string,
    items: T[],
    getId: (item: T) => string,
  ): { rows: T[]; isPartial: boolean } => {
    const set = selectedBySection[section];
    if (!set || set.size === 0) return { rows: items, isPartial: false };
    const matched = items.filter((it) => set.has(getId(it)));
    return matched.length > 0 ? { rows: matched, isPartial: true } : { rows: items, isPartial: false };
  };

  const countSelected = <T,>(section: string, items: T[], getId: (item: T) => string): number => {
    const set = selectedBySection[section];
    if (!set || set.size === 0) return 0;
    let count = 0;
    for (const it of items) {
      if (set.has(getId(it))) count++;
    }
    return count;
  };

  const renderSelectionBar = (section: string, selectedCount: number, extraLabel?: string) =>
    selectedCount > 0 ? (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/90 px-3 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-2 font-bold text-emerald-950">
          <span>تم تحديد {selectedCount} سجل</span>
          {extraLabel && <span className="text-emerald-700 tabular-nums">{extraLabel}</span>}
        </div>
        <button
          type="button"
          onClick={() => clearSectionSelect(section)}
          className="rounded-md border border-emerald-300 bg-white px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
        >
          إلغاء التحديد
        </button>
      </div>
    ) : null;

  // Global Smart Date Period State (Today / Yesterday / Week / Month / Prev Month / Year / All / Custom + Prev/Next)
  const [periodPreset, setPeriodPreset] = useState<ReportPeriodPreset>('month');
  const [periodOffset, setPeriodOffset] = useState(0);
  const [periodCustomFrom, setPeriodCustomFrom] = useState('');
  const [periodCustomTo, setPeriodCustomTo] = useState('');

  const dateWindow = useMemo(
    () => buildPeriodWindow(periodPreset, periodOffset, periodCustomFrom, periodCustomTo),
    [periodPreset, periodOffset, periodCustomFrom, periodCustomTo],
  );

  const selectPeriodPreset = (next: ReportPeriodPreset) => {
    setPeriodPreset(next);
    setPeriodOffset(0);
  };

  const shiftPeriod = (dir: -1 | 1) => {
    if (periodPreset === 'all') {
      setPeriodPreset('month');
      setPeriodOffset(dir);
      return;
    }
    if (periodPreset === 'custom') {
      setPeriodPreset('month');
      setPeriodOffset(dir);
      return;
    }
    setPeriodOffset((prev) => prev + dir);
  };

  // Rich Per-Tab Filters (Sales, Purchases, Expenses, Quotations, Vouchers)
  const [salesSearch, setSalesSearch] = useState('');
  const [salesItemFilter, setSalesItemFilter] = useState('');
  const [salesStaffFilter, setSalesStaffFilter] = useState('all');
  const [salesAccountFilter, setSalesAccountFilter] = useState<'all' | TreasuryAccount>('all');
  const [salesStatusFilter, setSalesStatusFilter] = useState<'all' | 'paid' | 'issued' | 'draft'>('all');

  const [purSearch, setPurSearch] = useState('');
  const [purItemFilter, setPurItemFilter] = useState('');
  const [purStaffFilter, setPurStaffFilter] = useState('all');
  const [purAccountFilter, setPurAccountFilter] = useState<'all' | TreasuryAccount>('all');
  const [purPayStatusFilter, setPurPayStatusFilter] = useState<'all' | 'paid' | 'partial' | 'unpaid'>('all');

  const [expSearch, setExpSearch] = useState('');
  const [expCatFilter, setExpCatFilter] = useState('all');
  const [expStaffFilter, setExpStaffFilter] = useState('all');
  const [expAccountFilter, setExpAccountFilter] = useState<'all' | TreasuryAccount>('all');
  const [expKindFilter, setExpKindFilter] = useState<'all' | 'operating' | 'supplier'>('all');

  const [quoSearch, setQuoSearch] = useState('');
  const [quoItemFilter, setQuoItemFilter] = useState('');
  const [quoStaffFilter, setQuoStaffFilter] = useState('all');
  const [quoStatusFilter, setQuoStatusFilter] = useState<'all' | Quotation['status']>('all');

  // Vouchers report filters (Payment Vouchers + Receipt Vouchers)
  const [voucherTypeFilter, setVoucherTypeFilter] = useState<
    'all' | 'receipt' | 'expense' | 'supplier_payment'
  >('all');
  const [voucherAccountFilter, setVoucherAccountFilter] = useState<'all' | TreasuryAccount>('all');
  const [voucherStaffFilter, setVoucherStaffFilter] = useState('all');
  const [voucherSearch, setVoucherSearch] = useState('');
  const [voucherFromDate, setVoucherFromDate] = useState('');
  const [voucherToDate, setVoucherToDate] = useState('');

  // Accounts & Treasury Ledger filters
  const [ledgerAccountFilter, setLedgerAccountFilter] = useState<'all' | TreasuryAccount>('all');
  const [ledgerSearch, setLedgerSearch] = useState('');

  // Services Revenue Report filters
  const [serviceSearch, setServiceSearch] = useState('');
  const [serviceFromDate, setServiceFromDate] = useState('');
  const [serviceToDate, setServiceToDate] = useState('');

  // Flexible Custom Report filters (by item, date range, qty, seller/technician)
  const [filterItem, setFilterItem] = useState('');
  const [filterActor, setFilterActor] = useState('');
  const [filterFromDate, setFilterFromDate] = useState('');
  const [filterToDate, setFilterToDate] = useState('');
  const [filterMinQty, setFilterMinQty] = useState('');

  // Debts & Receivables tab: search, sort, balance filter & viewport-adaptive pagination
  const DEBTS_PAGE_SIZE = useViewportPageSize({ rowHeight: 36, chromeOffset: 420, minRows: 8, maxRows: 22 });
  const [custDebtSearch, setCustDebtSearch] = useState('');
  const [custDebtSortBy, setCustDebtSortBy] = useState<'amount' | 'name' | 'status' | 'phone'>('amount');
  const [custDebtSortDir, setCustDebtSortDir] = useState<'asc' | 'desc'>('desc');
  const [custDebtFilter, setCustDebtFilter] = useState<'all' | 'debit' | 'credit' | 'zero'>('all');
  const [custDebtPage, setCustDebtPage] = useState(1);

  const [supDebtSearch, setSupDebtSearch] = useState('');
  const [supDebtSortBy, setSupDebtSortBy] = useState<'amount' | 'name' | 'status' | 'phone'>('amount');
  const [supDebtSortDir, setSupDebtSortDir] = useState<'asc' | 'desc'>('desc');
  const [supDebtFilter, setSupDebtFilter] = useState<'all' | 'credit' | 'debit' | 'zero'>('all');
  const [supDebtPage, setSupDebtPage] = useState(1);
  const [activeDebtPane, setActiveDebtPane] = useState<'customers' | 'suppliers'>('customers');
  const [activeCustDebtIdx, setActiveCustDebtIdx] = useState<number>(-1);
  const [activeSupDebtIdx, setActiveSupDebtIdx] = useState<number>(-1);
  const reportsRootRef = useRef<HTMLDivElement>(null);

  const toggleCustDebtSort = (field: 'amount' | 'name' | 'status' | 'phone') => {
    if (custDebtSortBy === field) {
      setCustDebtSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setCustDebtSortBy(field);
      setCustDebtSortDir(field === 'name' || field === 'phone' ? 'asc' : 'desc');
    }
    setCustDebtPage(1);
    setActiveCustDebtIdx(0);
  };

  const toggleSupDebtSort = (field: 'amount' | 'name' | 'status' | 'phone') => {
    if (supDebtSortBy === field) {
      setSupDebtSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSupDebtSortBy(field);
      setSupDebtSortDir(field === 'name' || field === 'phone' ? 'asc' : 'desc');
    }
    setSupDebtPage(1);
    setActiveSupDebtIdx(0);
  };

  // Estimate COGS for invoices & orders using recorded costTotal or product costPrice lookup
  const productCostLookup = useMemo(() => {
    const map = new Map<string, number>();
    products.forEach((p) => {
      const c = Number(p.costPrice) || 0;
      map.set(p.name.trim().toLowerCase(), c);
      map.set(p.id, c);
    });
    return map;
  }, [products]);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    products.forEach((p) => map.set(p.id, p));
    return map;
  }, [products]);

  // Helper: compute exact Cost & Net Profit (excluding VAT) for any sales invoice
  const getInvoiceCostAndProfit = (inv: Invoice) => {
    let cost = typeof inv.costTotal === 'number' && inv.costTotal > 0 ? inv.costTotal : 0;
    if (cost <= 0) {
      cost = (inv.items || []).reduce((sum, it) => {
        const qty = Number(it.qty) || 0;
        const unitCost =
          Number(it.unitCost) > 0
            ? Number(it.unitCost)
            : (it.productId ? productCostLookup.get(it.productId) : undefined) ??
              productCostLookup.get((it.description || '').trim().toLowerCase()) ??
              0;
        return sum + qty * unitCost;
      }, 0);
    }
    const netSale = Math.max(0, (Number(inv.totalAmount) || 0) - (Number(inv.taxAmount) || 0));
    const profit = netSale - cost;
    return { cost, netSale, profit };
  };

  // Distinct staff & expense categories across records for dropdown filters
  const allStaffNames = useMemo(() => {
    const set = new Set<string>();
    invoices.forEach((i) => {
      const n = (i.staffSignedName || i.createdByName || '').trim();
      if (n) set.add(n);
    });
    purchases.forEach((p) => {
      const n = (p.createdByName || '').trim();
      if (n) set.add(n);
    });
    expenses.forEach((e) => {
      const n = (e.createdByName || '').trim();
      if (n) set.add(n);
    });
    receipts.forEach((r) => {
      const n = (r.createdByName || '').trim();
      if (n) set.add(n);
    });
    quotations.forEach((q) => {
      const n = (q.createdByName || '').trim();
      if (n) set.add(n);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [invoices, purchases, expenses, receipts, quotations]);

  const allExpenseCategories = useMemo(() => {
    const set = new Set<string>();
    expenses.forEach((e) => {
      if (!e.isSupplierPayment && e.category?.trim()) set.add(e.category.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [expenses]);

  // Period-aware P&L calculator (used for BOTH current selected period AND previous comparison period!)
  const computeWindowPnL = (fromStr: string, toStr: string) => {
    const winOrders = orders.filter(
      (o) => o.status !== 'cancelled' && isTimestampInWindow(o.createdAt, fromStr, toStr),
    );
    const winInvoices = invoices.filter((inv) => isTimestampInWindow(inv.createdAt, fromStr, toStr));
    const winTickets = tickets.filter(
      (t) => t.status !== 'cancelled' && isTimestampInWindow(t.createdAt, fromStr, toStr),
    );
    const winPurchases = purchases.filter((p) => isTimestampInWindow(p.createdAt, fromStr, toStr));
    const winExpenses = expenses.filter((e) => isTimestampInWindow(e.createdAt, fromStr, toStr));
    const winReceipts = receipts.filter((r) => isTimestampInWindow(r.createdAt, fromStr, toStr));
    const winReturns = returnsLedger.filter((r) => isTimestampInWindow(r.createdAt, fromStr, toStr));

    const ordersRev = winOrders.reduce((s, o) => s + (o.totalAmount || 0), 0);
    const ordersCogs = winOrders.reduce((s, o) => {
      return (
        s +
        o.items.reduce((is, it) => {
          const uc =
            productCostLookup.get(it.productId) ??
            productCostLookup.get(it.name.trim().toLowerCase()) ??
            0;
          return is + uc * (it.qty || 0);
        }, 0)
      );
    }, 0);

    const directInv = winInvoices.filter((inv) => inv.linkedType !== 'order');
    const directInvRev = directInv.reduce(
      (s, inv) => s + Math.max(0, (Number(inv.totalAmount) || 0) - (Number(inv.taxAmount) || 0)),
      0,
    );
    const invCogs = winInvoices.reduce((s, inv) => s + getInvoiceCostAndProfit(inv).cost, 0);

    const invoicedTicketIds = new Set(
      invoices.filter((i) => i.linkedType === 'maintenance').map((i) => i.linkedId),
    );
    const uninvoicedMaintRev = winTickets
      .filter((t) => t.status === 'delivered' && !invoicedTicketIds.has(t.id))
      .reduce((s, t) => s + (t.quoteAmount || 0), 0);
    const maintPartsCost = winTickets.reduce(
      (s, t) =>
        s + (t.partsUsed || []).reduce((ps, p) => ps + (p.unitCost || 0) * (p.qty || 0), 0),
      0,
    );

    const totalRevenue = ordersRev + directInvRev + uninvoicedMaintRev;
    const salesReturns = winReturns
      .filter((r) => r.returnType === 'sales')
      .reduce((s, r) => s + (r.totalAmount || 0), 0);
    const purchaseReturns = winReturns
      .filter((r) => r.returnType === 'purchase')
      .reduce((s, r) => s + (r.totalAmount || 0), 0);
    const netRevenue = Math.max(0, totalRevenue - salesReturns);
    const totalCogs = ordersCogs + invCogs + maintPartsCost;
    const grossProfit = netRevenue - totalCogs;
    const operatingExpenses = winExpenses
      .filter((e) => !e.isSupplierPayment)
      .reduce((s, e) => s + (e.amount || 0), 0);
    const supplierPayments = winExpenses
      .filter((e) => Boolean(e.isSupplierPayment))
      .reduce((s, e) => s + (e.amount || 0), 0);
    const netProfit = grossProfit - operatingExpenses;
    const totalPurchases = winPurchases.reduce((s, p) => s + (p.totalAmount || 0), 0);
    const totalReceipts = winReceipts.reduce((s, r) => s + (r.amount || 0), 0);
    const marginPct = netRevenue > 0 ? (netProfit / netRevenue) * 100 : 0;
    const avgInvoice = winInvoices.length > 0 ? directInvRev / winInvoices.length : 0;

    return {
      invoicesCount: winInvoices.length,
      purchasesCount: winPurchases.length,
      expensesCount: winExpenses.length,
      receiptsCount: winReceipts.length,
      totalRevenue,
      salesReturns,
      purchaseReturns,
      netRevenue,
      totalCogs,
      grossProfit,
      operatingExpenses,
      supplierPayments,
      netProfit,
      marginPct,
      totalPurchases,
      totalReceipts,
      avgInvoice,
    };
  };

  const periodAnalytics = useMemo(() => {
    const current = computeWindowPnL(dateWindow.fromStr, dateWindow.toStr);
    const previous =
      dateWindow.prevFromStr && dateWindow.prevToStr
        ? computeWindowPnL(dateWindow.prevFromStr, dateWindow.prevToStr)
        : null;

    const pctChange = (cur: number, prev: number | undefined): number | null => {
      if (prev === undefined || Math.abs(prev) < 0.001) return null;
      return ((cur - prev) / Math.abs(prev)) * 100;
    };

    // Build Daily or Monthly trend breakdown for the selected period!
    const bucketMap = new Map<
      string,
      {
        key: string;
        label: string;
        invoicesCount: number;
        revenue: number;
        cost: number;
        expenses: number;
        purchases: number;
      }
    >();

    const keyForTs = (ts?: Timestamp | null) => {
      const ymd = tsToLocalYmd(ts);
      if (!ymd) return '';
      return dateWindow.granularity === 'day' ? ymd : ymd.slice(0, 7);
    };

    const ensureBucket = (key: string) => {
      let b = bucketMap.get(key);
      if (!b) {
        b = {
          key,
          label: dateWindow.granularity === 'day' ? key : formatMonthLabel(key),
          invoicesCount: 0,
          revenue: 0,
          cost: 0,
          expenses: 0,
          purchases: 0,
        };
        bucketMap.set(key, b);
      }
      return b;
    };

    const staffMap = new Map<string, { name: string; count: number; sales: number; profit: number }>();
    const custMap = new Map<string, { name: string; count: number; sales: number; profit: number }>();

    invoices
      .filter((inv) => isTimestampInWindow(inv.createdAt, dateWindow.fromStr, dateWindow.toStr))
      .forEach((inv) => {
        const k = keyForTs(inv.createdAt);
        const { cost, netSale, profit } = getInvoiceCostAndProfit(inv);
        if (k) {
          const b = ensureBucket(k);
          b.invoicesCount += 1;
          b.revenue += netSale;
          b.cost += cost;
        }
        const sName = (inv.staffSignedName || inv.createdByName || 'الإدارة').trim();
        const st = staffMap.get(sName) || { name: sName, count: 0, sales: 0, profit: 0 };
        st.count += 1;
        st.sales += netSale;
        st.profit += profit;
        staffMap.set(sName, st);

        const cName = (inv.customerName || 'عميل نقدي').trim();
        const ct = custMap.get(cName) || { name: cName, count: 0, sales: 0, profit: 0 };
        ct.count += 1;
        ct.sales += netSale;
        ct.profit += profit;
        custMap.set(cName, ct);
      });

    expenses
      .filter(
        (e) =>
          !e.isSupplierPayment &&
          isTimestampInWindow(e.createdAt, dateWindow.fromStr, dateWindow.toStr),
      )
      .forEach((e) => {
        const k = keyForTs(e.createdAt);
        if (k) ensureBucket(k).expenses += Number(e.amount) || 0;
      });

    purchases
      .filter((p) => isTimestampInWindow(p.createdAt, dateWindow.fromStr, dateWindow.toStr))
      .forEach((p) => {
        const k = keyForTs(p.createdAt);
        if (k) ensureBucket(k).purchases += Number(p.totalAmount) || 0;
      });

    const trendRows = Array.from(bucketMap.values())
      .map((b) => {
        const netProfit = b.revenue - b.cost - b.expenses;
        const marginPct = b.revenue > 0 ? (netProfit / b.revenue) * 100 : 0;
        return { ...b, netProfit, marginPct };
      })
      .sort((a, b) => b.key.localeCompare(a.key));

    const maxTrendRev = Math.max(1, ...trendRows.map((r) => r.revenue));
    const topStaff = Array.from(staffMap.values()).sort((a, b) => b.profit - a.profit).slice(0, 6);
    const topCustomers = Array.from(custMap.values()).sort((a, b) => b.sales - a.sales).slice(0, 6);

    return {
      current,
      previous,
      revenueDeltaPct: pctChange(current.netRevenue, previous?.netRevenue),
      profitDeltaPct: pctChange(current.netProfit, previous?.netProfit),
      expenseDeltaPct: pctChange(current.operatingExpenses, previous?.operatingExpenses),
      trendRows,
      maxTrendRev,
      topStaff,
      topCustomers,
    };
  }, [
    orders,
    invoices,
    tickets,
    purchases,
    expenses,
    receipts,
    returnsLedger,
    productCostLookup,
    dateWindow,
  ]);

  // Filtered Sales Invoices (Global Date Period + Search + Item + Staff + Account + Status)
  const filteredSalesInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (!isTimestampInWindow(inv.createdAt, dateWindow.fromStr, dateWindow.toStr)) return false;
      if (salesStatusFilter !== 'all' && inv.status !== salesStatusFilter) return false;
      if (salesAccountFilter !== 'all' && (inv.paymentAccount || 'cash') !== salesAccountFilter) {
        return false;
      }
      if (salesStaffFilter !== 'all') {
        const staff = (inv.staffSignedName || inv.createdByName || '').trim();
        if (staff !== salesStaffFilter) return false;
      }
      if (salesItemFilter.trim()) {
        const hasItem = (inv.items || []).some((it) => smartMatch(salesItemFilter, it.description));
        if (!hasItem) return false;
      }
      if (
        salesSearch.trim() &&
        !smartMatch(
          salesSearch,
          inv.invoiceCode,
          inv.customerName,
          inv.customerPhone,
          inv.staffSignedName,
          inv.createdByName,
          inv.notes,
        )
      ) {
        return false;
      }
      return true;
    });
  }, [
    invoices,
    dateWindow,
    salesStatusFilter,
    salesAccountFilter,
    salesStaffFilter,
    salesItemFilter,
    salesSearch,
  ]);

  // Filtered Purchases (Global Date Period + Search + Item + Staff + Account + Payment Status)
  const filteredPurchases = useMemo(() => {
    return purchases.filter((p) => {
      if (!isTimestampInWindow(p.createdAt, dateWindow.fromStr, dateWindow.toStr)) return false;
      if (purAccountFilter !== 'all' && (p.paymentAccount || 'cash') !== purAccountFilter) {
        return false;
      }
      if (purStaffFilter !== 'all' && (p.createdByName || '').trim() !== purStaffFilter) {
        return false;
      }
      const rem = Math.max(0, (Number(p.totalAmount) || 0) - (Number(p.paidAmount) || 0));
      if (purPayStatusFilter === 'paid' && rem > 0.001) return false;
      if (purPayStatusFilter === 'unpaid' && (Number(p.paidAmount) || 0) > 0.001) return false;
      if (
        purPayStatusFilter === 'partial' &&
        (rem <= 0.001 || (Number(p.paidAmount) || 0) <= 0.001)
      ) {
        return false;
      }
      if (purItemFilter.trim()) {
        const hasItem = (p.items || []).some((it) => smartMatch(purItemFilter, it.name, it.sku));
        if (!hasItem) return false;
      }
      if (
        purSearch.trim() &&
        !smartMatch(purSearch, p.purchaseCode, p.supplierName, p.supplierPhone, p.createdByName, p.notes)
      ) {
        return false;
      }
      return true;
    });
  }, [
    purchases,
    dateWindow,
    purAccountFilter,
    purStaffFilter,
    purPayStatusFilter,
    purItemFilter,
    purSearch,
  ]);

  // Filtered Expenses (Global Date Period + Search + Category + Staff + Account + Kind)
  const filteredExpenses = useMemo(() => {
    return expenses.filter((ex) => {
      if (!isTimestampInWindow(ex.createdAt, dateWindow.fromStr, dateWindow.toStr)) return false;
      if (expKindFilter === 'operating' && ex.isSupplierPayment) return false;
      if (expKindFilter === 'supplier' && !ex.isSupplierPayment) return false;
      if (expCatFilter !== 'all' && (ex.category || '').trim() !== expCatFilter) return false;
      if (expAccountFilter !== 'all' && (ex.paymentAccount || 'cash') !== expAccountFilter) {
        return false;
      }
      if (expStaffFilter !== 'all' && (ex.createdByName || '').trim() !== expStaffFilter) {
        return false;
      }
      if (
        expSearch.trim() &&
        !smartMatch(
          expSearch,
          ex.voucherCode,
          ex.title,
          ex.category,
          ex.supplierName,
          ex.referenceNumber,
          ex.beneficiary,
          ex.createdByName,
          ex.notes,
        )
      ) {
        return false;
      }
      return true;
    });
  }, [
    expenses,
    dateWindow,
    expKindFilter,
    expCatFilter,
    expAccountFilter,
    expStaffFilter,
    expSearch,
  ]);

  // Filtered Quotations (Global Date Period + Search + Item + Staff + Status)
  const filteredQuotations = useMemo(() => {
    return quotations.filter((q) => {
      if (!isTimestampInWindow(q.createdAt, dateWindow.fromStr, dateWindow.toStr)) return false;
      if (quoStatusFilter !== 'all' && q.status !== quoStatusFilter) return false;
      if (quoStaffFilter !== 'all' && (q.createdByName || '').trim() !== quoStaffFilter) {
        return false;
      }
      if (quoItemFilter.trim()) {
        const hasItem = (q.items || []).some((it) => smartMatch(quoItemFilter, it.description));
        if (!hasItem) return false;
      }
      if (
        quoSearch.trim() &&
        !smartMatch(
          quoSearch,
          q.quotationCode,
          q.customerName,
          q.customerPhone,
          q.customerCompany,
          q.createdByName,
          q.notes,
        )
      ) {
        return false;
      }
      return true;
    });
  }, [quotations, dateWindow, quoStatusFilter, quoStaffFilter, quoItemFilter, quoSearch]);

  // Dedicated Services Revenue Analytics (explicit isService OR legacy items containing "service" / "install" / Arabic service terms)
  const serviceReport = useMemo(() => {
    type ServiceLineEntry = {
      id: string;
      dateStr: string;
      dateLabel: string;
      docCode: string;
      source: 'فاتورة بيع' | 'طلب متجر' | 'كرت صيانة';
      serviceName: string;
      customerName: string;
      qty: number;
      unitPrice: number;
      total: number;
      staffName: string;
    };

    const allServiceRows: ServiceLineEntry[] = [];
    let totalGoodsRevenue = 0;

    const matchProductByName = new Map<string, Product>();
    products.forEach((p) => matchProductByName.set(p.name.trim().toLowerCase(), p));

    // 1. Sales Invoices
    invoices.forEach((inv) => {
      const dStr = tsToDateStr(inv.createdAt);
      const dLabel = formatShortDate(inv.createdAt);
      (inv.items || []).forEach((it, idx) => {
        const linkedProd =
          (it.productId ? productById.get(it.productId) : undefined) ||
          matchProductByName.get((it.description || '').trim().toLowerCase());
        const lineTotal = (Number(it.qty) || 1) * (Number(it.unitPrice) || 0);
        const isSvc =
          isServiceProduct(linkedProd) ||
          isServiceProduct({ description: it.description });
        if (isSvc) {
          allServiceRows.push({
            id: `svc-inv-${inv.id}-${idx}`,
            dateStr: dStr,
            dateLabel: dLabel,
            docCode: inv.invoiceCode,
            source: 'فاتورة بيع',
            serviceName: it.description || linkedProd?.name || 'خدمة',
            customerName: inv.customerName,
            qty: Number(it.qty) || 1,
            unitPrice: Number(it.unitPrice) || 0,
            total: lineTotal,
            staffName: inv.createdByName || 'الإدارة',
          });
        } else {
          totalGoodsRevenue += lineTotal;
        }
      });
    });

    // 2. Non-invoiced Delivered Maintenance Tickets (pure maintenance service income)
    const invoicedTicketIds = new Set(
      invoices.filter((i) => i.linkedType === 'maintenance').map((i) => i.linkedId),
    );
    tickets
      .filter((t) => t.status === 'delivered' && !invoicedTicketIds.has(t.id) && (t.quoteAmount || 0) > 0)
      .forEach((t) => {
        const partsTotal = (t.partsUsed || []).reduce(
          (s, part) => s + (Number(part.unitPrice) || 0) * (Number(part.qty) || 0),
          0,
        );
        const laborRevenue = Math.max(0, (Number(t.quoteAmount) || 0) - partsTotal);
        if (laborRevenue > 0) {
          allServiceRows.push({
            id: `svc-tkt-${t.id}`,
            dateStr: tsToDateStr(t.createdAt),
            dateLabel: formatShortDate(t.createdAt),
            docCode: t.ticketCode,
            source: 'كرت صيانة',
            serviceName: `صيانة ${t.deviceType} ${t.deviceBrand}`,
            customerName: t.customerName,
            qty: 1,
            unitPrice: laborRevenue,
            total: laborRevenue,
            staffName: t.assignedTechName || t.staffSignedName || 'فني الصيانة',
          });
        }
      });

    // Apply user filters
    const filteredRows = allServiceRows.filter((r) => {
      if (serviceFromDate && r.dateStr && r.dateStr < serviceFromDate) return false;
      if (serviceToDate && r.dateStr && r.dateStr > serviceToDate) return false;
      if (
        serviceSearch.trim() &&
        !smartMatch(serviceSearch, r.serviceName, r.docCode, r.customerName, r.staffName, r.source)
      ) {
        return false;
      }
      return true;
    });

    const totalServiceRevenue = allServiceRows.reduce((s, r) => s + r.total, 0);
    const filteredServiceRevenue = filteredRows.reduce((s, r) => s + r.total, 0);
    const filteredServiceQty = filteredRows.reduce((s, r) => s + r.qty, 0);

    // Group by service name for top services summary
    const groupedMap = new Map<string, { name: string; count: number; total: number }>();
    filteredRows.forEach((r) => {
      const key = r.serviceName.trim().toLowerCase();
      const prev = groupedMap.get(key) || { name: r.serviceName.trim(), count: 0, total: 0 };
      prev.count += r.qty;
      prev.total += r.total;
      groupedMap.set(key, prev);
    });
    const byServiceName = Array.from(groupedMap.values()).sort((a, b) => b.total - a.total);

    const combined = totalServiceRevenue + totalGoodsRevenue;
    const serviceSharePercent = combined > 0 ? (totalServiceRevenue / combined) * 100 : 0;

    return {
      allServiceRows,
      filteredRows,
      totalServiceRevenue,
      filteredServiceRevenue,
      filteredServiceQty,
      totalGoodsRevenue,
      serviceSharePercent,
      byServiceName,
      catalogServiceCount: products.filter((p) => isServiceProduct(p)).length,
    };
  }, [invoices, tickets, products, productById, serviceSearch, serviceFromDate, serviceToDate]);

  const financial = useMemo(() => {
    const activeOrders = orders.filter((o) => o.status !== 'cancelled');
    const ordersRevenue = activeOrders.reduce((s, o) => s + (o.totalAmount || 0), 0);
    const ordersCogs = activeOrders.reduce((s, o) => {
      const itemCost = o.items.reduce((is, it) => {
        const unitCost =
          productCostLookup.get(it.productId) ??
          productCostLookup.get(it.name.trim().toLowerCase()) ??
          0;
        return is + unitCost * (it.qty || 0);
      }, 0);
      return s + itemCost;
    }, 0);

    // Direct/non-order invoices to avoid double-counting orders already linked
    const directInvoices = invoices.filter((inv) => inv.linkedType !== 'order');
    const allInvoicesTotal = invoices.reduce((s, inv) => s + (inv.totalAmount || 0), 0);
    const directInvoicesRevenue = directInvoices.reduce(
      (s, inv) => s + (inv.totalAmount || 0),
      0,
    );

    const invoicesCogs = invoices.reduce((s, inv) => {
      if (typeof inv.costTotal === 'number' && inv.costTotal > 0) {
        return s + inv.costTotal;
      }
      const inferred = inv.items.reduce((is, it) => {
        const unitCost = productCostLookup.get(it.description.trim().toLowerCase()) ?? 0;
        return is + unitCost * (it.qty || 0);
      }, 0);
      return s + inferred;
    }, 0);

    const activeTickets = tickets.filter((t) => t.status !== 'cancelled');
    const deliveredTickets = activeTickets.filter((t) => t.status === 'delivered');
    const deliveredMaintenanceTotal = deliveredTickets.reduce(
      (s, t) => s + (t.quoteAmount || 0),
      0,
    );
    const maintenancePartsCost = activeTickets.reduce((s, t) => {
      const parts = t.partsUsed || [];
      return s + parts.reduce((ps, p) => ps + (p.unitCost || 0) * (p.qty || 0), 0);
    }, 0);

    // Avoid double-counting maintenance tickets that already have a linked invoice
    const invoicedTicketIds = new Set(
      invoices.filter((i) => i.linkedType === 'maintenance').map((i) => i.linkedId),
    );
    const uninvoicedDeliveredMaint = deliveredTickets
      .filter((t) => !invoicedTicketIds.has(t.id))
      .reduce((s, t) => s + (t.quoteAmount || 0), 0);

    const totalRevenue = ordersRevenue + directInvoicesRevenue + uninvoicedDeliveredMaint;

    const totalPurchases = purchases.reduce((s, p) => s + (p.totalAmount || 0), 0);
    const operatingExpensesTotal = expenses
      .filter((e) => !e.isSupplierPayment)
      .reduce((s, e) => s + (e.amount || 0), 0);
    const supplierPaymentsTotal = expenses
      .filter((e) => Boolean(e.isSupplierPayment))
      .reduce((s, e) => s + (e.amount || 0), 0);
    const totalPaymentVouchers = operatingExpensesTotal + supplierPaymentsTotal;
    const totalExpenses = operatingExpensesTotal;
    const salesReturnsTotal = returnsLedger
      .filter((r) => r.returnType === 'sales')
      .reduce((s, r) => s + (r.totalAmount || 0), 0);
    const purchaseReturnsTotal = returnsLedger
      .filter((r) => r.returnType === 'purchase')
      .reduce((s, r) => s + (r.totalAmount || 0), 0);

    const netSalesRevenue = Math.max(0, totalRevenue - salesReturnsTotal);
    const totalCogs = ordersCogs + invoicesCogs + maintenancePartsCost;
    const grossProfit = netSalesRevenue - totalCogs;
    const netProfit = grossProfit - totalExpenses;

    // Live receivables across customers (openingBalance + issued invoices - receipts)
    const custMap = new Map<string, number>();
    const custByPhone = new Map<string, string>();
    const custByName = new Map<string, string>();
    customersLedger.forEach((c) => {
      custMap.set(c.id, Number(c.openingBalance) || 0);
      const pKey = (c.phone || '').replace(/\D/g, '');
      if (pKey.length >= 6 && !custByPhone.has(pKey)) custByPhone.set(pKey, c.id);
      const nKey = c.name.trim().toLowerCase();
      if (nKey && !custByName.has(nKey)) custByName.set(nKey, c.id);
    });
    invoices.forEach((inv) => {
      if (inv.status !== 'issued') return;
      const pKey = (inv.customerPhone || '').replace(/\D/g, '');
      const cid =
        (pKey.length >= 6 ? custByPhone.get(pKey) : undefined) ||
        custByName.get((inv.customerName || '').trim().toLowerCase());
      if (cid) custMap.set(cid, (custMap.get(cid) || 0) + (Number(inv.totalAmount) || 0));
    });
    receipts.forEach((r) => {
      const pKey = (r.customerPhone || '').replace(/\D/g, '');
      const cid =
        (r.customerId && custMap.has(r.customerId) ? r.customerId : undefined) ||
        (pKey.length >= 6 ? custByPhone.get(pKey) : undefined) ||
        custByName.get((r.customerName || '').trim().toLowerCase());
      if (cid) custMap.set(cid, (custMap.get(cid) || 0) - (Number(r.amount) || 0));
    });
    const totalReceivables = Array.from(custMap.values()).reduce(
      (s, v) => s + Math.max(0, v),
      0,
    );

    // Live payables across suppliers (openingBalance + unpaid purchases - supplier debt payment vouchers)
    const totalPayables = suppliers.reduce((sum, sp) => {
      const normName = sp.name.trim().toLowerCase();
      const unpaidPurchases = purchases
        .filter(
          (p) =>
            p.supplierId === sp.id || p.supplierName.trim().toLowerCase() === normName,
        )
        .reduce((s, p) => s + ((Number(p.totalAmount) || 0) - (Number(p.paidAmount) || 0)), 0);
      const paidVouchers = expenses
        .filter(
          (e) =>
            e.isSupplierPayment &&
            ((e.supplierId && e.supplierId === sp.id) ||
              (e.supplierName && e.supplierName.trim().toLowerCase() === normName)),
        )
        .reduce((s, e) => s + (Number(e.amount) || 0), 0);
      const net = (Number(sp.openingBalance) || 0) + unpaidPurchases - paidVouchers;
      return sum + Math.max(0, net);
    }, 0);
    const totalReceipts = receipts.reduce((s, r) => s + (r.amount || 0), 0);

    const treasury = computeTreasuryBalances({
      invoices,
      purchases,
      expenses,
      receipts,
      returnsLedger,
      transfers,
    });
    const totalTreasury = treasury.cash + treasury.bank_muscat + treasury.oman_arab_bank;

    // Quotations summary
    const quotationsTotal = quotations.reduce((s, q) => s + (q.totalAmount || 0), 0);
    const convertedQuotationsCount = quotations.filter((q) => q.status === 'converted').length;

    // Build deduplicated customer marketing directory
    const map = new Map<string, MarketingCustomer>();
    const upsert = (params: {
      phone: string;
      name: string;
      ownerId: string;
      ts?: Timestamp | null;
      orderAmount?: number;
      isOrder?: boolean;
      isTicket?: boolean;
      deliveredAmount?: number;
      quoteAmount?: number;
    }) => {
      const digits = normalizePhoneDigits(params.phone);
      const key = digits.length >= 7 ? digits : `uid:${params.ownerId || params.name}`;
      const ms = params.ts?.toMillis ? params.ts.toMillis() : 0;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          name: params.name.trim() || 'عميل',
          phone: params.phone.trim(),
          normalizedPhone: digits,
          ordersCount: params.isOrder ? 1 : 0,
          ordersTotal: params.orderAmount || 0,
          ticketsCount: params.isTicket ? 1 : 0,
          deliveredMaintenanceTotal: params.deliveredAmount || 0,
          quotesTotal: params.quoteAmount || 0,
          hasOrder: Boolean(params.isOrder),
          hasTicket: Boolean(params.isTicket),
          lastActivityMs: ms,
          lastActivityTs: params.ts,
        });
      } else {
        if (ms >= existing.lastActivityMs) {
          existing.lastActivityMs = ms;
          existing.lastActivityTs = params.ts;
          if (params.name.trim()) existing.name = params.name.trim();
          if (params.phone.trim()) existing.phone = params.phone.trim();
        }
        if (params.isOrder) {
          existing.hasOrder = true;
          existing.ordersCount += 1;
          existing.ordersTotal += params.orderAmount || 0;
        }
        if (params.isTicket) {
          existing.hasTicket = true;
          existing.ticketsCount += 1;
          existing.deliveredMaintenanceTotal += params.deliveredAmount || 0;
          existing.quotesTotal += params.quoteAmount || 0;
        }
      }
    };

    orders.forEach((o) =>
      upsert({
        phone: o.customerPhone,
        name: o.customerName,
        ownerId: o.ownerId,
        ts: o.createdAt,
        isOrder: true,
        orderAmount: o.status !== 'cancelled' ? o.totalAmount || 0 : 0,
      }),
    );
    tickets.forEach((t) =>
      upsert({
        phone: t.customerPhone,
        name: t.customerName,
        ownerId: t.ownerId,
        ts: t.createdAt,
        isTicket: true,
        deliveredAmount: t.status === 'delivered' ? t.quoteAmount || 0 : 0,
        quoteAmount: t.status !== 'cancelled' ? t.quoteAmount || 0 : 0,
      }),
    );
    invoices.forEach((inv) =>
      upsert({
        phone: inv.customerPhone,
        name: inv.customerName,
        ownerId: inv.createdBy,
        ts: inv.createdAt,
        isOrder: true,
        orderAmount: inv.totalAmount || 0,
      }),
    );

    const customers = Array.from(map.values()).sort(
      (a, b) => b.lastActivityMs - a.lastActivityMs,
    );

    return {
      ordersRevenue,
      allInvoicesTotal,
      deliveredTickets,
      deliveredMaintenanceTotal,
      maintenancePartsCost,
      totalRevenue,
      netSalesRevenue,
      totalCogs,
      grossProfit,
      totalExpenses,
      operatingExpensesTotal,
      supplierPaymentsTotal,
      totalPaymentVouchers,
      netProfit,
      totalPurchases,
      salesReturnsTotal,
      purchaseReturnsTotal,
      totalReceivables,
      totalPayables,
      totalReceipts,
      treasury,
      totalTreasury,
      quotationsTotal,
      convertedQuotationsCount,
      customers,
    };
  }, [
    orders,
    tickets,
    invoices,
    quotations,
    purchases,
    expenses,
    receipts,
    returnsLedger,
    transfers,
    customersLedger,
    suppliers,
    productCostLookup,
  ]);

  // Flexible custom line-item rows (combining Invoices + Maintenance Tickets + Store Orders)
  const customRows = useMemo(() => {
    type CustomRow = {
      id: string;
      dateStr: string;
      dateLabel: string;
      docCode: string;
      source: 'فاتورة' | 'طلب متجر' | 'صيانة';
      itemName: string;
      qty: number;
      unitPrice: number;
      total: number;
      actor: string;
      customer: string;
    };

    const rows: CustomRow[] = [];

    invoices.forEach((inv) => {
      const dStr = tsToDateStr(inv.createdAt);
      const actor = inv.staffSignedName || inv.createdByName || 'إدارة المركز';
      inv.items.forEach((it, idx) => {
        rows.push({
          id: `inv-${inv.id}-${idx}`,
          dateStr: dStr,
          dateLabel: formatShortDate(inv.createdAt),
          docCode: inv.invoiceCode,
          source: 'فاتورة',
          itemName: it.description,
          qty: Number(it.qty) || 1,
          unitPrice: Number(it.unitPrice) || 0,
          total: (Number(it.qty) || 1) * (Number(it.unitPrice) || 0),
          actor,
          customer: inv.customerName,
        });
      });
    });

    orders
      .filter((o) => o.status !== 'cancelled')
      .forEach((o) => {
        const dStr = tsToDateStr(o.createdAt);
        o.items.forEach((it, idx) => {
          rows.push({
            id: `ord-${o.id}-${idx}`,
            dateStr: dStr,
            dateLabel: formatShortDate(o.createdAt),
            docCode: o.orderCode,
            source: 'طلب متجر',
            itemName: it.name,
            qty: Number(it.qty) || 1,
            unitPrice: Number(it.price) || 0,
            total: (Number(it.qty) || 1) * (Number(it.price) || 0),
            actor: 'المتجر الإلكتروني',
            customer: o.customerName,
          });
        });
      });

    tickets
      .filter((t) => t.status !== 'cancelled')
      .forEach((t) => {
        const dStr = tsToDateStr(t.createdAt);
        const actor = t.assignedTechName || t.staffSignedName || 'غير معيّن';
        rows.push({
          id: `tkt-${t.id}`,
          dateStr: dStr,
          dateLabel: formatShortDate(t.createdAt),
          docCode: t.ticketCode,
          source: 'صيانة',
          itemName: `صيانة ${t.deviceType} ${t.deviceBrand}`,
          qty: 1,
          unitPrice: Number(t.quoteAmount) || 0,
          total: Number(t.quoteAmount) || 0,
          actor,
          customer: t.customerName,
        });
        (t.partsUsed || []).forEach((part, idx) => {
          rows.push({
            id: `tkt-part-${t.id}-${idx}`,
            dateStr: dStr,
            dateLabel: formatShortDate(t.createdAt),
            docCode: t.ticketCode,
            source: 'صيانة',
            itemName: `قطعة غيار: ${part.name}`,
            qty: part.qty,
            unitPrice: part.unitPrice,
            total: part.qty * part.unitPrice,
            actor,
            customer: t.customerName,
          });
        });
      });

    const minQ = Number(filterMinQty) || 0;

    return rows.filter((r) => {
      if (filterItem.trim() && !smartMatch(filterItem, r.itemName, r.docCode, r.customer, r.source)) {
        return false;
      }
      if (filterActor.trim() && !smartMatch(filterActor, r.actor)) return false;
      if (minQ > 0 && r.qty < minQ) return false;
      if (filterFromDate && r.dateStr && r.dateStr < filterFromDate) return false;
      if (filterToDate && r.dateStr && r.dateStr > filterToDate) return false;
      return true;
    });
  }, [invoices, orders, tickets, filterItem, filterActor, filterFromDate, filterToDate, filterMinQty]);

  const filteredCustomers = useMemo(() => {
    const qDigits = normalizePhoneDigits(search);

    return financial.customers.filter((c) => {
      const sourceOk =
        sourceFilter === 'all' ||
        (sourceFilter === 'orders' && c.hasOrder) ||
        (sourceFilter === 'maintenance' && c.hasTicket) ||
        (sourceFilter === 'both' && c.hasOrder && c.hasTicket);

      const textOk =
        !search.trim() ||
        smartMatch(search, c.name, c.phone, c.normalizedPhone) ||
        (qDigits.length > 0 && c.normalizedPhone.includes(qDigits));

      return sourceOk && textOk;
    });
  }, [financial.customers, search, sourceFilter]);

  // Live Customer Receivables (openingBalance + issued invoices - receipts) with sort, filter & 20-row pagination
  const customerDebtRows = useMemo(() => {
    const entries = customersLedger.map((c) => ({
      ledger: c,
      phoneKey: (c.phone || '').replace(/\D/g, ''),
      nameKey: c.name.trim().toLowerCase(),
      netDebt: Number(c.openingBalance) || 0,
    }));
    const byId = new Map<string, (typeof entries)[number]>();
    const byPhone = new Map<string, (typeof entries)[number]>();
    const byName = new Map<string, (typeof entries)[number]>();
    entries.forEach((e) => {
      byId.set(e.ledger.id, e);
      if (e.phoneKey.length >= 6 && !byPhone.has(e.phoneKey)) byPhone.set(e.phoneKey, e);
      if (e.nameKey && !byName.has(e.nameKey)) byName.set(e.nameKey, e);
    });
    const matchCust = (id?: string, phone?: string, name?: string) => {
      if (id && byId.has(id)) return byId.get(id);
      const pKey = (phone || '').replace(/\D/g, '');
      if (pKey.length >= 6 && byPhone.has(pKey)) return byPhone.get(pKey);
      const nKey = (name || '').trim().toLowerCase();
      if (nKey && byName.has(nKey)) return byName.get(nKey);
      return undefined;
    };
    invoices.forEach((inv) => {
      if (inv.status === 'issued') {
        const e = matchCust(undefined, inv.customerPhone, inv.customerName);
        if (e) e.netDebt += Number(inv.totalAmount) || 0;
      }
    });
    receipts.forEach((r) => {
      const e = matchCust(r.customerId, r.customerPhone, r.customerName);
      if (e) e.netDebt -= Number(r.amount) || 0;
    });

    const filtered = entries.filter(({ ledger, netDebt }) => {
      // Never show zero-balance customers in the Debts report
      if (Math.abs(netDebt) <= 0.001) return false;
      if (custDebtFilter === 'debit' && netDebt <= 0.001) return false;
      if (custDebtFilter === 'credit' && netDebt >= -0.001) return false;
      if (!custDebtSearch.trim()) return true;
      return smartMatch(custDebtSearch, ledger.name, ledger.phone, ledger.company, netDebt);
    });

    const dir = custDebtSortDir === 'asc' ? 1 : -1;
    const statusRank = (bal: number) => (bal > 0.001 ? 2 : bal < -0.001 ? 1 : 0);
    return [...filtered].sort((a, b) => {
      if (custDebtSortBy === 'name') {
        return a.ledger.name.localeCompare(b.ledger.name, 'ar') * dir;
      }
      if (custDebtSortBy === 'phone') {
        return (a.ledger.phone || '').localeCompare(b.ledger.phone || '', 'en') * dir;
      }
      if (custDebtSortBy === 'status') {
        const diff = statusRank(a.netDebt) - statusRank(b.netDebt);
        if (diff !== 0) return diff * dir;
        return (Math.abs(a.netDebt) - Math.abs(b.netDebt)) * dir;
      }
      return (a.netDebt - b.netDebt) * dir;
    });
  }, [customersLedger, invoices, receipts, custDebtFilter, custDebtSearch, custDebtSortBy, custDebtSortDir]);

  const custDebtTotalPages = Math.max(1, Math.ceil(customerDebtRows.length / DEBTS_PAGE_SIZE));
  const safeCustDebtPage = Math.min(custDebtPage, custDebtTotalPages);
  const pagedCustomerDebts = useMemo(
    () =>
      customerDebtRows.slice(
        (safeCustDebtPage - 1) * DEBTS_PAGE_SIZE,
        safeCustDebtPage * DEBTS_PAGE_SIZE,
      ),
    [customerDebtRows, safeCustDebtPage, DEBTS_PAGE_SIZE],
  );
  const filteredCustDebtSum = useMemo(
    () => customerDebtRows.reduce((s, r) => s + r.netDebt, 0),
    [customerDebtRows],
  );

  // Live Supplier Payables (openingBalance + unpaid purchases - supplier debt payment vouchers)
  const supplierDebtRows = useMemo(() => {
    const entries = suppliers.map((sp) => {
      const normName = sp.name.trim().toLowerCase();
      const spPurchases = purchases.filter(
        (p) =>
          p.supplierId === sp.id ||
          p.supplierName.trim().toLowerCase() === normName,
      );
      const unpaid = spPurchases.reduce(
        (s, p) => s + ((Number(p.totalAmount) || 0) - (Number(p.paidAmount) || 0)),
        0,
      );
      const paidViaVouchers = expenses
        .filter(
          (e) =>
            e.isSupplierPayment &&
            ((e.supplierId && e.supplierId === sp.id) ||
              (e.supplierName && e.supplierName.trim().toLowerCase() === normName)),
        )
        .reduce((s, e) => s + (Number(e.amount) || 0), 0);
      return {
        supplier: sp,
        netPayable: Number(((Number(sp.openingBalance) || 0) + unpaid - paidViaVouchers).toFixed(3)),
      };
    });

    const filtered = entries.filter(({ supplier, netPayable }) => {
      // Never show zero-balance suppliers in the Debts report
      if (Math.abs(netPayable) <= 0.001) return false;
      if (supDebtFilter === 'credit' && netPayable <= 0.001) return false;
      if (supDebtFilter === 'debit' && netPayable >= -0.001) return false;
      if (!supDebtSearch.trim()) return true;
      return smartMatch(supDebtSearch, supplier.name, supplier.phone, supplier.company, netPayable);
    });

    const dir = supDebtSortDir === 'asc' ? 1 : -1;
    const statusRank = (bal: number) => (bal > 0.001 ? 2 : bal < -0.001 ? 1 : 0);
    return [...filtered].sort((a, b) => {
      if (supDebtSortBy === 'name') {
        return a.supplier.name.localeCompare(b.supplier.name, 'ar') * dir;
      }
      if (supDebtSortBy === 'phone') {
        return (a.supplier.phone || '').localeCompare(b.supplier.phone || '', 'en') * dir;
      }
      if (supDebtSortBy === 'status') {
        const diff = statusRank(a.netPayable) - statusRank(b.netPayable);
        if (diff !== 0) return diff * dir;
        return (Math.abs(a.netPayable) - Math.abs(b.netPayable)) * dir;
      }
      return (a.netPayable - b.netPayable) * dir;
    });
  }, [suppliers, purchases, expenses, supDebtFilter, supDebtSearch, supDebtSortBy, supDebtSortDir]);

  // Unified Payment & Receipt Vouchers report rows
  const voucherRows = useMemo(() => {
    type UnifiedVoucherRow = {
      id: string;
      kind: 'receipt' | 'expense' | 'supplier_payment';
      code: string;
      partyOrTitle: string;
      category: string;
      account: TreasuryAccount;
      amount: number;
      direction: 'in' | 'out';
      dateStr: string;
      dateLabel: string;
      ms: number;
      staff: string;
      notes: string;
      printable: PrintableVoucher;
    };

    const getMs = (ts?: Timestamp | null) =>
      ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;

    const list: UnifiedVoucherRow[] = [];

    receipts.forEach((r) => {
      list.push({
        id: `rec-${r.id}`,
        kind: 'receipt',
        code: r.receiptCode,
        partyOrTitle: r.customerName,
        category: r.referenceInvoiceCode ? `قبض · مرجع ${r.referenceInvoiceCode}` : 'سند قبض عميل',
        account: r.paymentAccount || 'cash',
        amount: Number(r.amount) || 0,
        direction: 'in',
        dateStr: tsToDateStr(r.createdAt),
        dateLabel: formatShortDate(r.createdAt),
        ms: getMs(r.createdAt),
        staff: r.createdByName || 'الإدارة',
        notes: r.notes || '',
        printable: { kind: 'receipt', record: r },
      });
    });

    expenses.forEach((e) => {
      const isSup = Boolean(e.isSupplierPayment);
      list.push({
        id: `pay-${e.id}`,
        kind: isSup ? 'supplier_payment' : 'expense',
        code: e.voucherCode || `PAY-${e.id.slice(0, 6).toUpperCase()}`,
        partyOrTitle: isSup && e.supplierName ? `${e.supplierName} — ${e.title}` : e.title,
        category: isSup ? 'سداد دين مورد' : e.category,
        account: e.paymentAccount || 'cash',
        amount: Number(e.amount) || 0,
        direction: 'out',
        dateStr: tsToDateStr(e.createdAt),
        dateLabel: formatShortDate(e.createdAt),
        ms: getMs(e.createdAt),
        staff: e.createdByName || 'الإدارة',
        notes: e.notes || '',
        printable: { kind: 'payment', record: e },
      });
    });

    return list
      .filter((row) => {
        if (voucherTypeFilter !== 'all' && row.kind !== voucherTypeFilter) return false;
        if (voucherAccountFilter !== 'all' && row.account !== voucherAccountFilter) return false;
        if (voucherStaffFilter !== 'all' && row.staff.trim() !== voucherStaffFilter) return false;
        const effectiveFrom = voucherFromDate || dateWindow.fromStr;
        const effectiveTo = voucherToDate || dateWindow.toStr;
        if (effectiveFrom && row.dateStr && row.dateStr < effectiveFrom) return false;
        if (effectiveTo && row.dateStr && row.dateStr > effectiveTo) return false;
        if (!voucherSearch.trim()) return true;
        return smartMatch(
          voucherSearch,
          row.code,
          row.partyOrTitle,
          row.category,
          row.staff,
          row.notes,
          TREASURY_ACCOUNT_LABELS[row.account].ar,
          row.amount,
        );
      })
      .sort((a, b) => b.ms - a.ms);
  }, [
    receipts,
    expenses,
    voucherTypeFilter,
    voucherAccountFilter,
    voucherStaffFilter,
    voucherFromDate,
    voucherToDate,
    voucherSearch,
    dateWindow,
  ]);

  // Per-account treasury breakdown + unified chronological account statement
  const accountBreakdowns = useMemo(() => {
    const accounts: TreasuryAccount[] = ['cash', 'bank_muscat', 'oman_arab_bank'];
    const map: Record<
      TreasuryAccount,
      {
        salesIn: number;
        receiptsIn: number;
        transfersIn: number;
        purchaseReturnsIn: number;
        purchasesOut: number;
        operatingExpensesOut: number;
        supplierPaymentsOut: number;
        salesReturnsOut: number;
        transfersOut: number;
        totalIn: number;
        totalOut: number;
        netBalance: number;
      }
    > = {
      cash: {
        salesIn: 0,
        receiptsIn: 0,
        transfersIn: 0,
        purchaseReturnsIn: 0,
        purchasesOut: 0,
        operatingExpensesOut: 0,
        supplierPaymentsOut: 0,
        salesReturnsOut: 0,
        transfersOut: 0,
        totalIn: 0,
        totalOut: 0,
        netBalance: 0,
      },
      bank_muscat: {
        salesIn: 0,
        receiptsIn: 0,
        transfersIn: 0,
        purchaseReturnsIn: 0,
        purchasesOut: 0,
        operatingExpensesOut: 0,
        supplierPaymentsOut: 0,
        salesReturnsOut: 0,
        transfersOut: 0,
        totalIn: 0,
        totalOut: 0,
        netBalance: 0,
      },
      oman_arab_bank: {
        salesIn: 0,
        receiptsIn: 0,
        transfersIn: 0,
        purchaseReturnsIn: 0,
        purchasesOut: 0,
        operatingExpensesOut: 0,
        supplierPaymentsOut: 0,
        salesReturnsOut: 0,
        transfersOut: 0,
        totalIn: 0,
        totalOut: 0,
        netBalance: 0,
      },
    };

    invoices.forEach((inv) => {
      if (inv.status === 'paid') {
        const acc: TreasuryAccount =
          inv.paymentAccount ||
          (inv.paymentMethod === 'cash' || inv.paymentMethod === 'cod' ? 'cash' : 'bank_muscat');
        map[acc].salesIn += Number(inv.totalAmount) || 0;
      }
    });
    receipts.forEach((r) => {
      map[r.paymentAccount || 'cash'].receiptsIn += Number(r.amount) || 0;
    });
    purchases.forEach((p) => {
      map[p.paymentAccount || 'cash'].purchasesOut += Number(p.paidAmount) || 0;
    });
    expenses.forEach((e) => {
      const acc = e.paymentAccount || 'cash';
      if (e.isSupplierPayment) {
        map[acc].supplierPaymentsOut += Number(e.amount) || 0;
      } else {
        map[acc].operatingExpensesOut += Number(e.amount) || 0;
      }
    });
    returnsLedger.forEach((ret) => {
      const acc = ret.paymentAccount || 'cash';
      if (ret.returnType === 'sales') {
        map[acc].salesReturnsOut += Number(ret.totalAmount) || 0;
      } else {
        map[acc].purchaseReturnsIn += Number(ret.totalAmount) || 0;
      }
    });
    const openingBalances = parseTreasuryOpeningBalances(transfers);
    transfers.forEach((tr) => {
      if (isTreasuryOpeningRecord(tr)) return;
      map[tr.fromAccount].transfersOut += Number(tr.amount) || 0;
      map[tr.toAccount].transfersIn += Number(tr.amount) || 0;
    });

    accounts.forEach((acc) => {
      const row = map[acc];
      row.totalIn =
        (openingBalances[acc] || 0) +
        row.salesIn +
        row.receiptsIn +
        row.transfersIn +
        row.purchaseReturnsIn;
      row.totalOut =
        row.purchasesOut +
        row.operatingExpensesOut +
        row.supplierPaymentsOut +
        row.salesReturnsOut +
        row.transfersOut;
      row.netBalance = row.totalIn - row.totalOut;
    });

    return map;
  }, [invoices, receipts, purchases, expenses, returnsLedger, transfers]);

  const accountLedgerRows = useMemo(() => {
    type LedgerRow = {
      id: string;
      ms: number;
      dateLabel: string;
      account: TreasuryAccount;
      typeLabel: string;
      code: string;
      description: string;
      direction: 'in' | 'out';
      amount: number;
      staff: string;
    };
    const getMs = (ts?: Timestamp | null) =>
      ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;

    const list: LedgerRow[] = [];

    invoices.forEach((inv) => {
      if (inv.status !== 'paid') return;
      const acc: TreasuryAccount =
        inv.paymentAccount ||
        (inv.paymentMethod === 'cash' || inv.paymentMethod === 'cod' ? 'cash' : 'bank_muscat');
      list.push({
        id: `inv-${inv.id}`,
        ms: getMs(inv.createdAt),
        dateLabel: formatShortDate(inv.createdAt),
        account: acc,
        typeLabel: 'مبيعات مدفوعة',
        code: inv.invoiceCode,
        description: `فاتورة مبيعات — ${inv.customerName}`,
        direction: 'in',
        amount: Number(inv.totalAmount) || 0,
        staff: inv.createdByName || 'الإدارة',
      });
    });

    receipts.forEach((r) => {
      list.push({
        id: `rec-${r.id}`,
        ms: getMs(r.createdAt),
        dateLabel: formatShortDate(r.createdAt),
        account: r.paymentAccount || 'cash',
        typeLabel: 'سند قبض',
        code: r.receiptCode,
        description: `قبض من العميل: ${r.customerName}${r.notes ? ` (${r.notes})` : ''}`,
        direction: 'in',
        amount: Number(r.amount) || 0,
        staff: r.createdByName || 'الإدارة',
      });
    });

    purchases.forEach((p) => {
      const paid = Number(p.paidAmount) || 0;
      if (paid <= 0) return;
      list.push({
        id: `pur-${p.id}`,
        ms: getMs(p.createdAt),
        dateLabel: formatShortDate(p.createdAt),
        account: p.paymentAccount || 'cash',
        typeLabel: 'مشتريات مدفوعة',
        code: p.purchaseCode,
        description: `فاتورة شراء — المورد: ${p.supplierName}`,
        direction: 'out',
        amount: paid,
        staff: p.createdByName || 'الإدارة',
      });
    });

    expenses.forEach((e) => {
      list.push({
        id: `exp-${e.id}`,
        ms: getMs(e.createdAt),
        dateLabel: formatShortDate(e.createdAt),
        account: e.paymentAccount || 'cash',
        typeLabel: e.isSupplierPayment ? 'سداد دين مورد' : 'سند صرف',
        code: e.voucherCode || `PAY-${e.id.slice(0, 6).toUpperCase()}`,
        description: e.isSupplierPayment && e.supplierName ? `${e.supplierName} — ${e.title}` : `${e.category}: ${e.title}`,
        direction: 'out',
        amount: Number(e.amount) || 0,
        staff: e.createdByName || 'الإدارة',
      });
    });

    returnsLedger.forEach((ret) => {
      list.push({
        id: `ret-${ret.id}`,
        ms: getMs(ret.createdAt),
        dateLabel: formatShortDate(ret.createdAt),
        account: ret.paymentAccount || 'cash',
        typeLabel: ret.returnType === 'sales' ? 'مرتجع مبيعات' : 'مرتجع مشتريات',
        code: ret.returnCode || `RET-${ret.id.slice(0, 5)}`,
        description: `${ret.itemName} × ${ret.qty} — ${ret.partyName}`,
        direction: ret.returnType === 'sales' ? 'out' : 'in',
        amount: Number(ret.totalAmount) || 0,
        staff: ret.createdByName || 'الإدارة',
      });
    });

    transfers.forEach((tr) => {
      if (isTreasuryOpeningRecord(tr)) return;
      list.push({
        id: `tr-out-${tr.id}`,
        ms: getMs(tr.createdAt),
        dateLabel: formatShortDate(tr.createdAt),
        account: tr.fromAccount,
        typeLabel: 'تحويل صادر',
        code: `TRF-${tr.id.slice(0, 5).toUpperCase()}`,
        description: `تحويل إلى ${TREASURY_ACCOUNT_LABELS[tr.toAccount].ar}${tr.notes ? ` · ${tr.notes}` : ''}`,
        direction: 'out',
        amount: Number(tr.amount) || 0,
        staff: tr.createdByName || 'الإدارة',
      });
      list.push({
        id: `tr-in-${tr.id}`,
        ms: getMs(tr.createdAt),
        dateLabel: formatShortDate(tr.createdAt),
        account: tr.toAccount,
        typeLabel: 'تحويل وارد',
        code: `TRF-${tr.id.slice(0, 5).toUpperCase()}`,
        description: `تحويل من ${TREASURY_ACCOUNT_LABELS[tr.fromAccount].ar}${tr.notes ? ` · ${tr.notes}` : ''}`,
        direction: 'in',
        amount: Number(tr.amount) || 0,
        staff: tr.createdByName || 'الإدارة',
      });
    });

    return list
      .filter((row) => {
        if (ledgerAccountFilter !== 'all' && row.account !== ledgerAccountFilter) return false;
        if (!ledgerSearch.trim()) return true;
        return smartMatch(
          ledgerSearch,
          row.code,
          row.typeLabel,
          row.description,
          row.staff,
          TREASURY_ACCOUNT_LABELS[row.account].ar,
          row.amount,
        );
      })
      .sort((a, b) => b.ms - a.ms);
  }, [invoices, receipts, purchases, expenses, returnsLedger, transfers, ledgerAccountFilter, ledgerSearch]);

  const supDebtTotalPages = Math.max(1, Math.ceil(supplierDebtRows.length / DEBTS_PAGE_SIZE));
  const safeSupDebtPage = Math.min(supDebtPage, supDebtTotalPages);
  const pagedSupplierDebts = useMemo(
    () =>
      supplierDebtRows.slice(
        (safeSupDebtPage - 1) * DEBTS_PAGE_SIZE,
        safeSupDebtPage * DEBTS_PAGE_SIZE,
      ),
    [supplierDebtRows, safeSupDebtPage, DEBTS_PAGE_SIZE],
  );
  const filteredSupDebtSum = useMemo(
    () => supplierDebtRows.reduce((s, r) => s + r.netPayable, 0),
    [supplierDebtRows],
  );

  // Desktop keyboard navigation for Debts & Receivables tab (↑↓ rows, ←→ pages, Shift+←→ switch pane, Space select)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (subTab !== 'debts') return;
      if (!reportsRootRef.current || reportsRootRef.current.offsetParent === null) return;
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (inEditable) return;

      // Shift+ArrowLeft/Right explicitly switches between Customers and Suppliers debt panes
      if (e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setActiveDebtPane('suppliers');
          if (activeSupDebtIdx < 0 && pagedSupplierDebts.length > 0) setActiveSupDebtIdx(0);
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          setActiveDebtPane('customers');
          if (activeCustDebtIdx < 0 && pagedCustomerDebts.length > 0) setActiveCustDebtIdx(0);
          return;
        }
      }

      if (activeDebtPane === 'customers' && pagedCustomerDebts.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveCustDebtIdx((prev) =>
            prev < 0 ? 0 : Math.min(pagedCustomerDebts.length - 1, prev + 1),
          );
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveCustDebtIdx((prev) => (prev <= 0 ? 0 : prev - 1));
          return;
        }
        if (
          (e.key === 'PageDown' ||
            (e.key === 'ArrowLeft' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)) &&
          custDebtTotalPages > 1 &&
          safeCustDebtPage < custDebtTotalPages
        ) {
          e.preventDefault();
          setCustDebtPage((p) => Math.min(custDebtTotalPages, p + 1));
          setActiveCustDebtIdx(0);
          return;
        }
        if (
          (e.key === 'PageUp' ||
            (e.key === 'ArrowRight' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)) &&
          custDebtTotalPages > 1 &&
          safeCustDebtPage > 1
        ) {
          e.preventDefault();
          setCustDebtPage((p) => Math.max(1, p - 1));
          setActiveCustDebtIdx(0);
          return;
        }
        if (e.key === ' ' && activeCustDebtIdx >= 0 && pagedCustomerDebts[activeCustDebtIdx]) {
          e.preventDefault();
          toggleRowSelect('debts_customers', pagedCustomerDebts[activeCustDebtIdx].ledger.id);
          return;
        }
        if (e.key === 'Enter' && activeCustDebtIdx >= 0 && pagedCustomerDebts[activeCustDebtIdx]) {
          e.preventDefault();
          openCustomerStatement(`ledger:${pagedCustomerDebts[activeCustDebtIdx].ledger.id}`);
          return;
        }
      } else if (activeDebtPane === 'suppliers' && pagedSupplierDebts.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveSupDebtIdx((prev) =>
            prev < 0 ? 0 : Math.min(pagedSupplierDebts.length - 1, prev + 1),
          );
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveSupDebtIdx((prev) => (prev <= 0 ? 0 : prev - 1));
          return;
        }
        if (
          (e.key === 'PageDown' ||
            (e.key === 'ArrowLeft' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)) &&
          supDebtTotalPages > 1 &&
          safeSupDebtPage < supDebtTotalPages
        ) {
          e.preventDefault();
          setSupDebtPage((p) => Math.min(supDebtTotalPages, p + 1));
          setActiveSupDebtIdx(0);
          return;
        }
        if (
          (e.key === 'PageUp' ||
            (e.key === 'ArrowRight' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)) &&
          supDebtTotalPages > 1 &&
          safeSupDebtPage > 1
        ) {
          e.preventDefault();
          setSupDebtPage((p) => Math.max(1, p - 1));
          setActiveSupDebtIdx(0);
          return;
        }
        if (e.key === ' ' && activeSupDebtIdx >= 0 && pagedSupplierDebts[activeSupDebtIdx]) {
          e.preventDefault();
          toggleRowSelect('debts_suppliers', pagedSupplierDebts[activeSupDebtIdx].supplier.id);
          return;
        }
        if (e.key === 'Enter' && activeSupDebtIdx >= 0 && pagedSupplierDebts[activeSupDebtIdx]) {
          e.preventDefault();
          openSupplierStatement(`supplier:${pagedSupplierDebts[activeSupDebtIdx].supplier.id}`);
          return;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    subTab,
    activeDebtPane,
    activeCustDebtIdx,
    activeSupDebtIdx,
    pagedCustomerDebts,
    pagedSupplierDebts,
    safeCustDebtPage,
    custDebtTotalPages,
    safeSupDebtPage,
    supDebtTotalPages,
  ]);

  // Deterministically keep active debt cursor row visible on screen when moving rows or flipping pages
  const prevCustDebtPageRef = useRef<number>(safeCustDebtPage);
  const prevSupDebtPageRef = useRef<number>(safeSupDebtPage);
  useEffect(() => {
    const custChanged = prevCustDebtPageRef.current !== safeCustDebtPage;
    const supChanged = prevSupDebtPageRef.current !== safeSupDebtPage;
    prevCustDebtPageRef.current = safeCustDebtPage;
    prevSupDebtPageRef.current = safeSupDebtPage;

    if (subTab !== 'debts') return;
    if (activeDebtPane === 'customers' && (activeCustDebtIdx >= 0 || custChanged)) {
      scrollActiveRowIntoView(reportsRootRef.current, 'debts_customers', { forceCenter: custChanged });
    } else if (activeDebtPane === 'suppliers' && (activeSupDebtIdx >= 0 || supChanged)) {
      scrollActiveRowIntoView(reportsRootRef.current, 'debts_suppliers', { forceCenter: supChanged });
    }
  }, [subTab, activeDebtPane, activeCustDebtIdx, safeCustDebtPage, activeSupDebtIdx, safeSupDebtPage]);

  const handleCopyAllNumbers = async () => {
    const { rows: target } = pickSelectedOrAll('marketing', filteredCustomers, (c) => c.key);
    const uniquePhones = Array.from(
      new Set(
        target
          .map((c) => c.phone.trim())
          .filter((p) => normalizePhoneDigits(p).length >= 7),
      ),
    );
    if (uniquePhones.length === 0) {
      onNotify('لا توجد أرقام هواتف لنسخها حالياً', 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(uniquePhones.join('\n'));
      setCopiedAll(true);
      onNotify(`تم نسخ ${uniquePhones.length} رقم هاتف للتسويق`, 'success');
      window.setTimeout(() => setCopiedAll(false), 2400);
    } catch {
      onNotify('تعذّر النسخ التلقائي، يمكنك تصدير ملف Excel بدلاً من ذلك', 'warning');
    }
  };

  const todayIso = () => new Date().toISOString().slice(0, 10);

  const handleExportCustomersExcel = () => {
    const { rows: target, isPartial } = pickSelectedOrAll('marketing', filteredCustomers, (c) => c.key);
    if (target.length === 0) {
      onNotify('لا توجد بيانات عملاء لتصديرها', 'warning');
      return;
    }
    exportTableToExcel({
      fileName: `customers-marketing-${todayIso()}.xlsx`,
      sheetName: 'العملاء',
      headers: [
        'الاسم',
        'رقم الهاتف',
        'المصدر',
        'عدد الطلبات',
        'إجمالي المشتريات (ر.ع.)',
        'تذاكر الصيانة',
        'الصيانة المسلّمة (ر.ع.)',
        'آخر تعامل',
      ],
      rows: target.map((c) => [
        c.name,
        c.phone,
        c.hasOrder && c.hasTicket ? 'متجر وصيانة' : c.hasOrder ? 'متجر' : 'صيانة',
        c.ordersCount,
        Number(c.ordersTotal.toFixed(3)),
        c.ticketsCount,
        Number(c.deliveredMaintenanceTotal.toFixed(3)),
        formatShortDate(c.lastActivityTs),
      ]),
    });
    onNotify(
      isPartial
        ? `تم تصدير ${target.length} عميل محدد إلى Excel`
        : `تم تصدير ${target.length} عميل إلى Excel`,
      'success',
    );
  };

  const handleExportCustomExcel = () => {
    const { rows: target, isPartial } = pickSelectedOrAll('custom', customRows, (r) => r.id);
    if (target.length === 0) {
      onNotify('لا توجد بيانات مطابقة للتصدير', 'warning');
      return;
    }
    const qtySum = target.reduce((s, r) => s + r.qty, 0);
    const totalSum = target.reduce((s, r) => s + r.total, 0);
    exportTableToExcel({
      fileName: `custom-report-${todayIso()}.xlsx`,
      sheetName: 'تقرير مخصص',
      headers: ['التاريخ', 'المستند', 'المصدر', 'الصنف / الخدمة', 'الكمية', 'السعر', 'الإجمالي', 'البائع / الفني', 'العميل'],
      rows: target.map((r) => [
        r.dateLabel,
        r.docCode,
        r.source,
        r.itemName,
        r.qty,
        Number(r.unitPrice.toFixed(3)),
        Number(r.total.toFixed(3)),
        r.actor,
        r.customer,
      ]),
      totalsRow: ['الإجمالي', '', '', `${target.length} سجل`, qtySum, '', Number(totalSum.toFixed(3)), '', ''],
    });
    onNotify(
      isPartial
        ? `تم تصدير ${target.length} سجل محدد إلى Excel`
        : `تم تصدير ${target.length} سجل من التقرير المخصص إلى Excel`,
      'success',
    );
  };

  const handleExportVouchersExcel = () => {
    const { rows: target, isPartial } = pickSelectedOrAll('vouchers', voucherRows, (v) => v.id);
    if (target.length === 0) {
      onNotify('لا توجد سندات مطابقة للتصدير', 'warning');
      return;
    }
    const netSum = target.reduce((s, v) => s + (v.direction === 'in' ? v.amount : -v.amount), 0);
    exportTableToExcel({
      fileName: `vouchers-report-${todayIso()}.xlsx`,
      sheetName: 'السندات',
      headers: ['التاريخ', 'رقم السند', 'النوع', 'البيان / الطرف', 'التصنيف', 'الحساب', 'المبلغ (ر.ع.)', 'الموظف', 'ملاحظات'],
      rows: target.map((v) => [
        v.dateLabel,
        v.code,
        v.kind === 'receipt' ? 'سند قبض' : v.kind === 'supplier_payment' ? 'سداد دين مورد' : 'سند صرف',
        v.partyOrTitle,
        v.category,
        TREASURY_ACCOUNT_LABELS[v.account].ar,
        Number((v.direction === 'in' ? v.amount : -v.amount).toFixed(3)),
        v.staff,
        v.notes,
      ]),
      totalsRow: ['الصافي', '', `${target.length} سند`, '', '', '', Number(netSum.toFixed(3)), '', ''],
    });
    onNotify(
      isPartial
        ? `تم تصدير ${target.length} سند محدد إلى Excel`
        : `تم تصدير ${target.length} سند صرف وقبض إلى Excel`,
      'success',
    );
  };

  const handleExportLedgerExcel = () => {
    const { rows: target, isPartial } = pickSelectedOrAll('accounts', accountLedgerRows, (r) => r.id);
    if (target.length === 0) {
      onNotify('لا توجد حركات مالية مطابقة للتصدير', 'warning');
      return;
    }
    const inSum = target.reduce((s, r) => s + (r.direction === 'in' ? r.amount : 0), 0);
    const outSum = target.reduce((s, r) => s + (r.direction === 'out' ? r.amount : 0), 0);
    exportTableToExcel({
      fileName: `accounts-ledger-${todayIso()}.xlsx`,
      sheetName: 'كشف الحسابات',
      headers: ['التاريخ', 'الحساب', 'نوع الحركة', 'المرجع', 'البيان', 'وارد (+)', 'صادر (-)', 'الموظف'],
      rows: target.map((r) => [
        r.dateLabel,
        TREASURY_ACCOUNT_LABELS[r.account].ar,
        r.typeLabel,
        r.code,
        r.description,
        r.direction === 'in' ? Number(r.amount.toFixed(3)) : 0,
        r.direction === 'out' ? Number(r.amount.toFixed(3)) : 0,
        r.staff,
      ]),
      totalsRow: ['الإجمالي', '', `${target.length} حركة`, '', '', Number(inSum.toFixed(3)), Number(outSum.toFixed(3)), ''],
    });
    onNotify(
      isPartial
        ? `تم تصدير ${target.length} حركة محددة إلى Excel`
        : `تم تصدير ${target.length} حركة حسابات إلى Excel`,
      'success',
    );
  };

  const handleExportSalesReportExcel = () => {
    const { rows: target, isPartial } = pickSelectedOrAll(
      'sales',
      filteredSalesInvoices,
      (inv) => inv.id,
    );
    if (target.length === 0) {
      onNotify('لا توجد فواتير مبيعات لتصديرها', 'warning');
      return;
    }
    const sumTotal = target.reduce((s, inv) => s + (Number(inv.totalAmount) || 0), 0);
    const sumCost = target.reduce((s, inv) => s + getInvoiceCostAndProfit(inv).cost, 0);
    const sumProfit = target.reduce((s, inv) => s + getInvoiceCostAndProfit(inv).profit, 0);
    exportTableToExcel({
      fileName: `sales-report-${todayIso()}.xlsx`,
      sheetName: 'تقرير المبيعات',
      headers: [
        'رقم الفاتورة',
        'التاريخ',
        'العميل',
        'المُصدر / الفني',
        'الحساب',
        'الحالة',
        'مرات الطباعة',
        'الإجمالي (ر.ع.)',
        'التكلفة (ر.ع.)',
        'الربح (ر.ع.)',
      ],
      rows: target.map((inv) => {
        const { cost, profit } = getInvoiceCostAndProfit(inv);
        return [
          inv.invoiceCode,
          formatShortDate(inv.createdAt),
          inv.customerName,
          inv.staffSignedName || inv.createdByName || '',
          inv.paymentAccount ? TREASURY_ACCOUNT_LABELS[inv.paymentAccount].ar : '—',
          INVOICE_STATUS_LABELS[inv.status],
          inv.printCount || 0,
          Number((Number(inv.totalAmount) || 0).toFixed(3)),
          Number(cost.toFixed(3)),
          Number(profit.toFixed(3)),
        ];
      }),
      totalsRow: [
        'الإجمالي',
        '',
        `${target.length} فاتورة`,
        '',
        '',
        '',
        '',
        Number(sumTotal.toFixed(3)),
        Number(sumCost.toFixed(3)),
        Number(sumProfit.toFixed(3)),
      ],
    });
    onNotify(
      isPartial
        ? `تم تصدير ${target.length} فاتورة بيع محددة إلى Excel`
        : `تم تصدير ${target.length} فاتورة مبيعات إلى Excel`,
      'success',
    );
  };

  const handleExportPurchasesReportExcel = () => {
    const { rows: target, isPartial } = pickSelectedOrAll(
      'purchases',
      filteredPurchases,
      (p) => p.id,
    );
    if (target.length === 0) {
      onNotify('لا توجد فواتير شراء لتصديرها', 'warning');
      return;
    }
    const sumTotal = target.reduce((s, p) => s + (Number(p.totalAmount) || 0), 0);
    const sumPaid = target.reduce((s, p) => s + (Number(p.paidAmount) || 0), 0);
    const sumRem = target.reduce(
      (s, p) => s + Math.max(0, (Number(p.totalAmount) || 0) - (Number(p.paidAmount) || 0)),
      0,
    );
    exportTableToExcel({
      fileName: `purchases-report-${todayIso()}.xlsx`,
      sheetName: 'تقرير المشتريات',
      headers: ['رقم الفاتورة', 'التاريخ', 'المورد', 'حساب السداد', 'الإجمالي (ر.ع.)', 'المدفوع (ر.ع.)', 'المتبقي (ر.ع.)'],
      rows: target.map((p) => {
        const rem = Math.max(0, (Number(p.totalAmount) || 0) - (Number(p.paidAmount) || 0));
        return [
          p.purchaseCode,
          formatShortDate(p.createdAt),
          p.supplierName,
          TREASURY_ACCOUNT_LABELS[p.paymentAccount || 'cash'].ar,
          Number((Number(p.totalAmount) || 0).toFixed(3)),
          Number((Number(p.paidAmount) || 0).toFixed(3)),
          Number(rem.toFixed(3)),
        ];
      }),
      totalsRow: [
        'الإجمالي',
        '',
        `${target.length} فاتورة`,
        '',
        Number(sumTotal.toFixed(3)),
        Number(sumPaid.toFixed(3)),
        Number(sumRem.toFixed(3)),
      ],
    });
    onNotify(
      isPartial
        ? `تم تصدير ${target.length} فاتورة شراء محددة إلى Excel`
        : `تم تصدير ${target.length} فاتورة مشتريات إلى Excel`,
      'success',
    );
  };

  const handleExportExpensesReportExcel = () => {
    const { rows: target, isPartial } = pickSelectedOrAll(
      'expenses',
      filteredExpenses,
      (ex) => ex.id,
    );
    if (target.length === 0) {
      onNotify('لا توجد مصروفات لتصديرها', 'warning');
      return;
    }
    const sumAmt = target.reduce((s, ex) => s + (Number(ex.amount) || 0), 0);
    exportTableToExcel({
      fileName: `expenses-report-${todayIso()}.xlsx`,
      sheetName: 'سندات الصرف',
      headers: [
        'رقم السند',
        'رقم الفاتورة / المعاملة',
        'المستفيد / الجهة',
        'البيان',
        'التصنيف / المورد',
        'الحساب',
        'التاريخ',
        'ضريبة VAT (ر.ع.)',
        'المبلغ (ر.ع.)',
      ],
      rows: target.map((ex) => {
        const det = getExpenseDetails(ex);
        return [
          ex.voucherCode || `PAY-${ex.id.slice(0, 6).toUpperCase()}`,
          det.referenceNumber || '—',
          det.beneficiary || '—',
          ex.title,
          ex.isSupplierPayment ? `سداد مورد: ${ex.supplierName || ''}` : ex.category,
          TREASURY_ACCOUNT_LABELS[ex.paymentAccount || 'cash'].ar,
          det.expenseDate || formatShortDate(ex.createdAt),
          det.taxAmount > 0 ? Number(det.taxAmount.toFixed(3)) : 0,
          Number((Number(ex.amount) || 0).toFixed(3)),
        ];
      }),
      totalsRow: [
        'الإجمالي',
        '',
        '',
        `${target.length} سند`,
        '',
        '',
        '',
        Number(
          target.reduce((s, ex) => s + getExpenseDetails(ex).taxAmount, 0).toFixed(3),
        ),
        Number(sumAmt.toFixed(3)),
      ],
    });
    onNotify(
      isPartial
        ? `تم تصدير ${target.length} سند صرف محدد إلى Excel`
        : `تم تصدير ${target.length} سند صرف إلى Excel`,
      'success',
    );
  };

  const handleExportCustDebtsExcel = () => {
    const { rows: target, isPartial } = pickSelectedOrAll(
      'debts_customers',
      customerDebtRows,
      (r) => r.ledger.id,
    );
    if (target.length === 0) {
      onNotify('لا توجد بيانات مديونية عملاء لتصديرها', 'warning');
      return;
    }
    const sumNet = target.reduce((s, r) => s + r.netDebt, 0);
    exportTableToExcel({
      fileName: `customer-debts-${todayIso()}.xlsx`,
      sheetName: 'مديونية العملاء',
      headers: ['اسم العميل', 'رقم الهاتف', 'الشركة', 'الحالة', 'الرصيد (ر.ع.)'],
      rows: target.map(({ ledger: c, netDebt }) => [
        c.name,
        c.phone || '',
        c.company || '',
        netDebt > 0.001 ? 'مدين (عليه)' : netDebt < -0.001 ? 'دائن (له)' : 'خالص',
        Number(netDebt.toFixed(3)),
      ]),
      totalsRow: ['الإجمالي', `${target.length} عميل`, '', '', Number(sumNet.toFixed(3))],
    });
    onNotify(
      isPartial
        ? `تم تصدير ${target.length} عميل محدد إلى Excel`
        : `تم تصدير مديونية ${target.length} عميل إلى Excel`,
      'success',
    );
  };

  const handleExportSupDebtsExcel = () => {
    const { rows: target, isPartial } = pickSelectedOrAll(
      'debts_suppliers',
      supplierDebtRows,
      (r) => r.supplier.id,
    );
    if (target.length === 0) {
      onNotify('لا توجد بيانات ديون موردين لتصديرها', 'warning');
      return;
    }
    const sumNet = target.reduce((s, r) => s + r.netPayable, 0);
    exportTableToExcel({
      fileName: `supplier-debts-${todayIso()}.xlsx`,
      sheetName: 'ديون الموردين',
      headers: ['اسم المورد', 'رقم الهاتف', 'الشركة', 'الحالة', 'الرصيد المستحق (ر.ع.)'],
      rows: target.map(({ supplier: sp, netPayable }) => [
        sp.name,
        sp.phone || '',
        sp.company || '',
        netPayable > 0.001 ? 'دائن (له)' : netPayable < -0.001 ? 'مدين (لنا)' : 'خالص',
        Number(netPayable.toFixed(3)),
      ]),
      totalsRow: ['الإجمالي', `${target.length} مورد`, '', '', Number(sumNet.toFixed(3))],
    });
    onNotify(
      isPartial
        ? `تم تصدير ${target.length} مورد محدد إلى Excel`
        : `تم تصدير ديون ${target.length} مورد إلى Excel`,
      'success',
    );
  };

  const handleExportMaintenanceExcel = () => {
    const { rows: target, isPartial } = pickSelectedOrAll('maintenance', tickets, (t) => t.id);
    if (target.length === 0) {
      onNotify('لا توجد تذاكر صيانة لتصديرها', 'warning');
      return;
    }
    const sumAmt = target.reduce((s, t) => s + (Number(t.quoteAmount) || 0), 0);
    exportTableToExcel({
      fileName: `maintenance-report-${todayIso()}.xlsx`,
      sheetName: 'تقرير الصيانة',
      headers: ['التذكرة', 'التاريخ', 'العميل', 'الهاتف', 'الجهاز', 'الفني', 'الحالة', 'المبلغ (ر.ع.)'],
      rows: target.map((t) => [
        t.ticketCode,
        formatShortDate(t.createdAt),
        t.customerName,
        t.customerPhone || '',
        `${t.deviceType} ${t.deviceBrand}`.trim(),
        t.assignedTechName || '—',
        TICKET_STATUS_LABELS[t.status],
        Number((Number(t.quoteAmount) || 0).toFixed(3)),
      ]),
      totalsRow: ['الإجمالي', '', `${target.length} تذكرة`, '', '', '', '', Number(sumAmt.toFixed(3))],
    });
    onNotify(
      isPartial
        ? `تم تصدير ${target.length} تذكرة صيانة محددة إلى Excel`
        : `تم تصدير ${target.length} تذكرة صيانة إلى Excel`,
      'success',
    );
  };

  const handleExportQuotationsExcel = () => {
    const { rows: target, isPartial } = pickSelectedOrAll(
      'quotations',
      filteredQuotations,
      (q) => q.id,
    );
    if (target.length === 0) {
      onNotify('لا توجد عروض أسعار لتصديرها', 'warning');
      return;
    }
    const sumAmt = target.reduce((s, q) => s + (Number(q.totalAmount) || 0), 0);
    exportTableToExcel({
      fileName: `quotations-report-${todayIso()}.xlsx`,
      sheetName: 'عروض الأسعار',
      headers: ['رقم العرض', 'التاريخ', 'العميل', 'المُصدر', 'الحالة', 'الطباعة', 'المبلغ (ر.ع.)'],
      rows: target.map((q) => [
        q.quotationCode,
        formatShortDate(q.createdAt),
        q.customerName,
        q.createdByName || '',
        QUOTATION_STATUS_LABELS[q.status],
        q.printCount || 0,
        Number((Number(q.totalAmount) || 0).toFixed(3)),
      ]),
      totalsRow: ['الإجمالي', '', `${target.length} عرض`, '', '', '', Number(sumAmt.toFixed(3))],
    });
    onNotify(
      isPartial
        ? `تم تصدير ${target.length} عرض سعر محدد إلى Excel`
        : `تم تصدير ${target.length} عرض سعر إلى Excel`,
      'success',
    );
  };

  const handleExportServicesExcel = () => {
    const { rows: target, isPartial } = pickSelectedOrAll(
      'services',
      serviceReport.filteredRows,
      (r) => r.id,
    );
    if (target.length === 0) {
      onNotify('لا توجد بيانات خدمات للتصدير', 'warning');
      return;
    }
    const qtySum = target.reduce((s, r) => s + r.qty, 0);
    const totalSum = target.reduce((s, r) => s + r.total, 0);
    exportTableToExcel({
      fileName: `services-revenue-${todayIso()}.xlsx`,
      sheetName: 'مدخولات الخدمات',
      headers: ['التاريخ', 'المصدر', 'رقم المستند', 'اسم الخدمة', 'العميل', 'الكمية', 'سعر الوحدة', 'الإجمالي', 'الموظف'],
      rows: target.map((r) => [
        r.dateLabel,
        r.source,
        r.docCode,
        r.serviceName,
        r.customerName,
        r.qty,
        Number(r.unitPrice.toFixed(3)),
        Number(r.total.toFixed(3)),
        r.staffName,
      ]),
      totalsRow: ['الإجمالي', '', '', `${target.length} عملية`, '', qtySum, '', Number(totalSum.toFixed(3)), ''],
    });
    onNotify(
      isPartial
        ? `تم تصدير ${target.length} عملية خدمة محددة إلى Excel`
        : `تم تصدير ${target.length} عملية خدمة إلى Excel`,
      'success',
    );
  };

  const allTabs: { id: ReportTab; permKey: string; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', permKey: 'reports_profit_loss', label: 'الأرباح والخسائر', icon: <BarChart3 className="h-3.5 w-3.5" /> },
    { id: 'categories', permKey: 'reports_categories', label: 'أرباح التصنيفات', icon: <Layers className="h-3.5 w-3.5" /> },
    { id: 'item_movement', permKey: 'reports_item_movement', label: 'حركة الأصناف', icon: <Package className="h-3.5 w-3.5" /> },
    { id: 'sales', permKey: 'reports_sales', label: `المبيعات (${filteredSalesInvoices.length})`, icon: <ShoppingBag className="h-3.5 w-3.5" /> },
    { id: 'purchases', permKey: 'reports_purchases', label: `المشتريات (${filteredPurchases.length})`, icon: <Truck className="h-3.5 w-3.5" /> },
    { id: 'expenses', permKey: 'reports_expenses', label: `المصروفات (${filteredExpenses.length})`, icon: <Receipt className="h-3.5 w-3.5" /> },
    {
      id: 'vouchers',
      permKey: 'reports_vouchers',
      label: `السندات والمقبوضات (${voucherRows.length})`,
      icon: <Coins className="h-3.5 w-3.5" />,
    },
    { id: 'quotations', permKey: 'reports_quotations', label: `عروض الأسعار (${filteredQuotations.length})`, icon: <FileSpreadsheet className="h-3.5 w-3.5" /> },
    {
      id: 'services',
      permKey: 'reports_services',
      label: `الخدمات (${serviceReport.catalogServiceCount})`,
      icon: <Wrench className="h-3.5 w-3.5" />,
    },
    {
      id: 'accounts',
      permKey: 'reports_accounts',
      label: 'الحسابات والخزينة',
      icon: <Landmark className="h-3.5 w-3.5" />,
    },
    { id: 'debts', permKey: 'reports_debts', label: 'المديونيات والديون', icon: <Wallet className="h-3.5 w-3.5" /> },
    { id: 'customer_statement', permKey: 'reports_customer_statement', label: 'كشف حساب عميل', icon: <FileText className="h-3.5 w-3.5" /> },
    { id: 'supplier_statement', permKey: 'reports_supplier_statement', label: 'كشف حساب مورد', icon: <Truck className="h-3.5 w-3.5" /> },
    { id: 'maintenance', permKey: 'reports_maintenance', label: `الصيانة (${tickets.length})`, icon: <Wrench className="h-3.5 w-3.5" /> },
    { id: 'custom', permKey: 'reports_custom', label: 'تقرير مخصص', icon: <Filter className="h-3.5 w-3.5" /> },
    { id: 'marketing', permKey: 'reports_marketing', label: `العملاء (${financial.customers.length})`, icon: <Users className="h-3.5 w-3.5" /> },
  ];
  const tabs = useMemo(() => {
    if (isOwner) return allTabs;
    return allTabs.filter((tb) => {
      if (granularPermissions && typeof granularPermissions[tb.permKey] === 'boolean') {
        return granularPermissions[tb.permKey];
      }
      if (tb.id === 'overview' || tb.id === 'categories') return canViewProfits;
      return true;
    });
  }, [isOwner, granularPermissions, canViewProfits, filteredSalesInvoices.length, filteredPurchases.length, filteredExpenses.length, voucherRows.length, filteredQuotations.length, serviceReport.catalogServiceCount, tickets.length, financial.customers.length]);

  useEffect(() => {
    if (tabs.length > 0 && !tabs.some((tb) => tb.id === subTab)) {
      setSubTab(tabs[0].id);
    }
  }, [tabs, subTab]);

  return (
    <div ref={reportsRootRef} className="font-formal space-y-4">
      {/* Header & Sub-tabs */}
      <div className="flex flex-col gap-2.5">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2 leading-snug">
            <BarChart3 className="h-5 w-5 text-sky-600 shrink-0" />
            مركز التقارير الذكية والأرباح والخسائر
          </h2>
          <p className="mt-0.5 text-[12.5px] font-medium text-slate-600 leading-relaxed">
            تقارير ذكية لحظية حسب اليوم والأسبوع والشهر والسنة وتاريخ محدد، مع أرباح التصنيفات وحركة الأصناف ومقارنة الأداء.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1.5">
          {tabs.map((tb) => (
            <button
              key={tb.id}
              type="button"
              onClick={() => {
                if (tb.id === 'customer_statement') setStatementCustomerKey('');
                if (tb.id === 'supplier_statement') setStatementSupplierKey('');
                setSubTab(tb.id);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-bold transition-all min-h-[34px] ${
                subTab === tb.id
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'bg-white text-slate-700 hover:bg-sky-50 hover:text-sky-700'
              }`}
            >
              {tb.icon}
              {tb.label}
            </button>
          ))}
        </div>

        {/* GLOBAL SMART DATE-PERIOD & COMPARISON BAR (Applies across Profits, Categories, Item Movement, Sales, Purchases, Expenses, Vouchers, Quotations) */}
        <div className="rounded-xl border border-sky-200 bg-gradient-to-l from-sky-50/90 via-white to-indigo-50/60 p-2.5 space-y-2 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-sky-950 ml-1">
                <Calendar className="h-3.5 w-3.5 text-sky-600" />
                الفترة:
              </span>
              {(
                [
                  { id: 'today', label: 'اليوم' },
                  { id: 'yesterday', label: 'أمس' },
                  { id: 'week', label: 'أسبوع' },
                  { id: 'month', label: 'هذا الشهر' },
                  { id: 'prev_month', label: 'الشهر السابق' },
                  { id: 'year', label: 'السنة الحالية' },
                  { id: 'all', label: 'كل الفترات' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectPeriodPreset(p.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                    periodPreset === p.id && periodOffset === 0
                      ? 'bg-sky-700 text-white shadow-2xs'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-sky-100/70'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Prev / Current Label / Next Period Stepper */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                title="الفترة السابقة (يوم / أسبوع / شهر / سنة سابقة)"
                onClick={() => shiftPeriod(-1)}
                className="inline-flex items-center gap-0.5 rounded-lg border border-sky-300 bg-white px-2 py-1 text-[11px] font-extrabold text-sky-900 hover:bg-sky-100"
              >
                <ChevronRight className="h-3.5 w-3.5" />
                السابق
              </button>
              <span className="rounded-lg bg-sky-900 text-white px-3 py-1 text-[11.5px] font-extrabold tabular-nums whitespace-nowrap">
                {dateWindow.label}
              </span>
              <button
                type="button"
                title="الفترة التالية (يوم / أسبوع / شهر / سنة لاحقة)"
                onClick={() => shiftPeriod(1)}
                className="inline-flex items-center gap-0.5 rounded-lg border border-sky-300 bg-white px-2 py-1 text-[11px] font-extrabold text-sky-900 hover:bg-sky-100"
              >
                التالي
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Exact Custom Date Range Picker */}
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-sky-100 text-[11px]">
            <span className="font-bold text-slate-600">تاريخ محدد / مدة مخصصة:</span>
            <label className="inline-flex items-center gap-1 font-bold text-slate-700">
              من
              <input
                type="date"
                value={periodPreset === 'custom' ? periodCustomFrom : dateWindow.fromStr}
                onChange={(e) => {
                  const val = e.target.value;
                  setPeriodCustomFrom(val);
                  if (!periodCustomTo) setPeriodCustomTo(dateWindow.toStr || val);
                  setPeriodPreset('custom');
                  setPeriodOffset(0);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-mono"
              />
            </label>
            <label className="inline-flex items-center gap-1 font-bold text-slate-700">
              إلى
              <input
                type="date"
                value={periodPreset === 'custom' ? periodCustomTo : dateWindow.toStr}
                onChange={(e) => {
                  const val = e.target.value;
                  setPeriodCustomTo(val);
                  if (!periodCustomFrom) setPeriodCustomFrom(dateWindow.fromStr || val);
                  setPeriodPreset('custom');
                  setPeriodOffset(0);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-mono"
              />
            </label>
            {dateWindow.prevLabel && (
              <span className="text-slate-500 mr-auto">
                المقارنة التلقائية مع: <strong className="text-sky-900">{dateWindow.prevLabel}</strong>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* NEW: SMART CATEGORY PROFITS TAB */}
      {subTab === 'categories' && (
        <CategoryProfitsReport
          invoices={invoices}
          products={products}
          customCategories={customCategories}
          dateWindow={dateWindow}
          onNotify={onNotify}
        />
      )}

      {/* NEW: SMART ITEM MOVEMENT TAB */}
      {subTab === 'item_movement' && (
        <ItemMovementReport
          invoices={invoices}
          purchases={purchases}
          returnsLedger={returnsLedger}
          tickets={tickets}
          products={products}
          customCategories={customCategories}
          dateWindow={dateWindow}
          onNotify={onNotify}
        />
      )}

      {/* 1. OVERVIEW / PROFIT & LOSS (Period-Aware Smart BI Dashboard!) */}
      {subTab === 'overview' && (() => {
        const cur = periodAnalytics.current;
        const fmtDelta = (d: number | null) => {
          if (d === null) return null;
          const sign = d >= 0 ? '+' : '';
          return `${sign}${d.toFixed(1)}%`;
        };
        const profitDeltaStr = fmtDelta(periodAnalytics.profitDeltaPct);
        const revDeltaStr = fmtDelta(periodAnalytics.revenueDeltaPct);
        const expDeltaStr = fmtDelta(periodAnalytics.expenseDeltaPct);
        return (
        <div className="space-y-4">
          {/* Primary Profit & Loss KPI Strip (Live for Selected Period + Comparison vs Previous Period!) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div
              className={`rounded-xl px-4 py-3.5 text-white shadow-sm flex flex-col justify-between ${
                cur.netProfit >= 0
                  ? 'bg-gradient-to-br from-emerald-700 via-emerald-600 to-teal-700'
                  : 'bg-gradient-to-br from-rose-700 via-rose-600 to-red-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-white">
                <span className="text-[13px] font-bold leading-snug">
                  {cur.netProfit >= 0 ? 'صافي الربح' : 'صافي الخسارة'} · {dateWindow.label}
                </span>
                {cur.netProfit >= 0 ? (
                  <TrendingUp className="h-4 w-4 shrink-0 text-white/95" />
                ) : (
                  <TrendingDown className="h-4 w-4 shrink-0 text-white/95" />
                )}
              </div>
              <p className="mt-1.5 text-[19px] sm:text-[21px] font-extrabold tabular-nums tracking-tight whitespace-nowrap">
                {formatOMR(cur.netProfit)}
              </p>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-white/95">
                <span>هامش {cur.marginPct.toFixed(1)}%</span>
                {profitDeltaStr && (
                  <span className="rounded bg-white/20 px-1.5 py-0.5 tabular-nums">
                    {profitDeltaStr} عن السابق
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-gradient-to-br from-slate-900 via-sky-950 to-sky-900 px-4 py-3.5 text-white shadow-sm flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-sky-100">
                <span className="text-[13px] font-bold leading-snug">صافي الإيرادات والمبيعات</span>
                <ShoppingBag className="h-4 w-4 shrink-0 text-sky-200" />
              </div>
              <p className="mt-1.5 text-[19px] sm:text-[21px] font-extrabold tabular-nums tracking-tight whitespace-nowrap">
                {formatOMR(cur.netRevenue)}
              </p>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] font-medium text-sky-100/95 tabular-nums">
                <span>{cur.invoicesCount} فاتورة · متوسط {formatOMR(cur.avgInvoice)}</span>
                {revDeltaStr && (
                  <span className="rounded bg-white/15 px-1.5 py-0.5">{revDeltaStr}</span>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-gradient-to-br from-amber-50/90 to-white border border-amber-200/90 px-4 py-3.5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-amber-950">
                <span className="text-[13px] font-bold leading-snug">تكلفة البضاعة وقطع الغيار</span>
                <Truck className="h-4 w-4 shrink-0 text-amber-700" />
              </div>
              <p className="mt-1.5 text-[19px] sm:text-[21px] font-extrabold text-slate-900 tabular-nums tracking-tight whitespace-nowrap">
                {formatOMR(cur.totalCogs)}
              </p>
              <p className="mt-1 text-[11.5px] font-semibold text-slate-700 tabular-nums leading-snug">
                مجمل الربح: <span className="text-amber-900 font-bold">{formatOMR(cur.grossProfit)}</span>
              </p>
            </div>

            <div className="rounded-xl bg-gradient-to-br from-rose-50/90 to-white border border-rose-200/90 px-4 py-3.5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-rose-950">
                <span className="text-[13px] font-bold leading-snug">المصروفات التشغيلية</span>
                <Receipt className="h-4 w-4 shrink-0 text-rose-700" />
              </div>
              <p className="mt-1.5 text-[19px] sm:text-[21px] font-extrabold text-slate-900 tabular-nums tracking-tight whitespace-nowrap">
                {formatOMR(cur.operatingExpenses)}
              </p>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-slate-700 tabular-nums">
                <span>{cur.expensesCount} سند صرف</span>
                {expDeltaStr && (
                  <span className="rounded bg-rose-100 text-rose-800 px-1.5 py-0.5">{expDeltaStr}</span>
                )}
              </div>
            </div>
          </div>

          {/* Monthly / Daily Interactive Sales & Profit Trend Breakdown */}
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {dateWindow.granularity === 'day'
                    ? `التحليل اليومي للمبيعات والأرباح (${dateWindow.label})`
                    : `التحليل الشهري للمبيعات والأرباح (${dateWindow.label})`}
                </h3>
                <p className="text-[11px] text-slate-500">
                  اضغط على أي {dateWindow.granularity === 'day' ? 'يوم' : 'شهر'} للانتقال مباشرة إلى تفاصيل فواتيره.
                </p>
              </div>
              <div className="flex items-center gap-2 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setSubTab('categories')}
                  className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-sky-900 hover:bg-sky-100"
                >
                  أرباح التصنيفات ←
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('item_movement')}
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-900 hover:bg-emerald-100"
                >
                  حركة الأصناف ←
                </button>
              </div>
            </div>

            {periodAnalytics.trendRows.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                لا توجد مبيعات أو حركات مسجّلة خلال {dateWindow.label}.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-[340px]">
                <table className="w-full text-start text-xs">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2 px-2.5 text-start">
                        {dateWindow.granularity === 'day' ? 'اليوم' : 'الشهر'}
                      </th>
                      <th className="py-2 px-2 text-center">الفواتير</th>
                      <th className="py-2 px-2 text-end">المبيعات</th>
                      <th className="py-2 px-2 text-end">التكلفة</th>
                      <th className="py-2 px-2 text-end">المصروفات</th>
                      <th className="py-2 px-2 text-end">المشتريات</th>
                      <th className="py-2 px-2 text-end">صافي الربح</th>
                      <th className="py-2 px-2 text-center">الهامش</th>
                      <th className="py-2 px-2.5 text-start">المؤشر</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {periodAnalytics.trendRows.map((row) => {
                      const pct = Math.min(100, Math.round((row.revenue / periodAnalytics.maxTrendRev) * 100));
                      return (
                        <tr
                          key={row.key}
                          onClick={() => {
                            if (dateWindow.granularity === 'month') {
                              const [y, m] = row.key.split('-').map((n) => parseInt(n, 10));
                              const lastDay = new Date(y, m, 0).getDate();
                              setPeriodCustomFrom(`${row.key}-01`);
                              setPeriodCustomTo(`${row.key}-${String(lastDay).padStart(2, '0')}`);
                              setPeriodPreset('custom');
                              setPeriodOffset(0);
                            } else {
                              setPeriodCustomFrom(row.key);
                              setPeriodCustomTo(row.key);
                              setPeriodPreset('custom');
                              setPeriodOffset(0);
                            }
                          }}
                          title="اضغط لعرض تفصيل هذه الفترة"
                          className="cursor-pointer hover:bg-sky-50/50 transition-colors"
                        >
                          <td className="py-2 px-2.5 font-extrabold text-sky-900 whitespace-nowrap">
                            {row.label}
                          </td>
                          <td className="py-2 px-2 text-center font-bold text-slate-700">
                            {row.invoicesCount}
                          </td>
                          <td className="py-2 px-2 text-end font-bold text-slate-900 whitespace-nowrap">
                            {formatOMR(row.revenue)}
                          </td>
                          <td className="py-2 px-2 text-end text-amber-800 whitespace-nowrap">
                            {formatOMR(row.cost)}
                          </td>
                          <td className="py-2 px-2 text-end text-rose-700 whitespace-nowrap">
                            {row.expenses > 0 ? formatOMR(row.expenses) : '—'}
                          </td>
                          <td className="py-2 px-2 text-end text-slate-600 whitespace-nowrap">
                            {row.purchases > 0 ? formatOMR(row.purchases) : '—'}
                          </td>
                          <td
                            className={`py-2 px-2 text-end font-black whitespace-nowrap ${
                              row.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatOMR(row.netProfit)}
                          </td>
                          <td className="py-2 px-2 text-center font-bold text-slate-700">
                            {row.marginPct.toFixed(1)}%
                          </td>
                          <td className="py-2 px-2.5 min-w-[110px]">
                            <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  row.netProfit >= 0 ? 'bg-sky-600' : 'bg-rose-500'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Top Staff/Sellers & Top Customers for Selected Period */}
          {(periodAnalytics.topStaff.length > 0 || periodAnalytics.topCustomers.length > 0) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
                <h4 className="text-xs font-extrabold text-slate-900">
                  أداء الموظفين والبائعين خلال {dateWindow.label}
                </h4>
                <div className="divide-y divide-slate-100 text-xs tabular-nums">
                  {periodAnalytics.topStaff.map((st) => (
                    <div key={st.name} className="py-1.5 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-slate-900">{st.name}</span>
                        <span className="text-[11px] text-slate-500 mr-1.5">({st.count} فاتورة)</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-semibold text-slate-700">بيع: {formatOMR(st.sales)}</span>
                        <span className="font-extrabold text-emerald-700">ربح: {formatOMR(st.profit)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-2">
                <h4 className="text-xs font-extrabold text-slate-900">
                  أعلى العملاء مبيعاً خلال {dateWindow.label}
                </h4>
                <div className="divide-y divide-slate-100 text-xs tabular-nums">
                  {periodAnalytics.topCustomers.map((cu) => (
                    <div key={cu.name} className="py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-bold text-slate-900 truncate">{cu.name}</span>
                        <span className="text-[11px] text-slate-500 mr-1.5">({cu.count} فاتورة)</span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-semibold text-slate-700">{formatOMR(cu.sales)}</span>
                        <span className="font-extrabold text-emerald-700">ربح: {formatOMR(cu.profit)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Services vs Goods Revenue Highlight Strip */}
          <div className="rounded-xl border border-indigo-200 bg-gradient-to-l from-indigo-50/90 via-white to-sky-50/60 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white shrink-0">
                <Wrench className="h-4 w-4" />
              </div>
              <div>
                <p className="text-xs font-extrabold text-indigo-950">
                  إجمالي مدخولات الخدمات (Service / Install / الصيانة)
                </p>
                <p className="text-[11px] text-slate-600">
                  يشمل الأصناف المصنّفة كخدمة + الأصناف القديمة المحتوية على service أو install ({serviceReport.catalogServiceCount} خدمة مسجّلة)
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4 tabular-nums">
              <div className="text-center">
                <span className="block text-[10.5px] font-bold text-indigo-700">إجمالي الخدمات</span>
                <strong className="text-base font-black text-indigo-950">
                  {formatOMR(serviceReport.totalServiceRevenue)}
                </strong>
              </div>
              <div className="text-center border-r border-indigo-200 pr-4">
                <span className="block text-[10.5px] font-bold text-slate-500">نسبة الخدمات من المبيعات</span>
                <strong className="text-sm font-extrabold text-slate-900">
                  {serviceReport.serviceSharePercent.toFixed(1)}%
                </strong>
              </div>
              <button
                type="button"
                onClick={() => setSubTab('services')}
                className="rounded-lg bg-indigo-600 hover:bg-indigo-700 px-3 py-1.5 text-xs font-bold text-white"
              >
                عرض تفصيل الخدمات
              </button>
            </div>
          </div>

          {/* Secondary Strip: Treasury & Debts (~10% more compact boxes + clear readable layout) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl bg-white border border-slate-200 px-3.5 py-3 flex flex-col justify-between">
              <p className="text-[12.5px] font-bold text-slate-800 flex items-center gap-1.5 leading-snug">
                <Landmark className="h-3.5 w-3.5 text-sky-600 shrink-0" />
                إجمالي السيولة (خزينة + بنوك)
              </p>
              <p className="mt-1 text-[18px] sm:text-[19px] font-extrabold text-slate-900 tabular-nums tracking-tight whitespace-nowrap">
                {formatOMR(financial.totalTreasury)}
              </p>
              <div className="mt-1.5 pt-1.5 border-t border-slate-100 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] font-semibold text-slate-700 tabular-nums leading-snug">
                <span>كاش: <strong className="text-slate-900">{formatOMR(financial.treasury.cash)}</strong></span>
                <span>مسقط: <strong className="text-slate-900">{formatOMR(financial.treasury.bank_muscat)}</strong></span>
                <span>عُمان العربي: <strong className="text-slate-900">{formatOMR(financial.treasury.oman_arab_bank)}</strong></span>
              </div>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 px-3.5 py-3 flex flex-col justify-between">
              <p className="text-[12.5px] font-bold text-slate-800 leading-snug">إجمالي المشتريات</p>
              <p className="mt-1 text-[18px] sm:text-[19px] font-extrabold text-slate-900 tabular-nums tracking-tight whitespace-nowrap">
                {formatOMR(financial.totalPurchases)}
              </p>
              <p className="mt-1.5 pt-1.5 border-t border-slate-100 text-[11.5px] font-semibold text-slate-600 tabular-nums leading-snug">
                مرتجعات مشتريات: <strong className="text-slate-800">{formatOMR(financial.purchaseReturnsTotal)}</strong>
              </p>
            </div>

            <div className="rounded-xl bg-white border border-emerald-200 px-3.5 py-3 flex flex-col justify-between">
              <p className="text-[12.5px] font-bold text-emerald-900 leading-snug">مديونية العملاء (لصالحنا)</p>
              <p className="mt-1 text-[18px] sm:text-[19px] font-extrabold text-emerald-700 tabular-nums tracking-tight whitespace-nowrap">
                {formatOMR(financial.totalReceivables)}
              </p>
              <p className="mt-1.5 pt-1.5 border-t border-emerald-100 text-[11.5px] font-semibold text-slate-600 tabular-nums leading-snug">
                المقبوضات المحصّلة: <strong className="text-emerald-800">{formatOMR(financial.totalReceipts)}</strong>
              </p>
            </div>

            <div className="rounded-xl bg-white border border-rose-200 px-3.5 py-3 flex flex-col justify-between">
              <p className="text-[12.5px] font-bold text-rose-900 leading-snug">ديون الموردين (علينا)</p>
              <p className="mt-1 text-[18px] sm:text-[19px] font-extrabold text-rose-700 tabular-nums tracking-tight whitespace-nowrap">
                {formatOMR(financial.totalPayables)}
              </p>
              <p className="mt-1.5 pt-1.5 border-t border-rose-100 text-[11.5px] font-semibold text-slate-600 tabular-nums leading-snug">
                {suppliers.length} مورد مسجّل بالنظام
              </p>
            </div>
          </div>

          {/* Income Statement Table (Scoped to Selected Period) */}
          <div className="rounded-xl bg-white border border-slate-200 p-4">
            <h3 className="text-sm font-extrabold text-slate-900 mb-2.5">
              قائمة الدخل المختصرة — {dateWindow.label}
            </h3>
            <div className="divide-y divide-slate-100 text-[13px]">
              <div className="py-2 flex items-center justify-between gap-3">
                <span className="font-medium text-slate-700">إجمالي إيرادات المبيعات والفواتير والصيانة المسلّمة</span>
                <span className="font-bold text-slate-900 tabular-nums whitespace-nowrap">{formatOMR(cur.totalRevenue)}</span>
              </div>
              <div className="py-2 flex items-center justify-between gap-3">
                <span className="font-medium text-slate-700">(-) مرتجعات المبيعات</span>
                <span className="font-bold text-rose-700 tabular-nums whitespace-nowrap">-{formatOMR(cur.salesReturns)}</span>
              </div>
              <div className="py-2 flex items-center justify-between gap-3">
                <span className="font-medium text-slate-700">(-) تكلفة البضاعة المباعة وقطع الغيار</span>
                <span className="font-bold text-amber-800 tabular-nums whitespace-nowrap">-{formatOMR(cur.totalCogs)}</span>
              </div>
              <div className="py-2 flex items-center justify-between gap-3 bg-slate-50 px-2.5 rounded-lg font-bold">
                <span className="text-slate-900">مجمل الربح (Gross Profit)</span>
                <span className="text-slate-950 tabular-nums whitespace-nowrap">{formatOMR(cur.grossProfit)}</span>
              </div>
              <div className="py-2 flex items-center justify-between gap-3">
                <span className="font-medium text-slate-700">(-) المصروفات التشغيلية والإدارية</span>
                <span className="font-bold text-rose-700 tabular-nums whitespace-nowrap">-{formatOMR(cur.operatingExpenses)}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3 text-sm font-extrabold">
                <span className={cur.netProfit >= 0 ? 'text-emerald-900' : 'text-rose-900'}>
                  {cur.netProfit >= 0 ? 'صافي الربح النهائي' : 'صافي الخسارة'}
                </span>
                <span
                  className={`tabular-nums whitespace-nowrap ${
                    cur.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {formatOMR(cur.netProfit)}
                </span>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* 1B. PAYMENT & RECEIPT VOUCHERS REPORT (سندات الصرف والقبض) */}
      {subTab === 'vouchers' && (() => {
        const vRecRows = voucherRows.filter((v) => v.kind === 'receipt');
        const vExpRows = voucherRows.filter((v) => v.kind === 'expense');
        const vSupRows = voucherRows.filter((v) => v.kind === 'supplier_payment');
        const vRecSum = vRecRows.reduce((s, v) => s + v.amount, 0);
        const vExpSum = vExpRows.reduce((s, v) => s + v.amount, 0);
        const vSupSum = vSupRows.reduce((s, v) => s + v.amount, 0);
        const vPayTotal = vExpSum + vSupSum;
        const vNet = vRecSum - vPayTotal;
        return (
        <div className="space-y-4">
          {/* Summary KPI Strip (Live for Selected Period & Filters!) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
              <p className="text-xs font-bold text-emerald-900">إجمالي سندات القبض ({vRecRows.length})</p>
              <p className="mt-1 text-lg font-extrabold text-emerald-700 tabular-nums">
                +{formatOMR(vRecSum)}
              </p>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3">
              <p className="text-xs font-bold text-rose-900">إجمالي سندات الصرف ({vExpRows.length + vSupRows.length})</p>
              <p className="mt-1 text-lg font-extrabold text-rose-700 tabular-nums">
                -{formatOMR(vPayTotal)}
              </p>
              <p className="mt-0.5 text-[11px] font-semibold text-slate-600 tabular-nums">
                مصروفات: {formatOMR(vExpSum)} · موردون: {formatOMR(vSupSum)}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
              <p className="text-xs font-bold text-amber-900">سداد ديون الموردين ({vSupRows.length})</p>
              <p className="mt-1 text-lg font-extrabold text-amber-800 tabular-nums">
                {formatOMR(vSupSum)}
              </p>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3">
              <p className="text-xs font-bold text-sky-900">صافي حركة السندات (قبض − صرف)</p>
              <p
                className={`mt-1 text-lg font-extrabold tabular-nums ${
                  vNet >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {vNet >= 0 ? '+' : '-'}
                {formatOMR(Math.abs(vNet))}
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
            {(() => {
              const selCount = countSelected('vouchers', voucherRows, (v) => v.id);
              const selNet = voucherRows
                .filter((v) => isRowSelected('vouchers', v.id))
                .reduce((s, v) => s + (v.direction === 'in' ? v.amount : -v.amount), 0);
              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <Coins className="h-4 w-4 text-sky-600" />
                      تقرير سندات الصرف والقبض ({voucherRows.length})
                    </h3>
                    <button
                      type="button"
                      onClick={handleExportVouchersExcel}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      {selCount > 0 ? `تصدير المحدد (${selCount}) Excel` : 'تصدير Excel'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                    <div className="relative">
                      <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="search"
                        value={voucherSearch}
                        onChange={(e) => setVoucherSearch(e.target.value)}
                        placeholder="بحث برقم السند أو العميل أو البيان..."
                        className="w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <select
                      value={voucherTypeFilter}
                      onChange={(e) =>
                        setVoucherTypeFilter(
                          e.target.value as 'all' | 'receipt' | 'expense' | 'supplier_payment',
                        )
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                    >
                      <option value="all">كل السندات (قبض وصرف)</option>
                      <option value="receipt">سندات القبض فقط</option>
                      <option value="expense">مصروفات تشغيلية فقط</option>
                      <option value="supplier_payment">سداد ديون الموردين فقط</option>
                    </select>
                    <select
                      value={voucherStaffFilter}
                      onChange={(e) => setVoucherStaffFilter(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                    >
                      <option value="all">كل المستخدمين</option>
                      {allStaffNames.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <select
                      value={voucherAccountFilter}
                      onChange={(e) =>
                        setVoucherAccountFilter(e.target.value as 'all' | TreasuryAccount)
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                    >
                      <option value="all">كل الحسابات</option>
                      {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                        <option key={acc} value={acc}>
                          {TREASURY_ACCOUNT_LABELS[acc].ar}
                        </option>
                      ))}
                    </select>
                    <input
                      type="date"
                      value={voucherFromDate}
                      onChange={(e) => setVoucherFromDate(e.target.value)}
                      aria-label="من تاريخ"
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="date"
                      value={voucherToDate}
                      onChange={(e) => setVoucherToDate(e.target.value)}
                      aria-label="إلى تاريخ"
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>

                  {renderSelectionBar(
                    'vouchers',
                    selCount,
                    `الصافي المحدد: ${selNet >= 0 ? '+' : '-'}${formatOMR(Math.abs(selNet))}`,
                  )}

                  {voucherRows.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500">
                      لا توجد سندات صرف أو قبض مطابقة للفلاتر المحددة.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-start text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2.5 px-2 w-8 text-center">
                              <input
                                type="checkbox"
                                checked={voucherRows.length > 0 && selCount === voucherRows.length}
                                onChange={(e) =>
                                  toggleAllSelect(
                                    'vouchers',
                                    voucherRows.map((v) => v.id),
                                    e.target.checked,
                                  )
                                }
                                aria-label="تحديد جميع السندات"
                                className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                              />
                            </th>
                            <th className="py-2.5 px-2 text-start">رقم السند</th>
                            <th className="py-2.5 px-2 text-start">النوع</th>
                            <th className="py-2.5 px-2 text-start">البيان / الطرف</th>
                            <th className="py-2.5 px-2 text-start">التصنيف</th>
                            <th className="py-2.5 px-2 text-start">الحساب</th>
                            <th className="py-2.5 px-2 text-start">التاريخ</th>
                            <th className="py-2.5 px-2 text-end">المبلغ</th>
                            <th className="py-2.5 px-2 text-center">طباعة</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {voucherRows.map((v) => {
                            const checked = isRowSelected('vouchers', v.id);
                            return (
                              <tr
                                key={v.id}
                                className={checked ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'}
                              >
                                <td className="py-2 px-2 text-center">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleRowSelect('vouchers', v.id)}
                                    aria-label={`تحديد السند ${v.code}`}
                                    className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                                  />
                                </td>
                                <td className="py-2 px-2 font-mono font-bold text-slate-800 whitespace-nowrap">
                                  {v.code}
                                </td>
                                <td className="py-2 px-2 whitespace-nowrap">
                                  <span
                                    className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                      v.kind === 'receipt'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : v.kind === 'supplier_payment'
                                          ? 'bg-amber-100 text-amber-900'
                                          : 'bg-rose-100 text-rose-800'
                                    }`}
                                  >
                                    {v.kind === 'receipt'
                                      ? 'سند قبض'
                                      : v.kind === 'supplier_payment'
                                        ? 'سداد مورد'
                                        : 'سند صرف'}
                                  </span>
                                </td>
                                <td className="py-2 px-2 font-bold text-slate-900">{v.partyOrTitle}</td>
                                <td className="py-2 px-2 text-slate-600">{v.category}</td>
                                <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                                  {TREASURY_ACCOUNT_LABELS[v.account].ar}
                                </td>
                                <td className="py-2 px-2 text-slate-500 whitespace-nowrap">{v.dateLabel}</td>
                                <td
                                  className={`py-2 px-2 text-end font-extrabold tabular-nums whitespace-nowrap ${
                                    v.direction === 'in' ? 'text-emerald-700' : 'text-rose-700'
                                  }`}
                                >
                                  {v.direction === 'in' ? '+' : '-'}
                                  {formatOMR(v.amount)}
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <button
                                    type="button"
                                    title="طباعة السند"
                                    onClick={() => setPrintableVoucher(v.printable)}
                                    className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-900 hover:text-white transition-colors"
                                  >
                                    <Printer className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
        );
      })()}

      {/* 1C. ACCOUNTS & TREASURY LEDGER REPORT (تقرير الحسابات والخزينة) */}
      {subTab === 'accounts' && (
        <div className="space-y-4">
          {/* Per-Account Breakdown Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {(['cash', 'bank_muscat', 'oman_arab_bank'] as TreasuryAccount[]).map((acc) => {
              const b = accountBreakdowns[acc];
              return (
                <div
                  key={acc}
                  className="rounded-xl bg-white border border-slate-200 p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <span className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                      <Landmark className="h-4 w-4 text-sky-600" />
                      {TREASURY_ACCOUNT_LABELS[acc].ar}
                    </span>
                    <span
                      className={`text-base font-extrabold tabular-nums ${
                        b.netBalance >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatOMR(b.netBalance)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11.5px]">
                    <span className="text-slate-600">مبيعات مدفوعة:</span>
                    <strong className="text-end text-emerald-700 tabular-nums">
                      +{formatOMR(b.salesIn)}
                    </strong>
                    <span className="text-slate-600">سندات قبض:</span>
                    <strong className="text-end text-emerald-700 tabular-nums">
                      +{formatOMR(b.receiptsIn)}
                    </strong>
                    <span className="text-slate-600">تحويلات واردة:</span>
                    <strong className="text-end text-sky-700 tabular-nums">
                      +{formatOMR(b.transfersIn)}
                    </strong>
                    <span className="text-slate-600">مشتريات مدفوعة:</span>
                    <strong className="text-end text-rose-700 tabular-nums">
                      -{formatOMR(b.purchasesOut)}
                    </strong>
                    <span className="text-slate-600">مصروفات تشغيلية:</span>
                    <strong className="text-end text-rose-700 tabular-nums">
                      -{formatOMR(b.operatingExpensesOut)}
                    </strong>
                    <span className="text-slate-600">سداد ديون موردين:</span>
                    <strong className="text-end text-amber-800 tabular-nums">
                      -{formatOMR(b.supplierPaymentsOut)}
                    </strong>
                    <span className="text-slate-600">تحويلات صادرة:</span>
                    <strong className="text-end text-slate-700 tabular-nums">
                      -{formatOMR(b.transfersOut)}
                    </strong>
                  </div>
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] font-bold">
                    <span className="text-emerald-700 tabular-nums">
                      إجمالي الوارد: +{formatOMR(b.totalIn)}
                    </span>
                    <span className="text-rose-700 tabular-nums">
                      إجمالي الصادر: -{formatOMR(b.totalOut)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Chronological Account Statement (كشف حركة الحسابات) */}
          <div className="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
            {(() => {
              const selCount = countSelected('accounts', accountLedgerRows, (r) => r.id);
              const selIn = accountLedgerRows
                .filter((r) => isRowSelected('accounts', r.id) && r.direction === 'in')
                .reduce((s, r) => s + r.amount, 0);
              const selOut = accountLedgerRows
                .filter((r) => isRowSelected('accounts', r.id) && r.direction === 'out')
                .reduce((s, r) => s + r.amount, 0);
              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <ArrowLeftRight className="h-4 w-4 text-sky-600" />
                      كشف حركة الحسابات والخزينة ({accountLedgerRows.length} حركة)
                    </h3>
                    <button
                      type="button"
                      onClick={handleExportLedgerExcel}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      {selCount > 0 ? `تصدير المحدد (${selCount}) Excel` : 'تصدير كشف الحساب Excel'}
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="search"
                        value={ledgerSearch}
                        onChange={(e) => setLedgerSearch(e.target.value)}
                        placeholder="بحث برقم المستند أو البيان أو الموظف..."
                        className="w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <select
                      value={ledgerAccountFilter}
                      onChange={(e) =>
                        setLedgerAccountFilter(e.target.value as 'all' | TreasuryAccount)
                      }
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700"
                    >
                      <option value="all">جميع الحسابات ({formatOMR(financial.totalTreasury)})</option>
                      {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                        <option key={acc} value={acc}>
                          {TREASURY_ACCOUNT_LABELS[acc].ar} ({formatOMR(accountBreakdowns[acc].netBalance)})
                        </option>
                      ))}
                    </select>
                  </div>

                  {renderSelectionBar(
                    'accounts',
                    selCount,
                    `وارد: +${formatOMR(selIn)} · صادر: -${formatOMR(selOut)}`,
                  )}

                  {accountLedgerRows.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500">
                      لا توجد حركات مالية مسجلة مطابقة للبحث.
                    </p>
                  ) : (
                    <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                      <table className="w-full text-start text-xs">
                        <thead className="sticky top-0 bg-white z-10">
                          <tr className="border-b border-slate-200 text-slate-500">
                            <th className="py-2.5 px-2 w-8 text-center">
                              <input
                                type="checkbox"
                                checked={accountLedgerRows.length > 0 && selCount === accountLedgerRows.length}
                                onChange={(e) =>
                                  toggleAllSelect(
                                    'accounts',
                                    accountLedgerRows.map((r) => r.id),
                                    e.target.checked,
                                  )
                                }
                                aria-label="تحديد جميع حركات الحسابات"
                                className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                              />
                            </th>
                            <th className="py-2.5 px-2 text-start">التاريخ</th>
                            <th className="py-2.5 px-2 text-start">الحساب</th>
                            <th className="py-2.5 px-2 text-start">نوع الحركة</th>
                            <th className="py-2.5 px-2 text-start">المرجع</th>
                            <th className="py-2.5 px-2 text-start">البيان</th>
                            <th className="py-2.5 px-2 text-end">وارد (+)</th>
                            <th className="py-2.5 px-2 text-end">صادر (-)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {accountLedgerRows.map((row) => {
                            const checked = isRowSelected('accounts', row.id);
                            return (
                              <tr
                                key={row.id}
                                className={checked ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'}
                              >
                                <td className="py-2 px-2 text-center">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleRowSelect('accounts', row.id)}
                                    aria-label={`تحديد الحركة ${row.code}`}
                                    className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                                  />
                                </td>
                                <td className="py-2 px-2 text-slate-500 whitespace-nowrap">{row.dateLabel}</td>
                                <td className="py-2 px-2 font-semibold text-slate-700 whitespace-nowrap">
                                  {TREASURY_ACCOUNT_LABELS[row.account].ar}
                                </td>
                                <td className="py-2 px-2 whitespace-nowrap">
                                  <span
                                    className={`inline-block rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                      row.direction === 'in'
                                        ? 'bg-emerald-50 text-emerald-800'
                                        : 'bg-rose-50 text-rose-800'
                                    }`}
                                  >
                                    {row.typeLabel}
                                  </span>
                                </td>
                                <td className="py-2 px-2 font-mono font-bold text-slate-700 whitespace-nowrap">
                                  {row.code}
                                </td>
                                <td className="py-2 px-2 text-slate-900">{row.description}</td>
                                <td className="py-2 px-2 text-end font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                                  {row.direction === 'in' ? formatOMR(row.amount) : '—'}
                                </td>
                                <td className="py-2 px-2 text-end font-bold text-rose-700 tabular-nums whitespace-nowrap">
                                  {row.direction === 'out' ? formatOMR(row.amount) : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* 2. SALES REPORT (Smart Period + Item + Staff + Account + Status + Profit Column) */}
      {subTab === 'sales' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
          {(() => {
            const selCount = countSelected('sales', filteredSalesInvoices, (inv) => inv.id);
            const selTotal = filteredSalesInvoices
              .filter((inv) => isRowSelected('sales', inv.id))
              .reduce((s, inv) => s + (Number(inv.totalAmount) || 0), 0);
            const selProfit = filteredSalesInvoices
              .filter((inv) => isRowSelected('sales', inv.id))
              .reduce((s, inv) => s + getInvoiceCostAndProfit(inv).profit, 0);
            const filteredSalesSum = filteredSalesInvoices.reduce(
              (s, inv) => s + (Number(inv.totalAmount) || 0),
              0,
            );
            const filteredCostSum = filteredSalesInvoices.reduce(
              (s, inv) => s + getInvoiceCostAndProfit(inv).cost,
              0,
            );
            const filteredProfitSum = filteredSalesInvoices.reduce(
              (s, inv) => s + getInvoiceCostAndProfit(inv).profit,
              0,
            );
            const marginPct =
              filteredSalesSum > 0 ? (filteredProfitSum / filteredSalesSum) * 100 : 0;
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      تقرير فواتير المبيعات ({filteredSalesInvoices.length})
                    </h3>
                    <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-800 tabular-nums">
                      المبيعات: {formatOMR(filteredSalesSum)}
                    </span>
                    <span className="rounded-lg bg-amber-50 border border-amber-200 px-2 py-0.5 text-xs font-bold text-amber-900 tabular-nums">
                      التكلفة: {formatOMR(filteredCostSum)}
                    </span>
                    <span
                      className={`rounded-lg px-2 py-0.5 text-xs font-extrabold tabular-nums ${
                        filteredProfitSum >= 0
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border border-rose-200'
                      }`}
                    >
                      الربح: {formatOMR(filteredProfitSum)} ({marginPct.toFixed(1)}%)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportSalesReportExcel}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {selCount > 0 ? `تصدير المحدد (${selCount}) Excel` : 'تصدير Excel'}
                  </button>
                </div>

                {/* Smart Sales Filter Toolbar */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="search"
                      value={salesSearch}
                      onChange={(e) => setSalesSearch(e.target.value)}
                      placeholder="رقم فاتورة / عميل / هاتف..."
                      className="w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <SearchableEntitySelect
                    value={salesItemFilter}
                    onChange={setSalesItemFilter}
                    options={productOptions}
                    placeholder="فلترة بصنف معين..."
                    emptyLabel="لا توجد أصناف"
                    inputClassName="text-xs py-1.5"
                  />
                  <select
                    value={salesStaffFilter}
                    onChange={(e) => setSalesStaffFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="all">كل المستخدمين / البائعين</option>
                    {allStaffNames.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <select
                    value={salesAccountFilter}
                    onChange={(e) =>
                      setSalesAccountFilter(e.target.value as 'all' | TreasuryAccount)
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="all">كل الحسابات</option>
                    {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                      <option key={acc} value={acc}>
                        {TREASURY_ACCOUNT_LABELS[acc].ar}
                      </option>
                    ))}
                  </select>
                  <select
                    value={salesStatusFilter}
                    onChange={(e) =>
                      setSalesStatusFilter(
                        e.target.value as 'all' | 'paid' | 'issued' | 'draft',
                      )
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="all">كل الحالات (نقدي وآجل)</option>
                    <option value="paid">مدفوعة (نقدي/بنك)</option>
                    <option value="issued">آجل (صادرة غير مسددة)</option>
                    <option value="draft">مسودة</option>
                  </select>
                </div>

                {renderSelectionBar(
                  'sales',
                  selCount,
                  `الإجمالي: ${formatOMR(selTotal)} · الربح: ${formatOMR(selProfit)}`,
                )}
                {filteredSalesInvoices.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    لا توجد فواتير مبيعات مطابقة للفترة أو الفلاتر المحددة.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2.5 px-2 w-8 text-center">
                            <input
                              type="checkbox"
                              checked={
                                filteredSalesInvoices.length > 0 &&
                                selCount === filteredSalesInvoices.length
                              }
                              onChange={(e) =>
                                toggleAllSelect(
                                  'sales',
                                  filteredSalesInvoices.map((inv) => inv.id),
                                  e.target.checked,
                                )
                              }
                              aria-label="تحديد جميع فواتير المبيعات"
                              className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                            />
                          </th>
                          <th className="py-2.5 px-2 text-start">رقم الفاتورة</th>
                          <th className="py-2.5 px-2 text-start">التاريخ</th>
                          <th className="py-2.5 px-2 text-start">العميل</th>
                          <th className="py-2.5 px-2 text-start">المُصدر / الفني</th>
                          <th className="py-2.5 px-2 text-start">الحساب</th>
                          <th className="py-2.5 px-2 text-start">الحالة</th>
                          <th className="py-2.5 px-2 text-center">الطباعة</th>
                          <th className="py-2.5 px-2 text-end">الإجمالي</th>
                          <th className="py-2.5 px-2 text-end">التكلفة</th>
                          <th className="py-2.5 px-2 text-end">الربح</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredSalesInvoices.map((inv) => {
                          const checked = isRowSelected('sales', inv.id);
                          const { cost, profit } = getInvoiceCostAndProfit(inv);
                          return (
                            <tr
                              key={inv.id}
                              className={checked ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'}
                            >
                              <td className="py-2 px-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleRowSelect('sales', inv.id)}
                                  aria-label={`تحديد الفاتورة ${inv.invoiceCode}`}
                                  className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                                />
                              </td>
                              <td className="py-2 px-2 font-mono font-bold text-emerald-700 whitespace-nowrap">
                                {inv.invoiceCode}
                              </td>
                              <td className="py-2 px-2 text-slate-500 whitespace-nowrap">
                                {formatShortDate(inv.createdAt)}
                              </td>
                              <td className="py-2 px-2 font-medium text-slate-900 whitespace-nowrap">
                                {inv.customerName}
                              </td>
                              <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                                {inv.staffSignedName || inv.createdByName}
                              </td>
                              <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                                {inv.paymentAccount ? TREASURY_ACCOUNT_LABELS[inv.paymentAccount].ar : '—'}
                              </td>
                              <td className="py-2 px-2 text-slate-700 whitespace-nowrap">
                                {INVOICE_STATUS_LABELS[inv.status]}
                              </td>
                              <td className="py-2 px-2 text-center text-slate-600 tabular-nums whitespace-nowrap">
                                {inv.printCount || 0}
                              </td>
                              <td className="py-2 px-2 text-end font-bold text-slate-900 tabular-nums whitespace-nowrap">
                                {formatOMR(inv.totalAmount)}
                              </td>
                              <td className="py-2 px-2 text-end font-semibold text-amber-800 tabular-nums whitespace-nowrap">
                                {formatOMR(cost)}
                              </td>
                              <td
                                className={`py-2 px-2 text-end font-extrabold tabular-nums whitespace-nowrap ${
                                  profit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                }`}
                              >
                                {formatOMR(profit)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* 3. PURCHASES REPORT — Smart Period + Supplier + Item + Staff + Account + Status */}
      {subTab === 'purchases' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
          {(() => {
            const selCount = countSelected('purchases', filteredPurchases, (p) => p.id);
            const selTotal = filteredPurchases
              .filter((p) => isRowSelected('purchases', p.id))
              .reduce((s, p) => s + (Number(p.totalAmount) || 0), 0);
            const purSum = filteredPurchases.reduce((s, p) => s + (Number(p.totalAmount) || 0), 0);
            const purPaid = filteredPurchases.reduce((s, p) => s + (Number(p.paidAmount) || 0), 0);
            const purRem = Math.max(0, purSum - purPaid);
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      تقرير فواتير المشتريات ({filteredPurchases.length})
                    </h3>
                    <span className="rounded-lg bg-rose-50 border border-rose-200 px-2 py-0.5 text-xs font-bold text-rose-800 tabular-nums">
                      الإجمالي: {formatOMR(purSum)}
                    </span>
                    <span className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-xs font-bold text-emerald-800 tabular-nums">
                      المدفوع: {formatOMR(purPaid)}
                    </span>
                    {purRem > 0.001 && (
                      <span className="rounded-lg bg-amber-50 border border-amber-200 px-2 py-0.5 text-xs font-bold text-amber-900 tabular-nums">
                        المتبقي: {formatOMR(purRem)}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleExportPurchasesReportExcel}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {selCount > 0 ? `تصدير المحدد (${selCount}) Excel` : 'تصدير Excel'}
                  </button>
                </div>

                {/* Smart Purchases Filter Toolbar */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="search"
                      value={purSearch}
                      onChange={(e) => setPurSearch(e.target.value)}
                      placeholder="رقم فاتورة / مورد / ملاحظة..."
                      className="w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <SearchableEntitySelect
                    value={purItemFilter}
                    onChange={setPurItemFilter}
                    options={productOptions}
                    placeholder="فلترة بصنف مشترى..."
                    emptyLabel="لا توجد أصناف"
                    inputClassName="text-xs py-1.5"
                  />
                  <select
                    value={purStaffFilter}
                    onChange={(e) => setPurStaffFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="all">كل المستخدمين</option>
                    {allStaffNames.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <select
                    value={purAccountFilter}
                    onChange={(e) =>
                      setPurAccountFilter(e.target.value as 'all' | TreasuryAccount)
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="all">كل الحسابات</option>
                    {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                      <option key={acc} value={acc}>
                        {TREASURY_ACCOUNT_LABELS[acc].ar}
                      </option>
                    ))}
                  </select>
                  <select
                    value={purPayStatusFilter}
                    onChange={(e) =>
                      setPurPayStatusFilter(
                        e.target.value as 'all' | 'paid' | 'partial' | 'unpaid',
                      )
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="all">كل حالات السداد</option>
                    <option value="paid">مسددة بالكامل</option>
                    <option value="partial">مسددة جزئياً</option>
                    <option value="unpaid">آجل (غير مسددة)</option>
                  </select>
                </div>

                {renderSelectionBar('purchases', selCount, `الإجمالي المحدد: ${formatOMR(selTotal)}`)}
                {filteredPurchases.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    لا توجد فواتير شراء مطابقة للفترة أو الفلاتر المحددة.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2.5 px-2 w-8 text-center">
                            <input
                              type="checkbox"
                              checked={
                                filteredPurchases.length > 0 &&
                                selCount === filteredPurchases.length
                              }
                              onChange={(e) =>
                                toggleAllSelect(
                                  'purchases',
                                  filteredPurchases.map((p) => p.id),
                                  e.target.checked,
                                )
                              }
                              aria-label="تحديد جميع فواتير الشراء"
                              className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                            />
                          </th>
                          <th className="py-2.5 px-2 text-start">رقم الفاتورة</th>
                          <th className="py-2.5 px-2 text-start">التاريخ</th>
                          <th className="py-2.5 px-2 text-start">المورد</th>
                          <th className="py-2.5 px-2 text-start">حساب السداد</th>
                          <th className="py-2.5 px-2 text-end">الإجمالي</th>
                          <th className="py-2.5 px-2 text-end">المدفوع</th>
                          <th className="py-2.5 px-2 text-end">المتبقي</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredPurchases.map((p) => {
                          const checked = isRowSelected('purchases', p.id);
                          const rem = Math.max(0, (Number(p.totalAmount) || 0) - (Number(p.paidAmount) || 0));
                          return (
                            <tr
                              key={p.id}
                              className={checked ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'}
                            >
                              <td className="py-2 px-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleRowSelect('purchases', p.id)}
                                  aria-label={`تحديد فاتورة الشراء ${p.purchaseCode}`}
                                  className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                                />
                              </td>
                              <td className="py-2 px-2 font-mono font-bold text-rose-700 whitespace-nowrap">
                                {p.purchaseCode}
                              </td>
                              <td className="py-2 px-2 text-slate-500 whitespace-nowrap">
                                {formatShortDate(p.createdAt)}
                              </td>
                              <td className="py-2 px-2 font-medium text-slate-900 whitespace-nowrap">
                                {p.supplierName}
                              </td>
                              <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                                {TREASURY_ACCOUNT_LABELS[p.paymentAccount || 'cash'].ar}
                              </td>
                              <td className="py-2 px-2 text-end font-bold tabular-nums whitespace-nowrap">
                                {formatOMR(p.totalAmount)}
                              </td>
                              <td className="py-2 px-2 text-end font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                                {formatOMR(p.paidAmount)}
                              </td>
                              <td
                                className={`py-2 px-2 text-end font-bold tabular-nums whitespace-nowrap ${
                                  rem > 0.001 ? 'text-rose-700' : 'text-slate-400'
                                }`}
                              >
                                {rem > 0.001 ? formatOMR(rem) : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* 4. EXPENSES REPORT (Smart Period + Category + Staff + Account + Type Filters) */}
      {subTab === 'expenses' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
          {(() => {
            const selCount = countSelected('expenses', filteredExpenses, (ex) => ex.id);
            const selTotal = filteredExpenses
              .filter((ex) => isRowSelected('expenses', ex.id))
              .reduce((s, ex) => s + (Number(ex.amount) || 0), 0);
            const expTotalAll = filteredExpenses.reduce((s, ex) => s + (Number(ex.amount) || 0), 0);
            const expOperating = filteredExpenses
              .filter((ex) => !ex.isSupplierPayment)
              .reduce((s, ex) => s + (Number(ex.amount) || 0), 0);
            const expSuppliers = filteredExpenses
              .filter((ex) => Boolean(ex.isSupplierPayment))
              .reduce((s, ex) => s + (Number(ex.amount) || 0), 0);
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      تقرير سندات الصرف والمصروفات ({filteredExpenses.length})
                    </h3>
                    <p className="text-xs font-bold text-rose-700 tabular-nums mt-0.5">
                      الإجمالي: {formatOMR(expTotalAll)} (تشغيلية: {formatOMR(expOperating)} · سداد موردين: {formatOMR(expSuppliers)})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportExpensesReportExcel}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {selCount > 0 ? `تصدير المحدد (${selCount}) Excel` : 'تصدير Excel'}
                  </button>
                </div>

                {/* Smart Expenses Filter Toolbar */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="search"
                      value={expSearch}
                      onChange={(e) => setExpSearch(e.target.value)}
                      placeholder="رقم السند / البيان / المورد..."
                      className="w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <select
                    value={expCatFilter}
                    onChange={(e) => setExpCatFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="all">كل بنود المصروفات</option>
                    {allExpenseCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={expStaffFilter}
                    onChange={(e) => setExpStaffFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="all">كل المستخدمين</option>
                    {allStaffNames.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <select
                    value={expAccountFilter}
                    onChange={(e) =>
                      setExpAccountFilter(e.target.value as 'all' | TreasuryAccount)
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="all">كل الحسابات</option>
                    {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                      <option key={acc} value={acc}>
                        {TREASURY_ACCOUNT_LABELS[acc].ar}
                      </option>
                    ))}
                  </select>
                  <select
                    value={expKindFilter}
                    onChange={(e) =>
                      setExpKindFilter(e.target.value as 'all' | 'operating' | 'supplier')
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="all">الكل (مصروفات + سداد موردين)</option>
                    <option value="operating">مصروفات تشغيلية فقط</option>
                    <option value="supplier">سداد ديون موردين فقط</option>
                  </select>
                </div>

                {renderSelectionBar('expenses', selCount, `الإجمالي المحدد: ${formatOMR(selTotal)}`)}
                {filteredExpenses.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    لا توجد سندات صرف مطابقة للفترة أو الفلاتر المحددة.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2.5 px-2 w-8 text-center">
                            <input
                              type="checkbox"
                              checked={
                                filteredExpenses.length > 0 &&
                                selCount === filteredExpenses.length
                              }
                              onChange={(e) =>
                                toggleAllSelect(
                                  'expenses',
                                  filteredExpenses.map((ex) => ex.id),
                                  e.target.checked,
                                )
                              }
                              aria-label="تحديد جميع سندات الصرف"
                              className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                            />
                          </th>
                          <th className="py-2.5 px-2 text-start">رقم السند</th>
                          <th className="py-2.5 px-2 text-start">رقم الفاتورة / المعاملة</th>
                          <th className="py-2.5 px-2 text-start">المستفيد</th>
                          <th className="py-2.5 px-2 text-start">البيان</th>
                          <th className="py-2.5 px-2 text-start">التصنيف / المورد</th>
                          <th className="py-2.5 px-2 text-start">الحساب المخصوم منه</th>
                          <th className="py-2.5 px-2 text-start">التاريخ</th>
                          <th className="py-2.5 px-2 text-end">المبلغ</th>
                          <th className="py-2.5 px-2 text-center">طباعة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredExpenses.map((ex) => {
                          const checked = isRowSelected('expenses', ex.id);
                          const det = getExpenseDetails(ex);
                          return (
                            <tr
                              key={ex.id}
                              className={checked ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'}
                            >
                              <td className="py-2 px-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleRowSelect('expenses', ex.id)}
                                  aria-label={`تحديد سند الصرف ${ex.voucherCode || ex.id}`}
                                  className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                                />
                              </td>
                              <td className="py-2 px-2 font-mono font-bold text-rose-700 whitespace-nowrap">
                                {ex.voucherCode || `PAY-${ex.id.slice(0, 6).toUpperCase()}`}
                              </td>
                              <td className="py-2 px-2 font-mono font-bold text-sky-800 whitespace-nowrap">
                                {det.referenceNumber || '—'}
                              </td>
                              <td className="py-2 px-2 font-semibold text-slate-800 whitespace-nowrap">
                                {det.beneficiary || '—'}
                              </td>
                              <td className="py-2 px-2 font-bold text-slate-900">
                                {ex.title}
                                {det.taxAmount > 0 && (
                                  <span className="mr-1.5 rounded bg-emerald-50 px-1 py-0.5 text-[10px] font-bold text-emerald-700">
                                    ضريبة {formatOMR(det.taxAmount)}
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-2 text-slate-600">
                                {ex.isSupplierPayment ? (
                                  <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                                    سداد مورد: {ex.supplierName}
                                  </span>
                                ) : (
                                  ex.category
                                )}
                              </td>
                              <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                                {TREASURY_ACCOUNT_LABELS[ex.paymentAccount || 'cash'].ar}
                              </td>
                              <td className="py-2 px-2 text-slate-400 whitespace-nowrap">
                                {formatShortDate(ex.createdAt)}
                              </td>
                              <td className="py-2 px-2 text-end font-bold text-rose-700 tabular-nums whitespace-nowrap">
                                {formatOMR(ex.amount)}
                              </td>
                              <td className="py-2 px-2 text-center">
                                <button
                                  type="button"
                                  title="طباعة سند الصرف"
                                  onClick={() => setPrintableVoucher({ kind: 'payment', record: ex })}
                                  className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-900 hover:text-white transition-colors"
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* 5. DEBTS & RECEIVABLES (Dual-Party Reconciliation + Search + Sort + Filter + Adaptive Pagination) */}
      {subTab === 'debts' && (
        <div className="space-y-4">
          {dualPartyIndex.dualParties.filter(
            (dp) => Math.abs(dp.customerNetDebt) > 0.001 || Math.abs(dp.supplierNetPayable) > 0.001,
          ).length > 0 && (
            <div className="rounded-xl border-2 border-indigo-200 bg-gradient-to-l from-indigo-50/80 via-white to-violet-50/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs sm:text-sm font-extrabold text-indigo-950 flex items-center gap-1.5">
                    <ArrowLeftRight className="h-4 w-4 text-indigo-600" />
                    المقاصة الموحدة — أطراف مشتركة (عميل ومورد في نفس الوقت) (
                    {
                      dualPartyIndex.dualParties.filter(
                        (dp) =>
                          Math.abs(dp.customerNetDebt) > 0.001 ||
                          Math.abs(dp.supplierNetPayable) > 0.001,
                      ).length
                    }
                    )
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    يوضح ما عليه كعميل وما له كمورد وصافي الموقف المالي الموحّد لكل طرف مشترك (غير صفري).
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto rounded-lg border border-indigo-200/80 bg-white">
                <table className="w-full text-start text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-indigo-200 bg-indigo-50/80 text-[11px] font-extrabold text-indigo-950">
                      <th className="py-1.5 px-2.5 text-start">الطرف المشترك</th>
                      <th className="py-1.5 px-2 text-end whitespace-nowrap">عليه كعميل</th>
                      <th className="py-1.5 px-2 text-end whitespace-nowrap">له كمورد</th>
                      <th className="py-1.5 px-2.5 text-end whitespace-nowrap">الصافي الموحّد (المقاصة)</th>
                      <th className="py-1.5 px-2 text-center whitespace-nowrap">الكشوف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dualPartyIndex.dualParties
                      .filter(
                        (dp) =>
                          Math.abs(dp.customerNetDebt) > 0.001 ||
                          Math.abs(dp.supplierNetPayable) > 0.001,
                      )
                      .map((dp) => {
                      const desc = describeDualNetCombined(dp.netCombined);
                      return (
                        <tr key={dp.key} className="hover:bg-indigo-50/40">
                          <td className="py-1.5 px-2.5 font-bold text-slate-900">
                            <div>{dp.customer.name}</div>
                            {dp.customer.name.trim() !== dp.supplier.name.trim() && (
                              <div className="text-[10px] text-slate-500">كمورد: {dp.supplier.name}</div>
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-end font-bold text-sky-800 tabular-nums whitespace-nowrap">
                            {formatOMR(dp.customerNetDebt)}
                          </td>
                          <td className="py-1.5 px-2 text-end font-bold text-rose-800 tabular-nums whitespace-nowrap">
                            {formatOMR(dp.supplierNetPayable)}
                          </td>
                          <td className="py-1.5 px-2.5 text-end whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                                desc.tone === 'payable'
                                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                                  : desc.tone === 'receivable'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : 'bg-slate-100 text-slate-700 border-slate-200'
                              }`}
                            >
                              {desc.shortLabel}: {formatOMR(Math.abs(dp.netCombined))}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openCustomerStatement(`ledger:${dp.customer.id}`)}
                                className="rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800 hover:bg-sky-600 hover:text-white transition-colors"
                              >
                                كشف عميل
                              </button>
                              <button
                                type="button"
                                onClick={() => openSupplierStatement(`supplier:${dp.supplier.id}`)}
                                className="rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-800 hover:bg-rose-600 hover:text-white transition-colors"
                              >
                                كشف مورد
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Customer Receivables */}
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
            {(() => {
              const custSelCount = countSelected('debts_customers', customerDebtRows, (r) => r.ledger.id);
              const custSelSum = customerDebtRows
                .filter((r) => isRowSelected('debts_customers', r.ledger.id))
                .reduce((s, r) => s + r.netDebt, 0);
              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={customerDebtRows.length > 0 && custSelCount === customerDebtRows.length}
                        onChange={(e) =>
                          toggleAllSelect(
                            'debts_customers',
                            customerDebtRows.map((r) => r.ledger.id),
                            e.target.checked,
                          )
                        }
                        aria-label="تحديد جميع مديونيات العملاء"
                        className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                      />
                      <h3 className="text-sm font-extrabold text-emerald-900">
                        مديونية العملاء (لصالح المركز · {customerDebtRows.length})
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-extrabold text-emerald-700 tabular-nums whitespace-nowrap">
                        {formatOMR(filteredCustDebtSum)}
                      </span>
                      <button
                        type="button"
                        onClick={handleExportCustDebtsExcel}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 whitespace-nowrap"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        {custSelCount > 0 ? `Excel (${custSelCount})` : 'Excel'}
                      </button>
                    </div>
                  </div>
                  {renderSelectionBar(
                    'debts_customers',
                    custSelCount,
                    `صافي المحدد: ${formatOMR(custSelSum)}`,
                  )}
                </>
              );
            })()}

            {/* Search, Sort & Balance Filter Toolbar */}
            <div className="space-y-1.5 rounded-xl bg-slate-50 border border-slate-200 p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="search"
                  value={custDebtSearch}
                  onChange={(e) => {
                    setCustDebtSearch(e.target.value);
                    setCustDebtPage(1);
                  }}
                  placeholder="بحث ذكي بأي جزء من اسم العميل أو الهاتف..."
                  className="w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1 text-xs"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-slate-500 font-bold">فرز:</span>
                  {(
                    [
                      { id: 'amount', label: 'المبلغ' },
                      { id: 'name', label: 'الاسم' },
                      { id: 'status', label: 'الحالة' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleCustDebtSort(opt.id)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-bold transition-colors ${
                        custDebtSortBy === opt.id
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <ArrowUpDown className="h-3 w-3" />
                      {opt.label}
                      {custDebtSortBy === opt.id && (custDebtSortDir === 'asc' ? ' ↑' : ' ↓')}
                    </button>
                  ))}
                </div>
                <select
                  value={custDebtFilter}
                  onChange={(e) => {
                    setCustDebtFilter(e.target.value as 'all' | 'debit' | 'credit' | 'zero');
                    setCustDebtPage(1);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700"
                >
                  <option value="all">كل من له أو عليه</option>
                  <option value="debit">عليه (مدين)</option>
                  <option value="credit">له (دائن)</option>
                </select>
              </div>
            </div>

            {pagedCustomerDebts.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                {customersLedger.length === 0
                  ? 'لا يوجد عملاء في دفتر المديونية.'
                  : 'لا توجد سجلات مطابقة للبحث أو الفرز.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-emerald-200 bg-emerald-50/60 text-[11px] font-extrabold text-emerald-950">
                      <th className="py-1.5 px-1.5 w-7 text-center" />
                      <th
                        onClick={() => toggleCustDebtSort('name')}
                        title="اضغط للفرز حسب اسم العميل"
                        className="py-1.5 px-2 text-start max-w-[200px] cursor-pointer select-none hover:bg-emerald-100/80 transition-colors"
                      >
                        <span className="inline-flex items-center gap-1">
                          العميل
                          <span className="text-[10px] text-emerald-700">{custDebtSortBy === 'name' ? (custDebtSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                        </span>
                      </th>
                      <th
                        onClick={() => toggleCustDebtSort('amount')}
                        title="اضغط للفرز حسب الرصيد"
                        className="py-1.5 px-2 text-end whitespace-nowrap cursor-pointer select-none hover:bg-emerald-100/80 transition-colors"
                      >
                        <span className="inline-flex items-center gap-1">
                          الرصيد والحالة
                          <span className="text-[10px] text-emerald-700">{custDebtSortBy === 'amount' ? (custDebtSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                        </span>
                      </th>
                      <th
                        onClick={() => toggleCustDebtSort('phone')}
                        title="اضغط للفرز حسب الهاتف"
                        className="hidden sm:table-cell py-1.5 px-2 text-start whitespace-nowrap cursor-pointer select-none hover:bg-emerald-100/80 transition-colors"
                      >
                        <span className="inline-flex items-center gap-1">
                          الهاتف
                          <span className="text-[10px] text-emerald-700">{custDebtSortBy === 'phone' ? (custDebtSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                        </span>
                      </th>
                      <th className="py-1.5 px-1.5 text-center whitespace-nowrap w-16">كشف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedCustomerDebts.map(({ ledger: c, netDebt }, idx) => {
                      const checked = isRowSelected('debts_customers', c.id);
                      const isRowActive = activeDebtPane === 'customers' && activeCustDebtIdx === idx;
                      const statusLbl =
                        netDebt > 0.001 ? 'مدين (عليه)' : netDebt < -0.001 ? 'دائن (له)' : 'خالص';
                      const statusTone =
                        netDebt > 0.001
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : netDebt < -0.001
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-50 text-slate-600 border-slate-200';
                      return (
                        <tr
                          key={c.id}
                          data-kbd-active-row={isRowActive ? 'debts_customers' : undefined}
                          title="ضغطتان أو Enter لفتح كشف حساب العميل التفصيلي"
                          onClick={() => {
                            setActiveDebtPane('customers');
                            setActiveCustDebtIdx(idx);
                          }}
                          onDoubleClick={() => openCustomerStatement(`ledger:${c.id}`)}
                          className={`cursor-pointer select-none transition-colors ${
                            isRowActive
                              ? 'bg-emerald-50 ring-2 ring-inset ring-emerald-400/80'
                              : checked
                                ? 'bg-emerald-50/60'
                                : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-1.5 px-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleRowSelect('debts_customers', c.id)}
                              aria-label={`تحديد العميل ${c.name}`}
                              className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                            />
                          </td>
                          <td className="py-1.5 px-2 font-bold text-slate-900 max-w-[200px] truncate">
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="truncate">{c.name}</span>
                              {dualPartyIndex.byCustomerId.has(c.id) && (
                                <span
                                  title="عميل ومورد مشترك"
                                  className="shrink-0 rounded bg-indigo-100 px-1 py-0.5 text-[9px] font-extrabold text-indigo-800"
                                >
                                  مشترك
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-1.5 px-2 text-end whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${statusTone}`}>
                                {statusLbl}
                              </span>
                              <span
                                className={`font-extrabold tabular-nums ${
                                  netDebt > 0.001
                                    ? 'text-rose-700'
                                    : netDebt < -0.001
                                      ? 'text-emerald-700'
                                      : 'text-slate-600'
                                }`}
                              >
                                {formatOMR(Math.abs(netDebt))}
                              </span>
                            </span>
                          </td>
                          <td dir="ltr" className="hidden sm:table-cell py-1.5 px-2 text-[11px] font-mono text-slate-500 whitespace-nowrap text-right">
                            {c.phone || '—'}
                          </td>
                          <td className="py-1 px-1.5 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => openCustomerStatement(`ledger:${c.id}`)}
                              className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-extrabold text-sky-800 hover:bg-sky-600 hover:text-white transition-colors"
                            >
                              <FileText className="h-3 w-3" />
                              كشف
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Strict 20-record Pagination */}
            {customerDebtRows.length > DEBTS_PAGE_SIZE && (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
                <span className="tabular-nums font-semibold">
                  عرض {(safeCustDebtPage - 1) * DEBTS_PAGE_SIZE + 1}–
                  {Math.min(safeCustDebtPage * DEBTS_PAGE_SIZE, customerDebtRows.length)} من{' '}
                  {customerDebtRows.length} عميل
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeCustDebtPage <= 1}
                    onClick={() => setCustDebtPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 font-bold hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                    السابق
                  </button>
                  <span className="font-extrabold tabular-nums px-1">
                    {safeCustDebtPage} / {custDebtTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeCustDebtPage >= custDebtTotalPages}
                    onClick={() => setCustDebtPage((p) => Math.min(custDebtTotalPages, p + 1))}
                    className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 font-bold hover:bg-slate-50 disabled:opacity-40"
                  >
                    التالي
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Supplier Payables */}
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
            {(() => {
              const supSelCount = countSelected('debts_suppliers', supplierDebtRows, (r) => r.supplier.id);
              const supSelSum = supplierDebtRows
                .filter((r) => isRowSelected('debts_suppliers', r.supplier.id))
                .reduce((s, r) => s + r.netPayable, 0);
              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={supplierDebtRows.length > 0 && supSelCount === supplierDebtRows.length}
                        onChange={(e) =>
                          toggleAllSelect(
                            'debts_suppliers',
                            supplierDebtRows.map((r) => r.supplier.id),
                            e.target.checked,
                          )
                        }
                        aria-label="تحديد جميع ديون الموردين"
                        className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                      />
                      <h3 className="text-sm font-extrabold text-rose-900">
                        ديون الموردين (مستحقة علينا · {supplierDebtRows.length})
                      </h3>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-extrabold text-rose-700 tabular-nums whitespace-nowrap">
                        {formatOMR(filteredSupDebtSum)}
                      </span>
                      <button
                        type="button"
                        onClick={handleExportSupDebtsExcel}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 whitespace-nowrap"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        {supSelCount > 0 ? `Excel (${supSelCount})` : 'Excel'}
                      </button>
                    </div>
                  </div>
                  {renderSelectionBar(
                    'debts_suppliers',
                    supSelCount,
                    `صافي المحدد: ${formatOMR(supSelSum)}`,
                  )}
                </>
              );
            })()}

            {/* Search, Sort & Balance Filter Toolbar */}
            <div className="space-y-1.5 rounded-xl bg-slate-50 border border-slate-200 p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="search"
                  value={supDebtSearch}
                  onChange={(e) => {
                    setSupDebtSearch(e.target.value);
                    setSupDebtPage(1);
                  }}
                  placeholder="بحث ذكي بأي جزء من اسم المورد أو الهاتف..."
                  className="w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1 text-xs"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-slate-500 font-bold">فرز:</span>
                  {(
                    [
                      { id: 'amount', label: 'المبلغ' },
                      { id: 'name', label: 'الاسم' },
                      { id: 'status', label: 'الحالة' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleSupDebtSort(opt.id)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-bold transition-colors ${
                        supDebtSortBy === opt.id
                          ? 'bg-rose-600 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <ArrowUpDown className="h-3 w-3" />
                      {opt.label}
                      {supDebtSortBy === opt.id && (supDebtSortDir === 'asc' ? ' ↑' : ' ↓')}
                    </button>
                  ))}
                </div>
                <select
                  value={supDebtFilter}
                  onChange={(e) => {
                    setSupDebtFilter(e.target.value as 'all' | 'credit' | 'debit' | 'zero');
                    setSupDebtPage(1);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700"
                >
                  <option value="all">كل من له أو عليه</option>
                  <option value="credit">له (مستحق للمورد)</option>
                  <option value="debit">لنا عنده</option>
                </select>
              </div>
            </div>

            {pagedSupplierDebts.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                {suppliers.length === 0
                  ? 'لا يوجد موردون مسجّلون.'
                  : 'لا توجد سجلات مطابقة للبحث أو الفرز.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-rose-200 bg-rose-50/60 text-[11px] font-extrabold text-rose-950">
                      <th className="py-1.5 px-1.5 w-7 text-center" />
                      <th
                        onClick={() => toggleSupDebtSort('name')}
                        title="اضغط للفرز حسب اسم المورد"
                        className="py-1.5 px-2 text-start max-w-[200px] cursor-pointer select-none hover:bg-rose-100/80 transition-colors"
                      >
                        <span className="inline-flex items-center gap-1">
                          المورد
                          <span className="text-[10px] text-rose-700">{supDebtSortBy === 'name' ? (supDebtSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                        </span>
                      </th>
                      <th
                        onClick={() => toggleSupDebtSort('amount')}
                        title="اضغط للفرز حسب الرصيد"
                        className="py-1.5 px-2 text-end whitespace-nowrap cursor-pointer select-none hover:bg-rose-100/80 transition-colors"
                      >
                        <span className="inline-flex items-center gap-1">
                          الرصيد والحالة
                          <span className="text-[10px] text-rose-700">{supDebtSortBy === 'amount' ? (supDebtSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                        </span>
                      </th>
                      <th
                        onClick={() => toggleSupDebtSort('phone')}
                        title="اضغط للفرز حسب الهاتف"
                        className="hidden sm:table-cell py-1.5 px-2 text-start whitespace-nowrap cursor-pointer select-none hover:bg-rose-100/80 transition-colors"
                      >
                        <span className="inline-flex items-center gap-1">
                          الهاتف
                          <span className="text-[10px] text-rose-700">{supDebtSortBy === 'phone' ? (supDebtSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                        </span>
                      </th>
                      <th className="py-1.5 px-1.5 text-center whitespace-nowrap w-16">كشف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedSupplierDebts.map(({ supplier: s, netPayable }, idx) => {
                      const checked = isRowSelected('debts_suppliers', s.id);
                      const isRowActive = activeDebtPane === 'suppliers' && activeSupDebtIdx === idx;
                      const statusLbl =
                        netPayable > 0.001 ? 'دائن (له)' : netPayable < -0.001 ? 'مدين (لنا)' : 'خالص';
                      const statusTone =
                        netPayable > 0.001
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : netPayable < -0.001
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-50 text-slate-600 border-slate-200';
                      return (
                        <tr
                          key={s.id}
                          data-kbd-active-row={isRowActive ? 'debts_suppliers' : undefined}
                          title="ضغطتان أو Enter لفتح كشف حساب المورد التفصيلي"
                          onClick={() => {
                            setActiveDebtPane('suppliers');
                            setActiveSupDebtIdx(idx);
                          }}
                          onDoubleClick={() => openSupplierStatement(`supplier:${s.id}`)}
                          className={`cursor-pointer select-none transition-colors ${
                            isRowActive
                              ? 'bg-rose-50 ring-2 ring-inset ring-rose-400/80'
                              : checked
                                ? 'bg-rose-50/60'
                                : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-1.5 px-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleRowSelect('debts_suppliers', s.id)}
                              aria-label={`تحديد المورد ${s.name}`}
                              className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                            />
                          </td>
                          <td className="py-1.5 px-2 font-bold text-slate-900 max-w-[200px] truncate">
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="truncate">{s.name}</span>
                              {dualPartyIndex.bySupplierId.has(s.id) && (
                                <span
                                  title="مورد وعميل مشترك"
                                  className="shrink-0 rounded bg-indigo-100 px-1 py-0.5 text-[9px] font-extrabold text-indigo-800"
                                >
                                  مشترك
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-1.5 px-2 text-end whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${statusTone}`}>
                                {statusLbl}
                              </span>
                              <span
                                className={`font-extrabold tabular-nums ${
                                  netPayable > 0.001
                                    ? 'text-rose-700'
                                    : netPayable < -0.001
                                      ? 'text-emerald-700'
                                      : 'text-slate-600'
                                }`}
                              >
                                {formatOMR(Math.abs(netPayable))}
                              </span>
                            </span>
                          </td>
                          <td dir="ltr" className="hidden sm:table-cell py-1.5 px-2 text-[11px] font-mono text-slate-500 whitespace-nowrap text-right">
                            {s.phone || '—'}
                          </td>
                          <td className="py-1 px-1.5 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => openSupplierStatement(`supplier:${s.id}`)}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-extrabold text-rose-800 hover:bg-rose-600 hover:text-white transition-colors"
                            >
                              <FileText className="h-3 w-3" />
                              كشف
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Strict 20-record Pagination */}
            {supplierDebtRows.length > DEBTS_PAGE_SIZE && (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600">
                <span className="tabular-nums font-semibold">
                  عرض {(safeSupDebtPage - 1) * DEBTS_PAGE_SIZE + 1}–
                  {Math.min(safeSupDebtPage * DEBTS_PAGE_SIZE, supplierDebtRows.length)} من{' '}
                  {supplierDebtRows.length} مورد
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeSupDebtPage <= 1}
                    onClick={() => setSupDebtPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 font-bold hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                    السابق
                  </button>
                  <span className="font-extrabold tabular-nums px-1">
                    {safeSupDebtPage} / {supDebtTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeSupDebtPage >= supDebtTotalPages}
                    onClick={() => setSupDebtPage((p) => Math.min(supDebtTotalPages, p + 1))}
                    className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 font-bold hover:bg-slate-50 disabled:opacity-40"
                  >
                    التالي
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        </div>
      )}

      {/* 6. SEPARATE MAINTENANCE REPORT WITH SPARE PARTS */}
      {subTab === 'maintenance' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
          {(() => {
            const selCount = countSelected('maintenance', tickets, (t) => t.id);
            const selTotal = tickets
              .filter((t) => isRowSelected('maintenance', t.id))
              .reduce((s, t) => s + (Number(t.quoteAmount) || 0), 0);
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Wrench className="h-4 w-4 text-sky-600" />
                      تقرير الصيانة وقطع الغيار المنفصل ({tickets.length} تذكرة)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      المسلّم: {formatOMR(financial.deliveredMaintenanceTotal)} · تكلفة قطع الغيار المستخدمة: {formatOMR(financial.maintenancePartsCost)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportMaintenanceExcel}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {selCount > 0 ? `تصدير المحدد (${selCount}) Excel` : 'تصدير Excel'}
                  </button>
                </div>
                {renderSelectionBar('maintenance', selCount, `الإجمالي المحدد: ${formatOMR(selTotal)}`)}
                {tickets.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">لا توجد تذاكر صيانة بعد.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2.5 px-2 w-8 text-center">
                            <input
                              type="checkbox"
                              checked={tickets.length > 0 && selCount === tickets.length}
                              onChange={(e) =>
                                toggleAllSelect(
                                  'maintenance',
                                  tickets.map((t) => t.id),
                                  e.target.checked,
                                )
                              }
                              aria-label="تحديد جميع تذاكر الصيانة"
                              className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                            />
                          </th>
                          <th className="py-2.5 px-2 text-start">التذكرة</th>
                          <th className="py-2.5 px-2 text-start">التاريخ</th>
                          <th className="py-2.5 px-2 text-start">العميل</th>
                          <th className="py-2.5 px-2 text-start">الجهاز</th>
                          <th className="py-2.5 px-2 text-start">الفني</th>
                          <th className="py-2.5 px-2 text-start">الحالة</th>
                          <th className="py-2.5 px-2 text-end">المبلغ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {tickets.map((t) => {
                          const checked = isRowSelected('maintenance', t.id);
                          return (
                            <tr
                              key={t.id}
                              className={checked ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'}
                            >
                              <td className="py-2 px-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleRowSelect('maintenance', t.id)}
                                  aria-label={`تحديد التذكرة ${t.ticketCode}`}
                                  className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                                />
                              </td>
                              <td className="py-2 px-2 font-mono font-bold text-sky-700 whitespace-nowrap">
                                {t.ticketCode}
                              </td>
                              <td className="py-2 px-2 text-slate-500 whitespace-nowrap">
                                {formatShortDate(t.createdAt)}
                              </td>
                              <td className="py-2 px-2 font-medium text-slate-900 whitespace-nowrap">
                                {t.customerName}
                              </td>
                              <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                                {t.deviceType} {t.deviceBrand}
                              </td>
                              <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                                {t.assignedTechName || '—'}
                              </td>
                              <td className="py-2 px-2 text-slate-700 whitespace-nowrap">
                                {TICKET_STATUS_LABELS[t.status]}
                              </td>
                              <td className="py-2 px-2 text-end font-bold tabular-nums whitespace-nowrap">
                                {formatOMR(t.quoteAmount || 0)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* 7. QUOTATIONS REPORT (Smart Period + Item + Staff + Status + Conversion Rate) */}
      {subTab === 'quotations' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3">
          {(() => {
            const selCount = countSelected('quotations', filteredQuotations, (q) => q.id);
            const selTotal = filteredQuotations
              .filter((q) => isRowSelected('quotations', q.id))
              .reduce((s, q) => s + (Number(q.totalAmount) || 0), 0);
            const quoTotal = filteredQuotations.reduce((s, q) => s + (Number(q.totalAmount) || 0), 0);
            const quoConverted = filteredQuotations.filter((q) => q.status === 'converted').length;
            const convPct =
              filteredQuotations.length > 0 ? (quoConverted / filteredQuotations.length) * 100 : 0;
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <FileText className="h-4 w-4 text-emerald-600" />
                      تقرير عروض الأسعار ({filteredQuotations.length})
                    </h3>
                    <p className="text-xs font-bold text-emerald-700 tabular-nums mt-0.5">
                      إجمالي القيمة: {formatOMR(quoTotal)} · المحوّلة لفواتير: {quoConverted} ({convPct.toFixed(0)}%)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportQuotationsExcel}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {selCount > 0 ? `تصدير المحدد (${selCount}) Excel` : 'تصدير Excel'}
                  </button>
                </div>

                {/* Smart Quotations Filter Toolbar */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="search"
                      value={quoSearch}
                      onChange={(e) => setQuoSearch(e.target.value)}
                      placeholder="رقم العرض / العميل / الهاتف..."
                      className="w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <SearchableEntitySelect
                    value={quoItemFilter}
                    onChange={setQuoItemFilter}
                    options={productOptions}
                    placeholder="فلترة بصنف داخل العرض..."
                    emptyLabel="لا توجد أصناف"
                    inputClassName="text-xs py-1.5"
                  />
                  <select
                    value={quoStaffFilter}
                    onChange={(e) => setQuoStaffFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="all">كل المستخدمين</option>
                    {allStaffNames.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <select
                    value={quoStatusFilter}
                    onChange={(e) =>
                      setQuoStatusFilter(e.target.value as 'all' | Quotation['status'])
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="all">كل حالات العروض</option>
                    {(Object.keys(QUOTATION_STATUS_LABELS) as Quotation['status'][]).map((st) => (
                      <option key={st} value={st}>
                        {QUOTATION_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </div>

                {renderSelectionBar('quotations', selCount, `الإجمالي المحدد: ${formatOMR(selTotal)}`)}
                {filteredQuotations.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    لا توجد عروض أسعار مطابقة للفترة أو الفلاتر المحددة.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2.5 px-2 w-8 text-center">
                            <input
                              type="checkbox"
                              checked={
                                filteredQuotations.length > 0 &&
                                selCount === filteredQuotations.length
                              }
                              onChange={(e) =>
                                toggleAllSelect(
                                  'quotations',
                                  filteredQuotations.map((q) => q.id),
                                  e.target.checked,
                                )
                              }
                              aria-label="تحديد جميع عروض الأسعار"
                              className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                            />
                          </th>
                          <th className="py-2.5 px-2 text-start">رقم العرض</th>
                          <th className="py-2.5 px-2 text-start">التاريخ</th>
                          <th className="py-2.5 px-2 text-start">العميل</th>
                          <th className="py-2.5 px-2 text-start">المُصدر</th>
                          <th className="py-2.5 px-2 text-start">الحالة</th>
                          <th className="py-2.5 px-2 text-center">الطباعة</th>
                          <th className="py-2.5 px-2 text-end">المبلغ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredQuotations.map((q) => {
                          const checked = isRowSelected('quotations', q.id);
                          return (
                            <tr
                              key={q.id}
                              className={checked ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'}
                            >
                              <td className="py-2 px-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleRowSelect('quotations', q.id)}
                                  aria-label={`تحديد عرض السعر ${q.quotationCode}`}
                                  className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                                />
                              </td>
                              <td className="py-2 px-2 font-mono font-bold text-emerald-700 whitespace-nowrap">
                                {q.quotationCode}
                              </td>
                              <td className="py-2 px-2 text-slate-500 whitespace-nowrap">
                                {formatShortDate(q.createdAt)}
                              </td>
                              <td className="py-2 px-2 font-medium text-slate-900 whitespace-nowrap">
                                {q.customerName}
                              </td>
                              <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                                {q.createdByName}
                              </td>
                              <td className="py-2 px-2 text-slate-700 whitespace-nowrap">
                                {QUOTATION_STATUS_LABELS[q.status]}
                              </td>
                              <td className="py-2 px-2 text-center text-slate-600 tabular-nums whitespace-nowrap">
                                {q.printCount || 0}
                              </td>
                              <td className="py-2 px-2 text-end font-bold tabular-nums whitespace-nowrap">
                                {formatOMR(q.totalAmount)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* 8. FLEXIBLE CUSTOM FILTER REPORT */}
      {subTab === 'custom' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          {(() => {
            const selCount = countSelected('custom', customRows, (r) => r.id);
            const selTotal = customRows
              .filter((r) => isRowSelected('custom', r.id))
              .reduce((s, r) => s + r.total, 0);
            return (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Filter className="h-4 w-4 text-sky-600" />
                      تقرير تفصيلي مخصص (حسب الصنف، التاريخ، الكمية، والبائع / الفني)
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      نتائج البحث: {customRows.length} سجل · إجمالي الكمية:{' '}
                      <strong className="tabular-nums">
                        {customRows.reduce((s, r) => s + r.qty, 0)}
                      </strong>{' '}
                      · الإجمالي المالي:{' '}
                      <strong className="text-emerald-700 tabular-nums">
                        {formatOMR(customRows.reduce((s, r) => s + r.total, 0))}
                      </strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportCustomExcel}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 min-h-[38px]"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {selCount > 0 ? `تصدير المحدد (${selCount}) Excel` : 'تصدير التقرير Excel'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 bg-slate-50 rounded-xl p-3.5">
                  <SearchableEntitySelect
                    value={filterItem}
                    onChange={setFilterItem}
                    options={productOptions}
                    placeholder="اختر الصنف أو ابحث..."
                    emptyLabel="لا توجد أصناف مسجّلة بعد"
                    inputClassName="text-xs min-h-[40px]"
                  />
                  <input
                    type="text"
                    value={filterActor}
                    onChange={(e) => setFilterActor(e.target.value)}
                    placeholder="اسم البائع أو الفني..."
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs min-h-[40px]"
                  />
                  <input
                    type="date"
                    value={filterFromDate}
                    onChange={(e) => setFilterFromDate(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs min-h-[40px]"
                    aria-label="من تاريخ"
                  />
                  <input
                    type="date"
                    value={filterToDate}
                    onChange={(e) => setFilterToDate(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs min-h-[40px]"
                    aria-label="إلى تاريخ"
                  />
                  <input
                    type="number"
                    min={0}
                    value={filterMinQty}
                    onChange={(e) => setFilterMinQty(e.target.value)}
                    placeholder="الحد الأدنى للكمية"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs min-h-[40px]"
                  />
                </div>

                {renderSelectionBar('custom', selCount, `الإجمالي المحدد: ${formatOMR(selTotal)}`)}

                {customRows.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">لا توجد نتائج مطابقة للفلاتر المحددة.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2.5 px-2 w-8 text-center">
                            <input
                              type="checkbox"
                              checked={customRows.length > 0 && selCount === customRows.length}
                              onChange={(e) =>
                                toggleAllSelect(
                                  'custom',
                                  customRows.map((r) => r.id),
                                  e.target.checked,
                                )
                              }
                              aria-label="تحديد جميع نتائج التقرير المخصص"
                              className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                            />
                          </th>
                          <th className="py-2.5 px-2 text-start">التاريخ</th>
                          <th className="py-2.5 px-2 text-start">المستند</th>
                          <th className="py-2.5 px-2 text-start">المصدر</th>
                          <th className="py-2.5 px-2 text-start">الصنف / الخدمة</th>
                          <th className="py-2.5 px-2 text-center">الكمية</th>
                          <th className="py-2.5 px-2 text-start">البائع / الفني</th>
                          <th className="py-2.5 px-2 text-start">العميل</th>
                          <th className="py-2.5 px-2 text-end">الإجمالي</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {customRows.map((r) => {
                          const checked = isRowSelected('custom', r.id);
                          return (
                            <tr
                              key={r.id}
                              className={checked ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'}
                            >
                              <td className="py-2 px-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleRowSelect('custom', r.id)}
                                  aria-label={`تحديد السجل ${r.docCode}`}
                                  className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                                />
                              </td>
                              <td className="py-2 px-2 text-slate-500 whitespace-nowrap">{r.dateLabel}</td>
                              <td className="py-2 px-2 font-mono font-bold text-sky-700 whitespace-nowrap">
                                {r.docCode}
                              </td>
                              <td className="py-2 px-2 text-slate-600 whitespace-nowrap">{r.source}</td>
                              <td className="py-2 px-2 font-medium text-slate-900">{r.itemName}</td>
                              <td className="py-2 px-2 text-center font-bold tabular-nums">{r.qty}</td>
                              <td className="py-2 px-2 text-slate-700 whitespace-nowrap">{r.actor}</td>
                              <td className="py-2 px-2 text-slate-600 whitespace-nowrap">{r.customer}</td>
                              <td className="py-2 px-2 text-end font-bold tabular-nums whitespace-nowrap">
                                {formatOMR(r.total)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}

      {/* 9. MARKETING CUSTOMERS DIRECTORY */}
      {subTab === 'marketing' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          {(() => {
            const selCount = countSelected('marketing', filteredCustomers, (c) => c.key);
            return (
              <>
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <Users className="h-4 w-4 text-sky-600" />
                      العملاء وأرقام الهواتف للتسويق ({filteredCustomers.length})
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      إجمالي العملاء الفريدين: <span className="font-bold text-slate-800 tabular-nums">{financial.customers.length}</span> عميل.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyAllNumbers}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-700 min-h-[40px]"
                    >
                      {copiedAll ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          تم النسخ
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-sky-600" />
                          {selCount > 0 ? `نسخ أرقام المحدد (${selCount})` : 'نسخ الأرقام'}
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleExportCustomersExcel}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 min-h-[40px]"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      {selCount > 0 ? `تصدير المحدد (${selCount}) Excel` : 'تصدير Excel'}
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="ابحث باسم العميل أو رقم الهاتف..."
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-3.5 py-2 text-sm min-h-[42px] focus:bg-white focus:border-sky-500"
                    />
                  </div>

                  <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 overflow-x-auto">
                    {(
                      [
                        { id: 'all', label: 'الكل' },
                        { id: 'orders', label: 'المتجر' },
                        { id: 'maintenance', label: 'الصيانة' },
                        { id: 'both', label: 'متجر وصيانة' },
                      ] as { id: SourceFilter; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSourceFilter(opt.id)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap min-h-[34px] transition-colors ${
                          sourceFilter === opt.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {renderSelectionBar('marketing', selCount)}

                {filteredCustomers.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500">
                    لا توجد بيانات عملاء مطابقة للبحث حالياً.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-3 px-2 w-8 text-center">
                            <input
                              type="checkbox"
                              checked={filteredCustomers.length > 0 && selCount === filteredCustomers.length}
                              onChange={(e) =>
                                toggleAllSelect(
                                  'marketing',
                                  filteredCustomers.map((c) => c.key),
                                  e.target.checked,
                                )
                              }
                              aria-label="تحديد جميع العملاء"
                              className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                            />
                          </th>
                          <th className="py-3 px-2 text-start font-semibold">العميل</th>
                          <th className="py-3 px-2 text-start font-semibold">رقم الهاتف</th>
                          <th className="py-3 px-2 text-start font-semibold">المشتريات</th>
                          <th className="py-3 px-2 text-start font-semibold">الصيانة المسلّمة</th>
                          <th className="py-3 px-2 text-start font-semibold">آخر تعامل</th>
                          <th className="py-3 px-2 text-end font-semibold">تواصل سريع</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredCustomers.map((c) => {
                          const waNumber = toWhatsAppNumber(c.normalizedPhone);
                          const checked = isRowSelected('marketing', c.key);
                          return (
                            <tr
                              key={c.key}
                              className={checked ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'}
                            >
                              <td className="py-2.5 px-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleRowSelect('marketing', c.key)}
                                  aria-label={`تحديد العميل ${c.name}`}
                                  className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                                />
                              </td>
                              <td className="py-2.5 px-2 font-bold text-slate-900 whitespace-nowrap">
                                {c.name}
                              </td>
                              <td className="py-2.5 px-2 font-mono font-semibold text-sky-800 whitespace-nowrap" dir="ltr">
                                {c.phone || '—'}
                              </td>
                              <td className="py-2.5 px-2 text-slate-700 tabular-nums whitespace-nowrap">
                                {c.ordersCount > 0 ? `${c.ordersCount} · ${formatOMR(c.ordersTotal)}` : '—'}
                              </td>
                              <td className="py-2.5 px-2 text-slate-700 tabular-nums whitespace-nowrap">
                                {c.ticketsCount > 0 ? `${c.ticketsCount} · ${formatOMR(c.deliveredMaintenanceTotal)}` : '—'}
                              </td>
                              <td className="py-2.5 px-2 text-slate-400 whitespace-nowrap">
                                {formatShortDate(c.lastActivityTs)}
                              </td>
                              <td className="py-2.5 px-2 whitespace-nowrap">
                                <div className="flex items-center justify-end gap-1.5">
                                  {c.normalizedPhone.length >= 7 && (
                                    <>
                                      <a
                                        href={`tel:${c.phone}`}
                                        aria-label={`اتصال بـ ${c.name}`}
                                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:border-sky-300 hover:text-sky-700"
                                      >
                                        <Phone className="h-3.5 w-3.5" />
                                      </a>
                                      <a
                                        href={`https://wa.me/${waNumber}?text=${encodeURIComponent(
                                          `مرحباً ${c.name}، يسعدنا تواصلكم مع مركز التقنية الحديثة - صلالة.`,
                                        )}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        aria-label={`واتساب ${c.name}`}
                                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                      >
                                        <MessageCircle className="h-3.5 w-3.5" />
                                      </a>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      )}
      {/* DEDICATED SERVICES REVENUE REPORT TAB (تقرير مدخولات الخدمات + عرض الأصناف المسجّلة كخدمة) */}
      {subTab === 'services' && (
        <div className="space-y-4">
          {/* Show EVERY product currently flagged as a Service with 1-click "Convert to Goods"! */}
          <ServiceItemsCatalogBox
            products={products}
            customCategories={customCategories}
            onConvertServiceToGoods={onConvertServiceToGoods}
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl bg-gradient-to-br from-indigo-700 to-indigo-900 px-4 py-3.5 text-white shadow-sm">
              <p className="text-xs font-bold text-indigo-100">إجمالي مدخولات الخدمات (المفلترة)</p>
              <p className="mt-1 text-2xl font-black tabular-nums">
                {formatOMR(serviceReport.filteredServiceRevenue)}
              </p>
              <p className="mt-1 text-[11px] text-indigo-200">
                من إجمالي عام للخدمات: {formatOMR(serviceReport.totalServiceRevenue)} ({serviceReport.serviceSharePercent.toFixed(1)}% من المبيعات)
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
              <p className="text-xs font-bold text-slate-600">عدد عمليات الخدمات</p>
              <p className="mt-1 text-2xl font-black text-slate-900 tabular-nums">
                {serviceReport.filteredRows.length}
                <span className="text-xs font-semibold text-slate-500 mr-1.5">
                  (إجمالي الكمية: {serviceReport.filteredServiceQty})
                </span>
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                يشمل أصناف الخدمة وأصناف service / install القديمة تلقائياً
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-4 py-3.5">
              <p className="text-xs font-bold text-emerald-900">مبيعات البضاعة والمنتجات (للمقارنة)</p>
              <p className="mt-1 text-2xl font-black text-emerald-950 tabular-nums">
                {formatOMR(serviceReport.totalGoodsRevenue)}
              </p>
              <p className="mt-1 text-[11px] text-emerald-700">
                أصناف البضاعة المستثناة من مدخولات الخدمات
              </p>
            </div>
          </div>

          {(() => {
            const selCount = countSelected('services', serviceReport.filteredRows, (r) => r.id);
            const selTotal = serviceReport.filteredRows
              .filter((r) => isRowSelected('services', r.id))
              .reduce((s, r) => s + r.total, 0);
            return (
              <>
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-end gap-2.5">
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      بحث في الخدمات / العميل / رقم الفاتورة
                    </label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                      <input
                        type="text"
                        value={serviceSearch}
                        onChange={(e) => setServiceSearch(e.target.value)}
                        placeholder="ابحث (مثلاً: service، install، تركيب، صيانة)..."
                        dir="auto"
                        className="w-full rounded-lg border border-slate-200 bg-slate-50 pr-8 pl-3 py-1.5 text-xs focus:bg-white focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">من تاريخ</label>
                    <input
                      type="date"
                      value={serviceFromDate}
                      onChange={(e) => setServiceFromDate(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">إلى تاريخ</label>
                    <input
                      type="date"
                      value={serviceToDate}
                      onChange={(e) => setServiceToDate(e.target.value)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleExportServicesExcel}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white min-h-[34px]"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    {selCount > 0 ? `تصدير المحدد (${selCount}) Excel` : 'تصدير Excel'}
                  </button>
                </div>

                {/* Top Services Summary */}
                {serviceReport.byServiceName.length > 0 && (
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <h4 className="text-xs font-extrabold text-slate-800 mb-2.5">
                      ملخص أعلى الخدمات دخلاً ({serviceReport.byServiceName.length} خدمة)
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {serviceReport.byServiceName.slice(0, 12).map((grp) => (
                        <div
                          key={grp.name}
                          className="flex items-center justify-between gap-2 rounded-lg border border-indigo-100 bg-indigo-50/40 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate">{grp.name}</p>
                            <p className="text-[11px] text-slate-500">التكرار: {grp.count}</p>
                          </div>
                          <strong className="font-mono text-sm font-black text-indigo-900 tabular-nums shrink-0">
                            {formatOMR(grp.total)}
                          </strong>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {renderSelectionBar('services', selCount, `الإجمالي المحدد: ${formatOMR(selTotal)}`)}

                {/* Detailed Service Operations Table */}
                <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
                  <table className="w-full text-right text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                        <th className="py-2.5 px-2 w-8 text-center">
                          <input
                            type="checkbox"
                            checked={
                              serviceReport.filteredRows.length > 0 &&
                              selCount === serviceReport.filteredRows.length
                            }
                            onChange={(e) =>
                              toggleAllSelect(
                                'services',
                                serviceReport.filteredRows.map((r) => r.id),
                                e.target.checked,
                              )
                            }
                            aria-label="تحديد جميع عمليات الخدمات"
                            className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                          />
                        </th>
                        <th className="py-2.5 px-3 font-bold">التاريخ</th>
                        <th className="py-2.5 px-3 font-bold">رقم المستند</th>
                        <th className="py-2.5 px-3 font-bold">المصدر</th>
                        <th className="py-2.5 px-3 font-bold">الخدمة</th>
                        <th className="py-2.5 px-3 font-bold">العميل</th>
                        <th className="py-2.5 px-3 font-bold text-center">الكمية</th>
                        <th className="py-2.5 px-3 font-bold text-center">السعر</th>
                        <th className="py-2.5 px-3 font-bold text-center">الإجمالي</th>
                        <th className="py-2.5 px-3 font-bold">الموظف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {serviceReport.filteredRows.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="py-8 text-center text-slate-400">
                            لا توجد عمليات خدمات مطابقة للفلاتر المحددة.
                          </td>
                        </tr>
                      ) : (
                        serviceReport.filteredRows.map((row) => {
                          const checked = isRowSelected('services', row.id);
                          return (
                            <tr
                              key={row.id}
                              className={checked ? 'bg-emerald-50/70' : 'hover:bg-indigo-50/30'}
                            >
                              <td className="py-2 px-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleRowSelect('services', row.id)}
                                  aria-label={`تحديد الخدمة ${row.serviceName}`}
                                  className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                                />
                              </td>
                              <td className="py-2 px-3 tabular-nums text-slate-600 whitespace-nowrap">
                                {row.dateLabel}
                              </td>
                              <td className="py-2 px-3 font-mono font-bold text-indigo-800 whitespace-nowrap">
                                {row.docCode}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                <span className="rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                                  {row.source}
                                </span>
                              </td>
                              <td className="py-2 px-3 font-bold text-slate-900">{row.serviceName}</td>
                              <td className="py-2 px-3 text-slate-700">{row.customerName}</td>
                              <td className="py-2 px-3 text-center font-mono tabular-nums">{row.qty}</td>
                              <td className="py-2 px-3 text-center font-mono tabular-nums">
                                {formatOMR(row.unitPrice)}
                              </td>
                              <td className="py-2 px-3 text-center font-mono font-black text-indigo-900 tabular-nums">
                                {formatOMR(row.total)}
                              </td>
                              <td className="py-2 px-3 text-slate-600">{row.staffName}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            );
          })()}
        </div>
      )}

      {subTab === 'customer_statement' && (
        <CustomerStatementReport
          customersLedger={customersLedger}
          invoices={invoices}
          receipts={receipts}
          returnsLedger={returnsLedger}
          tickets={tickets}
          quotations={quotations}
          orders={orders}
          dateWindow={dateWindow}
          selectedCustomerKey={statementCustomerKey}
          onSelectCustomerKey={setStatementCustomerKey}
          dualPartyIndex={dualPartyIndex}
          ownerSignature={ownerSignature || approvedStaffSignature}
          ownerName={ownerName}
          onOpenSupplierStatement={openSupplierStatement}
          onOpenVoucherPrint={(v) => setPrintableVoucher(v)}
          onNotify={onNotify}
        />
      )}

      {subTab === 'supplier_statement' && (
        <SupplierStatementReport
          suppliers={suppliers}
          purchases={purchases}
          expenses={expenses}
          returnsLedger={returnsLedger}
          dateWindow={dateWindow}
          selectedSupplierKey={statementSupplierKey}
          onSelectSupplierKey={setStatementSupplierKey}
          dualPartyIndex={dualPartyIndex}
          ownerSignature={ownerSignature || approvedStaffSignature}
          ownerName={ownerName}
          onOpenCustomerStatement={openCustomerStatement}
          onOpenVoucherPrint={(v) => setPrintableVoucher(v)}
          onNotify={onNotify}
        />
      )}

      <VoucherPrintModal
        voucher={printableVoucher}
        approvedStaffSignature={approvedStaffSignature}
        onClose={() => setPrintableVoucher(null)}
      />
    </div>
  );
};
