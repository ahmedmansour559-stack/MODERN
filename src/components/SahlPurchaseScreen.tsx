import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  PackagePlus,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { buildSearchIndex, filterSearchIndex, generateSmartProductCode, smartMatch } from '../lib/smartSearch';
import {
  findBestCatalogProduct,
  findBestSupplier,
  type ScanCatalogContext,
  type ScannedPurchaseResult,
} from '../lib/documentScanner';
import { CameraScanButton } from './CameraScanButton';
import { subscribeGlobalVoiceCommand } from '../lib/globalVoiceBus';
import {
  formatOMR,
  generateCode,
  type Invoice,
  type Product,
  type PurchaseItem,
  type PurchaseRecord,
  type StoreCategory,
  type Supplier,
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

export interface SahlPurchaseScreenProps {
  purchases: PurchaseRecord[];
  products: Product[];
  customCategories?: StoreCategory[];
  suppliers: Supplier[];
  actorId: string;
  actorName: string;
  isOwner?: boolean;
  granularPermissions?: Record<string, boolean>;
  approvedStaffSignature?: string;
  canDelete?: boolean;
  initialPurchaseId?: string | null;
  onAddStoreCategory?: (label: string, imageUrl?: string) => Promise<string | null>;
  onSaveProduct?: (
    data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
    editId?: string,
  ) => Promise<Product | void | null>;
  onRecordPurchase?: (data: Omit<PurchaseRecord, 'id' | 'createdAt'>) => Promise<void>;
  onUpdatePurchase?: (
    id: string,
    data: Omit<PurchaseRecord, 'id' | 'createdAt' | 'createdBy' | 'createdByName' | 'purchaseCode'>,
    previousPurchase?: PurchaseRecord,
  ) => Promise<void>;
  onDeletePurchase?: (id: string) => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

interface SahlLineRow {
  uid: string;
  productId: string;
  sku: string;
  name: string;
  unit: string;
  available: number;
  qty: number;
  price: number;
  discount: number;
  taxPercent: number;
}

type DirectPaymentMethod = 'cash' | 'credit' | 'oman_arab_bank' | 'bank_muscat';

const DIRECT_PAYMENT_OPTIONS: { id: DirectPaymentMethod; label: string }[] = [
  { id: 'cash', label: 'كاش' },
  { id: 'credit', label: 'آجل' },
  { id: 'oman_arab_bank', label: 'بنك عمان' },
  { id: 'bank_muscat', label: 'بنك مسقط' },
];

const ADDITION_TYPES = [
  'بدون إضافة',
  'تخليص جمركي',
  'مناولة وتحميل',
  'تغليف وتأمين',
  'مصروفات أخرى',
];

const UNIT_PRESETS = ['قطعة', 'حبة', 'علبة', 'كرتون', 'طقم', 'متر'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function round3(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(3));
}

function makeUid(): string {
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizePurchaseCodeKey(raw: string): string {
  return String(raw || '').trim().replace(/[\s\-_/]+/g, '').toLowerCase();
}

export const SahlPurchaseScreen: React.FC<SahlPurchaseScreenProps> = React.memo(({
  purchases,
  products,
  customCategories = [],
  suppliers,
  actorId,
  actorName,
  approvedStaffSignature = '',
  isOwner = true,
  granularPermissions,
  canDelete = false,
  initialPurchaseId = null,
  onAddStoreCategory,
  onSaveProduct,
  onRecordPurchase,
  onUpdatePurchase,
  onDeletePurchase,
  onNotify,
}) => {
  const allowPurNew =
    isOwner || (granularPermissions?.purchase_new ?? granularPermissions?.pur_new) !== false;
  const allowPurEdit =
    isOwner || (granularPermissions?.purchase_edit ?? granularPermissions?.pur_edit) !== false;
  const allowPurDelete =
    isOwner ||
    (canDelete &&
      (granularPermissions?.purchase_delete ?? granularPermissions?.pur_delete) !== false);
  const allowPurCash =
    isOwner || (granularPermissions?.purchase_cash ?? granularPermissions?.pur_cash) !== false;
  const allowPurCredit =
    isOwner || (granularPermissions?.purchase_credit ?? granularPermissions?.pur_credit) !== false;
  const allowPurEditTax =
    isOwner ||
    (granularPermissions?.purchase_edit_tax ?? granularPermissions?.pur_edit_tax) !== false;

  // Resizable & Show/Hide Table Columns
  const {
    columnDefs,
    visibleColumns,
    widths,
    visible,
    totalTableWidth,
    toggleColumn,
    applyToAllScreens,
    resetColumns,
    startResize,
  } = useInvoiceTableColumns('mtc_purchase_cols_v1', 'purchase');

  // Navigation & active saved purchase
  const [activePurchaseId, setActivePurchaseId] = useState<string | null>(initialPurchaseId);
  const [purchaseCode, setPurchaseCode] = useState<string>(() => generateCode('PUR'));
  const [nowClock] = useState<Date>(() => new Date());

  // Live duplicate purchase invoice detector (blocks manual & camera duplicates immediately)
  const duplicatePurchaseMatch = useMemo(() => {
    const clean = purchaseCode.trim();
    if (clean.length < 3) return null;
    const norm = normalizePurchaseCodeKey(clean);
    return (
      purchases.find((p) => {
        if (p.id === activePurchaseId) return false;
        const existingClean = String(p.purchaseCode || '').trim();
        return (
          existingClean.toLowerCase() === clean.toLowerCase() ||
          (norm.length >= 3 && normalizePurchaseCodeKey(existingClean) === norm)
        );
      }) || null
    );
  }, [purchaseCode, purchases, activePurchaseId]);

  // Supplier, Notes & Direct 4-Option Payment Method
  const [supplierId, setSupplierId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [supplierDropdownOpen, setSupplierDropdownOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const [paymentChoice, setPaymentChoice] = useState<DirectPaymentMethod>('cash');

  // Quick Entry Bar (Unified Search + Instant 30%-Details Inquiry)
  const [quickQuery, setQuickQuery] = useState('');
  const [quickDropdownOpen, setQuickDropdownOpen] = useState(false);
  const [quickHighlightIdx, setQuickHighlightIdx] = useState(0);
  const [quickSelectedProduct, setQuickSelectedProduct] = useState<Product | null>(null);
  const [quickQty, setQuickQty] = useState('1');
  const [quickPrice, setQuickPrice] = useState('');

  // Table rows & selection
  const [rows, setRows] = useState<SahlLineRow[]>([]);
  const [selectedRowIdx, setSelectedRowIdx] = useState<number>(-1);

  // Bottom Final Calculations Bar
  const [additionAmount, setAdditionAmount] = useState('0');
  const [additionPercent, setAdditionPercent] = useState('0');
  const [additionType, setAdditionType] = useState(ADDITION_TYPES[0]);
  const [shippingAmount, setShippingAmount] = useState('0');
  const [invoiceDiscountAmount, setInvoiceDiscountAmount] = useState('0');
  const [invoiceDiscountPercent, setInvoiceDiscountPercent] = useState('0');
  const [taxInclusive, setTaxInclusive] = useState(true);
  const [vatEnabled, setVatEnabled] = useState(true);
  const [vatPercent, setVatPercent] = useState('5');

  // UI Modals
  const [saving, setSaving] = useState(false);
  const [searchInvoiceModalOpen, setSearchInvoiceModalOpen] = useState(false);
  const [quickNewProductOpen, setQuickNewProductOpen] = useState(false);
  const [searchInvoiceQuery, setSearchInvoiceQuery] = useState('');
  const [moreRowModalOpen, setMoreRowModalOpen] = useState(false);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [lastSavedPurchaseInvoice, setLastSavedPurchaseInvoice] = useState<Invoice | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Refs for keyboard focus
  const searchInputRef = useRef<HTMLInputElement>(null);
  const quickQtyRef = useRef<HTMLInputElement>(null);
  const quickPriceRef = useRef<HTMLInputElement>(null);
  const rowQtyRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const rowPriceRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Derived treasury account from 4 direct payment buttons
  const resolvedTreasury: TreasuryAccount =
    paymentChoice === 'oman_arab_bank'
      ? 'oman_arab_bank'
      : paymentChoice === 'bank_muscat'
        ? 'bank_muscat'
        : 'cash';

  // Load saved purchase into workspace
  const loadPurchaseIntoEditor = useCallback(
    (p: PurchaseRecord) => {
      setActivePurchaseId(p.id);
      setPurchaseCode(p.purchaseCode);
      setSupplierId(p.supplierId || '');
      setSupplierName(p.supplierName || '');
      setNotes(p.notes || '');
      if (p.paidAmount <= 0 && p.totalAmount > 0) {
        setPaymentChoice('credit');
      } else if (p.paymentAccount === 'oman_arab_bank') {
        setPaymentChoice('oman_arab_bank');
      } else if (p.paymentAccount === 'bank_muscat') {
        setPaymentChoice('bank_muscat');
      } else {
        setPaymentChoice('cash');
      }

      const pct = typeof p.taxPercent === 'number' ? p.taxPercent : 5;
      setVatEnabled(pct > 0);
      setVatPercent(String(pct));

      const mappedRows: SahlLineRow[] = (p.items || []).map((it, i) => {
        const matched =
          (it.productId ? products.find((pr) => pr.id === it.productId) : undefined) ||
          products.find((pr) => pr.name.trim() === it.name.trim());
        return {
          uid: `${p.id}-r-${i}`,
          productId: it.productId || matched?.id || '',
          sku:
            it.sku ||
            (matched
              ? generateSmartProductCode(matched.name, matched.brand)
              : generateSmartProductCode(it.name)),
          name: it.name,
          unit: it.unit || 'قطعة',
          available: matched ? matched.stockQty : 0,
          qty: Number(it.qty) || 1,
          price: Number(it.unitCost) || 0,
          discount: Number(it.discount) || 0,
          taxPercent: typeof it.taxPercent === 'number' ? it.taxPercent : pct,
        };
      });

      const itemsSum = mappedRows.reduce((s, r) => s + r.qty * r.price - r.discount, 0);
      const savedTax = p.taxAmount || 0;
      setTaxInclusive(!(savedTax > 0 && Math.abs(itemsSum + savedTax - p.totalAmount) < 0.02));

      setRows(mappedRows);
      setSelectedRowIdx(mappedRows.length > 0 ? 0 : -1);
      setAdditionAmount('0');
      setAdditionPercent('0');
      setShippingAmount('0');
      setInvoiceDiscountAmount('0');
      setInvoiceDiscountPercent('0');
      setConfirmDeleteOpen(false);
    },
    [products],
  );

  // Keep paymentChoice aligned with allowed cash/credit purchase permissions
  useEffect(() => {
    if (isOwner) return;
    if (paymentChoice !== 'credit' && !allowPurCash && allowPurCredit) {
      setPaymentChoice('credit');
    } else if (paymentChoice === 'credit' && !allowPurCredit && allowPurCash) {
      setPaymentChoice('cash');
    }
  }, [isOwner, paymentChoice, allowPurCash, allowPurCredit]);

  // Start fresh blank purchase invoice
  const handleNewInvoice = useCallback(() => {
    setActivePurchaseId(null);
    setPurchaseCode(generateCode('PUR'));
    setSupplierId('');
    setSupplierName('');
    setNotes('');
    setPaymentChoice(allowPurCash ? 'cash' : 'credit');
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
  }, [allowPurCash]);

  // Load initialPurchaseId if provided
  useEffect(() => {
    if (initialPurchaseId) {
      const found = purchases.find((p) => p.id === initialPurchaseId);
      if (found) loadPurchaseIntoEditor(found);
    }
  }, [initialPurchaseId, purchases, loadPurchaseIntoEditor]);

  // Pre-normalized search indexes + O(1) product map (computed ONCE per catalog/supplier update)
  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (let i = 0; i < products.length; i += 1) {
      map.set(products[i].id, products[i]);
    }
    return map;
  }, [products]);

  const productSearchIndex = useMemo(
    () => buildSearchIndex(products, (p) => [p.name, p.brand, p.id, p.category, p.specs]),
    [products],
  );
  const supplierSearchIndex = useMemo(
    () => buildSearchIndex(suppliers, (s) => [s.name, s.phone, s.company]),
    [suppliers],
  );

  const deferredQuickQuery = useDeferredValue(quickQuery);
  const deferredSupplierName = useDeferredValue(supplierName);

  // Unified Search + Instant Inquiry Products List (scans ALL products in <2ms, skips work when closed)
  const filteredQuickProducts = useMemo(() => {
    if (!quickDropdownOpen) return [];
    if (!deferredQuickQuery.trim()) return products;
    return filterSearchIndex(productSearchIndex, deferredQuickQuery);
  }, [quickDropdownOpen, products, productSearchIndex, deferredQuickQuery]);

  // Filtered suppliers (only computed while dropdown is open)
  const filteredSuppliers = useMemo(() => {
    if (!supplierDropdownOpen) return [];
    return filterSearchIndex(supplierSearchIndex, deferredSupplierName, 40);
  }, [supplierDropdownOpen, supplierSearchIndex, deferredSupplierName]);

  // Per-row computed values & invoice totals
  const computed = useMemo(() => {
    const globalVatPct = vatEnabled ? Math.max(0, Math.min(50, Number(vatPercent) || 0)) : 0;

    const rowCalcs = rows.map((r) => {
      const qty = Math.max(0, Number(r.qty) || 0);
      const price = Math.max(0, Number(r.price) || 0);
      const gross = round3(qty * price);
      const disc = Math.max(0, Math.min(gross, Number(r.discount) || 0));
      const afterDisc = round3(gross - disc);
      const rowVatPct = vatEnabled
        ? Math.max(0, Math.min(50, Number(r.taxPercent ?? globalVatPct) || 0))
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
      addAmt,
      shipAmt,
      invDiscAmt,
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

  // Select product in unified Search/Inquiry dropdown -> auto-fetch purchase price
  const handlePickQuickProduct = useCallback((prod: Product) => {
    setQuickSelectedProduct(prod);
    setQuickQuery(prod.name);
    const fetchedCost =
      Number(prod.costPrice) > 0 ? Number(prod.costPrice) : Number(prod.price) || 0;
    setQuickPrice(String(fetchedCost));
    setQuickDropdownOpen(false);
    window.setTimeout(() => {
      quickQtyRef.current?.focus();
      quickQtyRef.current?.select();
    }, 10);
  }, []);

  // Add item from Quick Entry Bar
  const handleAddQuickItem = useCallback(() => {
    const cleanName = quickQuery.trim();
    if (!cleanName) {
      onNotify('اختر أو اكتب اسم الصنف أولاً لإضافته إلى الجدول.', 'warning');
      searchInputRef.current?.focus();
      return;
    }

    const matchedProd =
      quickSelectedProduct && quickSelectedProduct.name === cleanName
        ? quickSelectedProduct
        : products.find((p) => p.name.trim() === cleanName);

    const qtyNum = Math.max(1, Number(quickQty) || 1);
    const fallbackPrice = matchedProd
      ? Number(matchedProd.costPrice) > 0
        ? Number(matchedProd.costPrice)
        : Number(matchedProd.price) || 0
      : 0;
    const priceNum =
      quickPrice.trim() !== '' ? Math.max(0, Number(quickPrice) || 0) : fallbackPrice;
    const defaultRowVat = vatEnabled ? Math.max(0, Math.min(50, Number(vatPercent) || 0)) : 0;

    setRows((prev) => {
      const normNewName = (matchedProd ? matchedProd.name : cleanName).trim().toLowerCase();
      const existingIdx = prev.findIndex(
        (r) =>
          (matchedProd && r.productId && r.productId === matchedProd.id) ||
          r.name.trim().toLowerCase() === normNewName,
      );
      if (existingIdx >= 0) {
        const next = prev.map((r, i) =>
          i === existingIdx
            ? { ...r, qty: round3(r.qty + qtyNum), price: priceNum > 0 ? priceNum : r.price }
            : r,
        );
        setSelectedRowIdx(existingIdx);
        onNotify(
          `الصنف «${prev[existingIdx].name}» موجود بالفعل في فاتورة الشراء — تم دمج الكمية في نفس السطر بدلاً من التكرار.`,
          'info',
        );
        return next;
      }
      const nextRow: SahlLineRow = {
        uid: makeUid(),
        productId: matchedProd?.id || '',
        sku: matchedProd
          ? generateSmartProductCode(matchedProd.name, matchedProd.brand)
          : generateSmartProductCode(cleanName),
        name: matchedProd ? matchedProd.name : cleanName,
        unit: 'قطعة',
        available: matchedProd ? matchedProd.stockQty : 0,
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

  // Update a row field
  const updateRow = (idx: number, patch: Partial<SahlLineRow>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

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

  // Save current purchase invoice to Firestore (F12)
  const handleSaveInvoice = useCallback(
    async (startNewAfter = false, openPreviewAfter = false) => {
      if (rows.length === 0) {
        onNotify('أضف صنفاً واحداً على الأقل قبل حفظ فاتورة الشراء.', 'warning');
        searchInputRef.current?.focus();
        return;
      }
      const cleanSupplier = supplierName.trim() || 'مورد نقدي';
      const supObj =
        suppliers.find((s) => s.id === supplierId) ||
        suppliers.find((s) => s.name.trim() === cleanSupplier);

      const cleanCodeRaw = purchaseCode.trim().slice(0, 24);
      const safePurchaseCode = cleanCodeRaw.length >= 3 ? cleanCodeRaw : generateCode('PUR');

      // 1. Strictly reject duplicate purchase invoice number (exact or normalized without spaces/dashes)
      const safeNorm = normalizePurchaseCodeKey(safePurchaseCode);
      const dupPurNum = purchases.find((p) => {
        if (p.id === activePurchaseId) return false;
        const pClean = String(p.purchaseCode || '').trim();
        return (
          pClean.toLowerCase() === safePurchaseCode.trim().toLowerCase() ||
          (safeNorm.length >= 3 && normalizePurchaseCodeKey(pClean) === safeNorm)
        );
      });
      if (dupPurNum) {
        onNotify(
          `رقم فاتورة الشراء «${safePurchaseCode}» مسجّل مسبقاً (المورد: ${dupPurNum.supplierName}) — لا يُسمح بتكرار فواتير الشراء.`,
          'error',
        );
        return;
      }

      // 2. Reject duplicate items inside the same purchase invoice
      const seenItemKeys = new Set<string>();
      for (const r of rows) {
        const normName = r.name.trim().toLowerCase();
        const itemKey = r.productId ? `id:${r.productId}` : `name:${normName}`;
        if (seenItemKeys.has(itemKey) || (normName && seenItemKeys.has(`name:${normName}`))) {
          onNotify(
            `يوجد صنف مكرر داخل فاتورة الشراء («${r.name.trim()}») — يرجى دمج الكميات في سطر واحد بدون تكرار.`,
            'error',
          );
          return;
        }
        seenItemKeys.add(itemKey);
        if (normName) seenItemKeys.add(`name:${normName}`);
      }

      const purchaseItems: PurchaseItem[] = rows.map((r) => ({
        ...(r.productId ? { productId: r.productId } : {}),
        ...(r.sku ? { sku: r.sku } : {}),
        name: r.name.trim().slice(0, 140),
        unit: r.unit,
        qty: Math.max(1, Number(r.qty) || 1),
        unitCost: Math.max(0, Number(r.price) || 0),
        discount: Math.max(0, Number(r.discount) || 0),
        taxPercent: vatEnabled ? Math.max(0, Number(r.taxPercent) || 0) : 0,
      }));

      const extraNotes: string[] = [];
      if (notes.trim()) extraNotes.push(notes.trim());
      if (computed.shipAmt > 0) extraNotes.push(`شحن: ${computed.shipAmt.toFixed(3)}`);
      if (computed.addAmt > 0) extraNotes.push(`${additionType}: ${computed.addAmt.toFixed(3)}`);
      if (computed.invDiscAmt > 0) extraNotes.push(`خصم فاتورة: ${computed.invDiscAmt.toFixed(3)}`);
      const finalNotes = extraNotes.join(' | ').slice(0, 380);

      if (!activePurchaseId && !allowPurNew) {
        onNotify('ليست لديك صلاحية إنشاء فاتورة مشتريات جديدة.', 'error');
        return;
      }
      if (activePurchaseId && !allowPurEdit) {
        onNotify('ليست لديك صلاحية تعديل فاتورة مشتريات محفوظة.', 'error');
        return;
      }
      if (paymentChoice !== 'credit' && !allowPurCash) {
        onNotify('ليست لديك صلاحية الشراء النقدي.', 'error');
        return;
      }
      if (paymentChoice === 'credit' && !allowPurCredit) {
        onNotify('ليست لديك صلاحية الشراء الآجل.', 'error');
        return;
      }

      setSaving(true);
      try {
        const existingPurchase = activePurchaseId
          ? purchases.find((p) => p.id === activePurchaseId)
          : undefined;

        if (existingPurchase && onUpdatePurchase) {
          await onUpdatePurchase(
            existingPurchase.id,
            {
              supplierId: supObj?.id || supplierId || '',
              supplierName: supObj?.name || cleanSupplier,
              supplierPhone: supObj?.phone || existingPurchase.supplierPhone || '',
              items: purchaseItems,
              subtotal: computed.totalNet,
              taxPercent: computed.globalVatPct,
              taxAmount: computed.totalVat,
              totalAmount: computed.grandTotal,
              paidAmount: computed.paidVal,
              paymentAccount: resolvedTreasury,
              notes: finalNotes,
            },
            existingPurchase,
          );
        } else if (onRecordPurchase) {
          await onRecordPurchase({
            purchaseCode: safePurchaseCode,
            supplierId: supObj?.id || '',
            supplierName: supObj?.name || cleanSupplier,
            supplierPhone: supObj?.phone || '',
            items: purchaseItems,
            subtotal: computed.totalNet,
            taxPercent: computed.globalVatPct,
            taxAmount: computed.totalVat,
            totalAmount: computed.grandTotal,
            paidAmount: computed.paidVal,
            paymentAccount: resolvedTreasury,
            notes: finalNotes,
            createdBy: actorId,
            createdByName: actorName,
          });
        }

        setLastSavedPurchaseInvoice({
          id: existingPurchase?.id || `pur-saved-${Date.now()}`,
          invoiceCode: safePurchaseCode,
          linkedType: 'none',
          linkedId: '',
          linkedCode: '',
          customerName: supObj?.name || cleanSupplier,
          customerPhone: supObj?.phone || existingPurchase?.supplierPhone || '',
          items: purchaseItems.map((it) => ({
            ...(it.productId ? { productId: it.productId } : {}),
            description: `${it.name}${it.unit && it.unit !== 'قطعة' ? ` (${it.unit})` : ''}`,
            qty: it.qty,
            unitPrice: it.unitCost,
            unitCost: it.unitCost,
          })),
          subtotal: computed.totalNet,
          discount: round3(computed.sumRowDisc + computed.invDiscAmt),
          taxPercent: computed.globalVatPct,
          taxAmount: computed.totalVat,
          totalAmount: computed.grandTotal,
          paymentMethod:
            paymentChoice === 'credit' ? 'cod' : resolvedTreasury === 'cash' ? 'cash' : 'transfer',
          paymentAccount: resolvedTreasury,
          templateId: 'classic_blue',
          status: paymentChoice === 'credit' ? 'issued' : 'paid',
          warrantyPeriod: '',
          notes: finalNotes,
          staffSignature: approvedStaffSignature || undefined,
          staffSignedName: actorName || 'إدارة المشتريات',
          createdBy: actorId,
          createdByName: actorName || 'إدارة المشتريات',
          createdAt: new Date(),
          updatedAt: new Date(),
        });

        if (startNewAfter) {
          handleNewInvoice();
        }
        if (openPreviewAfter) {
          setPrintPreviewOpen(true);
        }
      } catch (err) {
        if (err instanceof Error && err.message === 'DUPLICATE_PURCHASE_CODE') {
          return;
        }
        console.error('Sahl purchase save error:', err);
        onNotify('تعذّر حفظ فاتورة الشراء، تحقق من الصلاحيات والاتصال.', 'error');
      } finally {
        setSaving(false);
      }
    },
    [
      rows,
      supplierName,
      suppliers,
      supplierId,
      purchaseCode,
      notes,
      computed,
      additionType,
      vatEnabled,
      activePurchaseId,
      purchases,
      onUpdatePurchase,
      onRecordPurchase,
      resolvedTreasury,
      actorId,
      actorName,
      handleNewInvoice,
      onNotify,
    ],
  );

  const scanCatalogContext = useMemo<ScanCatalogContext>(
    () => ({
      suppliers: suppliers.map((s) => ({ id: s.id, name: s.name, company: s.company })),
      products: products.map((p) => ({ id: p.id, name: p.name, brand: p.brand })),
    }),
    [suppliers, products],
  );

  const handleApplyScannedPurchase = useCallback(
    (data: ScannedPurchaseResult) => {
      // Strictly reject duplicate purchase invoice numbers coming from camera/scanner BEFORE populating the form!
      const scannedInvNum = String(data.invoiceNumber || '').trim().slice(0, 24);
      if (scannedInvNum.length >= 3) {
        const scannedNorm = normalizePurchaseCodeKey(scannedInvNum);
        const dupScanned = purchases.find((p) => {
          if (p.id === activePurchaseId) return false;
          const pClean = String(p.purchaseCode || '').trim();
          return (
            pClean.toLowerCase() === scannedInvNum.toLowerCase() ||
            (scannedNorm.length >= 3 && normalizePurchaseCodeKey(pClean) === scannedNorm)
          );
        });
        if (dupScanned) {
          onNotify(
            `⛔ فاتورة الشراء رقم «${scannedInvNum}» مسجّلة مسبقاً (المورد: ${dupScanned.supplierName}) — تم رفضها لمنع تكرار فواتير الشراء!`,
            'error',
          );
          return;
        }
      }

      const scannedSup = (data.supplierName || '').trim();
      let linkedSupplierLabel = '';
      if (scannedSup || data.matchedSupplierId) {
        const matchedSup = findBestSupplier(
          scannedSup,
          suppliers,
          data.matchedSupplierId,
          data.supplierPhone,
        );
        if (matchedSup) {
          setSupplierId(matchedSup.id);
          setSupplierName(matchedSup.name);
          linkedSupplierLabel = `${matchedSup.name} (مرتبط تلقائياً)`;
        } else if (scannedSup) {
          setSupplierId('');
          setSupplierName(scannedSup.slice(0, 100));
          linkedSupplierLabel = scannedSup;
        }
      }
      if (scannedInvNum.length >= 3) {
        setPurchaseCode(scannedInvNum);
      }
      if (typeof data.taxPercent === 'number' && data.taxPercent > 0) {
        setVatEnabled(true);
        setVatPercent(String(Math.min(30, data.taxPercent)));
      } else if (data.taxPercent === 0) {
        setVatEnabled(false);
      }
      if (typeof data.taxInclusive === 'boolean') {
        setTaxInclusive(data.taxInclusive);
      }
      if (typeof data.discount === 'number' && data.discount > 0) {
        setInvoiceDiscountAmount(String(round3(data.discount)));
      }
      if (data.paymentType === 'credit' && allowPurCredit) {
        setPaymentChoice('credit');
      } else if (data.paymentType === 'bank' && allowPurCash) {
        setPaymentChoice('bank_muscat');
      } else if (allowPurCash) {
        setPaymentChoice('cash');
      }
      if (data.notes) {
        setNotes(data.notes.trim().slice(0, 300));
      }

      const rowVat =
        typeof data.taxPercent === 'number' && data.taxPercent > 0
          ? Math.min(30, data.taxPercent)
          : vatEnabled
            ? Number(vatPercent) || 0
            : 0;

      let matchedProdCount = 0;
      const scannedRows: SahlLineRow[] = (data.items || [])
        .filter((it) => it && String(it.name || '').trim().length > 0)
        .slice(0, 40)
        .map((it) => {
          const cleanName = String(it.name).trim().slice(0, 140);
          const matchedProd = findBestCatalogProduct(cleanName, products, it.matchedProductId);
          if (matchedProd) matchedProdCount += 1;
          const unitRaw = String(it.unit || '').trim();
          const matchedUnit = UNIT_PRESETS.includes(unitRaw) ? unitRaw : 'قطعة';
          return {
            uid: makeUid(),
            productId: matchedProd?.id || '',
            sku: matchedProd
              ? generateSmartProductCode(matchedProd.name, matchedProd.brand)
              : generateSmartProductCode(cleanName),
            name: matchedProd ? matchedProd.name : cleanName,
            unit: matchedUnit,
            available: matchedProd ? matchedProd.stockQty : 0,
            qty: Math.max(1, Number(it.qty) || 1),
            price: Math.max(0, round3(Number(it.unitCost) || 0)),
            discount: Math.max(0, round3(Number(it.discount) || 0)),
            taxPercent: rowVat,
          };
        });

      // Merge any duplicate items detected in scanned pages into single rows
      const dedupedScanned: SahlLineRow[] = [];
      for (const sr of scannedRows) {
        const normSr = sr.name.trim().toLowerCase();
        const idx = dedupedScanned.findIndex(
          (r) =>
            (sr.productId && r.productId && r.productId === sr.productId) ||
            r.name.trim().toLowerCase() === normSr,
        );
        if (idx >= 0) {
          dedupedScanned[idx] = {
            ...dedupedScanned[idx],
            qty: round3(dedupedScanned[idx].qty + sr.qty),
          };
        } else {
          dedupedScanned.push(sr);
        }
      }

      if (dedupedScanned.length > 0) {
        setRows(dedupedScanned);
        setSelectedRowIdx(0);
      }

      const linkInfo =
        matchedProdCount > 0
          ? ` (تم ضم ${matchedProdCount} من ${scannedRows.length} صنف لأصنافك المسجّلة تلقائياً)`
          : '';
      onNotify(
        `تم قراءة الفاتورة بنجاح${linkInfo}${linkedSupplierLabel ? ` · المورد: ${linkedSupplierLabel}` : ''} — راجع ثم اضغط حفظ.`,
        'success',
      );
    },
    [purchases, activePurchaseId, suppliers, products, vatEnabled, vatPercent, allowPurCash, allowPurCredit, onNotify],
  );

  useEffect(() => {
    return subscribeGlobalVoiceCommand('purchase', (payload) => {
      handleApplyScannedPurchase(payload as ScannedPurchaseResult);
    });
  }, [handleApplyScannedPurchase]);

  // Invoice Navigation (First, Prev, Next, Last)
  const currentPurchaseIdx = useMemo(
    () => (activePurchaseId ? purchases.findIndex((p) => p.id === activePurchaseId) : -1),
    [purchases, activePurchaseId],
  );

  const goFirst = () => {
    if (purchases.length === 0) return onNotify('لا توجد فواتير شراء محفوظة بعد.', 'info');
    loadPurchaseIntoEditor(purchases[purchases.length - 1]);
  };
  const goLast = () => {
    if (purchases.length === 0) return onNotify('لا توجد فواتير شراء محفوظة بعد.', 'info');
    loadPurchaseIntoEditor(purchases[0]);
  };
  const goPrev = () => {
    if (purchases.length === 0) return onNotify('لا توجد فواتير شراء محفوظة بعد.', 'info');
    if (currentPurchaseIdx < 0) return loadPurchaseIntoEditor(purchases[0]);
    const nextIdx = Math.min(purchases.length - 1, currentPurchaseIdx + 1);
    loadPurchaseIntoEditor(purchases[nextIdx]);
  };
  const goNext = () => {
    if (purchases.length === 0) return onNotify('لا توجد فواتير شراء محفوظة بعد.', 'info');
    if (currentPurchaseIdx <= 0) return handleNewInvoice();
    loadPurchaseIntoEditor(purchases[currentPurchaseIdx - 1]);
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

  // Scoped Keyboard Shortcuts (ONLY when Purchase screen is actually visible on screen!)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!rootRef.current || rootRef.current.offsetParent === null) return;

      if (e.key === 'Escape') {
        if (moreRowModalOpen) { e.preventDefault(); setMoreRowModalOpen(false); return; }
        if (searchInvoiceModalOpen) { e.preventDefault(); setSearchInvoiceModalOpen(false); return; }
        if (quickNewProductOpen) { e.preventDefault(); setQuickNewProductOpen(false); return; }
        if (printPreviewOpen) { e.preventDefault(); setPrintPreviewOpen(false); return; }
        return;
      }

      if (printPreviewOpen || searchInvoiceModalOpen || moreRowModalOpen || quickNewProductOpen) {
        return;
      }

      if (e.key === 'F4') {
        e.preventDefault();
        if (rows.length === 0 && !lastSavedPurchaseInvoice) {
          onNotify('أضف صنفاً واحداً على الأقل لمعاينة فاتورة الشراء قبل الطباعة.', 'warning');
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
        !supplierDropdownOpen &&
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
    lastSavedPurchaseInvoice,
    handleDeleteSelectedRow,
    handleSaveInvoice,
    handleNewInvoice,
    quickDropdownOpen,
    supplierDropdownOpen,
    printPreviewOpen,
    searchInvoiceModalOpen,
    moreRowModalOpen,
    quickNewProductOpen,
    onNotify,
  ]);

  const handleOpenPurchasePreview = useCallback(() => {
    if (rows.length === 0 && !lastSavedPurchaseInvoice) {
      onNotify('أضف صنفاً واحداً على الأقل لمعاينة فاتورة الشراء قبل الطباعة.', 'warning');
      searchInputRef.current?.focus();
      return;
    }
    setPrintPreviewOpen(true);
  }, [rows.length, lastSavedPurchaseInvoice, onNotify]);

  // Build printable Invoice payload so Purchase uses ALL 10 official designs identically to Sales
  const printablePurchaseAsInvoice = useMemo<Invoice | null>(() => {
    if (!printPreviewOpen) return null;
    if (rows.length === 0 && lastSavedPurchaseInvoice) {
      return lastSavedPurchaseInvoice;
    }
    const supObj =
      suppliers.find((s) => s.id === supplierId) ||
      suppliers.find((s) => s.name.trim() === supplierName.trim());
    const saved = activePurchaseId ? purchases.find((p) => p.id === activePurchaseId) : undefined;
    const printItems =
      rows.length > 0
        ? rows.map((r, i) => ({
            ...(r.productId ? { productId: r.productId } : {}),
            description: `${r.name}${r.unit && r.unit !== 'قطعة' ? ` (${r.unit})` : ''}`,
            qty: r.qty,
            unitPrice:
              taxInclusive && computed.rowCalcs[i].rowVatPct > 0
                ? round3(r.price / (1 + computed.rowCalcs[i].rowVatPct / 100))
                : r.price,
            unitCost: r.price,
          }))
        : [];
    if (printItems.length === 0) return null;

    return {
      id: activePurchaseId || `pur-preview-${Date.now()}`,
      invoiceCode: purchaseCode.trim() || generateCode('PUR'),
      linkedType: 'none',
      linkedId: '',
      linkedCode: '',
      customerName: supplierName.trim() || 'مورد نقدي',
      customerPhone: supObj?.phone || saved?.supplierPhone || '',
      items: printItems,
      subtotal: computed.totalNet,
      discount: round3(computed.sumRowDisc + computed.invDiscAmt),
      taxPercent: computed.globalVatPct,
      taxAmount: computed.totalVat,
      totalAmount: computed.grandTotal,
      paymentMethod:
        paymentChoice === 'credit' ? 'cod' : resolvedTreasury === 'cash' ? 'cash' : 'transfer',
      paymentAccount: resolvedTreasury,
      templateId: 'classic_blue',
      status: paymentChoice === 'credit' ? 'issued' : 'paid',
      warrantyPeriod: '',
      notes: notes.trim(),
      staffSignature: approvedStaffSignature || undefined,
      staffSignedName: actorName || 'إدارة المشتريات',
      createdBy: actorId,
      createdByName: actorName || 'إدارة المشتريات',
      createdAt: saved?.createdAt ?? null,
      updatedAt: saved?.updatedAt ?? null,
    };
  }, [
    printPreviewOpen,
    suppliers,
    supplierId,
    supplierName,
    activePurchaseId,
    purchases,
    rows,
    taxInclusive,
    computed,
    purchaseCode,
    paymentChoice,
    resolvedTreasury,
    notes,
    approvedStaffSignature,
    actorName,
    actorId,
    lastSavedPurchaseInvoice,
  ]);

  const dateStr = `${nowClock.getFullYear()}/${pad2(nowClock.getMonth() + 1)}/${pad2(nowClock.getDate())}`;
  const timeStr = `${pad2(nowClock.getHours())}:${pad2(nowClock.getMinutes())}`;
  const selectedRow = selectedRowIdx >= 0 ? rows[selectedRowIdx] : null;

  // Render dynamic cell per visible column ID
  const renderCell = (colId: InvoiceColumnId, row: SahlLineRow, idx: number) => {
    const calc = computed.rowCalcs[idx];
    const prodRef = row.productId ? productById.get(row.productId) : undefined;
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
              className="w-full bg-transparent text-sm font-bold text-slate-900 focus:bg-white focus:px-1.5 focus:outline-none focus:ring-1 focus:ring-rose-500 rounded-sm py-0.5"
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
            className="px-1.5 py-2 border-l border-slate-200 text-center font-mono text-xs font-bold text-slate-700 tabular-nums"
          >
            {row.available}
          </td>
        );
      case 'refPrice':
        return (
          <td
            key={colId}
            className="px-1.5 py-2 border-l border-slate-200 text-center font-mono text-xs font-semibold text-emerald-800 tabular-nums"
          >
            {prodRef ? prodRef.price.toFixed(3) : '—'}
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
              className="w-full h-8 rounded-md bg-transparent text-center text-sm font-extrabold text-slate-900 tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-rose-500"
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
              value={row.price}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) =>
                updateRow(idx, { price: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full h-8 rounded-md bg-transparent text-center text-sm font-bold text-slate-900 tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-rose-500"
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
              value={row.discount}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) =>
                updateRow(idx, { discount: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full h-8 rounded-md bg-transparent text-center text-xs font-semibold text-slate-800 tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-rose-500"
            />
          </td>
        );
      case 'taxPercent':
        return (
          <td key={colId} className="px-1 py-1.5 border-l border-slate-200">
            <input
              type="number"
              min="0"
              max="50"
              step="0.5"
              dir="auto"
              disabled={!vatEnabled || !allowPurEditTax}
              value={vatEnabled ? row.taxPercent : 0}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) =>
                updateRow(idx, {
                  taxPercent: Math.max(0, Math.min(50, Number(e.target.value) || 0)),
                })
              }
              className="w-full h-8 rounded-md bg-transparent text-center text-xs font-semibold text-slate-700 tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-rose-500 disabled:opacity-40"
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
            className="px-1.5 py-2 text-center font-mono text-sm font-extrabold text-rose-950 tabular-nums"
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
          <td key={colId} className="px-2.5 py-2 border-l border-rose-200 text-right">
            إجمالي الجدول ({rows.length} صنف)
          </td>
        );
      case 'qty':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-rose-200 text-center font-mono text-sm">
            {computed.totalQty}
          </td>
        );
      case 'gross':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-rose-200 text-center font-mono">
            {computed.sumGross.toFixed(3)}
          </td>
        );
      case 'discount':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-rose-200 text-center font-mono">
            {computed.sumRowDisc.toFixed(3)}
          </td>
        );
      case 'taxPercent':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-rose-200 text-center font-mono">
            {computed.globalVatPct}%
          </td>
        );
      case 'vatAmt':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-rose-200 text-center font-mono">
            {computed.sumRowVat.toFixed(3)}
          </td>
        );
      case 'finalTotal':
        return (
          <td key={colId} className="px-1.5 py-2 text-center font-mono text-sm text-rose-950">
            {computed.sumRowFinal.toFixed(3)}
          </td>
        );
      default:
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-rose-200 text-center text-slate-400">
            —
          </td>
        );
    }
  };

  return (
    <div
      ref={rootRef}
      dir="rtl"
      className="h-[calc(100dvh-38px)] lg:h-[calc(100vh-134px)] lg:min-h-[600px] w-full overflow-hidden flex flex-col rounded-none lg:rounded-xl border-0 lg:border lg:border-rose-200/90 border-t-2 lg:border-t-4 border-t-rose-700 bg-slate-100 text-slate-900 lg:shadow-sm"
    >
      {/* MOBILE COMPACT HEADER (< lg) */}
      <div className="lg:hidden shrink-0 flex items-center justify-between gap-1.5 bg-white border-b border-rose-200 px-2 py-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-extrabold text-rose-800 shrink-0">
            {activePurchaseId ? 'تعديل' : 'شراء'}
          </span>
          <span className="text-slate-300">·</span>
          <input
            type="text"
            dir="ltr"
            value={purchaseCode}
            onChange={(e) => setPurchaseCode(e.target.value)}
            aria-label="رقم فاتورة المشتريات"
            className={`w-24 bg-transparent font-mono text-xs font-extrabold border-b border-dashed focus:outline-none ${
              duplicatePurchaseMatch
                ? 'text-red-700 border-red-500 bg-red-50 px-1 rounded-xs'
                : 'text-slate-900 border-rose-300 focus:border-rose-700'
            }`}
          />
          {duplicatePurchaseMatch && (
            <span className="rounded bg-red-600 px-1.5 py-0.5 text-[9.5px] font-extrabold text-white whitespace-nowrap">
              رقم مكرر!
            </span>
          )}
          <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-800 tabular-nums">
            {rows.length} صنف
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-sm font-black text-rose-900 tabular-nums ml-0.5">
            {formatOMR(computed.grandTotal)}
          </span>
          <CameraScanButton
            mode="purchase"
            compact
            label="كاميرا"
            catalogContext={scanCatalogContext}
            onScannedPurchase={handleApplyScannedPurchase}
            onNotify={onNotify}
          />
          <button
            type="button"
            title="بحث فواتير الشراء"
            onClick={() => setSearchInvoiceModalOpen(true)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="فاتورة شراء جديدة"
            onClick={handleNewInvoice}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="إغلاق وتجاهل فاتورة الشراء"
            onClick={() => {
              if (rows.length > 0 && !activePurchaseId) {
                if (!window.confirm('هل تريد إغلاق فاتورة المشتريات وتجاهل الأصناف غير المحفوظة؟')) return;
              }
              handleNewInvoice();
              onNotify('تم إغلاق فاتورة المشتريات وتفريغ الشاشة.', 'info');
            }}
            className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 text-[11px] font-extrabold text-rose-700 hover:bg-rose-100"
          >
            <X className="h-3.5 w-3.5" />
            إغلاق
          </button>
        </div>
      </div>

      {/* MAIN 3-COLUMN WORKSPACE */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* 1. RIGHT NARROW COLUMN: Main Purchase Invoice Actions (Desktop lg+ only) */}
        <aside className="hidden lg:flex w-[158px] shrink-0 bg-white border-l border-slate-300 flex-col justify-between p-2 gap-2 overflow-y-auto">
          <div className="space-y-1.5">
            {/* Clean Invoice Type Header */}
            <div className="rounded-lg border border-rose-200 bg-rose-50/70 px-2 py-1.5 text-center">
              <span className="text-sm font-extrabold text-rose-900">
                شراء | {activePurchaseId ? 'تعديل' : 'جديد'}
              </span>
            </div>

            {/* Primary Save | New (F12) */}
            <button
              type="button"
              disabled={saving || (!activePurchaseId && !allowPurNew) || (Boolean(activePurchaseId) && !allowPurEdit)}
              onClick={() => handleSaveInvoice(true)}
              className="w-full min-h-[42px] rounded-xl border border-rose-800 bg-rose-700 px-2 py-1.5 text-center text-white hover:bg-rose-800 active:scale-[0.99] transition-all shadow-xs disabled:opacity-50"
            >
              <span className="block text-[13px] font-extrabold leading-tight">
                {saving ? 'جاري الحفظ...' : 'حفظ | جديد'}
              </span>
              <span className="mt-0.5 block text-[10px] font-mono text-rose-100">(F12)</span>
            </button>

            {/* Clean Print Preview (F4) */}
            <button
              type="button"
              onClick={handleOpenPurchasePreview}
              className="w-full min-h-[34px] inline-flex items-center justify-center gap-1 rounded-lg border border-rose-300 bg-rose-50/70 px-2 py-1 text-[11.5px] font-extrabold text-rose-900 hover:bg-rose-100 transition-colors"
            >
              <Printer className="h-3.5 w-3.5 text-rose-700" />
              معاينة وطباعة <span className="font-mono text-[10px] text-rose-600">(F4)</span>
            </button>

            {/* AI Camera Invoice Scanner */}
            <div className="w-full flex justify-center">
              <CameraScanButton
                mode="purchase"
                label="تصوير فاتورة بالكاميرا"
                catalogContext={scanCatalogContext}
                onScannedPurchase={handleApplyScannedPurchase}
                onNotify={onNotify}
              />
            </div>

            <button
              type="button"
              onClick={() => {
                if (rows.length > 0 && !activePurchaseId) {
                  if (!window.confirm('هل تريد إغلاق فاتورة المشتريات وتجاهل الأصناف غير المحفوظة؟')) return;
                }
                handleNewInvoice();
                onNotify('تم إغلاق فاتورة المشتريات وتفريغ الشاشة.', 'info');
              }}
              className="w-full min-h-[34px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-2 py-1 text-[11.5px] font-extrabold text-rose-700 hover:bg-rose-100"
            >
              <X className="h-3.5 w-3.5" />
              إغلاق / خروج
            </button>

            {/* Delete Saved Invoice */}
            {activePurchaseId && allowPurDelete && onDeletePurchase && (
              confirmDeleteOpen ? (
                <div className="rounded-lg border border-rose-300 bg-rose-50 p-1.5 space-y-1">
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeletePurchase(activePurchaseId);
                      handleNewInvoice();
                    }}
                    className="w-full rounded-md bg-rose-700 px-2 py-1 text-xs font-bold text-white hover:bg-rose-800"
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
              className="w-full h-8 inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50/80 px-2 text-xs font-extrabold text-rose-900 hover:bg-rose-100 whitespace-nowrap"
            >
              <Search className="h-3.5 w-3.5 text-rose-700" />
              بحث الفواتير
            </button>

            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                title="الأول"
                onClick={goFirst}
                className="flex h-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-800"
              >
                <ChevronFirst className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="السابق"
                onClick={goPrev}
                className="flex h-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-800"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="التالي"
                onClick={goNext}
                className="flex h-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-800"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="الأخير"
                onClick={goLast}
                className="flex h-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-800"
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
                <strong className="text-rose-800">{formatOMR(computed.remaining)}</strong>
              </div>
            </div>
          </div>
        </aside>

        {/* 2. CENTER WIDE AREA: Compressed Top Entry + Resizable Table */}
        <main className="flex-1 min-w-0 flex flex-col overflow-hidden bg-slate-50">
          {/* COMPRESSED TOP INPUT AREA (relative container for full-width 70%/30% product dropdown!) */}
          <section className="relative shrink-0 bg-white border-b border-slate-300 p-1.5 flex flex-col lg:flex-row items-stretch gap-2">
            {/* Right/Main 2 Compressed Input Rows */}
            <div className="flex-1 min-w-0 space-y-1.5">
              {/* Row 1: Unified Product Search + Qty + Purchase Price + Add */}
              <div className="grid grid-cols-12 gap-1.5 items-center">
                <div className="col-span-12 sm:col-span-6 flex items-center gap-1.5">
                  <div className="relative flex-1 min-w-0">
                    <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-rose-600/80" />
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
                          const autoCost =
                            Number(exact.costPrice) > 0
                              ? Number(exact.costPrice)
                              : Number(exact.price) || 0;
                          setQuickPrice(String(autoCost));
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
                      placeholder="ابحث واستعلم عن الصنف بالاسم أو الكود..."
                      className="w-full h-9 rounded-lg border border-slate-300 bg-white pr-8 pl-2.5 text-sm font-semibold text-slate-900 focus:border-rose-600 focus:outline-none"
                    />
                  </div>
                  {onSaveProduct && (
                    <button
                      type="button"
                      onClick={() => setQuickNewProductOpen(true)}
                      title="إضافة صنف جديد"
                      className="h-9 shrink-0 inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-gradient-to-l from-sky-50 to-teal-50 px-2.5 text-xs font-extrabold text-sky-800 hover:from-sky-100 hover:to-teal-100 hover:border-sky-400 active:scale-[0.99] transition-all whitespace-nowrap"
                    >
                      <PackagePlus className="h-3.5 w-3.5 text-sky-600" />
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
                    className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-center text-sm font-bold text-slate-900 tabular-nums focus:border-rose-600 focus:outline-none"
                  />
                </div>

                {/* Purchase Price */}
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
                    placeholder="سعر الشراء"
                    title="سعر الشراء"
                    className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-center text-sm font-bold text-slate-900 tabular-nums focus:border-rose-600 focus:outline-none"
                  />
                </div>

                {/* Add Button */}
                <div className="col-span-4 sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleAddQuickItem}
                    className="w-full h-9 inline-flex items-center justify-center gap-1 rounded-lg border border-rose-800 bg-rose-700 px-2.5 text-sm font-extrabold text-white hover:bg-rose-800 active:scale-[0.99]"
                  >
                    <Plus className="h-4 w-4" />
                    أضف
                  </button>
                </div>
              </div>

              {/* Row 2: Notes (directly under Product Name) + Direct 4 Payment Buttons (كاش · آجل · بنك عمان · بنك مسقط) + Supplier */}
              <div className="grid grid-cols-12 gap-1.5 items-center">
                {/* Notes directly beneath Product Search */}
                <div className="col-span-12 sm:col-span-3">
                  <input
                    type="text"
                    dir="auto"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="ملاحظات الفاتورة..."
                    className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:border-rose-600 focus:outline-none"
                  />
                </div>

                {/* 4 Direct Payment Buttons right beside Notes */}
                <div className="col-span-12 sm:col-span-5 grid grid-cols-4 gap-1 h-9 rounded-lg border border-slate-300 bg-slate-100 p-0.5">
                  {DIRECT_PAYMENT_OPTIONS.map((opt) => {
                    const isBlocked = opt.id === 'credit' ? !allowPurCredit : !allowPurCash;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isBlocked}
                        onClick={() => setPaymentChoice(opt.id)}
                        className={`rounded-md px-1 text-xs font-extrabold transition-colors whitespace-nowrap truncate disabled:opacity-35 disabled:cursor-not-allowed ${
                          paymentChoice === opt.id
                            ? opt.id === 'credit'
                              ? 'bg-slate-800 text-white shadow-xs'
                              : 'bg-rose-700 text-white shadow-xs'
                            : 'text-slate-700 hover:bg-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Supplier (Account) */}
                <div className="col-span-12 sm:col-span-4 relative">
                  <div className="flex items-center gap-1">
                    <label className="text-xs font-bold text-slate-600 shrink-0">المورد:</label>
                    <div className="relative flex-1 min-w-0">
                      <input
                        type="text"
                        dir="auto"
                        value={supplierName}
                        onFocus={() => setSupplierDropdownOpen(true)}
                        onBlur={() => window.setTimeout(() => setSupplierDropdownOpen(false), 180)}
                        onChange={(e) => {
                          setSupplierName(e.target.value);
                          setSupplierId('');
                          setSupplierDropdownOpen(true);
                        }}
                        placeholder="اختر المورد أو مورد نقدي..."
                        className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-900 focus:border-rose-600 focus:outline-none"
                      />
                      {supplierDropdownOpen && filteredSuppliers.length > 0 && (
                        <div className="absolute right-0 left-0 top-full z-40 mt-1 max-h-48 overflow-y-auto rounded-lg border border-slate-300 bg-white shadow-xl divide-y divide-slate-100">
                          {filteredSuppliers.map((sup) => (
                            <button
                              key={sup.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setSupplierId(sup.id);
                                setSupplierName(sup.name);
                                setSupplierDropdownOpen(false);
                              }}
                              className="w-full px-3 py-2 text-start hover:bg-rose-50 text-xs flex items-center justify-between gap-2"
                            >
                              <span className="font-bold text-slate-900 truncate">{sup.name}</span>
                              {sup.phone && (
                                <span dir="ltr" className="font-mono text-slate-500 shrink-0">
                                  {sup.phone}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Compact Left Total Card with Inline Editable Invoice Number (Desktop lg+ only) */}
            <div
              className={`hidden lg:flex lg:w-[188px] shrink-0 rounded-lg border px-2 py-1.5 flex-col justify-between gap-0.5 ${
                duplicatePurchaseMatch
                  ? 'border-red-500 bg-red-50/90'
                  : 'border-rose-200 bg-rose-50/50'
              }`}
            >
              <div className="flex items-center justify-between gap-1 border-b border-rose-200/80 pb-0.5">
                <span className="text-[11px] font-bold text-rose-800 shrink-0">ف رقم:</span>
                <input
                  type="text"
                  dir="ltr"
                  value={purchaseCode}
                  onChange={(e) => setPurchaseCode(e.target.value)}
                  aria-label="رقم فاتورة الشراء"
                  className={`w-full min-w-0 bg-transparent text-left font-mono text-xs font-extrabold border-b border-dashed focus:bg-white focus:px-1 rounded-xs focus:outline-none ${
                    duplicatePurchaseMatch
                      ? 'text-red-700 border-red-500'
                      : 'text-slate-950 border-rose-300 focus:border-rose-700'
                  }`}
                />
              </div>
              {duplicatePurchaseMatch && (
                <div className="text-[10px] font-extrabold text-red-700 truncate">
                  ⛔ رقم مكرر ({duplicatePurchaseMatch.supplierName})
                </div>
              )}
              <div className="flex items-center justify-between text-[10.5px] text-slate-600 tabular-nums">
                <span dir="ltr" className="font-mono">
                  {dateStr}
                </span>
                <span dir="ltr" className="font-mono">
                  {timeStr}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-[11px] font-bold text-rose-900">الإجمالي</span>
                <span className="text-lg font-black tracking-tight text-rose-950 tabular-nums leading-none">
                  {formatOMR(computed.grandTotal)}
                </span>
              </div>
            </div>

            {/* Full-Width Split Product Search + 30% Live Product Details Dropdown */}
            {quickDropdownOpen && (
              <ProductSearchSplitDropdown
                products={filteredQuickProducts}
                highlightIdx={quickHighlightIdx}
                accent="rose"
                mode="purchase"
                onHighlight={setQuickHighlightIdx}
                onSelect={handlePickQuickProduct}
              />
            )}
          </section>

          {/* COMPACT TABLE TOOLBAR: Desktop only */}
          <div className="hidden lg:flex shrink-0 items-center justify-between gap-2 bg-slate-100/90 border-b border-slate-200 px-2.5 py-1 text-[11px]">
            <span className="font-bold text-slate-600">
              جدول أصناف الشراء — اسحب حدود الأعمدة لتوسيع أو تضييق أي عمود
            </span>
            <ColumnPickerButton
              columnDefs={columnDefs}
              visible={visible}
              accent="rose"
              onToggle={toggleColumn}
              onApplyAll={applyToAllScreens}
              onReset={resetColumns}
            />
          </div>

          {/* MOBILE ULTRA-COMPACT SINGLE-LINE ITEMS LIST (< lg) */}
          <div className="lg:hidden flex-1 min-h-0 flex flex-col overflow-hidden bg-white">
            <div className="shrink-0 grid grid-cols-[minmax(0,1fr)_44px_62px_58px_24px] items-center gap-1 bg-rose-50/95 border-b border-rose-200 px-1.5 py-1 text-[10.5px] font-extrabold text-rose-950">
              <span className="truncate">الصنف</span>
              <span className="text-center">ك</span>
              <span className="text-center">التكلفة</span>
              <span className="text-center">الإجمالي</span>
              <span aria-hidden="true" />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
              {rows.length === 0 ? (
                <div className="py-10 px-4 text-center text-slate-400">
                  <p className="text-xs font-bold text-slate-500">لا توجد أصناف في فاتورة الشراء بعد</p>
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
                          ? 'bg-rose-50/80'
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
                        <span className="text-rose-700 font-mono text-[10.5px] ml-0.5">{idx + 1}.</span>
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
                        className="w-full h-7 rounded border border-slate-200 bg-slate-50 px-0.5 text-center text-[11.5px] font-extrabold text-slate-900 tabular-nums focus:bg-white focus:border-rose-600 focus:outline-none"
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
                        className="w-full h-7 rounded border border-slate-200 bg-slate-50 px-0.5 text-center text-[11.5px] font-bold text-slate-900 tabular-nums focus:bg-white focus:border-rose-600 focus:outline-none"
                      />
                      <span className="text-center font-mono text-[11.5px] font-black text-rose-900 tabular-nums truncate">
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

          {/* RESIZABLE & CONFIGURABLE ITEMS TABLE (Desktop lg+ only) */}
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
                <thead className="sticky top-0 z-20 bg-rose-50/90 text-rose-950 border-b border-rose-200 shadow-2xs select-none">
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
                          className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-rose-500/60 active:bg-rose-600 transition-colors"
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
                          لا توجد أصناف في فاتورة الشراء بعد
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
                              ? 'bg-rose-50/90 ring-1 ring-inset ring-rose-300'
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
                {/* Sticky Totals Footer */}
                <tfoot className="sticky bottom-0 z-20 bg-rose-50/95 border-t-2 border-rose-300 text-rose-950 font-extrabold text-xs tabular-nums">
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
              className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-slate-50 px-1 py-1 text-center hover:bg-rose-50 hover:border-rose-300"
            >
              <span className="block text-xs font-extrabold text-slate-900">الكمية</span>
              <span className="block text-[10px] font-mono text-slate-500">(F5)</span>
            </button>
            <button
              type="button"
              onClick={() => focusSelectedRowField('price')}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-slate-50 px-1 py-1 text-center hover:bg-rose-50 hover:border-rose-300"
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
              className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-slate-50 px-1 py-1 text-center hover:bg-rose-50 hover:border-rose-300"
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
              onClick={() => {
                if (selectedRowIdx <= 0 || selectedRowIdx >= rows.length) return;
                setRows((prev) => {
                  const next = [...prev];
                  const [moved] = next.splice(selectedRowIdx, 1);
                  next.splice(selectedRowIdx - 1, 0, moved);
                  return next;
                });
                setSelectedRowIdx((p) => p - 1);
              }}
              className="w-full h-9 flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-rose-50 hover:border-rose-300 disabled:opacity-40"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="خفض الصنف لأسفل"
              disabled={rows.length < 2 || selectedRowIdx < 0 || selectedRowIdx >= rows.length - 1}
              onClick={() => {
                if (selectedRowIdx < 0 || selectedRowIdx >= rows.length - 1) return;
                setRows((prev) => {
                  const next = [...prev];
                  const [moved] = next.splice(selectedRowIdx, 1);
                  next.splice(selectedRowIdx + 1, 0, moved);
                  return next;
                });
                setSelectedRowIdx((p) => p + 1);
              }}
              className="w-full h-9 flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-rose-50 hover:border-rose-300 disabled:opacity-40"
            >
              <ArrowDown className="h-4 w-4" />
            </button>
          </div>
        </aside>
      </div>

      {/* MOBILE PRIMARY ACTION BAR (< lg) */}
      <section className="lg:hidden shrink-0 bg-white border-t border-slate-200 px-2 py-1.5 pb-safe">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={saving || (!activePurchaseId && !allowPurNew) || (Boolean(activePurchaseId) && !allowPurEdit)}
            onClick={() => handleSaveInvoice(true, true)}
            className="flex-1 min-h-[44px] rounded-xl bg-rose-700 px-3 py-2 text-xs sm:text-sm font-extrabold text-white hover:bg-rose-800 active:scale-[0.99] shadow-xs disabled:opacity-50 whitespace-nowrap"
          >
            {saving ? 'جاري الحفظ...' : `حفظ ومعاينة · ${formatOMR(computed.grandTotal)}`}
          </button>
          <button
            type="button"
            disabled={saving || (!activePurchaseId && !allowPurNew) || (Boolean(activePurchaseId) && !allowPurEdit)}
            onClick={() => handleSaveInvoice(true, false)}
            className="min-h-[44px] inline-flex items-center justify-center rounded-xl border border-slate-300 bg-slate-100 px-2.5 text-xs font-extrabold text-slate-800 whitespace-nowrap disabled:opacity-50"
          >
            حفظ
          </button>
          <button
            type="button"
            onClick={handleOpenPurchasePreview}
            className="min-h-[44px] inline-flex items-center justify-center gap-1 rounded-xl border border-rose-300 bg-rose-50 px-3 text-xs font-extrabold text-rose-900 whitespace-nowrap"
          >
            <Printer className="h-4 w-4 text-rose-700" />
            معاينة
          </button>
        </div>
      </section>

      {/* SINGLE CLEAN BOTTOM BAR: Final Calculations (Desktop lg+ only) */}
      <section className="hidden lg:flex shrink-0 bg-white border-t border-slate-300 px-2.5 py-1.5 flex-wrap items-center gap-2 text-xs">

        <div className="flex items-center gap-1">
          <label className="font-bold text-slate-600">إضافة:</label>
          <input
            type="number"
            min="0"
            step="0.001"
            dir="auto"
            value={additionAmount}
            onChange={(e) => handleAdditionAmountChange(e.target.value)}
            className="h-7 w-[64px] rounded-md border border-slate-300 bg-white px-1.5 text-center font-mono text-xs tabular-nums focus:border-rose-600 focus:outline-none"
          />
          <input
            type="number"
            min="0"
            step="0.1"
            dir="auto"
            value={additionPercent}
            onChange={(e) => handleAdditionPercentChange(e.target.value)}
            className="h-7 w-[46px] rounded-md border border-slate-300 bg-white px-1 text-center font-mono text-xs tabular-nums focus:border-rose-600 focus:outline-none"
          />
          <span className="text-slate-500">%</span>
          <select
            value={additionType}
            onChange={(e) => setAdditionType(e.target.value)}
            className="h-7 rounded-md border border-slate-300 bg-slate-50 px-1.5 text-xs font-semibold text-slate-700 focus:border-rose-600 focus:outline-none"
          >
            {ADDITION_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1">
          <label className="font-bold text-slate-600">الشحن:</label>
          <input
            type="number"
            min="0"
            step="0.001"
            dir="auto"
            value={shippingAmount}
            onChange={(e) => setShippingAmount(e.target.value)}
            className="h-7 w-[64px] rounded-md border border-slate-300 bg-white px-1.5 text-center font-mono text-xs tabular-nums focus:border-rose-600 focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1">
          <label className="font-bold text-slate-600">خصم:</label>
          <input
            type="number"
            min="0"
            step="0.001"
            dir="auto"
            value={invoiceDiscountAmount}
            onChange={(e) => handleDiscountAmountChange(e.target.value)}
            className="h-7 w-[64px] rounded-md border border-slate-300 bg-white px-1.5 text-center font-mono text-xs tabular-nums focus:border-rose-600 focus:outline-none"
          />
          <input
            type="number"
            min="0"
            step="0.1"
            dir="auto"
            value={invoiceDiscountPercent}
            onChange={(e) => handleDiscountPercentChange(e.target.value)}
            className="h-7 w-[46px] rounded-md border border-slate-300 bg-white px-1 text-center font-mono text-xs tabular-nums focus:border-rose-600 focus:outline-none"
          />
          <span className="text-slate-500">%</span>
          <button
            type="button"
            onClick={handleRoundOffDiscount}
            className="h-7 rounded-md border border-slate-300 bg-slate-100 px-2 text-xs font-bold text-slate-800 hover:bg-slate-200 whitespace-nowrap"
          >
            خصم الفكة
          </button>
        </div>

        <label className="inline-flex items-center gap-1 font-bold text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            disabled={!allowPurEditTax}
            checked={taxInclusive}
            onChange={(e) => setTaxInclusive(e.target.checked)}
            className="h-3.5 w-3.5 accent-rose-700 disabled:opacity-40"
          />
          شامل الضريبة
        </label>

        <div className="flex items-center gap-1.5 mr-auto">
          <label className="inline-flex items-center gap-1 font-bold text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              disabled={!allowPurEditTax}
              checked={vatEnabled}
              onChange={(e) => setVatEnabled(e.target.checked)}
              className="h-3.5 w-3.5 accent-rose-700 disabled:opacity-40"
            />
            ض. القيمة المضافة:
          </label>
          <input
            type="number"
            min="0"
            max="50"
            step="0.5"
            dir="auto"
            disabled={!vatEnabled || !allowPurEditTax}
            value={vatPercent}
            onChange={(e) => {
              const val = e.target.value;
              setVatPercent(val);
              const num = Math.max(0, Math.min(50, Number(val) || 0));
              setRows((prev) => prev.map((r) => ({ ...r, taxPercent: num })));
            }}
            className="h-7 w-[46px] rounded-md border border-slate-300 bg-white px-1 text-center font-mono text-xs tabular-nums disabled:opacity-40"
          />
          <span className="text-slate-500">%</span>
          <span className="rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 font-mono text-xs font-extrabold text-rose-900 tabular-nums">
            {formatOMR(computed.totalVat)}
          </span>
        </div>
      </section>

      {/* ==================== CLEAN MODALS ==================== */}

      {/* 1. Search Saved Purchase Invoices Modal */}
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
              <h3 className="text-sm font-extrabold text-slate-900">بحث فواتير الشراء المحفوظة</h3>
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
                placeholder="ابحث برقم الفاتورة أو اسم المورد أو الصنف..."
                className="w-full h-10 rounded-lg border border-slate-300 px-3 text-sm focus:border-rose-600 focus:outline-none"
              />
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {purchases
                .filter((p) =>
                  !searchInvoiceQuery.trim()
                    ? true
                    : smartMatch(
                        searchInvoiceQuery,
                        p.purchaseCode,
                        p.supplierName,
                        p.notes,
                        p.items.map((i) => i.name).join(' '),
                      ),
                )
                .map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      loadPurchaseIntoEditor(p);
                      setSearchInvoiceModalOpen(false);
                    }}
                    className="w-full px-4 py-2.5 text-start hover:bg-rose-50/70 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-extrabold text-rose-900">{p.purchaseCode}</span>
                      <span className="mx-2 font-bold text-slate-800">{p.supplierName}</span>
                      <span className="text-slate-500">({p.items.length} أصناف)</span>
                    </div>
                    <div className="shrink-0 font-mono font-extrabold text-slate-900 tabular-nums">
                      {formatOMR(p.totalAmount)}
                    </div>
                  </button>
                ))}
              {purchases.length === 0 && (
                <div className="py-10 text-center text-xs text-slate-400">
                  لا توجد فواتير شراء محفوظة بعد.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Selected Row More Details Modal (F7) */}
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
              <h3 className="text-sm font-extrabold text-slate-900">تفاصيل الصنف المحدد (F7)</h3>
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
                      updateRow(selectedRowIdx, { qty: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-full h-9 rounded-lg border border-slate-300 px-2 text-center font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">السعر</label>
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
                className="w-full h-10 rounded-lg bg-rose-700 text-white font-bold hover:bg-rose-800"
              >
                تم
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Official 10-Template Purchase Print Preview Modal */}
      <InvoicePreviewModal
        invoice={printablePurchaseAsInvoice}
        documentKind="purchase"
        paidAmountOverride={computed.paidVal}
        viewerRole="admin"
        actorName={actorName}
        approvedStaffSignature={approvedStaffSignature}
        onToast={onNotify}
        onClose={() => setPrintPreviewOpen(false)}
      />

      {/* 4. Quick Add New Product Modal directly from Purchase Screen */}
      {onSaveProduct && (
        <ProductQuickModal
          open={quickNewProductOpen}
          accent="rose"
          initialName={quickSelectedProduct ? '' : quickQuery.trim()}
          customCategories={customCategories}
          canViewCost={true}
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
