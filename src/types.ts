import { Timestamp } from 'firebase/firestore';

export type BuiltInProductCategory =
  | 'laptops'
  | 'desktops'
  | 'printers'
  | 'inks'
  | 'monitors'
  | 'networking'
  | 'components'
  | 'security'
  | 'accessories';

export type ProductCategory = BuiltInProductCategory | (string & {});

export interface StoreCategory {
  id: string;
  slug: string;
  label: string;
  imageUrl?: string;
  createdBy: string;
  createdAt?: Timestamp | null;
}

export const BUILT_IN_CATEGORY_KEYS: BuiltInProductCategory[] = [
  'laptops',
  'printers',
  'inks',
  'desktops',
  'monitors',
  'networking',
  'components',
  'security',
  'accessories',
];

export type ProductStatus = 'in_stock' | 'low_stock' | 'out_of_stock';
export type DeliveryMethod = 'pickup' | 'delivery';
export type ServiceMode = 'in_shop' | 'on_site';

export type OrderStatus = 'new' | 'confirmed' | 'preparing' | 'ready' | 'completed' | 'cancelled';
export type TicketStatus =
  | 'received'
  | 'diagnosing'
  | 'quoted'
  | 'in_progress'
  | 'ready'
  | 'delivered'
  | 'cancelled';

export type TechnicianStatus = 'available' | 'in_shop' | 'on_site' | 'on_break' | 'off_duty';

export type UserRole = 'customer' | 'technician' | 'sales' | 'manager' | 'admin';

export type TreasuryAccount = 'cash' | 'bank_muscat' | 'oman_arab_bank';

export type ToastTone = 'success' | 'error' | 'warning' | 'info' | 'admin' | 'customer';

export type InvoiceTemplateId =
  | 'classic_blue'
  | 'minimal_clean'
  | 'crimson_red'
  | 'executive_black'
  | 'blue_red_duo'
  | 'obsidian_red'
  | 'royal_navy'
  | 'slate_minimal'
  | 'emerald_tech'
  | 'bilingual_pro'
  | 'a5_official'
  | 'a5_minimal'
  | 'a5_express';

export interface InvoiceTemplateOption {
  id: InvoiceTemplateId;
  nameAr: string;
  nameEn: string;
  swatch: string;
  paperSize?: 'a4' | 'a5';
}

export const INVOICE_TEMPLATES: InvoiceTemplateOption[] = [
  { id: 'classic_blue', nameAr: 'تصميم المركز الرسمي (A4)', nameEn: 'MTC Official (A4)', swatch: 'bg-gradient-to-r from-[#0E4B8A] to-[#991B1B]', paperSize: 'a4' },
  { id: 'a5_official', nameAr: 'A5 تصميم المركز المضغوط', nameEn: 'A5 MTC Compact', swatch: 'bg-gradient-to-r from-[#0E4B8A] to-sky-500', paperSize: 'a5' },
  { id: 'a5_minimal', nameAr: 'A5 بسيط وخفيف (توفير حبر)', nameEn: 'A5 Clean Minimal', swatch: 'bg-slate-400', paperSize: 'a5' },
  { id: 'a5_express', nameAr: 'A5 إيصال بيع سريع', nameEn: 'A5 Express Sale', swatch: 'bg-gradient-to-r from-emerald-700 to-teal-500', paperSize: 'a5' },
  { id: 'minimal_clean', nameAr: 'بسيط وأنيق', nameEn: 'Minimal Clean', swatch: 'bg-slate-400', paperSize: 'a4' },
  { id: 'crimson_red', nameAr: 'أحمر عصري', nameEn: 'Crimson Red', swatch: 'bg-red-700', paperSize: 'a4' },
  { id: 'executive_black', nameAr: 'أسود فاخر', nameEn: 'Executive Black', swatch: 'bg-slate-950', paperSize: 'a4' },
  { id: 'blue_red_duo', nameAr: 'أزرق وأحمر', nameEn: 'Blue & Red Duo', swatch: 'bg-gradient-to-r from-blue-700 to-red-600', paperSize: 'a4' },
  { id: 'obsidian_red', nameAr: 'أسود وأحمر', nameEn: 'Black & Red', swatch: 'bg-gradient-to-r from-slate-900 to-red-700', paperSize: 'a4' },
  { id: 'royal_navy', nameAr: 'كحلي ملكي', nameEn: 'Royal Navy', swatch: 'bg-indigo-950', paperSize: 'a4' },
  { id: 'slate_minimal', nameAr: 'رمادي مبسّط', nameEn: 'Slate Minimal', swatch: 'bg-slate-700', paperSize: 'a4' },
  { id: 'emerald_tech', nameAr: 'أخضر تقني', nameEn: 'Emerald Tech', swatch: 'bg-emerald-700', paperSize: 'a4' },
  { id: 'bilingual_pro', nameAr: 'ثنائي اللغة رسمي', nameEn: 'Bilingual Pro', swatch: 'bg-gradient-to-r from-sky-800 to-slate-900', paperSize: 'a4' },
];

