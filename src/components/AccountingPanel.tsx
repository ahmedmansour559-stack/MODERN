import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Building2,
  ChevronLeft,
  ChevronRight,
  Coins,
  Download,
  Landmark,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
  Truck,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  downloadExcelTemplate,
  loadExcelWorkbook,
  type ImportedPartyRow,
  type LoadedExcelWorkbook,
} from '../lib/excelUtils';
import { smartMatch } from '../lib/smartSearch';
import {
  ExcelImportModal,
  type BulkImportProgressCb,
  type BulkSaveResult,
} from './ExcelImportModal';
import { SearchableEntitySelect, type EntityOption } from './SearchableEntitySelect';
import {
  formatOMR,
  formatShortDate,
  generateCode,
  TREASURY_ACCOUNT_LABELS,
  type CustomerLedger,
  type CustomerReceiptRecord,
  type ExpenseRecord,
  type Invoice,
  type Product,
  type PurchaseRecord,
  type ReturnRecord,
  type Supplier,
  type TreasuryAccount,
  type TreasuryTransfer,
} from '../types';

type AccSubTab = 'suppliers' | 'expenses' | 'receipts' | 'receivables' | 'returns' | 'treasury';

interface AccountingPanelProps {
  canManageSuppliers: boolean;
  canManageAccounting: boolean;
  canDeleteRecords?: boolean;
  canViewTotals?: boolean;
  showSummaries?: boolean;
  isOwner: boolean;
  actorUid: string;
  actorName: string;
  products: Product[];
  invoices: Invoice[];
  suppliers: Supplier[];
  customersLedger: CustomerLedger[];
  purchases: PurchaseRecord[];
  expenses: ExpenseRecord[];
  receipts: CustomerReceiptRecord[];
  returnsLedger: ReturnRecord[];
  transfers: TreasuryTransfer[];
  onAddSupplier: (
    data: Omit<Supplier, 'id' | 'createdAt' | 'updatedAt'>,
    options?: { silent?: boolean },
  ) => Promise<void>;
  onDeleteSupplier: (id: string) => Promise<void>;
  onAddCustomerLedger: (
    data: Omit<CustomerLedger, 'id' | 'createdAt' | 'updatedAt'>,
    options?: { silent?: boolean },
  ) => Promise<void>;
  onBulkImportParties?: (
    kind: 'customers' | 'suppliers',
    items: Omit<CustomerLedger, 'id' | 'createdAt' | 'updatedAt'>[],
    onProgress?: (savedSoFar: number, total: number) => void,
  ) => Promise<{ saved: number; failed: number; firstError?: string }>;
  onDeleteCustomerLedger: (id: string) => Promise<void>;
  onRecordPurchase?: (data: Omit<PurchaseRecord, 'id' | 'createdAt'>) => Promise<void>;
  onDeletePurchase?: (id: string) => Promise<void>;
  onRecordExpense: (data: Omit<ExpenseRecord, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteExpense: (id: string) => Promise<void>;
  onRecordReceipt: (data: Omit<CustomerReceiptRecord, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteReceipt?: (id: string) => Promise<void>;
  onRecordReturn: (data: Omit<ReturnRecord, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteReturn?: (id: string) => Promise<void>;
  onRecordTransfer: (data: Omit<TreasuryTransfer, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteTransfer?: (id: string) => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

const EXPENSE_CATEGORIES = [
  'إيجار المحل',
  'رواتب ومكافآت',
  'كهرباء ومياه وإنترنت',
  'أدوات ومستلزمات صيانة',
  'توصيل وشحن',
  'تسويق وإعلانات',
  'مصروفات إدارية أخرى',
];

export function computeTreasuryBalances(params: {
  invoices: Invoice[];
  purchases: PurchaseRecord[];
  expenses: ExpenseRecord[];
  receipts: CustomerReceiptRecord[];
  returnsLedger: ReturnRecord[];
  transfers: TreasuryTransfer[];
}): Record<TreasuryAccount, number> {
  const balances: Record<TreasuryAccount, number> = {
    cash: 0,
    bank_muscat: 0,
    oman_arab_bank: 0,
  };

  // Paid invoices credit treasury
  params.invoices.forEach((inv) => {
    if (inv.status === 'paid') {
      const acc: TreasuryAccount =
        inv.paymentAccount ||
        (inv.paymentMethod === 'cash' || inv.paymentMethod === 'cod' ? 'cash' : 'bank_muscat');
      balances[acc] += Number(inv.totalAmount) || 0;
    }
  });

  // Customer receipts credit treasury
  params.receipts.forEach((r) => {
    balances[r.paymentAccount || 'cash'] += Number(r.amount) || 0;
  });

  // Purchases paid deduct treasury
  params.purchases.forEach((p) => {
    balances[p.paymentAccount || 'cash'] -= Number(p.paidAmount) || 0;
  });

  // Expenses deduct treasury
  params.expenses.forEach((e) => {
    balances[e.paymentAccount || 'cash'] -= Number(e.amount) || 0;
  });

  // Returns adjust treasury
  params.returnsLedger.forEach((ret) => {
    const acc = ret.paymentAccount || 'cash';
    if (ret.returnType === 'sales') {
      balances[acc] -= Number(ret.totalAmount) || 0;
    } else {
      balances[acc] += Number(ret.totalAmount) || 0;
    }
  });

  // Inter-account transfers
  params.transfers.forEach((tr) => {
    const amt = Number(tr.amount) || 0;
    balances[tr.fromAccount] -= amt;
    balances[tr.toAccount] += amt;
  });

  return balances;
}

export const AccountingPanel: React.FC<AccountingPanelProps> = ({
  canManageSuppliers,
  canManageAccounting,
  canDeleteRecords = false,
  canViewTotals,
  showSummaries = true,
  isOwner,
  actorUid,
  actorName,
  products,
  invoices,
  suppliers,
  customersLedger,
  purchases,
  expenses,
  receipts,
  returnsLedger,
  transfers,
  onAddSupplier,
  onDeleteSupplier,
  onAddCustomerLedger,
  onBulkImportParties,
  onDeleteCustomerLedger,
  onRecordExpense,
  onDeleteExpense,
  onRecordReceipt,
  onDeleteReceipt,
  onRecordReturn,
  onDeleteReturn,
  onRecordTransfer,
  onDeleteTransfer,
  onToast,
}) => {
  const allowDelete = isOwner || canDeleteRecords;
  const allowSummaries = (canViewTotals ?? isOwner) && showSummaries;
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<AccSubTab>(
    canManageAccounting ? 'treasury' : 'suppliers',
  );

  const supplierOptions = useMemo<EntityOption[]>(
    () =>
      suppliers.map((s) => ({
        id: s.id,
        label: s.name,
        sublabel: [s.phone, s.company].filter(Boolean).join(' · ') || undefined,
        searchText: `${s.phone || ''} ${s.company || ''}`,
      })),
    [suppliers],
  );

  const customerOptions = useMemo<EntityOption[]>(
    () =>
      customersLedger.map((c) => ({
        id: c.id,
        label: c.name,
        sublabel: [c.phone, c.company].filter(Boolean).join(' · ') || undefined,
        searchText: `${c.phone || ''} ${c.company || ''} ${c.address || ''}`,
      })),
    [customersLedger],
  );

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

  // Supplier form
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supCompany, setSupCompany] = useState('');
  const [supBalance, setSupBalance] = useState('0');
  const supExcelRef = useRef<HTMLInputElement | null>(null);
  const [partyImportState, setPartyImportState] = useState<{
    kind: 'customers' | 'suppliers';
    workbook: LoadedExcelWorkbook;
  } | null>(null);

  // Sorting, status filtering & 20-row pagination for Receivables, Debts (Suppliers), and Receipts
  const PAGE_SIZE = 20;
  const [supSearch, setSupSearch] = useState('');
  const [supSortBy, setSupSortBy] = useState<'name' | 'amount' | 'status'>('amount');
  const [supSortDir, setSupSortDir] = useState<'asc' | 'desc'>('desc');
  const [supStatusFilter, setSupStatusFilter] = useState<'all' | 'credit' | 'debit' | 'zero'>('all');
  const [supPage, setSupPage] = useState(1);

  const [custSearch, setCustSearch] = useState('');
  const [custSortBy, setCustSortBy] = useState<'name' | 'amount' | 'status'>('amount');
  const [custSortDir, setCustSortDir] = useState<'asc' | 'desc'>('desc');
  const [custStatusFilter, setCustStatusFilter] = useState<'all' | 'debit' | 'credit' | 'zero'>('all');
  const [custPage, setCustPage] = useState(1);

  const [recSortBy, setRecSortBy] = useState<'date' | 'name' | 'amount'>('date');
  const [recSortDir, setRecSortDir] = useState<'asc' | 'desc'>('desc');
  const [recPage, setRecPage] = useState(1);

  // Quick inline Receipt Voucher linked directly from a Receivables row
  const [quickRecCustomerId, setQuickRecCustomerId] = useState<string | null>(null);
  const [quickRecAmount, setQuickRecAmount] = useState('');
  const [quickRecAccount, setQuickRecAccount] = useState<TreasuryAccount>('cash');
  const [quickRecRefInvoice, setQuickRecRefInvoice] = useState('');
  const [quickRecNotes, setQuickRecNotes] = useState('');

  const toggleSupSort = (field: 'name' | 'amount' | 'status') => {
    if (supSortBy === field) {
      setSupSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSupSortBy(field);
      setSupSortDir(field === 'name' ? 'asc' : 'desc');
    }
    setSupPage(1);
  };

  const toggleCustSort = (field: 'name' | 'amount' | 'status') => {
    if (custSortBy === field) {
      setCustSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setCustSortBy(field);
      setCustSortDir(field === 'name' ? 'asc' : 'desc');
    }
    setCustPage(1);
  };

  const toggleRecSort = (field: 'date' | 'name' | 'amount') => {
    if (recSortBy === field) {
      setRecSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setRecSortBy(field);
      setRecSortDir(field === 'name' ? 'asc' : 'desc');
    }
    setRecPage(1);
  };

  // Expense form & filter
  const [expCategory, setExpCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expAccount, setExpAccount] = useState<TreasuryAccount>('cash');
  const [expNotes, setExpNotes] = useState('');
  const [expSearch, setExpSearch] = useState('');
  const [expAccountFilter, setExpAccountFilter] = useState<'all' | TreasuryAccount>('all');

  // Customer ledger & Receipt form & filter
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custCompany, setCustCompany] = useState('');
  const [custOpening, setCustOpening] = useState('0');
  const custExcelRef = useRef<HTMLInputElement | null>(null);

  const [recCustomerId, setRecCustomerId] = useState('');
  const [recCustomerName, setRecCustomerName] = useState('');
  const [recCustomerPhone, setRecCustomerPhone] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recAccount, setRecAccount] = useState<TreasuryAccount>('cash');
  const [recRefInvoice, setRecRefInvoice] = useState('');
  const [recNotes, setRecNotes] = useState('');
  const [recSearch, setRecSearch] = useState('');
  const [recAccountFilter, setRecAccountFilter] = useState<'all' | TreasuryAccount>('all');

  // Returns form
  const [retType, setRetType] = useState<'sales' | 'purchase'>('sales');
  const [retParty, setRetParty] = useState('');
  const [retProductId, setRetProductId] = useState('');
  const [retItemName, setRetItemName] = useState('');
  const [retQty, setRetQty] = useState('1');
  const [retPrice, setRetPrice] = useState('0');
  const [retAccount, setRetAccount] = useState<TreasuryAccount>('cash');
  const [retReason, setRetReason] = useState('');

  // Treasury transfer form
  const [trFrom, setTrFrom] = useState<TreasuryAccount>('cash');
  const [trTo, setTrTo] = useState<TreasuryAccount>('bank_muscat');
  const [trAmount, setTrAmount] = useState('');
  const [trNotes, setTrNotes] = useState('');

  const [busy, setBusy] = useState(false);

  const balances = useMemo(
    () =>
      computeTreasuryBalances({
        invoices,
        purchases,
        expenses,
        receipts,
        returnsLedger,
        transfers,
      }),
    [invoices, purchases, expenses, receipts, returnsLedger, transfers],
  );

  // Compute live customer debt balances (match receipts by customerId first, then phone, then name)
  const customerBalances = useMemo(() => {
    const entries = customersLedger.map((c) => ({
      ledger: c,
      phoneKey: (c.phone || '').replace(/\D/g, ''),
      nameKey: c.name.trim().toLowerCase(),
      invoiced: 0,
      paidReceipts: 0,
      receiptCount: 0,
      netDebt: Number(c.openingBalance) || 0,
    }));

    const byId = new Map<string, (typeof entries)[number]>();
    const byPhone = new Map<string, (typeof entries)[number]>();
    const byName = new Map<string, (typeof entries)[number]>();
    entries.forEach((entry) => {
      byId.set(entry.ledger.id, entry);
      if (entry.phoneKey.length >= 6 && !byPhone.has(entry.phoneKey)) {
        byPhone.set(entry.phoneKey, entry);
      }
      if (entry.nameKey && !byName.has(entry.nameKey)) {
        byName.set(entry.nameKey, entry);
      }
    });

    const matchEntry = (id?: string, phone?: string, name?: string) => {
      if (id && byId.has(id)) return byId.get(id);
      const pKey = (phone || '').replace(/\D/g, '');
      if (pKey.length >= 6 && byPhone.has(pKey)) return byPhone.get(pKey);
      const nKey = (name || '').trim().toLowerCase();
      if (nKey && byName.has(nKey)) return byName.get(nKey);
      return undefined;
    };

    invoices.forEach((inv) => {
      if (inv.status === 'issued') {
        const entry = matchEntry(undefined, inv.customerPhone, inv.customerName);
        if (entry) {
          entry.invoiced += Number(inv.totalAmount) || 0;
          entry.netDebt += Number(inv.totalAmount) || 0;
        }
      }
    });

    receipts.forEach((r) => {
      const entry = matchEntry(r.customerId, r.customerPhone, r.customerName);
      if (entry) {
        entry.paidReceipts += Number(r.amount) || 0;
        entry.receiptCount += 1;
        entry.netDebt -= Number(r.amount) || 0;
      }
    });

    return entries.map(({ ledger, invoiced, paidReceipts, receiptCount, netDebt }) => ({
      ledger,
      invoiced,
      paidReceipts,
      receiptCount,
      netDebt: Number(netDebt.toFixed(3)),
    }));
  }, [customersLedger, invoices, receipts]);

  const selectedRecCustomerBalance = useMemo(() => {
    if (!recCustomerId && !recCustomerName.trim()) return null;
    return (
      customerBalances.find(
        (c) =>
          (recCustomerId && c.ledger.id === recCustomerId) ||
          c.ledger.name.trim().toLowerCase() === recCustomerName.trim().toLowerCase(),
      ) || null
    );
  }, [customerBalances, recCustomerId, recCustomerName]);

  const quickReceiptEntry = useMemo(() => {
    if (!quickRecCustomerId) return null;
    return customerBalances.find((c) => c.ledger.id === quickRecCustomerId) || null;
  }, [customerBalances, quickRecCustomerId]);

  // Compute live supplier payables
  const supplierBalances = useMemo(() => {
    return suppliers.map((s) => {
      const related = purchases.filter(
        (p) => p.supplierId === s.id || p.supplierName.trim() === s.name.trim(),
      );
      const totalBought = related.reduce((sum, p) => sum + (Number(p.totalAmount) || 0), 0);
      const totalPaid = related.reduce((sum, p) => sum + (Number(p.paidAmount) || 0), 0);
      const netPayable = (Number(s.openingBalance) || 0) + (totalBought - totalPaid);
      return { supplier: s, totalBought, totalPaid, netPayable };
    });
  }, [suppliers, purchases]);

  // Summary totals for Suppliers & Customers
  const suppliersSummary = useMemo(() => {
    let totalCredit = 0;
    let creditCount = 0;
    let totalDebit = 0;
    let debitCount = 0;
    let totalBoughtAll = 0;
    let netTotal = 0;
    supplierBalances.forEach(({ netPayable, totalBought }) => {
      totalBoughtAll += totalBought;
      netTotal += netPayable;
      if (netPayable > 0) {
        totalCredit += netPayable;
        creditCount += 1;
      } else if (netPayable < 0) {
        totalDebit += Math.abs(netPayable);
        debitCount += 1;
      }
    });
    return {
      count: supplierBalances.length,
      totalCredit,
      creditCount,
      totalDebit,
      debitCount,
      totalBoughtAll,
      netTotal,
    };
  }, [supplierBalances]);

  const customersSummary = useMemo(() => {
    let totalDebit = 0;
    let debitCount = 0;
    let totalCredit = 0;
    let creditCount = 0;
    let totalInvoicedAll = 0;
    let totalReceiptsAll = 0;
    let netTotal = 0;
    customerBalances.forEach(({ netDebt, invoiced, paidReceipts }) => {
      totalInvoicedAll += invoiced;
      totalReceiptsAll += paidReceipts;
      netTotal += netDebt;
      if (netDebt > 0) {
        totalDebit += netDebt;
        debitCount += 1;
      } else if (netDebt < 0) {
        totalCredit += Math.abs(netDebt);
        creditCount += 1;
      }
    });
    return {
      count: customerBalances.length,
      totalDebit,
      debitCount,
      totalCredit,
      creditCount,
      totalInvoicedAll,
      totalReceiptsAll,
      netTotal,
    };
  }, [customerBalances]);

  // Enrich customer options with live balance badge for Receipts dropdown
  const customerOptionsWithBalance = useMemo<EntityOption[]>(
    () =>
      customerBalances.map(({ ledger, netDebt }) => ({
        id: ledger.id,
        label: ledger.name,
        sublabel: [ledger.phone, ledger.company].filter(Boolean).join(' · ') || undefined,
        badge:
          netDebt > 0
            ? `مدين ${formatOMR(netDebt)}`
            : netDebt < 0
              ? `دائن ${formatOMR(Math.abs(netDebt))}`
              : 'متزن',
        searchText: `${ledger.phone || ''} ${ledger.company || ''} ${ledger.address || ''} ${ledger.notes || ''}`,
      })),
    [customerBalances],
  );

  // Filtered Expenses & Totals
  const filteredExpenses = useMemo(() => {
    return expenses.filter((exp) => {
      if (expAccountFilter !== 'all' && (exp.paymentAccount || 'cash') !== expAccountFilter) {
        return false;
      }
      return smartMatch(
        expSearch,
        exp.title,
        exp.category,
        exp.notes,
        exp.createdByName,
        TREASURY_ACCOUNT_LABELS[exp.paymentAccount || 'cash'].ar,
        exp.amount,
      );
    });
  }, [expenses, expSearch, expAccountFilter]);

  const expensesSummary = useMemo(() => {
    const byAcc: Record<TreasuryAccount, number> = {
      cash: 0,
      bank_muscat: 0,
      oman_arab_bank: 0,
    };
    let total = 0;
    expenses.forEach((e) => {
      const amt = Number(e.amount) || 0;
      total += amt;
      byAcc[e.paymentAccount || 'cash'] += amt;
    });
    const filteredTotal = filteredExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    return { total, filteredTotal, byAcc };
  }, [expenses, filteredExpenses]);

  // Filtered & Sorted Receipts (20 rows per page)
  const filteredReceipts = useMemo(() => {
    const filtered = receipts.filter((r) => {
      if (recAccountFilter !== 'all' && (r.paymentAccount || 'cash') !== recAccountFilter) {
        return false;
      }
      return smartMatch(
        recSearch,
        r.receiptCode,
        r.customerName,
        r.customerPhone,
        r.referenceInvoiceCode,
        r.notes,
        r.createdByName,
        TREASURY_ACCOUNT_LABELS[r.paymentAccount || 'cash'].ar,
        r.amount,
      );
    });
    const dir = recSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (recSortBy === 'name') {
        return a.customerName.localeCompare(b.customerName, 'ar') * dir;
      }
      if (recSortBy === 'amount') {
        return ((Number(a.amount) || 0) - (Number(b.amount) || 0)) * dir;
      }
      const getMs = (v: unknown) => {
        if (v && typeof v === 'object' && 'toMillis' in v && typeof (v as { toMillis: () => number }).toMillis === 'function') {
          return (v as { toMillis: () => number }).toMillis();
        }
        return 0;
      };
      return (getMs(a.createdAt) - getMs(b.createdAt)) * dir;
    });
  }, [receipts, recSearch, recAccountFilter, recSortBy, recSortDir]);

