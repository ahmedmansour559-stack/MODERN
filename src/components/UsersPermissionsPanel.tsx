import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Wallet,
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
  formatOMR,
  parseTreasuryOpeningBalances,
  ROLE_LABELS,
  ROLE_PRESET_PERMISSIONS,
  type GranularPermissions,
  type MaintenanceTicket,
  type OrderRecord,
  type StaffInvite,
  type TreasuryAccount,
  type TreasuryTransfer,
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
  transfers?: TreasuryTransfer[];
  onSaveTreasuryOpeningBalances?: (opening: Record<TreasuryAccount, number>) => Promise<void>;
  currentUserId: string;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

type PermTabKey =
  | 'general'
  | 'invoices'
  | 'inventory'
  | 'accounts'
  | 'treasury'
  | 'reports'
  | 'opening_balances';

const PERM_TABS: { key: PermTabKey; label: string }[] = [
  { key: 'general', label: 'صلاحيات عامة' },
  { key: 'invoices', label: 'الفواتير والعروض' },
  { key: 'inventory', label: 'البضاعة والمخزون' },
  { key: 'accounts', label: 'الحسابات' },
  { key: 'treasury', label: 'الخزينة والسندات' },
  { key: 'reports', label: 'التقارير' },
  { key: 'opening_balances', label: 'الأرصدة الافتتاحية' },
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
  'sales_below_price',
  'sales_below_cost',
  'sales_warn_below_stock',
  'sales_warn_below_price',
  'sales_edit_tax',
  'sales_returns',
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
] as const;

const INVENTORY_TAB_KEYS = [
  'products_view',
  'products_new',
  'products_edit',
  'products_delete',
  'products_view_cost',
  'products_sell_out_of_stock',
  'menu_stocktake',
  'stocktake_view',
  'stocktake_edit',
  'menu_shortages',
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
  'receipts_view',
  'receipts_new',
  'receipts_delete',
  'expenses_view',
  'expenses_new',
  'expenses_delete',
  'treasury_view_balances',
  'treasury_transfer',
] as const;

const REPORTS_TAB_KEYS = [
  'menu_reports',
  'reports_daily',
  'reports_profit_loss',
  'reports_categories',
  'reports_item_movement',
  'reports_sales',
  'reports_purchases',
  'reports_expenses',
  'reports_vouchers',
  'reports_quotations',
  'reports_services',
  'reports_accounts',
  'reports_debts',
  'reports_customer_statement',
  'reports_supplier_statement',
  'reports_maintenance',
  'reports_custom',
  'reports_marketing',
] as const;

const GENERAL_OPERATIONS_MENU_KEYS = [
  'menu_tickets',
  'menu_orders',
  'menu_alerts',
  'menu_users',
  'menu_backup',
] as const;

const GENERAL_MENU_KEYS: string[] = GENERAL_MENU_PERMISSIONS.map((m) => m.key);

// Bidirectional sync groups so General menu toggles and sub-tab view flags NEVER conflict
const PERMISSION_SYNC_GROUPS: readonly (readonly string[])[] = [
  ['menu_sales', 'sales_view'],
  ['menu_purchases', 'purchase_view'],
  ['menu_quotations', 'quotes_view'],
  ['menu_products', 'products_view'],
  ['menu_stocktake', 'stocktake_view'],
  ['menu_customers', 'customers_view'],
  ['menu_suppliers', 'suppliers_view'],
  ['menu_receipts', 'receipts_view'],
  ['menu_expenses', 'expenses_view'],
  ['menu_treasury', 'treasury_view_balances'],
  ['menu_daily_report', 'reports_daily'],
];

// Parent view -> child actions: turning OFF parent clears children; turning ON child enables parent
const PERMISSION_SECTION_CHILDREN: Record<string, readonly string[]> = {
  sales_view: [
    'sales_new',
    'sales_edit',
    'sales_delete',
    'sales_edit_price',
    'sales_cash',
    'sales_credit',
    'sales_allow_discount',
    'sales_below_price',
    'sales_below_cost',
    'sales_edit_tax',
    'sales_returns',
    'sales_view_current_profit',
  ],
  quotes_view: ['quotes_new', 'quotes_edit', 'quotes_delete'],
  purchase_view: [
    'purchase_new',
    'purchase_edit',
    'purchase_delete',
    'purchase_cash',
    'purchase_credit',
    'purchase_returns',
    'purchase_edit_tax',
  ],
  products_view: [
    'products_new',
    'products_edit',
    'products_delete',
    'products_view_cost',
    'products_sell_out_of_stock',
  ],
  stocktake_view: ['stocktake_edit'],
  customers_view: ['customers_new', 'customers_edit', 'customers_delete'],
  suppliers_view: ['suppliers_new', 'suppliers_edit', 'suppliers_delete'],
  receipts_view: ['receipts_new', 'receipts_delete'],
  menu_reports: [
    'reports_profit_loss',
    'reports_categories',
    'reports_item_movement',
    'reports_sales',
    'reports_purchases',
    'reports_expenses',
    'reports_vouchers',
    'reports_quotations',
    'reports_services',
    'reports_accounts',
    'reports_debts',
    'reports_customer_statement',
    'reports_supplier_statement',
    'reports_maintenance',
    'reports_custom',
    'reports_marketing',
  ],
  expenses_view: ['expenses_new', 'expenses_delete'],
  treasury_view_balances: ['treasury_transfer'],
};

const CHILD_TO_PARENT_VIEW: Record<string, string> = {};
for (const [parentKey, children] of Object.entries(PERMISSION_SECTION_CHILDREN)) {
  for (const childKey of children) {
    CHILD_TO_PARENT_VIEW[childKey] = parentKey;
  }
}

