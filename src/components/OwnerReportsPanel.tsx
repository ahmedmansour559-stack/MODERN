import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Landmark,
  MessageCircle,
  Phone,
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
import { smartMatch } from '../lib/smartSearch';
import {
  formatOMR,
  formatShortDate,
  INVOICE_STATUS_LABELS,
  QUOTATION_STATUS_LABELS,
  TICKET_STATUS_LABELS,
  TREASURY_ACCOUNT_LABELS,
  type CustomerLedger,
  type CustomerReceiptRecord,
  type ExpenseRecord,
  type Invoice,
  type MaintenanceTicket,
  type OrderRecord,
  type Product,
  type PurchaseRecord,
  type Quotation,
  type ReturnRecord,
  type Supplier,
  type ToastTone,
  type TreasuryTransfer,
} from '../types';

interface OwnerReportsPanelProps {
  orders: OrderRecord[];
  tickets: MaintenanceTicket[];
  invoices: Invoice[];
  quotations: Quotation[];
  products: Product[];
  suppliers: Supplier[];
  customersLedger: CustomerLedger[];
  purchases: PurchaseRecord[];
  expenses: ExpenseRecord[];
  receipts: CustomerReceiptRecord[];
  returnsLedger: ReturnRecord[];
  transfers: TreasuryTransfer[];
  onNotify: (msg: string, tone?: ToastTone) => void;
}

type ReportTab =
  | 'overview'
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

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes('"') || str.includes(',') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function tsToDateStr(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '';
  return ts.toDate().toISOString().slice(0, 10);
}

