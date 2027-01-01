import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Building2,
  Download,
  MessageCircle,
  Phone,
  Printer,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { SHOP_INFO } from '../data/catalog';
import {
  describeDualNetCombined,
  normalizeDualName,
  normalizeDualPhone,
  type DualPartyIndex,
  type DualPartyMatch,
} from '../lib/dualPartyUtils';
import { exportTableToExcel } from '../lib/excelUtils';
import { sanitizeImageDataUrl } from '../lib/sanitize';
import { isTimestampInWindow, tsToLocalYmd, type ResolvedDateWindow } from '../lib/reportDateUtils';
import {
  formatOMR,
  formatShortDate,
  getExpenseDetails,
  TREASURY_ACCOUNT_LABELS,
  type ExpenseRecord,
  type PurchaseRecord,
  type ReturnRecord,
  type Supplier,
  type ToastTone,
} from '../types';
import { SearchableEntitySelect, type EntityOption } from './SearchableEntitySelect';
import { getOfficialStampDataUrl } from './CompanyStamp';
import type { PrintableVoucher } from './VoucherPrintModal';

interface SupplierStatementReportProps {
  suppliers: Supplier[];
  purchases: PurchaseRecord[];
  expenses: ExpenseRecord[];
  returnsLedger: ReturnRecord[];
  dateWindow: ResolvedDateWindow;
  selectedSupplierKey: string;
  onSelectSupplierKey: (key: string) => void;
  dualPartyIndex?: DualPartyIndex;
  ownerSignature?: string;
  ownerName?: string;
  onOpenCustomerStatement?: (customerKey: string) => void;
  onOpenVoucherPrint: (voucher: PrintableVoucher) => void;
  onNotify: (msg: string, tone?: ToastTone) => void;
}

interface UnifiedSupplierProfile {
  key: string;
  supplierId?: string;
  name: string;
  phone: string;
  phoneKey: string;
  company?: string;
  taxNumber?: string;
  address?: string;
  email?: string;
  notes?: string;
  openingBalance: number;
  livePayable: number;
  txCount: number;
}

type SupplierStatementKind = 'opening' | 'purchase' | 'payment_voucher' | 'return';

interface SupplierStatementRow {
  id: string;
  kind: SupplierStatementKind;
  dateMs: number;
  dateStr: string;
  docCode: string;
  typeLabel: string;
  description: string;
  itemsSummary: string;
  paymentLabel: string;
  /** Credit to supplier (له — purchases) */
  creditToSupplier: number;
  /** Debit / paid to supplier (عليه / مدفوع له — immediate purchase payments & payment vouchers) */
  debitPaid: number;
  /** + increases what we owe supplier, - decreases what we owe supplier */
  balanceEffect: number;
  runningBalance: number;
  expenseRecord?: ExpenseRecord;
}

