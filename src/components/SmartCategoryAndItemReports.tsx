import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  FileSpreadsheet,
  Layers,
  Package,
  RefreshCw,
  Search,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import { exportTableToExcel } from '../lib/excelUtils';
import { smartMatch } from '../lib/smartSearch';
import { isTimestampInWindow, tsToLocalYmd, type ResolvedDateWindow } from '../lib/reportDateUtils';
import { SearchableEntitySelect, type EntityOption } from './SearchableEntitySelect';
import {
  CATEGORY_LABELS,
  formatOMR,
  formatShortDate,
  isServiceProduct,
  type Invoice,
  type MaintenanceTicket,
  type Product,
  type PurchaseRecord,
  type ReturnRecord,
  type StoreCategory,
  type ToastTone,
} from '../types';

function inferCategorySlug(
  itemName: string,
  linkedProduct?: Product,
): string {
  if (linkedProduct) {
    if (isServiceProduct(linkedProduct)) return 'services';
    if (linkedProduct.category) return linkedProduct.category;
  }
  if (isServiceProduct({ name: itemName, description: itemName })) return 'services';
  const t = itemName.toLowerCase();
  if (/laptop|لابتوب|لاب\s*توب|dell\s*(?:latitude|inspiron|vostro|xps)|hp\s*(?:elitebook|probook|pavilion|envy)|lenovo\s*(?:thinkpad|ideapad)|macbook|asus|acer/.test(t)) {
    return 'laptops';
  }
  if (/cartridge|toner|ink|حبر|أحبار|احبار|تونر|خرطوش|خزان\s*حبر|maintenance\s*(?:box|cartridge|tank)/.test(t)) {
    return 'inks';
  }
  if (/printer|scanner|طابع|اسكانر|سكانر|epson|canon\s*(?:pixma|lbp|mf)|hp\s*laserjet|brother/.test(t)) {
    return 'printers';
  }
  if (/camera|cctv|dvr|nvr|xvr|hikvision|dahua|ezviz|كاميرا|كاميرات|مراقب/.test(t)) {
    return 'security';
  }
  if (/router|switch|modem|access\s*point|wifi|tp-link|mikrotik|utp|cat6|راوتر|سويتش|شبك/.test(t)) {
    return 'networking';
  }
  if (/monitor|screen|شاش|شاشات/.test(t)) {
    return 'monitors';
  }
  if (/desktop|pc|all\s*in\s*one|مكتبي|كمبيوتر|تجميع/.test(t)) {
    return 'desktops';
  }
  if (/ssd|hdd|nvme|ram|memory|battery|charger|adapter|هارد|رام|بطاري|شاحن|معالج|قطع/.test(t)) {
    return 'components';
  }
  return 'accessories';
}

function getCategoryDisplayName(slug: string, customCategories: StoreCategory[]): string {
  if (slug === 'services') return 'الخدمات والصيانة';
  if (CATEGORY_LABELS[slug]) return CATEGORY_LABELS[slug];
  const custom = customCategories.find((c) => c.slug === slug);
  if (custom) return custom.label;
  return 'أصناف متنوعة';
}

/* ============================================================================
 * 1. SMART CATEGORY PROFITS REPORT (تقرير أرباح التصنيفات الذكي)
 * ========================================================================== */
interface CategoryProfitsReportProps {
  invoices: Invoice[];
  products: Product[];
  customCategories?: StoreCategory[];
  dateWindow: ResolvedDateWindow;
  onNotify: (msg: string, tone?: ToastTone) => void;
}

