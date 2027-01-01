import React, { useEffect, useMemo, useState } from 'react';
import { sanitizeFormPayload } from '../lib/sanitize';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Package,
  PenLine,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
  TrendingUp,
  Truck,
  User as UserIcon,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import {
  INVOICE_WARRANTY_CLAUSE,
  InvoicePreviewModal,
} from './InvoicePreviewModal';
import { SahlPurchaseScreen } from './SahlPurchaseScreen';
import { SahlSalesScreen } from './SahlSalesScreen';
import { SignatureImage } from './SignatureImage';
import { SignaturePadBox, type SignaturePayload } from './SignaturePadBox';
import { SearchableEntitySelect, type EntityOption } from './SearchableEntitySelect';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { exportTableToExcel } from '../lib/excelUtils';
import { exportSalesInvoiceToExcel } from '../lib/invoiceExcelExport';
import { smartMatch } from '../lib/smartSearch';
import { observeGlobalVoiceTarget } from '../lib/globalVoiceBus';
import {
  formatOMR,
  formatShortDate,
  generateCode,
  INVOICE_STATUS_LABELS,
  INVOICE_TEMPLATES,
  PAYMENT_METHOD_LABELS,
  TREASURY_ACCOUNT_LABELS,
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
  type PurchaseItem,
  type PurchaseRecord,
  type Quotation,
  type ReturnRecord,
  type StoreCategory,
  type Supplier,
  type Technician,
  type TreasuryAccount,
} from '../types';

interface InvoicesPanelProps {
  invoices: Invoice[];
  orders: OrderRecord[];
  tickets: MaintenanceTicket[];
  quotations: Quotation[];
  products: Product[];
  customCategories?: StoreCategory[];
  customersLedger?: CustomerLedger[];
  suppliers?: Supplier[];
  purchases?: PurchaseRecord[];
  returns?: ReturnRecord[];
  technicians: Technician[];
  actorId: string;
  actorName: string;
  isOwner: boolean;
  canViewTotals?: boolean;
  showSummaries?: boolean;
  approvedStaffSignature?: string;
  maxDiscountPercent?: number;
  maxDiscountAmount?: number;
  granularPermissions?: Record<string, boolean>;
  maxPrintCount?: number;
  canEditInvoices: boolean;
  canManageSalesInvoices?: boolean;
  canManagePurchases?: boolean;
  canDeleteRecords?: boolean;
  lockedMode?: 'sales' | 'purchases';
  initialEditInvoiceId?: string | null;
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
  onRecordPurchase?: (data: Omit<PurchaseRecord, 'id' | 'createdAt'>) => Promise<void>;
  onUpdatePurchase?: (
    id: string,
    data: Omit<PurchaseRecord, 'id' | 'createdAt' | 'createdBy' | 'createdByName' | 'purchaseCode'>,
    previousPurchase?: PurchaseRecord,
  ) => Promise<void>;
  onDeletePurchase?: (id: string) => Promise<void>;
  onRecordReturn?: (data: Omit<ReturnRecord, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteReturn?: (id: string) => Promise<void>;
  onLogDailyActivity?: (entry: {
    actionType: 'invoice' | 'print';
    documentCode: string;
    customerName: string;
    amount?: number;
    summary: string;
  }) => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

const WARRANTY_PRESETS = [
  'بدون ضمان',
  'شهر واحد',
  '3 أشهر',
  '6 أشهر',
  'سنة كاملة',
  'سنتان',
];

const WARRANTY_CLAUSE = INVOICE_WARRANTY_CLAUSE;

const STATUS_STYLE: Record<InvoiceStatus, string> = {
  draft: 'bg-slate-100 text-slate-700 border-slate-200',
  issued: 'bg-sky-50 text-sky-700 border-sky-200',
  paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

export const InvoicesPanel: React.FC<InvoicesPanelProps> = ({
  invoices,
  orders,
  tickets,
  quotations,
  products,
  customCategories = [],
  customersLedger = [],
  suppliers = [],
  purchases = [],
  returns = [],
  technicians,
  actorId,
  actorName,
  isOwner,
  canViewTotals,
  showSummaries = true,
  approvedStaffSignature = '',
  maxDiscountPercent,
  maxDiscountAmount,
  granularPermissions,
  maxPrintCount,
  canEditInvoices,
  canManageSalesInvoices = true,
  canManagePurchases = false,
  canDeleteRecords = false,
  lockedMode,
  initialEditInvoiceId,
  onClearInitialEdit,
  onAddStoreCategory,
  onSaveProduct,
  onAddCustomerLedger,
  onRecordPurchase,
  onUpdatePurchase,
  onDeletePurchase,
  onRecordReturn,
  onDeleteReturn,
  onLogDailyActivity,
  onNotify,
}) => {
  const allowSummaries = (canViewTotals ?? isOwner) && showSummaries;
  const allowViewSavedProfit =
    isOwner ||
    Boolean(canViewTotals) ||
    granularPermissions?.sales_view_current_profit === true;
  const [profitPopupInvoice, setProfitPopupInvoice] = useState<Invoice | null>(null);
  const allowSalesReturns = isOwner || granularPermissions?.sales_returns !== false;
  const allowPurchaseReturns =
    isOwner || (granularPermissions?.purchase_returns ?? granularPermissions?.pur_returns) !== false;
  const [invoiceSubTab, setInvoiceSubTab] = useState<'sales' | 'purchases'>(
    lockedMode || (canManageSalesInvoices ? 'sales' : 'purchases'),
  );
  const activeSubTab: 'sales' | 'purchases' = lockedMode
    ? lockedMode
    : invoiceSubTab === 'sales' && !canManageSalesInvoices && canManagePurchases
      ? 'purchases'
      : invoiceSubTab === 'purchases' && !canManagePurchases && canManageSalesInvoices
        ? 'sales'
        : invoiceSubTab;

  // Sales & Purchases quick-screen view modes (default to streamlined Sahl screen)
  const [salesViewMode, setSalesViewMode] = useState<'sahl' | 'list' | 'returns'>('sahl');
  const [sahlSelectedInvoiceId, setSahlSelectedInvoiceId] = useState<string | null>(
    initialEditInvoiceId || null,
  );
  const [purchaseViewMode, setPurchaseViewMode] = useState<'sahl' | 'list' | 'returns'>('sahl');
  const [sahlSelectedPurchaseId, setSahlSelectedPurchaseId] = useState<string | null>(null);

  useEffect(() => {
    const offSales = observeGlobalVoiceTarget('sales', () => setSalesViewMode('sahl'));
    const offPur = observeGlobalVoiceTarget('purchase', () => setPurchaseViewMode('sahl'));
    return () => {
      offSales();
      offPur();
    };
  }, []);
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<Set<string>>(() => new Set());
  const [selectedPurchaseIds, setSelectedPurchaseIds] = useState<Set<string>>(() => new Set());

  // Inline Sales & Purchase Returns state
  const [retParty, setRetParty] = useState('');
  const [retProductId, setRetProductId] = useState('');
  const [retItemName, setRetItemName] = useState('');
  const [retQty, setRetQty] = useState('1');
  const [retPrice, setRetPrice] = useState('');
  const [retAccount, setRetAccount] = useState<TreasuryAccount>('cash');
  const [retReason, setRetReason] = useState('');
  const [retSearch, setRetSearch] = useState('');
  const [savingReturn, setSavingReturn] = useState(false);
  const [selectedReturnIds, setSelectedReturnIds] = useState<Set<string>>(() => new Set());

  const salesReturns = useMemo(
    () =>
      returns
        .filter((r) => r.returnType === 'sales')
        .filter((r) =>
          smartMatch(retSearch, r.returnCode, r.partyName, r.itemName, r.reason, r.totalAmount),
        ),
    [returns, retSearch],
  );

  const purchaseReturns = useMemo(
    () =>
      returns
        .filter((r) => r.returnType === 'purchase')
        .filter((r) =>
          smartMatch(retSearch, r.returnCode, r.partyName, r.itemName, r.reason, r.totalAmount),
        ),
    [returns, retSearch],
  );

  const handleSaveInlineReturn = async (type: 'sales' | 'purchase') => {
    if (!onRecordReturn) return;
    const qtyNum = Math.max(1, Number(retQty) || 1);
    const priceNum = Math.max(0, Number(retPrice) || 0);
    if (!retParty.trim() || !retItemName.trim() || priceNum <= 0) {
      onNotify(
        type === 'sales'
          ? 'يرجى إدخال اسم العميل والصنف وسعر المرتجع.'
          : 'يرجى إدخال اسم المورد والصنف وسعر المرتجع.',
        'warning',
      );
      return;
    }
    setSavingReturn(true);
    try {
      await onRecordReturn({
        returnCode: generateCode(type === 'sales' ? 'SRET' : 'PRET'),
        returnType: type,
        partyName: retParty.trim().slice(0, 100),
        productId: retProductId || '',
        itemName: retItemName.trim().slice(0, 140),
        qty: qtyNum,
        unitPrice: priceNum,
        totalAmount: Number((qtyNum * priceNum).toFixed(3)),
        paymentAccount: retAccount,
        reason: retReason.trim().slice(0, 200),
        createdBy: actorId,
        createdByName: actorName,
      });
      setRetParty('');
      setRetProductId('');
      setRetItemName('');
      setRetQty('1');
      setRetPrice('');
      setRetReason('');
    } finally {
      setSavingReturn(false);
    }
  };

  const isUsingLegacyListForm =
    (activeSubTab === 'sales' && salesViewMode !== 'sahl') ||
    (activeSubTab === 'purchases' && purchaseViewMode !== 'sahl');

  const customerOptions = useMemo<EntityOption[]>(
    () =>
      !isUsingLegacyListForm
        ? []
        : customersLedger.map((c) => ({
            id: c.id,
            label: c.name,
            sublabel: [c.phone, c.company].filter(Boolean).join(' · ') || undefined,
            searchText: `${c.phone || ''} ${c.company || ''} ${c.address || ''}`,
          })),
    [customersLedger, isUsingLegacyListForm],
  );

  const supplierOptions = useMemo<EntityOption[]>(
    () =>
      !isUsingLegacyListForm
        ? []
        : suppliers.map((s) => ({
            id: s.id,
            label: s.name,
            sublabel: [s.phone, s.company].filter(Boolean).join(' · ') || undefined,
            searchText: `${s.phone || ''} ${s.company || ''}`,
          })),
    [suppliers, isUsingLegacyListForm],
  );

  const productOptions = useMemo<EntityOption[]>(
    () =>
      !isUsingLegacyListForm
        ? []
        : products.map((p) => ({
            id: p.id,
            label: p.name,
            sublabel: `${p.brand} · متوفر: ${p.stockQty}`,
            secondaryBadge: `التكلفة: ${formatOMR(Number(p.costPrice) || 0)}`,
            badge: `البيع: ${formatOMR(p.price)}`,
            searchText: `${p.brand} ${p.specs || ''}`,
          })),
    [products, isUsingLegacyListForm],
  );

  const purchaseProductOptions = useMemo<EntityOption[]>(
    () =>
      !isUsingLegacyListForm
        ? []
        : products.map((p) => {
            const fetchedPrice = Number(p.costPrice) > 0 ? Number(p.costPrice) : Number(p.price) || 0;
            return {
              id: p.id,
              label: p.name,
              sublabel: `${p.brand} · متوفر: ${p.stockQty}`,
              secondaryBadge: `سعر الشراء: ${formatOMR(fetchedPrice)}`,
              badge: `البيع: ${formatOMR(p.price)}`,
              searchText: `${p.brand} ${p.specs || ''}`,
            };
          }),
    [products, isUsingLegacyListForm],
  );

  const [hoveredSaleRowIdx, setHoveredSaleRowIdx] = useState<number | null>(null);
  const [hoveredQuickProdId, setHoveredQuickProdId] = useState<string | null>(null);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [linkedType, setLinkedType] = useState<InvoiceLinkedType>('maintenance');
  const [selectedLinkId, setSelectedLinkId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [items, setItems] = useState<InvoiceItem[]>([
    { description: '', qty: 1, unitPrice: 0, unitCost: 0 },
  ]);
  const [discount, setDiscount] = useState('0');
  const [taxPercent, setTaxPercent] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<InvoicePaymentMethod>('cash');
  const [paymentAccount, setPaymentAccount] = useState<TreasuryAccount>('cash');
  const [templateId, setTemplateId] = useState<InvoiceTemplateId>('classic_blue');
  const [status, setStatus] = useState<InvoiceStatus>('issued');
  const [warrantyPeriod, setWarrantyPeriod] = useState('سنة كاملة');
  const [notes, setNotes] = useState('يشمل الفحص والتسليم لدى مركز التقنية الحديثة - صلالة.');
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Quick Add Customer inline modal inside Sales Invoice form
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [quickCustName, setQuickCustName] = useState('');
  const [quickCustPhone, setQuickCustPhone] = useState('');
  const [quickCustCompany, setQuickCustCompany] = useState('');
  const [savingQuickCust, setSavingQuickCust] = useState(false);
  const [showPurchaseForm, setShowPurchaseForm] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<PurchaseRecord | null>(null);
  const [purSearch, setPurSearch] = useState('');
  const [purSupplierId, setPurSupplierId] = useState('');
  const [purSupplierName, setPurSupplierName] = useState('');
  const [purItems, setPurItems] = useState<PurchaseItem[]>([
    { productId: '', name: '', qty: 1, unitCost: 0 },
  ]);
  const [purTaxPercent, setPurTaxPercent] = useState('5');
  const [purVatMode, setPurVatMode] = useState<'inclusive' | 'exclusive'>('inclusive');
  const [purPaidAmount, setPurPaidAmount] = useState('');
  const [purAccount, setPurAccount] = useState<TreasuryAccount>('cash');
  const [purNotes, setPurNotes] = useState('');
  const [savingPurchase, setSavingPurchase] = useState(false);
  const [confirmDeletePurId, setConfirmDeletePurId] = useState<string | null>(null);

  const purItemsSum = useMemo(
    () =>
      Number(
        purItems
          .reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unitCost) || 0), 0)
          .toFixed(3),
      ),
    [purItems],
  );

  const purCalc = useMemo(() => {
    const pctRaw = Number(purTaxPercent);
    const taxPercent = Number.isFinite(pctRaw) ? Math.max(0, Math.min(50, pctRaw)) : 0;
    const paidInput = purPaidAmount.trim() !== '' ? Math.max(0, Number(purPaidAmount) || 0) : null;

    // Extract VAT directly from the entered Total Paid Amount whenever user types it
    const paidNet =
      paidInput !== null && taxPercent > 0
        ? Number((paidInput / (1 + taxPercent / 100)).toFixed(3))
        : paidInput ?? 0;
    const paidVat =
      paidInput !== null && taxPercent > 0
        ? Number((paidInput - paidNet).toFixed(3))
        : 0;

    // Compute invoice subtotal, taxAmount, totalAmount
    let subtotal = purItemsSum;
    let taxAmount = 0;
    let totalAmount = purItemsSum;

    if (purVatMode === 'inclusive') {
      // If item costs weren't typed yet but Total Paid Amount was entered, use Total Paid as gross
      const grossBase = purItemsSum > 0 ? purItemsSum : paidInput ?? 0;
      totalAmount = Number(grossBase.toFixed(3));
      if (taxPercent > 0) {
        subtotal = Number((grossBase / (1 + taxPercent / 100)).toFixed(3));
        taxAmount = Number((totalAmount - subtotal).toFixed(3));
      } else {
        subtotal = totalAmount;
        taxAmount = 0;
      }
    } else {
      // Exclusive: add VAT on top of item prices
      subtotal = purItemsSum;
      taxAmount = Number(((subtotal * taxPercent) / 100).toFixed(3));
      totalAmount = Number((subtotal + taxAmount).toFixed(3));
    }

    return {
      taxPercent,
      subtotal,
      taxAmount,
      totalAmount,
      paidInput,
      paidNet,
      paidVat,
    };
  }, [purItemsSum, purTaxPercent, purVatMode, purPaidAmount]);

  const purTotal = purCalc.totalAmount;

  const resetPurchaseForm = () => {
    setEditingPurchase(null);
    setPurSupplierId('');
    setPurSupplierName('');
    setPurItems([{ productId: '', name: '', qty: 1, unitCost: 0 }]);
    setPurTaxPercent('5');
    setPurVatMode('inclusive');
    setPurPaidAmount('');
    setPurAccount('cash');
    setPurNotes('');
  };

  const handleOpenEditPurchase = (p: PurchaseRecord) => {
    setEditingPurchase(p);
    setPurSupplierId(p.supplierId || '');
    setPurSupplierName(p.supplierName || '');
    setPurItems(
      p.items.length > 0
        ? p.items.map((it) => ({
            productId: it.productId || '',
            name: it.name,
            qty: it.qty,
            unitCost: it.unitCost,
          }))
        : [{ productId: '', name: '', qty: 1, unitCost: 0 }],
    );
    setPurTaxPercent(String(p.taxPercent ?? 5));
    // Detect whether saved items sum equals subtotal (exclusive) or totalAmount (inclusive)
    const itemsSum = p.items.reduce((s, it) => s + it.qty * it.unitCost, 0);
    const savedTax = p.taxAmount || 0;
    if (savedTax > 0 && Math.abs(itemsSum + savedTax - p.totalAmount) < 0.02) {
      setPurVatMode('exclusive');
    } else {
      setPurVatMode('inclusive');
    }
    setPurPaidAmount(String(p.paidAmount ?? p.totalAmount));
    setPurAccount(p.paymentAccount || 'cash');
    setPurNotes(p.notes || '');
    setShowPurchaseForm(true);
  };

  const handleQuickSaveCustomer = async () => {
    if (!onAddCustomerLedger) return;
    const cleanName = quickCustName.trim().slice(0, 100);
    const cleanPhone = quickCustPhone.trim().slice(0, 24);
    if (cleanName.length < 2 || cleanPhone.length < 7) {
      onNotify('يرجى إدخال اسم العميل ورقم الهاتف الصحيح (7 أرقام على الأقل).', 'warning');
      return;
    }
    setSavingQuickCust(true);
    try {
      await onAddCustomerLedger(
        {
          name: cleanName,
          phone: cleanPhone,
          company: quickCustCompany.trim().slice(0, 100),
          email: '',
          address: '',
          notes: 'تمت الإضافة السريعة من الفاتورة',
          openingBalance: 0,
        },
        { silent: true },
      );
      setCustomerName(cleanName);
      setCustomerPhone(cleanPhone);
      setQuickCustName('');
      setQuickCustPhone('');
      setQuickCustCompany('');
      setQuickCustOpen(false);
      onNotify(`تمت إضافة العميل «${cleanName}» وتحديده في الفاتورة`, 'success');
    } catch {
      onNotify('تعذّر إضافة العميل، تأكد من الصلاحيات والاتصال.', 'error');
    } finally {
      setSavingQuickCust(false);
    }
  };

  const filteredPurchases = useMemo(() => {
    return purchases.filter((p) =>
      smartMatch(
        purSearch,
        p.purchaseCode,
        p.supplierName,
        p.supplierPhone,
        p.notes,
        p.createdByName,
        p.totalAmount,
        p.items.map((it) => it.name).join(' '),
      ),
    );
  }, [purchases, purSearch]);

  const purchasesSummary = useMemo(() => {
    const total = filteredPurchases.reduce((s, p) => s + (Number(p.totalAmount) || 0), 0);
    const paid = filteredPurchases.reduce((s, p) => s + (Number(p.paidAmount) || 0), 0);
    return {
      count: filteredPurchases.length,
      total,
      paid,
      remaining: Math.max(0, total - paid),
    };
  }, [filteredPurchases]);

  const [staffSignature, setStaffSignature] = useState(approvedStaffSignature);
  const [staffSignedName, setStaffSignedName] = useState(actorName || 'إدارة المركز');
  const [showFormSignPad, setShowFormSignPad] = useState(false);
  const [formCustomerSignature, setFormCustomerSignature] = useState('');
  const [formCustomerSignedName, setFormCustomerSignedName] = useState('');
  const [showFormCustomerSignPad, setShowFormCustomerSignPad] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState('');

  useEffect(() => {
    if (!editingInvoice && approvedStaffSignature && !staffSignature) {
      setStaffSignature(approvedStaffSignature);
    }
  }, [approvedStaffSignature, editingInvoice]);

  const technicianNames = useMemo(
    () => technicians.map((t) => t.name.trim()).filter(Boolean),
    [technicians],
  );

  const handleAddProductToInvoice = (productId: string) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;
    const desc = prod.name.trim().slice(0, 160);
    const price = Math.max(0, Number(prod.price) || 0);
    const cost = Math.max(0, Number(prod.costPrice) || 0);

    setItems((prev) => {
      const existingIdx = prev.findIndex((row) => row.description.trim() === desc);
      if (existingIdx >= 0) {
        return prev.map((row, idx) =>
          idx === existingIdx ? { ...row, qty: Math.min(999, (row.qty || 1) + 1) } : row,
        );
      }
      if (
        prev.length === 1 &&
        !prev[0].description.trim() &&
        Number(prev[0].unitPrice || 0) === 0
      ) {
        return [{ productId: prod.id, description: desc, qty: 1, unitPrice: price, unitCost: cost }];
      }
      if (prev.length >= 30) {
        onNotify('الحد الأقصى هو 30 بنداً في الفاتورة الواحدة', 'warning');
        return prev;
      }
      return [...prev, { productId: prod.id, description: desc, qty: 1, unitPrice: price, unitCost: cost }];
    });
    setSelectedProductId('');
    onNotify(`تمت إضافة «${prod.name}» إلى الفاتورة`, 'success');
  };