function toWaDigits(phone?: string): string {
  const western = (phone || '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  const d = western.replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) return d.slice(2);
  if (d.startsWith('968')) return d;
  if (d.length === 8) return `968${d}`;
  return d;
}

function tsToMs(ts?: { toMillis?: () => number; seconds?: number } | Date | null): number {
  if (!ts) return 0;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

export const SupplierStatementReport: React.FC<SupplierStatementReportProps> = ({
  suppliers,
  purchases,
  expenses,
  returnsLedger,
  dateWindow,
  selectedSupplierKey,
  onSelectSupplierKey,
  dualPartyIndex,
  ownerSignature = '',
  ownerName = 'المالك / الإدارة',
  onOpenCustomerStatement,
  onOpenVoucherPrint,
  onNotify,
}) => {
  const [kindFilter, setKindFilter] = useState<'all' | 'purchases' | 'vouchers' | 'returns'>('all');
  const [showItemDetails, setShowItemDetails] = useState(true);
  const [useAllTime, setUseAllTime] = useState(false);
  const [supplierInputText, setSupplierInputText] = useState('');
  const [showStamp, setShowStamp] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('mtc_statement_show_stamp_v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const toggleShowStamp = (checked: boolean) => {
    setShowStamp(checked);
    try {
      localStorage.setItem('mtc_statement_show_stamp_v1', checked ? '1' : '0');
    } catch {
      // ignore
    }
  };

  // Unified supplier directory (registered suppliers + walk-in purchase/voucher suppliers)
  const unifiedSuppliers = useMemo<UnifiedSupplierProfile[]>(() => {
    const list: UnifiedSupplierProfile[] = [];
    const byId = new Map<string, UnifiedSupplierProfile>();
    const byPhone = new Map<string, UnifiedSupplierProfile>();
    const byName = new Map<string, UnifiedSupplierProfile>();

    const register = (p: UnifiedSupplierProfile) => {
      list.push(p);
      if (p.supplierId) byId.set(p.supplierId, p);
      if (p.phoneKey.length >= 7 && !byPhone.has(p.phoneKey)) byPhone.set(p.phoneKey, p);
      const nk = normalizeDualName(p.name);
      if (nk && !byName.has(nk)) byName.set(nk, p);
    };

    const findOrAdd = (id?: string, phone?: string, name?: string): UnifiedSupplierProfile | null => {
      if (id && byId.has(id)) return byId.get(id)!;
      const pk = normalizeDualPhone(phone);
      if (pk.length >= 7 && byPhone.has(pk)) return byPhone.get(pk)!;
      const nk = normalizeDualName(name);
      if (nk && byName.has(nk)) return byName.get(nk)!;
      if (!nk && pk.length < 7) return null;
      const prof: UnifiedSupplierProfile = {
        key: pk.length >= 7 ? `phone:${pk}` : `name:${nk}`,
        name: (name || phone || 'مورد').trim(),
        phone: (phone || '').trim(),
        phoneKey: pk,
        openingBalance: 0,
        livePayable: 0,
        txCount: 0,
      };
      register(prof);
      return prof;
    };

    suppliers.forEach((s) => {
      const opening = Number(s.openingBalance) || 0;
      register({
        key: `supplier:${s.id}`,
        supplierId: s.id,
        name: s.name.trim(),
        phone: (s.phone || '').trim(),
        phoneKey: normalizeDualPhone(s.phone),
        company: s.company,
        taxNumber: s.taxNumber,
        address: s.address,
        email: s.email,
        notes: s.notes,
        openingBalance: opening,
        livePayable: opening,
        txCount: 0,
      });
    });

    purchases.forEach((p) => {
      const prof = findOrAdd(p.supplierId, p.supplierPhone, p.supplierName);
      if (!prof) return;
      prof.txCount += 1;
      prof.livePayable += (Number(p.totalAmount) || 0) - (Number(p.paidAmount) || 0);
    });

    expenses
      .filter((e) => e.isSupplierPayment)
      .forEach((e) => {
        const prof = findOrAdd(e.supplierId, undefined, e.supplierName);
        if (!prof) return;
        prof.txCount += 1;
        prof.livePayable -= Number(e.amount) || 0;
      });

    returnsLedger
      .filter((r) => r.returnType === 'purchase')
      .forEach((ret) => {
        const prof = findOrAdd(undefined, ret.partyPhone, ret.partyName);
        if (prof) prof.txCount += 1;
      });

    return list
      .map((s) => ({ ...s, livePayable: Number(s.livePayable.toFixed(3)) }))
      .sort((a, b) => {
        if (Math.abs(b.livePayable) !== Math.abs(a.livePayable)) {
          return Math.abs(b.livePayable) - Math.abs(a.livePayable);
        }
        if (b.txCount !== a.txCount) return b.txCount - a.txCount;
        return a.name.localeCompare(b.name, 'ar');
      });
  }, [suppliers, purchases, expenses, returnsLedger]);

  const supplierOptions = useMemo<EntityOption[]>(
    () =>
      unifiedSuppliers.map((s) => {
        const dual = s.supplierId ? dualPartyIndex?.bySupplierId.get(s.supplierId) : undefined;
        return {
          id: s.key,
          label: s.name,
          sublabel: [
            s.phone || 'بدون هاتف',
            s.company,
            `${s.txCount} حركة`,
            dual ? 'مورد وعميل' : '',
          ]
            .filter(Boolean)
            .join(' · '),
          badge:
            s.livePayable > 0.001
              ? `له ${formatOMR(s.livePayable)}`
              : s.livePayable < -0.001
                ? `لنا ${formatOMR(Math.abs(s.livePayable))}`
                : 'خالص',
          searchText: `${s.phone} ${s.phoneKey} ${s.company || ''} ${s.taxNumber || ''} ${dual ? 'مشترك عميل مورد' : ''}`,
        };
      }),
    [unifiedSuppliers, dualPartyIndex],
  );

  const activeSupplier = useMemo(() => {
    if (!selectedSupplierKey) return null;
    const direct = unifiedSuppliers.find(
      (s) => s.key === selectedSupplierKey || s.supplierId === selectedSupplierKey,
    );
    return direct || null;
  }, [unifiedSuppliers, selectedSupplierKey]);

  useEffect(() => {
    if (!selectedSupplierKey) {
      setSupplierInputText('');
      return;
    }
    if (activeSupplier?.name) {
      setSupplierInputText(activeSupplier.name);
    }
  }, [selectedSupplierKey, activeSupplier?.name]);

  const dualMatch: DualPartyMatch | null = useMemo(() => {
    if (!activeSupplier?.supplierId || !dualPartyIndex) return null;
    return dualPartyIndex.bySupplierId.get(activeSupplier.supplierId) || null;
  }, [activeSupplier, dualPartyIndex]);

  const matchesActiveSupplier = (id?: string, phone?: string, name?: string): boolean => {
    if (!activeSupplier) return false;
    if (id && activeSupplier.supplierId && id === activeSupplier.supplierId) return true;
    const pk = normalizeDualPhone(phone);
    if (pk.length >= 7 && activeSupplier.phoneKey.length >= 7 && pk === activeSupplier.phoneKey) {
      return true;
    }
    const nk = normalizeDualName(name);
    if (nk && nk === normalizeDualName(activeSupplier.name)) return true;
    return false;
  };

  // Build chronological supplier statement
  const statement = useMemo(() => {
    if (!activeSupplier) {
      return {
        broughtForward: 0,
        rows: [] as SupplierStatementRow[],
        totalPurchases: 0,
        totalPaidOnPurchases: 0,
        totalVouchersPaid: 0,
        totalReturns: 0,
        totalCreditPeriod: 0,
        totalDebitPeriod: 0,
        endingBalance: 0,
        purchasesCount: 0,
        vouchersCount: 0,
        returnsCount: 0,
      };
    }

    const isAllTimeWindow = !dateWindow.fromStr && !dateWindow.toStr;
    const effectiveAllTime = useAllTime || isAllTimeWindow;
    const fromYmd = !effectiveAllTime ? dateWindow.fromStr : '';
    const toYmd = !effectiveAllTime ? dateWindow.toStr : '';

    type RawEntry = Omit<SupplierStatementRow, 'runningBalance'> & {
      inWindow: boolean;
      beforeWindow: boolean;
    };
    const rawEntries: RawEntry[] = [];

    // 1. Purchase Invoices
    purchases.forEach((p) => {
      if (!matchesActiveSupplier(p.supplierId, p.supplierPhone, p.supplierName)) return;
      const ms = tsToMs(p.createdAt);
      const ymd = tsToLocalYmd(p.createdAt);
      const inWin = effectiveAllTime || isTimestampInWindow(p.createdAt, fromYmd, toYmd);
      const beforeWin = Boolean(fromYmd && ymd && ymd < fromYmd);
      const total = Number(p.totalAmount) || 0;
      const paid = Number(p.paidAmount) || 0;
      const rem = Number((total - paid).toFixed(3));
      const itemsText = (p.items || [])
        .map((it) => `${it.name} × ${it.qty} (${formatOMR(it.unitCost)})`)
        .join(' ، ');
      const accLabel = TREASURY_ACCOUNT_LABELS[p.paymentAccount || 'cash']?.ar || 'النقدية';
      const paymentLabel =
        paid <= 0.001
          ? 'آجل بالكامل'
          : rem <= 0.001
            ? `مدفوعة بالكامل (${accLabel})`
            : `مدفوع ${formatOMR(paid)} (${accLabel}) · متبقي ${formatOMR(rem)}`;

      rawEntries.push({
        id: `pur-${p.id}`,
        kind: 'purchase',
        dateMs: ms,
        dateStr: ymd || formatShortDate(p.createdAt),
        docCode: p.purchaseCode,
        typeLabel: rem > 0.001 ? 'فاتورة شراء (آجل/جزئي)' : 'فاتورة شراء (مسددة)',
        description: `فاتورة مشتريات رقم ${p.purchaseCode}${p.notes ? ` · ${p.notes}` : ''}`,
        itemsSummary: itemsText,
        paymentLabel,
        creditToSupplier: total,
        debitPaid: paid,
        balanceEffect: rem,
        inWindow: inWin,
        beforeWindow: beforeWin,
      });
    });

    // 2. Supplier Payment Vouchers
    expenses
      .filter((e) => e.isSupplierPayment)
      .forEach((ex) => {
        if (!matchesActiveSupplier(ex.supplierId, undefined, ex.supplierName)) return;
        const ms = tsToMs(ex.createdAt);
        const ymd = tsToLocalYmd(ex.createdAt);
        const inWin = effectiveAllTime || isTimestampInWindow(ex.createdAt, fromYmd, toYmd);
        const beforeWin = Boolean(fromYmd && ymd && ymd < fromYmd);
        const amt = Number(ex.amount) || 0;
        const accLabel = TREASURY_ACCOUNT_LABELS[ex.paymentAccount || 'cash']?.ar || 'النقدية';
        const details = getExpenseDetails(ex);

        rawEntries.push({
          id: `exp-${ex.id}`,
          kind: 'payment_voucher',
          dateMs: ms,
          dateStr: details.expenseDate || ymd || formatShortDate(ex.createdAt),
          docCode: ex.voucherCode || `PAY-${ex.id.slice(0, 6).toUpperCase()}`,
          typeLabel: 'سند صرف (سداد مورد)',
          description: `${ex.title}${details.referenceNumber ? ` · مرجع: ${details.referenceNumber}` : ''}${
            details.cleanNotes ? ` · ${details.cleanNotes}` : ''
          }`,
          itemsSummary: ex.createdByName ? `بواسطة: ${ex.createdByName}` : '',
          paymentLabel: accLabel,
          creditToSupplier: 0,
          debitPaid: amt,
          balanceEffect: -amt,
          inWindow: inWin,
          beforeWindow: beforeWin,
          expenseRecord: ex,
        });
      });

    // 3. Purchase Returns
    returnsLedger
      .filter((r) => r.returnType === 'purchase')
      .forEach((ret) => {
        if (!matchesActiveSupplier(undefined, ret.partyPhone, ret.partyName)) return;
        const ms = tsToMs(ret.createdAt);
        const ymd = tsToLocalYmd(ret.createdAt);
        const inWin = effectiveAllTime || isTimestampInWindow(ret.createdAt, fromYmd, toYmd);
        const beforeWin = Boolean(fromYmd && ymd && ymd < fromYmd);
        const amt = Number(ret.totalAmount) || 0;
        const accLabel = TREASURY_ACCOUNT_LABELS[ret.paymentAccount || 'cash']?.ar || 'النقدية';

        rawEntries.push({
          id: `ret-${ret.id}`,
          kind: 'return',
          dateMs: ms,
          dateStr: ymd || formatShortDate(ret.createdAt),
          docCode: ret.returnCode,
          typeLabel: 'مرتجع مشتريات',
          description: `مرتجع للمورد: ${ret.itemName} (الكمية: ${ret.qty})${
            ret.reason ? ` · السبب: ${ret.reason}` : ''
          }`,
          itemsSummary: `${ret.itemName} × ${ret.qty} × ${formatOMR(ret.unitPrice)}`,
          paymentLabel: `استرداد إلى ${accLabel}`,
          creditToSupplier: 0,
          debitPaid: amt,
          // Purchase returns refund treasury directly so payable ledger is untouched
          balanceEffect: 0,
          inWindow: inWin,
          beforeWindow: beforeWin,
        });
      });

    rawEntries.sort((a, b) => a.dateMs - b.dateMs);

    let broughtForward = Number(activeSupplier.openingBalance) || 0;
    rawEntries.forEach((e) => {
      if (e.beforeWindow) {
        broughtForward += e.balanceEffect;
      }
    });
    broughtForward = Number(broughtForward.toFixed(3));

    const periodEntries = rawEntries.filter((e) => e.inWindow);
    let running = broughtForward;
    const rows: SupplierStatementRow[] = [];

    if (Math.abs(broughtForward) > 0.001 || !effectiveAllTime) {
      rows.push({
        id: 'opening-balance',
        kind: 'opening',
        dateMs: 0,
        dateStr: !effectiveAllTime && fromYmd ? fromYmd : '—',
        docCode: 'OPEN',
        typeLabel: effectiveAllTime ? 'رصيد افتتاحي' : 'رصيد مرحّل',
        description: effectiveAllTime
          ? 'الرصيد الافتتاحي المسجل بحساب المورد'
          : `الرصيد المرحّل قبل بداية الفترة (${dateWindow.label})`,
        itemsSummary: '',
        paymentLabel: '—',
        creditToSupplier: broughtForward > 0 ? broughtForward : 0,
        debitPaid: broughtForward < 0 ? Math.abs(broughtForward) : 0,
        balanceEffect: broughtForward,
        runningBalance: broughtForward,
      });
    }

    let totalPurchases = 0;
    let totalPaidOnPurchases = 0;
    let totalVouchersPaid = 0;
    let totalReturns = 0;
    let totalCreditPeriod = 0;
    let totalDebitPeriod = 0;
    let purchasesCount = 0;
    let vouchersCount = 0;
    let returnsCount = 0;

    periodEntries.forEach((e) => {
      running = Number((running + e.balanceEffect).toFixed(3));
      if (e.kind === 'purchase') {
        totalPurchases += e.creditToSupplier;
        totalPaidOnPurchases += e.debitPaid;
        purchasesCount += 1;
      } else if (e.kind === 'payment_voucher') {
        totalVouchersPaid += e.debitPaid;
        vouchersCount += 1;
      } else if (e.kind === 'return') {
        totalReturns += e.debitPaid;
        returnsCount += 1;
      }
      totalCreditPeriod += e.creditToSupplier;
      totalDebitPeriod += e.debitPaid;
      rows.push({ ...e, runningBalance: running });
    });

    return {
      broughtForward,
      rows,
      totalPurchases: Number(totalPurchases.toFixed(3)),
      totalPaidOnPurchases: Number(totalPaidOnPurchases.toFixed(3)),
      totalVouchersPaid: Number(totalVouchersPaid.toFixed(3)),
      totalReturns: Number(totalReturns.toFixed(3)),
      totalCreditPeriod: Number(totalCreditPeriod.toFixed(3)),
      totalDebitPeriod: Number(totalDebitPeriod.toFixed(3)),
      endingBalance: running,
      purchasesCount,
      vouchersCount,
      returnsCount,
    };
  }, [activeSupplier, purchases, expenses, returnsLedger, dateWindow, useAllTime]);

  const visibleRows = useMemo(() => {
    if (kindFilter === 'all') return statement.rows;
    return statement.rows.filter((r) => {
      if (r.kind === 'opening') return true;
      if (kindFilter === 'purchases') return r.kind === 'purchase';
      if (kindFilter === 'vouchers') return r.kind === 'payment_voucher';
      if (kindFilter === 'returns') return r.kind === 'return';
      return true;
    });
  }, [statement.rows, kindFilter]);

  const isAllTimePeriod = useAllTime || (!dateWindow.fromStr && !dateWindow.toStr);
  const periodCaption = isAllTimePeriod ? 'كل الفترات (من البداية)' : dateWindow.label;
  const totalAllPayments = Number((statement.totalPaidOnPurchases + statement.totalVouchersPaid).toFixed(3));

  const handleExportExcel = () => {
    if (!activeSupplier) return;
    exportTableToExcel({
      fileName: `كشف-حساب-مورد-${activeSupplier.name.replace(/\s+/g, '_')}-${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: 'كشف حساب مورد',
      headers: [
        'التاريخ',
        'رقم المستند',
        'نوع العملية',
        'البيان والتفاصيل',
        'تفاصيل الأصناف',
        'طريقة الدفع / الحساب',
        'دائن للمورد (ر.ع.)',
        'مدين / مدفوع له (ر.ع.)',
        'الرصيد التراكمي للمورد (ر.ع.)',
      ],
      rows: [
        ...visibleRows.map((r) => [
          r.dateStr,
          r.docCode,
          r.typeLabel,
          r.description,
          r.itemsSummary,
          r.paymentLabel,
          Number(r.creditToSupplier.toFixed(3)),
          Number(r.debitPaid.toFixed(3)),
          Number(r.runningBalance.toFixed(3)),
        ]),
        [
          '',
          '',
          'الإجمالي والرصيد النهائي',
          `إجمالي المشتريات: ${formatOMR(statement.totalPurchases)} | إجمالي المدفوع: ${formatOMR(totalAllPayments)}`,
          '',
          '',
          Number(statement.totalCreditPeriod.toFixed(3)),
          Number(statement.totalDebitPeriod.toFixed(3)),
          Number(statement.endingBalance.toFixed(3)),
        ],
      ],
    });
    onNotify(`تم تصدير كشف حساب المورد «${activeSupplier.name}» إلى Excel بنجاح.`, 'success');
  };

  const handlePrintStatement = () => {
    if (!activeSupplier) return;
    const win = window.open('', '_blank', 'width=960,height=780');
    if (!win) {
      onNotify('يرجى السماح بالنوافذ المنبثقة لطباعة كشف الحساب.', 'warning');
      return;
    }
    const esc = (s: string) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    const balLabel =
      statement.endingBalance > 0.001
        ? `دائن (مستحق للمورد): ${formatOMR(statement.endingBalance)}`
        : statement.endingBalance < -0.001
          ? `مدين (مستحق لنا على المورد): ${formatOMR(Math.abs(statement.endingBalance))}`
          : 'خالص (0.000 ر.ع.)';

    const dualHtml = dualMatch
      ? (() => {
          const desc = describeDualNetCombined(dualMatch.netCombined);
          return `<div style="margin:10px 0;padding:10px;border:1.5px solid #6366f1;border-radius:8px;background:#eef2ff">
            <div style="font-weight:800;color:#312e81;margin-bottom:4px">⚖️ ملخص المقاصة الموحدة (طرف مشترك: مورد وعميل)</div>
            <div style="display:flex;gap:18px;flex-wrap:wrap;font-size:11.5px">
              <span><strong>له كمورد:</strong> ${esc(formatOMR(dualMatch.supplierNetPayable))}</span>
              <span><strong>عليه كعميل:</strong> ${esc(formatOMR(dualMatch.customerNetDebt))}</span>
              <span style="font-weight:800;color:${desc.tone === 'payable' ? '#b91c1c' : '#047857'}"><strong>${esc(desc.label)}:</strong> ${esc(formatOMR(Math.abs(dualMatch.netCombined)))}</span>
            </div>
          </div>`;
        })()
      : '';

    const rowsHtml = visibleRows
      .map(
        (r) => `
      <tr>
        <td style="white-space:nowrap;font-family:monospace">${esc(r.dateStr)}</td>
        <td style="white-space:nowrap;font-family:monospace;font-weight:700">${esc(r.docCode)}</td>
        <td style="white-space:nowrap;font-weight:700">${esc(r.typeLabel)}</td>
        <td>
          <div>${esc(r.description)}</div>
          ${showItemDetails && r.itemsSummary ? `<div style="font-size:10px;color:#475569;margin-top:2px">${esc(r.itemsSummary)}</div>` : ''}
        </td>
        <td style="white-space:nowrap">${esc(r.paymentLabel)}</td>
        <td style="text-align:left;font-weight:700;color:#b91c1c;white-space:nowrap">${r.creditToSupplier > 0 ? esc(formatOMR(r.creditToSupplier)) : '—'}</td>
        <td style="text-align:left;font-weight:700;color:#047857;white-space:nowrap">${r.debitPaid > 0 ? esc(formatOMR(r.debitPaid)) : '—'}</td>
        <td style="text-align:left;font-weight:800;white-space:nowrap;color:${r.runningBalance > 0.001 ? '#b91c1c' : r.runningBalance < -0.001 ? '#047857' : '#334155'}">${esc(formatOMR(r.runningBalance))}</td>
      </tr>`,
      )
      .join('');

    const stampDataUrl = showStamp ? sanitizeImageDataUrl(getOfficialStampDataUrl()) : '';
    const safeOwnerSig = sanitizeImageDataUrl(ownerSignature);
    const hasOwnerSig = Boolean(safeOwnerSig);
    const ownerSigBlock = hasOwnerSig
      ? `<div style="text-align:center;min-width:170px">
          <div style="font-weight:800;color:#0f172a;margin-bottom:4px">توقيع المالك / الإدارة</div>
          <img src="${safeOwnerSig}" alt="توقيع المالك" style="height:56px;max-width:160px;object-fit:contain;display:block;margin:0 auto" />
          <div style="border-top:1px solid #94a3b8;margin-top:4px;padding-top:3px;font-size:10.5px;color:#334155;font-weight:700">${esc(ownerName)}</div>
        </div>`
      : `<div style="text-align:center;min-width:170px">
          <div style="font-weight:800;color:#0f172a;margin-bottom:36px">توقيع المالك / الإدارة</div>
          <div style="border-top:1px solid #94a3b8;padding-top:3px;font-size:10.5px;color:#334155;font-weight:700">${esc(ownerName)}</div>
        </div>`;
    const stampBlock = showStamp
      ? stampDataUrl
        ? `<div style="text-align:center"><img src="${stampDataUrl}" alt="الختم الرسمي" style="width:116px;height:116px;object-fit:contain;display:block;margin:0 auto" /></div>`
        : `<div style="width:108px;height:108px;border:3px solid #153D8F;border-radius:999px;display:flex;flex-direction:column;align-items:center;justify-content:center;color:#153D8F;font-size:10px;font-weight:800;text-align:center"><span>${esc(SHOP_INFO.name)}</span><span>س.ت ${esc(SHOP_INFO.crNumber)}</span></div>`
      : '';

    const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>كشف حساب مورد — ${esc(activeSupplier.name)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    body { font-family: 'Segoe UI', Tahoma, Arial, sans-serif; color: #0f172a; margin: 0; padding: 14px; font-size: 12px; }
    .hdr { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:2px solid #be123c; padding-bottom:10px; margin-bottom:12px; }
    .hdr h1 { margin:0; font-size:18px; color:#881337; }
    .hdr p { margin:2px 0; font-size:11px; color:#475569; }
    .meta { display:grid; grid-template-columns:1fr 1fr; gap:10px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:10px; margin-bottom:12px; }
    .kpis { display:grid; grid-template-columns:repeat(4,1fr); gap:8px; margin-bottom:12px; }
    .kpi { border:1px solid #cbd5e1; border-radius:8px; padding:8px; background:#fff; }
    .kpi .lbl { font-size:10px; color:#64748b; }
    .kpi .val { font-size:14px; font-weight:800; margin-top:2px; }
    table { width:100%; border-collapse:collapse; font-size:11px; }
    th { background:#881337; color:#fff; padding:6px 5px; text-align:right; font-weight:700; }
    td { border-bottom:1px solid #e2e8f0; padding:6px 5px; vertical-align:top; }
    tr:nth-child(even) td { background:#f8fafc; }
    .foot { margin-top:16px; display:flex; justify-content:space-between; font-size:11px; color:#475569; border-top:1px dashed #cbd5e1; padding-top:10px; }
    @media print { .no-print { display:none !important; } body { padding:0; } }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom:10px;text-align:left">
    <button onclick="window.print()" style="background:#be123c;color:#fff;border:none;padding:8px 16px;border-radius:6px;font-weight:700;cursor:pointer">طباعة / حفظ PDF</button>
  </div>
  <div class="hdr">
    <div>
      <h1>${esc(SHOP_INFO.legalNameAr)}</h1>
      <p>${esc(SHOP_INFO.addressAr)}</p>
      <p>هاتف: ${esc(SHOP_INFO.phonesLine)} · ${esc(SHOP_INFO.crLabelAr)} · الرقم الضريبي: ${esc(SHOP_INFO.vatNumber)}</p>
    </div>
    <div style="text-align:left">
      <div style="font-size:16px;font-weight:800;color:#be123c">كشف حساب مورد</div>
      <div style="font-size:11px;color:#475569">الفترة: ${esc(periodCaption)}</div>
      <div style="font-size:11px;color:#475569">تاريخ الطباعة: ${new Date().toLocaleDateString('ar-OM')}</div>
    </div>
  </div>
  <div class="meta">
    <div>
      <div><strong>اسم المورد:</strong> ${esc(activeSupplier.name)}</div>
      ${activeSupplier.company ? `<div><strong>الشركة:</strong> ${esc(activeSupplier.company)}</div>` : ''}
      ${activeSupplier.phone ? `<div><strong>الهاتف:</strong> <span dir="ltr">${esc(activeSupplier.phone)}</span></div>` : ''}
    </div>
    <div>
      ${activeSupplier.taxNumber ? `<div><strong>الرقم الضريبي:</strong> ${esc(activeSupplier.taxNumber)}</div>` : ''}
      ${activeSupplier.address ? `<div><strong>العنوان:</strong> ${esc(activeSupplier.address)}</div>` : ''}
      <div><strong>الحالة النهائية:</strong> <span style="font-weight:800;color:${statement.endingBalance > 0.001 ? '#b91c1c' : '#047857'}">${esc(balLabel)}</span></div>
    </div>
  </div>
  ${dualHtml}
  <div class="kpis">
    <div class="kpi"><div class="lbl">الرصيد الافتتاحي / المرحّل</div><div class="val">${esc(formatOMR(statement.broughtForward))}</div></div>
    <div class="kpi"><div class="lbl">إجمالي المشتريات (${statement.purchasesCount} فاتورة)</div><div class="val" style="color:#be123c">${esc(formatOMR(statement.totalPurchases))}</div></div>
    <div class="kpi"><div class="lbl">إجمالي المدفوعات (${statement.vouchersCount} سند)</div><div class="val" style="color:#047857">${esc(formatOMR(totalAllPayments))}</div></div>
    <div class="kpi"><div class="lbl">الرصيد النهائي للمورد</div><div class="val" style="color:${statement.endingBalance > 0.001 ? '#b91c1c' : '#047857'}">${esc(formatOMR(statement.endingBalance))}</div></div>
  </div>
  <table>
    <thead>
      <tr>
        <th>التاريخ</th>
        <th>المستند</th>
        <th>النوع</th>
        <th>البيان والتفاصيل</th>
        <th>الدفع / الحساب</th>
        <th style="text-align:left">دائن (له)</th>
        <th style="text-align:left">مدين (مدفوع)</th>
        <th style="text-align:left">الرصيد</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml || '<tr><td colspan="8" style="text-align:center;padding:16px;color:#64748b">لا توجد حركات مسجلة في هذه الفترة</td></tr>'}
    </tbody>
  </table>
  <div class="foot" style="align-items:flex-end">
    ${ownerSigBlock}
    ${stampBlock}
    <div style="text-align:center;min-width:170px">
      <div style="font-weight:800;color:#0f172a;margin-bottom:36px">مصادقة المورد</div>
      <div style="border-top:1px solid #94a3b8;padding-top:3px;font-size:10.5px;color:#475569">${esc(activeSupplier.name)}</div>
    </div>
  </div>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  const handleWhatsAppShare = () => {
    if (!activeSupplier) return;
    const wa = toWaDigits(activeSupplier.phone);
    if (!wa) {
      onNotify('لا يوجد رقم هاتف مسجل لهذا المورد.', 'warning');
      return;
    }
    const statusTxt =
      statement.endingBalance > 0.001
        ? `المتبقي لكم كمورد: *${formatOMR(statement.endingBalance)}*`
        : statement.endingBalance < -0.001
          ? `رصيد لصالحنا: *${formatOMR(Math.abs(statement.endingBalance))}*`
          : 'حساب المورد خالص (0.000 ر.ع.)';

    const dualLines = dualMatch
      ? (() => {
          const desc = describeDualNetCombined(dualMatch.netCombined);
          return [
            `─────────────────`,
            `⚖️ *المقاصة الموحدة (مورد وعميل):*`,
            `• لكم كمورد: ${formatOMR(dualMatch.supplierNetPayable)}`,
            `• عليكم كعميل: ${formatOMR(dualMatch.customerNetDebt)}`,
            `• *${desc.label}: ${formatOMR(Math.abs(dualMatch.netCombined))}*`,
          ];
        })()
      : [];

    const lines = [
      `*كشف حساب مورد — ${SHOP_INFO.name}*`,
      `المورد: ${activeSupplier.name}`,
      `الفترة: ${periodCaption}`,
      `─────────────────`,
      `• الرصيد الافتتاحي/المرحّل: ${formatOMR(statement.broughtForward)}`,
      `• إجمالي المشتريات (${statement.purchasesCount} فاتورة): ${formatOMR(statement.totalPurchases)}`,
      `• إجمالي المدفوعات وسندات الصرف: ${formatOMR(totalAllPayments)}`,
      ...(statement.returnsCount > 0
        ? [`• مرتجعات المشتريات (${statement.returnsCount}): ${formatOMR(statement.totalReturns)}`]
        : []),
      `─────────────────`,
      `📌 *${statusTxt}*`,
      ...dualLines,
      ``,
      `للاستفسار: ${SHOP_INFO.phonesLine}`,
    ];
    window.open(`https://wa.me/${wa}?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-3">
      {/* Top Selector & Actions */}
      <div className="rounded-xl border border-rose-200 bg-white p-3.5 space-y-3 shadow-2xs">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex-1 min-w-[260px]">
            <label className="mb-1 flex items-center gap-1.5 text-xs font-extrabold text-rose-950">
              <Truck className="h-4 w-4 text-rose-700" />
              اختر المورد لعرض كشف الحساب التفصيلي ({unifiedSuppliers.length} مورد)
            </label>
            <SearchableEntitySelect
              value={supplierInputText}
              onChange={(val) => {
                setSupplierInputText(val);
                if (!val.trim()) onSelectSupplierKey('');
              }}
              onSelectOption={(opt) => {
                onSelectSupplierKey(opt.id);
                setSupplierInputText(opt.label);
              }}
              options={supplierOptions}
              placeholder="ابحث باسم المورد أو رقم الهاتف أو الشركة..."
              allowCustom={false}
              autoFocus
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setUseAllTime((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-extrabold transition-colors ${
                useAllTime
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {useAllTime ? '✓ عرض كامل السجل (كل الفترات)' : `فترة التقرير: ${dateWindow.label}`}
            </button>

            <label className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-2 text-xs font-extrabold text-rose-900 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showStamp}
                onChange={(e) => toggleShowStamp(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-rose-700"
              />
              إظهار الختم
            </label>

            <button
              type="button"
              disabled={!activeSupplier}
              onClick={handlePrintStatement}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-40"
            >
              <Printer className="h-3.5 w-3.5" />
              طباعة A4
            </button>

            <button
              type="button"
              disabled={!activeSupplier}
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              تصدير Excel
            </button>

            {activeSupplier?.phone && (
              <button
                type="button"
                onClick={handleWhatsAppShare}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                إرسال واتساب
              </button>
            )}
          </div>
        </div>

        {/* Supplier Info Ribbon */}
        {activeSupplier && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-extrabold text-slate-900 text-sm">{activeSupplier.name}</span>
              {dualMatch && (
                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-100 border border-indigo-300 px-2 py-0.5 text-[10.5px] font-extrabold text-indigo-900">
                  <ArrowLeftRight className="h-3 w-3" />
                  مورد وعميل مشترك
                </span>
              )}
              {activeSupplier.phone && (
                <span dir="ltr" className="inline-flex items-center gap-1 font-mono text-slate-600">
                  <Phone className="h-3 w-3 text-rose-600" />
                  {activeSupplier.phone}
                </span>
              )}
              {activeSupplier.company && (
                <span className="inline-flex items-center gap-1 text-slate-600">
                  <Building2 className="h-3 w-3 text-slate-400" />
                  {activeSupplier.company}
                </span>
              )}
              {activeSupplier.taxNumber && (
                <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                  VAT: {activeSupplier.taxNumber}
                </span>
              )}
            </div>
            <div className="text-[11px] font-bold text-slate-500">
              النطاق المعروض: <span className="text-rose-800">{periodCaption}</span>
            </div>
          </div>
        )}
      </div>

      {/* Dual-Party Reconciliation Banner (when Supplier is ALSO a Customer) */}
      {dualMatch && (() => {
        const desc = describeDualNetCombined(dualMatch.netCombined);
        return (
          <div className="rounded-xl border-2 border-indigo-300 bg-gradient-to-l from-indigo-50 via-white to-violet-50 p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                <ArrowLeftRight className="h-4 w-4 text-indigo-600" />
                المقاصة المالية الموحدة — هذا المورد مسجل أيضاً كعميل ({dualMatch.customer.name})
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="rounded-lg bg-white border border-rose-200 px-2.5 py-1 font-bold text-rose-800 tabular-nums">
                  له كمورد: {formatOMR(dualMatch.supplierNetPayable)}
                </span>
                <span className="rounded-lg bg-white border border-sky-200 px-2.5 py-1 font-bold text-sky-800 tabular-nums">
                  عليه كعميل: {formatOMR(dualMatch.customerNetDebt)}
                </span>
                <span
                  className={`rounded-lg border px-2.5 py-1 font-extrabold tabular-nums ${
                    desc.tone === 'payable'
                      ? 'bg-rose-600 text-white border-rose-700'
                      : desc.tone === 'receivable'
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-slate-700 text-white border-slate-800'
                  }`}
                >
                  {desc.label}: {formatOMR(Math.abs(dualMatch.netCombined))}
                </span>
              </div>
            </div>
            {onOpenCustomerStatement && (
              <button
                type="button"
                onClick={() => onOpenCustomerStatement(`ledger:${dualMatch.customer.id}`)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-indigo-700"
              >
                <Users className="h-3.5 w-3.5" />
                فتح كشف حسابه كعميل
              </button>
            )}
          </div>
        );
      })()}

      {!activeSupplier ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          لا يوجد موردون مسجلون لعرض كشف حسابهم حالياً.
        </div>
      ) : (
        <>
          {/* Summary KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-[11px] font-bold text-slate-500">
                {isAllTimePeriod ? 'الرصيد الافتتاحي' : 'رصيد مرحّل قبل الفترة'}
              </div>
              <div className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">
                {formatOMR(statement.broughtForward)}
              </div>
              <div className="text-[10.5px] text-slate-400">
                {statement.broughtForward > 0.001
                  ? 'دائن (له عندنا)'
                  : statement.broughtForward < -0.001
                    ? 'مدين (لنا عليه)'
                    : 'متوازن'}
              </div>
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3">
              <div className="text-[11px] font-bold text-rose-900">
                إجمالي المشتريات ({statement.purchasesCount} فاتورة)
              </div>
              <div className="mt-1 text-lg font-extrabold text-rose-800 tabular-nums">
                {formatOMR(statement.totalPurchases)}
              </div>
              <div className="text-[10.5px] text-rose-700 tabular-nums">
                مدفوع فوري بالفواتير: {formatOMR(statement.totalPaidOnPurchases)}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
              <div className="text-[11px] font-bold text-emerald-900">
                إجمالي المدفوعات وسندات الصرف
              </div>
              <div className="mt-1 text-lg font-extrabold text-emerald-700 tabular-nums">
                {formatOMR(totalAllPayments)}
              </div>
              <div className="text-[10.5px] text-emerald-700 tabular-nums">
                {statement.vouchersCount} سند صرف ({formatOMR(statement.totalVouchersPaid)})
                {statement.returnsCount > 0 ? ` · ${statement.returnsCount} مرتجع` : ''}
              </div>
            </div>

            <div
              className={`rounded-xl border p-3 ${
                statement.endingBalance > 0.001
                  ? 'border-rose-300 bg-rose-50/70'
                  : statement.endingBalance < -0.001
                    ? 'border-emerald-300 bg-emerald-50/70'
                    : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                <span>الرصيد النهائي للمورد</span>
                <Wallet className="h-3.5 w-3.5" />
              </div>
              <div
                className={`mt-1 text-lg font-extrabold tabular-nums ${
                  statement.endingBalance > 0.001
                    ? 'text-rose-700'
                    : statement.endingBalance < -0.001
                      ? 'text-emerald-700'
                      : 'text-slate-800'
                }`}
              >
                {formatOMR(Math.abs(statement.endingBalance))}
              </div>
              <div className="text-[10.5px] font-bold">
                {statement.endingBalance > 0.001
                  ? 'دائن — مستحق للمورد عندنا'
                  : statement.endingBalance < -0.001
                    ? 'مدين — رصيد لنا عند المورد'
                    : 'خالص بالكامل'}
              </div>
            </div>
          </div>

          {/* Statement Table */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
              <div className="flex flex-wrap items-center gap-1 text-xs">
                {(
                  [
                    { id: 'all', label: `كل الحركات (${statement.rows.length})` },
                    { id: 'purchases', label: `فواتير الشراء (${statement.purchasesCount})` },
                    { id: 'vouchers', label: `سندات الصرف (${statement.vouchersCount})` },
                    { id: 'returns', label: `المرتجعات (${statement.returnsCount})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setKindFilter(f.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                      kindFilter === f.id
                        ? 'bg-rose-700 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-rose-50'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showItemDetails}
                  onChange={(e) => setShowItemDetails(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-rose-600"
                />
                عرض تفاصيل الأصناف تحت كل فاتورة شراء
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-rose-50/70 text-[11px] font-extrabold text-rose-950">
                    <th className="py-2 px-2.5 whitespace-nowrap">التاريخ</th>
                    <th className="py-2 px-2 whitespace-nowrap">المستند</th>
                    <th className="py-2 px-2 whitespace-nowrap">النوع</th>
                    <th className="py-2 px-2.5">البيان والتفاصيل</th>
                    <th className="py-2 px-2 whitespace-nowrap">الدفع / الحساب</th>
                    <th className="py-2 px-2.5 text-end whitespace-nowrap">دائن (له)</th>
                    <th className="py-2 px-2.5 text-end whitespace-nowrap">مدين (مدفوع)</th>
                    <th className="py-2 px-2.5 text-end whitespace-nowrap">الرصيد التراكمي</th>
                    <th className="py-2 px-2 text-center w-12">سند</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400">
                        لا توجد حركات مالية لهذا المورد ضمن الفترة المحددة.
                      </td>
                    </tr>
                  ) : (
                    visibleRows.map((row) => {
                      const badgeCls =
                        row.kind === 'opening'
                          ? 'bg-slate-100 text-slate-700 border-slate-200'
                          : row.kind === 'purchase'
                            ? 'bg-rose-50 text-rose-800 border-rose-200'
                            : row.kind === 'payment_voucher'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200';
                      return (
                        <tr
                          key={row.id}
                          className={row.kind === 'opening' ? 'bg-slate-50/80 font-semibold' : 'hover:bg-slate-50/70'}
                        >
                          <td className="py-2 px-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                            {row.dateStr}
                          </td>
                          <td className="py-2 px-2 font-mono text-[11px] font-bold text-slate-800 whitespace-nowrap">
                            {row.docCode}
                          </td>
                          <td className="py-2 px-2 whitespace-nowrap">
                            <span className={`inline-flex rounded-md border px-1.5 py-0.5 text-[10px] font-extrabold ${badgeCls}`}>
                              {row.typeLabel}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 min-w-[220px]">
                            <div className="font-semibold text-slate-900">{row.description}</div>
                            {showItemDetails && row.itemsSummary && (
                              <div className="mt-0.5 text-[10.5px] text-slate-500 leading-relaxed">
                                {row.itemsSummary}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2 text-[11px] text-slate-600 whitespace-nowrap">
                            {row.paymentLabel}
                          </td>
                          <td className="py-2 px-2.5 text-end font-bold text-rose-700 tabular-nums whitespace-nowrap">
                            {row.creditToSupplier > 0 ? formatOMR(row.creditToSupplier) : '—'}
                          </td>
                          <td className="py-2 px-2.5 text-end font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                            {row.debitPaid > 0 ? formatOMR(row.debitPaid) : '—'}
                          </td>
                          <td
                            className={`py-2 px-2.5 text-end font-extrabold tabular-nums whitespace-nowrap ${
                              row.runningBalance > 0.001
                                ? 'text-rose-700'
                                : row.runningBalance < -0.001
                                  ? 'text-emerald-700'
                                  : 'text-slate-700'
                            }`}
                          >
                            {formatOMR(row.runningBalance)}
                          </td>
                          <td className="py-2 px-2 text-center">
                            {row.expenseRecord ? (
                              <button
                                type="button"
                                title="طباعة سند الصرف"
                                onClick={() =>
                                  onOpenVoucherPrint({ kind: 'payment', record: row.expenseRecord! })
                                }
                                className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 p-1 text-rose-800 hover:bg-rose-600 hover:text-white transition-colors"
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {visibleRows.length > 0 && (
                  <tfoot>
                    <tr className="border-t-2 border-slate-300 bg-slate-100/90 font-extrabold text-xs">
                      <td colSpan={5} className="py-2.5 px-3 text-slate-900">
                        إجمالي حركات الفترة والرصيد النهائي للمورد
                      </td>
                      <td className="py-2.5 px-2.5 text-end text-rose-800 tabular-nums whitespace-nowrap">
                        {formatOMR(statement.totalCreditPeriod)}
                      </td>
                      <td className="py-2.5 px-2.5 text-end text-emerald-800 tabular-nums whitespace-nowrap">
                        {formatOMR(statement.totalDebitPeriod)}
                      </td>
                      <td
                        className={`py-2.5 px-2.5 text-end tabular-nums whitespace-nowrap ${
                          statement.endingBalance > 0.001
                            ? 'text-rose-800'
                            : statement.endingBalance < -0.001
                              ? 'text-emerald-800'
                              : 'text-slate-800'
                        }`}
                      >
                        {formatOMR(statement.endingBalance)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
