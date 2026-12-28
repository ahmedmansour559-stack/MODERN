import React, { useEffect, useMemo, useState } from 'react';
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
  Pencil,
  PenLine,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Trash2,
  Truck,
  User as UserIcon,
  Wrench,
} from 'lucide-react';
import {
  INVOICE_WARRANTY_CLAUSE,
  InvoicePreviewModal,
} from './InvoicePreviewModal';
import { SignatureImage } from './SignatureImage';
import { SignaturePadBox, type SignaturePayload } from './SignaturePadBox';
import { SearchableEntitySelect, type EntityOption } from './SearchableEntitySelect';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { smartMatch } from '../lib/smartSearch';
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
  customersLedger?: CustomerLedger[];
  suppliers?: Supplier[];
  purchases?: PurchaseRecord[];
  technicians: Technician[];
  actorId: string;
  actorName: string;
  isOwner: boolean;
  canViewTotals?: boolean;
  showSummaries?: boolean;
  approvedStaffSignature?: string;
  maxDiscountPercent?: number;
  allowedDiscountCustomer?: string;
  maxPrintCount?: number;
  canEditInvoices: boolean;
  canManageSalesInvoices?: boolean;
  canManagePurchases?: boolean;
  canDeleteRecords?: boolean;
  initialEditInvoiceId?: string | null;
  onClearInitialEdit?: () => void;
  onRecordPurchase?: (data: Omit<PurchaseRecord, 'id' | 'createdAt'>) => Promise<void>;
  onDeletePurchase?: (id: string) => Promise<void>;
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
  customersLedger = [],
  suppliers = [],
  purchases = [],
  technicians,
  actorId,
  actorName,
  isOwner,
  canViewTotals,
  showSummaries = true,
  approvedStaffSignature = '',
  maxDiscountPercent,
  allowedDiscountCustomer = '',
  maxPrintCount,
  canEditInvoices,
  canManageSalesInvoices = true,
  canManagePurchases = false,
  canDeleteRecords = false,
  initialEditInvoiceId,
  onClearInitialEdit,
  onRecordPurchase,
  onDeletePurchase,
  onLogDailyActivity,
  onNotify,
}) => {
  const allowSummaries = (canViewTotals ?? isOwner) && showSummaries;
  const [invoiceSubTab, setInvoiceSubTab] = useState<'sales' | 'purchases'>(
    canManageSalesInvoices ? 'sales' : 'purchases',
  );
  const activeSubTab: 'sales' | 'purchases' =
    invoiceSubTab === 'sales' && !canManageSalesInvoices && canManagePurchases
      ? 'purchases'
      : invoiceSubTab === 'purchases' && !canManagePurchases && canManageSalesInvoices
        ? 'sales'
        : invoiceSubTab;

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

  // Purchases sub-tab state
  const [showPurchaseForm, setShowPurchaseForm] = useState(false);
  const [purSearch, setPurSearch] = useState('');
  const [purSupplierId, setPurSupplierId] = useState('');
  const [purSupplierName, setPurSupplierName] = useState('');
  const [purItems, setPurItems] = useState<PurchaseItem[]>([
    { productId: '', name: '', qty: 1, unitCost: 0 },
  ]);
  const [purPaidAmount, setPurPaidAmount] = useState('');
  const [purAccount, setPurAccount] = useState<TreasuryAccount>('cash');
  const [purNotes, setPurNotes] = useState('');
  const [savingPurchase, setSavingPurchase] = useState(false);
  const [confirmDeletePurId, setConfirmDeletePurId] = useState<string | null>(null);

  const purTotal = useMemo(
    () => purItems.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unitCost) || 0), 0),
    [purItems],
  );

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
      handleOpenInvoiceForEdit(found);
      onClearInitialEdit?.();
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
      const allowedPct = typeof maxDiscountPercent === 'number' ? maxDiscountPercent : 0;
      const actualPct = totals.subtotal > 0 ? (totals.discount / totals.subtotal) * 100 : 0;
      if (allowedPct <= 0) {
        onNotify('ليست لديك صلاحية منح خصومات. راجع مدير النظام في شاشة الصلاحيات.', 'error');
        return;
      }
      if (actualPct > allowedPct + 0.01) {
        onNotify(
          `تجاوزت نسبة الخصم المسموحة لك (${allowedPct}%). الخصم الحالي ${actualPct.toFixed(1)}%.`,
          'error',
        );
        return;
      }
      if (
        allowedDiscountCustomer.trim() &&
        !cleanName.toLowerCase().includes(allowedDiscountCustomer.trim().toLowerCase())
      ) {
        onNotify(
          `صلاحية الخصم مخصصة فقط للعميل «${allowedDiscountCustomer}».`,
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
        const ref = await addDoc(collection(db, 'invoices'), createPayload);

        // Log daily activity so Owner gets notified and tracked for today
        await onLogDailyActivity?.({
          actionType: 'invoice',
          documentCode: invoiceCode,
          customerName: cleanName,
          amount: totals.totalAmount,
          summary: `إصدار فاتورة جديدة (${invoiceCode}) للعميل ${cleanName}`,
        });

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
      onNotify('تعذّر حفظ الفاتورة، تأكد من الصلاحيات والبيانات.', 'error');
      handleFirestoreError(
        error,
        editingInvoice ? OperationType.UPDATE : OperationType.CREATE,
        editingInvoice ? `invoices/${editingInvoice.id}` : 'invoices',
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
      {/* Sales Invoices vs Purchase Invoices Sub-Tab Bar */}
      {(canManageSalesInvoices || canManagePurchases) && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white border border-slate-200 p-2">
          {canManageSalesInvoices && (
            <button
              type="button"
              onClick={() => setInvoiceSubTab('sales')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                activeSubTab === 'sales'
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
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
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
                activeSubTab === 'purchases'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Truck className="h-4 w-4" />
              فواتير المشتريات ({purchases.length})
            </button>
          )}
        </div>
      )}

      {activeSubTab === 'sales' && canManageSalesInvoices && (
        <>
      {/* Compact Header Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-slate-200 px-3.5 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="h-4 w-4 text-sky-600 shrink-0" />
          <h2 className="text-sm font-bold text-slate-900 truncate">
            فواتير المبيعات الرسمية ({invoices.length})
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative w-48 sm:w-64">
            <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث برقم الفاتورة أو العميل..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50/70 pr-8 pl-2.5 py-1.5 text-xs"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              if (showCreateForm && editingInvoice) {
                resetForm();
              } else {
                setShowCreateForm((prev) => !prev);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            {showCreateForm ? 'إخفاء النموذج' : 'إصدار فاتورة مبيعات'}
          </button>
        </div>
      </div>

      {/* Sales Invoices Totals Summary Strip (Admin / viewFinancialTotals + showSummaries only) */}
      {allowSummaries && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
            <p className="text-[10px] font-semibold text-slate-500">عدد الفواتير</p>
            <p className="mt-0.5 text-sm font-extrabold text-slate-900 tabular-nums">
              {salesSummary.count}
            </p>
          </div>
          <div className="rounded-lg border border-sky-200 bg-sky-50/40 px-2.5 py-2">
            <p className="text-[10px] font-semibold text-sky-700">إجمالي المبيعات</p>
            <p className="mt-0.5 text-sm font-extrabold text-sky-950 tabular-nums">
              {formatOMR(salesSummary.total)}
            </p>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 px-2.5 py-2">
            <p className="text-[10px] font-semibold text-emerald-700">المدفوعة</p>
            <p className="mt-0.5 text-sm font-extrabold text-emerald-900 tabular-nums">
              {formatOMR(salesSummary.paidTotal)}
            </p>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50/40 px-2.5 py-2">
            <p className="text-[10px] font-semibold text-amber-700">غير المسددة / صادرة</p>
            <p className="mt-0.5 text-sm font-extrabold text-amber-900 tabular-nums">
              {formatOMR(salesSummary.pendingTotal)}
            </p>
          </div>
        </div>
      )}

      {/* Create / Edit Invoice Collapsible Form — Compact (~10% tighter) & Grouped */}
      {(showCreateForm || Boolean(editingInvoice)) && (
      <form
        onSubmit={handleSaveInvoice}
        className="rounded-xl bg-white border border-slate-200 p-3 space-y-2.5 shadow-xs text-[13px]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
          <h2 className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
            <FileText className="h-3.5 w-3.5 text-sky-600" />
            {editingInvoice
              ? `تعديل الفاتورة (${editingInvoice.invoiceCode})`
              : 'إصدار فاتورة مبيعات رسمية'}
          </h2>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'maintenance', label: 'تذكرة صيانة', icon: <Wrench className="h-3.5 w-3.5" /> },
                { id: 'order', label: 'طلب شراء', icon: <ShoppingBag className="h-3.5 w-3.5" /> },
                { id: 'quotation', label: 'عرض سعر', icon: <FileSpreadsheet className="h-3.5 w-3.5" /> },
                { id: 'none', label: 'عميل مباشر', icon: <UserIcon className="h-3.5 w-3.5" /> },
              ] as { id: InvoiceLinkedType; label: string; icon: React.ReactNode }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleLinkTypeChange(opt.id)}
                className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold min-h-[32px] transition-colors ${
                  linkedType === opt.id
                    ? 'border-sky-500 bg-sky-50 text-sky-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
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
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 min-h-[32px]"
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
                    {p.name} — {formatOMR(p.price)} · متوفر: {p.stockQty}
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
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5 max-h-32 overflow-y-auto">
              {products.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleAddProductToInvoice(p.id)}
                  className="flex items-center justify-between gap-1.5 rounded-lg border border-sky-100 bg-white px-2 py-1 text-start hover:border-sky-400"
                >
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-slate-900 truncate">{p.name}</p>
                    <p className="text-[10px] text-slate-500">متوفر: {p.stockQty}</p>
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
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] min-h-[30px] max-w-[200px]"
                >
                  <option value="">+ إضافة صنف من المتجر</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatOMR(p.price)})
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
            {items.map((row, idx) => (
              <div
                key={idx}
                className="grid grid-cols-12 gap-1.5 items-center"
              >
                <div className="col-span-12 sm:col-span-6">
                  <SearchableEntitySelect
                    required
                    maxLength={160}
                    value={row.description}
                    onChange={(val) => updateItemRow(idx, { description: val })}
                    options={productOptions}
                    placeholder="اختر الصنف من القائمة أو اكتب خدمة..."
                    emptyLabel="لا توجد أصناف مسجّلة في المتجر بعد"
                    inputClassName="rounded-lg py-1 text-xs min-h-[34px]"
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
                    className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs tabular-nums text-center min-h-[34px]"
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
                    className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs tabular-nums min-h-[34px]"
                  />
                </div>
                <div className="col-span-3 sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    disabled={items.length <= 1}
                    onClick={() => removeItemRow(idx)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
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

        {/* Totals & Submit */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-t border-slate-100 pt-2.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
            <span>
              المجموع الفرعي: <strong className="tabular-nums text-slate-900">{formatOMR(totals.subtotal)}</strong>
            </span>
            {totals.discount > 0 && (
              <span>
                الخصم: <strong className="tabular-nums text-rose-700">-{formatOMR(totals.discount)}</strong>
              </span>
            )}
            <span className="text-xs sm:text-sm font-bold text-sky-700">
              الإجمالي النهائي: <span className="tabular-nums">{formatOMR(totals.totalAmount)}</span>
            </span>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-gradient-to-l from-sky-600 to-cyan-600 px-5 py-2 text-xs font-semibold text-white hover:from-sky-700 hover:to-cyan-700 min-h-[38px] disabled:opacity-60"
          >
            <Printer className="h-3.5 w-3.5" />
            {saving ? 'جاري الحفظ...' : editingInvoice ? 'حفظ التعديلات ومعاينة' : 'حفظ الفاتورة ومعاينة PDF'}
          </button>
        </div>
      </form>
      )}

      {/* Saved Invoices Directory (Compact Single-Row Strips) */}
      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
        {filteredInvoices.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">لا توجد فواتير محفوظة بعد.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredInvoices.map((inv) => {
              const busy = busyId === inv.id;
              return (
                <div
                  key={inv.id}
                  className="px-3 py-2 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden">
                    <span className="font-mono text-xs font-bold text-sky-700 shrink-0">
                      {inv.invoiceCode}
                    </span>
                    <span
                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${STATUS_STYLE[inv.status]}`}
                    >
                      {INVOICE_STATUS_LABELS[inv.status]}
                    </span>
                    {inv.linkedCode && (
                      <span className="hidden sm:inline rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono text-slate-700 shrink-0">
                        {inv.linkedCode}
                      </span>
                    )}
                    <span className="text-xs font-bold text-slate-900 truncate">
                      {inv.customerName}
                    </span>
                    <span className="hidden md:inline text-[11px] text-slate-500 truncate">
                      (<span dir="ltr">{inv.customerPhone}</span>) · {inv.items.length} بنود ·{' '}
                      {PAYMENT_METHOD_LABELS[inv.paymentMethod]} ·{' '}
                      {TREASURY_ACCOUNT_LABELS[inv.paymentAccount || 'cash'].ar} ·{' '}
                      {formatShortDate(inv.createdAt)} · طباعة: {inv.printCount || 0}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs sm:text-sm font-extrabold text-slate-900 tabular-nums ml-1.5 whitespace-nowrap">
                      {formatOMR(inv.totalAmount)}
                    </span>
                    {inv.status !== 'paid' && canEditInvoices && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleMarkStatus(inv, 'paid')}
                        className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 whitespace-nowrap"
                      >
                        دفع
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPreviewInvoice(inv)}
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-700 whitespace-nowrap"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      معاينة / PDF
                    </button>
                    {canEditInvoices && (
                      <button
                        type="button"
                        title="تعديل"
                        onClick={() => handleOpenInvoiceForEdit(inv)}
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:text-sky-700"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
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
                            className="rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-rose-700 whitespace-nowrap"
                          >
                            تأكيد الحذف
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-[11px] text-slate-600 hover:bg-slate-50"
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
                          className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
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
        </>
      )}

      {/* PURCHASES SUB-TAB (فواتير المشتريات تحت الفواتير) */}
      {activeSubTab === 'purchases' && canManagePurchases && (
        <div className="space-y-3">
          {/* Header Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-slate-200 px-3.5 py-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Truck className="h-4 w-4 text-indigo-600 shrink-0" />
              <h2 className="text-sm font-bold text-slate-900 truncate">
                فواتير المشتريات ({purchases.length})
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <div className="relative w-48 sm:w-64">
                <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="search"
                  value={purSearch}
                  onChange={(e) => setPurSearch(e.target.value)}
                  placeholder="بحث برقم الفاتورة أو المورد أو الصنف..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/70 pr-8 pl-2.5 py-1.5 text-xs"
                />
              </div>
              {onRecordPurchase && (
                <button
                  type="button"
                  onClick={() => setShowPurchaseForm((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-700 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {showPurchaseForm ? 'إخفاء النموذج' : 'تسجيل فاتورة شراء'}
                </button>
              )}
            </div>
          </div>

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

          {/* Purchase Invoice Create Form — Compact (~10% tighter) & Grouped */}
          {showPurchaseForm && onRecordPurchase && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const validItems = purItems.filter((it) => it.name.trim() && it.qty > 0);
                if ((!purSupplierId && !purSupplierName.trim()) || validItems.length === 0) {
                  onNotify('اختر المورد وأضف صنفاً واحداً على الأقل في فاتورة الشراء.', 'warning');
                  return;
                }
                const supObj = suppliers.find((s) => s.id === purSupplierId);
                const total = validItems.reduce((s, it) => s + it.qty * it.unitCost, 0);
                const paid =
                  purPaidAmount.trim() === '' ? total : Math.max(0, Number(purPaidAmount) || 0);
                setSavingPurchase(true);
                try {
                  await onRecordPurchase({
                    purchaseCode: generateCode('PUR'),
                    supplierId: supObj?.id || '',
                    supplierName: supObj?.name || purSupplierName.trim(),
                    supplierPhone: supObj?.phone || '',
                    items: validItems,
                    totalAmount: total,
                    paidAmount: paid,
                    paymentAccount: purAccount,
                    notes: purNotes.trim().slice(0, 300),
                    createdBy: actorId,
                    createdByName: actorName,
                  });
                  setPurSupplierId('');
                  setPurSupplierName('');
                  setPurItems([{ productId: '', name: '', qty: 1, unitCost: 0 }]);
                  setPurPaidAmount('');
                  setPurNotes('');
                  setShowPurchaseForm(false);
                } catch (err) {
                  onNotify('تعذّر حفظ فاتورة الشراء، تحقق من الصلاحيات والاتصال.', 'error');
                  console.error('Record purchase error:', err);
                } finally {
                  setSavingPurchase(false);
                }
              }}
              className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 space-y-2.5 text-[13px]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-indigo-200/60">
                <h4 className="text-xs font-bold text-indigo-950">
                  تسجيل فاتورة شراء جديدة (تحديث المخزون ورصيد المورد والخزينة تلقائياً)
                </h4>
                <span className="rounded-lg bg-indigo-700 text-white px-2 py-0.5 text-[11px] font-bold tabular-nums">
                  الإجمالي: {formatOMR(purTotal)}
                </span>
              </div>

              {/* Grouped Supplier + Account + Paid + Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <SearchableEntitySelect
                  required
                  className="sm:col-span-5"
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
                <input
                  type="number"
                  step="0.001"
                  min={0}
                  placeholder={`المدفوع (${purTotal.toFixed(3)})`}
                  value={purPaidAmount}
                  onChange={(e) => setPurPaidAmount(e.target.value)}
                  className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs tabular-nums min-h-[34px]"
                />
                <input
                  type="text"
                  placeholder="ملاحظات"
                  value={purNotes}
                  onChange={(e) => setPurNotes(e.target.value)}
                  className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs min-h-[34px]"
                />
              </div>

              {/* Grouped Purchase Line Items */}
              <div className="rounded-lg border border-indigo-200/70 bg-white/70 p-1.5 space-y-1.5">
                <div className="hidden sm:grid grid-cols-12 gap-1.5 px-1 text-[10px] font-bold text-indigo-800/80">
                  <span className="col-span-7">الصنف المشتَرى</span>
                  <span className="col-span-2 text-center">الكمية</span>
                  <span className="col-span-2">سعر الشراء</span>
                  <span className="col-span-1 text-end">حذف</span>
                </div>
                {purItems.map((it, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                    <SearchableEntitySelect
                      className="col-span-12 sm:col-span-7"
                      placeholder="اختر الصنف المشتَرى من قائمة الأصناف..."
                      emptyLabel="لا توجد أصناف مسجّلة بعد"
                      value={it.name}
                      inputClassName="rounded-lg py-1 text-xs min-h-[34px]"
                      onChange={(val) => {
                        const matched = products.find((p) => p.name === val);
                        setPurItems((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, name: val, productId: matched?.id || '' }
                              : row,
                          ),
                        );
                      }}
                      options={productOptions}
                      onSelectOption={(opt) => {
                        const prod = products.find((p) => p.id === opt.id);
                        setPurItems((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? {
                                  ...row,
                                  productId: prod?.id || '',
                                  name: prod ? prod.name : opt.label,
                                  unitCost: prod?.costPrice || prod?.price || row.unitCost,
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
                ))}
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
                  className="rounded-lg bg-indigo-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-indigo-800 disabled:opacity-60 min-h-[36px]"
                >
                  {savingPurchase ? 'جاري الحفظ...' : 'حفظ فاتورة الشراء وتحديث المخزون'}
                </button>
              </div>
            </form>
          )}

          {/* Purchase Invoices List */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
            {filteredPurchases.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                {purSearch ? 'لا توجد فواتير شراء مطابقة للبحث.' : 'لا توجد فواتير شراء مسجلة بعد.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredPurchases.map((p) => (
                  <div key={p.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900">
                        <span className="font-mono text-indigo-700">{p.purchaseCode}</span> · {p.supplierName}
                      </p>
                      <p className="text-slate-600">
                        {p.items.map((i) => `${i.name} × ${i.qty}`).join(' ، ')}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {TREASURY_ACCOUNT_LABELS[p.paymentAccount || 'cash'].ar} ·{' '}
                        {formatShortDate(p.createdAt)}
                        {p.createdByName ? ` · بواسطة ${p.createdByName}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-end">
                        <p className="font-extrabold text-slate-900 tabular-nums">
                          الإجمالي: {formatOMR(p.totalAmount)}
                        </p>
                        <p className="text-emerald-700 tabular-nums">
                          المدفوع: {formatOMR(p.paidAmount)}
                        </p>
                        {p.totalAmount - p.paidAmount > 0 && (
                          <p className="text-rose-600 font-bold tabular-nums">
                            متبقي للمورد: {formatOMR(p.totalAmount - p.paidAmount)}
                          </p>
                        )}
                      </div>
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
                            className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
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
    </div>
  );
};
