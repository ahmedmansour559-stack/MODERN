import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { sanitizeFormPayload } from '../lib/sanitize';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FilePlus2,
  Import,
  PackagePlus,
  Plus,
  Printer,
  Search,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  UserPlus,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { buildSearchIndex, filterSearchIndex, generateSmartProductCode, smartMatch } from '../lib/smartSearch';
import type { VoiceSalesResult } from './VoiceCommandButton';
import { resolveSmartVoiceItems } from '../lib/voiceSmartBundle';
import { subscribeGlobalVoiceCommand } from '../lib/globalVoiceBus';
import {
  encodeNegStockSpecs,
  formatOMR,
  generateCode,
  getEffectiveStockQty,
  isServiceProduct,
  type CustomerLedger,
  type Invoice,
  type InvoiceItem,
  type InvoiceLinkedType,
  type InvoicePaymentMethod,
  type InvoiceStatus,
  type InvoiceTemplateId,
  type MaintenanceTicket,
  type OrderRecord,
  type Product,
  type Quotation,
  type StoreCategory,
  type Technician,
  type TreasuryAccount,
} from '../types';
import { InvoicePreviewModal } from './InvoicePreviewModal';
import {
  ColumnPickerButton,
  useInvoiceTableColumns,
  type InvoiceColumnId,
} from './InvoiceTableColumns';
import { ProductQuickModal } from './ProductQuickModal';
import { ProductSearchSplitDropdown } from './ProductSearchSplitDropdown';
import { type SignaturePayload } from './SignaturePadBox';

