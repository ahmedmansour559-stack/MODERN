import React, { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  AlertCircle,
  ArrowUpDown,
  BarChart3,
  Bell,
  BellOff,
  BellRing,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardCheck,
  Coins,
  Columns2,
  Database,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  Globe,
  HardDrive,
  Keyboard,
  KeyRound,
  Layers,
  LayoutPanelTop,
  Menu,
  MessageCircle,
  MessageSquareHeart,
  Navigation,
  Package,
  PanelLeft,
  PanelRight,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Share2,
  Shield,
  ShoppingBag,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Truck,
  Upload,
  Users,
  Volume2,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import {
  classifyProductNature,
  getCategoryDefaultImage,
  getCategoryLabel,
  IMAGES,
  isLegacyProductImageUrl,
  resolveProductCategory,
} from '../data/catalog';
import {
  WEB_IMAGE_SIZE_PRESETS,
  type WebImageSizePreset,
} from '../lib/webProductImages';
import {
  downloadExcelTemplate,
  exportTableToExcel,
  loadExcelWorkbook,
  type ImportedProductRow,
  type LoadedExcelWorkbook,
} from '../lib/excelUtils';
import { db, isOwnerEmail } from '../lib/firebase';
import { useLang } from '../lib/i18n';
import { hasGranularPerm, hasMenuPerm } from '../lib/permissions';
import {
  ALERT_SOUND_LABELS,
  getAlertSoundTheme,
  playTransactionAlert,
  setAlertSoundTheme,
  type AlertSoundTheme,
} from '../lib/soundAlerts';
import {
  buildSearchIndex,
  filterSearchIndex,
  generateSmartProductCode,
  smartMatch,
} from '../lib/smartSearch';
import { scrollActiveRowIntoView, useViewportPageSize } from '../lib/useViewportPageSize';
import {
  BUILT_IN_CATEGORY_KEYS,
  buildWhatsAppUrl,
  CATEGORY_LABELS,
  formatOMR,
  formatShortDate,
  generateCode,
  getProductOpeningStock,
  isServiceProduct,
  ORDER_STATUS_LABELS,
  ROLE_LABELS,
  TICKET_STATUS_LABELS,
  type CustomerLedger,
  type CustomerReceiptRecord,
  type DailyActivityLog,
  type ExpenseRecord,
  type FeedbackItem,
  type Invoice,
  type InvoiceItem,
  type InvoicePaymentMethod,
  type InvoiceTemplateId,
  type MaintenanceTicket,
  type OrderRecord,
  type OrderStatus,
  type Product,
  type ProductCategory,
  type PurchaseRecord,
  type Quotation,
  type ReturnRecord,
  type ServiceMode,
  type ShortageItem,
  type StaffInvite,
  type StoreCategory,
  type TreasuryAccount,
  type Supplier,
  type Technician,
  type TicketPartUsed,
  type TicketStatus,
  type ToastTone,
  type TreasuryTransfer,
  type UserPermissions,
  type UserProfile,
} from '../types';
import { ChatThread } from './ChatThread';
import {
  ExcelImportModal,
  type BulkImportProgressCb,
  type BulkSaveResult,
} from './ExcelImportModal';
import { buildInvoiceFromTicket, InvoicePreviewModal } from './InvoicePreviewModal';
import { MaintenanceReceiptModal } from './MaintenanceReceiptModal';
import {
  getOperationalAlertsSummary,
  OperationalAlertsPanel,
} from './OperationalAlertsPanel';
import { ProductQuickModal } from './ProductQuickModal';
import { SignatureImage } from './SignatureImage';
import { type SignaturePayload } from './SignaturePadBox';
import { SmartPartCombobox } from './SmartPartCombobox';
import type { VoiceTicketResult } from './VoiceCommandButton';
import { subscribeGlobalVoiceCommand } from '../lib/globalVoiceBus';
import { type SignaturePayload as QuoteSigPayload } from './SignaturePadBox';

const AccountingPanel = lazy(() =>
  import('./AccountingPanel').then((m) => ({ default: m.AccountingPanel })),
);
const BackupPanel = lazy(() =>
  import('./BackupPanel').then((m) => ({ default: m.BackupPanel })),
);
const DailyJournalReportPanel = lazy(() =>
  import('./DailyJournalReportPanel').then((m) => ({ default: m.DailyJournalReportPanel })),
);
const InventoryAuditPanel = lazy(() =>
  import('./InventoryAuditPanel').then((m) => ({ default: m.InventoryAuditPanel })),
);
const InvoicesPanel = lazy(() =>
  import('./InvoicesPanel').then((m) => ({ default: m.InvoicesPanel })),
);
const OwnerReportsPanel = lazy(() =>
  import('./OwnerReportsPanel').then((m) => ({ default: m.OwnerReportsPanel })),
);
const QuotationsPanel = lazy(() =>
  import('./QuotationsPanel').then((m) => ({ default: m.QuotationsPanel })),
);
const ShortagesPanel = lazy(() =>
  import('./ShortagesPanel').then((m) => ({ default: m.ShortagesPanel })),
);
const TechniciansPanel = lazy(() =>
  import('./TechniciansPanel').then((m) => ({ default: m.TechniciansPanel })),
);
const UsersPermissionsPanel = lazy(() =>
  import('./UsersPermissionsPanel').then((m) => ({ default: m.UsersPermissionsPanel })),
);

interface AdminDashboardProps {
  user: User;
  authReady: boolean;
  permissions: UserPermissions;
  currentUserProfile: UserProfile | null;
  products: Product[];
  customCategories?: StoreCategory[];
  onAddStoreCategory?: (label: string, imageUrl?: string) => Promise<string | null>;
  onDeleteStoreCategory?: (id: string) => Promise<void>;
  orders: OrderRecord[];
  tickets: MaintenanceTicket[];
  technicians: Technician[];
  invoices: Invoice[];
  quotations: Quotation[];
  suppliers: Supplier[];
  customersLedger: CustomerLedger[];
  purchases: PurchaseRecord[];
  expenses: ExpenseRecord[];
  receipts: CustomerReceiptRecord[];
  returnsLedger: ReturnRecord[];
  transfers: TreasuryTransfer[];
  feedbackList: FeedbackItem[];
  dailyLogs: DailyActivityLog[];
  usersList: UserProfile[];
  staffInvites: StaffInvite[];
  shortages?: ShortageItem[];
  initialTab?: string | null;
  onClearInitialTab?: () => void;
  hasRemoteProducts: boolean;
  onNotify: (msg: string, tone?: ToastTone) => void;
  onSeedCatalog: () => Promise<void>;
  onSeedSampleOperations?: () => Promise<number>;
  onRefreshStoreImages?: (options?: {
    silent?: boolean;
    sizePreset?: WebImageSizePreset;
    liveWebSearch?: boolean;
  }) => Promise<number>;
  onClearRecords?: (collections: string[]) => Promise<number>;
  onSaveProduct: (
    data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
    editId?: string,
  ) => Promise<Product | void | null>;
  onUpdateProductStock?: (productId: string, newStockQty: number) => Promise<void>;
  onBulkUpdateProductStocks?: (
    updates: { productId: string; newStockQty: number }[],
  ) => Promise<void>;
  onBulkImportProducts?: (
    items: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[],
    onProgress?: (savedSoFar: number, total: number) => void,
  ) => Promise<{ saved: number; failed: number; firstError?: string }>;
  onDeleteProduct: (id: string) => Promise<void>;
  onAddShortage?: (data: Omit<ShortageItem, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdateShortage?: (id: string, patch: Partial<ShortageItem>) => Promise<void>;
  onDeleteShortage?: (id: string) => Promise<void>;
  onAdminCreateTicket?: (payload: {
    customerName: string;
    customerPhone: string;
    serviceMode: ServiceMode;
    deviceType: string;
    deviceBrand: string;
    issueSummary: string;
    area: string;
    address: string;
    preferredSlot: string;
    quoteAmount?: number;
    quoteNote?: string;
    assignedTechId?: string;
    assignedTechName?: string;
  }) => Promise<string | null>;
  onUpdateTicket: (
    id: string,
    updates: {
      status: TicketStatus;
      quoteAmount: number;
      quoteNote: string;
      preferredSlot: string;
      assignedTechId: string;
      assignedTechName: string;
      partsUsed?: TicketPartUsed[];
      autoStaffSignature?: string;
      autoStaffSignedName?: string;
    },
  ) => Promise<void>;
  onDeleteTicket?: (id: string) => Promise<void>;
  onStaffSignTicket: (
    id: string,
    payload: { signatureDataUrl: string; signedName: string },
  ) => Promise<void>;
  onUpdateOrder: (
    id: string,
    updates: { status: OrderStatus; notes: string },
  ) => Promise<void>;
  onDeleteOrder?: (id: string) => Promise<void>;
  onSaveQuotation: (
    payload: Omit<Quotation, 'id' | 'createdAt' | 'updatedAt'>,
    editingId?: string,
    customDate?: Date | null,
  ) => Promise<void>;
  onDeleteQuotation: (id: string) => Promise<void>;
  onRecordQuotationPrint: (quotation: Quotation) => Promise<boolean>;
  onConvertQuotationToInvoice: (quotation: Quotation) => Promise<void>;
  onSignQuotationCustomer: (quotation: Quotation, payload: QuoteSigPayload) => Promise<void>;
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
  onRecordPurchase: (data: Omit<PurchaseRecord, 'id' | 'createdAt'>) => Promise<void>;
  onUpdatePurchase?: (
    id: string,
    data: Omit<PurchaseRecord, 'id' | 'createdAt' | 'createdBy' | 'createdByName' | 'purchaseCode'>,
    previousPurchase?: PurchaseRecord,
  ) => Promise<void>;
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
  onUpdateFeedbackStatus: (id: string, status: 'read' | 'resolved') => Promise<void>;
  onDeleteFeedback?: (id: string) => Promise<void>;
  onLogDailyActivity: (entry: {
    actionType: 'invoice' | 'quotation' | 'print';
    documentCode: string;
    customerName: string;
    amount?: number;
    summary: string;
  }) => Promise<void>;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onSwitchUser: () => void;
}

type AdminTab =
  | 'tickets'
  | 'orders'
  | 'sales'
  | 'purchases'
  | 'quotations'
  | 'receipt_voucher'
  | 'payment_voucher'
  | 'products'
  | 'stocktake'
  | 'shortages'
  | 'customers_dir'
  | 'suppliers_dir'
  | 'treasury'
  | 'reports'
  | 'daily_report'
  | 'technicians'
  | 'alerts'
  | 'feedback'
  | 'users'
  | 'backup';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  user,
  authReady,
  permissions,
  currentUserProfile,
  products,
  customCategories = [],
  onAddStoreCategory,
  onDeleteStoreCategory,
  orders,
  tickets,
  technicians,
  invoices,
  quotations,
  suppliers,
  customersLedger,
  purchases,
  expenses,
  receipts,
  returnsLedger,
  transfers,
  feedbackList,
  dailyLogs,
  usersList,
  staffInvites,
  shortages = [],
  initialTab = null,
  onClearInitialTab,
  hasRemoteProducts,
  onNotify,
  onSeedCatalog,
  onSeedSampleOperations,
  onRefreshStoreImages,
  onClearRecords,
  onSaveProduct,
  onUpdateProductStock,
  onBulkUpdateProductStocks,
  onBulkImportProducts,
  onDeleteProduct,
  onAddShortage,
  onUpdateShortage,
  onDeleteShortage,
  onAdminCreateTicket,
  onUpdateTicket,
  onDeleteTicket,
  onStaffSignTicket,
  onUpdateOrder,
  onDeleteOrder,
  onSaveQuotation,
  onDeleteQuotation,
  onRecordQuotationPrint,
  onConvertQuotationToInvoice,
  onSignQuotationCustomer,
  onAddSupplier,
  onUpdateSupplier,
  onDeleteSupplier,
  onAddCustomerLedger,
  onUpdateCustomerLedger,
  onBulkImportParties,
  onDeleteCustomerLedger,
  onRecordPurchase,
  onUpdatePurchase,
  onDeletePurchase,
  onRecordExpense,
  onDeleteExpense,
  onRecordReceipt,
  onDeleteReceipt,
  onRecordReturn,
  onDeleteReturn,
  onRecordTransfer,
  onSaveTreasuryOpeningBalances,
  onDeleteTransfer,
  onUpdateFeedbackStatus,
  onDeleteFeedback,
  onLogDailyActivity,
  soundEnabled,
  onToggleSound,
  onSwitchUser,
}) => {
  const { isAr, t } = useLang();
  const isOwner = Boolean(user.emailVerified && isOwnerEmail(user.email));
  const isFullAdmin = isOwner || currentUserProfile?.role === 'admin';
  const canDeleteRecords = isFullAdmin || Boolean(permissions.deleteRecords);
  const canViewTotals = isFullAdmin || Boolean(permissions.viewFinancialTotals);
  const canViewProductCost = hasGranularPerm(
    currentUserProfile,
    isOwner,
    'products_view_cost',
    canViewTotals,
  );
  const canAddProductPerm = hasGranularPerm(
    currentUserProfile,
    isOwner,
    'products_new',
    permissions.manageProducts,
  );
  const canEditProductPerm = hasGranularPerm(
    currentUserProfile,
    isOwner,
    'products_edit',
    permissions.manageProducts,
  );
  const canDeleteProductPerm = hasGranularPerm(
    currentUserProfile,
    isOwner,
    'products_delete',
    canDeleteRecords,
  );
  const canEditStockPerm = hasGranularPerm(
    currentUserProfile,
    isOwner,
    'stocktake_edit',
    permissions.manageProducts,
  );
  const showSummaries = false;
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(() => new Set());
  const [confirmBulkDeleteProducts, setConfirmBulkDeleteProducts] = useState(false);
  const [newTicketModalOpen, setNewTicketModalOpen] = useState(false);
  const [savingNewTicket, setSavingNewTicket] = useState(false);
  const [newTicketForm, setNewTicketForm] = useState<{
    customerName: string;
    customerPhone: string;
    serviceMode: ServiceMode;
    deviceType: string;
    deviceBrand: string;
    issueSummary: string;
    area: string;
    address: string;
    preferredSlot: string;
    quoteAmount: string;
    quoteNote: string;
    assignedTechId: string;
  }>({
    customerName: '',
    customerPhone: '',
    serviceMode: 'in_shop',
    deviceType: 'لابتوب',
    deviceBrand: '',
    issueSummary: '',
    area: 'صلالة',
    address: 'داخل المحل',
    preferredSlot: 'فوري — داخل المحل',
    quoteAmount: '0',
    quoteNote: '',
    assignedTechId: '',
  });
  const [ticketSearch, setTicketSearch] = useState('');
  const [orderSearch, setOrderSearch] = useState('');
  const resolvedRoleLabel = isOwner
    ? t('مدير النظام', 'System Owner')
    : currentUserProfile?.role
      ? ROLE_LABELS[currentUserProfile.role]
      : t('فريق العمل', 'Staff');
  const currentStaffName =
    currentUserProfile?.displayName || user.displayName || user.email || t('مستخدم', 'User');
  const [soundTheme, setSoundTheme] = useState<AlertSoundTheme>(() => getAlertSoundTheme());
  const [navLayout, setNavLayout] = useState<'sidebar' | 'top'>('sidebar');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({
    system: true,
  });

  const toggleNavLayout = (next: 'sidebar' | 'top') => {
    setNavLayout(next);
  };

  const toggleGroupCollapse = (groupId: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  // Persisted dismissed alert keys (low stock & overdue / 30-day tickets)
  const [dismissedAlertKeys, setDismissedAlertKeys] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('mtc_dismissed_alerts_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });

  const dismissedAlertSet = useMemo(() => new Set(dismissedAlertKeys), [dismissedAlertKeys]);

  const handleDismissAlerts = (keys: string[]) => {
    if (keys.length === 0) return;
    setDismissedAlertKeys((prev) => {
      const next = Array.from(new Set([...prev, ...keys]));
      try {
        localStorage.setItem('mtc_dismissed_alerts_v1', JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
    onNotify(
      keys.length === 1 ? 'تم حذف التنبيه بنجاح' : `تم حذف ${keys.length} تنبيه بنجاح`,
      'info',
    );
  };

  const handleRestoreDismissedAlerts = () => {
    setDismissedAlertKeys([]);
    try {
      localStorage.removeItem('mtc_dismissed_alerts_v1');
    } catch {
      // ignore storage errors
    }
    onNotify('تمت استعادة جميع التنبيهات المحذوفة', 'info');
  };

  const alertsSummary = useMemo(
    () => getOperationalAlertsSummary(products, tickets, dismissedAlertSet),
    [products, tickets, dismissedAlertSet],
  );
  const unreadFeedbackCount = useMemo(
    () => feedbackList.filter((f) => f.status === 'new').length,
    [feedbackList],
  );

  // Products sorting, status filtering & viewport-adaptive pagination
  const PRODUCTS_PAGE_SIZE = useViewportPageSize({ rowHeight: 40, chromeOffset: 380, minRows: 8, maxRows: 24 });
  const productsTableContainerRef = useRef<HTMLDivElement>(null);
  const [prodSearch, setProdSearch] = useState('');
  const [prodSortBy, setProdSortBy] = useState<'code' | 'name' | 'amount' | 'cost' | 'status' | 'category'>('name');
  const [prodSortDir, setProdSortDir] = useState<'asc' | 'desc'>('asc');
  const [prodStatusFilter, setProdStatusFilter] = useState<'all' | 'in_stock' | 'low' | 'out'>('all');
  const [prodCategoryFilter, setProdCategoryFilter] = useState<string>('all');
  const [prodPage, setProdPage] = useState(1);
  const [quickPriceId, setQuickPriceId] = useState<string | null>(null);
  const [quickPriceVal, setQuickPriceVal] = useState('');
  const [savingQuickPrice, setSavingQuickPrice] = useState(false);
  const [savingCategoryId, setSavingCategoryId] = useState<string | null>(null);
  const [categoriesModalOpen, setCategoriesModalOpen] = useState(false);
  const [newCategoryLabel, setNewCategoryLabel] = useState('');
  const [savingNewCategory, setSavingNewCategory] = useState(false);
  const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);

  const handleQuickCategoryChange = async (p: Product, nextCategory: ProductCategory) => {
    if (!canEditProductPerm || p.isDemo) return;
    const currentEffective = resolveProductCategory(p, customCategories);
    if (nextCategory === p.category && nextCategory === currentEffective) return;
    setSavingCategoryId(p.id);
    try {
      const defaultForOld = getCategoryDefaultImage(p.category, p.name, p.specs, customCategories);
      const keepCustomImg =
        Boolean(p.imageUrl) &&
        !isLegacyProductImageUrl(p.imageUrl) &&
        p.imageUrl !== defaultForOld;
      const nextImage = keepCustomImg
        ? p.imageUrl
        : getCategoryDefaultImage(nextCategory, p.name, p.specs, customCategories);
      await onSaveProduct(
        {
          name: p.name,
          brand: p.brand || 'متنوع',
          category: nextCategory,
          price: p.price,
          costPrice: Number(p.costPrice) || 0,
          stockQty: Math.trunc(Number(p.stockQty) || 0),
          isService: isServiceProduct(p),
          status: p.status,
          warranty: p.warranty || 'بدون ضمان',
          specs: p.specs || 'لا توجد ملاحظات',
          imageUrl: nextImage,
          featured: Boolean(p.featured),
        },
        p.id,
      );
    } catch {
      onNotify('تعذّر تحديث تصنيف الصنف، تحقق من الصلاحيات والاتصال.', 'error');
    } finally {
      setSavingCategoryId(null);
    }
  };

  const handleSaveQuickPrice = async (p: Product) => {
    const raw = Number(quickPriceVal);
    if (!Number.isFinite(raw) || raw < 0 || raw > 50000) {
      onNotify('يرجى إدخال سعر بيع صحيح (بين 0 و 50,000 ر.ع.)', 'warning');
      return;
    }
    const nextPrice = Number(raw.toFixed(3));
    setSavingQuickPrice(true);
    try {
      await onSaveProduct(
        {
          name: p.name,
          brand: p.brand || 'عام',
          category: p.category,
          price: nextPrice,
          costPrice: Number(p.costPrice) || 0,
          stockQty: Math.max(0, Math.trunc(Number(p.stockQty) || 0)),
          status: p.status,
          warranty: p.warranty || 'سنة واحدة',
          specs: p.specs || p.name,
          imageUrl: p.imageUrl || getCategoryDefaultImage(p.category, p.name, p.specs, customCategories),
          featured: Boolean(p.featured),
        },
        p.id,
      );
      setQuickPriceId(null);
      setQuickPriceVal('');
      onNotify(`تم تحديث سعر بيع «${p.name}» إلى ${formatOMR(nextPrice)}`, 'success');
    } catch {
      onNotify('تعذّر تحديث سعر البيع، تحقق من الصلاحيات والاتصال.', 'error');
    } finally {
      setSavingQuickPrice(false);
    }
  };

  const toggleProdSort = (field: 'code' | 'name' | 'amount' | 'cost' | 'status' | 'category') => {
    if (prodSortBy === field) {
      setProdSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setProdSortBy(field);
      setProdSortDir(field === 'name' || field === 'code' || field === 'category' ? 'asc' : 'desc');
    }
    setProdPage(1);
    setActiveProductRowIdx(0);
  };

  const deferredProdSearch = useDeferredValue(prodSearch);
  const deferredTicketSearch = useDeferredValue(ticketSearch);
  const deferredOrderSearch = useDeferredValue(orderSearch);

  const productSearchIndex = useMemo(
    () =>
      buildSearchIndex(products, (p) => {
        const effCat = resolveProductCategory(p, customCategories);
        return [
          p.name,
          p.brand,
          p.specs,
          getCategoryLabel(effCat, customCategories),
          generateSmartProductCode(p.name, p.brand),
          p.warranty,
          p.price,
        ];
      }),
    [products, customCategories],
  );

  const sortedProducts = useMemo(() => {
    const matched = deferredProdSearch.trim()
      ? filterSearchIndex(productSearchIndex, deferredProdSearch)
      : products;
    const statusFiltered =
      prodStatusFilter === 'all'
        ? matched
        : matched.filter((p) => {
            if (prodStatusFilter === 'out') return p.stockQty <= 0;
            if (prodStatusFilter === 'low') return p.stockQty > 0 && p.stockQty <= 3;
            if (prodStatusFilter === 'in_stock') return p.stockQty > 3;
            return true;
          });
    const filtered =
      prodCategoryFilter === 'all'
        ? statusFiltered
        : statusFiltered.filter(
            (p) => resolveProductCategory(p, customCategories) === prodCategoryFilter,
          );
    const dir = prodSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (prodSortBy === 'code') {
        const ca = generateSmartProductCode(a.name, a.brand);
        const cb = generateSmartProductCode(b.name, b.brand);
        return ca.localeCompare(cb, 'en') * dir;
      }
      if (prodSortBy === 'name') {
        return a.name.localeCompare(b.name, 'ar') * dir;
      }
      if (prodSortBy === 'amount') {
        return (a.price - b.price) * dir;
      }
      if (prodSortBy === 'cost') {
        return ((Number(a.costPrice) || 0) - (Number(b.costPrice) || 0)) * dir;
      }
      if (prodSortBy === 'category') {
        const catA = getCategoryLabel(resolveProductCategory(a, customCategories), customCategories);
        const catB = getCategoryLabel(resolveProductCategory(b, customCategories), customCategories);
        const cmp = catA.localeCompare(catB, 'ar') * dir;
        return cmp !== 0 ? cmp : a.name.localeCompare(b.name, 'ar');
      }
      // status / qty: sort by exact stockQty
      return ((Number(a.stockQty) || 0) - (Number(b.stockQty) || 0)) * dir;
    });
  }, [products, productSearchIndex, deferredProdSearch, prodStatusFilter, prodCategoryFilter, prodSortBy, prodSortDir, customCategories]);

  const filteredTickets = useMemo(() => {
    if (!deferredTicketSearch.trim()) return tickets;
    return tickets.filter((t) =>
      smartMatch(
        deferredTicketSearch,
        t.ticketCode,
        t.customerName,
        t.customerPhone,
        t.deviceType,
        t.deviceBrand,
        t.issueSummary,
        t.assignedTechName,
        TICKET_STATUS_LABELS[t.status],
      ),
    );
  }, [tickets, deferredTicketSearch]);

  const filteredOrders = useMemo(() => {
    if (!deferredOrderSearch.trim()) return orders;
    return orders.filter((o) =>
      smartMatch(
        deferredOrderSearch,
        o.orderCode,
        o.customerName,
        o.customerPhone,
        o.deliveryArea,
        o.address,
        ORDER_STATUS_LABELS[o.status],
        o.items.map((it) => it.name).join(' '),
      ),
    );
  }, [orders, deferredOrderSearch]);

  const selectedProductsList = useMemo(
    () => products.filter((p) => selectedProductIds.has(p.id)),
    [products, selectedProductIds],
  );
  const singleSelectedProduct =
    selectedProductsList.length === 1 && !selectedProductsList[0].isDemo
      ? selectedProductsList[0]
      : null;

  const toggleSelectProduct = (id: string) => {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setConfirmBulkDeleteProducts(false);
  };

  const handleExportSelectedProductsExcel = () => {
    const rowsSource = selectedProductsList.length > 0 ? selectedProductsList : sortedProducts;
    if (rowsSource.length === 0) {
      onNotify('لا توجد أصناف للتصدير.', 'warning');
      return;
    }
    const headers = canViewProductCost
      ? ['الكود', 'اسم الصنف', 'الفئة', 'النوع', 'سعر البيع', 'سعر الشراء', 'الكمية', 'الضمان']
      : ['الكود', 'اسم الصنف', 'الفئة', 'النوع', 'سعر البيع', 'الكمية', 'الضمان'];
    const rows = rowsSource.map((p) => {
      const cat = getCategoryLabel(resolveProductCategory(p, customCategories), customCategories);
      const isSrv = isServiceProduct(p);
      const code = generateSmartProductCode(p.name, p.brand);
      return canViewProductCost
        ? [
            code,
            p.name,
            cat,
            isSrv ? 'خدمة' : 'صنف',
            Number(p.price || 0),
            Number(p.costPrice || 0),
            isSrv ? 0 : Number(p.stockQty || 0),
            p.warranty || '',
          ]
        : [
            code,
            p.name,
            cat,
            isSrv ? 'خدمة' : 'صنف',
            Number(p.price || 0),
            isSrv ? 0 : Number(p.stockQty || 0),
            p.warranty || '',
          ];
    });
    exportTableToExcel({
      fileName: `قائمة_البضاعة_${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: 'البضاعة',
      headers,
      rows,
    });
    onNotify(`تم تصدير ${rowsSource.length} صنف إلى ملف Excel بنجاح.`, 'success');
  };

  const handleShareSelectedProducts = async () => {
    const rowsSource = selectedProductsList.length > 0 ? selectedProductsList : sortedProducts.slice(0, 30);
    if (rowsSource.length === 0) {
      onNotify('لا توجد أصناف للمشاركة.', 'warning');
      return;
    }
    const lines = rowsSource.map((p, idx) => {
      const code = generateSmartProductCode(p.name, p.brand);
      return `${idx + 1}. [${code}] ${p.name} — ${formatOMR(p.price)}${isServiceProduct(p) ? ' (خدمة)' : ` (المتوفر: ${p.stockQty})`}`;
    });
    const text = `قائمة أصناف مركز التقنية الحديثة - صلالة:\n${lines.join('\n')}`;
    try {
      await navigator.clipboard.writeText(text);
      onNotify(`تم نسخ تفاصيل ${rowsSource.length} صنف للمشاركة عبر واتساب أو أي تطبيق.`, 'success');
    } catch {
      onNotify('تعذّر النسخ التلقائي — يرجى المحاولة مرة أخرى.', 'warning');
    }
  };

  const handleBulkDeleteSelectedProducts = async () => {
    const deletable = selectedProductsList.filter((p) => !p.isDemo);
    if (deletable.length === 0) return;
    let deleted = 0;
    for (const p of deletable) {
      try {
        await onDeleteProduct(p.id);
        deleted += 1;
      } catch {
        // continue remaining
      }
    }
    setSelectedProductIds(new Set());
    setConfirmBulkDeleteProducts(false);
    setQuickPriceId(null);
    if (deleted > 0) {
      onNotify(`تم حذف ${deleted} صنف بنجاح.`, 'info');
    }
  };

  const handleSubmitAdminNewTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAdminCreateTicket) return;
    if (!newTicketForm.customerName.trim() || !newTicketForm.customerPhone.trim() || !newTicketForm.issueSummary.trim()) {
      onNotify('يرجى إدخال اسم العميل ورقم الهاتف ووصف العطل.', 'warning');
      return;
    }
    setSavingNewTicket(true);
    try {
      const tech = technicians.find((tc) => tc.id === newTicketForm.assignedTechId);
      const code = await onAdminCreateTicket({
        customerName: newTicketForm.customerName.trim(),
        customerPhone: newTicketForm.customerPhone.trim(),
        serviceMode: newTicketForm.serviceMode,
        deviceType: newTicketForm.deviceType.trim() || 'جهاز إلكتروني',
        deviceBrand: newTicketForm.deviceBrand.trim(),
        issueSummary: newTicketForm.issueSummary.trim(),
        area: newTicketForm.area.trim() || 'صلالة',
        address: newTicketForm.address.trim() || 'داخل المحل',
        preferredSlot: newTicketForm.preferredSlot.trim() || 'فوري — داخل المحل',
        quoteAmount: Math.max(0, Number(newTicketForm.quoteAmount) || 0),
        quoteNote: newTicketForm.quoteNote.trim(),
        assignedTechId: tech ? tech.id : '',
        assignedTechName: tech ? tech.name : '',
      });
      if (code) {
        setNewTicketModalOpen(false);
        setNewTicketForm({
          customerName: '',
          customerPhone: '',
          serviceMode: 'in_shop',
          deviceType: 'لابتوب',
          deviceBrand: '',
          issueSummary: '',
          area: 'صلالة',
          address: 'داخل المحل',
          preferredSlot: 'فوري — داخل المحل',
          quoteAmount: '0',
          quoteNote: '',
          assignedTechId: '',
        });
      }
    } finally {
      setSavingNewTicket(false);
    }
  };

  const prodTotalPages = Math.max(1, Math.ceil(sortedProducts.length / PRODUCTS_PAGE_SIZE));
  const safeProdPage = Math.min(prodPage, prodTotalPages);
  const pagedProducts = useMemo(
    () =>
      sortedProducts.slice(
        (safeProdPage - 1) * PRODUCTS_PAGE_SIZE,
        safeProdPage * PRODUCTS_PAGE_SIZE,
      ),
    [sortedProducts, safeProdPage, PRODUCTS_PAGE_SIZE],
  );

  // Lookup approved signature for any technician (from Technician record or Permissions usersList)
  const findApprovedTechSignature = (techId?: string, techName?: string): string => {
    if (techId) {
      const tech = technicians.find((tc) => tc.id === techId);
      if (tech?.approvedSignature) return tech.approvedSignature;
      if (tech?.userId) {
        const u = usersList.find((usr) => usr.uid === tech.userId || usr.id === tech.userId);
        if (u?.approvedSignature) return u.approvedSignature;
      }
    }
    if (techName) {
      const normalized = techName.trim().toLowerCase();
      const techByName = technicians.find(
        (tc) => tc.name.trim().toLowerCase() === normalized && Boolean(tc.approvedSignature),
      );
      if (techByName?.approvedSignature) return techByName.approvedSignature;
      const u = usersList.find(
        (usr) => usr.displayName.trim().toLowerCase() === normalized && Boolean(usr.approvedSignature),
      );
      if (u?.approvedSignature) return u.approvedSignature;
    }
    return currentUserProfile?.approvedSignature || '';
  };

  // Horizontal Top Bar Navigation Items (Moved up from sidebar as requested)
  type NavItemDef = {
    id: AdminTab;
    label: string;
    badge?: number;
    urgentTone?: 'rose' | 'amber';
    accentTone?: 'emerald' | 'rose';
    allowed: boolean;
    icon: React.ReactNode;
  };

  const activeTicketsCount = tickets.filter(
    (tk) => !['delivered', 'cancelled'].includes(tk.status),
  ).length;
  const activeOrdersCount = orders.filter(
    (o) => !['completed', 'cancelled'].includes(o.status),
  ).length;
  const openShortagesCount = shortages.filter((s) => s.status === 'open').length;

  const topBarItems: NavItemDef[] = [
    {
      id: 'tickets',
      label: t('متابعة الصيانة', 'Maintenance'),
      badge: activeTicketsCount,
      allowed: hasMenuPerm(currentUserProfile, isOwner, 'menu_tickets', permissions.manageMaintenance),
      icon: <Wrench className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'orders',
      label: t('متابعة المتجر', 'Store Orders'),
      badge: activeOrdersCount,
      allowed: hasMenuPerm(currentUserProfile, isOwner, 'menu_orders', permissions.manageOrders),
      icon: <ShoppingBag className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'daily_report',
      label: t('تقرير اليومية', 'Daily Report'),
      allowed: hasMenuPerm(
        currentUserProfile,
        isOwner,
        'menu_daily_report',
        Boolean(permissions.viewDailyReport),
      ),
      icon: <BookOpenCheck className="h-3.5 w-3.5 shrink-0" />,
    },
    {
      id: 'technicians',
      label: t('الفنيين', 'Technicians'),
      badge: technicians.length,
      allowed: hasMenuPerm(
        currentUserProfile,
        isOwner,
        'menu_technicians',
        permissions.manageTechnicians,
      ),
      icon: <Navigation className="h-3.5 w-3.5 shrink-0" />,
    },
  ];
  const visibleTopBarItems = topBarItems.filter((i) => i.allowed);

  // Ordered ERP Navigation Groups — Fixed Right Sidebar (AR RTL)
  const navGroups: {
    id: string;
    groupTitle: string;
    shortTitle: string;
    items: NavItemDef[];
  }[] = [
    {
      id: 'operations',
      groupTitle: t('الفواتير والسندات', 'Invoices & Vouchers'),
      shortTitle: t('الفواتير', 'Invoices'),
      items: [
        {
          id: 'sales',
          label: t('بيع', 'Sales'),
          badge: invoices.length,
          accentTone: 'emerald',
          allowed: hasMenuPerm(currentUserProfile, isOwner, 'menu_sales', Boolean(permissions.manageInvoices)),
          icon: <FileText className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'purchases',
          label: t('شراء', 'Purchase'),
          badge: purchases.length,
          accentTone: 'rose',
          allowed: hasMenuPerm(
            currentUserProfile,
            isOwner,
            'menu_purchases',
            Boolean(
              permissions.manageInvoices ||
                permissions.manageSuppliers ||
                permissions.manageAccounting,
            ),
          ),
          icon: <Truck className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'quotations',
          label: t('عرض أسعار', 'Quotations'),
          badge: quotations.length,
          allowed: hasMenuPerm(
            currentUserProfile,
            isOwner,
            'menu_quotations',
            Boolean(permissions.manageQuotations || permissions.manageInvoices),
          ),
          icon: <FileSpreadsheet className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'receipt_voucher',
          label: t('سند قبض', 'Receipt Voucher'),
          badge: receipts.length,
          accentTone: 'emerald',
          allowed: hasMenuPerm(
            currentUserProfile,
            isOwner,
            'menu_receipts',
            Boolean(permissions.manageAccounting),
          ),
          icon: <Receipt className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'payment_voucher',
          label: t('سند صرف', 'Payment Voucher'),
          badge: expenses.length,
          accentTone: 'rose',
          allowed: hasMenuPerm(
            currentUserProfile,
            isOwner,
            'menu_expenses',
            Boolean(permissions.manageAccounting),
          ),
          icon: <Coins className="h-4 w-4 shrink-0" />,
        },
      ],
    },
    {
      id: 'management',
      groupTitle: t('المخزون والحسابات', 'Inventory & Accounts'),
      shortTitle: t('المخزون', 'Inventory'),
      items: [
        {
          id: 'products',
          label: t('البضاعة', 'Inventory'),
          badge: products.length,
          allowed: hasMenuPerm(currentUserProfile, isOwner, 'menu_products', permissions.manageProducts),
          icon: <Package className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'stocktake',
          label: t('الجرد', 'Stocktake'),
          allowed: hasMenuPerm(currentUserProfile, isOwner, 'menu_stocktake', permissions.manageProducts),
          icon: <ClipboardCheck className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'shortages',
          label: t('النواقص', 'Shortages'),
          badge: openShortagesCount,
          urgentTone: openShortagesCount > 0 ? 'amber' : undefined,
          allowed: hasMenuPerm(currentUserProfile, isOwner, 'menu_shortages', permissions.manageProducts),
          icon: <AlertCircle className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'customers_dir',
          label: t('العملاء', 'Customers'),
          badge: customersLedger.length,
          allowed: hasMenuPerm(
            currentUserProfile,
            isOwner,
            'menu_customers',
            Boolean(
              permissions.manageAccounting ||
                currentUserProfile?.granularPermissions?.menu_parties,
            ),
          ),
          icon: <Users className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'suppliers_dir',
          label: t('الموردون', 'Suppliers'),
          badge: suppliers.length,
          allowed: hasMenuPerm(
            currentUserProfile,
            isOwner,
            'menu_suppliers',
            Boolean(
              permissions.manageSuppliers ||
                currentUserProfile?.granularPermissions?.menu_parties,
            ),
          ),
          icon: <Truck className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'treasury',
          label: t('الخزينة', 'Treasury'),
          allowed: hasMenuPerm(
            currentUserProfile,
            isOwner,
            'menu_treasury',
            Boolean(permissions.manageAccounting),
          ),
          icon: <Wallet className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'reports',
          label: t('التقارير', 'Reports'),
          allowed: hasMenuPerm(currentUserProfile, isOwner, 'menu_reports', canViewTotals),
          icon: <BarChart3 className="h-4 w-4 shrink-0" />,
        },
      ],
    },
    {
      id: 'system',
      groupTitle: t('النظام والصلاحيات', 'System & Access'),
      shortTitle: t('النظام', 'System'),
      items: [
        {
          id: 'alerts',
          label: t('التنبيهات', 'Alerts'),
          badge: alertsSummary.totalAlerts,
          urgentTone: alertsSummary.totalAlerts > 0 ? 'rose' : undefined,
          allowed: hasMenuPerm(
            currentUserProfile,
            isOwner,
            'menu_alerts',
            Boolean(permissions.manageMaintenance || permissions.manageProducts),
          ),
          icon: <Bell className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'users',
          label: t('الصلاحيات', 'Permissions'),
          badge: usersList.length + staffInvites.length,
          allowed: hasMenuPerm(currentUserProfile, isOwner, 'menu_users', permissions.manageUsers),
          icon: <Shield className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'backup',
          label: t('النسخ الاحتياطي', 'Backup'),
          allowed: hasMenuPerm(currentUserProfile, isOwner, 'menu_backup', isOwner),
          icon: <HardDrive className="h-4 w-4 shrink-0" />,
        },
      ],
    },
  ];

  const visibleNavGroups = navGroups
    .map((g) => ({ ...g, items: g.items.filter((i) => i.allowed) }))
    .filter((g) => g.items.length > 0);

  const allNavItems = [...visibleTopBarItems, ...visibleNavGroups.flatMap((g) => g.items)];
  const allowedTabIds = allNavItems.map((i) => i.id);
  const defaultTab: AdminTab = allowedTabIds.includes('sales')
    ? 'sales'
    : allowedTabIds[0] || 'tickets';

  const [tab, setTab] = useState<AdminTab>(() => {
    try {
      const saved = localStorage.getItem('mtc_admin_last_tab_v1') as AdminTab | null;
      if (saved && allowedTabIds.includes(saved)) return saved;
    } catch {
      // ignore storage errors
    }
    return defaultTab;
  });
  const [openTabs, setOpenTabs] = useState<AdminTab[]>(() => {
    try {
      const saved = localStorage.getItem('mtc_admin_last_tab_v1') as AdminTab | null;
      if (saved && allowedTabIds.includes(saved)) return [saved];
    } catch {
      // ignore storage errors
    }
    return [defaultTab];
  });

  useEffect(() => {
    try {
      localStorage.setItem('mtc_admin_last_tab_v1', tab);
    } catch {
      // ignore storage errors
    }
  }, [tab]);
  const [tabRefreshKeys, setTabRefreshKeys] = useState<Record<string, number>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [receiptTicket, setReceiptTicket] = useState<MaintenanceTicket | null>(null);
  const [ticketInvoiceModal, setTicketInvoiceModal] = useState<{
    ticket: MaintenanceTicket;
    invoice: Invoice;
  } | null>(null);
  const [orderInvoiceModal, setOrderInvoiceModal] = useState<Invoice | null>(null);
  const [convertingOrderId, setConvertingOrderId] = useState<string | null>(null);
  const [initialEditInvoiceId, setInitialEditInvoiceId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [seedingSampleOps, setSeedingSampleOps] = useState(false);
  const [refreshingImages, setRefreshingImages] = useState(false);
  const [storeImageSizePreset, setStoreImageSizePreset] = useState<WebImageSizePreset>('balanced');
  const [activeProductRowIdx, setActiveProductRowIdx] = useState<number>(-1);
  const [splitOpsMode, setSplitOpsMode] = useState<'split' | 'tickets' | 'orders'>('split');
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const handleApplyVoiceTicket = useCallback(
    async (raw: unknown) => {
      if (!onAdminCreateTicket) return;
      const data = raw as VoiceTicketResult;
      const cleanName = (data.customerName || '').trim().slice(0, 100);
      const cleanPhone = (data.customerPhone || '')
        .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
        .replace(/[^\d+]/g, '')
        .slice(0, 24);
      const cleanIssue = (data.issueSummary || '').trim().slice(0, 500);
      const cleanDevice = (data.deviceType || 'لابتوب').trim().slice(0, 80);
      const cleanBrand = (data.deviceBrand || '').trim().slice(0, 80);
      const cleanMode: ServiceMode = data.serviceMode === 'on_site' ? 'on_site' : 'in_shop';
      const cleanArea = (data.area || 'صلالة').trim().slice(0, 120);
      const cleanAddr = (data.address || (cleanMode === 'on_site' ? cleanArea : 'داخل المحل'))
        .trim()
        .slice(0, 250);
      const cleanQuote = Math.max(0, Number(data.quoteAmount) || 0);
      const cleanNote = (data.quoteNote || '').trim().slice(0, 400);
      const matchedTech = data.matchedTechId
        ? technicians.find((tc) => tc.id === data.matchedTechId)
        : undefined;

      if (
        cleanName.length >= 2 &&
        cleanPhone.replace(/\D/g, '').length >= 7 &&
        cleanIssue.length >= 2
      ) {
        setSavingNewTicket(true);
        try {
          const code = await onAdminCreateTicket({
            customerName: cleanName,
            customerPhone: cleanPhone,
            serviceMode: cleanMode,
            deviceType: cleanDevice,
            deviceBrand: cleanBrand || 'غير محدد',
            issueSummary: cleanIssue,
            area: cleanArea,
            address: cleanAddr,
            preferredSlot: cleanMode === 'on_site' ? 'زيارة موقع العميل' : 'فوري — داخل المحل',
            quoteAmount: cleanQuote,
            quoteNote: cleanNote,
            assignedTechId: matchedTech ? matchedTech.id : '',
            assignedTechName: matchedTech ? matchedTech.name : '',
          });
          if (code) {
            onNotify(`تم تسجيل كرت الصيانة ${code} بالصوت تلقائياً للعميل «${cleanName}».`, 'success');
            return;
          }
        } finally {
          setSavingNewTicket(false);
        }
      }

      setNewTicketForm({
        customerName: cleanName,
        customerPhone: cleanPhone,
        serviceMode: cleanMode,
        deviceType: cleanDevice,
        deviceBrand: cleanBrand,
        issueSummary: cleanIssue,
        area: cleanArea,
        address: cleanAddr,
        preferredSlot: cleanMode === 'on_site' ? 'زيارة موقع العميل' : 'فوري — داخل المحل',
        quoteAmount: String(cleanQuote),
        quoteNote: cleanNote,
        assignedTechId: matchedTech ? matchedTech.id : '',
      });
      setNewTicketModalOpen(true);
      onNotify(
        'تم تفريغ بيانات التذكرة من الصوت — أكمل الحقل الناقص (مثل رقم الهاتف) ثم اضغط حفظ.',
        'info',
      );
    },
    [onAdminCreateTicket, technicians, onNotify],
  );

  useEffect(() => {
    return subscribeGlobalVoiceCommand('ticket', (payload) => {
      void handleApplyVoiceTicket(payload);
    });
  }, [handleApplyVoiceTicket]);

  useEffect(() => {
    if (!initialTab) return;
    const requested = initialTab as AdminTab;
    if (allowedTabIds.includes(requested)) {
      setOpenTabs((prev) => {
        const valid = prev.filter((id) => allowedTabIds.includes(id));
        if (valid.includes(requested)) return valid;
        if (valid.length >= 10) return [...valid.slice(1), requested];
        return [...valid, requested];
      });
      setTab(requested);
      setExpandedId(null);
    }
    onClearInitialTab?.();
  }, [initialTab]);

  const activeTab = allowedTabIds.includes(tab) ? tab : defaultTab;
  const effectiveOpenTabs = useMemo(() => {
    const valid = openTabs.filter((id) => allowedTabIds.includes(id));
    if (!valid.includes(activeTab)) {
      return [...valid, activeTab];
    }
    return valid.length > 0 ? valid : [defaultTab];
  }, [openTabs, allowedTabIds, activeTab, defaultTab]);

  const activeGroup =
    visibleNavGroups.find((g) => g.items.some((i) => i.id === activeTab)) || visibleNavGroups[0];
  const activeNavItem =
    allNavItems.find((i) => i.id === activeTab) || allNavItems[0];

  // Auto-collapse heavy top navigation bars on phones while writing invoices, quotations, or vouchers
  const isDocumentEntryTab =
    activeTab === 'sales' ||
    activeTab === 'purchases' ||
    activeTab === 'quotations' ||
    activeTab === 'receipt_voucher' ||
    activeTab === 'payment_voucher';
  const [mobileChromeExpanded, setMobileChromeExpanded] = useState(false);

  useEffect(() => {
    setMobileChromeExpanded(false);
  }, [activeTab]);

  const isMobileDocFocus = isDocumentEntryTab && !mobileChromeExpanded;

  useEffect(() => {
    document.body.classList.toggle('mobile-doc-focus', isMobileDocFocus);
    return () => {
      document.body.classList.remove('mobile-doc-focus');
    };
  }, [isMobileDocFocus]);

  const MAX_OPEN_TABS = 10;

  const handleCloseAllTabs = () => {
    setOpenTabs([activeTab]);
    onNotify('تم إغلاق التبويبات الأخرى بنجاح.', 'info');
  };

  const handleSelectTab = (nextTab: AdminTab) => {
    const valid = openTabs.filter((id) => allowedTabIds.includes(id));
    if (!valid.includes(nextTab) && valid.length >= MAX_OPEN_TABS) {
      onNotify(
        `لا يُسمح بفتح أكثر من ${MAX_OPEN_TABS} تبويبات في نفس الوقت — أغلق أحد التبويبات المفتوحة أولاً.`,
        'warning',
      );
      setMobileDrawerOpen(false);
      return;
    }
    setOpenTabs(valid.includes(nextTab) ? valid : [...valid, nextTab]);
    setTab(nextTab);
    setExpandedId(null);
    setMobileDrawerOpen(false);
  };

  const handleCloseTab = (tabToClose: AdminTab) => {
    const remaining = effectiveOpenTabs.filter((id) => id !== tabToClose);
    if (remaining.length === 0) {
      setOpenTabs([defaultTab]);
      setTab(defaultTab);
      return;
    }
    setOpenTabs(remaining);
    if (activeTab === tabToClose) {
      const closedIdx = effectiveOpenTabs.indexOf(tabToClose);
      const nextActive = remaining[Math.max(0, closedIdx - 1)] || remaining[0];
      setTab(nextActive);
    }
  };

  const handleRefreshActiveTab = () => {
    setTabRefreshKeys((prev) => ({
      ...prev,
      [activeTab]: (prev[activeTab] || 0) + 1,
    }));
    onNotify(`تم تحديث شاشة "${activeNavItem?.label || ''}" بنجاح.`, 'info');
  };

  const handleStepOpenTab = (delta: -1 | 1) => {
    if (effectiveOpenTabs.length <= 1) return;
    const idx = effectiveOpenTabs.indexOf(activeTab);
    const nextIdx = (idx + delta + effectiveOpenTabs.length) % effectiveOpenTabs.length;
    setTab(effectiveOpenTabs[nextIdx]);
  };

  const handleSelectGroup = (groupId: string) => {
    const grp = visibleNavGroups.find((g) => g.id === groupId);
    if (!grp || grp.items.length === 0) return;
    if (!grp.items.some((i) => i.id === activeTab)) {
      handleSelectTab(grp.items[0].id);
    }
  };

  // Product editor state (compact vibrant ProductQuickModal)
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [importingExcel, setImportingExcel] = useState(false);
  const [productWorkbook, setProductWorkbook] = useState<LoadedExcelWorkbook | null>(null);
  const [autoClassifying, setAutoClassifying] = useState(false);
  const excelInputRef = useRef<HTMLInputElement | null>(null);

  // Inline quote, tech assignment, and spare parts drafts per ticket
  const [quoteDrafts, setQuoteDrafts] = useState<
    Record<
      string,
      {
        status: TicketStatus;
        quoteAmount: string;
        quoteNote: string;
        preferredSlot: string;
        assignedTechId: string;
        partsUsed: TicketPartUsed[];
      }
    >
  >({});
  const [selectedPartIdByTicket, setSelectedPartIdByTicket] = useState<Record<string, string>>({});
  const [selectedPartQtyByTicket, setSelectedPartQtyByTicket] = useState<Record<string, string>>({});

  const resetForm = () => {
    setEditingProduct(null);
  };

  const handleEditProduct = (p: Product) => {
    setEditingProduct(p);
    setProductFormOpen(true);
  };

  // Global keyboard-first ERP navigation & table controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Let ProductQuickModal manage its own Esc / Ctrl+S when open
      if (productFormOpen) return;

      // Escape: close active modals/panels cleanly
      if (e.key === 'Escape') {
        if (categoriesModalOpen) {
          e.preventDefault();
          setCategoriesModalOpen(false);
          return;
        }
        if (clearModalOpen) {
          e.preventDefault();
          setClearModalOpen(false);
          return;
        }
        if (newTicketModalOpen && !savingNewTicket) {
          e.preventDefault();
          setNewTicketModalOpen(false);
          return;
        }
        if (expandedId) {
          e.preventDefault();
          setExpandedId(null);
          return;
        }
        if (quickPriceId) {
          e.preventDefault();
          setQuickPriceId(null);
          setQuickPriceVal('');
          return;
        }
        if (confirmBulkDeleteProducts) {
          e.preventDefault();
          setConfirmBulkDeleteProducts(false);
          return;
        }
      }

      // Alt+1..9: jump to open MDI tab directly
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (effectiveOpenTabs[idx]) {
          e.preventDefault();
          setTab(effectiveOpenTabs[idx]);
          setExpandedId(null);
        }
        return;
      }

      // Alt+ArrowLeft / Alt+ArrowRight: cycle open MDI tabs
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (effectiveOpenTabs.length > 1) {
          e.preventDefault();
          handleStepOpenTab(e.key === 'ArrowLeft' ? 1 : -1);
        }
        return;
      }

      // Alt+W: close current active MDI tab (works on English & Arabic keyboards)
      if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyW' || e.key.toLowerCase() === 'w')) {
        if (effectiveOpenTabs.length > 1) {
          e.preventDefault();
          handleCloseTab(activeTab);
        }
        return;
      }

      const findVisibleSearchInput = (): HTMLInputElement | null => {
        const candidates = [
          ...Array.from(document.querySelectorAll<HTMLInputElement>('[data-primary-search="true"]')),
          ...Array.from(document.querySelectorAll<HTMLInputElement>('input[type="search"]')),
        ];
        return candidates.find((el) => el.offsetParent !== null) || null;
      };

      // Ctrl+K: focus primary VISIBLE search input on the current screen (English & Arabic)
      if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyK' || e.key.toLowerCase() === 'k')) {
        const primary = findVisibleSearchInput();
        if (primary) {
          e.preventDefault();
          primary.focus();
          primary.select();
        }
        return;
      }

      // F2: quick add new item on Products or Tickets tabs (Stocktake & Shortages handle F2 themselves)
      if (e.key === 'F2' && activeTab !== 'stocktake' && activeTab !== 'shortages') {
        if (activeTab === 'products' && canAddProductPerm) {
          e.preventDefault();
          resetForm();
          setProductFormOpen(true);
          return;
        }
        if (activeTab === 'tickets' && onAdminCreateTicket) {
          e.preventDefault();
          setNewTicketModalOpen(true);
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

      // "/" focuses active screen VISIBLE search box
      if (e.key === '/') {
        const primary = findVisibleSearchInput();
        if (primary) {
          e.preventDefault();
          primary.focus();
          primary.select();
        }
        return;
      }

      // Products table keyboard navigation (only when Products tab is active & modal not open)
      if (activeTab === 'products' && !productFormOpen && !categoriesModalOpen) {
        if (e.key === 'F7' && (canAddProductPerm || canEditProductPerm)) {
          e.preventDefault();
          setCategoriesModalOpen(true);
          return;
        }
      }
      if (activeTab === 'products' && !productFormOpen && !categoriesModalOpen && pagedProducts.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setActiveProductRowIdx((prev) =>
            prev < 0 ? 0 : Math.min(pagedProducts.length - 1, prev + 1),
          );
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setActiveProductRowIdx((prev) => (prev <= 0 ? 0 : prev - 1));
          return;
        }
        if (
          (e.key === 'PageDown' ||
            (e.key === 'ArrowLeft' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)) &&
          prodTotalPages > 1 &&
          safeProdPage < prodTotalPages
        ) {
          e.preventDefault();
          setProdPage((p) => Math.min(prodTotalPages, p + 1));
          setActiveProductRowIdx(0);
          return;
        }
        if (
          (e.key === 'PageUp' ||
            (e.key === 'ArrowRight' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey)) &&
          prodTotalPages > 1 &&
          safeProdPage > 1
        ) {
          e.preventDefault();
          setProdPage((p) => Math.max(1, p - 1));
          setActiveProductRowIdx(0);
          return;
        }
        const activeIdx =
          activeProductRowIdx >= 0
            ? activeProductRowIdx
            : selectedProductIds.size === 1
              ? pagedProducts.findIndex((pr) => selectedProductIds.has(pr.id))
              : -1;
        const activeProd = activeIdx >= 0 ? pagedProducts[activeIdx] || null : null;

        // F6 or C (or Arabic ؤ) opens inline category dropdown for the highlighted product
        if (
          (e.key === 'F6' ||
            (!e.ctrlKey &&
              !e.metaKey &&
              !e.altKey &&
              (e.key.toLowerCase() === 'c' || e.key === 'ؤ'))) &&
          canEditProductPerm
        ) {
          e.preventDefault();
          const targetIdx = activeIdx >= 0 ? activeIdx : 0;
          if (activeProductRowIdx < 0) setActiveProductRowIdx(targetIdx);
          window.requestAnimationFrame(() => {
            const sel = document.querySelector<HTMLSelectElement>(
              `select[data-prod-cat-select="${targetIdx}"]`,
            );
            if (sel) {
              sel.focus();
              try {
                (sel as HTMLSelectElement & { showPicker?: () => void }).showPicker?.();
              } catch {
                // showPicker not supported in all browsers; focus alone allows ↑↓ selection
              }
            }
          });
          return;
        }

        if (activeProd) {
          if (e.key === ' ') {
            e.preventDefault();
            toggleSelectProduct(activeProd.id);
            return;
          }
          if (e.key === 'Enter' && canEditProductPerm && !activeProd.isDemo) {
            e.preventDefault();
            handleEditProduct(activeProd);
            return;
          }
          if (e.key === 'F4' && canEditProductPerm && !activeProd.isDemo) {
            e.preventDefault();
            setQuickPriceId(activeProd.id);
            setQuickPriceVal(String(activeProd.price));
            return;
          }
        } else if (e.key === 'F4' && canEditProductPerm) {
          e.preventDefault();
          onNotify('اضغط على الصنف مرة واحدة لتحديده ثم اضغط F4 لتعديل السعر السريع.', 'info');
          return;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    productFormOpen,
    categoriesModalOpen,
    clearModalOpen,
    newTicketModalOpen,
    savingNewTicket,
    expandedId,
    quickPriceId,
    confirmBulkDeleteProducts,
    effectiveOpenTabs,
    activeTab,
    canAddProductPerm,
    canEditProductPerm,
    onAdminCreateTicket,
    pagedProducts,
    activeProductRowIdx,
    selectedProductIds,
    safeProdPage,
    prodTotalPages,
    onNotify,
  ]);

  // Deterministically keep highlighted product row visible on row move & page flip
  const prevProdPageRef = useRef<number>(safeProdPage);
  useEffect(() => {
    const pageChanged = prevProdPageRef.current !== safeProdPage;
    prevProdPageRef.current = safeProdPage;
    if (activeTab !== 'products') return;
    if (activeProductRowIdx < 0 && !pageChanged) return;
    scrollActiveRowIntoView(productsTableContainerRef.current, 'products', {
      forceCenter: pageChanged,
    });
  }, [activeTab, activeProductRowIdx, safeProdPage]);

  const handleImportProductsExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingExcel(true);
    try {
      const wb = await loadExcelWorkbook(file);
      if (wb.sheets.length === 0) {
        onNotify('ملف الإكسل فارغ أو لا يحتوي على صفوف بيانات مقروءة.', 'warning');
        return;
      }
      setProductWorkbook(wb);
    } catch {
      onNotify('تعذّر قراءة ملف الإكسل، تأكد من حفظه بصيغة xlsx أو xls أو csv وحاول مجدداً.', 'error');
    } finally {
      setImportingExcel(false);
    }
  };

  const handleConfirmProductsImport = async (
    rows: ImportedProductRow[],
    onProgress: BulkImportProgressCb,
  ): Promise<BulkSaveResult> => {
    const payloads: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[] = rows.map((row) => {
      const smartCategory = classifyProductNature(
        row.name,
        row.specs,
        row.brand,
        row.category,
        customCategories,
      );
      return {
        name: row.name,
        brand: row.brand,
        category: smartCategory,
        price: row.price,
        costPrice: row.costPrice,
        stockQty: row.stockQty,
        status: row.stockQty === 0 ? 'out_of_stock' : row.stockQty <= 3 ? 'low_stock' : 'in_stock',
        warranty: row.warranty,
        specs: row.specs,
        imageUrl: getCategoryDefaultImage(smartCategory, row.name, row.specs, customCategories),
        featured: false,
      };
    });

    let result: BulkSaveResult = { saved: 0, failed: 0 };
    if (onBulkImportProducts) {
      result = await onBulkImportProducts(payloads, onProgress);
    } else {
      let saved = 0;
      let failed = 0;
      let firstError: string | undefined;
      for (const p of payloads) {
        try {
          await onSaveProduct(p);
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
      const suffix = result.failed > 0 ? ` (تعذّر حفظ ${result.failed} صف)` : '';
      onNotify(`تم استيراد ${result.saved} صنف وتصنيفها وتعيين صورها تلقائياً بنجاح${suffix}`, 'success');
    } else {
      onNotify('تعذّر حفظ الأصناف المستوردة، راجع تفاصيل الخطأ في نافذة الاستيراد.', 'error');
    }
    return result;
  };

  const handleAutoClassifyAllProducts = async () => {
    if (products.length === 0) return;
    setAutoClassifying(true);
    try {
      let updated = 0;
      let matchedCustomCount = 0;
      for (const p of products) {
        if (p.isDemo) continue;
        const isExistingCustomCategory = customCategories.some((c) => c.slug === p.category);
        const detectedCategory = classifyProductNature(
          p.name,
          p.specs,
          p.brand,
          '',
          customCategories,
        );
        const isNowCustom = customCategories.some((c) => c.slug === detectedCategory);
        // Preserve manually placed custom-category items unless another custom category matches cleanly
        const finalCategory =
          isExistingCustomCategory && !isNowCustom ? p.category : detectedCategory;
        const suggestedImage = getCategoryDefaultImage(finalCategory, p.name, p.specs, customCategories);
        const needsCategoryChange = p.category !== finalCategory;
        const needsImageChange =
          !p.imageUrl ||
          p.imageUrl === IMAGES.laptopPro ||
          p.imageUrl === IMAGES.accessoriesKit ||
          p.imageUrl !== suggestedImage;

        if (needsCategoryChange || needsImageChange) {
          await onSaveProduct(
            {
              name: p.name,
              brand: p.brand,
              category: finalCategory,
              price: p.price,
              costPrice: p.costPrice ?? 0,
              stockQty: p.stockQty,
              isService: isServiceProduct(p),
              status: p.status,
              warranty: p.warranty,
              specs: p.specs,
              imageUrl: suggestedImage,
              featured: p.featured,
            },
            p.id,
          );
          updated++;
          if (needsCategoryChange && isNowCustom) matchedCustomCount++;
        }
      }
      if (updated > 0) {
        const extra =
          matchedCustomCount > 0 ? ` (منها ${matchedCustomCount} صنف طابق تصنيفاتك المخصصة)` : '';
        onNotify(`تم توزيع ${updated} صنف على أقسامها الطبيعية بذكاء${extra}.`, 'success');
      } else {
        onNotify('جميع الأصناف مصنّفة وصورها محدثة بالفعل.', 'info');
      }
    } catch {
      onNotify('تعذّر تحديث بعض الأصناف، يرجى المحاولة مرة أخرى.', 'error');
    } finally {
      setAutoClassifying(false);
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await onSeedCatalog();
    } catch {
      onNotify('تعذّر نشر المنتجات النموذجية، يرجى المحاولة مرة أخرى.', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleSafeDelete = async (id: string) => {
    try {
      await onDeleteProduct(id);
    } catch {
      onNotify('تعذّر حذف المنتج، تأكد من الصلاحيات والاتصال.', 'error');
    }
  };

  const openInvoiceForTicket = async (ticket: MaintenanceTicket, autoCreateIfMissing = false) => {
    const existing = invoices.find(
      (inv) =>
        inv.linkedType === 'maintenance' &&
        (inv.linkedId === ticket.id || inv.linkedCode === ticket.ticketCode),
    );
    if (existing) {
      setTicketInvoiceModal({ ticket, invoice: existing });
      return;
    }

    const fallbackName = ticket.assignedTechName || user.displayName || 'إدارة المركز';
    const approvedSig =
      ticket.staffSignature ||
      findApprovedTechSignature(ticket.assignedTechId, ticket.assignedTechName);

    if (autoCreateIfMissing && Boolean(permissions.manageInvoices)) {
      const amount = Math.max(0, Number(ticket.quoteAmount) || 0);
      const invoiceCode = generateCode('INV');
      const parts = ticket.partsUsed || [];
      const partsCostTotal = parts.reduce((s, p) => s + (p.unitCost || 0) * (p.qty || 1), 0);

      const lineItems =
        parts.length > 0
          ? [
              ...parts.map((p) => ({
                description: `قطعة غيار: ${p.name}`.slice(0, 160),
                qty: p.qty,
                unitPrice: p.unitPrice,
                unitCost: p.unitCost,
              })),
              ...(amount - parts.reduce((s, p) => s + p.unitPrice * p.qty, 0) > 0
                ? [
                    {
                      description: `أجرة صيانة وفحص ${ticket.deviceType} ${ticket.deviceBrand}`.slice(0, 160),
                      qty: 1,
                      unitPrice: Math.max(
                        0,
                        Number(
                          (amount - parts.reduce((s, p) => s + p.unitPrice * p.qty, 0)).toFixed(3),
                        ),
                      ),
                    },
                  ]
                : []),
            ]
          : [
              {
                description: `صيانة ${ticket.deviceType} ${ticket.deviceBrand}${
                  ticket.quoteNote ? ` — ${ticket.quoteNote}` : ''
                }`.slice(0, 160),
                qty: 1,
                unitPrice: amount,
              },
            ];

      const subtotal = lineItems.reduce((s, it) => s + it.qty * it.unitPrice, 0);
      const hasStaffSig =
        Boolean(approvedSig) &&
        approvedSig.startsWith('data:image/png;base64,') &&
        approvedSig.length <= 100000;
      const hasCustSig =
        Boolean(ticket.customerSignature) &&
        ticket.customerSignature!.startsWith('data:image/png;base64,') &&
        ticket.customerSignature!.length <= 100000;
      const cleanCustomerName = (ticket.customerName || 'عميل').trim().slice(0, 100);
      const cleanCustomerPhone = (ticket.customerPhone || '0000000').trim().slice(0, 24);
      const cleanNotes = (
        ticket.quoteNote ||
        'الجهاز جاهز للتسليم بعد الفحص والاختبار لدى مركز التقنية الحديثة - صلالة.'
      ).slice(0, 500);

      try {
        const createPayload: Record<string, unknown> = {
          invoiceCode,
          linkedType: 'maintenance',
          linkedId: ticket.id.slice(0, 128),
          linkedCode: ticket.ticketCode.slice(0, 24),
          customerName: cleanCustomerName,
          customerPhone: cleanCustomerPhone,
          items: lineItems,
          subtotal,
          discount: 0,
          taxPercent: 0,
          taxAmount: 0,
          totalAmount: subtotal,
          costTotal: partsCostTotal,
          paymentMethod: 'cash',
          paymentAccount: 'cash',
          status: ticket.status === 'delivered' ? 'paid' : 'issued',
          templateId: 'classic_blue',
          warrantyPeriod: '3 أشهر',
          notes: cleanNotes,
          printCount: 0,
          createdBy: user.uid,
          createdByName: fallbackName.slice(0, 100),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (hasStaffSig) {
          createPayload.staffSignature = approvedSig;
          createPayload.staffSignedName = (
            ticket.staffSignedName || fallbackName
          ).slice(0, 100);
          createPayload.staffSignedAt = serverTimestamp();
        }
        if (hasCustSig) {
          createPayload.customerSignature = ticket.customerSignature;
          createPayload.customerSignedName = (
            ticket.customerSignedName || cleanCustomerName
          ).slice(0, 100);
        }
        const ref = await addDoc(collection(db, 'invoices'), createPayload);
        await onLogDailyActivity({
          actionType: 'invoice',
          documentCode: invoiceCode,
          customerName: cleanCustomerName,
          amount: subtotal,
          summary: `إصدار فاتورة صيانة تلقائية للتذكرة ${ticket.ticketCode}`,
        });
        const createdInvoice: Invoice = {
          id: ref.id,
          invoiceCode,
          linkedType: 'maintenance',
          linkedId: ticket.id,
          linkedCode: ticket.ticketCode,
          customerName: cleanCustomerName,
          customerPhone: cleanCustomerPhone,
          items: lineItems,
          subtotal,
          discount: 0,
          taxPercent: 0,
          taxAmount: 0,
          totalAmount: subtotal,
          costTotal: partsCostTotal,
          paymentMethod: 'cash',
          paymentAccount: 'cash',
          status: ticket.status === 'delivered' ? 'paid' : 'issued',
          templateId: 'classic_blue',
          warrantyPeriod: '3 أشهر',
          notes: cleanNotes,
          printCount: 0,
          ...(hasStaffSig
            ? {
                staffSignature: approvedSig,
                staffSignedName: ticket.staffSignedName || fallbackName,
              }
            : {}),
          ...(hasCustSig
            ? {
                customerSignature: ticket.customerSignature,
                customerSignedName: ticket.customerSignedName || cleanCustomerName,
              }
            : {}),
          createdBy: user.uid,
          createdByName: fallbackName,
          createdAt: null,
          updatedAt: null,
        };
        setTicketInvoiceModal({ ticket, invoice: createdInvoice });
        return;
      } catch {
        // Fallback to direct ticket invoice preview
      }
    }

    setTicketInvoiceModal({
      ticket,
      invoice: buildInvoiceFromTicket(ticket, null, fallbackName, approvedSig),
    });
  };

  const handleStaffSignTicketInvoice = async (inv: Invoice, payload: SignaturePayload) => {
    const cleanName = payload.signedName.trim().slice(0, 100);
    if (!inv.id.startsWith('ticket-inv-') && Boolean(permissions.manageInvoices)) {
      await updateDoc(doc(db, 'invoices', inv.id), {
        staffSignature: payload.signatureDataUrl,
        staffSignedName: cleanName,
        staffSignedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (ticketInvoiceModal) {
      await onStaffSignTicket(ticketInvoiceModal.ticket.id, payload);
      setTicketInvoiceModal((prev) =>
        prev
          ? {
              ...prev,
              invoice: {
                ...prev.invoice,
                staffSignature: payload.signatureDataUrl,
                staffSignedName: cleanName,
              },
            }
          : prev,
      );
    }
    onNotify(`تم حفظ توقيع الفني على الفاتورة ${inv.invoiceCode}`, 'success');
  };

  const handleCounterCustomerSignTicket = async (
    ticket: MaintenanceTicket,
    payload?: SignaturePayload,
  ) => {
    const updates: Record<string, unknown> = {
      customerApprovedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (payload) {
      updates.customerSignature = payload.signatureDataUrl;
      updates.customerSignedName = payload.signedName.trim().slice(0, 100);
    }
    if (ticket.status === 'quoted') {
      updates.status = 'in_progress';
    }
    await updateDoc(doc(db, 'maintenance', ticket.id), updates);
    onNotify(
      payload
        ? `تم حفظ توقيع العميل بالموافقة على التذكرة ${ticket.ticketCode}`
        : `تم اعتماد موافقة العميل على التذكرة ${ticket.ticketCode}`,
      'success',
    );
  };

  const handleCustomerSignTicketInvoice = async (inv: Invoice, payload: SignaturePayload) => {
    const cleanName = payload.signedName.trim().slice(0, 100);
    if (!inv.id.startsWith('ticket-inv-') && Boolean(permissions.manageInvoices)) {
      await updateDoc(doc(db, 'invoices', inv.id), {
        customerSignature: payload.signatureDataUrl,
        customerSignedName: cleanName,
        updatedAt: serverTimestamp(),
      });
    }
    if (ticketInvoiceModal && permissions.manageMaintenance) {
      await updateDoc(doc(db, 'maintenance', ticketInvoiceModal.ticket.id), {
        customerSignature: payload.signatureDataUrl,
        customerSignedName: cleanName,
        customerApprovedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    setTicketInvoiceModal((prev) =>
      prev
        ? {
            ...prev,
            invoice: {
              ...prev.invoice,
              customerSignature: payload.signatureDataUrl,
              customerSignedName: cleanName,
            },
            ticket: {
              ...prev.ticket,
              customerSignature: payload.signatureDataUrl,
              customerSignedName: cleanName,
            },
          }
        : prev,
    );
    onNotify(`تم حفظ توقيع العميل بالموافقة على الفاتورة ${inv.invoiceCode}`, 'success');
  };

  const handleRecordTicketInvoicePrint = async (inv: Invoice): Promise<boolean> => {
    const limit = currentUserProfile?.maxPrintCount || 0;
    const currentCount = inv.printCount || 0;
    if (!isOwner && limit > 0 && currentCount >= limit) {
      onNotify(`تم بلوغ الحد الأقصى المسموح به لطباعة هذه الفاتورة (${limit} مرات)`, 'error');
      return false;
    }
    if (!inv.id.startsWith('ticket-inv-') && Boolean(permissions.manageInvoices)) {
      const nextCount = currentCount + 1;
      await updateDoc(doc(db, 'invoices', inv.id), {
        printCount: nextCount,
        lastPrintedBy: (user.displayName || 'إدارة المركز').slice(0, 100),
        lastPrintedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setTicketInvoiceModal((prev) =>
        prev
          ? {
              ...prev,
              invoice: {
                ...prev.invoice,
                printCount: nextCount,
                lastPrintedBy: user.displayName || 'إدارة المركز',
              },
            }
          : prev,
      );
    }
    await onLogDailyActivity({
      actionType: 'print',
      documentCode: inv.invoiceCode,
      customerName: inv.customerName,
      amount: inv.totalAmount,
      summary: `طباعة الفاتورة ${inv.invoiceCode} بواسطة ${user.displayName || 'إدارة المركز'}`,
    });
    return true;
  };

  const handleChangeTicketInvoiceTemplate = async (
    inv: Invoice,
    templateId: InvoiceTemplateId,
  ) => {
    if (!inv.id.startsWith('ticket-inv-') && Boolean(permissions.manageInvoices)) {
      await updateDoc(doc(db, 'invoices', inv.id), {
        templateId,
        updatedAt: serverTimestamp(),
      });
    }
  };

  const handleSafeUpdateTicket = async (
    ticket: MaintenanceTicket,
    updates: {
      status: TicketStatus;
      quoteAmount: number;
      quoteNote: string;
      preferredSlot: string;
      assignedTechId: string;
      assignedTechName: string;
      partsUsed?: TicketPartUsed[];
    },
  ) => {
    try {
      // Automatically embed the assigned technician's approved signature onto the ticket so customers see it on receipts & invoices
      const approvedSig =
        ticket.staffSignature ||
        findApprovedTechSignature(updates.assignedTechId, updates.assignedTechName);
      const staffName =
        ticket.staffSignedName || updates.assignedTechName || user.displayName || 'إدارة المركز';

      await onUpdateTicket(ticket.id, {
        ...updates,
        autoStaffSignature: !ticket.staffSignature && approvedSig ? approvedSig : undefined,
        autoStaffSignedName: !ticket.staffSignature && approvedSig ? staffName : undefined,
      });

      if (updates.status === 'ready') {
        const updatedTicket: MaintenanceTicket = {
          ...ticket,
          ...updates,
          staffSignature: ticket.staffSignature || approvedSig || undefined,
          staffSignedName: ticket.staffSignedName || (approvedSig ? staffName : undefined),
        };
        await openInvoiceForTicket(updatedTicket, true);
      }
    } catch {
      onNotify('تعذّر تحديث تذكرة الصيانة، تأكد من الصلاحيات.', 'error');
    }
  };

  const createOrOpenInvoiceForOrder = async (
    order: OrderRecord,
    autoFromConfirm = false,
  ): Promise<Invoice | null> => {
    const existing = invoices.find(
      (inv) => inv.linkedType === 'order' && inv.linkedId === order.id,
    );
    if (existing) {
      if (!autoFromConfirm) {
        setOrderInvoiceModal(existing);
      } else {
        onNotify(
          `تم تأكيد الطلب ${order.orderCode} (مرتبط مسبقاً بالفاتورة ${existing.invoiceCode})`,
          'success',
        );
      }
      return existing;
    }

    if (!isOwner && !permissions.manageInvoices && !permissions.manageOrders) {
      return null;
    }

    setConvertingOrderId(order.id);
    try {
      const invoiceCode = generateCode('INV');
      const lineItems: InvoiceItem[] = order.items.map((item) => {
        const matchedProd = products.find((p) => p.id === item.productId);
        const unitCost =
          typeof item.costPrice === 'number' && item.costPrice > 0
            ? item.costPrice
            : matchedProd?.costPrice || 0;
        const unitPrice = Number(item.price || 0);
        const qty = Math.max(1, Number(item.qty || 1));
        return {
          ...(item.productId ? { productId: item.productId } : {}),
          description: (item.name || 'صنف من المتجر').slice(0, 160),
          qty,
          unitPrice,
          unitCost,
        };
      });

      const deliveryFee = Number(order.deliveryFee || 0);
      if (order.deliveryMethod === 'delivery' && deliveryFee > 0) {
        lineItems.push({
          description: `رسوم التوصيل${order.deliveryArea ? ` — ${order.deliveryArea}` : ''}`.slice(0, 160),
          qty: 1,
          unitPrice: deliveryFee,
          unitCost: 0,
        });
      }

      if (lineItems.length === 0) {
        lineItems.push({
          description: `طلب متجر رقم ${order.orderCode}`,
          qty: 1,
          unitPrice: Number(order.totalAmount || 0),
          unitCost: 0,
        });
      }

      const subtotal = Number(
        lineItems.reduce((sum, li) => sum + li.qty * li.unitPrice, 0).toFixed(3),
      );
      const costTotal = Number(
        lineItems.reduce((sum, li) => sum + (li.unitCost || 0) * li.qty, 0).toFixed(3),
      );

      let paymentMethod: InvoicePaymentMethod = 'cod';
      let paymentAccount: TreasuryAccount = 'cash';
      let status: 'issued' | 'paid' = 'issued';

      if (order.paymentMethod === 'online_card') {
        paymentMethod = 'card';
        paymentAccount = 'bank_muscat';
        status = 'paid';
      } else if (order.paymentMethod === 'bank_muscat') {
        paymentMethod = 'transfer';
        paymentAccount = 'bank_muscat';
        status = 'paid';
      } else if (order.paymentMethod === 'oman_arab_bank') {
        paymentMethod = 'transfer';
        paymentAccount = 'oman_arab_bank';
        status = 'paid';
      }

      const fallbackName = (
        currentUserProfile?.displayName ||
        user.displayName ||
        'إدارة المركز'
      ).slice(0, 100);
      const cleanCustomerName =
        order.customerName.trim().length >= 2
          ? order.customerName.trim().slice(0, 100)
          : 'عميل المتجر';
      const cleanCustomerPhone =
        order.customerPhone.trim().length >= 5
          ? order.customerPhone.trim().slice(0, 24)
          : '99500475';

      const notesParts = [
        `فاتورة محوّلة تلقائياً من طلب المتجر ${order.orderCode}`,
        order.deliveryMethod === 'delivery'
          ? `توصيل: ${order.deliveryArea || ''} ${order.address || ''}`.trim()
          : 'استلام من المحل',
        order.paymentReference ? `مرجع الدفع: ${order.paymentReference}` : '',
        order.notes ? `ملاحظات: ${order.notes}` : '',
      ].filter(Boolean);
      const cleanNotes = notesParts.join(' | ').slice(0, 500);

      const approvedSig = currentUserProfile?.approvedSignature || '';
      const createPayload: Record<string, unknown> = {
        invoiceCode,
        linkedType: 'order',
        linkedId: order.id.slice(0, 128),
        linkedCode: order.orderCode.slice(0, 24),
        customerName: cleanCustomerName,
        customerPhone: cleanCustomerPhone,
        items: lineItems,
        subtotal,
        discount: 0,
        taxPercent: 0,
        taxAmount: 0,
        totalAmount: subtotal,
        costTotal,
        paymentMethod,
        paymentAccount,
        status,
        templateId: 'classic_blue',
        warrantyPeriod: 'حسب ضمان الصنف',
        notes: cleanNotes,
        printCount: 0,
        createdBy: user.uid,
        createdByName: fallbackName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      if (approvedSig) {
        createPayload.staffSignature = approvedSig;
        createPayload.staffSignedName = fallbackName;
        createPayload.staffSignedAt = serverTimestamp();
      }

      const ref = await addDoc(collection(db, 'invoices'), createPayload);
      await onLogDailyActivity({
        actionType: 'invoice',
        documentCode: invoiceCode,
        customerName: cleanCustomerName,
        amount: subtotal,
        summary: `تحويل طلب المتجر ${order.orderCode} إلى فاتورة مبيعات ${invoiceCode}`,
      });

      const createdInvoice: Invoice = {
        id: ref.id,
        invoiceCode,
        linkedType: 'order',
        linkedId: order.id,
        linkedCode: order.orderCode,
        customerName: cleanCustomerName,
        customerPhone: cleanCustomerPhone,
        items: lineItems,
        subtotal,
        discount: 0,
        taxPercent: 0,
        taxAmount: 0,
        totalAmount: subtotal,
        costTotal,
        paymentMethod,
        paymentAccount,
        status,
        templateId: 'classic_blue',
        warrantyPeriod: 'حسب ضمان الصنف',
        notes: cleanNotes,
        printCount: 0,
        ...(approvedSig
          ? { staffSignature: approvedSig, staffSignedName: fallbackName }
          : {}),
        createdBy: user.uid,
        createdByName: fallbackName,
        createdAt: null,
        updatedAt: null,
      };

      onNotify(
        autoFromConfirm
          ? `تم تأكيد الطلب ${order.orderCode} وتحويله تلقائياً إلى الفاتورة ${invoiceCode}`
          : `تم تحويل الطلب ${order.orderCode} إلى الفاتورة ${invoiceCode} بنجاح`,
        'success',
      );
      setOrderInvoiceModal(createdInvoice);
      return createdInvoice;
    } catch {
      onNotify('تم تحديث الطلب لكن تعذّر إصدار الفاتورة التلقائية، تأكد من الصلاحيات.', 'warning');
      return null;
    } finally {
      setConvertingOrderId(null);
    }
  };

  const handleSafeUpdateOrder = async (
    id: string,
    updates: { status: OrderStatus; notes: string },
  ) => {
    try {
      await onUpdateOrder(id, updates);
      if (updates.status === 'confirmed') {
        const targetOrder = orders.find((ord) => ord.id === id);
        if (targetOrder) {
          await createOrOpenInvoiceForOrder(targetOrder, true);
        }
      }
    } catch {
      onNotify('تعذّر تحديث حالة الطلب، تأكد من الصلاحيات.', 'error');
    }
  };

  const handleSoundThemeChange = (nextTheme: AlertSoundTheme) => {
    setSoundTheme(nextTheme);
    setAlertSoundTheme(nextTheme);
    playTransactionAlert('test');
    onNotify(`تم تغيير نغمة التنبيه إلى: ${ALERT_SOUND_LABELS[nextTheme].ar}`, 'info');
  };

  const renderSidebarGroupList = () => (
    <div className="space-y-4">
      {visibleNavGroups.map((grp, idx) => {
        const isCollapsed = Boolean(collapsedGroups[grp.id]);
        const groupHasAlert = grp.items.some((i) => i.urgentTone && (i.badge || 0) > 0);
        return (
          <div
            key={grp.id}
            className={idx > 0 ? 'pt-3 border-t border-slate-100' : ''}
          >
            <button
              type="button"
              onClick={() => toggleGroupCollapse(grp.id)}
              className="w-full flex items-center justify-between gap-1 px-2 py-1 text-[10.5px] font-bold text-slate-500 hover:text-slate-800 transition-colors"
            >
              <span className="truncate">{grp.groupTitle}</span>
              <span className="inline-flex items-center gap-1 shrink-0">
                {groupHasAlert && isCollapsed && (
                  <span className="text-[10px] font-bold text-rose-600 tabular-nums">!</span>
                )}
                {isCollapsed ? (
                  <ChevronDown className="h-3 w-3 text-slate-400" />
                ) : (
                  <ChevronUp className="h-3 w-3 text-slate-400" />
                )}
              </span>
            </button>

            {!isCollapsed && (
              <div className="mt-0.5 space-y-0.5">
                {grp.items.map((item) => {
                  const isActive = activeTab === item.id;
                  const isOpened = effectiveOpenTabs.includes(item.id);
                  const activeStyle =
                    item.accentTone === 'emerald'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : item.accentTone === 'rose'
                        ? 'bg-rose-700 text-white shadow-xs'
                        : 'bg-sky-600 text-white shadow-xs';
                  const idleStyle =
                    item.accentTone === 'emerald'
                      ? 'text-emerald-950 hover:bg-emerald-50 border-r-2 border-r-emerald-500'
                      : item.accentTone === 'rose'
                        ? 'text-rose-950 hover:bg-rose-50 border-r-2 border-r-rose-600'
                        : 'text-slate-700 hover:bg-slate-100/90 hover:text-slate-900';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectTab(item.id)}
                      className={`w-full flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-[13px] font-bold transition-colors min-h-[36px] whitespace-nowrap ${
                        isActive ? activeStyle : idleStyle
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={
                            isActive
                              ? 'text-white shrink-0'
                              : item.accentTone === 'emerald'
                                ? 'text-emerald-600 shrink-0'
                                : item.accentTone === 'rose'
                                  ? 'text-rose-700 shrink-0'
                                  : 'text-slate-500 shrink-0'
                          }
                        >
                          {item.icon}
                        </span>
                        <span className="truncate">{item.label}</span>
                        {!isActive && isOpened && (
                          <span
                            title="مفتوحة في التبويبات"
                            className="h-1.5 w-1.5 rounded-full bg-sky-500 shrink-0"
                          />
                        )}
                      </span>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span
                          className={`shrink-0 text-[11px] font-bold tabular-nums px-1 py-0.5 rounded-md ${
                            item.urgentTone === 'rose'
                              ? isActive
                                ? 'bg-white/25 text-white'
                                : 'bg-rose-600 text-white'
                              : item.urgentTone === 'amber'
                                ? isActive
                                  ? 'bg-white/25 text-white'
                                  : 'bg-amber-500 text-white'
                                : isActive
                                  ? 'bg-white/20 text-white'
                                  : 'text-slate-500'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  const renderSoundControls = (compact = false) => (
    <div className={compact ? 'flex items-center gap-1.5' : 'space-y-1'}>
      <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1 min-h-[32px]">
        <Volume2 className="h-3.5 w-3.5 text-sky-600 shrink-0" />
        <select
          value={soundTheme}
          onChange={(e) => handleSoundThemeChange(e.target.value as AlertSoundTheme)}
          aria-label={t('اختيار صوت التنبيه', 'Select alert tone')}
          className="w-full min-w-0 bg-transparent text-[11px] font-semibold text-slate-700 focus:outline-none cursor-pointer"
        >
          {(Object.keys(ALERT_SOUND_LABELS) as AlertSoundTheme[]).map((k) => (
            <option key={k} value={k} className="text-slate-900">
              {isAr ? ALERT_SOUND_LABELS[k].ar : ALERT_SOUND_LABELS[k].en}
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        onClick={onToggleSound}
        title={t('تشغيل أو كتم التنبيه الصوتي', 'Toggle sound notifications')}
        className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors min-h-[32px] whitespace-nowrap shrink-0 ${
          compact ? '' : 'w-full'
        } ${
          soundEnabled
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
        }`}
      >
        {soundEnabled ? (
          <BellRing className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        ) : (
          <BellOff className="h-3.5 w-3.5 text-slate-400 shrink-0" />
        )}
        <span className="truncate">{soundEnabled ? t('الصوت مفعّل', 'Sound On') : t('الصوت مكتوم', 'Muted')}</span>
      </button>
    </div>
  );

  return (
    <section
      className={`w-full max-w-none mx-auto ${
        isMobileDocFocus ? 'p-0 lg:px-2 lg:py-1' : 'px-1.5 sm:px-2 py-1'
      }`}
    >
      {/* MOBILE ULTRA-SLIM FOCUS BAR (< lg): Shown during Invoice / Quotation / Voucher writing to maximize screen space */}
      {isDocumentEntryTab && (
        <div
          className={`no-print lg:hidden flex items-center justify-between gap-2 bg-white border-b border-slate-200/90 px-2 h-[38px] ${
            isMobileDocFocus
              ? 'mb-0 rounded-none border-x-0 border-t-0'
              : 'mb-1.5 rounded-xl border shadow-2xs'
          }`}
        >
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 min-w-0 rounded-lg px-1 py-0.5 hover:bg-slate-50 h-8"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-sky-600 text-white shrink-0">
              <Menu className="h-3.5 w-3.5" />
            </span>
            <span className="text-xs font-extrabold text-slate-900 truncate">
              {activeNavItem?.label}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileChromeExpanded((p) => !p)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 h-7 text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors ${
              mobileChromeExpanded
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <span>{mobileChromeExpanded ? t('إخفاء الأزرار', 'Hide Bars') : t('الأزرار', 'Bars')}</span>
            {mobileChromeExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
        </div>
      )}

      {/* MOBILE & TABLET (< lg): Compact Single-Direction Grouped Bar + Side Drawer Trigger */}
      <div
        className={`no-print lg:hidden mb-3 rounded-2xl bg-white border border-slate-200/90 shadow-xs overflow-hidden ${
          isMobileDocFocus ? 'hidden' : 'block'
        }`}
      >
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-slate-100">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-start rounded-xl px-2 py-1.5 hover:bg-slate-50 min-h-[44px]"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-600 text-white shrink-0">
              <Menu className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[11px] font-medium text-slate-500 truncate">
                {activeGroup?.groupTitle}
              </span>
              <span className="block text-sm font-bold text-slate-900 truncate">
                {activeNavItem?.label}
              </span>
            </span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {alertsSummary.totalAlerts > 0 && allowedTabIds.includes('alerts') && (
              <button
                type="button"
                onClick={() => handleSelectTab('alerts')}
                aria-label={t('التنبيهات', 'Alerts')}
                className="inline-flex items-center gap-1 rounded-xl bg-rose-50 border border-rose-200 px-2.5 min-h-[44px] text-xs font-bold text-rose-700 tabular-nums"
              >
                <Bell className="h-4 w-4" />
                <span>{alertsSummary.totalAlerts}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onSwitchUser}
              title={t('تبديل المستخدم', 'Switch User')}
              aria-label={t('تبديل المستخدم', 'Switch User')}
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 transition-colors"
            >
              <KeyRound className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onToggleSound}
              aria-label={soundEnabled ? t('كتم الصوت', 'Mute sound') : t('تفعيل الصوت', 'Enable sound')}
              className={`flex h-11 w-11 items-center justify-center rounded-xl border transition-colors ${
                soundEnabled
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 bg-slate-50 text-slate-500'
              }`}
            >
              {soundEnabled ? <BellRing className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Row 1: Related Groups (Single Horizontal Direction) */}
        <div
          role="tablist"
          aria-label={t('مجموعات الإدارة', 'Admin groups')}
          className="flex items-center gap-1 px-2.5 py-2 bg-slate-50/90 border-b border-slate-100 overflow-x-auto no-scrollbar"
        >
          {visibleNavGroups.map((grp) => {
            const isActiveGrp = activeGroup?.id === grp.id;
            const grpAlerts = grp.items.reduce(
              (sum, i) => sum + (i.urgentTone ? i.badge || 0 : 0),
              0,
            );
            return (
              <button
                key={grp.id}
                type="button"
                role="tab"
                aria-selected={isActiveGrp}
                onClick={() => handleSelectGroup(grp.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold whitespace-nowrap shrink-0 min-h-[38px] transition-colors ${
                  isActiveGrp
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                <span>{grp.shortTitle}</span>
                {grpAlerts > 0 && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      isActiveGrp ? 'bg-rose-500 text-white' : 'bg-rose-600 text-white'
                    }`}
                  >
                    {grpAlerts}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Row 2: Selected Group Buttons (Single Horizontal Direction) */}
        {activeGroup && (
          <div className="flex items-center gap-1.5 px-2.5 py-2 overflow-x-auto no-scrollbar bg-white">
            {activeGroup.items.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 min-h-[40px] transition-colors ${
                    isActive
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'bg-slate-50 text-slate-700 border border-slate-200/80 hover:bg-slate-100'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        item.urgentTone === 'rose'
                          ? isActive
                            ? 'bg-white/25 text-white'
                            : 'bg-rose-600 text-white'
                          : item.urgentTone === 'amber'
                            ? isActive
                              ? 'bg-white/25 text-white'
                              : 'bg-amber-500 text-white'
                            : isActive
                              ? 'bg-white/20 text-white'
                              : 'text-slate-500'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* MOBILE & TABLET SLIDE-OVER SIDE DRAWER (Right in Arabic RTL / Left in English LTR) */}
      {mobileDrawerOpen && (
        <div className="no-print lg:hidden fixed inset-0 z-50 flex">
          <button
            type="button"
            aria-label={t('إغلاق القائمة', 'Close navigation')}
            onClick={() => setMobileDrawerOpen(false)}
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-[2px]"
          />
          <aside
            aria-label={t('قائمة أقسام الإدارة', 'Admin navigation drawer')}
            className={`fixed top-0 bottom-0 z-10 w-[85vw] max-w-[320px] bg-white shadow-2xl flex flex-col ${
              isAr ? 'right-0 border-l border-slate-200' : 'left-0 border-r border-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-slate-200/80">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate">
                  {t('أقسام الإدارة', 'Admin Sections')}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {currentStaffName} · <span className="font-semibold text-sky-700">{resolvedRoleLabel}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label={t('إغلاق', 'Close')}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3">{renderSidebarGroupList()}</div>

            <div className="border-t border-slate-200/80 bg-slate-50/80 p-3 pb-safe space-y-2">
              {renderSoundControls(false)}
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  onSwitchUser();
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs font-bold text-sky-700 hover:bg-sky-50 min-h-[40px]"
              >
                <KeyRound className="h-4 w-4" />
                <span>{t('تبديل المستخدم', 'Switch User')}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* DESKTOP TOP-BAR MODE (Optional 1-click toggle for users who prefer horizontal top navigation) */}
      {navLayout === 'top' && (
        <div className="no-print hidden lg:block mb-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-4 py-2.5 bg-slate-50/90 border-b border-slate-200/70">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {visibleNavGroups.map((grp) => {
                const isActiveGrp = activeGroup?.id === grp.id;
                const grpAlerts = grp.items.reduce(
                  (sum, i) => sum + (i.urgentTone ? i.badge || 0 : 0),
                  0,
                );
                return (
                  <button
                    key={grp.id}
                    type="button"
                    onClick={() => handleSelectGroup(grp.id)}
                    className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold whitespace-nowrap shrink-0 min-h-[38px] transition-colors ${
                      isActiveGrp
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    <span>{grp.groupTitle}</span>
                    {grpAlerts > 0 && (
                      <span className="rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                        {grpAlerts}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {renderSoundControls(true)}
              <button
                type="button"
                onClick={onSwitchUser}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800 hover:bg-sky-100 min-h-[40px] whitespace-nowrap shrink-0"
              >
                <KeyRound className="h-4 w-4 text-sky-600" />
                <span>{t('تبديل المستخدم', 'Switch User')}</span>
              </button>
              <button
                type="button"
                onClick={() => toggleNavLayout('sidebar')}
                title={t('نقل القائمة إلى الجانب', 'Move menu to sidebar')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 min-h-[40px] whitespace-nowrap shrink-0"
              >
                {isAr ? <PanelRight className="h-4 w-4 text-sky-600" /> : <PanelLeft className="h-4 w-4 text-sky-600" />}
                <span>{t('القائمة الجانبية', 'Sidebar')}</span>
              </button>
            </div>
          </div>

          {activeGroup && (
            <div className="flex items-center gap-2 px-4 py-2.5 overflow-x-auto no-scrollbar bg-white">
              {activeGroup.items.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold whitespace-nowrap shrink-0 min-h-[40px] transition-colors ${
                      isActive
                        ? 'bg-sky-600 text-white shadow-xs'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className={isActive ? 'text-white' : 'text-slate-500'}>{item.icon}</span>
                    <span>{item.label}</span>
                    {item.badge !== undefined && item.badge > 0 && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-xs font-bold tabular-nums ${
                          item.urgentTone === 'rose'
                            ? isActive
                              ? 'bg-white/25 text-white'
                              : 'bg-rose-600 text-white'
                            : item.urgentTone === 'amber'
                              ? isActive
                                ? 'bg-white/25 text-white'
                                : 'bg-amber-500 text-white'
                              : isActive
                                ? 'bg-white/20 text-white'
                                : 'text-slate-500'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MAIN WORKSPACE SHELL: Fixed Sticky Right Sidebar (AR RTL) + Full-Width Multi-Tab Viewport */}
      <div
        className={
          navLayout === 'sidebar'
            ? 'lg:grid lg:grid-cols-[150px_minmax(0,1fr)] lg:items-start lg:gap-2'
            : 'block'
        }
      >
        {/* FIXED / STICKY DESKTOP SIDEBAR (Compact width tailored tightly to labels) */}
        {navLayout === 'sidebar' && (
          <aside
            aria-label={t('قائمة أقسام الإدارة', 'Admin sidebar navigation')}
            className="no-print hidden lg:flex lg:flex-col sticky top-[46px] h-[calc(100vh-50px)] rounded-xl bg-white border border-slate-200/90 shadow-xs overflow-hidden"
          >
            <div className="flex items-center justify-between gap-1 px-1.5 py-1.5 border-b border-slate-100 bg-slate-50/70">
              <button
                type="button"
                onClick={handleCloseAllTabs}
                title={t('إغلاق جميع التبويبات الأخرى', 'Close other open tabs')}
                className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-1.5 py-1 text-[11px] font-extrabold text-rose-700 hover:bg-rose-100 transition-colors whitespace-nowrap"
              >
                <X className="h-3 w-3 shrink-0" />
                <span className="truncate">{t('إغلاق التبويبات', 'Close Tabs')}</span>
                {effectiveOpenTabs.length > 1 && (
                  <span className="rounded bg-rose-600 px-1 text-[9px] text-white tabular-nums">
                    {effectiveOpenTabs.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => toggleNavLayout('top')}
                title={t('تحويل إلى شريط علوي', 'Switch to top bar')}
                className="flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-sky-600 shrink-0 transition-colors"
              >
                <LayoutPanelTop className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Compact Maintenance & Store Order Shortcuts placed neatly at top of Sidebar to save a full screen row */}
            {(allowedTabIds.includes('tickets') || allowedTabIds.includes('orders')) && (
              <div className="p-1.5 border-b border-slate-100 space-y-1 bg-slate-50/40">
                {allowedTabIds.includes('tickets') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSplitOpsMode('split');
                      handleSelectTab('tickets');
                    }}
                    className={`w-full flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-[11px] font-extrabold transition-colors ${
                      activeTab === 'tickets'
                        ? 'bg-gradient-to-l from-amber-600 to-orange-500 text-white shadow-xs'
                        : 'bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1 truncate">
                      <Wrench className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{t('متابعة الصيانة', 'Maintenance')}</span>
                    </span>
                    <span className={`rounded px-1 text-[10px] font-black tabular-nums ${activeTab === 'tickets' ? 'bg-white/25 text-white' : 'bg-amber-600 text-white'}`}>
                      {activeTicketsCount}
                    </span>
                  </button>
                )}
                {allowedTabIds.includes('orders') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSplitOpsMode('split');
                      handleSelectTab('orders');
                    }}
                    className={`w-full flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 text-[11px] font-extrabold transition-colors ${
                      activeTab === 'orders'
                        ? 'bg-gradient-to-l from-emerald-600 to-teal-600 text-white shadow-xs'
                        : 'bg-emerald-50 text-emerald-900 border border-emerald-200 hover:bg-emerald-100'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1 truncate">
                      <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{t('متابعة المتجر', 'Store')}</span>
                    </span>
                    <span className={`rounded px-1 text-[10px] font-black tabular-nums ${activeTab === 'orders' ? 'bg-white/25 text-white' : 'bg-emerald-600 text-white'}`}>
                      {activeOrdersCount}
                    </span>
                  </button>
                )}
              </div>
            )}

            <nav className="flex-1 overflow-y-auto p-1">{renderSidebarGroupList()}</nav>

            <div className="border-t border-slate-100 bg-slate-50/80 p-1 space-y-1">
              {renderSoundControls(false)}
              <button
                type="button"
                onClick={onSwitchUser}
                className="w-full inline-flex items-center justify-center gap-1 rounded-lg border border-sky-200 bg-white px-1.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-50 transition-colors whitespace-nowrap"
              >
                <KeyRound className="h-3 w-3 shrink-0" />
                <span className="truncate">{t('تبديل المستخدم', 'Switch')}</span>
              </button>
            </div>
          </aside>
        )}

        {/* MAIN FULL-WIDTH MULTI-TAB WORKSPACE AREA (Extra top row removed for wider, steadier workspace) */}
        <div className={`min-w-0 ${isMobileDocFocus ? 'space-y-0 lg:space-y-1.5' : 'space-y-1.5'}`}>
          {/* STICKY FULL-WIDTH OPEN TABS BAR + DAILY REPORT + TECHNICIANS + DELETE RECORDS */}
          <div
            className={`no-print ${
              isMobileDocFocus ? 'hidden lg:flex' : 'flex'
            } sticky top-[46px] z-30 flex-wrap items-center justify-between gap-1.5 rounded-xl bg-white/95 backdrop-blur-xs border border-slate-200/90 px-2 py-1 shadow-xs`}
          >
            {/* Open Tabs Strip (Side-by-side without closing previous tabs) */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar flex-1 min-w-0">
              {effectiveOpenTabs.map((tId) => {
                const navMeta = allNavItems.find((i) => i.id === tId);
                if (!navMeta) return null;
                const isActive = activeTab === tId;
                const tabToneClass = isActive
                  ? navMeta.accentTone === 'emerald'
                    ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                    : navMeta.accentTone === 'rose'
                      ? 'bg-rose-700 text-white border-rose-800 shadow-xs'
                      : 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : navMeta.accentTone === 'emerald'
                    ? 'bg-emerald-50/70 text-emerald-950 border-emerald-200 hover:bg-emerald-100'
                    : navMeta.accentTone === 'rose'
                      ? 'bg-rose-50/70 text-rose-950 border-rose-200 hover:bg-rose-100'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100';

                return (
                  <div
                    key={tId}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 min-h-[32px] text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${tabToneClass}`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectTab(tId)}
                      className="inline-flex items-center gap-1.5 focus:outline-none"
                    >
                      <span className={isActive ? 'text-white' : 'opacity-80'}>{navMeta.icon}</span>
                      <span>{navMeta.label}</span>
                    </button>
                    {effectiveOpenTabs.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCloseTab(tId);
                        }}
                        title={`إغلاق تبويب ${navMeta.label}`}
                        aria-label={`إغلاق تبويب ${navMeta.label}`}
                        className={`rounded p-0.5 transition-colors ${
                          isActive
                            ? 'text-white/80 hover:bg-white/20 hover:text-white'
                            : 'text-slate-400 hover:bg-black/10 hover:text-slate-900'
                        }`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Per-Screen Controls: Prev/Next Open Tab, Refresh, Close Active Screen */}
            <div className="flex items-center gap-1.5 shrink-0">
              {effectiveOpenTabs.length > 1 && (
                <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    type="button"
                    onClick={() => handleStepOpenTab(-1)}
                    title="التبويب المفتوح السابق"
                    className="flex h-7 w-7 items-center justify-center rounded-md text-slate-700 hover:bg-white hover:text-slate-950"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStepOpenTab(1)}
                    title="التبويب المفتوح التالي"
                    className="flex h-7 w-7 items-center justify-center rounded-md text-slate-700 hover:bg-white hover:text-slate-950"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Daily Report & Technicians right next to Delete Records (Refresh removed to save space) */}
              {allowedTabIds.includes('daily_report') && (
                <button
                  type="button"
                  onClick={() => handleSelectTab('daily_report')}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 min-h-[30px] text-xs font-bold whitespace-nowrap transition-colors ${
                    activeTab === 'daily_report'
                      ? 'bg-sky-600 text-white border-sky-700'
                      : 'border-sky-200 bg-sky-50 text-sky-900 hover:bg-sky-100'
                  }`}
                >
                  <BookOpenCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('تقرير اليومية', 'Daily')}</span>
                </button>
              )}

              {allowedTabIds.includes('technicians') && (
                <button
                  type="button"
                  onClick={() => handleSelectTab('technicians')}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 min-h-[30px] text-xs font-bold whitespace-nowrap transition-colors ${
                    activeTab === 'technicians'
                      ? 'bg-sky-600 text-white border-sky-700'
                      : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <Navigation className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('الفنيين', 'Techs')}</span>
                  {technicians.length > 0 && (
                    <span className="rounded bg-sky-600 px-1 text-[10px] text-white tabular-nums">
                      {technicians.length}
                    </span>
                  )}
                </button>
              )}

              {isOwner &&
                onClearRecords &&
                (products.length > 0 ||
                  invoices.length > 0 ||
                  customersLedger.length > 0 ||
                  tickets.length > 0 ||
                  orders.length > 0) && (
                  <button
                    type="button"
                    onClick={() => setClearModalOpen(true)}
                    title="حذف السجلات والطلبات"
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 min-h-[30px] text-xs font-bold text-rose-700 hover:bg-rose-50 whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>حذف السجلات</span>
                  </button>
                )}

              {effectiveOpenTabs.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleCloseTab(activeTab)}
                  title={t('إغلاق الشاشة الحالية', 'Close current screen')}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 min-h-[30px] text-xs font-bold text-rose-700 hover:bg-rose-100 whitespace-nowrap transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>{t('إغلاق', 'Close')}</span>
                </button>
              )}
            </div>
          </div>

      <Suspense
        fallback={
          <div className="flex items-center justify-center py-14 text-xs font-bold text-slate-500">
            جارٍ تحميل الشاشة...
          </div>
        }
      >
      {/* REPORTS TAB (Mounted ONLY when active to prevent heavy background recalculations) */}
      {activeTab === 'reports' && canViewTotals && (
        <div key={`reports-${tabRefreshKeys.reports || 0}`}>
          <OwnerReportsPanel
            orders={orders}
            tickets={tickets}
            invoices={invoices}
            quotations={quotations}
            products={products}
            customCategories={customCategories}
            suppliers={suppliers}
            customersLedger={customersLedger}
            purchases={purchases}
            expenses={expenses}
            receipts={receipts}
            returnsLedger={returnsLedger}
            transfers={transfers}
            approvedStaffSignature={currentUserProfile?.approvedSignature || ''}
            ownerSignature={
              usersList.find((u) => isOwnerEmail(u.email) && u.approvedSignature)?.approvedSignature ||
              currentUserProfile?.approvedSignature ||
              ''
            }
            ownerName={
              usersList.find((u) => isOwnerEmail(u.email))?.displayName ||
              currentUserProfile?.displayName ||
              'المالك / الإدارة'
            }
            onConvertServiceToGoods={async (prod) => {
              const { id, createdAt: _c, updatedAt: _u, ...rest } = prod;
              await onSaveProduct({ ...rest, isService: false }, id);
              onNotify(`تم تحويل «${prod.name}» من خدمة إلى بضاعة عادية بنجاح.`, 'success');
            }}
            onNotify={onNotify}
          />
        </div>
      )}

      {/* DAILY JOURNAL REPORT TAB (Mounted ONLY when active) */}
      {activeTab === 'daily_report' && (isOwner || Boolean(permissions.viewDailyReport)) && (
        <div key={`daily_report-${tabRefreshKeys.daily_report || 0}`}>
          <DailyJournalReportPanel
            invoices={invoices}
            orders={orders}
            tickets={tickets}
            quotations={quotations}
            purchases={purchases}
            expenses={expenses}
            receipts={receipts}
            returnsLedger={returnsLedger}
            transfers={transfers}
            dailyLogs={dailyLogs}
            isOwner={isOwner}
            onNotify={onNotify}
          />
        </div>
      )}

      {/* DEDICATED SALES INVOICES TAB (بيع — الأخضر الاحترافي، محفوظ مفتوحاً عند التنقل بين التبويبات) */}
      {effectiveOpenTabs.includes('sales') && allowedTabIds.includes('sales') && (
        <div
          key={`sales-${tabRefreshKeys.sales || 0}`}
          className={activeTab === 'sales' ? 'block' : 'hidden'}
        >
          <InvoicesPanel
            lockedMode="sales"
            invoices={invoices}
            orders={orders}
            tickets={tickets}
            quotations={quotations}
            products={products}
            customCategories={customCategories}
            customersLedger={customersLedger}
            suppliers={suppliers}
            purchases={purchases}
            returns={returnsLedger}
            technicians={technicians}
            actorId={user.uid}
            actorName={user.displayName || 'إدارة المركز'}
            isOwner={isFullAdmin}
            canViewTotals={canViewTotals}
            showSummaries={showSummaries}
            approvedStaffSignature={currentUserProfile?.approvedSignature || ''}
            maxDiscountPercent={currentUserProfile?.maxDiscountPercent}
            maxDiscountAmount={currentUserProfile?.maxDiscountAmount}
            granularPermissions={currentUserProfile?.granularPermissions}
            maxPrintCount={currentUserProfile?.maxPrintCount}
            canEditInvoices={isFullAdmin || Boolean(permissions.manageInvoices)}
            canManageSalesInvoices={isFullAdmin || Boolean(permissions.manageInvoices)}
            canManagePurchases={false}
            canDeleteRecords={canDeleteRecords}
            initialEditInvoiceId={initialEditInvoiceId}
            onClearInitialEdit={() => setInitialEditInvoiceId(null)}
            onAddStoreCategory={onAddStoreCategory}
            onSaveProduct={onSaveProduct}
            onAddCustomerLedger={onAddCustomerLedger}
            onRecordReturn={onRecordReturn}
            onDeleteReturn={onDeleteReturn}
            onLogDailyActivity={async (entry) => {
              await onLogDailyActivity(entry);
            }}
            onNotify={onNotify}
          />
        </div>
      )}

      {/* DEDICATED PURCHASE INVOICES TAB (شراء — الأحمر الاحترافي، محفوظ مفتوحاً عند التنقل بين التبويبات) */}
      {effectiveOpenTabs.includes('purchases') && allowedTabIds.includes('purchases') && (
          <div
            key={`purchases-${tabRefreshKeys.purchases || 0}`}
            className={activeTab === 'purchases' ? 'block' : 'hidden'}
          >
            <InvoicesPanel
              lockedMode="purchases"
              invoices={invoices}
              orders={orders}
              tickets={tickets}
              quotations={quotations}
              products={products}
              customCategories={customCategories}
              customersLedger={customersLedger}
              suppliers={suppliers}
              purchases={purchases}
              returns={returnsLedger}
              technicians={technicians}
              actorId={user.uid}
              actorName={user.displayName || 'إدارة المركز'}
              isOwner={isFullAdmin}
              canViewTotals={canViewTotals}
              showSummaries={showSummaries}
              approvedStaffSignature={currentUserProfile?.approvedSignature || ''}
              maxDiscountPercent={currentUserProfile?.maxDiscountPercent}
              maxDiscountAmount={currentUserProfile?.maxDiscountAmount}
              granularPermissions={currentUserProfile?.granularPermissions}
              maxPrintCount={currentUserProfile?.maxPrintCount}
              canEditInvoices={isFullAdmin || Boolean(permissions.manageInvoices) || Boolean(permissions.manageSuppliers)}
              canManageSalesInvoices={false}
              canManagePurchases={true}
              canDeleteRecords={canDeleteRecords}
              onAddStoreCategory={onAddStoreCategory}
              onSaveProduct={onSaveProduct}
              onRecordPurchase={onRecordPurchase}
              onUpdatePurchase={onUpdatePurchase}
              onDeletePurchase={onDeletePurchase}
              onRecordReturn={onRecordReturn}
              onDeleteReturn={onDeleteReturn}
              onLogDailyActivity={async (entry) => {
                await onLogDailyActivity(entry);
              }}
              onNotify={onNotify}
            />
          </div>
        )}

      {/* DEDICATED RECEIPT VOUCHER TAB (Mounted ONLY when active to avoid 5 duplicate AccountingPanel instances) */}
      {activeTab === 'receipt_voucher' && allowedTabIds.includes('receipt_voucher') && (
          <div key={`receipt_voucher-${tabRefreshKeys.receipt_voucher || 0}`}>
            <AccountingPanel
              lockedView="receipts"
              canManageSuppliers={isFullAdmin || Boolean(permissions.manageSuppliers)}
              canManageAccounting={isFullAdmin || Boolean(permissions.manageAccounting)}
              canDeleteRecords={canDeleteRecords}
              canViewTotals={canViewTotals}
              showSummaries={showSummaries}
              isOwner={isFullAdmin}
              granularPermissions={currentUserProfile?.granularPermissions}
              actorUid={user.uid}
              actorName={user.displayName || 'إدارة المركز'}
              approvedStaffSignature={currentUserProfile?.approvedSignature || ''}
              products={products}
              invoices={invoices}
              orders={orders}
              tickets={tickets}
              quotations={quotations}
              suppliers={suppliers}
              customersLedger={customersLedger}
              purchases={purchases}
              expenses={expenses}
              receipts={receipts}
              returnsLedger={returnsLedger}
              transfers={transfers}
              onAddSupplier={onAddSupplier}
              onUpdateSupplier={onUpdateSupplier}
              onDeleteSupplier={onDeleteSupplier}
              onAddCustomerLedger={onAddCustomerLedger}
              onUpdateCustomerLedger={onUpdateCustomerLedger}
              onBulkImportParties={onBulkImportParties}
              onDeleteCustomerLedger={onDeleteCustomerLedger}
              onRecordPurchase={onRecordPurchase}
              onDeletePurchase={onDeletePurchase}
              onRecordExpense={onRecordExpense}
              onDeleteExpense={onDeleteExpense}
              onRecordReceipt={onRecordReceipt}
              onDeleteReceipt={onDeleteReceipt}
              onRecordReturn={onRecordReturn}
              onDeleteReturn={onDeleteReturn}
              onRecordTransfer={onRecordTransfer}
              onSaveTreasuryOpeningBalances={onSaveTreasuryOpeningBalances}
              onDeleteTransfer={onDeleteTransfer}
              onToast={onNotify}
            />
          </div>
        )}

      {/* DEDICATED PAYMENT VOUCHER TAB (Mounted ONLY when active) */}
      {activeTab === 'payment_voucher' && allowedTabIds.includes('payment_voucher') && (
          <div key={`payment_voucher-${tabRefreshKeys.payment_voucher || 0}`}>
            <AccountingPanel
              lockedView="expenses"
              canManageSuppliers={isFullAdmin || Boolean(permissions.manageSuppliers)}
              canManageAccounting={isFullAdmin || Boolean(permissions.manageAccounting)}
              canDeleteRecords={canDeleteRecords}
              canViewTotals={canViewTotals}
              showSummaries={showSummaries}
              isOwner={isFullAdmin}
              granularPermissions={currentUserProfile?.granularPermissions}
              actorUid={user.uid}
              actorName={user.displayName || 'إدارة المركز'}
              approvedStaffSignature={currentUserProfile?.approvedSignature || ''}
              products={products}
              invoices={invoices}
              orders={orders}
              tickets={tickets}
              quotations={quotations}
              suppliers={suppliers}
              customersLedger={customersLedger}
              purchases={purchases}
              expenses={expenses}
              receipts={receipts}
              returnsLedger={returnsLedger}
              transfers={transfers}
              onAddSupplier={onAddSupplier}
              onUpdateSupplier={onUpdateSupplier}
              onDeleteSupplier={onDeleteSupplier}
              onAddCustomerLedger={onAddCustomerLedger}
              onUpdateCustomerLedger={onUpdateCustomerLedger}
              onBulkImportParties={onBulkImportParties}
              onDeleteCustomerLedger={onDeleteCustomerLedger}
              onRecordPurchase={onRecordPurchase}
              onDeletePurchase={onDeletePurchase}
              onRecordExpense={onRecordExpense}
              onDeleteExpense={onDeleteExpense}
              onRecordReceipt={onRecordReceipt}
              onDeleteReceipt={onDeleteReceipt}
              onRecordReturn={onRecordReturn}
              onDeleteReturn={onDeleteReturn}
              onRecordTransfer={onRecordTransfer}
              onSaveTreasuryOpeningBalances={onSaveTreasuryOpeningBalances}
              onDeleteTransfer={onDeleteTransfer}
              onToast={onNotify}
            />
          </div>
        )}

      {/* DEDICATED CUSTOMERS TAB (Mounted ONLY when active) */}
      {activeTab === 'customers_dir' && allowedTabIds.includes('customers_dir') && (
          <div key={`customers_dir-${tabRefreshKeys.customers_dir || 0}`}>
            <AccountingPanel
              lockedView="customers"
              canManageSuppliers={isFullAdmin || Boolean(permissions.manageSuppliers)}
              canManageAccounting={isFullAdmin || Boolean(permissions.manageAccounting)}
              canDeleteRecords={canDeleteRecords}
              canViewTotals={canViewTotals}
              showSummaries={showSummaries}
              isOwner={isFullAdmin}
              granularPermissions={currentUserProfile?.granularPermissions}
              actorUid={user.uid}
              actorName={user.displayName || 'إدارة المركز'}
              approvedStaffSignature={currentUserProfile?.approvedSignature || ''}
              products={products}
              invoices={invoices}
              orders={orders}
              tickets={tickets}
              quotations={quotations}
              suppliers={suppliers}
              customersLedger={customersLedger}
              purchases={purchases}
              expenses={expenses}
              receipts={receipts}
              returnsLedger={returnsLedger}
              transfers={transfers}
              onAddSupplier={onAddSupplier}
              onUpdateSupplier={onUpdateSupplier}
              onDeleteSupplier={onDeleteSupplier}
              onAddCustomerLedger={onAddCustomerLedger}
              onUpdateCustomerLedger={onUpdateCustomerLedger}
              onBulkImportParties={onBulkImportParties}
              onDeleteCustomerLedger={onDeleteCustomerLedger}
              onRecordPurchase={onRecordPurchase}
              onDeletePurchase={onDeletePurchase}
              onRecordExpense={onRecordExpense}
              onDeleteExpense={onDeleteExpense}
              onRecordReceipt={onRecordReceipt}
              onDeleteReceipt={onDeleteReceipt}
              onRecordReturn={onRecordReturn}
              onDeleteReturn={onDeleteReturn}
              onRecordTransfer={onRecordTransfer}
              onSaveTreasuryOpeningBalances={onSaveTreasuryOpeningBalances}
              onDeleteTransfer={onDeleteTransfer}
              onToast={onNotify}
            />
          </div>
        )}

      {/* DEDICATED SUPPLIERS TAB (Mounted ONLY when active) */}
      {activeTab === 'suppliers_dir' && allowedTabIds.includes('suppliers_dir') && (
          <div key={`suppliers_dir-${tabRefreshKeys.suppliers_dir || 0}`}>
            <AccountingPanel
              lockedView="suppliers"
              canManageSuppliers={isFullAdmin || Boolean(permissions.manageSuppliers)}
              canManageAccounting={isFullAdmin || Boolean(permissions.manageAccounting)}
              canDeleteRecords={canDeleteRecords}
              canViewTotals={canViewTotals}
              showSummaries={showSummaries}
              isOwner={isFullAdmin}
              granularPermissions={currentUserProfile?.granularPermissions}
              actorUid={user.uid}
              actorName={user.displayName || 'إدارة المركز'}
              approvedStaffSignature={currentUserProfile?.approvedSignature || ''}
              products={products}
              invoices={invoices}
              orders={orders}
              tickets={tickets}
              quotations={quotations}
              suppliers={suppliers}
              customersLedger={customersLedger}
              purchases={purchases}
              expenses={expenses}
              receipts={receipts}
              returnsLedger={returnsLedger}
              transfers={transfers}
              onAddSupplier={onAddSupplier}
              onUpdateSupplier={onUpdateSupplier}
              onDeleteSupplier={onDeleteSupplier}
              onAddCustomerLedger={onAddCustomerLedger}
              onUpdateCustomerLedger={onUpdateCustomerLedger}
              onBulkImportParties={onBulkImportParties}
              onDeleteCustomerLedger={onDeleteCustomerLedger}
              onRecordPurchase={onRecordPurchase}
              onDeletePurchase={onDeletePurchase}
              onRecordExpense={onRecordExpense}
              onDeleteExpense={onDeleteExpense}
              onRecordReceipt={onRecordReceipt}
              onDeleteReceipt={onDeleteReceipt}
              onRecordReturn={onRecordReturn}
              onDeleteReturn={onDeleteReturn}
              onRecordTransfer={onRecordTransfer}
              onSaveTreasuryOpeningBalances={onSaveTreasuryOpeningBalances}
              onDeleteTransfer={onDeleteTransfer}
              onToast={onNotify}
            />
          </div>
        )}

      {/* DEDICATED TREASURY TAB (Mounted ONLY when active) */}
      {activeTab === 'treasury' && allowedTabIds.includes('treasury') && (
          <div key={`treasury-${tabRefreshKeys.treasury || 0}`}>
            <AccountingPanel
              lockedView="treasury"
              canManageSuppliers={isFullAdmin || Boolean(permissions.manageSuppliers)}
              canManageAccounting={isFullAdmin || Boolean(permissions.manageAccounting)}
              canDeleteRecords={canDeleteRecords}
              canViewTotals={canViewTotals}
              showSummaries={showSummaries}
              isOwner={isFullAdmin}
              granularPermissions={currentUserProfile?.granularPermissions}
              actorUid={user.uid}
              actorName={user.displayName || 'إدارة المركز'}
              approvedStaffSignature={currentUserProfile?.approvedSignature || ''}
              products={products}
              invoices={invoices}
              orders={orders}
              tickets={tickets}
              quotations={quotations}
              suppliers={suppliers}
              customersLedger={customersLedger}
              purchases={purchases}
              expenses={expenses}
              receipts={receipts}
              returnsLedger={returnsLedger}
              transfers={transfers}
              onAddSupplier={onAddSupplier}
              onUpdateSupplier={onUpdateSupplier}
              onDeleteSupplier={onDeleteSupplier}
              onAddCustomerLedger={onAddCustomerLedger}
              onUpdateCustomerLedger={onUpdateCustomerLedger}
              onBulkImportParties={onBulkImportParties}
              onDeleteCustomerLedger={onDeleteCustomerLedger}
              onRecordPurchase={onRecordPurchase}
              onDeletePurchase={onDeletePurchase}
              onRecordExpense={onRecordExpense}
              onDeleteExpense={onDeleteExpense}
              onRecordReceipt={onRecordReceipt}
              onDeleteReceipt={onDeleteReceipt}
              onRecordReturn={onRecordReturn}
              onDeleteReturn={onDeleteReturn}
              onRecordTransfer={onRecordTransfer}
              onSaveTreasuryOpeningBalances={onSaveTreasuryOpeningBalances}
              onDeleteTransfer={onDeleteTransfer}
              onToast={onNotify}
            />
          </div>
        )}

      {/* QUOTATIONS TAB (عرض أسعار — يفتح مباشرة عرض جديد باللون الأزرق + سجل العروض) */}
      {effectiveOpenTabs.includes('quotations') && allowedTabIds.includes('quotations') && (
          <div
            key={`quotations-${tabRefreshKeys.quotations || 0}`}
            className={activeTab === 'quotations' ? 'block' : 'hidden'}
          >
            <QuotationsPanel
              quotations={quotations}
              products={products}
              customCategories={customCategories}
              customersLedger={customersLedger}
              actorUid={user.uid}
              actorName={user.displayName || 'إدارة المركز'}
              isOwner={isFullAdmin}
              approvedStaffSignature={currentUserProfile?.approvedSignature || ''}
              granularPermissions={currentUserProfile?.granularPermissions}
              maxPrintCount={isFullAdmin ? undefined : currentUserProfile?.maxPrintCount}
              canDeleteRecords={canDeleteRecords}
              onAddStoreCategory={onAddStoreCategory}
              onSaveProduct={onSaveProduct}
              onSaveQuotation={onSaveQuotation}
              onDeleteQuotation={onDeleteQuotation}
              onRecordQuotationPrint={onRecordQuotationPrint}
              onConvertToInvoice={onConvertQuotationToInvoice}
              onSignQuotationCustomer={onSignQuotationCustomer}
              onToast={onNotify}
            />
          </div>
        )}

      {/* STOCKTAKE / INVENTORY AUDIT TAB (Mounted ONLY when active) */}
      {activeTab === 'stocktake' && allowedTabIds.includes('stocktake') && onUpdateProductStock && (
        <div key={`stocktake-${tabRefreshKeys.stocktake || 0}`}>
          <InventoryAuditPanel
            products={products}
            customCategories={customCategories}
            canEditStock={canEditStockPerm}
            isActive={activeTab === 'stocktake'}
            onUpdateProductStock={onUpdateProductStock}
            onBulkUpdateProductStocks={onBulkUpdateProductStocks}
            onToast={onNotify}
          />
        </div>
      )}

      {/* MANUAL SHORTAGES TAB (Mounted ONLY when active) */}
      {activeTab === 'shortages' &&
        allowedTabIds.includes('shortages') &&
        onAddShortage &&
        onUpdateShortage &&
        onDeleteShortage && (
          <div key={`shortages-${tabRefreshKeys.shortages || 0}`}>
            <ShortagesPanel
              shortages={shortages}
              products={products}
              suppliers={suppliers}
              actorId={user.uid}
              actorName={currentStaffName}
              canDelete={canDeleteRecords}
              onAddShortage={onAddShortage}
              onUpdateShortage={onUpdateShortage}
              onDeleteShortage={onDeleteShortage}
              onToast={onNotify}
            />
          </div>
        )}

      {/* OPERATIONAL ALERTS & DAILY LOGS TAB */}
      {activeTab === 'alerts' && (
        <OperationalAlertsPanel
          products={products}
          tickets={tickets}
          dailyLogs={dailyLogs}
          isOwner={isOwner}
          dismissedKeys={dismissedAlertSet}
          onDismissKeys={handleDismissAlerts}
          onRestoreDismissed={handleRestoreDismissedAlerts}
        />
      )}

      {/* CUSTOMER FEEDBACK & COMPLAINTS TAB (Compact Single-Row Strips) */}
      {activeTab === 'feedback' && (isOwner || permissions.manageUsers) && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <MessageSquareHeart className="h-4 w-4 text-sky-600" />
              آراء وشكاوى ومقترحات العملاء ({feedbackList.length})
            </h2>
          </div>
          {feedbackList.length === 0 ? (
            <div className="rounded-xl bg-white border border-slate-200 p-6 text-center text-xs text-slate-500">
              لا توجد رسائل أو شكاوى مسجّلة من العملاء حالياً.
            </div>
          ) : (
            <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-100 overflow-hidden">
              {feedbackList.map((f) => (
                <article
                  key={f.id}
                  className="px-3 py-2 flex items-center justify-between gap-2.5 hover:bg-slate-50/70"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden text-xs">
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                        f.kind === 'complaint'
                          ? 'bg-rose-100 text-rose-800'
                          : f.kind === 'suggestion'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {f.kind === 'complaint'
                        ? 'شكوى'
                        : f.kind === 'suggestion'
                          ? 'مقترح'
                          : 'تقييم'}
                    </span>
                    <span className="font-bold text-slate-900 shrink-0">{f.customerName}</span>
                    <span className="hidden sm:inline text-[11px] text-slate-500 shrink-0" dir="ltr">
                      {f.customerPhone}
                    </span>
                    <span className="inline-flex items-center gap-0.5 shrink-0">
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                      <span className="text-[11px] font-bold text-slate-700 tabular-nums">{f.rating}</span>
                    </span>
                    <span className="text-slate-700 truncate" title={f.message}>
                      · {f.message}
                    </span>
                    <span className="hidden xl:inline text-[11px] text-slate-400 shrink-0">
                      · {formatShortDate(f.createdAt)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                        f.status === 'resolved'
                          ? 'bg-emerald-50 text-emerald-700'
                          : f.status === 'read'
                            ? 'bg-sky-50 text-sky-700'
                            : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {f.status === 'resolved'
                        ? 'تمت المعالجة'
                        : f.status === 'read'
                          ? 'مقروءة'
                          : 'جديدة'}
                    </span>
                    {f.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => onUpdateFeedbackStatus(f.id, 'resolved')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        معالجة
                      </button>
                    )}
                    {f.customerPhone && f.customerPhone !== 'غير محدد' && (
                      <a
                        href={buildWhatsAppUrl(
                          `السلام عليكم ${f.customerName}، معك مركز التقنية الحديثة - صلالة بخصوص رسالتك الكريمة.`,
                          f.customerPhone,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        <MessageCircle className="h-3 w-3" />
                        واتساب
                      </a>
                    )}
                    {canDeleteRecords && onDeleteFeedback && (
                      confirmDeleteKey === `fb-${f.id}` ? (
                        <span className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteKey(null);
                              onDeleteFeedback(f.id);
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
                          title="حذف الرسالة"
                          onClick={() => setConfirmDeleteKey(`fb-${f.id}`)}
                          className="rounded-lg border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* BACKUP & RESTORE TAB (Owner Only) */}
      {activeTab === 'backup' && isOwner && (
        <BackupPanel
          collectionsData={{
            products: products as unknown as { id: string; [key: string]: unknown }[],
            orders: orders as unknown as { id: string; [key: string]: unknown }[],
            maintenance: tickets as unknown as { id: string; [key: string]: unknown }[],
            technicians: technicians as unknown as { id: string; [key: string]: unknown }[],
            invoices: invoices as unknown as { id: string; [key: string]: unknown }[],
            quotations: quotations as unknown as { id: string; [key: string]: unknown }[],
            suppliers: suppliers as unknown as { id: string; [key: string]: unknown }[],
            customers_ledger: customersLedger as unknown as { id: string; [key: string]: unknown }[],
            purchases: purchases as unknown as { id: string; [key: string]: unknown }[],
            expenses: expenses as unknown as { id: string; [key: string]: unknown }[],
            customer_receipts: receipts as unknown as { id: string; [key: string]: unknown }[],
            returns_ledger: returnsLedger as unknown as { id: string; [key: string]: unknown }[],
            treasury_transfers: transfers as unknown as { id: string; [key: string]: unknown }[],
            feedback: feedbackList as unknown as { id: string; [key: string]: unknown }[],
          }}
          onClearRecords={onClearRecords}
          onToast={onNotify}
        />
      )}

      {/* SEED BANNER FOR EMPTY PRODUCTS */}
      {permissions.manageProducts && !hasRemoteProducts && activeTab === 'products' && (
        <div className="rounded-2xl bg-sky-50 border border-sky-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-900">
              قاعدة بيانات البضائع فارغة حالياً
            </p>
            <p className="text-xs text-slate-600 mt-0.5">
              يمكنك نشر كتالوج البداية الجاهز (6 منتجات نموذجية) أو استيراد أصنافك مباشرة من ملف Excel.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={handleSeed}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-xs font-medium text-white hover:bg-sky-700 whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <Database className="h-4 w-4" />
            {seeding ? 'جاري النشر...' : 'نشر المنتجات النموذجية'}
          </button>
        </div>
      )}

      {/* UNIFIED 50/50 SPLIT WORKSPACE: Maintenance (Right - Warm Amber/Orange) & Store Orders (Left - Cool Emerald/Teal) */}
      {(activeTab === 'tickets' || activeTab === 'orders') &&
        (allowedTabIds.includes('tickets') || allowedTabIds.includes('orders')) && (() => {
        const canSeeTickets = allowedTabIds.includes('tickets');
        const canSeeOrders = allowedTabIds.includes('orders');
        const canSplitBoth = canSeeTickets && canSeeOrders;
        const showTicketsPane =
          canSeeTickets && (!canSplitBoth || splitOpsMode === 'split' || splitOpsMode === 'tickets');
        const showOrdersPane =
          canSeeOrders && (!canSplitBoth || splitOpsMode === 'split' || splitOpsMode === 'orders');
        const isTwoColumn = showTicketsPane && showOrdersPane;
        const expandedTicket = expandedId ? tickets.find((tk) => tk.id === expandedId) || null : null;
        const expandedOrder =
          expandedId && !expandedTicket ? orders.find((ord) => ord.id === expandedId) || null : null;

        return (
          <div className="space-y-3">
            {/* Split-View Mode & Sample Cards Controls */}
            <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-xs">
              {canSplitBoth ? (
                <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setSplitOpsMode('split')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors ${
                      splitOpsMode === 'split'
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Columns2 className="h-3.5 w-3.5" />
                    <span>مقسّم (صيانة يمين | متجر يسار)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitOpsMode('tickets')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors ${
                      splitOpsMode === 'tickets'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-amber-800 hover:bg-amber-50'
                    }`}
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    <span>الصيانة ({tickets.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSplitOpsMode('orders')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-bold transition-colors ${
                      splitOpsMode === 'orders'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-emerald-800 hover:bg-emerald-50'
                    }`}
                  >
                    <ShoppingBag className="h-3.5 w-3.5" />
                    <span>المتجر ({orders.length})</span>
                  </button>
                </div>
              ) : (
                <span className="text-xs font-bold text-slate-800">
                  {canSeeTickets ? 'متابعة الصيانة' : 'متابعة المتجر'}
                </span>
              )}

              <div className="flex flex-wrap items-center gap-2" />
            </div>

            {/* 50/50 Split Grid — RTL Col 1 = Right (Maintenance - Amber/Orange), RTL Col 2 = Left (Store - Emerald/Teal) */}
            <div className={isTwoColumn ? 'grid grid-cols-1 lg:grid-cols-2 gap-3 items-start' : 'space-y-3'}>
              {/* RIGHT HALF: MAINTENANCE SECTION (Warm Amber / Orange Palette) */}
              {showTicketsPane && (
                <section className="rounded-2xl border-2 border-amber-300/90 bg-amber-50/35 overflow-hidden shadow-xs">
                  <div className="bg-gradient-to-l from-amber-600 to-orange-500 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-white">
                    <div className="flex items-center gap-2">
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/20">
                        <Wrench className="h-4 w-4 text-white" />
                      </span>
                      <div>
                        <h2 className="text-sm font-extrabold leading-tight">
                          قسم الصيانة (كروت الصيانة)
                        </h2>
                        <p className="text-[10.5px] text-amber-100">
                          النشط: {activeTicketsCount} · الإجمالي: {tickets.length}
                        </p>
                      </div>
                    </div>
                    {onAdminCreateTicket && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setNewTicketModalOpen(true)}
                          className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-extrabold text-amber-800 hover:bg-amber-50 shadow-xs transition-colors"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          كرت صيانة جديد
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 min-w-[160px]">
                        <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-amber-600" />
                        <input
                          type="search"
                          value={ticketSearch}
                          onChange={(e) => setTicketSearch(e.target.value)}
                          placeholder="بحث ذكي في كروت الصيانة..."
                          className="w-full rounded-lg border border-amber-200 bg-white pr-8 pl-2.5 py-1.5 text-xs focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-1 text-[10.5px] font-bold text-sky-800">
                        <span className="h-2 w-2 rounded-full bg-sky-600" />
                        أونلاين ({tickets.filter((tk) => tk.source !== 'admin').length})
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-100/80 px-2 py-1 text-[10.5px] font-bold text-amber-900">
                        <span className="h-2 w-2 rounded-full bg-amber-600" />
                        لوحة التحكم ({tickets.filter((tk) => tk.source === 'admin').length})
                      </span>
                    </div>

                    {filteredTickets.length === 0 ? (
                      <div className="rounded-xl bg-white/90 border border-amber-200 p-8 text-center text-xs text-slate-500">
                        {tickets.length === 0
                          ? 'لا توجد كروت صيانة مسجلة بعد — اضغط "إضافة كروت تجريبية" أو "+ كرت صيانة جديد".'
                          : 'لا توجد كروت صيانة مطابقة للبحث.'}
                      </div>
                    ) : (
                      <div
                        className={
                          isTwoColumn
                            ? 'grid grid-cols-2 sm:grid-cols-3 gap-2'
                            : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5'
                        }
                      >
                        {filteredTickets.map((t) => {
                          const isAdminTicket = t.source === 'admin';
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setExpandedId(t.id)}
                              className={`group relative rounded-xl border overflow-hidden text-start transition-all hover:shadow-md hover:-translate-y-0.5 flex flex-col justify-between min-h-[144px] bg-white ${
                                isAdminTicket
                                  ? 'border-amber-300 hover:border-amber-500'
                                  : 'border-sky-300 hover:border-sky-500'
                              }`}
                            >
                              <div className={`h-1.5 w-full ${isAdminTicket ? 'bg-amber-500' : 'bg-sky-600'}`} />
                              <div className="p-2.5 flex-1 flex flex-col justify-between gap-1.5">
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between gap-1">
                                    <span
                                      className={`font-mono text-[11px] font-extrabold ${
                                        isAdminTicket ? 'text-amber-800' : 'text-sky-800'
                                      }`}
                                    >
                                      {t.ticketCode}
                                    </span>
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                        isAdminTicket
                                          ? 'bg-amber-100 text-amber-900'
                                          : 'bg-sky-100 text-sky-900'
                                      }`}
                                    >
                                      {isAdminTicket ? 'لوحة التحكم' : 'أونلاين'}
                                    </span>
                                  </div>
                                  <p className="text-xs font-extrabold text-slate-900 truncate">
                                    {t.customerName}
                                  </p>
                                  <p className="text-[11px] font-semibold text-amber-900/90 truncate">
                                    {t.deviceType} {t.deviceBrand}
                                  </p>
                                  <p className="text-[10px] text-slate-500 line-clamp-2 leading-snug">
                                    {t.issueSummary}
                                  </p>
                                </div>

                                <div className="pt-1.5 border-t border-amber-100 flex items-center justify-between gap-1">
                                  <span className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-900 truncate">
                                    {TICKET_STATUS_LABELS[t.status]}
                                  </span>
                                  {t.quoteAmount > 0 ? (
                                    <span className="text-[11px] font-extrabold text-emerald-700 tabular-nums shrink-0">
                                      {formatOMR(t.quoteAmount)}
                                    </span>
                                  ) : (
                                    <span className="text-[10px] text-amber-600 font-semibold shrink-0">فتح ↗</span>
                                  )}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* LEFT HALF: STORE ORDERS SECTION (Cool Emerald / Teal Palette) */}
              {showOrdersPane && (
                <section className="rounded-2xl border-2 border-emerald-300/90 bg-emerald-50/35 overflow-hidden shadow-xs">
                  <div className="bg-gradient-to-l from-emerald-600 to-teal-600 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-white">
                    <div className="flex items-center gap-2">
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/20">
                        <ShoppingBag className="h-4 w-4 text-white" />
                      </span>
                      <div>
                        <h2 className="text-sm font-extrabold leading-tight">
                          قسم المتجر (طلبات المتجر)
                        </h2>
                        <p className="text-[10.5px] text-emerald-100">
                          النشط: {activeOrdersCount} · الإجمالي: {orders.length}
                        </p>
                      </div>
                    </div>
                    <span className="rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white tabular-nums">
                      {filteredOrders.length} طلب
                    </span>
                  </div>

                  <div className="p-3 space-y-2.5">
                    <div className="relative">
                      <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-emerald-600" />
                      <input
                        type="search"
                        value={orderSearch}
                        onChange={(e) => setOrderSearch(e.target.value)}
                        placeholder="بحث ذكي في طلبات المتجر (رقم الطلب، العميل، الصنف)..."
                        className="w-full rounded-lg border border-emerald-200 bg-white pr-8 pl-2.5 py-1.5 text-xs focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    {filteredOrders.length === 0 ? (
                      <div className="rounded-xl bg-white/90 border border-emerald-200 p-8 text-center text-xs text-slate-500">
                        {orders.length === 0
                          ? 'لا توجد طلبات متجر مسجلة بعد — اضغط "إضافة كروت تجريبية" لتعبئة أمثلة جاهزة.'
                          : 'لا توجد طلبات متجر مطابقة للبحث.'}
                      </div>
                    ) : (
                      <div
                        className={
                          isTwoColumn
                            ? 'grid grid-cols-2 sm:grid-cols-3 gap-2'
                            : 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-2.5'
                        }
                      >
                        {filteredOrders.map((o) => {
                          const linkedInvoice = invoices.find(
                            (inv) => inv.linkedType === 'order' && inv.linkedId === o.id,
                          );
                          const isDone = o.status === 'confirmed' || o.status === 'completed';
                          const isCancelled = o.status === 'cancelled';
                          return (
                            <button
                              key={o.id}
                              type="button"
                              onClick={() => setExpandedId(o.id)}
                              className={`group relative rounded-xl border overflow-hidden text-start transition-all hover:shadow-md hover:-translate-y-0.5 flex flex-col justify-between min-h-[144px] bg-white ${
                                isDone
                                  ? 'border-emerald-400 hover:border-emerald-600'
                                  : isCancelled
                                    ? 'border-rose-300 hover:border-rose-400'
                                    : 'border-teal-300 hover:border-teal-500'
                              }`}
                            >
                              <div
                                className={`h-1.5 w-full ${
                                  isDone ? 'bg-emerald-600' : isCancelled ? 'bg-rose-500' : 'bg-teal-500'
                                }`}
                              />
                              <div className="p-2.5 flex-1 flex flex-col justify-between gap-1.5">
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-mono text-[11px] font-extrabold text-teal-800">
                                      {o.orderCode}
                                    </span>
                                    <span className="text-[10px] text-slate-400 tabular-nums">
                                      {formatShortDate(o.createdAt)}
                                    </span>
                                  </div>
                                  <p className="text-xs font-extrabold text-slate-900 truncate">
                                    {o.customerName}
                                  </p>
                                  <p className="text-[10px] text-slate-600 line-clamp-2 leading-snug">
                                    {o.items.map((i) => `${i.name} ×${i.qty}`).join('، ')}
                                  </p>
                                  {linkedInvoice && (
                                    <span className="inline-flex items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-800 font-mono">
                                      <FileText className="h-2.5 w-2.5" />
                                      {linkedInvoice.invoiceCode}
                                    </span>
                                  )}
                                </div>

                                <div className="pt-1.5 border-t border-emerald-100 flex items-center justify-between gap-1">
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold truncate ${
                                      isDone
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : isCancelled
                                          ? 'bg-rose-100 text-rose-700'
                                          : 'bg-teal-50 border border-teal-200 text-teal-900'
                                    }`}
                                  >
                                    {ORDER_STATUS_LABELS[o.status]}
                                  </span>
                                  <span className="text-[11px] font-extrabold text-emerald-800 tabular-nums shrink-0">
                                    {formatOMR(o.totalAmount)}
                                  </span>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>
              )}
            </div>

            {/* EXPANDED TICKET DETAIL MODAL */}
            {expandedTicket && (() => {
              const t = expandedTicket;
              const isAdminTicket = t.source === 'admin';
              const draft = quoteDrafts[t.id] || {
                status: t.status,
                quoteAmount: String(t.quoteAmount || 0),
                quoteNote: t.quoteNote,
                preferredSlot: t.preferredSlot,
                assignedTechId: t.assignedTechId || '',
                partsUsed: t.partsUsed || [],
              };
              const selectedPartId = selectedPartIdByTicket[t.id] || '';
              const selectedPartQty = selectedPartQtyByTicket[t.id] || '1';
              return (
                <div
                  className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto"
                  onClick={() => setExpandedId(null)}
                >
                  <div
                    className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div
                      className={`sticky top-0 z-10 flex items-center justify-between gap-2 px-4 py-3 border-b ${
                        isAdminTicket
                          ? 'bg-amber-50 border-amber-200'
                          : 'bg-sky-50 border-sky-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span
                          className={`font-mono text-sm font-extrabold ${
                            isAdminTicket ? 'text-amber-800' : 'text-sky-800'
                          }`}
                        >
                          {t.ticketCode}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            isAdminTicket
                              ? 'bg-amber-500 text-white'
                              : 'bg-sky-600 text-white'
                          }`}
                        >
                          {isAdminTicket ? 'لوحة التحكم' : 'أونلاين'}
                        </span>
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {t.customerName}
                        </span>
                        <a
                          href={`tel:${t.customerPhone}`}
                          dir="ltr"
                          className="text-xs font-bold text-sky-700 hover:underline tabular-nums"
                        >
                          {t.customerPhone}
                        </a>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {canDeleteRecords && onDeleteTicket && (
                          confirmDeleteKey === `tk-${t.id}` ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteKey(null);
                                  setExpandedId(null);
                                  onDeleteTicket(t.id);
                                }}
                                className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
                              >
                                تأكيد الحذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600"
                              >
                                إلغاء
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              title="حذف كرت الصيانة"
                              onClick={() => setConfirmDeleteKey(`tk-${t.id}`)}
                              className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedId(null)}
                          aria-label="إغلاق"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 space-y-4">
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
                        <p className="font-bold text-slate-900">
                          الجهاز: {t.deviceType} {t.deviceBrand}
                        </p>
                        <p className="text-slate-700">العطل: {t.issueSummary}</p>
                        <p className="text-[11px] text-slate-500">
                          الموقع: {t.area} — {t.address} · الموعد: {t.preferredSlot}
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                        <div>
                          <label className="mb-1 block text-xs font-medium text-slate-600">
                            الحالة
                          </label>
                          <select
                            value={draft.status}
                            onChange={(e) =>
                              setQuoteDrafts((prev) => ({
                                ...prev,
                                [t.id]: { ...draft, status: e.target.value as TicketStatus },
                              }))
                            }
                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm min-h-[40px]"
                          >
                            {Object.entries(TICKET_STATUS_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-slate-600">
                            الفني المكلّف
                          </label>
                          <select
                            value={draft.assignedTechId}
                            onChange={(e) =>
                              setQuoteDrafts((prev) => ({
                                ...prev,
                                [t.id]: { ...draft, assignedTechId: e.target.value },
                              }))
                            }
                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm min-h-[40px]"
                          >
                            <option value="">غير معيّن</option>
                            {technicians.map((tech) => (
                              <option key={tech.id} value={tech.id}>
                                {tech.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-medium text-slate-600">
                            عرض السعر / الإجمالي (ر.ع.)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={0.5}
                            value={draft.quoteAmount}
                            onChange={(e) =>
                              setQuoteDrafts((prev) => ({
                                ...prev,
                                [t.id]: { ...draft, quoteAmount: e.target.value },
                              }))
                            }
                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums min-h-[40px]"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-xs font-medium text-slate-600">
                            ملاحظة عرض السعر / القطع
                          </label>
                          <input
                            type="text"
                            maxLength={500}
                            value={draft.quoteNote}
                            onChange={(e) =>
                              setQuoteDrafts((prev) => ({
                                ...prev,
                                [t.id]: { ...draft, quoteNote: e.target.value },
                              }))
                            }
                            placeholder="مثال: يشمل تبديل البطارية وضمان 6 أشهر"
                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm min-h-[40px]"
                          />
                        </div>
                      </div>

                      {/* Spare Parts Linked to Maintenance Ticket */}
                      <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 space-y-2">
                        <p className="text-xs font-bold text-indigo-900">
                          ربط قطع الغيار من المخزون بهذه الصيانة
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <SmartPartCombobox
                            products={products}
                            selectedProductId={selectedPartId}
                            onSelectProduct={(pid) =>
                              setSelectedPartIdByTicket((prev) => ({
                                ...prev,
                                [t.id]: pid,
                              }))
                            }
                            onCommitAdd={(prod) => {
                              const qtyNum = Math.max(1, Math.trunc(Number(selectedPartQty) || 1));
                              const nextParts: TicketPartUsed[] = [
                                ...draft.partsUsed,
                                {
                                  productId: prod.id,
                                  name: prod.name,
                                  qty: qtyNum,
                                  unitPrice: prod.price,
                                  unitCost: Number(prod.costPrice) || 0,
                                },
                              ];
                              const nextAmount =
                                (Number(draft.quoteAmount) || 0) + prod.price * qtyNum;
                              setQuoteDrafts((prev) => ({
                                ...prev,
                                [t.id]: {
                                  ...draft,
                                  partsUsed: nextParts,
                                  quoteAmount: String(Number(nextAmount.toFixed(3))),
                                },
                              }));
                              setSelectedPartIdByTicket((prev) => ({ ...prev, [t.id]: '' }));
                            }}
                          />
                          <input
                            type="number"
                            min={1}
                            max={50}
                            value={selectedPartQty}
                            onChange={(e) =>
                              setSelectedPartQtyByTicket((prev) => ({
                                ...prev,
                                [t.id]: e.target.value,
                              }))
                            }
                            className="w-20 rounded-xl border border-indigo-200 bg-white px-2.5 py-2 text-xs tabular-nums min-h-[38px]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const prod = products.find((p) => p.id === selectedPartId);
                              if (!prod) return;
                              const qtyNum = Math.max(1, Math.trunc(Number(selectedPartQty) || 1));
                              const nextParts: TicketPartUsed[] = [
                                ...draft.partsUsed,
                                {
                                  productId: prod.id,
                                  name: prod.name,
                                  qty: qtyNum,
                                  unitPrice: prod.price,
                                  unitCost: Number(prod.costPrice) || 0,
                                },
                              ];
                              const nextAmount =
                                (Number(draft.quoteAmount) || 0) + prod.price * qtyNum;
                              setQuoteDrafts((prev) => ({
                                ...prev,
                                [t.id]: {
                                  ...draft,
                                  partsUsed: nextParts,
                                  quoteAmount: String(Number(nextAmount.toFixed(3))),
                                },
                              }));
                              setSelectedPartIdByTicket((prev) => ({ ...prev, [t.id]: '' }));
                            }}
                            className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 min-h-[38px]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            إضافة القطعة
                          </button>
                        </div>

                        {draft.partsUsed.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {draft.partsUsed.map((part, idx) => (
                              <span
                                key={`${part.productId || part.name}-${idx}`}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-indigo-200 px-2.5 py-1 text-xs text-slate-800"
                              >
                                <span className="font-semibold">{part.name}</span>
                                <span className="text-indigo-700 tabular-nums">
                                  ×{part.qty} ({formatOMR(part.unitPrice * part.qty)})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const removed = draft.partsUsed[idx];
                                    const filtered = draft.partsUsed.filter((_, i) => i !== idx);
                                    const reduced = Math.max(
                                      0,
                                      (Number(draft.quoteAmount) || 0) -
                                        removed.unitPrice * removed.qty,
                                    );
                                    setQuoteDrafts((prev) => ({
                                      ...prev,
                                      [t.id]: {
                                        ...draft,
                                        partsUsed: filtered,
                                        quoteAmount: String(Number(reduced.toFixed(3))),
                                      },
                                    }));
                                  }}
                                  className="text-rose-500 hover:text-rose-700 font-bold"
                                  aria-label="حذف القطعة"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                          {t.customerSignature ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <SignatureImage
                                src={t.customerSignature}
                                alt={`توقيع العميل ${t.customerSignedName || t.customerName}`}
                                className="block h-10 w-auto max-w-[140px] rounded-md bg-white border border-emerald-200 px-1.5 py-0.5 object-contain"
                              />
                              <p className="text-[11px] font-semibold text-emerald-700">
                                ✓ موقّع إلكترونياً من العميل ({t.customerSignedName || t.customerName})
                              </p>
                            </div>
                          ) : Boolean(t.customerApprovedAt) || t.status === 'in_progress' || t.status === 'ready' ? (
                            <p className="text-[11px] font-semibold text-emerald-700">
                              ✓ تمت الموافقة على الصيانة (التوقيع اختياري)
                            </p>
                          ) : (
                            <p className="text-[11px] text-slate-500">
                              توقيع العميل اختياري ويمكن اعتماد الصيانة مباشرة.
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {['ready', 'delivered'].includes(draft.status) ||
                          ['ready', 'delivered'].includes(t.status) ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  const tech = technicians.find((x) => x.id === draft.assignedTechId);
                                  openInvoiceForTicket(
                                    {
                                      ...t,
                                      status: draft.status,
                                      quoteAmount: Math.max(0, Number(draft.quoteAmount) || 0),
                                      quoteNote: draft.quoteNote.trim().slice(0, 500),
                                      assignedTechId: tech ? tech.id : t.assignedTechId,
                                      assignedTechName: tech ? tech.name : t.assignedTechName,
                                      partsUsed: draft.partsUsed,
                                    },
                                    true,
                                  );
                                }}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                              >
                                <FileText className="h-4 w-4 text-emerald-700" />
                                فتح الفاتورة PDF
                              </button>
                              <button
                                type="button"
                                onClick={() => setReceiptTicket(t)}
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                              >
                                <Printer className="h-3.5 w-3.5 text-slate-500" />
                                إيصال
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setReceiptTicket(t)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-700"
                            >
                              <Printer className="h-4 w-4 text-sky-600" />
                              إيصال استلام PDF
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const tech = technicians.find((x) => x.id === draft.assignedTechId);
                              handleSafeUpdateTicket(t, {
                                status: draft.status,
                                quoteAmount: Math.max(0, Number(draft.quoteAmount) || 0),
                                quoteNote: draft.quoteNote.trim().slice(0, 500),
                                preferredSlot: draft.preferredSlot.slice(0, 100),
                                assignedTechId: tech ? tech.id : '',
                                assignedTechName: tech ? tech.name : '',
                                partsUsed: draft.partsUsed,
                              });
                            }}
                            className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700"
                          >
                            {draft.status === 'ready'
                              ? 'حفظ كجاهز للتسليم وفتح الفاتورة'
                              : 'حفظ التحديث وإشعار العميل'}
                          </button>
                        </div>
                      </div>

                      <ChatThread
                        parentCollection="maintenance"
                        parentId={t.id}
                        senderRole="admin"
                        senderName="إدارة المركز"
                        authReady={authReady}
                        uid={user.uid}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* ADMIN CREATE MAINTENANCE TICKET MODAL */}
            {newTicketModalOpen && onAdminCreateTicket && (
              <div
                className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 overflow-y-auto"
                onClick={() => !savingNewTicket && setNewTicketModalOpen(false)}
              >
                <form
                  onSubmit={handleSubmitAdminNewTicket}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-amber-200 overflow-hidden"
                >
                  <div className="flex items-center justify-between gap-2 bg-amber-50 border-b border-amber-200 px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Wrench className="h-4 w-4 text-amber-600" />
                      <h3 className="text-sm font-extrabold text-amber-950">
                        إدخال كرت صيانة جديد (من لوحة التحكم)
                      </h3>
                    </div>
                    <button
                      type="button"
                      disabled={savingNewTicket}
                      onClick={() => setNewTicketModalOpen(false)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-amber-200 bg-white text-slate-600 hover:bg-amber-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="mb-1 block font-bold text-slate-700">اسم العميل *</label>
                      <input
                        type="text"
                        required
                        value={newTicketForm.customerName}
                        onChange={(e) => setNewTicketForm((p) => ({ ...p, customerName: e.target.value }))}
                        placeholder="الاسم الكامل للعميل"
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-slate-700">رقم الهاتف *</label>
                      <input
                        type="tel"
                        required
                        dir="ltr"
                        value={newTicketForm.customerPhone}
                        onChange={(e) => setNewTicketForm((p) => ({ ...p, customerPhone: e.target.value }))}
                        placeholder="9xxxxxxx"
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-start"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-slate-700">نوع الجهاز</label>
                      <input
                        type="text"
                        value={newTicketForm.deviceType}
                        onChange={(e) => setNewTicketForm((p) => ({ ...p, deviceType: e.target.value }))}
                        placeholder="لابتوب / كمبيوتر / طابعة / كاميرا..."
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-slate-700">الماركة / الموديل</label>
                      <input
                        type="text"
                        value={newTicketForm.deviceBrand}
                        onChange={(e) => setNewTicketForm((p) => ({ ...p, deviceBrand: e.target.value }))}
                        placeholder="HP / Dell / Lenovo / Hikvision..."
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block font-bold text-slate-700">وصف العطل المطلوب صيانته *</label>
                      <textarea
                        required
                        rows={2}
                        value={newTicketForm.issueSummary}
                        onChange={(e) => setNewTicketForm((p) => ({ ...p, issueSummary: e.target.value }))}
                        placeholder="وصف واضح للمشكلة أو الصيانة المطلوبة..."
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-slate-700">مكان الخدمة</label>
                      <select
                        value={newTicketForm.serviceMode}
                        onChange={(e) => setNewTicketForm((p) => ({ ...p, serviceMode: e.target.value as ServiceMode }))}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2 bg-white"
                      >
                        <option value="in_shop">داخل المحل</option>
                        <option value="on_site">زيارة ميدانية</option>
                        <option value="pickup">استلام وتوصيل</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-slate-700">الفني المكلّف</label>
                      <select
                        value={newTicketForm.assignedTechId}
                        onChange={(e) => setNewTicketForm((p) => ({ ...p, assignedTechId: e.target.value }))}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2 bg-white"
                      >
                        <option value="">غير معيّن حالياً</option>
                        {technicians.map((tech) => (
                          <option key={tech.id} value={tech.id}>
                            {tech.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-slate-700">التكلفة المبدئية (ر.ع.)</label>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        dir="ltr"
                        value={newTicketForm.quoteAmount}
                        onChange={(e) => setNewTicketForm((p) => ({ ...p, quoteAmount: e.target.value }))}
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-bold text-slate-700">ملاحظة</label>
                      <input
                        type="text"
                        value={newTicketForm.quoteNote}
                        onChange={(e) => setNewTicketForm((p) => ({ ...p, quoteNote: e.target.value }))}
                        placeholder="ملحقات مرفقة أو ملاحظة..."
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-2"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-4 py-3">
                    <button
                      type="button"
                      disabled={savingNewTicket}
                      onClick={() => setNewTicketModalOpen(false)}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      إلغاء
                    </button>
                    <button
                      type="submit"
                      disabled={savingNewTicket}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600 disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" />
                      {savingNewTicket ? 'جارٍ الحفظ...' : 'حفظ كرت الصيانة'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* EXPANDED STORE ORDER DETAIL MODAL (Accessible from Split View & Orders View) */}
            {expandedOrder && (() => {
              const o = expandedOrder;
              const linkedInvoice = invoices.find(
                (inv) => inv.linkedType === 'order' && inv.linkedId === o.id,
              );
              const itemsSubtotal = o.items.reduce(
                (sum, it) => sum + Number(it.price || 0) * Number(it.qty || 1),
                0,
              );
              const deliveryFee = Number(o.deliveryFee || 0);
              const orderPaymentLabel =
                o.paymentMethod === 'online_card'
                  ? 'بطاقة أونلاين'
                  : o.paymentMethod === 'bank_muscat'
                    ? 'تحويل بنك مسقط'
                    : o.paymentMethod === 'oman_arab_bank'
                      ? 'تحويل بنك عمان العربي'
                      : 'الدفع عند الاستلام';

              return (
                <div
                  className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto"
                  onClick={() => setExpandedId(null)}
                >
                  <div
                    className="w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white shadow-2xl border border-slate-200"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-sky-50 border-b border-sky-200 px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <ShoppingBag className="h-4 w-4 text-sky-600 shrink-0" />
                        <span className="font-mono text-sm font-extrabold text-sky-800">
                          {o.orderCode}
                        </span>
                        <span className="rounded-md bg-white border border-sky-200 px-2 py-0.5 text-[10px] font-bold text-slate-800">
                          {ORDER_STATUS_LABELS[o.status]}
                        </span>
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {o.customerName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {canDeleteRecords && onDeleteOrder && (
                          confirmDeleteKey === `ord-${o.id}` ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteKey(null);
                                  setExpandedId(null);
                                  onDeleteOrder(o.id);
                                }}
                                className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
                              >
                                تأكيد الحذف
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteKey(null)}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600"
                              >
                                إلغاء
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              title="حذف طلب المتجر"
                              onClick={() => setConfirmDeleteKey(`ord-${o.id}`)}
                              className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedId(null)}
                          aria-label="إغلاق"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 space-y-4 bg-slate-50/40">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                            <span className="font-bold text-slate-900 flex items-center gap-1.5">
                              <Navigation className="h-3.5 w-3.5 text-sky-600" />
                              بيانات العميل والتوصيل
                            </span>
                            <span className="text-[11px] text-slate-500 tabular-nums">
                              {formatShortDate(o.createdAt)}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <p className="text-[10px] text-slate-400">اسم العميل</p>
                              <p className="font-bold text-slate-900">{o.customerName}</p>
                            </div>
                            <div>
                              <p className="text-[10px] text-slate-400">رقم الهاتف</p>
                              <div className="flex items-center gap-1.5">
                                <a
                                  href={`tel:${o.customerPhone}`}
                                  dir="ltr"
                                  className="font-bold text-sky-700 hover:underline tabular-nums"
                                >
                                  {o.customerPhone}
                                </a>
                                <a
                                  href={buildWhatsAppUrl(
                                    `مرحباً ${o.customerName}، بخصوص طلبك رقم ${o.orderCode} من مركز التقنية الحديثة - صلالة:`,
                                    o.customerPhone,
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100"
                                >
                                  <MessageCircle className="h-3 w-3" />
                                  واتساب
                                </a>
                              </div>
                            </div>
                            <div>
                              <p className="text-[10px] text-slate-400">طريقة الاستلام</p>
                              <p className="font-semibold text-slate-800">
                                {o.deliveryMethod === 'delivery' ? 'توصيل للموقع' : 'استلام من المحل'}
                              </p>
                            </div>
                            {o.deliveryArea && (
                              <div>
                                <p className="text-[10px] text-slate-400">المنطقة</p>
                                <p className="font-semibold text-slate-800">{o.deliveryArea}</p>
                              </div>
                            )}
                            {o.deliverySlot && (
                              <div>
                                <p className="text-[10px] text-slate-400">موعد التوصيل</p>
                                <p className="font-semibold text-slate-800">{o.deliverySlot}</p>
                              </div>
                            )}
                            {o.address && (
                              <div className="col-span-2">
                                <p className="text-[10px] text-slate-400">العنوان التفصيلي</p>
                                <p className="font-medium text-slate-700">{o.address}</p>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-2.5 text-xs flex flex-col justify-between">
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                              <span className="font-bold text-slate-900 flex items-center gap-1.5">
                                <FileText className="h-3.5 w-3.5 text-emerald-600" />
                                الدفع والفاتورة المرتبطة
                              </span>
                              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                                {orderPaymentLabel}
                              </span>
                            </div>
                            {o.paymentReference && (
                              <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 font-semibold">
                                مرجع الدفع / التحويل: <span dir="ltr">{o.paymentReference}</span>
                              </p>
                            )}
                            {o.notes && (
                              <div className="rounded-lg bg-amber-50/70 border border-amber-200/80 px-2.5 py-1.5">
                                <span className="text-[10px] font-bold text-amber-800 block">
                                  ملاحظات العميل:
                                </span>
                                <p className="text-slate-700">{o.notes}</p>
                              </div>
                            )}
                          </div>

                          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                            {linkedInvoice ? (
                              <>
                                <span className="inline-flex items-center gap-1.5 text-emerald-700 font-bold">
                                  <CheckCircle2 className="h-4 w-4" />
                                  فاتورة <span className="font-mono">{linkedInvoice.invoiceCode}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setOrderInvoiceModal(linkedInvoice)}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                  عرض / طباعة الفاتورة
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="text-[11px] text-slate-500">
                                  لم تُصدر فاتورة لهذا الطلب بعد
                                </span>
                                <button
                                  type="button"
                                  disabled={convertingOrderId === o.id}
                                  onClick={() => createOrOpenInvoiceForOrder(o, false)}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
                                >
                                  <FileText className="h-3.5 w-3.5" />
                                  {convertingOrderId === o.id
                                    ? 'جارٍ التحويل...'
                                    : 'تحويل إلى فاتورة مبيعات'}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
                        <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-800">
                          <span className="flex items-center gap-1.5">
                            <Package className="h-3.5 w-3.5 text-sky-600" />
                            الأصناف المطلوبة ({o.items.length})
                          </span>
                          <span className="text-[11px] text-slate-500 tabular-nums">
                            إجمالي القطع: {o.items.reduce((s, it) => s + Number(it.qty || 1), 0)}
                          </span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs text-start">
                            <thead className="bg-slate-50/60 text-[11px] text-slate-500 border-b border-slate-100">
                              <tr>
                                <th className="py-2 px-3 text-start font-semibold">الصنف</th>
                                <th className="py-2 px-3 text-center font-semibold">الكمية</th>
                                <th className="py-2 px-3 text-end font-semibold">سعر الوحدة</th>
                                <th className="py-2 px-3 text-end font-semibold">الإجمالي</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {o.items.map((item, idx) => (
                                <tr key={`${o.id}-it-${idx}`} className="hover:bg-slate-50/50">
                                  <td className="py-2 px-3 font-semibold text-slate-900">{item.name}</td>
                                  <td className="py-2 px-3 text-center font-bold tabular-nums text-slate-800">
                                    {item.qty}
                                  </td>
                                  <td className="py-2 px-3 text-end tabular-nums text-slate-600">
                                    {formatOMR(item.price)}
                                  </td>
                                  <td className="py-2 px-3 text-end font-bold tabular-nums text-slate-900">
                                    {formatOMR(Number(item.price || 0) * Number(item.qty || 1))}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot className="bg-slate-50/80 border-t border-slate-200 text-xs">
                              <tr>
                                <td colSpan={3} className="py-1.5 px-3 text-end text-slate-600">
                                  مجموع الأصناف
                                </td>
                                <td className="py-1.5 px-3 text-end font-semibold tabular-nums text-slate-800">
                                  {formatOMR(itemsSubtotal)}
                                </td>
                              </tr>
                              {deliveryFee > 0 && (
                                <tr>
                                  <td colSpan={3} className="py-1.5 px-3 text-end text-slate-600">
                                    رسوم التوصيل
                                  </td>
                                  <td className="py-1.5 px-3 text-end font-semibold tabular-nums text-slate-800">
                                    {formatOMR(deliveryFee)}
                                  </td>
                                </tr>
                              )}
                              <tr className="bg-sky-50/70">
                                <td colSpan={3} className="py-2 px-3 text-end font-extrabold text-slate-900">
                                  الإجمالي النهائي للطلب
                                </td>
                                <td className="py-2 px-3 text-end font-extrabold tabular-nums text-sky-800 text-sm">
                                  {formatOMR(o.totalAmount)}
                                </td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-[11px] font-bold text-slate-600">
                          تحديث حالة الطلب (اختيار «تم التأكيد» يُصدر فاتورة مبيعات تلقائياً):
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          {Object.entries(ORDER_STATUS_LABELS).map(([k, v]) => (
                            <button
                              key={k}
                              type="button"
                              disabled={convertingOrderId === o.id}
                              onClick={() =>
                                handleSafeUpdateOrder(o.id, {
                                  status: k as OrderStatus,
                                  notes: o.notes,
                                })
                              }
                              className={`rounded-lg px-3 py-1.5 text-xs font-semibold min-h-[34px] border transition-colors ${
                                o.status === k
                                  ? k === 'confirmed'
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-sky-600 text-white border-sky-600'
                                  : k === 'confirmed'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {k === 'confirmed' ? `${v} (+ فاتورة تلقائية)` : v}
                            </button>
                          ))}
                        </div>
                      </div>

                      <ChatThread
                        parentCollection="orders"
                        parentId={o.id}
                        senderRole="admin"
                        senderName="إدارة المركز"
                        authReady={authReady}
                        uid={user.uid}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        );
      })()}

      {/* TECHNICIANS TAB */}
      {activeTab === 'technicians' && allowedTabIds.includes('technicians') && (
        <TechniciansPanel
          technicians={technicians}
          tickets={tickets}
          users={usersList}
          actorId={user.uid}
          actorName={user.displayName || 'إدارة المركز'}
          onNotify={onNotify}
        />
      )}

      {/* PRODUCTS TAB: No Product Images + Row Checkboxes + Top Selection Action Toolbar */}
      {activeTab === 'products' && allowedTabIds.includes('products') && (() => {
        const allPageSelected =
          pagedProducts.length > 0 && pagedProducts.every((p) => selectedProductIds.has(p.id));
        const toggleAllPage = () => {
          setSelectedProductIds((prev) => {
            const next = new Set(prev);
            if (allPageSelected) {
              pagedProducts.forEach((p) => next.delete(p.id));
            } else {
              pagedProducts.forEach((p) => next.add(p.id));
            }
            return next;
          });
          setConfirmBulkDeleteProducts(false);
        };

        return (
          <div className="space-y-3">
            {/* Compact Top Import / Add Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-slate-200 px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {canAddProductPerm && (
                  <button
                    type="button"
                    onClick={() => {
                      resetForm();
                      setProductFormOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-700 shadow-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    إضافة صنف جديد
                  </button>
                )}
                {(canAddProductPerm || canEditProductPerm) && (
                  <button
                    type="button"
                    onClick={() => setCategoriesModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-900 hover:bg-teal-100"
                    title="إضافة تصنيف جديد وإدارة التصنيفات (F7)"
                  >
                    <FolderPlus className="h-3.5 w-3.5 text-teal-700" />
                    التصنيفات (+ جديد)
                  </button>
                )}
                {onRefreshStoreImages && (
                  <div className="inline-flex items-center rounded-lg border border-emerald-200 bg-emerald-50/80 p-0.5 gap-1">
                    <select
                      aria-label="حجم صور الويب"
                      value={storeImageSizePreset}
                      onChange={(e) => setStoreImageSizePreset(e.target.value as WebImageSizePreset)}
                      className="h-7 rounded-md border border-emerald-200 bg-white px-1.5 text-[11px] font-bold text-emerald-900 focus:outline-none"
                    >
                      {Object.values(WEB_IMAGE_SIZE_PRESETS).map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.labelAr}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={refreshingImages}
                      onClick={async () => {
                        setRefreshingImages(true);
                        try {
                          await onRefreshStoreImages({
                            sizePreset: storeImageSizePreset,
                            liveWebSearch: false,
                          });
                        } finally {
                          setRefreshingImages(false);
                        }
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Globe className="h-3.5 w-3.5" />
                      {refreshingImages ? 'جارٍ التحديث...' : 'تحديث صور المتجر من الويب'}
                    </button>
                  </div>
                )}
                {canEditProductPerm && (
                  <button
                    type="button"
                    disabled={autoClassifying || products.length === 0}
                    onClick={handleAutoClassifyAllProducts}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {autoClassifying ? 'جاري التوزيع...' : 'تصنيف تلقائي'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => downloadExcelTemplate('products')}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-700"
                >
                  <Download className="h-3.5 w-3.5 text-sky-600" />
                  قالب Excel
                </button>
                {canAddProductPerm && (
                  <button
                    type="button"
                    disabled={importingExcel}
                    onClick={() => excelInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {importingExcel ? 'جاري الاستيراد...' : 'استيراد Excel'}
                  </button>
                )}
                <input
                  ref={excelInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleImportProductsExcel}
                  className="hidden"
                />
              </div>
              <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                إجمالي الأصناف: {sortedProducts.length}
              </span>
            </div>

            {/* Compact Vibrant Add / Edit Product Modal Dialog */}
            <ProductQuickModal
              open={productFormOpen}
              accent="sky"
              editingProduct={editingProduct}
              customCategories={customCategories}
              canViewCost={canViewProductCost}
              onAddStoreCategory={onAddStoreCategory}
              onSaveProduct={onSaveProduct}
              onClose={() => {
                resetForm();
                setProductFormOpen(false);
              }}
              onNotify={onNotify}
            />

            {/* Full-Width Products Workspace */}
            <div className="w-full space-y-2">
              {/* Selection Action Toolbar (تعديل، تعديل السعر، حذف، تصدير Excel، مشاركة) */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-50/70 border border-sky-200 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allPageSelected}
                      onChange={toggleAllPage}
                      className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                    />
                    <span>تحديد الكل</span>
                    {selectedProductIds.size > 0 && (
                      <span className="rounded-md bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                        {selectedProductIds.size} محدد
                      </span>
                    )}
                  </label>

                  {canEditProductPerm && (
                    <>
                      <button
                        type="button"
                        disabled={!singleSelectedProduct}
                        onClick={() => singleSelectedProduct && handleEditProduct(singleSelectedProduct)}
                        title="اختر صنفاً واحداً لتعديله"
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-xs font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-40"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        تعديل
                      </button>
                      <button
                        type="button"
                        disabled={!singleSelectedProduct}
                        onClick={() => {
                          if (!singleSelectedProduct) return;
                          setQuickPriceId(singleSelectedProduct.id);
                          setQuickPriceVal(String(singleSelectedProduct.price));
                        }}
                        title="اختر صنفاً واحداً لتعديل سعر بيعه"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
                      >
                        <Tag className="h-3.5 w-3.5" />
                        تعديل السعر
                      </button>
                    </>
                  )}

                  {canDeleteProductPerm && (
                    confirmBulkDeleteProducts && selectedProductsList.length > 0 ? (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 text-xs">
                        <span className="font-bold text-rose-800">
                          حذف {selectedProductsList.filter((p) => !p.isDemo).length} صنف؟
                        </span>
                        <button
                          type="button"
                          onClick={handleBulkDeleteSelectedProducts}
                          className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-rose-700"
                        >
                          تأكيد
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmBulkDeleteProducts(false)}
                          className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] text-slate-600"
                        >
                          إلغاء
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={selectedProductsList.filter((p) => !p.isDemo).length === 0}
                        onClick={() => setConfirmBulkDeleteProducts(true)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        حذف
                      </button>
                    )
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleExportSelectedProductsExcel}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    تصدير Excel
                  </button>
                  <button
                    type="button"
                    onClick={handleShareSelectedProducts}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-xs font-bold text-sky-800 hover:bg-sky-50"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    مشاركة
                  </button>
                </div>
              </div>

              {/* Centered Floating Modal for Quick Price Update (F4 or Toolbar "تعديل السعر") */}
              {quickPriceId && (() => {
                const targetProd = products.find((p) => p.id === quickPriceId);
                if (!targetProd) return null;
                return (
                  <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3"
                    onClick={() => {
                      if (!savingQuickPrice) {
                        setQuickPriceId(null);
                        setQuickPriceVal('');
                      }
                    }}
                  >
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="w-full max-w-md rounded-2xl border-2 border-emerald-300 bg-white shadow-2xl p-4 space-y-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-emerald-100">
                        <span className="text-sm font-extrabold text-emerald-950 flex items-center gap-1.5">
                          <Tag className="h-4 w-4 text-emerald-600" />
                          تعديل سعر البيع السريع
                        </span>
                        <button
                          type="button"
                          disabled={savingQuickPrice}
                          onClick={() => {
                            setQuickPriceId(null);
                            setQuickPriceVal('');
                          }}
                          className="rounded-lg border border-slate-200 p-1 text-slate-500 hover:bg-slate-100"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="space-y-1">
                        <p className="font-bold text-slate-900">{targetProd.name}</p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          السعر الحالي: <strong className="text-emerald-800">{formatOMR(targetProd.price)}</strong>
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step="0.05"
                          min={0}
                          max={50000}
                          autoFocus
                          dir="ltr"
                          value={quickPriceVal}
                          onChange={(e) => setQuickPriceVal(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSaveQuickPrice(targetProd);
                            } else if (e.key === 'Escape') {
                              setQuickPriceId(null);
                              setQuickPriceVal('');
                            }
                          }}
                          className="flex-1 rounded-xl border-2 border-emerald-400 bg-emerald-50/40 px-3 py-2 text-sm font-extrabold text-slate-900 tabular-nums text-center focus:bg-white focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={savingQuickPrice}
                          onClick={() => handleSaveQuickPrice(targetProd)}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          {savingQuickPrice ? '...' : 'حفظ السعر'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Compact Sort & Filter Toolbar for Products */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-1.5">
                <div className="relative flex-1 min-w-[140px]">
                  <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    data-primary-search="true"
                    type="search"
                    value={prodSearch}
                    onChange={(e) => {
                      setProdSearch(e.target.value);
                      setProdPage(1);
                      setActiveProductRowIdx(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown' && pagedProducts.length > 0) {
                        e.preventDefault();
                        e.currentTarget.blur();
                        setActiveProductRowIdx(0);
                      } else if (e.key === 'Escape' && prodSearch) {
                        setProdSearch('');
                      }
                    }}
                    placeholder="بحث ذكي بأي جزء من اسم الصنف... (/ أو Ctrl+K)"
                    className="w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1 text-xs"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1 text-[11px]">
                  <span className="text-slate-500 font-semibold ml-1">ترتيب:</span>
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
                      onClick={() => toggleProdSort(s.id)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-semibold transition-colors ${
                        prodSortBy === s.id
                          ? 'bg-sky-600 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <ArrowUpDown className="h-3 w-3" />
                      {s.label}
                      {prodSortBy === s.id && (prodSortDir === 'asc' ? ' ↑' : ' ↓')}
                    </button>
                  ))}
                  <select
                    value={prodStatusFilter}
                    onChange={(e) => {
                      setProdStatusFilter(e.target.value as 'all' | 'in_stock' | 'low' | 'out');
                      setProdPage(1);
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                  >
                    <option value="all">الكل ({products.length})</option>
                    <option value="in_stock">متوفر</option>
                    <option value="low">منخفض (≤3)</option>
                    <option value="out">نفد (0)</option>
                  </select>
                  <select
                    aria-label="تصفية حسب التصنيف"
                    value={prodCategoryFilter}
                    onChange={(e) => {
                      setProdCategoryFilter(e.target.value);
                      setProdPage(1);
                      setActiveProductRowIdx(0);
                    }}
                    className="rounded-lg border border-teal-200 bg-white px-2 py-1 text-[11px] font-semibold text-teal-900 max-w-[155px]"
                  >
                    <option value="all">كل التصنيفات</option>
                    <optgroup label="التصنيفات الأساسية">
                      {BUILT_IN_CATEGORY_KEYS.map((ck) => (
                        <option key={ck} value={ck}>
                          {CATEGORY_LABELS[ck]}
                        </option>
                      ))}
                    </optgroup>
                    {customCategories.length > 0 && (
                      <optgroup label="تصنيفات مخصصة">
                        {customCategories.map((c) => (
                          <option key={c.id} value={c.slug}>
                            {c.label}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
              </div>

              <div className="hidden sm:flex flex-wrap items-center gap-3 px-2 text-[10.5px] font-bold text-slate-500 select-none">
                <span className="inline-flex items-center gap-1 text-sky-700">
                  <Keyboard className="h-3.5 w-3.5" />
                  تحكم البضاعة:
                </span>
                <span>ضغطة: تحديد</span>
                <span>ضغطتان / <kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">Enter</kbd>: فتح وتعديل</span>
                <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">F2</kbd> صنف جديد</span>
                <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">F4</kbd> تعديل السعر</span>
                <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">F6</kbd>/<kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">C</kbd> التصنيف</span>
                <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">F7</kbd> تصنيف جديد</span>
                <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">↑↓</kbd> تنقل</span>
                <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">←→</kbd> الصفحات</span>
                <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">Space</kbd> اختيار</span>
                <span><kbd className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[10px] border border-slate-200">Alt+←→</kbd> التبويبات</span>
              </div>

              <div ref={productsTableContainerRef} className="rounded-xl bg-white border border-slate-200 overflow-x-auto">
                {pagedProducts.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    {products.length === 0 ? 'لا توجد أصناف مسجلة حالياً.' : 'لا توجد أصناف مطابقة للفلتر.'}
                  </div>
                ) : (
                  <table className="w-full text-start text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-sky-50/70 text-[11px] font-extrabold text-sky-950">
                        <th className="py-2 px-2 w-8 text-center">
                          <input
                            type="checkbox"
                            checked={
                              pagedProducts.length > 0 &&
                              pagedProducts.every((pr) => selectedProductIds.has(pr.id))
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedProductIds(new Set(pagedProducts.map((pr) => pr.id)));
                              } else {
                                setSelectedProductIds(new Set());
                              }
                            }}
                            aria-label="تحديد جميع أصناف الصفحة"
                            className="h-4 w-4 rounded border-slate-300 text-sky-600 cursor-pointer"
                          />
                        </th>
                        <th
                          onClick={() => toggleProdSort('code')}
                          title="اضغط للفرز حسب الكود"
                          className="py-2 px-2 text-start w-20 cursor-pointer select-none hover:bg-sky-100/80 transition-colors"
                        >
                          <span className="inline-flex items-center gap-1">
                            الكود
                            <span className="text-[10px] text-sky-600">{prodSortBy === 'code' ? (prodSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                          </span>
                        </th>
                        <th
                          onClick={() => toggleProdSort('name')}
                          title="اضغط للفرز حسب اسم الصنف"
                          className="py-2 px-2 text-start max-w-[340px] cursor-pointer select-none hover:bg-sky-100/80 transition-colors"
                        >
                          <span className="inline-flex items-center gap-1">
                            اسم الصنف
                            <span className="text-[10px] text-sky-600">{prodSortBy === 'name' ? (prodSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                          </span>
                        </th>
                        <th
                          onClick={() => toggleProdSort('amount')}
                          title="اضغط للفرز حسب سعر البيع"
                          className="py-2 px-2.5 text-end whitespace-nowrap w-28 cursor-pointer select-none hover:bg-sky-100/80 transition-colors"
                        >
                          <span className="inline-flex items-center gap-1">
                            سعر البيع
                            <span className="text-[10px] text-sky-600">{prodSortBy === 'amount' ? (prodSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                          </span>
                        </th>
                        {canViewProductCost && (
                          <th
                            onClick={() => toggleProdSort('cost')}
                            title="اضغط للفرز حسب سعر الشراء"
                            className="hidden md:table-cell py-2 px-2 text-end whitespace-nowrap w-24 cursor-pointer select-none hover:bg-sky-100/80 transition-colors"
                          >
                            <span className="inline-flex items-center gap-1">
                              سعر الشراء
                              <span className="text-[10px] text-sky-600">{prodSortBy === 'cost' ? (prodSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                            </span>
                          </th>
                        )}
                        <th
                          onClick={() => toggleProdSort('status')}
                          title="اضغط للفرز حسب الكمية والحالة"
                          className="py-2 px-2 text-center whitespace-nowrap w-28 cursor-pointer select-none hover:bg-sky-100/80 transition-colors"
                        >
                          <span className="inline-flex items-center gap-1">
                            الكمية / الحالة
                            <span className="text-[10px] text-sky-600">{prodSortBy === 'status' ? (prodSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                          </span>
                        </th>
                        <th
                          onClick={() => toggleProdSort('category')}
                          title="اضغط للفرز حسب التصنيف"
                          className="py-2 px-2 text-start whitespace-nowrap w-40 cursor-pointer select-none hover:bg-sky-100/80 transition-colors"
                        >
                          <span className="inline-flex items-center gap-1">
                            التصنيف
                            <span className="text-[10px] text-sky-600">{prodSortBy === 'category' ? (prodSortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {pagedProducts.map((p, pIdx) => {
                        const isChecked = selectedProductIds.has(p.id);
                        const isRowActive = pIdx === activeProductRowIdx;
                        const stockLabel =
                          p.stockQty < 0
                            ? `سالب (${p.stockQty})`
                            : p.stockQty === 0
                              ? 'نفد'
                              : p.stockQty <= 3
                                ? 'منخفض'
                                : 'متوفر';
                        const stockCls =
                          p.stockQty <= 0
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : p.stockQty <= 3
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200';
                        const prodIsService = isServiceProduct(p);
                        const effectiveStockLabel = prodIsService ? 'خدمة' : stockLabel;
                        const effectiveStockCls = prodIsService
                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          : stockCls;
                        const effectiveCat = resolveProductCategory(p, customCategories);
                        const smartCode = generateSmartProductCode(p.name, p.brand);

                        return (
                          <tr
                            key={p.id}
                            data-kbd-active-row={isRowActive ? 'products' : undefined}
                            onClick={() => setActiveProductRowIdx(pIdx)}
                            onDoubleClick={() => {
                              setActiveProductRowIdx(pIdx);
                              if (canEditProductPerm) handleEditProduct(p);
                            }}
                            title={
                              canEditProductPerm
                                ? 'ضغطة واحدة للتحديد · اضغط مرتين (أو Enter) للفتح والتعديل · F4 لتعديل السعر'
                                : undefined
                            }
                            className={`cursor-pointer transition-colors select-none ${
                              isRowActive
                                ? 'bg-sky-50 ring-2 ring-inset ring-sky-400/80'
                                : isChecked
                                  ? 'bg-sky-50/60'
                                  : 'hover:bg-slate-50/70'
                            }`}
                          >
                            <td className="py-1.5 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleSelectProduct(p.id)}
                                className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer"
                              />
                            </td>
                            <td className="py-1.5 px-2 whitespace-nowrap">
                              <span className="font-mono text-[10px] font-bold rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-slate-700">
                                {smartCode}
                              </span>
                            </td>
                            <td className="py-1.5 px-2 font-bold text-slate-900 max-w-[340px] truncate">
                              {p.name}
                            </td>
                            <td className="py-1.5 px-2.5 text-end font-extrabold text-emerald-900 tabular-nums whitespace-nowrap">
                              {formatOMR(p.price)}
                            </td>
                            {canViewProductCost && (
                              <td className="hidden md:table-cell py-1.5 px-2 text-end font-semibold text-amber-800 tabular-nums whitespace-nowrap">
                                {(p.costPrice || 0) > 0 ? formatOMR(p.costPrice || 0) : '—'}
                              </td>
                            )}
                            <td className="py-1.5 px-2 text-center whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5">
                                {!prodIsService && (
                                  <strong
                                    className={`font-mono tabular-nums ${
                                      p.stockQty <= 0
                                        ? 'text-rose-700'
                                        : p.stockQty <= 3
                                          ? 'text-amber-700'
                                          : 'text-slate-800'
                                    }`}
                                  >
                                    {p.stockQty}
                                  </strong>
                                )}
                                <span
                                  className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${effectiveStockCls}`}
                                >
                                  {effectiveStockLabel}
                                </span>
                              </span>
                              {!prodIsService && (
                                <div className="mt-0.5 text-[9.5px] font-semibold text-slate-400 tabular-nums">
                                  افتتاحي: {getProductOpeningStock(p) ?? 0}
                                </div>
                              )}
                            </td>
                            <td
                              className="py-1 px-2 text-[11px] whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                            >
                              {canEditProductPerm && !p.isDemo ? (
                                <select
                                  data-prod-cat-select={pIdx}
                                  aria-label={`تصنيف ${p.name}`}
                                  value={effectiveCat}
                                  disabled={savingCategoryId === p.id}
                                  onFocus={() => setActiveProductRowIdx(pIdx)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      e.preventDefault();
                                      e.currentTarget.blur();
                                    }
                                  }}
                                  onChange={(e) => {
                                    const nextCat = e.target.value as ProductCategory;
                                    e.currentTarget.blur();
                                    void handleQuickCategoryChange(p, nextCat);
                                  }}
                                  className="w-full max-w-[160px] rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:border-sky-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 focus:outline-none cursor-pointer disabled:opacity-50 transition-colors"
                                >
                                  {!(BUILT_IN_CATEGORY_KEYS as readonly string[]).includes(
                                    effectiveCat,
                                  ) &&
                                    !customCategories.some((c) => c.slug === effectiveCat) && (
                                      <option value={effectiveCat}>
                                        {getCategoryLabel(effectiveCat, customCategories)}
                                      </option>
                                    )}
                                  <optgroup label="التصنيفات الأساسية">
                                    {BUILT_IN_CATEGORY_KEYS.map((catKey) => (
                                      <option key={catKey} value={catKey}>
                                        {CATEGORY_LABELS[catKey]}
                                      </option>
                                    ))}
                                  </optgroup>
                                  {customCategories.length > 0 && (
                                    <optgroup label="تصنيفات مخصصة">
                                      {customCategories.map((cat) => (
                                        <option key={cat.id} value={cat.slug}>
                                          {cat.label}
                                        </option>
                                      ))}
                                    </optgroup>
                                  )}
                                </select>
                              ) : (
                                <span className="text-slate-500">
                                  {getCategoryLabel(effectiveCat, customCategories)}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* 15-row Pagination Bar for Products */}
              {sortedProducts.length > PRODUCTS_PAGE_SIZE && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 px-1">
                  <span className="tabular-nums">
                    عرض {(safeProdPage - 1) * PRODUCTS_PAGE_SIZE + 1}–
                    {Math.min(safeProdPage * PRODUCTS_PAGE_SIZE, sortedProducts.length)} من {sortedProducts.length} صنف
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeProdPage <= 1}
                      onClick={() => {
                        setProdPage((p) => Math.max(1, p - 1));
                        setActiveProductRowIdx(0);
                      }}
                      className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white px-2 py-1 font-semibold hover:bg-slate-50 disabled:opacity-40"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                      السابق
                    </button>
                    <span className="font-bold tabular-nums px-1">
                      {safeProdPage} / {prodTotalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeProdPage >= prodTotalPages}
                      onClick={() => {
                        setProdPage((p) => Math.min(prodTotalPages, p + 1));
                        setActiveProductRowIdx(0);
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
            {/* Manage & Add Product Categories Modal */}
            {categoriesModalOpen && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3"
                onClick={() => setCategoriesModalOpen(false)}
              >
                <div
                  className="w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between bg-gradient-to-l from-teal-700 to-sky-700 px-4 py-3 text-white">
                    <h3 className="text-sm font-extrabold flex items-center gap-2">
                      <Layers className="h-4 w-4" />
                      إدارة تصنيفات البضاعة وإضافة تصنيف جديد
                    </h3>
                    <button
                      type="button"
                      onClick={() => setCategoriesModalOpen(false)}
                      className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="p-4 space-y-4 max-h-[78vh] overflow-y-auto">
                    {onAddStoreCategory && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const clean = newCategoryLabel.trim();
                          if (clean.length < 2) {
                            onNotify('يرجى إدخال اسم تصنيف من حرفين على الأقل.', 'warning');
                            return;
                          }
                          setSavingNewCategory(true);
                          try {
                            const slug = await onAddStoreCategory(clean);
                            if (slug) {
                              setNewCategoryLabel('');
                              onNotify(`تمت إضافة التصنيف «${clean}» بنجاح وأصبح متاحاً فوراً في قائمة الأصناف.`, 'success');
                            }
                          } finally {
                            setSavingNewCategory(false);
                          }
                        }}
                        className="rounded-xl border border-teal-200 bg-teal-50/60 p-3 space-y-2"
                      >
                        <label className="block text-xs font-extrabold text-teal-950">
                          إضافة تصنيف جديد
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            autoFocus
                            maxLength={60}
                            value={newCategoryLabel}
                            onChange={(e) => setNewCategoryLabel(e.target.value)}
                            placeholder="مثال: كاميرات شبكية، طابعات باركود، شواحن أصلية..."
                            className="flex-1 rounded-lg border border-teal-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={savingNewCategory || newCategoryLabel.trim().length < 2}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-teal-700 disabled:opacity-50"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            {savingNewCategory ? 'جاري الحفظ...' : 'إضافة'}
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Custom Categories */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-extrabold text-slate-800">
                        التصنيفات المخصصة ({customCategories.length})
                      </h4>
                      {customCategories.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-slate-200 p-3 text-center text-xs text-slate-400">
                          لم تتم إضافة تصنيفات مخصصة بعد. أضف أول تصنيف من الأعلى.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {customCategories.map((cat) => {
                            const count = products.filter(
                              (pr) => resolveProductCategory(pr, customCategories) === cat.slug,
                            ).length;
                            return (
                              <div
                                key={cat.id}
                                className="flex items-center justify-between gap-2 rounded-lg border border-teal-200 bg-white px-3 py-2 text-xs"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setProdCategoryFilter(cat.slug);
                                    setProdPage(1);
                                    setCategoriesModalOpen(false);
                                  }}
                                  className="flex items-center gap-1.5 text-start font-bold text-slate-800 hover:text-teal-700 truncate"
                                  title="اضغط لعرض أصناف هذا التصنيف"
                                >
                                  <span className="truncate">{cat.label}</span>
                                  <span className="rounded bg-teal-50 border border-teal-200 px-1.5 py-0.5 text-[10px] font-mono text-teal-800">
                                    {count}
                                  </span>
                                </button>
                                {onDeleteStoreCategory && canDeleteProductPerm && (
                                  <button
                                    type="button"
                                    disabled={deletingCategoryId === cat.id}
                                    onClick={async () => {
                                      setDeletingCategoryId(cat.id);
                                      try {
                                        await onDeleteStoreCategory(cat.id);
                                      } finally {
                                        setDeletingCategoryId(null);
                                      }
                                    }}
                                    title="حذف التصنيف المخصص"
                                    className="rounded p-1 text-rose-500 hover:bg-rose-50 disabled:opacity-40"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Built-in Categories */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-extrabold text-slate-800">
                        التصنيفات الأساسية ({BUILT_IN_CATEGORY_KEYS.length}) — اضغط على أي تصنيف للفلترة
                      </h4>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {BUILT_IN_CATEGORY_KEYS.map((catKey) => {
                          const count = products.filter(
                            (pr) => resolveProductCategory(pr, customCategories) === catKey,
                          ).length;
                          const isSelected = prodCategoryFilter === catKey;
                          return (
                            <button
                              key={catKey}
                              type="button"
                              onClick={() => {
                                setProdCategoryFilter(isSelected ? 'all' : catKey);
                                setProdPage(1);
                                setCategoriesModalOpen(false);
                              }}
                              className={`flex items-center justify-between gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                                isSelected
                                  ? 'border-sky-500 bg-sky-50 text-sky-900'
                                  : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:bg-sky-50/60'
                              }`}
                            >
                              <span className="truncate">{CATEGORY_LABELS[catKey]}</span>
                              <span className="rounded bg-white border border-slate-200 px-1 py-0.5 text-[10px] font-mono text-slate-600">
                                {count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* USERS & PERMISSIONS TAB */}
      {activeTab === 'users' && permissions.manageUsers && (
        <UsersPermissionsPanel
          users={usersList}
          invites={staffInvites}
          orders={orders}
          tickets={tickets}
          transfers={transfers}
          onSaveTreasuryOpeningBalances={onSaveTreasuryOpeningBalances}
          currentUserId={user.uid}
          onNotify={onNotify}
        />
      )}
      </Suspense>
        </div>
      </div>

      {/* MAINTENANCE RECEIPT MODAL */}
      <MaintenanceReceiptModal
        ticket={
          receiptTicket
            ? tickets.find((t) => t.id === receiptTicket.id) || receiptTicket
            : null
        }
        receiverName={user.displayName || 'إدارة المركز'}
        approvedTechSignature={
          receiptTicket
            ? findApprovedTechSignature(
                receiptTicket.assignedTechId,
                receiptTicket.assignedTechName,
              )
            : ''
        }
        technicianNames={technicians.map((tech) => tech.name)}
        viewerRole="admin"
        canStaffSign={permissions.manageMaintenance}
        onApproveWithSignature={
          receiptTicket && permissions.manageMaintenance
            ? (payload) => handleCounterCustomerSignTicket(receiptTicket, payload)
            : undefined
        }
        onStaffSign={
          receiptTicket
            ? (payload) => onStaffSignTicket(receiptTicket.id, payload)
            : undefined
        }
        onToast={onNotify}
        onClose={() => setReceiptTicket(null)}
      />

      {/* TICKET OR STORE ORDER INVOICE MODAL */}
      <InvoicePreviewModal
        invoice={
          ticketInvoiceModal
            ? invoices.find((inv) => inv.id === ticketInvoiceModal.invoice.id) ||
              ticketInvoiceModal.invoice
            : orderInvoiceModal
              ? invoices.find((inv) => inv.id === orderInvoiceModal.id) || orderInvoiceModal
              : null
        }
        linkedTicket={
          ticketInvoiceModal
            ? tickets.find((t) => t.id === ticketInvoiceModal.ticket.id) ||
              ticketInvoiceModal.ticket
            : undefined
        }
        viewerRole="admin"
        actorName={user.displayName || 'إدارة المركز'}
        approvedStaffSignature={
          ticketInvoiceModal
            ? findApprovedTechSignature(
                ticketInvoiceModal.ticket.assignedTechId,
                ticketInvoiceModal.ticket.assignedTechName,
              )
            : currentUserProfile?.approvedSignature || ''
        }
        technicianNames={technicians.map((tech) => tech.name)}
        canEditInvoices={permissions.manageMaintenance || Boolean(permissions.manageInvoices)}
        maxPrintCount={isOwner ? undefined : currentUserProfile?.maxPrintCount}
        onStaffSign={handleStaffSignTicketInvoice}
        onCustomerSign={
          permissions.manageMaintenance || Boolean(permissions.manageInvoices)
            ? handleCustomerSignTicketInvoice
            : undefined
        }
        onRecordPrint={handleRecordTicketInvoicePrint}
        onChangeTemplate={handleChangeTicketInvoiceTemplate}
        onOpenEdit={
          Boolean(permissions.manageInvoices)
            ? (inv) => {
                if (!inv.id.startsWith('ticket-inv-')) {
                  setInitialEditInvoiceId(inv.id);
                }
                setTicketInvoiceModal(null);
                setOrderInvoiceModal(null);
                handleSelectTab('sales');
              }
            : undefined
        }
        onToast={onNotify}
        onClose={() => {
          setTicketInvoiceModal(null);
          setOrderInvoiceModal(null);
        }}
      />

      {/* QUICK OWNER CLEAR MODAL (Products, Invoices, Customers, Maintenance Tickets, Store Orders) */}
      {clearModalOpen && isOwner && onClearRecords && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          onClick={() => !clearingAll && setClearModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-rose-200 p-5 space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  تأكيد حذف الأصناف والفواتير والعملاء والصيانة وطلبات المتجر
                </h3>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  سيتم حذف جميع السجلات التالية نهائياً من قاعدة البيانات:
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 space-y-1.5 text-xs font-semibold text-rose-950">
              <div className="flex justify-between">
                <span>الأصناف والمنتجات</span>
                <span className="font-mono tabular-nums">{products.length} سجل</span>
              </div>
              <div className="flex justify-between">
                <span>الفواتير</span>
                <span className="font-mono tabular-nums">{invoices.length} سجل</span>
              </div>
              <div className="flex justify-between">
                <span>سجلات العملاء</span>
                <span className="font-mono tabular-nums">{customersLedger.length} سجل</span>
              </div>
              <div className="flex justify-between">
                <span>كروت الصيانة</span>
                <span className="font-mono tabular-nums">{tickets.length} سجل</span>
              </div>
              <div className="flex justify-between">
                <span>طلبات المتجر</span>
                <span className="font-mono tabular-nums">{orders.length} سجل</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={clearingAll}
                onClick={() => setClearModalOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={clearingAll}
                onClick={async () => {
                  setClearingAll(true);
                  try {
                    await onClearRecords([
                      'products',
                      'invoices',
                      'customers_ledger',
                      'maintenance',
                      'orders',
                    ]);
                    setClearModalOpen(false);
                  } finally {
                    setClearingAll(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                <Trash2 className="h-4 w-4" />
                {clearingAll ? 'جارٍ الحذف النهائي...' : 'تأكيد الحذف النهائي'}
              </button>
            </div>
          </div>
        </div>
      )}
      {productWorkbook && (
        <ExcelImportModal
          kind="products"
          workbook={productWorkbook}
          onClose={() => setProductWorkbook(null)}
          onConfirmProducts={handleConfirmProductsImport}
        />
      )}
    </section>
  );
};
