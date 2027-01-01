import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  CheckCircle2,
  Eye,
  FileBadge2,
  FileCheck2,
  Loader2,
  MessageCircle,
  Plus,
  Printer,
  Save,
  Search,
  Share2,
  Sparkles,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { SHOP_INFO } from '../data/catalog';
import { getLocalAuthHeaders } from '../lib/localSyncClient';
import { sharePdfToWhatsApp } from '../lib/pdfShare';
import { printDocumentReliably } from '../lib/printDocument';
import { sanitizeFormPayload } from '../lib/sanitize';
import {
  formatOMR,
  type CustomerLedger,
  type MaintenanceTicket,
} from '../types';
import { A4PreviewViewport } from './A4PreviewViewport';
import { CompanyStamp } from './CompanyStamp';
import {
  amountToEnglishOMR,
  MtcCircuitLogo,
  StationeryFooterBar,
} from './DocumentStationery';
import { ElectronicSignatureGraphic } from './SignatureImage';

export type ReportTemplateKey = 'customer_device' | 'gov_decommission' | 'insurance_fault' | 'site_survey';
export type ReportRecommendationKey = 'repair' | 'replace' | 'decommission' | 'healthy' | 'custom';

export interface OfficialTechnicalReport {
  id: string;
  reportCode: string;
  reportDate: string;
  templateKey: ReportTemplateKey;
  reportTitleAr: string;
  reportTitleEn: string;
  addressedTo: string;
  recipientDept: string;
  customerPhone: string;
  deviceType: string;
  deviceBrandModel: string;
  serialNumber: string;
  assetTag: string;
  physicalCondition: string;
  reportedComplaint: string;
  inspectionFindings: string;
  damagedParts: string;
  recommendationKey: ReportRecommendationKey;
  recommendationText: string;
  estimatedCost: number;
  showEstimatedCost: boolean;
  inspectorName: string;
  linkedTicketCode?: string;
  createdAt: string;
  updatedAt: string;
}

interface OfficialTechnicalReportPanelProps {
  customersLedger?: CustomerLedger[];
  tickets?: MaintenanceTicket[];
  actorName: string;
  approvedStaffSignature?: string;
  onToast: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

const STORAGE_KEY = 'mtc_official_tech_reports_v1';

const RECOMMENDATION_PRESETS: Record<
  ReportRecommendationKey,
  { label: string; text: string; badgeClass: string }
> = {
  repair: {
    label: 'يوصى بالإصلاح واستبدال القطع التالفة',
    text: 'نوصي بإجراء الصيانة الفنية اللازمة واستبدال الأجزاء التالفة المذكورة أعلاه، حيث إن الجهاز قابل للإصلاح وسيعمل بكفاءة طبيعية بعد الصيانة.',
    badgeClass: 'border-sky-300 bg-sky-50 text-sky-900',
  },
  replace: {
    label: 'يوصى بالاستبدال (عدم جدوى اقتصادية)',
    text: 'بناءً على نتائج الفحص الفني وتكلفة قطع الغيار مقارنةً بالقيمة السوقية والعمر التشغيلي للجهاز، نوصي بعدم جدوى الإصلاح اقتصادياً واستبدال الجهاز بجهاز جديد.',
    badgeClass: 'border-amber-300 bg-amber-50 text-amber-900',
  },
  decommission: {
    label: 'يوصى بالتكهين / الإحلال الرسمي (للجهات الحكومية)',
    text: 'استناداً إلى الفحص الفني الشامل، تبيّن تعرض الجهاز لتلف فني جسيم لا يُجدي معه الإصلاح؛ وعليه نوصي بإخراج الجهاز من الخدمة (تكهين / إحلال) وفق الإجراءات المعتمدة لديكم.',
    badgeClass: 'border-rose-300 bg-rose-50 text-rose-900',
  },
  healthy: {
    label: 'الجهاز سليم ويعمل بكفاءة',
    text: 'تم فحص واختبار الجهاز بالكامل تحت ظروف التشغيل القياسية، وتبيّن أن الجهاز سليم ويعمل بكفاءة طبيعية دون أعطال فنية.',
    badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  },
  custom: {
    label: 'توصية فنية مخصصة',
    text: '',
    badgeClass: 'border-slate-300 bg-slate-50 text-slate-900',
  },
};

const REPORT_TEMPLATES: Record<
  ReportTemplateKey,
  {
    name: string;
    shortDesc: string;
    titleAr: string;
    titleEn: string;
    defaultDept: string;
    defaultCondition: string;
    defaultComplaint: string;
    defaultFindings: string;
    defaultParts: string;
    defaultRec: ReportRecommendationKey;
    showCost: boolean;
  }
> = {
  customer_device: {
    name: 'تقرير فحص حالة جهاز (للعميل)',
    shortDesc: 'بيان فني بحالة الجهاز والأعطال وتكلفة الإصلاح',
    titleAr: 'تقرير فحص فني وحالة جهاز',
    titleEn: 'TECHNICAL INSPECTION & DEVICE CONDITION REPORT',
    defaultDept: 'السيد / العميل المحترم',
    defaultCondition: 'حالة هيكل الجهاز الخارجية جيدة — توجد ملاحظات تشغيلية',
    defaultComplaint: 'توقف مفاجئ في التشغيل / بطء شديد وعدم استجابة النظام.',
    defaultFindings:
      '1. تم إجراء الفحص التشخيصي الشامل لدوائر الطاقة واللوحة الأم.\n2. تم اختبار وحدة التخزين والذاكرة العشوائية ونظام التبريد.\n3. تبيّن وجود عطل فني يستلزم صيانة متخصصة واستبدال القطعة المتضررة.',
    defaultParts: 'لوحة طاقة / وحدة تخزين SSD / صيانة وتنظيف داخلي',
    defaultRec: 'repair',
    showCost: true,
  },
  gov_decommission: {
    name: 'تقرير رسمي لجهة حكومية (تكهين / إحلال)',
    shortDesc: 'خطاب وتقرير فني معتمد للوزارات والمدارس والمؤسسات',
    titleAr: 'تقرير فني رسمي بحالة جهاز (لأغراض التكهين / الإحلال)',
    titleEn: 'OFFICIAL TECHNICAL ASSESSMENT REPORT (DECOMMISSIONING)',
    defaultDept: 'الفاضل / مدير دائرة تقنية المعلومات والخدمات المحترم',
    defaultCondition: 'الجهاز متوقف عن العمل بالكامل — منتهي العمر التشغيلي',
    defaultComplaint: 'إحالة الجهاز للفحص الفني الرسمي وبيان مدى صلاحيته للاستخدام أو جدوى إصلاحه.',
    defaultFindings:
      '1. تم استلام الجهاز وفحصه فحصاً هندسياً وفنياً دقيقاً في ورشة المركز.\n2. تبيّن وجود تلف رئيسي في اللوحة الأم / المكونات الأساسية مع توقف دعم قطع الغيار الأصلية.\n3. تكلفة الإصلاح تتجاوز القيمة الفعلية للجهاز ولا تضمن استقرار التشغيل مستقبلاً.',
    defaultParts: 'اللوحة الأم (Mainboard) + وحدة الطاقة الرئيسية',
    defaultRec: 'decommission',
    showCost: false,
  },
  insurance_fault: {
    name: 'تقرير عطل كهربائي / سوائل (للتأمين)',
    shortDesc: 'توثيق سبب التلف الناتج عن كهرباء أو سوائل أو صدمة',
    titleAr: 'تقرير فني لتحديد سبب العطل والأضرار',
    titleEn: 'TECHNICAL DAMAGE & ROOT-CAUSE REPORT',
    defaultDept: 'الفاضل / مسؤول قسم المطالبات / الإدارة المحترم',
    defaultCondition: 'آثار تضرر كهربائي / سوائل على الدوائر الداخلية',
    defaultComplaint: 'توقف الجهاز مباشرة بعد انقطاع وتذبذب التيار الكهربائي / تعرض لسوائل.',
    defaultFindings:
      '1. بالفحص المجهري والكهربائي لدوائر الإدخال واللوحة الرئيسية لوحظ تلف في منظمات الجهد.\n2. تم التأكد من أن العطل ناتج عن مؤثر خارجي (تذبذب كهربائي / سوائل) وليس عيباً مصنعياً.\n3. الأجزاء المتضررة تتطلب استبدالاً كاملاً لإعادة الجهاز للعمل.',
    defaultParts: 'وحدة التغذية الكهربائية + دائرة الشحن + اللوحة الرئيسية',
    defaultRec: 'replace',
    showCost: true,
  },
  site_survey: {
    name: 'تقرير معاينة شبكات / كاميرات مراقبة',
    shortDesc: 'تقرير زيارة ميدانية وفحص أنظمة المراقبة والشبكة',
    titleAr: 'تقرير معاينة فنية لأنظمة الشبكات والمراقبة',
    titleEn: 'TECHNICAL SITE SURVEY & INSPECTION REPORT',
    defaultDept: 'الفاضل / مدير المنشأة / الإدارة المحترم',
    defaultCondition: 'معاينة ميدانية للنظام القائم وتمديدات الكوابل',
    defaultComplaint: 'طلب فحص وتقييم كفاءة نظام كاميرات المراقبة والشبكة وتحديد نقاط الخلل.',
    defaultFindings:
      '1. تم فحص جهاز التسجيل (NVR/DVR) وسعة القرص الصلب وعدد القنوات الفعالة.\n2. تم اختبار جودة التمديدات ومزودات الطاقة وزوايا التغطية.\n3. تم حصر النقاط التي تحتاج إلى صيانة أو استبدال لتحقيق تغطية مستقرة 24/7.',
    defaultParts: 'تمديدات كوابل Cat6 + مزود طاقة + صيانة وحدات التسجيل',
    defaultRec: 'repair',
    showCost: true,
  },
};

function getTodayIso(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function makeReportCode(): string {
  const suffix = String(Math.floor(100000 + Math.random() * 900000));
  return `REP-${suffix}`;
}

function isRunningOnLocalServer(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h.endsWith('.local') ||
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)
  );
}

