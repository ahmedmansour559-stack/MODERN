import React, { useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BookOpenCheck,
  Calendar,
  Download,
  FileSpreadsheet,
  FileText,
  Landmark,
  Printer,
  Receipt,
  Scale,
  Search,
  ShoppingBag,
  Wrench,
} from 'lucide-react';
import type { Timestamp } from 'firebase/firestore';
import { exportTableToExcel } from '../lib/excelUtils';
import { smartMatch } from '../lib/smartSearch';
import {
  formatOMR,
  getTodayDayKey,
  INVOICE_STATUS_LABELS,
  isTreasuryOpeningRecord,
  QUOTATION_STATUS_LABELS,
  TICKET_STATUS_LABELS,
  TREASURY_ACCOUNT_LABELS,
  type CustomerReceiptRecord,
  type DailyActivityLog,
  type ExpenseRecord,
  type Invoice,
  type MaintenanceTicket,
  type OrderRecord,
  type PurchaseRecord,
  type Quotation,
  type ReturnRecord,
  type ToastTone,
  type TreasuryAccount,
  type TreasuryTransfer,
} from '../types';

interface DailyJournalReportPanelProps {
  invoices: Invoice[];
  orders: OrderRecord[];
  tickets: MaintenanceTicket[];
  quotations: Quotation[];
  purchases: PurchaseRecord[];
  expenses: ExpenseRecord[];
  receipts: CustomerReceiptRecord[];
  returnsLedger: ReturnRecord[];
  transfers: TreasuryTransfer[];
  dailyLogs: DailyActivityLog[];
  isOwner: boolean;
  onNotify: (msg: string, tone?: ToastTone) => void;
}

type DateRangeMode = 'today' | 'yesterday' | 'last7' | 'custom' | 'all';
type EntryKind =
  | 'all'
  | 'invoice_paid'
  | 'invoice_credit'
  | 'receipt'
  | 'expense'
  | 'purchase'
  | 'return'
  | 'transfer'
  | 'ticket'
  | 'order'
  | 'quotation';

interface JournalEntry {
  id: string;
  timestampMs: number;
  dayKey: string;
  timeLabel: string;
  code: string;
  kind: Exclude<EntryKind, 'all'>;
  kindLabel: string;
  party: string;
  details: string;
  account: TreasuryAccount | 'none' | 'transfer';
  accountLabel: string;
  actor: string;
  inflow: number;
  outflow: number;
  creditAmount: number;
  transferFrom?: TreasuryAccount;
  transferTo?: TreasuryAccount;
  transferAmount?: number;
}

function tsToDate(ts?: Timestamp | null): Date | null {
  if (!ts) return null;
  if (typeof ts.toDate === 'function') return ts.toDate();
  if (typeof ts.seconds === 'number') return new Date(ts.seconds * 1000);
  return null;
}

function dateToDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getOffsetDayKey(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return dateToDayKey(d);
}

