import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Bell,
  Clock,
  Coins,
  FileWarning,
  History,
  MessageCircle,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { SHOP_INFO } from '../data/catalog';
import {
  buildWhatsAppUrl,
  formatOMR,
  formatShortDate,
  getTodayDayKey,
  TICKET_STATUS_LABELS,
  type CustomerLedger,
  type CustomerReceiptRecord,
  type DailyActivityLog,
  type Invoice,
  type MaintenanceTicket,
  type Product,
} from '../types';

export const lowStockAlertKey = (productId: string) => `low:${productId}`;
export const overdueAlertKey = (ticketId: string) => `overdue:${ticketId}`;
export const unclaimed30AlertKey = (ticketId: string) => `unclaimed30:${ticketId}`;
export const overdueInvoiceAlertKey = (invoiceId: string) => `overdue_inv:${invoiceId}`;

function getRecordMs(ts?: { toMillis?: () => number; seconds?: number } | Date | string | number | null): number {
  if (!ts) return 0;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const t = Date.parse(ts);
    return Number.isFinite(t) ? t : 0;
  }
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

interface OperationalAlertsPanelProps {
  products: Product[];
  tickets: MaintenanceTicket[];
  dailyLogs: DailyActivityLog[];
  customersLedger?: CustomerLedger[];
  invoices?: Invoice[];
  receipts?: CustomerReceiptRecord[];
  isOwner: boolean;
  dismissedKeys?: Set<string>;
  onDismissKeys?: (keys: string[]) => void;
  onRestoreDismissed?: () => void;
}

export function getOperationalAlertsSummary(
  _products: Product[],
  tickets: MaintenanceTicket[],
  dismissedKeys?: Set<string>,
  invoices: Invoice[] = [],
) {
  const now = Date.now();
  const isDismissed = (key: string) => Boolean(dismissedKeys?.has(key));

  // Low-stock alerts intentionally disabled; shortages are managed manually in the Shortages screen
  const lowStock: Product[] = [];
  const openTickets = tickets.filter((t) => t.status !== 'delivered' && t.status !== 'cancelled');

  const allOverdueTickets = openTickets.filter((t) => {
    const ms = getRecordMs(t.createdAt) || now;
    const days = (now - ms) / 86400000;
    return days >= 5 && days < 30;
  });

  const allUnclaimed30Days = openTickets.filter((t) => {
    const ms = getRecordMs(t.createdAt) || now;
    const days = (now - ms) / 86400000;
    return days >= 30;
  });

  // Unpaid credit sales invoices older than 7 days (≥ 1 week)
  const allOverdueCreditInvoices = invoices
    .filter((inv) => {
      if (inv.status !== 'issued') return false;
      if ((Number(inv.totalAmount) || 0) <= 0.001) return false;
      const ms = getRecordMs(inv.createdAt);
      if (!ms) return false;
      const days = (now - ms) / 86400000;
      return days >= 7;
    })
    .sort((a, b) => getRecordMs(a.createdAt) - getRecordMs(b.createdAt));

  const overdueTickets = allOverdueTickets.filter((t) => !isDismissed(overdueAlertKey(t.id)));
  const unclaimed30Days = allUnclaimed30Days.filter((t) => !isDismissed(unclaimed30AlertKey(t.id)));
  const overdueCreditInvoices = allOverdueCreditInvoices.filter(
    (inv) => !isDismissed(overdueInvoiceAlertKey(inv.id)),
  );

  const rawTotalAlerts =
    allOverdueTickets.length + allUnclaimed30Days.length + allOverdueCreditInvoices.length;
  const totalAlerts =
    overdueTickets.length + unclaimed30Days.length + overdueCreditInvoices.length;

  return {
    lowStock,
    overdueTickets,
    unclaimed30Days,
    overdueCreditInvoices,
    totalAlerts,
    rawTotalAlerts,
    dismissedCount: Math.max(0, rawTotalAlerts - totalAlerts),
  };
}