function applyPermissionConsistency(
  current: GranularPermissions,
  key: string,
  value: boolean,
): GranularPermissions {
  const next: GranularPermissions = { ...current, [key]: value };

  const syncWithGroup = (targetKey: string, val: boolean) => {
    next[targetKey] = val;
    for (const group of PERMISSION_SYNC_GROUPS) {
      if (group.includes(targetKey)) {
        for (const peer of group) {
          next[peer] = val;
        }
      }
    }
  };

  syncWithGroup(key, value);

  // If turning ON a child action, ensure its parent section & menu screen are also enabled
  if (value && CHILD_TO_PARENT_VIEW[key]) {
    syncWithGroup(CHILD_TO_PARENT_VIEW[key], true);
  }

  // Price override hierarchy: sales_below_cost => sales_below_price => sales_edit_price
  if (value && key === 'sales_below_cost') {
    next.sales_below_price = true;
    next.sales_edit_price = true;
  } else if (value && key === 'sales_below_price') {
    next.sales_edit_price = true;
  } else if (!value && key === 'sales_edit_price') {
    next.sales_below_price = false;
    next.sales_below_cost = false;
  } else if (!value && key === 'sales_below_price') {
    next.sales_below_cost = false;
  }

  // Prevent locked-out Sales / Purchase screens when enabling view without cash or credit
  if (value && (key === 'sales_view' || key === 'menu_sales' || key === 'sales_new')) {
    if (!next.sales_cash && !next.sales_credit) {
      next.sales_cash = true;
    }
    if (key === 'sales_view' || key === 'menu_sales') {
      if (next.sales_new === undefined) next.sales_new = true;
    }
  }
  if (value && (key === 'purchase_view' || key === 'menu_purchases' || key === 'purchase_new')) {
    if (!next.purchase_cash && !next.purchase_credit) {
      next.purchase_cash = true;
    }
  }

  // If turning OFF a parent view (or its synced menu key), turn OFF its child actions too
  if (!value) {
    for (const [parentKey, children] of Object.entries(PERMISSION_SECTION_CHILDREN)) {
      const parentGroup =
        PERMISSION_SYNC_GROUPS.find((g) => g.includes(parentKey)) || [parentKey];
      if (parentGroup.includes(key)) {
        for (const child of children) {
          next[child] = false;
        }
      }
    }
  }

  return next;
}