function formatTimeShort(d: Date | null): string {
  if (!d) return '—';
  return d.toLocaleTimeString('ar-OM-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
}

function formatDateTimeCompact(d: Date | null): string {
  if (!d) return '—';
  return d.toLocaleString('ar-OM-u-nu-latn', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const KIND_BADGE_STYLES: Record<Exclude<EntryKind, 'all'>, string> = {
  invoice_paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  invoice_credit: 'bg-amber-50 text-amber-800 border-amber-200',
  receipt: 'bg-teal-50 text-teal-700 border-teal-200',
  expense: 'bg-rose-50 text-rose-700 border-rose-200',
  purchase: 'bg-orange-50 text-orange-700 border-orange-200',
  return: 'bg-purple-50 text-purple-700 border-purple-200',
  transfer: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  ticket: 'bg-sky-50 text-sky-700 border-sky-200',
  order: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  quotation: 'bg-slate-100 text-slate-700 border-slate-200',
};

export const DailyJournalReportPanel: React.FC<DailyJournalReportPanelProps> = ({
  invoices,
  orders,
  tickets,
  quotations,
  purchases,
  expenses,
  receipts,
  returnsLedger,
  transfers,
  dailyLogs,
  isOwner,
  onNotify,
}) => {
  const todayKey = getTodayDayKey();
  const yesterdayKey = getOffsetDayKey(-1);
  const last7StartKey = getOffsetDayKey(-6);

  const [rangeMode, setRangeMode] = useState<DateRangeMode>('today');
  const [selectedDay, setSelectedDay] = useState<string>(todayKey);
  const [accountFilter, setAccountFilter] = useState<'all' | TreasuryAccount>('all');
  const [kindFilter, setKindFilter] = useState<EntryKind>('all');
  const [search, setSearch] = useState('');
  const [includeNonFinancial, setIncludeNonFinancial] = useState(true);
  const [selectedEntryIds, setSelectedEntryIds] = useState<Set<string>>(() => new Set());

  // Build unified chronological daily journal entries
  const allEntries = useMemo<JournalEntry[]>(() => {
    const list: JournalEntry[] = [];

    invoices.forEach((inv) => {
      if (inv.status === 'draft') return;
      const dt = tsToDate(inv.createdAt);
      const dayKey = dt ? dateToDayKey(dt) : todayKey;
      const isPaid = inv.status === 'paid';
      const acc: TreasuryAccount = inv.paymentAccount || 'cash';
      const itemsText = inv.items.map((it) => `${it.description} ×${it.qty}`).join('، ');
      list.push({
        id: `inv-${inv.id}`,
        timestampMs: dt ? dt.getTime() : 0,
        dayKey,
        timeLabel: rangeMode === 'today' || rangeMode === 'yesterday' || rangeMode === 'custom'
          ? formatTimeShort(dt)
          : formatDateTimeCompact(dt),
        code: inv.invoiceCode,
        kind: isPaid ? 'invoice_paid' : 'invoice_credit',
        kindLabel: isPaid ? 'فاتورة مدفوعة' : `فاتورة (${INVOICE_STATUS_LABELS[inv.status]})`,
        party: inv.customerName || 'عميل نقدي',
        details: itemsText || inv.notes || 'فاتورة مبيعات',
        account: isPaid ? acc : 'none',
        accountLabel: isPaid ? TREASURY_ACCOUNT_LABELS[acc].ar : 'آجل (على الحساب)',
        actor: inv.createdByName || '—',
        inflow: isPaid ? Number(inv.totalAmount) || 0 : 0,
        outflow: 0,
        creditAmount: !isPaid ? Number(inv.totalAmount) || 0 : 0,
      });
    });

    receipts.forEach((r) => {
      const dt = tsToDate(r.createdAt);
      const dayKey = dt ? dateToDayKey(dt) : todayKey;
      const acc: TreasuryAccount = r.paymentAccount || 'cash';
      list.push({
        id: `rec-${r.id}`,
        timestampMs: dt ? dt.getTime() : 0,
        dayKey,
        timeLabel: rangeMode === 'today' || rangeMode === 'yesterday' || rangeMode === 'custom'
          ? formatTimeShort(dt)
          : formatDateTimeCompact(dt),
        code: r.receiptCode,
        kind: 'receipt',
        kindLabel: 'سند قبض',
        party: r.customerName,
        details: [r.referenceInvoiceCode ? `مرجع: ${r.referenceInvoiceCode}` : '', r.notes]
          .filter(Boolean)
          .join(' · ') || 'تحصيل من عميل',
        account: acc,
        accountLabel: TREASURY_ACCOUNT_LABELS[acc].ar,
        actor: r.createdByName || '—',
        inflow: Number(r.amount) || 0,
        outflow: 0,
        creditAmount: 0,
      });
    });

    expenses.forEach((exp) => {
      const dt = tsToDate(exp.createdAt);
      const dayKey = dt ? dateToDayKey(dt) : todayKey;
      const acc: TreasuryAccount = exp.paymentAccount || 'cash';
      list.push({
        id: `exp-${exp.id}`,
        timestampMs: dt ? dt.getTime() : 0,
        dayKey,
        timeLabel: rangeMode === 'today' || rangeMode === 'yesterday' || rangeMode === 'custom'
          ? formatTimeShort(dt)
          : formatDateTimeCompact(dt),
        code: 'EXP',
        kind: 'expense',
        kindLabel: 'مصروف',
        party: exp.category,
        details: [exp.title, exp.notes].filter(Boolean).join(' · '),
        account: acc,
        accountLabel: TREASURY_ACCOUNT_LABELS[acc].ar,
        actor: exp.createdByName || '—',
        inflow: 0,
        outflow: Number(exp.amount) || 0,
        creditAmount: 0,
      });
    });

    purchases.forEach((p) => {
      const dt = tsToDate(p.createdAt);
      const dayKey = dt ? dateToDayKey(dt) : todayKey;
      const acc: TreasuryAccount = p.paymentAccount || 'cash';
      const paid = Number(p.paidAmount) || 0;
      const total = Number(p.totalAmount) || 0;
      const itemsText = p.items.map((it) => `${it.name} ×${it.qty}`).join('، ');
      list.push({
        id: `pur-${p.id}`,
        timestampMs: dt ? dt.getTime() : 0,
        dayKey,
        timeLabel: rangeMode === 'today' || rangeMode === 'yesterday' || rangeMode === 'custom'
          ? formatTimeShort(dt)
          : formatDateTimeCompact(dt),
        code: p.purchaseCode,
        kind: 'purchase',
        kindLabel: paid < total ? 'مشتريات (جزئي/آجل)' : 'فاتورة شراء',
        party: p.supplierName,
        details: `${itemsText || p.notes || 'مشتريات مورد'} (الإجمالي ${formatOMR(total)})`,
        account: paid > 0 ? acc : 'none',
        accountLabel: paid > 0 ? TREASURY_ACCOUNT_LABELS[acc].ar : 'آجل للمورد',
        actor: p.createdByName || '—',
        inflow: 0,
        outflow: paid,
        creditAmount: Math.max(0, total - paid),
      });
    });

    returnsLedger.forEach((ret) => {
      const dt = tsToDate(ret.createdAt);
      const dayKey = dt ? dateToDayKey(dt) : todayKey;
      const acc: TreasuryAccount = ret.paymentAccount || 'cash';
      const amt = Number(ret.totalAmount) || 0;
      const isSales = ret.returnType === 'sales';
      list.push({
        id: `ret-${ret.id}`,
        timestampMs: dt ? dt.getTime() : 0,
        dayKey,
        timeLabel: rangeMode === 'today' || rangeMode === 'yesterday' || rangeMode === 'custom'
          ? formatTimeShort(dt)
          : formatDateTimeCompact(dt),
        code: ret.returnCode,
        kind: 'return',
        kindLabel: isSales ? 'مرتجع مبيعات' : 'مرتجع مشتريات',
        party: ret.partyName,
        details: `${ret.itemName} ×${ret.qty}${ret.reason ? ` · ${ret.reason}` : ''}`,
        account: acc,
        accountLabel: TREASURY_ACCOUNT_LABELS[acc].ar,
        actor: ret.createdByName || '—',
        inflow: isSales ? 0 : amt,
        outflow: isSales ? amt : 0,
        creditAmount: 0,
      });
    });

    transfers.forEach((tr) => {
      if (isTreasuryOpeningRecord(tr)) return;
      const dt = tsToDate(tr.createdAt);
      const dayKey = dt ? dateToDayKey(dt) : todayKey;
      const amt = Number(tr.amount) || 0;
      list.push({
        id: `tr-${tr.id}`,
        timestampMs: dt ? dt.getTime() : 0,
        dayKey,
        timeLabel: rangeMode === 'today' || rangeMode === 'yesterday' || rangeMode === 'custom'
          ? formatTimeShort(dt)
          : formatDateTimeCompact(dt),
        code: 'TRF',
        kind: 'transfer',
        kindLabel: 'تحويل خزينة',
        party: `${TREASURY_ACCOUNT_LABELS[tr.fromAccount].ar} ← ${TREASURY_ACCOUNT_LABELS[tr.toAccount].ar}`,
        details: tr.notes || `تحويل داخلي بقيمة ${formatOMR(amt)}`,
        account: 'transfer',
        accountLabel: `${TREASURY_ACCOUNT_LABELS[tr.fromAccount].ar} → ${TREASURY_ACCOUNT_LABELS[tr.toAccount].ar}`,
        actor: tr.createdByName || '—',
        inflow: 0,
        outflow: 0,
        creditAmount: 0,
        transferFrom: tr.fromAccount,
        transferTo: tr.toAccount,
        transferAmount: amt,
      });
    });

    if (includeNonFinancial) {
      tickets.forEach((tk) => {
        const dt = tsToDate(tk.createdAt);
        const dayKey = dt ? dateToDayKey(dt) : todayKey;
        list.push({
          id: `tk-${tk.id}`,
          timestampMs: dt ? dt.getTime() : 0,
          dayKey,
          timeLabel: rangeMode === 'today' || rangeMode === 'yesterday' || rangeMode === 'custom'
            ? formatTimeShort(dt)
            : formatDateTimeCompact(dt),
          code: tk.ticketCode,
          kind: 'ticket',
          kindLabel: `صيانة (${TICKET_STATUS_LABELS[tk.status]})`,
          party: tk.customerName,
          details: `${tk.deviceType} ${tk.deviceBrand} — ${tk.issueSummary}${tk.quoteAmount > 0 ? ` (${formatOMR(tk.quoteAmount)})` : ''}`,
          account: 'none',
          accountLabel: tk.assignedTechName ? `فني: ${tk.assignedTechName}` : 'ورشة الصيانة',
          actor: tk.assignedTechName || 'الاستقبال',
          inflow: 0,
          outflow: 0,
          creditAmount: 0,
        });
      });

      orders.forEach((ord) => {
        const dt = tsToDate(ord.createdAt);
        const dayKey = dt ? dateToDayKey(dt) : todayKey;
        list.push({
          id: `ord-${ord.id}`,
          timestampMs: dt ? dt.getTime() : 0,
          dayKey,
          timeLabel: rangeMode === 'today' || rangeMode === 'yesterday' || rangeMode === 'custom'
            ? formatTimeShort(dt)
            : formatDateTimeCompact(dt),
          code: ord.orderCode,
          kind: 'order',
          kindLabel: 'طلب متجر',
          party: ord.customerName,
          details: `${ord.items.map((i) => `${i.name} ×${i.qty}`).join('، ')} (${formatOMR(ord.totalAmount)})`,
          account: 'none',
          accountLabel: 'المتجر الإلكتروني',
          actor: 'المتجر',
          inflow: 0,
          outflow: 0,
          creditAmount: 0,
        });
      });

      quotations.forEach((q) => {
        const dt = tsToDate(q.createdAt);
        const dayKey = dt ? dateToDayKey(dt) : todayKey;
        list.push({
          id: `qt-${q.id}`,
          timestampMs: dt ? dt.getTime() : 0,
          dayKey,
          timeLabel: rangeMode === 'today' || rangeMode === 'yesterday' || rangeMode === 'custom'
            ? formatTimeShort(dt)
            : formatDateTimeCompact(dt),
          code: q.quotationCode,
          kind: 'quotation',
          kindLabel: `عرض سعر (${QUOTATION_STATUS_LABELS[q.status]})`,
          party: q.customerName,
          details: `${q.items.map((i) => `${i.description} ×${i.qty}`).join('، ')} (${formatOMR(q.totalAmount)})`,
          account: 'none',
          accountLabel: 'عروض الأسعار',
          actor: q.createdByName || '—',
          inflow: 0,
          outflow: 0,
          creditAmount: 0,
        });
      });
    }

    return list.sort((a, b) => b.timestampMs - a.timestampMs);
  }, [
    invoices,
    receipts,
    expenses,
    purchases,
    returnsLedger,
    transfers,
    tickets,
    orders,
    quotations,
    includeNonFinancial,
    rangeMode,
    todayKey,
  ]);

  const dateMatches = (dayKey: string) => {
    if (rangeMode === 'all') return true;
    if (rangeMode === 'today') return dayKey === todayKey;
    if (rangeMode === 'yesterday') return dayKey === yesterdayKey;
    if (rangeMode === 'last7') return dayKey >= last7StartKey && dayKey <= todayKey;
    return dayKey === selectedDay;
  };

  const filteredEntries = useMemo(() => {
    return allEntries.filter((e) => {
      if (!dateMatches(e.dayKey)) return false;
      if (kindFilter !== 'all' && e.kind !== kindFilter) return false;
      if (accountFilter !== 'all') {
        if (e.kind === 'transfer') {
          if (e.transferFrom !== accountFilter && e.transferTo !== accountFilter) return false;
        } else if (e.account !== accountFilter) {
          return false;
        }
      }
      return smartMatch(
        search,
        e.code,
        e.kindLabel,
        e.party,
        e.details,
        e.accountLabel,
        e.actor,
        e.dayKey,
        e.inflow || '',
        e.outflow || '',
      );
    });
  }, [allEntries, rangeMode, selectedDay, todayKey, yesterdayKey, last7StartKey, kindFilter, accountFilter, search]);

  // Compute daily totals & account movements
  const summary = useMemo(() => {
    let totalInflow = 0;
    let totalOutflow = 0;
    let totalCreditInvoices = 0;
    let paidInvoicesTotal = 0;
    let paidInvoicesCount = 0;
    let creditInvoicesCount = 0;
    let receiptsTotal = 0;
    let receiptsCount = 0;
    let expensesTotal = 0;
    let expensesCount = 0;
    let purchasesOutflow = 0;
    let purchasesCount = 0;
    let ticketsCount = 0;
    let ordersCount = 0;
    let quotationsCount = 0;

    const accNet: Record<TreasuryAccount, { in: number; out: number; net: number }> = {
      cash: { in: 0, out: 0, net: 0 },
      bank_muscat: { in: 0, out: 0, net: 0 },
      oman_arab_bank: { in: 0, out: 0, net: 0 },
    };

    filteredEntries.forEach((e) => {
      totalInflow += e.inflow;
      totalOutflow += e.outflow;

      if (e.kind === 'invoice_paid') {
        paidInvoicesTotal += e.inflow;
        paidInvoicesCount += 1;
      } else if (e.kind === 'invoice_credit') {
        totalCreditInvoices += e.creditAmount;
        creditInvoicesCount += 1;
      } else if (e.kind === 'receipt') {
        receiptsTotal += e.inflow;
        receiptsCount += 1;
      } else if (e.kind === 'expense') {
        expensesTotal += e.outflow;
        expensesCount += 1;
      } else if (e.kind === 'purchase') {
        purchasesOutflow += e.outflow;
        purchasesCount += 1;
      } else if (e.kind === 'ticket') {
        ticketsCount += 1;
      } else if (e.kind === 'order') {
        ordersCount += 1;
      } else if (e.kind === 'quotation') {
        quotationsCount += 1;
      }

      if (e.account === 'cash' || e.account === 'bank_muscat' || e.account === 'oman_arab_bank') {
        accNet[e.account].in += e.inflow;
        accNet[e.account].out += e.outflow;
        accNet[e.account].net += e.inflow - e.outflow;
      } else if (e.kind === 'transfer' && e.transferFrom && e.transferTo && e.transferAmount) {
        accNet[e.transferFrom].out += e.transferAmount;
        accNet[e.transferFrom].net -= e.transferAmount;
        accNet[e.transferTo].in += e.transferAmount;
        accNet[e.transferTo].net += e.transferAmount;
      }
    });

    return {
      totalInflow,
      totalOutflow,
      netCashflow: totalInflow - totalOutflow,
      totalCreditInvoices,
      paidInvoicesTotal,
      paidInvoicesCount,
      creditInvoicesCount,
      receiptsTotal,
      receiptsCount,
      expensesTotal,
      expensesCount,
      purchasesOutflow,
      purchasesCount,
      ticketsCount,
      ordersCount,
      quotationsCount,
      accNet,
    };
  }, [filteredEntries]);

  const activeRangeTitle =
    rangeMode === 'today'
      ? `اليوم (${todayKey})`
      : rangeMode === 'yesterday'
        ? `أمس (${yesterdayKey})`
        : rangeMode === 'last7'
          ? `آخر 7 أيام (${last7StartKey} إلى ${todayKey})`
          : rangeMode === 'all'
            ? 'جميع الفترات'
            : `تاريخ ${selectedDay}`;

  const selectedFilteredEntries = useMemo(
    () => filteredEntries.filter((e) => selectedEntryIds.has(e.id)),
    [filteredEntries, selectedEntryIds],
  );
  const allEntriesSelected =
    filteredEntries.length > 0 && selectedFilteredEntries.length === filteredEntries.length;

  const handleExportExcel = () => {
    const target = selectedFilteredEntries.length > 0 ? selectedFilteredEntries : filteredEntries;
    if (target.length === 0) {
      onNotify('لا توجد حركات في الفترة المحددة لتصديرها.', 'warning');
      return;
    }
    const inSum = target.reduce((s, e) => s + e.inflow, 0);
    const outSum = target.reduce((s, e) => s + e.outflow, 0);
    exportTableToExcel({
      fileName: `daily-journal-${rangeMode === 'custom' ? selectedDay : rangeMode}.xlsx`,
      sheetName: 'تقرير اليومية',
      headers: [
        'التاريخ',
        'الوقت',
        'الكود',
        'النوع',
        'الطرف',
        'البيان',
        'الحساب',
        'الموظف',
        'وارد (ر.ع.)',
        'صادر (ر.ع.)',
      ],
      rows: target.map((e) => [
        e.dayKey,
        e.timeLabel,
        e.code,
        e.kindLabel,
        e.party,
        e.details,
        e.accountLabel,
        e.actor,
        Number(e.inflow.toFixed(3)),
        Number(e.outflow.toFixed(3)),
      ]),
      totalsRow: [
        '',
        '',
        '',
        'الإجمالي',
        activeRangeTitle,
        `الصافي: ${(inSum - outSum).toFixed(3)} ر.ع.`,
        '',
        `${target.length} حركة`,
        Number(inSum.toFixed(3)),
        Number(outSum.toFixed(3)),
      ],
    });
    onNotify(
      selectedFilteredEntries.length > 0
        ? `تم تصدير ${selectedFilteredEntries.length} حركة محددة من اليومية إلى Excel`
        : `تم تصدير ${target.length} حركة من تقرير اليومية إلى Excel`,
      'success',
    );
  };

  return (
    <div className="font-formal space-y-2.5">
      {/* Header Bar */}
      <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
            <BookOpenCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 flex items-center gap-2">
              تقرير اليومية الشامل
              <span className="rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                {activeRangeTitle}
              </span>
            </h2>
            <p className="text-[11px] text-slate-500">
              كشف تفصيلي لحركة الخزينة والبنوك والفواتير والمقبوضات والمصروفات والعمليات اليومية ({isOwner ? 'عرض مدير النظام' : 'عرض بصلاحية تقرير اليومية'})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 print:hidden">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
          >
            <Download className="h-3.5 w-3.5" />
            {selectedFilteredEntries.length > 0
              ? `تصدير المحدد (${selectedFilteredEntries.length}) Excel`
              : 'تصدير Excel'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
          >
            <Printer className="h-3.5 w-3.5" />
            طباعة اليومية
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-2 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex flex-wrap items-center gap-1 text-xs">
          {(
            [
              { id: 'today', label: 'اليوم' },
              { id: 'yesterday', label: 'أمس' },
              { id: 'last7', label: 'آخر 7 أيام' },
              { id: 'all', label: 'الكل' },
            ] as const
          ).map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setRangeMode(btn.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-colors ${
                rangeMode === btn.id
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {btn.label}
            </button>
          ))}
          <div className="relative inline-flex items-center">
            <Calendar className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="date"
              value={selectedDay}
              onChange={(e) => {
                setSelectedDay(e.target.value);
                setRangeMode('custom');
              }}
              className={`rounded-lg border pr-7 pl-2 py-1 text-xs font-semibold ${
                rangeMode === 'custom'
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 flex-1 justify-end min-w-[240px]">
          <div className="relative flex-1 min-w-[160px] max-w-[260px]">
            <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث ذكي بأي جزء من النص..."
              className="w-full rounded-lg border border-slate-200 bg-white pr-8 pl-2.5 py-1 text-xs"
            />
          </div>
          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value as 'all' | TreasuryAccount)}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700"
          >
            <option value="all">كل الحسابات</option>
            {(Object.keys(TREASURY_ACCOUNT_LABELS) as TreasuryAccount[]).map((acc) => (
              <option key={acc} value={acc}>
                {TREASURY_ACCOUNT_LABELS[acc].ar}
              </option>
            ))}
          </select>
          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as EntryKind)}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-700"
          >
            <option value="all">كل الحركات</option>
            <option value="invoice_paid">فواتير مدفوعة</option>
            <option value="invoice_credit">فواتير آجلة</option>
            <option value="receipt">مقبوضات العملاء</option>
            <option value="expense">مصروفات</option>
            <option value="purchase">مشتريات</option>
            <option value="return">مرتجعات</option>
            <option value="transfer">تحويلات خزينة</option>
            <option value="ticket">كروت صيانة</option>
            <option value="order">طلبات المتجر</option>
            <option value="quotation">عروض أسعار</option>
          </select>
          <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 cursor-pointer bg-white border border-slate-200 rounded-lg px-2 py-1">
            <input
              type="checkbox"
              checked={includeNonFinancial}
              onChange={(e) => setIncludeNonFinancial(e.target.checked)}
              className="h-3.5 w-3.5 accent-indigo-600"
            />
            العمليات التشغيلية
          </label>
        </div>
      </div>

      {/* Top Financial KPI Strip (~10% tighter boxes + clearer formal typography) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[12px] font-bold text-emerald-900 flex items-center gap-1 leading-snug">
              <ArrowDownCircle className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
              <span className="truncate">إجمالي الوارد (مبيعات + قبض)</span>
            </p>
            <p className="text-[15px] sm:text-base font-extrabold text-emerald-950 tabular-nums whitespace-nowrap mt-0.5">
              +{formatOMR(summary.totalInflow)}
            </p>
          </div>
          <span className="text-[10.5px] font-bold text-emerald-800 bg-white/90 border border-emerald-200 rounded-md px-1.5 py-0.5 tabular-nums whitespace-nowrap shrink-0">
            {summary.paidInvoicesCount + summary.receiptsCount} حركة
          </span>
        </div>

        <div className="rounded-xl border border-rose-200 bg-rose-50/75 px-3 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[12px] font-bold text-rose-900 flex items-center gap-1 leading-snug">
              <ArrowUpCircle className="h-3.5 w-3.5 shrink-0 text-rose-700" />
              <span className="truncate">إجمالي الصادر (مصروفات + شراء)</span>
            </p>
            <p className="text-[15px] sm:text-base font-extrabold text-rose-950 tabular-nums whitespace-nowrap mt-0.5">
              -{formatOMR(summary.totalOutflow)}
            </p>
          </div>
          <span className="text-[10.5px] font-bold text-rose-800 bg-white/90 border border-rose-200 rounded-md px-1.5 py-0.5 tabular-nums whitespace-nowrap shrink-0">
            {summary.expensesCount + summary.purchasesCount} حركة
          </span>
        </div>

        <div
          className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${
            summary.netCashflow >= 0
              ? 'border-indigo-200 bg-indigo-50/80'
              : 'border-rose-300 bg-rose-100/65'
          }`}
        >
          <div className="min-w-0">
            <p className="text-[12px] font-bold text-indigo-950 flex items-center gap-1 leading-snug">
              <Scale className="h-3.5 w-3.5 shrink-0 text-indigo-700" />
              <span className="truncate">صافي حركة اليومية</span>
            </p>
            <p
              className={`text-[15px] sm:text-base font-extrabold tabular-nums whitespace-nowrap mt-0.5 ${
                summary.netCashflow >= 0 ? 'text-indigo-950' : 'text-rose-800'
              }`}
            >
              {summary.netCashflow >= 0 ? '+' : '-'}
              {formatOMR(Math.abs(summary.netCashflow))}
            </p>
          </div>
          <span className="text-[10.5px] font-bold text-indigo-800 bg-white/90 border border-indigo-200 rounded-md px-1.5 py-0.5 tabular-nums whitespace-nowrap shrink-0">
            {filteredEntries.length} سجل
          </span>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/75 px-3 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[12px] font-bold text-amber-950 flex items-center gap-1 leading-snug">
              <FileText className="h-3.5 w-3.5 shrink-0 text-amber-700" />
              <span className="truncate">فواتير آجلة (على الحساب)</span>
            </p>
            <p className="text-[15px] sm:text-base font-extrabold text-amber-950 tabular-nums whitespace-nowrap mt-0.5">
              {formatOMR(summary.totalCreditInvoices)}
            </p>
          </div>
          <span className="text-[10.5px] font-bold text-amber-900 bg-white/90 border border-amber-200 rounded-md px-1.5 py-0.5 tabular-nums whitespace-nowrap shrink-0">
            {summary.creditInvoicesCount} فاتورة
          </span>
        </div>
      </div>

      {/* Treasury Account Breakdown + Document Counts Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2">
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(['cash', 'bank_muscat', 'oman_arab_bank'] as TreasuryAccount[]).map((acc) => {
            const m = summary.accNet[acc];
            return (
              <div
                key={acc}
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1 truncate">
                    <Landmark className="h-3 w-3 text-slate-400 shrink-0" />
                    {TREASURY_ACCOUNT_LABELS[acc].ar}
                  </span>
                  <span
                    className={`text-xs font-extrabold tabular-nums ${
                      m.net >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {m.net >= 0 ? '+' : '-'}
                    {formatOMR(Math.abs(m.net))}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1 tabular-nums">
                  <span className="text-emerald-700">وارد: {formatOMR(m.in)}</span>
                  <span className="text-rose-600">صادر: {formatOMR(m.out)}</span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 text-slate-700 font-semibold">
            <Receipt className="h-3.5 w-3.5 text-teal-600" />
            مقبوضات: <strong className="tabular-nums text-teal-700">{formatOMR(summary.receiptsTotal)}</strong> ({summary.receiptsCount})
          </span>
          <span className="inline-flex items-center gap-1 text-slate-700 font-semibold">
            <Wrench className="h-3.5 w-3.5 text-sky-600" />
            صيانة: <strong className="tabular-nums">{summary.ticketsCount}</strong>
          </span>
          <span className="inline-flex items-center gap-1 text-slate-700 font-semibold">
            <ShoppingBag className="h-3.5 w-3.5 text-cyan-600" />
            طلبات: <strong className="tabular-nums">{summary.ordersCount}</strong>
          </span>
          <span className="inline-flex items-center gap-1 text-slate-700 font-semibold">
            <FileSpreadsheet className="h-3.5 w-3.5 text-indigo-600" />
            عروض: <strong className="tabular-nums">{summary.quotationsCount}</strong>
          </span>
        </div>
      </div>

      {/* Main Chronological Daily Journal Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-3.5 py-2 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2">
          <h3 className="text-xs font-extrabold text-slate-800">
            سجل حركات اليومية التفصيلي ({filteredEntries.length})
          </h3>
          <span className="text-[11px] font-bold text-slate-500 tabular-nums">
            وارد: <strong className="text-emerald-700">{formatOMR(summary.totalInflow)}</strong> · صادر:{' '}
            <strong className="text-rose-700">{formatOMR(summary.totalOutflow)}</strong>
          </span>
        </div>

        {selectedFilteredEntries.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50/90 border-b border-emerald-200 px-3.5 py-1.5 text-xs print:hidden">
            <div className="flex flex-wrap items-center gap-2 font-bold text-emerald-950">
              <span>تم تحديد {selectedFilteredEntries.length} حركة</span>
              <span className="text-emerald-700 tabular-nums">
                وارد: +{formatOMR(selectedFilteredEntries.reduce((s, e) => s + e.inflow, 0))} · صادر: -
                {formatOMR(selectedFilteredEntries.reduce((s, e) => s + e.outflow, 0))}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedEntryIds(new Set())}
              className="rounded-md border border-emerald-300 bg-white px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
            >
              إلغاء التحديد
            </button>
          </div>
        )}

        {filteredEntries.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            لا توجد حركات مسجّلة في هذه الفترة أو المطابقة للبحث.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right border-collapse">
              <thead className="bg-slate-50 text-[11px] text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-2 py-2 w-8 text-center print:hidden">
                    <input
                      type="checkbox"
                      checked={allEntriesSelected}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedEntryIds(new Set(filteredEntries.map((en) => en.id)));
                        } else {
                          setSelectedEntryIds(new Set());
                        }
                      }}
                      aria-label="تحديد جميع حركات اليومية"
                      className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                    />
                  </th>
                  <th className="px-2.5 py-2 font-bold whitespace-nowrap">الوقت</th>
                  <th className="px-2.5 py-2 font-bold whitespace-nowrap">الكود</th>
                  <th className="px-2.5 py-2 font-bold whitespace-nowrap">النوع</th>
                  <th className="px-2.5 py-2 font-bold whitespace-nowrap">الطرف</th>
                  <th className="px-2.5 py-2 font-bold">البيان</th>
                  <th className="px-2.5 py-2 font-bold whitespace-nowrap">الحساب</th>
                  <th className="px-2.5 py-2 font-bold whitespace-nowrap">الموظف</th>
                  <th className="px-2.5 py-2 font-bold whitespace-nowrap text-emerald-700">وارد (+)</th>
                  <th className="px-2.5 py-2 font-bold whitespace-nowrap text-rose-700">صادر (-)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEntries.map((entry) => {
                  const isChecked = selectedEntryIds.has(entry.id);
                  return (
                  <tr
                    key={entry.id}
                    className={`transition-colors ${
                      isChecked ? 'bg-emerald-50/70' : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="px-2 py-1.5 text-center print:hidden">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {
                          setSelectedEntryIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(entry.id)) next.delete(entry.id);
                            else next.add(entry.id);
                            return next;
                          });
                        }}
                        aria-label={`تحديد الحركة ${entry.code}`}
                        className="h-4 w-4 rounded accent-emerald-600 cursor-pointer"
                      />
                    </td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap text-slate-500 tabular-nums text-[11px]">
                      {entry.timeLabel}
                    </td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap font-mono font-bold text-slate-700 text-[11px]">
                      {entry.code}
                    </td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap">
                      <span
                        className={`inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${KIND_BADGE_STYLES[entry.kind]}`}
                      >
                        {entry.kindLabel}
                      </span>
                    </td>
                    <td className="px-2.5 py-1.5 font-bold text-slate-900 whitespace-nowrap max-w-[150px] truncate">
                      {entry.party}
                    </td>
                    <td className="px-2.5 py-1.5 text-slate-600 max-w-[260px] truncate" title={entry.details}>
                      {entry.details}
                    </td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap text-[11px] text-slate-600">
                      {entry.accountLabel}
                    </td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap text-[11px] text-slate-500">
                      {entry.actor}
                    </td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap font-extrabold text-emerald-700 tabular-nums">
                      {entry.inflow > 0 ? `+${formatOMR(entry.inflow)}` : '—'}
                    </td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap font-extrabold text-rose-700 tabular-nums">
                      {entry.outflow > 0 ? `-${formatOMR(entry.outflow)}` : '—'}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-slate-100/80 border-t-2 border-slate-200 font-extrabold text-xs">
                <tr>
                  <td colSpan={8} className="px-3 py-2 text-slate-800">
                    إجمالي الفترة ({filteredEntries.length} حركة) · الصافي:{' '}
                    <span
                      className={`tabular-nums ${
                        summary.netCashflow >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {summary.netCashflow >= 0 ? '+' : '-'}
                      {formatOMR(Math.abs(summary.netCashflow))}
                    </span>
                  </td>
                  <td className="px-2.5 py-2 whitespace-nowrap text-emerald-700 tabular-nums">
                    +{formatOMR(summary.totalInflow)}
                  </td>
                  <td className="px-2.5 py-2 whitespace-nowrap text-rose-700 tabular-nums">
                    -{formatOMR(summary.totalOutflow)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Today's Staff Activity Log (if any) */}
      {rangeMode === 'today' && dailyLogs.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 space-y-1.5">
          <h4 className="text-xs font-extrabold text-slate-800">
            سجل أنشطة الموظفين اليوم ({dailyLogs.length})
          </h4>
          <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto">
            {dailyLogs.slice(0, 20).map((log) => (
              <div key={log.id} className="py-1 flex items-center justify-between gap-2 text-[11px]">
                <div className="min-w-0 truncate">
                  <span className="font-bold text-indigo-700">{log.actorName}</span>
                  <span className="text-slate-400 mx-1">·</span>
                  <span className="text-slate-700">{log.summary}</span>
                </div>
                <span className="font-mono text-slate-400 shrink-0">{log.documentCode}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
