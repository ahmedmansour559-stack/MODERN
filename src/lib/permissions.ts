import type { GranularPermissions, UserPermissions, UserProfile } from '../types';

export interface GeneralMenuPermissionDef {
  key: string;
  label: string;
  tabId: string;
  coreFallback: keyof UserPermissions | 'always_staff';
}

export const GENERAL_MENU_PERMISSIONS: GeneralMenuPermissionDef[] = [
  { key: 'menu_sales', label: 'المبيعات (فواتير البيع ومرتجعاتها)', tabId: 'sales', coreFallback: 'manageInvoices' },
  { key: 'menu_purchases', label: 'المشتريات (فواتير الشراء ومرتجعاتها)', tabId: 'purchases', coreFallback: 'manageInvoices' },
  { key: 'menu_quotations', label: 'عروض الأسعار', tabId: 'quotations', coreFallback: 'manageQuotations' },
  { key: 'menu_receipts', label: 'سند قبض', tabId: 'receipts', coreFallback: 'manageAccounting' },
  { key: 'menu_expenses', label: 'سند صرف', tabId: 'expenses', coreFallback: 'manageAccounting' },
  { key: 'menu_products', label: 'البضاعة والأصناف', tabId: 'products', coreFallback: 'manageProducts' },
  { key: 'menu_customers', label: 'العملاء', tabId: 'customers_dir', coreFallback: 'manageAccounting' },
  { key: 'menu_suppliers', label: 'الموردون', tabId: 'suppliers_dir', coreFallback: 'manageSuppliers' },
  { key: 'menu_treasury', label: 'الخزينة والتحويلات', tabId: 'treasury', coreFallback: 'manageAccounting' },
  { key: 'menu_stocktake', label: 'الجرد المخزني', tabId: 'stocktake', coreFallback: 'manageProducts' },
  { key: 'menu_shortages', label: 'النواقص اليدوية', tabId: 'shortages', coreFallback: 'manageProducts' },
  { key: 'menu_tickets', label: 'متابعة الصيانة', tabId: 'tickets', coreFallback: 'manageMaintenance' },
  { key: 'menu_orders', label: 'متابعة المتجر والطلبات', tabId: 'orders', coreFallback: 'manageOrders' },
  { key: 'menu_technicians', label: 'الفنيين', tabId: 'technicians', coreFallback: 'manageTechnicians' },
  { key: 'menu_daily_report', label: 'تقرير اليومية', tabId: 'daily_report', coreFallback: 'viewDailyReport' },
  { key: 'menu_reports', label: 'التقارير', tabId: 'reports', coreFallback: 'viewFinancialTotals' },
  { key: 'menu_alerts', label: 'التنبيهات', tabId: 'alerts', coreFallback: 'always_staff' },
  { key: 'menu_feedback', label: 'آراء العملاء', tabId: 'feedback', coreFallback: 'manageUsers' },
  { key: 'menu_users', label: 'الصلاحيات والمستخدمين', tabId: 'users', coreFallback: 'manageUsers' },
  { key: 'menu_backup', label: 'النسخ الاحتياطي', tabId: 'backup', coreFallback: 'manageUsers' },
];

/**
 * Evaluates a granular Sahl permission key for the active user.
 * - Owner admins or users with role === 'admin' always have full access.
 * - If the user has an explicit boolean stored under `granularPermissions[key]`, honor it strictly.
 * - Otherwise, fall back to `fallback` (typically derived from coarse `UserPermissions` for backward compatibility).
 */
export function hasGranularPerm(
  profile: UserProfile | null | undefined,
  isOwnerAdmin: boolean,
  key: string,
  fallback = false,
): boolean {
  if (isOwnerAdmin) return true;
  if (!profile || !profile.active) return false;
  if (profile.role === 'admin') return true;
  const gp: GranularPermissions | undefined = profile.granularPermissions;
  if (gp && typeof gp[key] === 'boolean') {
    return gp[key];
  }
  return fallback;
}

/**
 * Checks whether a staff user is allowed to see and open a specific menu screen.
 */
export function hasMenuPerm(
  profile: UserProfile | null | undefined,
  isOwnerAdmin: boolean,
  menuKey: string,
  fallback: boolean,
): boolean {
  return hasGranularPerm(profile, isOwnerAdmin, menuKey, fallback);
}