function loadLocalReports(): OfficialTechnicalReport[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalReports(list: OfficialTechnicalReport[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota
  }
}

function createDraftReport(
  templateKey: ReportTemplateKey,
  inspectorName: string,
): OfficialTechnicalReport {
  const tpl = REPORT_TEMPLATES[templateKey];
  const nowIso = new Date().toISOString();
  return {
    id: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    reportCode: makeReportCode(),
    reportDate: getTodayIso(),
    templateKey,
    reportTitleAr: tpl.titleAr,
    reportTitleEn: tpl.titleEn,
    addressedTo: '',
    recipientDept: tpl.defaultDept,
    customerPhone: '',
    deviceType: 'لابتوب / كمبيوتر',
    deviceBrandModel: '',
    serialNumber: '',
    assetTag: '',
    physicalCondition: tpl.defaultCondition,
    reportedComplaint: tpl.defaultComplaint,
    inspectionFindings: tpl.defaultFindings,
    damagedParts: tpl.defaultParts,
    recommendationKey: tpl.defaultRec,
    recommendationText: RECOMMENDATION_PRESETS[tpl.defaultRec].text,
    estimatedCost: 0,
    showEstimatedCost: tpl.showCost,
    inspectorName: inspectorName || 'إدارة المركز',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export const OfficialTechnicalReportPanel: React.FC<OfficialTechnicalReportPanelProps> = ({
  customersLedger = [],
  tickets = [],
  actorName,
  approvedStaffSignature = '',
  onToast,
}) => {
  const [savedReports, setSavedReports] = useState<OfficialTechnicalReport[]>(() =>
    loadLocalReports(),
  );
  const [draft, setDraft] = useState<OfficialTechnicalReport>(() =>
    createDraftReport('gov_decommission', actorName),
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<'editor' | 'archive'>('editor');
  const [archiveSearch, setArchiveSearch] = useState('');
  const [showStamp, setShowStamp] = useState(true);
  const [showSignature, setShowSignature] = useState(true);
  const [printing, setPrinting] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [sharingNative, setSharingNative] = useState(false);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);

  useEffect(() => {
    if (!previewModalOpen) return;
    document.body.classList.add('has-print-modal');
    return () => {
      document.body.classList.remove('has-print-modal');
    };
  }, [previewModalOpen]);

  // Sync with Local Server SQLite collection when running locally (keeps archive across browsers on shop LAN)
  useEffect(() => {
    if (!isRunningOnLocalServer()) return;
    let active = true;
    void (async () => {
      try {
        const headers = await getLocalAuthHeaders(false);
        const r = await fetch('/api/local/collections/official_reports', {
          credentials: 'same-origin',
          headers,
        });
        if (!r.ok) return;
        const json = (await r.json()) as { ok?: boolean; items?: OfficialTechnicalReport[] } | null;
        if (!active || !json?.ok || !Array.isArray(json.items) || json.items.length === 0) return;
        setSavedReports((prev) => {
          const map = new Map<string, OfficialTechnicalReport>();
          for (const item of prev) map.set(item.id, item);
          for (const item of json.items!) {
            if (item && item.id) map.set(item.id, item);
          }
          const merged = Array.from(map.values()).sort((a, b) =>
            String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')),
          );
          saveLocalReports(merged);
          return merged;
        });
      } catch {
        // ignore offline local sync error
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const persistReportToLocalServer = async (rep: OfficialTechnicalReport) => {
    if (!isRunningOnLocalServer()) return;
    try {
      const headers = await getLocalAuthHeaders(true);
      await fetch(`/api/local/collections/official_reports/${encodeURIComponent(rep.id)}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({ data: rep, actor: actorName || 'owner' }),
      });
    } catch {
      // ignore offline local sync error
    }
  };

  const deleteReportFromLocalServer = async (id: string) => {
    if (!isRunningOnLocalServer()) return;
    try {
      const headers = await getLocalAuthHeaders(false);
      await fetch(`/api/local/collections/official_reports/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers,
      });
    } catch {
      // ignore
    }
  };

  const applyTemplate = (key: ReportTemplateKey) => {
    const tpl = REPORT_TEMPLATES[key];
    setDraft((prev) => ({
      ...prev,
      templateKey: key,
      reportTitleAr: tpl.titleAr,
      reportTitleEn: tpl.titleEn,
      recipientDept: tpl.defaultDept,
      physicalCondition: tpl.defaultCondition,
      reportedComplaint: tpl.defaultComplaint,
      inspectionFindings: tpl.defaultFindings,
      damagedParts: tpl.defaultParts,
      recommendationKey: tpl.defaultRec,
      recommendationText: RECOMMENDATION_PRESETS[tpl.defaultRec].text,
      showEstimatedCost: tpl.showCost,
    }));
  };

  const handleImportFromTicket = (ticketId: string) => {
    const t = tickets.find((tk) => tk.id === ticketId);
    if (!t) return;
    setDraft((prev) => ({
      ...prev,
      addressedTo: t.customerName || prev.addressedTo,
      customerPhone: t.customerPhone || prev.customerPhone,
      deviceType: t.deviceType || prev.deviceType,
      deviceBrandModel: t.deviceBrand || prev.deviceBrandModel,
      reportedComplaint: t.issueSummary || prev.reportedComplaint,
      inspectionFindings: t.quoteNote
        ? `${t.quoteNote}\n${prev.inspectionFindings}`
        : prev.inspectionFindings,
      estimatedCost: Number(t.quoteAmount) || prev.estimatedCost,
      linkedTicketCode: t.ticketCode,
    }));
    onToast(`تم استيراد بيانات التذكرة ${t.ticketCode} إلى التقرير الرسمي.`, 'success');
  };

  const handleSaveReport = async () => {
    if (!draft.addressedTo.trim()) {
      onToast('يرجى كتابة اسم العميل أو الجهة الحكومية الموجّه إليها التقرير.', 'warning');
      return;
    }
    const nowIso = new Date().toISOString();
    const record: OfficialTechnicalReport = sanitizeFormPayload({
      ...draft,
      id: editingId || draft.id || `rep-${Date.now()}`,
      updatedAt: nowIso,
      createdAt: editingId ? draft.createdAt : nowIso,
    });
    const nextList = [
      record,
      ...savedReports.filter((r) => r.id !== record.id),
    ];
    setSavedReports(nextList);
    saveLocalReports(nextList);
    setEditingId(record.id);
    setDraft(record);
    await persistReportToLocalServer(record);
    onToast(`تم حفظ التقرير الرسمي ${record.reportCode} في الأرشيف بنجاح.`, 'success');
  };

  const handleDeleteReport = async (id: string) => {
    const next = savedReports.filter((r) => r.id !== id);
    setSavedReports(next);
    saveLocalReports(next);
    if (editingId === id) {
      setEditingId(null);
      setDraft(createDraftReport('gov_decommission', actorName));
    }
    await deleteReportFromLocalServer(id);
    onToast('تم حذف التقرير من الأرشيف.', 'info');
  };

  const handlePrint = async () => {
    setPrinting(true);
    try {
      const targetId =
        previewModalOpen && document.getElementById('printable-official-report-modal')
          ? 'printable-official-report-modal'
          : 'printable-official-report';
      await printDocumentReliably({
        elementId: targetId,
        fileName: `${draft.reportCode}.pdf`,
        title: `${draft.reportTitleAr} - ${draft.reportCode}`,
        onStatus: (msg, tone) => onToast(msg, tone),
      });
    } finally {
      setPrinting(false);
    }
  };

  const handleShareWhatsApp = async () => {
    setSharingPdf(true);
    try {
      const targetId =
        previewModalOpen && document.getElementById('printable-official-report-modal')
          ? 'printable-official-report-modal'
          : 'printable-official-report';
      const caption = [
        `تقرير فني رسمي رقم ${draft.reportCode}`,
        `من: ${SHOP_INFO.fullTitle}`,
        draft.addressedTo ? `إلى: ${draft.addressedTo}` : '',
        draft.deviceBrandModel ? `الجهاز: ${draft.deviceType} ${draft.deviceBrandModel}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      await sharePdfToWhatsApp({
        elementId: targetId,
        fileName: `${draft.reportCode}.pdf`,
        phone: draft.customerPhone || '',
        caption,
        onStatus: (msg) => onToast(msg, 'info'),
      });
    } finally {
      setSharingPdf(false);
    }
  };

  const handleNativeShare = async () => {
    setSharingNative(true);
    try {
      const shareSummary = [
        `${draft.reportTitleAr} — ${draft.reportCode}`,
        `الجهة/العميل: ${draft.addressedTo || '—'}`,
        `الجهاز: ${draft.deviceType} ${draft.deviceBrandModel}`.trim(),
        draft.serialNumber ? `الرقم التسلسلي: ${draft.serialNumber}` : '',
        `التوصية: ${draft.recommendationText}`,
        `— ${SHOP_INFO.fullTitle} (${SHOP_INFO.phonesLine})`,
      ]
        .filter(Boolean)
        .join('\n');

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({
            title: `${draft.reportTitleAr} (${draft.reportCode})`,
            text: shareSummary,
          });
          onToast('تمت مشاركة التقرير بنجاح.', 'success');
          return;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') return;
        }
      }

      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(shareSummary);
        onToast('تم نسخ ملخص التقرير الرسمي — يمكنك لصقه ومشاركته في أي تطبيق.', 'success');
      } else {
        onToast('استخدم زر «طباعة / PDF» أو «إرسال واتساب» لمشاركة التقرير.', 'info');
      }
    } finally {
      setSharingNative(false);
    }
  };

  const filteredArchive = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    if (!q) return savedReports;
    return savedReports.filter((r) =>
      `${r.reportCode} ${r.addressedTo} ${r.deviceType} ${r.deviceBrandModel} ${r.serialNumber} ${r.assetTag}`
        .toLowerCase()
        .includes(q),
    );
  }, [savedReports, archiveSearch]);

  const findingsLines = useMemo(
    () =>
      String(draft.inspectionFindings || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    [draft.inspectionFindings],
  );

  const renderOfficialReportSheet = (elementId: string) => (
    <div
      id={elementId}
      className="a4-sheet rounded-sm border border-slate-300 bg-white text-slate-900 shadow-lg py-[2mm] px-4 sm:py-[2mm] sm:px-[7mm]"
    >
      <div className="space-y-3">
        {/* Official MTC Bilingual Letterhead */}
        <div className="flex items-start justify-between gap-4 pb-2 border-b-2 border-[#0E4B8A]">
          <div className="space-y-0.5 max-w-[68%]">
            <div className="flex items-center gap-2.5">
              <MtcCircuitLogo
                stroke="#1E293B"
                accent="#0E4B8A"
                bg="#FFFFFF"
                textColor="#0E4B8A"
                width={88}
              />
              <div>
                <h1 className="text-[20px] font-black text-[#0E4B8A] leading-tight">
                  {SHOP_INFO.legalNameAr}
                </h1>
                <p
                  dir="ltr"
                  className="text-[11.5px] font-black tracking-[0.06em] uppercase text-[#8B1D1D] text-right"
                >
                  {SHOP_INFO.legalNameEn}
                </p>
              </div>
            </div>
            <p className="text-[10.5px] text-slate-600 pt-0.5">
              {SHOP_INFO.addressAr} · {SHOP_INFO.crLabelAr} ·{' '}
              <span dir="ltr" className="font-mono font-semibold">
                TEL: {SHOP_INFO.phonesLine}
              </span>
            </p>
          </div>

          <div className="text-left shrink-0 space-y-0.5 text-[11px]">
            <div className="flex items-center justify-end gap-2">
              <span className="text-slate-500 font-bold">المرجع / Ref:</span>
              <span dir="ltr" className="font-mono font-black text-slate-950">
                {draft.reportCode}
              </span>
            </div>
            <div className="flex items-center justify-end gap-2">
              <span className="text-slate-500 font-bold">التاريخ / Date:</span>
              <span dir="ltr" className="font-mono font-bold text-slate-800">
                {draft.reportDate}
              </span>
            </div>
            <div className="flex items-center justify-end gap-2">
              <span className="text-slate-500 font-bold">VAT No.:</span>
              <span dir="ltr" className="font-mono font-semibold text-slate-700">
                {SHOP_INFO.vatNumber}
              </span>
            </div>
          </div>
        </div>

        {/* Report Title Banner (Clean & Minimal Shading) */}
        <div className="rounded-lg border border-slate-300 bg-white py-2 px-4 text-center space-y-0.5">
          <h2 className="text-[17px] font-black text-[#0E3F73]">
            {draft.reportTitleAr || 'تقرير فني رسمي'}
          </h2>
          <p
            dir="ltr"
            className="text-[10.5px] font-extrabold tracking-[0.12em] uppercase text-slate-500"
          >
            {draft.reportTitleEn}
          </p>
        </div>

        {/* Addressed To Block */}
        <div className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-black text-slate-950 text-[13px]">
              إلى: {draft.addressedTo || '....................................................'}
            </p>
            {draft.customerPhone && (
              <span dir="ltr" className="font-mono text-[11px] font-bold text-slate-700">
                Tel: {draft.customerPhone}
              </span>
            )}
          </div>
          {draft.recipientDept && (
            <p className="text-[11.5px] font-semibold text-slate-700">
              عناية: {draft.recipientDept}
            </p>
          )}
          <p className="text-[11px] text-slate-600 pt-0.5">
            السلام عليكم ورحمة الله وبركاته،،، نفيدكم بنتائج الفحص الفني الذي أجري لدى مركز التقنية الحديثة — صلالة وفق التفاصيل التالية:
          </p>
        </div>

        {/* Device / Asset Specifications Table */}
        <div className="overflow-hidden rounded-lg border border-slate-300">
          <table className="w-full border-collapse text-[11.5px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-300">
                <th colSpan={4} className="py-1.5 px-3 text-right font-black text-[#0E4B8A]">
                  أولاً: بيانات الجهاز / الأصل (Device &amp; Asset Details)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              <tr>
                <td className="py-1.5 px-2.5 font-bold text-slate-600 w-[18%] bg-slate-50/40">
                  نوع الجهاز
                </td>
                <td className="py-1.5 px-2.5 font-bold text-slate-950 w-[32%]">
                  {draft.deviceType || '—'}
                </td>
                <td className="py-1.5 px-2.5 font-bold text-slate-600 w-[18%] bg-slate-50/40">
                  الماركة والموديل
                </td>
                <td className="py-1.5 px-2.5 font-bold text-slate-950 w-[32%] whitespace-normal break-words">
                  {draft.deviceBrandModel || '—'}
                </td>
              </tr>
              <tr>
                <td className="py-1.5 px-2.5 font-bold text-slate-600 bg-slate-50/40">
                  الرقم التسلسلي S/N
                </td>
                <td dir="ltr" className="py-1.5 px-2.5 font-mono font-bold text-slate-900 text-right">
                  {draft.serialNumber || '—'}
                </td>
                <td className="py-1.5 px-2.5 font-bold text-slate-600 bg-slate-50/40">
                  رقم الأصل / العهدة
                </td>
                <td dir="ltr" className="py-1.5 px-2.5 font-mono font-bold text-slate-900 text-right">
                  {draft.assetTag || '—'}
                </td>
              </tr>
              <tr>
                <td className="py-1.5 px-2.5 font-bold text-slate-600 bg-slate-50/40">
                  الحالة الظاهرية
                </td>
                <td colSpan={3} className="py-1.5 px-2.5 font-semibold text-slate-900 whitespace-normal break-words">
                  {draft.physicalCondition || '—'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Reported Complaint & Inspection Findings */}
        <div className="space-y-2 text-xs">
          <div className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 space-y-1">
            <p className="font-black text-[#0E4B8A] text-[11.5px]">
              ثانياً: الشكوى / سبب الإحالة للفحص
            </p>
            <p className="text-[11.5px] text-slate-800 leading-snug whitespace-pre-wrap">
              {draft.reportedComplaint || '—'}
            </p>
          </div>

          <div className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 space-y-1">
            <p className="font-black text-[#0E4B8A] text-[11.5px]">
              ثالثاً: نتائج الفحص الفني والتشخيص (Technical Findings)
            </p>
            <div className="space-y-1 text-[11.5px] text-slate-800 leading-snug">
              {findingsLines.length > 0 ? (
                findingsLines.map((line, idx) => (
                  <p key={idx} className="whitespace-normal break-words">
                    {line}
                  </p>
                ))
              ) : (
                <p>—</p>
              )}
            </div>
            {draft.damagedParts.trim() && (
              <p className="pt-1 border-t border-slate-100 text-[11px] text-slate-700">
                <strong className="text-slate-900">الأجزاء المتضررة / المطلوبة: </strong>
                {draft.damagedParts}
              </p>
            )}
          </div>

          {/* Official Recommendation Box */}
          <div className="rounded-lg border-2 border-[#0E4B8A]/80 bg-white px-3.5 py-2.5 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-black text-[#0E4B8A] text-[12px] flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" />
                رابعاً: التوصية الفنية الرسمية (Official Recommendation)
              </p>
              <span className="rounded-md border border-slate-300 px-2 py-0.5 text-[10.5px] font-black text-slate-900">
                {RECOMMENDATION_PRESETS[draft.recommendationKey].label}
              </span>
            </div>
            <p className="text-[11.5px] font-semibold text-slate-900 leading-relaxed whitespace-pre-wrap">
              {draft.recommendationText || '—'}
            </p>
            {draft.showEstimatedCost && draft.estimatedCost > 0 && (
              <div className="pt-1.5 mt-1 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                <span className="font-extrabold text-slate-800">
                  التكلفة التقديرية للإصلاح:{' '}
                  <span className="font-mono text-sm font-black text-[#0E4B8A]">
                    {formatOMR(draft.estimatedCost)}
                  </span>
                </span>
                <span dir="ltr" className="text-[11px] font-bold text-slate-700">
                  ({amountToEnglishOMR(draft.estimatedCost)})
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Official Signatures & Stamp Footer */}
      <div className="print-avoid-break mt-5 pt-3 border-t border-slate-200">
        <div className="grid grid-cols-2 gap-6 items-end text-xs">
          <div className="space-y-1.5">
            <p className="font-bold text-slate-800">
              استلام العميل / ممثل الجهة (إن لزم)
            </p>
            <div className="pt-10">
              <div className="w-52 border-b border-slate-400" />
              <p className="mt-1 text-[10px] text-slate-400">
                الاسم والتوقيع والتاريخ
              </p>
            </div>
          </div>

          <div className="flex items-end justify-end gap-4">
            {showStamp && <CompanyStamp size="md" />}
            <div className="text-end space-y-1.5 min-w-[165px]">
              <p className="font-bold text-slate-800">
                اعتماد مركز التقنية الحديثة — صلالة
              </p>
              {showSignature ? (
                <ElectronicSignatureGraphic
                  src={approvedStaffSignature}
                  signerName={draft.inspectorName || actorName}
                  subtitle="الفاحص الفني / إدارة المركز"
                  align="end"
                />
              ) : (
                <div className="pt-10">
                  <div className="mr-auto w-44 border-b border-slate-400" />
                  <p className="mt-1 text-[10px] text-slate-500">
                    {draft.inspectorName || actorName}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
        <StationeryFooterBar />
      </div>
    </div>
  );

  return (
    <div dir="rtl" className="space-y-3">
      {/* Top Action & Mode Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 border-r-4 border-r-sky-700 bg-white px-3 py-2 shadow-2xs">
        <div className="flex items-center gap-2">
          <FileBadge2 className="h-5 w-5 text-sky-700 shrink-0" />
          <div>
            <h2 className="text-sm font-black text-slate-900">
              التقارير الفنية والرسمية (للعملاء والجهات الحكومية)
            </h2>
            <p className="text-[11px] text-slate-500">
              إصدار تقرير فحص حالة جهاز، تكهين/إحلال حكومي، تقارير التأمين ومعاينة المواقع على ورق المركز الرسمي
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setActiveView('editor')}
              className={`rounded-md px-3 py-1 font-bold transition-colors ${
                activeView === 'editor' ? 'bg-sky-700 text-white shadow-xs' : 'text-slate-700'
              }`}
            >
              إعداد التقرير والمعاينة
            </button>
            <button
              type="button"
              onClick={() => setActiveView('archive')}
              className={`rounded-md px-3 py-1 font-bold transition-colors ${
                activeView === 'archive' ? 'bg-sky-700 text-white shadow-xs' : 'text-slate-700'
              }`}
            >
              أرشيف التقارير ({savedReports.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setDraft(createDraftReport(draft.templateKey, actorName));
              setActiveView('editor');
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 text-xs font-extrabold text-sky-900 hover:bg-sky-100"
          >
            <Plus className="h-3.5 w-3.5" />
            تقرير جديد
          </button>
        </div>
      </div>

      {activeView === 'archive' ? (
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-3 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                placeholder="بحث برقم التقرير، الجهة، العميل، أو الرقم التسلسلي..."
                className="w-full h-9 rounded-lg border border-slate-300 bg-slate-50 pr-8 pl-3 text-xs focus:border-sky-600 focus:bg-white focus:outline-none"
              />
            </div>
            <span className="text-xs font-bold text-slate-500">
              إجمالي التقارير المحفوظة: {filteredArchive.length}
            </span>
          </div>

          {filteredArchive.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500">
              لا توجد تقارير محفوظة في الأرشيف بعد — أنشئ تقريراً من شاشة الإعداد ثم اضغط «حفظ».
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 font-extrabold">
                  <tr>
                    <th className="p-2 text-right">رقم التقرير</th>
                    <th className="p-2 text-right">التاريخ</th>
                    <th className="p-2 text-right">الجهة / العميل</th>
                    <th className="p-2 text-right">نوع التقرير</th>
                    <th className="p-2 text-right">الجهاز / السيريال</th>
                    <th className="p-2 text-center">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredArchive.map((rep) => (
                    <tr key={rep.id} className="hover:bg-sky-50/50">
                      <td className="p-2 font-mono font-black text-sky-800 whitespace-nowrap">
                        {rep.reportCode}
                      </td>
                      <td className="p-2 font-mono text-slate-600 whitespace-nowrap">
                        {rep.reportDate}
                      </td>
                      <td className="p-2 font-bold text-slate-900">
                        <div>{rep.addressedTo}</div>
                        {rep.recipientDept && (
                          <div className="text-[10.5px] font-normal text-slate-500">
                            {rep.recipientDept}
                          </div>
                        )}
                      </td>
                      <td className="p-2 text-slate-700">{rep.reportTitleAr}</td>
                      <td className="p-2 text-slate-700">
                        <div className="font-semibold">
                          {rep.deviceType} {rep.deviceBrandModel}
                        </div>
                        {rep.serialNumber && (
                          <div dir="ltr" className="font-mono text-[10.5px] text-slate-500 text-right">
                            S/N: {rep.serialNumber}
                          </div>
                        )}
                      </td>
                      <td className="p-2 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setDraft(rep);
                              setEditingId(rep.id);
                              setActiveView('editor');
                              setPreviewModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-sky-300 bg-sky-50 px-2 py-1 text-[11px] font-bold text-sky-900 hover:bg-sky-100"
                          >
                            <Eye className="h-3 w-3" />
                            معاينة
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDraft(rep);
                              setEditingId(rep.id);
                              setActiveView('editor');
                            }}
                            className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-800 hover:bg-slate-50"
                          >
                            تعديل
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteReport(rep.id)}
                            title="حذف التقرير"
                            className="rounded-md border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
          {/* RIGHT SIDE: Smart Report Editor Form */}
          <div className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-3 space-y-3 shadow-2xs">
            {/* Quick Official Templates */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-extrabold text-slate-800">
                  <Sparkles className="h-3.5 w-3.5 text-sky-600" />
                  اختر قالب التقرير الرسمي الجاهز:
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {(Object.keys(REPORT_TEMPLATES) as ReportTemplateKey[]).map((key) => {
                  const tpl = REPORT_TEMPLATES[key];
                  const active = draft.templateKey === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => applyTemplate(key)}
                      className={`rounded-lg border p-2 text-right transition-colors ${
                        active
                          ? 'border-sky-600 bg-sky-50/90 text-sky-950 ring-1 ring-sky-300'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300'
                      }`}
                    >
                      <div className="text-[11.5px] font-extrabold leading-snug">{tpl.name}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                        {tpl.shortDesc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional 1-Click Import from Maintenance Tickets */}
            {tickets.length > 0 && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-2 flex items-center gap-2">
                <Wrench className="h-4 w-4 text-indigo-700 shrink-0" />
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) handleImportFromTicket(e.target.value);
                    e.target.value = '';
                  }}
                  className="flex-1 rounded-md border border-indigo-200 bg-white px-2 py-1 text-xs font-bold text-slate-800 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="">استيراد بيانات جهاز من تذكرة صيانة قائمة (اختياري)...</option>
                  {tickets.slice(0, 60).map((tk) => (
                    <option key={tk.id} value={tk.id}>
                      {tk.ticketCode} — {tk.customerName} ({tk.deviceType} {tk.deviceBrand})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Report Meta & Addressed To */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                  الرقم المرجعي للتقرير
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={draft.reportCode}
                  onChange={(e) => setDraft({ ...draft, reportCode: e.target.value })}
                  className="w-full h-8 rounded-lg border border-slate-300 px-2 font-mono font-bold text-slate-900 text-left focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                  تاريخ الإصدار
                </label>
                <input
                  type="date"
                  value={draft.reportDate}
                  onChange={(e) => setDraft({ ...draft, reportDate: e.target.value })}
                  className="w-full h-8 rounded-lg border border-slate-300 px-2 font-mono font-bold text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div className="col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                  عنوان التقرير الرسمي
                </label>
                <input
                  type="text"
                  value={draft.reportTitleAr}
                  onChange={(e) => setDraft({ ...draft, reportTitleAr: e.target.value })}
                  className="w-full h-8 rounded-lg border border-slate-300 px-2.5 font-bold text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div className="col-span-2">
                <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                  الجهة الحكومية / الشركة / اسم العميل *
                </label>
                <input
                  type="text"
                  list="mtc-report-customers-list"
                  value={draft.addressedTo}
                  onChange={(e) => {
                    const val = e.target.value;
                    const matched = customersLedger.find((c) => c.name === val);
                    setDraft({
                      ...draft,
                      addressedTo: val,
                      customerPhone: matched?.phone || draft.customerPhone,
                    });
                  }}
                  placeholder="مثال: المديرية العامة للتربية والتعليم بمحافظة ظفار / أو اسم العميل"
                  className="w-full h-8 rounded-lg border border-sky-400 bg-white px-2.5 font-bold text-slate-900 focus:border-sky-600 focus:outline-none"
                />
                <datalist id="mtc-report-customers-list">
                  {customersLedger.slice(0, 250).map((c) => (
                    <option key={c.id} value={c.name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                  عناية / القسم / الصفة
                </label>
                <input
                  type="text"
                  value={draft.recipientDept}
                  onChange={(e) => setDraft({ ...draft, recipientDept: e.target.value })}
                  className="w-full h-8 rounded-lg border border-slate-300 px-2 text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                  رقم الهاتف / التواصل
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={draft.customerPhone}
                  onChange={(e) => setDraft({ ...draft, customerPhone: e.target.value })}
                  placeholder="9XXXXXXX"
                  className="w-full h-8 rounded-lg border border-slate-300 px-2 font-mono text-right text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
            </div>

            {/* Device / Asset Identification */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2 text-xs">
              <p className="font-extrabold text-slate-800 flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-sky-700" />
                بيانات الجهاز أو الأصل محل الفحص
              </p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                    نوع الجهاز
                  </label>
                  <input
                    type="text"
                    value={draft.deviceType}
                    onChange={(e) => setDraft({ ...draft, deviceType: e.target.value })}
                    placeholder="لابتوب / طابعة / جهاز مكتبي / كاميرا"
                    className="w-full h-8 rounded-md border border-slate-300 bg-white px-2 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                    الماركة والموديل
                  </label>
                  <input
                    type="text"
                    value={draft.deviceBrandModel}
                    onChange={(e) => setDraft({ ...draft, deviceBrandModel: e.target.value })}
                    placeholder="HP ProBook 450 G8 / Canon..."
                    className="w-full h-8 rounded-md border border-slate-300 bg-white px-2 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                    الرقم التسلسلي (Serial No.)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={draft.serialNumber}
                    onChange={(e) => setDraft({ ...draft, serialNumber: e.target.value })}
                    placeholder="S/N..."
                    className="w-full h-8 rounded-md border border-slate-300 bg-white px-2 font-mono text-left text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                    رقم الأصل / العهدة الحكومية
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={draft.assetTag}
                    onChange={(e) => setDraft({ ...draft, assetTag: e.target.value })}
                    placeholder="Asset Tag (اختياري)"
                    className="w-full h-8 rounded-md border border-slate-300 bg-white px-2 font-mono text-left text-slate-900"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                    الحالة الظاهرية عند الاستلام
                  </label>
                  <input
                    type="text"
                    value={draft.physicalCondition}
                    onChange={(e) => setDraft({ ...draft, physicalCondition: e.target.value })}
                    className="w-full h-8 rounded-md border border-slate-300 bg-white px-2 text-slate-900"
                  />
                </div>
              </div>
            </div>

            {/* Technical Findings & Recommendation */}
            <div className="space-y-2 text-xs">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                  الشكوى / سبب الفحص
                </label>
                <textarea
                  rows={2}
                  value={draft.reportedComplaint}
                  onChange={(e) => setDraft({ ...draft, reportedComplaint: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                  نتائج الفحص الفني التفصيلية (كل سطر يظهر كبند منظم)
                </label>
                <textarea
                  rows={4}
                  value={draft.inspectionFindings}
                  onChange={(e) => setDraft({ ...draft, inspectionFindings: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                  الأجزاء التالفة أو المطلوبة (اختياري)
                </label>
                <input
                  type="text"
                  value={draft.damagedParts}
                  onChange={(e) => setDraft({ ...draft, damagedParts: e.target.value })}
                  className="w-full h-8 rounded-lg border border-slate-300 px-2.5 text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-slate-600">
                  التوصية الفنية الرسمية
                </label>
                <select
                  value={draft.recommendationKey}
                  onChange={(e) => {
                    const key = e.target.value as ReportRecommendationKey;
                    setDraft({
                      ...draft,
                      recommendationKey: key,
                      recommendationText:
                        key === 'custom'
                          ? draft.recommendationText
                          : RECOMMENDATION_PRESETS[key].text,
                    });
                  }}
                  className="w-full h-8 rounded-lg border border-slate-300 bg-white px-2 font-bold text-slate-900"
                >
                  {(Object.keys(RECOMMENDATION_PRESETS) as ReportRecommendationKey[]).map((rk) => (
                    <option key={rk} value={rk}>
                      {RECOMMENDATION_PRESETS[rk].label}
                    </option>
                  ))}
                </select>
                <textarea
                  rows={2}
                  value={draft.recommendationText}
                  onChange={(e) => setDraft({ ...draft, recommendationText: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 items-end">
                <div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 mb-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.showEstimatedCost}
                      onChange={(e) =>
                        setDraft({ ...draft, showEstimatedCost: e.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-sky-600"
                    />
                    إظهار التكلفة التقديرية (ر.ع.)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.001"
                    disabled={!draft.showEstimatedCost}
                    value={draft.estimatedCost}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        estimatedCost: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full h-8 rounded-lg border border-slate-300 px-2 font-mono font-bold text-slate-900 disabled:opacity-40"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                    اسم الفاحص / المعدّ
                  </label>
                  <input
                    type="text"
                    value={draft.inspectorName}
                    onChange={(e) => setDraft({ ...draft, inspectorName: e.target.value })}
                    className="w-full h-8 rounded-lg border border-slate-300 px-2 font-bold text-slate-900"
                  />
                </div>
              </div>
            </div>

            {/* Editor Action Buttons */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={handleSaveReport}
                className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-sky-700 px-2.5 py-2 text-xs font-extrabold text-white hover:bg-sky-800 whitespace-nowrap"
              >
                <Save className="h-3.5 w-3.5" />
                حفظ
              </button>
              <button
                type="button"
                onClick={() => setPreviewModalOpen(true)}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-sky-300 bg-sky-50 px-2.5 py-2 text-xs font-extrabold text-sky-900 hover:bg-sky-100 whitespace-nowrap"
              >
                <Eye className="h-3.5 w-3.5" />
                معاينة
              </button>
              <button
                type="button"
                disabled={printing}
                onClick={handlePrint}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-slate-900 px-2.5 py-2 text-xs font-extrabold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
              >
                {printing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
                طباعة
              </button>
              <button
                type="button"
                disabled={sharingPdf}
                onClick={handleShareWhatsApp}
                className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-2 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
              >
                {sharingPdf ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <MessageCircle className="h-3.5 w-3.5" />
                )}
                واتساب
              </button>
              <button
                type="button"
                disabled={sharingNative}
                onClick={handleNativeShare}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-indigo-300 bg-indigo-50 px-2.5 py-2 text-xs font-extrabold text-indigo-900 hover:bg-indigo-100 disabled:opacity-60 whitespace-nowrap"
              >
                {sharingNative ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Share2 className="h-3.5 w-3.5" />
                )}
                مشاركة
              </button>
            </div>
          </div>

          {/* LEFT SIDE: Live Official A4 Document Preview Screen */}
          <div className="xl:col-span-7 space-y-2">
            <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-2xs">
              <span className="inline-flex items-center gap-1.5 font-extrabold text-slate-800">
                <FileCheck2 className="h-4 w-4 text-sky-700" />
                شاشة عرض التقرير الرسمي (A4)
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <label className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 font-bold text-sky-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showStamp}
                    onChange={(e) => setShowStamp(e.target.checked)}
                    className="h-3.5 w-3.5 accent-sky-600"
                  />
                  الختم
                </label>
                <label className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 font-bold text-indigo-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showSignature}
                    onChange={(e) => setShowSignature(e.target.checked)}
                    className="h-3.5 w-3.5 accent-indigo-600"
                  />
                  التوقيع
                </label>
                <button
                  type="button"
                  onClick={() => setPreviewModalOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 font-extrabold text-sky-900 hover:bg-sky-100 whitespace-nowrap"
                >
                  <Eye className="h-3.5 w-3.5" />
                  معاينة
                </button>
                <button
                  type="button"
                  disabled={sharingPdf}
                  onClick={handleShareWhatsApp}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                >
                  {sharingPdf ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <MessageCircle className="h-3.5 w-3.5" />
                  )}
                  إرسال واتساب
                </button>
                <button
                  type="button"
                  disabled={sharingNative}
                  onClick={handleNativeShare}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1 font-extrabold text-indigo-900 hover:bg-indigo-100 disabled:opacity-60 whitespace-nowrap"
                >
                  {sharingNative ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Share2 className="h-3.5 w-3.5" />
                  )}
                  مشاركة
                </button>
                <button
                  type="button"
                  disabled={printing}
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 font-extrabold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                >
                  {printing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Printer className="h-3.5 w-3.5" />
                  )}
                  طباعة
                </button>
              </div>
            </div>

            <A4PreviewViewport titleHint={`معاينة التقرير الرسمي (${draft.reportCode})`}>
              {renderOfficialReportSheet('printable-official-report')}
            </A4PreviewViewport>
          </div>
        </div>
      )}

      {/* Full-Screen Official Report Preview Modal (triggered via معاينة button) */}
      {previewModalOpen &&
        createPortal(
          <div
            className="print-modal-backdrop fixed inset-0 z-50 flex items-start justify-center bg-slate-900/65 backdrop-blur-xs p-2 sm:p-5 overflow-y-auto"
            onClick={() => setPreviewModalOpen(false)}
          >
            <div
              dir="rtl"
              className="print-modal-card w-full max-w-[228mm] rounded-2xl bg-white shadow-2xl overflow-hidden my-2 sm:my-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="no-print border-b border-slate-200 bg-slate-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileCheck2 className="h-4 w-4 text-sky-700" />
                  <span className="text-xs sm:text-sm font-black text-slate-900">
                    معاينة التقرير الفني الرسمي · {draft.reportCode}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <label className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 font-bold text-sky-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showStamp}
                      onChange={(e) => setShowStamp(e.target.checked)}
                      className="h-3.5 w-3.5 accent-sky-600"
                    />
                    إضافة الختم
                  </label>
                  <label className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-bold text-indigo-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showSignature}
                      onChange={(e) => setShowSignature(e.target.checked)}
                      className="h-3.5 w-3.5 accent-indigo-600"
                    />
                    التوقيع الإلكتروني
                  </label>
                  <button
                    type="button"
                    disabled={sharingPdf}
                    onClick={handleShareWhatsApp}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    {sharingPdf ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <MessageCircle className="h-3.5 w-3.5" />
                    )}
                    إرسال واتساب
                  </button>
                  <button
                    type="button"
                    disabled={sharingNative}
                    onClick={handleNativeShare}
                    className="inline-flex items-center gap-1 rounded-xl border border-indigo-300 bg-indigo-50 px-3 py-1.5 font-extrabold text-indigo-900 hover:bg-indigo-100 disabled:opacity-60"
                  >
                    {sharingNative ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Share2 className="h-3.5 w-3.5" />
                    )}
                    مشاركة
                  </button>
                  <button
                    type="button"
                    disabled={printing}
                    onClick={handlePrint}
                    className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-1.5 font-extrabold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {printing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Printer className="h-3.5 w-3.5" />
                    )}
                    طباعة / PDF
                  </button>
                  <button
                    type="button"
                    aria-label="إغلاق المعاينة"
                    onClick={() => setPreviewModalOpen(false)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-200"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <A4PreviewViewport titleHint={`معاينة كاملة للتقرير (${draft.reportCode})`}>
                {renderOfficialReportSheet('printable-official-report-modal')}
              </A4PreviewViewport>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