export const TREASURY_ACCOUNT_LABELS: Record<TreasuryAccount, { ar: string; en: string }> = {
  cash: { ar: 'الخزينة النقدية (كاش)', en: 'Cash Treasury' },
  bank_muscat: { ar: 'بنك مسقط (Bank Muscat)', en: 'Bank Muscat' },
  oman_arab_bank: { ar: 'بنك عمان العربي (OAB)', en: 'Oman Arab Bank' },
};

export interface UserPermissions {
  manageProducts: boolean;
  manageOrders: boolean;
  manageMaintenance: boolean;
  manageTechnicians: boolean;
  manageInvoices?: boolean;
  manageQuotations?: boolean;
  manageSuppliers?: boolean;
  manageAccounting?: boolean;
  viewDailyReport?: boolean;
  viewFinancialTotals?: boolean;
  manageUsers: boolean;
  deleteRecords?: boolean;
}

export type GranularPermissions = Record<string, boolean>;

export interface UserProfile {
  id: string;
  uid: string;
  email: string;
  username?: string;
  displayName: string;
  phone: string;
  role: UserRole;
  permissions: UserPermissions;
  granularPermissions?: GranularPermissions;
  approvedSignature?: string;
  maxDiscountPercent?: number;
  maxDiscountAmount?: number;
  allowedDiscountCustomer?: string;
  maxPrintCount?: number;
  active: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface StaffInvite {
  id: string;
  email: string;
  username?: string;
  displayName: string;
  phone: string;
  role: UserRole;
  permissions: UserPermissions;
  granularPermissions?: GranularPermissions;
  approvedSignature?: string;
  maxDiscountPercent?: number;
  maxDiscountAmount?: number;
  allowedDiscountCustomer?: string;
  maxPrintCount?: number;
  active: boolean;
  invitedBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Technician {
  id: string;
  name: string;
  phone: string;
  specialty: string;
  status: TechnicianStatus;
  currentLocation: string;
  assignedTicketId: string;
  assignedTicketCode: string;
  lastNote: string;
  userId: string;
  approvedSignature?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TechnicianLog {
  id: string;
  actorId: string;
  actorName: string;
  status: TechnicianStatus;
  location: string;
  note: string;
  ticketCode: string;
  createdAt?: Timestamp | null;
}

export interface Product {
  id: string;
  name: string;
  category: ProductCategory;
  brand: string;
  price: number;
  costPrice?: number;
  stockQty: number;
  isService?: boolean;
  status: ProductStatus;
  warranty: string;
  specs: string;
  imageUrl: string;
  featured: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
  isDemo?: boolean;
}

export interface CartItem {
  productId: string;
  name: string;
  price: number;
  costPrice?: number;
  qty: number;
  imageUrl: string;
}

export interface OrderRecord {
  id: string;
  orderCode: string;
  ownerId: string;
  customerName: string;
  customerPhone: string;
  deliveryMethod: DeliveryMethod;
  deliveryArea?: string;
  deliverySlot?: string;
  deliveryFee?: number;
  address: string;
  paymentMethod?: 'cod' | 'online_card' | 'bank_muscat' | 'oman_arab_bank';
  paymentReference?: string;
  items: CartItem[];
  totalAmount: number;
  notes: string;
  status: OrderStatus;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TicketPartUsed {
  productId?: string;
  name: string;
  qty: number;
  unitPrice: number;
  unitCost: number;
}

export interface MaintenanceTicket {
  id: string;
  ticketCode: string;
  ownerId: string;
  customerName: string;
  customerPhone: string;
  serviceMode: ServiceMode;
  source?: 'online' | 'admin';
  deviceType: string;
  deviceBrand: string;
  issueSummary: string;
  area: string;
  address: string;
  preferredSlot: string;
  status: TicketStatus;
  quoteAmount: number;
  quoteNote: string;
  partsUsed?: TicketPartUsed[];
  assignedTechId?: string;
  assignedTechName?: string;
  customerSignature?: string;
  customerSignedName?: string;
  customerApprovedAt?: Timestamp | null;
  staffSignature?: string;
  staffSignedName?: string;
  staffSignedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: 'customer' | 'admin';
  text: string;
  createdAt?: Timestamp | null;
}

export type InvoiceLinkedType = 'none' | 'order' | 'maintenance' | 'quotation';
export type InvoiceStatus = 'draft' | 'issued' | 'paid';
export type InvoicePaymentMethod = 'cash' | 'card' | 'transfer' | 'cod';

export interface InvoiceItem {
  productId?: string;
  description: string;
  qty: number;
  unitPrice: number;
  unitCost?: number;
}

export interface Invoice {
  id: string;
  invoiceCode: string;
  linkedType: InvoiceLinkedType;
  linkedId: string;
  linkedCode: string;
  quotationCode?: string;
  customerName: string;
  customerPhone: string;
  customerTaxNumber?: string;
  items: InvoiceItem[];
  subtotal: number;
  discount: number;
  taxPercent: number;
  taxAmount: number;
  totalAmount: number;
  costTotal?: number;
  paymentMethod: InvoicePaymentMethod;
  paymentAccount?: TreasuryAccount;
  templateId?: InvoiceTemplateId;
  status: InvoiceStatus;
  warrantyPeriod?: string;
  notes: string;
  staffSignature?: string;
  staffSignedName?: string;
  staffSignedAt?: Timestamp | null;
  customerSignature?: string;
  customerSignedName?: string;
  printCount?: number;
  lastPrintedBy?: string;
  lastPrintedAt?: Timestamp | null;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type QuotationStatus = 'draft' | 'sent' | 'approved' | 'converted' | 'rejected';

export interface Quotation {
  id: string;
  quotationCode: string;
  customerName: string;
  customerPhone: string;
  customerCompany?: string;
  validUntil?: string;
  items: InvoiceItem[];
  subtotal: number;
  discount: number;
  taxPercent: number;
  taxAmount: number;
  totalAmount: number;
  status: QuotationStatus;
  notes: string;
  staffSignature?: string;
  staffSignedName?: string;
  customerSignature?: string;
  customerSignedName?: string;
  printCount?: number;
  lastPrintedBy?: string;
  lastPrintedAt?: Timestamp | null;
  convertedInvoiceId?: string;
  convertedInvoiceCode?: string;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  company?: string;
  taxNumber?: string;
  email?: string;
  address?: string;
  creditLimit?: number;
  openingBalance: number;
  notes?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CustomerLedger {
  id: string;
  name: string;
  phone: string;
  company?: string;
  taxNumber?: string;
  email?: string;
  address?: string;
  creditLimit?: number;
  openingBalance: number;
  notes?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PurchaseItem {
  productId?: string;
  sku?: string;
  name: string;
  unit?: string;
  qty: number;
  unitCost: number;
  discount?: number;
  taxPercent?: number;
}

export interface PurchaseRecord {
  id: string;
  purchaseCode: string;
  supplierId?: string;
  supplierName: string;
  supplierPhone?: string;
  items: PurchaseItem[];
  subtotal?: number;
  taxPercent?: number;
  taxAmount?: number;
  totalAmount: number;
  paidAmount: number;
  paymentAccount: TreasuryAccount;
  notes?: string;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ExpenseRecord {
  id: string;
  voucherCode?: string;
  category: string;
  title: string;
  amount: number;
  paymentAccount: TreasuryAccount;
  referenceNumber?: string;
  beneficiary?: string;
  expenseDate?: string;
  taxAmount?: number;
  taxNumber?: string;
  supplierId?: string;
  supplierName?: string;
  isSupplierPayment?: boolean;
  notes?: string;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp | null;
}

export function getExpenseDetails(exp: ExpenseRecord): {
  referenceNumber: string;
  beneficiary: string;
  expenseDate: string;
  taxAmount: number;
  taxNumber: string;
  cleanNotes: string;
} {
  const rawNotes = exp.notes || '';
  const extractTag = (prefix: string) => {
    const m = rawNotes.match(new RegExp(`(?:^|\\|\\s*)${prefix}:\\s*([^|]+)`));
    return m ? m[1].trim() : '';
  };
  const referenceNumber = (exp.referenceNumber || extractTag('رقم الفاتورة/المعاملة') || '').trim();
  const beneficiary = (exp.beneficiary || exp.supplierName || extractTag('المستفيد') || '').trim();
  const expenseDate = (exp.expenseDate || extractTag('تاريخ الفاتورة') || '').trim();
  const taxNumParsed = Number(extractTag('ضريبة VAT')) || 0;
  const taxAmount = typeof exp.taxAmount === 'number' && exp.taxAmount > 0 ? exp.taxAmount : taxNumParsed;
  const taxNumber = (exp.taxNumber || extractTag('الرقم الضريبي') || '').trim();
  const cleanNotes = rawNotes
    .split('|')
    .map((p) => p.trim())
    .filter(
      (p) =>
        p &&
        !/^(رقم الفاتورة\/المعاملة|المستفيد|تاريخ الفاتورة|ضريبة VAT|الرقم الضريبي|سند|مورد):/.test(
          p,
        ),
    )
    .join(' | ');
  return { referenceNumber, beneficiary, expenseDate, taxAmount, taxNumber, cleanNotes };
}

export interface CustomerReceiptRecord {
  id: string;
  receiptCode: string;
  customerId?: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  paymentAccount: TreasuryAccount;
  referenceInvoiceCode?: string;
  notes?: string;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp | null;
}

export interface ReturnRecord {
  id: string;
  returnCode: string;
  returnType: 'sales' | 'purchase';
  partyName: string;
  partyPhone?: string;
  productId?: string;
  itemName: string;
  qty: number;
  unitPrice: number;
  totalAmount: number;
  paymentAccount: TreasuryAccount;
  reason?: string;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp | null;
}

export interface TreasuryTransfer {
  id: string;
  fromAccount: TreasuryAccount;
  toAccount: TreasuryAccount;
  amount: number;
  notes?: string;
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp | null;
}

export interface FeedbackItem {
  id: string;
  ownerId?: string;
  customerName: string;
  customerPhone: string;
  kind: 'review' | 'complaint' | 'suggestion';
  rating: number;
  message: string;
  status: 'new' | 'read' | 'resolved';
  adminReply?: string;
  createdAt?: Timestamp | null;
}

export interface DailyActivityLog {
  id: string;
  dayKey: string; // YYYY-MM-DD local date, auto-cleared after 12:00 AM
  actionType: 'invoice' | 'quotation' | 'print' | 'feedback';
  documentCode: string;
  customerName: string;
  amount?: number;
  actorUid: string;
  actorName: string;
  summary: string;
  createdAt?: Timestamp | null;
}

export interface ShortageItem {
  id: string;
  name: string;
  productId?: string;
  qty: number;
  priority: 'urgent' | 'normal';
  supplierName?: string;
  notes?: string;
  status: 'open' | 'ordered' | 'done';
  createdBy: string;
  createdByName: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type AppView = 'home' | 'store' | 'maintenance' | 'tracking' | 'admin';

export const EMPTY_PERMISSIONS: UserPermissions = {
  manageProducts: false,
  manageOrders: false,
  manageMaintenance: false,
  manageTechnicians: false,
  manageInvoices: false,
  manageQuotations: false,
  manageSuppliers: false,
  manageAccounting: false,
  viewDailyReport: false,
  viewFinancialTotals: false,
  manageUsers: false,
  deleteRecords: false,
};

export const ROLE_PRESET_PERMISSIONS: Record<UserRole, UserPermissions> = {
  customer: {
    manageProducts: false,
    manageOrders: false,
    manageMaintenance: false,
    manageTechnicians: false,
    manageInvoices: false,
    manageQuotations: false,
    manageSuppliers: false,
    manageAccounting: false,
    viewDailyReport: false,
    viewFinancialTotals: false,
    manageUsers: false,
    deleteRecords: false,
  },
  technician: {
    manageProducts: false,
    manageOrders: false,
    manageMaintenance: true,
    manageTechnicians: true,
    manageInvoices: false,
    manageQuotations: false,
    manageSuppliers: false,
    manageAccounting: false,
    viewDailyReport: false,
    viewFinancialTotals: false,
    manageUsers: false,
    deleteRecords: false,
  },
  sales: {
    manageProducts: true,
    manageOrders: true,
    manageMaintenance: false,
    manageTechnicians: false,
    manageInvoices: true,
    manageQuotations: true,
    manageSuppliers: false,
    manageAccounting: false,
    viewDailyReport: false,
    viewFinancialTotals: false,
    manageUsers: false,
    deleteRecords: false,
  },
  manager: {
    manageProducts: true,
    manageOrders: true,
    manageMaintenance: true,
    manageTechnicians: true,
    manageInvoices: true,
    manageQuotations: true,
    manageSuppliers: true,
    manageAccounting: false,
    viewDailyReport: false,
    viewFinancialTotals: false,
    manageUsers: false,
    deleteRecords: false,
  },
  admin: {
    manageProducts: true,
    manageOrders: true,
    manageMaintenance: true,
    manageTechnicians: true,
    manageInvoices: true,
    manageQuotations: true,
    manageSuppliers: true,
    manageAccounting: true,
    viewDailyReport: true,
    viewFinancialTotals: true,
    manageUsers: true,
    deleteRecords: true,
  },
};

export const ROLE_LABELS: Record<UserRole, string> = {
  customer: 'عميل',
  technician: 'فني صيانة',
  sales: 'مبيعات',
  manager: 'مشرف عام',
  admin: 'مدير النظام',
};

export const PERMISSION_LABELS: Record<keyof UserPermissions, string> = {
  manageProducts: 'إدارة البضائع',
  manageOrders: 'إدارة الطلبات',
  manageMaintenance: 'إدارة الصيانة',
  manageTechnicians: 'الفنيين وحركتهم',
  manageInvoices: 'إدارة الفواتير',
  manageQuotations: 'عروض الأسعار',
  manageSuppliers: 'الموردون والمشتريات',
  manageAccounting: 'المحاسبة والخزينة والتقارير',
  viewDailyReport: 'تقرير اليومية',
  viewFinancialTotals: 'الإجماليات والملخصات المالية',
  manageUsers: 'صلاحيات المستخدمين',
  deleteRecords: 'حذف المستندات والسجلات',
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: 'مسودة',
  issued: 'صادرة',
  paid: 'مدفوعة',
};

export const QUOTATION_STATUS_LABELS: Record<QuotationStatus, string> = {
  draft: 'مسودة',
  sent: 'مُرسل للعميل',
  approved: 'معتمد من العميل',
  converted: 'محوّل لفاتورة',
  rejected: 'مرفوض',
};

export const PAYMENT_METHOD_LABELS: Record<InvoicePaymentMethod, string> = {
  cash: 'نقداً',
  card: 'بطاقة / دفع إلكتروني',
  transfer: 'تحويل بنكي',
  cod: 'عند الاستلام',
};

export const TECH_STATUS_LABELS: Record<TechnicianStatus, string> = {
  available: 'متاح وجاهز',
  in_shop: 'داخل المحل',
  on_site: 'في مهمة ميدانية',
  on_break: 'استراحة',
  off_duty: 'خارج الدوام',
};

export const TECH_SPECIALTIES = [
  'صيانة لابتوبات وهاردوير',
  'سوفتوير وشبكات',
  'زيارات ميدانية ومكاتب',
  'تجميع أجهزة وتطوير',
  'طابعات وأنظمة نقاط بيع',
];

export const CATEGORY_LABELS: Record<string, string> = {
  all: 'الكل',
  laptops: 'لابتوبات',
  desktops: 'أجهزة مكتبية وتجميعات',
  printers: 'طابعات وسكانر',
  inks: 'أحبار ومستهلكات',
  monitors: 'شاشات عرض',
  networking: 'شبكات وراوترات',
  components: 'قطع غيار وتخزين',
  security: 'كاميرات وأنظمة أمنية',
  accessories: 'إكسسوارات وملحقات',
};

export const PRODUCT_STATUS_LABELS: Record<ProductStatus, string> = {
  in_stock: 'متوفر',
  low_stock: 'كمية محدودة',
  out_of_stock: 'غير متوفر حالياً',
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'طلب جديد',
  confirmed: 'تم التأكيد',
  preparing: 'قيد التجهيز',
  ready: 'جاهز للاستلام',
  completed: 'مكتمل',
  cancelled: 'ملغي',
};

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  received: 'تم الاستلام',
  diagnosing: 'قيد الفحص',
  quoted: 'عرض سعر جاهز',
  in_progress: 'قيد الإصلاح',
  ready: 'جاهز للتسليم',
  delivered: 'تم التسليم',
  cancelled: 'ملغي',
};

export const TICKET_FLOW_STEPS: TicketStatus[] = [
  'received',
  'diagnosing',
  'quoted',
  'in_progress',
  'ready',
  'delivered',
];

export const ORDER_FLOW_STEPS: OrderStatus[] = [
  'new',
  'confirmed',
  'preparing',
  'ready',
  'completed',
];

export function formatOMR(amount: number): string {
  const raw = Number.isFinite(amount) ? amount : 0;
  const safe = Math.abs(raw) < 0.0005 ? 0 : raw;
  const formatted = safe.toLocaleString('en-US', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  });
  return `${formatted} ر.ع.`;
}

export function formatShortDate(ts?: Timestamp | null): string {
  const date = ts && typeof ts.toDate === 'function' ? ts.toDate() : new Date();
  return date.toLocaleDateString('ar-OM-u-nu-latn', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatCalendarDate(ts?: Timestamp | null): string {
  const date = ts && typeof ts.toDate === 'function' ? ts.toDate() : new Date();
  return date.toLocaleDateString('ar-OM-u-nu-latn', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

const SERVICE_KEYWORDS_REGEX =
  /service|install|repair|maintenance|setup|format|خدمة|خدمه|خدمات|تركيب|صيانة|صيانه|تمديد|برمجة|برمجه|فورمات|فحص|أجور|اجور/i;

// Physical consumables / spare parts whose names may contain "maintenance" (e.g. "Maintenance Cartridge", "Maintenance Box")
// must NEVER be misclassified as maintenance services!
const PHYSICAL_CONSUMABLE_REGEX =
  /cartridge|maint(?:enance)?\s*(?:box|tank|kit|cartridge|pad|unit|chip)|waste\s*ink|toner|ink\b|drum|fuser|roller|ribbon|bottle|print\s*head|adapter|charger|battery|cable|screen|lcd|keyboard|mouse|ssd|hdd|nvme|ram|router|switch|camera|dvr|nvr|printer|laptop|خرطوش|خزان\s*حبر|صندوق\s*صيان|علبة\s*صيان|طقم\s*صيان|حبر|تونر|درام|كابل|شاحن|بطاري/i;

export function isServiceProduct(item?: {
  isService?: boolean;
  category?: string;
  name?: string;
  description?: string;
} | null): boolean {
  if (!item) return false;
  if (item.isService === true) return true;
  if (item.isService === false) return false;
  if (item.category === 'service' || item.category === 'services') return true;
  const text = `${item.name || ''} ${item.description || ''}`;
  if (PHYSICAL_CONSUMABLE_REGEX.test(text)) return false;
  return SERVICE_KEYWORDS_REGEX.test(text);
}

const NEG_STOCK_TAG_REGEX = /\s*\[NEG_STOCK:(-\d+)\]\s*$/;

export function stripNegStockTag(specs?: string): string {
  return String(specs || '').replace(NEG_STOCK_TAG_REGEX, '').trim();
}

export function getEffectiveStockQty(item?: { stockQty?: number; specs?: string } | null): number {
  if (!item) return 0;
  const rawQty = Number(item.stockQty) || 0;
  if (rawQty < 0) return Math.trunc(rawQty);
  if (rawQty === 0 && typeof item.specs === 'string') {
    const m = item.specs.match(NEG_STOCK_TAG_REGEX);
    if (m) {
      const parsed = parseInt(m[1], 10);
      if (Number.isFinite(parsed) && parsed < 0) return parsed;
    }
  }
  return Math.trunc(rawQty);
}

export function encodeNegStockSpecs(specs: string, stockQty: number): string {
  const cleaned = stripNegStockTag(specs || 'مواصفات قياسية');
  if (stockQty < 0) {
    const tag = ` [NEG_STOCK:${Math.trunc(stockQty)}]`;
    return `${cleaned.slice(0, Math.max(2, 395 - tag.length))}${tag}`;
  }
  return cleaned || 'مواصفات قياسية';
}

const OPEN_STOCK_TAG_REGEX = /\s*\[OPEN_STOCK:(-?\d+)\]/g;

export function stripOpenStockTag(specs?: string): string {
  return (specs || '').replace(OPEN_STOCK_TAG_REGEX, '').trim();
}

export function cleanProductSpecsDisplay(specs?: string): string {
  return stripOpenStockTag(stripNegStockTag(specs || ''));
}

export function getProductOpeningStock(item?: { specs?: string } | null): number | null {
  if (!item || typeof item.specs !== 'string') return null;
  const m = item.specs.match(/\[OPEN_STOCK:(-?\d+)\]/);
  if (!m) return null;
  const parsed = parseInt(m[1], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function encodeOpeningStockSpecs(specs: string, openingStock: number | null): string {
  const cleaned = stripOpenStockTag(specs || 'لا توجد ملاحظات');
  if (openingStock === null || !Number.isFinite(openingStock)) {
    return cleaned || 'لا توجد ملاحظات';
  }
  const tag = ` [OPEN_STOCK:${Math.trunc(openingStock)}]`;
  return `${cleaned.slice(0, Math.max(2, 395 - tag.length))}${tag}`;
}

export const TREASURY_OPENING_DOC_ID = 'treasury_opening_balances';
export const TREASURY_OPENING_NOTES_PREFIX = '[OPENING_BALANCES]';
export const TREASURY_OPENING_LS_KEY = 'mtc_treasury_opening_v1';

export function isTreasuryOpeningRecord(tr?: { id?: string; notes?: string } | null): boolean {
  if (!tr) return false;
  return (
    tr.id === TREASURY_OPENING_DOC_ID ||
    (typeof tr.notes === 'string' && tr.notes.startsWith(TREASURY_OPENING_NOTES_PREFIX))
  );
}

export function parseTreasuryOpeningBalances(
  transfers?: { id?: string; notes?: string }[] | null,
): Record<TreasuryAccount, number> {
  const fallback: Record<TreasuryAccount, number> = {
    cash: 0,
    bank_muscat: 0,
    oman_arab_bank: 0,
  };
  const found = (transfers || []).find((tr) => isTreasuryOpeningRecord(tr));
  if (found && typeof found.notes === 'string') {
    const raw = found.notes.slice(TREASURY_OPENING_NOTES_PREFIX.length).trim();
    try {
      const parsed = JSON.parse(raw) as Partial<Record<TreasuryAccount, unknown>>;
      const res: Record<TreasuryAccount, number> = {
        cash: Number.isFinite(Number(parsed.cash)) ? Number(Number(parsed.cash).toFixed(3)) : 0,
        bank_muscat: Number.isFinite(Number(parsed.bank_muscat))
          ? Number(Number(parsed.bank_muscat).toFixed(3))
          : 0,
        oman_arab_bank: Number.isFinite(Number(parsed.oman_arab_bank))
          ? Number(Number(parsed.oman_arab_bank).toFixed(3))
          : 0,
      };
      try {
        localStorage.setItem(TREASURY_OPENING_LS_KEY, JSON.stringify(res));
      } catch {
        // ignore storage errors
      }
      return res;
    } catch {
      // fall through to localStorage
    }
  }
  try {
    const saved = localStorage.getItem(TREASURY_OPENING_LS_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<Record<TreasuryAccount, unknown>>;
      return {
        cash: Number.isFinite(Number(parsed.cash)) ? Number(Number(parsed.cash).toFixed(3)) : 0,
        bank_muscat: Number.isFinite(Number(parsed.bank_muscat))
          ? Number(Number(parsed.bank_muscat).toFixed(3))
          : 0,
        oman_arab_bank: Number.isFinite(Number(parsed.oman_arab_bank))
          ? Number(Number(parsed.oman_arab_bank).toFixed(3))
          : 0,
      };
    }
  } catch {
    // ignore
  }
  return fallback;
}

export function getTodayDayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function generateCode(
  prefix: 'ORD' | 'MTC' | 'INV' | 'QUO' | 'PUR' | 'REC' | 'RET' | 'SRET' | 'PRET' | 'PAY',
): string {
  const num = Math.floor(100000 + Math.random() * 899999);
  return `${prefix}-${num}`;
}

export function buildWhatsAppUrl(message: string, phone = '96899500475'): string {
  const digits = phone
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\D/g, '');
  const normalized = digits.startsWith('968')
    ? digits
    : digits.length === 8
      ? `968${digits}`
      : digits || '96899500475';
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export function hasAnyStaffPermission(perms: UserPermissions): boolean {
  return (
    perms.manageProducts ||
    perms.manageOrders ||
    perms.manageMaintenance ||
    perms.manageTechnicians ||
    Boolean(perms.manageInvoices) ||
    Boolean(perms.manageQuotations) ||
    Boolean(perms.manageSuppliers) ||
    Boolean(perms.manageAccounting) ||
    Boolean(perms.viewDailyReport) ||
    Boolean(perms.viewFinancialTotals) ||
    perms.manageUsers
  );
}
