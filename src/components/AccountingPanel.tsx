import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Coins,
  Download,
  FileSpreadsheet,
  Keyboard,
  Landmark,
  MessageCircle,
  Plus,
  Printer,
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
  exportTableToExcel,
  loadExcelWorkbook,
  type ImportedPartyRow,
  type LoadedExcelWorkbook,
} from '../lib/excelUtils';
import { generateSmartProductCode, smartMatch } from '../lib/smartSearch';
import { scrollActiveRowIntoView, useViewportPageSize } from '../lib/useViewportPageSize';
import { buildDualPartyIndex, describeDualNetCombined } from '../lib/dualPartyUtils';
import {
  ExcelImportModal,
  type BulkImportProgressCb,
  type BulkSaveResult,
} from './ExcelImportModal';
import { SearchableEntitySelect, type EntityOption } from './SearchableEntitySelect';
import { VoucherPrintModal, type PrintableVoucher } from './VoucherPrintModal';
import { CameraScanButton } from './CameraScanButton';
import { findBestSupplier, type ScannedExpenseResult } from '../lib/documentScanner';
import type { VoiceExpenseResult } from './VoiceCommandButton';
import { subscribeGlobalVoiceCommand } from '../lib/globalVoiceBus';
import {
  formatOMR,
  formatShortDate,
  generateCode,
  getExpenseDetails,
  isTreasuryOpeningRecord,
  parseTreasuryOpeningBalances,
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
  lockedView?: 'receipts' | 'expenses' | 'customers' | 'suppliers' | 'treasury';
  isOwner: boolean;
  granularPermissions?: Record<string, boolean>;
  actorUid: string;
  actorName: string;
  approvedStaffSignature?: string;
  products: Product[];
  invoices: Invoice[];
  orders?: OrderRecord[];
  tickets?: MaintenanceTicket[];
  quotations?: Quotation[];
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
  onUpdateSupplier?: (
    id: string,
    updates: Partial<Omit<Supplier, 'id' | 'createdAt' | 'updatedAt'>>,
  ) => Promise<void>;
  onDeleteSupplier: (id: string) => Promise<void>;
  onAddCustomerLedger: (
    data: Omit<CustomerLedger, 'id' | 'createdAt' | 'updatedAt'>,
    options?: { silent?: boolean },
  ) => Promise<void>;
  onUpdateCustomerLedger?: (
    id: string,
    updates: Partial<Omit<CustomerLedger, 'id' | 'createdAt' | 'updatedAt'>>,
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
  onSaveTreasuryOpeningBalances?: (opening: Record<TreasuryAccount, number>) => Promise<void>;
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

const CUSTOM_EXPENSE_CATS_KEY = 'mtc_custom_expense_categories_v1';

export function computeTreasuryBalances(params: {
  invoices: Invoice[];
  purchases: PurchaseRecord[];
  expenses: ExpenseRecord[];
  receipts: CustomerReceiptRecord[];
  returnsLedger: ReturnRecord[];
  transfers: TreasuryTransfer[];
}): Record<TreasuryAccount, number> {
  const opening = parseTreasuryOpeningBalances(params.transfers);
  const balances: Record<TreasuryAccount, number> = {
    cash: opening.cash || 0,
    bank_muscat: opening.bank_muscat || 0,
    oman_arab_bank: opening.oman_arab_bank || 0,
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

  // Inter-account transfers (skipping the special opening-balances config record)
  params.transfers.forEach((tr) => {
    if (isTreasuryOpeningRecord(tr)) return;
    const amt = Number(tr.amount) || 0;
    balances[tr.fromAccount] -= amt;
    balances[tr.toAccount] += amt;
  });

  return balances;
}

const AR_COLLATOR = new Intl.Collator('ar');
const EN_COLLATOR = new Intl.Collator('en');

export const AccountingPanel: React.FC<AccountingPanelProps> = ({
  canManageSuppliers,
  canManageAccounting,
  canDeleteRecords = false,
  canViewTotals,
  showSummaries = true,
  lockedView,
  isOwner,
  granularPermissions,
  actorUid,
  actorName,
  approvedStaffSignature = '',
  products,
  invoices,
  orders = [],
  tickets = [],
  quotations = [],
  suppliers,
  customersLedger,
  purchases,
  expenses,
  receipts,
  returnsLedger,
  transfers,
  onAddSupplier,
  onUpdateSupplier,
  onDeleteSupplier,
  onAddCustomerLedger,
  onUpdateCustomerLedger,
  onBulkImportParties,
  onDeleteCustomerLedger,
  onRecordExpense,
  onDeleteExpense,
  onRecordReceipt,
  onDeleteReceipt,
  onRecordReturn,
  onDeleteReturn,
  onRecordTransfer,
  onSaveTreasuryOpeningBalances,
  onDeleteTransfer,
  onToast,
}) => {
  const allowDelete = isOwner || canDeleteRecords;
  const allowDeleteCustomer =
    allowDelete &&
    (isOwner ||
      (granularPermissions?.customers_delete ?? granularPermissions?.acc_customers_delete) !==
        false);
  const allowDeleteSupplier =
    allowDelete &&
    (isOwner ||
      (granularPermissions?.suppliers_delete ?? granularPermissions?.acc_suppliers_delete) !==
        false);
  const allowAddCustomer =
    isOwner ||
    (granularPermissions?.customers_new ?? granularPermissions?.acc_customers_new) !== false;
  const allowAddSupplier =
    isOwner ||
    (granularPermissions?.suppliers_new ?? granularPermissions?.acc_suppliers_new) !== false;
  const allowSummaries = (canViewTotals ?? isOwner) && showSummaries;
  const allowTreasuryBalances = Boolean(canViewTotals ?? isOwner);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<Set<string>>(() => new Set());
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<Set<string>>(() => new Set());
  const [quickExpSupplierId, setQuickExpSupplierId] = useState<string | null>(null);
  const [quickExpAmount, setQuickExpAmount] = useState('');
  const [quickExpAccount, setQuickExpAccount] = useState<TreasuryAccount>('cash');
  const [quickExpNotes, setQuickExpNotes] = useState('');
  const [showAddCustomerForm, setShowAddCustomerForm] = useState(false);
  const [showAddSupplierForm, setShowAddSupplierForm] = useState(false);
  const [activeSupplierRowIdx, setActiveSupplierRowIdx] = useState<number>(-1);
  const [activeCustomerRowIdx, setActiveCustomerRowIdx] = useState<number>(-1);
  const [hoveredCodeTip, setHoveredCodeTip] = useState<{
    code: string;
    name: string;
    qty: number;
    unitCost: number;
    total: number;
    docCode: string;
    dateLabel: string;
    stockQty?: number;
    sellPrice?: number;
    x: number;
    y: number;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const normalizePartyPhone = (p?: string) => (p || '').replace(/\D/g, '').slice(-8);

  const getCustomerTransactionCount = (c: CustomerLedger): number => {
    const cleanName = c.name.trim().toLowerCase();
    const cleanPhone = normalizePartyPhone(c.phone);
    let count = 0;
    for (const inv of invoices) {
      if (
        inv.customerName.trim().toLowerCase() === cleanName ||
        (cleanPhone.length >= 7 && normalizePartyPhone(inv.customerPhone) === cleanPhone)
      ) {
        count++;
      }
    }
    for (const r of receipts) {
      if (
        r.customerId === c.id ||
        r.customerName.trim().toLowerCase() === cleanName ||
        (cleanPhone.length >= 7 && normalizePartyPhone(r.customerPhone) === cleanPhone)
      ) {
        count++;
      }
    }
    for (const o of orders) {
      if (
        o.customerName.trim().toLowerCase() === cleanName ||
        (cleanPhone.length >= 7 && normalizePartyPhone(o.customerPhone) === cleanPhone)
      ) {
        count++;
      }
    }
    for (const t of tickets) {
      if (
        t.customerName.trim().toLowerCase() === cleanName ||
        (cleanPhone.length >= 7 && normalizePartyPhone(t.customerPhone) === cleanPhone)
      ) {
        count++;
      }
    }
    for (const q of quotations) {
      if (
        q.customerName.trim().toLowerCase() === cleanName ||
        (cleanPhone.length >= 7 && normalizePartyPhone(q.customerPhone) === cleanPhone)
      ) {
        count++;
      }
    }
    for (const ret of returnsLedger) {
      if (ret.returnType === 'sales' && ret.partyName.trim().toLowerCase() === cleanName) {
        count++;
      }
    }
    return count;
  };

  const getSupplierTransactionCount = (s: Supplier): number => {
    const cleanName = s.name.trim().toLowerCase();
    let count = 0;
    for (const p of purchases) {
      if (p.supplierId === s.id || p.supplierName.trim().toLowerCase() === cleanName) count++;
    }
    for (const e of expenses) {
      if (e.supplierId === s.id || (e.supplierName || '').trim().toLowerCase() === cleanName) count++;
    }
    for (const ret of returnsLedger) {
      if (ret.returnType === 'purchase' && ret.partyName.trim().toLowerCase() === cleanName) count++;
    }
    return count;
  };

  const handleSafeDeleteCustomers = async (targets: CustomerLedger[]) => {
    if (!allowDeleteCustomer) {
      onToast('ليست لديك صلاحية حذف العملاء.', 'error');
      return;
    }
    const blocked: string[] = [];
    const deletable: CustomerLedger[] = [];
    for (const c of targets) {
      const txCount = getCustomerTransactionCount(c);
      if (txCount > 0) {
        blocked.push(`${c.name} (${txCount} معاملة)`);
      } else {
        deletable.push(c);
      }
    }
    if (blocked.length > 0) {
      onToast(
        `لا يمكن حذف عميل لديه فواتير أو معاملات مسجلة: ${blocked.slice(0, 3).join('، ')}`,
        'error',
      );
    }
    for (const c of deletable) {
      await onDeleteCustomerLedger(c.id);
    }
    if (deletable.length > 0) {
      setSelectedCustomerIds(new Set());
    }
  };

  const handleSafeDeleteSuppliers = async (targets: Supplier[]) => {
    if (!allowDeleteSupplier) {
      onToast('ليست لديك صلاحية حذف الموردين.', 'error');
      return;
    }
    const blocked: string[] = [];
    const deletable: Supplier[] = [];
    for (const s of targets) {
      const txCount = getSupplierTransactionCount(s);
      if (txCount > 0) {
        blocked.push(`${s.name} (${txCount} معاملة)`);
      } else {
        deletable.push(s);
      }
    }
    if (blocked.length > 0) {
      onToast(
        `لا يمكن حذف مورد لديه فواتير شراء أو معاملات مسجلة: ${blocked.slice(0, 3).join('، ')}`,
        'error',
      );
    }
    for (const s of deletable) {
      await onDeleteSupplier(s.id);
    }
    if (deletable.length > 0) {
      setSelectedSupplierIds(new Set());
    }
  };

  const initialAccTab: AccSubTab =
    lockedView === 'receipts'
      ? 'receipts'
      : lockedView === 'expenses'
        ? 'expenses'
        : lockedView === 'customers'
          ? 'receivables'
          : lockedView === 'suppliers'
            ? 'suppliers'
            : lockedView === 'treasury'
              ? 'treasury'
              : canManageAccounting
                ? 'treasury'
                : 'suppliers';
  const [subTab, setSubTab] = useState<AccSubTab>(initialAccTab);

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

  // Supplier form (full rich details matching Customers + click-to-edit)
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supCompany, setSupCompany] = useState('');
  const [supTaxNumber, setSupTaxNumber] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supCreditLimit, setSupCreditLimit] = useState('');
  const [supNotes, setSupNotes] = useState('');
  const [supBalance, setSupBalance] = useState('0');
  const resetSupplierForm = () => {
    setEditingSupplierId(null);
    setSupName('');
    setSupPhone('');
    setSupCompany('');
    setSupTaxNumber('');
    setSupEmail('');
    setSupAddress('');
    setSupCreditLimit('');
    setSupNotes('');
    setSupBalance('0');
    setShowAddSupplierForm(false);
  };
  const openSupplierForEdit = (s: Supplier) => {
    setEditingSupplierId(s.id);
    setSupName(s.name || '');
    setSupPhone(s.phone || '');
    setSupCompany(s.company || '');
    setSupTaxNumber(s.taxNumber || '');
    setSupEmail(s.email || '');
    setSupAddress(s.address || '');
    setSupCreditLimit(s.creditLimit ? String(s.creditLimit) : '');
    setSupNotes(s.notes || '');
    setSupBalance(String(Number(s.openingBalance) || 0));
    setShowAddSupplierForm(true);
  };
  const supExcelRef = useRef<HTMLInputElement | null>(null);
  const [partyImportState, setPartyImportState] = useState<{
    kind: 'customers' | 'suppliers';
    workbook: LoadedExcelWorkbook;
  } | null>(null);

  // Sorting, status filtering & viewport-adaptive pagination for Receivables, Debts (Suppliers), and Receipts
  const PAGE_SIZE = useViewportPageSize({ rowHeight: 38, chromeOffset: 380, minRows: 8, maxRows: 24 });
  const [supSearch, setSupSearch] = useState('');
  const [supSortBy, setSupSortBy] = useState<'name' | 'amount' | 'status' | 'last_tx' | 'bought'>('amount');
  const [supSortDir, setSupSortDir] = useState<'asc' | 'desc'>('desc');
  const [supStatusFilter, setSupStatusFilter] = useState<'all' | 'credit' | 'debit' | 'zero' | 'dual'>('all');
  const [supPage, setSupPage] = useState(1);

  const [custSearch, setCustSearch] = useState('');
  const [custSortBy, setCustSortBy] = useState<'name' | 'phone' | 'amount' | 'status' | 'last_tx'>('amount');
  const [custSortDir, setCustSortDir] = useState<'asc' | 'desc'>('desc');
  const [custStatusFilter, setCustStatusFilter] = useState<'all' | 'debit' | 'credit' | 'zero' | 'dual'>('all');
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

  const toggleSupSort = (field: 'name' | 'amount' | 'status' | 'last_tx' | 'bought') => {
    if (supSortBy === field) {
      setSupSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSupSortBy(field);
      setSupSortDir(field === 'name' ? 'asc' : 'desc');
    }
    setSupPage(1);
    setActiveSupplierRowIdx(0);
  };

  const toggleCustSort = (field: 'name' | 'phone' | 'amount' | 'status' | 'last_tx') => {
    if (custSortBy === field) {
      setCustSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setCustSortBy(field);
      setCustSortDir(field === 'name' || field === 'phone' ? 'asc' : 'desc');
    }
    setCustPage(1);
    setActiveCustomerRowIdx(0);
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

  // Printable voucher modal (Payment Voucher 3 designs / Compact Receipt Voucher)
  const [printableVoucher, setPrintableVoucher] = useState<PrintableVoucher | null>(null);

  // Custom expense categories persisted locally + inline add
  const [customExpenseCategories, setCustomExpenseCategories] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_EXPENSE_CATS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
        }
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [newExpenseCategoryInput, setNewExpenseCategoryInput] = useState('');

  const allExpenseCategories = useMemo(() => {
    const merged = [...EXPENSE_CATEGORIES];
    customExpenseCategories.forEach((cat) => {
      if (!merged.includes(cat)) merged.push(cat);
    });
    return merged;
  }, [customExpenseCategories]);

  const handleApplyVoiceExpense = useCallback(
    (raw: unknown) => {
      const data = raw as VoiceExpenseResult;
      if (data.title) setExpTitle(data.title.trim().slice(0, 140));
      if (typeof data.amount === 'number' && data.amount > 0) {
        setExpAmount(String(Number(data.amount.toFixed(3))));
      }
      if (data.category) {
        const matchedCat = allExpenseCategories.find(
          (c) => c.trim() === data.category.trim(),
        );
        if (matchedCat) setExpCategory(matchedCat);
      }
      if (
        data.paymentAccount === 'bank_muscat' ||
        data.paymentAccount === 'oman_arab_bank' ||
        data.paymentAccount === 'cash'
      ) {
        setExpAccount(data.paymentAccount);
      }
      if (data.supplierName || data.matchedSupplierId) {
        const matchedSup = findBestSupplier(
          data.supplierName || '',
          suppliers,
          data.matchedSupplierId,
        );
        if (matchedSup) {
          setExpIsSupplierPayment(true);
          setExpSupplierId(matchedSup.id);
          setExpSupplierName(matchedSup.name);
        }
      }
      if (data.notes) setExpNotes(data.notes.trim().slice(0, 280));
      onToast(
        `تم تعبئة سند الصرف بالصوت (${data.title || 'مصروف'} — ${formatOMR(data.amount || 0)}) — راجع ثم اضغط حفظ.`,
        'success',
      );
    },
    [allExpenseCategories, suppliers, onToast],
  );

  useEffect(() => {
    return subscribeGlobalVoiceCommand('expense', (payload) => {
      handleApplyVoiceExpense(payload);
    });
  }, [handleApplyVoiceExpense]);

  const handleAddCustomExpenseCategory = () => {
    const cleaned = newExpenseCategoryInput.trim().slice(0, 60);
    if (!cleaned) {
      onToast('أدخل اسم بند الصرف الجديد أولاً.', 'warning');
      return;
    }
    if (!allExpenseCategories.includes(cleaned)) {
      const next = [...customExpenseCategories, cleaned];
      setCustomExpenseCategories(next);
      try {
        localStorage.setItem(CUSTOM_EXPENSE_CATS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    }
    setExpIsSupplierPayment(false);
    setExpSupplierId('');
    setExpSupplierName('');
    setExpCategory(cleaned);
    setNewExpenseCategoryInput('');
    onToast(`تمت إضافة بند الصرف «${cleaned}» إلى القائمة`, 'success');
  };

  // Expense form & filter (starts empty so typing filters categories immediately without clearing a default word)
  const [expCategory, setExpCategory] = useState('');
  const [expIsSupplierPayment, setExpIsSupplierPayment] = useState(false);
  const [expSupplierId, setExpSupplierId] = useState('');
  const [expSupplierName, setExpSupplierName] = useState('');
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expAccount, setExpAccount] = useState<TreasuryAccount>('cash');
  const [expRefNumber, setExpRefNumber] = useState('');
  const [expBeneficiary, setExpBeneficiary] = useState('');
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expTaxAmount, setExpTaxAmount] = useState('');
  const [expTaxNumber, setExpTaxNumber] = useState('');
  const [expNotes, setExpNotes] = useState('');
  const [expSearch, setExpSearch] = useState('');
  const [expAccountFilter, setExpAccountFilter] = useState<'all' | TreasuryAccount>('all');

  // Customer ledger Add / Edit form state (rich details + click-to-edit)
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custCompany, setCustCompany] = useState('');
  const [custTaxNumber, setCustTaxNumber] = useState('');
  const [custOpening, setCustOpening] = useState('0');
  const [custEmail, setCustEmail] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [custCreditLimit, setCustCreditLimit] = useState('0');
  const [custNotes, setCustNotes] = useState('');
  const custExcelRef = useRef<HTMLInputElement | null>(null);

  const openEditCustomer = (c: CustomerLedger) => {
    setEditingCustomerId(c.id);
    setCustName(c.name || '');
    setCustPhone(c.phone || '');
    setCustCompany(c.company || '');
    setCustTaxNumber(c.taxNumber || '');
    setCustOpening(String(Number(c.openingBalance) || 0));
    setCustEmail(c.email || '');
    setCustAddress(c.address || '');
    setCustCreditLimit(String(Number(c.creditLimit) || 0));
    setCustNotes(c.notes || '');
    setShowAddCustomerForm(true);
  };

  const resetCustomerForm = () => {
    setEditingCustomerId(null);
    setCustName('');
    setCustPhone('');
    setCustCompany('');
    setCustTaxNumber('');
    setCustOpening('0');
    setCustEmail('');
    setCustAddress('');
    setCustCreditLimit('0');
    setCustNotes('');
    setShowAddCustomerForm(false);
  };

  const [recCustomerId, setRecCustomerId] = useState('');
  const [recCustomerName, setRecCustomerName] = useState('');
  const [recCustomerPhone, setRecCustomerPhone] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recAccount, setRecAccount] = useState<TreasuryAccount>('cash');
  const [recRefInvoice, setRecRefInvoice] = useState('');
  const [recNotes, setRecNotes] = useState('');
  const [recShowStamp, setRecShowStamp] = useState(true);
  const [mobileRecExtraOpen, setMobileRecExtraOpen] = useState(false);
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

  // Treasury opening balances (configured inside Permissions screen; read-only here)
  const treasuryOpening = useMemo(
    () => parseTreasuryOpeningBalances(transfers),
    [transfers],
  );

  const realTransfers = useMemo(
    () => transfers.filter((tr) => !isTreasuryOpeningRecord(tr)),
    [transfers],
  );

  const deferredCustSearch = useDeferredValue(custSearch);
  const deferredSupSearch = useDeferredValue(supSearch);
  const deferredRecSearch = useDeferredValue(recSearch);
  const needsCustomerCalc = subTab === 'receivables' || subTab === 'receipts';
  const needsSupplierCalc = subTab === 'suppliers' || subTab === 'expenses';
  const needsDualPartyCalc = subTab === 'receivables' || subTab === 'suppliers';

  // Compute live customer debt balances, total dealings & latest 2 dealings (only when Customers/Receipts tab is active)
  const customerBalances = useMemo(() => {
    if (!needsCustomerCalc) return [];
    const productById = new Map<string, Product>();
    const productByName = new Map<string, Product>();
    products.forEach((pr) => {
      productById.set(pr.id, pr);
      const nk = pr.name.trim().toLowerCase();
      if (nk && !productByName.has(nk)) productByName.set(nk, pr);
    });

    const getTsMs = (ts?: { toMillis?: () => number; seconds?: number } | Date | null): number => {
      if (!ts) return 0;
      if (ts instanceof Date) return ts.getTime();
      if (typeof ts.toMillis === 'function') return ts.toMillis();
      if (typeof ts.seconds === 'number') return ts.seconds * 1000;
      return 0;
    };

    type CustomerRecentDealing = {
      id: string;
      kind: 'invoice_cash' | 'invoice_credit' | 'receipt' | 'return';
      docCode: string;
      dateMs: number;
      dateLabel: string;
      amount: number;
      summary: string;
      items: {
        code: string;
        name: string;
        qty: number;
        unitCost: number;
        total: number;
        stockQty?: number;
        sellPrice?: number;
      }[];
    };

    const entries = customersLedger.map((c) => ({
      ledger: c,
      phoneKey: (c.phone || '').replace(/\D/g, ''),
      nameKey: c.name.trim().toLowerCase(),
      invoiced: 0,
      totalDealings: 0,
      invoicesCount: 0,
      paidReceipts: 0,
      receiptCount: 0,
      netDebt: Number(c.openingBalance) || 0,
      allDealings: [] as CustomerRecentDealing[],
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
      if (inv.status === 'draft') return;
      const entry = matchEntry(undefined, inv.customerPhone, inv.customerName);
      if (!entry) return;
      const amt = Number(inv.totalAmount) || 0;
      entry.totalDealings += amt;
      entry.invoicesCount += 1;
      const isCredit = inv.status === 'issued';
      if (isCredit) {
        entry.invoiced += amt;
        entry.netDebt += amt;
      }
      entry.allDealings.push({
        id: `inv-${inv.id}`,
        kind: isCredit ? 'invoice_credit' : 'invoice_cash',
        docCode: inv.invoiceCode,
        dateMs: getTsMs(inv.createdAt),
        dateLabel: formatShortDate(inv.createdAt),
        amount: amt,
        summary: [
          isCredit ? 'آجل' : 'نقدي',
          inv.items?.length ? `${inv.items.length} صنف` : '',
          inv.notes ? inv.notes.trim().slice(0, 60) : '',
        ]
          .filter(Boolean)
          .join(' · '),
        items: (inv.items || []).map((it) => {
          const matchedProd =
            (it.productId ? productById.get(it.productId) : undefined) ||
            productByName.get(it.description.trim().toLowerCase());
          return {
            code: generateSmartProductCode(it.description, matchedProd?.brand),
            name: it.description,
            qty: Number(it.qty) || 0,
            unitCost: Number(it.unitPrice) || 0,
            total: Number(((Number(it.qty) || 0) * (Number(it.unitPrice) || 0)).toFixed(3)),
            stockQty: matchedProd?.stockQty,
            sellPrice: matchedProd?.price,
          };
        }),
      });
    });

    receipts.forEach((r) => {
      const entry = matchEntry(r.customerId, r.customerPhone, r.customerName);
      if (entry) {
        const amt = Number(r.amount) || 0;
        entry.paidReceipts += amt;
        entry.receiptCount += 1;
        entry.netDebt -= amt;
        entry.allDealings.push({
          id: `rec-${r.id}`,
          kind: 'receipt',
          docCode: r.receiptCode,
          dateMs: getTsMs(r.createdAt),
          dateLabel: formatShortDate(r.createdAt),
          amount: amt,
          summary: `قبض (${TREASURY_ACCOUNT_LABELS[r.paymentAccount || 'cash']?.ar || 'نقدي'})`,
          items: [],
        });
      }
    });

    returnsLedger
      .filter((ret) => ret.returnType === 'sales')
      .forEach((ret) => {
        const entry = matchEntry(undefined, ret.partyPhone, ret.partyName);
        if (!entry) return;
        const matchedProd =
          (ret.productId ? productById.get(ret.productId) : undefined) ||
          productByName.get(ret.itemName.trim().toLowerCase());
        entry.allDealings.push({
          id: `ret-${ret.id}`,
          kind: 'return',
          docCode: ret.returnCode,
          dateMs: getTsMs(ret.createdAt),
          dateLabel: formatShortDate(ret.createdAt),
          amount: Number(ret.totalAmount) || 0,
          summary: 'مرتجع بيع',
          items: [
            {
              code: generateSmartProductCode(ret.itemName, matchedProd?.brand),
              name: ret.itemName,
              qty: Number(ret.qty) || 0,
              unitCost: Number(ret.unitPrice) || 0,
              total: Number(ret.totalAmount) || 0,
              stockQty: matchedProd?.stockQty,
              sellPrice: matchedProd?.price,
            },
          ],
        });
      });

    return entries.map(
      ({ ledger, invoiced, totalDealings, invoicesCount, paidReceipts, receiptCount, netDebt, allDealings }) => {
        allDealings.sort((a, b) => b.dateMs - a.dateMs);
        return {
          ledger,
          invoiced,
          totalDealings: Number(totalDealings.toFixed(3)),
          invoicesCount,
          paidReceipts,
          receiptCount,
          netDebt: Number(netDebt.toFixed(3)),
          recentDealings: allDealings.slice(0, 2),
        };
      },
    );
  }, [needsCustomerCalc, customersLedger, invoices, receipts, returnsLedger, products]);

  // Dual-party index (customers who are also suppliers — computed only on Customers/Suppliers tabs)
  const dualPartyIndex = useMemo(() => {
    if (!needsDualPartyCalc) {
      return {
        dualParties: [],
        byCustomerId: new Map(),
        bySupplierId: new Map(),
      };
    }
    return buildDualPartyIndex({
      customersLedger,
      suppliers,
      invoices,
      receipts,
      purchases,
      expenses,
    });
  }, [needsDualPartyCalc, customersLedger, suppliers, invoices, receipts, purchases, expenses]);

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

  // Compute live supplier payables + latest 3 dealings (only when Suppliers/Expenses tab is active)
  const supplierBalances = useMemo(() => {
    if (!needsSupplierCalc) return [];
    const productById = new Map<string, Product>();
    const productByName = new Map<string, Product>();
    products.forEach((pr) => {
      productById.set(pr.id, pr);
      const nk = pr.name.trim().toLowerCase();
      if (nk && !productByName.has(nk)) productByName.set(nk, pr);
    });

    const getTsMs = (ts?: { toMillis?: () => number; seconds?: number } | Date | null): number => {
      if (!ts) return 0;
      if (ts instanceof Date) return ts.getTime();
      if (typeof ts.toMillis === 'function') return ts.toMillis();
      if (typeof ts.seconds === 'number') return ts.seconds * 1000;
      return 0;
    };

    return suppliers.map((s) => {
      const normName = s.name.trim().toLowerCase();
      const relatedPurchases = purchases.filter(
        (p) => p.supplierId === s.id || p.supplierName.trim().toLowerCase() === normName,
      );
      const relatedVouchers = expenses.filter(
        (e) =>
          e.isSupplierPayment &&
          ((e.supplierId && e.supplierId === s.id) ||
            (e.supplierName && e.supplierName.trim().toLowerCase() === normName)),
      );
      const relatedReturns = returnsLedger.filter(
        (ret) =>
          ret.returnType === 'purchase' &&
          ret.partyName.trim().toLowerCase() === normName,
      );
      const totalBought = relatedPurchases.reduce((sum, p) => sum + (Number(p.totalAmount) || 0), 0);
      const paidOnPurchases = relatedPurchases.reduce(
        (sum, p) => sum + (Number(p.paidAmount) || 0),
        0,
      );
      const paidViaVouchers = relatedVouchers.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
      const totalPaid = paidOnPurchases + paidViaVouchers;
      const netPayable = Number(((Number(s.openingBalance) || 0) + (totalBought - totalPaid)).toFixed(3));

      type SupplierRecentDealing = {
        id: string;
        kind: 'purchase' | 'voucher' | 'return';
        docCode: string;
        dateMs: number;
        dateLabel: string;
        amount: number;
        summary: string;
        items: {
          code: string;
          name: string;
          qty: number;
          unitCost: number;
          total: number;
          stockQty?: number;
          sellPrice?: number;
        }[];
      };

      const allDealings: SupplierRecentDealing[] = [
        ...relatedPurchases.map((p) => ({
          id: `pur-${p.id}`,
          kind: 'purchase' as const,
          docCode: p.purchaseCode,
          dateMs: getTsMs(p.createdAt),
          dateLabel: formatShortDate(p.createdAt),
          amount: Number(p.totalAmount) || 0,
          summary:
            (Number(p.paidAmount) || 0) >= (Number(p.totalAmount) || 0) - 0.001
              ? 'مسددة'
              : (Number(p.paidAmount) || 0) > 0
                ? `مدفوع ${formatOMR(p.paidAmount)}`
                : 'آجل',
          items: (p.items || []).map((it) => {
            const matchedProd =
              (it.productId ? productById.get(it.productId) : undefined) ||
              productByName.get(it.name.trim().toLowerCase());
            return {
              code: (it.sku || '').trim() || generateSmartProductCode(it.name, matchedProd?.brand),
              name: it.name,
              qty: Number(it.qty) || 0,
              unitCost: Number(it.unitCost) || 0,
              total: Number(((Number(it.qty) || 0) * (Number(it.unitCost) || 0)).toFixed(3)),
              stockQty: matchedProd?.stockQty,
              sellPrice: matchedProd?.price,
            };
          }),
        })),
        ...relatedVouchers.map((e) => ({
          id: `exp-${e.id}`,
          kind: 'voucher' as const,
          docCode: e.voucherCode || `PAY-${e.id.slice(0, 5).toUpperCase()}`,
          dateMs: getTsMs(e.createdAt),
          dateLabel: formatShortDate(e.createdAt),
          amount: Number(e.amount) || 0,
          summary: `سداد (${TREASURY_ACCOUNT_LABELS[e.paymentAccount || 'cash']?.ar || 'نقدي'})`,
          items: [],
        })),
        ...relatedReturns.map((ret) => {
          const matchedProd =
            (ret.productId ? productById.get(ret.productId) : undefined) ||
            productByName.get(ret.itemName.trim().toLowerCase());
          return {
            id: `ret-${ret.id}`,
            kind: 'return' as const,
            docCode: ret.returnCode,
            dateMs: getTsMs(ret.createdAt),
            dateLabel: formatShortDate(ret.createdAt),
            amount: Number(ret.totalAmount) || 0,
            summary: 'مرتجع شراء',
            items: [
              {
                code: generateSmartProductCode(ret.itemName, matchedProd?.brand),
                name: ret.itemName,
                qty: Number(ret.qty) || 0,
                unitCost: Number(ret.unitPrice) || 0,
                total: Number(ret.totalAmount) || 0,
                stockQty: matchedProd?.stockQty,
                sellPrice: matchedProd?.price,
              },
            ],
          };
        }),
      ];

      allDealings.sort((a, b) => b.dateMs - a.dateMs);
      const recentDealings = allDealings.slice(0, 3);

      return { supplier: s, totalBought, totalPaid, paidViaVouchers, netPayable, recentDealings };
    });
  }, [needsSupplierCalc, suppliers, purchases, expenses, returnsLedger, products]);

  const selectedExpSupplierBalance = useMemo(() => {
    if (!expSupplierId && !expSupplierName.trim()) return null;
    const norm = expSupplierName.trim().toLowerCase();
    return (
      supplierBalances.find(
        (sb) =>
          (expSupplierId && sb.supplier.id === expSupplierId) ||
          sb.supplier.name.trim().toLowerCase() === norm,
      ) || null
    );
  }, [supplierBalances, expSupplierId, expSupplierName]);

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

  // Enrich customer options with live balance badge for Receipts dropdown (only when Receipts tab is active)
  const customerOptionsWithBalance = useMemo<EntityOption[]>(
    () =>
      subTab === 'receipts'
        ? customerBalances.map(({ ledger, netDebt }) => ({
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
          }))
        : [],
    [subTab, customerBalances],
  );

  // Enrich supplier options with live balance badge for Payment Voucher supplier-debt dropdown
  const supplierOptionsWithBalance = useMemo<EntityOption[]>(
    () =>
      supplierBalances.map(({ supplier, netPayable }) => ({
        id: supplier.id,
        label: supplier.name,
        sublabel: [supplier.phone, supplier.company].filter(Boolean).join(' · ') || undefined,
        badge:
          netPayable > 0
            ? `دائن ${formatOMR(netPayable)}`
            : netPayable < 0
              ? `مدين ${formatOMR(Math.abs(netPayable))}`
              : 'متزن',
        searchText: `${supplier.phone || ''} ${supplier.company || ''} ${supplier.notes || ''}`,
      })),
    [supplierBalances],
  );

  // Filtered Expenses & Totals
  const filteredExpenses = useMemo(() => {
    return expenses.filter((exp) => {
      if (expAccountFilter !== 'all' && (exp.paymentAccount || 'cash') !== expAccountFilter) {
        return false;
      }
      return smartMatch(
        expSearch,
        exp.voucherCode,
        exp.title,
        exp.category,
        exp.supplierName,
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
        return AR_COLLATOR.compare(a.customerName, b.customerName) * dir;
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
    [filteredReceipts, safeRecPage, PAGE_SIZE],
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
    if (subTab !== 'suppliers') return [];
    const filtered = supplierBalances.filter(({ supplier, netPayable }) => {
      if (supStatusFilter === 'dual' && !dualPartyIndex.bySupplierId.has(supplier.id)) return false;
      if (supStatusFilter === 'credit' && !(netPayable > 0)) return false;
      if (supStatusFilter === 'debit' && !(netPayable < 0)) return false;
      if (supStatusFilter === 'zero' && netPayable !== 0) return false;
      return smartMatch(
        deferredSupSearch,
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
        return AR_COLLATOR.compare(a.supplier.name, b.supplier.name) * dir;
      }
      if (supSortBy === 'amount') {
        return (a.netPayable - b.netPayable) * dir;
      }
      if (supSortBy === 'bought') {
        return (a.totalBought - b.totalBought) * dir;
      }
      if (supSortBy === 'last_tx') {
        const msA = a.recentDealings[0]?.dateMs || 0;
        const msB = b.recentDealings[0]?.dateMs || 0;
        return (msA - msB) * dir;
      }
      const rankA = a.netPayable > 0 ? 2 : a.netPayable < 0 ? 0 : 1;
      const rankB = b.netPayable > 0 ? 2 : b.netPayable < 0 ? 0 : 1;
      if (rankA !== rankB) return (rankA - rankB) * dir;
      return (Math.abs(b.netPayable) - Math.abs(a.netPayable)) * dir;
    });
  }, [subTab, supplierBalances, deferredSupSearch, supStatusFilter, supSortBy, supSortDir, dualPartyIndex]);

  const supTotalPages = Math.max(1, Math.ceil(sortedSuppliers.length / PAGE_SIZE));
  const safeSupPage = Math.min(supPage, supTotalPages);
  const pagedSuppliers = useMemo(
    () => sortedSuppliers.slice((safeSupPage - 1) * PAGE_SIZE, safeSupPage * PAGE_SIZE),
    [sortedSuppliers, safeSupPage, PAGE_SIZE],
  );

  const sortedCustomers = useMemo(() => {
    if (subTab !== 'receivables') return [];
    const filtered = customerBalances.filter(({ ledger, netDebt }) => {
      if (custStatusFilter === 'dual' && !dualPartyIndex.byCustomerId.has(ledger.id)) return false;
      if (custStatusFilter === 'debit' && !(netDebt > 0)) return false;
      if (custStatusFilter === 'credit' && !(netDebt < 0)) return false;
      if (custStatusFilter === 'zero' && netDebt !== 0) return false;
      return smartMatch(
        deferredCustSearch,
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
        return AR_COLLATOR.compare(a.ledger.name, b.ledger.name) * dir;
      }
      if (custSortBy === 'phone') {
        return EN_COLLATOR.compare(a.ledger.phone || '', b.ledger.phone || '') * dir;
      }
      if (custSortBy === 'amount') {
        return (a.netDebt - b.netDebt) * dir;
      }
      if (custSortBy === 'last_tx') {
        const msA = a.recentDealings[0]?.dateMs || 0;
        const msB = b.recentDealings[0]?.dateMs || 0;
        return (msA - msB) * dir;
      }
      const rankA = a.netDebt > 0 ? 2 : a.netDebt < 0 ? 0 : 1;
      const rankB = b.netDebt > 0 ? 2 : b.netDebt < 0 ? 0 : 1;
      if (rankA !== rankB) return (rankA - rankB) * dir;
      return (Math.abs(b.netDebt) - Math.abs(a.netDebt)) * dir;
    });
  }, [subTab, customerBalances, deferredCustSearch, custStatusFilter, custSortBy, custSortDir, dualPartyIndex]);

  const custTotalPages = Math.max(1, Math.ceil(sortedCustomers.length / PAGE_SIZE));
  const safeCustPage = Math.min(custPage, custTotalPages);
  const pagedCustomers = useMemo(
    () => sortedCustomers.slice((safeCustPage - 1) * PAGE_SIZE, safeCustPage * PAGE_SIZE),
    [sortedCustomers, safeCustPage, PAGE_SIZE],
  );

  // Deterministically keep highlighted supplier / customer row visible on arrow navigation or page flip
  const prevSupPageRef = useRef<number>(safeSupPage);
  const prevCustPageRef = useRef<number>(safeCustPage);
  useEffect(() => {
    const supPageChanged = prevSupPageRef.current !== safeSupPage;
    const custPageChanged = prevCustPageRef.current !== safeCustPage;
    prevSupPageRef.current = safeSupPage;
    prevCustPageRef.current = safeCustPage;

    if (subTab === 'suppliers' && (activeSupplierRowIdx >= 0 || supPageChanged)) {
      scrollActiveRowIntoView(rootRef.current, 'suppliers', { forceCenter: supPageChanged });
    } else if (subTab === 'receivables' && (activeCustomerRowIdx >= 0 || custPageChanged)) {
      scrollActiveRowIntoView(rootRef.current, 'customers', { forceCenter: custPageChanged });
    }
  }, [subTab, activeSupplierRowIdx, safeSupPage, activeCustomerRowIdx, safeCustPage]);

  // Desktop keyboard navigation for Suppliers, Customers & Receipts (↑↓, ←→ pages, Enter, Space, F2, F4, PgUp/PgDn, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!rootRef.current || rootRef.current.offsetParent === null) return;
      if (subTab !== 'suppliers' && subTab !== 'receivables' && subTab !== 'receipts') return;

      if (e.key === 'Escape') {
        if (subTab === 'suppliers') {
          if (quickExpSupplierId) { e.preventDefault(); setQuickExpSupplierId(null); return; }
          if (showAddSupplierForm) { e.preventDefault(); resetSupplierForm(); return; }
        }
        if (subTab === 'receivables') {
          if (quickRecCustomerId) { e.preventDefault(); setQuickRecCustomerId(null); return; }
          if (showAddCustomerForm) { e.preventDefault(); resetCustomerForm(); return; }
        }
        return;
      }

      if (e.key === 'F2') {
        if (subTab === 'suppliers' && allowAddSupplier) {
          e.preventDefault();
          resetSupplierForm();
          setShowAddSupplierForm(true);
          return;
        }
        if (subTab === 'receivables' && allowAddCustomer) {
          e.preventDefault();
          resetCustomerForm();
          setShowAddCustomerForm(true);
          return;
        }
      }

      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (inEditable) return;

      if (subTab === 'suppliers' && pagedSuppliers.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveSupplierRowIdx((prev) =>
            prev < 0 ? 0 : Math.min(pagedSuppliers.length - 1, prev + 1),
          );
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveSupplierRowIdx((prev) => (prev <= 0 ? 0 : prev - 1));
          return;
        }
        if (
          (e.key === 'PageDown' ||
            (e.key === 'ArrowLeft' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)) &&
          supTotalPages > 1 &&
          safeSupPage < supTotalPages
        ) {
          e.preventDefault();
          setSupPage((p) => Math.min(supTotalPages, p + 1));
          setActiveSupplierRowIdx(0);
          return;
        }
        if (
          (e.key === 'PageUp' ||
            (e.key === 'ArrowRight' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)) &&
          supTotalPages > 1 &&
          safeSupPage > 1
        ) {
          e.preventDefault();
          setSupPage((p) => Math.max(1, p - 1));
          setActiveSupplierRowIdx(0);
          return;
        }
        const activeEntry =
          (activeSupplierRowIdx >= 0 ? pagedSuppliers[activeSupplierRowIdx] : null) ||
          (selectedSupplierIds.size === 1
            ? pagedSuppliers.find((x) => selectedSupplierIds.has(x.supplier.id)) || null
            : null);
        if (activeEntry) {
          if (e.key === ' ') {
            e.preventDefault();
            setSelectedSupplierIds((prev) => {
              const next = new Set(prev);
              if (next.has(activeEntry.supplier.id)) next.delete(activeEntry.supplier.id);
              else next.add(activeEntry.supplier.id);
              return next;
            });
            return;
          }
          if (e.key === 'Enter' && allowAddSupplier && onUpdateSupplier) {
            e.preventDefault();
            openSupplierForEdit(activeEntry.supplier);
            return;
          }
          if (e.key === 'F4') {
            e.preventDefault();
            setQuickExpSupplierId(activeEntry.supplier.id);
            setQuickExpAmount(
              activeEntry.netPayable > 0 ? String(Number(activeEntry.netPayable.toFixed(3))) : '',
            );
            setQuickExpNotes('');
            return;
          }
        }
      }

      if (subTab === 'receivables' && pagedCustomers.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveCustomerRowIdx((prev) =>
            prev < 0 ? 0 : Math.min(pagedCustomers.length - 1, prev + 1),
          );
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveCustomerRowIdx((prev) => (prev <= 0 ? 0 : prev - 1));
          return;
        }
        if (
          (e.key === 'PageDown' ||
            (e.key === 'ArrowLeft' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)) &&
          custTotalPages > 1 &&
          safeCustPage < custTotalPages
        ) {
          e.preventDefault();
          setCustPage((p) => Math.min(custTotalPages, p + 1));
          setActiveCustomerRowIdx(0);
          return;
        }
        if (
          (e.key === 'PageUp' ||
            (e.key === 'ArrowRight' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)) &&
          custTotalPages > 1 &&
          safeCustPage > 1
        ) {
          e.preventDefault();
          setCustPage((p) => Math.max(1, p - 1));
          setActiveCustomerRowIdx(0);
          return;
        }
        const activeEntry =
          (activeCustomerRowIdx >= 0 ? pagedCustomers[activeCustomerRowIdx] : null) ||
          (selectedCustomerIds.size === 1
            ? pagedCustomers.find((x) => selectedCustomerIds.has(x.ledger.id)) || null
            : null);
        if (activeEntry) {
          if (e.key === ' ') {
            e.preventDefault();
            setSelectedCustomerIds((prev) => {
              const next = new Set(prev);
              if (next.has(activeEntry.ledger.id)) next.delete(activeEntry.ledger.id);
              else next.add(activeEntry.ledger.id);
              return next;
            });
            return;
          }
          if (e.key === 'Enter' && allowAddCustomer) {
            e.preventDefault();
            openEditCustomer(activeEntry.ledger);
            return;
          }
          if (e.key === 'F4') {
            e.preventDefault();
            setQuickRecCustomerId(activeEntry.ledger.id);
            setQuickRecAmount(
              activeEntry.netDebt > 0 ? String(Number(activeEntry.netDebt.toFixed(3))) : '',
            );
            setQuickRecRefInvoice('');
            setQuickRecNotes('');
            return;
          }
        }
      }
      if (subTab === 'receipts' && recTotalPages > 1) {
        if (
          (e.key === 'PageDown' ||
            (e.key === 'ArrowLeft' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)) &&
          safeRecPage < recTotalPages
        ) {
          e.preventDefault();
          setRecPage((p) => Math.min(recTotalPages, p + 1));
          return;
        }
        if (
          (e.key === 'PageUp' ||
            (e.key === 'ArrowRight' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)) &&
          safeRecPage > 1
        ) {
          e.preventDefault();
          setRecPage((p) => Math.max(1, p - 1));
          return;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    subTab,
    pagedSuppliers,
    pagedCustomers,
    activeSupplierRowIdx,
    activeCustomerRowIdx,
    selectedSupplierIds,
    selectedCustomerIds,
    safeSupPage,
    supTotalPages,
    safeCustPage,
    custTotalPages,
    safeRecPage,
    recTotalPages,
    allowAddSupplier,
    allowAddCustomer,
    onUpdateSupplier,
    showAddSupplierForm,
    showAddCustomerForm,
    quickExpSupplierId,
    quickRecCustomerId,
  ]);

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
    <div ref={rootRef} className="space-y-4">
      {/* Section Header & Sub-tabs (Contextual per lockedView) */}
      {lockedView === 'receipts' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 rounded-xl bg-white border border-emerald-200/90 border-t-4 border-t-emerald-600 px-3 sm:px-4 py-2 sm:py-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 shrink-0">
              <Receipt className="h-4 w-4 sm:h-5 sm:w-5" />
            </span>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-emerald-950">
                <span className="sm:hidden">سند قبض ({receipts.length})</span>
                <span className="hidden sm:inline">سند قبض — تحصيل مقبوضات العملاء ({receipts.length})</span>
              </h3>
              <p className="hidden sm:block text-xs text-slate-500">
                يُضاف المبلغ تلقائياً إلى الخزينة أو البنك ويُخصم من رصيد مديونية العميل.
              </p>
            </div>
          </div>
        </div>
      ) : lockedView === 'expenses' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white border border-rose-200/90 border-t-4 border-t-rose-700 px-4 py-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-rose-50 border border-rose-200 text-rose-700 shrink-0">
              <Coins className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-extrabold text-rose-950">
                سند صرف — المصروفات والمدفوعات ({expenses.length})
              </h3>
              <p className="text-xs text-slate-500">
                يُخصم المبلغ تلقائياً من رصيد الخزينة النقدية أو الحساب البنكي المحدد.
              </p>
            </div>
          </div>
        </div>
      ) : lockedView === 'customers' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white border border-emerald-200/90 border-t-4 border-t-emerald-600 px-4 py-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 shrink-0">
              <Users className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-extrabold text-emerald-950">
                دليل العملاء والمديونيات ({customersLedger.length})
              </h3>
              <p className="text-xs text-slate-500">
                إدارة حسابات العملاء، الأرصدة المدينة، سندات القبض، وكشوف الحسابات.
              </p>
            </div>
          </div>
        </div>
      ) : lockedView === 'suppliers' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white border border-rose-200/90 border-t-4 border-t-rose-700 px-4 py-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-rose-50 border border-rose-200 text-rose-700 shrink-0">
              <Truck className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-extrabold text-rose-950">
                دليل الموردين والديون ({suppliers.length})
              </h3>
              <p className="text-xs text-slate-500">
                إدارة حسابات الموردين، فواتير المشتريات، والمدفوعات المستحقة.
              </p>
            </div>
          </div>
        </div>
      ) : lockedView === 'treasury' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white border border-slate-200 px-4 py-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <Wallet className="h-5 w-5 text-indigo-700 shrink-0" />
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                الخزينة والبنوك والتحويلات المالية
              </h3>
              <p className="text-xs text-slate-500">متابعة الأرصدة النقدية والبنكية والتحويلات المالية.</p>
            </div>
          </div>
        </div>
      ) : (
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
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 min-h-[40px] text-xs font-bold transition-colors ${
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
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 min-h-[40px] text-xs font-bold transition-colors ${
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
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 min-h-[40px] text-xs font-bold transition-colors ${
                    subTab === 'expenses'
                      ? 'bg-rose-700 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Coins className="h-4 w-4" />
                  سند صرف ({expenses.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('receipts')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 min-h-[40px] text-xs font-bold transition-colors ${
                    subTab === 'receipts'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Receipt className="h-4 w-4" />
                  سند قبض ({receipts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('receivables')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 min-h-[40px] text-xs font-bold transition-colors ${
                    subTab === 'receivables'
                      ? 'bg-teal-600 text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Users className="h-4 w-4" />
                  العملاء والمديونيات ({customersLedger.length})
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* LIVE TREASURY BALANCES BAR AT TOP (always visible in Treasury & Transfers, Payment Vouchers & Receipt Vouchers so live balances appear immediately on the same screen) */}
      {(subTab === 'treasury' || subTab === 'expenses' || subTab === 'receipts') &&
        canManageAccounting &&
        allowTreasuryBalances && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sticky top-0 z-10 bg-slate-50/95 backdrop-blur-xs py-1">
            <div className="rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white px-3.5 py-2.5 shadow-sm flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] sm:text-xs text-emerald-100 font-semibold">الخزينة (كاش)</div>
                <div className="text-[10px] text-emerald-200/90 tabular-nums">
                  افتتاحي: {formatOMR(treasuryOpening.cash)}
                </div>
              </div>
              <span className="text-sm sm:text-base font-extrabold tabular-nums whitespace-nowrap">
                {formatOMR(balances.cash)}
              </span>
            </div>
            <div className="rounded-xl bg-gradient-to-br from-rose-700 to-red-900 text-white px-3.5 py-2.5 shadow-sm flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] sm:text-xs text-rose-100 font-semibold">بنك مسقط</div>
                <div className="text-[10px] text-rose-200/90 tabular-nums">
                  افتتاحي: {formatOMR(treasuryOpening.bank_muscat)}
                </div>
              </div>
              <span className="text-sm sm:text-base font-extrabold tabular-nums whitespace-nowrap">
                {formatOMR(balances.bank_muscat)}
              </span>
            </div>
            <div className="rounded-xl bg-gradient-to-br from-sky-700 to-indigo-900 text-white px-3.5 py-2.5 shadow-sm flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] sm:text-xs text-sky-100 font-semibold">بنك عمان العربي</div>
                <div className="text-[10px] text-sky-200/90 tabular-nums">
                  افتتاحي: {formatOMR(treasuryOpening.oman_arab_bank)}
                </div>
              </div>
              <span className="text-sm sm:text-base font-extrabold tabular-nums whitespace-nowrap">
                {formatOMR(balances.oman_arab_bank)}
              </span>
            </div>
            <div className="rounded-xl bg-gradient-to-br from-slate-800 to-slate-950 text-white px-3.5 py-2.5 shadow-sm flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] sm:text-xs text-slate-300 font-semibold">إجمالي الأرصدة</div>
                <div className="text-[10px] text-slate-400 tabular-nums">
                  افتتاحي: {formatOMR(treasuryOpening.cash + treasuryOpening.bank_muscat + treasuryOpening.oman_arab_bank)}
                </div>
              </div>
              <span className="text-sm sm:text-base font-extrabold text-amber-300 tabular-nums whitespace-nowrap">
                {formatOMR(balances.cash + balances.bank_muscat + balances.oman_arab_bank)}
              </span>
            </div>
          </div>
        )}

      {/* 1. TREASURY & BANKS TAB */}
      {subTab === 'treasury' && canManageAccounting && (
        <div className="space-y-3">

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
                    {allowTreasuryBalances ? ` (${formatOMR(balances[acc])})` : ''}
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
                    {allowTreasuryBalances ? ` (${formatOMR(balances[acc])})` : ''}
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
            {realTransfers.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">لا توجد ترحيلات مسجلة بعد.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {realTransfers.map((tr) => (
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
        <div className="space-y-3">
          <div className="rounded-2xl border border-rose-200/90 border-r-4 border-r-rose-700 bg-white p-3.5 space-y-3">
            {/* Top Bar: Title + Add/Import + Selection Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold text-rose-950 flex items-center gap-2">
                <Building2 className="h-4 w-4 text-rose-700" />
                دليل الموردين والديون ({suppliers.length})
              </h4>
              <div className="flex flex-wrap items-center gap-1.5">
                {allowAddSupplier && (
                  <button
                    type="button"
                    onClick={() => {
                      if (showAddSupplierForm && !editingSupplierId) {
                        resetSupplierForm();
                      } else {
                        resetSupplierForm();
                        setShowAddSupplierForm(true);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    مورد جديد
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => downloadExcelTemplate('suppliers')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  قالب
                </button>
                <button
                  type="button"
                  onClick={() => supExcelRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <Upload className="h-3.5 w-3.5" />
                  استيراد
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

            {showAddSupplierForm && allowAddSupplier && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3"
                onClick={resetSupplierForm}
              >
              <form
                onClick={(e) => e.stopPropagation()}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const trimmedName = supName.trim();
                  if (trimmedName.length < 2) {
                    onToast('يرجى إدخال اسم المورد (حرفان على الأقل).', 'warning');
                    return;
                  }
                  setBusy(true);
                  try {
                    const payload = {
                      name: trimmedName,
                      phone: supPhone.trim(),
                      company: supCompany.trim(),
                      taxNumber: supTaxNumber.trim().slice(0, 40),
                      email: supEmail.trim().slice(0, 120),
                      address: supAddress.trim().slice(0, 180),
                      creditLimit: Number(supCreditLimit) > 0 ? Number(supCreditLimit) : 0,
                      notes: supNotes.trim().slice(0, 280),
                      openingBalance: Number(supBalance) || 0,
                    };
                    if (editingSupplierId && onUpdateSupplier) {
                      await onUpdateSupplier(editingSupplierId, payload);
                    } else {
                      await onAddSupplier(payload);
                    }
                    resetSupplierForm();
                  } catch (err) {
                    console.error('Supplier save error:', err);
                    onToast('تعذّر حفظ بيانات المورد، تحقق من الصلاحيات وحاول مجدداً.', 'error');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-2xl border-2 border-rose-300 bg-white shadow-2xl p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-rose-100">
                  <span className="text-sm font-extrabold text-rose-950">
                    {editingSupplierId ? `تعديل بيانات المورد: ${supName}` : 'إضافة مورد جديد ببيانات كاملة'}
                  </span>
                  <button
                    type="button"
                    onClick={resetSupplierForm}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
                  >
                    <X className="h-3.5 w-3.5" />
                    إغلاق
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">اسم المورد *</label>
                    <input
                      type="text"
                      required
                      autoFocus
                      placeholder="اسم المورد *"
                      value={supName}
                      onChange={(e) => setSupName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">رقم الهاتف</label>
                    <input
                      type="tel"
                      dir="ltr"
                      placeholder="99XXXXXX"
                      value={supPhone}
                      onChange={(e) => setSupPhone(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">الشركة / الجهة</label>
                    <input
                      type="text"
                      placeholder="اسم الشركة أو الوكيل"
                      value={supCompany}
                      onChange={(e) => setSupCompany(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">الرصيد الافتتاحي له (ر.ع.)</label>
                    <input
                      type="number"
                      step="0.001"
                      placeholder="0.000"
                      value={supBalance}
                      onChange={(e) => setSupBalance(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">الحد الائتماني (ر.ع.)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.001"
                      placeholder="0.000"
                      value={supCreditLimit}
                      onChange={(e) => setSupCreditLimit(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">الرقم الضريبي (VAT)</label>
                    <input
                      type="text"
                      dir="auto"
                      placeholder="الرقم الضريبي"
                      value={supTaxNumber}
                      onChange={(e) => setSupTaxNumber(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">العنوان / المدينة</label>
                    <input
                      type="text"
                      placeholder="صلالة / مسقط / دبي..."
                      value={supAddress}
                      onChange={(e) => setSupAddress(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">البريد الإلكتروني</label>
                    <input
                      type="email"
                      dir="ltr"
                      placeholder="supplier@company.com"
                      value={supEmail}
                      onChange={(e) => setSupEmail(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-end gap-2">
                    <div className="flex-1">
                      <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">ملاحظات</label>
                      <input
                        type="text"
                        placeholder="شروط السداد / مسؤول المبيعات / ملاحظات..."
                        value={supNotes}
                        onChange={(e) => setSupNotes(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-8 shrink-0 rounded-lg bg-rose-700 px-4 text-xs font-extrabold text-white hover:bg-rose-800 disabled:opacity-60"
                    >
                      {editingSupplierId ? 'حفظ التعديل' : 'حفظ المورد'}
                    </button>
                  </div>
                </div>
              </form>
              </div>
            )}

            {/* Action Toolbar for Selected Suppliers */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={selectedSupplierIds.size !== 1}
                  onClick={() => {
                    const id = Array.from(selectedSupplierIds)[0];
                    const found = supplierBalances.find((x) => x.supplier.id === id);
                    if (!found) return;
                    setQuickExpSupplierId(id);
                    setQuickExpAmount(found.netPayable > 0 ? String(Number(found.netPayable.toFixed(3))) : '');
                    setQuickExpNotes('');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-2.5 py-1.5 font-bold text-white hover:bg-rose-800 disabled:opacity-40"
                >
                  <Coins className="h-3.5 w-3.5" />
                  سند صرف
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const chosen = supplierBalances.filter((x) => selectedSupplierIds.has(x.supplier.id));
                    const target = chosen.length > 0 ? chosen : sortedSuppliers;
                    if (target.length === 0) return onToast('لا يوجد موردون للتصدير.', 'warning');
                    exportTableToExcel({
                      fileName: `suppliers-${new Date().toISOString().slice(0, 10)}.xlsx`,
                      sheetName: 'الموردون',
                      headers: ['الاسم', 'الهاتف', 'الشركة', 'المشتريات', 'صافي الرصيد (ر.ع.)'],
                      rows: target.map((x) => [
                        x.supplier.name,
                        x.supplier.phone || '',
                        x.supplier.company || '',
                        Number(x.totalBought.toFixed(3)),
                        Number(x.netPayable.toFixed(3)),
                      ]),
                    });
                    onToast(`تم تصدير ${target.length} مورد إلى Excel`, 'success');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  تصدير Excel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const chosen = supplierBalances.filter((x) => selectedSupplierIds.has(x.supplier.id));
                    const target = chosen.length > 0 ? chosen : pagedSuppliers;
                    const text = target
                      .map((x, i) => `${i + 1}. ${x.supplier.name} (${x.supplier.phone || '—'}) — الرصيد: ${formatOMR(x.netPayable)}`)
                      .join('\n');
                    navigator.clipboard?.writeText(text).then(() => onToast('تم نسخ بيانات الموردين للمشاركة.', 'success'));
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 font-bold text-sky-800 hover:bg-sky-100"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  مشاركة
                </button>
                {allowDeleteSupplier && (
                  <button
                    type="button"
                    disabled={selectedSupplierIds.size === 0}
                    onClick={() => {
                      const targets = suppliers.filter((s) => selectedSupplierIds.has(s.id));
                      void handleSafeDeleteSuppliers(targets);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    حذف ({selectedSupplierIds.size})
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                {(
                  [
                    { id: 'name', label: 'الاسم' },
                    { id: 'amount', label: 'المبلغ' },
                    { id: 'status', label: 'الحالة' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => toggleSupSort(s.id)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold ${
                      supSortBy === s.id
                        ? 'bg-rose-700 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <ArrowUpDown className="h-3 w-3" />
                    {s.label}
                  </button>
                ))}
                <select
                  value={supStatusFilter}
                  onChange={(e) => {
                    setSupStatusFilter(e.target.value as 'all' | 'credit' | 'debit' | 'zero' | 'dual');
                    setSupPage(1);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                >
                  <option value="all">الكل ({supplierBalances.length})</option>
                  <option value="credit">دائن (له)</option>
                  <option value="debit">مدين (لنا)</option>
                  <option value="zero">متزن</option>
                  {dualPartyIndex.dualParties.length > 0 && (
                    <option value="dual">مورد وعميل ({dualPartyIndex.dualParties.length})</option>
                  )}
                </select>
              </div>
            </div>

            {/* Centered Floating Modal Quick Payment Voucher for Selected Supplier */}
            {quickExpSupplierId && (() => {
              const entry = supplierBalances.find((x) => x.supplier.id === quickExpSupplierId);
              if (!entry) return null;
              return (
                <div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3"
                  onClick={() => setQuickExpSupplierId(null)}
                >
                <form
                  onClick={(e) => e.stopPropagation()}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const amt = Number(quickExpAmount) || 0;
                    if (amt <= 0) return onToast('أدخل مبلغ سند الصرف بشكل صحيح.', 'warning');
                    setBusy(true);
                    try {
                      await onRecordExpense({
                        title: `دفعة للمورد: ${entry.supplier.name}`,
                        category: 'دفعات موردين',
                        amount: amt,
                        paymentAccount: quickExpAccount,
                        supplierId: entry.supplier.id,
                        supplierName: entry.supplier.name,
                        notes: quickExpNotes.trim().slice(0, 250),
                        createdBy: actorUid,
                        createdByName: actorName,
                      });
                      setQuickExpSupplierId(null);
                      setQuickExpAmount('');
                      setQuickExpNotes('');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="w-full max-w-xl rounded-2xl border-2 border-rose-300 bg-white shadow-2xl p-4 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-rose-100">
                    <span className="text-sm font-extrabold text-rose-950">
                      سند صرف مباشر للمورد: {entry.supplier.name} (الرصيد: {formatOMR(entry.netPayable)})
                    </span>
                    <button type="button" onClick={() => setQuickExpSupplierId(null)} className="rounded-lg border border-slate-200 p-1 bg-white text-slate-500 hover:bg-slate-100">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="number"
                      step="0.001"
                      min="0.001"
                      required
                      autoFocus
                      placeholder="المبلغ المصروف (ر.ع.) *"
                      value={quickExpAmount}
                      onChange={(e) => setQuickExpAmount(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-bold"
                    />
                    <select
                      value={quickExpAccount}
                      onChange={(e) => setQuickExpAccount(e.target.value as TreasuryAccount)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold"
                    >
                      {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                        <option key={acc} value={acc}>{TREASURY_ACCOUNT_LABELS[acc].ar}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      placeholder="ملاحظات سند الصرف..."
                      value={quickExpNotes}
                      onChange={(e) => setQuickExpNotes(e.target.value)}
                      className="sm:col-span-2 rounded-lg border border-slate-300 bg-white px-3 py-2"
                    />
                    <button type="submit" disabled={busy} className="sm:col-span-2 rounded-lg bg-rose-700 px-4 py-2 font-extrabold text-white hover:bg-rose-800">
                      حفظ سند الصرف
                    </button>
                  </div>
                </form>
                </div>
              );
            })()}

            {supplierBalances.length > 0 && (
              <div className="space-y-2">
                {/* Smart Search directly ABOVE Supplier Names */}
                <div className="relative">
                  <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-rose-600" />
                  <input
                    type="search"
                    value={supSearch}
                    onChange={(e) => {
                      setSupSearch(e.target.value);
                      setSupPage(1);
                    }}
                    placeholder="بحث ذكي بأي جزء من اسم المورد أو الهاتف أو الشركة..."
                    className="w-full h-9 rounded-xl border-2 border-rose-200 bg-white pr-9 pl-3 text-xs font-bold focus:border-rose-600 focus:outline-none"
                  />
                </div>

                {/* Desktop Keyboard Hint Strip for Suppliers */}
                <div className="hidden sm:flex flex-wrap items-center gap-3 px-2 text-[10.5px] font-bold text-slate-500 select-none">
                  <span className="inline-flex items-center gap-1 text-rose-700">
                    <Keyboard className="h-3.5 w-3.5" />
                    تحكم الموردين:
                  </span>
                  <span>ضغطة: تحديد</span>
                  <span>ضغطتان / <kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">Enter</kbd>: تعديل</span>
                  <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">F2</kbd> مورد جديد</span>
                  <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">F4</kbd> سند صرف</span>
                  <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">↑↓</kbd> تنقل</span>
                  <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">←→</kbd> الصفحات</span>
                  <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">Space</kbd> اختيار</span>
                </div>

                {/* Compact Structured Table (Balance directly beside Name — no huge gap!) */}
                <div className="rounded-xl border border-slate-200 overflow-x-auto bg-white">
                  {pagedSuppliers.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">لا توجد نتائج مطابقة.</div>
                  ) : (
                    <table className="w-full text-start text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-rose-200/80 bg-rose-50/70 text-[11px] font-extrabold text-rose-950">
                          <th className="py-2 px-2 w-8 text-center">
                            <input
                              type="checkbox"
                              checked={pagedSuppliers.length > 0 && pagedSuppliers.every((x) => selectedSupplierIds.has(x.supplier.id))}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedSupplierIds(new Set(pagedSuppliers.map((x) => x.supplier.id)));
                                else setSelectedSupplierIds(new Set());
                              }}
                            />
                          </th>
                          <th
                            onClick={() => toggleSupSort('name')}
                            title="اضغط للفرز حسب اسم المورد"
                            className="py-2 px-2 text-start max-w-[230px] cursor-pointer select-none hover:bg-rose-100/80 transition-colors"
                          >
                            <span className="inline-flex items-center gap-1">
                              اسم المورد
                              <span className="text-[10px] text-rose-600">{supSortBy === 'name' ? (supSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                            </span>
                          </th>
                          <th
                            onClick={() => toggleSupSort('amount')}
                            title="اضغط للفرز حسب الرصيد"
                            className="py-2 px-2.5 text-end whitespace-nowrap w-40 cursor-pointer select-none hover:bg-rose-100/80 transition-colors"
                          >
                            <span className="inline-flex items-center gap-1">
                              الرصيد والحالة
                              <span className="text-[10px] text-rose-600">{supSortBy === 'amount' ? (supSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                            </span>
                          </th>
                          <th
                            onClick={() => toggleSupSort('last_tx')}
                            title="اضغط للفرز حسب أحدث تعامل"
                            className="py-2 px-2 text-start cursor-pointer select-none hover:bg-rose-100/80 transition-colors"
                          >
                            <span className="inline-flex items-center gap-1">
                              آخر 3 فواتير / تعاملات ورموز الأصناف
                              <span className="text-[10px] text-rose-600">{supSortBy === 'last_tx' ? (supSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                            </span>
                          </th>
                          <th
                            onClick={() => toggleSupSort('bought')}
                            title="اضغط للفرز حسب إجمالي المشتريات"
                            className="hidden md:table-cell py-2 px-2 text-end whitespace-nowrap w-28 cursor-pointer select-none hover:bg-rose-100/80 transition-colors"
                          >
                            <span className="inline-flex items-center gap-1">
                              إجمالي المشتريات
                              <span className="text-[10px] text-rose-600">{supSortBy === 'bought' ? (supSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                            </span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pagedSuppliers.map(({ supplier, totalBought, netPayable, recentDealings }, sIdx) => {
                          const statusLabel = netPayable > 0 ? 'دائن' : netPayable < 0 ? 'مدين' : 'متزن';
                          const statusCls =
                            netPayable > 0
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : netPayable < 0
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200';
                          const isChecked = selectedSupplierIds.has(supplier.id);
                          const isRowActive = sIdx === activeSupplierRowIdx;
                          return (
                            <tr
                              key={supplier.id}
                              data-kbd-active-row={isRowActive ? 'suppliers' : undefined}
                              title="ضغطة للتحديد · ضغطتان (أو Enter) لتعديل المورد · F4 لسند صرف مباشر"
                              onClick={() => setActiveSupplierRowIdx(sIdx)}
                              onDoubleClick={() => {
                                setActiveSupplierRowIdx(sIdx);
                                if (allowAddSupplier && onUpdateSupplier) {
                                  openSupplierForEdit(supplier);
                                }
                              }}
                              className={`cursor-pointer transition-colors select-none ${
                                isRowActive
                                  ? 'bg-rose-50 ring-2 ring-inset ring-rose-400/80'
                                  : editingSupplierId === supplier.id
                                    ? 'bg-rose-100/80'
                                    : isChecked
                                      ? 'bg-rose-50/50'
                                      : 'bg-white hover:bg-slate-50/70'
                              }`}
                            >
                              <td className="py-1.5 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() =>
                                    setSelectedSupplierIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(supplier.id)) next.delete(supplier.id);
                                      else next.add(supplier.id);
                                      return next;
                                    })
                                  }
                                />
                              </td>
                              <td className="py-1.5 px-2 font-bold text-slate-900 max-w-[260px]">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="truncate">{supplier.name}</span>
                                  {dualPartyIndex.bySupplierId.has(supplier.id) && (
                                    <span
                                      title="هذا المورد مسجل أيضاً كعميل — انظر المقاصة في عمود الرصيد"
                                      className="shrink-0 inline-flex items-center gap-0.5 rounded bg-indigo-100 border border-indigo-200 px-1.5 py-0.5 text-[9.5px] font-extrabold text-indigo-800"
                                    >
                                      <ArrowLeftRight className="h-2.5 w-2.5" />
                                      مورد وعميل
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-1.5 px-2.5 text-end whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5">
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
                                </span>
                                <div className="mt-0.5 text-[9.5px] font-semibold text-slate-400 tabular-nums">
                                  افتتاحي: {formatOMR(Number(supplier.openingBalance) || 0)}
                                </div>
                                {(() => {
                                  const dm = dualPartyIndex.bySupplierId.get(supplier.id);
                                  if (!dm) return null;
                                  const desc = describeDualNetCombined(dm.netCombined);
                                  return (
                                    <div className="mt-0.5 text-[10px] font-bold text-indigo-800 tabular-nums">
                                      عليه كعميل: {formatOMR(dm.customerNetDebt)} ·{' '}
                                      <span
                                        className={
                                          desc.tone === 'payable'
                                            ? 'text-rose-700'
                                            : desc.tone === 'receivable'
                                              ? 'text-emerald-700'
                                              : 'text-slate-600'
                                        }
                                      >
                                        {desc.shortLabel}: {formatOMR(Math.abs(dm.netCombined))}
                                      </span>
                                    </div>
                                  );
                                })()}
                              </td>
                              <td className="py-1.5 px-2 text-[11px] whitespace-normal break-words align-top" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                                {recentDealings.length === 0 ? (
                                  <span className="text-slate-400 text-[10.5px]">لا توجد تعاملات مسجلة بعد</span>
                                ) : (
                                  <div className="space-y-1.5">
                                    {recentDealings.map((dl) => {
                                      const tagCls =
                                        dl.kind === 'purchase'
                                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                                          : dl.kind === 'voucher'
                                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                            : 'bg-amber-50 text-amber-800 border-amber-200';
                                      return (
                                        <div key={dl.id} className="flex flex-wrap items-center gap-x-1.5 gap-y-1 leading-relaxed whitespace-normal break-words">
                                          <span className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-extrabold ${tagCls}`}>
                                            {dl.docCode}
                                          </span>
                                          <span className="font-extrabold text-slate-800 tabular-nums text-[10.5px]">
                                            {formatOMR(dl.amount)}
                                          </span>
                                          <span className="text-[10px] text-slate-500">
                                            ({dl.summary} · {dl.dateLabel})
                                          </span>
                                          {dl.items.length > 0 && (
                                            <span className="inline-flex flex-wrap items-center gap-1">
                                              {dl.items.slice(0, 5).map((it, iIdx) => (
                                                <button
                                                  key={`${dl.id}-${iIdx}`}
                                                  type="button"
                                                  onMouseEnter={(e) => {
                                                    const r = e.currentTarget.getBoundingClientRect();
                                                    setHoveredCodeTip({
                                                      code: it.code,
                                                      name: it.name,
                                                      qty: it.qty,
                                                      unitCost: it.unitCost,
                                                      total: it.total,
                                                      docCode: dl.docCode,
                                                      dateLabel: dl.dateLabel,
                                                      stockQty: it.stockQty,
                                                      sellPrice: it.sellPrice,
                                                      x: Math.min(window.innerWidth - 270, Math.max(12, r.left)),
                                                      y: r.top,
                                                    });
                                                  }}
                                                  onMouseLeave={() => setHoveredCodeTip(null)}
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    const r = e.currentTarget.getBoundingClientRect();
                                                    setHoveredCodeTip((prev) =>
                                                      prev && prev.code === it.code && prev.docCode === dl.docCode
                                                        ? null
                                                        : {
                                                            code: it.code,
                                                            name: it.name,
                                                            qty: it.qty,
                                                            unitCost: it.unitCost,
                                                            total: it.total,
                                                            docCode: dl.docCode,
                                                            dateLabel: dl.dateLabel,
                                                            stockQty: it.stockQty,
                                                            sellPrice: it.sellPrice,
                                                            x: Math.min(window.innerWidth - 270, Math.max(12, r.left)),
                                                            y: r.top,
                                                          },
                                                    );
                                                  }}
                                                  title={`${it.name} — الكمية: ${it.qty} × ${formatOMR(it.unitCost)} = ${formatOMR(it.total)}`}
                                                  className="inline-flex items-center rounded bg-sky-50 border border-sky-200 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-sky-800 underline decoration-dotted hover:bg-sky-600 hover:text-white hover:border-sky-600 transition-colors cursor-help"
                                                >
                                                  {it.code}
                                                </button>
                                              ))}
                                              {dl.items.length > 5 && (
                                                <span className="text-[9.5px] font-bold text-slate-400">
                                                  +{dl.items.length - 5}
                                                </span>
                                              )}
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </td>
                              <td className="hidden md:table-cell py-1.5 px-2 text-end font-semibold text-slate-700 tabular-nums whitespace-nowrap">
                                {formatOMR(totalBought)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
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
                        onClick={() => {
                          setSupPage((p) => Math.max(1, p - 1));
                          setActiveSupplierRowIdx(0);
                        }}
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
                        onClick={() => {
                          setSupPage((p) => Math.min(supTotalPages, p + 1));
                          setActiveSupplierRowIdx(0);
                        }}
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

      {/* 3. EXPENSES TAB (سند الصرف + سداد دين مورد + إضافة بند جديد + 3 تصاميم طباعة) */}
      {subTab === 'expenses' && canManageAccounting && (
        <div className="space-y-5">
          {(() => {
            const handleSubmitExpense = async (printAfter: boolean) => {
              const amt = Number(expAmount) || 0;
              if (amt <= 0) {
                onToast('أدخل مبلغ سند الصرف بشكل صحيح.', 'warning');
                return;
              }
              if (expIsSupplierPayment && !expSupplierName.trim()) {
                onToast('اختر اسم المورد لسداد الدين من قائمة الموردين.', 'warning');
                return;
              }
              if (!expIsSupplierPayment && !expCategory.trim()) {
                onToast('اختر أو اكتب بند حساب المصروف أولاً.', 'warning');
                return;
              }
              const effectiveTitle = expIsSupplierPayment
                ? (expTitle.trim() || `سداد دين للمورد ${expSupplierName.trim()}`).slice(0, 140)
                : expTitle.trim().slice(0, 140);
              if (!effectiveTitle) {
                onToast('أدخل بيان سند الصرف بشكل صحيح.', 'warning');
                return;
              }
              const voucherCode = generateCode('PAY');
              const parsedTaxAmt = Math.max(0, Number(expTaxAmount) || 0);
              const payload: Omit<ExpenseRecord, 'id' | 'createdAt'> = {
                voucherCode,
                category: expIsSupplierPayment ? 'سداد دين مورد' : expCategory.trim().slice(0, 80),
                title: effectiveTitle,
                amount: amt,
                paymentAccount: expAccount,
                ...(expRefNumber.trim() ? { referenceNumber: expRefNumber.trim().slice(0, 60) } : {}),
                ...(expBeneficiary.trim() ? { beneficiary: expBeneficiary.trim().slice(0, 120) } : {}),
                ...(expDate.trim() ? { expenseDate: expDate.trim().slice(0, 20) } : {}),
                ...(parsedTaxAmt > 0 ? { taxAmount: Number(parsedTaxAmt.toFixed(3)) } : {}),
                ...(expTaxNumber.trim() ? { taxNumber: expTaxNumber.trim().slice(0, 40) } : {}),
                notes: expNotes.trim().slice(0, 250),
                createdBy: actorUid,
                createdByName: actorName,
                ...(expIsSupplierPayment
                  ? {
                      isSupplierPayment: true,
                      supplierId: expSupplierId,
                      supplierName: expSupplierName.trim().slice(0, 120),
                    }
                  : {}),
              };
              setBusy(true);
              try {
                await onRecordExpense(payload);
                if (printAfter) {
                  setPrintableVoucher({
                    kind: 'payment',
                    record: { id: voucherCode, ...payload, createdAt: null },
                  });
                }
                setExpCategory('');
                setExpTitle('');
                setExpAmount('');
                setExpRefNumber('');
                setExpBeneficiary('');
                setExpTaxAmount('');
                setExpTaxNumber('');
                setExpNotes('');
                if (expIsSupplierPayment) {
                  setExpSupplierId('');
                  setExpSupplierName('');
                  setExpIsSupplierPayment(false);
                }
              } finally {
                setBusy(false);
              }
            };

            return (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSubmitExpense(false);
                }}
                className="rounded-xl border border-rose-200 border-r-4 border-r-rose-700 bg-rose-50/40 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-extrabold text-rose-950 flex items-center gap-2">
                    <Coins className="h-4 w-4 text-rose-700" />
                    تسجيل سند صرف / مصروف أو سداد دين مورد (يُخصم تلقائياً من الرصيد المحدد)
                  </h4>
                  <div className="flex flex-wrap items-center gap-2">
                    <CameraScanButton
                      mode="expense"
                      compact
                      label="تصوير فاتورة مصروف"
                      catalogContext={{
                        suppliers: suppliers.map((s) => ({ id: s.id, name: s.name, company: s.company })),
                      }}
                      onScannedExpense={(data: ScannedExpenseResult) => {
                        if (data.title) setExpTitle(data.title.trim().slice(0, 140));
                        if (typeof data.amount === 'number' && data.amount > 0) {
                          setExpAmount(String(Number(data.amount.toFixed(3))));
                        }
                        if (data.referenceNumber) {
                          setExpRefNumber(data.referenceNumber.trim().slice(0, 60));
                        }
                        if (data.beneficiary) {
                          setExpBeneficiary(data.beneficiary.trim().slice(0, 120));
                        } else if (data.supplierName) {
                          setExpBeneficiary(data.supplierName.trim().slice(0, 120));
                        }
                        if (data.expenseDate && /^\d{4}-\d{2}-\d{2}$/.test(data.expenseDate.trim())) {
                          setExpDate(data.expenseDate.trim());
                        }
                        if (typeof data.taxAmount === 'number' && data.taxAmount > 0) {
                          setExpTaxAmount(String(Number(data.taxAmount.toFixed(3))));
                        }
                        if (data.taxNumber) {
                          setExpTaxNumber(data.taxNumber.trim().slice(0, 40));
                        }
                        if (data.category) {
                          const matchedCat = allExpenseCategories.find(
                            (c) => c.trim() === data.category.trim(),
                          );
                          if (matchedCat) setExpCategory(matchedCat);
                        }
                        if (data.supplierName || data.matchedSupplierId) {
                          const matchedSup = findBestSupplier(
                            data.supplierName || '',
                            suppliers,
                            data.matchedSupplierId,
                          );
                          if (matchedSup) {
                            setExpIsSupplierPayment(true);
                            setExpSupplierId(matchedSup.id);
                            setExpSupplierName(matchedSup.name);
                          }
                        }
                        if (data.notes) setExpNotes(data.notes.trim().slice(0, 280));
                        onToast(
                          `تم قراءة إيصال المصروف بالكاميرا (${data.title || 'مصروف'} — ${formatOMR(data.amount || 0)}) — راجع البيانات ثم اضغط حفظ.`,
                          'success',
                        );
                      }}
                      onNotify={onToast}
                    />
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-900 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={expIsSupplierPayment}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setExpIsSupplierPayment(checked);
                        if (!checked) {
                          setExpSupplierId('');
                          setExpSupplierName('');
                        }
                      }}
                      className="h-3.5 w-3.5 rounded accent-amber-600"
                    />
                    تفعيل سداد دين مورد
                  </label>
                  </div>
                </div>

                {/* Row 1: Expense Category (+ inline Add New Category below it) BESIDE Supplier Debt Payment selector */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {/* Expense Category + Add New Item under list */}
                  <div className="rounded-xl border border-rose-200/80 bg-white/90 p-3 space-y-2">
                    <label className="block text-[11px] font-bold text-slate-700">
                      بند حساب المصروف
                    </label>
                    <SearchableEntitySelect
                      required={!expIsSupplierPayment}
                      disabled={expIsSupplierPayment}
                      allowCustom
                      placeholder="اكتب حرفاً للبحث أو اختر بند المصروف..."
                      emptyLabel="لا توجد بنود مصروفات مسجلة"
                      value={expCategory}
                      onChange={(val) => setExpCategory(val)}
                      onSelectOption={(opt) => setExpCategory(opt.label)}
                      options={allExpenseCategories.map((c) => ({
                        id: c,
                        label: c,
                      }))}
                      inputClassName="py-2 text-sm font-semibold border-slate-300"
                    />
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <input
                        type="text"
                        value={newExpenseCategoryInput}
                        onChange={(e) => setNewExpenseCategoryInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomExpenseCategory();
                          }
                        }}
                        placeholder="أضف بند صرف جديد أسفل القائمة (مثلاً: ضيافة، صيانة مركبة...)"
                        className="flex-1 rounded-lg border border-dashed border-rose-300 bg-rose-50/40 px-2.5 py-1.5 text-xs focus:bg-white focus:border-rose-500"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomExpenseCategory}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-100 border border-rose-300 px-2.5 py-1.5 text-xs font-bold text-rose-900 hover:bg-rose-200 shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        إضافة بند
                      </button>
                    </div>
                  </div>

                  {/* Beside Expense Category: Supplier Debt Payment linked to Suppliers list */}
                  <div
                    className={`rounded-xl border p-3 space-y-2 transition-colors ${
                      expIsSupplierPayment
                        ? 'border-amber-400 bg-amber-50/60'
                        : 'border-slate-200 bg-white/90'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-bold text-amber-950 flex items-center gap-1.5">
                        <Truck className="h-3.5 w-3.5 text-amber-700" />
                        سداد دين مورد (مرتبط بقائمة الموردين)
                      </label>
                      {expSupplierName && (
                        <button
                          type="button"
                          onClick={() => {
                            setExpIsSupplierPayment(false);
                            setExpSupplierId('');
                            setExpSupplierName('');
                          }}
                          className="text-[10px] font-bold text-rose-700 hover:underline"
                        >
                          إلغاء ربط المورد
                        </button>
                      )}
                    </div>
                    <SearchableEntitySelect
                      placeholder="اختر المورد لسداد دينه (يخصم تلقائياً من رصيد المورد)..."
                      emptyLabel="لا يوجد موردون مسجّلون بعد"
                      value={expSupplierName}
                      onChange={(val) => {
                        setExpSupplierName(val);
                        if (val.trim()) {
                          setExpIsSupplierPayment(true);
                          const matched = suppliers.find((s) => s.name === val);
                          setExpSupplierId(matched?.id || '');
                        } else {
                          setExpSupplierId('');
                          setExpIsSupplierPayment(false);
                        }
                      }}
                      options={supplierOptionsWithBalance}
                      inputClassName="py-2 text-xs min-h-[40px]"
                      onSelectOption={(opt) => {
                        const sp = suppliers.find((s) => s.id === opt.id);
                        setExpIsSupplierPayment(true);
                        setExpSupplierId(opt.id);
                        const spName = sp ? sp.name : opt.label;
                        setExpSupplierName(spName);
                        if (!expTitle.trim() || expTitle.startsWith('سداد دين للمورد')) {
                          setExpTitle(`سداد دين للمورد ${spName}`);
                        }
                      }}
                    />
                    {selectedExpSupplierBalance ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-[11px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-slate-600">
                            الرصيد المستحق:{' '}
                            <strong
                              className={`tabular-nums ${
                                selectedExpSupplierBalance.netPayable > 0
                                  ? 'text-rose-700'
                                  : 'text-emerald-700'
                              }`}
                            >
                              {selectedExpSupplierBalance.netPayable > 0
                                ? `دائن ${formatOMR(selectedExpSupplierBalance.netPayable)}`
                                : selectedExpSupplierBalance.netPayable < 0
                                  ? `مدين لنا ${formatOMR(Math.abs(selectedExpSupplierBalance.netPayable))}`
                                  : 'متزن (0.000 ر.ع.)'}
                            </strong>
                          </span>
                          {(Number(expAmount) || 0) > 0 && (
                            <span className="text-slate-600">
                              المتبقي بعد السداد:{' '}
                              <strong className="text-indigo-800 tabular-nums">
                                {formatOMR(
                                  Math.abs(
                                    selectedExpSupplierBalance.netPayable - (Number(expAmount) || 0),
                                  ),
                                )}
                              </strong>
                            </span>
                          )}
                        </div>
                        {selectedExpSupplierBalance.netPayable > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpAmount(
                                String(Number(selectedExpSupplierBalance.netPayable.toFixed(3))),
                              )
                            }
                            className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-200"
                          >
                            تعبئة كامل الدين ({formatOMR(selectedExpSupplierBalance.netPayable)})
                          </button>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        اختر مورداً لتحويل السند إلى «سداد دين مورد» وتحديث حسابه تلقائياً.
                      </p>
                    )}
                  </div>
                </div>

                {/* Row 2: Title, Amount, Payment Account */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required={!expIsSupplierPayment}
                    placeholder={
                      expIsSupplierPayment
                        ? `بيان السداد (افتراضي: سداد دين للمورد ${expSupplierName || '...'})`
                        : 'بيان سند الصرف *'
                    }
                    value={expTitle}
                    onChange={(e) => setExpTitle(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 min-h-[42px] text-sm"
                  />
                  <input
                    type="number"
                    step="0.001"
                    min={0.001}
                    required
                    placeholder="المبلغ (ر.ع.) *"
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 min-h-[42px] text-sm font-bold tabular-nums"
                  />
                  <select
                    value={expAccount}
                    onChange={(e) => setExpAccount(e.target.value as TreasuryAccount)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 min-h-[42px] text-sm font-semibold"
                  >
                    {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                      <option key={acc} value={acc}>
                        خصم من: {TREASURY_ACCOUNT_LABELS[acc].ar}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Row 2b: Rich Voucher Details (Invoice/Tx #, Beneficiary, Date, VAT, Tax #) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 rounded-xl border border-rose-200/70 bg-white/80 p-3">
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                      رقم الفاتورة / المعاملة
                    </label>
                    <input
                      type="text"
                      dir="auto"
                      placeholder="مثال: INV-445 / رقم التحويل"
                      value={expRefNumber}
                      onChange={(e) => setExpRefNumber(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                      المستفيد / الجهة المستلمة
                    </label>
                    <input
                      type="text"
                      placeholder="اسم الجهة / الشركة / المستلم"
                      value={expBeneficiary}
                      onChange={(e) => setExpBeneficiary(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                      تاريخ الفاتورة / المصروف
                    </label>
                    <input
                      type="date"
                      value={expDate}
                      onChange={(e) => setExpDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                      مبلغ الضريبة VAT (ر.ع.)
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min={0}
                      placeholder="0.000 (اختياري)"
                      value={expTaxAmount}
                      onChange={(e) => setExpTaxAmount(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                      الرقم الضريبي للجهة
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      placeholder="OM1100... (اختياري)"
                      value={expTaxNumber}
                      onChange={(e) => setExpTaxNumber(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono"
                    />
                  </div>
                </div>

                {/* Row 3: Notes + Save + Save & Print */}
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    placeholder="ملاحظات إضافية (اختياري)"
                    value={expNotes}
                    onChange={(e) => setExpNotes(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2.5 min-h-[42px] text-sm"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-xl bg-rose-700 px-5 py-2.5 min-h-[42px] text-sm font-bold text-white hover:bg-rose-800 shadow-xs disabled:opacity-60"
                  >
                    {expIsSupplierPayment ? 'حفظ سداد دين المورد' : 'حفظ سند الصرف'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const amt = Number(expAmount) || 0;
                      const chosenSup = expIsSupplierPayment
                        ? suppliers.find((s) => s.id === expSupplierId)
                        : undefined;
                      setPrintableVoucher({
                        kind: 'payment',
                        record: {
                          id: 'draft-pay',
                          voucherCode: 'معاينة قبل الحفظ',
                          title:
                            (expTitle.trim() ||
                              (chosenSup ? `سداد للمورد ${chosenSup.name}` : 'سند صرف')) as string,
                          category: expCategory || 'مصروفات عامة',
                          amount: amt,
                          paymentAccount: expAccount,
                          referenceNumber: expRefNumber.trim(),
                          beneficiary: expBeneficiary.trim(),
                          expenseDate: expDate.trim(),
                          taxAmount: Math.max(0, Number(expTaxAmount) || 0),
                          taxNumber: expTaxNumber.trim(),
                          isSupplierPayment: expIsSupplierPayment,
                          supplierId: chosenSup?.id || '',
                          supplierName: chosenSup?.name || '',
                          notes: expNotes.trim(),
                          createdBy: actorUid,
                          createdByName: actorName,
                          createdAt: new Date(),
                        },
                      });
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 min-h-[42px] text-sm font-bold text-rose-900 hover:bg-rose-100 disabled:opacity-60"
                  >
                    معاينة
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSubmitExpense(true)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 min-h-[42px] text-sm font-bold text-white hover:bg-slate-800 shadow-xs disabled:opacity-60"
                  >
                    <Printer className="h-4 w-4" />
                    حفظ ومعاينة
                  </button>
                </div>
              </form>
            );
          })()}

          {/* Expenses Totals Breakdown Strip */}
          {allowSummaries && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              <div className="rounded-xl border border-rose-200 bg-rose-50/80 px-3 py-2 flex items-center justify-between">
                <span className="font-bold text-rose-800">إجمالي سندات الصرف ({expenses.length})</span>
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
                سجل سندات الصرف والمصروفات ({filteredExpenses.length}
                {filteredExpenses.length !== expenses.length ? ` من ${expenses.length}` : ''})
              </h4>
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative w-44 sm:w-56">
                  <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={expSearch}
                    onChange={(e) => setExpSearch(e.target.value)}
                    placeholder="بحث ذكي في سندات الصرف..."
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
                {expenses.length === 0 ? 'لا توجد سندات صرف مسجلة بعد.' : 'لا توجد سندات مطابقة للبحث.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredExpenses.map((exp) => {
                  const det = getExpenseDetails(exp);
                  return (
                  <div
                    key={exp.id}
                    onClick={() => setPrintableVoucher({ kind: 'payment', record: exp })}
                    title="اضغط لفتح ومعاينة سند الصرف"
                    className="py-2 px-1.5 -mx-1.5 rounded-lg flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-rose-50/50 transition-colors"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                      {exp.voucherCode && (
                        <span className="font-mono font-bold text-rose-700 shrink-0">
                          {exp.voucherCode}
                        </span>
                      )}
                      <span className="font-bold text-slate-900 truncate">{exp.title}</span>
                      {det.referenceNumber && (
                        <span className="rounded-md bg-sky-50 border border-sky-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-900 shrink-0">
                          فاتورة/معاملة: {det.referenceNumber}
                        </span>
                      )}
                      {det.beneficiary && !exp.isSupplierPayment && (
                        <span className="rounded-md bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-bold text-indigo-900 shrink-0">
                          المستفيد: {det.beneficiary}
                        </span>
                      )}
                      {det.taxAmount > 0 && (
                        <span className="rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 tabular-nums shrink-0">
                          ضريبة: {formatOMR(det.taxAmount)}
                        </span>
                      )}
                      {exp.isSupplierPayment ? (
                        <span className="rounded-md bg-amber-100 border border-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 shrink-0">
                          سداد مورد: {exp.supplierName || 'مورد'}
                        </span>
                      ) : (
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 shrink-0">
                          {exp.category}
                        </span>
                      )}
                      <span className="hidden sm:inline text-slate-500 truncate">
                        · {TREASURY_ACCOUNT_LABELS[exp.paymentAccount || 'cash'].ar} ·{' '}
                        {exp.createdByName} · {det.expenseDate || formatShortDate(exp.createdAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <span className="font-extrabold text-rose-700 tabular-nums">
                        -{formatOMR(exp.amount)}
                      </span>
                      <button
                        type="button"
                        title="طباعة سند الصرف (3 تصاميم)"
                        onClick={() => setPrintableVoucher({ kind: 'payment', record: exp })}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-900 hover:text-white transition-colors"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">طباعة</span>
                      </button>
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
                            title="حذف سند الصرف"
                            onClick={() => setConfirmDeleteKey(`exp-${exp.id}`)}
                            className="rounded-lg p-1 text-rose-500 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3B. DEDICATED RECEIPTS TAB (سند القبض + اختيار الختم + طباعة نموذج مختصر) */}
      {subTab === 'receipts' && canManageAccounting && (
        <div className="space-y-4">
          {(() => {
            const handleSubmitReceipt = async (printAfter: boolean) => {
              const amt = Number(recAmount) || 0;
              if (!recCustomerName.trim() || amt <= 0) {
                onToast('اختر العميل وأدخل مبلغ القبض بشكل صحيح.', 'warning');
                return;
              }
              const receiptCode = generateCode('REC');
              const payload: Omit<CustomerReceiptRecord, 'id' | 'createdAt'> = {
                receiptCode,
                customerId: recCustomerId,
                customerName: recCustomerName.trim(),
                customerPhone: recCustomerPhone.trim() || '99000000',
                amount: amt,
                paymentAccount: recAccount,
                referenceInvoiceCode: recRefInvoice.trim(),
                notes: recNotes.trim().slice(0, 250),
                createdBy: actorUid,
                createdByName: actorName,
              };
              setBusy(true);
              try {
                await onRecordReceipt(payload);
                if (printAfter) {
                  setPrintableVoucher({
                    kind: 'receipt',
                    record: { id: receiptCode, ...payload, createdAt: null },
                    initialShowStamp: recShowStamp,
                  });
                }
                setRecAmount('');
                setRecRefInvoice('');
                setRecNotes('');
              } finally {
                setBusy(false);
              }
            };

            return (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSubmitReceipt(false);
                }}
                className="rounded-xl border border-emerald-200 border-r-4 border-r-emerald-600 bg-emerald-50/40 p-3 sm:p-5 space-y-2.5 sm:space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-extrabold text-emerald-950 flex items-center gap-2">
                    <Receipt className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span className="sm:hidden">تسجيل سند قبض جديد</span>
                    <span className="hidden sm:inline">
                      تسجيل سند قبض جديد (يُخصم تلقائياً من رصيد العميل ويُضاف للخزينة أو البنك المحدد)
                    </span>
                  </h4>
                  <label className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-bold text-emerald-900 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={recShowStamp}
                      onChange={(e) => setRecShowStamp(e.target.checked)}
                      className="h-3.5 w-3.5 rounded accent-emerald-600"
                    />
                    إضافة الختم عند الطباعة
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 sm:gap-3">
                  <div className="sm:col-span-2 flex items-stretch gap-1.5">
                    <SearchableEntitySelect
                      required
                      className="flex-1 min-w-0"
                      placeholder="اختر اسم العميل *"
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
                    {allowAddCustomer && (
                      <button
                        type="button"
                        onClick={() => {
                          const typed = recCustomerName.trim();
                          const alreadyExists = typed
                            ? customersLedger.some((c) => c.name.trim().toLowerCase() === typed.toLowerCase())
                            : false;
                          resetCustomerForm();
                          if (typed && !alreadyExists) setCustName(typed);
                          setShowAddCustomerForm(true);
                        }}
                        title="إضافة عميل جديد وتحديده في سند القبض مباشرة"
                        className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0 shadow-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>عميل جديد</span>
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:contents gap-2">
                    <input
                      type="number"
                      step="0.001"
                      min={0.001}
                      required
                      placeholder="المبلغ (ر.ع.) *"
                      value={recAmount}
                      onChange={(e) => setRecAmount(e.target.value)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold tabular-nums"
                    />
                    <select
                      value={recAccount}
                      onChange={(e) => setRecAccount(e.target.value as TreasuryAccount)}
                      className="rounded-xl border border-slate-200 bg-white px-2.5 sm:px-3 py-2.5 text-xs sm:text-sm font-semibold"
                    >
                      {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                        <option key={acc} value={acc}>
                          {TREASURY_ACCOUNT_LABELS[acc].ar}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {selectedRecCustomerBalance && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-slate-600">
                        الرصيد:{' '}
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
                              : 'متزن'}
                        </strong>
                      </span>
                      {(Number(recAmount) || 0) > 0 && (
                        <span className="text-slate-600">
                          المتبقي:{' '}
                          <strong className="text-indigo-800 tabular-nums">
                            {formatOMR(
                              Math.abs(selectedRecCustomerBalance.netDebt - (Number(recAmount) || 0)),
                            )}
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
                        تعبئة المبلغ ({formatOMR(selectedRecCustomerBalance.netDebt)})
                      </button>
                    )}
                  </div>
                )}

                {/* Mobile Optional Details Toggle (Ref Invoice, Notes, Stamp) */}
                <button
                  type="button"
                  onClick={() => setMobileRecExtraOpen((p) => !p)}
                  className="sm:hidden w-full flex items-center justify-between rounded-xl border border-emerald-200/80 bg-white px-3 py-2 text-xs font-bold text-slate-600"
                >
                  <span>تفاصيل اختيارية (مرجع الفاتورة / ملاحظات / الختم)</span>
                  {mobileRecExtraOpen ? (
                    <ChevronUp className="h-4 w-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400" />
                  )}
                </button>

                <div className="flex flex-col sm:flex-row gap-2 sm:gap-2.5">
                  <input
                    type="text"
                    placeholder="رقم الفاتورة المرجعية (اختياري)"
                    value={recRefInvoice}
                    onChange={(e) => setRecRefInvoice(e.target.value)}
                    className={`${mobileRecExtraOpen ? 'block' : 'hidden'} sm:block sm:w-52 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm`}
                  />
                  <input
                    type="text"
                    placeholder="ملاحظات سند القبض (اختياري)"
                    value={recNotes}
                    onChange={(e) => setRecNotes(e.target.value)}
                    className={`${mobileRecExtraOpen ? 'block' : 'hidden'} sm:block flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm`}
                  />
                  {mobileRecExtraOpen && (
                    <label className="sm:hidden inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-bold text-emerald-900">
                      <input
                        type="checkbox"
                        checked={recShowStamp}
                        onChange={(e) => setRecShowStamp(e.target.checked)}
                        className="h-4 w-4 rounded accent-emerald-600"
                      />
                      إضافة الختم عند الطباعة
                    </label>
                  )}
                  <div className="grid grid-cols-3 sm:flex gap-1.5 sm:gap-2">
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-xl bg-emerald-600 px-3 sm:px-5 py-2.5 min-h-[44px] text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 shadow-xs disabled:opacity-60 whitespace-nowrap"
                    >
                      <span className="sm:hidden">حفظ</span>
                      <span className="hidden sm:inline">حفظ سند القبض</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setPrintableVoucher({
                          kind: 'receipt',
                          initialShowStamp: recShowStamp,
                          record: {
                            id: 'draft-rec',
                            receiptCode: 'معاينة قبل الحفظ',
                            customerId: recCustomerId,
                            customerName: recCustomerName.trim() || 'اسم العميل',
                            customerPhone: recCustomerPhone.trim(),
                            amount: Number(recAmount) || 0,
                            paymentAccount: recAccount,
                            referenceInvoiceCode: recRefInvoice.trim(),
                            notes: recNotes.trim(),
                            createdBy: actorUid,
                            createdByName: actorName,
                            createdAt: new Date(),
                          },
                        });
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2.5 min-h-[44px] text-xs sm:text-sm font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60 whitespace-nowrap"
                    >
                      معاينة
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSubmitReceipt(true)}
                      className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-3 sm:px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-bold text-white hover:bg-slate-800 shadow-xs disabled:opacity-60 whitespace-nowrap"
                    >
                      <Printer className="h-4 w-4" />
                      <span className="sm:hidden">حفظ وطباعة</span>
                      <span className="hidden sm:inline">حفظ ومعاينة للطباعة</span>
                    </button>
                  </div>
                </div>
              </form>
            );
          })()}

          {/* Receipts Totals Breakdown Strip (Single Total Card on Mobile, Full 4-Card Breakdown on Desktop) */}
          {allowSummaries && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 flex items-center justify-between">
                <span className="font-bold text-emerald-800">إجمالي المقبوضات ({receipts.length})</span>
                <strong className="text-sm font-extrabold text-emerald-900 tabular-nums">
                  +{formatOMR(receiptsSummary.total)}
                </strong>
              </div>
              {(['cash', 'bank_muscat', 'oman_arab_bank'] as TreasuryAccount[]).map((acc) => (
                <div
                  key={acc}
                  className="hidden sm:flex rounded-xl border border-slate-200 bg-white px-3 py-2 items-center justify-between"
                >
                  <span className="text-slate-600 font-semibold">{TREASURY_ACCOUNT_LABELS[acc].ar}</span>
                  <strong className="text-emerald-700 tabular-nums">
                    +{formatOMR(receiptsSummary.byAcc[acc])}
                  </strong>
                </div>
              ))}
            </div>
          )}

          {/* Receipts List (Streamlined on Mobile, Full Sort/Filter Controls on Desktop) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900">
                سجل سندات القبض ({filteredReceipts.length}
                {filteredReceipts.length !== receipts.length ? ` من ${receipts.length}` : ''})
              </h4>
              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                <div className="relative flex-1 sm:flex-none sm:w-56 min-w-[150px]">
                  <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={recSearch}
                    onChange={(e) => {
                      setRecSearch(e.target.value);
                      setRecPage(1);
                    }}
                    placeholder="بحث في سندات القبض..."
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 pr-8 pl-2.5 py-1.5 sm:py-1 text-xs"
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
                    className={`hidden sm:inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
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
                  className="hidden sm:block rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-700"
                >
                  <option value="all">كل الحسابات</option>
                  {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                    <option key={acc} value={acc}>
                      {TREASURY_ACCOUNT_LABELS[acc].ar}
                    </option>
                  ))}
                </select>
                <span className="text-xs font-extrabold text-emerald-700 tabular-nums bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1 whitespace-nowrap">
                  {formatOMR(receiptsSummary.filteredTotal)}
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
                  <div
                    key={r.id}
                    onClick={() =>
                      setPrintableVoucher({
                        kind: 'receipt',
                        record: r,
                        initialShowStamp: recShowStamp,
                      })
                    }
                    title="اضغط لفتح ومعاينة سند القبض"
                    className="py-2 px-1.5 -mx-1.5 rounded-lg flex items-center justify-between gap-2 text-xs cursor-pointer hover:bg-emerald-50/50 transition-colors"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-2 min-w-0 flex-1 overflow-hidden">
                      <span className="font-bold text-slate-900 truncate sm:order-2">{r.customerName}</span>
                      <span className="font-mono text-[11px] sm:text-xs font-bold text-emerald-700 shrink-0 sm:order-1">
                        {r.receiptCode}
                        <span className="sm:hidden font-sans font-normal text-slate-400 mr-1.5">
                          · {formatShortDate(r.createdAt)}
                        </span>
                      </span>
                      <span className="hidden sm:inline sm:order-3 text-slate-500 truncate">
                        · {TREASURY_ACCOUNT_LABELS[r.paymentAccount || 'cash'].ar}
                        {r.referenceInvoiceCode ? ` · مرجع: ${r.referenceInvoiceCode}` : ''}
                        {r.notes ? ` · ${r.notes}` : ''} · {formatShortDate(r.createdAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <span className="font-extrabold text-emerald-700 tabular-nums">
                        +{formatOMR(r.amount)}
                      </span>
                      <button
                        type="button"
                        title="طباعة سند القبض (نموذج مختصر)"
                        onClick={() =>
                          setPrintableVoucher({
                            kind: 'receipt',
                            record: r,
                            initialShowStamp: recShowStamp,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 sm:py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-700 hover:text-white transition-colors"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">طباعة</span>
                      </button>
                      {allowDelete && onDeleteReceipt && (
                        confirmDeleteKey === `rec-${r.id}` ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteKey(null);
                                onDeleteReceipt(r.id);
                              }}
                              className="rounded-md bg-rose-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-700"
                            >
                              تأكيد
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="rounded-md border border-slate-200 px-1.5 py-1 text-[10px] text-slate-600"
                            >
                              إلغاء
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            title="حذف سند القبض"
                            onClick={() => setConfirmDeleteKey(`rec-${r.id}`)}
                            className="rounded-lg p-1.5 sm:p-1 text-rose-500 hover:bg-rose-50"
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
        <div className="space-y-3">
          <div className="rounded-2xl border border-emerald-200/90 border-r-4 border-r-emerald-600 bg-white p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold text-emerald-950 flex items-center gap-2">
                <Users className="h-4 w-4 text-emerald-600" />
                دليل العملاء ومديونياتهم ({customersLedger.length})
              </h4>
              <div className="flex flex-wrap items-center gap-1.5">
                {allowAddCustomer && (
                  <button
                    type="button"
                    onClick={() => {
                      if (showAddCustomerForm && !editingCustomerId) {
                        resetCustomerForm();
                      } else {
                        resetCustomerForm();
                        setShowAddCustomerForm(true);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    عميل جديد
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => downloadExcelTemplate('customers')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  قالب
                </button>
                <button
                  type="button"
                  onClick={() => custExcelRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <Upload className="h-3.5 w-3.5" />
                  استيراد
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

            {/* Selection Action Toolbar for Customers */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={selectedCustomerIds.size !== 1}
                  onClick={() => {
                    const id = Array.from(selectedCustomerIds)[0];
                    const found = customerBalances.find((x) => x.ledger.id === id);
                    if (!found) return;
                    setQuickRecCustomerId(id);
                    setQuickRecAmount(found.netDebt > 0 ? String(Number(found.netDebt.toFixed(3))) : '');
                    setQuickRecRefInvoice('');
                    setQuickRecNotes('');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  سند قبض
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const chosen = customerBalances.filter((x) => selectedCustomerIds.has(x.ledger.id));
                    const target = chosen.length > 0 ? chosen : sortedCustomers;
                    if (target.length === 0) return onToast('لا يوجد عملاء للتصدير.', 'warning');
                    exportTableToExcel({
                      fileName: `customers-${new Date().toISOString().slice(0, 10)}.xlsx`,
                      sheetName: 'العملاء',
                      headers: ['الاسم', 'الهاتف', 'الشركة', 'الرقم الضريبي', 'الآجل', 'المقبوضات', 'صافي الرصيد (ر.ع.)'],
                      rows: target.map((x) => [
                        x.ledger.name,
                        x.ledger.phone || '',
                        x.ledger.company || '',
                        x.ledger.taxNumber || '',
                        Number(x.invoiced.toFixed(3)),
                        Number(x.paidReceipts.toFixed(3)),
                        Number(x.netDebt.toFixed(3)),
                      ]),
                    });
                    onToast(`تم تصدير ${target.length} عميل إلى Excel`, 'success');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  تصدير Excel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const chosen = customerBalances.filter((x) => selectedCustomerIds.has(x.ledger.id));
                    const target = chosen.length > 0 ? chosen : pagedCustomers;
                    const text = target
                      .map((x, i) => `${i + 1}. ${x.ledger.name} (${x.ledger.phone || '—'}) — الرصيد: ${formatOMR(x.netDebt)}`)
                      .join('\n');
                    navigator.clipboard?.writeText(text).then(() => onToast('تم نسخ بيانات العملاء للمشاركة.', 'success'));
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 font-bold text-sky-800 hover:bg-sky-100"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  مشاركة
                </button>
                {allowDeleteCustomer && (
                  <button
                    type="button"
                    disabled={selectedCustomerIds.size === 0}
                    onClick={() => {
                      const targets = customersLedger.filter((c) => selectedCustomerIds.has(c.id));
                      void handleSafeDeleteCustomers(targets);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    حذف ({selectedCustomerIds.size})
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1 text-[11px]">
                {(
                  [
                    { id: 'name', label: 'الاسم' },
                    { id: 'amount', label: 'المبلغ' },
                    { id: 'status', label: 'الحالة' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => toggleCustSort(s.id)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold ${
                      custSortBy === s.id
                        ? 'bg-emerald-600 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <ArrowUpDown className="h-3 w-3" />
                    {s.label}
                  </button>
                ))}
                <select
                  value={custStatusFilter}
                  onChange={(e) => {
                    setCustStatusFilter(e.target.value as 'all' | 'debit' | 'credit' | 'zero' | 'dual');
                    setCustPage(1);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                >
                  <option value="all">الكل ({customerBalances.length})</option>
                  <option value="debit">مدين (عليه)</option>
                  <option value="credit">دائن (له)</option>
                  <option value="zero">متزن</option>
                  {dualPartyIndex.dualParties.length > 0 && (
                    <option value="dual">عميل ومورد ({dualPartyIndex.dualParties.length})</option>
                  )}
                </select>
              </div>
            </div>

            {customerBalances.length > 0 && (
              <div className="space-y-2">
                {/* Centered Floating Modal Quick Receipt Voucher linked directly from a selected customer */}
                {quickReceiptEntry && (
                  <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3"
                    onClick={() => setQuickRecCustomerId(null)}
                  >
                  <form
                    onClick={(e) => e.stopPropagation()}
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
                    className="w-full max-w-xl rounded-2xl border-2 border-emerald-300 bg-white shadow-2xl p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-emerald-100">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <Receipt className="h-4 w-4 text-emerald-700 shrink-0" />
                        <span className="text-sm font-extrabold text-emerald-950">
                          سند قبض مباشر للعميل: {quickReceiptEntry.ledger.name}
                        </span>
                        <span className="rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 text-[11px] font-bold text-rose-700 tabular-nums">
                          الرصيد الحالي: {formatOMR(Math.abs(quickReceiptEntry.netDebt))}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setQuickRecCustomerId(null)}
                        className="rounded-lg border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="number"
                        step="0.001"
                        min={0.001}
                        required
                        autoFocus
                        placeholder="المبلغ المقبوض (ر.ع.) *"
                        value={quickRecAmount}
                        onChange={(e) => setQuickRecAmount(e.target.value)}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold"
                      />
                      <select
                        value={quickRecAccount}
                        onChange={(e) => setQuickRecAccount(e.target.value as TreasuryAccount)}
                        className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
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
                        className="sm:col-span-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="sm:col-span-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        حفظ سند القبض
                      </button>
                    </div>
                  </form>
                  </div>
                )}

                {/* Smart Search directly ABOVE Customer Names */}
                <div className="relative">
                  <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600" />
                  <input
                    type="search"
                    value={custSearch}
                    onChange={(e) => {
                      setCustSearch(e.target.value);
                      setCustPage(1);
                    }}
                    placeholder="بحث ذكي بأي جزء من اسم العميل أو الهاتف أو الشركة..."
                    className="w-full h-9 rounded-xl border-2 border-emerald-200 bg-white pr-9 pl-3 text-xs font-bold focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                {/* Desktop Keyboard Hint Strip for Customers */}
                <div className="hidden sm:flex flex-wrap items-center gap-3 px-2 text-[10.5px] font-bold text-slate-500 select-none">
                  <span className="inline-flex items-center gap-1 text-emerald-700">
                    <Keyboard className="h-3.5 w-3.5" />
                    تحكم العملاء:
                  </span>
                  <span>ضغطة: تحديد</span>
                  <span>ضغطتان / <kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">Enter</kbd>: تعديل</span>
                  <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">F2</kbd> عميل جديد</span>
                  <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">F4</kbd> سند قبض</span>
                  <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">↑↓</kbd> تنقل</span>
                  <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">←→</kbd> الصفحات</span>
                  <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">Space</kbd> اختيار</span>
                </div>

                {/* Compact Structured Table (Balance directly beside Name — no huge gap!) */}
                <div className="rounded-xl border border-slate-200 overflow-x-auto bg-white">
                  {pagedCustomers.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">لا توجد نتائج مطابقة.</div>
                  ) : (
                    <table className="w-full text-start text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-emerald-200/80 bg-emerald-50/70 text-[11px] font-extrabold text-emerald-950">
                          <th className="py-2 px-2 w-8 text-center">
                            <input
                              type="checkbox"
                              checked={pagedCustomers.length > 0 && pagedCustomers.every((x) => selectedCustomerIds.has(x.ledger.id))}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedCustomerIds(new Set(pagedCustomers.map((x) => x.ledger.id)));
                                else setSelectedCustomerIds(new Set());
                              }}
                            />
                          </th>
                          <th
                            onClick={() => toggleCustSort('name')}
                            title="اضغط للفرز حسب اسم العميل"
                            className="py-2 px-2 text-start max-w-[230px] cursor-pointer select-none hover:bg-emerald-100/80 transition-colors"
                          >
                            <span className="inline-flex items-center gap-1">
                              اسم العميل
                              <span className="text-[10px] text-emerald-700">{custSortBy === 'name' ? (custSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                            </span>
                          </th>
                          <th
                            onClick={() => toggleCustSort('phone')}
                            title="اضغط للفرز حسب رقم الهاتف"
                            className="py-2 px-2 text-start whitespace-nowrap w-28 cursor-pointer select-none hover:bg-emerald-100/80 transition-colors"
                          >
                            <span className="inline-flex items-center gap-1">
                              الهاتف
                              <span className="text-[10px] text-emerald-700">{custSortBy === 'phone' ? (custSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                            </span>
                          </th>
                          <th
                            onClick={() => toggleCustSort('amount')}
                            title="اضغط للفرز حسب الرصيد"
                            className="py-2 px-2.5 text-end whitespace-nowrap w-40 cursor-pointer select-none hover:bg-emerald-100/80 transition-colors"
                          >
                            <span className="inline-flex items-center gap-1">
                              الرصيد والحالة
                              <span className="text-[10px] text-emerald-700">{custSortBy === 'amount' ? (custSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                            </span>
                          </th>
                          <th
                            onClick={() => toggleCustSort('last_tx')}
                            title="اضغط للفرز حسب أحدث فاتورة / تعامل"
                            className="py-2 px-2 text-start cursor-pointer select-none hover:bg-emerald-100/80 transition-colors"
                          >
                            <span className="inline-flex items-center gap-1">
                              آخر فاتورتين / تعاملات وتفاصيلها ورموز الأصناف
                              <span className="text-[10px] text-emerald-700">{custSortBy === 'last_tx' ? (custSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                            </span>
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pagedCustomers.map(({ ledger, netDebt, recentDealings }, cIdx) => {
                          const statusLabel = netDebt > 0 ? 'مدين' : netDebt < 0 ? 'دائن' : 'متزن';
                          const statusCls =
                            netDebt > 0
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : netDebt < 0
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200';
                          const isChecked = selectedCustomerIds.has(ledger.id);
                          const isRowActive = cIdx === activeCustomerRowIdx;
                          const dualMatch = dualPartyIndex.byCustomerId.get(ledger.id);
                          return (
                            <tr
                              key={ledger.id}
                              data-kbd-active-row={isRowActive ? 'customers' : undefined}
                              title="ضغطة للتحديد · ضغطتان (أو Enter) لتعديل العميل · F4 لسند قبض مباشر"
                              onClick={() => setActiveCustomerRowIdx(cIdx)}
                              onDoubleClick={() => {
                                setActiveCustomerRowIdx(cIdx);
                                if (allowAddCustomer) openEditCustomer(ledger);
                              }}
                              className={`cursor-pointer transition-colors select-none ${
                                isRowActive
                                  ? 'bg-emerald-50 ring-2 ring-inset ring-emerald-400/80'
                                  : editingCustomerId === ledger.id
                                    ? 'bg-emerald-100/90'
                                    : isChecked
                                      ? 'bg-emerald-50/50'
                                      : 'bg-white hover:bg-emerald-50/30'
                              }`}
                            >
                              <td className="py-1.5 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() =>
                                    setSelectedCustomerIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(ledger.id)) next.delete(ledger.id);
                                      else next.add(ledger.id);
                                      return next;
                                    })
                                  }
                                />
                              </td>
                              <td className="py-1.5 px-2 font-bold text-slate-900 max-w-[260px]">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="truncate">{ledger.name}</span>
                                  {dualMatch && (
                                    <span
                                      title="هذا العميل مسجل أيضاً كمورد — انظر المقاصة في عمود الرصيد"
                                      className="shrink-0 inline-flex items-center gap-0.5 rounded bg-indigo-100 border border-indigo-200 px-1.5 py-0.5 text-[9.5px] font-extrabold text-indigo-800"
                                    >
                                      <ArrowLeftRight className="h-2.5 w-2.5" />
                                      عميل ومورد
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td dir="ltr" className="py-1.5 px-2 text-[11px] font-mono text-slate-600 whitespace-nowrap text-right">
                                {ledger.phone || '—'}
                              </td>
                              <td className="py-1.5 px-2.5 text-end whitespace-nowrap">
                                <span className="inline-flex items-center gap-1.5">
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
                                </span>
                                <div className="mt-0.5 text-[9.5px] font-semibold text-slate-400 tabular-nums">
                                  افتتاحي: {formatOMR(Number(ledger.openingBalance) || 0)}
                                </div>
                                {dualMatch && (() => {
                                  const desc = describeDualNetCombined(dualMatch.netCombined);
                                  return (
                                    <div className="mt-0.5 text-[10px] font-bold text-indigo-800 tabular-nums">
                                      له كمورد: {formatOMR(dualMatch.supplierNetPayable)} ·{' '}
                                      <span
                                        className={
                                          desc.tone === 'payable'
                                            ? 'text-rose-700'
                                            : desc.tone === 'receivable'
                                              ? 'text-emerald-700'
                                              : 'text-slate-600'
                                        }
                                      >
                                        {desc.shortLabel}: {formatOMR(Math.abs(dualMatch.netCombined))}
                                      </span>
                                    </div>
                                  );
                                })()}
                              </td>
                              <td
                                className="py-1.5 px-2 text-[11px] whitespace-normal break-words align-top"
                                onClick={(e) => e.stopPropagation()}
                                onDoubleClick={(e) => e.stopPropagation()}
                              >
                                {recentDealings.length === 0 ? (
                                  <span className="text-slate-400 text-[10.5px]">لا توجد فواتير أو تعاملات مسجلة بعد</span>
                                ) : (
                                  <div className="space-y-1.5">
                                    {recentDealings.map((dl) => {
                                      const tagCls =
                                        dl.kind === 'invoice_credit'
                                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                                          : dl.kind === 'invoice_cash'
                                            ? 'bg-sky-50 text-sky-800 border-sky-200'
                                            : dl.kind === 'receipt'
                                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                              : 'bg-amber-50 text-amber-800 border-amber-200';
                                      return (
                                        <div
                                          key={dl.id}
                                          className="flex flex-wrap items-center gap-x-1.5 gap-y-1 leading-relaxed whitespace-normal break-words"
                                        >
                                          <span className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-extrabold shrink-0 ${tagCls}`}>
                                            {dl.docCode}
                                          </span>
                                          <span className="font-extrabold text-slate-900 tabular-nums text-[10.5px] shrink-0">
                                            {formatOMR(dl.amount)}
                                          </span>
                                          <span className="text-[10px] text-slate-600 whitespace-normal break-words">
                                            ({dl.summary} · {dl.dateLabel})
                                          </span>
                                          {dl.items.length > 0 && (
                                            <span className="inline-flex flex-wrap items-center gap-1">
                                              {dl.items.map((it, iIdx) => (
                                                <button
                                                  key={`${dl.id}-${iIdx}`}
                                                  type="button"
                                                  onMouseEnter={(e) => {
                                                    const r = e.currentTarget.getBoundingClientRect();
                                                    setHoveredCodeTip({
                                                      code: it.code,
                                                      name: it.name,
                                                      qty: it.qty,
                                                      unitCost: it.unitCost,
                                                      total: it.total,
                                                      docCode: dl.docCode,
                                                      dateLabel: dl.dateLabel,
                                                      stockQty: it.stockQty,
                                                      sellPrice: it.sellPrice,
                                                      x: Math.min(window.innerWidth - 270, Math.max(12, r.left)),
                                                      y: r.top,
                                                    });
                                                  }}
                                                  onMouseLeave={() => setHoveredCodeTip(null)}
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    const r = e.currentTarget.getBoundingClientRect();
                                                    setHoveredCodeTip((prev) =>
                                                      prev && prev.code === it.code && prev.docCode === dl.docCode
                                                        ? null
                                                        : {
                                                            code: it.code,
                                                            name: it.name,
                                                            qty: it.qty,
                                                            unitCost: it.unitCost,
                                                            total: it.total,
                                                            docCode: dl.docCode,
                                                            dateLabel: dl.dateLabel,
                                                            stockQty: it.stockQty,
                                                            sellPrice: it.sellPrice,
                                                            x: Math.min(window.innerWidth - 270, Math.max(12, r.left)),
                                                            y: r.top,
                                                          },
                                                    );
                                                  }}
                                                  title={`${it.name} — الكمية: ${it.qty} × ${formatOMR(it.unitCost)} = ${formatOMR(it.total)}`}
                                                  className="inline-flex items-center rounded bg-sky-50 border border-sky-200 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-sky-800 underline decoration-dotted hover:bg-sky-600 hover:text-white hover:border-sky-600 transition-colors cursor-help"
                                                >
                                                  {it.code}
                                                </button>
                                              ))}
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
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
                        onClick={() => {
                          setCustPage((p) => Math.max(1, p - 1));
                          setActiveCustomerRowIdx(0);
                        }}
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
                        onClick={() => {
                          setCustPage((p) => Math.min(custTotalPages, p + 1));
                          setActiveCustomerRowIdx(0);
                        }}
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
      {/* Fixed-position Floating Tooltip for Supplier Dealings Item Codes (never clipped by table overflow) */}
      {hoveredCodeTip && (
        <div
          style={{
            position: 'fixed',
            left: hoveredCodeTip.x,
            top: Math.max(12, hoveredCodeTip.y - 108),
            zIndex: 80,
          }}
          className="pointer-events-none w-64 rounded-xl bg-slate-900/95 text-white shadow-2xl border border-slate-700 p-2.5 text-[11px] space-y-1"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-700 pb-1">
            <span className="font-mono font-extrabold text-sky-300">{hoveredCodeTip.code}</span>
            <span className="font-mono text-[10px] text-slate-400">
              {hoveredCodeTip.docCode} · {hoveredCodeTip.dateLabel}
            </span>
          </div>
          <div className="font-bold text-white leading-snug">{hoveredCodeTip.name}</div>
          <div className="flex items-center justify-between text-[10.5px] text-emerald-300 tabular-nums">
            <span>الكمية: {hoveredCodeTip.qty} × {formatOMR(hoveredCodeTip.unitCost)}</span>
            <strong className="text-white">{formatOMR(hoveredCodeTip.total)}</strong>
          </div>
          {(hoveredCodeTip.stockQty !== undefined || hoveredCodeTip.sellPrice !== undefined) && (
            <div className="flex items-center justify-between text-[10px] text-slate-300 pt-0.5 border-t border-slate-800 tabular-nums">
              {hoveredCodeTip.stockQty !== undefined && <span>المخزون الحالي: {hoveredCodeTip.stockQty}</span>}
              {hoveredCodeTip.sellPrice !== undefined && <span>سعر البيع: {formatOMR(hoveredCodeTip.sellPrice)}</span>}
            </div>
          )}
        </div>
      )}

      {/* Shared Add / Edit Customer Modal (accessible from both Customers directory and Receipt Voucher) */}
      {showAddCustomerForm && allowAddCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3"
          onClick={resetCustomerForm}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              const trimmedName = custName.trim();
              if (trimmedName.length < 2) {
                onToast('يرجى إدخال اسم العميل (حرفان على الأقل).', 'warning');
                return;
              }
              if (!editingCustomerId) {
                const norm = (s: string) =>
                  s
                    .toLowerCase()
                    .replace(/[أإآ]/g, 'ا')
                    .replace(/ة/g, 'ه')
                    .replace(/ى/g, 'ي')
                    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
                    .trim();
                const duplicate = customersLedger.find((c) => norm(c.name) === norm(trimmedName));
                if (duplicate) {
                  onToast(`العميل «${duplicate.name}» مسجّل بالفعل في الدليل!`, 'warning');
                  if (subTab === 'receipts') {
                    setRecCustomerId(duplicate.id);
                    setRecCustomerName(duplicate.name);
                    setRecCustomerPhone(duplicate.phone || '');
                    resetCustomerForm();
                  }
                  return;
                }
              }
              setBusy(true);
              try {
                const payload = {
                  name: trimmedName,
                  phone: custPhone.trim(),
                  company: custCompany.trim(),
                  taxNumber: custTaxNumber.trim().slice(0, 40),
                  email: custEmail.trim().slice(0, 120),
                  address: custAddress.trim().slice(0, 180),
                  creditLimit: Number(custCreditLimit) > 0 ? Number(custCreditLimit) : 0,
                  notes: custNotes.trim().slice(0, 280),
                  openingBalance: Number(custOpening) || 0,
                };
                if (editingCustomerId && onUpdateCustomerLedger) {
                  await onUpdateCustomerLedger(editingCustomerId, payload);
                } else {
                  await onAddCustomerLedger(payload);
                  if (subTab === 'receipts') {
                    setRecCustomerId('');
                    setRecCustomerName(trimmedName);
                    setRecCustomerPhone(custPhone.trim());
                  }
                }
                resetCustomerForm();
              } catch (err) {
                console.error('Customer save error:', err);
                onToast('تعذّر حفظ بيانات العميل، تحقق من الصلاحيات وحاول مجدداً.', 'error');
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-2xl border-2 border-emerald-300 bg-white shadow-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-emerald-100">
              <span className="text-sm font-extrabold text-emerald-950">
                {editingCustomerId ? `تعديل بيانات العميل: ${custName}` : 'إضافة عميل جديد ببيانات كاملة'}
              </span>
              <button
                type="button"
                onClick={resetCustomerForm}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" />
                إغلاق
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">اسم العميل *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="اسم العميل *"
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">رقم الهاتف</label>
                <input
                  type="tel"
                  dir="ltr"
                  placeholder="99XXXXXX"
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">الشركة / الجهة</label>
                <input
                  type="text"
                  placeholder="اسم الشركة أو المؤسسة"
                  value={custCompany}
                  onChange={(e) => setCustCompany(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">الرصيد الافتتاحي (ر.ع.)</label>
                <input
                  type="number"
                  step="0.001"
                  placeholder="0.000"
                  value={custOpening}
                  onChange={(e) => setCustOpening(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">الحد الائتماني (ر.ع.)</label>
                <input
                  type="number"
                  min="0"
                  step="0.001"
                  placeholder="0.000"
                  value={custCreditLimit}
                  onChange={(e) => setCustCreditLimit(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">الرقم الضريبي (VAT)</label>
                <input
                  type="text"
                  dir="auto"
                  placeholder="الرقم الضريبي"
                  value={custTaxNumber}
                  onChange={(e) => setCustTaxNumber(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">العنوان / المنطقة</label>
                <input
                  type="text"
                  placeholder="صلالة — الحي / الشارع"
                  value={custAddress}
                  onChange={(e) => setCustAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">البريد الإلكتروني</label>
                <input
                  type="email"
                  dir="ltr"
                  placeholder="email@example.com"
                  value={custEmail}
                  onChange={(e) => setCustEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="sm:col-span-2 flex items-end gap-2">
                <div className="flex-1">
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">ملاحظات</label>
                  <input
                    type="text"
                    placeholder="تفاصيل إضافية عن العميل..."
                    value={custNotes}
                    onChange={(e) => setCustNotes(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-[34px] rounded-lg bg-emerald-600 px-4 text-xs font-extrabold text-white hover:bg-emerald-700 whitespace-nowrap"
                >
                  {editingCustomerId ? 'حفظ التعديل' : 'حفظ العميل'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <VoucherPrintModal
        voucher={printableVoucher}
        approvedStaffSignature={approvedStaffSignature}
        onClose={() => setPrintableVoucher(null)}
      />
    </div>
  );
};