export const CategoryProfitsReport: React.FC<CategoryProfitsReportProps> = ({
  invoices,
  products,
  customCategories = [],
  dateWindow,
  onNotify,
}) => {
  const [sortBy, setSortBy] = useState<'profit' | 'sales' | 'margin' | 'qty'>('profit');
  const [expandedCat, setExpandedCat] = useState<string | null>(null);
  const [staffFilter, setStaffFilter] = useState('all');

  const productById = useMemo(() => {
    const m = new Map<string, Product>();
    products.forEach((p) => m.set(p.id, p));
    return m;
  }, [products]);

  const productByName = useMemo(() => {
    const m = new Map<string, Product>();
    products.forEach((p) => m.set(p.name.trim().toLowerCase(), p));
    return m;
  }, [products]);

  const staffOptions = useMemo(() => {
    const set = new Set<string>();
    invoices.forEach((inv) => {
      const s = (inv.staffSignedName || inv.createdByName || '').trim();
      if (s) set.add(s);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [invoices]);

  const categoryData = useMemo(() => {
    type CatLine = {
      itemName: string;
      qty: number;
      sales: number;
      cost: number;
      profit: number;
    };
    type CatSummary = {
      slug: string;
      label: string;
      invoiceIds: Set<string>;
      qty: number;
      sales: number;
      cost: number;
      profit: number;
      marginPct: number;
      itemsMap: Map<string, CatLine>;
    };

    const map = new Map<string, CatSummary>();

    const periodInvoices = invoices.filter((inv) => {
      if (!isTimestampInWindow(inv.createdAt, dateWindow.fromStr, dateWindow.toStr)) return false;
      if (staffFilter !== 'all') {
        const s = (inv.staffSignedName || inv.createdByName || '').trim();
        if (s !== staffFilter) return false;
      }
      return true;
    });

    periodInvoices.forEach((inv) => {
      const rawItems = inv.items || [];
      const grossLinesSum = rawItems.reduce(
        (s, it) => s + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0),
        0,
      );
      const netInvoiceSale = Math.max(
        0,
        (Number(inv.totalAmount) || 0) - (Number(inv.taxAmount) || 0),
      );
      // Proportionally distribute any invoice-level discount across lines so category totals match P&L!
      const discountFactor =
        grossLinesSum > 0 ? netInvoiceSale / grossLinesSum : 1;

      rawItems.forEach((it) => {
        const linked =
          (it.productId ? productById.get(it.productId) : undefined) ||
          productByName.get((it.description || '').trim().toLowerCase());
        const slug = inferCategorySlug(it.description || linked?.name || '', linked);
        const label = getCategoryDisplayName(slug, customCategories);
        const qty = Number(it.qty) || 0;
        const lineSale = qty * (Number(it.unitPrice) || 0) * discountFactor;
        const unitCost =
          Number(it.unitCost) > 0
            ? Number(it.unitCost)
            : linked
              ? Number(linked.costPrice) || 0
              : 0;
        const lineCost = isServiceProduct(linked) || slug === 'services' ? 0 : qty * unitCost;
        const lineProfit = lineSale - lineCost;

        let bucket = map.get(slug);
        if (!bucket) {
          bucket = {
            slug,
            label,
            invoiceIds: new Set<string>(),
            qty: 0,
            sales: 0,
            cost: 0,
            profit: 0,
            marginPct: 0,
            itemsMap: new Map<string, CatLine>(),
          };
          map.set(slug, bucket);
        }
        bucket.invoiceIds.add(inv.id);
        bucket.qty += qty;
        bucket.sales += lineSale;
        bucket.cost += lineCost;
        bucket.profit += lineProfit;

        const itemKey = (it.description || linked?.name || 'صنف').trim().toLowerCase();
        const prevItem = bucket.itemsMap.get(itemKey) || {
          itemName: (it.description || linked?.name || 'صنف').trim(),
          qty: 0,
          sales: 0,
          cost: 0,
          profit: 0,
        };
        prevItem.qty += qty;
        prevItem.sales += lineSale;
        prevItem.cost += lineCost;
        prevItem.profit += lineProfit;
        bucket.itemsMap.set(itemKey, prevItem);
      });
    });

    const list = Array.from(map.values()).map((c) => ({
      ...c,
      invoicesCount: c.invoiceIds.size,
      marginPct: c.sales > 0 ? (c.profit / c.sales) * 100 : 0,
      topItems: Array.from(c.itemsMap.values()).sort((a, b) => b.profit - a.profit),
    }));

    list.sort((a, b) => {
      if (sortBy === 'sales') return b.sales - a.sales;
      if (sortBy === 'margin') return b.marginPct - a.marginPct;
      if (sortBy === 'qty') return b.qty - a.qty;
      return b.profit - a.profit;
    });

    const totalSales = list.reduce((s, c) => s + c.sales, 0);
    const totalCost = list.reduce((s, c) => s + c.cost, 0);
    const totalProfit = list.reduce((s, c) => s + c.profit, 0);
    const maxAbsProfit = Math.max(1, ...list.map((c) => Math.abs(c.profit)));

    return { list, totalSales, totalCost, totalProfit, maxAbsProfit };
  }, [invoices, productById, productByName, customCategories, dateWindow, staffFilter, sortBy]);

  const handleExportExcel = () => {
    if (categoryData.list.length === 0) {
      onNotify('لا توجد مبيعات في هذه الفترة لتصدير أرباح التصنيفات.', 'warning');
      return;
    }
    exportTableToExcel({
      fileName: `category-profits-${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: 'أرباح التصنيفات',
      headers: [
        'التصنيف',
        'عدد الفواتير',
        'الكمية المباعة',
        'صافي المبيعات (ر.ع.)',
        'التكلفة (ر.ع.)',
        'صافي الربح (ر.ع.)',
        'هامش الربح %',
        'حصة الربح %',
      ],
      rows: categoryData.list.map((c) => [
        c.label,
        c.invoicesCount,
        Number(c.qty.toFixed(2)),
        Number(c.sales.toFixed(3)),
        Number(c.cost.toFixed(3)),
        Number(c.profit.toFixed(3)),
        `${c.marginPct.toFixed(1)}%`,
        categoryData.totalProfit > 0
          ? `${((c.profit / categoryData.totalProfit) * 100).toFixed(1)}%`
          : '0%',
      ]),
      totalsRow: [
        'الإجمالي',
        '',
        Number(categoryData.list.reduce((s, c) => s + c.qty, 0).toFixed(2)),
        Number(categoryData.totalSales.toFixed(3)),
        Number(categoryData.totalCost.toFixed(3)),
        Number(categoryData.totalProfit.toFixed(3)),
        categoryData.totalSales > 0
          ? `${((categoryData.totalProfit / categoryData.totalSales) * 100).toFixed(1)}%`
          : '0%',
        '100%',
      ],
    });
    onNotify('تم تصدير تقرير أرباح التصنيفات إلى Excel بنجاح.', 'success');
  };

  return (
    <div className="space-y-4">
      {/* KPI Header */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="rounded-xl bg-gradient-to-br from-emerald-700 to-teal-800 px-4 py-3 text-white shadow-sm">
          <p className="text-xs font-bold text-emerald-100">إجمالي أرباح التصنيفات ({dateWindow.label})</p>
          <p className="mt-1 text-xl font-black tabular-nums">{formatOMR(categoryData.totalProfit)}</p>
          <p className="mt-0.5 text-[11px] text-emerald-100 tabular-nums">
            هامش الربح العام:{' '}
            {categoryData.totalSales > 0
              ? ((categoryData.totalProfit / categoryData.totalSales) * 100).toFixed(1)
              : '0.0'}
            %
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
          <p className="text-xs font-bold text-slate-600">صافي المبيعات</p>
          <p className="mt-1 text-xl font-black text-slate-900 tabular-nums">
            {formatOMR(categoryData.totalSales)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">{categoryData.list.length} تصنيف نشط</p>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3">
          <p className="text-xs font-bold text-amber-900">إجمالي التكلفة</p>
          <p className="mt-1 text-xl font-black text-amber-950 tabular-nums">
            {formatOMR(categoryData.totalCost)}
          </p>
        </div>
        <div className="rounded-xl border border-sky-200 bg-sky-50/60 px-4 py-3">
          <p className="text-xs font-bold text-sky-900">أعلى تصنيف ربحاً</p>
          <p className="mt-1 text-sm font-black text-sky-950 truncate">
            {categoryData.list[0]?.label || '—'}
          </p>
          <p className="mt-0.5 text-xs font-extrabold text-emerald-700 tabular-nums">
            {categoryData.list[0] ? formatOMR(categoryData.list[0].profit) : '—'}
          </p>
        </div>
      </div>

      {/* Controls */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Layers className="h-4 w-4 text-sky-600" />
            تحليل الأرباح حسب التصنيف (لابتوبات، طابعات، كاميرات، أحبار...)
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={staffFilter}
              onChange={(e) => setStaffFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700"
            >
              <option value="all">كل الموظفين / البائعين</option>
              {staffOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-bold">
              {(
                [
                  { id: 'profit', label: 'الأعلى ربحاً' },
                  { id: 'sales', label: 'الأعلى مبيعاً' },
                  { id: 'margin', label: 'أعلى هامش %' },
                  { id: 'qty', label: 'الأكثر كمية' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSortBy(opt.id)}
                  className={`rounded-md px-2.5 py-1 transition-colors ${
                    sortBy === opt.id
                      ? 'bg-sky-600 text-white shadow-2xs'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel
            </button>
          </div>
        </div>

        {categoryData.list.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-500">
            لا توجد مبيعات مسجّلة خلال الفترة المحددة ({dateWindow.label}).
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-2.5 px-2.5 text-start font-extrabold">التصنيف</th>
                  <th className="py-2.5 px-2 text-center font-extrabold">الفواتير</th>
                  <th className="py-2.5 px-2 text-center font-extrabold">الكمية</th>
                  <th className="py-2.5 px-2 text-end font-extrabold">صافي المبيعات</th>
                  <th className="py-2.5 px-2 text-end font-extrabold">التكلفة</th>
                  <th className="py-2.5 px-2 text-end font-extrabold">صافي الربح</th>
                  <th className="py-2.5 px-2 text-center font-extrabold">الهامش %</th>
                  <th className="py-2.5 px-2.5 text-start font-extrabold">مؤشر الربح</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {categoryData.list.map((cat) => {
                  const isOpen = expandedCat === cat.slug;
                  const barPct = Math.min(100, Math.round((Math.abs(cat.profit) / categoryData.maxAbsProfit) * 100));
                  const sharePct =
                    categoryData.totalProfit > 0
                      ? (cat.profit / categoryData.totalProfit) * 100
                      : 0;
                  return (
                    <React.Fragment key={cat.slug}>
                      <tr
                        onClick={() => setExpandedCat(isOpen ? null : cat.slug)}
                        title="اضغط لعرض تفصيل أصناف هذا التصنيف"
                        className={`cursor-pointer transition-colors ${
                          isOpen ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-2.5 font-extrabold text-slate-900 whitespace-nowrap">
                          {cat.label}
                          <span className="mr-1.5 text-[10px] font-semibold text-sky-700">
                            ({cat.topItems.length} صنف {isOpen ? '▲' : '▼'})
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-center font-bold text-slate-700">
                          {cat.invoicesCount}
                        </td>
                        <td className="py-2.5 px-2 text-center font-bold text-slate-800">
                          {Number(cat.qty.toFixed(2))}
                        </td>
                        <td className="py-2.5 px-2 text-end font-bold text-slate-900 whitespace-nowrap">
                          {formatOMR(cat.sales)}
                        </td>
                        <td className="py-2.5 px-2 text-end font-semibold text-amber-800 whitespace-nowrap">
                          {formatOMR(cat.cost)}
                        </td>
                        <td
                          className={`py-2.5 px-2 text-end font-black whitespace-nowrap ${
                            cat.profit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {formatOMR(cat.profit)}
                        </td>
                        <td className="py-2.5 px-2 text-center">
                          <span
                            className={`inline-block rounded-md px-1.5 py-0.5 text-[11px] font-extrabold ${
                              cat.marginPct >= 25
                                ? 'bg-emerald-100 text-emerald-800'
                                : cat.marginPct >= 10
                                  ? 'bg-sky-100 text-sky-800'
                                  : cat.marginPct >= 0
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {cat.marginPct.toFixed(1)}%
                          </span>
                        </td>
                        <td className="py-2.5 px-2.5 min-w-[140px]">
                          <div className="flex items-center gap-2">
                            <div className="h-2.5 flex-1 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  cat.profit >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                                }`}
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                            <span className="text-[10.5px] font-bold text-slate-500 w-10 text-left">
                              {sharePct.toFixed(0)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={8} className="p-3">
                            <div className="rounded-xl border border-sky-200 bg-white overflow-hidden">
                              <div className="bg-sky-50 px-3 py-1.5 text-[11px] font-extrabold text-sky-950">
                                تفصيل أصناف «{cat.label}» خلال {dateWindow.label}
                              </div>
                              <table className="w-full text-xs">
                                <thead>
                                  <tr className="border-b border-slate-100 text-slate-500 text-[11px]">
                                    <th className="py-1.5 px-2.5 text-start">الصنف</th>
                                    <th className="py-1.5 px-2 text-center">الكمية</th>
                                    <th className="py-1.5 px-2 text-end">المبيعات</th>
                                    <th className="py-1.5 px-2 text-end">التكلفة</th>
                                    <th className="py-1.5 px-2.5 text-end">الربح</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {cat.topItems.slice(0, 30).map((it, i) => (
                                    <tr key={i} className="hover:bg-slate-50">
                                      <td className="py-1.5 px-2.5 font-bold text-slate-900">{it.itemName}</td>
                                      <td className="py-1.5 px-2 text-center font-semibold">{Number(it.qty.toFixed(2))}</td>
                                      <td className="py-1.5 px-2 text-end">{formatOMR(it.sales)}</td>
                                      <td className="py-1.5 px-2 text-end text-amber-800">{formatOMR(it.cost)}</td>
                                      <td
                                        className={`py-1.5 px-2.5 text-end font-extrabold ${
                                          it.profit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                        }`}
                                      >
                                        {formatOMR(it.profit)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 2. SMART ITEM MOVEMENT & PERFORMANCE REPORT (تقرير حركة الأصناف وكارت الصنف)
 * ========================================================================== */
interface ItemMovementReportProps {
  invoices: Invoice[];
  purchases: PurchaseRecord[];
  returnsLedger: ReturnRecord[];
  tickets: MaintenanceTicket[];
  products: Product[];
  customCategories?: StoreCategory[];
  dateWindow: ResolvedDateWindow;
  onNotify: (msg: string, tone?: ToastTone) => void;
}

export const ItemMovementReport: React.FC<ItemMovementReportProps> = ({
  invoices,
  purchases,
  returnsLedger,
  tickets,
  products,
  customCategories = [],
  dateWindow,
  onNotify,
}) => {
  const [itemQuery, setItemQuery] = useState('');
  const [moveType, setMoveType] = useState<'all' | 'sale' | 'purchase' | 'return' | 'maintenance'>('all');
  const [staffFilter, setStaffFilter] = useState('all');
  const [viewMode, setViewMode] = useState<'ledger' | 'summary'>('ledger');

  const productOptions = useMemo<EntityOption[]>(
    () =>
      products.map((p) => ({
        id: p.id,
        label: p.name,
        sublabel: `${p.brand} · المخزون: ${p.stockQty}`,
        badge: formatOMR(p.price),
        searchText: `${p.brand} ${p.specs || ''}`,
      })),
    [products],
  );

  const productById = useMemo(() => {
    const m = new Map<string, Product>();
    products.forEach((p) => m.set(p.id, p));
    return m;
  }, [products]);

  const productByName = useMemo(() => {
    const m = new Map<string, Product>();
    products.forEach((p) => m.set(p.name.trim().toLowerCase(), p));
    return m;
  }, [products]);

  const allMovements = useMemo(() => {
    type MovementRow = {
      id: string;
      ms: number;
      dateStr: string;
      dateLabel: string;
      type: 'sale' | 'purchase' | 'return' | 'maintenance';
      typeLabel: string;
      docCode: string;
      itemName: string;
      productId: string;
      categoryLabel: string;
      partyName: string;
      staffName: string;
      qtyIn: number;
      qtyOut: number;
      unitPrice: number;
      total: number;
      profit: number | null;
    };

    const list: MovementRow[] = [];
    const getMs = (ts?: { toMillis?: () => number } | null) =>
      ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;

    // 1. Sales Invoices (OUT)
    invoices.forEach((inv) => {
      if (!isTimestampInWindow(inv.createdAt, dateWindow.fromStr, dateWindow.toStr)) return;
      const dStr = tsToLocalYmd(inv.createdAt);
      const dLabel = formatShortDate(inv.createdAt);
      const ms = getMs(inv.createdAt);
      const staff = inv.staffSignedName || inv.createdByName || 'الإدارة';
      (inv.items || []).forEach((it, idx) => {
        const linked =
          (it.productId ? productById.get(it.productId) : undefined) ||
          productByName.get((it.description || '').trim().toLowerCase());
        const qty = Number(it.qty) || 0;
        const saleTotal = qty * (Number(it.unitPrice) || 0);
        const unitCost =
          Number(it.unitCost) > 0
            ? Number(it.unitCost)
            : linked
              ? Number(linked.costPrice) || 0
              : 0;
        const slug = inferCategorySlug(it.description || linked?.name || '', linked);
        list.push({
          id: `mv-sal-${inv.id}-${idx}`,
          ms,
          dateStr: dStr,
          dateLabel: dLabel,
          type: 'sale',
          typeLabel: 'فاتورة بيع',
          docCode: inv.invoiceCode,
          itemName: it.description || linked?.name || 'صنف',
          productId: it.productId || linked?.id || '',
          categoryLabel: getCategoryDisplayName(slug, customCategories),
          partyName: inv.customerName,
          staffName: staff,
          qtyIn: 0,
          qtyOut: qty,
          unitPrice: Number(it.unitPrice) || 0,
          total: saleTotal,
          profit: saleTotal - (slug === 'services' ? 0 : qty * unitCost),
        });
      });
    });

    // 2. Purchases (IN)
    purchases.forEach((p) => {
      if (!isTimestampInWindow(p.createdAt, dateWindow.fromStr, dateWindow.toStr)) return;
      const dStr = tsToLocalYmd(p.createdAt);
      const dLabel = formatShortDate(p.createdAt);
      const ms = getMs(p.createdAt);
      const staff = p.createdByName || 'الإدارة';
      (p.items || []).forEach((it, idx) => {
        const linked =
          (it.productId ? productById.get(it.productId) : undefined) ||
          productByName.get((it.name || '').trim().toLowerCase());
        const qty = Number(it.qty) || 0;
        const slug = inferCategorySlug(it.name || linked?.name || '', linked);
        list.push({
          id: `mv-pur-${p.id}-${idx}`,
          ms,
          dateStr: dStr,
          dateLabel: dLabel,
          type: 'purchase',
          typeLabel: 'فاتورة شراء',
          docCode: p.purchaseCode,
          itemName: it.name || linked?.name || 'صنف',
          productId: it.productId || linked?.id || '',
          categoryLabel: getCategoryDisplayName(slug, customCategories),
          partyName: p.supplierName,
          staffName: staff,
          qtyIn: qty,
          qtyOut: 0,
          unitPrice: Number(it.unitCost) || 0,
          total: qty * (Number(it.unitCost) || 0),
          profit: null,
        });
      });
    });

    // 3. Returns (Sales return = IN, Purchase return = OUT)
    returnsLedger.forEach((ret) => {
      if (!isTimestampInWindow(ret.createdAt, dateWindow.fromStr, dateWindow.toStr)) return;
      const linked =
        (ret.productId ? productById.get(ret.productId) : undefined) ||
        productByName.get((ret.itemName || '').trim().toLowerCase());
      const slug = inferCategorySlug(ret.itemName || linked?.name || '', linked);
      const isSalesRet = ret.returnType === 'sales';
      list.push({
        id: `mv-ret-${ret.id}`,
        ms: getMs(ret.createdAt),
        dateStr: tsToLocalYmd(ret.createdAt),
        dateLabel: formatShortDate(ret.createdAt),
        type: 'return',
        typeLabel: isSalesRet ? 'مرتجع بيع' : 'مرتجع شراء',
        docCode: ret.returnCode,
        itemName: ret.itemName,
        productId: ret.productId || linked?.id || '',
        categoryLabel: getCategoryDisplayName(slug, customCategories),
        partyName: ret.partyName,
        staffName: ret.createdByName || 'الإدارة',
        qtyIn: isSalesRet ? Number(ret.qty) || 0 : 0,
        qtyOut: isSalesRet ? 0 : Number(ret.qty) || 0,
        unitPrice: Number(ret.unitPrice) || 0,
        total: Number(ret.totalAmount) || 0,
        profit: null,
      });
    });

    // 4. Maintenance Spare Parts Used (OUT)
    tickets.forEach((t) => {
      if (t.status === 'cancelled') return;
      if (!isTimestampInWindow(t.createdAt, dateWindow.fromStr, dateWindow.toStr)) return;
      (t.partsUsed || []).forEach((pt, idx) => {
        const linked = pt.productId ? productById.get(pt.productId) : undefined;
        const slug = inferCategorySlug(pt.name || linked?.name || '', linked);
        const qty = Number(pt.qty) || 0;
        const total = qty * (Number(pt.unitPrice) || 0);
        const cost = qty * (Number(pt.unitCost) || 0);
        list.push({
          id: `mv-tkt-${t.id}-${idx}`,
          ms: getMs(t.createdAt),
          dateStr: tsToLocalYmd(t.createdAt),
          dateLabel: formatShortDate(t.createdAt),
          type: 'maintenance',
          typeLabel: 'قطعة صيانة',
          docCode: t.ticketCode,
          itemName: pt.name,
          productId: pt.productId || '',
          categoryLabel: getCategoryDisplayName(slug, customCategories),
          partyName: t.customerName,
          staffName: t.assignedTechName || t.staffSignedName || 'فني صيانة',
          qtyIn: 0,
          qtyOut: qty,
          unitPrice: Number(pt.unitPrice) || 0,
          total,
          profit: total - cost,
        });
      });
    });

    return list.sort((a, b) => b.ms - a.ms);
  }, [invoices, purchases, returnsLedger, tickets, productById, productByName, customCategories, dateWindow]);

  const staffOptions = useMemo(() => {
    const set = new Set<string>();
    allMovements.forEach((m) => {
      if (m.staffName) set.add(m.staffName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [allMovements]);

  const filteredMovements = useMemo(
    () =>
      allMovements.filter((m) => {
        if (moveType !== 'all' && m.type !== moveType) return false;
        if (staffFilter !== 'all' && m.staffName !== staffFilter) return false;
        if (
          itemQuery.trim() &&
          !smartMatch(itemQuery, m.itemName, m.docCode, m.partyName, m.categoryLabel, m.staffName)
        ) {
          return false;
        }
        return true;
      }),
    [allMovements, moveType, staffFilter, itemQuery],
  );

  // Per-Item Summary (aggregated sold/purchased/profit per product)
  const itemSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string;
        categoryLabel: string;
        currentStock: number | null;
        qtyIn: number;
        qtyOut: number;
        salesTotal: number;
        purchaseTotal: number;
        profitTotal: number;
      }
    >();
    filteredMovements.forEach((m) => {
      const key = m.itemName.trim().toLowerCase();
      const linked = m.productId ? productById.get(m.productId) : productByName.get(key);
      const prev = map.get(key) || {
        name: m.itemName,
        categoryLabel: m.categoryLabel,
        currentStock: linked ? linked.stockQty : null,
        qtyIn: 0,
        qtyOut: 0,
        salesTotal: 0,
        purchaseTotal: 0,
        profitTotal: 0,
      };
      prev.qtyIn += m.qtyIn;
      prev.qtyOut += m.qtyOut;
      if (m.type === 'sale' || m.type === 'maintenance') {
        prev.salesTotal += m.total;
        prev.profitTotal += m.profit || 0;
      } else if (m.type === 'purchase') {
        prev.purchaseTotal += m.total;
      }
      map.set(key, prev);
    });
    return Array.from(map.values()).sort((a, b) => b.profitTotal - a.profitTotal);
  }, [filteredMovements, productById, productByName]);

  const totals = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    let totalSales = 0;
    let totalPurchases = 0;
    let totalProfit = 0;
    filteredMovements.forEach((m) => {
      totalIn += m.qtyIn;
      totalOut += m.qtyOut;
      if (m.type === 'sale' || m.type === 'maintenance') {
        totalSales += m.total;
        totalProfit += m.profit || 0;
      } else if (m.type === 'purchase') {
        totalPurchases += m.total;
      }
    });
    return { totalIn, totalOut, totalSales, totalPurchases, totalProfit };
  }, [filteredMovements]);

  const handleExportExcel = () => {
    if (viewMode === 'summary') {
      if (itemSummaries.length === 0) return onNotify('لا توجد بيانات للتصدير.', 'warning');
      exportTableToExcel({
        fileName: `items-performance-${new Date().toISOString().slice(0, 10)}.xlsx`,
        sheetName: 'ملخص حركة الأصناف',
        headers: ['الصنف', 'التصنيف', 'المخزون الحالي', 'وارد (شراء)', 'صادر (بيع)', 'إجمالي المبيعات', 'إجمالي المشتريات', 'صافي الربح'],
        rows: itemSummaries.map((s) => [
          s.name,
          s.categoryLabel,
          s.currentStock ?? '—',
          Number(s.qtyIn.toFixed(2)),
          Number(s.qtyOut.toFixed(2)),
          Number(s.salesTotal.toFixed(3)),
          Number(s.purchaseTotal.toFixed(3)),
          Number(s.profitTotal.toFixed(3)),
        ]),
      });
    } else {
      if (filteredMovements.length === 0) return onNotify('لا توجد حركات للتصدير.', 'warning');
      exportTableToExcel({
        fileName: `item-movement-${new Date().toISOString().slice(0, 10)}.xlsx`,
        sheetName: 'حركة الأصناف',
        headers: ['التاريخ', 'نوع الحركة', 'المستند', 'الصنف', 'الطرف', 'المستخدم', 'وارد (+)', 'صادر (-)', 'السعر', 'الإجمالي', 'الربح'],
        rows: filteredMovements.map((m) => [
          m.dateLabel,
          m.typeLabel,
          m.docCode,
          m.itemName,
          m.partyName,
          m.staffName,
          m.qtyIn || 0,
          m.qtyOut || 0,
          Number(m.unitPrice.toFixed(3)),
          Number(m.total.toFixed(3)),
          m.profit !== null ? Number(m.profit.toFixed(3)) : '',
        ]),
      });
    }
    onNotify('تم تصدير تقرير حركة الأصناف إلى Excel بنجاح.', 'success');
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
          <p className="text-[11px] font-bold text-emerald-900 flex items-center gap-1">
            <ArrowDownLeft className="h-3.5 w-3.5" />
            وارد (مشتريات/مرتجع)
          </p>
          <p className="mt-0.5 text-lg font-black text-emerald-800 tabular-nums">
            +{Number(totals.totalIn.toFixed(2))}
          </p>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5">
          <p className="text-[11px] font-bold text-rose-900 flex items-center gap-1">
            <ArrowUpRight className="h-3.5 w-3.5" />
            صادر (مبيعات/صيانة)
          </p>
          <p className="mt-0.5 text-lg font-black text-rose-800 tabular-nums">
            -{Number(totals.totalOut.toFixed(2))}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
          <p className="text-[11px] font-bold text-slate-600">قيمة المبيعات</p>
          <p className="mt-0.5 text-lg font-black text-slate-900 tabular-nums">
            {formatOMR(totals.totalSales)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
          <p className="text-[11px] font-bold text-slate-600">قيمة المشتريات</p>
          <p className="mt-0.5 text-lg font-black text-rose-700 tabular-nums">
            {formatOMR(totals.totalPurchases)}
          </p>
        </div>
        <div className="rounded-xl bg-gradient-to-br from-emerald-700 to-teal-800 text-white px-3.5 py-2.5 col-span-2 lg:col-span-1">
          <p className="text-[11px] font-bold text-emerald-100">صافي ربح الأصناف</p>
          <p className="mt-0.5 text-lg font-black tabular-nums">{formatOMR(totals.totalProfit)}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Package className="h-4 w-4 text-sky-600" />
            تقرير حركة الأصناف وكارت الصنف ({filteredMovements.length} حركة · {itemSummaries.length} صنف)
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setViewMode('ledger')}
                className={`rounded-md px-2.5 py-1 ${
                  viewMode === 'ledger' ? 'bg-sky-600 text-white' : 'text-slate-700'
                }`}
              >
                الحركة التفصيلية ({filteredMovements.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('summary')}
                className={`rounded-md px-2.5 py-1 ${
                  viewMode === 'summary' ? 'bg-sky-600 text-white' : 'text-slate-700'
                }`}
              >
                ملخص الأعلى مبيعاً وربحاً ({itemSummaries.length})
              </button>
            </div>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Excel
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
          <SearchableEntitySelect
            value={itemQuery}
            onChange={setItemQuery}
            options={productOptions}
            placeholder="اختر صنفاً محدداً أو ابحث باسم الصنف / الموديل..."
            emptyLabel="لا توجد أصناف مسجلة"
            inputClassName="text-xs min-h-[38px]"
          />
          <select
            value={moveType}
            onChange={(e) =>
              setMoveType(e.target.value as 'all' | 'sale' | 'purchase' | 'return' | 'maintenance')
            }
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
          >
            <option value="all">كل الحركات (بيع، شراء، مرتجع، صيانة)</option>
            <option value="sale">مبيعات فقط (صادر -)</option>
            <option value="purchase">مشتريات فقط (وارد +)</option>
            <option value="return">مرتجعات فقط</option>
            <option value="maintenance">قطع غيار صيانة فقط</option>
          </select>
          <select
            value={staffFilter}
            onChange={(e) => setStaffFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
          >
            <option value="all">كل المستخدمين / البائعين</option>
            {staffOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {viewMode === 'ledger' ? (
          filteredMovements.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              لا توجد حركات أصناف مطابقة للفلاتر والفترة المحددة.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-[60vh]">
              <table className="w-full text-start text-xs">
                <thead className="sticky top-0 bg-slate-50 z-10 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2 px-2 text-start">التاريخ</th>
                    <th className="py-2 px-2 text-start">الحركة</th>
                    <th className="py-2 px-2 text-start">المستند</th>
                    <th className="py-2 px-2 text-start">الصنف</th>
                    <th className="py-2 px-2 text-start">الطرف</th>
                    <th className="py-2 px-2 text-start">المستخدم</th>
                    <th className="py-2 px-2 text-center">وارد (+)</th>
                    <th className="py-2 px-2 text-center">صادر (-)</th>
                    <th className="py-2 px-2 text-end">الإجمالي</th>
                    <th className="py-2 px-2 text-end">الربح</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {filteredMovements.slice(0, 300).map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-2 px-2 text-slate-500 whitespace-nowrap">{m.dateLabel}</td>
                      <td className="py-2 px-2 whitespace-nowrap">
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                            m.type === 'purchase'
                              ? 'bg-emerald-100 text-emerald-800'
                              : m.type === 'sale'
                                ? 'bg-sky-100 text-sky-800'
                                : m.type === 'return'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-indigo-100 text-indigo-800'
                          }`}
                        >
                          {m.typeLabel}
                        </span>
                      </td>
                      <td className="py-2 px-2 font-mono font-bold text-slate-800 whitespace-nowrap">
                        {m.docCode}
                      </td>
                      <td className="py-2 px-2 font-bold text-slate-900">{m.itemName}</td>
                      <td className="py-2 px-2 text-slate-600 whitespace-nowrap">{m.partyName}</td>
                      <td className="py-2 px-2 text-slate-600 whitespace-nowrap">{m.staffName}</td>
                      <td className="py-2 px-2 text-center font-extrabold text-emerald-700">
                        {m.qtyIn > 0 ? `+${m.qtyIn}` : '—'}
                      </td>
                      <td className="py-2 px-2 text-center font-extrabold text-rose-700">
                        {m.qtyOut > 0 ? `-${m.qtyOut}` : '—'}
                      </td>
                      <td className="py-2 px-2 text-end font-bold text-slate-900 whitespace-nowrap">
                        {formatOMR(m.total)}
                      </td>
                      <td
                        className={`py-2 px-2 text-end font-extrabold whitespace-nowrap ${
                          m.profit === null
                            ? 'text-slate-400'
                            : m.profit >= 0
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                        }`}
                      >
                        {m.profit !== null ? formatOMR(m.profit) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <div className="overflow-x-auto max-h-[60vh]">
            <table className="w-full text-start text-xs">
              <thead className="sticky top-0 bg-slate-50 z-10 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2 px-2 text-start">الصنف</th>
                  <th className="py-2 px-2 text-start">التصنيف</th>
                  <th className="py-2 px-2 text-center">المخزون الحالي</th>
                  <th className="py-2 px-2 text-center">وارد (+)</th>
                  <th className="py-2 px-2 text-center">صادر (-)</th>
                  <th className="py-2 px-2 text-end">المبيعات</th>
                  <th className="py-2 px-2 text-end">المشتريات</th>
                  <th className="py-2 px-2 text-end">صافي الربح</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {itemSummaries.slice(0, 200).map((s, idx) => (
                  <tr
                    key={idx}
                    onClick={() => {
                      setItemQuery(s.name);
                      setViewMode('ledger');
                    }}
                    title="اضغط لعرض كارت حركة هذا الصنف"
                    className="cursor-pointer hover:bg-sky-50/50"
                  >
                    <td className="py-2 px-2 font-bold text-slate-900">{s.name}</td>
                    <td className="py-2 px-2 text-slate-600 whitespace-nowrap">{s.categoryLabel}</td>
                    <td
                      className={`py-2 px-2 text-center font-extrabold ${
                        s.currentStock === null
                          ? 'text-slate-400'
                          : s.currentStock < 0
                            ? 'text-rose-700'
                            : s.currentStock === 0
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                      }`}
                    >
                      {s.currentStock === null ? '—' : s.currentStock}
                    </td>
                    <td className="py-2 px-2 text-center font-bold text-emerald-700">
                      {s.qtyIn > 0 ? `+${Number(s.qtyIn.toFixed(2))}` : '—'}
                    </td>
                    <td className="py-2 px-2 text-center font-bold text-rose-700">
                      {s.qtyOut > 0 ? `-${Number(s.qtyOut.toFixed(2))}` : '—'}
                    </td>
                    <td className="py-2 px-2 text-end font-bold text-slate-900 whitespace-nowrap">
                      {formatOMR(s.salesTotal)}
                    </td>
                    <td className="py-2 px-2 text-end text-rose-700 whitespace-nowrap">
                      {formatOMR(s.purchaseTotal)}
                    </td>
                    <td
                      className={`py-2 px-2 text-end font-black whitespace-nowrap ${
                        s.profitTotal >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatOMR(s.profitTotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 3. SERVICE-FLAGGED PRODUCTS INSPECTOR (عرض كل الأصناف المسجّلة كخدمة + تحويلها لبضاعة)
 * ========================================================================== */
interface ServiceItemsCatalogBoxProps {
  products: Product[];
  customCategories?: StoreCategory[];
  onConvertServiceToGoods?: (product: Product) => Promise<void>;
}

export const ServiceItemsCatalogBox: React.FC<ServiceItemsCatalogBoxProps> = ({
  products,
  customCategories = [],
  onConvertServiceToGoods,
}) => {
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(true);

  const serviceProducts = useMemo(() => {
    return products
      .filter((p) => isServiceProduct(p))
      .filter((p) => !search.trim() || smartMatch(search, p.name, p.brand, p.category))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [products, search]);

  return (
    <div className="rounded-2xl border-2 border-indigo-200 bg-white overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-indigo-50/80 px-4 py-3 border-b border-indigo-200">
        <div className="flex items-center gap-2">
          <Wrench className="h-4 w-4 text-indigo-700 shrink-0" />
          <div>
            <h4 className="text-sm font-extrabold text-indigo-950">
              الأصناف المسجّلة حالياً كـ «خدمة» ({serviceProducts.length} صنف)
            </h4>
            <p className="text-[11px] font-semibold text-indigo-800/80">
              أي صنف هنا يُحتسب ضمن مدخولات الخدمات ولا يُخصم من المخزون — يمكنك تحويل أي صنف مادي إلى بضاعة عادية بضغطة زر.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="rounded-lg border border-indigo-300 bg-white px-3 py-1 text-xs font-extrabold text-indigo-900 hover:bg-indigo-100"
        >
          {expanded ? 'إخفاء القائمة' : 'عرض الأصناف'}
        </button>
      </div>

      {expanded && (
        <div className="p-3.5 space-y-2.5">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث داخل الأصناف المصنّفة كخدمة..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 pr-8 pl-3 py-1.5 text-xs focus:bg-white focus:border-indigo-500"
            />
          </div>

          {serviceProducts.length === 0 ? (
            <p className="py-5 text-center text-xs text-slate-500">
              لا توجد أصناف مصنّفة كخدمة في الكتالوج حالياً.
            </p>
          ) : (
            <div className="overflow-x-auto max-h-[340px]">
              <table className="w-full text-start text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2 px-2.5 text-start">اسم الصنف</th>
                    <th className="py-2 px-2 text-start">التصنيف</th>
                    <th className="py-2 px-2 text-start">الماركة</th>
                    <th className="py-2 px-2 text-end">السعر</th>
                    <th className="py-2 px-2 text-center">سبب التصنيف كخدمة</th>
                    {onConvertServiceToGoods && (
                      <th className="py-2 px-2.5 text-center">إجراء</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {serviceProducts.map((p) => {
                    const reason =
                      p.isService === true
                        ? 'معلّم كخدمة يدوياً'
                        : p.category === 'service' || p.category === 'services'
                          ? 'تصنيف خدمات'
                          : 'كلمة خدمة/صيانة في الاسم';
                    return (
                      <tr key={p.id} className="hover:bg-indigo-50/30">
                        <td className="py-2 px-2.5 font-bold text-slate-900">{p.name}</td>
                        <td className="py-2 px-2 text-slate-600 whitespace-nowrap">
                          {getCategoryDisplayName(p.category, customCategories)}
                        </td>
                        <td className="py-2 px-2 text-slate-600 whitespace-nowrap">{p.brand || '—'}</td>
                        <td className="py-2 px-2 text-end font-bold text-slate-900 tabular-nums whitespace-nowrap">
                          {formatOMR(p.price)}
                        </td>
                        <td className="py-2 px-2 text-center whitespace-nowrap">
                          <span className="rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10.5px] font-bold text-indigo-800">
                            {reason}
                          </span>
                        </td>
                        {onConvertServiceToGoods && (
                          <td className="py-2 px-2.5 text-center whitespace-nowrap">
                            <button
                              type="button"
                              disabled={busyId === p.id}
                              onClick={async () => {
                                setBusyId(p.id);
                                try {
                                  await onConvertServiceToGoods(p);
                                } finally {
                                  setBusyId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-extrabold text-emerald-800 hover:bg-emerald-600 hover:text-white transition-colors disabled:opacity-50"
                            >
                              <RefreshCw className={`h-3 w-3 ${busyId === p.id ? 'animate-spin' : ''}`} />
                              تحويل إلى بضاعة
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