  const resetForm = () => {
    setEditingInvoice(null);
    setLinkedType('maintenance');
    setSelectedLinkId('');
    setCustomerName('');
    setCustomerPhone('');
    setItems([{ description: '', qty: 1, unitPrice: 0, unitCost: 0 }]);
    setDiscount('0');
    setTaxPercent('0');
    setPaymentMethod('cash');
    setPaymentAccount('cash');
    setTemplateId('classic_blue');
    setStatus('issued');
    setWarrantyPeriod('سنة كاملة');
    setNotes('يشمل الفحص والتسليم لدى مركز التقنية الحديثة - صلالة.');
    setStaffSignature(approvedStaffSignature || '');
    setStaffSignedName(actorName || 'إدارة المركز');
    setShowFormSignPad(false);
    setFormCustomerSignature('');
    setFormCustomerSignedName('');
    setShowFormCustomerSignPad(false);
    setSelectedProductId('');
  };

  const handleOpenInvoiceForEdit = (inv: Invoice) => {
    setShowCreateForm(true);
    setEditingInvoice(inv);
    setLinkedType(inv.linkedType);
    setSelectedLinkId(inv.linkedId || '');
    setCustomerName(inv.customerName);
    setCustomerPhone(inv.customerPhone);
    setItems(
      inv.items.length > 0
        ? inv.items.map((it) => ({ ...it }))
        : [{ description: '', qty: 1, unitPrice: 0, unitCost: 0 }],
    );
    setDiscount(String(inv.discount || 0));
    setTaxPercent(String(inv.taxPercent || 0));
    setPaymentMethod(inv.paymentMethod);
    setPaymentAccount(inv.paymentAccount || 'cash');
    setTemplateId(inv.templateId || 'classic_blue');
    setStatus(inv.status);
    setWarrantyPeriod(inv.warrantyPeriod || 'سنة كاملة');
    setNotes(inv.notes || '');
    setStaffSignature(inv.staffSignature || approvedStaffSignature || '');
    setStaffSignedName(inv.staffSignedName || actorName || 'إدارة المركز');
    setShowFormSignPad(false);
    setFormCustomerSignature(inv.customerSignature || '');
    setFormCustomerSignedName(inv.customerSignedName || inv.customerName || '');
    setShowFormCustomerSignPad(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (!initialEditInvoiceId) return;
    const found = invoices.find((inv) => inv.id === initialEditInvoiceId);
    if (found) {
      setSahlSelectedInvoiceId(found.id);
      setSalesViewMode('sahl');
    }
  }, [initialEditInvoiceId, invoices]);

  const handleLinkTypeChange = (nextType: InvoiceLinkedType) => {
    setLinkedType(nextType);
    setSelectedLinkId('');
    if (nextType === 'none') {
      setCustomerName('');
      setCustomerPhone('');
      setItems([{ description: '', qty: 1, unitPrice: 0, unitCost: 0 }]);
    }
  };

  const handleSelectLinkedRecord = (id: string) => {
    setSelectedLinkId(id);
    if (!id) return;

    if (linkedType === 'maintenance') {
      const ticket = tickets.find((t) => t.id === id);
      if (!ticket) return;
      setCustomerName(ticket.customerName);
      setCustomerPhone(ticket.customerPhone);
      const partsLines =
        ticket.partsUsed && ticket.partsUsed.length > 0
          ? ticket.partsUsed.map((p) => ({
              productId: p.productId,
              description: `قطعة غيار: ${p.name}`,
              qty: p.qty,
              unitPrice: p.unitPrice,
              unitCost: p.unitCost,
            }))
          : [];
      const partsSum = partsLines.reduce((s, p) => s + p.qty * p.unitPrice, 0);
      const labor = Math.max(0, (ticket.quoteAmount || 0) - partsSum);
      setItems(
        partsLines.length > 0
          ? [
              ...(labor > 0
                ? [
                    {
                      description: `صيانة ${ticket.deviceType} ${ticket.deviceBrand}`.slice(0, 160),
                      qty: 1,
                      unitPrice: labor,
                      unitCost: 0,
                    },
                  ]
                : []),
              ...partsLines,
            ]
          : [
              {
                description: `صيانة ${ticket.deviceType} ${ticket.deviceBrand}${
                  ticket.quoteNote ? ` — ${ticket.quoteNote}` : ''
                }`.slice(0, 160),
                qty: 1,
                unitPrice: Math.max(0, ticket.quoteAmount || 0),
                unitCost: 0,
              },
            ],
      );
      if (ticket.quoteNote) setNotes(ticket.quoteNote.slice(0, 500));
    } else if (linkedType === 'order') {
      const order = orders.find((o) => o.id === id);
      if (!order) return;
      setCustomerName(order.customerName);
      setCustomerPhone(order.customerPhone);
      setItems(
        order.items.length > 0
          ? order.items.slice(0, 30).map((it) => {
              const p = products.find((x) => x.id === it.productId);
              return {
                productId: it.productId,
                description: it.name.slice(0, 160),
                qty: Math.max(1, it.qty),
                unitPrice: Math.max(0, it.price),
                unitCost: p?.costPrice || it.costPrice || 0,
              };
            })
          : [{ description: 'طلب شراء', qty: 1, unitPrice: order.totalAmount || 0, unitCost: 0 }],
      );
      setPaymentMethod(order.paymentMethod === 'cod' ? 'cod' : 'transfer');
      if (order.paymentMethod === 'bank_muscat') setPaymentAccount('bank_muscat');
      if (order.paymentMethod === 'oman_arab_bank') setPaymentAccount('oman_arab_bank');
    } else if (linkedType === 'quotation') {
      const q = quotations.find((x) => x.id === id);
      if (!q) return;
      setCustomerName(q.customerName);
      setCustomerPhone(q.customerPhone);
      setItems(
        q.items.length > 0
          ? q.items.map((it) => ({ ...it }))
          : [{ description: 'عرض سعر', qty: 1, unitPrice: q.totalAmount }],
      );
      setDiscount(String(q.discount || 0));
      setTaxPercent(String(q.taxPercent || 0));
      setNotes(q.notes || `محوّلة من عرض السعر ${q.quotationCode}`);
    }
  };