  const recTotalPages = Math.max(1, Math.ceil(filteredReceipts.length / PAGE_SIZE));
  const safeRecPage = Math.min(recPage, recTotalPages);
  const pagedReceipts = useMemo(
    () => filteredReceipts.slice((safeRecPage - 1) * PAGE_SIZE, safeRecPage * PAGE_SIZE),
    [filteredReceipts, safeRecPage],
  );

  const receiptsSummary = useMemo(() => {
    const byAcc: Record<TreasuryAccount, number> = {
      cash: 0,
      bank_muscat: 0,
      oman_arab_bank: 0,
    };
    let total = 0;
    receipts.forEach((r) => {
      const amt = Number(r.amount) || 0;
      total += amt;
      byAcc[r.paymentAccount || 'cash'] += amt;
    });
    const filteredTotal = filteredReceipts.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    return { total, filteredTotal, byAcc };
  }, [receipts, filteredReceipts]);

  const sortedSuppliers = useMemo(() => {
    const filtered = supplierBalances.filter(({ supplier, netPayable }) => {
      if (supStatusFilter === 'credit' && !(netPayable > 0)) return false;
      if (supStatusFilter === 'debit' && !(netPayable < 0)) return false;
      if (supStatusFilter === 'zero' && netPayable !== 0) return false;
      return smartMatch(
        supSearch,
        supplier.name,
        supplier.phone,
        supplier.company,
        supplier.notes,
        netPayable,
      );
    });
    const dir = supSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (supSortBy === 'name') {
        return a.supplier.name.localeCompare(b.supplier.name, 'ar') * dir;
      }
      if (supSortBy === 'amount') {
        return (a.netPayable - b.netPayable) * dir;
      }
      // status: credit (netPayable > 0) = 2, zero = 1, debit (netPayable < 0) = 0
      const rankA = a.netPayable > 0 ? 2 : a.netPayable < 0 ? 0 : 1;
      const rankB = b.netPayable > 0 ? 2 : b.netPayable < 0 ? 0 : 1;
      if (rankA !== rankB) return (rankA - rankB) * dir;
      return (Math.abs(b.netPayable) - Math.abs(a.netPayable)) * dir;
    });
  }, [supplierBalances, supSearch, supStatusFilter, supSortBy, supSortDir]);

  const supTotalPages = Math.max(1, Math.ceil(sortedSuppliers.length / PAGE_SIZE));
  const safeSupPage = Math.min(supPage, supTotalPages);
  const pagedSuppliers = useMemo(
    () => sortedSuppliers.slice((safeSupPage - 1) * PAGE_SIZE, safeSupPage * PAGE_SIZE),
    [sortedSuppliers, safeSupPage],
  );

  const sortedCustomers = useMemo(() => {
    const filtered = customerBalances.filter(({ ledger, netDebt }) => {
      if (custStatusFilter === 'debit' && !(netDebt > 0)) return false;
      if (custStatusFilter === 'credit' && !(netDebt < 0)) return false;
      if (custStatusFilter === 'zero' && netDebt !== 0) return false;
      return smartMatch(
        custSearch,
        ledger.name,
        ledger.phone,
        ledger.company,
        ledger.address,
        ledger.notes,
        netDebt,
      );
    });
    const dir = custSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (custSortBy === 'name') {
        return a.ledger.name.localeCompare(b.ledger.name, 'ar') * dir;
      }
      if (custSortBy === 'amount') {
        return (a.netDebt - b.netDebt) * dir;
      }
      // status: debit (netDebt > 0) = 2, zero = 1, credit (netDebt < 0) = 0
      const rankA = a.netDebt > 0 ? 2 : a.netDebt < 0 ? 0 : 1;
      const rankB = b.netDebt > 0 ? 2 : b.netDebt < 0 ? 0 : 1;
      if (rankA !== rankB) return (rankA - rankB) * dir;
      return (Math.abs(b.netDebt) - Math.abs(a.netDebt)) * dir;
    });
  }, [customerBalances, custSearch, custStatusFilter, custSortBy, custSortDir]);

  const custTotalPages = Math.max(1, Math.ceil(sortedCustomers.length / PAGE_SIZE));
  const safeCustPage = Math.min(custPage, custTotalPages);
  const pagedCustomers = useMemo(
    () => sortedCustomers.slice((safeCustPage - 1) * PAGE_SIZE, safeCustPage * PAGE_SIZE),
    [sortedCustomers, safeCustPage],
  );

  const handleImportParties = async (file: File, kind: 'customers' | 'suppliers') => {
    setBusy(true);
    try {
      const wb = await loadExcelWorkbook(file);
      if (wb.sheets.length === 0) {
        onToast('ملف الإكسل فارغ أو لا يحتوي على صفوف بيانات مقروءة.', 'warning');
        return;
      }
      setPartyImportState({ kind, workbook: wb });
    } catch {
      onToast('تعذر قراءة ملف إكسل. تأكد من حفظ الملف بصيغة xlsx أو xls أو csv.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPartyImport = async (
    rows: ImportedPartyRow[],
    onProgress: BulkImportProgressCb,
  ): Promise<BulkSaveResult> => {
    const kind = partyImportState?.kind ?? 'customers';
    const payloads = rows.map((r) => ({
      name: r.name,
      phone: r.phone,
      company: r.company,
      email: r.email,
      address: r.address,
      openingBalance: r.openingBalance,
      notes: 'مستورد من Excel',
    }));

    let result: BulkSaveResult = { saved: 0, failed: 0 };
    if (onBulkImportParties) {
      result = await onBulkImportParties(kind, payloads, onProgress);
    } else {
      let saved = 0;
      let failed = 0;
      let firstError: string | undefined;
      for (const payload of payloads) {
        try {
          if (kind === 'suppliers') {
            await onAddSupplier(payload, { silent: true });
          } else {
            await onAddCustomerLedger(payload, { silent: true });
          }
          saved += 1;
        } catch (err) {
          failed += 1;
          if (!firstError) firstError = err instanceof Error ? err.message : String(err);
        }
        onProgress(saved, payloads.length);
      }
      result = { saved, failed, firstError };
    }

    if (result.saved > 0) {
      const label = kind === 'suppliers' ? 'مورد' : 'عميل';
      const suffix = result.failed > 0 ? ` (تعذّر حفظ ${result.failed} صف)` : '';
      onToast(`تم استيراد ${result.saved} ${label} بنجاح من ملف إكسل${suffix}.`, 'success');
    } else {
      onToast('تعذر حفظ السجلات المستوردة. راجع تفاصيل الخطأ في نافذة الاستيراد.', 'error');
    }
    return result;
  };

  return (
    <div className="space-y-5">
      {/* Section Header & Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Landmark className="h-5 w-5 text-indigo-600" />
            النظام المحاسبي والموردون والخزينة والبنوك
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            مخصّص لمدير النظام والمصرّح لهم فقط — لا يظهر للعملاء نهائياً.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canManageAccounting && (
            <button
              type="button"
              onClick={() => setSubTab('treasury')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                subTab === 'treasury'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Wallet className="h-4 w-4" />
              الخزينة والبنوك
            </button>
          )}
          {(canManageSuppliers || isOwner) && (
            <button
              type="button"
              onClick={() => setSubTab('suppliers')}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                subTab === 'suppliers'
                  ? 'bg-sky-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Truck className="h-4 w-4" />
              الموردون والديون ({suppliers.length})
            </button>
          )}
          {canManageAccounting && (
            <>
              <button
                type="button"
                onClick={() => setSubTab('expenses')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                  subTab === 'expenses'
                    ? 'bg-rose-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Coins className="h-4 w-4" />
                المصروفات ({expenses.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('receipts')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                  subTab === 'receipts'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Receipt className="h-4 w-4" />
                سندات القبض ({receipts.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('receivables')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                  subTab === 'receivables'
                    ? 'bg-teal-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Users className="h-4 w-4" />
                العملاء والمديونيات ({customersLedger.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('returns')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                  subTab === 'returns'
                    ? 'bg-amber-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <RotateCcw className="h-4 w-4" />
                المرتجعات
              </button>
            </>
          )}
        </div>
      </div>

      {/* 1. TREASURY & BANKS TAB */}
      {subTab === 'treasury' && canManageAccounting && (
        <div className="space-y-3">
          {allowSummaries && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <div className="rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white px-4 py-2.5 shadow-sm flex items-center justify-between gap-2">
                <span className="text-xs text-emerald-100 font-semibold">الخزينة النقدية (كاش)</span>
                <span className="text-lg font-extrabold tabular-nums">{formatOMR(balances.cash)}</span>
              </div>
              <div className="rounded-xl bg-gradient-to-br from-rose-700 to-red-900 text-white px-4 py-2.5 shadow-sm flex items-center justify-between gap-2">
                <span className="text-xs text-rose-100 font-semibold">بنك مسقط</span>
                <span className="text-lg font-extrabold tabular-nums">
                  {formatOMR(balances.bank_muscat)}
                </span>
              </div>
              <div className="rounded-xl bg-gradient-to-br from-sky-700 to-indigo-900 text-white px-4 py-2.5 shadow-sm flex items-center justify-between gap-2">
                <span className="text-xs text-sky-100 font-semibold">بنك عمان العربي (OAB)</span>
                <span className="text-lg font-extrabold tabular-nums">
                  {formatOMR(balances.oman_arab_bank)}
                </span>
              </div>
            </div>
          )}

          {/* Transfer between Cash & Banks */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const amt = Number(trAmount) || 0;
              if (amt <= 0 || trFrom === trTo) {
                onToast('اختر حسابين مختلفين ومبلغاً صحيحاً للترحيل.', 'warning');
                return;
              }
              setBusy(true);
              try {
                await onRecordTransfer({
                  fromAccount: trFrom,
                  toAccount: trTo,
                  amount: amt,
                  notes: trNotes.trim().slice(0, 200),
                  createdBy: actorUid,
                  createdByName: actorName,
                });
                setTrAmount('');
                setTrNotes('');
              } finally {
                setBusy(false);
              }
            }}
            className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-5 space-y-3"
          >
            <h4 className="text-sm font-bold text-indigo-950 flex items-center gap-2">
              <ArrowLeftRight className="h-4 w-4 text-indigo-600" />
              ترحيل مبلغ بين الخزينة والبنوك
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                value={trFrom}
                onChange={(e) => setTrFrom(e.target.value as TreasuryAccount)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              >
                {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                  <option key={acc} value={acc}>
                    من: {TREASURY_ACCOUNT_LABELS[acc].ar}
                  </option>
                ))}
              </select>
              <select
                value={trTo}
                onChange={(e) => setTrTo(e.target.value as TreasuryAccount)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              >
                {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                  <option key={acc} value={acc}>
                    إلى: {TREASURY_ACCOUNT_LABELS[acc].ar}
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                min={0.01}
                required
                placeholder="المبلغ (ر.ع.)"
                value={trAmount}
                onChange={(e) => setTrAmount(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                تنفيذ الترحيل
              </button>
            </div>
            <input
              type="text"
              placeholder="ملاحظة الترحيل (مثل: إيداع مبيعات اليوم في بنك مسقط)"
              value={trNotes}
              onChange={(e) => setTrNotes(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </form>

          {/* Transfers History */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
            <h4 className="text-sm font-bold text-slate-900">سجل الترحيلات بين الحسابات</h4>
            {transfers.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">لا توجد ترحيلات مسجلة بعد.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {transfers.map((tr) => (
                  <div key={tr.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-bold text-slate-900">
                        {TREASURY_ACCOUNT_LABELS[tr.fromAccount].ar} ←{' '}
                        {TREASURY_ACCOUNT_LABELS[tr.toAccount].ar}
                      </p>
                      <p className="text-slate-500">
                        {tr.notes || 'ترحيل داخلي'} · بواسطة {tr.createdByName}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-end">
                        <p className="font-extrabold text-indigo-700 tabular-nums">
                          {formatOMR(tr.amount)}
                        </p>
                        <p className="text-[11px] text-slate-400">{formatShortDate(tr.createdAt)}</p>
                      </div>
                      {allowDelete && onDeleteTransfer && (
                        confirmDeleteKey === `tr-${tr.id}` ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteKey(null);
                                onDeleteTransfer(tr.id);
                              }}
                              className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700"
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600"
                            >
                              إلغاء
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            title="حذف الترحيل"
                            onClick={() => setConfirmDeleteKey(`tr-${tr.id}`)}
                            className="rounded-lg p-1 text-rose-500 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. SUPPLIERS & PURCHASES TAB */}
      {subTab === 'suppliers' && (canManageSuppliers || isOwner) && (
        <div className="space-y-5">
          {/* Add Supplier + Excel Import */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Building2 className="h-4 w-4 text-sky-600" />
                إضافة مورد جديد أو استيراد من إكسل
              </h4>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => downloadExcelTemplate('suppliers')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  قالب Excel للموردين
                </button>
                <button
                  type="button"
                  onClick={() => supExcelRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Upload className="h-3.5 w-3.5" />
                  استيراد موردين (Excel)
                </button>
                <input
                  ref={supExcelRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImportParties(f, 'suppliers');
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!supName.trim()) return;
                setBusy(true);
                try {
                  await onAddSupplier({
                    name: supName.trim(),
                    phone: supPhone.trim(),
                    company: supCompany.trim(),
                    openingBalance: Number(supBalance) || 0,
                  });
                  setSupName('');
                  setSupPhone('');
                  setSupCompany('');
                  setSupBalance('0');
                } finally {
                  setBusy(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-5 gap-2.5"
            >
              <input
                type="text"
                required
                placeholder="اسم المورد *"
                value={supName}
                onChange={(e) => setSupName(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="tel"
                placeholder="رقم الهاتف"
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="الشركة"
                value={supCompany}
                onChange={(e) => setSupCompany(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="number"
                step="0.01"
                placeholder="رصيد افتتاحي له"
                value={supBalance}
                onChange={(e) => setSupBalance(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white hover:bg-sky-700"
              >
                + حفظ المورد
              </button>
            </form>

            {supplierBalances.length > 0 && (
              <div className="space-y-2">
                {/* Suppliers Totals & Balances Summary Strip */}
                {allowSummaries && (
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 flex items-center justify-between">
                      <span className="text-slate-600 font-semibold">إجمالي الموردين</span>
                      <strong className="text-slate-900 tabular-nums">{suppliersSummary.count}</strong>
                    </div>
                    <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 flex items-center justify-between gap-1">
                      <span className="text-rose-700 font-semibold">دائن (مستحق لهم · {suppliersSummary.creditCount})</span>
                      <strong className="text-rose-800 tabular-nums">{formatOMR(suppliersSummary.totalCredit)}</strong>
                    </div>
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 flex items-center justify-between gap-1">
                      <span className="text-emerald-700 font-semibold">مدين (لنا عندهم · {suppliersSummary.debitCount})</span>
                      <strong className="text-emerald-800 tabular-nums">{formatOMR(suppliersSummary.totalDebit)}</strong>
                    </div>
                    <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 flex items-center justify-between gap-1">
                      <span className="text-sky-800 font-semibold">صافي الأرصدة</span>
                      <strong className="text-sky-900 tabular-nums">
                        {suppliersSummary.netTotal > 0 ? 'له ' : suppliersSummary.netTotal < 0 ? 'لنا ' : ''}
                        {formatOMR(Math.abs(suppliersSummary.netTotal))}
                      </strong>
                    </div>
                  </div>
                )}

                {/* Compact Sort & Filter Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-1.5">
                  <div className="relative flex-1 min-w-[160px]">
                    <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="search"
                      value={supSearch}
                      onChange={(e) => {
                        setSupSearch(e.target.value);
                        setSupPage(1);
                      }}
                      placeholder="بحث في الموردين..."
                      className="w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-[11px]">
                    <span className="text-slate-500 font-semibold ml-1">ترتيب:</span>
                    {(
                      [
                        { id: 'name', label: 'الاسم' },
                        { id: 'amount', label: 'المبلغ' },
                        { id: 'status', label: 'الحالة (دائن/مدين)' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => toggleSupSort(s.id)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition-colors ${
                          supSortBy === s.id
                            ? 'bg-sky-600 text-white'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <ArrowUpDown className="h-3 w-3" />
                        {s.label}
                        {supSortBy === s.id && (supSortDir === 'asc' ? ' ↑' : ' ↓')}
                      </button>
                    ))}
                    <select
                      value={supStatusFilter}
                      onChange={(e) => {
                        setSupStatusFilter(e.target.value as 'all' | 'credit' | 'debit' | 'zero');
                        setSupPage(1);
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                    >
                      <option value="all">الكل ({supplierBalances.length})</option>
                      <option value="credit">دائن (له مستحق)</option>
                      <option value="debit">مدين (لنا عنده)</option>
                      <option value="zero">متزن (صفر)</option>
                    </select>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                  {pagedSuppliers.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">لا توجد نتائج مطابقة.</div>
                  ) : (
                    pagedSuppliers.map(({ supplier, totalBought, netPayable }) => {
                      const statusLabel =
                        netPayable > 0 ? 'دائن' : netPayable < 0 ? 'مدين' : 'متزن';
                      const statusCls =
                        netPayable > 0
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : netPayable < 0
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200';
                      return (
                        <div
                          key={supplier.id}
                          className="px-3 py-1.5 bg-white hover:bg-slate-50/70 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                            <span className="font-bold text-slate-900 shrink-0">{supplier.name}</span>
                            <span dir="ltr" className="text-[11px] text-slate-500 shrink-0">
                              {supplier.phone}
                            </span>
                            {supplier.company && (
                              <span className="hidden sm:inline text-slate-500 truncate">
                                · {supplier.company}
                              </span>
                            )}
                            <span className="hidden md:inline text-slate-500 shrink-0 tabular-nums">
                              · مشتريات: <strong className="text-slate-700">{formatOMR(totalBought)}</strong>
                            </span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${statusCls}`}>
                              {statusLabel}
                            </span>
                            <span
                              className={`font-extrabold tabular-nums ${
                                netPayable > 0
                                  ? 'text-rose-700'
                                  : netPayable < 0
                                    ? 'text-emerald-700'
                                    : 'text-slate-600'
                              }`}
                            >
                              {formatOMR(Math.abs(netPayable))}
                            </span>
                            {allowDelete && (
                              confirmDeleteKey === `sup-${supplier.id}` ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConfirmDeleteKey(null);
                                      onDeleteSupplier(supplier.id);
                                    }}
                                    className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700"
                                  >
                                    تأكيد
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteKey(null)}
                                    className="rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600"
                                  >
                                    إلغاء
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  title="حذف المورد"
                                  onClick={() => setConfirmDeleteKey(`sup-${supplier.id}`)}
                                  className="rounded-lg p-1 text-rose-500 hover:bg-rose-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* 15-row Pagination Bar */}
                {sortedSuppliers.length > PAGE_SIZE && (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 px-1">
                    <span className="tabular-nums">
                      عرض {(safeSupPage - 1) * PAGE_SIZE + 1}–
                      {Math.min(safeSupPage * PAGE_SIZE, sortedSuppliers.length)} من {sortedSuppliers.length} مورد
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeSupPage <= 1}
                        onClick={() => setSupPage((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                        السابق
                      </button>
                      <span className="font-bold tabular-nums px-1">
                        {safeSupPage} / {supTotalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safeSupPage >= supTotalPages}
                        onClick={() => setSupPage((p) => Math.min(supTotalPages, p + 1))}
                        className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                      >
                        التالي
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-indigo-200/70 bg-indigo-50/40 px-4 py-3 text-xs text-indigo-900">
            تم نقل <strong>فواتير المشتريات</strong> إلى قسم <strong>الفواتير ← فواتير المشتريات</strong> لسهولة إدارتها بجانب فواتير المبيعات، وتُحتسب أرصدتها تلقائياً في حسابات الموردين والخزينة هنا.
          </div>
        </div>
      )}

      {/* 3. EXPENSES TAB */}
      {subTab === 'expenses' && canManageAccounting && (
        <div className="space-y-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const amt = Number(expAmount) || 0;
              if (!expTitle.trim() || amt <= 0) {
                onToast('أدخل بيان المصروف والمبلغ بشكل صحيح.', 'warning');
                return;
              }
              setBusy(true);
              try {
                await onRecordExpense({
                  category: expCategory,
                  title: expTitle.trim().slice(0, 140),
                  amount: amt,
                  paymentAccount: expAccount,
                  notes: expNotes.trim().slice(0, 250),
                  createdBy: actorUid,
                  createdByName: actorName,
                });
                setExpTitle('');
                setExpAmount('');
                setExpNotes('');
              } finally {
                setBusy(false);
              }
            }}
            className="rounded-2xl border border-rose-200 bg-rose-50/40 p-5 space-y-3"
          >
            <h4 className="text-sm font-bold text-rose-950">
              تسجيل مصروف جديد (يُخصم تلقائياً من رصيد الخزينة أو البنك المحدد)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="بيان المصروف *"
                value={expTitle}
                onChange={(e) => setExpTitle(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              />
              <input
                type="number"
                step="0.01"
                min={0.01}
                required
                placeholder="المبلغ (ر.ع.) *"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              />
              <select
                value={expAccount}
                onChange={(e) => setExpAccount(e.target.value as TreasuryAccount)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              >
                {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                  <option key={acc} value={acc}>
                    خصم من: {TREASURY_ACCOUNT_LABELS[acc].ar}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                placeholder="ملاحظات إضافية (اختياري)"
                value={expNotes}
                onChange={(e) => setExpNotes(e.target.value)}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-rose-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                حفظ المصروف وخصمه من الرصيد
              </button>
            </div>
          </form>

          {/* Expenses Totals Breakdown Strip */}
          {allowSummaries && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              <div className="rounded-xl border border-rose-200 bg-rose-50/80 px-3 py-2 flex items-center justify-between">
                <span className="font-bold text-rose-800">إجمالي المصروفات ({expenses.length})</span>
                <strong className="text-sm font-extrabold text-rose-900 tabular-nums">
                  -{formatOMR(expensesSummary.total)}
                </strong>
              </div>
              {(['cash', 'bank_muscat', 'oman_arab_bank'] as TreasuryAccount[]).map((acc) => (
                <div
                  key={acc}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 flex items-center justify-between"
                >
                  <span className="text-slate-600 font-semibold">{TREASURY_ACCOUNT_LABELS[acc].ar}</span>
                  <strong className="text-rose-700 tabular-nums">
                    -{formatOMR(expensesSummary.byAcc[acc])}
                  </strong>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900">
                سجل المصروفات ({filteredExpenses.length}
                {filteredExpenses.length !== expenses.length ? ` من ${expenses.length}` : ''})
              </h4>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative w-44 sm:w-56">
                  <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={expSearch}
                    onChange={(e) => setExpSearch(e.target.value)}
                    placeholder="بحث ذكي في المصروفات..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 pr-8 pl-2.5 py-1 text-xs"
                  />
                </div>
                <select
                  value={expAccountFilter}
                  onChange={(e) => setExpAccountFilter(e.target.value as 'all' | TreasuryAccount)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700"
                >
                  <option value="all">كل الحسابات</option>
                  {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                    <option key={acc} value={acc}>
                      {TREASURY_ACCOUNT_LABELS[acc].ar}
                    </option>
                  ))}
                </select>
                <span className="text-xs font-extrabold text-rose-700 tabular-nums bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                  الإجمالي: {formatOMR(expensesSummary.filteredTotal)}
                </span>
              </div>
            </div>
            {filteredExpenses.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                {expenses.length === 0 ? 'لا توجد مصروفات مسجلة بعد.' : 'لا توجد مصروفات مطابقة للبحث.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredExpenses.map((exp) => (
                  <div key={exp.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                      <span className="font-bold text-slate-900 truncate">{exp.title}</span>
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 shrink-0">
                        {exp.category}
                      </span>
                      <span className="hidden sm:inline text-slate-500 truncate">
                        · {TREASURY_ACCOUNT_LABELS[exp.paymentAccount || 'cash'].ar} ·{' '}
                        {exp.createdByName} · {formatShortDate(exp.createdAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-extrabold text-rose-700 tabular-nums">
                        -{formatOMR(exp.amount)}
                      </span>
                      {allowDelete && (
                        confirmDeleteKey === `exp-${exp.id}` ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteKey(null);
                                onDeleteExpense(exp.id);
                              }}
                              className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700"
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600"
                            >
                              إلغاء
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            title="حذف المصروف"
                            onClick={() => setConfirmDeleteKey(`exp-${exp.id}`)}
                            className="rounded-lg p-1 text-rose-500 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3B. DEDICATED RECEIPTS TAB (المقبوضات — مثل شاشة المصروفات) */}
      {subTab === 'receipts' && canManageAccounting && (
        <div className="space-y-4">
          {/* Record Customer Receipt (المقبوضات) */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const amt = Number(recAmount) || 0;
              if (!recCustomerName.trim() || amt <= 0) {
                onToast('اختر العميل وأدخل مبلغ القبض بشكل صحيح.', 'warning');
                return;
              }
              setBusy(true);
              try {
                await onRecordReceipt({
                  receiptCode: generateCode('REC'),
                  customerId: recCustomerId,
                  customerName: recCustomerName.trim(),
                  customerPhone: recCustomerPhone.trim() || '99000000',
                  amount: amt,
                  paymentAccount: recAccount,
                  referenceInvoiceCode: recRefInvoice.trim(),
                  notes: recNotes.trim().slice(0, 250),
                  createdBy: actorUid,
                  createdByName: actorName,
                });
                setRecAmount('');
                setRecRefInvoice('');
                setRecNotes('');
              } finally {
                setBusy(false);
              }
            }}
            className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-5 space-y-3"
          >
            <h4 className="text-sm font-bold text-emerald-950 flex items-center gap-2">
              <Receipt className="h-4 w-4 text-emerald-600" />
              تسجيل سند قبض جديد (يُخصم تلقائياً من رصيد العميل ويُضاف للخزينة أو البنك المحدد)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <SearchableEntitySelect
                required
                className="sm:col-span-2"
                placeholder="اختر اسم العميل من القائمة *"
                emptyLabel="لا يوجد عملاء مسجّلون في الدليل بعد"
                value={recCustomerName}
                onChange={(val) => {
                  setRecCustomerName(val);
                  const matched = customersLedger.find((x) => x.name === val);
                  setRecCustomerId(matched?.id || '');
                  if (matched) setRecCustomerPhone(matched.phone || '');
                }}
                options={customerOptionsWithBalance}
                inputClassName="py-2.5"
                onSelectOption={(opt) => {
                  const c = customersLedger.find((x) => x.id === opt.id);
                  setRecCustomerId(opt.id);
                  setRecCustomerName(c ? c.name : opt.label);
                  if (c) setRecCustomerPhone(c.phone || '');
                }}
              />
              <input
                type="number"
                step="0.01"
                min={0.01}
                required
                placeholder="المبلغ المقبوض (ر.ع.) *"
                value={recAmount}
                onChange={(e) => setRecAmount(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              />
              <select
                value={recAccount}
                onChange={(e) => setRecAccount(e.target.value as TreasuryAccount)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              >
                {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                  <option key={acc} value={acc}>
                    إيداع في: {TREASURY_ACCOUNT_LABELS[acc].ar}
                  </option>
                ))}
              </select>
            </div>
            {selectedRecCustomerBalance && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-3.5 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-slate-600">
                    المديونية الحالية:{' '}
                    <strong
                      className={`tabular-nums ${
                        selectedRecCustomerBalance.netDebt > 0
                          ? 'text-rose-700'
                          : selectedRecCustomerBalance.netDebt < 0
                            ? 'text-emerald-700'
                            : 'text-slate-700'
                      }`}
                    >
                      {selectedRecCustomerBalance.netDebt > 0
                        ? `مدين ${formatOMR(selectedRecCustomerBalance.netDebt)}`
                        : selectedRecCustomerBalance.netDebt < 0
                          ? `دائن ${formatOMR(Math.abs(selectedRecCustomerBalance.netDebt))}`
                          : 'متزن (0.000 ر.ع.)'}
                    </strong>
                  </span>
                  {(Number(recAmount) || 0) > 0 && (
                    <span className="text-slate-600">
                      المتبقي بعد السند:{' '}
                      <strong className="text-indigo-800 tabular-nums">
                        {formatOMR(
                          Math.abs(selectedRecCustomerBalance.netDebt - (Number(recAmount) || 0)),
                        )}{' '}
                        {selectedRecCustomerBalance.netDebt - (Number(recAmount) || 0) > 0
                          ? '(مدين)'
                          : selectedRecCustomerBalance.netDebt - (Number(recAmount) || 0) < 0
                            ? '(دائن)'
                            : '(مسدد بالكامل)'}
                      </strong>
                    </span>
                  )}
                </div>
                {selectedRecCustomerBalance.netDebt > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setRecAmount(String(Number(selectedRecCustomerBalance.netDebt.toFixed(3))))
                    }
                    className="rounded-lg bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-200"
                  >
                    تعبئة كامل المديونية ({formatOMR(selectedRecCustomerBalance.netDebt)})
                  </button>
                )}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                placeholder="رقم الفاتورة المرجعية (اختياري)"
                value={recRefInvoice}
                onChange={(e) => setRecRefInvoice(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              />
              <input
                type="text"
                placeholder="ملاحظات سند القبض (اختياري)"
                value={recNotes}
                onChange={(e) => setRecNotes(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                حفظ سند القبض وإضافته للرصيد
              </button>
            </div>
          </form>

          {/* Receipts Totals Breakdown Strip */}
          {allowSummaries && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 flex items-center justify-between">
                <span className="font-bold text-emerald-800">إجمالي المقبوضات ({receipts.length})</span>
                <strong className="text-sm font-extrabold text-emerald-900 tabular-nums">
                  +{formatOMR(receiptsSummary.total)}
                </strong>
              </div>
              {(['cash', 'bank_muscat', 'oman_arab_bank'] as TreasuryAccount[]).map((acc) => (
                <div
                  key={acc}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 flex items-center justify-between"
                >
                  <span className="text-slate-600 font-semibold">{TREASURY_ACCOUNT_LABELS[acc].ar}</span>
                  <strong className="text-emerald-700 tabular-nums">
                    +{formatOMR(receiptsSummary.byAcc[acc])}
                  </strong>
                </div>
              ))}
            </div>
          )}

          {/* Receipts List (20 rows/page + Search & Sort) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900">
                سجل سندات القبض ({filteredReceipts.length}
                {filteredReceipts.length !== receipts.length ? ` من ${receipts.length}` : ''})
              </h4>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative w-44 sm:w-56">
                  <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={recSearch}
                    onChange={(e) => {
                      setRecSearch(e.target.value);
                      setRecPage(1);
                    }}
                    placeholder="بحث ذكي في سندات القبض..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 pr-8 pl-2.5 py-1 text-xs"
                  />
                </div>
                {(
                  [
                    { id: 'date', label: 'التاريخ' },
                    { id: 'name', label: 'العميل' },
                    { id: 'amount', label: 'المبلغ' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => toggleRecSort(s.id)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
                      recSortBy === s.id
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <ArrowUpDown className="h-3 w-3" />
                    {s.label}
                    {recSortBy === s.id && (recSortDir === 'asc' ? ' ↑' : ' ↓')}
                  </button>
                ))}
                <select
                  value={recAccountFilter}
                  onChange={(e) => {
                    setRecAccountFilter(e.target.value as 'all' | TreasuryAccount);
                    setRecPage(1);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700"
                >
                  <option value="all">كل الحسابات</option>
                  {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                    <option key={acc} value={acc}>
                      {TREASURY_ACCOUNT_LABELS[acc].ar}
                    </option>
                  ))}
                </select>
                <span className="text-xs font-extrabold text-emerald-700 tabular-nums bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1">
                  الإجمالي: {formatOMR(receiptsSummary.filteredTotal)}
                </span>
              </div>
            </div>
            {pagedReceipts.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                {receipts.length === 0 ? 'لا توجد سندات قبض مسجلة بعد.' : 'لا توجد مقبوضات مطابقة للبحث.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {pagedReceipts.map((r) => (
                  <div key={r.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                      <span className="font-mono font-bold text-emerald-700 shrink-0">{r.receiptCode}</span>
                      <span className="font-bold text-slate-900 shrink-0">{r.customerName}</span>
                      <span className="hidden sm:inline text-slate-500 truncate">
                        · {TREASURY_ACCOUNT_LABELS[r.paymentAccount || 'cash'].ar}
                        {r.referenceInvoiceCode ? ` · مرجع: ${r.referenceInvoiceCode}` : ''}
                        {r.notes ? ` · ${r.notes}` : ''} · {formatShortDate(r.createdAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-extrabold text-emerald-700 tabular-nums">
                        +{formatOMR(r.amount)}
                      </span>
                      {allowDelete && onDeleteReceipt && (
                        confirmDeleteKey === `rec-${r.id}` ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteKey(null);
                                onDeleteReceipt(r.id);
                              }}
                              className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700"
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600"
                            >
                              إلغاء
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            title="حذف سند القبض"
                            onClick={() => setConfirmDeleteKey(`rec-${r.id}`)}
                            className="rounded-lg p-1 text-rose-500 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* 20-row Pagination Bar for Receipts */}
            {filteredReceipts.length > PAGE_SIZE && (
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 px-1 pt-1 border-t border-slate-100">
                <span className="tabular-nums">
                  عرض {(safeRecPage - 1) * PAGE_SIZE + 1}–
                  {Math.min(safeRecPage * PAGE_SIZE, filteredReceipts.length)} من {filteredReceipts.length} سند قبض
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeRecPage <= 1}
                    onClick={() => setRecPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                    السابق
                  </button>
                  <span className="font-bold tabular-nums px-1">
                    {safeRecPage} / {recTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeRecPage >= recTotalPages}
                    onClick={() => setRecPage((p) => Math.min(recTotalPages, p + 1))}
                    className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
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

      {/* 4. CUSTOMERS, RECEIVABLES & RECEIPTS TAB */}
      {subTab === 'receivables' && canManageAccounting && (
        <div className="space-y-5">
          {/* Add Customer + Excel Import */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900">
                دليل العملاء ومديونياتهم (مع استيراد Excel)
              </h4>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => downloadExcelTemplate('customers')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  قالب Excel للعملاء
                </button>
                <button
                  type="button"
                  onClick={() => custExcelRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <Upload className="h-3.5 w-3.5" />
                  استيراد عملاء (Excel)
                </button>
                <input
                  ref={custExcelRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleImportParties(f, 'customers');
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!custName.trim()) return;
                setBusy(true);
                try {
                  await onAddCustomerLedger({
                    name: custName.trim(),
                    phone: custPhone.trim(),
                    company: custCompany.trim(),
                    openingBalance: Number(custOpening) || 0,
                  });
                  setCustName('');
                  setCustPhone('');
                  setCustCompany('');
                  setCustOpening('0');
                } finally {
                  setBusy(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-5 gap-2.5"
            >
              <input
                type="text"
                required
                placeholder="اسم العميل *"
                value={custName}
                onChange={(e) => setCustName(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="tel"
                placeholder="رقم الهاتف"
                value={custPhone}
                onChange={(e) => setCustPhone(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="الجهة / الشركة"
                value={custCompany}
                onChange={(e) => setCustCompany(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <input
                type="number"
                step="0.01"
                placeholder="المديونية الافتتاحية"
                value={custOpening}
                onChange={(e) => setCustOpening(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700"
              >
                + إضافة عميل
              </button>
            </form>

            {customerBalances.length > 0 && (
              <div className="space-y-2">
                {/* Customers Totals & Balances Summary Strip */}
                {allowSummaries && (
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 flex items-center justify-between">
                      <span className="text-slate-600 font-semibold">إجمالي العملاء</span>
                      <strong className="text-slate-900 tabular-nums">{customersSummary.count}</strong>
                    </div>
                    <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 flex items-center justify-between gap-1">
                      <span className="text-rose-700 font-semibold">مدين (لنا · {customersSummary.debitCount})</span>
                      <strong className="text-rose-800 tabular-nums">{formatOMR(customersSummary.totalDebit)}</strong>
                    </div>
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 flex items-center justify-between gap-1">
                      <span className="text-emerald-700 font-semibold">دائن (لهم · {customersSummary.creditCount})</span>
                      <strong className="text-emerald-800 tabular-nums">{formatOMR(customersSummary.totalCredit)}</strong>
                    </div>
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 flex items-center justify-between gap-1">
                      <span className="text-indigo-800 font-semibold">صافي الأرصدة</span>
                      <strong className="text-indigo-950 tabular-nums">
                        {customersSummary.netTotal > 0 ? 'لنا ' : customersSummary.netTotal < 0 ? 'لهم ' : ''}
                        {formatOMR(Math.abs(customersSummary.netTotal))}
                      </strong>
                    </div>
                    <div className="rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2 flex items-center justify-between gap-1 col-span-2 lg:col-span-1">
                      <span className="text-teal-800 font-semibold">المقبوضات</span>
                      <strong className="text-teal-900 tabular-nums">{formatOMR(customersSummary.totalReceiptsAll)}</strong>
                    </div>
                  </div>
                )}

                {/* Compact Sort & Filter Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-1.5">
                  <div className="relative flex-1 min-w-[160px]">
                    <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="search"
                      value={custSearch}
                      onChange={(e) => {
                        setCustSearch(e.target.value);
                        setCustPage(1);
                      }}
                      placeholder="بحث ذكي بأي جزء من اسم العميل أو الهاتف..."
                      className="w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-[11px]">
                    <span className="text-slate-500 font-semibold ml-1">ترتيب:</span>
                    {(
                      [
                        { id: 'name', label: 'الاسم' },
                        { id: 'amount', label: 'المبلغ' },
                        { id: 'status', label: 'الحالة (مدين/دائن)' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => toggleCustSort(s.id)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition-colors ${
                          custSortBy === s.id
                            ? 'bg-emerald-600 text-white'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <ArrowUpDown className="h-3 w-3" />
                        {s.label}
                        {custSortBy === s.id && (custSortDir === 'asc' ? ' ↑' : ' ↓')}
                      </button>
                    ))}
                    <select
                      value={custStatusFilter}
                      onChange={(e) => {
                        setCustStatusFilter(e.target.value as 'all' | 'debit' | 'credit' | 'zero');
                        setCustPage(1);
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                    >
                      <option value="all">الكل ({customerBalances.length})</option>
                      <option value="debit">مدين (عليه)</option>
                      <option value="credit">دائن (له)</option>
                      <option value="zero">متزن (صفر)</option>
                    </select>
                  </div>
                </div>

                {/* Inline Quick Receipt Voucher linked directly from a customer's debt row */}
                {quickReceiptEntry && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const amt = Number(quickRecAmount) || 0;
                      if (amt <= 0) {
                        onToast('أدخل مبلغ القبض بشكل صحيح.', 'warning');
                        return;
                      }
                      setBusy(true);
                      try {
                        await onRecordReceipt({
                          receiptCode: generateCode('REC'),
                          customerId: quickReceiptEntry.ledger.id,
                          customerName: quickReceiptEntry.ledger.name,
                          customerPhone: quickReceiptEntry.ledger.phone || '99000000',
                          amount: amt,
                          paymentAccount: quickRecAccount,
                          referenceInvoiceCode: quickRecRefInvoice.trim(),
                          notes: quickRecNotes.trim().slice(0, 250),
                          createdBy: actorUid,
                          createdByName: actorName,
                        });
                        setQuickRecCustomerId(null);
                        setQuickRecAmount('');
                        setQuickRecRefInvoice('');
                        setQuickRecNotes('');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="rounded-2xl border-2 border-emerald-300 bg-emerald-50/70 p-4 space-y-3 shadow-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <Receipt className="h-4 w-4 text-emerald-700 shrink-0" />
                        <span className="font-bold text-emerald-950">
                          سند قبض مباشر للعميل: {quickReceiptEntry.ledger.name}
                        </span>
                        <span className="rounded-md bg-white border border-rose-200 px-2 py-0.5 text-[11px] font-bold text-rose-700 tabular-nums">
                          الرصيد الحالي: {quickReceiptEntry.netDebt > 0 ? 'مدين ' : quickReceiptEntry.netDebt < 0 ? 'دائن ' : ''}
                          {formatOMR(Math.abs(quickReceiptEntry.netDebt))}
                        </span>
                        {(Number(quickRecAmount) || 0) > 0 && (
                          <span className="rounded-md bg-white border border-indigo-200 px-2 py-0.5 text-[11px] font-bold text-indigo-800 tabular-nums">
                            المتبقي بعد السند:{' '}
                            {formatOMR(
                              Math.abs(quickReceiptEntry.netDebt - (Number(quickRecAmount) || 0)),
                            )}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setQuickRecCustomerId(null)}
                        aria-label="إغلاق سند القبض السريع"
                        className="rounded-lg border border-emerald-200 bg-white p-1 text-slate-500 hover:text-slate-900"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <input
                        type="number"
                        step="0.001"
                        min={0.001}
                        required
                        placeholder="المبلغ المقبوض (ر.ع.) *"
                        value={quickRecAmount}
                        onChange={(e) => setQuickRecAmount(e.target.value)}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold"
                      />
                      <select
                        value={quickRecAccount}
                        onChange={(e) => setQuickRecAccount(e.target.value as TreasuryAccount)}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                      >
                        {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                          <option key={acc} value={acc}>
                            إيداع في: {TREASURY_ACCOUNT_LABELS[acc].ar}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        placeholder="رقم فاتورة مرجعية (اختياري)"
                        value={quickRecRefInvoice}
                        onChange={(e) => setQuickRecRefInvoice(e.target.value)}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="ملاحظات سند القبض (اختياري)"
                        value={quickRecNotes}
                        onChange={(e) => setQuickRecNotes(e.target.value)}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setRecCustomerId(quickReceiptEntry.ledger.id);
                          setRecCustomerName(quickReceiptEntry.ledger.name);
                          setRecCustomerPhone(quickReceiptEntry.ledger.phone || '');
                          setRecAmount(quickRecAmount);
                          setRecSearch(quickReceiptEntry.ledger.name);
                          setRecPage(1);
                          setQuickRecCustomerId(null);
                          setSubTab('receipts');
                        }}
                        className="rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50"
                      >
                        عرض كل سندات العميل في شاشة المقبوضات
                      </button>
                      <button
                        type="submit"
                        disabled={busy}
                        className="rounded-xl bg-emerald-600 px-5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        حفظ سند القبض وتحديث المديونية فوراً
                      </button>
                    </div>
                  </form>
                )}

                <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                  {pagedCustomers.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">لا توجد نتائج مطابقة.</div>
                  ) : (
                    pagedCustomers.map(({ ledger, invoiced, paidReceipts, receiptCount, netDebt }) => {
                      const statusLabel = netDebt > 0 ? 'مدين' : netDebt < 0 ? 'دائن' : 'متزن';
                      const statusCls =
                        netDebt > 0
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : netDebt < 0
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200';
                      return (
                        <div
                          key={ledger.id}
                          className="px-3 py-1.5 bg-white hover:bg-slate-50/70 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                            <span className="font-bold text-slate-900 shrink-0">{ledger.name}</span>
                            <span dir="ltr" className="text-[11px] text-slate-500 shrink-0">
                              {ledger.phone}
                            </span>
                            {ledger.company && (
                              <span className="hidden sm:inline text-slate-500 truncate">
                                · {ledger.company}
                              </span>
                            )}
                            <span className="hidden lg:inline text-slate-500 shrink-0 tabular-nums">
                              · آجل: {formatOMR(invoiced)} · قبض: {formatOMR(paidReceipts)}
                            </span>
                            {receiptCount > 0 && (
                              <button
                                type="button"
                                title="عرض سندات القبض المرتبطة بهذا العميل"
                                onClick={() => {
                                  setRecSearch(ledger.name);
                                  setRecPage(1);
                                  setSubTab('receipts');
                                }}
                                className="hidden md:inline-flex items-center gap-0.5 rounded-md bg-teal-50 border border-teal-200 px-1.5 py-0.5 text-[10px] font-bold text-teal-800 hover:bg-teal-100 shrink-0"
                              >
                                {receiptCount} سند
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${statusCls}`}>
                              {statusLabel}
                            </span>
                            <span
                              className={`font-extrabold tabular-nums ${
                                netDebt > 0
                                  ? 'text-rose-700'
                                  : netDebt < 0
                                    ? 'text-emerald-700'
                                    : 'text-slate-600'
                              }`}
                            >
                              {formatOMR(Math.abs(netDebt))}
                            </span>
                            <button
                              type="button"
                              title="إصدار سند قبض مرتبط مباشرة بهذا العميل"
                              onClick={() => {
                                setQuickRecCustomerId(ledger.id);
                                setQuickRecAmount(netDebt > 0 ? String(Number(netDebt.toFixed(3))) : '');
                                setQuickRecRefInvoice('');
                                setQuickRecNotes('');
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100"
                            >
                              <Receipt className="h-3 w-3" />
                              سند قبض
                            </button>
                            {allowDelete && (
                              confirmDeleteKey === `cust-${ledger.id}` ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConfirmDeleteKey(null);
                                      onDeleteCustomerLedger(ledger.id);
                                    }}
                                    className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700"
                                  >
                                    تأكيد
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteKey(null)}
                                    className="rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600"
                                  >
                                    إلغاء
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  title="حذف العميل"
                                  onClick={() => setConfirmDeleteKey(`cust-${ledger.id}`)}
                                  className="rounded-lg p-1 text-rose-500 hover:bg-rose-50"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* 20-row Pagination Bar */}
                {sortedCustomers.length > PAGE_SIZE && (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 px-1">
                    <span className="tabular-nums">
                      عرض {(safeCustPage - 1) * PAGE_SIZE + 1}–
                      {Math.min(safeCustPage * PAGE_SIZE, sortedCustomers.length)} من {sortedCustomers.length} عميل
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeCustPage <= 1}
                        onClick={() => setCustPage((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                        السابق
                      </button>
                      <span className="font-bold tabular-nums px-1">
                        {safeCustPage} / {custTotalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safeCustPage >= custTotalPages}
                        onClick={() => setCustPage((p) => Math.min(custTotalPages, p + 1))}
                        className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                      >
                        التالي
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. RETURNS TAB (SALES & PURCHASE RETURNS) */}
      {subTab === 'returns' && canManageAccounting && (
        <div className="space-y-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const qty = Math.max(1, Math.trunc(Number(retQty) || 1));
              const unitPrice = Math.max(0, Number(retPrice) || 0);
              if (!retParty.trim() || !retItemName.trim()) {
                onToast('أدخل اسم الطرف والصنف المرتجع.', 'warning');
                return;
              }
              setBusy(true);
              try {
                await onRecordReturn({
                  returnCode: generateCode('RET'),
                  returnType: retType,
                  partyName: retParty.trim(),
                  productId: retProductId,
                  itemName: retItemName.trim(),
                  qty,
                  unitPrice,
                  totalAmount: Number((qty * unitPrice).toFixed(2)),
                  paymentAccount: retAccount,
                  reason: retReason.trim().slice(0, 250),
                  createdBy: actorUid,
                  createdByName: actorName,
                });
                setRetParty('');
                setRetProductId('');
                setRetItemName('');
                setRetQty('1');
                setRetPrice('0');
                setRetReason('');
              } finally {
                setBusy(false);
              }
            }}
            className="rounded-2xl border border-amber-200 bg-amber-50/40 p-5 space-y-3"
          >
            <h4 className="text-sm font-bold text-amber-950">
              تسجيل مرتجع مبيعات أو مشتريات (يُعدّل المخزون والرصيد المحاسبي تلقائياً)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={retType}
                onChange={(e) => {
                  setRetType(e.target.value as 'sales' | 'purchase');
                  setRetParty('');
                }}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold"
              >
                <option value="sales">مرتجع مبيعات (يُعيد الكمية للمخزون)</option>
                <option value="purchase">مرتجع مشتريات (يُخصم من المخزون)</option>
              </select>
              <SearchableEntitySelect
                required
                placeholder={
                  retType === 'sales' ? 'اختر اسم العميل من القائمة *' : 'اختر اسم المورد من القائمة *'
                }
                emptyLabel={
                  retType === 'sales' ? 'لا يوجد عملاء مسجّلون بعد' : 'لا يوجد موردون مسجّلون بعد'
                }
                value={retParty}
                onChange={setRetParty}
                options={retType === 'sales' ? customerOptions : supplierOptions}
                inputClassName="py-2.5"
              />
              <select
                value={retAccount}
                onChange={(e) => setRetAccount(e.target.value as TreasuryAccount)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              >
                {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                  <option key={acc} value={acc}>
                    الحساب: {TREASURY_ACCOUNT_LABELS[acc].ar}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <SearchableEntitySelect
                required
                className="sm:col-span-2"
                placeholder="اختر الصنف المرتجع من قائمة الأصناف *"
                emptyLabel="لا توجد أصناف مسجّلة بعد"
                value={retItemName}
                onChange={(val) => {
                  setRetItemName(val);
                  const matched = products.find((p) => p.name === val);
                  setRetProductId(matched?.id || '');
                }}
                options={productOptions}
                inputClassName="py-2.5"
                onSelectOption={(opt) => {
                  const prod = products.find((p) => p.id === opt.id);
                  setRetProductId(opt.id);
                  setRetItemName(prod ? prod.name : opt.label);
                  if (prod) {
                    setRetPrice(String(retType === 'sales' ? prod.price : prod.costPrice || prod.price));
                  }
                }}
              />
              <input
                type="number"
                min={1}
                placeholder="الكمية"
                value={retQty}
                onChange={(e) => setRetQty(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              />
              <input
                type="number"
                step="0.01"
                min={0}
                placeholder="سعر الوحدة"
                value={retPrice}
                onChange={(e) => setRetPrice(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              />
            </div>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                placeholder="سبب الإرجاع..."
                value={retReason}
                onChange={(e) => setRetReason(e.target.value)}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-amber-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-amber-700"
              >
                اعتماد المرتجع وتحديث المخزون
              </button>
            </div>
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
            <h4 className="text-sm font-bold text-slate-900">سجل المرتجعات ({returnsLedger.length})</h4>
            {returnsLedger.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">لا توجد مرتجعات مسجلة بعد.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {returnsLedger.map((r) => (
                  <div key={r.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-bold text-slate-900">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold ml-1.5 ${
                            r.returnType === 'sales'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {r.returnType === 'sales' ? 'مرتجع مبيعات' : 'مرتجع مشتريات'}
                        </span>
                        {r.itemName} × {r.qty} — {r.partyName}
                      </p>
                      <p className="text-slate-500">
                        {r.reason || 'بدون سبب محدد'} · {formatShortDate(r.createdAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-extrabold text-amber-800 tabular-nums">
                        {formatOMR(r.totalAmount)}
                      </span>
                      {allowDelete && onDeleteReturn && (
                        confirmDeleteKey === `ret-${r.id}` ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteKey(null);
                                onDeleteReturn(r.id);
                              }}
                              className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700"
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="rounded-md border border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600"
                            >
                              إلغاء
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            title="حذف المرتجع"
                            onClick={() => setConfirmDeleteKey(`ret-${r.id}`)}
                            className="rounded-lg p-1 text-rose-500 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {partyImportState && (
        <ExcelImportModal
          kind={partyImportState.kind}
          workbook={partyImportState.workbook}
          onClose={() => setPartyImportState(null)}
          onConfirmParties={handleConfirmPartyImport}
        />
      )}
    </div>
  );
};