const ALL_GRANULAR_KEYS: string[] = Array.from(
  new Set([
    ...GENERAL_MENU_KEYS,
    ...INVOICE_TAB_KEYS,
    ...INVENTORY_TAB_KEYS,
    ...ACCOUNTS_TAB_KEYS,
    ...TREASURY_TAB_KEYS,
    ...REPORTS_TAB_KEYS,
    'sales_view_profits',
    'treasury_view_totals',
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
    sales_below_price: isFullAdmin || (inv && role === 'manager'),
    sales_below_cost: isFullAdmin,
    sales_warn_below_stock: true,
    sales_warn_below_price: true,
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
    // Reports tab (full granular report controls)
    reports_daily: rep,
    reports_profit_loss: fin,
    reports_categories: fin,
    reports_item_movement: fin || prod,
    reports_sales: fin || inv,
    reports_purchases: fin || sup,
    reports_expenses: fin || acc,
    reports_vouchers: rep || acc || fin,
    reports_quotations: fin || quo,
    reports_services: fin || prod,
    reports_accounts: fin || acc,
    reports_debts: fin || acc,
    reports_customer_statement: fin || acc || inv,
    reports_supplier_statement: fin || sup || acc,
    reports_maintenance: fin || core.manageMaintenance === true,
    reports_custom: fin,
    reports_marketing: fin || acc,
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
  _generalCore: UserPermissions,
  gp: GranularPermissions,
): UserPermissions {
  const anyDelete = ALL_GRANULAR_KEYS.some((k) => k.endsWith('_delete') && gp[k] === true);
  return {
    manageMaintenance: Boolean(gp.menu_tickets),
    manageOrders: Boolean(gp.menu_orders),
    manageTechnicians: Boolean(gp.menu_technicians),
    manageUsers: Boolean(gp.menu_users),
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
        gp.menu_treasury ||
        gp.expenses_view ||
        gp.expenses_new ||
        gp.receipts_view ||
        gp.receipts_new ||
        gp.treasury_transfer ||
        gp.treasury_view_balances ||
        gp.customers_view ||
        gp.customers_new,
    ),
    manageProducts: Boolean(
      gp.menu_products ||
        gp.menu_stocktake ||
        gp.menu_shortages ||
        gp.products_view ||
        gp.products_new ||
        gp.products_edit ||
        gp.stocktake_view ||
        gp.stocktake_edit,
    ),
    viewDailyReport: Boolean(gp.menu_daily_report || gp.reports_daily),
    viewFinancialTotals: Boolean(
      gp.menu_reports ||
        gp.treasury_view_totals ||
        gp.reports_profit_loss ||
        gp.reports_categories ||
        gp.reports_item_movement ||
        gp.reports_sales ||
        gp.reports_purchases ||
        gp.reports_expenses ||
        gp.reports_vouchers ||
        gp.reports_quotations ||
        gp.reports_services ||
        gp.reports_accounts ||
        gp.reports_debts ||
        gp.reports_customer_statement ||
        gp.reports_supplier_statement ||
        gp.reports_maintenance ||
        gp.reports_custom ||
        gp.reports_marketing ||
        gp.sales_view_profits ||
        gp.sales_view_current_profit,
    ),
    deleteRecords: anyDelete,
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
  transfers = [],
  onSaveTreasuryOpeningBalances,
  currentUserId,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [listFilter, setListFilter] = useState<'all' | 'staff' | 'customers'>('all');
  const [activePermTab, setActivePermTab] = useState<PermTabKey>('invoices');

  // Treasury Opening Balances (managed exclusively in Permissions & Administration)
  const treasuryOpening = useMemo(
    () => parseTreasuryOpeningBalances(transfers),
    [transfers],
  );
  const [openCashInput, setOpenCashInput] = useState<string>(() => String(treasuryOpening.cash || 0));
  const [openMuscatInput, setOpenMuscatInput] = useState<string>(() => String(treasuryOpening.bank_muscat || 0));
  const [openOabInput, setOpenOabInput] = useState<string>(() => String(treasuryOpening.oman_arab_bank || 0));
  const [savingTreasuryOpening, setSavingTreasuryOpening] = useState(false);

  useEffect(() => {
    setOpenCashInput(String(treasuryOpening.cash || 0));
    setOpenMuscatInput(String(treasuryOpening.bank_muscat || 0));
    setOpenOabInput(String(treasuryOpening.oman_arab_bank || 0));
  }, [treasuryOpening.cash, treasuryOpening.bank_muscat, treasuryOpening.oman_arab_bank]);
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
      const nextGranular = applyPermissionConsistency(prev.granular, key, value);
      const nextCore = deriveCoreFromGranular(prev.corePerms, nextGranular);
      // Avoid silent conflict: role === 'admin' bypasses granular flags in Firestore rules & app.
      // When restricting any permission on an 'admin' staff user, downgrade role to 'manager' automatically.
      const nextRole = !value && prev.role === 'admin' ? 'manager' : prev.role;
      return { ...prev, role: nextRole, granular: nextGranular, corePerms: nextCore };
    });
  };

  // Keep per-user role permission snapshots so changing a role and switching back restores original custom permissions!
  const roleSnapshotsRef = useRef<
    Record<string, Partial<Record<UserRole, { corePerms: UserPermissions; granular: GranularPermissions }>>>
  >({});

  const handleRolePresetChange = (nextRole: UserRole) => {
    if (isReadOnlyPermissions) return;
    setEditor((prev) => {
      if (prev.role === nextRole) return prev;
      const key = `${prev.mode}:${prev.targetId || 'new'}`;
      if (!roleSnapshotsRef.current[key]) roleSnapshotsRef.current[key] = {};
      // Save current role's custom permissions before leaving it
      roleSnapshotsRef.current[key][prev.role] = {
        corePerms: { ...prev.corePerms },
        granular: { ...prev.granular },
      };

      // Restore previously saved permissions for `nextRole` if user returns to it!
      const restored = roleSnapshotsRef.current[key][nextRole];
      if (restored) {
        return {
          ...prev,
          role: nextRole,
          corePerms: { ...restored.corePerms },
          granular: { ...restored.granular },
        };
      }

      const presetCore = normalizePermissions(ROLE_PRESET_PERMISSIONS[nextRole]);
      const presetGranular = buildGranularFromCore(nextRole, presetCore);
      return {
        ...prev,
        role: nextRole,
        corePerms: presetCore,
        granular: presetGranular,
      };
    });
  };

  const setTabAllFlags = (tab: PermTabKey, checked: boolean) => {
    if (isReadOnlyPermissions) return;
    setEditor((prev) => {
      const keysByTab: Record<PermTabKey, readonly string[]> = {
        general: GENERAL_MENU_KEYS,
        invoices: INVOICE_TAB_KEYS,
        inventory: INVENTORY_TAB_KEYS,
        accounts: ACCOUNTS_TAB_KEYS,
        treasury: TREASURY_TAB_KEYS,
        reports: REPORTS_TAB_KEYS,
        opening_balances: [],
      };
      let nextGranular = { ...prev.granular };
      for (const k of keysByTab[tab]) {
        const nextVal = k === 'menu_users' && isTargetSelf ? true : checked;
        nextGranular = applyPermissionConsistency(nextGranular, k, nextVal);
      }
      const nextCore = deriveCoreFromGranular(prev.corePerms, nextGranular);
      const nextRole = !checked && prev.role === 'admin' ? 'manager' : prev.role;
      return { ...prev, role: nextRole, granular: nextGranular, corePerms: nextCore };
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
    const cleanName = editor.displayName.trim().slice(0, 100);
    const cleanPhone = editor.phone.trim().slice(0, 24);

    if (isTargetOwner) {
      if (cleanName.length < 1) {
        onNotify('يرجى إدخال اسم المالك.', 'warning');
        return;
      }
      setSaving(true);
      try {
        const ownerRef = doc(db, 'users', editor.targetId);
        const ownerSnap = await getDoc(ownerRef);
        const ownerUpdates: Record<string, unknown> = {
          displayName: cleanName,
          phone: cleanPhone,
          approvedSignature: editor.approvedSignature || '',
          updatedAt: serverTimestamp(),
        };
        if (ownerSnap.exists()) {
          await updateDoc(ownerRef, ownerUpdates);
        } else {
          await setDoc(ownerRef, {
            uid: editor.targetId,
            email: editor.email,
            displayName: cleanName,
            phone: cleanPhone,
            role: 'admin',
            permissions: normalizePermissions(ROLE_PRESET_PERMISSIONS.admin),
            approvedSignature: editor.approvedSignature || '',
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        setShowSignPad(false);
        onNotify(
          'تم حفظ بيانات وتوقيع المالك المعتمد بنجاح — سيظهر تلقائياً على الفواتير والعروض والسندات.',
          'success',
        );
      } catch (err) {
        console.error('Owner signature save error:', err);
        onNotify('تعذّر حفظ توقيع المالك، حاول مرة أخرى.', 'error');
      } finally {
        setSaving(false);
      }
      return;
    }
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

    // Helper: if live Firestore rules haven't been updated to Dec-30 yet, retry without granularPermissions/maxDiscountAmount
    let usedLegacyUserRules = false;
    const stripGranularFields = (obj: Record<string, unknown>) => {
      const { granularPermissions: _gp, maxDiscountAmount: _mda, ...rest } = obj;
      return rest;
    };
    const safeWriteUserDoc = async (
      ref: ReturnType<typeof doc>,
      mode: 'update' | 'set',
      data: Record<string, unknown>,
    ) => {
      try {
        if (mode === 'update') await updateDoc(ref, data);
        else await setDoc(ref, data);
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        if (code === 'permission-denied' && ('granularPermissions' in data || 'maxDiscountAmount' in data)) {
          usedLegacyUserRules = true;
          const legacyData = stripGranularFields(data);
          if (mode === 'update') await updateDoc(ref, legacyData);
          else await setDoc(ref, legacyData);
        } else {
          throw err;
        }
      }
    };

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

        await safeWriteUserDoc(doc(db, 'users', editor.targetId), 'update', payload);
        onNotify(
          usedLegacyUserRules
            ? `تم حفظ الصلاحيات الأساسية لـ «${cleanName}» — يُنصح بنشر أحدث firestore.rules في Firebase لتفعيل الصلاحيات التفصيلية.`
            : `تم حفظ بيانات وصلاحيات «${cleanName}» بنجاح.`,
          usedLegacyUserRules ? 'warning' : 'success',
        );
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
            const userData: Record<string, unknown> = {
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
              await safeWriteUserDoc(userRef, 'update', userData);
            } else {
              await safeWriteUserDoc(userRef, 'set', {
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
            onNotify(
              usedLegacyUserRules
                ? `تم تفعيل حساب «${cleanName}» وحفظ صلاحياته الأساسية (حدّث firestore.rules في Firebase للصلاحيات التفصيلية).`
                : `تم تفعيل حساب «${cleanName}» بكلمة السر وحفظ جميع صلاحياته.`,
              usedLegacyUserRules ? 'warning' : 'success',
            );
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

        await safeWriteUserDoc(doc(db, 'staff_invites', editor.targetId), 'update', {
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
        onNotify(
          usedLegacyUserRules
            ? `تم حفظ الدعوة الأساسية لـ «${cleanName}» (حدّث firestore.rules في Firebase للصلاحيات التفصيلية).`
            : `تم حفظ تعديلات الدعوة «${cleanName}» بنجاح.`,
          usedLegacyUserRules ? 'warning' : 'success',
        );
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
            await safeWriteUserDoc(inviteRef, 'update', {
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
            await safeWriteUserDoc(inviteRef, 'set', {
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
          await safeWriteUserDoc(doc(db, 'users', existingUser.id), 'update', {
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
          onNotify(
            usedLegacyUserRules
              ? `تم تحديث الصلاحيات الأساسية لـ «${cleanName}» (حدّث firestore.rules في Firebase للصلاحيات التفصيلية).`
              : `تم تحديث صلاحيات «${cleanName}» وتفعيلها فوراً.`,
            usedLegacyUserRules ? 'warning' : 'success',
          );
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
            const payload: Record<string, unknown> = {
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
              await safeWriteUserDoc(userRef, 'update', payload);
            } else {
              await safeWriteUserDoc(userRef, 'set', {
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

  const ownerProfileRecord = useMemo(
    () =>
      users.find((u) => u.id === currentUserId && isOwnerEmail(u.email)) ||
      users.find((u) => isOwnerEmail(u.email)) ||
      null,
    [users, currentUserId],
  );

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
          <div className="flex items-center gap-1">
            {ownerProfileRecord && (
              <button
                type="button"
                onClick={() => {
                  setEditor(createEditorFromUser(ownerProfileRecord));
                  setActivePermTab('general');
                  setShowSignPad(true);
                }}
                title="إضافة أو تعديل توقيع المالك المعتمد"
                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
              >
                <PenLine className="h-3.5 w-3.5 text-amber-700" />
                توقيع المالك
              </button>
            )}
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
              disabled={saving}
              onClick={handleSave}
              className="inline-flex items-center justify-center gap-1.5 rounded bg-[#f4c63d] hover:bg-[#e5b72e] active:bg-[#d8aa22] px-6 py-2 text-sm font-extrabold text-slate-900 shadow-xs transition disabled:opacity-50 min-w-[110px]"
            >
              <Check className="h-4 w-4 text-sky-700 stroke-[3]" />
              {saving ? 'جارٍ الحفظ...' : isTargetOwner ? 'حفظ التوقيع' : 'حفظ'}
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
          {/* TAB 1: صلاحيات عامة (الشاشات الأساسية + اختصار الأقسام + الطباعة والتوقيع) */}
          {activePermTab === 'general' && (
            <div className="space-y-4 max-w-5xl">
              {/* Group A: شاشات التشغيل والإدارة */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2.5">
                <p className="text-xs font-extrabold text-emerald-800">
                  شاشات التشغيل والمتابعة والإدارة:
                </p>
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-x-2.5 gap-y-2.5">
                  {GENERAL_MENU_PERMISSIONS.filter((m) =>
                    (GENERAL_OPERATIONS_MENU_KEYS as readonly string[]).includes(m.key),
                  ).map((menuItem) => {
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
                        onChange={(v) => setGranularFlag(menuItem.key, v)}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Group B: اختصار فتح شاشات الفواتير والمخزون والمحاسبة (متزامنة تلقائياً مع التبويبات) */}
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <p className="text-xs font-extrabold text-slate-800">
                    اختصار فتح الأقسام الرئيسية:
                  </p>
                  <span className="text-[10.5px] text-slate-500">
                    تتزامن تلقائياً مع التبويبات الأخرى بدون أي تعارض
                  </span>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-x-2.5 gap-y-2.5">
                  {GENERAL_MENU_PERMISSIONS.filter(
                    (m) => !(GENERAL_OPERATIONS_MENU_KEYS as readonly string[]).includes(m.key),
                  ).map((menuItem) => (
                    <PermCheckbox
                      key={menuItem.key}
                      label={menuItem.label}
                      checked={Boolean(gp[menuItem.key])}
                      disabled={isReadOnlyPermissions}
                      onChange={(v) => setGranularFlag(menuItem.key, v)}
                    />
                  ))}
                </div>
              </div>

              {/* Print Limit */}
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5">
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
                  className="w-24 rounded-[4px] border border-slate-300 bg-white px-2.5 py-1 text-center text-sm font-bold text-slate-900 focus:border-emerald-500 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              {/* Approved Digital Signature (enabled for both Staff AND Owner!) */}
              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <PenLine className="h-4 w-4 text-emerald-600" />
                    {isTargetOwner
                      ? 'توقيع المالك الإلكتروني المعتمد (يظهر تلقائياً على جميع الفواتير والعروض والسندات)'
                      : 'التوقيع الإلكتروني المعتمد (يظهر تلقائياً على الفواتير وإيصالات الصيانة)'}
                  </span>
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
                          : isTargetOwner
                            ? 'إضافة توقيع المالك'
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

                {showSignPad && (
                  <div className="max-w-md">
                    <SignaturePadBox
                      title={isTargetOwner ? 'توقيع المالك المعتمد' : 'التوقيع الإلكتروني المعتمد'}
                      nameLabel="اسم صاحب التوقيع"
                      signerName={editor.displayName}
                      onSignerNameChange={(val) =>
                        setEditor((prev) => ({ ...prev, displayName: val }))
                      }
                      accent="emerald"
                      submitLabel={isTargetOwner ? 'اعتماد وحفظ توقيع المالك' : 'اعتماد التوقيع في النموذج'}
                      onSignatureChange={(dataUrl) =>
                        setEditor((prev) => ({ ...prev, approvedSignature: dataUrl }))
                      }
                      onSave={async (payload) => {
                        setEditor((prev) => ({
                          ...prev,
                          approvedSignature: payload.signatureDataUrl,
                        }));
                        setShowSignPad(false);
                        if (isTargetOwner) {
                          setSaving(true);
                          try {
                            const ownerRef = doc(db, 'users', editor.targetId);
                            const ownerSnap = await getDoc(ownerRef);
                            const cleanName = (payload.signedName || editor.displayName || 'المالك').trim().slice(0, 100);
                            const cleanPhone = editor.phone.trim().slice(0, 24);
                            if (ownerSnap.exists()) {
                              await updateDoc(ownerRef, {
                                displayName: cleanName,
                                phone: cleanPhone,
                                approvedSignature: payload.signatureDataUrl,
                                updatedAt: serverTimestamp(),
                              });
                            } else {
                              await setDoc(ownerRef, {
                                uid: editor.targetId,
                                email: editor.email,
                                displayName: cleanName,
                                phone: cleanPhone,
                                role: 'admin',
                                permissions: normalizePermissions(ROLE_PRESET_PERMISSIONS.admin),
                                approvedSignature: payload.signatureDataUrl,
                                active: true,
                                createdAt: serverTimestamp(),
                                updatedAt: serverTimestamp(),
                              });
                            }
                            onNotify('تم حفظ توقيع المالك المعتمد بنجاح.', 'success');
                          } catch (err) {
                            console.error('Owner quick signature save error:', err);
                            onNotify('تعذّر حفظ توقيع المالك، اضغط زر حفظ في الأعلى لإعادة المحاولة.', 'error');
                          } finally {
                            setSaving(false);
                          }
                        }
                      }}
                      onCancel={() => setShowSignPad(false)}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: الفواتير والعروض (ملخّصة ومنسقة ببطاقات متجاوبة بدون تمرير أفقي أو تعارض) */}
          {activePermTab === 'invoices' && (
            <div className="space-y-3.5 max-w-5xl">
              {/* Card 1: فواتير المبيعات */}
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/25 p-3 space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-emerald-200/60">
                  <span className="text-xs font-extrabold text-emerald-900">فواتير المبيعات</span>
                  <PermCheckbox
                    label="فتح شاشة المبيعات"
                    checked={Boolean(gp.sales_view)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('sales_view', v)}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  <PermCheckbox label="فاتورة جديدة" checked={Boolean(gp.sales_new)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('sales_new', v)} />
                  <PermCheckbox label="تعديل الفاتورة" checked={Boolean(gp.sales_edit)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('sales_edit', v)} />
                  <PermCheckbox label="حذف الفاتورة" checked={Boolean(gp.sales_delete)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('sales_delete', v)} />
                  <PermCheckbox label="مرتجعات المبيعات" checked={Boolean(gp.sales_returns)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('sales_returns', v)} />
                  <PermCheckbox label="البيع نقدي / بنكي" checked={Boolean(gp.sales_cash)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('sales_cash', v)} />
                  <PermCheckbox label="البيع آجل" checked={Boolean(gp.sales_credit)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('sales_credit', v)} />
                  <PermCheckbox label="تعديل أسعار البيع" checked={Boolean(gp.sales_edit_price)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('sales_edit_price', v)} />
                  <PermCheckbox label="تعديل الضريبة" checked={Boolean(gp.sales_edit_tax)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('sales_edit_tax', v)} />
                  <PermCheckbox label="البيع بأقل من سعر البيع (بتأكيد)" checked={Boolean(gp.sales_below_price)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('sales_below_price', v)} />
                  <PermCheckbox label="البيع بأقل من سعر الشراء (بتأكيد)" checked={Boolean(gp.sales_below_cost)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('sales_below_cost', v)} />
                  <PermCheckbox label="تحذير عند البيع بأقل من كمية المخزون" checked={gp.sales_warn_below_stock !== false} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('sales_warn_below_stock', v)} />
                  <PermCheckbox label="تحذير عند البيع بأقل من السعر/التكلفة" checked={gp.sales_warn_below_price !== false} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('sales_warn_below_price', v)} />
                  <PermCheckbox label="عرض ربح الفاتورة" checked={Boolean(gp.sales_view_current_profit)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('sales_view_current_profit', v)} />
                </div>

                {/* Discount Limit Strip */}
                <div className="pt-2 border-t border-emerald-200/60 flex flex-wrap items-center gap-3">
                  <PermCheckbox
                    label="السماح بالخصم"
                    checked={Boolean(gp.sales_allow_discount)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('sales_allow_discount', v)}
                  />
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-600">أعلى نسبة % (0=مفتوح)</span>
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
                      className="w-16 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-center text-xs font-bold text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-600">أعلى قيمة (0=مفتوح)</span>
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
                      className="w-20 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-center text-xs font-bold text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                    />
                    <span className="text-[11px] text-slate-500">ر.ع</span>
                  </div>
                </div>
              </div>

              {/* Card 2: عروض الأسعار */}
              <div className="rounded-xl border border-sky-200/80 bg-sky-50/25 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-sky-200/60">
                  <span className="text-xs font-extrabold text-sky-900">عروض الأسعار</span>
                  <PermCheckbox
                    label="فتح عروض الأسعار"
                    checked={Boolean(gp.quotes_view)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('quotes_view', v)}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <PermCheckbox label="عرض سعر جديد" checked={Boolean(gp.quotes_new)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('quotes_new', v)} />
                  <PermCheckbox label="تعديل عرض السعر" checked={Boolean(gp.quotes_edit)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('quotes_edit', v)} />
                  <PermCheckbox label="حذف عرض السعر" checked={Boolean(gp.quotes_delete)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('quotes_delete', v)} />
                </div>
              </div>

              {/* Card 3: فواتير المشتريات */}
              <div className="rounded-xl border border-rose-200/80 bg-rose-50/25 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-rose-200/60">
                  <span className="text-xs font-extrabold text-rose-900">فواتير المشتريات</span>
                  <PermCheckbox
                    label="فتح شاشة المشتريات"
                    checked={Boolean(gp.purchase_view)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('purchase_view', v)}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  <PermCheckbox label="فاتورة شراء جديدة" checked={Boolean(gp.purchase_new)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('purchase_new', v)} />
                  <PermCheckbox label="تعديل المشتريات" checked={Boolean(gp.purchase_edit)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('purchase_edit', v)} />
                  <PermCheckbox label="حذف المشتريات" checked={Boolean(gp.purchase_delete)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('purchase_delete', v)} />
                  <PermCheckbox label="مرتجعات المشتريات" checked={Boolean(gp.purchase_returns)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('purchase_returns', v)} />
                  <PermCheckbox label="الشراء نقدي / بنكي" checked={Boolean(gp.purchase_cash)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('purchase_cash', v)} />
                  <PermCheckbox label="الشراء آجل" checked={Boolean(gp.purchase_credit)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('purchase_credit', v)} />
                  <PermCheckbox label="تعديل الضريبة" checked={Boolean(gp.purchase_edit_tax)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('purchase_edit_tax', v)} />
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: البضاعة والمخزون (فقط الصلاحيات الفعلية المطبّقة في النظام) */}
          {activePermTab === 'inventory' && (
            <div className="space-y-3.5 max-w-4xl">
              <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                  <span className="text-xs font-extrabold text-slate-900">الأصناف والأسعار</span>
                  <PermCheckbox
                    label="عرض البضاعة والأصناف"
                    checked={Boolean(gp.products_view)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('products_view', v)}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <PermCheckbox label="إضافة صنف جديد" checked={Boolean(gp.products_new)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('products_new', v)} />
                  <PermCheckbox label="تعديل الأصناف" checked={Boolean(gp.products_edit)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('products_edit', v)} />
                  <PermCheckbox label="حذف الأصناف" checked={Boolean(gp.products_delete)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('products_delete', v)} />
                  <PermCheckbox label="معرفة سعر التكلفة" checked={Boolean(gp.products_view_cost)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('products_view_cost', v)} />
                  <PermCheckbox label="البيع بكمية أكبر من المخزن (بتأكيد)" checked={Boolean(gp.products_sell_out_of_stock)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('products_sell_out_of_stock', v)} />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
                <p className="text-xs font-extrabold text-slate-900 pb-2 border-b border-slate-100">
                  الجرد المخزني والنواقص
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <PermCheckbox label="فتح الجرد المخزني" checked={Boolean(gp.stocktake_view)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('stocktake_view', v)} />
                  <PermCheckbox label="تعديل الكميات والجرد" checked={Boolean(gp.stocktake_edit)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('stocktake_edit', v)} />
                  <PermCheckbox label="شاشة النواقص اليدوية" checked={Boolean(gp.menu_shortages)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('menu_shortages', v)} />
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: الحسابات (العملاء والموردين ببطاقتين واضحتين على الهاتف) */}
          {activePermTab === 'accounts' && (
            <div className="space-y-3.5 max-w-4xl">
              <div className="rounded-xl border border-sky-200/80 bg-sky-50/25 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-sky-200/60">
                  <span className="text-xs font-extrabold text-sky-900">حسابات العملاء والمديونيات</span>
                  <PermCheckbox
                    label="عرض العملاء"
                    checked={Boolean(gp.customers_view)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('customers_view', v)}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <PermCheckbox label="إضافة عميل" checked={Boolean(gp.customers_new)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('customers_new', v)} />
                  <PermCheckbox label="تعديل بيانات العميل" checked={Boolean(gp.customers_edit)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('customers_edit', v)} />
                  <PermCheckbox label="حذف عميل" checked={Boolean(gp.customers_delete)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('customers_delete', v)} />
                </div>
              </div>

              <div className="rounded-xl border border-amber-200/80 bg-amber-50/25 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-amber-200/60">
                  <span className="text-xs font-extrabold text-amber-900">حسابات الموردين والمستحقات</span>
                  <PermCheckbox
                    label="عرض الموردين"
                    checked={Boolean(gp.suppliers_view)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('suppliers_view', v)}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <PermCheckbox label="إضافة مورد" checked={Boolean(gp.suppliers_new)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('suppliers_new', v)} />
                  <PermCheckbox label="تعديل بيانات المورد" checked={Boolean(gp.suppliers_edit)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('suppliers_edit', v)} />
                  <PermCheckbox label="حذف مورد" checked={Boolean(gp.suppliers_delete)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('suppliers_delete', v)} />
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: الخزينة والسندات (تجميع سندات القبض والصرف والتحويلات بدون تكرار) */}
          {activePermTab === 'treasury' && (
            <div className="space-y-3.5 max-w-4xl">
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/25 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-emerald-200/60">
                  <span className="text-xs font-extrabold text-emerald-900">سندات القبض (تحصيل العملاء)</span>
                  <PermCheckbox
                    label="عرض سندات القبض"
                    checked={Boolean(gp.receipts_view)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('receipts_view', v)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <PermCheckbox label="تسجيل سند قبض جديد" checked={Boolean(gp.receipts_new)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('receipts_new', v)} />
                  <PermCheckbox label="حذف سند قبض" checked={Boolean(gp.receipts_delete)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('receipts_delete', v)} />
                </div>
              </div>

              <div className="rounded-xl border border-rose-200/80 bg-rose-50/25 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-rose-200/60">
                  <span className="text-xs font-extrabold text-rose-900">سندات الصرف والمصروفات</span>
                  <PermCheckbox
                    label="عرض سندات الصرف"
                    checked={Boolean(gp.expenses_view)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('expenses_view', v)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <PermCheckbox label="تسجيل سند صرف / سداد مورد" checked={Boolean(gp.expenses_new)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('expenses_new', v)} />
                  <PermCheckbox label="حذف سند صرف" checked={Boolean(gp.expenses_delete)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('expenses_delete', v)} />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2.5">
                <p className="text-xs font-extrabold text-slate-900 pb-2 border-b border-slate-200/80">
                  الخزينة والبنوك
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <PermCheckbox label="عرض أرصدة الخزينة والبنوك" checked={Boolean(gp.treasury_view_balances)} disabled={isReadOnlyPermissions} onChange={(v) => setGranularFlag('treasury_view_balances', v)} />
                  <PermCheckbox label="التحويل بين الخزينة والبنوك" checked={Boolean(gp.treasury_transfer)} disabled={isReadOnlyPermissions} danger onChange={(v) => setGranularFlag('treasury_transfer', v)} />
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: التقارير (كامل تفاصيل شاشة التقارير واليومية) */}
          {activePermTab === 'reports' && (
            <div className="space-y-3 max-w-4xl">
              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 space-y-2.5">
                <p className="text-xs font-extrabold text-slate-900 pb-2 border-b border-slate-200/80">
                  الوصول الرئيسي واليومية والأرباح
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <PermCheckbox
                    label="فتح شاشة التقارير"
                    checked={Boolean(gp.menu_reports)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('menu_reports', v)}
                  />
                  <PermCheckbox
                    label="التقرير اليومي الشامل (اليومية)"
                    checked={Boolean(gp.reports_daily)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_daily', v)}
                  />
                  <PermCheckbox
                    label="الأرباح والخسائر"
                    checked={Boolean(gp.reports_profit_loss)}
                    disabled={isReadOnlyPermissions}
                    danger
                    onChange={(v) => setGranularFlag('reports_profit_loss', v)}
                  />
                  <PermCheckbox
                    label="أرباح التصنيفات"
                    checked={Boolean(gp.reports_categories)}
                    disabled={isReadOnlyPermissions}
                    danger
                    onChange={(v) => setGranularFlag('reports_categories', v)}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-sky-200/80 bg-sky-50/30 p-3 space-y-2.5">
                <p className="text-xs font-extrabold text-sky-950 pb-2 border-b border-sky-200/70">
                  تفاصيل شاشة التقارير (اختر التقارير المسموح عرضها للموظف)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  <PermCheckbox
                    label="تقرير حركة الأصناف"
                    checked={Boolean(gp.reports_item_movement)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_item_movement', v)}
                  />
                  <PermCheckbox
                    label="تقرير المبيعات"
                    checked={Boolean(gp.reports_sales)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_sales', v)}
                  />
                  <PermCheckbox
                    label="تقرير المشتريات"
                    checked={Boolean(gp.reports_purchases)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_purchases', v)}
                  />
                  <PermCheckbox
                    label="تقرير المصروفات"
                    checked={Boolean(gp.reports_expenses)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_expenses', v)}
                  />
                  <PermCheckbox
                    label="تقرير السندات والمقبوضات"
                    checked={Boolean(gp.reports_vouchers)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_vouchers', v)}
                  />
                  <PermCheckbox
                    label="تقرير عروض الأسعار"
                    checked={Boolean(gp.reports_quotations)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_quotations', v)}
                  />
                  <PermCheckbox
                    label="تقرير الخدمات"
                    checked={Boolean(gp.reports_services)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_services', v)}
                  />
                  <PermCheckbox
                    label="تقرير الحسابات والخزينة"
                    checked={Boolean(gp.reports_accounts)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_accounts', v)}
                  />
                  <PermCheckbox
                    label="تقرير المديونيات والديون"
                    checked={Boolean(gp.reports_debts)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_debts', v)}
                  />
                  <PermCheckbox
                    label="كشف حساب عميل"
                    checked={Boolean(gp.reports_customer_statement)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_customer_statement', v)}
                  />
                  <PermCheckbox
                    label="كشف حساب مورد"
                    checked={Boolean(gp.reports_supplier_statement)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_supplier_statement', v)}
                  />
                  <PermCheckbox
                    label="تقرير الصيانة"
                    checked={Boolean(gp.reports_maintenance)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_maintenance', v)}
                  />
                  <PermCheckbox
                    label="التقرير المخصص"
                    checked={Boolean(gp.reports_custom)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_custom', v)}
                  />
                  <PermCheckbox
                    label="تقرير العملاء"
                    checked={Boolean(gp.reports_marketing)}
                    disabled={isReadOnlyPermissions}
                    onChange={(v) => setGranularFlag('reports_marketing', v)}
                  />
                </div>
              </div>
            </div>
          )}
          {/* TAB 7: الأرصدة الافتتاحية للخزائن والبنوك (إعداد المالك والإدارة فقط) */}
          {activePermTab === 'opening_balances' && (
            <div className="space-y-3.5 max-w-3xl">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!onSaveTreasuryOpeningBalances) {
                    onNotify('وظيفة حفظ الأرصدة الافتتاحية غير متاحة حالياً.', 'warning');
                    return;
                  }
                  setSavingTreasuryOpening(true);
                  try {
                    await onSaveTreasuryOpeningBalances({
                      cash: Number(openCashInput) || 0,
                      bank_muscat: Number(openMuscatInput) || 0,
                      oman_arab_bank: Number(openOabInput) || 0,
                    });
                  } finally {
                    setSavingTreasuryOpening(false);
                  }
                }}
                className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-emerald-200/70">
                  <div className="flex items-center gap-2">
                    <Wallet className="h-4 w-4 text-emerald-700" />
                    <span className="text-xs sm:text-sm font-extrabold text-emerald-950">
                      الأرصدة الافتتاحية للخزائن والبنوك (ر.ع.)
                    </span>
                  </div>
                  <span className="text-[11px] font-bold text-emerald-800 tabular-nums">
                    إجمالي الافتتاحي:{' '}
                    {formatOMR(
                      (Number(openCashInput) || 0) +
                        (Number(openMuscatInput) || 0) +
                        (Number(openOabInput) || 0),
                    )}
                  </span>
                </div>
                <p className="text-[11.5px] text-slate-600 leading-relaxed">
                  هذه الأرصدة مخصصة للمالك والإدارة فقط وتُضاف تلقائياً إلى صافي حركة كل خزينة وحساب بنكي في جميع شاشات الخزينة والتقارير.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-extrabold text-emerald-900">
                      افتتاحي الخزينة (كاش)
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      dir="ltr"
                      value={openCashInput}
                      onChange={(e) => setOpenCashInput(e.target.value)}
                      className="w-full rounded-xl border border-emerald-300 bg-white px-3 py-2 text-center text-sm font-extrabold text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-extrabold text-rose-900">
                      افتتاحي بنك مسقط
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      dir="ltr"
                      value={openMuscatInput}
                      onChange={(e) => setOpenMuscatInput(e.target.value)}
                      className="w-full rounded-xl border border-rose-300 bg-white px-3 py-2 text-center text-sm font-extrabold text-slate-900 tabular-nums focus:border-rose-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-extrabold text-sky-900">
                      افتتاحي بنك عمان العربي
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      dir="ltr"
                      value={openOabInput}
                      onChange={(e) => setOpenOabInput(e.target.value)}
                      className="w-full rounded-xl border border-sky-300 bg-white px-3 py-2 text-center text-sm font-extrabold text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={savingTreasuryOpening}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-extrabold text-white hover:bg-emerald-800 disabled:opacity-50 shadow-xs"
                  >
                    <Check className="h-4 w-4" />
                    {savingTreasuryOpening ? 'جاري الحفظ...' : 'حفظ الأرصدة الافتتاحية'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
