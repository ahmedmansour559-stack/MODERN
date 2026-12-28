import React, { useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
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
  Database,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  HardDrive,
  KeyRound,
  Landmark,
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
  Search,
  Shield,
  ShoppingBag,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Upload,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import {
  classifyProductNature,
  getCategoryDefaultImage,
  getCategoryLabel,
  IMAGES,
  MODEL_IMAGE_OPTIONS,
  resolveProductCategory,
  resolveProductImage,
} from '../data/catalog';
import {
  downloadExcelTemplate,
  loadExcelWorkbook,
  type ImportedProductRow,
  type LoadedExcelWorkbook,
} from '../lib/excelUtils';
import { db, isOwnerEmail } from '../lib/firebase';
import { useLang } from '../lib/i18n';
import {
  ALERT_SOUND_LABELS,
  getAlertSoundTheme,
  playTransactionAlert,
  setAlertSoundTheme,
  type AlertSoundTheme,
} from '../lib/soundAlerts';
import { smartMatch } from '../lib/smartSearch';
import {
  BUILT_IN_CATEGORY_KEYS,
  buildWhatsAppUrl,
  CATEGORY_LABELS,
  formatOMR,
  formatShortDate,
  generateCode,
  ORDER_STATUS_LABELS,
  PRODUCT_STATUS_LABELS,
  ROLE_LABELS,
  TICKET_STATUS_LABELS,
  type CustomerLedger,
  type CustomerReceiptRecord,
  type DailyActivityLog,
  type ExpenseRecord,
  type FeedbackItem,
  type Invoice,
  type InvoiceTemplateId,
  type MaintenanceTicket,
  type OrderRecord,
  type OrderStatus,
  type Product,
  type ProductCategory,
  type ProductStatus,
  type PurchaseRecord,
  type Quotation,
  type ReturnRecord,
  type StaffInvite,
  type StoreCategory,
  type Supplier,
  type Technician,
  type TicketPartUsed,
  type TicketStatus,
  type ToastTone,
  type TreasuryTransfer,
  type UserPermissions,
  type UserProfile,
} from '../types';
import { AccountingPanel } from './AccountingPanel';
import { BackupPanel } from './BackupPanel';
import { ChatThread } from './ChatThread';
import { DailyJournalReportPanel } from './DailyJournalReportPanel';
import {
  ExcelImportModal,
  type BulkImportProgressCb,
  type BulkSaveResult,
} from './ExcelImportModal';
import { buildInvoiceFromTicket, InvoicePreviewModal } from './InvoicePreviewModal';
import { InvoicesPanel } from './InvoicesPanel';
import { MaintenanceReceiptModal } from './MaintenanceReceiptModal';
import {
  getOperationalAlertsSummary,
  OperationalAlertsPanel,
} from './OperationalAlertsPanel';
import { OwnerReportsPanel } from './OwnerReportsPanel';
import { QuotationsPanel } from './QuotationsPanel';
import { SignatureImage } from './SignatureImage';
import { type SignaturePayload } from './SignaturePadBox';
import { TechniciansPanel } from './TechniciansPanel';
import { UsersPermissionsPanel } from './UsersPermissionsPanel';
import { type SignaturePayload as QuoteSigPayload } from './SignaturePadBox';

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
  hasRemoteProducts: boolean;
  onNotify: (msg: string, tone?: ToastTone) => void;
  onSeedCatalog: () => Promise<void>;
  onClearRecords?: (collections: string[]) => Promise<number>;
  onSaveProduct: (
    data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
    editId?: string,
  ) => Promise<void>;
  onBulkImportProducts?: (
    items: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[],
    onProgress?: (savedSoFar: number, total: number) => void,
  ) => Promise<{ saved: number; failed: number; firstError?: string }>;
  onDeleteProduct: (id: string) => Promise<void>;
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
  ) => Promise<void>;
  onDeleteQuotation: (id: string) => Promise<void>;
  onRecordQuotationPrint: (quotation: Quotation) => Promise<boolean>;
  onConvertQuotationToInvoice: (quotation: Quotation) => Promise<void>;
  onSignQuotationCustomer: (quotation: Quotation, payload: QuoteSigPayload) => Promise<void>;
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
  onRecordPurchase: (data: Omit<PurchaseRecord, 'id' | 'createdAt'>) => Promise<void>;
  onDeletePurchase?: (id: string) => Promise<void>;
  onRecordExpense: (data: Omit<ExpenseRecord, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteExpense: (id: string) => Promise<void>;
  onRecordReceipt: (data: Omit<CustomerReceiptRecord, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteReceipt?: (id: string) => Promise<void>;
  onRecordReturn: (data: Omit<ReturnRecord, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteReturn?: (id: string) => Promise<void>;
  onRecordTransfer: (data: Omit<TreasuryTransfer, 'id' | 'createdAt'>) => Promise<void>;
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
  | 'reports'
  | 'daily_report'
  | 'accounting'
  | 'invoices'
  | 'quotations'
  | 'tickets'
  | 'orders'
  | 'products'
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
  hasRemoteProducts,
  onNotify,
  onSeedCatalog,
  onClearRecords,
  onSaveProduct,
  onBulkImportProducts,
  onDeleteProduct,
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
  onDeleteSupplier,
  onAddCustomerLedger,
  onBulkImportParties,
  onDeleteCustomerLedger,
  onRecordPurchase,
  onDeletePurchase,
  onRecordExpense,
  onDeleteExpense,
  onRecordReceipt,
  onDeleteReceipt,
  onRecordReturn,
  onDeleteReturn,
  onRecordTransfer,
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
  const canDeleteRecords = isOwner || Boolean(permissions.deleteRecords);
  const canViewTotals = isOwner || Boolean(permissions.viewFinancialTotals);
  const [showSummaries, setShowSummaries] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('mtc_show_summaries_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const toggleSummaries = () => {
    setShowSummaries((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('mtc_show_summaries_v1', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const resolvedRoleLabel = isOwner
    ? t('مدير النظام', 'System Owner')
    : currentUserProfile?.role
      ? ROLE_LABELS[currentUserProfile.role]
      : t('فريق العمل', 'Staff');
  const currentStaffName =
    currentUserProfile?.displayName || user.displayName || user.email || t('مستخدم', 'User');
  const [soundTheme, setSoundTheme] = useState<AlertSoundTheme>(() => getAlertSoundTheme());
  const [navLayout, setNavLayout] = useState<'sidebar' | 'top'>(() => {
    try {
      const saved = window.localStorage.getItem('mtc_admin_nav_layout');
      return saved === 'top' ? 'top' : 'sidebar';
    } catch {
      return 'sidebar';
    }
  });
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const toggleNavLayout = (next: 'sidebar' | 'top') => {
    setNavLayout(next);
    try {
      window.localStorage.setItem('mtc_admin_nav_layout', next);
    } catch {
      // ignore storage errors
    }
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

  // Products sorting, status filtering & 15-record pagination
  const PRODUCTS_PAGE_SIZE = 15;
  const [prodSearch, setProdSearch] = useState('');
  const [prodSortBy, setProdSortBy] = useState<'name' | 'amount' | 'status'>('name');
  const [prodSortDir, setProdSortDir] = useState<'asc' | 'desc'>('asc');
  const [prodStatusFilter, setProdStatusFilter] = useState<'all' | 'in_stock' | 'low' | 'out'>('all');
  const [prodPage, setProdPage] = useState(1);
  const [quickPriceId, setQuickPriceId] = useState<string | null>(null);
  const [quickPriceVal, setQuickPriceVal] = useState('');
  const [savingQuickPrice, setSavingQuickPrice] = useState(false);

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

  const toggleProdSort = (field: 'name' | 'amount' | 'status') => {
    if (prodSortBy === field) {
      setProdSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setProdSortBy(field);
      setProdSortDir(field === 'name' ? 'asc' : 'desc');
    }
    setProdPage(1);
  };

  const sortedProducts = useMemo(() => {
    const filtered = products.filter((p) => {
      if (prodStatusFilter === 'out' && p.stockQty > 0) return false;
      if (prodStatusFilter === 'low' && !(p.stockQty > 0 && p.stockQty <= 3)) return false;
      if (prodStatusFilter === 'in_stock' && p.stockQty <= 3) return false;
      const effCat = resolveProductCategory(p, customCategories);
      return smartMatch(
        prodSearch,
        p.name,
        p.brand,
        p.specs,
        getCategoryLabel(effCat, customCategories),
        p.warranty,
        p.price,
      );
    });
    const dir = prodSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (prodSortBy === 'name') {
        return a.name.localeCompare(b.name, 'ar') * dir;
      }
      if (prodSortBy === 'amount') {
        return (a.price - b.price) * dir;
      }
      // status: available (>3) = 2, low (1..3) = 1, out (0) = 0
      const rankA = a.stockQty <= 0 ? 0 : a.stockQty <= 3 ? 1 : 2;
      const rankB = b.stockQty <= 0 ? 0 : b.stockQty <= 3 ? 1 : 2;
      if (rankA !== rankB) return (rankA - rankB) * dir;
      return (a.stockQty - b.stockQty) * dir;
    });
  }, [products, prodSearch, prodStatusFilter, prodSortBy, prodSortDir, customCategories]);

  // Inventory Totals Summary (total & currently filtered)
  const productsSummary = useMemo(() => {
    const calc = (arr: Product[]) => {
      let totalQty = 0;
      let totalSaleValue = 0;
      let totalCostValue = 0;
      let inStockCount = 0;
      let lowCount = 0;
      let outCount = 0;
      arr.forEach((p) => {
        const qty = Math.max(0, Number(p.stockQty) || 0);
        const price = Math.max(0, Number(p.price) || 0);
        const cost = Math.max(0, Number(p.costPrice) || 0);
        totalQty += qty;
        totalSaleValue += qty * price;
        totalCostValue += qty * cost;
        if (qty <= 0) outCount += 1;
        else if (qty <= 3) lowCount += 1;
        else inStockCount += 1;
      });
      return {
        count: arr.length,
        totalQty,
        totalSaleValue,
        totalCostValue,
        inStockCount,
        lowCount,
        outCount,
      };
    };
    return {
      all: calc(products),
      filtered: calc(sortedProducts),
    };
  }, [products, sortedProducts]);

  const prodTotalPages = Math.max(1, Math.ceil(sortedProducts.length / PRODUCTS_PAGE_SIZE));
  const safeProdPage = Math.min(prodPage, prodTotalPages);
  const pagedProducts = useMemo(
    () =>
      sortedProducts.slice(
        (safeProdPage - 1) * PRODUCTS_PAGE_SIZE,
        safeProdPage * PRODUCTS_PAGE_SIZE,
      ),
    [sortedProducts, safeProdPage],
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

  // Related Navigation Groups (one clean direction: Right sidebar in AR / Left sidebar in EN, or Top grouped bar)
  const navGroups: {
    id: string;
    groupTitle: string;
    shortTitle: string;
    items: {
      id: AdminTab;
      label: string;
      badge?: number;
      urgentTone?: 'rose' | 'amber';
      allowed: boolean;
      icon: React.ReactNode;
    }[];
  }[] = [
    {
      id: 'operations',
      groupTitle: t('العمليات اليومية', 'Daily Operations'),
      shortTitle: t('العمليات', 'Operations'),
      items: [
        {
          id: 'tickets',
          label: t('الصيانة', 'Maintenance'),
          badge: tickets.filter((tk) => !['delivered', 'cancelled'].includes(tk.status)).length,
          allowed: permissions.manageMaintenance,
          icon: <Wrench className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'orders',
          label: t('طلبات المتجر', 'Store Orders'),
          badge: orders.filter((o) => !['completed', 'cancelled'].includes(o.status)).length,
          allowed: permissions.manageOrders,
          icon: <ShoppingBag className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'products',
          label: t('البضائع والمخزون', 'Products & Stock'),
          badge: products.length,
          allowed: permissions.manageProducts,
          icon: <Package className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'technicians',
          label: t('الفنيين', 'Technicians'),
          badge: technicians.length,
          allowed: permissions.manageTechnicians,
          icon: <Navigation className="h-4 w-4 shrink-0" />,
        },
      ],
    },
    {
      id: 'sales',
      groupTitle: t('المبيعات والمستندات', 'Sales & Documents'),
      shortTitle: t('المبيعات', 'Sales'),
      items: [
        {
          id: 'invoices',
          label: t('الفواتير والمشتريات', 'Invoices & Purchases'),
          badge: invoices.length + purchases.length,
          allowed: Boolean(
            isOwner ||
              permissions.manageInvoices ||
              permissions.manageSuppliers ||
              permissions.manageAccounting,
          ),
          icon: <FileText className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'quotations',
          label: t('عروض الأسعار', 'Quotations'),
          badge: quotations.length,
          allowed: Boolean(permissions.manageQuotations || permissions.manageInvoices),
          icon: <FileSpreadsheet className="h-4 w-4 shrink-0" />,
        },
      ],
    },
    {
      id: 'finance',
      groupTitle: t('المالية والمحاسبة', 'Finance & Accounting'),
      shortTitle: t('المالية', 'Finance'),
      items: [
        {
          id: 'reports',
          label: t('التقارير والأرباح', 'Reports & Profit'),
          allowed: canViewTotals,
          icon: <BarChart3 className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'daily_report',
          label: t('تقرير اليومية', 'Daily Report'),
          allowed: Boolean(isOwner || permissions.viewDailyReport),
          icon: <BookOpenCheck className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'accounting',
          label: t('الخزينة والموردون', 'Treasury & Suppliers'),
          allowed: Boolean(isOwner || permissions.manageAccounting || permissions.manageSuppliers),
          icon: <Landmark className="h-4 w-4 shrink-0" />,
        },
      ],
    },
    {
      id: 'system',
      groupTitle: t('الإدارة والنظام', 'System & Admin'),
      shortTitle: t('النظام', 'System'),
      items: [
        {
          id: 'alerts',
          label: t('التنبيهات والسجل', 'Alerts & Log'),
          badge: alertsSummary.totalAlerts,
          urgentTone: alertsSummary.totalAlerts > 0 ? 'rose' : undefined,
          allowed: Boolean(isOwner || permissions.manageMaintenance || permissions.manageProducts),
          icon: <Bell className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'feedback',
          label: t('آراء وشكاوى العملاء', 'Customer Feedback'),
          badge: unreadFeedbackCount,
          urgentTone: unreadFeedbackCount > 0 ? 'amber' : undefined,
          allowed: Boolean(isOwner || permissions.manageUsers),
          icon: <MessageSquareHeart className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'users',
          label: t('الصلاحيات والتواقيع', 'Users & Signatures'),
          badge: usersList.length + staffInvites.length,
          allowed: permissions.manageUsers,
          icon: <Shield className="h-4 w-4 shrink-0" />,
        },
        {
          id: 'backup',
          label: t('النسخ الاحتياطي', 'Database Backup'),
          allowed: isOwner,
          icon: <HardDrive className="h-4 w-4 shrink-0" />,
        },
      ],
    },
  ];

  const visibleNavGroups = navGroups
    .map((g) => ({ ...g, items: g.items.filter((i) => i.allowed) }))
    .filter((g) => g.items.length > 0);

  const allowedTabIds = visibleNavGroups.flatMap((g) => g.items.map((i) => i.id));
  const defaultTab: AdminTab = allowedTabIds[0] || 'tickets';

  const [tab, setTab] = useState<AdminTab>(defaultTab);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [receiptTicket, setReceiptTicket] = useState<MaintenanceTicket | null>(null);
  const [ticketInvoiceModal, setTicketInvoiceModal] = useState<{
    ticket: MaintenanceTicket;
    invoice: Invoice;
  } | null>(null);
  const [initialEditInvoiceId, setInitialEditInvoiceId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const activeTab = allowedTabIds.includes(tab) ? tab : defaultTab;
  const activeGroup =
    visibleNavGroups.find((g) => g.items.some((i) => i.id === activeTab)) || visibleNavGroups[0];
  const activeNavItem =
    activeGroup?.items.find((i) => i.id === activeTab) || visibleNavGroups[0]?.items[0];

  const handleSelectTab = (nextTab: AdminTab) => {
    setTab(nextTab);
    setExpandedId(null);
    setMobileDrawerOpen(false);
  };

  const handleSelectGroup = (groupId: string) => {
    const grp = visibleNavGroups.find((g) => g.id === groupId);
    if (!grp || grp.items.length === 0) return;
    if (!grp.items.some((i) => i.id === activeTab)) {
      setTab(grp.items[0].id);
      setExpandedId(null);
    }
  };

  // Product editor state
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState<ProductCategory>('laptops');
  const [price, setPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [stockQty, setStockQty] = useState('5');
  const [status, setStatus] = useState<ProductStatus>('in_stock');
  const [warranty, setWarranty] = useState('ضمان سنة كاملة');
  const [specs, setSpecs] = useState('');
  const [imageUrl, setImageUrl] = useState(IMAGES.laptopPro);
  const [featured, setFeatured] = useState(true);
  const [savingProduct, setSavingProduct] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);
  const [productWorkbook, setProductWorkbook] = useState<LoadedExcelWorkbook | null>(null);
  const [autoClassifying, setAutoClassifying] = useState(false);
  const [quickCatOpen, setQuickCatOpen] = useState(false);
  const [quickCatLabel, setQuickCatLabel] = useState('');
  const [savingQuickCat, setSavingQuickCat] = useState(false);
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
    setEditingId(null);
    setName('');
    setBrand('');
    setCategory('laptops');
    setPrice('');
    setCostPrice('');
    setStockQty('5');
    setStatus('in_stock');
    setWarranty('ضمان سنة كاملة');
    setSpecs('');
    setImageUrl(IMAGES.laptopPro);
    setFeatured(true);
  };

  const handleEditProduct = (p: Product) => {
    setEditingId(p.id);
    setName(p.name);
    setBrand(p.brand);
    setCategory(p.category);
    setPrice(String(p.price));
    setCostPrice(p.costPrice !== undefined ? String(p.costPrice) : '');
    setStockQty(String(p.stockQty));
    setStatus(p.status);
    setWarranty(p.warranty);
    setSpecs(p.specs);
    setImageUrl(p.imageUrl);
    setFeatured(p.featured);
    setProductFormOpen(true);
  };

  const handleProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim().slice(0, 120);
    const cleanBrand = brand.trim().slice(0, 60) || 'متنوع';
    const cleanWarranty = warranty.trim().slice(0, 80) || 'ضمان المركز';
    const cleanSpecs = specs.trim().slice(0, 400);
    const cleanImageUrl = (imageUrl || IMAGES.laptopPro).trim().slice(0, 300);

    if (cleanName.length < 2) {
      onNotify('اسم المنتج يجب أن يكون حرفين على الأقل', 'warning');
      return;
    }
    if (cleanSpecs.length < 2) {
      onNotify('يرجى كتابة مواصفات مختصرة (حرفان على الأقل)', 'warning');
      return;
    }

    const rawPrice = Number(price);
    const rawCost = Number(costPrice);
    const rawStock = Number(stockQty);
    const numericPrice = Number.isFinite(rawPrice) ? Math.max(0, Math.min(50000, rawPrice)) : 0;
    const numericCost = Number.isFinite(rawCost) ? Math.max(0, Math.min(50000, rawCost)) : 0;
    const numericStock = Number.isFinite(rawStock)
      ? Math.max(0, Math.min(9999, Math.trunc(rawStock)))
      : 0;

    setSavingProduct(true);
    try {
      await onSaveProduct(
        {
          name: cleanName,
          brand: cleanBrand,
          category,
          price: numericPrice,
          costPrice: numericCost,
          stockQty: numericStock,
          status: numericStock === 0 ? 'out_of_stock' : numericStock <= 3 ? 'low_stock' : status,
          warranty: cleanWarranty,
          specs: cleanSpecs,
          imageUrl: cleanImageUrl,
          featured,
        },
        editingId || undefined,
      );
      resetForm();
      setProductFormOpen(false);
    } catch {
      onNotify('تعذّر حفظ المنتج، تأكد من الحقول والصلاحيات.', 'error');
    } finally {
      setSavingProduct(false);
    }
  };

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
    const payloads: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[] = rows.map((row) => ({
      name: row.name,
      brand: row.brand,
      category: row.category,
      price: row.price,
      costPrice: row.costPrice,
      stockQty: row.stockQty,
      status: row.stockQty === 0 ? 'out_of_stock' : row.stockQty <= 3 ? 'low_stock' : 'in_stock',
      warranty: row.warranty,
      specs: row.specs,
      imageUrl: getCategoryDefaultImage(row.category, row.name, row.specs, customCategories),
      featured: false,
    }));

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
      for (const p of products) {
        if (p.isDemo) continue;
        // Preserve products explicitly placed in a user-created custom store category
        const isCustomCategory =
          customCategories.some((c) => c.slug === p.category) ||
          p.category.startsWith('cat_');
        if (isCustomCategory) continue;

        const detectedCategory = classifyProductNature(p.name, p.specs, p.brand);
        const suggestedImage = getCategoryDefaultImage(detectedCategory, p.name, p.specs, customCategories);
        const needsCategoryChange = p.category !== detectedCategory;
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
              category: detectedCategory,
              price: p.price,
              costPrice: p.costPrice ?? 0,
              stockQty: p.stockQty,
              status: p.status,
              warranty: p.warranty,
              specs: p.specs,
              imageUrl: suggestedImage,
              featured: p.featured,
            },
            p.id,
          );
          updated++;
        }
      }
      if (updated > 0) {
        onNotify(`تم توزيع ${updated} صنف على أقسامها الطبيعية وتحديث صورها تلقائياً.`, 'success');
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
    payload: SignaturePayload,
  ) => {
    const cleanName = payload.signedName.trim().slice(0, 100);
    const updates: Record<string, unknown> = {
      customerSignature: payload.signatureDataUrl,
      customerSignedName: cleanName,
      customerApprovedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (ticket.status === 'quoted') {
      updates.status = 'in_progress';
    }
    await updateDoc(doc(db, 'maintenance', ticket.id), updates);
    onNotify(`تم حفظ توقيع العميل بالموافقة على التذكرة ${ticket.ticketCode}`, 'success');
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

  const handleSafeUpdateOrder = async (
    id: string,
    updates: { status: OrderStatus; notes: string },
  ) => {
    try {
      await onUpdateOrder(id, updates);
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

  const activeTicketsCount = tickets.filter(
    (tk) => !['delivered', 'cancelled'].includes(tk.status),
  ).length;
  const activeOrdersCount = orders.filter(
    (o) => !['completed', 'cancelled'].includes(o.status),
  ).length;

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
              className="w-full flex items-center justify-between gap-2 px-2.5 py-1 text-[11px] font-bold text-slate-500 hover:text-slate-800 transition-colors"
            >
              <span className="truncate">{grp.groupTitle}</span>
              <span className="inline-flex items-center gap-1.5 shrink-0">
                {groupHasAlert && isCollapsed && (
                  <span className="text-[10px] font-bold text-rose-600 tabular-nums">!</span>
                )}
                {isCollapsed ? (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                )}
              </span>
            </button>

            {!isCollapsed && (
              <div className="mt-1.5 space-y-1">
                {grp.items.map((item) => {
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectTab(item.id)}
                      className={`w-full flex items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors min-h-[42px] whitespace-nowrap ${
                        isActive
                          ? 'bg-sky-600 text-white shadow-xs'
                          : 'text-slate-700 hover:bg-slate-100/90 hover:text-slate-900'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span className={isActive ? 'text-white' : 'text-slate-500'}>
                          {item.icon}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span
                          className={`shrink-0 text-xs font-bold tabular-nums px-1.5 py-0.5 rounded-md ${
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
    <div className={compact ? 'flex items-center gap-2' : 'space-y-2'}>
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 min-h-[40px]">
        <Volume2 className="h-4 w-4 text-sky-600 shrink-0" />
        <select
          value={soundTheme}
          onChange={(e) => handleSoundThemeChange(e.target.value as AlertSoundTheme)}
          aria-label={t('اختيار صوت التنبيه', 'Select alert tone')}
          className="w-full bg-transparent text-xs font-semibold text-slate-700 focus:outline-none cursor-pointer"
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
        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors min-h-[40px] whitespace-nowrap shrink-0 ${
          compact ? '' : 'w-full'
        } ${
          soundEnabled
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
        }`}
      >
        {soundEnabled ? (
          <BellRing className="h-4 w-4 text-emerald-600 shrink-0" />
        ) : (
          <BellOff className="h-4 w-4 text-slate-400 shrink-0" />
        )}
        <span>{soundEnabled ? t('التنبيه الصوتي مفعّل', 'Sound On') : t('التنبيه الصوتي مكتوم', 'Sound Muted')}</span>
      </button>
    </div>
  );

  return (
    <section className="w-full max-w-[1280px] lg:max-w-[80%] mx-auto px-2.5 sm:px-4 xl:px-5 py-2.5 sm:py-3.5">
      {/* MOBILE & TABLET (< lg): Compact Single-Direction Grouped Bar + Side Drawer Trigger */}
      <div className="lg:hidden mb-4 rounded-2xl bg-white border border-slate-200/90 shadow-xs overflow-hidden">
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
        <div className="lg:hidden fixed inset-0 z-50 flex">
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
        <div className="hidden lg:block mb-5 rounded-2xl bg-white border border-slate-200/90 shadow-xs overflow-hidden">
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

      {/* MAIN WORKSPACE SHELL: Logical Start Sidebar (Right in AR / Left in EN) + Content Viewport */}
      <div
        className={
          navLayout === 'sidebar'
            ? 'lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start lg:gap-4'
            : 'block'
        }
      >
        {/* DESKTOP SIDEBAR (Default: Automatically Right in Arabic RTL, Left in English LTR) */}
        {navLayout === 'sidebar' && (
          <aside
            aria-label={t('قائمة أقسام الإدارة', 'Admin sidebar navigation')}
            className="hidden lg:flex lg:flex-col sticky top-[68px] max-h-[calc(100vh-80px)] rounded-xl bg-white border border-slate-200/90 shadow-xs overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-slate-100">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 truncate">
                  {t('لوحة الإدارة', 'Admin Panel')}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {currentStaffName} · <span className="font-semibold text-sky-700">{resolvedRoleLabel}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => toggleNavLayout('top')}
                title={t('تحويل إلى شريط علوي', 'Switch to top bar')}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-sky-600 shrink-0 transition-colors"
              >
                <LayoutPanelTop className="h-3.5 w-3.5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-2">{renderSidebarGroupList()}</nav>

            <div className="border-t border-slate-100 bg-slate-50/70 p-2 space-y-1.5">
              {renderSoundControls(false)}
              <button
                type="button"
                onClick={onSwitchUser}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-50 transition-colors"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>{t('تبديل المستخدم', 'Switch User')}</span>
              </button>
            </div>
          </aside>
        )}

        {/* MAIN CONTENT AREA */}
        <div className="min-w-0 space-y-3">
          {/* Contextual Workspace Header (Clean Breadcrumb + Section Title) */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-slate-200/90 px-3.5 py-2 shadow-xs">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-base font-bold text-slate-900 truncate">
                {activeNavItem?.label || t('مركز التقنية الحديثة - صلالة', 'Modern Technology Center')}
              </h1>
              <span className="hidden sm:inline text-xs text-slate-400">
                / {activeGroup?.groupTitle}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 shrink-0">
              <button
                type="button"
                onClick={toggleSummaries}
                title={showSummaries ? t('إخفاء الملخصات', 'Hide Summaries') : t('إظهار الملخصات', 'Show Summaries')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold whitespace-nowrap transition-colors ${
                  showSummaries
                    ? 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {showSummaries ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{showSummaries ? t('إخفاء الملخصات', 'Hide Summaries') : t('إظهار الملخصات', 'Show Summaries')}</span>
              </button>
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
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100 whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>حذف السجلات والطلبات</span>
                  </button>
                )}
              <span className="hidden sm:inline font-semibold text-slate-800">{currentStaffName}</span>
              <span className="hidden sm:inline" aria-hidden="true">·</span>
              <span className="hidden sm:inline font-bold text-sky-700">{resolvedRoleLabel}</span>
            </div>
          </div>

          {/* Global Cross-Screen Strip: ONLY Store Orders & Maintenance (controlled by showSummaries) */}
          {showSummaries && (isOwner || permissions.manageMaintenance || permissions.manageOrders) && (
            <div className="grid grid-cols-2 gap-2">
              {(isOwner || permissions.manageMaintenance) && (
                <button
                  type="button"
                  onClick={() => allowedTabIds.includes('tickets') && handleSelectTab('tickets')}
                  className={`rounded-xl bg-white border px-3 py-2 flex items-center justify-between gap-2 text-start transition-colors ${
                    activeTab === 'tickets'
                      ? 'border-sky-400 ring-1 ring-sky-100'
                      : 'border-slate-200/90 hover:border-sky-300'
                  }`}
                >
                  <span className="text-[11px] font-medium text-slate-500 truncate">
                    {t('صيانة نشطة', 'Active Tickets')}
                  </span>
                  <span className="text-base font-extrabold text-slate-900 tabular-nums shrink-0">
                    {activeTicketsCount}
                  </span>
                </button>
              )}

              {(isOwner || permissions.manageOrders) && (
                <button
                  type="button"
                  onClick={() => allowedTabIds.includes('orders') && handleSelectTab('orders')}
                  className={`rounded-xl bg-white border px-3 py-2 flex items-center justify-between gap-2 text-start transition-colors ${
                    activeTab === 'orders'
                      ? 'border-sky-400 ring-1 ring-sky-100'
                      : 'border-slate-200/90 hover:border-sky-300'
                  }`}
                >
                  <span className="text-[11px] font-medium text-slate-500 truncate">
                    {t('مشتريات وطلبات المتجر النشطة', 'Active Store Orders')}
                  </span>
                  <span className="text-base font-extrabold text-slate-900 tabular-nums shrink-0">
                    {activeOrdersCount}
                  </span>
                </button>
              )}
            </div>
          )}

      {/* REPORTS TAB (Owner & viewFinancialTotals permission) */}
      {activeTab === 'reports' && canViewTotals && (
        <OwnerReportsPanel
          orders={orders}
          tickets={tickets}
          invoices={invoices}
          quotations={quotations}
          products={products}
          suppliers={suppliers}
          customersLedger={customersLedger}
          purchases={purchases}
          expenses={expenses}
          receipts={receipts}
          returnsLedger={returnsLedger}
          transfers={transfers}
          onNotify={onNotify}
        />
      )}

      {/* DAILY JOURNAL REPORT TAB (Owner & viewDailyReport permission) */}
      {activeTab === 'daily_report' && (isOwner || Boolean(permissions.viewDailyReport)) && (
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
      )}

      {/* ACCOUNTING, SUPPLIERS, TREASURY, RECEIVABLES, EXPENSES, RETURNS */}
      {activeTab === 'accounting' &&
        (isOwner || permissions.manageAccounting || permissions.manageSuppliers) && (
          <AccountingPanel
            canManageSuppliers={isOwner || Boolean(permissions.manageSuppliers)}
            canManageAccounting={isOwner || Boolean(permissions.manageAccounting)}
            canDeleteRecords={canDeleteRecords}
            canViewTotals={canViewTotals}
            showSummaries={showSummaries}
            isOwner={isOwner}
            actorUid={user.uid}
            actorName={user.displayName || 'إدارة المركز'}
            products={products}
            invoices={invoices}
            suppliers={suppliers}
            customersLedger={customersLedger}
            purchases={purchases}
            expenses={expenses}
            receipts={receipts}
            returnsLedger={returnsLedger}
            transfers={transfers}
            onAddSupplier={onAddSupplier}
            onDeleteSupplier={onDeleteSupplier}
            onAddCustomerLedger={onAddCustomerLedger}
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
            onDeleteTransfer={onDeleteTransfer}
            onToast={onNotify}
          />
        )}

      {/* INVOICES & PURCHASES TAB */}
      {activeTab === 'invoices' &&
        Boolean(
          isOwner ||
            permissions.manageInvoices ||
            permissions.manageSuppliers ||
            permissions.manageAccounting,
        ) && (
          <InvoicesPanel
            invoices={invoices}
            orders={orders}
            tickets={tickets}
            quotations={quotations}
            products={products}
            customersLedger={customersLedger}
            suppliers={suppliers}
            purchases={purchases}
            technicians={technicians}
            actorId={user.uid}
            actorName={user.displayName || 'إدارة المركز'}
            isOwner={isOwner}
            canViewTotals={canViewTotals}
            showSummaries={showSummaries}
            approvedStaffSignature={currentUserProfile?.approvedSignature || ''}
            maxDiscountPercent={currentUserProfile?.maxDiscountPercent}
            allowedDiscountCustomer={currentUserProfile?.allowedDiscountCustomer}
            maxPrintCount={currentUserProfile?.maxPrintCount}
            canEditInvoices={isOwner || Boolean(permissions.manageInvoices)}
            canManageSalesInvoices={isOwner || Boolean(permissions.manageInvoices)}
            canManagePurchases={Boolean(
              isOwner ||
                permissions.manageInvoices ||
                permissions.manageSuppliers ||
                permissions.manageAccounting,
            )}
            canDeleteRecords={canDeleteRecords}
            initialEditInvoiceId={initialEditInvoiceId}
            onClearInitialEdit={() => setInitialEditInvoiceId(null)}
            onRecordPurchase={onRecordPurchase}
            onDeletePurchase={onDeletePurchase}
            onLogDailyActivity={async (entry) => {
              await onLogDailyActivity(entry);
            }}
            onNotify={onNotify}
          />
        )}

      {/* QUOTATIONS TAB */}
      {activeTab === 'quotations' &&
        Boolean(permissions.manageQuotations || permissions.manageInvoices) && (
          <QuotationsPanel
            quotations={quotations}
            products={products}
            customersLedger={customersLedger}
            actorUid={user.uid}
            actorName={user.displayName || 'إدارة المركز'}
            approvedStaffSignature={currentUserProfile?.approvedSignature || ''}
            maxPrintCount={isOwner ? undefined : currentUserProfile?.maxPrintCount}
            canDeleteRecords={canDeleteRecords}
            onSaveQuotation={onSaveQuotation}
            onDeleteQuotation={onDeleteQuotation}
            onRecordQuotationPrint={onRecordQuotationPrint}
            onConvertToInvoice={onConvertQuotationToInvoice}
            onSignQuotationCustomer={onSignQuotationCustomer}
            onToast={onNotify}
          />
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

      {/* MAINTENANCE TICKETS TAB WITH SPARE PARTS LINKING (Compact Single-Row Strips) */}
      {activeTab === 'tickets' && permissions.manageMaintenance && (
        <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-100 overflow-hidden">
          {tickets.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              لا توجد طلبات صيانة مستلمة بعد.
            </div>
          ) : (
            tickets.map((t) => {
              const open = expandedId === t.id;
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
                <article key={t.id} className="bg-white">
                  <div className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50/70 transition-colors">
                    <button
                      type="button"
                      onClick={() => setExpandedId(open ? null : t.id)}
                      className="flex items-center justify-between gap-2.5 min-w-0 flex-1 text-start"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden text-xs">
                        <span className="font-mono font-bold text-sky-700 shrink-0">
                          {t.ticketCode}
                        </span>
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-800 shrink-0">
                          {TICKET_STATUS_LABELS[t.status]}
                        </span>
                        <span className="font-bold text-slate-900 shrink-0">
                          {t.customerName}
                        </span>
                        <span dir="ltr" className="hidden sm:inline text-[11px] text-slate-500 shrink-0">
                          ({t.customerPhone})
                        </span>
                        <span className="font-semibold text-slate-700 truncate">
                          · {t.deviceType} {t.deviceBrand} — {t.issueSummary}
                        </span>
                        {t.assignedTechName && (
                          <span className="hidden xl:inline text-[11px] font-semibold text-indigo-700 shrink-0">
                            · {t.assignedTechName}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {t.quoteAmount > 0 && (
                          <span className="text-xs font-extrabold text-emerald-700 tabular-nums">
                            {formatOMR(t.quoteAmount)}
                          </span>
                        )}
                        {open ? (
                          <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                        )}
                      </div>
                    </button>
                    {canDeleteRecords && onDeleteTicket && (
                      <div className="shrink-0 flex items-center gap-1">
                        {confirmDeleteKey === `tk-${t.id}` ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteKey(null);
                                onDeleteTicket(t.id);
                              }}
                              className="rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-700 whitespace-nowrap"
                            >
                              تأكيد الحذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-[10px] text-slate-600"
                            >
                              إلغاء
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            title="حذف كرت الصيانة"
                            onClick={() => setConfirmDeleteKey(`tk-${t.id}`)}
                            className="rounded-lg border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {open && (
                    <div className="border-t border-slate-100 p-5 space-y-5">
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
                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm min-h-[42px]"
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
                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm min-h-[42px]"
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
                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums min-h-[42px]"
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
                            className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm min-h-[42px]"
                          />
                        </div>
                      </div>

                      {/* Spare Parts Linked to Maintenance Ticket */}
                      <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3.5 space-y-2.5">
                        <p className="text-xs font-bold text-indigo-900">
                          ربط قطع الغيار من المخزون بهذه الصيانة
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={selectedPartId}
                            onChange={(e) =>
                              setSelectedPartIdByTicket((prev) => ({
                                ...prev,
                                [t.id]: e.target.value,
                              }))
                            }
                            className="flex-1 min-w-[200px] rounded-xl border border-indigo-200 bg-white px-3 py-2 text-xs min-h-[38px]"
                          >
                            <option value="">— اختر قطعة غيار أو صنف من المخزون —</option>
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} — {formatOMR(p.price)} (متوفر: {p.stockQty})
                              </option>
                            ))}
                          </select>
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
                          <p className="text-xs text-slate-500">
                            الموقع: {t.area} — {t.address} · الموعد: {t.preferredSlot}
                          </p>
                          {t.customerSignature ? (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2">
                              <SignatureImage
                                src={t.customerSignature}
                                alt={`توقيع العميل ${t.customerSignedName || t.customerName}`}
                                className="block h-10 w-auto max-w-[140px] rounded-md bg-white border border-emerald-200 px-1.5 py-0.5 object-contain"
                              />
                              <p className="text-[11px] font-semibold text-emerald-700">
                                ✓ موقّع إلكترونياً من العميل ({t.customerSignedName || t.customerName})
                              </p>
                            </div>
                          ) : t.status === 'quoted' ? (
                            <p className="text-[11px] font-medium text-amber-700">
                              بانتظار مراجعة وتوقيع العميل من حسابه في صفحة «طلباتي».
                            </p>
                          ) : null}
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
                                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 min-h-[42px]"
                              >
                                <FileText className="h-4 w-4 text-emerald-700" />
                                فتح الفاتورة PDF
                              </button>
                              <button
                                type="button"
                                onClick={() => setReceiptTicket(t)}
                                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 min-h-[42px]"
                              >
                                <Printer className="h-3.5 w-3.5 text-slate-500" />
                                إيصال
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setReceiptTicket(t)}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-700 min-h-[42px]"
                            >
                              <Printer className="h-4 w-4 text-sky-600" />
                              {t.customerSignature ? 'الإيصال الموقّع PDF' : 'إيصال استلام PDF'}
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
                            className="rounded-xl bg-sky-600 px-5 py-2.5 text-xs font-medium text-white hover:bg-sky-700 min-h-[42px]"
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
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {/* TECHNICIANS TAB */}
      {activeTab === 'technicians' && permissions.manageTechnicians && (
        <TechniciansPanel
          technicians={technicians}
          tickets={tickets}
          users={usersList}
          actorId={user.uid}
          actorName={user.displayName || 'إدارة المركز'}
          onNotify={onNotify}
        />
      )}

      {/* ORDERS TAB (Compact Single-Row Strips) */}
      {activeTab === 'orders' && permissions.manageOrders && (
        <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-100 overflow-hidden">
          {orders.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              لا توجد طلبات شراء مسجّلة بعد.
            </div>
          ) : (
            orders.map((o) => {
              const open = expandedId === o.id;
              return (
                <article key={o.id} className="bg-white">
                  <div className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50/70 transition-colors">
                    <button
                      type="button"
                      onClick={() => setExpandedId(open ? null : o.id)}
                      className="flex items-center justify-between gap-2.5 min-w-0 flex-1 text-start"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden text-xs">
                        <span className="font-mono font-bold text-sky-700 shrink-0">
                          {o.orderCode}
                        </span>
                        <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-800 shrink-0">
                          {ORDER_STATUS_LABELS[o.status]}
                        </span>
                        <span className="font-bold text-slate-900 shrink-0">{o.customerName}</span>
                        <span dir="ltr" className="hidden sm:inline text-[11px] text-slate-500 shrink-0">
                          ({o.customerPhone})
                        </span>
                        <span className="text-slate-700 truncate">
                          · {o.items.map((i) => `${i.name} × ${i.qty}`).join('، ')}
                        </span>
                        <span className="hidden xl:inline text-[11px] text-slate-400 shrink-0">
                          · {formatShortDate(o.createdAt)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-extrabold text-slate-900 tabular-nums">
                          {formatOMR(o.totalAmount)}
                        </span>
                        {open ? (
                          <ChevronUp className="h-4 w-4 text-slate-400" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-400" />
                        )}
                      </div>
                    </button>
                    {canDeleteRecords && onDeleteOrder && (
                      <div className="shrink-0 flex items-center gap-1">
                        {confirmDeleteKey === `ord-${o.id}` ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteKey(null);
                                onDeleteOrder(o.id);
                              }}
                              className="rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-700 whitespace-nowrap"
                            >
                              تأكيد الحذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              className="rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-[10px] text-slate-600"
                            >
                              إلغاء
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            title="حذف طلب المتجر"
                            onClick={() => setConfirmDeleteKey(`ord-${o.id}`)}
                            className="rounded-lg border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {open && (
                    <div className="border-t border-slate-100 p-5 space-y-4">
                      {o.paymentReference && (
                        <p className="text-xs text-emerald-800 bg-emerald-50 rounded-xl px-3 py-2 font-semibold">
                          مرجع الدفع / التحويل: {o.paymentReference}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        {Object.entries(ORDER_STATUS_LABELS).map(([k, v]) => (
                          <button
                            key={k}
                            type="button"
                            onClick={() =>
                              handleSafeUpdateOrder(o.id, {
                                status: k as OrderStatus,
                                notes: o.notes,
                              })
                            }
                            className={`rounded-lg px-3 py-2 text-xs font-medium min-h-[38px] border transition-colors ${
                              o.status === k
                                ? 'bg-sky-600 text-white border-sky-600'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {v}
                          </button>
                        ))}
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
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {/* PRODUCTS TAB WITH EXCEL IMPORT, COST PRICE, AND GENERATED MODEL IMAGES */}
      {activeTab === 'products' && permissions.manageProducts && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white border border-slate-200 p-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                استيراد الأصناف من ملف Excel (.xlsx / .csv)
              </h2>
              <p className="text-xs text-slate-500">
                يشمل اسم الصنف وسعر البيع وسعر التكلفة والكمية المتوفرة.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setProductFormOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white hover:bg-sky-700 min-h-[40px] shadow-xs"
              >
                <Plus className="h-4 w-4" />
                إضافة صنف جديد
              </button>
              <button
                type="button"
                disabled={autoClassifying || products.length === 0}
                onClick={handleAutoClassifyAllProducts}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 min-h-[40px] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {autoClassifying ? 'جاري التوزيع...' : 'توزيع الأصناف والصور تلقائياً'}
              </button>
              <button
                type="button"
                onClick={() => downloadExcelTemplate('products')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-sky-300 hover:text-sky-700 min-h-[40px]"
              >
                <Download className="h-3.5 w-3.5 text-sky-600" />
                تحميل قالب Excel للأصناف
              </button>
              <button
                type="button"
                disabled={importingExcel}
                onClick={() => excelInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 min-h-[40px] disabled:opacity-60"
              >
                <Upload className="h-3.5 w-3.5" />
                {importingExcel ? 'جاري الاستيراد...' : 'استيراد أصناف من Excel'}
              </button>
              <input
                ref={excelInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleImportProductsExcel}
                className="hidden"
              />
            </div>
          </div>

          {/* Add / Edit Product Modal Dialog (triggered by top button or row Edit button) */}
          {productFormOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-[2px]">
              <div
                role="dialog"
                aria-modal="true"
                aria-label={editingId ? 'تعديل الصنف' : 'إضافة صنف جديد'}
                className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-2xl"
              >
                <form onSubmit={handleProductSubmit} className="p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                    <h2 className="text-base font-bold text-slate-900">
                      {editingId ? 'تعديل الصنف' : 'إضافة صنف جديد'}
                    </h2>
                    <div className="flex items-center gap-2">
                      {editingId && (
                        <button
                          type="button"
                          onClick={resetForm}
                          className="text-xs font-medium text-sky-700 hover:underline"
                        >
                          صنف جديد
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          resetForm();
                          setProductFormOpen(false);
                        }}
                        aria-label="إغلاق"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="اسم الجهاز أو القطعة"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm min-h-[44px]"
              />

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="الماركة (مثال: Dell)"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <select
                      value={category}
                      onChange={(e) => {
                        const nextCat = e.target.value as ProductCategory;
                        setCategory(nextCat);
                        if (!editingId) {
                          setImageUrl(getCategoryDefaultImage(nextCat, name, specs, customCategories));
                        }
                      }}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm min-h-[44px]"
                    >
                      <optgroup label="التصنيفات الأساسية">
                        {BUILT_IN_CATEGORY_KEYS.map((c) => (
                          <option key={c} value={c}>
                            {CATEGORY_LABELS[c]}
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
                    {onAddStoreCategory && (
                      <button
                        type="button"
                        title="إضافة تصنيف جديد للمتجر"
                        onClick={() => setQuickCatOpen((prev) => !prev)}
                        className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  {quickCatOpen && onAddStoreCategory && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        maxLength={60}
                        value={quickCatLabel}
                        onChange={(e) => setQuickCatLabel(e.target.value)}
                        placeholder="اسم التصنيف الجديد..."
                        className="flex-1 rounded-lg border border-sky-200 bg-sky-50/40 px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={savingQuickCat || quickCatLabel.trim().length < 2}
                        onClick={async () => {
                          setSavingQuickCat(true);
                          const slug = await onAddStoreCategory(quickCatLabel, imageUrl);
                          setSavingQuickCat(false);
                          if (slug) {
                            setCategory(slug);
                            setQuickCatLabel('');
                            setQuickCatOpen(false);
                          }
                        }}
                        className="rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                      >
                        حفظ
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    سعر البيع
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    step={0.5}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="ر.ع."
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums min-h-[42px]"
                  />
                </div>
                {canViewTotals && (
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-amber-700">
                      سعر التكلفة
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={costPrice}
                      onChange={(e) => setCostPrice(e.target.value)}
                      placeholder="ر.ع."
                      className="w-full rounded-xl border border-amber-200 bg-amber-50/40 px-3 py-2 text-sm tabular-nums min-h-[42px]"
                    />
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    الكمية
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={stockQty}
                    onChange={(e) => setStockQty(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm tabular-nums min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    الحالة
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ProductStatus)}
                    className="w-full rounded-xl border border-slate-200 px-2 py-2 text-xs min-h-[42px]"
                  >
                    {Object.entries(PRODUCT_STATUS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={warranty}
                  onChange={(e) => setWarranty(e.target.value)}
                  placeholder="الضمان"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm min-h-[44px]"
                />
                <select
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-xs min-h-[44px]"
                >
                  {MODEL_IMAGE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.labelAr}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={2}
                required
                minLength={2}
                maxLength={400}
                value={specs}
                onChange={(e) => setSpecs(e.target.value)}
                placeholder="المواصفات باختصار (المعالج، الرام، التخزين...)"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
              />

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={featured}
                  onChange={(e) => setFeatured(e.target.checked)}
                  className="h-4 w-4 accent-sky-600"
                />
                عرض في قسم المنتجات المميزة بالرئيسية
              </label>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={savingProduct}
                      className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 py-2.5 text-sm font-bold text-white hover:bg-sky-700 disabled:opacity-60 min-h-[44px]"
                    >
                      <Plus className="h-4 w-4" />
                      {savingProduct
                        ? 'جاري الحفظ...'
                        : editingId
                          ? 'تحديث الصنف'
                          : 'حفظ الصنف'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        resetForm();
                        setProductFormOpen(false);
                      }}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                    >
                      إلغاء
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Full-Width Products Workspace */}
          <div className="w-full space-y-2.5">
              {/* Products Totals & Stock Value Summary Strip (Admin / viewFinancialTotals only + controlled by showSummaries) */}
              {canViewTotals && showSummaries && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 flex items-center justify-between gap-1">
                    <span className="text-slate-500 font-semibold">الأصناف</span>
                    <strong className="text-slate-900 tabular-nums">
                      {productsSummary.filtered.count}
                      {productsSummary.filtered.count !== productsSummary.all.count && (
                        <span className="text-[10px] text-slate-400 font-normal"> / {productsSummary.all.count}</span>
                      )}
                    </strong>
                  </div>
                  <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-3 py-2 flex items-center justify-between gap-1">
                    <span className="text-sky-700 font-semibold">إجمالي القطع</span>
                    <strong className="text-sky-950 tabular-nums">{productsSummary.filtered.totalQty}</strong>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 flex items-center justify-between gap-1">
                    <span className="text-emerald-700 font-semibold">قيمة البيع</span>
                    <strong className="text-emerald-900 tabular-nums">
                      {formatOMR(productsSummary.filtered.totalSaleValue)}
                    </strong>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 flex items-center justify-between gap-1">
                    <span className="text-amber-800 font-semibold">قيمة الشراء / التكلفة</span>
                    <strong className="text-amber-950 tabular-nums">
                      {formatOMR(productsSummary.filtered.totalCostValue)}
                    </strong>
                  </div>
                </div>
              )}

              {/* Compact Sort & Filter Toolbar for Products */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-1.5">
                <div className="relative flex-1 min-w-[140px]">
                  <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={prodSearch}
                    onChange={(e) => {
                      setProdSearch(e.target.value);
                      setProdPage(1);
                    }}
                    placeholder="بحث ذكي بأي جزء من اسم الصنف..."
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
                </div>
              </div>

              <div className="divide-y divide-slate-100 rounded-xl bg-white border border-slate-200 overflow-hidden">
                {pagedProducts.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    {products.length === 0 ? 'لا توجد أصناف مسجلة حالياً.' : 'لا توجد أصناف مطابقة للفلتر.'}
                  </div>
                ) : (
                  pagedProducts.map((p) => {
                    const stockLabel =
                      p.stockQty <= 0 ? 'نفد' : p.stockQty <= 3 ? 'منخفض' : 'متوفر';
                    const stockCls =
                      p.stockQty <= 0
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : p.stockQty <= 3
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200';
                    const effectiveCat = resolveProductCategory(p, customCategories);
                    const thumbSrc = resolveProductImage(p, customCategories);
                    const isEditingQuickPrice = quickPriceId === p.id;
                    return (
                      <div key={p.id} className="px-3 py-1.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 hover:bg-slate-50/70">
                        <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden text-xs">
                          <img
                            src={thumbSrc}
                            alt={p.name}
                            referrerPolicy="no-referrer"
                            className="h-8 w-10 rounded-md object-cover border border-slate-200 bg-slate-100 shrink-0"
                          />
                          <span className="font-bold text-slate-900 truncate">{p.name}</span>
                          <span className="hidden sm:inline text-[11px] text-slate-500 shrink-0">
                            · {getCategoryLabel(effectiveCat, customCategories)} · كمية:{' '}
                            <strong
                              className={`tabular-nums ${
                                p.stockQty <= 3 ? 'text-rose-600' : 'text-slate-700'
                              }`}
                            >
                              {p.stockQty}
                            </strong>
                            {canViewTotals && (p.costPrice || 0) > 0 && (
                              <span className="text-amber-700 mr-1.5 tabular-nums">
                                · تكلفة: {formatOMR(p.costPrice || 0)}
                              </span>
                            )}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${stockCls}`}>
                            {stockLabel}
                          </span>
                          {isEditingQuickPrice ? (
                            <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50/70 px-1.5 py-0.5">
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
                                    handleSaveQuickPrice(p);
                                  } else if (e.key === 'Escape') {
                                    setQuickPriceId(null);
                                    setQuickPriceVal('');
                                  }
                                }}
                                aria-label={`سعر البيع الجديد لـ ${p.name}`}
                                className="w-20 rounded-md border border-emerald-300 bg-white px-1.5 py-0.5 text-xs font-bold text-slate-900 tabular-nums text-center focus:border-emerald-500 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={savingQuickPrice}
                                onClick={() => handleSaveQuickPrice(p)}
                                className="inline-flex items-center gap-0.5 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                {savingQuickPrice ? '...' : 'حفظ'}
                              </button>
                              <button
                                type="button"
                                disabled={savingQuickPrice}
                                onClick={() => {
                                  setQuickPriceId(null);
                                  setQuickPriceVal('');
                                }}
                                aria-label="إلغاء تعديل السعر"
                                className="rounded-md border border-slate-200 bg-white p-0.5 text-slate-500 hover:bg-slate-100"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ) : (
                            <>
                              <span className="text-xs font-extrabold text-slate-900 tabular-nums">
                                {formatOMR(p.price)}
                              </span>
                              {!p.isDemo && (
                                <button
                                  type="button"
                                  title="تعديل سعر البيع مباشرة"
                                  onClick={() => {
                                    setQuickPriceId(p.id);
                                    setQuickPriceVal(String(p.price));
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/80 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                                >
                                  <Tag className="h-3 w-3" />
                                  تعديل السعر
                                </button>
                              )}
                            </>
                          )}
                          {!p.isDemo && !isEditingQuickPrice && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleEditProduct(p)}
                                className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                تعديل
                              </button>
                              {canDeleteRecords && (
                                confirmDeleteKey === `prod-${p.id}` ? (
                                  <span className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setConfirmDeleteKey(null);
                                        handleSafeDelete(p.id);
                                      }}
                                      className="rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-rose-700 whitespace-nowrap"
                                    >
                                      تأكيد
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteKey(null)}
                                      className="rounded-lg border border-slate-200 px-1.5 py-1 text-[10px] text-slate-600"
                                    >
                                      إلغاء
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    aria-label={`حذف ${p.name}`}
                                    onClick={() => setConfirmDeleteKey(`prod-${p.id}`)}
                                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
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
                      onClick={() => setProdPage((p) => Math.max(1, p - 1))}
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
                      onClick={() => setProdPage((p) => Math.min(prodTotalPages, p + 1))}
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

      {/* USERS & PERMISSIONS TAB */}
      {activeTab === 'users' && permissions.manageUsers && (
        <UsersPermissionsPanel
          users={usersList}
          invites={staffInvites}
          customersLedger={customersLedger}
          currentUserId={user.uid}
          onNotify={onNotify}
        />
      )}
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

      {/* TICKET INVOICE MODAL */}
      <InvoicePreviewModal
        invoice={
          ticketInvoiceModal
            ? invoices.find((inv) => inv.id === ticketInvoiceModal.invoice.id) ||
              ticketInvoiceModal.invoice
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
                setTab('invoices');
              }
            : undefined
        }
        onToast={onNotify}
        onClose={() => setTicketInvoiceModal(null)}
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
