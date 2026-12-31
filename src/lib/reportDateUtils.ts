import type { Timestamp } from 'firebase/firestore';

export type ReportPeriodPreset =
  | 'today'
  | 'yesterday'
  | 'week'
  | 'month'
  | 'prev_month'
  | 'year'
  | 'all'
  | 'custom';

export interface ResolvedDateWindow {
  preset: ReportPeriodPreset;
  fromStr: string; // YYYY-MM-DD (empty when all-time)
  toStr: string;   // YYYY-MM-DD (empty when all-time)
  label: string;
  prevFromStr: string;
  prevToStr: string;
  prevLabel: string;
  granularity: 'day' | 'month';
}

const AR_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function dateToLocalYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseLocalYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map((n) => parseInt(n, 10));
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

/** Local timezone YYYY-MM-DD from Firestore Timestamp (or Date) — prevents UTC midnight shifting! */
export function tsToLocalYmd(ts?: Timestamp | Date | null): string {
  if (!ts) return '';
  if (ts instanceof Date) return dateToLocalYmd(ts);
  if (typeof (ts as Timestamp).toDate === 'function') {
    return dateToLocalYmd((ts as Timestamp).toDate());
  }
  return '';
}

export function isTimestampInWindow(
  ts: Timestamp | Date | null | undefined,
  fromStr: string,
  toStr: string,
): boolean {
  if (!fromStr && !toStr) return true;
  const d = tsToLocalYmd(ts);
  if (!d) return false;
  if (fromStr && d < fromStr) return false;
  if (toStr && d > toStr) return false;
  return true;
}

export function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map((n) => parseInt(n, 10));
  if (!y || !m) return ym;
  return `${AR_MONTHS[m - 1] || m} ${y}`;
}

export function buildPeriodWindow(
  preset: ReportPeriodPreset,
  offset: number,
  customFrom: string,
  customTo: string,
): ResolvedDateWindow {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (preset === 'all') {
    return {
      preset,
      fromStr: '',
      toStr: '',
      label: 'جميع الفترات (الإجمالي العام)',
      prevFromStr: '',
      prevToStr: '',
      prevLabel: '',
      granularity: 'month',
    };
  }

  if (preset === 'custom') {
    const f = customFrom || customTo || dateToLocalYmd(today);
    const t = customTo || customFrom || dateToLocalYmd(today);
    const start = parseLocalYmd(f <= t ? f : t);
    const end = parseLocalYmd(f <= t ? t : f);
    const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
    const prevEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1);
    const prevStart = new Date(prevEnd.getFullYear(), prevEnd.getMonth(), prevEnd.getDate() - (days - 1));
    return {
      preset,
      fromStr: dateToLocalYmd(start),
      toStr: dateToLocalYmd(end),
      label: f === t ? `تاريخ ${dateToLocalYmd(start)}` : `${dateToLocalYmd(start)} ← ${dateToLocalYmd(end)}`,
      prevFromStr: dateToLocalYmd(prevStart),
      prevToStr: dateToLocalYmd(prevEnd),
      prevLabel: 'الفترة المماثلة السابقة',
      granularity: days <= 45 ? 'day' : 'month',
    };
  }

  if (preset === 'today' || preset === 'yesterday') {
    const baseDelta = preset === 'yesterday' ? -1 : 0;
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + baseDelta + offset);
    const prev = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
    const ymd = dateToLocalYmd(d);
    const todayYmd = dateToLocalYmd(today);
    const yesterdayYmd = dateToLocalYmd(
      new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1),
    );
    const lbl =
      ymd === todayYmd
        ? `اليوم (${ymd})`
        : ymd === yesterdayYmd
          ? `أمس (${ymd})`
          : `يوم ${ymd}`;
    return {
      preset,
      fromStr: ymd,
      toStr: ymd,
      label: lbl,
      prevFromStr: dateToLocalYmd(prev),
      prevToStr: dateToLocalYmd(prev),
      prevLabel: `اليوم السابق (${dateToLocalYmd(prev)})`,
      granularity: 'day',
    };
  }

  if (preset === 'week') {
    // Gulf work-week starts Sunday (getDay() === 0)
    const dayOfWeek = today.getDay();
    const start = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - dayOfWeek + offset * 7,
    );
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    const prevStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 7);
    const prevEnd = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1);
    return {
      preset,
      fromStr: dateToLocalYmd(start),
      toStr: dateToLocalYmd(end),
      label:
        offset === 0
          ? `هذا الأسبوع (${dateToLocalYmd(start)} ← ${dateToLocalYmd(end)})`
          : `أسبوع (${dateToLocalYmd(start)} ← ${dateToLocalYmd(end)})`,
      prevFromStr: dateToLocalYmd(prevStart),
      prevToStr: dateToLocalYmd(prevEnd),
      prevLabel: 'الأسبوع السابق',
      granularity: 'day',
    };
  }

  if (preset === 'month' || preset === 'prev_month') {
    const baseMonthDelta = preset === 'prev_month' ? -1 : 0;
    const targetMonthDate = new Date(today.getFullYear(), today.getMonth() + baseMonthDelta + offset, 1);
    const y = targetMonthDate.getFullYear();
    const m = targetMonthDate.getMonth();
    const start = new Date(y, m, 1);
    const end = new Date(y, m + 1, 0);
    const prevStart = new Date(y, m - 1, 1);
    const prevEnd = new Date(y, m, 0);
    return {
      preset,
      fromStr: dateToLocalYmd(start),
      toStr: dateToLocalYmd(end),
      label: `شهر ${AR_MONTHS[m]} ${y}`,
      prevFromStr: dateToLocalYmd(prevStart),
      prevToStr: dateToLocalYmd(prevEnd),
      prevLabel: `شهر ${AR_MONTHS[prevStart.getMonth()]} ${prevStart.getFullYear()}`,
      granularity: 'day',
    };
  }

  // 'year'
  const y = today.getFullYear() + offset;
  return {
    preset,
    fromStr: `${y}-01-01`,
    toStr: `${y}-12-31`,
    label: `سنة ${y}`,
    prevFromStr: `${y - 1}-01-01`,
    prevToStr: `${y - 1}-12-31`,
    prevLabel: `سنة ${y - 1}`,
    granularity: 'month',
  };
}
