import React, { useEffect, useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Check,
  Clock,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  PenLine,
  Plus,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import {
  createStaffAuthAccount,
  db,
  FIREBASE_AUTH_PROVIDERS_URL,
  getAuthErrorMessage,
  handleFirestoreError,
  isOwnerEmail,
  linkOrUpdateOwnerPassword,
  OperationType,
  OWNER_PRIMARY_EMAIL,
  usernameToEmail,
} from '../lib/firebase';
import {
  ROLE_LABELS,
  ROLE_PRESET_PERMISSIONS,
  type GranularPermissions,
  type MaintenanceTicket,
  type OrderRecord,
  type StaffInvite,
  type UserPermissions,
  type UserProfile,
  type UserRole,
} from '../types';
import { smartMatch } from '../lib/smartSearch';
import { GENERAL_MENU_PERMISSIONS } from '../lib/permissions';
import { SignatureImage } from './SignatureImage';
import { SignaturePadBox } from './SignaturePadBox';

interface UsersPermissionsPanelProps {
  users: UserProfile[];
  invites: StaffInvite[];
  orders?: OrderRecord[];
  tickets?: MaintenanceTicket[];
  currentUserId: string;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

type PermTabKey =
  | 'general'
  | 'invoices'
  | 'inventory'
  | 'accounts'
  | 'treasury'
  | 'reports';

const PERM_TABS: { key: PermTabKey; label: string }[] = [
  { key: 'general', label: 'صلاحيات عامة' },
  { key: 'invoices', label: 'الفواتير' },
  { key: 'inventory', label: 'البضاعة' },
  { key: 'accounts', label: 'الحسابات' },
  { key: 'treasury', label: 'الخزينة' },
  { key: 'reports', label: 'تقارير متقدمة' },
];

const ROLE_ORDER: UserRole[] = ['technician', 'sales', 'manager', 'admin', 'customer'];

const INVOICE_TAB_KEYS = [
  'sales_view',
  'sales_new',
  'sales_edit',
  'sales_delete',
  'sales_edit_price',
  'sales_cash',
  'sales_credit',
  'sales_allow_discount',
  'sales_below_min_price',
  'sales_below_cost',
  'sales_edit_tax',
  'sales_returns',
  'sales_followup',
  'sales_view_profits',
  'sales_view_current_profit',
  'quotes_view',
  'quotes_new',
  'quotes_edit',
  'quotes_delete',
  'purchase_view',
  'purchase_new',
  'purchase_edit',
  'purchase_delete',
  'purchase_cash',
  'purchase_credit',
  'purchase_returns',
  'purchase_edit_tax',
  'stocktake_view',
  'stocktake_new',
  'stocktake_edit',
  'stocktake_delete',
  'transfers_view',
  'transfers_new',
  'transfers_edit',
  'transfers_delete',
  'settlements_view',
  'settlements_new',
  'settlements_edit',
  'settlements_delete',
  'expenses_view',
  'expenses_new',
  'expenses_edit',
  'expenses_delete',
  'receipts_view',
  'receipts_new',
  'receipts_edit',
  'receipts_delete',
  'treasury_transfer',
  'treasury_transfer_edit',
  'treasury_transfer_delete',
  'checks_followup',
  'checks_add',
  'voucher_skip_treasury',
  'close_credit_invoices',
] as const;

const INVENTORY_TAB_KEYS = [
  'products_view',
  'products_new',
  'products_edit',
  'products_edit_opening_qty',
  'products_delete',
  'products_item_movement_report',
  'products_warehouse_stock_report',
  'products_warehouse_movement_report',
  'products_view_cost',
  'products_sell_out_of_stock',
  'products_print_barcode',
] as const;

const ACCOUNTS_TAB_KEYS = [
  'customers_view',
  'customers_new',
  'customers_edit',
  'customers_delete',
  'suppliers_view',
  'suppliers_new',
  'suppliers_edit',
  'suppliers_delete',
] as const;

const TREASURY_TAB_KEYS = [
  'treasury_view_balances',
  'treasury_view_totals',
  'treasury_transfer',
  'voucher_skip_treasury',
] as const;

const REPORTS_TAB_KEYS = [
  'reports_daily',
  'reports_vouchers',
  'reports_profit_loss',
] as const;

const GENERAL_MENU_KEYS: string[] = GENERAL_MENU_PERMISSIONS.map((m) => m.key);

const ALL_GRANULAR_KEYS: string[] = Array.from(
  new Set([
    ...GENERAL_MENU_KEYS,
    ...INVOICE_TAB_KEYS,
    ...INVENTORY_TAB_KEYS,
    ...ACCOUNTS_TAB_KEYS,
    ...TREASURY_TAB_KEYS,
    ...REPORTS_TAB_KEYS,
  ]),
);

function normalizePhoneDigits(phone?: string): string {
  if (!phone) return '';
  const converted = phone.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const digits = converted.replace(/\D/g, '');
  return digits.length > 8 ? digits.slice(-8) : digits;
}

function normalizePermissions(perms?: Partial<UserPermissions>): UserPermissions {
  return {
    manageProducts: perms?.manageProducts === true,
    manageOrders: perms?.manageOrders === true,
    manageMaintenance: perms?.manageMaintenance === true,
    manageTechnicians: perms?.manageTechnicians === true,
    manageInvoices: perms?.manageInvoices === true,
    manageQuotations: perms?.manageQuotations === true,
    manageSuppliers: perms?.manageSuppliers === true,
    manageAccounting: perms?.manageAccounting === true,
    viewDailyReport: perms?.viewDailyReport === true,
    viewFinancialTotals: perms?.viewFinancialTotals === true,
    manageUsers: perms?.manageUsers === true,
    deleteRecords: perms?.deleteRecords === true,
  };
}

function hasAnyTruePermission(perms?: Partial<UserPermissions>): boolean {
  if (!perms) return false;
  return Object.values(perms).some(Boolean);
}

function buildGranularFromCore(
  role: UserRole,
  core: UserPermissions,
  existing?: GranularPermissions,
): GranularPermissions {
  const isFullAdmin = role === 'admin';
  const canDel = core.deleteRecords === true || isFullAdmin;
  const inv = core.manageInvoices === true || isFullAdmin;
  const quo = core.manageQuotations === true || isFullAdmin;
  const sup = core.manageSuppliers === true || isFullAdmin;
  const acc = core.manageAccounting === true || isFullAdmin;
  const prod = core.manageProducts === true || isFullAdmin;
  const rep = core.viewDailyReport === true || isFullAdmin;
  const fin = core.viewFinancialTotals === true || isFullAdmin;

  const base: GranularPermissions = {
    // Sales
    sales_view: inv,
    sales_new: inv,
    sales_edit: inv && (isFullAdmin || role === 'manager'),
    sales_delete: inv && canDel,
    sales_edit_price: inv && (isFullAdmin || role === 'manager'),
    sales_cash: inv,
    sales_credit: inv && (isFullAdmin || role === 'manager'),
    sales_allow_discount: inv,
    sales_below_min_price: isFullAdmin,
    sales_below_cost: isFullAdmin,
    sales_edit_tax: isFullAdmin || (inv && role === 'manager'),
    sales_returns: inv,
    sales_followup: inv,
    sales_view_profits: fin,
    sales_view_current_profit: fin,
    // Quotations
    quotes_view: quo,
    quotes_new: quo,
    quotes_edit: quo && (isFullAdmin || role === 'manager'),
    quotes_delete: quo && canDel,
    // Purchases
    purchase_view: sup,
    purchase_new: sup,
    purchase_edit: sup && (isFullAdmin || role === 'manager'),
    purchase_delete: sup && canDel,
    purchase_cash: sup,
    purchase_credit: sup && (isFullAdmin || role === 'manager'),
    purchase_returns: sup,
    purchase_edit_tax: isFullAdmin || (sup && role === 'manager'),
    // Stocktake / Transfers / Settlements
    stocktake_view: prod,
    stocktake_new: prod,
    stocktake_edit: prod && (isFullAdmin || role === 'manager'),
    stocktake_delete: prod && canDel,
    transfers_view: prod && (isFullAdmin || role === 'manager'),
    transfers_new: prod && (isFullAdmin || role === 'manager'),
    transfers_edit: isFullAdmin,
    transfers_delete: prod && canDel,
    settlements_view: acc && (isFullAdmin || role === 'manager'),
    settlements_new: acc && (isFullAdmin || role === 'manager'),
    settlements_edit: isFullAdmin,
    settlements_delete: acc && canDel,
    // Expenses & Receipts
    expenses_view: acc,
    expenses_new: acc,
    expenses_edit: acc && (isFullAdmin || role === 'manager'),
    expenses_delete: acc && canDel,
    receipts_view: acc,
    receipts_new: acc,
    receipts_edit: acc && (isFullAdmin || role === 'manager'),
    receipts_delete: acc && canDel,
    treasury_transfer: acc && (isFullAdmin || role === 'manager'),
    treasury_transfer_edit: isFullAdmin,
    treasury_transfer_delete: acc && canDel,
    checks_followup: acc,
    checks_add: acc,
    voucher_skip_treasury: isFullAdmin,
    close_credit_invoices: isFullAdmin || (acc && role === 'manager'),
    // Inventory tab
    products_view: prod,
    products_new: prod,
    products_edit: prod,
    products_edit_opening_qty: prod && (isFullAdmin || role === 'manager'),
    products_delete: prod && canDel,
    products_item_movement_report: prod,
    products_warehouse_stock_report: prod && (isFullAdmin || role === 'manager'),
    products_warehouse_movement_report: prod,
    products_view_cost: fin || sup,
    products_sell_out_of_stock: isFullAdmin,
    products_print_barcode: prod,
    // Accounts tab
    customers_view: acc || inv,
    customers_new: acc || inv,
    customers_edit: acc && (isFullAdmin || role === 'manager'),
    customers_delete: acc && canDel,
    suppliers_view: sup,
    suppliers_new: sup,
    suppliers_edit: sup && (isFullAdmin || role === 'manager'),
    suppliers_delete: sup && canDel,
    // Treasury tab
    treasury_view_balances: acc || fin,
    treasury_view_totals: fin,
    // Reports tab
    reports_daily: rep,
    reports_vouchers: rep || acc,
    reports_profit_loss: fin,
    // General Menu Permissions (all screens)
    menu_sales: inv,
    menu_purchases: sup || inv,
    menu_quotations: quo || inv,
    menu_receipts: acc,
    menu_expenses: acc,
    menu_products: prod,
    menu_customers: acc || inv,
    menu_suppliers: sup,
    menu_treasury: acc,
    menu_stocktake: prod,
    menu_shortages: prod,
    menu_tickets: core.manageMaintenance === true || isFullAdmin,
    menu_orders: core.manageOrders === true || isFullAdmin,
    menu_technicians: core.manageTechnicians === true || isFullAdmin,
    menu_daily_report: rep,
    menu_reports: fin,
    menu_alerts: isFullAdmin || core.manageMaintenance === true || prod,
    menu_feedback: core.manageUsers === true || isFullAdmin,
    menu_users: core.manageUsers === true || isFullAdmin,
    menu_backup: isFullAdmin,
  };

  if (existing && Object.keys(existing).length > 0) {
    const merged: GranularPermissions = { ...base };
    for (const key of ALL_GRANULAR_KEYS) {
      if (typeof existing[key] === 'boolean') {
        merged[key] = existing[key];
      }
    }
    // Backward compatibility: inherit legacy combined menu_parties flag if separate keys aren't set yet
    if (typeof existing.menu_parties === 'boolean') {
      if (typeof existing.menu_customers !== 'boolean') {
        merged.menu_customers = existing.menu_parties;
      }
      if (typeof existing.menu_suppliers !== 'boolean') {
        merged.menu_suppliers = existing.menu_parties;
      }
    }
    return merged;
  }
  return base;
}

function deriveCoreFromGranular(
  generalCore: UserPermissions,
  gp: GranularPermissions,
): UserPermissions {
  const anyDelete = ALL_GRANULAR_KEYS.some((k) => k.endsWith('_delete') && gp[k] === true);
  return {
    manageMaintenance: Boolean(generalCore.manageMaintenance || gp.menu_tickets),
    manageOrders: Boolean(generalCore.manageOrders || gp.menu_orders),
    manageTechnicians: Boolean(generalCore.manageTechnicians || gp.menu_technicians),
    manageUsers: Boolean(generalCore.manageUsers || gp.menu_users),
    manageInvoices: Boolean(
      gp.menu_sales || gp.sales_view || gp.sales_new || gp.sales_edit || gp.sales_returns,
    ),
    manageQuotations: Boolean(gp.menu_quotations || gp.quotes_view || gp.quotes_new || gp.quotes_edit),
    manageSuppliers: Boolean(
      gp.menu_purchases ||
        gp.menu_suppliers ||
        gp.purchase_view ||
        gp.purchase_new ||
        gp.purchase_edit ||
        gp.suppliers_view ||
        gp.suppliers_new ||
        gp.suppliers_edit,
    ),
    manageAccounting: Boolean(
      gp.menu_receipts ||
        gp.menu_expenses ||
        gp.menu_customers ||
        gp.menu_parties ||
        gp.menu_treasury ||
        gp.expenses_view ||
        gp.expenses_new ||
        gp.receipts_view ||
        gp.receipts_new ||
        gp.treasury_transfer ||
        gp.treasury_view_balances ||
        gp.customers_view ||
        gp.customers_new ||
        gp.checks_followup ||
        gp.settlements_view,
    ),
    manageProducts: Boolean(
      gp.menu_products ||
        gp.menu_stocktake ||
        gp.menu_shortages ||
        gp.products_view ||
        gp.products_new ||
        gp.products_edit ||
        gp.stocktake_view ||
        gp.stocktake_new,
    ),
    viewDailyReport: Boolean(gp.menu_daily_report || gp.reports_daily || gp.reports_vouchers),
    viewFinancialTotals: Boolean(
      gp.menu_reports ||
        gp.treasury_view_totals ||
        gp.reports_profit_loss ||
        gp.sales_view_profits ||
        gp.sales_view_current_profit,
    ),
    deleteRecords: Boolean(generalCore.deleteRecords || anyDelete),
  };
}

function resolveRoleWithPermissions(role: UserRole, perms: UserPermissions): UserRole {
  if (role === 'customer' && hasAnyTruePermission(perms)) {
    return perms.manageMaintenance && !perms.manageInvoices && !perms.manageAccounting
      ? 'technician'
      : 'sales';
  }
  return role;
}

interface EditorState {
  mode: 'new' | 'user' | 'invite';
  targetId: string;
  email: string;
  username: string;
  password: string;
  displayName: string;
  phone: string;
  role: UserRole;
  active: boolean;
  corePerms: UserPermissions;
  granular: GranularPermissions;
  maxDiscountPercent: string;
  maxDiscountAmount: string;
  maxPrintCount: string;
  approvedSignature: string;
}

function createEmptyEditor(defaultRole: UserRole = 'sales'): EditorState {
  const core = normalizePermissions(ROLE_PRESET_PERMISSIONS[defaultRole]);
  return {
    mode: 'new',
    targetId: '',
    email: '',
    username: '',
    password: '',
    displayName: '',
    phone: '',
    role: defaultRole,
    active: true,
    corePerms: core,
    granular: buildGranularFromCore(defaultRole, core),
    maxDiscountPercent: '0',
    maxDiscountAmount: '0',
    maxPrintCount: '0',
    approvedSignature: '',
  };
}

function createEditorFromUser(u: UserProfile): EditorState {
  const core = normalizePermissions(u.permissions);
  const granular = buildGranularFromCore(u.role, core, u.granularPermissions);
  return {
    mode: 'user',
    targetId: u.id,
    email: u.email,
    username: u.username || u.email.split('@')[0] || '',
    password: '',
    displayName: u.displayName || '',
    phone: u.phone || '',
    role: u.role,
    active: u.active !== false,
    corePerms: core,
    granular,
    maxDiscountPercent: String(u.maxDiscountPercent ?? 0),
    maxDiscountAmount: String(u.maxDiscountAmount ?? 0),
    maxPrintCount: String(u.maxPrintCount ?? 0),
    approvedSignature: u.approvedSignature || '',
  };
}

function createEditorFromInvite(inv: StaffInvite): EditorState {
  const core = normalizePermissions(inv.permissions);
  const granular = buildGranularFromCore(inv.role, core, inv.granularPermissions);
  return {
    mode: 'invite',
    targetId: inv.id,
    email: inv.email,
    username: inv.username || inv.email.split('@')[0] || '',
    password: '',
    displayName: inv.displayName || '',
    phone: inv.phone || '',
    role: inv.role,
    active: inv.active !== false,
    corePerms: core,
    granular,
    maxDiscountPercent: String(inv.maxDiscountPercent ?? 0),
    maxDiscountAmount: String(inv.maxDiscountAmount ?? 0),
    maxPrintCount: String(inv.maxPrintCount ?? 0),
    approvedSignature: inv.approvedSignature || '',
  };
}

interface PermCheckboxProps {
  label: string;
  checked: boolean;
  onChange: (val: boolean) => void;
  danger?: boolean;
  disabled?: boolean;
  className?: string;
}

const PermCheckbox: React.FC<PermCheckboxProps> = ({
  label,
  checked,
  onChange,
  danger = false,
  disabled = false,
  className = '',
}) => (
  <label
    className={`inline-flex items-start sm:items-center gap-1.5 min-w-0 select-none text-xs sm:text-[13px] leading-snug ${
      disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer hover:opacity-85'
    } ${danger ? 'text-red-600 font-semibold' : 'text-slate-800 font-medium'} ${className}`}
  >
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="mt-0.5 sm:mt-0 h-3.5 w-3.5 rounded-[3px] border-slate-400 accent-emerald-600 cursor-pointer disabled:cursor-not-allowed shrink-0"
    />
    <span className="min-w-0 break-words sm:whitespace-nowrap">{label}</span>
  </label>
);

export const UsersPermissionsPanel: React.FC<UsersPermissionsPanelProps> = ({
  users,
  invites,
  orders = [],
  tickets = [],
  currentUserId,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [listFilter, setListFilter] = useState<'all' | 'staff' | 'customers'>('all');
  const [activePermTab, setActivePermTab] = useState<PermTabKey>('invoices');
  const [saving, setSaving] = useState(false);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);
  const [confirmDeleteInviteId, setConfirmDeleteInviteId] = useState<string | null>(null);
  const [showSignPad, setShowSignPad] = useState(false);
  const [emailProviderDisabled, setEmailProviderDisabled] = useState(false);

  // Build lookup of customers who have at least one maintenance ticket or store order
  const activeCustomerLookup = useMemo(() => {
    const uids = new Set<string>();
    const phones = new Set<string>();
    const countsByUid = new Map<string, { tickets: number; orders: number }>();
    const countsByPhone = new Map<string, { tickets: number; orders: number }>();

    for (const t of tickets) {
      if (t.ownerId) {
        uids.add(t.ownerId);
        const cur = countsByUid.get(t.ownerId) || { tickets: 0, orders: 0 };
        cur.tickets += 1;
        countsByUid.set(t.ownerId, cur);
      }
      const p = normalizePhoneDigits(t.customerPhone);
      if (p.length >= 7) {
        phones.add(p);
        const cur = countsByPhone.get(p) || { tickets: 0, orders: 0 };
        cur.tickets += 1;
        countsByPhone.set(p, cur);
      }
    }

    for (const o of orders) {
      if (o.ownerId) {
        uids.add(o.ownerId);
        const cur = countsByUid.get(o.ownerId) || { tickets: 0, orders: 0 };
        cur.orders += 1;
        countsByUid.set(o.ownerId, cur);
      }
      const p = normalizePhoneDigits(o.customerPhone);
      if (p.length >= 7) {
        phones.add(p);
        const cur = countsByPhone.get(p) || { tickets: 0, orders: 0 };
        cur.orders += 1;
        countsByPhone.set(p, cur);
      }
    }

    return { uids, phones, countsByUid, countsByPhone };
  }, [orders, tickets]);

  // Filter out plain customers who have NEITHER a maintenance ticket NOR a store order
  const eligibleUsers = useMemo(() => {
    return users.filter((u) => {
      const isStaff =
        u.role !== 'customer' ||
        hasAnyTruePermission(u.permissions) ||
        isOwnerEmail(u.email) ||
        u.uid === currentUserId;
      if (isStaff) return true;
      const phoneKey = normalizePhoneDigits(u.phone);
      return (
        activeCustomerLookup.uids.has(u.uid) ||
        (phoneKey.length >= 7 && activeCustomerLookup.phones.has(phoneKey))
      );
    });
  }, [users, currentUserId, activeCustomerLookup]);

  const hiddenCustomersCount = users.length - eligibleUsers.length;

  const staffUsers = useMemo(
    () =>
      eligibleUsers.filter(
        (u) =>
          u.role !== 'customer' ||
          hasAnyTruePermission(u.permissions) ||
          isOwnerEmail(u.email) ||
          u.uid === currentUserId,
      ),
    [eligibleUsers, currentUserId],
  );

  const activeCustomerUsers = useMemo(
    () =>
      eligibleUsers.filter(
        (u) =>
          u.role === 'customer' &&
          !hasAnyTruePermission(u.permissions) &&
          !isOwnerEmail(u.email) &&
          u.uid !== currentUserId,
      ),
    [eligibleUsers, currentUserId],
  );

  const [editor, setEditor] = useState<EditorState>(() => {
    const firstStaff = users.find(
      (u) => !isOwnerEmail(u.email) && (u.role !== 'customer' || hasAnyTruePermission(u.permissions)),
    );
    if (firstStaff) return createEditorFromUser(firstStaff);
    if (invites.length > 0) return createEditorFromInvite(invites[0]);
    return createEmptyEditor('sales');
  });

  // If currently editing a user/invite that was deleted remotely, fall back cleanly
  useEffect(() => {
    if (editor.mode === 'invite' && editor.targetId) {
      if (!invites.some((i) => i.id === editor.targetId)) {
        setEditor(createEmptyEditor('sales'));
      }
    }
  }, [invites, editor.mode, editor.targetId]);

  const filteredUsers = useMemo(() => {
    const base =
      listFilter === 'staff'
        ? staffUsers
        : listFilter === 'customers'
          ? activeCustomerUsers
          : eligibleUsers;
    if (!search.trim()) return base;
    return base.filter((u) =>
      smartMatch(
        `${u.displayName} ${u.username || ''} ${u.email} ${u.phone} ${ROLE_LABELS[u.role]}`,
        search,
      ),
    );
  }, [eligibleUsers, staffUsers, activeCustomerUsers, listFilter, search]);

  const filteredInvites = useMemo(() => {
    if (listFilter === 'customers') return [];
    if (!search.trim()) return invites;
    return invites.filter((inv) =>
      smartMatch(
        `${inv.displayName} ${inv.username || ''} ${inv.email} ${inv.phone} ${ROLE_LABELS[inv.role]}`,
        search,
      ),
    );
  }, [invites, listFilter, search]);

  const isTargetOwner = editor.mode === 'user' && isOwnerEmail(editor.email);
  const isTargetSelf = editor.mode === 'user' && editor.targetId === currentUserId;
  const isReadOnlyPermissions = isTargetOwner;

  const [ownerNewPassword, setOwnerNewPassword] = useState('');
  const [ownerConfirmPassword, setOwnerConfirmPassword] = useState('');
  const [showOwnerPwd, setShowOwnerPwd] = useState(false);
  const [savingOwnerPwd, setSavingOwnerPwd] = useState(false);

  const handleSaveOwnerPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const pwd = ownerNewPassword.trim();
    if (pwd.length < 6) {
      onNotify('كلمة مرور المالك يجب أن تكون 6 أحرف أو أرقام على الأقل.', 'warning');
      return;
    }
    if (pwd !== ownerConfirmPassword.trim()) {
      onNotify('تأكيد كلمة المرور غير مطابق لكلمة المرور الجديدة.', 'warning');
      return;
    }
    setSavingOwnerPwd(true);
    try {
      const result = await linkOrUpdateOwnerPassword(pwd);
      setOwnerNewPassword('');
      setOwnerConfirmPassword('');
      onNotify(
        result === 'linked'
          ? `تم تفعيل الدخول بكلمة المرور لحساب المالك (${OWNER_PRIMARY_EMAIL}) بنجاح — يمكنك الآن الدخول مباشرة من رمز «لوحة التحكم».`
          : `تم تحديث كلمة مرور دخول المالك (${OWNER_PRIMARY_EMAIL}) بنجاح.`,
        'success',
      );
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/requires-recent-login') {
        onNotify(
          'لأمان الحساب، يرجى تسجيل الخروج ثم الدخول بحساب Google للمالك مرة أخرى وبعدها حفظ كلمة المرور.',
          'warning',
        );
      } else if (code === 'auth/operation-not-allowed') {
        setEmailProviderDisabled(true);
        onNotify(
          'يرجى تفعيل خيار Email/Password في إعدادات Firebase Authentication أولاً.',
          'warning',
        );
      } else {
        const parsed = getAuthErrorMessage(err);
        onNotify(`${parsed.title}: ${parsed.detail}`, 'error');
      }
    } finally {
      setSavingOwnerPwd(false);
    }
  };

  const setGranularFlag = (key: string, value: boolean) => {
    if (isReadOnlyPermissions) return;
    setEditor((prev) => {
      const nextGranular = { ...prev.granular, [key]: value };
      const nextCore = deriveCoreFromGranular(prev.corePerms, nextGranular);
      return { ...prev, granular: nextGranular, corePerms: nextCore };
    });
  };

  const setCoreFlag = (key: keyof UserPermissions, value: boolean) => {
    if (isReadOnlyPermissions) return;
    setEditor((prev) => {
      const nextCore = { ...prev.corePerms, [key]: value };
      return { ...prev, corePerms: nextCore };
    });
  };

  const handleRolePresetChange = (nextRole: UserRole) => {
    if (isReadOnlyPermissions) return;
    const presetCore = normalizePermissions(ROLE_PRESET_PERMISSIONS[nextRole]);
    const presetGranular = buildGranularFromCore(nextRole, presetCore);
    setEditor((prev) => ({
      ...prev,
      role: nextRole,
      corePerms: presetCore,
      granular: presetGranular,
    }));
  };

  const setTabAllFlags = (tab: PermTabKey, checked: boolean) => {
    if (isReadOnlyPermissions) return;
    setEditor((prev) => {
      if (tab === 'general') {
        const nextGranular = { ...prev.granular };
        for (const k of GENERAL_MENU_KEYS) {
          nextGranular[k] = k === 'menu_users' && isTargetSelf ? true : checked;
        }
        return {
          ...prev,
          granular: nextGranular,
          corePerms: deriveCoreFromGranular(
            {
              ...prev.corePerms,
              manageMaintenance: checked,
              manageOrders: checked,
              manageTechnicians: checked,
              manageUsers: isTargetSelf ? true : checked,
              deleteRecords: checked,
            },
            nextGranular,
          ),
        };
      }
      const keysByTab: Record<Exclude<PermTabKey, 'general'>, readonly string[]> = {
        invoices: INVOICE_TAB_KEYS,
        inventory: INVENTORY_TAB_KEYS,
        accounts: ACCOUNTS_TAB_KEYS,
        treasury: TREASURY_TAB_KEYS,
        reports: REPORTS_TAB_KEYS,
      };
      const nextGranular = { ...prev.granular };
      for (const k of keysByTab[tab]) {
        nextGranular[k] = checked;
      }
      const nextCore = deriveCoreFromGranular(prev.corePerms, nextGranular);
      return { ...prev, granular: nextGranular, corePerms: nextCore };
    });
  };

  const handleCancelReset = () => {
    setShowSignPad(false);
    if (editor.mode === 'user') {
      const existing = users.find((u) => u.id === editor.targetId);
      if (existing) {
        setEditor(createEditorFromUser(existing));
        onNotify('تم التراجع عن التعديلات غير المحفوظة.', 'info');
        return;
      }
    }
    if (editor.mode === 'invite') {
      const existing = invites.find((i) => i.id === editor.targetId);
      if (existing) {
        setEditor(createEditorFromInvite(existing));
        onNotify('تم التراجع عن التعديلات غير المحفوظة.', 'info');
        return;
      }
    }
    setEditor(createEmptyEditor('sales'));
    onNotify('تم تفريغ النموذج.', 'info');
  };

  const handleSave = async () => {
    if (isTargetOwner) {
      onNotify('حساب المالك الأساسي يملك كامل الصلاحيات بشكل دائم.', 'info');
      return;
    }

    const cleanName = editor.displayName.trim().slice(0, 100);
    const cleanPhone = editor.phone.trim().slice(0, 24);
    const maxDiscountPercent = Math.max(
      0,
      Math.min(100, Number(editor.maxDiscountPercent) || 0),
    );
    const maxDiscountAmount = Math.max(
      0,
      Math.min(50000, Number(editor.maxDiscountAmount) || 0),
    );
    const maxPrintCount = Math.max(
      0,
      Math.min(999, Math.trunc(Number(editor.maxPrintCount) || 0)),
    );

    const syncedCore = normalizePermissions(
      deriveCoreFromGranular(editor.corePerms, editor.granular),
    );
    if (isTargetSelf) {
      syncedCore.manageUsers = true;
    }
    const effectiveRole = resolveRoleWithPermissions(editor.role, syncedCore);

    if (cleanName.length < 1) {
      onNotify('يرجى إدخال اسم المستخدم أو الاسم الكامل.', 'warning');
      return;
    }

    setSaving(true);
    try {
      if (editor.mode === 'user') {
        const cleanUsername = editor.username
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9._-]/g, '')
          .slice(0, 60);

        const payload: Record<string, unknown> = {
          displayName: cleanName,
          username: cleanUsername,
          phone: cleanPhone,
          role: isTargetSelf ? editor.role : effectiveRole,
          permissions: syncedCore,
          granularPermissions: editor.granular,
          maxDiscountPercent,
          maxDiscountAmount,
          allowedDiscountCustomer: '',
          maxPrintCount,
          approvedSignature: editor.approvedSignature || '',
          active: isTargetSelf ? true : editor.active,
          updatedAt: serverTimestamp(),
        };

        await updateDoc(doc(db, 'users', editor.targetId), payload);
        onNotify(`تم حفظ بيانات وصلاحيات «${cleanName}» بنجاح.`, 'success');
      } else if (editor.mode === 'invite') {
        const cleanUsername = editor.username
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9._-]/g, '')
          .slice(0, 60);

        // If admin typed a password for a pending invite, activate Auth account directly!
        if (editor.password.trim().length > 0) {
          if (editor.password.trim().length < 6) {
            onNotify('كلمة السر يجب أن تكون 6 أحرف أو أرقام على الأقل.', 'warning');
            setSaving(false);
            return;
          }
          try {
            const created = await createStaffAuthAccount(
              editor.email,
              editor.password.trim(),
              cleanName,
            );
            const userRef = doc(db, 'users', created.uid);
            const existingSnap = await getDoc(userRef);
            const userData = {
              username: cleanUsername || editor.email.split('@')[0],
              displayName: cleanName,
              phone: cleanPhone,
              role: effectiveRole,
              permissions: syncedCore,
              granularPermissions: editor.granular,
              approvedSignature: editor.approvedSignature || '',
              maxDiscountPercent,
              maxDiscountAmount,
              allowedDiscountCustomer: '',
              maxPrintCount,
              active: editor.active,
              updatedAt: serverTimestamp(),
            };
            if (existingSnap.exists()) {
              await updateDoc(userRef, userData);
            } else {
              await setDoc(userRef, {
                uid: created.uid,
                email: created.email,
                ...userData,
                createdAt: serverTimestamp(),
              });
            }
            try {
              await deleteDoc(doc(db, 'staff_invites', editor.targetId));
            } catch {
              // ignore cleanup error
            }
            setEditor((prev) => ({ ...prev, mode: 'user', targetId: created.uid, password: '' }));
            onNotify(`تم تفعيل حساب «${cleanName}» بكلمة السر وحفظ جميع صلاحياته.`, 'success');
            setSaving(false);
            return;
          } catch (authErr) {
            const code = (authErr as { code?: string })?.code || '';
            if (code === 'auth/operation-not-allowed') {
              setEmailProviderDisabled(true);
            }
            const parsed = getAuthErrorMessage(authErr);
            onNotify(`${parsed.title} — تم حفظ تعديلات الدعوة فقط.`, 'warning');
          }
        }

        await updateDoc(doc(db, 'staff_invites', editor.targetId), {
          username: cleanUsername,
          displayName: cleanName,
          phone: cleanPhone,
          role: effectiveRole,
          permissions: syncedCore,
          granularPermissions: editor.granular,
          maxDiscountPercent,
          maxDiscountAmount,
          allowedDiscountCustomer: '',
          maxPrintCount,
          approvedSignature: editor.approvedSignature || '',
          active: editor.active,
          updatedAt: serverTimestamp(),
        });
        onNotify(`تم حفظ تعديلات الدعوة «${cleanName}» بنجاح.`, 'success');
      } else {
        // Mode: 'new'
        const rawLogin = editor.username.trim();
        const resolvedEmail = usernameToEmail(rawLogin);
        const cleanUsername = rawLogin
          .toLowerCase()
          .replace(/@.*/, '')
          .replace(/[^a-z0-9._-]/g, '')
          .slice(0, 60);

        if (!resolvedEmail) {
          onNotify(
            'أدخل اسم مستخدم بالإنجليزية (مثل hema أو tech1) أو بريداً إلكترونياً صحيحاً.',
            'warning',
          );
          setSaving(false);
          return;
        }
        if (isOwnerEmail(resolvedEmail)) {
          onNotify('هذا البريد هو حساب المالك الأساسي ويملك كامل الصلاحيات بالفعل.', 'info');
          setSaving(false);
          return;
        }

        const existingUser = users.find(
          (u) => u.email.trim().toLowerCase() === resolvedEmail,
        );

        const saveInvite = async () => {
          const inviteRef = doc(db, 'staff_invites', resolvedEmail);
          const existingInv = await getDoc(inviteRef);
          if (existingInv.exists()) {
            await updateDoc(inviteRef, {
              username: cleanUsername,
              displayName: cleanName,
              phone: cleanPhone,
              role: effectiveRole,
              permissions: syncedCore,
              granularPermissions: editor.granular,
              approvedSignature: editor.approvedSignature || '',
              maxDiscountPercent,
              maxDiscountAmount,
              allowedDiscountCustomer: '',
              maxPrintCount,
              active: editor.active,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(inviteRef, {
              email: resolvedEmail,
              username: cleanUsername,
              displayName: cleanName,
              phone: cleanPhone,
              role: effectiveRole,
              permissions: syncedCore,
              granularPermissions: editor.granular,
              approvedSignature: editor.approvedSignature || '',
              maxDiscountPercent,
              maxDiscountAmount,
              allowedDiscountCustomer: '',
              maxPrintCount,
              active: editor.active,
              invitedBy: currentUserId,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        };

        if (existingUser) {
          await updateDoc(doc(db, 'users', existingUser.id), {
            role: effectiveRole,
            username: cleanUsername,
            permissions: syncedCore,
            granularPermissions: editor.granular,
            maxDiscountPercent,
            maxDiscountAmount,
            allowedDiscountCustomer: '',
            maxPrintCount,
            ...(editor.approvedSignature ? { approvedSignature: editor.approvedSignature } : {}),
            active: editor.active,
            displayName: cleanName,
            phone: (cleanPhone || existingUser.phone || '').slice(0, 24),
            updatedAt: serverTimestamp(),
          });
          setEditor(createEditorFromUser({ ...existingUser, displayName: cleanName }));
          onNotify(`تم تحديث صلاحيات «${cleanName}» وتفعيلها فوراً.`, 'success');
        } else if (editor.password.trim().length > 0) {
          if (editor.password.trim().length < 6) {
            onNotify('كلمة السر يجب أن تكون 6 أحرف أو أرقام على الأقل.', 'warning');
            setSaving(false);
            return;
          }

          let createdAuth: { uid: string; email: string } | null = null;
          let authFallbackCode = '';
          try {
            createdAuth = await createStaffAuthAccount(
              rawLogin,
              editor.password.trim(),
              cleanName,
            );
          } catch (authErr) {
            authFallbackCode = (authErr as { code?: string })?.code || 'auth/unknown';
          }

          if (createdAuth) {
            const userRef = doc(db, 'users', createdAuth.uid);
            const existingSnap = await getDoc(userRef);
            const payload = {
              username: cleanUsername,
              displayName: cleanName,
              phone: cleanPhone,
              role: effectiveRole,
              permissions: syncedCore,
              granularPermissions: editor.granular,
              approvedSignature: editor.approvedSignature || '',
              maxDiscountPercent,
              maxDiscountAmount,
              allowedDiscountCustomer: '',
              maxPrintCount,
              active: editor.active,
              updatedAt: serverTimestamp(),
            };
            if (existingSnap.exists()) {
              await updateDoc(userRef, payload);
            } else {
              await setDoc(userRef, {
                uid: createdAuth.uid,
                email: createdAuth.email,
                ...payload,
                createdAt: serverTimestamp(),
              });
            }
            setEditor((prev) => ({
              ...prev,
              mode: 'user',
              targetId: createdAuth.uid,
              email: createdAuth.email,
              password: '',
            }));
            onNotify(
              `تم إنشاء حساب «${cleanName}» بنجاح! الدخول باسم المستخدم (${cleanUsername}) وكلمة السر المحددة.`,
              'success',
            );
          } else {
            await saveInvite();
            if (authFallbackCode === 'auth/operation-not-allowed') {
              setEmailProviderDisabled(true);
              onNotify(
                `تم حفظ صلاحيات «${cleanName}» في الدعوات. فعّل Email/Password في Firebase للدخول بكلمة السر.`,
                'warning',
              );
            } else {
              const parsed = getAuthErrorMessage({ code: authFallbackCode });
              onNotify(`تم حفظ «${cleanName}» في الدعوات (${parsed.title}).`, 'warning');
            }
          }
        } else {
          await saveInvite();
          setEditor((prev) => ({
            ...prev,
            mode: 'invite',
            targetId: resolvedEmail,
            email: resolvedEmail,
          }));
          onNotify(`تم حفظ دعوة «${cleanName}» وصلاحياته بنجاح.`, 'success');
        }
      }
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : '';
      if (errMsg.toLowerCase().includes('permission')) {
        onNotify('تعذّر الحفظ لعدم توفر صلاحية إدارة المستخدمين.', 'error');
      } else {
        onNotify('تعذّر حفظ بيانات المستخدم، يرجى المحاولة مرة أخرى.', 'error');
      }
      handleFirestoreError(error, OperationType.WRITE, 'users');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteInvite = async (invId: string, label: string) => {
    setBusyDeleteId(invId);
    try {
      await deleteDoc(doc(db, 'staff_invites', invId));
      onNotify(`تم حذف الدعوة الخاصة بـ «${label}».`, 'info');
      setConfirmDeleteInviteId(null);
      if (editor.mode === 'invite' && editor.targetId === invId) {
        setEditor(createEmptyEditor('sales'));
      }
    } catch (error) {
      onNotify('تعذّر حذف الدعوة.', 'error');
      handleFirestoreError(error, OperationType.DELETE, `staff_invites/${invId}`);
    } finally {
      setBusyDeleteId(null);
    }
  };

  const gp = editor.granular;

  return (
    <div dir="rtl" className="flex flex-col lg:flex-row gap-3 min-h-[calc(100vh-145px)]">
      {/* RIGHT DIRECTORY RAIL: Compact Users & Pending Invites Selector */}
      <aside className="w-full lg:w-[255px] shrink-0 rounded-xl border border-slate-200 bg-white shadow-sm flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2.5">
          <div className="flex items-center gap-1.5">
            <Shield className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-800">المستخدمون</h3>
            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-bold text-slate-700 tabular-nums">
              {eligibleUsers.length + invites.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditor(createEmptyEditor('sales'));
              setShowSignPad(false);
            }}
            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700"
          >
            <Plus className="h-3.5 w-3.5" />
            جديد
          </button>
        </div>

        {/* Search + Filter */}
        <div className="p-2 border-b border-slate-200 space-y-2 bg-white">
          <div className="relative">
            <Search className="pointer-events-none absolute right-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بالاسم أو المستخدم..."
              dir="auto"
              className="w-full rounded-md border border-slate-200 bg-slate-50 pr-8 pl-2.5 py-1.5 text-xs focus:border-emerald-500 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-3 gap-1 text-[11px]">
            <button
              type="button"
              onClick={() => setListFilter('all')}
              className={`rounded py-1 font-bold transition ${
                listFilter === 'all'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              الكل
            </button>
            <button
              type="button"
              onClick={() => setListFilter('staff')}
              className={`rounded py-1 font-bold transition ${
                listFilter === 'staff'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              موظفون ({staffUsers.length + invites.length})
            </button>
            <button
              type="button"
              onClick={() => setListFilter('customers')}
              className={`rounded py-1 font-bold transition ${
                listFilter === 'customers'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              عملاء ({activeCustomerUsers.length})
            </button>
          </div>
          {hiddenCustomersCount > 0 && (
            <p className="text-[10px] text-slate-400 px-0.5 leading-snug">
              تم إخفاء {hiddenCustomersCount} حساب عميل ليس لديه كرت صيانة أو طلبية.
            </p>
          )}
        </div>

        {/* Scrollable Users + Invites List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-[300px] lg:max-h-[calc(100vh-275px)]">
          {/* Active Registered Users */}
          {filteredUsers.map((u) => {
            const isSelected = editor.mode === 'user' && editor.targetId === u.id;
            const owner = isOwnerEmail(u.email);
            const phoneKey = normalizePhoneDigits(u.phone);
            const cStats =
              activeCustomerLookup.countsByUid.get(u.uid) ||
              (phoneKey.length >= 7 ? activeCustomerLookup.countsByPhone.get(phoneKey) : undefined);

            return (
              <button
                key={u.id}
                type="button"
                onClick={() => {
                  setEditor(createEditorFromUser(u));
                  setShowSignPad(false);
                }}
                className={`w-full text-right px-3 py-2 transition flex items-center justify-between gap-2 ${
                  isSelected
                    ? 'bg-emerald-50 border-r-[3px] border-r-emerald-600'
                    : 'hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-bold text-slate-900">
                      {u.displayName || u.username || u.email}
                    </span>
                    {owner && (
                      <span className="rounded bg-amber-100 px-1 py-0.5 text-[9px] font-bold text-amber-800 shrink-0">
                        مالك
                      </span>
                    )}
                    {!u.active && (
                      <span className="rounded bg-rose-100 px-1 py-0.5 text-[9px] font-bold text-rose-700 shrink-0">
                        موقوف
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                    <span className="truncate font-mono" dir="ltr">
                      {u.email.endsWith('@customer.mtc-salalah.com')
                        ? u.phone || u.email.replace(/^phone_/, '+').split('@')[0]
                        : u.username || u.email.split('@')[0]}
                    </span>
                    <span>·</span>
                    <span className="shrink-0 font-semibold text-slate-600">
                      {ROLE_LABELS[u.role]}
                    </span>
                  </div>
                  {u.role === 'customer' && cStats && (
                    <div className="mt-0.5 text-[10px] text-emerald-700 font-semibold">
                      {cStats.tickets > 0 ? `صيانة: ${cStats.tickets}` : ''}
                      {cStats.tickets > 0 && cStats.orders > 0 ? ' · ' : ''}
                      {cStats.orders > 0 ? `طلبات: ${cStats.orders}` : ''}
                    </div>
                  )}
                </div>
                {u.active ? (
                  <UserCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                ) : (
                  <UserX className="h-3.5 w-3.5 text-rose-500 shrink-0" />
                )}
              </button>
            );
          })}

          {/* Pending Staff Invites */}
          {filteredInvites.length > 0 && (
            <div className="bg-amber-50/50 px-3 py-1.5 text-[10px] font-bold text-amber-800 border-t border-amber-100">
              دعوات موظفين معلّقة ({filteredInvites.length})
            </div>
          )}
          {filteredInvites.map((inv) => {
            const isSelected = editor.mode === 'invite' && editor.targetId === inv.id;
            return (
              <button
                key={inv.id}
                type="button"
                onClick={() => {
                  setEditor(createEditorFromInvite(inv));
                  setShowSignPad(false);
                }}
                className={`w-full text-right px-3 py-2 transition flex items-center justify-between gap-2 ${
                  isSelected
                    ? 'bg-amber-50 border-r-[3px] border-r-amber-500'
                    : 'hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className="truncate text-xs font-bold text-slate-900">
                      {inv.displayName}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                    <span className="truncate font-mono" dir="ltr">
                      {inv.username || inv.email.split('@')[0]}
                    </span>
                    <span>·</span>
                    <span className="shrink-0 font-semibold text-amber-700">
                      {ROLE_LABELS[inv.role]}
                    </span>
                  </div>
                </div>
                <Clock className="h-3.5 w-3.5 text-amber-500 shrink-0" />
              </button>
            );
          })}

          {filteredUsers.length === 0 && filteredInvites.length === 0 && (
            <div className="p-6 text-center text-xs text-slate-400">
              لا يوجد مستخدمون مطابقون للبحث
            </div>
          )}
        </div>
      </aside>

      {/* MAIN SAHL PERMISSIONS WORKSPACE ("بيانات وصلاحيات مستخدم") */}
      <section className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm flex flex-col overflow-hidden">
        {/* TOP ACTION BAR (Exact Sahl Layout: Title Right, Yellow Save & Gray Cancel Left) */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 bg-white">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-extrabold text-[#2a9d74] tracking-tight">
              بيانات وصلاحيات مستخدم
            </h2>
            <span
              className={`rounded px-2 py-0.5 text-[11px] font-bold ${
                editor.mode === 'new'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : editor.mode === 'invite'
                    ? 'bg-amber-50 text-amber-800 border border-amber-200'
                    : 'bg-slate-100 text-slate-700 border border-slate-200'
              }`}
            >
              {editor.mode === 'new'
                ? 'مستخدم جديد'
                : editor.mode === 'invite'
                  ? 'دعوة معلّقة'
                  : isTargetOwner
                    ? 'المالك الأساسي'
                    : 'تعديل مستخدم'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {editor.mode === 'invite' && (
              <>
                {confirmDeleteInviteId === editor.targetId ? (
                  <div className="flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-xs">
                    <span className="font-bold text-rose-700">تأكيد الحذف؟</span>
                    <button
                      type="button"
                      disabled={busyDeleteId === editor.targetId}
                      onClick={() => handleDeleteInvite(editor.targetId, editor.displayName)}
                      className="rounded bg-rose-600 px-2 py-0.5 text-white font-bold hover:bg-rose-700"
                    >
                      نعم
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteInviteId(null)}
                      className="rounded bg-white px-2 py-0.5 text-slate-600 border border-slate-200"
                    >
                      لا
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteInviteId(editor.targetId)}
                    className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    حذف الدعوة
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              disabled={saving || isTargetOwner}
              onClick={handleSave}
              className="inline-flex items-center justify-center gap-1.5 rounded bg-[#f4c63d] hover:bg-[#e5b72e] active:bg-[#d8aa22] px-6 py-2 text-sm font-extrabold text-slate-900 shadow-xs transition disabled:opacity-50 min-w-[110px]"
            >
              <Check className="h-4 w-4 text-sky-700 stroke-[3]" />
              {saving ? 'جارٍ الحفظ...' : 'حفظ'}
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={handleCancelReset}
              className="inline-flex items-center justify-center gap-1.5 rounded bg-[#e5e7eb] hover:bg-slate-300 px-5 py-2 text-sm font-bold text-slate-700 transition min-w-[100px]"
            >
              <X className="h-4 w-4 text-slate-600 stroke-[2.5]" />
              تراجع
            </button>
          </div>
        </div>

        {/* OPTIONAL FIREBASE EMAIL/PASSWORD NOTICE */}
        {emailProviderDisabled && (
          <div className="mx-5 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <span>
              لتفعيل تسجيل الدخول باسم المستخدم وكلمة السر مباشرة، فعّل خيار{' '}
              <strong dir="ltr">Email/Password</strong> في إعدادات Firebase Auth.
            </span>
            <a
              href={FIREBASE_AUTH_PROVIDERS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-700"
            >
              فتح الإعدادات
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        {/* USER IDENTITY FIELDS BAR (Matches Screenshot Top Fields: اسم المستخدم + كلمة السر + details) */}
        <div className="px-5 pt-3 pb-4 bg-white">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-2.5 items-end">
            <div className="xl:col-span-1">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                اسم المستخدم
              </label>
              <input
                type="text"
                dir="auto"
                disabled={isTargetOwner}
                value={editor.username}
                onChange={(e) => setEditor((prev) => ({ ...prev, username: e.target.value }))}
                placeholder="hedia أو turky"
                className="w-full rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
              />
            </div>

            <div className="xl:col-span-1">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                كلمة السر
              </label>
              <input
                type="password"
                dir="auto"
                disabled={editor.mode === 'user'}
                value={editor.password}
                onChange={(e) => setEditor((prev) => ({ ...prev, password: e.target.value }))}
                placeholder={editor.mode === 'user' ? '••••••••' : '6 أحرف على الأقل'}
                className="w-full rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
              />
            </div>

            <div className="xl:col-span-1">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                الاسم الكامل
              </label>
              <input
                type="text"
                dir="auto"
                disabled={isTargetOwner}
                value={editor.displayName}
                onChange={(e) => setEditor((prev) => ({ ...prev, displayName: e.target.value }))}
                placeholder="اسم الموظف"
                className="w-full rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
              />
            </div>

            <div className="xl:col-span-1">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                الهاتف
              </label>
              <input
                type="tel"
                dir="ltr"
                disabled={isTargetOwner}
                value={editor.phone}
                onChange={(e) => setEditor((prev) => ({ ...prev, phone: e.target.value }))}
                placeholder="9xxxxxxx"
                className="w-full rounded-[4px] border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-right font-semibold text-slate-900 focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
              />
            </div>

            <div className="xl:col-span-1">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                الدور الوظيفي (قالب)
              </label>
              <select
                disabled={isTargetOwner || isTargetSelf}
                value={editor.role}
                onChange={(e) => handleRolePresetChange(e.target.value as UserRole)}
                className="w-full rounded-[4px] border border-slate-300 bg-white px-2 py-1.5 text-sm font-semibold text-slate-800 focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
              >
                {ROLE_ORDER.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>

            <div className="xl:col-span-1 flex items-center justify-between gap-2 pb-1.5">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={editor.active}
                  disabled={isTargetOwner || isTargetSelf}
                  onChange={(e) => setEditor((prev) => ({ ...prev, active: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-400 accent-emerald-600"
                />
                <span>الحساب نشط</span>
              </label>
              {editor.mode === 'invite' && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700">
                  <KeyRound className="h-3 w-3" />
                  أدخل كلمة سر للتفعيل
                </span>
              )}
            </div>
          </div>

          {/* Secure Owner Password Setup / Update Card (only visible when Owner views their own account) */}
          {isTargetOwner && isTargetSelf && (
            <form
              onSubmit={handleSaveOwnerPassword}
              className="mt-3 rounded-lg border border-amber-200 bg-amber-50/70 p-3 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold text-amber-950">
                  <KeyRound className="h-4 w-4 text-amber-700 shrink-0" />
                  <span>تفعيل / تحديث كلمة مرور دخول المالك من رمز «لوحة التحكم»</span>
                </div>
                <span dir="ltr" className="font-mono text-[11px] font-bold text-amber-800">
                  {editor.email || OWNER_PRIMARY_EMAIL}
                </span>
              </div>
              <p className="text-[11px] text-amber-900/90 leading-relaxed">
                اضبط كلمة المرور هنا لربطها بحساب المالك الموثّق في Firebase، لتتمكن من الدخول مباشرة
                بالبريد الإلكتروني وكلمة المرور من رمز لوحة التحكم في الشريط العلوي.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    كلمة المرور الجديدة
                  </label>
                  <div className="relative">
                    <input
                      type={showOwnerPwd ? 'text' : 'password'}
                      dir="ltr"
                      minLength={6}
                      required
                      autoComplete="new-password"
                      value={ownerNewPassword}
                      onChange={(e) => setOwnerNewPassword(e.target.value)}
                      placeholder="6 أحرف أو أرقام على الأقل"
                      className="w-full rounded-[4px] border border-amber-300 bg-white pr-2.5 pl-8 py-1.5 text-xs font-semibold text-slate-900 text-end focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setShowOwnerPwd((v) => !v)}
                      aria-label={showOwnerPwd ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                      className="absolute left-1.5 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:text-slate-800"
                    >
                      {showOwnerPwd ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    تأكيد كلمة المرور
                  </label>
                  <input
                    type={showOwnerPwd ? 'text' : 'password'}
                    dir="ltr"
                    minLength={6}
                    required
                    autoComplete="new-password"
                    value={ownerConfirmPassword}
                    onChange={(e) => setOwnerConfirmPassword(e.target.value)}
                    placeholder="أعد إدخال كلمة المرور"
                    className="w-full rounded-[4px] border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 text-end focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingOwnerPwd}
                  className="inline-flex items-center justify-center gap-1.5 rounded bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-xs font-extrabold text-white shadow-xs transition disabled:opacity-50 min-h-[34px]"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {savingOwnerPwd ? 'جارٍ الحفظ...' : 'حفظ كلمة مرور المالك'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* FOLDER-STYLE HORIZONTAL TABS (Exact Sahl Rounded-Top Folder Tabs) */}
        <div className="px-2 sm:px-3 pt-1 bg-[#f4f7fa] border-t border-slate-200 flex items-end gap-1 overflow-x-auto no-scrollbar">
          {PERM_TABS.map((tab) => {
            const isActive = activePermTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActivePermTab(tab.key)}
                className={`px-3 sm:px-5 py-1.5 sm:py-2 text-xs sm:text-[13px] rounded-t-xl border transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-white text-slate-900 font-extrabold border-slate-300 border-b-white -mb-px relative z-10'
                    : 'bg-[#d7e2ea] hover:bg-[#cad7e1] text-slate-600 font-bold border-slate-300/90 border-b-slate-300'
                }`}
              >
                {tab.label}
              </button>
            );
          })}

          {!isReadOnlyPermissions && (
            <div className="mr-auto flex items-center gap-2 pb-1.5 pl-2 text-[11px] shrink-0">
              <button
                type="button"
                onClick={() => setTabAllFlags(activePermTab, true)}
                className="text-emerald-700 hover:underline font-bold"
              >
                تحديد الكل
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() => setTabAllFlags(activePermTab, false)}
                className="text-slate-500 hover:text-rose-600 hover:underline font-bold"
              >
                إلغاء الكل
              </button>
            </div>
          )}
        </div>

        {/* TAB BODY SHEET */}
        <div className="flex-1 overflow-y-auto border-t border-slate-300 bg-white px-2.5 py-3 sm:px-5 sm:py-4">
          {/* TAB 1: صلاحيات عامة (كافة شاشات القائمة + الصلاحيات الأساسية) */}
          {activePermTab === 'general' && (
            <div className="space-y-4 sm:space-y-5 max-w-5xl">
              <div className="space-y-2.5 pb-4 border-b border-slate-100">
                <p className="text-xs font-extrabold text-emerald-800">
                  شاشات القائمة الرئيسية المسموح للمستخدم بفتحها:
                </p>
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-x-2.5 gap-y-2 sm:gap-y-3 sm:gap-x-5">
                  {GENERAL_MENU_PERMISSIONS.map((menuItem) => {
                    const isDanger =
                      menuItem.key === 'menu_users' || menuItem.key === 'menu_backup';
                    const isLockedSelf = menuItem.key === 'menu_users' && isTargetSelf;
                    return (
                      <PermCheckbox
                        key={menuItem.key}
                        label={menuItem.label}
                        checked={Boolean(gp[menuItem.key])}
                        disabled={isReadOnlyPermissions || isLockedSelf}
                        danger={isDanger}
                        onChange={(v) => {
                          setGranularFlag(menuItem.key, v);
                          if (menuItem.key === 'menu_tickets') setCoreFlag('manageMaintenance', v);
                          if (menuItem.key === 'menu_orders') setCoreFlag('manageOrders', v);
                          if (menuItem.key === 'menu_technicians') setCoreFlag('manageTechnicians', v);
                          if (menuItem.key === 'menu_users') setCoreFlag('manageUsers', v);
                        }}
                      />
                    );
                  })}
                  <PermCheckbox
                    label="صلاحية حذف السجلات العامة"
                    checked={Boolean(editor.corePerms.deleteRecords)}
                    disabled={isReadOnlyPermissions}
                    danger
                    onChange={(v) => setCoreFlag('deleteRecords', v)}
                  />
                </div>
              </div>

              {/* Print Limit */}
              <div className="flex flex-wrap items-center gap-4 pb-4 border-b border-slate-100">
                <label className="text-xs font-bold text-slate-700">
                  الحد الأقصى لطباعة الفاتورة الواحدة (0 = مفتوح):
                </label>
                <input
                  type="number"
                  min={0}
                  max={999}
                  disabled={isReadOnlyPermissions}
                  value={editor.maxPrintCount}
                  onChange={(e) =>
                    setEditor((prev) => ({ ...prev, maxPrintCount: e.target.value }))
                  }
                  className="w-24 rounded-[4px] border border-slate-300 px-2.5 py-1 text-center text-sm font-bold text-slate-900 focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              {/* Approved Digital Signature */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <PenLine className="h-4 w-4 text-emerald-600" />
                    التوقيع الإلكتروني المعتمد (يظهر تلقائياً على الفواتير وإيصالات الصيانة)
                  </span>
                  {!isReadOnlyPermissions && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowSignPad((v) => !v)}
                        className="rounded border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                      >
                        {showSignPad
                          ? 'إخفاء لوحة التوقيع'
                          : editor.approvedSignature
                            ? 'تغيير التوقيع'
                            : 'رسم توقيع معتمد'}
                      </button>
                      {editor.approvedSignature && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditor((prev) => ({ ...prev, approvedSignature: '' }))
                          }
                          className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-100"
                        >
                          مسح التوقيع
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {editor.approvedSignature && !showSignPad && (
                  <div className="inline-flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                    <SignatureImage
                      src={editor.approvedSignature}
                      alt="التوقيع المعتمد"
                      className="h-14 max-w-[200px] object-contain"
                    />
                  </div>
                )}

                {showSignPad && !isReadOnlyPermissions && (
                  <div className="max-w-md">
                    <SignaturePadBox
                      title="التوقيع الإلكتروني المعتمد"
                      nameLabel="اسم صاحب التوقيع"
                      signerName={editor.displayName}
                      onSignerNameChange={(val) =>
                        setEditor((prev) => ({ ...prev, displayName: val }))
                      }
                      accent="emerald"
                      submitLabel="اعتماد التوقيع في النموذج"
                      onSignatureChange={(dataUrl) =>
                        setEditor((prev) => ({ ...prev, approvedSignature: dataUrl }))
                      }
                      onSave={(payload) => {
                        setEditor((prev) => ({
                          ...prev,
                          approvedSignature: payload.signatureDataUrl,
                        }));
                        setShowSignPad(false);
                      }}
                      onCancel={() => setShowSignPad(false)}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: الفواتير (EXACT SAHL ERP SCREENSHOT MATRIX) */}
          {activePermTab === 'invoices' && (
            <div className="space-y-4 text-[13px] overflow-x-auto">
              {/* BLOCK 1: المبيعات */}
              <div className="min-w-[820px] space-y-2.5 pb-4 border-b border-slate-100">
                {/* Row 1 */}
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-2">
                    <PermCheckbox
                      label="عرض فواتير المبيعات"
                      checked={Boolean(gp.sales_view)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('sales_view', v)}
                    />
                  </div>
                  <div className="col-span-1">
                    <PermCheckbox
                      label="جديد"
                      checked={Boolean(gp.sales_new)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('sales_new', v)}
                    />
                  </div>
                  <div className="col-span-1">
                    <PermCheckbox
                      label="تعديل"
                      checked={Boolean(gp.sales_edit)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('sales_edit', v)}
                    />
                  </div>
                  <div className="col-span-1">
                    <PermCheckbox
                      label="حذف"
                      checked={Boolean(gp.sales_delete)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('sales_delete', v)}
                    />
                  </div>
                  <div className="col-span-2">
                    <PermCheckbox
                      label="تعديل أسعار البيع"
                      checked={Boolean(gp.sales_edit_price)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('sales_edit_price', v)}
                    />
                  </div>
                  <div className="col-span-2">
                    <PermCheckbox
                      label="البيع نقدى"
                      checked={Boolean(gp.sales_cash)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('sales_cash', v)}
                    />
                  </div>
                  <div className="col-span-3">
                    <PermCheckbox
                      label="البيع آجل"
                      checked={Boolean(gp.sales_credit)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('sales_credit', v)}
                    />
                  </div>
                </div>

                {/* Row 2: Discount permission + numeric max % + numeric max amount (NO customer table!) */}
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-5" />
                  <div className="col-span-2">
                    <PermCheckbox
                      label="إضافة خصم للفاتورة"
                      checked={Boolean(gp.sales_allow_discount)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('sales_allow_discount', v)}
                    />
                  </div>
                  <div className="col-span-2 flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                      أعلى نسبة خصم %
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      disabled={isReadOnlyPermissions || !gp.sales_allow_discount}
                      value={editor.maxDiscountPercent}
                      onChange={(e) =>
                        setEditor((prev) => ({ ...prev, maxDiscountPercent: e.target.value }))
                      }
                      className="w-16 rounded-[3px] border border-slate-300 bg-white px-2 py-0.5 text-center text-xs font-bold text-slate-900 focus:border-emerald-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                    />
                  </div>
                  <div className="col-span-3 flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                      أعلى قيمة خصم
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={50000}
                      step="0.5"
                      disabled={isReadOnlyPermissions || !gp.sales_allow_discount}
                      value={editor.maxDiscountAmount}
                      onChange={(e) =>
                        setEditor((prev) => ({ ...prev, maxDiscountAmount: e.target.value }))
                      }
                      className="w-20 rounded-[3px] border border-slate-300 bg-white px-2 py-0.5 text-center text-xs font-bold text-slate-900 focus:border-emerald-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
                    />
                    <span className="text-[11px] text-slate-400">ر.ع</span>
                  </div>
                </div>

                {/* Row 3 */}
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-5" />
                  <div className="col-span-2">
                    <PermCheckbox
                      label="البيع بأقل من أقل سعر بيع"
                      checked={Boolean(gp.sales_below_min_price)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('sales_below_min_price', v)}
                    />
                  </div>
                  <div className="col-span-2">
                    <PermCheckbox
                      label="البيع بأقل من سعر الشراء"
                      checked={Boolean(gp.sales_below_cost)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('sales_below_cost', v)}
                    />
                  </div>
                  <div className="col-span-3">
                    <PermCheckbox
                      label="تعديل الضريبة في البيع"
                      checked={Boolean(gp.sales_edit_tax)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('sales_edit_tax', v)}
                    />
                  </div>
                </div>

                {/* Row 4 */}
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-5" />
                  <div className="col-span-2">
                    <PermCheckbox
                      label="مرتجعات المبيعات"
                      checked={Boolean(gp.sales_returns)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('sales_returns', v)}
                    />
                  </div>
                  <div className="col-span-5">
                    <PermCheckbox
                      label="متابعة فواتير البيع"
                      checked={Boolean(gp.sales_followup)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('sales_followup', v)}
                    />
                  </div>
                </div>

                {/* Row 5 */}
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-5" />
                  <div className="col-span-2">
                    <PermCheckbox
                      label="عرض أرباح فواتير البيع"
                      checked={Boolean(gp.sales_view_profits)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('sales_view_profits', v)}
                    />
                  </div>
                  <div className="col-span-5">
                    <PermCheckbox
                      label="عرض ربح الفاتورة الحالية"
                      checked={Boolean(gp.sales_view_current_profit)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('sales_view_current_profit', v)}
                    />
                  </div>
                </div>
              </div>

              {/* BLOCK 2: عروض الأسعار والمشتريات */}
              <div className="min-w-[820px] space-y-2.5 pb-4 border-b border-slate-100">
                {/* Quotations Row */}
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-2">
                    <PermCheckbox
                      label="عرض عروض الأسعار"
                      checked={Boolean(gp.quotes_view)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('quotes_view', v)}
                    />
                  </div>
                  <div className="col-span-1">
                    <PermCheckbox
                      label="جديد"
                      checked={Boolean(gp.quotes_new)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('quotes_new', v)}
                    />
                  </div>
                  <div className="col-span-1">
                    <PermCheckbox
                      label="تعديل"
                      checked={Boolean(gp.quotes_edit)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('quotes_edit', v)}
                    />
                  </div>
                  <div className="col-span-8">
                    <PermCheckbox
                      label="حذف"
                      checked={Boolean(gp.quotes_delete)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('quotes_delete', v)}
                    />
                  </div>
                </div>

                {/* Purchases Row 1 */}
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-2">
                    <PermCheckbox
                      label="عرض فواتير الشراء"
                      checked={Boolean(gp.purchase_view)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('purchase_view', v)}
                    />
                  </div>
                  <div className="col-span-1">
                    <PermCheckbox
                      label="جديد"
                      checked={Boolean(gp.purchase_new)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('purchase_new', v)}
                    />
                  </div>
                  <div className="col-span-1">
                    <PermCheckbox
                      label="تعديل"
                      checked={Boolean(gp.purchase_edit)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('purchase_edit', v)}
                    />
                  </div>
                  <div className="col-span-1">
                    <PermCheckbox
                      label="حذف"
                      checked={Boolean(gp.purchase_delete)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('purchase_delete', v)}
                    />
                  </div>
                  <div className="col-span-2">
                    <PermCheckbox
                      label="الشراء نقدى"
                      checked={Boolean(gp.purchase_cash)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('purchase_cash', v)}
                    />
                  </div>
                  <div className="col-span-5">
                    <PermCheckbox
                      label="الشراء آجل"
                      checked={Boolean(gp.purchase_credit)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('purchase_credit', v)}
                    />
                  </div>
                </div>

                {/* Purchases Row 2 */}
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-5" />
                  <div className="col-span-2">
                    <PermCheckbox
                      label="مرتجعات المشتريات"
                      checked={Boolean(gp.purchase_returns)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('purchase_returns', v)}
                    />
                  </div>
                  <div className="col-span-5">
                    <PermCheckbox
                      label="تعديل الضريبة في الشراء"
                      checked={Boolean(gp.purchase_edit_tax)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('purchase_edit_tax', v)}
                    />
                  </div>
                </div>
              </div>

              {/* BLOCK 3: الجرد والتحويلات والتسويات والمصروفات والمقبوضات والخزينة */}
              <div className="min-w-[820px] space-y-2.5">
                {[
                  {
                    label: 'عرض الجرد',
                    view: 'stocktake_view',
                    create: 'stocktake_new',
                    edit: 'stocktake_edit',
                    del: 'stocktake_delete',
                  },
                  {
                    label: 'عرض تحويلات الفروع',
                    view: 'transfers_view',
                    create: 'transfers_new',
                    edit: 'transfers_edit',
                    del: 'transfers_delete',
                  },
                  {
                    label: 'عرض التسويات',
                    view: 'settlements_view',
                    create: 'settlements_new',
                    edit: 'settlements_edit',
                    del: 'settlements_delete',
                  },
                  {
                    label: 'عرض المصروفات',
                    view: 'expenses_view',
                    create: 'expenses_new',
                    edit: 'expenses_edit',
                    del: 'expenses_delete',
                  },
                  {
                    label: 'عرض المقبوضات',
                    view: 'receipts_view',
                    create: 'receipts_new',
                    edit: 'receipts_edit',
                    del: 'receipts_delete',
                  },
                ].map((row) => (
                  <div key={row.view} className="grid grid-cols-12 items-center gap-2">
                    <div className="col-span-2">
                      <PermCheckbox
                        label={row.label}
                        checked={Boolean(gp[row.view])}
                        disabled={isReadOnlyPermissions}
                        onChange={(v) => setGranularFlag(row.view, v)}
                      />
                    </div>
                    <div className="col-span-1">
                      <PermCheckbox
                        label="جديد"
                        checked={Boolean(gp[row.create])}
                        disabled={isReadOnlyPermissions}
                        onChange={(v) => setGranularFlag(row.create, v)}
                      />
                    </div>
                    <div className="col-span-1">
                      <PermCheckbox
                        label="تعديل"
                        checked={Boolean(gp[row.edit])}
                        disabled={isReadOnlyPermissions}
                        danger
                        onChange={(v) => setGranularFlag(row.edit, v)}
                      />
                    </div>
                    <div className="col-span-8">
                      <PermCheckbox
                        label="حذف"
                        checked={Boolean(gp[row.del])}
                        disabled={isReadOnlyPermissions}
                        danger
                        onChange={(v) => setGranularFlag(row.del, v)}
                      />
                    </div>
                  </div>
                ))}

                {/* Treasury transfer */}
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-2">
                    <PermCheckbox
                      label="تحويل من خزينة لأخرى"
                      checked={Boolean(gp.treasury_transfer)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('treasury_transfer', v)}
                    />
                  </div>
                  <div className="col-span-1" />
                  <div className="col-span-1">
                    <PermCheckbox
                      label="تعديل"
                      checked={Boolean(gp.treasury_transfer_edit)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('treasury_transfer_edit', v)}
                    />
                  </div>
                  <div className="col-span-8">
                    <PermCheckbox
                      label="حذف"
                      checked={Boolean(gp.treasury_transfer_delete)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('treasury_transfer_delete', v)}
                    />
                  </div>
                </div>

                {/* Checks / Installments */}
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-3">
                    <PermCheckbox
                      label="متابعة سداد الشيكات والأقساط"
                      checked={Boolean(gp.checks_followup)}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag('checks_followup', v)}
                    />
                  </div>
                  <div className="col-span-9">
                    <PermCheckbox
                      label="إضافة شيك/قسط"
                      checked={Boolean(gp.checks_add)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('checks_add', v)}
                    />
                  </div>
                </div>

                {/* Skip treasury in vouchers with helper explanation */}
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-3">
                    <PermCheckbox
                      label="إلغاء الخزينة في الصرف أو القبض"
                      checked={Boolean(gp.voucher_skip_treasury)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('voucher_skip_treasury', v)}
                    />
                  </div>
                  <div className="col-span-9 text-xs text-slate-400">
                    هذه الصلاحية تسمح بتسجيل صرف أو قبض يؤثر على حساب العميل أو المورد بدون التأثير في الخزينة
                  </div>
                </div>

                {/* Close credit invoices */}
                <div className="grid grid-cols-12 items-center gap-2">
                  <div className="col-span-12">
                    <PermCheckbox
                      label="إغلاق الفواتير الآجلة (إيقاف تنبيهات السداد لها)"
                      checked={Boolean(gp.close_credit_invoices)}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag('close_credit_invoices', v)}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: البضاعة (EXACT SAHL ERP SCREENSHOT LAYOUT) */}
          {activePermTab === 'inventory' && (
            <div className="space-y-3 max-w-4xl text-[13px]">
              <div className="flex flex-wrap items-center gap-x-8 gap-y-2.5 pb-2 border-b border-slate-100">
                <PermCheckbox
                  label="عرض الأصناف"
                  checked={Boolean(gp.products_view)}
                  disabled={isReadOnlyPermissions}
                  onChange={(v) => setGranularFlag('products_view', v)}
                />
                <PermCheckbox
                  label="جديد"
                  checked={Boolean(gp.products_new)}
                  disabled={isReadOnlyPermissions}
                  onChange={(v) => setGranularFlag('products_new', v)}
                />
                <PermCheckbox
                  label="تعديل"
                  checked={Boolean(gp.products_edit)}
                  disabled={isReadOnlyPermissions}
                  danger
                  onChange={(v) => setGranularFlag('products_edit', v)}
                />
                <PermCheckbox
                  label="تعديل الكمية الإفتتاحية"
                  checked={Boolean(gp.products_edit_opening_qty)}
                  disabled={isReadOnlyPermissions}
                  danger
                  onChange={(v) => setGranularFlag('products_edit_opening_qty', v)}
                />
                <PermCheckbox
                  label="حذف"
                  checked={Boolean(gp.products_delete)}
                  disabled={isReadOnlyPermissions}
                  danger
                  onChange={(v) => setGranularFlag('products_delete', v)}
                />
              </div>

              <div className="flex flex-col items-start gap-2.5">
                <PermCheckbox
                  label="تقرير حركة الصنف"
                  checked={Boolean(gp.products_item_movement_report)}
                  disabled={isReadOnlyPermissions}
                  onChange={(v) => setGranularFlag('products_item_movement_report', v)}
                />
                <PermCheckbox
                  label="تقرير بضاعة مخزن"
                  checked={Boolean(gp.products_warehouse_stock_report)}
                  disabled={isReadOnlyPermissions}
                  danger
                  onChange={(v) => setGranularFlag('products_warehouse_stock_report', v)}
                />
                <PermCheckbox
                  label="تقرير حركة مخزن"
                  checked={Boolean(gp.products_warehouse_movement_report)}
                  disabled={isReadOnlyPermissions}
                  onChange={(v) => setGranularFlag('products_warehouse_movement_report', v)}
                />
                <PermCheckbox
                  label="يمكنه معرفة تكلفة الأصناف"
                  checked={Boolean(gp.products_view_cost)}
                  disabled={isReadOnlyPermissions}
                  danger
                  onChange={(v) => setGranularFlag('products_view_cost', v)}
                />
                <PermCheckbox
                  label="يمكنه بيع أو تحويل كميات غير متاحة بالمخزن"
                  checked={Boolean(gp.products_sell_out_of_stock)}
                  disabled={isReadOnlyPermissions}
                  danger
                  onChange={(v) => setGranularFlag('products_sell_out_of_stock', v)}
                />
                <PermCheckbox
                  label="طباعة ملصقات الباركود"
                  checked={Boolean(gp.products_print_barcode)}
                  disabled={isReadOnlyPermissions}
                  danger
                  onChange={(v) => setGranularFlag('products_print_barcode', v)}
                />
              </div>
            </div>
          )}

          {/* TAB 4: الحسابات */}
          {activePermTab === 'accounts' && (
            <div className="space-y-3 max-w-4xl">
              {[
                {
                  label: 'عرض حسابات العملاء والمديونيات',
                  view: 'customers_view',
                  create: 'customers_new',
                  edit: 'customers_edit',
                  del: 'customers_delete',
                },
                {
                  label: 'عرض حسابات الموردين والمستحقات',
                  view: 'suppliers_view',
                  create: 'suppliers_new',
                  edit: 'suppliers_edit',
                  del: 'suppliers_delete',
                },
              ].map((row) => (
                <div
                  key={row.view}
                  className="grid grid-cols-12 items-center gap-2 pb-2.5 border-b border-slate-100 last:border-b-0"
                >
                  <div className="col-span-4">
                    <PermCheckbox
                      label={row.label}
                      checked={Boolean(gp[row.view])}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag(row.view, v)}
                    />
                  </div>
                  <div className="col-span-2">
                    <PermCheckbox
                      label="جديد"
                      checked={Boolean(gp[row.create])}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag(row.create, v)}
                    />
                  </div>
                  <div className="col-span-2">
                    <PermCheckbox
                      label="تعديل"
                      checked={Boolean(gp[row.edit])}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag(row.edit, v)}
                    />
                  </div>
                  <div className="col-span-4">
                    <PermCheckbox
                      label="حذف"
                      checked={Boolean(gp[row.del])}
                      disabled={isReadOnlyPermissions}
                      danger
                      onChange={(v) => setGranularFlag(row.del, v)}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* TAB 5: الخزينة */}
          {activePermTab === 'treasury' && (
            <div className="space-y-3 max-w-3xl">
              <div className="grid grid-cols-2 gap-x-2.5 gap-y-2.5 sm:gap-3.5">
                <PermCheckbox
                  label="عرض أرصدة الخزينة والبنوك"
                  checked={Boolean(gp.treasury_view_balances)}
                  disabled={isReadOnlyPermissions}
                  onChange={(v) => setGranularFlag('treasury_view_balances', v)}
                />
                <PermCheckbox
                  label="عرض الإجماليات المالية والأرباح"
                  checked={Boolean(gp.treasury_view_totals)}
                  disabled={isReadOnlyPermissions}
                  onChange={(v) => setGranularFlag('treasury_view_totals', v)}
                />
                <PermCheckbox
                  label="تحويل من خزينة لأخرى"
                  checked={Boolean(gp.treasury_transfer)}
                  disabled={isReadOnlyPermissions}
                  danger
                  onChange={(v) => setGranularFlag('treasury_transfer', v)}
                />
                <PermCheckbox
                  label="إلغاء الخزينة في الصرف أو القبض"
                  checked={Boolean(gp.voucher_skip_treasury)}
                  disabled={isReadOnlyPermissions}
                  danger
                  onChange={(v) => setGranularFlag('voucher_skip_treasury', v)}
                />
              </div>
            </div>
          )}

          {/* TAB 6: تقارير متقدمة */}
          {activePermTab === 'reports' && (
            <div className="space-y-3 max-w-3xl">
              <div className="grid grid-cols-2 gap-x-2.5 gap-y-2.5 sm:gap-3.5">
                <PermCheckbox
                  label="عرض التقرير اليومي الشامل"
                  checked={Boolean(gp.reports_daily)}
                  disabled={isReadOnlyPermissions}
                  onChange={(v) => setGranularFlag('reports_daily', v)}
                />
                <PermCheckbox
                  label="تقارير سندات الصرف والقبض والحسابات"
                  checked={Boolean(gp.reports_vouchers)}
                  disabled={isReadOnlyPermissions}
                  onChange={(v) => setGranularFlag('reports_vouchers', v)}
                />
                <PermCheckbox
                  label="تقارير الأرباح والخسائر والمبيعات"
                  checked={Boolean(gp.reports_profit_loss)}
                  disabled={isReadOnlyPermissions}
                  danger
                  onChange={(v) => setGranularFlag('reports_profit_loss', v)}
                />
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