export const OperationalAlertsPanel: React.FC<OperationalAlertsPanelProps> = ({
  products,
  tickets,
  dailyLogs,
  customersLedger = [],
  invoices = [],
  receipts = [],
  isOwner,
  dismissedKeys,
  onDismissKeys,
  onRestoreDismissed,
}) => {
  const todayKey = getTodayDayKey();
  const {
    overdueTickets,
    unclaimed30Days,
    overdueCreditInvoices,
    totalAlerts,
    dismissedCount,
  } = useMemo(
    () => getOperationalAlertsSummary(products, tickets, dismissedKeys, invoices),
    [products, tickets, dismissedKeys, invoices],
  );

  // Brief Customer Debts Ledger (only customers with non-zero balance > 0 or < 0)
  const customerDebtsBrief = useMemo(() => {
    const entries = customersLedger.map((c) => ({
      id: c.id,
      name: c.name.trim(),
      phone: (c.phone || '').trim(),
      phoneKey: (c.phone || '').replace(/\D/g, ''),
      nameKey: c.name.trim().toLowerCase(),
      netDebt: Number(c.openingBalance) || 0,
    }));

    const byId = new Map<string, (typeof entries)[number]>();
    const byPhone = new Map<string, (typeof entries)[number]>();
    const byName = new Map<string, (typeof entries)[number]>();
    entries.forEach((e) => {
      byId.set(e.id, e);
      if (e.phoneKey.length >= 6 && !byPhone.has(e.phoneKey)) byPhone.set(e.phoneKey, e);
      if (e.nameKey && !byName.has(e.nameKey)) byName.set(e.nameKey, e);
    });

    const matchCust = (id?: string, phone?: string, name?: string) => {
      if (id && byId.has(id)) return byId.get(id);
      const pKey = (phone || '').replace(/\D/g, '');
      if (pKey.length >= 6 && byPhone.has(pKey)) return byPhone.get(pKey);
      const nKey = (name || '').trim().toLowerCase();
      if (nKey && byName.has(nKey)) return byName.get(nKey);
      return undefined;
    };

    invoices.forEach((inv) => {
      if (inv.status === 'issued') {
        const e = matchCust(undefined, inv.customerPhone, inv.customerName);
        if (e) e.netDebt += Number(inv.totalAmount) || 0;
      }
    });
    receipts.forEach((r) => {
      const e = matchCust(r.customerId, r.customerPhone, r.customerName);
      if (e) e.netDebt -= Number(r.amount) || 0;
    });

    return entries
      .map((e) => ({ ...e, netDebt: Number(e.netDebt.toFixed(3)) }))
      .filter((e) => e.netDebt > 0.001)
      .sort((a, b) => b.netDebt - a.netDebt);
  }, [customersLedger, invoices, receipts]);

  const totalCustomerDebtSum = useMemo(
    () => Number(customerDebtsBrief.reduce((s, r) => s + r.netDebt, 0).toFixed(3)),
    [customerDebtsBrief],
  );

  const overdueInvoicesTotal = useMemo(
    () =>
      Number(
        overdueCreditInvoices.reduce((s, inv) => s + (Number(inv.totalAmount) || 0), 0).toFixed(3),
      ),
    [overdueCreditInvoices],
  );

  const todayLogs = useMemo(
    () => dailyLogs.filter((l) => l.dayKey === todayKey),
    [dailyLogs, todayKey],
  );

  const allVisibleKeys = useMemo(
    () => [
      ...overdueTickets.map((t) => overdueAlertKey(t.id)),
      ...unclaimed30Days.map((t) => unclaimed30AlertKey(t.id)),
      ...overdueCreditInvoices.map((inv) => overdueInvoiceAlertKey(inv.id)),
    ],
    [overdueTickets, unclaimed30Days, overdueCreditInvoices],
  );

  const build30DayPoliteWhatsApp = (t: MaintenanceTicket) => {
    const ms = getRecordMs(t.createdAt);
    const days = ms ? Math.floor((Date.now() - ms) / 86400000) : 30;
    const msg = [
      `السلام عليكم ورحمة الله وبركاته، عميلنا العزيز ${t.customerName}،`,
      `تحية طيبة من ${SHOP_INFO.fullTitle}.`,
      `نود تذكيركم بلطف بوجود جهازكم (${t.deviceType} ${t.deviceBrand}) المسجّل برقم تذكرة ${t.ticketCode} لدينا منذ ${days} يوماً.`,
      `نرجو التكرم بزيارة المركز لاستلام جهازكم في أقرب وقت ممكن، وننوّه شاكرين بأنه وفقاً لشروط الاستلام فإن المركز غير مسؤول عن الأجهزة التي تتجاوز 30 يوماً داخل المركز.`,
      `نسعد بخدمتكم دائماً — هواتفنا: ${SHOP_INFO.phonesLine}`,
    ].join('\n');
    return buildWhatsAppUrl(msg, t.customerPhone);
  };

  const buildOverdueInvoiceWhatsApp = (inv: Invoice, days: number) => {
    const msg = [
      `السلام عليكم ورحمة الله وبركاته، عميلنا العزيز ${inv.customerName}،`,
      `تحية طيبة من ${SHOP_INFO.fullTitle}.`,
      `نود تذكيركم بلطف بخصوص الفاتورة الآجلة رقم ${inv.invoiceCode} بمبلغ ${formatOMR(inv.totalAmount)} والتي مرّ عليها ${days} يوماً.`,
      `للتسديد أو التحويل البنكي: ${SHOP_INFO.bankAccountOab}`,
      `نسعد بتواصلكم — هواتفنا: ${SHOP_INFO.phonesLine}`,
    ].join('\n');
    return buildWhatsAppUrl(msg, inv.customerPhone);
  };

  const buildDebtBriefWhatsApp = (name: string, phone: string, amount: number) => {
    const msg = [
      `السلام عليكم ورحمة الله وبركاته، عميلنا العزيز ${name}،`,
      `تحية طيبة من ${SHOP_INFO.fullTitle}.`,
      `نود إحاطتكم بأن الرصيد المستحق الحالي على حسابكم هو: ${formatOMR(amount)}.`,
      `للتسديد أو التحويل البنكي: ${SHOP_INFO.bankAccountOab}`,
      `شكراً لتعاونكم الدائم — هواتفنا: ${SHOP_INFO.phonesLine}`,
    ].join('\n');
    return buildWhatsAppUrl(msg, phone);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Bell className="h-5 w-5 text-amber-600" />
            التنبيهات الذكية ومتابعة التحصيل
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            كشف مختصر لديون العملاء، الفواتير الآجلة المتأخرة لأكثر من أسبوع، الصيانة المتأخرة، وسجل اليوم.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onDismissKeys && totalAlerts > 0 && (
            <button
              type="button"
              onClick={() => onDismissKeys(allVisibleKeys)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" />
              حذف جميع التنبيهات ({totalAlerts})
            </button>
          )}
          {onRestoreDismissed && dismissedCount > 0 && (
            <button
              type="button"
              onClick={onRestoreDismissed}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              استعادة المحذوفة ({dismissedCount})
            </button>
          )}
        </div>
      </div>

      {/* NEW: Overdue Credit Invoices (>= 7 days unpaid) & Brief Customer Debts Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* A. Unpaid Credit Invoices Older Than 1 Week (>= 7 Days) */}
        <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/45 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-amber-950 flex items-center gap-2">
              <FileWarning className="h-5 w-5 text-amber-600 shrink-0" />
              فواتير آجلة مرّ عليها أسبوع ولم تُحصّل ({overdueCreditInvoices.length})
            </h4>
            <div className="flex items-center gap-1.5">
              <span className="rounded-lg bg-amber-100 border border-amber-300 px-2 py-0.5 text-xs font-black text-amber-950 tabular-nums">
                {formatOMR(overdueInvoicesTotal)}
              </span>
              {onDismissKeys && overdueCreditInvoices.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    onDismissKeys(overdueCreditInvoices.map((inv) => overdueInvoiceAlertKey(inv.id)))
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                >
                  <Trash2 className="h-3 w-3" />
                  تجاهل
                </button>
              )}
            </div>
          </div>

          {overdueCreditInvoices.length === 0 ? (
            <p className="text-xs text-amber-900/75 py-2">
              ممتاز — لا توجد فواتير آجلة تجاوزت 7 أيام دون تحصيل حالياً.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-80 overflow-y-auto pr-0.5">
              {overdueCreditInvoices.map((inv) => {
                const ms = getRecordMs(inv.createdAt);
                const days = ms ? Math.floor((Date.now() - ms) / 86400000) : 7;
                return (
                  <div
                    key={inv.id}
                    className="rounded-xl border border-amber-200 bg-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-slate-900 truncate">
                        <span dir="ltr" className="font-mono text-amber-900 ml-1.5">
                          {inv.invoiceCode}
                        </span>
                        · {inv.customerName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatShortDate(inv.createdAt)} ·{' '}
                        <strong className="text-rose-700">متأخرة {days} يوماً</strong>
                        {inv.customerPhone ? ` · ${inv.customerPhone}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono text-xs font-black text-amber-900 tabular-nums">
                        {formatOMR(inv.totalAmount)}
                      </span>
                      {inv.customerPhone && (
                        <a
                          href={buildOverdueInvoiceWhatsApp(inv, days)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="إرسال تذكير سداد عبر واتساب"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                        >
                          <MessageCircle className="h-3 w-3" />
                          تذكير
                        </a>
                      )}
                      {onDismissKeys && (
                        <button
                          type="button"
                          title="حذف هذا التنبيه"
                          onClick={() => onDismissKeys([overdueInvoiceAlertKey(inv.id)])}
                          className="rounded-lg border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* B. Brief Customer Debts Summary (Non-Zero Receivables Only) */}
        <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50/40 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-extrabold text-emerald-950 flex items-center gap-2">
              <Coins className="h-5 w-5 text-emerald-700 shrink-0" />
              كشف مختصر بديون العملاء ({customerDebtsBrief.length})
            </h4>
            <span className="rounded-lg bg-emerald-100 border border-emerald-300 px-2.5 py-0.5 text-xs font-black text-emerald-950 tabular-nums">
              الإجمالي: {formatOMR(totalCustomerDebtSum)}
            </span>
          </div>

          {customerDebtsBrief.length === 0 ? (
            <p className="text-xs text-emerald-900/75 py-2">
              لا توجد مديونيات مستحقة على العملاء حالياً.
            </p>
          ) : (
            <div className="overflow-hidden rounded-xl border border-emerald-200 bg-white">
              <div className="max-h-80 overflow-y-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-emerald-50 border-b border-emerald-200 text-emerald-950 font-extrabold">
                    <tr>
                      <th className="py-1.5 px-2.5 text-right">العميل</th>
                      <th className="py-1.5 px-2 text-center">الهاتف</th>
                      <th className="py-1.5 px-2.5 text-left">المستحق عليه</th>
                      <th className="py-1.5 px-2 text-center w-16">واتساب</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {customerDebtsBrief.map((c) => (
                      <tr key={c.id} className="hover:bg-emerald-50/40">
                        <td className="py-1.5 px-2.5 font-bold text-slate-900 truncate max-w-[160px]">
                          {c.name}
                        </td>
                        <td dir="ltr" className="py-1.5 px-2 text-center font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {c.phone || '—'}
                        </td>
                        <td className="py-1.5 px-2.5 text-left font-mono font-black text-rose-700 tabular-nums whitespace-nowrap">
                          {formatOMR(c.netDebt)}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          {c.phone ? (
                            <a
                              href={buildDebtBriefWhatsApp(c.name, c.phone, c.netDebt)}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="تذكير واتساب بالمبلغ المستحق"
                              className="inline-flex items-center justify-center rounded-md bg-emerald-600 p-1 text-white hover:bg-emerald-700"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                            </a>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 1. 30-Day Unclaimed Devices (RED CRITICAL) */}
      <div className="rounded-2xl border-2 border-rose-300 bg-rose-50/50 p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-extrabold text-rose-900 flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-rose-600" />
            أجهزة تجاوزت 30 يوماً داخل المركز ({unclaimed30Days.length})
          </h4>
          {onDismissKeys && unclaimed30Days.length > 0 && (
            <button
              type="button"
              onClick={() => onDismissKeys(unclaimed30Days.map((t) => unclaimed30AlertKey(t.id)))}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-3 w-3" />
              حذف تنبيهات 30 يوم
            </button>
          )}
        </div>
        {unclaimed30Days.length === 0 ? (
          <p className="text-xs text-rose-800/80">
            ممتاز — لا توجد تنبيهات لأجهزة تجاوزت 30 يوماً حالياً.
          </p>
        ) : (
          <div className="space-y-2">
            {unclaimed30Days.map((t) => {
              const ms = getRecordMs(t.createdAt);
              const days = ms ? Math.floor((Date.now() - ms) / 86400000) : 30;
              return (
                <div
                  key={t.id}
                  className="rounded-xl border border-rose-200 bg-white px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="text-xs min-w-0 flex-1">
                    <p className="font-bold text-slate-900 truncate">
                      {t.ticketCode} · {t.customerName} ({t.customerPhone})
                    </p>
                    <p className="text-slate-600 truncate">
                      {t.deviceType} {t.deviceBrand} · الحالة: {TICKET_STATUS_LABELS[t.status]} ·{' '}
                      <strong className="text-rose-700">منذ {days} يوماً</strong>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={build30DayPoliteWhatsApp(t)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      تذكير واتساب
                    </a>
                    {onDismissKeys && (
                      <button
                        type="button"
                        title="حذف هذا التنبيه"
                        onClick={() => onDismissKeys([unclaimed30AlertKey(t.id)])}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        حذف
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div>
        {/* 2. Overdue Maintenance (> 5 days) */}
        <div className="rounded-2xl border border-sky-200 bg-sky-50/50 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-sky-950 flex items-center gap-2">
              <Clock className="h-5 w-5 text-sky-600" />
              صيانة متأخرة (أكثر من 5 أيام) ({overdueTickets.length})
            </h4>
            {onDismissKeys && overdueTickets.length > 0 && (
              <button
                type="button"
                onClick={() => onDismissKeys(overdueTickets.map((t) => overdueAlertKey(t.id)))}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-100"
              >
                <Trash2 className="h-3 w-3" />
                حذف تنبيهات المتأخرات
              </button>
            )}
          </div>
          {overdueTickets.length === 0 ? (
            <p className="text-xs text-sky-900/70">لا توجد تنبيهات صيانة متأخرة حالياً.</p>
          ) : (
            <div className="space-y-1.5 max-h-96 overflow-y-auto">
              {overdueTickets.map((t) => {
                const ms = getRecordMs(t.createdAt);
                const days = ms ? Math.floor((Date.now() - ms) / 86400000) : 5;
                return (
                  <div
                    key={t.id}
                    className="rounded-xl border border-sky-200 bg-white px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-slate-900 truncate">
                        {t.ticketCode} · {t.customerName}
                      </p>
                      <p className="text-slate-500 text-[11px] truncate">
                        {t.deviceType} {t.deviceBrand} · {TICKET_STATUS_LABELS[t.status]}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="rounded-lg bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-900">
                        متأخر {days} أيام
                      </span>
                      {onDismissKeys && (
                        <button
                          type="button"
                          title="حذف هذا التنبيه"
                          onClick={() => onDismissKeys([overdueAlertKey(t.id)])}
                          className="rounded-lg border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 4. Daily Staff Activity Log (Auto-cleared after 12:00 AM midnight!) */}
      {isOwner && (
        <div className="rounded-2xl border border-indigo-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-indigo-950 flex items-center gap-2">
              <History className="h-5 w-5 text-indigo-600" />
              سجل إصدارات اليوم للموظفين (تاريخ {todayKey})
            </h4>
            <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-[11px] font-semibold text-indigo-800">
              <AlertTriangle className="h-3.5 w-3.5" />
              يُصفّر ويُحذف تلقائياً كل يوم بعد الساعة 12:00 ليلاً
            </span>
          </div>

          {todayLogs.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              لم يتم إصدار فواتير أو عروض أسعار من الموظفين اليوم حتى الآن.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {todayLogs.map((log) => (
                <div
                  key={log.id}
                  className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-900">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold ml-1.5 ${
                          log.actionType === 'invoice'
                            ? 'bg-sky-100 text-sky-800'
                            : log.actionType === 'quotation'
                              ? 'bg-emerald-100 text-emerald-800'
                              : log.actionType === 'feedback'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-indigo-100 text-indigo-800'
                        }`}
                      >
                        {log.actionType === 'invoice'
                          ? 'فاتورة'
                          : log.actionType === 'quotation'
                            ? 'عرض سعر'
                            : log.actionType === 'feedback'
                              ? 'رأي/شكوى'
                              : 'طباعة'}
                      </span>
                      {log.summary}
                    </p>
                    <p className="text-slate-500 mt-0.5">
                      بواسطة: <strong>{log.actorName}</strong> · العميل: {log.customerName} ·{' '}
                      {log.documentCode}
                    </p>
                  </div>
                  <div className="text-end">
                    {typeof log.amount === 'number' && log.amount > 0 && (
                      <p className="font-extrabold text-slate-900 tabular-nums">
                        {formatOMR(log.amount)}
                      </p>
                    )}
                    <p className="text-[11px] text-slate-400">{formatShortDate(log.createdAt)}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