export interface SahlSalesScreenProps {
  invoices: Invoice[];
  orders: OrderRecord[];
  tickets: MaintenanceTicket[];
  quotations: Quotation[];
  products: Product[];
  customCategories?: StoreCategory[];
  customersLedger: CustomerLedger[];
  technicians: Technician[];
  actorId: string;
  actorName: string;
  isOwner: boolean;
  approvedStaffSignature?: string;
  maxDiscountPercent?: number;
  maxDiscountAmount?: number;
  granularPermissions?: Record<string, boolean>;
  maxPrintCount?: number;
  canEditInvoices: boolean;
  canDelete?: boolean;
  initialInvoiceId?: string | null;
  onClearInitialEdit?: () => void;
  onAddStoreCategory?: (label: string, imageUrl?: string) => Promise<string | null>;
  onSaveProduct?: (
    data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
    editId?: string,
  ) => Promise<Product | void | null>;
  onAddCustomerLedger?: (
    data: Omit<CustomerLedger, 'id' | 'createdAt' | 'updatedAt'>,
    options?: { silent?: boolean },
  ) => Promise<void>;
  onLogDailyActivity?: (entry: {
    actionType: 'invoice' | 'print';
    documentCode: string;
    customerName: string;
    amount?: number;
    summary: string;
  }) => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

interface SalesLineRow {
  uid: string;
  productId: string;
  sku: string;
  name: string;
  unit: string;
  available: number;
  costPrice: number;
  catalogPrice: number;
  qty: number;
  price: number;
  discount: number;
  taxPercent: number;
}

type DirectPaymentChoice = 'cash' | 'credit' | 'oman_arab_bank' | 'bank_muscat';

const ADDITION_TYPES = [
  'بدون إضافة',
  'أجور تركيب وصيانة',
  'توصيل وشحن',
  'خدمة إضافية',
  'أخرى',
];

const UNIT_PRESETS = ['قطعة', 'حبة', 'علبة', 'كرتون', 'طقم', 'خدمة'];

const WARRANTY_PRESETS = [
  'بدون ضمان',
  'شهر واحد',
  '3 أشهر',
  '6 أشهر',
  'سنة كاملة',
  'سنتان',
];

const DIRECT_PAYMENT_OPTIONS: { id: DirectPaymentChoice; label: string }[] = [
  { id: 'cash', label: 'كاش' },
  { id: 'credit', label: 'آجل' },
  { id: 'oman_arab_bank', label: 'بنك عمان' },
  { id: 'bank_muscat', label: 'بنك مسقط' },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getTodayIsoLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function extractIsoFromTimestamp(ts: unknown): string {
  if (!ts) return getTodayIsoLocal();
  let d: Date | null = null;
  if (ts instanceof Date) d = ts;
  else if (typeof ts === 'string' || typeof ts === 'number') d = new Date(ts);
  else if (typeof (ts as { toDate?: () => Date }).toDate === 'function') {
    d = (ts as { toDate: () => Date }).toDate();
  }
  if (!d || Number.isNaN(d.getTime())) return getTodayIsoLocal();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function isoDateToLocalDate(iso: string): Date {
  const today = getTodayIsoLocal();
  if (!iso || iso === today) return new Date();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
}

function round3(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(3));
}

function makeUid(): string {
  return `srow-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

// Ensures edited invoice number always satisfies Firestore rule `^INV-[0-9]{4,8}$`
function normalizeSalesInvoiceCode(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  if (/^INV-[0-9]{4,8}$/.test(trimmed)) return trimmed;
  const digitsOnly = trimmed.replace(/\D/g, '');
  if (digitsOnly.length > 0) {
    const padded = digitsOnly.slice(0, 8).padStart(4, '0');
    return `INV-${padded}`;
  }
  return generateCode('INV');
}

export const SahlSalesScreen: React.FC<SahlSalesScreenProps> = React.memo(({
  invoices,
  orders,
  tickets,
  quotations,
  products,
  customCategories = [],
  customersLedger,
  technicians,
  actorId,
  actorName,
  isOwner,
  approvedStaffSignature = '',
  maxDiscountPercent,
  maxDiscountAmount,
  granularPermissions,
  maxPrintCount,
  canEditInvoices,
  canDelete = false,
  initialInvoiceId = null,
  onClearInitialEdit,
  onAddStoreCategory,
  onSaveProduct,
  onAddCustomerLedger,
  onLogDailyActivity,
  onNotify,
}) => {
  // Granular Sahl sales permissions (owners have unrestricted access)
  const allowSalesNew = isOwner || granularPermissions?.sales_new !== false;
  const allowSalesEdit = isOwner || (canEditInvoices && granularPermissions?.sales_edit !== false);
  const allowSalesDelete = isOwner || (canDelete && granularPermissions?.sales_delete !== false);
  const allowEditPrice = isOwner || granularPermissions?.sales_edit_price !== false;
  const allowSalesCash = isOwner || granularPermissions?.sales_cash !== false;
  const allowSalesCredit = isOwner || granularPermissions?.sales_credit !== false;
  const allowDiscount = isOwner || granularPermissions?.sales_allow_discount !== false;
  const allowBelowPrice =
    isOwner ||
    granularPermissions?.sales_below_price === true ||
    (granularPermissions?.sales_below_price === undefined && allowEditPrice);
  const allowBelowCost = isOwner || granularPermissions?.sales_below_cost === true;
  const allowEditTax = isOwner || granularPermissions?.sales_edit_tax !== false;
  const allowViewCost = isOwner || granularPermissions?.products_view_cost !== false;
  const allowSellOutOfStock = isOwner || granularPermissions?.products_sell_out_of_stock !== false;
  const allowViewCurrentProfit = isOwner || granularPermissions?.sales_view_current_profit === true;
  const warnBelowStock = granularPermissions?.sales_warn_below_stock !== false;
  const warnBelowPrice = granularPermissions?.sales_warn_below_price !== false;
  const [profitModalOpen, setProfitModalOpen] = useState(false);

  const [saveWarningModal, setSaveWarningModal] = useState<{
    warnings: { kind: 'stock' | 'cost' | 'price'; text: string }[];
    startNewAfter: boolean;
    openPreviewAfter: boolean;
  } | null>(null);
  const [saveErrorDiag, setSaveErrorDiag] = useState<string | null>(null);

  // Active saved invoice, editable invoice number & editable invoice date (defaults to today)
  const [activeInvoiceId, setActiveInvoiceId] = useState<string | null>(initialInvoiceId);
  const [invoiceCode, setInvoiceCode] = useState<string>(() => generateCode('INV'));
  const [invoiceDate, setInvoiceDate] = useState<string>(() => getTodayIsoLocal());
  const [nowClock] = useState<Date>(() => new Date());

  // Linked source (optional import from maintenance/order/quotation)
  const [linkedType, setLinkedType] = useState<InvoiceLinkedType>('none');
  const [linkedId, setLinkedId] = useState('');
  const [linkedCode, setLinkedCode] = useState('');

  // Customer, Tax Number, Notes & Direct 4-Option Payment Selector
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerTaxNumber, setCustomerTaxNumber] = useState('');
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [warrantyPeriod, setWarrantyPeriod] = useState('سنة كاملة');
  const [paymentChoice, setPaymentChoice] = useState<DirectPaymentChoice>(() =>
    allowSalesCash ? 'cash' : 'credit',
  );
  const [templateId, setTemplateId] = useState<InvoiceTemplateId>('classic_blue');

  // Configurable & Resizable Table Columns (persisted automatically)
  const {
    columnDefs,
    visibleColumns: rawVisibleColumns,
    widths,
    visible,
    totalTableWidth,
    toggleColumn,
    applyToAllScreens,
    resetColumns,
    startResize,
  } = useInvoiceTableColumns('mtc_sales_cols_v1', 'sales');

  const visibleColumns = useMemo(
    () => (allowViewCost ? rawVisibleColumns : rawVisibleColumns.filter((c) => c.id !== 'refPrice')),
    [rawVisibleColumns, allowViewCost],
  );

  // Inline Quick Add Customer Popover
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [quickCustName, setQuickCustName] = useState('');
  const [quickCustPhone, setQuickCustPhone] = useState('');
  const [quickCustCompany, setQuickCustCompany] = useState('');
  const [quickCustTaxNumber, setQuickCustTaxNumber] = useState('');
  const [savingQuickCust, setSavingQuickCust] = useState(false);
  const [quickNewProductOpen, setQuickNewProductOpen] = useState(false);

  // Quick Entry Bar (Unified Search + Instant Inquiry)
  const [quickQuery, setQuickQuery] = useState('');
  const [quickDropdownOpen, setQuickDropdownOpen] = useState(false);
  const [quickHighlightIdx, setQuickHighlightIdx] = useState(0);
  const [quickSelectedProduct, setQuickSelectedProduct] = useState<Product | null>(null);
  const [quickQty, setQuickQty] = useState('1');
  const [quickPrice, setQuickPrice] = useState('');

  // Table rows & selection
  const [rows, setRows] = useState<SalesLineRow[]>([]);
  const [selectedRowIdx, setSelectedRowIdx] = useState<number>(-1);

  // Bottom Final Calculations Bar
  const [additionAmount, setAdditionAmount] = useState('0');
  const [additionPercent, setAdditionPercent] = useState('0');
  const [additionType, setAdditionType] = useState(ADDITION_TYPES[0]);
  const [shippingAmount, setShippingAmount] = useState('0');
  const [invoiceDiscountAmount, setInvoiceDiscountAmount] = useState('0');
  const [invoiceDiscountPercent, setInvoiceDiscountPercent] = useState('0');
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [vatEnabled, setVatEnabled] = useState(false);
  const [vatPercent, setVatPercent] = useState('5');

  // UI Modals & Mobile Collapsible Sections
  const [saving, setSaving] = useState(false);
  const [mobileExtraMetaOpen, setMobileExtraMetaOpen] = useState(false);
  const [mobileCalcOptionsOpen, setMobileCalcOptionsOpen] = useState(false);
  const [searchInvoiceModalOpen, setSearchInvoiceModalOpen] = useState(false);
  const [searchInvoiceQuery, setSearchInvoiceQuery] = useState('');
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importTab, setImportTab] = useState<'maintenance' | 'order' | 'quotation'>('maintenance');
  const [moreRowModalOpen, setMoreRowModalOpen] = useState(false);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [lastSavedInvoice, setLastSavedInvoice] = useState<Invoice | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Refs for keyboard focus
  const searchInputRef = useRef<HTMLInputElement>(null);
  const quickQtyRef = useRef<HTMLInputElement>(null);
  const quickPriceRef = useRef<HTMLInputElement>(null);
  const rowQtyRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const rowPriceRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Load saved sales invoice into workspace
  const loadInvoiceIntoEditor = useCallback(
    (inv: Invoice) => {
      setActiveInvoiceId(inv.id);
      setInvoiceCode(inv.invoiceCode);
      setInvoiceDate(extractIsoFromTimestamp(inv.createdAt));
      setLinkedType(inv.linkedType || 'none');
      setLinkedId(inv.linkedId || '');
      setLinkedCode(inv.linkedCode || '');
      setCustomerName(inv.customerName || '');
      setCustomerPhone(inv.customerPhone || '');
      setCustomerTaxNumber(inv.customerTaxNumber || '');
      setNotes(inv.notes || '');
      setWarrantyPeriod(inv.warrantyPeriod || 'سنة كاملة');
      setPaymentChoice(
        inv.status !== 'paid'
          ? 'credit'
          : inv.paymentAccount === 'oman_arab_bank'
            ? 'oman_arab_bank'
            : inv.paymentAccount === 'bank_muscat'
              ? 'bank_muscat'
              : 'cash',
      );
      setTemplateId(inv.templateId || 'classic_blue');

      const pct = typeof inv.taxPercent === 'number' ? inv.taxPercent : 0;
      setVatEnabled(pct > 0);
      setVatPercent(pct > 0 ? String(pct) : '5');
      setTaxInclusive(false);

      const mappedRows: SalesLineRow[] = (inv.items || []).map((it, i) => {
        const matched =
          (it.productId ? products.find((pr) => pr.id === it.productId) : undefined) ||
          products.find((pr) => pr.name.trim() === it.description.trim());
        return {
          uid: `${inv.id}-sr-${i}`,
          productId: it.productId || matched?.id || '',
          sku: generateSmartProductCode(matched?.name || it.description, matched?.brand),
          name: it.description,
          unit: 'قطعة',
          available: matched ? matched.stockQty : 0,
          costPrice: Number(it.unitCost ?? matched?.costPrice ?? 0) || 0,
          catalogPrice: Number(matched?.price ?? it.unitPrice ?? 0) || 0,
          qty: Number(it.qty) || 1,
          price: Number(it.unitPrice) || 0,
          discount: 0,
          taxPercent: pct,
        };
      });

      setRows(mappedRows);
      setSelectedRowIdx(mappedRows.length > 0 ? 0 : -1);
      setAdditionAmount('0');
      setAdditionPercent('0');
      setShippingAmount('0');
      setInvoiceDiscountAmount(String(inv.discount || 0));
      setInvoiceDiscountPercent(
        inv.subtotal > 0 && inv.discount > 0
          ? String(Number(((inv.discount / inv.subtotal) * 100).toFixed(2)))
          : '0',
      );
      setConfirmDeleteOpen(false);
    },
    [products],
  );

  // Keep paymentChoice aligned with allowed cash/credit permissions when profile loads asynchronously
  useEffect(() => {
    if (isOwner) return;
    if (paymentChoice !== 'credit' && !allowSalesCash && allowSalesCredit) {
      setPaymentChoice('credit');
    } else if (paymentChoice === 'credit' && !allowSalesCredit && allowSalesCash) {
      setPaymentChoice('cash');
    }
  }, [isOwner, paymentChoice, allowSalesCash, allowSalesCredit]);

  // Start fresh blank sales invoice
  const handleNewInvoice = useCallback(() => {
    setActiveInvoiceId(null);
    setInvoiceCode(generateCode('INV'));
    setInvoiceDate(getTodayIsoLocal());
    setLinkedType('none');
    setLinkedId('');
    setLinkedCode('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerTaxNumber('');
    setNotes('');
    setWarrantyPeriod('سنة كاملة');
    setPaymentChoice(allowSalesCash ? 'cash' : 'credit');
    setQuickQuery('');
    setQuickSelectedProduct(null);
    setQuickQty('1');
    setQuickPrice('');
    setRows([]);
    setSelectedRowIdx(-1);
    setAdditionAmount('0');
    setAdditionPercent('0');
    setAdditionType(ADDITION_TYPES[0]);
    setShippingAmount('0');
    setInvoiceDiscountAmount('0');
    setInvoiceDiscountPercent('0');
    setConfirmDeleteOpen(false);
    window.setTimeout(() => searchInputRef.current?.focus(), 40);
  }, [allowSalesCash]);

  // Load initialInvoiceId if requested (e.g., Edit from list or ticket)
  useEffect(() => {
    if (!initialInvoiceId) return;
    const found = invoices.find((inv) => inv.id === initialInvoiceId);
    if (found) {
      loadInvoiceIntoEditor(found);
      onClearInitialEdit?.();
    }
  }, [initialInvoiceId, invoices, loadInvoiceIntoEditor, onClearInitialEdit]);

  // Pre-normalized search indexes (computed ONCE per catalog/customer update for instant keystrokes)
  const productSearchIndex = useMemo(
    () => buildSearchIndex(products, (p) => [p.name, p.brand, p.id, p.category, p.specs]),
    [products],
  );
  const customerSearchIndex = useMemo(
    () => buildSearchIndex(customersLedger, (c) => [c.name, c.phone, c.company, c.taxNumber]),
    [customersLedger],
  );

  const deferredQuickQuery = useDeferredValue(quickQuery);
  const deferredCustomerName = useDeferredValue(customerName);

  // Unified Search + Instant Inquiry Products List (scans ALL products in <2ms, skips work when closed)
  const filteredQuickProducts = useMemo(() => {
    if (!quickDropdownOpen) return [];
    if (!deferredQuickQuery.trim()) return products;
    return filterSearchIndex(productSearchIndex, deferredQuickQuery);
  }, [quickDropdownOpen, products, productSearchIndex, deferredQuickQuery]);

  // Filtered customers (only computed while dropdown is open)
  const filteredCustomers = useMemo(() => {
    if (!customerDropdownOpen) return [];
    return filterSearchIndex(customerSearchIndex, deferredCustomerName, 40);
  }, [customerDropdownOpen, customerSearchIndex, deferredCustomerName]);

  // Per-row computed values & invoice totals
  const computed = useMemo(() => {
    const globalVatPct = vatEnabled ? Math.max(0, Math.min(30, Number(vatPercent) || 0)) : 0;

    const rowCalcs = rows.map((r) => {
      const qty = Math.max(0, Number(r.qty) || 0);
      const price = Math.max(0, Number(r.price) || 0);
      const gross = round3(qty * price);
      const disc = Math.max(0, Math.min(gross, Number(r.discount) || 0));
      const afterDisc = round3(gross - disc);
      const rowVatPct = vatEnabled
        ? Math.max(0, Math.min(30, Number(r.taxPercent ?? globalVatPct) || 0))
        : 0;

      let vatAmt = 0;
      let finalTotal = afterDisc;
      let netBeforeVat = afterDisc;

      if (rowVatPct > 0) {
        if (taxInclusive) {
          netBeforeVat = round3(afterDisc / (1 + rowVatPct / 100));
          vatAmt = round3(afterDisc - netBeforeVat);
          finalTotal = afterDisc;
        } else {
          vatAmt = round3((afterDisc * rowVatPct) / 100);
          finalTotal = round3(afterDisc + vatAmt);
        }
      }

      return { gross, disc, rowVatPct, vatAmt, netBeforeVat, finalTotal };
    });

    const totalQty = round3(rows.reduce((s, r) => s + (Number(r.qty) || 0), 0));
    const sumGross = round3(rowCalcs.reduce((s, c) => s + c.gross, 0));
    const sumRowDisc = round3(rowCalcs.reduce((s, c) => s + c.disc, 0));
    const sumRowVat = round3(rowCalcs.reduce((s, c) => s + c.vatAmt, 0));
    const sumRowFinal = round3(rowCalcs.reduce((s, c) => s + c.finalTotal, 0));
    const costTotal = round3(
      rows.reduce((s, r) => s + (Number(r.qty) || 0) * (Number(r.costPrice) || 0), 0),
    );

    const addAmt = Math.max(0, Number(additionAmount) || 0);
    const shipAmt = Math.max(0, Number(shippingAmount) || 0);
    const invDiscAmt = Math.max(0, Number(invoiceDiscountAmount) || 0);

    const preFinal = Math.max(0, round3(sumRowFinal + addAmt + shipAmt - invDiscAmt));

    let totalVat = sumRowVat;
    if (vatEnabled && globalVatPct > 0 && (invDiscAmt > 0 || addAmt > 0)) {
      if (taxInclusive) {
        const net = round3(preFinal / (1 + globalVatPct / 100));
        totalVat = round3(preFinal - net);
      } else {
        const extraBase = round3(addAmt - invDiscAmt);
        const extraVat = round3((extraBase * globalVatPct) / 100);
        totalVat = Math.max(0, round3(sumRowVat + extraVat));
      }
    }

    const grandTotal = taxInclusive
      ? preFinal
      : round3(Math.max(0, sumRowFinal - sumRowVat + addAmt + shipAmt - invDiscAmt + totalVat));

    const paidVal = paymentChoice === 'credit' ? 0 : grandTotal;
    const remaining = Math.max(0, round3(grandTotal - paidVal));

    return {
      globalVatPct,
      rowCalcs,
      totalQty,
      sumGross,
      sumRowDisc,
      sumRowVat,
      sumRowFinal,
      costTotal,
      addAmt,
      shipAmt,
      invDiscAmt,
      totalDiscount: round3(sumRowDisc + invDiscAmt),
      totalVat,
      totalNet: Math.max(0, round3(grandTotal - totalVat)),
      grandTotal,
      paidVal,
      remaining,
    };
  }, [
    rows,
    vatEnabled,
    vatPercent,
    taxInclusive,
    additionAmount,
    shippingAmount,
    invoiceDiscountAmount,
    paymentChoice,
  ]);

  // Select product from unified search/inquiry dropdown -> auto-fetch sale price (or customer's last price within 3 months)
  const handlePickQuickProduct = useCallback(
    (prod: Product) => {
      setQuickSelectedProduct(prod);
      setQuickQuery(prod.name);
      let resolvedPrice = Number(prod.price) || 0;

      // Sahl ERP smart rule: reuse customer's last sale price for this item within 90 days
      const cleanCust = customerName.trim().toLowerCase();
      if (cleanCust && cleanCust !== 'عميل نقدي') {
        const cutoffMs = Date.now() - 90 * 24 * 60 * 60 * 1000;
        let latestMs = -1;
        let latestPrice: number | null = null;
        const targetName = prod.name.trim().toLowerCase();
        for (const inv of invoices) {
          if (inv.customerName.trim().toLowerCase() !== cleanCust) continue;
          const invMs =
            inv.createdAt && typeof inv.createdAt.toMillis === 'function'
              ? inv.createdAt.toMillis()
              : 0;
          if (invMs < cutoffMs || invMs <= latestMs) continue;
          const matchedItem = (inv.items || []).find(
            (it) =>
              (it.productId && it.productId === prod.id) ||
              it.description.trim().toLowerCase() === targetName,
          );
          if (matchedItem && Number(matchedItem.unitPrice) > 0) {
            latestMs = invMs;
            latestPrice = Number(matchedItem.unitPrice);
          }
        }
        if (latestPrice !== null && Math.abs(latestPrice - resolvedPrice) > 0.001) {
          resolvedPrice = latestPrice;
          onNotify(
            `تم تطبيق آخر سعر بيع للعميل لهذا الصنف خلال 3 أشهر: ${formatOMR(latestPrice)}`,
            'info',
          );
        }
      }

      setQuickPrice(String(resolvedPrice));
      setQuickDropdownOpen(false);
      window.setTimeout(() => {
        quickQtyRef.current?.focus();
        quickQtyRef.current?.select();
      }, 10);
    },
    [customerName, invoices, onNotify],
  );

  // Add item from Quick Entry Bar
  const handleAddQuickItem = useCallback(() => {
    const cleanName = quickQuery.trim();
    if (!cleanName) {
      onNotify('اختر أو اكتب اسم الصنف أولاً لإضافته إلى فاتورة البيع.', 'warning');
      searchInputRef.current?.focus();
      return;
    }

    const matchedProd =
      quickSelectedProduct && quickSelectedProduct.name === cleanName
        ? quickSelectedProduct
        : products.find((p) => p.name.trim() === cleanName);

    const qtyNum = Math.max(0.1, Number(quickQty) || 1);
    const fallbackPrice = matchedProd ? Number(matchedProd.price) || 0 : 0;
    const priceNum =
      quickPrice.trim() !== '' ? Math.max(0, Number(quickPrice) || 0) : fallbackPrice;
    const defaultRowVat = vatEnabled ? Math.max(0, Math.min(30, Number(vatPercent) || 0)) : 0;

    setRows((prev) => {
      if (prev.length >= 30) {
        onNotify('الحد الأقصى هو 30 بنداً في فاتورة البيع الواحدة.', 'warning');
        return prev;
      }
      const normNewName = (matchedProd ? matchedProd.name : cleanName).trim().toLowerCase();
      const existingIdx = prev.findIndex(
        (r) =>
          (matchedProd && r.productId && r.productId === matchedProd.id) ||
          r.name.trim().toLowerCase() === normNewName,
      );
      if (existingIdx >= 0) {
        const next = prev.map((r, i) =>
          i === existingIdx ? { ...r, qty: round3(r.qty + qtyNum) } : r,
        );
        setSelectedRowIdx(existingIdx);
        onNotify(
          `الصنف «${prev[existingIdx].name}» موجود بالفعل في الفاتورة — تم دمج الكمية في نفس السطر بدلاً من التكرار.`,
          'info',
        );
        return next;
      }
      const nextRow: SalesLineRow = {
        uid: makeUid(),
        productId: matchedProd?.id || '',
        sku: matchedProd
          ? generateSmartProductCode(matchedProd.name, matchedProd.brand)
          : generateSmartProductCode(cleanName),
        name: matchedProd ? matchedProd.name : cleanName,
        unit: 'قطعة',
        available: matchedProd ? matchedProd.stockQty : 0,
        costPrice: matchedProd ? Number(matchedProd.costPrice) || 0 : 0,
        catalogPrice: matchedProd ? Number(matchedProd.price) || 0 : 0,
        qty: qtyNum,
        price: priceNum,
        discount: 0,
        taxPercent: defaultRowVat,
      };
      const next = [...prev, nextRow];
      setSelectedRowIdx(next.length - 1);
      return next;
    });

    setQuickQuery('');
    setQuickSelectedProduct(null);
    setQuickQty('1');
    setQuickPrice('');
    setQuickDropdownOpen(false);
    window.setTimeout(() => searchInputRef.current?.focus(), 10);
  }, [quickQuery, quickSelectedProduct, products, quickQty, quickPrice, vatEnabled, vatPercent, onNotify]);

  // Quick Add Customer inline
  const handleQuickSaveCustomer = async () => {
    if (!onAddCustomerLedger) return;
    const name = quickCustName.trim();
    const phone = quickCustPhone.trim();
    const taxNum = quickCustTaxNumber.trim();
    if (name.length < 2) {
      onNotify('يرجى إدخال اسم العميل (حرفان على الأقل).', 'warning');
      return;
    }
    setSavingQuickCust(true);
    try {
      await onAddCustomerLedger(
        {
          name: name.slice(0, 100),
          phone: phone.slice(0, 24),
          company: quickCustCompany.trim().slice(0, 120),
          taxNumber: taxNum.slice(0, 40),
          email: '',
          address: '',
          notes: '',
          openingBalance: 0,
        },
        { silent: true },
      );
      setCustomerName(name.slice(0, 100));
      setCustomerPhone(phone.slice(0, 24));
      setCustomerTaxNumber(taxNum.slice(0, 40));
      setQuickCustName('');
      setQuickCustPhone('');
      setQuickCustCompany('');
      setQuickCustTaxNumber('');
      setQuickCustOpen(false);
      onNotify(`تمت إضافة العميل «${name}» وتحديده في الفاتورة.`, 'success');
    } catch {
      onNotify('تعذّر إضافة العميل، حاول مرة أخرى.', 'error');
    } finally {
      setSavingQuickCust(false);
    }
  };

  // Import from Ticket / Order / Quotation
  const handleImportTicket = (t: MaintenanceTicket) => {
    setLinkedType('maintenance');
    setLinkedId(t.id);
    setLinkedCode(t.ticketCode);
    setCustomerName(t.customerName);
    setCustomerPhone(t.customerPhone);
    const partsRows: SalesLineRow[] =
      t.partsUsed && t.partsUsed.length > 0
        ? t.partsUsed.map((p, i) => {
            const matched = products.find((pr) => pr.id === p.productId);
            return {
              uid: `${t.id}-pt-${i}`,
              productId: p.productId || '',
              sku: generateSmartProductCode(matched?.name || p.name, matched?.brand),
              name: `قطعة غيار: ${p.name}`,
              unit: 'قطعة',
              available: matched?.stockQty ?? 0,
              costPrice: Number(p.unitCost ?? matched?.costPrice ?? 0) || 0,
              catalogPrice: Number(matched?.price ?? p.unitPrice ?? 0) || 0,
              qty: p.qty,
              price: p.unitPrice,
              discount: 0,
              taxPercent: vatEnabled ? Number(vatPercent) || 0 : 0,
            };
          })
        : [];
    const partsSum = partsRows.reduce((s, r) => s + r.qty * r.price, 0);
    const labor = Math.max(0, (t.quoteAmount || 0) - partsSum);
    const nextRows: SalesLineRow[] =
      partsRows.length > 0
        ? [
            ...(labor > 0
              ? [
                  {
                    uid: `${t.id}-lab`,
                    productId: '',
                    sku: 'SRV-1',
                    name: `أجور صيانة ${t.deviceType} ${t.deviceBrand}`.slice(0, 140),
                    unit: 'خدمة',
                    available: 0,
                    costPrice: 0,
                    catalogPrice: labor,
                    qty: 1,
                    price: labor,
                    discount: 0,
                    taxPercent: vatEnabled ? Number(vatPercent) || 0 : 0,
                  },
                ]
              : []),
            ...partsRows,
          ]
        : [
            {
              uid: `${t.id}-main`,
              productId: '',
              sku: 'SRV-1',
              name: `صيانة ${t.deviceType} ${t.deviceBrand}${t.quoteNote ? ` — ${t.quoteNote}` : ''}`.slice(
                0,
                140,
              ),
              unit: 'خدمة',
              available: 0,
              costPrice: 0,
              catalogPrice: Math.max(0, t.quoteAmount || 0),
              qty: 1,
              price: Math.max(0, t.quoteAmount || 0),
              discount: 0,
              taxPercent: vatEnabled ? Number(vatPercent) || 0 : 0,
            },
          ];
    setRows(nextRows);
    setSelectedRowIdx(0);
    if (t.quoteNote) setNotes(t.quoteNote.slice(0, 300));
    setImportModalOpen(false);
    onNotify(`تم استيراد بيانات تذكرة الصيانة ${t.ticketCode}`, 'success');
  };

  const handleImportOrder = (o: OrderRecord) => {
    setLinkedType('order');
    setLinkedId(o.id);
    setLinkedCode(o.orderCode);
    setCustomerName(o.customerName);
    setCustomerPhone(o.customerPhone);
    const nextRows: SalesLineRow[] =
      o.items.length > 0
        ? o.items.slice(0, 30).map((it, i) => {
            const matched = products.find((pr) => pr.id === it.productId);
            return {
              uid: `${o.id}-ord-${i}`,
              productId: it.productId,
              sku: generateSmartProductCode(matched?.name || it.name, matched?.brand),
              name: it.name,
              unit: 'قطعة',
              available: matched?.stockQty ?? 0,
              costPrice: Number(matched?.costPrice ?? it.costPrice ?? 0) || 0,
              catalogPrice: Number(matched?.price ?? it.price ?? 0) || 0,
              qty: Math.max(1, it.qty),
              price: Math.max(0, it.price),
              discount: 0,
              taxPercent: vatEnabled ? Number(vatPercent) || 0 : 0,
            };
          })
        : [];
    setRows(nextRows);
    setSelectedRowIdx(nextRows.length > 0 ? 0 : -1);
    if (o.paymentMethod === 'bank_muscat') {
      setPaymentChoice('bank_muscat');
    } else if (o.paymentMethod === 'oman_arab_bank') {
      setPaymentChoice('oman_arab_bank');
    }
    setImportModalOpen(false);
    onNotify(`تم استيراد طلب المتجر ${o.orderCode}`, 'success');
  };

  const handleImportQuotation = (q: Quotation) => {
    setLinkedType('quotation');
    setLinkedId(q.id);
    setLinkedCode(q.quotationCode);
    setCustomerName(q.customerName);
    setCustomerPhone(q.customerPhone);
    const nextRows: SalesLineRow[] = (q.items || []).slice(0, 30).map((it, i) => {
      const matched =
        (it.productId ? products.find((pr) => pr.id === it.productId) : undefined) ||
        products.find((pr) => pr.name.trim() === it.description.trim());
      return {
        uid: `${q.id}-q-${i}`,
        productId: it.productId || matched?.id || '',
        sku: generateSmartProductCode(matched?.name || it.description, matched?.brand),
        name: it.description,
        unit: 'قطعة',
        available: matched?.stockQty ?? 0,
        costPrice: Number(it.unitCost ?? matched?.costPrice ?? 0) || 0,
        catalogPrice: Number(matched?.price ?? it.unitPrice ?? 0) || 0,
        qty: it.qty,
        price: it.unitPrice,
        discount: 0,
        taxPercent: q.taxPercent || 0,
      };
    });
    setRows(nextRows);
    setSelectedRowIdx(nextRows.length > 0 ? 0 : -1);
    setInvoiceDiscountAmount(String(q.discount || 0));
    setVatEnabled((q.taxPercent || 0) > 0);
    if (q.taxPercent > 0) setVatPercent(String(q.taxPercent));
    setNotes(q.notes || `محوّلة من عرض السعر ${q.quotationCode}`);
    setImportModalOpen(false);
    onNotify(`تم استيراد عرض السعر ${q.quotationCode}`, 'success');
  };

  // Update a row field
  const updateRow = (idx: number, patch: Partial<SalesLineRow>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  // Reorder selected item row up (-1) or down (+1) in the invoice
  const moveSelectedRow = useCallback(
    (delta: -1 | 1) => {
      if (selectedRowIdx < 0 || selectedRowIdx >= rows.length) return;
      const targetIdx = selectedRowIdx + delta;
      if (targetIdx < 0 || targetIdx >= rows.length) return;
      setRows((prev) => {
        const next = [...prev];
        const [moved] = next.splice(selectedRowIdx, 1);
        next.splice(targetIdx, 0, moved);
        return next;
      });
      setSelectedRowIdx(targetIdx);
    },
    [selectedRowIdx, rows.length],
  );

  // Delete selected row (F8)
  const handleDeleteSelectedRow = useCallback(() => {
    if (selectedRowIdx < 0 || selectedRowIdx >= rows.length) {
      onNotify('حدد صفاً من الجدول أولاً للحذف.', 'info');
      return;
    }
    setRows((prev) => {
      const next = prev.filter((_, i) => i !== selectedRowIdx);
      setSelectedRowIdx(next.length === 0 ? -1 : Math.min(selectedRowIdx, next.length - 1));
      return next;
    });
  }, [selectedRowIdx, rows.length, onNotify]);

  // Addition % <-> Amount sync
  const handleAdditionAmountChange = (val: string) => {
    setAdditionAmount(val);
    const num = Math.max(0, Number(val) || 0);
    if (computed.sumRowFinal > 0) {
      setAdditionPercent(String(Number(((num / computed.sumRowFinal) * 100).toFixed(2))));
    }
  };
  const handleAdditionPercentChange = (val: string) => {
    setAdditionPercent(val);
    const pct = Math.max(0, Number(val) || 0);
    setAdditionAmount(String(round3((computed.sumRowFinal * pct) / 100)));
  };

  // Invoice Discount % <-> Amount sync
  const handleDiscountAmountChange = (val: string) => {
    setInvoiceDiscountAmount(val);
    const num = Math.max(0, Number(val) || 0);
    if (computed.sumRowFinal > 0) {
      setInvoiceDiscountPercent(String(Number(((num / computed.sumRowFinal) * 100).toFixed(2))));
    }
  };
  const handleDiscountPercentChange = (val: string) => {
    setInvoiceDiscountPercent(val);
    const pct = Math.max(0, Number(val) || 0);
    setInvoiceDiscountAmount(String(round3((computed.sumRowFinal * pct) / 100)));
  };

  // Round-off fractions ("خصم الفكة")
  const handleRoundOffDiscount = () => {
    const baseTotal = round3(computed.grandTotal + (Number(invoiceDiscountAmount) || 0));
    const floored = Math.floor(baseTotal);
    const fraction = round3(baseTotal - floored);
    if (fraction > 0) {
      handleDiscountAmountChange(String(fraction));
      onNotify(`تم خصم الفكة (${formatOMR(fraction)}) ليصبح الإجمالي ${formatOMR(floored)}`, 'info');
    } else {
      onNotify('الإجمالي عدد صحيح بالفعل ولا توجد فكة لخصمها.', 'info');
    }
  };

  // Save current sales invoice to Firestore (F12)
  const handleSaveInvoice = useCallback(
    async (startNewAfter = false, openPreviewAfter = false, skipWarnings = false) => {
      if (rows.length === 0) {
        onNotify('أضف صنفاً واحداً على الأقل قبل حفظ فاتورة البيع.', 'warning');
        searchInputRef.current?.focus();
        return;
      }

      const isCredit = paymentChoice === 'credit';
      const typedName = customerName.trim();
      const matchedCust = customersLedger.find((c) => c.name.trim() === typedName);
      const resolvedPhoneRaw = (customerPhone.trim() || matchedCust?.phone || '').trim();
      const cleanTaxNumber = (customerTaxNumber.trim() || matchedCust?.taxNumber || '').slice(0, 40);

      // Strict Credit (آجل) validation: block saving without real customer name & phone, reject "عميل نقدي"
      if (isCredit) {
        const normalizedName = typedName.replace(/\s+/g, ' ').toLowerCase();
        const isGenericCashName =
          !typedName ||
          typedName.length < 2 ||
          normalizedName === 'عميل نقدي' ||
          normalizedName === 'عميل كاش' ||
          normalizedName === 'نقدي' ||
          normalizedName === 'كاش' ||
          normalizedName === 'cash' ||
          normalizedName === 'cash customer';
        const phoneDigits = resolvedPhoneRaw.replace(/\D/g, '');
        if (isGenericCashName) {
          onNotify(
            'لا يمكن حفظ فاتورة آجل باسم «عميل نقدي» أو بدون اسم عميل — يرجى إدخال اسم العميل الحقيقي أولاً.',
            'error',
          );
          return;
        }
        if (phoneDigits.length < 7) {
          onNotify(
            'لا يمكن حفظ فاتورة آجل قبل إدخال رقم هاتف صحيح للعميل (7 أرقام على الأقل).',
            'error',
          );
          return;
        }
      }

      const cleanCustomer = (typedName.length >= 2 ? typedName : 'عميل نقدي').slice(0, 100);
      const cleanPhone = (resolvedPhoneRaw || '99500475').slice(0, 24);

      // Enforce Granular Sales Permissions for Non-Owner/Non-Admin Staff
      if (!activeInvoiceId && !allowSalesNew) {
        onNotify('ليست لديك صلاحية إنشاء فاتورة مبيعات جديدة.', 'error');
        return;
      }
      if (activeInvoiceId && !allowSalesEdit) {
        onNotify('ليست لديك صلاحية تعديل فاتورة مبيعات محفوظة.', 'error');
        return;
      }
      if (!isOwner && paymentChoice !== 'credit' && !allowSalesCash) {
        onNotify('ليست لديك صلاحية البيع النقدي. راجع مدير النظام في شاشة الصلاحيات.', 'error');
        return;
      }
      if (!isOwner && paymentChoice === 'credit' && !allowSalesCredit) {
        onNotify('ليست لديك صلاحية البيع الآجل. راجع مدير النظام في شاشة الصلاحيات.', 'error');
        return;
      }

      // Check stock, below-cost, and below-selling-price rules + build confirmation warnings
      const pendingWarnings: { kind: 'stock' | 'cost' | 'price'; text: string }[] = [];
      for (const r of rows) {
        const prod = r.productId ? products.find((p) => p.id === r.productId) : undefined;
        const effectiveCatalogPrice =
          r.catalogPrice > 0 ? r.catalogPrice : prod ? Number(prod.price) || 0 : 0;
        const effectiveCostPrice =
          r.costPrice > 0 ? r.costPrice : prod ? Number(prod.costPrice) || 0 : 0;

        // 1. Out-of-stock / quantity greater than available stock
        if (prod && !isServiceProduct(prod) && r.qty > prod.stockQty) {
          if (!isOwner && !allowSellOutOfStock) {
            onNotify(
              `الكمية المطلوبة للصنف «${r.name}» (${r.qty}) تتجاوز المتاح بالمخزن (${prod.stockQty}).`,
              'error',
            );
            return;
          }
          if (warnBelowStock) {
            pendingWarnings.push({
              kind: 'stock',
              text: `الصنف «${r.name}»: الكمية المطلوبة (${r.qty}) أكبر من المتاح في المخزن (${prod.stockQty}).`,
            });
          }
        }

        // 2. Selling below purchase/cost price
        if (effectiveCostPrice > 0 && r.price < effectiveCostPrice - 0.0005) {
          if (!isOwner && !allowBelowCost) {
            onNotify(
              `لا يُسمح بالبيع بأقل من سعر الشراء للصنف «${r.name}» (سعر الشراء: ${formatOMR(effectiveCostPrice)}).`,
              'error',
            );
            return;
          }
          if (warnBelowPrice) {
            pendingWarnings.push({
              kind: 'cost',
              text: `الصنف «${r.name}»: سعر البيع (${formatOMR(r.price)}) أقل من سعر الشراء (${formatOMR(effectiveCostPrice)}).`,
            });
          }
        } else if (effectiveCatalogPrice > 0 && r.price < effectiveCatalogPrice - 0.0005) {
          // 3. Selling below catalog selling price
          if (!isOwner && !allowBelowPrice) {
            onNotify(
              `لا يُسمح بالبيع بأقل من سعر البيع المحدد للصنف «${r.name}» (${formatOMR(effectiveCatalogPrice)}).`,
              'error',
            );
            return;
          }
          if (warnBelowPrice) {
            pendingWarnings.push({
              kind: 'price',
              text: `الصنف «${r.name}»: السعر المدخل (${formatOMR(r.price)}) أقل من سعر البيع المسجّل (${formatOMR(effectiveCatalogPrice)}).`,
            });
          }
        }
      }

      if (!isOwner && computed.totalDiscount > 0) {
        const allowDiscFlag = granularPermissions?.sales_allow_discount;
        const allowedPct = typeof maxDiscountPercent === 'number' ? maxDiscountPercent : 0;
        const allowedAmt = typeof maxDiscountAmount === 'number' ? maxDiscountAmount : 0;
        const actualPct =
          computed.sumGross > 0 ? (computed.totalDiscount / computed.sumGross) * 100 : 0;
        if (allowDiscFlag === false) {
          onNotify('ليست لديك صلاحية منح خصومات. راجع مدير النظام في شاشة الصلاحيات.', 'error');
          return;
        }
        if (allowedPct > 0 && actualPct > allowedPct + 0.01) {
          onNotify(
            `تجاوزت نسبة الخصم المسموحة لك (${allowedPct}%). الخصم الحالي ${actualPct.toFixed(1)}%.`,
            'error',
          );
          return;
        }
        if (allowedAmt > 0 && computed.totalDiscount > allowedAmt + 0.001) {
          onNotify(
            `تجاوزت قيمة الخصم المسموحة لك (${allowedAmt.toFixed(3)} ر.ع).`,
            'error',
          );
          return;
        }
      }

      // Ask explicit Yes/No approval before saving when selling exceeding stock, below selling price, or below cost
      if (!skipWarnings && pendingWarnings.length > 0) {
        setSaveWarningModal({
          warnings: pendingWarnings,
          startNewAfter,
          openPreviewAfter,
        });
        return;
      }

      const cleanItems: InvoiceItem[] = rows
        .map((r, i) => ({
          ...(r.productId ? { productId: r.productId } : {}),
          description: r.name.trim().slice(0, 160),
          qty: Math.max(0.1, Math.min(999, Number(r.qty) || 1)),
          unitPrice: Math.max(
            0,
            Math.min(
              50000,
              taxInclusive && computed.rowCalcs[i].rowVatPct > 0
                ? round3(r.price / (1 + computed.rowCalcs[i].rowVatPct / 100))
                : Number(r.price) || 0,
            ),
          ),
          unitCost: Math.max(0, Math.min(50000, Number(r.costPrice) || 0)),
        }))
        .filter((it) => it.description.length > 0)
        .slice(0, 30);

      if (cleanItems.length === 0) {
        onNotify('أضف بنداً صالحاً واحداً على الأقل.', 'warning');
        return;
      }

      const extraNotes: string[] = [];
      if (notes.trim()) extraNotes.push(notes.trim());
      if (computed.shipAmt > 0) extraNotes.push(`شحن: ${computed.shipAmt.toFixed(3)}`);
      if (computed.addAmt > 0) extraNotes.push(`${additionType}: ${computed.addAmt.toFixed(3)}`);
      const finalNotes = extraNotes.join(' | ').slice(0, 500);

      const safeInvoiceCode = normalizeSalesInvoiceCode(invoiceCode);

      // 1. Reject duplicate sales invoice number
      const dupInvNum = invoices.find(
        (inv) =>
          inv.id !== activeInvoiceId &&
          inv.invoiceCode.trim().toLowerCase() === safeInvoiceCode.trim().toLowerCase(),
      );
      if (dupInvNum) {
        onNotify(
          `رقم فاتورة البيع «${safeInvoiceCode}» مسجّل مسبقاً — يرجى تغيير رقم الفاتورة قبل الحفظ.`,
          'error',
        );
        return;
      }

      // 2. Reject duplicate items inside the same invoice
      const seenItemKeys = new Set<string>();
      for (const r of rows) {
        const normName = r.name.trim().toLowerCase();
        const itemKey = r.productId ? `id:${r.productId}` : `name:${normName}`;
        if (seenItemKeys.has(itemKey) || (normName && seenItemKeys.has(`name:${normName}`))) {
          onNotify(
            `يوجد صنف مكرر داخل الفاتورة («${r.name.trim()}») — يرجى دمج الكميات في سطر واحد بدون تكرار.`,
            'error',
          );
          return;
        }
        seenItemKeys.add(itemKey);
        if (normName) seenItemKeys.add(`name:${normName}`);
      }

      const safeTaxPct = Math.max(0, Math.min(30, Number(computed.globalVatPct) || 0));
      const resolvedAccount: TreasuryAccount =
        paymentChoice === 'oman_arab_bank'
          ? 'oman_arab_bank'
          : paymentChoice === 'bank_muscat'
            ? 'bank_muscat'
            : 'cash';
      const resolvedPaymentMethod: InvoicePaymentMethod = isCredit
        ? 'cod'
        : resolvedAccount === 'cash'
          ? 'cash'
          : 'transfer';
      const resolvedStatus: InvoiceStatus = isCredit ? 'issued' : 'paid';
      const effectiveSig = approvedStaffSignature || '';
      const hasValidSig =
        Boolean(effectiveSig) &&
        effectiveSig.startsWith('data:image/png;base64,') &&
        effectiveSig.length <= 100000;
      const cleanStaffName = (actorName.trim() || 'إدارة المركز').slice(0, 100);

      const clampNum = (v: number, min: number, max: number) =>
        Math.max(min, Math.min(max, Number.isFinite(v) ? v : min));
      const safeSubtotal = clampNum(computed.totalNet, 0, 500000);
      const safeDiscount = clampNum(computed.totalDiscount, 0, 500000);
      const safeTaxAmount = clampNum(computed.totalVat, 0, 200000);
      const safeGrandTotal = clampNum(computed.grandTotal, 0, 700000);
      const safeCostTotal = clampNum(computed.costTotal, 0, 700000);
      const effectiveActorId = (auth.currentUser?.uid || actorId || '').trim();
      const minimalItems = cleanItems.map((it) => ({
        description: it.description,
        qty: Math.max(1, Math.min(999, Math.round(it.qty) || 1)),
        unitPrice: it.unitPrice,
      }));
      const notesWithTax = [finalNotes, cleanTaxNumber ? `الرقم الضريبي: ${cleanTaxNumber}` : '']
        .filter(Boolean)
        .join(' | ')
        .slice(0, 500);

      setSaveErrorDiag(null);
      setSaving(true);
      try {
        // Auto-register any brand-new non-service item typed directly into Sales with negative stock (-qty) and 0 cost
        // so it shows in Inventory as negative and gets cost-reconciled automatically when the Purchase Invoice arrives!
        const resolvedCleanItems: InvoiceItem[] = [...cleanItems];
        if (!activeInvoiceId && onSaveProduct) {
          for (let i = 0; i < resolvedCleanItems.length; i++) {
            const it = resolvedCleanItems[i];
            if (!it.productId && !isServiceProduct({ name: it.description, description: it.description })) {
              const existingByName = products.find(
                (p) => p.name.trim().toLowerCase() === it.description.trim().toLowerCase(),
              );
              if (existingByName) {
                resolvedCleanItems[i] = { ...it, productId: existingByName.id };
              } else {
                try {
                  const negQty = -Math.max(1, Math.ceil(it.qty));
                  const createdProd = await onSaveProduct({
                    name: it.description.slice(0, 120),
                    category: 'accessories',
                    brand: 'عام',
                    price: it.unitPrice,
                    costPrice: 0,
                    stockQty: negQty,
                    isService: false,
                    status: 'out_of_stock',
                    warranty: warrantyPeriod.trim() || 'حسب الفاتورة',
                    specs: encodeNegStockSpecs('صنف مضاف تلقائياً من فاتورة بيع (بانتظار فاتورة الشراء)', negQty),
                    imageUrl: '/mtc-logo.png',
                    featured: false,
                  });
                  if (createdProd && createdProd.id) {
                    resolvedCleanItems[i] = {
                      ...it,
                      productId: createdProd.id,
                      unitCost: 0,
                    };
                  }
                } catch {
                  // Do not block saving the sales invoice if auto-creating a catalog product is restricted
                }
              }
            }
          }
        }
        const finalCleanItems = resolvedCleanItems;
        const existingInv = activeInvoiceId
          ? invoices.find((inv) => inv.id === activeInvoiceId)
          : undefined;

        const isPermErr = (err: unknown) => {
          const code = (err as { code?: string })?.code || '';
          const msg = err instanceof Error ? err.message : String(err);
          return (
            code === 'permission-denied' ||
            msg.toLowerCase().includes('permission-denied') ||
            msg.toLowerCase().includes('insufficient permissions')
          );
        };

        if (existingInv) {
          // NOTE: Do NOT send `invoiceCode` on update — Firestore rule treats `invoiceCode` as immutable.
          // Also omit empty `customerTaxNumber` for compatibility with older live Firestore rules.
          const baseUpdatePayload: Record<string, unknown> = {
            linkedType: linkedId ? linkedType : 'none',
            linkedId: linkedId.slice(0, 128),
            linkedCode: linkedCode.slice(0, 24),
            customerName: cleanCustomer,
            customerPhone: cleanPhone,
            items: finalCleanItems,
            subtotal: safeSubtotal,
            discount: safeDiscount,
            taxPercent: safeTaxPct,
            taxAmount: safeTaxAmount,
            totalAmount: safeGrandTotal,
            costTotal: safeCostTotal,
            paymentMethod: resolvedPaymentMethod,
            paymentAccount: resolvedAccount,
            templateId,
            status: resolvedStatus,
            warrantyPeriod: warrantyPeriod.trim().slice(0, 100),
            notes: finalNotes,
            updatedAt: serverTimestamp(),
          };
          if (hasValidSig) {
            baseUpdatePayload.staffSignature = effectiveSig;
            baseUpdatePayload.staffSignedName = cleanStaffName;
            baseUpdatePayload.staffSignedAt = serverTimestamp();
          }
          const updatePayload: Record<string, unknown> = cleanTaxNumber
            ? { ...baseUpdatePayload, customerTaxNumber: cleanTaxNumber }
            : baseUpdatePayload;

          try {
            await updateDoc(doc(db, 'invoices', existingInv.id), updatePayload);
          } catch (firstErr) {
            if (!isPermErr(firstErr)) throw firstErr;
            // Retry 1: without customerTaxNumber
            try {
              if (cleanTaxNumber) {
                await updateDoc(doc(db, 'invoices', existingInv.id), {
                  ...baseUpdatePayload,
                  notes: notesWithTax,
                });
              } else {
                throw firstErr;
              }
            } catch (secondErr) {
              if (!isPermErr(secondErr)) throw secondErr;
              // Retry 2: strict minimal universal schema (compatible with any older Firestore rules)
              await updateDoc(doc(db, 'invoices', existingInv.id), {
                linkedType: linkedId ? linkedType : 'none',
                linkedId: linkedId.slice(0, 128),
                linkedCode: linkedCode.slice(0, 24),
                customerName: cleanCustomer,
                customerPhone: cleanPhone,
                items: minimalItems,
                subtotal: safeSubtotal,
                discount: safeDiscount,
                taxPercent: safeTaxPct,
                taxAmount: safeTaxAmount,
                totalAmount: safeGrandTotal,
                paymentMethod: resolvedPaymentMethod,
                status: resolvedStatus,
                notes: notesWithTax,
                updatedAt: serverTimestamp(),
              });
            }
          }
          onNotify(`تم تحديث فاتورة البيع ${existingInv.invoiceCode} بنجاح.`, 'success');
        } else {
          const chosenDateObj = isoDateToLocalDate(invoiceDate);
          const createdAtField = Timestamp.fromDate(chosenDateObj);
          const baseCreatePayload: Record<string, unknown> = {
            invoiceCode: safeInvoiceCode,
            linkedType: linkedId ? linkedType : 'none',
            linkedId: linkedId.slice(0, 128),
            linkedCode: linkedCode.slice(0, 24),
            customerName: cleanCustomer,
            customerPhone: cleanPhone,
            items: finalCleanItems,
            subtotal: safeSubtotal,
            discount: safeDiscount,
            taxPercent: safeTaxPct,
            taxAmount: safeTaxAmount,
            totalAmount: safeGrandTotal,
            costTotal: safeCostTotal,
            paymentMethod: resolvedPaymentMethod,
            paymentAccount: resolvedAccount,
            templateId,
            status: resolvedStatus,
            warrantyPeriod: warrantyPeriod.trim().slice(0, 100),
            notes: finalNotes,
            printCount: 0,
            lastPrintedBy: '',
            createdBy: effectiveActorId,
            createdByName: cleanStaffName,
            createdAt: createdAtField,
            updatedAt: serverTimestamp(),
          };
          if (hasValidSig) {
            baseCreatePayload.staffSignature = effectiveSig;
            baseCreatePayload.staffSignedName = cleanStaffName;
            baseCreatePayload.staffSignedAt = serverTimestamp();
          }
          const createPayload: Record<string, unknown> = sanitizeFormPayload(
            cleanTaxNumber
              ? { ...baseCreatePayload, customerTaxNumber: cleanTaxNumber }
              : baseCreatePayload,
          );

          let createdRef;
          try {
            createdRef = await addDoc(collection(db, 'invoices'), createPayload);
          } catch (firstErr) {
            if (!isPermErr(firstErr)) throw firstErr;
            // Retry 1: without customerTaxNumber
            try {
              if (cleanTaxNumber) {
                createdRef = await addDoc(
                  collection(db, 'invoices'),
                  sanitizeFormPayload({
                    ...baseCreatePayload,
                    notes: notesWithTax,
                  }),
                );
              } else {
                throw firstErr;
              }
            } catch (secondErr) {
              if (!isPermErr(secondErr)) throw secondErr;
              // Retry 2: strict minimal universal schema (compatible with any older Firestore rules)
              createdRef = await addDoc(collection(db, 'invoices'), {
                invoiceCode: safeInvoiceCode,
                linkedType: linkedId ? linkedType : 'none',
                linkedId: linkedId.slice(0, 128),
                linkedCode: linkedCode.slice(0, 24),
                customerName: cleanCustomer,
                customerPhone: cleanPhone,
                items: minimalItems,
                subtotal: safeSubtotal,
                discount: safeDiscount,
                taxPercent: safeTaxPct,
                taxAmount: safeTaxAmount,
                totalAmount: safeGrandTotal,
                paymentMethod: resolvedPaymentMethod,
                status: resolvedStatus,
                notes: notesWithTax,
                createdBy: effectiveActorId,
                createdByName: cleanStaffName,
                createdAt: createdAtField,
                updatedAt: serverTimestamp(),
              });
            }
          }
          try {
            await onLogDailyActivity?.({
              actionType: 'invoice',
              documentCode: safeInvoiceCode,
              customerName: cleanCustomer,
              amount: safeGrandTotal,
              summary: `إصدار فاتورة بيع (${safeInvoiceCode}) للعميل ${cleanCustomer}`.slice(0, 250),
            });
          } catch {
            // Never fail an already-saved invoice due to activity-log write issues
          }
          setLastSavedInvoice({
            id: createdRef.id,
            invoiceCode: safeInvoiceCode,
            linkedType: linkedId ? linkedType : 'none',
            linkedId: linkedId.slice(0, 128),
            linkedCode: linkedCode.slice(0, 24),
            customerName: cleanCustomer,
            customerPhone: cleanPhone,
            customerTaxNumber: cleanTaxNumber,
            items: cleanItems,
            subtotal: safeSubtotal,
            discount: safeDiscount,
            taxPercent: computed.globalVatPct,
            taxAmount: safeTaxAmount,
            totalAmount: safeGrandTotal,
            costTotal: safeCostTotal,
            paymentMethod: resolvedPaymentMethod,
            paymentAccount: resolvedAccount,
            templateId,
            status: resolvedStatus,
            warrantyPeriod: warrantyPeriod.trim().slice(0, 100),
            notes: finalNotes,
            printCount: 0,
            lastPrintedBy: '',
            staffSignature: hasValidSig ? effectiveSig : undefined,
            staffSignedName: cleanStaffName,
            createdBy: effectiveActorId,
            createdByName: cleanStaffName,
            createdAt: chosenDateObj,
            updatedAt: new Date(),
          });
          onNotify(`تم حفظ فاتورة البيع ${safeInvoiceCode} بنجاح.`, 'success');
        }

        if (existingInv) {
          setLastSavedInvoice({
            ...existingInv,
            invoiceCode: safeInvoiceCode,
            customerName: cleanCustomer,
            customerPhone: cleanPhone,
            customerTaxNumber: cleanTaxNumber,
            items: cleanItems,
            subtotal: safeSubtotal,
            discount: safeDiscount,
            taxPercent: computed.globalVatPct,
            taxAmount: safeTaxAmount,
            totalAmount: safeGrandTotal,
            costTotal: safeCostTotal,
            paymentMethod: resolvedPaymentMethod,
            paymentAccount: resolvedAccount,
            templateId,
            status: resolvedStatus,
            warrantyPeriod: warrantyPeriod.trim().slice(0, 100),
            notes: finalNotes,
            updatedAt: new Date(),
          });
        }

        // Sync inventory stock deltas (allows negative stock when selling out-of-stock items!)
        try {
          const stockDeltaByProd = new Map<string, number>();
          if (existingInv) {
            for (const oldIt of existingInv.items || []) {
              const matchedOld =
                (oldIt.productId ? products.find((p) => p.id === oldIt.productId) : undefined) ||
                products.find((p) => p.name.trim().toLowerCase() === (oldIt.description || '').trim().toLowerCase());
              if (matchedOld && !isServiceProduct(matchedOld) && !matchedOld.id.startsWith('demo-')) {
                stockDeltaByProd.set(
                  matchedOld.id,
                  (stockDeltaByProd.get(matchedOld.id) || 0) + (Number(oldIt.qty) || 0),
                );
              }
            }
          }
          for (const newIt of finalCleanItems) {
            const matchedNew =
              (newIt.productId ? products.find((p) => p.id === newIt.productId) : undefined) ||
              products.find((p) => p.name.trim().toLowerCase() === (newIt.description || '').trim().toLowerCase());
            if (matchedNew && !isServiceProduct(matchedNew) && !matchedNew.id.startsWith('demo-')) {
              stockDeltaByProd.set(
                matchedNew.id,
                (stockDeltaByProd.get(matchedNew.id) || 0) - (Number(newIt.qty) || 0),
              );
            }
          }

          for (const [prodId, delta] of stockDeltaByProd.entries()) {
            if (delta === 0) continue;
            const prod = products.find((p) => p.id === prodId);
            if (!prod) continue;
            const currentEffective = getEffectiveStockQty(prod);
            const nextQty = Math.trunc(currentEffective + delta);
            const nextStatus = nextQty <= 0 ? 'out_of_stock' : nextQty <= 3 ? 'low_stock' : 'in_stock';
            const nextSpecs = encodeNegStockSpecs(prod.specs || 'مواصفات قياسية', nextQty);
            try {
              await updateDoc(doc(db, 'products', prod.id), {
                stockQty: nextQty,
                specs: nextSpecs,
                status: nextStatus,
                updatedAt: serverTimestamp(),
              });
            } catch (stkErr) {
              const stkCode = (stkErr as { code?: string })?.code || '';
              if (nextQty < 0 && stkCode === 'permission-denied') {
                // Live Firestore rule enforces stockQty >= 0: store 0 + [NEG_STOCK:-N] tag in specs seamlessly!
                await updateDoc(doc(db, 'products', prod.id), {
                  stockQty: 0,
                  specs: nextSpecs,
                  status: 'out_of_stock',
                  updatedAt: serverTimestamp(),
                });
              }
            }
          }
        } catch {
          // Never fail a saved invoice due to background stock deduction issues
        }

        if (startNewAfter) {
          handleNewInvoice();
        }
        if (openPreviewAfter) {
          setPrintPreviewOpen(true);
        }
      } catch (error) {
        const errCode = (error as { code?: string })?.code || '';
        console.error('Sahl sales invoice save error:', errCode, error);
        if (errCode === 'permission-denied') {
          let diagDetail = '';
          try {
            const curUser = auth.currentUser;
            const opLabel = activeInvoiceId ? `تعديل (${invoiceCode})` : `إنشاء (${safeInvoiceCode})`;
            if (!curUser) {
              diagDetail = `${opLabel} | لا يوجد مستخدم مسجّل الدخول حالياً.`;
            } else {
              const userSnap = await getDoc(doc(db, 'users', curUser.uid));
              const uData = userSnap.exists()
                ? (userSnap.data() as {
                    role?: string;
                    active?: boolean;
                    permissions?: Record<string, boolean>;
                  })
                : null;
              const roleVal = uData?.role ?? 'غير موجود';
              const activeVal = uData ? (uData.active ? 'نشط' : 'موقوف') : 'لا يوجد ملف';
              const invPerm = uData?.permissions?.manageInvoices === true ? 'مفعّلة' : 'غير مفعّلة';
              const ordPerm = uData?.permissions?.manageOrders === true ? 'مفعّلة' : 'غير مفعّلة';
              const verVal = curUser.emailVerified ? 'مؤكّد' : 'غير مؤكّد';
              diagDetail = `${opLabel} | البريد: ${curUser.email || '—'} (${verVal}) | الدور: ${roleVal} | الحالة: ${activeVal} | manageInvoices: ${invPerm} | manageOrders: ${ordPerm}`;
            }
          } catch (diagErr) {
            diagDetail = `تعذّر قراءة ملف المستخدم: ${diagErr instanceof Error ? diagErr.message : String(diagErr)}`;
          }
          setSaveErrorDiag(diagDetail);
          onNotify(`رفضت قاعدة البيانات الحفظ — ${diagDetail}`, 'error');
        } else if (errCode === 'unavailable' || errCode === 'deadline-exceeded') {
          onNotify('انقطع الاتصال بقاعدة البيانات أثناء حفظ الفاتورة، أعد المحاولة.', 'error');
        } else {
          onNotify(
            `تعذّر حفظ فاتورة البيع${errCode ? ` (${errCode})` : ''} — تحقق من البيانات والاتصال.`,
            'error',
          );
        }
      } finally {
        setSaving(false);
      }
    },
    [
      rows,
      products,
      customerName,
      customerPhone,
      customerTaxNumber,
      customersLedger,
      isOwner,
      allowSalesNew,
      allowSalesEdit,
      allowSalesCash,
      allowSalesCredit,
      allowSellOutOfStock,
      allowBelowCost,
      allowBelowPrice,
      warnBelowStock,
      warnBelowPrice,
      computed,
      maxDiscountPercent,
      maxDiscountAmount,
      granularPermissions,
      taxInclusive,
      notes,
      additionType,
      invoiceCode,
      invoiceDate,
      paymentChoice,
      approvedStaffSignature,
      actorName,
      actorId,
      activeInvoiceId,
      invoices,
      linkedId,
      linkedType,
      linkedCode,
      templateId,
      warrantyPeriod,
      onSaveProduct,
      onLogDailyActivity,
      handleNewInvoice,
      onNotify,
    ],
  );

  // Delete saved sales invoice
  const handleDeleteCurrentInvoice = async () => {
    if (!activeInvoiceId) return;
    try {
      await deleteDoc(doc(db, 'invoices', activeInvoiceId));
      onNotify(`تم حذف فاتورة البيع ${invoiceCode}.`, 'info');
      handleNewInvoice();
    } catch (error) {
      onNotify('تعذّر حذف الفاتورة.', 'error');
      handleFirestoreError(error, OperationType.DELETE, `invoices/${activeInvoiceId}`);
    }
  };

  const handleApplyVoiceSales = useCallback(
    (raw: unknown) => {
      const data = raw as VoiceSalesResult;
      const matchedCust =
        (data.matchedCustomerId
          ? customersLedger.find((c) => c.id === data.matchedCustomerId)
          : undefined) ||
        (data.customerName
          ? customersLedger.find((c) => smartMatch(data.customerName || '', c.name, c.phone))
          : undefined);

      if (matchedCust) {
        setCustomerName(matchedCust.name);
        if (matchedCust.phone) setCustomerPhone(matchedCust.phone);
        if (matchedCust.taxNumber) setCustomerTaxNumber(matchedCust.taxNumber);
      } else if (data.customerName && data.customerName.trim()) {
        setCustomerName(data.customerName.trim().slice(0, 100));
        if (data.customerPhone) setCustomerPhone(data.customerPhone.trim().slice(0, 24));
      }

      if (data.paymentChoice === 'credit' && allowSalesCredit) {
        setPaymentChoice('credit');
      } else if (
        (data.paymentChoice === 'bank_muscat' ||
          data.paymentChoice === 'oman_arab_bank' ||
          data.paymentChoice === 'cash') &&
        allowSalesCash
      ) {
        setPaymentChoice(data.paymentChoice);
      }

      if (typeof data.discount === 'number' && data.discount > 0 && allowDiscount) {
        setInvoiceDiscountAmount(String(round3(data.discount)));
      }
      if (data.notes) {
        setNotes(data.notes.trim().slice(0, 300));
      }

      const defaultRowVat = vatEnabled ? Math.max(0, Math.min(30, Number(vatPercent) || 0)) : 0;
      const { lines: smartLines, autoAddedCount } = resolveSmartVoiceItems(
        data.items || [],
        products,
        {
          excludeAccessories: data.excludeAccessories,
          transcript: data.transcript,
        },
      );
      const newVoiceRows: SalesLineRow[] = smartLines.map((ln) => {
        const matchedProd = ln.product;
        const resolvedPrice = round3(ln.unitPrice);
        return {
          uid: makeUid(),
          productId: matchedProd?.id || '',
          sku: matchedProd
            ? generateSmartProductCode(matchedProd.name, matchedProd.brand)
            : generateSmartProductCode(ln.name),
          name: ln.name,
          unit: 'قطعة',
          available: matchedProd ? matchedProd.stockQty : 0,
          costPrice: matchedProd ? Number(matchedProd.costPrice) || 0 : 0,
          catalogPrice: matchedProd ? Number(matchedProd.price) || 0 : resolvedPrice,
          qty: ln.qty,
          price: resolvedPrice,
          discount: 0,
          taxPercent: defaultRowVat,
        };
      });

      if (newVoiceRows.length > 0) {
        setRows((prev) => {
          const merged = [...prev];
          for (const vr of newVoiceRows) {
            const normV = vr.name.trim().toLowerCase();
            const idx = merged.findIndex(
              (r) =>
                (vr.productId && r.productId && r.productId === vr.productId) ||
                r.name.trim().toLowerCase() === normV,
            );
            if (idx >= 0) {
              merged[idx] = { ...merged[idx], qty: round3(merged[idx].qty + vr.qty) };
            } else {
              merged.push(vr);
            }
          }
          return merged.slice(0, 30);
        });
        setSelectedRowIdx(0);
      }
      const autoNote = autoAddedCount > 0 ? ` (منها ${autoAddedCount} ملحقات متوافقة تلقائياً)` : '';
      onNotify(
        `تم تعبئة الفاتورة بالصوت (${newVoiceRows.length} صنف${autoNote}) — راجع ثم اضغط حفظ.`,
        'success',
      );
    },
    [customersLedger, products, allowSalesCash, allowSalesCredit, allowDiscount, vatEnabled, vatPercent, onNotify],
  );

  useEffect(() => {
    return subscribeGlobalVoiceCommand('sales', (payload) => {
      handleApplyVoiceSales(payload);
    });
  }, [handleApplyVoiceSales]);

  // Invoice Navigation (First, Prev, Next, Last)
  const currentInvoiceIdx = useMemo(
    () => (activeInvoiceId ? invoices.findIndex((inv) => inv.id === activeInvoiceId) : -1),
    [invoices, activeInvoiceId],
  );

  const goFirst = () => {
    if (invoices.length === 0) return onNotify('لا توجد فواتير مبيعات محفوظة بعد.', 'info');
    loadInvoiceIntoEditor(invoices[invoices.length - 1]);
  };
  const goLast = () => {
    if (invoices.length === 0) return onNotify('لا توجد فواتير مبيعات محفوظة بعد.', 'info');
    loadInvoiceIntoEditor(invoices[0]);
  };
  const goPrev = () => {
    if (invoices.length === 0) return onNotify('لا توجد فواتير مبيعات محفوظة بعد.', 'info');
    if (currentInvoiceIdx < 0) return loadInvoiceIntoEditor(invoices[0]);
    const nextIdx = Math.min(invoices.length - 1, currentInvoiceIdx + 1);
    loadInvoiceIntoEditor(invoices[nextIdx]);
  };
  const goNext = () => {
    if (invoices.length === 0) return onNotify('لا توجد فواتير مبيعات محفوظة بعد.', 'info');
    if (currentInvoiceIdx <= 0) return handleNewInvoice();
    loadInvoiceIntoEditor(invoices[currentInvoiceIdx - 1]);
  };

  // Focus helpers for F5 / F6
  const focusSelectedRowField = useCallback(
    (field: 'qty' | 'price') => {
      if (selectedRowIdx < 0 || !rows[selectedRowIdx]) {
        onNotify('حدد صفاً من الجدول أولاً.', 'info');
        return;
      }
      const uid = rows[selectedRowIdx].uid;
      const el = field === 'qty' ? rowQtyRefs.current[uid] : rowPriceRefs.current[uid];
      el?.focus();
      el?.select();
    },
    [selectedRowIdx, rows, onNotify],
  );

  const rootRef = useRef<HTMLDivElement>(null);

  // Scoped Keyboard Shortcuts (ONLY when Sales screen is actually visible on screen — never leaks to Products/Purchases/other tabs!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!rootRef.current || rootRef.current.offsetParent === null) return;

      if (e.key === 'Escape') {
        if (profitModalOpen) { e.preventDefault(); setProfitModalOpen(false); return; }
        if (saveWarningModal) { e.preventDefault(); setSaveWarningModal(null); return; }
        if (moreRowModalOpen) { e.preventDefault(); setMoreRowModalOpen(false); return; }
        if (searchInvoiceModalOpen) { e.preventDefault(); setSearchInvoiceModalOpen(false); return; }
        if (importModalOpen) { e.preventDefault(); setImportModalOpen(false); return; }
        if (quickCustOpen) { e.preventDefault(); setQuickCustOpen(false); return; }
        if (quickNewProductOpen) { e.preventDefault(); setQuickNewProductOpen(false); return; }
        if (printPreviewOpen) { e.preventDefault(); setPrintPreviewOpen(false); return; }
        return;
      }

      // Skip function shortcuts if a modal is already open on top
      if (
        printPreviewOpen ||
        searchInvoiceModalOpen ||
        moreRowModalOpen ||
        importModalOpen ||
        quickCustOpen ||
        quickNewProductOpen ||
        saveWarningModal ||
        profitModalOpen
      ) {
        return;
      }

      if (e.key === 'F4') {
        e.preventDefault();
        if (rows.length === 0 && !lastSavedInvoice) {
          onNotify('أضف صنفاً واحداً على الأقل لمعاينة الفاتورة قبل الطباعة.', 'warning');
          searchInputRef.current?.focus();
        } else {
          setPrintPreviewOpen(true);
        }
      } else if (e.key === 'F5') {
        e.preventDefault();
        focusSelectedRowField('qty');
      } else if (e.key === 'F6') {
        e.preventDefault();
        focusSelectedRowField('price');
      } else if (e.key === 'F7') {
        e.preventDefault();
        if (selectedRowIdx >= 0 && rows[selectedRowIdx]) {
          setMoreRowModalOpen(true);
        } else {
          onNotify('حدد صفاً من الجدول أولاً لعرض المزيد.', 'info');
        }
      } else if (e.key === 'F8') {
        e.preventDefault();
        handleDeleteSelectedRow();
      } else if (e.key === 'F10') {
        e.preventDefault();
        handleNewInvoice();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.code === 'KeyS' || e.key.toLowerCase() === 's' || e.key === 'س')
      ) {
        e.preventDefault();
        handleSaveInvoice(false);
      } else if (e.key === 'F12') {
        e.preventDefault();
        handleSaveInvoice(true);
      } else if (
        (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
        !quickDropdownOpen &&
        !customerDropdownOpen &&
        document.activeElement?.tagName !== 'SELECT' &&
        document.activeElement?.tagName !== 'INPUT'
      ) {
        if (rows.length > 0) {
          e.preventDefault();
          setSelectedRowIdx((prev) => {
            if (prev < 0) return 0;
            return e.key === 'ArrowUp'
              ? Math.max(0, prev - 1)
              : Math.min(rows.length - 1, prev + 1);
          });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    focusSelectedRowField,
    selectedRowIdx,
    rows,
    lastSavedInvoice,
    handleDeleteSelectedRow,
    handleSaveInvoice,
    handleNewInvoice,
    quickDropdownOpen,
    customerDropdownOpen,
    printPreviewOpen,
    searchInvoiceModalOpen,
    moreRowModalOpen,
    importModalOpen,
    quickCustOpen,
    quickNewProductOpen,
    saveWarningModal,
    profitModalOpen,
    onNotify,
  ]);

  const handleOpenSalesPreview = useCallback(() => {
    if (rows.length === 0 && !lastSavedInvoice) {
      onNotify('أضف صنفاً واحداً على الأقل لمعاينة الفاتورة قبل الطباعة.', 'warning');
      searchInputRef.current?.focus();
      return;
    }
    setPrintPreviewOpen(true);
  }, [rows.length, lastSavedInvoice, onNotify]);

  // Build printable Sales Invoice for official 10-template InvoicePreviewModal
  const printableSalesInvoice = useMemo<Invoice | null>(() => {
    if (!printPreviewOpen) return null;
    if (rows.length === 0 && lastSavedInvoice) {
      return invoices.find((inv) => inv.id === lastSavedInvoice.id) || lastSavedInvoice;
    }
    const saved = activeInvoiceId ? invoices.find((inv) => inv.id === activeInvoiceId) : undefined;
    const printItems: InvoiceItem[] =
      rows.length > 0
        ? rows.map((r, i) => ({
            ...(r.productId ? { productId: r.productId } : {}),
            description: `${r.name}${r.unit && r.unit !== 'قطعة' ? ` (${r.unit})` : ''}`,
            qty: r.qty,
            unitPrice:
              taxInclusive && computed.rowCalcs[i].rowVatPct > 0
                ? round3(r.price / (1 + computed.rowCalcs[i].rowVatPct / 100))
                : r.price,
            unitCost: r.costPrice,
          }))
        : [];
    if (printItems.length === 0) return null;

    const isCredit = paymentChoice === 'credit';
    const resolvedAccount: TreasuryAccount =
      paymentChoice === 'oman_arab_bank'
        ? 'oman_arab_bank'
        : paymentChoice === 'bank_muscat'
          ? 'bank_muscat'
          : 'cash';

    return {
      id: activeInvoiceId || `sales-preview-${Date.now()}`,
      invoiceCode: normalizeSalesInvoiceCode(invoiceCode),
      linkedType: linkedId ? linkedType : 'none',
      linkedId,
      linkedCode,
      customerName: customerName.trim() || 'عميل نقدي',
      customerPhone: customerPhone.trim() || saved?.customerPhone || '',
      customerTaxNumber: customerTaxNumber.trim() || saved?.customerTaxNumber || '',
      items: printItems,
      subtotal: computed.totalNet,
      discount: computed.totalDiscount,
      taxPercent: computed.globalVatPct,
      taxAmount: computed.totalVat,
      totalAmount: computed.grandTotal,
      costTotal: computed.costTotal,
      paymentMethod: isCredit ? 'cod' : resolvedAccount === 'cash' ? 'cash' : 'transfer',
      paymentAccount: resolvedAccount,
      templateId,
      status: isCredit ? 'issued' : 'paid',
      warrantyPeriod,
      notes: notes.trim(),
      printCount: saved?.printCount || 0,
      lastPrintedBy: saved?.lastPrintedBy,
      staffSignature: saved?.staffSignature || approvedStaffSignature || undefined,
      staffSignedName: saved?.staffSignedName || actorName || 'إدارة المركز',
      staffSignedAt: saved?.staffSignedAt,
      customerSignature: saved?.customerSignature,
      customerSignedName: saved?.customerSignedName,
      createdBy: saved?.createdBy || actorId,
      createdByName: saved?.createdByName || actorName || 'إدارة المركز',
      createdAt: saved?.createdAt ?? isoDateToLocalDate(invoiceDate),
      updatedAt: saved?.updatedAt ?? null,
    };
  }, [
    printPreviewOpen,
    activeInvoiceId,
    invoices,
    rows,
    taxInclusive,
    computed,
    invoiceCode,
    invoiceDate,
    linkedId,
    linkedType,
    linkedCode,
    customerName,
    customerPhone,
    customerTaxNumber,
    paymentChoice,
    templateId,
    warrantyPeriod,
    notes,
    approvedStaffSignature,
    actorName,
    actorId,
    lastSavedInvoice,
  ]);

  // Print / Sign / Template handlers for saved sales invoices
  const handleRecordPrint = async (inv: Invoice): Promise<boolean> => {
    const currentCount = inv.printCount || 0;
    if (!isOwner && typeof maxPrintCount === 'number' && maxPrintCount > 0 && currentCount >= maxPrintCount) {
      onNotify(`تجاوزت الحد الأقصى للطباعة (${maxPrintCount} مرات).`, 'error');
      return false;
    }
    const nextCount = currentCount + 1;
    try {
      if (activeInvoiceId && inv.id === activeInvoiceId) {
        await updateDoc(doc(db, 'invoices', activeInvoiceId), {
          printCount: nextCount,
          lastPrintedBy: actorName || 'إدارة المركز',
          lastPrintedAt: serverTimestamp(),
        });
      }
      await onLogDailyActivity?.({
        actionType: 'print',
        documentCode: inv.invoiceCode,
        customerName: inv.customerName,
        amount: inv.totalAmount,
        summary: `طباعة فاتورة البيع ${inv.invoiceCode} (المرة #${nextCount})`,
      });
    } catch {
      // ignore print log error
    }
    return true;
  };

  const handleStaffSign = async (inv: Invoice, payload: SignaturePayload) => {
    if (!activeInvoiceId || inv.id !== activeInvoiceId) return;
    await updateDoc(doc(db, 'invoices', activeInvoiceId), {
      staffSignature: payload.signatureDataUrl,
      staffSignedName: payload.signedName.trim().slice(0, 100),
      staffSignedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    onNotify(`تم حفظ التوقيع على الفاتورة ${inv.invoiceCode}`, 'success');
  };

  const handleCustomerSign = async (inv: Invoice, payload: SignaturePayload) => {
    if (!activeInvoiceId || inv.id !== activeInvoiceId) return;
    await updateDoc(doc(db, 'invoices', activeInvoiceId), {
      customerSignature: payload.signatureDataUrl,
      customerSignedName: payload.signedName.trim().slice(0, 100),
      updatedAt: serverTimestamp(),
    });
    onNotify(`تم حفظ توقيع العميل على الفاتورة ${inv.invoiceCode}`, 'success');
  };

  const handleChangeTemplate = async (inv: Invoice, nextTemplate: InvoiceTemplateId) => {
    setTemplateId(nextTemplate);
    if (activeInvoiceId && inv.id === activeInvoiceId) {
      try {
        await updateDoc(doc(db, 'invoices', activeInvoiceId), {
          templateId: nextTemplate,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // ignore template save error
      }
    }
  };

  const dateStr = `${nowClock.getFullYear()}/${pad2(nowClock.getMonth() + 1)}/${pad2(nowClock.getDate())}`;
  const timeStr = `${pad2(nowClock.getHours())}:${pad2(nowClock.getMinutes())}`;
  const selectedRow = selectedRowIdx >= 0 ? rows[selectedRowIdx] : null;

  const renderCell = (colId: InvoiceColumnId, row: SalesLineRow, idx: number) => {
    const calc = computed.rowCalcs[idx];
    switch (colId) {
      case 'sku':
        return (
          <td
            key={colId}
            className="px-1.5 py-2 border-l border-slate-200 text-center font-mono text-xs text-slate-600 tabular-nums truncate"
          >
            {row.sku}
          </td>
        );
      case 'name':
        return (
          <td key={colId} className="px-2.5 py-1 border-l border-slate-200">
            <input
              type="text"
              dir="auto"
              value={row.name}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) => updateRow(idx, { name: e.target.value })}
              className="w-full bg-transparent text-sm font-bold text-slate-900 focus:bg-white focus:px-1.5 focus:outline-none focus:ring-1 focus:ring-emerald-600 rounded-sm py-0.5"
            />
          </td>
        );
      case 'unit':
        return (
          <td key={colId} className="px-1 py-2 border-l border-slate-200 text-center">
            <select
              value={row.unit}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) => updateRow(idx, { unit: e.target.value })}
              className="w-full bg-transparent text-center text-xs font-semibold text-slate-700 focus:bg-white focus:outline-none"
            >
              {UNIT_PRESETS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </td>
        );
      case 'available':
        return (
          <td
            key={colId}
            className="px-1 py-2 border-l border-slate-200 text-center font-mono text-xs font-bold text-slate-700 tabular-nums"
          >
            {row.available}
          </td>
        );
      case 'refPrice':
        return (
          <td
            key={colId}
            className="px-1.5 py-2 border-l border-slate-200 text-center font-mono text-xs font-bold text-amber-800 tabular-nums"
          >
            {row.costPrice.toFixed(3)}
          </td>
        );
      case 'qty':
        return (
          <td key={colId} className="px-1 py-1.5 border-l border-slate-200">
            <input
              ref={(el) => {
                rowQtyRefs.current[row.uid] = el;
              }}
              type="number"
              min="0.1"
              step="any"
              dir="auto"
              value={row.qty}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) =>
                updateRow(idx, { qty: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full h-8 rounded-md bg-transparent text-center text-sm font-extrabold text-slate-900 tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600"
            />
          </td>
        );
      case 'price':
        return (
          <td key={colId} className="px-1 py-1.5 border-l border-slate-200">
            <input
              ref={(el) => {
                rowPriceRefs.current[row.uid] = el;
              }}
              type="number"
              min="0"
              step="0.001"
              dir="auto"
              disabled={!allowEditPrice}
              value={row.price}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) =>
                updateRow(idx, { price: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full h-8 rounded-md bg-transparent text-center text-sm font-bold text-slate-900 tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:opacity-60"
            />
          </td>
        );
      case 'gross':
        return (
          <td
            key={colId}
            className="px-1.5 py-2 border-l border-slate-200 text-center font-mono text-xs font-semibold text-slate-700 tabular-nums"
          >
            {calc.gross.toFixed(3)}
          </td>
        );
      case 'discount':
        return (
          <td key={colId} className="px-1 py-1.5 border-l border-slate-200">
            <input
              type="number"
              min="0"
              step="0.001"
              dir="auto"
              disabled={!allowDiscount}
              value={row.discount}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) =>
                updateRow(idx, { discount: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full h-8 rounded-md bg-transparent text-center text-xs font-semibold text-slate-800 tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:opacity-45"
            />
          </td>
        );
      case 'taxPercent':
        return (
          <td key={colId} className="px-1 py-1.5 border-l border-slate-200">
            <input
              type="number"
              min="0"
              max="30"
              step="0.5"
              dir="auto"
              disabled={!vatEnabled || !allowEditTax}
              value={vatEnabled ? row.taxPercent : 0}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) =>
                updateRow(idx, {
                  taxPercent: Math.max(0, Math.min(30, Number(e.target.value) || 0)),
                })
              }
              className="w-full h-8 rounded-md bg-transparent text-center text-xs font-semibold text-slate-700 tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-600 disabled:opacity-40"
            />
          </td>
        );
      case 'vatAmt':
        return (
          <td
            key={colId}
            className="px-1.5 py-2 border-l border-slate-200 text-center font-mono text-xs text-slate-700 tabular-nums"
          >
            {calc.vatAmt.toFixed(3)}
          </td>
        );
      case 'finalTotal':
        return (
          <td
            key={colId}
            className="px-1.5 py-2 text-center font-mono text-sm font-extrabold text-emerald-950 tabular-nums"
          >
            {calc.finalTotal.toFixed(3)}
          </td>
        );
    }
  };

  const renderFooterCell = (colId: InvoiceColumnId) => {
    switch (colId) {
      case 'name':
        return (
          <td key={colId} className="px-2.5 py-2 border-l border-emerald-200 text-right">
            إجمالي الجدول ({rows.length} صنف)
          </td>
        );
      case 'qty':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-emerald-200 text-center font-mono text-sm">
            {computed.totalQty}
          </td>
        );
      case 'gross':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-emerald-200 text-center font-mono">
            {computed.sumGross.toFixed(3)}
          </td>
        );
      case 'discount':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-emerald-200 text-center font-mono">
            {computed.sumRowDisc.toFixed(3)}
          </td>
        );
      case 'taxPercent':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-emerald-200 text-center font-mono">
            {computed.globalVatPct}%
          </td>
        );
      case 'vatAmt':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-emerald-200 text-center font-mono">
            {computed.sumRowVat.toFixed(3)}
          </td>
        );
      case 'finalTotal':
        return (
          <td key={colId} className="px-1.5 py-2 text-center font-mono text-sm text-emerald-950">
            {computed.sumRowFinal.toFixed(3)}
          </td>
        );
      default:
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-emerald-200 text-center text-slate-400">
            —
          </td>
        );
    }
  };

  return (
    <div
      ref={rootRef}
      dir="rtl"
      className="h-[calc(100dvh-38px)] lg:h-[calc(100vh-134px)] lg:min-h-[600px] w-full overflow-hidden flex flex-col rounded-none lg:rounded-xl border-0 lg:border lg:border-emerald-200/90 border-t-2 lg:border-t-4 border-t-emerald-600 bg-slate-100 text-slate-900 lg:shadow-sm"
    >
      {saveErrorDiag && (
        <div className="shrink-0 flex items-start justify-between gap-2 bg-rose-50 border-b border-rose-300 px-2.5 py-1.5 text-[11px] font-bold text-rose-900">
          <div className="flex items-start gap-1.5 min-w-0">
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="break-words leading-snug">
              تشخيص رفض الحفظ: {saveErrorDiag}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSaveErrorDiag(null)}
            className="rounded p-0.5 text-rose-700 hover:bg-rose-100 shrink-0"
            aria-label="إغلاق"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {/* MOBILE COMPACT HEADER (< lg): Essential Invoice Code + Live Total + Quick Search/New */}
      <div className="lg:hidden shrink-0 flex items-center justify-between gap-1.5 bg-white border-b border-emerald-200 px-2 py-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-extrabold text-emerald-800 shrink-0">
            {activeInvoiceId ? 'تعديل' : 'بيع'}
          </span>
          <span className="text-slate-300">·</span>
          <input
            type="text"
            dir="ltr"
            value={invoiceCode}
            onChange={(e) => setInvoiceCode(e.target.value)}
            aria-label="رقم فاتورة المبيعات"
            className="w-24 bg-transparent font-mono text-xs font-extrabold text-slate-900 border-b border-dashed border-emerald-300 focus:border-emerald-700 focus:outline-none"
          />
          <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-800 tabular-nums">
            {rows.length} صنف
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-sm font-black text-emerald-900 tabular-nums ml-0.5">
            {formatOMR(computed.grandTotal)}
          </span>
          {allowViewCurrentProfit && (
            <button
              type="button"
              title="عرض ربح الفاتورة الحالية"
              onClick={() => setProfitModalOpen(true)}
              className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 text-[11px] font-extrabold text-amber-900 hover:bg-amber-100"
            >
              <TrendingUp className="h-3.5 w-3.5 text-amber-700" />
              الربح
            </button>
          )}
          <button
            type="button"
            title="بحث الفواتير"
            onClick={() => setSearchInvoiceModalOpen(true)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="فاتورة جديدة"
            onClick={handleNewInvoice}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="إغلاق وتجاهل الفاتورة الحالية"
            onClick={() => {
              if (rows.length > 0 && !activeInvoiceId) {
                if (!window.confirm('هل تريد إغلاق الفاتورة الحالية وتجاهل الأصناف غير المحفوظة؟')) return;
              }
              handleNewInvoice();
              onNotify('تم إغلاق الفاتورة وتفريغ الشاشة.', 'info');
            }}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 text-[11px] font-extrabold text-rose-700 hover:bg-rose-100"
          >
            <X className="h-3.5 w-3.5" />
            إغلاق
          </button>
        </div>
      </div>

      {/* MAIN 3-COLUMN WORKSPACE (Full-Screen Flex on Mobile, Full 3-Column on Desktop lg:) */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* 1. RIGHT NARROW COLUMN: Main Sales Invoice Actions (Desktop lg+ only) */}
        <aside className="hidden lg:flex w-[158px] shrink-0 bg-white border-l border-slate-300 flex-col justify-between p-2 gap-2 overflow-y-auto">
          <div className="space-y-1.5">
            {/* Clean Invoice Type Header */}
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2 py-1.5 text-center">
              <span className="text-sm font-extrabold text-emerald-900">
                بيع | {activeInvoiceId ? 'تعديل' : 'جديد'}
              </span>
            </div>

            {/* Primary Save | New (F12) */}
            <button
              type="button"
              disabled={saving || (!activeInvoiceId && !allowSalesNew) || (Boolean(activeInvoiceId) && !allowSalesEdit)}
              onClick={() => handleSaveInvoice(true)}
              className="w-full min-h-[42px] rounded-xl border border-emerald-700 bg-emerald-600 px-2 py-1.5 text-center text-white hover:bg-emerald-700 active:scale-[0.99] transition-all shadow-xs disabled:opacity-50"
            >
              <span className="block text-[13px] font-extrabold leading-tight">
                {saving ? 'جاري الحفظ...' : 'حفظ | جديد'}
              </span>
              <span className="mt-0.5 block text-[10px] font-mono text-emerald-100">(F12)</span>
            </button>

            {/* Clean Print Preview (F4) */}
            <button
              type="button"
              onClick={handleOpenSalesPreview}
              className="w-full min-h-[34px] inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50/70 px-2 py-1 text-[11.5px] font-extrabold text-emerald-900 hover:bg-emerald-100 transition-colors"
            >
              <Printer className="h-3.5 w-3.5 text-emerald-700" />
              معاينة وطباعة <span className="font-mono text-[10px] text-emerald-700">(F4)</span>
            </button>

            {/* On-Demand Invoice Profit Button (hidden from customers until clicked) */}
            {allowViewCurrentProfit && (
              <button
                type="button"
                onClick={() => setProfitModalOpen(true)}
                className="w-full min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50/80 px-2 py-1 text-[11.5px] font-extrabold text-amber-950 hover:bg-amber-100 transition-colors"
              >
                <TrendingUp className="h-3.5 w-3.5 text-amber-700" />
                عرض ربح الفاتورة
              </button>
            )}

            {/* Optional Import from Ticket / Order / Quotation */}
            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              className="w-full min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-emerald-50 hover:border-emerald-200 hover:text-emerald-800"
            >
              <Import className="h-3.5 w-3.5 text-emerald-600" />
              استيراد تذكرة / طلب
            </button>

            <button
              type="button"
              onClick={() => {
                if (rows.length > 0 && !activeInvoiceId) {
                  if (!window.confirm('هل تريد إغلاق الفاتورة الحالية وتجاهل الأصناف غير المحفوظة؟')) return;
                }
                handleNewInvoice();
                onNotify('تم إغلاق الفاتورة وتفريغ الشاشة.', 'info');
              }}
              className="w-full min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-2 py-1 text-[11.5px] font-extrabold text-rose-700 hover:bg-rose-100"
            >
              <X className="h-3.5 w-3.5" />
              إغلاق / خروج
            </button>

            {/* Delete Saved Invoice */}
            {activeInvoiceId && allowSalesDelete && (
              confirmDeleteOpen ? (
                <div className="rounded-lg border border-rose-300 bg-rose-50 p-1.5 space-y-1">
                  <button
                    type="button"
                    onClick={handleDeleteCurrentInvoice}
                    className="w-full rounded-md bg-rose-600 px-2 py-1 text-xs font-bold text-white hover:bg-rose-700"
                  >
                    تأكيد الحذف
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(false)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                  >
                    إلغاء
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="w-full min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-white px-2 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  حذف الفاتورة
                </button>
              )
            )}
          </div>

          {/* Search & Navigation Buttons directly ABOVE Compact Payment Summary */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => setSearchInvoiceModalOpen(true)}
              className="w-full h-8 inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50/80 px-2 text-xs font-extrabold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
            >
              <Search className="h-3.5 w-3.5 text-emerald-700" />
              بحث الفواتير
            </button>

            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                title="الأول"
                onClick={goFirst}
                className="flex h-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800"
              >
                <ChevronFirst className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="السابق"
                onClick={goPrev}
                className="flex h-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="التالي"
                onClick={goNext}
                className="flex h-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="الأخير"
                onClick={goLast}
                className="flex h-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 hover:text-emerald-800"
              >
                <ChevronLast className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Compact Payment Summary */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs space-y-1 tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">الأصناف:</span>
                <strong className="text-slate-900">{rows.length}</strong>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">المدفوع:</span>
                <strong className="text-emerald-700">{formatOMR(computed.paidVal)}</strong>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-1">
                <span className="text-slate-600">المتبقي:</span>
                <strong className="text-amber-800">{formatOMR(computed.remaining)}</strong>
              </div>
              {allowViewCurrentProfit && rows.length > 0 && (
                <div className="flex items-center justify-between border-t border-slate-200 pt-1">
                  <span className="text-slate-600">الربح:</span>
                  <strong className="text-sky-700">
                    {formatOMR(Math.max(0, computed.totalNet - computed.costTotal))}
                  </strong>
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* 2. CENTER WIDE AREA: Compressed Top Entry + Resizable Table */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden bg-slate-50">
          {/* COMPRESSED TOP INPUT AREA (relative container for full-width 70%/30% product dropdown!) */}
          <section className="relative shrink-0 bg-white border-b border-slate-300 p-1.5 flex flex-col lg:flex-row items-stretch gap-2">
            {/* Right/Main 2 Compressed Input Rows */}
            <div className="flex-1 min-w-0 space-y-1.5">
              {/* Row 1: Unified Product Search + Qty + Sale Price + Add */}
              <div className="grid grid-cols-12 gap-1.5 items-center">
                <div className="col-span-12 sm:col-span-6 flex items-center gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      dir="auto"
                      value={quickQuery}
                      onFocus={() => setQuickDropdownOpen(true)}
                      onClick={() => setQuickDropdownOpen(true)}
                      onBlur={() => window.setTimeout(() => setQuickDropdownOpen(false), 180)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setQuickQuery(val);
                        setQuickDropdownOpen(true);
                        setQuickHighlightIdx(0);
                        const exact = products.find((p) => p.name.trim() === val.trim());
                        if (exact) {
                          setQuickSelectedProduct(exact);
                          setQuickPrice(String(Number(exact.price) || 0));
                        } else {
                          setQuickSelectedProduct(null);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (quickDropdownOpen && filteredQuickProducts.length > 0) {
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            setQuickHighlightIdx((p) => (p + 1) % filteredQuickProducts.length);
                            return;
                          }
                          if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            setQuickHighlightIdx(
                              (p) =>
                                (p - 1 + filteredQuickProducts.length) %
                                filteredQuickProducts.length,
                            );
                            return;
                          }
                          if (e.key === 'Enter' && !quickSelectedProduct) {
                            e.preventDefault();
                            handlePickQuickProduct(filteredQuickProducts[quickHighlightIdx]);
                            return;
                          }
                        }
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddQuickItem();
                        } else if (e.key === 'Escape') {
                          setQuickDropdownOpen(false);
                        }
                      }}
                      placeholder="ابحث واستعلم عن الصنف بالاسم أو الماركة أو الكود..."
                      className="w-full h-9 rounded-lg border border-slate-300 bg-white pr-8 pl-2.5 text-sm font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  {onSaveProduct && (
                    <button
                      type="button"
                      onClick={() => setQuickNewProductOpen(true)}
                      title="إضافة صنف جديد"
                      className="h-9 shrink-0 inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-gradient-to-l from-emerald-50 to-teal-50 px-2.5 text-xs font-extrabold text-emerald-800 hover:from-emerald-100 hover:to-teal-100 hover:border-emerald-400 active:scale-[0.99] transition-all whitespace-nowrap"
                    >
                      <PackagePlus className="h-3.5 w-3.5 text-emerald-600" />
                      <span>صنف جديد</span>
                    </button>
                  )}
                </div>

                {/* Quantity */}
                <div className="col-span-4 sm:col-span-2">
                  <input
                    ref={quickQtyRef}
                    type="number"
                    min="0.1"
                    step="any"
                    dir="auto"
                    value={quickQty}
                    onChange={(e) => setQuickQty(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        quickPriceRef.current?.focus();
                        quickPriceRef.current?.select();
                      }
                    }}
                    placeholder="الكمية"
                    title="الكمية"
                    className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-center text-sm font-bold text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                {/* Sale Price */}
                <div className="col-span-4 sm:col-span-2">
                  <input
                    ref={quickPriceRef}
                    type="number"
                    min="0"
                    step="0.001"
                    dir="auto"
                    value={quickPrice}
                    onChange={(e) => setQuickPrice(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddQuickItem();
                      }
                    }}
                    placeholder="سعر البيع"
                    title="سعر البيع"
                    className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-center text-sm font-bold text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                {/* Add Button */}
                <div className="col-span-4 sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleAddQuickItem}
                    className="w-full h-9 inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-700 bg-emerald-600 px-2.5 text-sm font-extrabold text-white hover:bg-emerald-700 active:scale-[0.99]"
                  >
                    <Plus className="h-4 w-4" />
                    أضف
                  </button>
                </div>
              </div>

              {/* Row 2: Payment + Customer (Always Visible) & Notes / Phone / Tax (Collapsible on Mobile) */}
              <div className="grid grid-cols-12 gap-1.5 items-center">
                {/* Notes directly beneath Product Search (Desktop always, Mobile only when extra details open) */}
                <div className={`${mobileExtraMetaOpen ? 'block' : 'hidden'} lg:block col-span-12 sm:col-span-6 lg:col-span-2 order-4 lg:order-none`}>
                  <input
                    type="text"
                    dir="auto"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="ملاحظات..."
                    className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800 focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                {/* 4 Direct Payment Buttons right beside Notes */}
                <div className="col-span-12 sm:col-span-6 lg:col-span-3 grid grid-cols-4 gap-0.5 h-10 lg:h-9 rounded-lg border border-slate-300 bg-slate-100 p-0.5 order-1 lg:order-none">
                  {DIRECT_PAYMENT_OPTIONS.map((opt) => {
                    const isBlocked = opt.id === 'credit' ? !allowSalesCredit : !allowSalesCash;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isBlocked}
                        onClick={() => setPaymentChoice(opt.id)}
                        className={`rounded-md px-0.5 text-[11px] font-extrabold transition-colors whitespace-nowrap truncate disabled:opacity-35 disabled:cursor-not-allowed ${
                          paymentChoice === opt.id
                            ? opt.id === 'credit'
                              ? 'bg-slate-800 text-white shadow-xs'
                              : 'bg-emerald-600 text-white shadow-xs'
                            : 'text-slate-700 hover:bg-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Customer Name + Quick Add Customer Button */}
                <div className="col-span-12 sm:col-span-6 lg:col-span-3 relative order-2 lg:order-none">
                  <div className="flex items-center gap-1">
                    <div className="relative flex-1 min-w-0">
                      <input
                        type="text"
                        dir="auto"
                        value={customerName}
                        onFocus={() => setCustomerDropdownOpen(true)}
                        onBlur={() => window.setTimeout(() => setCustomerDropdownOpen(false), 180)}
                        onChange={(e) => {
                          setCustomerName(e.target.value);
                          setCustomerDropdownOpen(true);
                        }}
                        placeholder={
                          paymentChoice === 'credit'
                            ? 'اسم العميل (مطلوب للآجل) *'
                            : 'اسم العميل (اختياري)...'
                        }
                        className={`w-full h-10 lg:h-9 rounded-lg border bg-white px-2.5 text-xs font-bold text-slate-900 focus:outline-none ${
                          paymentChoice === 'credit' && (!customerName.trim() || customerName.trim() === 'عميل نقدي')
                            ? 'border-amber-400 bg-amber-50/40 focus:border-amber-600'
                            : 'border-slate-300 focus:border-emerald-600'
                        }`}
                      />
                      {customerDropdownOpen && filteredCustomers.length > 0 && (
                        <div className="absolute right-0 left-0 top-full z-40 mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-300 bg-white shadow-xl divide-y divide-slate-100">
                          {filteredCustomers.map((cust) => (
                            <button
                              key={cust.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setCustomerName(cust.name);
                                setCustomerPhone(cust.phone || '');
                                setCustomerTaxNumber(cust.taxNumber || '');
                                setCustomerDropdownOpen(false);
                              }}
                              className="w-full px-3 py-2 text-start hover:bg-emerald-50 text-xs flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <span className="font-bold text-slate-900 block truncate">{cust.name}</span>
                                {cust.taxNumber && (
                                  <span className="text-[10px] font-mono text-emerald-700">
                                    ضريبي: {cust.taxNumber}
                                  </span>
                                )}
                              </div>
                              {cust.phone && (
                                <span dir="ltr" className="font-mono text-slate-500 shrink-0">
                                  {cust.phone}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    {onAddCustomerLedger && (
                      <button
                        type="button"
                        onClick={() => setQuickCustOpen((prev) => !prev)}
                        title="إضافة عميل جديد"
                        className={`h-10 w-10 lg:h-9 lg:w-9 shrink-0 inline-flex items-center justify-center rounded-lg border transition-colors ${
                          quickCustOpen
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        <UserPlus className="h-4 w-4" />
                      </button>
                    )}
                    {/* Mobile Extra Details Toggle Button */}
                    <button
                      type="button"
                      onClick={() => setMobileExtraMetaOpen((p) => !p)}
                      title="تفاصيل إضافية (ملاحظات / ضريبي / استيراد)"
                      className={`lg:hidden h-10 px-2.5 shrink-0 inline-flex items-center justify-center gap-1 rounded-lg border text-[11px] font-bold transition-colors ${
                        mobileExtraMetaOpen || notes.trim() || customerTaxNumber.trim()
                          ? 'bg-slate-800 text-white border-slate-800'
                          : 'bg-slate-50 text-slate-600 border-slate-300'
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      <span>المزيد</span>
                    </button>
                  </div>

                  {/* Inline Quick Add Customer Popover (includes Tax Number) */}
                  {quickCustOpen && onAddCustomerLedger && (
                    <div className="absolute left-0 top-full z-50 mt-1.5 w-72 rounded-xl border border-emerald-300 bg-white p-3 shadow-2xl space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-emerald-900">إضافة عميل جديد</span>
                        <button
                          type="button"
                          onClick={() => setQuickCustOpen(false)}
                          className="rounded-md p-0.5 text-slate-400 hover:text-slate-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        dir="auto"
                        value={quickCustName}
                        onChange={(e) => setQuickCustName(e.target.value)}
                        placeholder="اسم العميل *"
                        className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs font-semibold focus:border-emerald-600 focus:outline-none"
                      />
                      <input
                        type="tel"
                        dir="ltr"
                        value={quickCustPhone}
                        onChange={(e) => setQuickCustPhone(e.target.value)}
                        placeholder="رقم الهاتف (مثال 99500475)"
                        className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs text-end font-mono focus:border-emerald-600 focus:outline-none"
                      />
                      <input
                        type="text"
                        dir="ltr"
                        value={quickCustTaxNumber}
                        onChange={(e) => setQuickCustTaxNumber(e.target.value)}
                        placeholder="الرقم الضريبي للعميل (VAT No.)"
                        className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs text-end font-mono focus:border-emerald-600 focus:outline-none"
                      />
                      <input
                        type="text"
                        dir="auto"
                        value={quickCustCompany}
                        onChange={(e) => setQuickCustCompany(e.target.value)}
                        placeholder="الشركة / الجهة (اختياري)"
                        className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs focus:border-emerald-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={savingQuickCust}
                        onClick={handleQuickSaveCustomer}
                        className="w-full h-9 rounded-lg bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {savingQuickCust ? 'جاري الحفظ...' : 'حفظ وتحديد العميل'}
                      </button>
                    </div>
                  )}
                </div>

                {/* Customer Phone (Always visible on desktop, visible on mobile when Credit or Extra open) */}
                <div
                  className={`${
                    paymentChoice === 'credit' || mobileExtraMetaOpen ? 'block' : 'hidden'
                  } lg:block col-span-6 lg:col-span-2 order-3 lg:order-none`}
                >
                  <input
                    type="tel"
                    dir="ltr"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder={paymentChoice === 'credit' ? 'هاتف العميل *' : 'الهاتف'}
                    title="رقم هاتف العميل"
                    className={`w-full h-9 rounded-lg border bg-white px-2 text-xs text-end font-mono font-semibold text-slate-800 focus:outline-none ${
                      paymentChoice === 'credit' && customerPhone.replace(/\D/g, '').length < 7
                        ? 'border-amber-400 bg-amber-50/40 focus:border-amber-600'
                        : 'border-slate-300 focus:border-emerald-600'
                    }`}
                  />
                </div>

                {/* Customer Tax Number (Always visible on desktop, collapsible on mobile) */}
                <div
                  className={`${
                    mobileExtraMetaOpen ? 'block' : 'hidden'
                  } lg:block col-span-6 lg:col-span-2 order-5 lg:order-none`}
                >
                  <input
                    type="text"
                    dir="ltr"
                    value={customerTaxNumber}
                    onChange={(e) => setCustomerTaxNumber(e.target.value)}
                    placeholder="الرقم الضريبي"
                    title="الرقم الضريبي الخاص بالعميل"
                    className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs text-end font-mono font-semibold text-slate-800 focus:border-emerald-600 focus:outline-none"
                  />
                </div>

                {/* Mobile Quick Import Action + Editable Invoice Date inside Extra Details */}
                {mobileExtraMetaOpen && (
                  <div className="lg:hidden col-span-12 order-6 flex flex-wrap items-center gap-2 pt-0.5">
                    <div className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-2 py-1">
                      <span className="text-[11px] font-bold text-emerald-800">التاريخ:</span>
                      <input
                        type="date"
                        value={invoiceDate}
                        disabled={Boolean(activeInvoiceId)}
                        onChange={(e) => setInvoiceDate(e.target.value || getTodayIsoLocal())}
                        aria-label="تاريخ فاتورة البيع"
                        className="bg-transparent font-mono text-xs font-bold text-slate-900 focus:outline-none disabled:opacity-60"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setImportModalOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-xs font-bold text-emerald-800"
                    >
                      <Import className="h-3.5 w-3.5" />
                      استيراد من تذكرة / طلب / عرض
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Compact Left Total Card with Inline Editable Invoice Number & Date (Desktop lg+ only — mobile has top bar) */}
            <div className="hidden lg:flex lg:w-[202px] shrink-0 rounded-lg border border-emerald-200 bg-emerald-50/50 px-2 py-1.5 flex-col justify-between gap-0.5">
              <div className="flex items-center justify-between gap-1 border-b border-emerald-200/80 pb-0.5">
                <span className="text-[11px] font-bold text-emerald-800 shrink-0">ف رقم:</span>
                <input
                  type="text"
                  dir="ltr"
                  value={invoiceCode}
                  onChange={(e) => setInvoiceCode(e.target.value)}
                  aria-label="رقم فاتورة المبيعات"
                  className="w-full min-w-0 bg-transparent text-left font-mono text-xs font-extrabold text-slate-950 border-b border-dashed border-emerald-300 focus:border-emerald-700 focus:bg-white focus:px-1 rounded-xs focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between gap-1 text-[10.5px] text-slate-600 tabular-nums">
                <input
                  type="date"
                  value={invoiceDate}
                  disabled={Boolean(activeInvoiceId)}
                  onChange={(e) => setInvoiceDate(e.target.value || getTodayIsoLocal())}
                  title={
                    activeInvoiceId
                      ? 'التاريخ محفوظ للفاتورة'
                      : 'تاريخ فاتورة البيع (الافتراضي اليوم — قابل للتغيير)'
                  }
                  aria-label="تاريخ فاتورة البيع"
                  className="min-w-0 flex-1 bg-white/80 rounded border border-emerald-200/90 px-1 py-0.5 font-mono text-[11px] font-bold text-slate-800 focus:border-emerald-600 focus:outline-none disabled:opacity-70"
                />
                <span dir="ltr" className="font-mono shrink-0 text-[10px] text-slate-500">
                  {timeStr}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-[11px] font-bold text-emerald-900">الإجمالي</span>
                <span className="text-lg font-black tracking-tight text-emerald-950 tabular-nums leading-none">
                  {formatOMR(computed.grandTotal)}
                </span>
              </div>
            </div>

            {/* Full-Width Split Product Search + 30% Live Product Details Dropdown */}
            {quickDropdownOpen && (
              <ProductSearchSplitDropdown
                products={filteredQuickProducts}
                highlightIdx={quickHighlightIdx}
                accent="emerald"
                mode="sales"
                canViewCost={allowViewCost}
                onHighlight={setQuickHighlightIdx}
                onSelect={handlePickQuickProduct}
              />
            )}
          </section>

          {/* COMPACT TABLE TOOLBAR: Desktop only (drag-resize & columns picker not needed on mobile) */}
          <div className="hidden lg:flex shrink-0 items-center justify-between gap-2 bg-slate-100/90 border-b border-slate-200 px-2.5 py-1 text-[11px]">
            <span className="font-bold text-slate-600">
              جدول أصناف المبيعات — اسحب حدود الأعمدة لتوسيع أو تضييق أي عمود
            </span>
            <ColumnPickerButton
              columnDefs={columnDefs}
              visible={visible}
              accent="emerald"
              onToggle={toggleColumn}
              onApplyAll={applyToAllScreens}
              onReset={resetColumns}
            />
          </div>

          {/* MOBILE ULTRA-COMPACT SINGLE-LINE ITEMS LIST (< lg): Every item fits cleanly on 1 row */}
          <div className="lg:hidden flex-1 min-h-0 flex flex-col overflow-hidden bg-white">
            {/* Compact Sticky Header Row */}
            <div className="shrink-0 grid grid-cols-[minmax(0,1fr)_44px_62px_58px_24px] items-center gap-1 bg-emerald-50/95 border-b border-emerald-200 px-1.5 py-1 text-[10.5px] font-extrabold text-emerald-950">
              <span className="truncate">الصنف</span>
              <span className="text-center">ك</span>
              <span className="text-center">السعر</span>
              <span className="text-center">الإجمالي</span>
              <span aria-hidden="true" />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
              {rows.length === 0 ? (
                <div className="py-10 px-4 text-center text-slate-400">
                  <p className="text-xs font-bold text-slate-500">لا توجد أصناف في الفاتورة بعد</p>
                  <p className="mt-1 text-[11px]">ابحث عن الصنف بالأعلى واضغط «أضف»</p>
                </div>
              ) : (
                rows.map((row, idx) => {
                  const calc = computed.rowCalcs[idx];
                  const isSelected = idx === selectedRowIdx;
                  return (
                    <div
                      key={row.uid}
                      onClick={() => setSelectedRowIdx(idx)}
                      className={`grid grid-cols-[minmax(0,1fr)_44px_62px_58px_24px] items-center gap-1 px-1.5 py-1 transition-colors ${
                        isSelected
                          ? 'bg-emerald-50/80'
                          : idx % 2 === 0
                            ? 'bg-white'
                            : 'bg-slate-50/50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedRowIdx(idx);
                          setMoreRowModalOpen(true);
                        }}
                        title={row.name}
                        className="min-w-0 text-start text-[11.5px] font-bold text-slate-900 truncate leading-tight"
                      >
                        <span className="text-emerald-700 font-mono text-[10.5px] ml-0.5">{idx + 1}.</span>
                        {row.name}
                      </button>
                      <input
                        type="number"
                        min="0.1"
                        step="any"
                        dir="auto"
                        aria-label="الكمية"
                        value={row.qty}
                        onChange={(e) =>
                          updateRow(idx, { qty: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-full h-7 rounded border border-slate-200 bg-slate-50 px-0.5 text-center text-[11.5px] font-extrabold text-slate-900 tabular-nums focus:bg-white focus:border-emerald-600 focus:outline-none"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        dir="auto"
                        aria-label="السعر"
                        value={row.price}
                        onChange={(e) =>
                          updateRow(idx, { price: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-full h-7 rounded border border-slate-200 bg-slate-50 px-0.5 text-center text-[11.5px] font-bold text-slate-900 tabular-nums focus:bg-white focus:border-emerald-600 focus:outline-none"
                      />
                      <span className="text-center font-mono text-[11.5px] font-black text-emerald-900 tabular-nums truncate">
                        {calc.finalTotal.toFixed(3)}
                      </span>
                      <button
                        type="button"
                        aria-label="حذف الصنف"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRows((prev) => prev.filter((_, i) => i !== idx));
                        }}
                        className="flex h-7 w-6 items-center justify-center rounded border border-rose-200/80 bg-rose-50/70 text-rose-600 active:bg-rose-100"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* DESKTOP RESIZABLE & CONFIGURABLE ITEMS TABLE (lg+ only) */}
          <div className="hidden lg:flex flex-1 min-h-0 flex-col overflow-hidden bg-white">
            <div className="flex-1 min-h-0 overflow-auto">
              <table
                data-no-auto-resize="true"
                style={{ width: `${totalTableWidth}px`, minWidth: '100%' }}
                className="table-fixed border-collapse text-sm"
              >
                <colgroup>
                  {visibleColumns.map((col) => (
                    <col key={col.id} style={{ width: `${widths[col.id]}px` }} />
                  ))}
                </colgroup>
                <thead className="sticky top-0 z-20 bg-emerald-50/90 text-emerald-950 border-b border-emerald-200 shadow-2xs select-none">
                  <tr className="text-xs font-extrabold">
                    {visibleColumns.map((col) => (
                      <th
                        key={col.id}
                        className={`relative px-2 py-2 border-l border-slate-200 ${
                          col.id === 'name' ? 'text-right' : 'text-center'
                        }`}
                      >
                        <span className="block truncate">{col.label}</span>
                        {/* RTL Drag-to-Resize Handle on Left Edge */}
                        <span
                          role="separator"
                          aria-orientation="vertical"
                          title={`سحب لتوسيع أو تضييق عمود ${col.label}`}
                          onMouseDown={(e) => startResize(col.id, e)}
                          className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-emerald-500/60 active:bg-emerald-600 transition-colors"
                        />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={visibleColumns.length} className="py-16 text-center text-slate-400">
                        <p className="text-base font-bold text-slate-500">
                          لا توجد أصناف في فاتورة المبيعات بعد
                        </p>
                        <p className="mt-1.5 text-xs">
                          اضغط داخل خانة البحث بالأعلى لاختيار الصنف من جميع الأصناف المتاحة.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    rows.map((row, idx) => {
                      const isSelected = idx === selectedRowIdx;
                      return (
                        <tr
                          key={row.uid}
                          onClick={() => setSelectedRowIdx(idx)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-emerald-50/90 ring-1 ring-inset ring-emerald-300'
                              : idx % 2 === 0
                                ? 'bg-white hover:bg-slate-50'
                                : 'bg-slate-50/50 hover:bg-slate-100/70'
                          }`}
                        >
                          {visibleColumns.map((col) => renderCell(col.id, row, idx))}
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {/* Sticky Green Totals Footer */}
                <tfoot className="sticky bottom-0 z-20 bg-emerald-50/95 border-t-2 border-emerald-300 text-emerald-950 font-extrabold text-xs tabular-nums">
                  <tr>{visibleColumns.map((col) => renderFooterCell(col.id))}</tr>
                </tfoot>
              </table>
            </div>
          </div>
        </main>

        {/* 3. LEFT NARROW COLUMN: Selected Row Actions + Up/Down Arrows (Desktop lg+ only) */}
        <aside className="hidden lg:flex w-[98px] shrink-0 bg-white border-r border-slate-300 flex-col justify-between p-1.5 gap-1.5">
          <div className="space-y-1.5">
            <p className="text-[11px] font-extrabold text-slate-600 text-center pb-1 border-b border-slate-200">
              الصنف المحدد
            </p>
            <button
              type="button"
              onClick={() => focusSelectedRowField('qty')}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-slate-50 px-1 py-1 text-center hover:bg-emerald-50 hover:border-emerald-300"
            >
              <span className="block text-xs font-extrabold text-slate-900">الكمية</span>
              <span className="block text-[10px] font-mono text-slate-500">(F5)</span>
            </button>
            <button
              type="button"
              onClick={() => focusSelectedRowField('price')}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-slate-50 px-1 py-1 text-center hover:bg-emerald-50 hover:border-emerald-300"
            >
              <span className="block text-xs font-extrabold text-slate-900">السعر</span>
              <span className="block text-[10px] font-mono text-slate-500">(F6)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!selectedRow) {
                  onNotify('حدد صفاً من الجدول أولاً لعرض المزيد.', 'info');
                  return;
                }
                setMoreRowModalOpen(true);
              }}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-slate-50 px-1 py-1 text-center hover:bg-emerald-50 hover:border-emerald-300"
            >
              <span className="block text-xs font-extrabold text-slate-900">المزيد</span>
              <span className="block text-[10px] font-mono text-slate-500">(F7)</span>
            </button>
            <button
              type="button"
              onClick={handleDeleteSelectedRow}
              className="w-full min-h-[42px] rounded-lg border border-rose-200 bg-rose-50/70 px-1 py-1 text-center hover:bg-rose-100"
            >
              <span className="block text-xs font-extrabold text-rose-900">حذف</span>
              <span className="block text-[10px] font-mono text-rose-700">(F8)</span>
            </button>
          </div>

          {/* Up / Down Item Reorder Arrows */}
          <div className="space-y-1 pt-1.5 border-t border-slate-200">
            <p className="text-[10px] font-bold text-slate-400 text-center">ترتيب الصنف</p>
            <button
              type="button"
              title="رفع الصنف لأعلى"
              disabled={rows.length < 2 || selectedRowIdx <= 0}
              onClick={() => moveSelectedRow(-1)}
              className="w-full h-9 flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 disabled:opacity-40"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="خفض الصنف لأسفل"
              disabled={rows.length < 2 || selectedRowIdx < 0 || selectedRowIdx >= rows.length - 1}
              onClick={() => moveSelectedRow(1)}
              className="w-full h-9 flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-emerald-50 hover:border-emerald-300 disabled:opacity-40"
            >
              <ArrowDown className="h-4 w-4" />
            </button>
          </div>
        </aside>
      </div>

      {/* MOBILE COLLAPSIBLE DISCOUNT / VAT / WARRANTY + PRIMARY ACTION BAR (< lg) */}
      <section className="lg:hidden shrink-0 bg-white border-t border-slate-200 px-2 py-1.5 pb-safe space-y-1.5">
        <button
          type="button"
          onClick={() => setMobileCalcOptionsOpen((p) => !p)}
          className="w-full flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700"
        >
          <span>
            خصم / ضريبة / ضمان
            {(computed.totalDiscount > 0 || vatEnabled) && (
              <span className="mr-1.5 text-emerald-700 tabular-nums">
                ({computed.totalDiscount > 0 ? `خصم ${formatOMR(computed.totalDiscount)}` : ''}
                {computed.totalDiscount > 0 && vatEnabled ? ' · ' : ''}
                {vatEnabled ? `ضريبة ${computed.globalVatPct}%` : ''})
              </span>
            )}
          </span>
          {mobileCalcOptionsOpen ? (
            <ChevronUp className="h-4 w-4 text-slate-500" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-500" />
          )}
        </button>

        {mobileCalcOptionsOpen && (
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">خصم (ر.ع.)</label>
              <input
                type="number"
                min="0"
                step="0.001"
                dir="auto"
                value={invoiceDiscountAmount}
                onChange={(e) => handleDiscountAmountChange(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-center font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">الضمان</label>
              <select
                value={warrantyPeriod}
                onChange={(e) => setWarrantyPeriod(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 font-semibold text-slate-700"
              >
                {WARRANTY_PRESETS.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>
            <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-1.5 font-bold text-slate-700">
                <input
                  type="checkbox"
                  disabled={!allowEditTax}
                  checked={vatEnabled}
                  onChange={(e) => setVatEnabled(e.target.checked)}
                  className="h-4 w-4 accent-emerald-600 disabled:opacity-40"
                />
                ضريبة القيمة المضافة ({vatPercent}%)
              </label>
              {vatEnabled && (
                <input
                  type="number"
                  min="0"
                  max="30"
                  step="0.5"
                  disabled={!allowEditTax}
                  value={vatPercent}
                  onChange={(e) => {
                    const val = e.target.value;
                    setVatPercent(val);
                    const num = Math.max(0, Math.min(30, Number(val) || 0));
                    setRows((prev) => prev.map((r) => ({ ...r, taxPercent: num })));
                  }}
                  className="h-8 w-16 rounded-md border border-slate-300 bg-white px-1 text-center font-mono text-xs tabular-nums disabled:opacity-45"
                />
              )}
            </div>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveInvoice(true, true)}
            className="flex-1 min-h-[44px] rounded-xl bg-emerald-600 px-3 py-2 text-xs sm:text-sm font-extrabold text-white hover:bg-emerald-700 active:scale-[0.99] shadow-xs disabled:opacity-50 whitespace-nowrap"
          >
            {saving ? 'جاري الحفظ...' : `حفظ ومعاينة · ${formatOMR(computed.grandTotal)}`}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveInvoice(true, false)}
            className="min-h-[44px] inline-flex items-center justify-center rounded-xl border border-slate-300 bg-slate-100 px-2.5 text-xs font-extrabold text-slate-800 whitespace-nowrap disabled:opacity-50"
          >
            حفظ
          </button>
          <button
            type="button"
            onClick={handleOpenSalesPreview}
            className="min-h-[44px] inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-3 text-xs font-extrabold text-emerald-900 whitespace-nowrap"
          >
            <Printer className="h-4 w-4 text-emerald-700" />
            معاينة
          </button>
          {activeInvoiceId && canDelete && (
            <button
              type="button"
              onClick={() => {
                if (confirmDeleteOpen) {
                  void handleDeleteCurrentInvoice();
                } else {
                  setConfirmDeleteOpen(true);
                }
              }}
              title={confirmDeleteOpen ? 'تأكيد الحذف' : 'حذف الفاتورة'}
              className={`min-h-[44px] px-3 inline-flex items-center justify-center rounded-xl border text-xs font-bold ${
                confirmDeleteOpen
                  ? 'border-rose-600 bg-rose-600 text-white'
                  : 'border-rose-200 bg-rose-50 text-rose-700'
              }`}
            >
              {confirmDeleteOpen ? 'تأكيد' : <Trash2 className="h-4 w-4" />}
            </button>
          )}
        </div>
      </section>

      {/* DESKTOP SINGLE CLEAN BOTTOM BAR: Final Calculations (lg+ only) */}
      <section className="hidden lg:flex shrink-0 bg-white border-t border-slate-300 px-2.5 py-1.5 flex-wrap items-center gap-2 text-xs">

        {/* Addition Amount & % + Type */}
        <div className="flex items-center gap-1">
          <label className="font-bold text-slate-600">إضافة:</label>
          <input
            type="number"
            min="0"
            step="0.001"
            dir="auto"
            value={additionAmount}
            onChange={(e) => handleAdditionAmountChange(e.target.value)}
            className="h-7 w-[64px] rounded-md border border-slate-300 bg-white px-1.5 text-center font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
          />
          <input
            type="number"
            min="0"
            step="0.1"
            dir="auto"
            value={additionPercent}
            onChange={(e) => handleAdditionPercentChange(e.target.value)}
            className="h-7 w-[46px] rounded-md border border-slate-300 bg-white px-1 text-center font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
          />
          <span className="text-slate-500">%</span>
          <select
            value={additionType}
            onChange={(e) => setAdditionType(e.target.value)}
            className="h-7 rounded-md border border-slate-300 bg-slate-50 px-1.5 text-xs font-semibold text-slate-700 focus:border-emerald-600 focus:outline-none"
          >
            {ADDITION_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        {/* Shipping */}
        <div className="flex items-center gap-1">
          <label className="font-bold text-slate-600">الشحن:</label>
          <input
            type="number"
            min="0"
            step="0.001"
            dir="auto"
            value={shippingAmount}
            onChange={(e) => setShippingAmount(e.target.value)}
            className="h-7 w-[64px] rounded-md border border-slate-300 bg-white px-1.5 text-center font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
          />
        </div>

        {/* Discount Amount & % + Round-off */}
        <div className="flex items-center gap-1">
          <label className="font-bold text-slate-600">خصم:</label>
          <input
            type="number"
            min="0"
            step="0.001"
            dir="auto"
            disabled={!allowDiscount}
            value={invoiceDiscountAmount}
            onChange={(e) => handleDiscountAmountChange(e.target.value)}
            className="h-7 w-[64px] rounded-md border border-slate-300 bg-white px-1.5 text-center font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none disabled:opacity-45"
          />
          <input
            type="number"
            min="0"
            step="0.1"
            dir="auto"
            disabled={!allowDiscount}
            value={invoiceDiscountPercent}
            onChange={(e) => handleDiscountPercentChange(e.target.value)}
            className="h-7 w-[46px] rounded-md border border-slate-300 bg-white px-1 text-center font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none disabled:opacity-45"
          />
          <span className="text-slate-500">%</span>
          <button
            type="button"
            disabled={!allowDiscount}
            onClick={handleRoundOffDiscount}
            className="h-7 rounded-md border border-slate-300 bg-slate-100 px-2 text-xs font-bold text-slate-800 hover:bg-slate-200 whitespace-nowrap disabled:opacity-45"
          >
            خصم الفكة
          </button>
        </div>

        {/* Warranty Selector */}
        <div className="flex items-center gap-1">
          <label className="font-bold text-slate-600">الضمان:</label>
          <select
            value={warrantyPeriod}
            onChange={(e) => setWarrantyPeriod(e.target.value)}
            className="h-7 rounded-md border border-slate-300 bg-slate-50 px-1.5 text-xs font-semibold text-slate-700 focus:border-emerald-600 focus:outline-none"
          >
            {WARRANTY_PRESETS.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </div>

        {/* Tax Inclusive Checkbox */}
        <label className="inline-flex items-center gap-1 font-bold text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            disabled={!allowEditTax}
            checked={taxInclusive}
            onChange={(e) => setTaxInclusive(e.target.checked)}
            className="h-3.5 w-3.5 accent-emerald-600 disabled:opacity-40"
          />
          شامل الضريبة
        </label>

        {/* VAT Checkbox + % + Computed Value */}
        <div className="flex items-center gap-1.5 mr-auto">
          <label className="inline-flex items-center gap-1 font-bold text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              disabled={!allowEditTax}
              checked={vatEnabled}
              onChange={(e) => setVatEnabled(e.target.checked)}
              className="h-3.5 w-3.5 accent-emerald-600 disabled:opacity-40"
            />
            ض. القيمة المضافة:
          </label>
          <input
            type="number"
            min="0"
            max="30"
            step="0.5"
            dir="auto"
            disabled={!vatEnabled || !allowEditTax}
            value={vatPercent}
            onChange={(e) => {
              const val = e.target.value;
              setVatPercent(val);
              const num = Math.max(0, Math.min(30, Number(val) || 0));
              setRows((prev) => prev.map((r) => ({ ...r, taxPercent: num })));
            }}
            className="h-7 w-[46px] rounded-md border border-slate-300 bg-white px-1 text-center font-mono text-xs tabular-nums disabled:opacity-40"
          />
          <span className="text-slate-500">%</span>
          <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-mono text-xs font-extrabold text-emerald-900 tabular-nums">
            {formatOMR(computed.totalVat)}
          </span>
        </div>
      </section>

      {/* ==================== CLEAN MODALS ==================== */}

      {/* 1. Search Saved Sales Invoices Modal */}
      {searchInvoiceModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setSearchInvoiceModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-xl border border-slate-300 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-extrabold text-slate-900">بحث فواتير المبيعات المحفوظة</h3>
              <button
                type="button"
                onClick={() => setSearchInvoiceModalOpen(false)}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-200">
              <input
                type="search"
                autoFocus
                dir="auto"
                value={searchInvoiceQuery}
                onChange={(e) => setSearchInvoiceQuery(e.target.value)}
                placeholder="ابحث برقم الفاتورة أو اسم العميل أو الهاتف..."
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {invoices
                .filter((inv) =>
                  !searchInvoiceQuery.trim()
                    ? true
                    : smartMatch(
                        searchInvoiceQuery,
                        inv.invoiceCode,
                        inv.customerName,
                        inv.customerPhone,
                        inv.notes,
                        inv.items.map((i) => i.description).join(' '),
                      ),
                )
                .map((inv) => (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => {
                      loadInvoiceIntoEditor(inv);
                      setSearchInvoiceModalOpen(false);
                    }}
                    className="w-full px-4 py-2.5 text-start hover:bg-emerald-50/70 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-extrabold text-emerald-800">{inv.invoiceCode}</span>
                      <span className="mx-2 font-bold text-slate-800">{inv.customerName}</span>
                      <span className="text-slate-500">({inv.items.length} بنود)</span>
                    </div>
                    <div className="shrink-0 font-mono font-extrabold text-slate-900 tabular-nums">
                      {formatOMR(inv.totalAmount)}
                    </div>
                  </button>
                ))}
              {invoices.length === 0 && (
                <div className="py-10 text-center text-xs text-slate-400">
                  لا توجد فواتير مبيعات محفوظة بعد.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Import from Ticket / Order / Quotation Modal */}
      {importModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setImportModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-xl border border-slate-300 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-extrabold text-slate-900">
                استيراد بيانات إلى فاتورة البيع
              </h3>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-2.5 border-b border-slate-200 flex items-center gap-1.5">
              {(
                [
                  { id: 'maintenance', label: `تذاكر الصيانة (${tickets.length})` },
                  { id: 'order', label: `طلبات المتجر (${orders.length})` },
                  { id: 'quotation', label: `عروض الأسعار (${quotations.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setImportTab(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    importTab === tab.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-emerald-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {importTab === 'maintenance' &&
                tickets.slice(0, 40).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleImportTicket(t)}
                    className="w-full px-4 py-2.5 text-start hover:bg-emerald-50/70 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-emerald-800">{t.ticketCode}</span>
                      <span className="mx-2 font-bold text-slate-900">{t.customerName}</span>
                      <span className="text-slate-500">
                        {t.deviceType} {t.deviceBrand}
                      </span>
                    </div>
                    <span className="font-mono font-extrabold text-slate-900 tabular-nums">
                      {formatOMR(t.quoteAmount || 0)}
                    </span>
                  </button>
                ))}
              {importTab === 'order' &&
                orders.slice(0, 40).map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => handleImportOrder(o)}
                    className="w-full px-4 py-2.5 text-start hover:bg-emerald-50/70 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-emerald-800">{o.orderCode}</span>
                      <span className="mx-2 font-bold text-slate-900">{o.customerName}</span>
                      <span className="text-slate-500">({o.items.length} منتجات)</span>
                    </div>
                    <span className="font-mono font-extrabold text-slate-900 tabular-nums">
                      {formatOMR(o.totalAmount || 0)}
                    </span>
                  </button>
                ))}
              {importTab === 'quotation' &&
                quotations.slice(0, 40).map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => handleImportQuotation(q)}
                    className="w-full px-4 py-2.5 text-start hover:bg-emerald-50/70 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-emerald-800">{q.quotationCode}</span>
                      <span className="mx-2 font-bold text-slate-900">{q.customerName}</span>
                      <span className="text-slate-500">({q.items.length} بنود)</span>
                    </div>
                    <span className="font-mono font-extrabold text-slate-900 tabular-nums">
                      {formatOMR(q.totalAmount || 0)}
                    </span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* 3. Selected Row More Details Modal (F7) */}
      {moreRowModalOpen && selectedRow && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setMoreRowModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-300 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
              <h3 className="text-sm font-extrabold text-slate-900">
                تفاصيل الصنف المحدد (F7)
              </h3>
              <button
                type="button"
                onClick={() => setMoreRowModalOpen(false)}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">اسم الصنف</label>
                <input
                  type="text"
                  dir="auto"
                  value={selectedRow.name}
                  onChange={(e) => updateRow(selectedRowIdx, { name: e.target.value })}
                  className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-sm font-bold"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">رقم الصنف / SKU</label>
                  <input
                    type="text"
                    dir="auto"
                    value={selectedRow.sku}
                    onChange={(e) => updateRow(selectedRowIdx, { sku: e.target.value })}
                    className="w-full h-9 rounded-lg border border-slate-300 px-2.5 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">الوحدة</label>
                  <select
                    value={selectedRow.unit}
                    onChange={(e) => updateRow(selectedRowIdx, { unit: e.target.value })}
                    className="w-full h-9 rounded-lg border border-slate-300 px-2"
                  >
                    {UNIT_PRESETS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">الكمية</label>
                  <input
                    type="number"
                    min="0.1"
                    step="any"
                    dir="auto"
                    value={selectedRow.qty}
                    onChange={(e) =>
                      updateRow(selectedRowIdx, {
                        qty: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full h-9 rounded-lg border border-slate-300 px-2 text-center font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">سعر البيع</label>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    dir="auto"
                    value={selectedRow.price}
                    onChange={(e) =>
                      updateRow(selectedRowIdx, {
                        price: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full h-9 rounded-lg border border-slate-300 px-2 text-center font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">الخصم</label>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    dir="auto"
                    value={selectedRow.discount}
                    onChange={(e) =>
                      updateRow(selectedRowIdx, {
                        discount: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full h-9 rounded-lg border border-slate-300 px-2 text-center font-mono font-bold"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoreRowModalOpen(false)}
                className="w-full h-10 rounded-lg bg-emerald-600 text-white font-bold hover:bg-emerald-700"
              >
                تم
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Official 10-Template Sales Print Preview Modal */}
      <InvoicePreviewModal
        invoice={printableSalesInvoice}
        documentKind="sales"
        paidAmountOverride={computed.paidVal}
        viewerRole="admin"
        actorName={actorName}
        approvedStaffSignature={approvedStaffSignature}
        technicianNames={technicians.map((t) => t.name)}
        canEditInvoices={canEditInvoices}
        maxPrintCount={isOwner ? undefined : maxPrintCount}
        onStaffSign={activeInvoiceId ? handleStaffSign : undefined}
        onCustomerSign={activeInvoiceId ? handleCustomerSign : undefined}
        onRecordPrint={handleRecordPrint}
        onChangeTemplate={handleChangeTemplate}
        onToast={onNotify}
        onClose={() => setPrintPreviewOpen(false)}
      />

      {/* 5. Save Warning Confirmation Modal (Out-of-stock / Below Selling Price / Below Cost Price) */}
      {saveWarningModal && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3"
          onClick={() => setSaveWarningModal(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-amber-300 bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 border-b border-amber-200 bg-amber-50 px-4 py-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-amber-950">
                  تنبيه قبل حفظ الفاتورة — هل توافق؟
                </h3>
                <p className="text-[11px] font-semibold text-amber-800">
                  يرجى مراجعة الملاحظات التالية وتأكيد الموافقة أو الإلغاء:
                </p>
              </div>
            </div>

            <div className="p-4 space-y-2 max-h-[50vh] overflow-y-auto">
              {saveWarningModal.warnings.map((w, idx) => (
                <div
                  key={idx}
                  className={`rounded-xl border px-3 py-2 text-xs font-bold leading-relaxed ${
                    w.kind === 'cost'
                      ? 'border-rose-200 bg-rose-50 text-rose-900'
                      : w.kind === 'stock'
                        ? 'border-amber-200 bg-amber-50 text-amber-950'
                        : 'border-sky-200 bg-sky-50 text-sky-950'
                  }`}
                >
                  {w.text}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
              <button
                type="button"
                onClick={() => {
                  const pending = saveWarningModal;
                  setSaveWarningModal(null);
                  void handleSaveInvoice(pending.startNewAfter, pending.openPreviewAfter, true);
                }}
                className="min-h-[42px] rounded-xl bg-emerald-600 px-3 py-2 text-xs sm:text-sm font-extrabold text-white hover:bg-emerald-700 shadow-xs"
              >
                نعم، موافق على الحفظ
              </button>
              <button
                type="button"
                onClick={() => setSaveWarningModal(null)}
                className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-extrabold text-slate-800 hover:bg-slate-100"
              >
                لا، إلغاء ومراجعة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. On-Demand Invoice Profit Modal (only opens on button click) */}
      {profitModalOpen && allowViewCurrentProfit && (() => {
        const netSale = computed.totalNet;
        const totalCost = computed.costTotal;
        const netProfit = round3(netSale - totalCost);
        const marginPct = netSale > 0 ? (netProfit / netSale) * 100 : 0;
        return (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3"
            onClick={() => setProfitModalOpen(false)}
          >
            <div
              className="w-full max-w-lg rounded-2xl border border-amber-300 bg-white shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-600 text-white">
                    <TrendingUp className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-amber-950 truncate">
                      ربح الفاتورة {invoiceCode}
                    </h3>
                    <p className="text-[11px] font-semibold text-amber-800 truncate">
                      {customerName.trim() || 'عميل نقدي'} · {rows.length} صنف
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setProfitModalOpen(false)}
                  className="rounded-lg p-1.5 text-amber-900 hover:bg-amber-100"
                  aria-label="إغلاق"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="p-4 space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-[11px] font-bold text-slate-500">صافي البيع</div>
                    <div className="mt-0.5 text-sm font-extrabold text-slate-900">
                      {formatOMR(netSale)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                    <div className="text-[11px] font-bold text-slate-500">إجمالي التكلفة</div>
                    <div className="mt-0.5 text-sm font-extrabold text-amber-800">
                      {formatOMR(totalCost)}
                    </div>
                  </div>
                  <div
                    className={`rounded-xl border p-2.5 ${
                      netProfit >= 0
                        ? 'border-emerald-300 bg-emerald-50'
                        : 'border-rose-300 bg-rose-50'
                    }`}
                  >
                    <div className="text-[11px] font-bold text-slate-600">صافي الربح</div>
                    <div
                      className={`mt-0.5 text-sm font-black ${
                        netProfit >= 0 ? 'text-emerald-800' : 'text-rose-700'
                      }`}
                    >
                      {formatOMR(netProfit)}
                    </div>
                    <div
                      className={`text-[10px] font-bold ${
                        netProfit >= 0 ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      هامش {marginPct.toFixed(1)}%
                    </div>
                  </div>
                </div>

                {rows.length > 0 ? (
                  <div className="max-h-[40vh] overflow-y-auto rounded-xl border border-slate-200">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-2 text-start font-bold">الصنف</th>
                          <th className="py-2 px-1.5 text-center font-bold">كمية</th>
                          <th className="py-2 px-1.5 text-end font-bold">التكلفة</th>
                          <th className="py-2 px-1.5 text-end font-bold">البيع</th>
                          <th className="py-2 px-2 text-end font-bold">الربح</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 tabular-nums">
                        {rows.map((r, idx) => {
                          const calc = computed.rowCalcs[idx];
                          const lineNetSale = calc ? calc.netBeforeVat : round3(r.qty * r.price);
                          const lineCost = round3(r.qty * r.costPrice);
                          const lineProfit = round3(lineNetSale - lineCost);
                          return (
                            <tr key={r.uid}>
                              <td className="py-1.5 px-2 font-bold text-slate-900 max-w-[170px] truncate">
                                {r.name}
                              </td>
                              <td className="py-1.5 px-1.5 text-center font-semibold text-slate-700">
                                {r.qty}
                              </td>
                              <td className="py-1.5 px-1.5 text-end text-amber-800">
                                {formatOMR(lineCost)}
                              </td>
                              <td className="py-1.5 px-1.5 text-end text-slate-800">
                                {formatOMR(lineNetSale)}
                              </td>
                              <td
                                className={`py-1.5 px-2 text-end font-extrabold ${
                                  lineProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                }`}
                              >
                                {formatOMR(lineProfit)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs font-semibold text-slate-500">
                    لا توجد أصناف مضافة في الفاتورة الحالية بعد.
                  </p>
                )}

                {(computed.totalDiscount > 0 || computed.addAmt > 0 || computed.totalVat > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-600 tabular-nums">
                    {computed.totalDiscount > 0 && (
                      <span>الخصم: {formatOMR(computed.totalDiscount)}</span>
                    )}
                    {computed.addAmt > 0 && (
                      <span>إضافات: {formatOMR(computed.addAmt)}</span>
                    )}
                    {computed.totalVat > 0 && (
                      <span>الضريبة (مستبعدة من الربح): {formatOMR(computed.totalVat)}</span>
                    )}
                  </div>
                )}
              </div>

              <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5 flex justify-end">
                <button
                  type="button"
                  onClick={() => setProfitModalOpen(false)}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-slate-800"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 7. Quick Add New Product Modal directly from Sales Screen */}
      {onSaveProduct && (
        <ProductQuickModal
          open={quickNewProductOpen}
          accent="emerald"
          initialName={quickSelectedProduct ? '' : quickQuery.trim()}
          customCategories={customCategories}
          canViewCost={allowViewCost}
          onAddStoreCategory={onAddStoreCategory}
          onSaveProduct={onSaveProduct}
          onSaved={(created) => {
            handlePickQuickProduct(created);
          }}
          onClose={() => setQuickNewProductOpen(false)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
});
