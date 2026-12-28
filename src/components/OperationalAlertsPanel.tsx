import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Bell,
  Clock,
  History,
  MessageCircle,
  PackageX,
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
  type DailyActivityLog,
  type MaintenanceTicket,
  type Product,
} from '../types';

export const lowStockAlertKey = (productId: string) => `low:${productId}`;
export const overdueAlertKey = (ticketId: string) => `overdue:${ticketId}`;
export const unclaimed30AlertKey = (ticketId: string) => `unclaimed30:${ticketId}`;

interface OperationalAlertsPanelProps {
  products: Product[];
  tickets: MaintenanceTicket[];
  dailyLogs: DailyActivityLog[];
  isOwner: boolean;
  dismissedKeys?: Set<string>;
  onDismissKeys?: (keys: string[]) => void;
  onRestoreDismissed?: () => void;
}

export function getOperationalAlertsSummary(
  products: Product[],
  tickets: MaintenanceTicket[],
  dismissedKeys?: Set<string>,
) {
  const now = Date.now();
  const isDismissed = (key: string) => Boolean(dismissedKeys?.has(key));

  const allLowStock = products.filter((p) => p.stockQty <= 3);
  const openTickets = tickets.filter((t) => t.status !== 'delivered' && t.status !== 'cancelled');

  const allOverdueTickets = openTickets.filter((t) => {
    const ms = t.createdAt?.toMillis ? t.createdAt.toMillis() : now;
    const days = (now - ms) / 86400000;
    return days >= 5 && days < 30;
  });

  const allUnclaimed30Days = openTickets.filter((t) => {
    const ms = t.createdAt?.toMillis ? t.createdAt.toMillis() : now;
    const days = (now - ms) / 86400000;
    return days >= 30;
  });

  const lowStock = allLowStock.filter((p) => !isDismissed(lowStockAlertKey(p.id)));
  const overdueTickets = allOverdueTickets.filter((t) => !isDismissed(overdueAlertKey(t.id)));
  const unclaimed30Days = allUnclaimed30Days.filter((t) => !isDismissed(unclaimed30AlertKey(t.id)));

  const rawTotalAlerts =
    allLowStock.length + allOverdueTickets.length + allUnclaimed30Days.length;
  const totalAlerts = lowStock.length + overdueTickets.length + unclaimed30Days.length;

  return {
    lowStock,
    overdueTickets,
    unclaimed30Days,
    totalAlerts,
    rawTotalAlerts,
    dismissedCount: Math.max(0, rawTotalAlerts - totalAlerts),
  };
}

export const OperationalAlertsPanel: React.FC<OperationalAlertsPanelProps> = ({
  products,
  tickets,
  dailyLogs,
  isOwner,
  dismissedKeys,
  onDismissKeys,
  onRestoreDismissed,
}) => {
  const todayKey = getTodayDayKey();
  const { lowStock, overdueTickets, unclaimed30Days, totalAlerts, dismissedCount } = useMemo(
    () => getOperationalAlertsSummary(products, tickets, dismissedKeys),
    [products, tickets, dismissedKeys],
  );

  const todayLogs = useMemo(
    () => dailyLogs.filter((l) => l.dayKey === todayKey),
    [dailyLogs, todayKey],
  );

  const allVisibleKeys = useMemo(
    () => [
      ...lowStock.map((p) => lowStockAlertKey(p.id)),
      ...overdueTickets.map((t) => overdueAlertKey(t.id)),
      ...unclaimed30Days.map((t) => unclaimed30AlertKey(t.id)),
    ],
    [lowStock, overdueTickets, unclaimed30Days],
  );

  const build30DayPoliteWhatsApp = (t: MaintenanceTicket) => {
    const days = t.createdAt?.toMillis
      ? Math.floor((Date.now() - t.createdAt.toMillis()) / 86400000)
      : 30;
    const msg = [
      `السلام عليكم ورحمة الله وبركاته، عميلنا العزيز ${t.customerName}،`,
      `تحية طيبة من ${SHOP_INFO.fullTitle}.`,
      `نود تذكيركم بلطف بوجود جهازكم (${t.deviceType} ${t.deviceBrand}) المسجّل برقم تذكرة ${t.ticketCode} لدينا منذ ${days} يوماً.`,
      `نرجو التكرم بزيارة المركز لاستلام جهازكم في أقرب وقت ممكن، وننوّه شاكرين بأنه وفقاً لشروط الاستلام فإن المركز غير مسؤول عن الأجهزة التي تتجاوز 30 يوماً داخل المركز.`,
      `نسعد بخدمتكم دائماً — هواتفنا: ${SHOP_INFO.phonesLine}`,
    ].join('\n');
    return buildWhatsAppUrl(msg, t.customerPhone);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Bell className="h-5 w-5 text-amber-600" />
            التنبيهات الذكية والسجل اليومي للإدارة
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            متابعة تلقائية للنواقص، الصيانة المتأخرة، الأجهزة التي تجاوزت 30 يوماً، وسجل حركات الموظفين لليوم.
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
              const days = t.createdAt?.toMillis
                ? Math.floor((Date.now() - t.createdAt.toMillis()) / 86400000)
                : 30;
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 2. Low Stock Alerts (AMBER) */}
        <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-amber-950 flex items-center gap-2">
              <PackageX className="h-5 w-5 text-amber-600" />
              أصناف قاربت على النفاد ({lowStock.length})
            </h4>
            {onDismissKeys && lowStock.length > 0 && (
              <button
                type="button"
                onClick={() => onDismissKeys(lowStock.map((p) => lowStockAlertKey(p.id)))}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
              >
                <Trash2 className="h-3 w-3" />
                حذف تنبيهات النواقص
              </button>
            )}
          </div>
          {lowStock.length === 0 ? (
            <p className="text-xs text-amber-900/70">لا توجد تنبيهات نواقص نشطة حالياً.</p>
          ) : (
            <div className="space-y-1.5 max-h-96 overflow-y-auto">
              {lowStock.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-amber-200 bg-white px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-slate-900 truncate">{p.name}</p>
                    <p className="text-slate-500 text-[11px] truncate">{p.brand}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                        p.stockQty === 0
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {p.stockQty === 0 ? 'نفد المخزون' : `متبقي ${p.stockQty}`}
                    </span>
                    {onDismissKeys && (
                      <button
                        type="button"
                        title="حذف تنبيه هذا الصنف"
                        onClick={() => onDismissKeys([lowStockAlertKey(p.id)])}
                        className="rounded-lg border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 3. Overdue Maintenance (> 5 days) */}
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
                const days = t.createdAt?.toMillis
                  ? Math.floor((Date.now() - t.createdAt.toMillis()) / 86400000)
                  : 5;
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