  const updateItemRow = (index: number, patch: Partial<InvoiceItem>) => {
    setItems((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  };

  const addItemRow = () => {
    if (items.length >= 30) {
      onNotify('الحد الأقصى هو 30 بنداً في الفاتورة الواحدة', 'warning');
      return;
    }
    setItems((prev) => [...prev, { description: '', qty: 1, unitPrice: 0, unitCost: 0 }]);
  };

  const removeItemRow = (index: number) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev));
  };

  const totals = useMemo(() => {
    const subtotal = items.reduce((sum, row) => {
      const q = Number.isFinite(row.qty) ? Math.max(0, row.qty) : 0;
      const p = Number.isFinite(row.unitPrice) ? Math.max(0, row.unitPrice) : 0;
      return sum + q * p;
    }, 0);
    const costTotal = items.reduce((sum, row) => {
      const q = Number.isFinite(row.qty) ? Math.max(0, row.qty) : 0;
      const c = Number.isFinite(row.unitCost || 0) ? Math.max(0, row.unitCost || 0) : 0;
      return sum + q * c;
    }, 0);
    const discRaw = Number(discount);
    const disc = Number.isFinite(discRaw) ? Math.max(0, Math.min(subtotal, discRaw)) : 0;
    const taxRaw = Number(taxPercent);
    const taxPct = Number.isFinite(taxRaw) ? Math.max(0, Math.min(30, taxRaw)) : 0;
    const taxable = Math.max(0, subtotal - disc);
    const taxAmount = Number(((taxable * taxPct) / 100).toFixed(3));
    const totalAmount = Number((taxable + taxAmount).toFixed(3));
    return {
      subtotal: Number(subtotal.toFixed(3)),
      costTotal: Number(costTotal.toFixed(3)),
      discount: Number(disc.toFixed(3)),
      taxPercent: taxPct,
      taxAmount,
      totalAmount,
    };
  }, [items, discount, taxPercent]);

  const handleSaveInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = customerName.trim().slice(0, 100);
    const cleanPhone = customerPhone.trim().slice(0, 24);
    const cleanItems = items
      .map((row) => ({
        ...(row.productId ? { productId: row.productId } : {}),
        description: row.description.trim().slice(0, 160),
        qty: Number.isFinite(row.qty) ? Math.max(0.1, Math.min(999, row.qty)) : 1,
        unitPrice: Number.isFinite(row.unitPrice)
          ? Math.max(0, Math.min(50000, row.unitPrice))
          : 0,
        unitCost: Number.isFinite(row.unitCost || 0)
          ? Math.max(0, Math.min(50000, row.unitCost || 0))
          : 0,
      }))
      .filter((row) => row.description.length > 0)
      .slice(0, 30);

    if (cleanName.length < 2) {
      onNotify('يرجى إدخال اسم العميل (حرفان على الأقل)', 'warning');
      return;
    }
    if (cleanPhone.length < 7) {
      onNotify('يرجى إدخال رقم هاتف العميل (7 أرقام على الأقل)', 'warning');
      return;
    }
    if (cleanItems.length === 0) {
      onNotify('يرجى إدخال بند واحد على الأقل في الفاتورة', 'warning');
      return;
    }

    // Enforce Discount Permissions for Non-Owner Staff
    if (!isOwner && totals.discount > 0) {
      const allowDiscFlag = granularPermissions?.sales_allow_discount;
      const allowedPct = typeof maxDiscountPercent === 'number' ? maxDiscountPercent : 0;
      const allowedAmt = typeof maxDiscountAmount === 'number' ? maxDiscountAmount : 0;
      const actualPct = totals.subtotal > 0 ? (totals.discount / totals.subtotal) * 100 : 0;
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
      if (allowedAmt > 0 && totals.discount > allowedAmt + 0.001) {
        onNotify(
          `تجاوزت قيمة الخصم المسموحة لك (${allowedAmt.toFixed(3)} ر.ع).`,
          'error',
        );
        return;
      }
    }

    let linkedCode = editingInvoice?.linkedCode || '';
    let customerSig = formCustomerSignature || editingInvoice?.customerSignature || '';
    let customerSigName =
      formCustomerSignedName.trim() || editingInvoice?.customerSignedName || cleanName;

    if (linkedType === 'maintenance' && selectedLinkId) {
      const t = tickets.find((x) => x.id === selectedLinkId);
      linkedCode = t?.ticketCode || linkedCode;
      if (!formCustomerSignature && t?.customerSignature) {
        customerSig = t.customerSignature;
        customerSigName = t.customerSignedName || t.customerName;
      }
    } else if (linkedType === 'order' && selectedLinkId) {
      linkedCode = orders.find((o) => o.id === selectedLinkId)?.orderCode || linkedCode;
    } else if (linkedType === 'quotation' && selectedLinkId) {
      const q = quotations.find((x) => x.id === selectedLinkId);
      linkedCode = q?.quotationCode || linkedCode;
      if (!formCustomerSignature && q?.customerSignature) {
        customerSig = q.customerSignature;
        customerSigName = q.customerSignedName || q.customerName;
      }
    } else if (linkedType === 'none' || !selectedLinkId) {
      linkedCode = '';
    }
    customerSigName = customerSigName.slice(0, 100);
    const hasValidCustomerSig =
      Boolean(customerSig) &&
      customerSig.startsWith('data:image/png;base64,') &&
      customerSig.length <= 100000;
    if (!hasValidCustomerSig) {
      customerSig = '';
      customerSigName = '';
    }

    const cleanWarranty = warrantyPeriod.trim().slice(0, 100);
    const cleanNotes = notes.trim().slice(0, 500);
    const resolvedLinkedType: InvoiceLinkedType = selectedLinkId ? linkedType : 'none';
    const resolvedLinkedId = selectedLinkId.slice(0, 128);
    const resolvedLinkedCode = linkedCode.slice(0, 24);

    const effectiveSig = staffSignature || approvedStaffSignature || '';
    const cleanStaffName = (staffSignedName.trim() || actorName.trim() || 'إدارة المركز').slice(
      0,
      100,
    );
    const hasValidSig =
      Boolean(effectiveSig) &&
      effectiveSig.startsWith('data:image/png;base64,') &&
      effectiveSig.length <= 100000;

    setSaving(true);
    try {
      if (editingInvoice) {
        const updatePayload: Record<string, unknown> = {
          linkedType: resolvedLinkedType,
          linkedId: resolvedLinkedId,
          linkedCode: resolvedLinkedCode,
          customerName: cleanName,
          customerPhone: cleanPhone,
          items: cleanItems,
          subtotal: totals.subtotal,
          discount: totals.discount,
          taxPercent: totals.taxPercent,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          costTotal: totals.costTotal,
          paymentMethod,
          paymentAccount,
          templateId,
          status,
          warrantyPeriod: cleanWarranty,
          notes: cleanNotes,
          ...(customerSig ? { customerSignature: customerSig, customerSignedName: customerSigName } : {}),
          updatedAt: serverTimestamp(),
        };
        if (hasValidSig) {
          updatePayload.staffSignature = effectiveSig;
          updatePayload.staffSignedName = cleanStaffName;
          updatePayload.staffSignedAt = serverTimestamp();
        }
        await updateDoc(doc(db, 'invoices', editingInvoice.id), updatePayload);

        const updatedLocal: Invoice = {
          ...editingInvoice,
          linkedType: resolvedLinkedType,
          linkedId: resolvedLinkedId,
          linkedCode: resolvedLinkedCode,
          customerName: cleanName,
          customerPhone: cleanPhone,
          items: cleanItems,
          subtotal: totals.subtotal,
          discount: totals.discount,
          taxPercent: totals.taxPercent,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          costTotal: totals.costTotal,
          paymentMethod,
          paymentAccount,
          templateId,
          status,
          warrantyPeriod: cleanWarranty,
          notes: cleanNotes,
          ...(customerSig ? { customerSignature: customerSig, customerSignedName: customerSigName } : {}),
          ...(hasValidSig ? { staffSignature: effectiveSig, staffSignedName: cleanStaffName } : {}),
        };
        setPreviewInvoice(updatedLocal);
        resetForm();
        onNotify(`تم تحديث الفاتورة ${editingInvoice.invoiceCode} بنجاح.`, 'success');
      } else {
        const invoiceCode = generateCode('INV');
        const createPayload: Record<string, unknown> = {
          invoiceCode,
          linkedType: resolvedLinkedType,
          linkedId: resolvedLinkedId,
          linkedCode: resolvedLinkedCode,
          customerName: cleanName,
          customerPhone: cleanPhone,
          items: cleanItems,
          subtotal: totals.subtotal,
          discount: totals.discount,
          taxPercent: totals.taxPercent,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          costTotal: totals.costTotal,
          paymentMethod,
          paymentAccount,
          templateId,
          status,
          warrantyPeriod: cleanWarranty,
          notes: cleanNotes,
          printCount: 0,
          lastPrintedBy: '',
          ...(customerSig ? { customerSignature: customerSig, customerSignedName: customerSigName } : {}),
          createdBy: actorId,
          createdByName: (actorName.trim() || 'إدارة المركز').slice(0, 100),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (hasValidSig) {
          createPayload.staffSignature = effectiveSig;
          createPayload.staffSignedName = cleanStaffName;
          createPayload.staffSignedAt = serverTimestamp();
        }
        const ref = await addDoc(collection(db, 'invoices'), sanitizeFormPayload(createPayload));

        // Log daily activity so Owner gets notified and tracked for today (never fail saved invoice)
        try {
          await onLogDailyActivity?.({
            actionType: 'invoice',
            documentCode: invoiceCode,
            customerName: cleanName,
            amount: totals.totalAmount,
            summary: `إصدار فاتورة جديدة (${invoiceCode}) للعميل ${cleanName}`,
          });
        } catch {
          // ignore daily-log failure
        }

        const localCreated: Invoice = {
          id: ref.id,
          invoiceCode,
          linkedType: resolvedLinkedType,
          linkedId: resolvedLinkedId,
          linkedCode: resolvedLinkedCode,
          customerName: cleanName,
          customerPhone: cleanPhone,
          items: cleanItems,
          subtotal: totals.subtotal,
          discount: totals.discount,
          taxPercent: totals.taxPercent,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          costTotal: totals.costTotal,
          paymentMethod,
          paymentAccount,
          templateId,
          status,
          warrantyPeriod: cleanWarranty,
          notes: cleanNotes,
          printCount: 0,
          ...(customerSig ? { customerSignature: customerSig, customerSignedName: customerSigName } : {}),
          ...(hasValidSig ? { staffSignature: effectiveSig, staffSignedName: cleanStaffName } : {}),
          createdBy: actorId,
          createdByName: (actorName.trim() || 'إدارة المركز').slice(0, 100),
          createdAt: null,
          updatedAt: null,
        };

        setPreviewInvoice(localCreated);
        resetForm();
        onNotify(`تم إصدار الفاتورة ${invoiceCode} — جاهزة للطباعة أو إرسال PDF واتساب.`, 'success');
      }
    } catch (error) {
      const errCode = (error as { code?: string })?.code || '';
      console.error('Invoice save error:', errCode, error);
      onNotify(
        errCode === 'permission-denied'
          ? 'رفضت قاعدة البيانات حفظ الفاتورة — تأكد من صلاحية «إدارة الفواتير» أو تحديث قواعد Firestore.'
          : 'تعذّر حفظ الفاتورة، تأكد من الصلاحيات والبيانات.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleMarkStatus = async (inv: Invoice, nextStatus: InvoiceStatus) => {
    setBusyId(inv.id);
    try {
      await updateDoc(doc(db, 'invoices', inv.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      if (previewInvoice?.id === inv.id) {
        setPreviewInvoice({ ...previewInvoice, status: nextStatus });
      }
      onNotify(`تم تحديث حالة الفاتورة ${inv.invoiceCode} إلى «${INVOICE_STATUS_LABELS[nextStatus]}»`, 'success');
    } catch (error) {
      onNotify('تعذّر تحديث حالة الفاتورة', 'error');
      handleFirestoreError(error, OperationType.UPDATE, `invoices/${inv.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleStaffSignInvoice = async (inv: Invoice, payload: SignaturePayload) => {
    try {
      await updateDoc(doc(db, 'invoices', inv.id), {
        staffSignature: payload.signatureDataUrl,
        staffSignedName: payload.signedName.trim().slice(0, 100),
        staffSignedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setPreviewInvoice((prev) =>
        prev && prev.id === inv.id
          ? {
              ...prev,
              staffSignature: payload.signatureDataUrl,
              staffSignedName: payload.signedName.trim().slice(0, 100),
            }
          : prev,
      );
      onNotify(`تم حفظ توقيع الفني على الفاتورة ${inv.invoiceCode}`, 'success');
    } catch (error) {
      onNotify('تعذّر حفظ توقيع الفني على الفاتورة.', 'error');
      handleFirestoreError(error, OperationType.UPDATE, `invoices/${inv.id}`);
    }
  };

  const handleCustomerSignInvoice = async (inv: Invoice, payload: SignaturePayload) => {
    try {
      const cleanName = payload.signedName.trim().slice(0, 100);
      await updateDoc(doc(db, 'invoices', inv.id), {
        customerSignature: payload.signatureDataUrl,
        customerSignedName: cleanName,
        updatedAt: serverTimestamp(),
      });
      setPreviewInvoice((prev) =>
        prev && prev.id === inv.id
          ? {
              ...prev,
              customerSignature: payload.signatureDataUrl,
              customerSignedName: cleanName,
            }
          : prev,
      );
      onNotify(`تم حفظ توقيع العميل بالموافقة على الفاتورة ${inv.invoiceCode}`, 'success');
    } catch (error) {
      onNotify('تعذّر حفظ توقيع العميل على الفاتورة.', 'error');
      handleFirestoreError(error, OperationType.UPDATE, `invoices/${inv.id}`);
      throw error;
    }
  };

  const handleRecordPrint = async (inv: Invoice): Promise<boolean> => {
    const currentCount = inv.printCount || 0;
    if (!isOwner && typeof maxPrintCount === 'number' && maxPrintCount > 0 && currentCount >= maxPrintCount) {
      onNotify(`تجاوزت الحد الأقصى للطباعة (${maxPrintCount} مرات).`, 'error');
      return false;
    }
    const nextCount = currentCount + 1;
    try {
      if (!inv.id.startsWith('ticket-inv-')) {
        await updateDoc(doc(db, 'invoices', inv.id), {
          printCount: nextCount,
          lastPrintedBy: actorName || 'إدارة المركز',
          lastPrintedAt: serverTimestamp(),
        });
      }
      setPreviewInvoice((prev) =>
        prev && prev.id === inv.id
          ? { ...prev, printCount: nextCount, lastPrintedBy: actorName }
          : prev,
      );
      await onLogDailyActivity?.({
        actionType: 'print',
        documentCode: inv.invoiceCode,
        customerName: inv.customerName,
        amount: inv.totalAmount,
        summary: `طباعة الفاتورة ${inv.invoiceCode} (المرة #${nextCount})`,
      });
      return true;
    } catch {
      return true;
    }
  };

  const handleChangeTemplate = async (inv: Invoice, nextTemplate: InvoiceTemplateId) => {
    setPreviewInvoice((prev) =>
      prev && prev.id === inv.id ? { ...prev, templateId: nextTemplate } : prev,
    );
    if (!inv.id.startsWith('ticket-inv-')) {
      try {
        await updateDoc(doc(db, 'invoices', inv.id), {
          templateId: nextTemplate,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // ignore template save errors
      }
    }
  };

  const handleDeleteInvoice = async (inv: Invoice) => {
    setBusyId(inv.id);
    try {
      await deleteDoc(doc(db, 'invoices', inv.id));
      if (previewInvoice?.id === inv.id) setPreviewInvoice(null);
      onNotify(`تم حذف الفاتورة ${inv.invoiceCode}`, 'info');
    } catch (error) {
      onNotify('تعذّر حذف الفاتورة', 'error');
      handleFirestoreError(error, OperationType.DELETE, `invoices/${inv.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const findLinkedTicket = (
    linkedTypeValue: InvoiceLinkedType,
    linkedIdValue: string,
    linkedCodeValue: string,
  ): MaintenanceTicket | undefined => {
    if (linkedTypeValue !== 'maintenance') return undefined;
    if (linkedIdValue) {
      const byId = tickets.find((t) => t.id === linkedIdValue);
      if (byId) return byId;
    }
    if (linkedCodeValue) {
      return tickets.find((t) => t.ticketCode === linkedCodeValue);
    }
    return undefined;
  };

  const linkedFormTicket = findLinkedTicket(
    linkedType,
    selectedLinkId,
    editingInvoice?.linkedCode || '',
  );

  const activePreviewInvoice = previewInvoice
    ? invoices.find((inv) => inv.id === previewInvoice.id) || previewInvoice
    : null;

  const linkedPreviewTicket = activePreviewInvoice
    ? findLinkedTicket(
        activePreviewInvoice.linkedType,
        activePreviewInvoice.linkedId,
        activePreviewInvoice.linkedCode,
      )
    : undefined;

  const filteredInvoices = useMemo(() => {
    if (!search.trim()) return invoices;
    return invoices.filter((inv) =>
      smartMatch(
        search,
        inv.invoiceCode,
        inv.customerName,
        inv.customerPhone,
        inv.linkedCode,
        inv.notes,
        inv.createdByName,
        inv.totalAmount,
        inv.items.map((it) => it.description).join(' '),
      ),
    );
  }, [invoices, search]);

  const salesSummary = useMemo(() => {
    const total = filteredInvoices.reduce((s, inv) => s + (Number(inv.totalAmount) || 0), 0);
    const paidTotal = filteredInvoices
      .filter((inv) => inv.status === 'paid')
      .reduce((s, inv) => s + (Number(inv.totalAmount) || 0), 0);
    const pendingTotal = Math.max(0, total - paidTotal);
    return {
      count: filteredInvoices.length,
      total,
      paidTotal,
      pendingTotal,
    };
  }, [filteredInvoices]);

  return (
    <div className="space-y-3">
      {/* Sales Invoices vs Purchase Invoices Sub-Tab Bar (only when not locked to a dedicated tab) */}
      {!lockedMode && (canManageSalesInvoices || canManagePurchases) && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white border border-slate-200 p-2">
          {canManageSalesInvoices && (
            <button
              type="button"
              onClick={() => setInvoiceSubTab('sales')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold min-h-[42px] transition-colors ${
                activeSubTab === 'sales'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-50 text-slate-700 hover:bg-emerald-50 hover:text-emerald-800'
              }`}
            >
              <FileText className="h-4 w-4" />
              فواتير المبيعات ({invoices.length})
            </button>
          )}
          {canManagePurchases && (
            <button
              type="button"
              onClick={() => setInvoiceSubTab('purchases')}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold min-h-[42px] transition-colors ${
                activeSubTab === 'purchases'
                  ? 'bg-rose-700 text-white shadow-xs'
                  : 'bg-slate-50 text-slate-700 hover:bg-rose-50 hover:text-rose-800'
              }`}
            >
              <Truck className="h-4 w-4" />
              فواتير المشتريات ({purchases.length})
            </button>
          )}
        </div>
      )}

      {activeSubTab === 'sales' && canManageSalesInvoices && (
        <div className="space-y-1.5">
          {/* Compact Sales Mode Switcher Bar (Clean Green Accent) */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-white border border-emerald-200/90 border-r-4 border-r-emerald-600 px-2 sm:px-2.5 py-1">
            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <FileText className="hidden sm:block h-4 w-4 text-emerald-600 shrink-0" />
              <div className="inline-flex flex-wrap w-full sm:w-auto rounded-md border border-slate-200 bg-slate-100 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setSalesViewMode('sahl')}
                  className={`flex-1 sm:flex-none rounded px-2.5 sm:px-3 py-1.5 sm:py-1 font-bold transition-colors whitespace-nowrap ${
                    salesViewMode === 'sahl'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-700 hover:text-emerald-800'
                  }`}
                >
                  <span className="sm:hidden">فاتورة بيع</span>
                  <span className="hidden sm:inline">شاشة البيع السريعة (بيع | جديد)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSalesViewMode('list')}
                  className={`flex-1 sm:flex-none rounded px-2.5 sm:px-3 py-1.5 sm:py-1 font-bold transition-colors whitespace-nowrap ${
                    salesViewMode === 'list'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-700 hover:text-emerald-800'
                  }`}
                >
                  <span className="sm:hidden">السجل ({invoices.length})</span>
                  <span className="hidden sm:inline">سجل فواتير المبيعات ({invoices.length})</span>
                </button>
                {allowSalesReturns && (
                  <button
                    type="button"
                    onClick={() => setSalesViewMode('returns')}
                    className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1 rounded px-2.5 sm:px-3 py-1.5 sm:py-1 font-bold transition-colors whitespace-nowrap ${
                      salesViewMode === 'returns'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-slate-700 hover:text-amber-800'
                    }`}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    مرتجع بيع ({returns.filter((r) => r.returnType === 'sales').length})
                  </button>
                )}
              </div>
            </div>

            {salesViewMode === 'list' && (
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:flex-none sm:w-72 min-w-[160px]">
                  <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="بحث برقم الفاتورة أو العميل..."
                    className="w-full h-10 rounded-lg border border-slate-300 bg-slate-50/70 pr-9 pl-3 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const checked = filteredInvoices.filter((inv) => selectedInvoiceIds.has(inv.id));
                    const target = checked.length > 0 ? checked : filteredInvoices;
                    if (target.length === 0) {
                      onNotify('لا توجد فواتير مبيعات لتصديرها', 'warning');
                      return;
                    }
                    const sumTotal = target.reduce((s, inv) => s + (Number(inv.totalAmount) || 0), 0);
                    exportTableToExcel({
                      fileName: `sales-invoices-${new Date().toISOString().slice(0, 10)}.xlsx`,
                      sheetName: 'سجل المبيعات',
                      headers: ['رقم الفاتورة', 'التاريخ', 'العميل', 'الهاتف', 'طريقة الدفع', 'الحساب', 'الحالة', 'الإجمالي (ر.ع.)'],
                      rows: target.map((inv) => [
                        inv.invoiceCode,
                        formatShortDate(inv.createdAt),
                        inv.customerName,
                        inv.customerPhone || '',
                        PAYMENT_METHOD_LABELS[inv.paymentMethod],
                        TREASURY_ACCOUNT_LABELS[inv.paymentAccount || 'cash'].ar,
                        INVOICE_STATUS_LABELS[inv.status],
                        Number((Number(inv.totalAmount) || 0).toFixed(3)),
                      ]),
                      totalsRow: [
                        'الإجمالي',
                        '',
                        `${target.length} فاتورة`,
                        '',
                        '',
                        '',
                        '',
                        Number(sumTotal.toFixed(3)),
                      ],
                    });
                    onNotify(
                      checked.length > 0
                        ? `تم تصدير ${checked.length} فاتورة محددة إلى Excel`
                        : `تم تصدير ${target.length} فاتورة مبيعات إلى Excel`,
                      'success',
                    );
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 min-h-[40px] text-xs font-bold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap transition-colors"
                >
                  <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                  {(() => {
                    const selCount = filteredInvoices.filter((i) => selectedInvoiceIds.has(i.id)).length;
                    return selCount > 0 ? `تصدير المحدد (${selCount}) Excel` : 'تصدير Excel';
                  })()}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSahlSelectedInvoiceId(null);
                    setSalesViewMode('sahl');
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 min-h-[40px] text-sm font-bold text-white hover:bg-emerald-700 shadow-xs whitespace-nowrap transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  فاتورة بيع جديدة
                </button>
              </div>
            )}
          </div>

          {salesViewMode === 'sahl' && (
            <SahlSalesScreen
              invoices={invoices}
              orders={orders}
              tickets={tickets}
              quotations={quotations}
              products={products}
              customCategories={customCategories}
              customersLedger={customersLedger}
              technicians={technicians}
              actorId={actorId}
              actorName={actorName}
              isOwner={isOwner}
              approvedStaffSignature={approvedStaffSignature}
              maxDiscountPercent={maxDiscountPercent}
              maxDiscountAmount={maxDiscountAmount}
              granularPermissions={granularPermissions}
              maxPrintCount={maxPrintCount}
              canEditInvoices={canEditInvoices}
              canDelete={isOwner || canDeleteRecords}
              initialInvoiceId={sahlSelectedInvoiceId}
              onClearInitialEdit={() => {
                setSahlSelectedInvoiceId(null);
                onClearInitialEdit?.();
              }}
              onAddStoreCategory={onAddStoreCategory}
              onSaveProduct={onSaveProduct}
              onAddCustomerLedger={onAddCustomerLedger}
              onLogDailyActivity={onLogDailyActivity}
              onNotify={onNotify}
            />
          )}

          {salesViewMode === 'returns' && allowSalesReturns && (
            <div className="space-y-2.5 rounded-xl border border-amber-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-100 pb-2">
                <h3 className="text-sm font-extrabold text-amber-950 flex items-center gap-1.5">
                  <RotateCcw className="h-4 w-4 text-amber-600" />
                  مرتجعات المبيعات ({salesReturns.length})
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="search"
                    value={retSearch}
                    onChange={(e) => setRetSearch(e.target.value)}
                    placeholder="بحث في مرتجعات البيع..."
                    className="h-8 w-44 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs focus:border-amber-500 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const chosen = salesReturns.filter((r) => selectedReturnIds.has(r.id));
                      const target = chosen.length > 0 ? chosen : salesReturns;
                      if (target.length === 0) return onNotify('لا توجد مرتجعات بيع للتصدير.', 'warning');
                      exportTableToExcel({
                        fileName: `sales-returns-${new Date().toISOString().slice(0, 10)}.xlsx`,
                        sheetName: 'مرتجعات البيع',
                        headers: ['الكود', 'التاريخ', 'العميل', 'الصنف', 'الكمية', 'سعر الوحدة', 'الإجمالي', 'الحساب', 'السبب'],
                        rows: target.map((r) => [
                          r.returnCode,
                          formatShortDate(r.createdAt),
                          r.partyName,
                          r.itemName,
                          r.qty,
                          r.unitPrice,
                          r.totalAmount,
                          TREASURY_ACCOUNT_LABELS[r.paymentAccount]?.ar || r.paymentAccount,
                          r.reason || '',
                        ]),
                      });
                      onNotify(`تم تصدير ${target.length} مرتجع بيع إلى Excel`, 'success');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    تصدير Excel
                  </button>
                </div>
              </div>

              {onRecordReturn && (
                <div className="grid grid-cols-12 gap-1.5 rounded-lg border border-amber-200/80 bg-amber-50/40 p-2 text-xs">
                  <div className="col-span-12 sm:col-span-3">
                    <SearchableEntitySelect
                      placeholder="اسم العميل *"
                      emptyLabel="لا يوجد عملاء"
                      value={retParty}
                      onChange={setRetParty}
                      options={customerOptions}
                      inputClassName="rounded-lg py-1.5 text-xs min-h-[34px]"
                    />
                  </div>
                  <div className="col-span-12 sm:col-span-3">
                    <SearchableEntitySelect
                      placeholder="الصنف المرتجع *"
                      emptyLabel="لا توجد أصناف"
                      value={retItemName}
                      onChange={(val) => {
                        setRetItemName(val);
                        setRetProductId('');
                      }}
                      options={productOptions}
                      inputClassName="rounded-lg py-1.5 text-xs min-h-[34px]"
                      onSelectOption={(opt) => {
                        const prod = products.find((p) => p.id === opt.id);
                        if (prod) {
                          setRetProductId(prod.id);
                          setRetItemName(prod.name);
                          setRetPrice(String(prod.price || 0));
                        }
                      }}
                    />
                  </div>
                  <input
                    type="number"
                    min="1"
                    value={retQty}
                    onChange={(e) => setRetQty(e.target.value)}
                    placeholder="الكمية"
                    className="col-span-4 sm:col-span-1 h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-center font-bold"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    value={retPrice}
                    onChange={(e) => setRetPrice(e.target.value)}
                    placeholder="السعر"
                    className="col-span-4 sm:col-span-1 h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-center font-bold"
                  />
                  <select
                    value={retAccount}
                    onChange={(e) => setRetAccount(e.target.value as TreasuryAccount)}
                    className="col-span-4 sm:col-span-2 h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold"
                  >
                    {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                      <option key={acc} value={acc}>
                        {TREASURY_ACCOUNT_LABELS[acc].ar}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={savingReturn}
                    onClick={() => handleSaveInlineReturn('sales')}
                    className="col-span-12 sm:col-span-2 h-[34px] rounded-lg bg-amber-600 px-3 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {savingReturn ? 'جارٍ الحفظ...' : '+ تسجيل مرتجع بيع'}
                  </button>
                  <input
                    type="text"
                    value={retReason}
                    onChange={(e) => setRetReason(e.target.value)}
                    placeholder="سبب المرتجع (اختياري)..."
                    className="col-span-12 h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                  />
                </div>
              )}

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="p-2 w-8 text-center">
                        <input
                          type="checkbox"
                          checked={salesReturns.length > 0 && salesReturns.every((r) => selectedReturnIds.has(r.id))}
                          onChange={(e) => {
                            if (e.target.checked) setSelectedReturnIds(new Set(salesReturns.map((r) => r.id)));
                            else setSelectedReturnIds(new Set());
                          }}
                        />
                      </th>
                      <th className="p-2 text-right">الكود</th>
                      <th className="p-2 text-right">التاريخ</th>
                      <th className="p-2 text-right">العميل</th>
                      <th className="p-2 text-right">الصنف</th>
                      <th className="p-2 text-center">الكمية</th>
                      <th className="p-2 text-center">الإجمالي</th>
                      <th className="p-2 text-center">الحساب</th>
                      {(isOwner || canDeleteRecords) && onDeleteReturn && <th className="p-2 text-center">حذف</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {salesReturns.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="p-6 text-center text-slate-400">
                          لا توجد مرتجعات مبيعات مسجلة.
                        </td>
                      </tr>
                    ) : (
                      salesReturns.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50/70">
                          <td className="p-2 text-center">
                            <input
                              type="checkbox"
                              checked={selectedReturnIds.has(r.id)}
                              onChange={() =>
                                setSelectedReturnIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(r.id)) next.delete(r.id);
                                  else next.add(r.id);
                                  return next;
                                })
                              }
                            />
                          </td>
                          <td className="p-2 font-mono font-bold text-amber-800">{r.returnCode}</td>
                          <td className="p-2 text-slate-500">{formatShortDate(r.createdAt)}</td>
                          <td className="p-2 font-bold text-slate-800">{r.partyName}</td>
                          <td className="p-2 text-slate-700">{r.itemName}</td>
                          <td className="p-2 text-center font-mono font-bold">{r.qty}</td>
                          <td className="p-2 text-center font-mono font-extrabold text-rose-700">{formatOMR(r.totalAmount)}</td>
                          <td className="p-2 text-center text-slate-600">{TREASURY_ACCOUNT_LABELS[r.paymentAccount]?.ar}</td>
                          {(isOwner || canDeleteRecords) && onDeleteReturn && (
                            <td className="p-2 text-center">
                              <button
                                type="button"
                                onClick={() => onDeleteReturn(r.id)}
                                className="rounded p-1 text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {salesViewMode === 'list' && (
            <>

      {/* Sales Invoices Totals Summary Strip (Compact 2-card on Mobile, 4-card on Desktop) */}
      {allowSummaries && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
            <p className="text-[11px] sm:text-xs font-semibold text-slate-500">عدد الفواتير</p>
            <p className="mt-0.5 text-sm sm:text-base font-extrabold text-slate-900 tabular-nums">
              {salesSummary.count}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-3 py-2">
            <p className="text-[11px] sm:text-xs font-semibold text-emerald-800">إجمالي المبيعات</p>
            <p className="mt-0.5 text-sm sm:text-base font-extrabold text-emerald-950 tabular-nums">
              {formatOMR(salesSummary.total)}
            </p>
          </div>
          <div className="hidden sm:block rounded-xl border border-emerald-200 bg-white px-3 py-2">
            <p className="text-xs font-semibold text-emerald-700">المدفوعة</p>
            <p className="mt-0.5 text-base font-extrabold text-emerald-800 tabular-nums">
              {formatOMR(salesSummary.paidTotal)}
            </p>
          </div>
          <div className="hidden sm:block rounded-xl border border-amber-200 bg-amber-50/40 px-3 py-2">
            <p className="text-xs font-semibold text-amber-800">غير المسددة / صادرة</p>
            <p className="mt-0.5 text-base font-extrabold text-amber-900 tabular-nums">
              {formatOMR(salesSummary.pendingTotal)}
            </p>
          </div>
        </div>
      )}

      {/* Create / Edit Sales Invoice Form (Clean Green Accent + Spacious Controls) */}
      {(showCreateForm || Boolean(editingInvoice)) && (
      <form
        onSubmit={handleSaveInvoice}
        className="rounded-xl bg-white border border-emerald-200 border-t-4 border-t-emerald-600 p-4 space-y-3 shadow-xs text-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-emerald-100">
          <h2 className="text-sm font-extrabold text-emerald-950 flex items-center gap-2">
            <FileText className="h-4 w-4 text-emerald-600" />
            {editingInvoice
              ? `تعديل فاتورة البيع (${editingInvoice.invoiceCode})`
              : 'إصدار فاتورة مبيعات رسمية'}
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'maintenance', label: 'تذكرة صيانة', icon: <Wrench className="h-4 w-4" /> },
                { id: 'order', label: 'طلب شراء', icon: <ShoppingBag className="h-4 w-4" /> },
                { id: 'quotation', label: 'عرض سعر', icon: <FileSpreadsheet className="h-4 w-4" /> },
                { id: 'none', label: 'عميل مباشر', icon: <UserIcon className="h-4 w-4" /> },
              ] as { id: InvoiceLinkedType; label: string; icon: React.ReactNode }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleLinkTypeChange(opt.id)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold min-h-[38px] transition-colors ${
                  linkedType === opt.id
                    ? 'border-emerald-600 bg-emerald-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-emerald-50 hover:border-emerald-200'
                }`}
              >
                {opt.icon}
                {opt.label}
              </button>
            ))}
            {editingInvoice && (
              <button
                type="button"
                onClick={resetForm}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 min-h-[38px]"
              >
                إلغاء التعديل
              </button>
            )}
          </div>
        </div>

        {/* Grouped Linked Source + Customer Name + Phone */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          {linkedType !== 'none' && (
            <div className="sm:col-span-4">
              {linkedType === 'maintenance' && (
                <select
                  value={selectedLinkId}
                  onChange={(e) => handleSelectLinkedRecord(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs min-h-[36px]"
                >
                  <option value="">اختر تذكرة صيانة...</option>
                  {tickets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.ticketCode} — {t.customerName} ({formatOMR(t.quoteAmount || 0)})
                    </option>
                  ))}
                </select>
              )}
              {linkedType === 'order' && (
                <select
                  value={selectedLinkId}
                  onChange={(e) => handleSelectLinkedRecord(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs min-h-[36px]"
                >
                  <option value="">اختر طلب شراء...</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderCode} — {o.customerName} · {formatOMR(o.totalAmount || 0)}
                    </option>
                  ))}
                </select>
              )}
              {linkedType === 'quotation' && (
                <select
                  value={selectedLinkId}
                  onChange={(e) => handleSelectLinkedRecord(e.target.value)}
                  className="w-full rounded-lg border border-emerald-300 bg-emerald-50/40 px-2.5 py-1.5 text-xs min-h-[36px]"
                >
                  <option value="">اختر عرض سعر...</option>
                  {quotations.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.quotationCode} — {q.customerName} · {formatOMR(q.totalAmount)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          <div className={linkedType !== 'none' ? 'sm:col-span-5' : 'sm:col-span-7'}>
            <div className="flex items-center gap-1.5">
              <div className="flex-1 min-w-0">
                <SearchableEntitySelect
                  required
                  maxLength={100}
                  value={customerName}
                  onChange={setCustomerName}
                  options={customerOptions}
                  placeholder="اختر اسم العميل من القائمة *"
                  emptyLabel="لا يوجد عملاء مسجّلون في دليل العملاء بعد"
                  inputClassName="rounded-lg bg-slate-50/50 py-1.5 text-xs min-h-[36px] focus:bg-white"
                  onSelectOption={(opt) => {
                    const found = customersLedger.find((c) => c.id === opt.id);
                    if (found?.phone) {
                      setCustomerPhone(found.phone);
                    }
                  }}
                />
              </div>
              {onAddCustomerLedger && (
                <button
                  type="button"
                  onClick={() => setQuickCustOpen((prev) => !prev)}
                  title="إضافة عميل جديد إلى دليل العملاء"
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold min-h-[36px] whitespace-nowrap transition-colors shrink-0 ${
                    quickCustOpen
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>إضافة عميل</span>
                </button>
              )}
            </div>
          </div>
          <div className={linkedType !== 'none' ? 'sm:col-span-3' : 'sm:col-span-5'}>
            <input
              type="tel"
              required
              minLength={7}
              maxLength={24}
              dir="ltr"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="رقم الهاتف (واتساب) *"
              className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-xs text-end min-h-[36px] focus:bg-white focus:border-sky-500"
            />
          </div>
        </div>

        {/* Inline Quick-Add Customer Form */}
        {quickCustOpen && onAddCustomerLedger && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-sky-900 flex items-center gap-1.5">
                <UserPlus className="h-3.5 w-3.5 text-sky-600" />
                إضافة عميل جديد مباشرة إلى دليل العملاء وتحديده في الفاتورة
              </span>
              <button
                type="button"
                onClick={() => setQuickCustOpen(false)}
                className="rounded-md p-0.5 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={quickCustName}
                onChange={(e) => setQuickCustName(e.target.value)}
                placeholder="اسم العميل *"
                className="sm:col-span-4 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-xs min-h-[34px]"
              />
              <input
                type="tel"
                dir="ltr"
                value={quickCustPhone}
                onChange={(e) => setQuickCustPhone(e.target.value)}
                placeholder="رقم الهاتف (مثال 99500475) *"
                className="sm:col-span-3 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-xs text-end min-h-[34px]"
              />
              <input
                type="text"
                value={quickCustCompany}
                onChange={(e) => setQuickCustCompany(e.target.value)}
                placeholder="الشركة / الجهة (اختياري)"
                className="sm:col-span-3 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-xs min-h-[34px]"
              />
              <button
                type="button"
                disabled={savingQuickCust}
                onClick={handleQuickSaveCustomer}
                className="sm:col-span-2 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-60 min-h-[34px]"
              >
                {savingQuickCust ? 'جارٍ الحفظ...' : 'حفظ العميل'}
              </button>
            </div>
          </div>
        )}

        {/* Direct Store Products Quick Picker */}
        {linkedType === 'none' && products.length > 0 && (
          <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-2 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-sky-900 flex items-center gap-1 shrink-0">
                <Package className="h-3.5 w-3.5 text-sky-600" />
                إضافة سريعة من الأصناف:
              </span>
              <select
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="flex-1 min-w-[160px] rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-xs min-h-[32px]"
              >
                <option value="">اختر صنفاً من المتجر...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — البيع: {formatOMR(p.price)} · التكلفة: {formatOMR(Number(p.costPrice) || 0)} · متوفر: {p.stockQty}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!selectedProductId}
                onClick={() => handleAddProductToInvoice(selectedProductId)}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-sky-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-sky-700 disabled:opacity-40 min-h-[32px]"
              >
                <Plus className="h-3.5 w-3.5" />
                إضافة
              </button>
            </div>
            {hoveredQuickProdId && (() => {
              const hp = products.find((x) => x.id === hoveredQuickProdId);
              if (!hp) return null;
              return (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/90 px-2.5 py-1 text-[11px]">
                  <span className="font-bold text-slate-900 truncate">{hp.name}</span>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span className="font-extrabold text-amber-800">
                      سعر التكلفة: {formatOMR(Number(hp.costPrice) || 0)}
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="font-bold text-sky-700">
                      سعر البيع: {formatOMR(hp.price)}
                    </span>
                  </div>
                </div>
              );
            })()}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5 max-h-32 overflow-y-auto">
              {products.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  title={`${p.name} — سعر التكلفة: ${formatOMR(Number(p.costPrice) || 0)} | سعر البيع: ${formatOMR(p.price)}`}
                  onMouseEnter={() => setHoveredQuickProdId(p.id)}
                  onMouseLeave={() => setHoveredQuickProdId((prev) => (prev === p.id ? null : prev))}
                  onFocus={() => setHoveredQuickProdId(p.id)}
                  onClick={() => handleAddProductToInvoice(p.id)}
                  className="flex items-center justify-between gap-1.5 rounded-lg border border-sky-100 bg-white px-2 py-1 text-start hover:border-sky-400 hover:bg-sky-50/40 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-slate-900 truncate">{p.name}</p>
                    <p className="text-[10px] text-amber-700 font-semibold tabular-nums truncate">
                      التكلفة: {formatOMR(Number(p.costPrice) || 0)} · متوفر: {p.stockQty}
                    </p>
                  </div>
                  <span className="text-[11px] font-bold text-sky-700 tabular-nums shrink-0">
                    {formatOMR(p.price)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Line Items — Compact Grouped Grid */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <label className="text-[11px] font-bold text-slate-700">بنود الفاتورة</label>
            <div className="flex flex-wrap items-center gap-1.5">
              {linkedType !== 'none' && products.length > 0 && (
                <select
                  value={selectedProductId}
                  onChange={(e) => {
                    if (e.target.value) handleAddProductToInvoice(e.target.value);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] min-h-[30px] max-w-[240px]"
                >
                  <option value="">+ إضافة صنف من المتجر</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} (البيع: {formatOMR(p.price)} · التكلفة: {formatOMR(Number(p.costPrice) || 0)})
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={addItemRow}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 min-h-[30px]"
              >
                <Plus className="h-3 w-3" />
                إضافة بند
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 p-1.5 space-y-1.5">
            <div className="hidden sm:grid grid-cols-12 gap-1.5 px-1 text-[10px] font-bold text-slate-500">
              <span className="col-span-6">الصنف / البيان</span>
              <span className="col-span-2 text-center">الكمية</span>
              <span className="col-span-3">سعر الوحدة (ر.ع.)</span>
              <span className="col-span-1 text-end">حذف</span>
            </div>
            {items.map((row, idx) => {
              const matchedProd =
                (row.productId ? products.find((p) => p.id === row.productId) : undefined) ||
                products.find((p) => p.name.trim() === row.description.trim());
              const effectiveCost = Number(
                row.unitCost !== undefined && row.unitCost > 0
                  ? row.unitCost
                  : matchedProd?.costPrice || 0,
              );
              const isRowActive = hoveredSaleRowIdx === idx;
              return (
                <div
                  key={idx}
                  onMouseEnter={() => setHoveredSaleRowIdx(idx)}
                  onMouseLeave={() => setHoveredSaleRowIdx((prev) => (prev === idx ? null : prev))}
                  onFocus={() => setHoveredSaleRowIdx(idx)}
                  className="space-y-1 rounded-lg transition-colors"
                >
                  <div className="grid grid-cols-12 gap-1.5 items-center">
                    <div className="col-span-12 sm:col-span-6">
                      <SearchableEntitySelect
                        required
                        maxLength={160}
                        value={row.description}
                        onChange={(val) => {
                          const matched = products.find((p) => p.name === val);
                          if (matched) {
                            updateItemRow(idx, {
                              description: matched.name,
                              productId: matched.id,
                              unitPrice: matched.price,
                              unitCost: Number(matched.costPrice) || 0,
                            });
                          } else {
                            updateItemRow(idx, { description: val });
                          }
                        }}
                        options={productOptions}
                        placeholder="اختر الصنف من القائمة أو اكتب خدمة..."
                        emptyLabel="لا توجد أصناف مسجّلة في المتجر بعد"
                        inputClassName="rounded-lg py-1.5 text-sm font-semibold min-h-[40px]"
                        onSelectOption={(opt) => {
                          const prod = products.find((p) => p.id === opt.id);
                          if (prod) {
                            updateItemRow(idx, {
                              description: prod.name,
                              productId: prod.id,
                              unitPrice: prod.price,
                              unitCost: Number(prod.costPrice) || 0,
                            });
                          }
                        }}
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={row.qty}
                        onChange={(e) => updateItemRow(idx, { qty: Number(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-bold tabular-nums text-center min-h-[40px]"
                      />
                    </div>
                    <div className="col-span-5 sm:col-span-3">
                      <input
                        type="number"
                        min={0}
                        max={50000}
                        step={0.1}
                        value={row.unitPrice}
                        onChange={(e) => updateItemRow(idx, { unitPrice: Number(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-bold tabular-nums min-h-[40px]"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => removeItemRow(idx)}
                        disabled={items.length === 1}
                        aria-label="حذف البند"
                        className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-35"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  {row.description.trim() !== '' && (
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-xs transition-colors ${
                        isRowActive
                          ? 'bg-emerald-50 border border-emerald-300 text-emerald-950'
                          : 'bg-slate-50/90 border border-slate-200 text-slate-700'
                      }`}
                    >
                      <span className="font-bold text-slate-900 truncate max-w-[55%]">
                        الصنف: {matchedProd?.name || row.description}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 tabular-nums shrink-0">
                        <span className="rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 font-extrabold text-amber-900">
                          تكلفة الشراء: {formatOMR(effectiveCost)}
                        </span>
                        <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 font-bold text-emerald-900">
                          الكمية المتاحة: {matchedProd ? matchedProd.stockQty : 'خدمة / غير مخزني'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Grouped Discount, Tax, Payment Method, Treasury Account, Template, Status */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <div>
            <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
              الخصم (ر.ع.){!isOwner && maxDiscountPercent ? ` (≤${maxDiscountPercent}%)` : ''}
            </label>
            <input
              type="number"
              min={0}
              step={0.1}
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs tabular-nums min-h-[34px]"
            />
          </div>
          <div>
            <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">الضريبة %</label>
            <input
              type="number"
              min={0}
              max={30}
              step={1}
              value={taxPercent}
              onChange={(e) => setTaxPercent(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs tabular-nums min-h-[34px]"
            />
          </div>
          <div>
            <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">طريقة الدفع</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as InvoicePaymentMethod)}
              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] min-h-[34px]"
            >
              {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">حساب الإيداع</label>
            <select
              value={paymentAccount}
              onChange={(e) => setPaymentAccount(e.target.value as TreasuryAccount)}
              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] min-h-[34px]"
            >
              {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                <option key={acc} value={acc}>
                  {TREASURY_ACCOUNT_LABELS[acc].ar}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">تصميم الفاتورة</label>
            <select
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value as InvoiceTemplateId)}
              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] min-h-[34px]"
            >
              {INVOICE_TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.nameAr}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">حالة الفاتورة</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as InvoiceStatus)}
              className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] min-h-[34px]"
            >
              {Object.entries(INVOICE_STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Grouped Warranty & Notes */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <div className="sm:col-span-5">
            <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">
              فترة الضمان <span className="text-amber-700">({WARRANTY_CLAUSE})</span>
            </label>
            <div className="flex gap-1.5">
              <select
                value={WARRANTY_PRESETS.includes(warrantyPeriod) ? warrantyPeriod : 'custom'}
                onChange={(e) => {
                  if (e.target.value !== 'custom') setWarrantyPeriod(e.target.value);
                }}
                className="rounded-lg border border-slate-200 bg-slate-50/50 px-2 py-1.5 text-[11px] font-semibold min-h-[34px]"
              >
                {WARRANTY_PRESETS.map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
                <option value="custom">مخصص</option>
              </select>
              <input
                type="text"
                maxLength={100}
                value={warrantyPeriod}
                onChange={(e) => setWarrantyPeriod(e.target.value)}
                className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs min-h-[34px]"
              />
            </div>
          </div>

          <div className="sm:col-span-7">
            <label className="mb-0.5 block text-[10px] font-semibold text-slate-600">ملاحظات إضافية</label>
            <input
              type="text"
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs min-h-[34px]"
            />
          </div>
        </div>

        {/* Compact Side-by-Side Staff & Customer Signatures */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-slate-900 flex items-center gap-1">
                  <PenLine className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                  توقيع الفني / الموظف
                </p>
                <p className="text-[10px] text-slate-500 truncate">
                  {staffSignature ? `جاهز: ${staffSignedName || actorName}` : 'يُثبّت من الصلاحيات أو يدوياً'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFormSignPad((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 shrink-0"
              >
                <PenLine className="h-3 w-3" />
                {showFormSignPad ? 'إخفاء' : 'تغيير'}
              </button>
            </div>

            {staffSignature && !showFormSignPad && (
              <div className="flex items-center gap-2 rounded-lg border border-indigo-100 bg-white px-2.5 py-1">
                <SignatureImage
                  src={staffSignature}
                  alt="توقيع الفني"
                  className="block h-9 w-auto max-w-[140px] object-contain"
                />
                <span className="text-[11px] font-semibold text-slate-700 truncate">
                  {staffSignedName || actorName}
                </span>
              </div>
            )}

            {showFormSignPad && (
              <SignaturePadBox
                title="ارسم توقيع الفني / الموظف"
                nameLabel="اسم الفني أو الموظف"
                nameOptions={technicianNames}
                signerName={staffSignedName}
                onSignerNameChange={setStaffSignedName}
                onSignatureChange={setStaffSignature}
                accent="indigo"
              />
            )}
          </div>

          <div className="space-y-1.5 sm:border-r sm:border-slate-200 sm:pr-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-slate-900 flex items-center gap-1">
                  <PenLine className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  توقيع العميل (اختياري)
                </p>
                <p className="text-[10px] text-slate-500 truncate">
                  {formCustomerSignature
                    ? `باسم: ${formCustomerSignedName || customerName || 'العميل'}`
                    : linkedFormTicket?.customerSignature
                      ? `مُرفق من التذكرة ${linkedFormTicket.ticketCode}`
                      : 'التوقيع الآن أو من المعاينة'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!formCustomerSignedName.trim() && customerName.trim()) {
                    setFormCustomerSignedName(customerName.trim());
                  }
                  setShowFormCustomerSignPad((prev) => !prev);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 shrink-0"
              >
                <PenLine className="h-3 w-3" />
                {showFormCustomerSignPad
                  ? 'إخفاء'
                  : formCustomerSignature
                    ? 'تغيير'
                    : 'توقيع العميل'}
              </button>
            </div>

            {linkedFormTicket?.customerSignature && !formCustomerSignature && !showFormCustomerSignPad && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-[11px]">
                <SignatureImage
                  src={linkedFormTicket.customerSignature}
                  alt="توقيع العميل"
                  className="h-8 w-auto object-contain bg-white rounded border border-emerald-200 px-1"
                />
                <span className="font-bold text-emerald-800 flex items-center gap-1 truncate">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  مُرفق من {linkedFormTicket.ticketCode}
                </span>
              </div>
            )}

            {formCustomerSignature && !showFormCustomerSignPad && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-white px-2.5 py-1">
                <SignatureImage
                  src={formCustomerSignature}
                  alt="توقيع العميل"
                  className="block h-9 w-auto max-w-[140px] object-contain"
                />
                <span className="text-[11px] font-semibold text-emerald-800 truncate">
                  {formCustomerSignedName || customerName || 'العميل'}
                </span>
              </div>
            )}

            {showFormCustomerSignPad && (
              <SignaturePadBox
                title="ارسم توقيع العميل بالموافقة على الفاتورة"
                nameLabel="اسم العميل / المستلِم"
                namePlaceholder="اكتب اسم العميل الكامل"
                signerName={formCustomerSignedName}
                onSignerNameChange={setFormCustomerSignedName}
                onSignatureChange={setFormCustomerSignature}
                accent="emerald"
                placeholderText="وقّع هنا للموافقة"
              />
            )}
          </div>
        </div>

        {/* Totals & Submit (Green Professional Accent) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-emerald-100 pt-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            <span>
              المجموع الفرعي: <strong className="tabular-nums text-slate-900">{formatOMR(totals.subtotal)}</strong>
            </span>
            {totals.discount > 0 && (
              <span>
                الخصم: <strong className="tabular-nums text-rose-700">-{formatOMR(totals.discount)}</strong>
              </span>
            )}
            <span className="text-sm sm:text-base font-extrabold text-emerald-800">
              الإجمالي النهائي: <span className="tabular-nums">{formatOMR(totals.totalAmount)}</span>
            </span>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 min-h-[44px] shadow-xs disabled:opacity-60"
          >
            <Printer className="h-4 w-4" />
            {saving ? 'جاري الحفظ...' : editingInvoice ? 'حفظ التعديلات ومعاينة' : 'حفظ الفاتورة ومعاينة PDF'}
          </button>
        </div>
      </form>
      )}

      {/* Saved Invoices Directory — Compact Single-Line Table with Checkboxes & Excel Export */}
      {(() => {
        const selectedSalesRows = filteredInvoices.filter((inv) => selectedInvoiceIds.has(inv.id));
        const allSalesSelected =
          filteredInvoices.length > 0 && selectedSalesRows.length === filteredInvoices.length;
        const selectedSalesTotal = selectedSalesRows.reduce(
          (s, inv) => s + (Number(inv.totalAmount) || 0),
          0,
        );
        return (
          <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
            {selectedSalesRows.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50/90 border-b border-emerald-200 px-3.5 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 font-bold text-emerald-950">
                  <span>تم تحديد {selectedSalesRows.length} فاتورة</span>
                  <span className="text-emerald-700 tabular-nums">
                    الإجمالي المحدد: {formatOMR(selectedSalesTotal)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedInvoiceIds(new Set())}
                  className="rounded-md border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  إلغاء التحديد
                </button>
              </div>
            )}
            {filteredInvoices.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500">لا توجد فواتير محفوظة بعد.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start text-xs border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                    <tr>
                      <th className="py-2.5 px-2.5 w-9 text-center">
                        <input
                          type="checkbox"
                          checked={allSalesSelected}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedInvoiceIds(new Set(filteredInvoices.map((inv) => inv.id)));
                            } else {
                              setSelectedInvoiceIds(new Set());
                            }
                          }}
                          aria-label="تحديد جميع فواتير المبيعات"
                          className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                        />
                      </th>
                      <th className="py-2.5 px-2 text-start font-bold whitespace-nowrap">رقم الفاتورة</th>
                      <th className="hidden md:table-cell py-2.5 px-2 text-start font-bold whitespace-nowrap">التاريخ</th>
                      <th className="py-2.5 px-2 text-start font-bold">العميل</th>
                      <th className="hidden lg:table-cell py-2.5 px-2 text-start font-bold whitespace-nowrap">الدفع / الحساب</th>
                      <th className="hidden sm:table-cell py-2.5 px-2 text-start font-bold whitespace-nowrap">الحالة</th>
                      <th className="py-2.5 px-2 text-end font-bold whitespace-nowrap">الإجمالي</th>
                      <th className="py-2.5 px-2 text-center font-bold whitespace-nowrap">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredInvoices.map((inv) => {
                      const busy = busyId === inv.id;
                      const isChecked = selectedInvoiceIds.has(inv.id);
                      return (
                        <tr
                          key={inv.id}
                          onClick={() => {
                            if (canEditInvoices) {
                              setSahlSelectedInvoiceId(inv.id);
                              setSalesViewMode('sahl');
                            } else {
                              setPreviewInvoice(inv);
                            }
                          }}
                          title={canEditInvoices ? 'اضغط على الفاتورة لفتحها' : 'اضغط لمعاينة الفاتورة'}
                          className={`cursor-pointer transition-colors ${
                            isChecked ? 'bg-emerald-50/70' : 'hover:bg-emerald-50/45'
                          }`}
                        >
                          <td className="py-2 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {
                                setSelectedInvoiceIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(inv.id)) next.delete(inv.id);
                                  else next.add(inv.id);
                                  return next;
                                });
                              }}
                              aria-label={`تحديد الفاتورة ${inv.invoiceCode}`}
                              className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                            />
                          </td>
                          <td className="py-2 px-1.5 sm:px-2 font-mono font-extrabold text-emerald-800 whitespace-nowrap">
                            {inv.invoiceCode}
                          </td>
                          <td className="hidden md:table-cell py-2 px-2 text-slate-500 tabular-nums whitespace-nowrap">
                            {formatShortDate(inv.createdAt)}
                          </td>
                          <td className="py-2 px-1.5 sm:px-2 font-bold text-slate-900 max-w-[125px] sm:max-w-[200px] truncate">
                            {inv.customerName}
                          </td>
                          <td className="hidden lg:table-cell py-2 px-2 text-slate-600 whitespace-nowrap">
                            {PAYMENT_METHOD_LABELS[inv.paymentMethod]} ·{' '}
                            {TREASURY_ACCOUNT_LABELS[inv.paymentAccount || 'cash'].ar}
                          </td>
                          <td className="hidden sm:table-cell py-2 px-2 whitespace-nowrap">
                            <span
                              className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-bold ${STATUS_STYLE[inv.status]}`}
                            >
                              {INVOICE_STATUS_LABELS[inv.status]}
                            </span>
                          </td>
                          <td className="py-2 px-1.5 sm:px-2 text-end font-extrabold text-emerald-950 tabular-nums whitespace-nowrap">
                            {formatOMR(inv.totalAmount)}
                          </td>
                          <td className="py-2 px-1.5 sm:px-2.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-center gap-1">
                              {inv.status !== 'paid' && canEditInvoices && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleMarkStatus(inv, 'paid')}
                                  className="hidden sm:inline-block rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                                >
                                  سداد
                                </button>
                              )}
                              {allowViewSavedProfit && (
                                <button
                                  type="button"
                                  title="عرض ربح الفاتورة"
                                  onClick={() => setProfitPopupInvoice(inv)}
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-extrabold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                                >
                                  <TrendingUp className="h-3.5 w-3.5 text-amber-700" />
                                  <span>الربح</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  exportSalesInvoiceToExcel(inv);
                                  onNotify(`تم تصدير فاتورة البيع ${inv.invoiceCode} إلى Excel بالتصميم الرسمي`, 'success');
                                }}
                                title="تصدير الفاتورة المفصلة إلى Excel"
                                className="hidden sm:inline-flex rounded-md border border-emerald-200 bg-white p-1.5 text-emerald-700 hover:bg-emerald-50"
                              >
                                <FileSpreadsheet className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title="معاينة / طباعة PDF"
                                onClick={() => setPreviewInvoice(inv)}
                                className="rounded-md bg-emerald-600 p-1.5 text-white hover:bg-emerald-700"
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </button>
                              {(isOwner || canDeleteRecords) && (
                                confirmDeleteId === inv.id ? (
                                  <span className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => {
                                        setConfirmDeleteId(null);
                                        handleDeleteInvoice(inv);
                                      }}
                                      className="rounded-md bg-rose-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-rose-700 whitespace-nowrap"
                                    >
                                      تأكيد
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[11px] text-slate-600 hover:bg-slate-50"
                                    >
                                      إلغاء
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    title="حذف الفاتورة"
                                    disabled={busy}
                                    onClick={() => setConfirmDeleteId(inv.id)}
                                    className="rounded-md border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )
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
        );
      })()}
            </>
          )}
        </div>
      )}

      {/* PURCHASES SUB-TAB (فواتير المشتريات — شاشة شراء | جديد بنظام سهل + السجل باللون الأحمر الاحترافي) */}
      {activeSubTab === 'purchases' && canManagePurchases && (
        <div className="space-y-1.5">
          {/* Compact Mode Switcher Bar (Red Purchase Accent) */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-white border border-rose-200/90 border-r-4 border-r-rose-700 px-2.5 py-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Truck className="h-4 w-4 text-rose-700 shrink-0" />
              <div className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPurchaseViewMode('sahl')}
                  className={`rounded px-3 py-1 font-bold transition-colors ${
                    purchaseViewMode === 'sahl'
                      ? 'bg-rose-700 text-white shadow-xs'
                      : 'text-slate-700 hover:text-rose-800'
                  }`}
                >
                  شاشة الشراء السريعة (شراء | جديد)
                </button>
                <button
                  type="button"
                  onClick={() => setPurchaseViewMode('list')}
                  className={`rounded px-3 py-1 font-bold transition-colors ${
                    purchaseViewMode === 'list'
                      ? 'bg-rose-700 text-white shadow-xs'
                      : 'text-slate-700 hover:text-rose-800'
                  }`}
                >
                  سجل فواتير الشراء ({purchases.length})
                </button>
                {allowPurchaseReturns && (
                  <button
                    type="button"
                    onClick={() => setPurchaseViewMode('returns')}
                    className={`inline-flex items-center gap-1 rounded px-3 py-1 font-bold transition-colors ${
                      purchaseViewMode === 'returns'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-slate-700 hover:text-amber-800'
                    }`}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    مرتجع شراء ({returns.filter((r) => r.returnType === 'purchase').length})
                  </button>
                )}
              </div>
            </div>

            {purchaseViewMode === 'list' && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-52 sm:w-68">
                  <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="search"
                    value={purSearch}
                    onChange={(e) => setPurSearch(e.target.value)}
                    placeholder="بحث برقم الفاتورة أو المورد..."
                    className="w-full h-10 rounded-lg border border-slate-300 bg-slate-50/70 pr-9 pl-3 text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const checked = filteredPurchases.filter((p) => selectedPurchaseIds.has(p.id));
                    const target = checked.length > 0 ? checked : filteredPurchases;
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
                      fileName: `purchase-invoices-${new Date().toISOString().slice(0, 10)}.xlsx`,
                      sheetName: 'سجل المشتريات',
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
                      checked.length > 0
                        ? `تم تصدير ${checked.length} فاتورة شراء محددة إلى Excel`
                        : `تم تصدير ${target.length} فاتورة شراء إلى Excel`,
                      'success',
                    );
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 min-h-[40px] text-xs font-bold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap transition-colors"
                >
                  <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                  {(() => {
                    const selCount = filteredPurchases.filter((p) => selectedPurchaseIds.has(p.id)).length;
                    return selCount > 0 ? `تصدير المحدد (${selCount}) Excel` : 'تصدير Excel';
                  })()}
                </button>
                {onRecordPurchase && (
                  <button
                    type="button"
                    onClick={() => {
                      setSahlSelectedPurchaseId(null);
                      setPurchaseViewMode('sahl');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3.5 py-2 min-h-[40px] text-xs font-bold text-white hover:bg-rose-800 whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4" />
                    فاتورة شراء جديدة
                  </button>
                )}
              </div>
            )}
          </div>

          {purchaseViewMode === 'sahl' && (
            <SahlPurchaseScreen
              purchases={purchases}
              products={products}
              customCategories={customCategories}
              suppliers={suppliers}
              actorId={actorId}
              actorName={actorName}
              approvedStaffSignature={approvedStaffSignature}
              isOwner={isOwner}
              granularPermissions={granularPermissions}
              canDelete={isOwner || canDeleteRecords}
              initialPurchaseId={sahlSelectedPurchaseId}
              onAddStoreCategory={onAddStoreCategory}
              onSaveProduct={onSaveProduct}
              onRecordPurchase={onRecordPurchase}
              onUpdatePurchase={onUpdatePurchase}
              onDeletePurchase={onDeletePurchase}
              onNotify={onNotify}
            />
          )}

          {purchaseViewMode === 'returns' && allowPurchaseReturns && (
            <div className="space-y-2.5 rounded-xl border border-amber-200 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-100 pb-2">
                <h3 className="text-sm font-extrabold text-amber-950 flex items-center gap-1.5">
                  <RotateCcw className="h-4 w-4 text-amber-600" />
                  مرتجعات المشتريات ({purchaseReturns.length})
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="search"
                    value={retSearch}
                    onChange={(e) => setRetSearch(e.target.value)}
                    placeholder="بحث في مرتجعات الشراء..."
                    className="h-8 w-44 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs focus:border-amber-500 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const chosen = purchaseReturns.filter((r) => selectedReturnIds.has(r.id));
                      const target = chosen.length > 0 ? chosen : purchaseReturns;
                      if (target.length === 0) return onNotify('لا توجد مرتجعات شراء للتصدير.', 'warning');
                      exportTableToExcel({
                        fileName: `purchase-returns-${new Date().toISOString().slice(0, 10)}.xlsx`,
                        sheetName: 'مرتجعات الشراء',
                        headers: ['الكود', 'التاريخ', 'المورد', 'الصنف', 'الكمية', 'سعر الوحدة', 'الإجمالي', 'الحساب', 'السبب'],
                        rows: target.map((r) => [
                          r.returnCode,
                          formatShortDate(r.createdAt),
                          r.partyName,
                          r.itemName,
                          r.qty,
                          r.unitPrice,
                          r.totalAmount,
                          TREASURY_ACCOUNT_LABELS[r.paymentAccount]?.ar || r.paymentAccount,
                          r.reason || '',
                        ]),
                      });
                      onNotify(`تم تصدير ${target.length} مرتجع شراء إلى Excel`, 'success');
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    تصدير Excel
                  </button>
                </div>
              </div>

              {onRecordReturn && (
                <div className="grid grid-cols-12 gap-1.5 rounded-lg border border-amber-200/80 bg-amber-50/40 p-2 text-xs">
                  <div className="col-span-12 sm:col-span-3">
                    <SearchableEntitySelect
                      placeholder="اسم المورد *"
                      emptyLabel="لا يوجد موردون"
                      value={retParty}
                      onChange={setRetParty}
                      options={supplierOptions}
                      inputClassName="rounded-lg py-1.5 text-xs min-h-[34px]"
                    />
                  </div>
                  <div className="col-span-12 sm:col-span-3">
                    <SearchableEntitySelect
                      placeholder="الصنف المرتجع *"
                      emptyLabel="لا توجد أصناف"
                      value={retItemName}
                      onChange={(val) => {
                        setRetItemName(val);
                        setRetProductId('');
                      }}
                      options={purchaseProductOptions}
                      inputClassName="rounded-lg py-1.5 text-xs min-h-[34px]"
                      onSelectOption={(opt) => {
                        const prod = products.find((p) => p.id === opt.id);
                        if (prod) {
                          setRetProductId(prod.id);
                          setRetItemName(prod.name);
                          setRetPrice(String(prod.costPrice || prod.price || 0));
                        }
                      }}
                    />
                  </div>
                  <input
                    type="number"
                    min="1"
                    value={retQty}
                    onChange={(e) => setRetQty(e.target.value)}
                    placeholder="الكمية"
                    className="col-span-4 sm:col-span-1 h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-center font-bold"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    value={retPrice}
                    onChange={(e) => setRetPrice(e.target.value)}
                    placeholder="التكلفة"
                    className="col-span-4 sm:col-span-1 h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-center font-bold"
                  />
                  <select
                    value={retAccount}
                    onChange={(e) => setRetAccount(e.target.value as TreasuryAccount)}
                    className="col-span-4 sm:col-span-2 h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold"
                  >
                    {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                      <option key={acc} value={acc}>
                        {TREASURY_ACCOUNT_LABELS[acc].ar}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={savingReturn}
                    onClick={() => handleSaveInlineReturn('purchase')}
                    className="col-span-12 sm:col-span-2 h-[34px] rounded-lg bg-amber-600 px-3 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {savingReturn ? 'جارٍ الحفظ...' : '+ تسجيل مرتجع شراء'}
                  </button>
                  <input
                    type="text"
                    value={retReason}
                    onChange={(e) => setRetReason(e.target.value)}
                    placeholder="سبب مرتجع الشراء (اختياري)..."
                    className="col-span-12 h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs"
                  />
                </div>
              )}

              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="p-2 w-8 text-center">
                        <input
                          type="checkbox"
                          checked={purchaseReturns.length > 0 && purchaseReturns.every((r) => selectedReturnIds.has(r.id))}
                          onChange={(e) => {
                            if (e.target.checked) setSelectedReturnIds(new Set(purchaseReturns.map((r) => r.id)));
                            else setSelectedReturnIds(new Set());
                          }}
                        />
                      </th>
                      <th className="p-2 text-right">الكود</th>
                      <th className="p-2 text-right">التاريخ</th>
                      <th className="p-2 text-right">المورد</th>
                      <th className="p-2 text-right">الصنف</th>
                      <th className="p-2 text-center">الكمية</th>
                      <th className="p-2 text-center">الإجمالي</th>
                      <th className="p-2 text-center">الحساب</th>
                      {(isOwner || canDeleteRecords) && onDeleteReturn && <th className="p-2 text-center">حذف</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {purchaseReturns.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="p-6 text-center text-slate-400">
                          لا توجد مرتجعات مشتريات مسجلة.
                        </td>
                      </tr>
                    ) : (
                      purchaseReturns.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50/70">
                          <td className="p-2 text-center">
                            <input
                              type="checkbox"
                              checked={selectedReturnIds.has(r.id)}
                              onChange={() =>
                                setSelectedReturnIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(r.id)) next.delete(r.id);
                                  else next.add(r.id);
                                  return next;
                                })
                              }
                            />
                          </td>
                          <td className="p-2 font-mono font-bold text-amber-800">{r.returnCode}</td>
                          <td className="p-2 text-slate-500">{formatShortDate(r.createdAt)}</td>
                          <td className="p-2 font-bold text-slate-800">{r.partyName}</td>
                          <td className="p-2 text-slate-700">{r.itemName}</td>
                          <td className="p-2 text-center font-mono font-bold">{r.qty}</td>
                          <td className="p-2 text-center font-mono font-extrabold text-emerald-700">{formatOMR(r.totalAmount)}</td>
                          <td className="p-2 text-center text-slate-600">{TREASURY_ACCOUNT_LABELS[r.paymentAccount]?.ar}</td>
                          {(isOwner || canDeleteRecords) && onDeleteReturn && (
                            <td className="p-2 text-center">
                              <button
                                type="button"
                                onClick={() => onDeleteReturn(r.id)}
                                className="rounded p-1 text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {purchaseViewMode === 'list' && (
            <>
          {/* Purchases Totals Summary Strip — Compact (Admin / viewFinancialTotals + showSummaries only) */}
          {allowSummaries && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
                <p className="text-[10px] font-semibold text-slate-500">عدد الفواتير</p>
                <p className="mt-0.5 text-sm font-extrabold text-slate-900 tabular-nums">
                  {purchasesSummary.count}
                </p>
              </div>
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/40 px-2.5 py-2">
                <p className="text-[10px] font-semibold text-indigo-700">إجمالي المشتريات</p>
                <p className="mt-0.5 text-sm font-extrabold text-indigo-950 tabular-nums">
                  {formatOMR(purchasesSummary.total)}
                </p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 px-2.5 py-2">
                <p className="text-[10px] font-semibold text-emerald-700">إجمالي المدفوع</p>
                <p className="mt-0.5 text-sm font-extrabold text-emerald-900 tabular-nums">
                  {formatOMR(purchasesSummary.paid)}
                </p>
              </div>
              <div className="rounded-lg border border-rose-200 bg-rose-50/40 px-2.5 py-2">
                <p className="text-[10px] font-semibold text-rose-700">المتبقي للموردين</p>
                <p className="mt-0.5 text-sm font-extrabold text-rose-800 tabular-nums">
                  {formatOMR(purchasesSummary.remaining)}
                </p>
              </div>
            </div>
          )}

          {/* Purchase Invoice Create / Edit Form with Automatic VAT Calculation */}
          {showPurchaseForm && (onRecordPurchase || onUpdatePurchase) && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const validItems = purItems
                  .filter((it) => it.name.trim() && it.qty > 0)
                  .map((it) => ({
                    ...(it.productId ? { productId: it.productId } : {}),
                    name: it.name.trim().slice(0, 140),
                    qty: Math.max(1, Number(it.qty) || 1),
                    unitCost: Math.max(0, Number(it.unitCost) || 0),
                  }));
                if ((!purSupplierId && !purSupplierName.trim()) || validItems.length === 0) {
                  onNotify('اختر المورد وأضف صنفاً واحداً على الأقل في فاتورة الشراء.', 'warning');
                  return;
                }
                const supObj = suppliers.find((s) => s.id === purSupplierId);

                // If user entered only Total Paid Amount with 0 unitCost on single item, distribute it
                const finalItems = validItems.map((it) => ({ ...it }));
                if (
                  purItemsSum === 0 &&
                  purCalc.paidInput !== null &&
                  purCalc.paidInput > 0 &&
                  finalItems.length === 1
                ) {
                  finalItems[0].unitCost = Number((purCalc.paidInput / finalItems[0].qty).toFixed(3));
                }

                const total = purCalc.totalAmount;
                const paid =
                  purPaidAmount.trim() === '' ? total : Math.max(0, Number(purPaidAmount) || 0);

                setSavingPurchase(true);
                try {
                  if (editingPurchase && onUpdatePurchase) {
                    await onUpdatePurchase(
                      editingPurchase.id,
                      {
                        supplierId: supObj?.id || purSupplierId || '',
                        supplierName: supObj?.name || purSupplierName.trim(),
                        supplierPhone: supObj?.phone || editingPurchase.supplierPhone || '',
                        items: finalItems,
                        subtotal: purCalc.subtotal,
                        taxPercent: purCalc.taxPercent,
                        taxAmount: purCalc.taxAmount,
                        totalAmount: total,
                        paidAmount: paid,
                        paymentAccount: purAccount,
                        notes: purNotes.trim().slice(0, 300),
                      },
                      editingPurchase,
                    );
                  } else if (onRecordPurchase) {
                    await onRecordPurchase({
                      purchaseCode: generateCode('PUR'),
                      supplierId: supObj?.id || '',
                      supplierName: supObj?.name || purSupplierName.trim(),
                      supplierPhone: supObj?.phone || '',
                      items: finalItems,
                      subtotal: purCalc.subtotal,
                      taxPercent: purCalc.taxPercent,
                      taxAmount: purCalc.taxAmount,
                      totalAmount: total,
                      paidAmount: paid,
                      paymentAccount: purAccount,
                      notes: purNotes.trim().slice(0, 300),
                      createdBy: actorId,
                      createdByName: actorName,
                    });
                  }
                  resetPurchaseForm();
                  setShowPurchaseForm(false);
                } catch (err) {
                  onNotify('تعذّر حفظ فاتورة الشراء، تحقق من الصلاحيات والاتصال.', 'error');
                  console.error('Save purchase error:', err);
                } finally {
                  setSavingPurchase(false);
                }
              }}
              className={`rounded-xl border p-3 space-y-2.5 text-[13px] ${
                editingPurchase
                  ? 'border-amber-300 bg-amber-50/40'
                  : 'border-indigo-200 bg-indigo-50/40'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-indigo-200/60">
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-bold text-indigo-950">
                    {editingPurchase
                      ? `تعديل فاتورة الشراء ${editingPurchase.purchaseCode}`
                      : 'تسجيل فاتورة شراء جديدة (تحديث المخزون ورصيد المورد والخزينة تلقائياً)'}
                  </h4>
                  {editingPurchase && (
                    <button
                      type="button"
                      onClick={() => {
                        resetPurchaseForm();
                        setShowPurchaseForm(false);
                      }}
                      className="rounded-md border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-bold text-amber-800 hover:bg-amber-50"
                    >
                      إلغاء التعديل
                    </button>
                  )}
                </div>
                <span className="rounded-lg bg-indigo-700 text-white px-2.5 py-0.5 text-[11px] font-bold tabular-nums">
                  الإجمالي النهائي: {formatOMR(purTotal)}
                </span>
              </div>

              {/* Grouped Supplier + Account + Paid + VAT % + Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <SearchableEntitySelect
                  required
                  className="sm:col-span-4"
                  placeholder="اختر اسم المورد من القائمة *"
                  emptyLabel="لا يوجد موردون مسجّلون بعد"
                  value={purSupplierName}
                  onChange={(val) => {
                    setPurSupplierName(val);
                    const matched = suppliers.find((s) => s.name === val);
                    setPurSupplierId(matched?.id || '');
                  }}
                  options={supplierOptions}
                  inputClassName="rounded-lg py-1.5 text-xs min-h-[34px]"
                  onSelectOption={(opt) => {
                    setPurSupplierId(opt.id);
                    setPurSupplierName(opt.label);
                  }}
                />
                <select
                  value={purAccount}
                  onChange={(e) => setPurAccount(e.target.value as TreasuryAccount)}
                  className="sm:col-span-3 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs min-h-[34px]"
                >
                  {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
                    <option key={acc} value={acc}>
                      السداد من: {TREASURY_ACCOUNT_LABELS[acc].ar}
                    </option>
                  ))}
                </select>
                <div className="sm:col-span-2 relative">
                  <input
                    type="number"
                    step="0.001"
                    min={0}
                    placeholder={`إجمالي المدفوع (${purTotal.toFixed(3)})`}
                    value={purPaidAmount}
                    onChange={(e) => setPurPaidAmount(e.target.value)}
                    className="w-full rounded-lg border border-emerald-300 bg-white px-2 py-1.5 text-xs font-bold text-emerald-900 tabular-nums min-h-[34px] focus:border-emerald-500"
                  />
                </div>
                <div className="sm:col-span-1 flex items-center gap-1">
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={50}
                    title="نسبة ضريبة القيمة المضافة (%)"
                    placeholder="ضريبة %"
                    value={purTaxPercent}
                    onChange={(e) => setPurTaxPercent(e.target.value)}
                    className="w-full rounded-lg border border-amber-300 bg-white px-1.5 py-1.5 text-xs font-bold text-center text-amber-900 tabular-nums min-h-[34px]"
                  />
                </div>
                <input
                  type="text"
                  placeholder="ملاحظات"
                  value={purNotes}
                  onChange={(e) => setPurNotes(e.target.value)}
                  className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs min-h-[34px]"
                />
              </div>

              {/* VAT Mode & Automatic VAT Breakdown from Total Paid Amount */}
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-amber-950 text-[11px]">
                      طريقة حساب ضريبة القيمة المضافة (VAT {purCalc.taxPercent}%):
                    </span>
                    <button
                      type="button"
                      onClick={() => setPurVatMode('inclusive')}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-bold border transition-colors ${
                        purVatMode === 'inclusive'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white text-amber-900 border-amber-200 hover:bg-amber-100'
                      }`}
                    >
                      شامل الضريبة (حساب من الإجمالي المدفوع)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPurVatMode('exclusive')}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-bold border transition-colors ${
                        purVatMode === 'exclusive'
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white text-amber-900 border-amber-200 hover:bg-amber-100'
                      }`}
                    >
                      إضافة الضريبة فوق أسعار الأصناف
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    {['0', '5'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setPurTaxPercent(preset)}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold border tabular-nums ${
                          purTaxPercent === preset
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {preset}%
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-amber-200/70">
                  <div className="rounded-lg bg-white/90 border border-amber-200/60 px-2.5 py-1.5 flex items-center justify-between">
                    <span className="text-[11px] text-slate-600">صافي المبلغ قبل الضريبة:</span>
                    <strong className="text-xs font-extrabold text-slate-900 tabular-nums">
                      {formatOMR(
                        purCalc.paidInput !== null && purCalc.paidInput > 0 && purVatMode === 'inclusive'
                          ? purCalc.paidNet
                          : purCalc.subtotal,
                      )}
                    </strong>
                  </div>
                  <div className="rounded-lg bg-white/90 border border-amber-300 px-2.5 py-1.5 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-amber-800">
                      قيمة الضريبة المضافة ({purCalc.taxPercent}%):
                    </span>
                    <strong className="text-xs font-extrabold text-amber-800 tabular-nums">
                      {formatOMR(
                        purCalc.paidInput !== null && purCalc.paidInput > 0 && purVatMode === 'inclusive'
                          ? purCalc.paidVat
                          : purCalc.taxAmount,
                      )}
                    </strong>
                  </div>
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-emerald-800">
                      {purCalc.paidInput !== null && purCalc.paidInput > 0
                        ? 'إجمالي المبلغ المدفوع:'
                        : 'إجمالي الفاتورة:'}
                    </span>
                    <strong className="text-xs font-extrabold text-emerald-900 tabular-nums">
                      {formatOMR(
                        purCalc.paidInput !== null && purCalc.paidInput > 0
                          ? purCalc.paidInput
                          : purCalc.totalAmount,
                      )}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Grouped Purchase Line Items */}
              <div className="rounded-lg border border-indigo-200/70 bg-white/70 p-1.5 space-y-1.5">
                <div className="hidden sm:grid grid-cols-12 gap-1.5 px-1 text-[10px] font-bold text-indigo-800/80">
                  <span className="col-span-7">الصنف المشتَرى</span>
                  <span className="col-span-2 text-center">الكمية</span>
                  <span className="col-span-2">سعر الشراء</span>
                  <span className="col-span-1 text-end">حذف</span>
                </div>
                {purItems.map((it, idx) => {
                  const matchedProd =
                    (it.productId ? products.find((p) => p.id === it.productId) : undefined) ||
                    products.find((p) => p.name.trim() === it.name.trim());
                  return (
                    <div key={idx} className="space-y-1">
                      <div className="grid grid-cols-12 gap-1.5 items-center">
                        <SearchableEntitySelect
                          className="col-span-12 sm:col-span-7"
                          placeholder="اختر الصنف المشتَرى من قائمة الأصناف..."
                          emptyLabel="لا توجد أصناف مسجّلة بعد"
                          value={it.name}
                          inputClassName="rounded-lg py-1 text-xs min-h-[34px]"
                          onChange={(val) => {
                            const matched = products.find((p) => p.name === val);
                            const autoCost = matched
                              ? Number(matched.costPrice) > 0
                                ? Number(matched.costPrice)
                                : Number(matched.price) || 0
                              : null;
                            setPurItems((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      name: val,
                                      productId: matched?.id || '',
                                      ...(autoCost !== null ? { unitCost: autoCost } : {}),
                                    }
                                  : row,
                              ),
                            );
                          }}
                          options={purchaseProductOptions}
                          onSelectOption={(opt) => {
                            const prod = products.find((p) => p.id === opt.id);
                            const fetchedPrice = prod
                              ? Number(prod.costPrice) > 0
                                ? Number(prod.costPrice)
                                : Number(prod.price) || 0
                              : it.unitCost;
                            setPurItems((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      productId: prod?.id || '',
                                      name: prod ? prod.name : opt.label,
                                      unitCost: fetchedPrice,
                                    }
                                  : row,
                              ),
                            );
                          }}
                        />
                        <input
                          type="number"
                          min={1}
                          placeholder="الكمية"
                          value={it.qty}
                          onChange={(e) =>
                            setPurItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, qty: Math.max(1, Number(e.target.value) || 1) } : row,
                              ),
                            )
                          }
                          className="col-span-5 sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-center tabular-nums min-h-[34px]"
                        />
                        <input
                          type="number"
                          step="0.001"
                          min={0}
                          placeholder="سعر الشراء"
                          value={it.unitCost}
                          onChange={(e) =>
                            setPurItems((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, unitCost: Math.max(0, Number(e.target.value) || 0) }
                                  : row,
                              ),
                            )
                          }
                          className="col-span-5 sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs tabular-nums min-h-[34px]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setPurItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev))
                          }
                          className="col-span-2 sm:col-span-1 flex h-8 items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {matchedProd && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-indigo-50/70 border border-indigo-200/60 px-2 py-1 text-[10px] text-indigo-950 tabular-nums">
                          <span className="font-bold truncate">
                            {matchedProd.name} (متوفر: {matchedProd.stockQty})
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setPurItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, unitCost: Number(matchedProd.costPrice) || 0 }
                                      : row,
                                  ),
                                )
                              }
                              className="rounded bg-white border border-amber-300 px-1.5 py-0.5 font-bold text-amber-800 hover:bg-amber-50"
                            >
                              التكلفة المسجلة: {formatOMR(Number(matchedProd.costPrice) || 0)}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPurItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, unitCost: Number(matchedProd.price) || 0 }
                                      : row,
                                  ),
                                )
                              }
                              className="rounded bg-white border border-sky-200 px-1.5 py-0.5 font-bold text-sky-800 hover:bg-sky-50"
                            >
                              سعر البيع: {formatOMR(matchedProd.price)}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() =>
                    setPurItems((prev) => [...prev, { productId: '', name: '', qty: 1, unitCost: 0 }])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50 min-h-[34px]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  إضافة صنف آخر
                </button>
                <button
                  type="submit"
                  disabled={savingPurchase}
                  className={`rounded-lg px-4 py-1.5 text-xs font-bold text-white disabled:opacity-60 min-h-[36px] ${
                    editingPurchase
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-indigo-700 hover:bg-indigo-800'
                  }`}
                >
                  {savingPurchase
                    ? 'جاري الحفظ...'
                    : editingPurchase
                      ? 'حفظ تعديلات فاتورة الشراء'
                      : 'حفظ فاتورة الشراء وتحديث المخزون'}
                </button>
              </div>
            </form>
          )}

          {/* Purchase Invoices List — Compact Single-Line Table without Item Details */}
          {(() => {
            const selectedPurchaseRows = filteredPurchases.filter((p) => selectedPurchaseIds.has(p.id));
            const allPurchasesSelected =
              filteredPurchases.length > 0 && selectedPurchaseRows.length === filteredPurchases.length;
            const selectedPurchasesTotal = selectedPurchaseRows.reduce(
              (s, p) => s + (Number(p.totalAmount) || 0),
              0,
            );
            return (
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                {selectedPurchaseRows.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-rose-50/90 border-b border-rose-200 px-3.5 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2 font-bold text-rose-950">
                      <span>تم تحديد {selectedPurchaseRows.length} فاتورة شراء</span>
                      <span className="text-rose-700 tabular-nums">
                        الإجمالي المحدد: {formatOMR(selectedPurchasesTotal)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedPurchaseIds(new Set())}
                      className="rounded-md border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-800 hover:bg-rose-100"
                    >
                      إلغاء التحديد
                    </button>
                  </div>
                )}
                {filteredPurchases.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">
                    {purSearch ? 'لا توجد فواتير شراء مطابقة للبحث.' : 'لا توجد فواتير شراء مسجلة بعد.'}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-start text-xs border-collapse">
                      <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600">
                        <tr>
                          <th className="py-2.5 px-2.5 w-9 text-center">
                            <input
                              type="checkbox"
                              checked={allPurchasesSelected}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedPurchaseIds(new Set(filteredPurchases.map((p) => p.id)));
                                } else {
                                  setSelectedPurchaseIds(new Set());
                                }
                              }}
                              aria-label="تحديد جميع فواتير الشراء"
                              className="h-4 w-4 rounded accent-rose-700 cursor-pointer"
                            />
                          </th>
                          <th className="py-2.5 px-2 text-start font-bold whitespace-nowrap">رقم الفاتورة</th>
                          <th className="py-2.5 px-2 text-start font-bold whitespace-nowrap">التاريخ</th>
                          <th className="py-2.5 px-2 text-start font-bold">المورد</th>
                          <th className="py-2.5 px-2 text-start font-bold whitespace-nowrap">حساب السداد</th>
                          <th className="py-2.5 px-2 text-end font-bold whitespace-nowrap">الإجمالي</th>
                          <th className="py-2.5 px-2 text-end font-bold whitespace-nowrap">المدفوع</th>
                          <th className="py-2.5 px-2 text-end font-bold whitespace-nowrap">المتبقي</th>
                          <th className="py-2.5 px-2.5 text-center font-bold whitespace-nowrap">إجراءات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredPurchases.map((p) => {
                          const remaining = Math.max(0, (Number(p.totalAmount) || 0) - (Number(p.paidAmount) || 0));
                          const isChecked = selectedPurchaseIds.has(p.id);
                          return (
                            <tr
                              key={p.id}
                              onClick={() => {
                                setSahlSelectedPurchaseId(p.id);
                                setPurchaseViewMode('sahl');
                              }}
                              title="اضغط على فاتورة الشراء لفتحها"
                              className={`cursor-pointer transition-colors ${
                                isChecked ? 'bg-rose-50/70' : 'hover:bg-rose-50/45'
                              }`}
                            >
                              <td className="py-2 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => {
                                    setSelectedPurchaseIds((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(p.id)) next.delete(p.id);
                                      else next.add(p.id);
                                      return next;
                                    });
                                  }}
                                  aria-label={`تحديد فاتورة الشراء ${p.purchaseCode}`}
                                  className="h-4 w-4 rounded accent-rose-700 cursor-pointer"
                                />
                              </td>
                              <td className="py-2 px-2 font-mono font-extrabold text-rose-800 whitespace-nowrap">
                                {p.purchaseCode}
                              </td>
                              <td className="py-2 px-2 text-slate-500 tabular-nums whitespace-nowrap">
                                {formatShortDate(p.createdAt)}
                              </td>
                              <td className="py-2 px-2 font-bold text-slate-900 max-w-[200px] truncate">
                                {p.supplierName}
                              </td>
                              <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                                {TREASURY_ACCOUNT_LABELS[p.paymentAccount || 'cash'].ar}
                              </td>
                              <td className="py-2 px-2 text-end font-extrabold text-slate-900 tabular-nums whitespace-nowrap">
                                {formatOMR(p.totalAmount)}
                              </td>
                              <td className="py-2 px-2 text-end font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                                {formatOMR(p.paidAmount)}
                              </td>
                              <td
                                className={`py-2 px-2 text-end font-bold tabular-nums whitespace-nowrap ${
                                  remaining > 0.001 ? 'text-rose-700' : 'text-slate-400'
                                }`}
                              >
                                {remaining > 0.001 ? formatOMR(remaining) : '—'}
                              </td>
                              <td className="py-2 px-2.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                <div className="flex items-center justify-center gap-1">
                                  {(isOwner || canDeleteRecords) && onDeletePurchase && (
                                    confirmDeletePurId === p.id ? (
                                      <span className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setConfirmDeletePurId(null);
                                            onDeletePurchase(p.id);
                                          }}
                                          className="rounded-md bg-rose-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-700"
                                        >
                                          تأكيد
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeletePurId(null)}
                                          className="rounded-md border border-slate-200 px-1.5 py-1 text-[10px] text-slate-600"
                                        >
                                          إلغاء
                                        </button>
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        title="حذف فاتورة الشراء"
                                        onClick={() => setConfirmDeletePurId(p.id)}
                                        className="rounded-md border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )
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
            );
          })()}
            </>
          )}
        </div>
      )}

      <InvoicePreviewModal
        invoice={activePreviewInvoice}
        linkedTicket={linkedPreviewTicket}
        viewerRole="admin"
        actorName={actorName}
        approvedStaffSignature={approvedStaffSignature}
        technicianNames={technicianNames}
        canEditInvoices={canEditInvoices}
        maxPrintCount={isOwner ? undefined : maxPrintCount}
        onStaffSign={handleStaffSignInvoice}
        onCustomerSign={canEditInvoices ? handleCustomerSignInvoice : undefined}
        onRecordPrint={handleRecordPrint}
        onChangeTemplate={handleChangeTemplate}
        onOpenEdit={(inv) => {
          setPreviewInvoice(null);
          handleOpenInvoiceForEdit(inv);
        }}
        onToast={onNotify}
        onClose={() => setPreviewInvoice(null)}
      />

      {/* On-Demand Saved Invoice Profit Popup Modal */}
      {profitPopupInvoice && allowViewSavedProfit && (() => {
        const inv = profitPopupInvoice;
        const rowsWithCost = (inv.items || []).map((it) => {
          const qty = Number(it.qty) || 0;
          const unitSale = Number(it.unitPrice) || 0;
          let unitCost = Number(it.unitCost) || 0;
          if (unitCost <= 0) {
            const matchedProd =
              (it.productId ? products.find((p) => p.id === it.productId) : undefined) ||
              products.find(
                (p) => p.name.trim().toLowerCase() === (it.description || '').trim().toLowerCase(),
              );
            if (matchedProd) {
              unitCost = Number(matchedProd.costPrice) || 0;
            }
          }
          const lineSale = qty * unitSale;
          const lineCost = qty * unitCost;
          return {
            description: it.description,
            qty,
            lineSale,
            lineCost,
            lineProfit: lineSale - lineCost,
          };
        });
        const computedItemsCost = rowsWithCost.reduce((sum, r) => sum + r.lineCost, 0);
        const totalCost =
          Number(inv.costTotal) > 0 ? Number(inv.costTotal) : computedItemsCost;
        const netSale = Math.max(
          0,
          (Number(inv.totalAmount) || 0) - (Number(inv.taxAmount) || 0),
        );
        const netProfit = netSale - totalCost;
        const marginPct = netSale > 0 ? (netProfit / netSale) * 100 : 0;

        return (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-3"
            onClick={() => setProfitPopupInvoice(null)}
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
                      ربح الفاتورة {inv.invoiceCode}
                    </h3>
                    <p className="text-[11px] font-semibold text-amber-800 truncate">
                      {inv.customerName} · {formatShortDate(inv.createdAt)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setProfitPopupInvoice(null)}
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

                {rowsWithCost.length > 0 && (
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
                        {rowsWithCost.map((r, idx) => (
                          <tr key={idx}>
                            <td className="py-1.5 px-2 font-bold text-slate-900 max-w-[170px] truncate">
                              {r.description}
                            </td>
                            <td className="py-1.5 px-1.5 text-center font-semibold text-slate-700">
                              {r.qty}
                            </td>
                            <td className="py-1.5 px-1.5 text-end text-amber-800">
                              {formatOMR(r.lineCost)}
                            </td>
                            <td className="py-1.5 px-1.5 text-end text-slate-800">
                              {formatOMR(r.lineSale)}
                            </td>
                            <td
                              className={`py-1.5 px-2 text-end font-extrabold ${
                                r.lineProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {formatOMR(r.lineProfit)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {((Number(inv.discount) || 0) > 0 || (Number(inv.taxAmount) || 0) > 0) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-600 tabular-nums">
                    {(Number(inv.discount) || 0) > 0 && (
                      <span>الخصم: {formatOMR(Number(inv.discount) || 0)}</span>
                    )}
                    {(Number(inv.taxAmount) || 0) > 0 && (
                      <span>الضريبة (مستبعدة من الربح): {formatOMR(Number(inv.taxAmount) || 0)}</span>
                    )}
                  </div>
                )}
              </div>

              <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5 flex justify-end">
                <button
                  type="button"
                  onClick={() => setProfitPopupInvoice(null)}
                  className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-extrabold text-white hover:bg-slate-800"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