export const OwnerReportsPanel: React.FC<OwnerReportsPanelProps> = ({
  orders,
  tickets,
  invoices,
  quotations,
  products,
  suppliers,
  customersLedger,
  purchases,
  expenses,
  receipts,
  returnsLedger,
  transfers,
  onNotify,
}) => {
  const productOptions = useMemo<EntityOption[]>(
    () =>
      products.map((p) => ({
        id: p.id,
        label: p.name,
        sublabel: `${p.brand} · متوفر: ${p.stockQty}`,
        badge: formatOMR(p.price),
        searchText: `${p.brand} ${p.specs || ''}`,
      })),
    [products],
  );

  const [subTab, setSubTab] = useState<ReportTab>('overview');
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [copiedAll, setCopiedAll] = useState(false);

  // Flexible Custom Report filters (by item, date range, qty, seller/technician)
  const [filterItem, setFilterItem] = useState('');
  const [filterActor, setFilterActor] = useState('');
  const [filterFromDate, setFilterFromDate] = useState('');
  const [filterToDate, setFilterToDate] = useState('');
  const [filterMinQty, setFilterMinQty] = useState('');

  // Debts & Receivables tab: search, sort, balance filter & strict 20-record pagination
  const DEBTS_PAGE_SIZE = 20;
  const [custDebtSearch, setCustDebtSearch] = useState('');
  const [custDebtSortBy, setCustDebtSortBy] = useState<'amount' | 'name' | 'status'>('amount');
  const [custDebtSortDir, setCustDebtSortDir] = useState<'asc' | 'desc'>('desc');
  const [custDebtFilter, setCustDebtFilter] = useState<'all' | 'debit' | 'credit' | 'zero'>('all');
  const [custDebtPage, setCustDebtPage] = useState(1);

  const [supDebtSearch, setSupDebtSearch] = useState('');
  const [supDebtSortBy, setSupDebtSortBy] = useState<'amount' | 'name' | 'status'>('amount');
  const [supDebtSortDir, setSupDebtSortDir] = useState<'asc' | 'desc'>('desc');
  const [supDebtFilter, setSupDebtFilter] = useState<'all' | 'credit' | 'debit' | 'zero'>('all');
  const [supDebtPage, setSupDebtPage] = useState(1);

  const toggleCustDebtSort = (field: 'amount' | 'name' | 'status') => {
    if (custDebtSortBy === field) {
      setCustDebtSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setCustDebtSortBy(field);
      setCustDebtSortDir(field === 'name' ? 'asc' : 'desc');
    }
    setCustDebtPage(1);
  };

  const toggleSupDebtSort = (field: 'amount' | 'name' | 'status') => {
    if (supDebtSortBy === field) {
      setSupDebtSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSupDebtSortBy(field);
      setSupDebtSortDir(field === 'name' ? 'asc' : 'desc');
    }
    setSupDebtPage(1);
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
    const totalExpenses = expenses.reduce((s, e) => s + (e.amount || 0), 0);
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

    const totalReceivables = customersLedger.reduce(
      (s, c) => s + Math.max(0, Number(c.openingBalance) || 0),
      0,
    );
    const totalPayables = suppliers.reduce(
      (s, sp) => s + Math.max(0, Number(sp.openingBalance) || 0),
      0,
    );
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
      if (custDebtFilter === 'debit' && netDebt <= 0.001) return false;
      if (custDebtFilter === 'credit' && netDebt >= -0.001) return false;
      if (custDebtFilter === 'zero' && Math.abs(netDebt) > 0.001) return false;
      if (!custDebtSearch.trim()) return true;
      return smartMatch(custDebtSearch, ledger.name, ledger.phone, ledger.company, netDebt);
    });

    const dir = custDebtSortDir === 'asc' ? 1 : -1;
    const statusRank = (bal: number) => (bal > 0.001 ? 2 : bal < -0.001 ? 1 : 0);
    return [...filtered].sort((a, b) => {
      if (custDebtSortBy === 'name') {
        return a.ledger.name.localeCompare(b.ledger.name, 'ar') * dir;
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
    [customerDebtRows, safeCustDebtPage],
  );
  const filteredCustDebtSum = useMemo(
    () => customerDebtRows.reduce((s, r) => s + r.netDebt, 0),
    [customerDebtRows],
  );

  // Live Supplier Payables (openingBalance + unpaid purchases) with sort, filter & 20-row pagination
  const supplierDebtRows = useMemo(() => {
    const entries = suppliers.map((sp) => {
      const spPurchases = purchases.filter(
        (p) =>
          p.supplierId === sp.id ||
          p.supplierName.trim().toLowerCase() === sp.name.trim().toLowerCase(),
      );
      const unpaid = spPurchases.reduce(
        (s, p) => s + ((Number(p.totalAmount) || 0) - (Number(p.paidAmount) || 0)),
        0,
      );
      return {
        supplier: sp,
        netPayable: (Number(sp.openingBalance) || 0) + unpaid,
      };
    });

    const filtered = entries.filter(({ supplier, netPayable }) => {
      if (supDebtFilter === 'credit' && netPayable <= 0.001) return false;
      if (supDebtFilter === 'debit' && netPayable >= -0.001) return false;
      if (supDebtFilter === 'zero' && Math.abs(netPayable) > 0.001) return false;
      if (!supDebtSearch.trim()) return true;
      return smartMatch(supDebtSearch, supplier.name, supplier.phone, supplier.company, netPayable);
    });

    const dir = supDebtSortDir === 'asc' ? 1 : -1;
    const statusRank = (bal: number) => (bal > 0.001 ? 2 : bal < -0.001 ? 1 : 0);
    return [...filtered].sort((a, b) => {
      if (supDebtSortBy === 'name') {
        return a.supplier.name.localeCompare(b.supplier.name, 'ar') * dir;
      }
      if (supDebtSortBy === 'status') {
        const diff = statusRank(a.netPayable) - statusRank(b.netPayable);
        if (diff !== 0) return diff * dir;
        return (Math.abs(a.netPayable) - Math.abs(b.netPayable)) * dir;
      }
      return (a.netPayable - b.netPayable) * dir;
    });
  }, [suppliers, purchases, supDebtFilter, supDebtSearch, supDebtSortBy, supDebtSortDir]);

  const supDebtTotalPages = Math.max(1, Math.ceil(supplierDebtRows.length / DEBTS_PAGE_SIZE));
  const safeSupDebtPage = Math.min(supDebtPage, supDebtTotalPages);
  const pagedSupplierDebts = useMemo(
    () =>
      supplierDebtRows.slice(
        (safeSupDebtPage - 1) * DEBTS_PAGE_SIZE,
        safeSupDebtPage * DEBTS_PAGE_SIZE,
      ),
    [supplierDebtRows, safeSupDebtPage],
  );
  const filteredSupDebtSum = useMemo(
    () => supplierDebtRows.reduce((s, r) => s + r.netPayable, 0),
    [supplierDebtRows],
  );

  const handleCopyAllNumbers = async () => {
    const uniquePhones = Array.from(
      new Set(
        filteredCustomers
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
      onNotify('تعذّر النسخ التلقائي، يمكنك تصدير ملف CSV بدلاً من ذلك', 'warning');
    }
  };

  const exportCsvFile = (filename: string, headers: string[], rows: (string | number)[][]) => {
    const csvContent =
      '\uFEFF' +
      [headers, ...rows]
        .map((row) => row.map(escapeCsvCell).join(','))
        .join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportCustomersCsv = () => {
    if (filteredCustomers.length === 0) {
      onNotify('لا توجد بيانات عملاء لتصديرها', 'warning');
      return;
    }
    exportCsvFile(
      `customers-marketing-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'الاسم',
        'رقم الهاتف',
        'المصدر',
        'عدد الطلبات',
        'إجمالي المشتريات (ر.ع.)',
        'تذاكر الصيانة',
        'الصيانة المسلّمة (ر.ع.)',
        'آخر تعامل',
      ],
      filteredCustomers.map((c) => [
        c.name,
        c.phone,
        c.hasOrder && c.hasTicket ? 'متجر وصيانة' : c.hasOrder ? 'متجر' : 'صيانة',
        c.ordersCount,
        c.ordersTotal.toFixed(2),
        c.ticketsCount,
        c.deliveredMaintenanceTotal.toFixed(2),
        formatShortDate(c.lastActivityTs),
      ]),
    );
    onNotify(`تم تصدير ${filteredCustomers.length} عميل إلى ملف CSV`, 'success');
  };

  const handleExportCustomCsv = () => {
    if (customRows.length === 0) {
      onNotify('لا توجد بيانات مطابقة للتصدير', 'warning');
      return;
    }
    exportCsvFile(
      `custom-report-${new Date().toISOString().slice(0, 10)}.csv`,
      ['التاريخ', 'المستند', 'المصدر', 'الصنف / الخدمة', 'الكمية', 'السعر', 'الإجمالي', 'البائع / الفني', 'العميل'],
      customRows.map((r) => [
        r.dateLabel,
        r.docCode,
        r.source,
        r.itemName,
        r.qty,
        r.unitPrice.toFixed(2),
        r.total.toFixed(2),
        r.actor,
        r.customer,
      ]),
    );
    onNotify(`تم تصدير ${customRows.length} سجل من التقرير المخصص`, 'success');
  };

  const tabs: { id: ReportTab; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'الأرباح والخسائر', icon: <BarChart3 className="h-3.5 w-3.5" /> },
    { id: 'sales', label: `المبيعات (${invoices.length})`, icon: <ShoppingBag className="h-3.5 w-3.5" /> },
    { id: 'purchases', label: `المشتريات (${purchases.length})`, icon: <Truck className="h-3.5 w-3.5" /> },
    { id: 'expenses', label: `المصروفات (${expenses.length})`, icon: <Receipt className="h-3.5 w-3.5" /> },
    { id: 'debts', label: 'المديونيات والديون', icon: <Wallet className="h-3.5 w-3.5" /> },
    { id: 'maintenance', label: `الصيانة (${tickets.length})`, icon: <Wrench className="h-3.5 w-3.5" /> },
    { id: 'quotations', label: `عروض الأسعار (${quotations.length})`, icon: <FileSpreadsheet className="h-3.5 w-3.5" /> },
    { id: 'custom', label: 'تقرير مخصص', icon: <Filter className="h-3.5 w-3.5" /> },
    { id: 'marketing', label: `العملاء (${financial.customers.length})`, icon: <Users className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="font-formal space-y-4">
      {/* Header & Sub-tabs */}
      <div className="flex flex-col gap-2.5">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2 leading-snug">
            <BarChart3 className="h-5 w-5 text-sky-600 shrink-0" />
            مركز التقارير المالية والأرباح والخسائر (الإجمالي العام)
          </h2>
          <p className="mt-0.5 text-[12.5px] font-medium text-slate-600 leading-relaxed">
            حساب تلقائي للأرباح والخسائر بخصم التكلفة والمصروفات والمرتجعات، مع تقارير منفصلة لكل قسم وتقرير مخصص بالصنف والتاريخ والكمية والبائع/الفني.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1.5">
          {tabs.map((tb) => (
            <button
              key={tb.id}
              type="button"
              onClick={() => setSubTab(tb.id)}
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
      </div>

      {/* 1. OVERVIEW / PROFIT & LOSS */}
      {subTab === 'overview' && (
        <div className="space-y-4">
          {/* Primary Profit & Loss KPI Strip (~10% more compact boxes + crisp readable text) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div
              className={`rounded-xl px-4 py-3.5 text-white shadow-sm flex flex-col justify-between ${
                financial.netProfit >= 0
                  ? 'bg-gradient-to-br from-emerald-700 via-emerald-600 to-teal-700'
                  : 'bg-gradient-to-br from-rose-700 via-rose-600 to-red-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-white">
                <span className="text-[13px] font-bold leading-snug">
                  {financial.netProfit >= 0 ? 'صافي الربح' : 'صافي الخسارة'}
                </span>
                {financial.netProfit >= 0 ? (
                  <TrendingUp className="h-4 w-4 shrink-0 text-white/95" />
                ) : (
                  <TrendingDown className="h-4 w-4 shrink-0 text-white/95" />
                )}
              </div>
              <p className="mt-1.5 text-[19px] sm:text-[21px] font-extrabold tabular-nums tracking-tight whitespace-nowrap">
                {formatOMR(financial.netProfit)}
              </p>
              <p className="mt-1 text-[11.5px] font-medium text-white/95 leading-snug">
                المبيعات الصافية − التكلفة − المصروفات
              </p>
            </div>

            <div className="rounded-xl bg-gradient-to-br from-slate-900 via-sky-950 to-sky-900 px-4 py-3.5 text-white shadow-sm flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-sky-100">
                <span className="text-[13px] font-bold leading-snug">صافي الإيرادات والمبيعات</span>
                <ShoppingBag className="h-4 w-4 shrink-0 text-sky-200" />
              </div>
              <p className="mt-1.5 text-[19px] sm:text-[21px] font-extrabold tabular-nums tracking-tight whitespace-nowrap">
                {formatOMR(financial.netSalesRevenue)}
              </p>
              <p className="mt-1 text-[11.5px] font-medium text-sky-100/95 tabular-nums leading-snug">
                بعد خصم مرتجعات المبيعات ({formatOMR(financial.salesReturnsTotal)})
              </p>
            </div>

            <div className="rounded-xl bg-gradient-to-br from-amber-50/90 to-white border border-amber-200/90 px-4 py-3.5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-amber-950">
                <span className="text-[13px] font-bold leading-snug">تكلفة البضاعة وقطع الغيار</span>
                <Truck className="h-4 w-4 shrink-0 text-amber-700" />
              </div>
              <p className="mt-1.5 text-[19px] sm:text-[21px] font-extrabold text-slate-900 tabular-nums tracking-tight whitespace-nowrap">
                {formatOMR(financial.totalCogs)}
              </p>
              <p className="mt-1 text-[11.5px] font-semibold text-slate-700 tabular-nums leading-snug">
                مجمل الربح: <span className="text-amber-900 font-bold">{formatOMR(financial.grossProfit)}</span>
              </p>
            </div>

            <div className="rounded-xl bg-gradient-to-br from-rose-50/90 to-white border border-rose-200/90 px-4 py-3.5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2 text-rose-950">
                <span className="text-[13px] font-bold leading-snug">إجمالي المصروفات</span>
                <Receipt className="h-4 w-4 shrink-0 text-rose-700" />
              </div>
              <p className="mt-1.5 text-[19px] sm:text-[21px] font-extrabold text-slate-900 tabular-nums tracking-tight whitespace-nowrap">
                {formatOMR(financial.totalExpenses)}
              </p>
              <p className="mt-1 text-[11.5px] font-semibold text-slate-700 tabular-nums leading-snug">
                {expenses.length} بند مصروف مسجّل
              </p>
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

          {/* Income Statement Table */}
          <div className="rounded-xl bg-white border border-slate-200 p-4">
            <h3 className="text-sm font-extrabold text-slate-900 mb-2.5">
              قائمة الدخل المختصرة (الأرباح والخسائر)
            </h3>
            <div className="divide-y divide-slate-100 text-[13px]">
              <div className="py-2 flex items-center justify-between gap-3">
                <span className="font-medium text-slate-700">إجمالي إيرادات المبيعات والفواتير والصيانة المسلّمة</span>
                <span className="font-bold text-slate-900 tabular-nums whitespace-nowrap">{formatOMR(financial.totalRevenue)}</span>
              </div>
              <div className="py-2 flex items-center justify-between gap-3">
                <span className="font-medium text-slate-700">(-) مرتجعات المبيعات</span>
                <span className="font-bold text-rose-700 tabular-nums whitespace-nowrap">-{formatOMR(financial.salesReturnsTotal)}</span>
              </div>
              <div className="py-2 flex items-center justify-between gap-3">
                <span className="font-medium text-slate-700">(-) تكلفة البضاعة المباعة وقطع الغيار</span>
                <span className="font-bold text-amber-800 tabular-nums whitespace-nowrap">-{formatOMR(financial.totalCogs)}</span>
              </div>
              <div className="py-2 flex items-center justify-between gap-3 bg-slate-50 px-2.5 rounded-lg font-bold">
                <span className="text-slate-900">مجمل الربح (Gross Profit)</span>
                <span className="text-slate-950 tabular-nums whitespace-nowrap">{formatOMR(financial.grossProfit)}</span>
              </div>
              <div className="py-2 flex items-center justify-between gap-3">
                <span className="font-medium text-slate-700">(-) المصروفات التشغيلية والإدارية</span>
                <span className="font-bold text-rose-700 tabular-nums whitespace-nowrap">-{formatOMR(financial.totalExpenses)}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-3 text-sm font-extrabold">
                <span className={financial.netProfit >= 0 ? 'text-emerald-900' : 'text-rose-900'}>
                  {financial.netProfit >= 0 ? 'صافي الربح النهائي' : 'صافي الخسارة'}
                </span>
                <span
                  className={`tabular-nums whitespace-nowrap ${
                    financial.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {formatOMR(financial.netProfit)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. SALES REPORT */}
      {subTab === 'sales' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              تقرير فواتير المبيعات ({invoices.length})
            </h3>
            <span className="text-xs font-bold text-emerald-700 tabular-nums">
              إجمالي الفواتير: {formatOMR(financial.allInvoicesTotal)}
            </span>
          </div>
          {invoices.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">لا توجد فواتير مسجّلة بعد.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-2 text-start">رقم الفاتورة</th>
                    <th className="py-2.5 px-2 text-start">العميل</th>
                    <th className="py-2.5 px-2 text-start">المُصدر / الفني</th>
                    <th className="py-2.5 px-2 text-start">الحساب</th>
                    <th className="py-2.5 px-2 text-start">الحالة</th>
                    <th className="py-2.5 px-2 text-center">مرات الطباعة</th>
                    <th className="py-2.5 px-2 text-end">الإجمالي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-2 font-mono font-bold text-sky-700">{inv.invoiceCode}</td>
                      <td className="py-2.5 px-2 font-medium text-slate-900">{inv.customerName}</td>
                      <td className="py-2.5 px-2 text-slate-600">{inv.staffSignedName || inv.createdByName}</td>
                      <td className="py-2.5 px-2 text-slate-600">
                        {inv.paymentAccount ? TREASURY_ACCOUNT_LABELS[inv.paymentAccount].ar : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-slate-700">{INVOICE_STATUS_LABELS[inv.status]}</td>
                      <td className="py-2.5 px-2 text-center text-slate-600 tabular-nums">
                        {inv.printCount || 0}
                        {inv.lastPrintedBy ? ` (${inv.lastPrintedBy})` : ''}
                      </td>
                      <td className="py-2.5 px-2 text-end font-bold text-slate-900 tabular-nums">
                        {formatOMR(inv.totalAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 3. PURCHASES REPORT */}
      {subTab === 'purchases' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              تقرير فواتير المشتريات ({purchases.length})
            </h3>
            <span className="text-xs font-bold text-amber-700 tabular-nums">
              إجمالي المشتريات: {formatOMR(financial.totalPurchases)}
            </span>
          </div>
          {purchases.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">لا توجد فواتير شراء مسجّلة بعد.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-2 text-start">رقم الفاتورة</th>
                    <th className="py-2.5 px-2 text-start">المورد</th>
                    <th className="py-2.5 px-2 text-start">الأصناف</th>
                    <th className="py-2.5 px-2 text-start">حساب السداد</th>
                    <th className="py-2.5 px-2 text-end">الإجمالي</th>
                    <th className="py-2.5 px-2 text-end">المدفوع</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {purchases.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-2 font-mono font-bold text-sky-700">{p.purchaseCode}</td>
                      <td className="py-2.5 px-2 font-medium text-slate-900">{p.supplierName}</td>
                      <td className="py-2.5 px-2 text-slate-600">
                        {p.items.map((it) => `${it.name} ×${it.qty}`).join('، ')}
                      </td>
                      <td className="py-2.5 px-2 text-slate-600">{TREASURY_ACCOUNT_LABELS[p.paymentAccount].ar}</td>
                      <td className="py-2.5 px-2 text-end font-bold tabular-nums">{formatOMR(p.totalAmount)}</td>
                      <td className="py-2.5 px-2 text-end font-semibold text-emerald-700 tabular-nums">
                        {formatOMR(p.paidAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 4. EXPENSES REPORT */}
      {subTab === 'expenses' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              تقرير المصروفات ({expenses.length})
            </h3>
            <span className="text-xs font-bold text-rose-700 tabular-nums">
              الإجمالي: {formatOMR(financial.totalExpenses)}
            </span>
          </div>
          {expenses.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">لا توجد مصروفات مسجّلة بعد.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-2 text-start">البيان</th>
                    <th className="py-2.5 px-2 text-start">التصنيف</th>
                    <th className="py-2.5 px-2 text-start">الحساب المخصوم منه</th>
                    <th className="py-2.5 px-2 text-start">التاريخ</th>
                    <th className="py-2.5 px-2 text-end">المبلغ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {expenses.map((ex) => (
                    <tr key={ex.id}>
                      <td className="py-2.5 px-2 font-bold text-slate-900">{ex.title}</td>
                      <td className="py-2.5 px-2 text-slate-600">{ex.category}</td>
                      <td className="py-2.5 px-2 text-slate-600">{TREASURY_ACCOUNT_LABELS[ex.paymentAccount].ar}</td>
                      <td className="py-2.5 px-2 text-slate-400">{formatShortDate(ex.createdAt)}</td>
                      <td className="py-2.5 px-2 text-end font-bold text-rose-700 tabular-nums">
                        {formatOMR(ex.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 5. DEBTS & RECEIVABLES (Search + Sort + Filter + Max 20 Records / Page) */}
      {subTab === 'debts' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Customer Receivables */}
          <div className="rounded-xl bg-white border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-emerald-900">
                مديونية العملاء (لصالح المركز · {customerDebtRows.length})
              </h3>
              <span className="text-xs font-extrabold text-emerald-700 tabular-nums whitespace-nowrap">
                {formatOMR(filteredCustDebtSum)}
              </span>
            </div>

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
                  <option value="all">كل الحالات</option>
                  <option value="debit">عليه (مدين)</option>
                  <option value="credit">له (دائن)</option>
                  <option value="zero">خالص (0)</option>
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
              <div className="divide-y divide-slate-100 text-xs">
                {pagedCustomerDebts.map(({ ledger: c, netDebt }) => {
                  const statusLbl =
                    netDebt > 0.001 ? 'مدين (عليه)' : netDebt < -0.001 ? 'دائن (له)' : 'خالص';
                  const statusTone =
                    netDebt > 0.001
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : netDebt < -0.001
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-50 text-slate-600 border-slate-200';
                  return (
                    <div key={c.id} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">{c.name}</p>
                        {c.phone && (
                          <p className="text-[11px] text-slate-500 tabular-nums" dir="ltr">
                            {c.phone}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${statusTone}`}>
                          {statusLbl}
                        </span>
                        <span
                          className={`font-extrabold tabular-nums whitespace-nowrap ${
                            netDebt > 0.001
                              ? 'text-rose-700'
                              : netDebt < -0.001
                                ? 'text-emerald-700'
                                : 'text-slate-600'
                          }`}
                        >
                          {formatOMR(Math.abs(netDebt))}
                        </span>
                      </div>
                    </div>
                  );
                })}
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
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-rose-900">
                ديون الموردين (مستحقة علينا · {supplierDebtRows.length})
              </h3>
              <span className="text-xs font-extrabold text-rose-700 tabular-nums whitespace-nowrap">
                {formatOMR(filteredSupDebtSum)}
              </span>
            </div>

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
                  <option value="all">كل الحالات</option>
                  <option value="credit">له (مستحق للمورد)</option>
                  <option value="debit">لنا عنده</option>
                  <option value="zero">خالص (0)</option>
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
              <div className="divide-y divide-slate-100 text-xs">
                {pagedSupplierDebts.map(({ supplier: s, netPayable }) => {
                  const statusLbl =
                    netPayable > 0.001 ? 'دائن (له)' : netPayable < -0.001 ? 'مدين (لنا)' : 'خالص';
                  const statusTone =
                    netPayable > 0.001
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : netPayable < -0.001
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-50 text-slate-600 border-slate-200';
                  return (
                    <div key={s.id} className="py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">{s.name}</p>
                        {s.phone && (
                          <p className="text-[11px] text-slate-500 tabular-nums" dir="ltr">
                            {s.phone}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${statusTone}`}>
                          {statusLbl}
                        </span>
                        <span
                          className={`font-extrabold tabular-nums whitespace-nowrap ${
                            netPayable > 0.001
                              ? 'text-rose-700'
                              : netPayable < -0.001
                                ? 'text-emerald-700'
                                : 'text-slate-600'
                          }`}
                        >
                          {formatOMR(Math.abs(netPayable))}
                        </span>
                      </div>
                    </div>
                  );
                })}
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
      )}

      {/* 6. SEPARATE MAINTENANCE REPORT WITH SPARE PARTS */}
      {subTab === 'maintenance' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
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
          </div>

          {tickets.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">لا توجد تذاكر صيانة بعد.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-2 text-start">التذكرة</th>
                    <th className="py-2.5 px-2 text-start">العميل</th>
                    <th className="py-2.5 px-2 text-start">الجهاز</th>
                    <th className="py-2.5 px-2 text-start">الفني</th>
                    <th className="py-2.5 px-2 text-start">قطع الغيار</th>
                    <th className="py-2.5 px-2 text-start">الحالة</th>
                    <th className="py-2.5 px-2 text-end">المبلغ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tickets.map((t) => (
                    <tr key={t.id}>
                      <td className="py-2.5 px-2 font-mono font-bold text-sky-700">{t.ticketCode}</td>
                      <td className="py-2.5 px-2 font-medium text-slate-900">{t.customerName}</td>
                      <td className="py-2.5 px-2 text-slate-600">{t.deviceType} {t.deviceBrand}</td>
                      <td className="py-2.5 px-2 text-slate-600">{t.assignedTechName || '—'}</td>
                      <td className="py-2.5 px-2 text-slate-600">
                        {t.partsUsed && t.partsUsed.length > 0
                          ? t.partsUsed.map((p) => `${p.name} ×${p.qty}`).join('، ')
                          : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-slate-700">{TICKET_STATUS_LABELS[t.status]}</td>
                      <td className="py-2.5 px-2 text-end font-bold tabular-nums">
                        {formatOMR(t.quoteAmount || 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 7. QUOTATIONS REPORT */}
      {subTab === 'quotations' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <FileText className="h-4 w-4 text-emerald-600" />
              تقرير عروض الأسعار ({quotations.length})
            </h3>
            <span className="text-xs font-bold text-emerald-700 tabular-nums">
              إجمالي القيمة: {formatOMR(financial.quotationsTotal)} · المحوّلة لفواتير: {financial.convertedQuotationsCount}
            </span>
          </div>
          {quotations.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">لا توجد عروض أسعار بعد.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 px-2 text-start">رقم العرض</th>
                    <th className="py-2.5 px-2 text-start">العميل</th>
                    <th className="py-2.5 px-2 text-start">المُصدر</th>
                    <th className="py-2.5 px-2 text-start">الحالة</th>
                    <th className="py-2.5 px-2 text-center">الطباعة</th>
                    <th className="py-2.5 px-2 text-end">المبلغ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {quotations.map((q) => (
                    <tr key={q.id}>
                      <td className="py-2.5 px-2 font-mono font-bold text-emerald-700">{q.quotationCode}</td>
                      <td className="py-2.5 px-2 font-medium text-slate-900">{q.customerName}</td>
                      <td className="py-2.5 px-2 text-slate-600">{q.createdByName}</td>
                      <td className="py-2.5 px-2 text-slate-700">{QUOTATION_STATUS_LABELS[q.status]}</td>
                      <td className="py-2.5 px-2 text-center text-slate-600 tabular-nums">
                        {q.printCount || 0} {q.lastPrintedBy ? `(${q.lastPrintedBy})` : ''}
                      </td>
                      <td className="py-2.5 px-2 text-end font-bold tabular-nums">
                        {formatOMR(q.totalAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 8. FLEXIBLE CUSTOM FILTER REPORT */}
      {subTab === 'custom' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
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
              onClick={handleExportCustomCsv}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 min-h-[38px]"
            >
              <Download className="h-3.5 w-3.5" />
              تصدير التقرير Excel / CSV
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

          {customRows.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">لا توجد نتائج مطابقة للفلاتر المحددة.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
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
                  {customRows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 px-2 text-slate-500 whitespace-nowrap">{r.dateLabel}</td>
                      <td className="py-2.5 px-2 font-mono font-bold text-sky-700">{r.docCode}</td>
                      <td className="py-2.5 px-2 text-slate-600">{r.source}</td>
                      <td className="py-2.5 px-2 font-medium text-slate-900">{r.itemName}</td>
                      <td className="py-2.5 px-2 text-center font-bold tabular-nums">{r.qty}</td>
                      <td className="py-2.5 px-2 text-slate-700">{r.actor}</td>
                      <td className="py-2.5 px-2 text-slate-600">{r.customer}</td>
                      <td className="py-2.5 px-2 text-end font-bold tabular-nums">{formatOMR(r.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 9. MARKETING CUSTOMERS DIRECTORY */}
      {subTab === 'marketing' && (
        <div className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4">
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
                    نسخ الأرقام
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleExportCustomersCsv}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-sky-600 to-cyan-600 px-3.5 py-2 text-xs font-semibold text-white hover:from-sky-700 hover:to-cyan-700 min-h-[40px]"
              >
                <Download className="h-3.5 w-3.5" />
                تصدير CSV (Excel)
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

          {filteredCustomers.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              لا توجد بيانات عملاء مطابقة للبحث حالياً.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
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
                    return (
                      <tr key={c.key} className="hover:bg-slate-50/70">
                        <td className="py-3 px-2 font-bold text-slate-900 whitespace-nowrap">
                          {c.name}
                        </td>
                        <td className="py-3 px-2 font-mono font-semibold text-sky-800 whitespace-nowrap" dir="ltr">
                          {c.phone || '—'}
                        </td>
                        <td className="py-3 px-2 text-slate-700 tabular-nums whitespace-nowrap">
                          {c.ordersCount > 0 ? `${c.ordersCount} · ${formatOMR(c.ordersTotal)}` : '—'}
                        </td>
                        <td className="py-3 px-2 text-slate-700 tabular-nums whitespace-nowrap">
                          {c.ticketsCount > 0 ? `${c.ticketsCount} · ${formatOMR(c.deliveredMaintenanceTotal)}` : '—'}
                        </td>
                        <td className="py-3 px-2 text-slate-400 whitespace-nowrap">
                          {formatShortDate(c.lastActivityTs)}
                        </td>
                        <td className="py-3 px-2 whitespace-nowrap">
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
        </div>
      )}
    </div>
  );
};
