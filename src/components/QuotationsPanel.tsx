import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  CheckSquare,
  ChevronDown,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  FileUp,
  GripVertical,
  Loader2,
  MessageCircle,
  Move,
  PackagePlus,
  Palette,
  PenLine,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { SHOP_INFO } from '../data/catalog';
import { exportTableToExcel } from '../lib/excelUtils';
import { auth, db } from '../lib/firebase';
import { normalizeWaPhone, sharePdfToWhatsApp } from '../lib/pdfShare';
import { printDocumentReliably } from '../lib/printDocument';
import { buildQuotationSignUrl } from '../lib/remoteSignLink';
import {
  classifyAndEnrichQuotationItems,
  parseQuotationFile,
} from '../lib/quotationFileImport';
import {
  analyzeQuotationPdfWithAI,
  findBestCatalogProduct,
  type ScannedQuotationResult,
} from '../lib/documentScanner';
import { A4PreviewViewport } from './A4PreviewViewport';
import { CameraScanButton } from './CameraScanButton';
import {
  QuotationImportReviewModal,
  type QuotationImportReportState,
} from './QuotationImportReviewModal';
import { generateSmartProductCode, smartMatch } from '../lib/smartSearch';
import type { VoiceQuotationResult } from './VoiceCommandButton';
import { resolveSmartVoiceItems } from '../lib/voiceSmartBundle';
import { subscribeGlobalVoiceCommand } from '../lib/globalVoiceBus';
import {
  formatOMR,
  formatShortDate,
  generateCode,
  isServiceProduct,
  QUOTATION_STATUS_LABELS,
  type CustomerLedger,
  type InvoiceItem,
  type Product,
  type Quotation,
  type QuotationStatus,
  type StoreCategory,
} from '../types';
import { CompanyStamp } from './CompanyStamp';
import {
  amountToEnglishOMR,
  MtcBrandCrest,
  QUOTATION_THEMES,
  StationeryFooterBar,
  type QuotationThemeId,
} from './DocumentStationery';
import {
  ColumnPickerButton,
  useInvoiceTableColumns,
  type InvoiceColumnId,
} from './InvoiceTableColumns';
import { ProductQuickModal } from './ProductQuickModal';
import { ProductSearchSplitDropdown } from './ProductSearchSplitDropdown';
import { ElectronicSignatureGraphic, SignatureImage } from './SignatureImage';
import { SignaturePadBox, type SignaturePayload } from './SignaturePadBox';

interface QuotationsPanelProps {
  quotations: Quotation[];
  products: Product[];
  customCategories?: StoreCategory[];
  customersLedger?: CustomerLedger[];
  actorUid: string;
  actorName: string;
  isOwner?: boolean;
  granularPermissions?: Record<string, boolean>;
  approvedStaffSignature?: string;
  maxPrintCount?: number;
  canDeleteRecords?: boolean;
  onAddStoreCategory?: (label: string, imageUrl?: string) => Promise<string | null>;
  onSaveProduct?: (
    data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
    editId?: string,
  ) => Promise<Product | void | null>;
  onSaveQuotation: (
    payload: Omit<Quotation, 'id' | 'createdAt' | 'updatedAt'>,
    editingId?: string,
    customDate?: Date | null,
  ) => Promise<void>;
  onDeleteQuotation: (id: string) => Promise<void>;
  onRecordQuotationPrint: (quotation: Quotation) => Promise<boolean>;
  onConvertToInvoice: (quotation: Quotation) => Promise<void>;
  onSignQuotationCustomer: (quotation: Quotation, payload: SignaturePayload) => Promise<void>;
  onToast: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

interface QuoteLineRow {
  uid: string;
  productId: string;
  sku: string;
  name: string;
  unit: string;
  available: number;
  costPrice: number;
  qty: number;
  price: number;
  discount: number;
  taxPercent: number;
}

function round3(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(3));
}

function makeUid(): string {
  return `qrow-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function pad2Q(n: number): string {
  return String(n).padStart(2, '0');
}

function getTodayIsoQuote(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2Q(d.getMonth() + 1)}-${pad2Q(d.getDate())}`;
}

function extractIsoFromQuoteTs(ts: unknown): string {
  if (!ts) return getTodayIsoQuote();
  let d: Date | null = null;
  if (ts instanceof Date) d = ts;
  else if (typeof ts === 'string' || typeof ts === 'number') d = new Date(ts);
  else if (typeof (ts as { toDate?: () => Date }).toDate === 'function') {
    d = (ts as { toDate: () => Date }).toDate();
  }
  if (!d || Number.isNaN(d.getTime())) return getTodayIsoQuote();
  return `${d.getFullYear()}-${pad2Q(d.getMonth() + 1)}-${pad2Q(d.getDate())}`;
}

function isoDateToLocalQuoteDate(iso: string): Date {
  const today = getTodayIsoQuote();
  if (!iso || iso === today) return new Date();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
}

function normalizeQuotationCode(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  if (/^(QUO|QUT)-[0-9]{4,8}$/.test(trimmed)) return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length > 0) {
    return `QUO-${digits.slice(0, 8).padStart(4, '0')}`;
  }
  return generateCode('QUO');
}

interface QuotationCommercialTerm {
  id: string;
  label: string;
  prefix?: string;
  text: string;
  options?: string[];
  defaultChecked?: boolean;
}

const QUOTATION_COMMERCIAL_TERMS: QuotationCommercialTerm[] = [
  {
    id: 'validity',
    label: 'صلاحية عرض السعر',
    prefix: 'صلاحية عرض السعر: ',
    text: 'الأسعار سارية لمدة 7 أيام من تاريخ إصدار عرض السعر.',
    options: [
      'الأسعار سارية لمدة 3 أيام من تاريخ إصدار عرض السعر.',
      'الأسعار سارية لمدة 7 أيام من تاريخ إصدار عرض السعر.',
      'الأسعار سارية لمدة 15 يوماً من تاريخ إصدار عرض السعر.',
      'الأسعار سارية لمدة 30 يوماً من تاريخ إصدار عرض السعر.',
      'الأسعار سارية حتى نفاد الكمية.',
    ],
    defaultChecked: true,
  },
  {
    id: 'payment',
    label: 'طريقة الدفع',
    prefix: 'طريقة الدفع: ',
    text: 'الدفع نقداً أو بتحويل بنكي قبل التسليم.',
    options: [
      'الدفع نقداً أو بتحويل بنكي قبل التسليم.',
      '50% دفعة مقدمة عند التعميد و50% عند التسليم والتشغيل.',
      '100% عند التسليم والفحص.',
      'آجل خلال 15 يوماً (للجهات الحكومية والشركات المعتمدة).',
      'آجل خلال 30 يوماً من تاريخ الفاتورة الرسمية.',
    ],
    defaultChecked: true,
  },
  {
    id: 'warranty',
    label: 'الضمان',
    prefix: 'الضمان: ',
    text: 'ضمان رسمي لمدة سنة واحدة ضد عيوب الصناعة فقط (ولا يشمل الكسر أو السوائل أو سوء الاستخدام أو تذبذب الكهرباء).',
    options: [
      'ضمان رسمي لمدة سنة واحدة ضد عيوب الصناعة فقط (ولا يشمل الكسر أو السوائل أو سوء الاستخدام أو تذبذب الكهرباء).',
      'ضمان لمدة 6 أشهر ضد عيوب الصناعة فقط (ولا يشمل الكسر أو السوائل).',
      'ضمان لمدة 3 أشهر على الصيانة وقطع الغيار المستبدلة.',
      'ضمان الوكيل المعتمد لمدة سنتين.',
      'بدون ضمان (أصناف ومستلزمات استهلاكية).',
    ],
    defaultChecked: true,
  },
  {
    id: 'delivery',
    label: 'وقت التسليم',
    prefix: 'وقت التسليم: ',
    text: 'خلال 1 إلى 3 أيام عمل داخل ولاية صلالة من تاريخ التعميد.',
    options: [
      'فوري (في نفس اليوم).',
      'خلال 1 إلى 3 أيام عمل داخل ولاية صلالة من تاريخ التعميد.',
      'خلال 3 إلى 5 أيام عمل من تاريخ التعميد.',
      'خلال أسبوع (7 أيام عمل) من تاريخ التعميد.',
      'خلال 14 يوماً من تاريخ تأكيد الطلب.',
    ],
    defaultChecked: true,
  },
  {
    id: 'vat_clause',
    label: 'ضريبة القيمة المضافة (VAT)',
    prefix: 'الضريبة: ',
    text: 'الأسعار المذكورة غير شاملة ضريبة القيمة المضافة (VAT 5%).',
    options: [
      'الأسعار المذكورة غير شاملة ضريبة القيمة المضافة (VAT 5%).',
      'الأسعار المذكورة شاملة ضريبة القيمة المضافة (VAT 5%).',
    ],
  },
  {
    id: 'installation',
    label: 'التركيب والتشغيل',
    text: 'يشمل العرض التوريد والتركيب والتشغيل الأساسي داخل ولاية صلالة.',
  },
  {
    id: 'stock_subject',
    label: 'توفر المخزون',
    text: 'التوريد خاضع لتوفر الأصناف بالمخزون وقت تأكيد الطلب.',
  },
  {
    id: 'support_30d',
    label: 'الدعم الفني والتدريب',
    text: 'يشمل العرض تدريباً أساسياً ودعماً فنياً مجانياً لمدة 30 يوماً بعد التسليم.',
  },
  {
    id: 'extra_works',
    label: 'الأعمال الإضافية',
    text: 'أي تمديدات كوابل أو أعمال إضافية خارج البنود المذكورة تُحتسب بتكلفة منفصلة بعد موافقة العميل.',
  },
];

const DEFAULT_SELECTED_TERM_IDS = QUOTATION_COMMERCIAL_TERMS.filter((t) => t.defaultChecked).map(
  (t) => t.id,
);

const DEFAULT_TERM_CHOICES: Record<string, string> = Object.fromEntries(
  QUOTATION_COMMERCIAL_TERMS.map((t) => [t.id, t.text]),
);

function buildNotesFromTerms(
  selectedIds: string[],
  customText: string,
  choices: Record<string, string> = DEFAULT_TERM_CHOICES,
): string {
  const lines: string[] = [];
  for (const term of QUOTATION_COMMERCIAL_TERMS) {
    if (selectedIds.includes(term.id)) {
      const chosen = choices[term.id] || term.text;
      lines.push(term.prefix ? `${term.prefix}${chosen}` : chosen);
    }
  }
  const trimmedCustom = customText.trim();
  if (trimmedCustom) lines.push(trimmedCustom);
  return lines.join('\n');
}

function parseNotesToTerms(rawNotes: string): {
  selectedIds: string[];
  choices: Record<string, string>;
  customText: string;
} {
  const lines = String(rawNotes || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^\d+[\)\.\-]\s*/, '').replace(/^[•\-]\s*/, '').trim())
    .filter(Boolean);
  const selectedIds: string[] = [];
  const choices: Record<string, string> = { ...DEFAULT_TERM_CHOICES };
  const remaining: string[] = [];

  for (const line of lines) {
    let matchedTerm: QuotationCommercialTerm | undefined;
    let matchedValue = line;

    for (const term of QUOTATION_COMMERCIAL_TERMS) {
      if (term.prefix && line.startsWith(term.prefix)) {
        matchedTerm = term;
        matchedValue = line.slice(term.prefix.length).trim();
        break;
      }
      if (term.options && term.options.includes(line)) {
        matchedTerm = term;
        matchedValue = line;
        break;
      }
      if (term.text === line) {
        matchedTerm = term;
        matchedValue = line;
        break;
      }
    }

    if (matchedTerm) {
      if (!selectedIds.includes(matchedTerm.id)) selectedIds.push(matchedTerm.id);
      if (matchedValue) choices[matchedTerm.id] = matchedValue;
    } else {
      remaining.push(line);
    }
  }
  return { selectedIds, choices, customText: remaining.join('\n') };
}

type QuoteSectionKey = 'header' | 'kpi' | 'client' | 'items' | 'totals' | 'signatures';
const DEFAULT_QUOTE_SECTION_ORDER: QuoteSectionKey[] = [
  'header',
  'kpi',
  'client',
  'items',
  'totals',
  'signatures',
];
const QUOTE_SECTION_LABELS: Record<QuoteSectionKey, string> = {
  header: 'الترويسة والعنوان',
  kpi: 'شريط الملخص والرقم',
  client: 'بيانات العميل والحالة',
  items: 'جدول الأصناف',
  totals: 'الشروط والإجماليات',
  signatures: 'التوقيعات والختم',
};
const QUOTE_LAYOUT_STORAGE_KEY = 'mtc_quotation_layout_order_v1';

function loadSavedQuoteOrder(): QuoteSectionKey[] {
  try {
    const raw = localStorage.getItem(QUOTE_LAYOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_QUOTE_SECTION_ORDER;
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.length === DEFAULT_QUOTE_SECTION_ORDER.length &&
      DEFAULT_QUOTE_SECTION_ORDER.every((k) => parsed.includes(k))
    ) {
      return parsed as QuoteSectionKey[];
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_QUOTE_SECTION_ORDER;
}

export const QuotationsPanel: React.FC<QuotationsPanelProps> = ({
  quotations,
  products,
  customCategories = [],
  customersLedger = [],
  actorUid,
  actorName,
  isOwner = true,
  granularPermissions,
  approvedStaffSignature = '',
  maxPrintCount,
  canDeleteRecords = false,
  onAddStoreCategory,
  onSaveProduct,
  onSaveQuotation,
  onDeleteQuotation,
  onRecordQuotationPrint,
  onConvertToInvoice,
  onSignQuotationCustomer,
  onToast,
}) => {
  const allowQuoteNew = isOwner || granularPermissions?.quotes_new !== false;
  const allowQuoteEdit = isOwner || granularPermissions?.quotes_edit !== false;
  const allowQuoteDelete = isOwner || (canDeleteRecords && granularPermissions?.quotes_delete !== false);
  const canViewCost = isOwner || granularPermissions?.products_view_cost !== false;

  // Open directly on new quotation editor alongside quotations list (matching Sales/Purchases)
  const [viewMode, setViewMode] = useState<'sahl' | 'list'>('sahl');

  // Resizable & Show/Hide Table Columns (persisted automatically)
  const {
    columnDefs,
    visibleColumns,
    widths,
    visible,
    totalTableWidth,
    toggleColumn,
    applyToAllScreens,
    resetColumns,
    startResize,
  } = useInvoiceTableColumns('mtc_quotation_cols_v1', 'sales');

  // Editor state
  const [activeQuoteId, setActiveQuoteId] = useState<string | null>(null);
  const [quotationCode, setQuotationCode] = useState<string>(() => generateCode('QUO'));
  const [quotationDate, setQuotationDate] = useState<string>(() => getTodayIsoQuote());
  const [nowClock] = useState<Date>(() => new Date());
  const [saveErrorDiag, setSaveErrorDiag] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerCompany, setCustomerCompany] = useState('');
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const [validUntil, setValidUntil] = useState(() =>
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
  );
  const [status, setStatus] = useState<QuotationStatus>('sent');
  const [selectedTermIds, setSelectedTermIds] = useState<string[]>(() => DEFAULT_SELECTED_TERM_IDS);
  const [termChoices, setTermChoices] = useState<Record<string, string>>(() => ({
    ...DEFAULT_TERM_CHOICES,
  }));
  const [customTermsNote, setCustomTermsNote] = useState('');
  const [termsPanelOpen, setTermsPanelOpen] = useState(false);
  const [notes, setNotes] = useState(() =>
    buildNotesFromTerms(DEFAULT_SELECTED_TERM_IDS, '', DEFAULT_TERM_CHOICES),
  );
  const [importingFile, setImportingFile] = useState(false);
  const [importingPdf, setImportingPdf] = useState(false);
  const [importReviewReport, setImportReviewReport] = useState<QuotationImportReportState | null>(
    null,
  );
  const fileImportInputRef = useRef<HTMLInputElement | null>(null);
  const pdfImportInputRef = useRef<HTMLInputElement | null>(null);

  // Quick Entry Bar
  const [quickQuery, setQuickQuery] = useState('');
  const [quickDropdownOpen, setQuickDropdownOpen] = useState(false);
  const [quickHighlightIdx, setQuickHighlightIdx] = useState(0);
  const [quickSelectedProduct, setQuickSelectedProduct] = useState<Product | null>(null);
  const [quickQty, setQuickQty] = useState('1');
  const [quickPrice, setQuickPrice] = useState('');
  const [quickNewProductOpen, setQuickNewProductOpen] = useState(false);

  // Table rows & selection
  const [rows, setRows] = useState<QuoteLineRow[]>([]);
  const [selectedRowIdx, setSelectedRowIdx] = useState<number>(-1);

  // Bottom bar calculations
  const [discountAmount, setDiscountAmount] = useState('0');
  const [discountPercent, setDiscountPercent] = useState('0');
  const [vatEnabled, setVatEnabled] = useState(false);
  const [vatPercent, setVatPercent] = useState('5');
  const [saving, setSaving] = useState(false);
  const [searchQuoteModalOpen, setSearchQuoteModalOpen] = useState(false);
  const [searchModalQuery, setSearchModalQuery] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // List & selection state
  const [search, setSearch] = useState('');
  const [selectedQuoteIds, setSelectedQuoteIds] = useState<Set<string>>(() => new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);

  // Print Preview Modal state
  const [previewQuotationState, setPreviewQuotation] = useState<Quotation | null>(null);
  const previewQuotation = previewQuotationState
    ? quotations.find((q) => q.id === previewQuotationState.id) || previewQuotationState
    : null;

  useEffect(() => {
    if (!previewQuotation) return;
    document.body.classList.add('has-print-modal');
    return () => {
      document.body.classList.remove('has-print-modal');
    };
  }, [Boolean(previewQuotation)]);

  const [showCustSignPad, setShowCustSignPad] = useState(false);
  const [custSignerName, setCustSignerName] = useState('');
  const [savingSign, setSavingSign] = useState(false);
  const [sharingPdf, setSharingPdf] = useState(false);
  const [showStamp, setShowStamp] = useState(true);
  const [showElectronicSignature, setShowElectronicSignature] = useState(true);
  const [previewVatEnabled, setPreviewVatEnabled] = useState(false);
  const [previewVatPercent, setPreviewVatPercent] = useState(5);
  const [previewTermsOpen, setPreviewTermsOpen] = useState(false);
  const [previewTermIds, setPreviewTermIds] = useState<string[]>(() => DEFAULT_SELECTED_TERM_IDS);
  const [previewTermChoices, setPreviewTermChoices] = useState<Record<string, string>>(() => ({
    ...DEFAULT_TERM_CHOICES,
  }));
  const [previewCustomTermText, setPreviewCustomTermText] = useState('');
  const [quoteSectionOrder, setQuoteSectionOrder] = useState<QuoteSectionKey[]>(() =>
    loadSavedQuoteOrder(),
  );
  const [quoteReorderMode, setQuoteReorderMode] = useState(false);
  const [draggedQuoteSection, setDraggedQuoteSection] = useState<QuoteSectionKey | null>(null);
  const [mobilePreviewOptionsOpen, setMobilePreviewOptionsOpen] = useState(false);

  useEffect(() => {
    if (!previewQuotation) return;
    const initRate = Math.max(0, Number(previewQuotation.taxPercent) || 0);
    setPreviewVatEnabled(initRate > 0 || (Number(previewQuotation.taxAmount) || 0) > 0);
    setPreviewVatPercent(initRate > 0 ? initRate : 5);
    const parsed = parseNotesToTerms(previewQuotation.notes || '');
    setPreviewTermIds(
      parsed.selectedIds.length > 0 || parsed.customText
        ? parsed.selectedIds
        : DEFAULT_SELECTED_TERM_IDS,
    );
    setPreviewTermChoices(parsed.choices);
    setPreviewCustomTermText(parsed.customText);
    setPreviewTermsOpen(false);
  }, [previewQuotation?.id, previewQuotation?.taxPercent, previewQuotation?.taxAmount, previewQuotation?.notes]);

  const updateQuoteSectionOrder = (next: QuoteSectionKey[]) => {
    setQuoteSectionOrder(next);
    try {
      localStorage.setItem(QUOTE_LAYOUT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const moveQuoteSectionBy = (key: QuoteSectionKey, delta: -1 | 1) => {
    const idx = quoteSectionOrder.indexOf(key);
    if (idx < 0) return;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= quoteSectionOrder.length) return;
    const next = [...quoteSectionOrder];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    updateQuoteSectionOrder(next);
  };

  const reorderQuoteSectionTo = (fromKey: QuoteSectionKey, toKey: QuoteSectionKey) => {
    if (fromKey === toKey) return;
    const fromIdx = quoteSectionOrder.indexOf(fromKey);
    const toIdx = quoteSectionOrder.indexOf(toKey);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...quoteSectionOrder];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    updateQuoteSectionOrder(next);
  };

  const isCustomQuoteOrder = quoteSectionOrder.some(
    (k, i) => k !== DEFAULT_QUOTE_SECTION_ORDER[i],
  );

  const renderMovableQuoteSection = (key: QuoteSectionKey, content: React.ReactNode) => {
    const idx = quoteSectionOrder.indexOf(key);
    const isDragging = draggedQuoteSection === key;
    return (
      <div
        key={key}
        draggable
        onDragStart={(e) => {
          setDraggedQuoteSection(key);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', key);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
        }}
        onDrop={(e) => {
          e.preventDefault();
          const sourceKey = (draggedQuoteSection ||
            e.dataTransfer.getData('text/plain')) as QuoteSectionKey;
          if (sourceKey && DEFAULT_QUOTE_SECTION_ORDER.includes(sourceKey)) {
            reorderQuoteSectionTo(sourceKey, key);
          }
          setDraggedQuoteSection(null);
        }}
        onDragEnd={() => setDraggedQuoteSection(null)}
        className={`group relative transition-all ${
          quoteReorderMode
            ? 'rounded-lg border border-dashed border-sky-400 p-1.5 hover:border-sky-600 bg-sky-50/15'
            : 'hover:ring-1 hover:ring-sky-200/80 hover:rounded-lg'
        } ${isDragging ? 'opacity-45 scale-[0.99]' : ''}`}
      >
        <div
          className={`no-print absolute -top-2.5 left-2 z-20 flex items-center gap-1 rounded-full border border-sky-300 bg-white/95 px-2 py-0.5 text-[10px] font-bold text-sky-900 shadow-xs transition-opacity ${
            quoteReorderMode ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <span className="inline-flex items-center gap-0.5 cursor-grab active:cursor-grabbing" title="اسحب لتغيير مكان القسم">
            <GripVertical className="h-3 w-3 text-sky-600" />
            <span>{QUOTE_SECTION_LABELS[key]}</span>
          </span>
          <button
            type="button"
            disabled={idx <= 0}
            onClick={(e) => {
              e.stopPropagation();
              moveQuoteSectionBy(key, -1);
            }}
            title="تحريك لأعلى"
            className="rounded p-0.5 hover:bg-sky-100 disabled:opacity-30"
          >
            <ArrowUp className="h-3 w-3" />
          </button>
          <button
            type="button"
            disabled={idx >= quoteSectionOrder.length - 1}
            onClick={(e) => {
              e.stopPropagation();
              moveQuoteSectionBy(key, 1);
            }}
            title="تحريك لأسفل"
            className="rounded p-0.5 hover:bg-sky-100 disabled:opacity-30"
          >
            <ArrowDown className="h-3 w-3" />
          </button>
        </div>
        {content}
      </div>
    );
  };

  const toggleCommercialTerm = (termId: string) => {
    setSelectedTermIds((prev) => {
      const exists = prev.includes(termId);
      const next = exists ? prev.filter((id) => id !== termId) : [...prev, termId];
      setNotes(buildNotesFromTerms(next, customTermsNote, termChoices));
      return next;
    });
  };

  const handleTermChoiceChange = (termId: string, chosenText: string) => {
    const nextChoices = { ...termChoices, [termId]: chosenText };
    setTermChoices(nextChoices);
    const nextIds = selectedTermIds.includes(termId)
      ? selectedTermIds
      : [...selectedTermIds, termId];
    setSelectedTermIds(nextIds);
    setNotes(buildNotesFromTerms(nextIds, customTermsNote, nextChoices));
  };

  const handleCustomTermsChange = (val: string) => {
    setCustomTermsNote(val);
    setNotes(buildNotesFromTerms(selectedTermIds, val, termChoices));
  };

  const togglePreviewTerm = (termId: string) => {
    setPreviewTermIds((prev) =>
      prev.includes(termId) ? prev.filter((id) => id !== termId) : [...prev, termId],
    );
  };

  const handlePreviewTermChoiceChange = (termId: string, chosenText: string) => {
    setPreviewTermChoices((prev) => ({ ...prev, [termId]: chosenText }));
    setPreviewTermIds((prev) => (prev.includes(termId) ? prev : [...prev, termId]));
  };

  const appendImportedQuotationItems = useCallback(
    (
      importedItems: Array<{ matchedProductId?: string; description: string; qty: number; unitPrice: number }>,
      meta?: { customerName?: string; customerPhone?: string; customerCompany?: string; notes?: string },
      sourceLabel = 'الملف',
    ) => {
      if (meta?.customerName && !customerName.trim()) setCustomerName(meta.customerName);
      if (meta?.customerPhone && !customerPhone.trim()) setCustomerPhone(meta.customerPhone);
      if (meta?.customerCompany && !customerCompany.trim()) setCustomerCompany(meta.customerCompany);
      if (meta?.notes && !customTermsNote.trim()) {
        setCustomTermsNote(meta.notes);
        setNotes(buildNotesFromTerms(selectedTermIds, meta.notes, termChoices));
      }

      const vatVal = vatEnabled ? Math.max(0, Math.min(30, Number(vatPercent) || 0)) : 0;
      const nextRows: QuoteLineRow[] = importedItems
        .filter((it) => it.description.trim().length > 0)
        .map((it) => {
          const matched = findBestCatalogProduct(it.description, products, it.matchedProductId);
          const price =
            Number(it.unitPrice) > 0
              ? Number(it.unitPrice)
              : matched
                ? Number(matched.price) || 0
                : 0;
          return {
            uid: makeUid(),
            productId: matched?.id || '',
            sku: generateSmartProductCode(matched?.name || it.description, matched?.brand),
            name: matched ? matched.name : it.description.trim().slice(0, 180),
            unit: matched && !isServiceProduct(matched) ? 'قطعة' : 'خدمة',
            available: matched?.stockQty ?? 0,
            costPrice: matched ? Number(matched.costPrice) || 0 : 0,
            qty: Math.max(0.1, Number(it.qty) || 1),
            price: round3(price),
            discount: 0,
            taxPercent: vatVal,
          };
        });

      if (nextRows.length === 0) {
        onToast(`لم يتم العثور على بنود صالحة في ${sourceLabel}.`, 'warning');
        return;
      }

      setRows((prev) => {
        const merged = [...prev, ...nextRows];
        setSelectedRowIdx(merged.length - 1);
        return merged;
      });
      setViewMode('sahl');
      onToast(
        `تم استيراد ${nextRows.length} صنف من ${sourceLabel} — راجع الأسعار والكميات ثم احفظ عرض السعر.`,
        'success',
      );
    },
    [
      customerName,
      customerPhone,
      customerCompany,
      customTermsNote,
      selectedTermIds,
      vatEnabled,
      vatPercent,
      products,
      onToast,
    ],
  );

  const handleScannedQuotation = useCallback(
    (data: ScannedQuotationResult) => {
      const mapped = (data.items || []).map((it) => ({
        matchedProductId: it.matchedProductId,
        description: it.name,
        qty: it.qty || 1,
        unitPrice: it.unitPrice || 0,
      }));
      appendImportedQuotationItems(
        mapped,
        {
          customerName: data.customerName,
          customerPhone: data.customerPhone,
          customerCompany: data.customerCompany,
          notes: data.notes,
        },
        'الصورة',
      );
    },
    [appendImportedQuotationItems],
  );

  const handleImportQuoteFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingFile(true);
    try {
      const parsed = await parseQuotationFile(file);
      const enriched = classifyAndEnrichQuotationItems(
        parsed.items,
        products,
        customCategories,
      );
      const selectedCount = enriched.filter((it) => it.selected).length;
      const matchedCount = enriched.filter((it) => Boolean(it.matchedProductId)).length;
      const distinctCats = Array.from(new Set(enriched.map((it) => it.categoryLabel)));

      setImportReviewReport({
        sourceType: parsed.sourceType,
        fileName: file.name,
        documentTitle:
          parsed.sourceType === 'word'
            ? `استيراد بنود من ملف Word: ${file.name}`
            : `استيراد وتصنيف بنود من ملف Excel: ${file.name}`,
        customerName: parsed.customerName,
        customerPhone: parsed.customerPhone,
        executiveSummary: `تمت قراءة الملف وتصنيف ${enriched.length} بنداً تلقائياً ضمن ${distinctCats.length} تصنيفات (${distinctCats.slice(0, 6).join('، ')}). تم تحديد ${selectedCount} بنداً مناسباً للإضافة، منها ${matchedCount} صنفاً متطابقاً مع المخزون والأسعار.`,
        keyRequirements: [],
        warningsOrNotes:
          selectedCount < enriched.length
            ? [
                `تم استبعاد ${enriched.length - selectedCount} صفوف غير صالحة أو عناوين عامة تلقائياً — يمكنك تفعيلها يدوياً إن أردت.`,
              ]
            : [],
        items: enriched,
      });
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'تعذّر استيراد الملف — تأكد من صيغته (.xlsx / .docx).',
        'error',
      );
    } finally {
      setImportingFile(false);
    }
  };

  const handleImportQuotePdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingPdf(true);
    onToast('جارٍ قراءة ملف PDF وتحليله وتلخيص المطلوب فيه...', 'info');
    try {
      const res = await analyzeQuotationPdfWithAI(file, scanCatalogContext);
      if (!res.ok) {
        onToast(
          res.message || 'تعذّر قراءة ملف PDF — تأكد من توفر الإنترنت وأن الملف غير محمي بكلمة مرور.',
          'error',
        );
        return;
      }
      const data = res.data;
      const enriched = classifyAndEnrichQuotationItems(
        (data.items || []).map((it) => ({
          matchedProductId: it.matchedProductId,
          description: it.name,
          qty: it.qty || 1,
          unitPrice: it.unitPrice || 0,
          categoryHint: it.category,
          specsNote: it.specsNote,
        })),
        products,
        customCategories,
      );

      setImportReviewReport({
        sourceType: 'pdf',
        fileName: file.name,
        documentTitle: data.documentTitle || file.name,
        customerName: data.customerName,
        customerPhone: data.customerPhone,
        customerCompany: data.customerCompany,
        referenceNumber: data.referenceNumber,
        deadlineDate: data.deadlineDate,
        executiveSummary:
          data.executiveSummary ||
          `تمت قراءة ملف PDF واستخراج ${enriched.length} بنداً مصنّفاً وجاهزاً للمراجعة قبل الإضافة.`,
        keyRequirements: Array.isArray(data.keyRequirements) ? data.keyRequirements : [],
        warningsOrNotes: Array.isArray(data.warningsOrNotes) ? data.warningsOrNotes : [],
        items: enriched,
      });
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'حدث خطأ أثناء تحليل ملف PDF.',
        'error',
      );
    } finally {
      setImportingPdf(false);
    }
  };

  const scanCatalogContext = useMemo(
    () => ({
      products: products.slice(0, 350).map((p) => ({ id: p.id, name: p.name, brand: p.brand })),
    }),
    [products],
  );
  const [quoteThemeId, setQuoteThemeId] = useState<QuotationThemeId>(() => {
    try {
      const saved = localStorage.getItem('mtc_quotation_theme_v1') as QuotationThemeId | null;
      if (saved && QUOTATION_THEMES.some((th) => th.id === saved)) return saved;
    } catch {
      // ignore
    }
    return QUOTATION_THEMES[0].id;
  });

  const activeQuoteTheme =
    QUOTATION_THEMES.find((th) => th.id === quoteThemeId) || QUOTATION_THEMES[0];

  const handleSelectQuoteTheme = (id: QuotationThemeId) => {
    setQuoteThemeId(id);
    try {
      localStorage.setItem('mtc_quotation_theme_v1', id);
    } catch {
      // ignore
    }
  };

  // Refs
  const searchInputRef = useRef<HTMLInputElement>(null);
  const quickQtyRef = useRef<HTMLInputElement>(null);
  const quickPriceRef = useRef<HTMLInputElement>(null);
  const rowQtyRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const rowPriceRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const filteredQuickProducts = useMemo(() => {
    const q = quickQuery.trim();
    if (!q) return products;
    return products.filter((p) =>
      smartMatch(q, p.name, p.brand, p.category, p.specs, p.id, generateSmartProductCode(p.name, p.brand)),
    );
  }, [products, quickQuery]);

  const allSelectableCustomers = useMemo(() => {
    const seen = new Set<string>();
    const list: { id: string; name: string; phone: string; company: string; address: string }[] = [];
    for (const c of customersLedger) {
      const key = (c.name || '').trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      list.push({
        id: c.id,
        name: c.name,
        phone: c.phone || '',
        company: c.company || '',
        address: c.address || '',
      });
    }
    for (const q of quotations) {
      const name = (q.customerName || '').trim();
      const key = name.toLowerCase();
      if (!key || key === 'عميل نقدي' || seen.has(key)) continue;
      seen.add(key);
      list.push({
        id: `q-${q.id}`,
        name,
        phone: q.customerPhone || '',
        company: q.customerCompany || '',
        address: '',
      });
    }
    return list;
  }, [customersLedger, quotations]);

  const filteredCustomers = useMemo(() => {
    const q = customerName.trim();
    if (!q) return allSelectableCustomers.slice(0, 60);
    return allSelectableCustomers
      .filter((c) => smartMatch(q, c.name, c.phone, c.company, c.address))
      .slice(0, 60);
  }, [allSelectableCustomers, customerName]);

  const loadQuotationIntoEditor = useCallback(
    (q: Quotation) => {
      setActiveQuoteId(q.id);
      setQuotationCode(q.quotationCode);
      setQuotationDate(extractIsoFromQuoteTs(q.createdAt));
      setCustomerName(q.customerName);
      setCustomerPhone(q.customerPhone || '');
      setCustomerCompany(q.customerCompany || '');
      setValidUntil(q.validUntil || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
      setStatus(q.status);
      const parsedTerms = parseNotesToTerms(q.notes || '');
      setSelectedTermIds(parsedTerms.selectedIds);
      setTermChoices(parsedTerms.choices);
      setCustomTermsNote(parsedTerms.customText);
      setNotes(q.notes || '');
      const pct = Number(q.taxPercent || 0);
      setVatEnabled(pct > 0);
      setVatPercent(pct > 0 ? String(pct) : '5');
      setDiscountAmount(String(q.discount || 0));
      const discPct = q.subtotal > 0 ? ((q.discount || 0) / q.subtotal) * 100 : 0;
      setDiscountPercent(discPct > 0 ? discPct.toFixed(1) : '0');

      const mapped: QuoteLineRow[] = (q.items || []).map((it, i) => {
        const matched =
          (it.productId ? products.find((p) => p.id === it.productId) : undefined) ||
          products.find((p) => p.name.trim() === it.description.trim());
        return {
          uid: `${q.id}-qr-${i}`,
          productId: it.productId || matched?.id || '',
          sku: generateSmartProductCode(matched?.name || it.description, matched?.brand),
          name: it.description,
          unit: isServiceProduct(matched) ? 'خدمة' : 'قطعة',
          available: matched?.stockQty ?? 0,
          costPrice: Number(it.unitCost ?? matched?.costPrice ?? 0) || 0,
          qty: Number(it.qty) || 1,
          price: Number(it.unitPrice) || 0,
          discount: 0,
          taxPercent: pct,
        };
      });
      setRows(mapped);
      setSelectedRowIdx(mapped.length > 0 ? 0 : -1);
      setConfirmDeleteOpen(false);
    },
    [products],
  );

  const handleNewQuotation = useCallback(() => {
    setActiveQuoteId(null);
    setQuotationCode(generateCode('QUO'));
    setQuotationDate(getTodayIsoQuote());
    setCustomerName('');
    setCustomerPhone('');
    setCustomerCompany('');
    setValidUntil(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
    setStatus('sent');
    setSelectedTermIds(DEFAULT_SELECTED_TERM_IDS);
    setTermChoices({ ...DEFAULT_TERM_CHOICES });
    setCustomTermsNote('');
    setNotes(buildNotesFromTerms(DEFAULT_SELECTED_TERM_IDS, '', DEFAULT_TERM_CHOICES));
    setRows([]);
    setSelectedRowIdx(-1);
    setDiscountAmount('0');
    setDiscountPercent('0');
    setVatEnabled(false);
    setVatPercent('5');
    setQuickQuery('');
    setQuickSelectedProduct(null);
    setQuickQty('1');
    setQuickPrice('');
    setConfirmDeleteOpen(false);
    window.setTimeout(() => searchInputRef.current?.focus(), 40);
  }, []);

  // Live calculations
  const computed = useMemo(() => {
    const globalVat = vatEnabled ? Math.max(0, Math.min(30, Number(vatPercent) || 0)) : 0;
    const rowCalcs = rows.map((r) => {
      const qty = Math.max(0, Number(r.qty) || 0);
      const price = Math.max(0, Number(r.price) || 0);
      const gross = round3(qty * price);
      const disc = Math.max(0, Math.min(gross, Number(r.discount) || 0));
      const net = round3(Math.max(0, gross - disc));
      const rVat = vatEnabled ? Math.max(0, Number(r.taxPercent ?? globalVat) || 0) : 0;
      const vatAmt = round3((net * rVat) / 100);
      const finalTotal = round3(net + vatAmt);
      return { gross, disc, net, vatAmt, finalTotal };
    });

    const totalQty = round3(rows.reduce((s, r) => s + Math.max(0, Number(r.qty) || 0), 0));
    const sumGross = round3(rowCalcs.reduce((s, c) => s + c.gross, 0));
    const sumRowDisc = round3(rowCalcs.reduce((s, c) => s + c.disc, 0));
    const sumNetBeforeHeader = round3(rowCalcs.reduce((s, c) => s + c.net, 0));
    const headerDisc = Math.max(0, Math.min(sumNetBeforeHeader, Number(discountAmount) || 0));
    const totalDiscount = round3(sumRowDisc + headerDisc);
    const taxable = round3(Math.max(0, sumNetBeforeHeader - headerDisc));
    const totalVat = vatEnabled ? round3((taxable * globalVat) / 100) : 0;
    const grandTotal = round3(taxable + totalVat);

    return {
      rowCalcs,
      totalQty,
      sumGross,
      sumRowDisc,
      headerDisc,
      totalDiscount,
      taxable,
      globalVat,
      totalVat,
      grandTotal,
    };
  }, [rows, discountAmount, vatEnabled, vatPercent]);

  const handleDiscountAmountChange = (val: string) => {
    setDiscountAmount(val);
    const num = Math.max(0, Number(val) || 0);
    const pct = computed.sumGross > 0 ? (num / computed.sumGross) * 100 : 0;
    setDiscountPercent(pct > 0 ? pct.toFixed(1) : '0');
  };

  const handleDiscountPercentChange = (val: string) => {
    setDiscountPercent(val);
    const pct = Math.max(0, Math.min(100, Number(val) || 0));
    const amt = round3((computed.sumGross * pct) / 100);
    setDiscountAmount(amt > 0 ? amt.toFixed(3) : '0');
  };

  const addProductRowDirectly = useCallback(
    (prod: Product, customQty?: number, customPrice?: number) => {
      const qtyVal = Math.max(0.1, customQty ?? (Number(quickQty) || 1));
      const priceVal = Math.max(0, customPrice ?? (Number(prod.price) || 0));
      const vatVal = vatEnabled ? Math.max(0, Math.min(30, Number(vatPercent) || 0)) : 0;

      setRows((prev) => {
        const existingIdx = prev.findIndex(
          (r) =>
            (r.productId && r.productId === prod.id) ||
            r.name.trim().toLowerCase() === prod.name.trim().toLowerCase(),
        );
        if (existingIdx >= 0) {
          setSelectedRowIdx(existingIdx);
          return prev.map((r, i) =>
            i === existingIdx ? { ...r, qty: round3(r.qty + qtyVal) } : r,
          );
        }
        const nextRow: QuoteLineRow = {
          uid: makeUid(),
          productId: prod.id,
          sku: generateSmartProductCode(prod.name, prod.brand),
          name: prod.name,
          unit: isServiceProduct(prod) ? 'خدمة' : 'قطعة',
          available: prod.stockQty,
          costPrice: Number(prod.costPrice) || 0,
          qty: qtyVal,
          price: priceVal,
          discount: 0,
          taxPercent: vatVal,
        };
        setSelectedRowIdx(prev.length);
        return [...prev, nextRow];
      });

      setQuickQuery('');
      setQuickSelectedProduct(null);
      setQuickQty('1');
      setQuickPrice('');
      setQuickDropdownOpen(false);
      window.setTimeout(() => searchInputRef.current?.focus(), 20);
    },
    [quickQty, vatEnabled, vatPercent],
  );

  const handlePickQuickProduct = useCallback((prod: Product) => {
    setQuickSelectedProduct(prod);
    setQuickQuery(prod.name);
    setQuickQty('1');
    setQuickPrice(String(Number(prod.price) || 0));
    setQuickDropdownOpen(false);
    requestAnimationFrame(() => {
      quickQtyRef.current?.focus();
      quickQtyRef.current?.select();
    });
  }, []);

  const handleCloseQuotationDraft = useCallback(() => {
    if (rows.length > 0 && !activeQuoteId) {
      const ok = window.confirm('هل تريد إغلاق عرض السعر الحالي وتجاهل الأصناف غير المحفوظة؟');
      if (!ok) return;
    }
    handleNewQuotation();
    setViewMode('list');
  }, [rows.length, activeQuoteId, handleNewQuotation]);

  const handleCommitQuickAdd = useCallback(() => {
    const qtyVal = Math.max(0.1, Number(quickQty) || 1);
    const prod =
      quickSelectedProduct ||
      products.find((p) => p.name.trim().toLowerCase() === quickQuery.trim().toLowerCase()) ||
      null;

    if (prod) {
      const priceVal = quickPrice.trim() !== '' ? Math.max(0, Number(quickPrice) || 0) : prod.price;
      addProductRowDirectly(prod, qtyVal, priceVal);
      return;
    }

    const customName = quickQuery.trim();
    if (!customName) {
      searchInputRef.current?.focus();
      setQuickDropdownOpen(true);
      return;
    }
    const priceVal = Math.max(0, Number(quickPrice) || 0);
    const vatVal = vatEnabled ? Math.max(0, Math.min(30, Number(vatPercent) || 0)) : 0;
    setRows((prev) => {
      const nextRow: QuoteLineRow = {
        uid: makeUid(),
        productId: '',
        sku: generateSmartProductCode(customName),
        name: customName.slice(0, 160),
        unit: 'خدمة',
        available: 0,
        costPrice: 0,
        qty: qtyVal,
        price: priceVal,
        discount: 0,
        taxPercent: vatVal,
      };
      setSelectedRowIdx(prev.length);
      return [...prev, nextRow];
    });
    setQuickQuery('');
    setQuickQty('1');
    setQuickPrice('');
    setQuickDropdownOpen(false);
    window.setTimeout(() => searchInputRef.current?.focus(), 20);
  }, [quickSelectedProduct, quickQuery, quickQty, quickPrice, products, vatEnabled, vatPercent, addProductRowDirectly]);

  const updateRow = (idx: number, patch: Partial<QuoteLineRow>) => {
    setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
  };

  const handleDeleteSelectedRow = useCallback(() => {
    if (selectedRowIdx < 0 || !rows[selectedRowIdx]) return;
    setRows((prev) => {
      const next = prev.filter((_, i) => i !== selectedRowIdx);
      setSelectedRowIdx(next.length === 0 ? -1 : Math.min(selectedRowIdx, next.length - 1));
      return next;
    });
  }, [selectedRowIdx, rows]);

  const moveSelectedRow = useCallback(
    (direction: -1 | 1) => {
      if (selectedRowIdx < 0 || selectedRowIdx >= rows.length) return;
      const targetIdx = selectedRowIdx + direction;
      if (targetIdx < 0 || targetIdx >= rows.length) return;
      setRows((prev) => {
        const next = [...prev];
        const [moved] = next.splice(selectedRowIdx, 1);
        next.splice(targetIdx, 0, moved);
        return next;
      });
      setSelectedRowIdx(targetIdx);
    },
    [selectedRowIdx, rows.length],
  );

  const focusSelectedRowField = useCallback(
    (field: 'qty' | 'price') => {
      if (selectedRowIdx < 0 || !rows[selectedRowIdx]) {
        onToast('حدد صفاً من الجدول أولاً.', 'info');
        return;
      }
      const uid = rows[selectedRowIdx].uid;
      const el = field === 'qty' ? rowQtyRefs.current[uid] : rowPriceRefs.current[uid];
      el?.focus();
      el?.select();
    },
    [selectedRowIdx, rows, onToast],
  );

  const buildLocalQuotation = useCallback((): Quotation => {
    const existing = activeQuoteId ? quotations.find((q) => q.id === activeQuoteId) : undefined;
    const validItems: InvoiceItem[] = rows
      .filter((r) => r.name.trim().length > 0 && r.qty > 0)
      .map((r) => ({
        ...(r.productId ? { productId: r.productId } : {}),
        description: r.name.trim().slice(0, 160),
        qty: r.qty,
        unitPrice: r.price,
        unitCost: r.costPrice || 0,
      }));
    return {
      id: existing?.id || `draft-${Date.now()}`,
      quotationCode: quotationCode.trim() || generateCode('QUO'),
      customerName: customerName.trim() || 'عميل نقدي',
      customerPhone: customerPhone.trim() || '99000000',
      customerCompany: customerCompany.trim(),
      validUntil,
      items: validItems,
      subtotal: computed.sumGross,
      discount: computed.totalDiscount,
      taxPercent: computed.globalVat,
      taxAmount: computed.totalVat,
      totalAmount: computed.grandTotal,
      status,
      notes: notes.trim().slice(0, 500),
      staffSignature: existing?.staffSignature || approvedStaffSignature || '',
      staffSignedName: existing?.staffSignedName || actorName,
      customerSignature: existing?.customerSignature || '',
      customerSignedName: existing?.customerSignedName || '',
      printCount: existing?.printCount || 0,
      lastPrintedBy: existing?.lastPrintedBy || '',
      createdBy: existing?.createdBy || actorUid,
      createdByName: existing?.createdByName || actorName,
      createdAt: existing?.createdAt || isoDateToLocalQuoteDate(quotationDate),
      updatedAt: existing?.updatedAt || null,
    };
  }, [
    activeQuoteId,
    quotations,
    rows,
    quotationCode,
    quotationDate,
    customerName,
    customerPhone,
    customerCompany,
    validUntil,
    computed,
    status,
    notes,
    approvedStaffSignature,
    actorName,
    actorUid,
  ]);

  const handleSave = useCallback(
    async (startNewAfter = true) => {
      if (!activeQuoteId && !allowQuoteNew) {
        onToast('ليست لديك صلاحية إنشاء عرض سعر جديد.', 'error');
        return;
      }
      if (activeQuoteId && !allowQuoteEdit) {
        onToast('ليست لديك صلاحية تعديل عرض سعر محفوظ.', 'error');
        return;
      }
      const validItems: InvoiceItem[] = rows
        .filter((r) => r.name.trim().length > 0 && Number(r.qty) > 0)
        .map((r) => ({
          ...(r.productId ? { productId: r.productId.slice(0, 128) } : {}),
          description: r.name.trim().slice(0, 160),
          qty: Math.max(0.1, Math.min(999, Number(r.qty) || 1)),
          unitPrice: Math.max(0, Math.min(50000, Number(r.price) || 0)),
          unitCost: Math.max(0, Math.min(50000, Number(r.costPrice) || 0)),
        }))
        .slice(0, 30);
      const rawCustomer = customerName.trim();
      if (rawCustomer.length < 2 || validItems.length === 0) {
        onToast('يرجى إدخال اسم العميل (حرفان على الأقل) وإضافة صنف واحد على الأقل.', 'warning');
        return;
      }

      const clampNum = (v: number, min: number, max: number) =>
        Math.max(min, Math.min(max, Number.isFinite(v) ? v : min));
      const existing = activeQuoteId ? quotations.find((q) => q.id === activeQuoteId) : undefined;
      const safeCode = existing?.quotationCode || normalizeQuotationCode(quotationCode);
      const effectiveUid = (auth.currentUser?.uid || actorUid || '').trim();
      const rawStaffSig = existing?.staffSignature || approvedStaffSignature || '';
      const validStaffSig =
        rawStaffSig.startsWith('data:image/png;base64,') && rawStaffSig.length <= 100000
          ? rawStaffSig
          : '';
      const rawCustSig = existing?.customerSignature || '';
      const validCustSig =
        rawCustSig.startsWith('data:image/png;base64,') && rawCustSig.length <= 100000
          ? rawCustSig
          : '';

      setSaveErrorDiag(null);
      setSaving(true);
      try {
        await onSaveQuotation(
          {
            quotationCode: safeCode,
            customerName: rawCustomer.slice(0, 100),
            customerPhone: (customerPhone.trim() || '99000000').slice(0, 24),
            customerCompany: customerCompany.trim().slice(0, 120),
            validUntil: (validUntil || '').slice(0, 30),
            items: validItems,
            subtotal: clampNum(computed.sumGross, 0, 500000),
            discount: clampNum(computed.totalDiscount, 0, 500000),
            taxPercent: clampNum(computed.globalVat, 0, 30),
            taxAmount: clampNum(computed.totalVat, 0, 200000),
            totalAmount: clampNum(computed.grandTotal, 0, 700000),
            status,
            notes: notes.trim().slice(0, 500),
            staffSignature: validStaffSig,
            staffSignedName: (existing?.staffSignedName || actorName || 'إدارة المركز').slice(0, 100),
            customerSignature: validCustSig,
            customerSignedName: (existing?.customerSignedName || '').slice(0, 100),
            printCount: Math.max(0, Math.min(9999, Math.trunc(existing?.printCount || 0))),
            lastPrintedBy: (existing?.lastPrintedBy || '').slice(0, 100),
            createdBy: existing?.createdBy || effectiveUid,
            createdByName: (existing?.createdByName || actorName || 'إدارة المركز').slice(0, 100),
          },
          activeQuoteId || undefined,
          activeQuoteId ? null : isoDateToLocalQuoteDate(quotationDate),
        );
        if (startNewAfter) handleNewQuotation();
      } catch (err) {
        const errCode = (err as { code?: string })?.code || '';
        console.error('Quotation save error:', errCode, err);
        if (errCode === 'permission-denied') {
          let diag = '';
          try {
            const curUser = auth.currentUser;
            if (!curUser) {
              diag = 'لا يوجد مستخدم مسجّل الدخول.';
            } else {
              const snap = await getDoc(doc(db, 'users', curUser.uid));
              const u = snap.exists()
                ? (snap.data() as { role?: string; active?: boolean; permissions?: Record<string, boolean> })
                : null;
              diag = `البريد: ${curUser.email || '—'} (${curUser.emailVerified ? 'مؤكّد' : 'غير مؤكّد'}) | الدور: ${u?.role ?? 'غير موجود'} | نشط: ${u?.active ? 'نعم' : 'لا'} | manageQuotations: ${u?.permissions?.manageQuotations ? 'نعم' : 'لا'} | manageInvoices: ${u?.permissions?.manageInvoices ? 'نعم' : 'لا'}`;
            }
          } catch {
            diag = 'تعذّر قراءة ملف المستخدم من Firestore.';
          }
          setSaveErrorDiag(diag);
          onToast(`رفضت قاعدة البيانات حفظ عرض السعر — ${diag}`, 'error');
        } else {
          onToast(`تعذّر حفظ عرض السعر${errCode ? ` (${errCode})` : ''} — تحقق من الاتصال والبيانات.`, 'error');
        }
      } finally {
        setSaving(false);
      }
    },
    [
      activeQuoteId,
      allowQuoteNew,
      allowQuoteEdit,
      rows,
      customerName,
      customerPhone,
      customerCompany,
      validUntil,
      computed,
      status,
      notes,
      quotations,
      quotationCode,
      quotationDate,
      approvedStaffSignature,
      actorName,
      actorUid,
      onSaveQuotation,
      handleNewQuotation,
      onToast,
    ],
  );

  const handleApplyVoiceQuotation = useCallback(
    (raw: unknown) => {
      const data = raw as VoiceQuotationResult;
      const matchedCust =
        (data.matchedCustomerId
          ? allSelectableCustomers.find((c) => c.id === data.matchedCustomerId)
          : undefined) ||
        (data.customerName
          ? allSelectableCustomers.find((c) =>
              smartMatch(data.customerName || '', c.name, c.phone, c.company),
            )
          : undefined);

      if (matchedCust) {
        setCustomerName(matchedCust.name);
        if (matchedCust.phone) setCustomerPhone(matchedCust.phone);
        if (matchedCust.company) setCustomerCompany(matchedCust.company);
      } else if (data.customerName && data.customerName.trim()) {
        setCustomerName(data.customerName.trim().slice(0, 100));
        if (data.customerPhone) setCustomerPhone(data.customerPhone.trim().slice(0, 24));
        if (data.customerCompany) setCustomerCompany(data.customerCompany.trim().slice(0, 120));
      }

      if (typeof data.discount === 'number' && data.discount > 0) {
        setDiscountAmount(String(Number(data.discount.toFixed(3))));
      }
      if (typeof data.validDays === 'number' && data.validDays >= 1 && data.validDays <= 180) {
        setValidUntil(
          new Date(Date.now() + Math.round(data.validDays) * 86400000).toISOString().slice(0, 10),
        );
      }
      if (data.notes) {
        setNotes(data.notes.trim().slice(0, 400));
      }

      const defaultRowVat = vatEnabled ? Math.max(0, Math.min(30, Number(vatPercent) || 0)) : 0;
      const { lines: smartLines, autoAddedCount } = resolveSmartVoiceItems(
        data.items || [],
        products,
        {
          excludeAccessories: data.excludeAccessories,
          transcript: data.transcript,
        },
      );
      const voiceRows: QuoteLineRow[] = smartLines.map((ln, idx) => {
        const matchedProd = ln.product;
        return {
          uid: `vq-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          productId: matchedProd?.id || '',
          sku: matchedProd
            ? generateSmartProductCode(matchedProd.name, matchedProd.brand)
            : generateSmartProductCode(ln.name),
          name: ln.name,
          unit: 'قطعة',
          available: matchedProd ? matchedProd.stockQty : 0,
          costPrice: matchedProd ? Number(matchedProd.costPrice) || 0 : 0,
          qty: ln.qty,
          price: Number(ln.unitPrice.toFixed(3)),
          discount: 0,
          taxPercent: defaultRowVat,
        };
      });

      if (voiceRows.length > 0) {
        setRows((prev) => [...prev, ...voiceRows].slice(0, 30));
        setSelectedRowIdx(0);
      }
      const autoNote = autoAddedCount > 0 ? ` (منها ${autoAddedCount} ملحقات متوافقة تلقائياً)` : '';
      onToast(
        `تم تعبئة عرض السعر بالصوت (${voiceRows.length} صنف${autoNote}) — راجع ثم اضغط حفظ.`,
        'success',
      );
    },
    [allSelectableCustomers, products, vatEnabled, vatPercent, onToast],
  );

  useEffect(() => {
    return subscribeGlobalVoiceCommand('quotation', (payload) => {
      setViewMode('sahl');
      handleApplyVoiceQuotation(payload);
    });
  }, [handleApplyVoiceQuotation]);

  // Navigation (First, Prev, Next, Last)
  const currentQuoteIdx = useMemo(
    () => (activeQuoteId ? quotations.findIndex((q) => q.id === activeQuoteId) : -1),
    [quotations, activeQuoteId],
  );
  const goFirst = () => {
    if (quotations.length === 0) return onToast('لا توجد عروض أسعار محفوظة بعد.', 'info');
    loadQuotationIntoEditor(quotations[quotations.length - 1]);
  };
  const goLast = () => {
    if (quotations.length === 0) return onToast('لا توجد عروض أسعار محفوظة بعد.', 'info');
    loadQuotationIntoEditor(quotations[0]);
  };
  const goPrev = () => {
    if (quotations.length === 0) return onToast('لا توجد عروض أسعار محفوظة بعد.', 'info');
    if (currentQuoteIdx < 0) return loadQuotationIntoEditor(quotations[0]);
    loadQuotationIntoEditor(quotations[Math.min(quotations.length - 1, currentQuoteIdx + 1)]);
  };
  const goNext = () => {
    if (quotations.length === 0) return onToast('لا توجد عروض أسعار محفوظة بعد.', 'info');
    if (currentQuoteIdx <= 0) return handleNewQuotation();
    loadQuotationIntoEditor(quotations[currentQuoteIdx - 1]);
  };

  const filteredList = useMemo(() => {
    if (!search.trim()) return quotations;
    return quotations.filter((item) =>
      smartMatch(
        search,
        item.quotationCode,
        item.customerName,
        item.customerPhone,
        item.customerCompany,
        item.notes,
        item.totalAmount,
        item.items.map((it) => it.description).join(' '),
      ),
    );
  }, [quotations, search]);

  const modalFilteredQuotes = useMemo(() => {
    if (!searchModalQuery.trim()) return quotations;
    return quotations.filter((q) =>
      smartMatch(searchModalQuery, q.quotationCode, q.customerName, q.customerPhone, q.customerCompany, q.totalAmount),
    );
  }, [quotations, searchModalQuery]);

  const handlePrintPreview = async (q: Quotation) => {
    const prints = q.printCount || 0;
    if (typeof maxPrintCount === 'number' && maxPrintCount > 0 && prints >= maxPrintCount) {
      onToast(`تجاوزت الحد المسموح للطباعة (${maxPrintCount} مرات) لهذا العرض.`, 'error');
      return;
    }
    if (!q.id.startsWith('draft-')) {
      const ok = await onRecordQuotationPrint(q);
      if (!ok) return;
    }
    await printDocumentReliably({
      elementId: 'printable-quotation',
      fileName: `${q.quotationCode}.pdf`,
      title: `عرض سعر ${q.quotationCode}`,
      onStatus: (msg, tone) => onToast(msg, tone),
    });
  };

  const handleSendWhatsAppSignLink = (q: Quotation) => {
    const signUrl = buildQuotationSignUrl(q);
    const waPhone = normalizeWaPhone(q.customerPhone) || '96899500475';
    const msg = [
      `مرحباً ${q.customerName}،`,
      `عرض سعر رقم ${q.quotationCode} من ${SHOP_INFO.fullTitle}`,
      `الإجمالي: ${formatOMR(q.totalAmount)}`,
      ``,
      `لمراجعة العرض والتوقيع الإلكتروني بالموافقة اضغط الرابط:`,
      signUrl,
    ].join('\n');
    const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    onToast('تم فتح واتساب برابط التوقيع الإلكتروني لعرض السعر.', 'success');
  };

  const handleSharePdf = async (q: Quotation) => {
    setSharingPdf(true);
    try {
      const signUrl = buildQuotationSignUrl(q);
      const itemsSummary = (q.items || [])
        .slice(0, 12)
        .map((it) => `• ${it.description} (${it.qty} × ${formatOMR(it.unitPrice)})`)
        .join('\n');
      const richCaption = [
        `مرحباً ${q.customerName}،`,
        `عرض سعر رقم ${q.quotationCode} من ${SHOP_INFO.fullTitle}`,
        itemsSummary,
        `الإجمالي: ${formatOMR(q.totalAmount)}`,
        `للتوقيع الإلكتروني والموافقة على العرض:\n${signUrl}`,
      ]
        .filter(Boolean)
        .join('\n');

      await sharePdfToWhatsApp({
        elementId: 'printable-quotation',
        fileName: `${q.quotationCode}.pdf`,
        phone: q.customerPhone,
        caption: richCaption,
        onStatus: (msg) => onToast(msg, 'info'),
      });
    } finally {
      setSharingPdf(false);
    }
  };

  const dateStr = nowClock.toLocaleDateString('en-GB');
  const timeStr = nowClock.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

  const renderCell = (colId: InvoiceColumnId, row: QuoteLineRow, idx: number) => {
    const calc = computed.rowCalcs[idx] || { gross: 0, disc: 0, net: 0, vatAmt: 0, finalTotal: 0 };
    switch (colId) {
      case 'sku':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-slate-200 text-center font-mono text-[11px] font-bold text-sky-700 truncate">
            {row.sku}
          </td>
        );
      case 'name':
        return (
          <td key={colId} className="px-2 py-1.5 border-l border-slate-200">
            <input
              type="text"
              dir="auto"
              value={row.name}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) => updateRow(idx, { name: e.target.value })}
              className="w-full h-8 rounded bg-transparent px-1 text-sm font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </td>
        );
      case 'unit':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-slate-200 text-center text-xs text-slate-600">
            {row.unit}
          </td>
        );
      case 'available':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-slate-200 text-center font-mono text-xs font-bold text-slate-700 tabular-nums">
            {row.available}
          </td>
        );
      case 'refPrice':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-slate-200 text-center font-mono text-xs text-slate-500 tabular-nums">
            {canViewCost ? row.costPrice.toFixed(3) : '—'}
          </td>
        );
      case 'qty':
        return (
          <td key={colId} className="px-1 py-1.5 border-l border-slate-200">
            <input
              ref={(el) => {
                rowQtyRefs.current[row.uid] = el;
              }}
              type="number"
              min="0.1"
              step="any"
              dir="auto"
              value={row.qty}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) => updateRow(idx, { qty: Math.max(0, Number(e.target.value) || 0) })}
              className="w-full h-8 rounded-md bg-transparent text-center text-sm font-extrabold text-slate-900 tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </td>
        );
      case 'price':
        return (
          <td key={colId} className="px-1 py-1.5 border-l border-slate-200">
            <input
              ref={(el) => {
                rowPriceRefs.current[row.uid] = el;
              }}
              type="number"
              min="0"
              step="0.001"
              dir="auto"
              value={row.price}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) => updateRow(idx, { price: Math.max(0, Number(e.target.value) || 0) })}
              className="w-full h-8 rounded-md bg-transparent text-center text-sm font-bold text-slate-900 tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </td>
        );
      case 'gross':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-slate-200 text-center font-mono text-xs font-semibold text-slate-700 tabular-nums">
            {calc.gross.toFixed(3)}
          </td>
        );
      case 'discount':
        return (
          <td key={colId} className="px-1 py-1.5 border-l border-slate-200">
            <input
              type="number"
              min="0"
              step="0.001"
              dir="auto"
              value={row.discount}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) => updateRow(idx, { discount: Math.max(0, Number(e.target.value) || 0) })}
              className="w-full h-8 rounded-md bg-transparent text-center text-xs font-semibold text-slate-800 tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </td>
        );
      case 'taxPercent':
        return (
          <td key={colId} className="px-1 py-1.5 border-l border-slate-200">
            <input
              type="number"
              min="0"
              max="30"
              step="0.5"
              disabled={!vatEnabled}
              value={vatEnabled ? row.taxPercent : 0}
              onFocus={() => setSelectedRowIdx(idx)}
              onChange={(e) => updateRow(idx, { taxPercent: Math.max(0, Math.min(30, Number(e.target.value) || 0)) })}
              className="w-full h-8 rounded-md bg-transparent text-center text-xs font-semibold text-slate-700 tabular-nums focus:bg-white focus:outline-none focus:ring-1 focus:ring-sky-500 disabled:opacity-40"
            />
          </td>
        );
      case 'vatAmt':
        return (
          <td key={colId} className="px-1.5 py-2 border-l border-slate-200 text-center font-mono text-xs text-slate-700 tabular-nums">
            {calc.vatAmt.toFixed(3)}
          </td>
        );
      case 'finalTotal':
        return (
          <td key={colId} className="px-1.5 py-2 text-center font-mono text-sm font-extrabold text-sky-950 tabular-nums">
            {calc.finalTotal.toFixed(3)}
          </td>
        );
    }
  };

  return (
    <div className="space-y-1.5">
      {/* Compact Blue Quotations Mode Switcher Bar (matching Sales & Purchases) */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-white border border-sky-200/90 border-r-4 border-r-sky-600 px-2 sm:px-2.5 py-1">
        <div className="flex items-center gap-1.5 w-full sm:w-auto">
          <FileSpreadsheet className="hidden sm:block h-4 w-4 text-sky-600 shrink-0" />
          <div className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto rounded-md border border-slate-200 bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('sahl')}
              className={`rounded px-2.5 sm:px-3 py-1.5 sm:py-1 font-bold transition-colors whitespace-nowrap ${
                viewMode === 'sahl'
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'text-slate-700 hover:text-sky-800'
              }`}
            >
              <span className="sm:hidden">عرض سعر</span>
              <span className="hidden sm:inline">شاشة عرض السعر (عرض | جديد)</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`rounded px-2.5 sm:px-3 py-1.5 sm:py-1 font-bold transition-colors whitespace-nowrap ${
                viewMode === 'list'
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'text-slate-700 hover:text-sky-800'
              }`}
            >
              <span className="sm:hidden">السجل ({quotations.length})</span>
              <span className="hidden sm:inline">سجل عروض الأسعار ({quotations.length})</span>
            </button>
          </div>
        </div>

        {viewMode === 'sahl' && (
          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto justify-end">
            <input
              ref={fileImportInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.docx"
              onChange={handleImportQuoteFile}
              className="hidden"
            />
            <input
              ref={pdfImportInputRef}
              type="file"
              accept=".pdf,application/pdf"
              onChange={handleImportQuotePdf}
              className="hidden"
            />
            <CameraScanButton
              mode="quotation"
              compact
              label="استيراد من صورة"
              catalogContext={scanCatalogContext}
              onScannedQuotation={handleScannedQuotation}
              onNotify={onToast}
            />
            <button
              type="button"
              disabled={importingPdf}
              onClick={() => pdfImportInputRef.current?.click()}
              title="قراءة ملف PDF وإظهار تقرير وتلخيص بالمطلوب فيه قبل إضافته لعرض السعر"
              className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2.5 text-[11px] font-extrabold text-rose-900 hover:bg-rose-100 disabled:opacity-60 whitespace-nowrap"
            >
              {importingPdf ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-rose-700" />
              ) : (
                <FileText className="h-3.5 w-3.5 text-rose-700" />
              )}
              <span>{importingPdf ? 'جارٍ تحليل PDF...' : 'استيراد PDF (تلخيص)'}</span>
            </button>
            <button
              type="button"
              disabled={importingFile}
              onClick={() => fileImportInputRef.current?.click()}
              title="استيراد وتصنيف بنود عرض السعر من ملف Excel (.xlsx/.xls/.csv) أو Word (.docx)"
              className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 text-[11px] font-extrabold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60 whitespace-nowrap"
            >
              {importingFile ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-700" />
              ) : (
                <FileUp className="h-3.5 w-3.5 text-emerald-700" />
              )}
              <span>استيراد Excel / Word</span>
            </button>
          </div>
        )}

        {viewMode === 'list' && (
          <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث برقم العرض أو العميل..."
                className="w-full h-9 rounded-lg border border-slate-300 bg-slate-50 pr-8 pl-3 text-xs focus:border-sky-600 focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const chosen = filteredList.filter((q) => selectedQuoteIds.has(q.id));
                const target = chosen.length > 0 ? chosen : filteredList;
                if (target.length === 0) return onToast('لا توجد عروض للتصدير.', 'warning');
                exportTableToExcel({
                  fileName: `quotations-${new Date().toISOString().slice(0, 10)}.xlsx`,
                  sheetName: 'عروض الأسعار',
                  headers: ['رقم العرض', 'التاريخ', 'العميل', 'الشركة', 'الهاتف', 'صالح حتى', 'الحالة', 'الإجمالي (ر.ع.)'],
                  rows: target.map((q) => [
                    q.quotationCode,
                    formatShortDate(q.createdAt),
                    q.customerName,
                    q.customerCompany || '',
                    q.customerPhone || '',
                    q.validUntil || '',
                    QUOTATION_STATUS_LABELS[q.status],
                    Number(q.totalAmount.toFixed(3)),
                  ]),
                });
                onToast(`تم تصدير ${target.length} عرض سعر إلى Excel`, 'success');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              تصدير Excel
            </button>
          </div>
        )}
      </div>

      {/* SAHL-STYLE QUOTATION EDITOR IN SHADES OF BLUE */}
      {viewMode === 'sahl' && (
        <div
          dir="rtl"
          className="lg:h-[calc(100vh-134px)] lg:min-h-[600px] w-full overflow-hidden flex flex-col rounded-xl border border-sky-200/90 border-t-4 border-t-sky-600 bg-slate-100 text-slate-900 shadow-sm"
        >
          {/* Mobile Compact Header */}
          <div className="lg:hidden flex items-center justify-between gap-2 bg-white border-b border-sky-200 px-3 py-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-extrabold text-sky-800 shrink-0">
                {activeQuoteId ? 'تعديل عرض' : 'عرض سعر'}
              </span>
              <span className="font-mono text-xs font-extrabold text-slate-800">{quotationCode}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-sm font-black text-sky-900 tabular-nums">
                {formatOMR(computed.grandTotal)}
              </span>
              <button
                type="button"
                onClick={() => setSearchQuoteModalOpen(true)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-200 bg-sky-50 text-sky-700"
              >
                <Search className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="إغلاق والخروج من عرض السعر"
                onClick={handleCloseQuotationDraft}
                className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 text-[11px] font-extrabold text-rose-700 hover:bg-rose-100"
              >
                <X className="h-3.5 w-3.5" />
                إغلاق
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-col lg:flex-row lg:overflow-hidden">
            {/* 1. RIGHT NARROW COLUMN: Actions + Search/Nav above Summary */}
            <aside className="hidden lg:flex w-[158px] shrink-0 bg-white border-l border-slate-300 flex-col justify-between p-2 gap-2 overflow-y-auto">
              <div className="space-y-1.5">
                <div className="rounded-lg border border-sky-200 bg-sky-50/80 px-2 py-1.5 text-center">
                  <span className="text-sm font-extrabold text-sky-900">
                    عرض سعر | {activeQuoteId ? 'تعديل' : 'جديد'}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={saving || (!activeQuoteId && !allowQuoteNew) || (Boolean(activeQuoteId) && !allowQuoteEdit)}
                  onClick={() => handleSave(true)}
                  className="w-full min-h-[42px] rounded-xl border border-sky-700 bg-sky-600 px-2 py-1.5 text-center text-white hover:bg-sky-700 active:scale-[0.99] transition-all shadow-xs disabled:opacity-50"
                >
                  <span className="block text-[13px] font-extrabold leading-tight">
                    {saving ? 'جاري الحفظ...' : 'حفظ | جديد'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const q = buildLocalQuotation();
                    setPreviewQuotation(q);
                    setShowCustSignPad(false);
                    setCustSignerName(q.customerSignedName || q.customerName);
                  }}
                  className="w-full min-h-[34px] inline-flex items-center justify-center gap-1 rounded-lg border border-sky-300 bg-sky-50/80 px-2 py-1 text-[11.5px] font-extrabold text-sky-900 hover:bg-sky-100"
                >
                  <Printer className="h-3.5 w-3.5 text-sky-700" />
                  معاينة وطباعة
                </button>

                <button
                  type="button"
                  onClick={handleCloseQuotationDraft}
                  className="w-full min-h-[34px] inline-flex items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2 py-1 text-[11.5px] font-extrabold text-rose-700 hover:bg-rose-100"
                >
                  <X className="h-3.5 w-3.5" />
                  إغلاق / خروج
                </button>

                {activeQuoteId && (
                  <button
                    type="button"
                    disabled={convertingId === activeQuoteId || status === 'converted'}
                    onClick={async () => {
                      const existing = quotations.find((q) => q.id === activeQuoteId);
                      if (!existing) return;
                      setConvertingId(existing.id);
                      try {
                        await onConvertToInvoice(existing);
                      } finally {
                        setConvertingId(null);
                      }
                    }}
                    className="w-full min-h-[34px] inline-flex items-center justify-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11.5px] font-extrabold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                    {status === 'converted' ? 'تم التحويل' : 'تحويل لفاتورة'}
                  </button>
                )}

                {activeQuoteId && allowQuoteDelete && (
                  confirmDeleteOpen ? (
                    <div className="rounded-lg border border-rose-300 bg-rose-50 p-1.5 space-y-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteQuotation(activeQuoteId);
                          handleNewQuotation();
                        }}
                        className="w-full rounded-md bg-rose-600 px-2 py-1 text-xs font-bold text-white"
                      >
                        تأكيد الحذف
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteOpen(false)}
                        className="w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteOpen(true)}
                      className="w-full min-h-[34px] inline-flex items-center justify-center gap-1 rounded-lg border border-rose-200 bg-white px-2 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      حذف العرض
                    </button>
                  )
                )}
              </div>

              {/* Search & Nav ABOVE Summary */}
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setSearchQuoteModalOpen(true)}
                  className="w-full h-8 inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50/80 px-2 text-xs font-extrabold text-sky-900 hover:bg-sky-100 whitespace-nowrap"
                >
                  <Search className="h-3.5 w-3.5 text-sky-700" />
                  بحث العروض
                </button>

                <div className="grid grid-cols-4 gap-1">
                  <button type="button" title="الأول" onClick={goFirst} className="flex h-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-sky-50 hover:border-sky-300">
                    <ChevronFirst className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" title="السابق" onClick={goPrev} className="flex h-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-sky-50 hover:border-sky-300">
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" title="التالي" onClick={goNext} className="flex h-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-sky-50 hover:border-sky-300">
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" title="الأخير" onClick={goLast} className="flex h-7 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-sky-50 hover:border-sky-300">
                    <ChevronLast className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs space-y-1 tabular-nums">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">الأصناف:</span>
                    <strong className="text-slate-900">{rows.length}</strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600">الخصم:</span>
                    <strong className="text-rose-700">{formatOMR(computed.totalDiscount)}</strong>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-200 pt-1">
                    <span className="text-slate-600">الإجمالي:</span>
                    <strong className="text-sky-800">{formatOMR(computed.grandTotal)}</strong>
                  </div>
                </div>
              </div>
            </aside>

            {/* 2. CENTER WIDE AREA */}
            <main className="flex-1 min-w-0 flex flex-col overflow-hidden bg-slate-50">
              {saveErrorDiag && (
                <div className="shrink-0 flex items-start justify-between gap-2 bg-rose-50 border-b border-rose-300 px-2.5 py-1.5 text-[11px] font-bold text-rose-900">
                  <span className="break-words leading-snug">
                    تشخيص رفض حفظ عرض السعر: {saveErrorDiag}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSaveErrorDiag(null)}
                    className="rounded p-0.5 text-rose-700 hover:bg-rose-100 shrink-0"
                    aria-label="إغلاق"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <section className="relative z-30 overflow-visible shrink-0 bg-white border-b border-slate-300 p-1.5 flex flex-col lg:flex-row items-stretch gap-2">
                <div className="flex-1 min-w-0 space-y-1.5">
                  {/* Row 1: Product Search + Quick New Product + Qty + Price + Add */}
                  <div className="grid grid-cols-12 gap-1.5 items-center">
                    <div className="col-span-12 sm:col-span-6 flex items-center gap-1.5">
                      <div className="relative flex-1 min-w-0">
                        <Search className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-sky-600" />
                        <input
                          ref={searchInputRef}
                          type="text"
                          dir="auto"
                          value={quickQuery}
                          onFocus={() => setQuickDropdownOpen(true)}
                          onBlur={() => window.setTimeout(() => setQuickDropdownOpen(false), 180)}
                          onChange={(e) => {
                            setQuickQuery(e.target.value);
                            setQuickSelectedProduct(null);
                            setQuickHighlightIdx(0);
                            setQuickDropdownOpen(true);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setQuickDropdownOpen(true);
                              setQuickHighlightIdx((i) => Math.min(filteredQuickProducts.length - 1, i + 1));
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setQuickHighlightIdx((i) => Math.max(0, i - 1));
                            } else if (e.key === 'Enter') {
                              e.preventDefault();
                              if (quickDropdownOpen && filteredQuickProducts[quickHighlightIdx]) {
                                handlePickQuickProduct(filteredQuickProducts[quickHighlightIdx]);
                              } else {
                                handleCommitQuickAdd();
                              }
                            } else if (e.key === 'Escape') {
                              setQuickDropdownOpen(false);
                            }
                          }}
                          placeholder="ابحث عن صنف أو اكتب خدمة لعرض السعر..."
                          className="w-full h-9 rounded-lg border-2 border-sky-500/80 bg-white pr-8 pl-2 text-sm font-bold text-slate-900 focus:border-sky-700 focus:outline-none"
                        />
                      </div>
                      {onSaveProduct && (
                        <button
                          type="button"
                          onClick={() => setQuickNewProductOpen(true)}
                          className="h-9 px-2.5 inline-flex items-center justify-center gap-1 rounded-lg border border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100 text-xs font-extrabold whitespace-nowrap shrink-0"
                        >
                          <PackagePlus className="h-4 w-4 text-sky-700" />
                          <span className="hidden sm:inline">صنف جديد</span>
                        </button>
                      )}
                    </div>

                    <div className="col-span-4 sm:col-span-2 flex items-center gap-1">
                      <label className="text-[11px] font-bold text-slate-600 shrink-0">الكمية:</label>
                      <input
                        ref={quickQtyRef}
                        type="number"
                        min="0.1"
                        step="any"
                        value={quickQty}
                        onChange={(e) => setQuickQty(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            quickPriceRef.current?.focus();
                            quickPriceRef.current?.select();
                          }
                        }}
                        className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-center text-sm font-bold tabular-nums focus:border-sky-600 focus:outline-none"
                      />
                    </div>

                    <div className="col-span-5 sm:col-span-2 flex items-center gap-1">
                      <label className="text-[11px] font-bold text-slate-600 shrink-0">السعر:</label>
                      <input
                        ref={quickPriceRef}
                        type="number"
                        min="0"
                        step="0.001"
                        value={quickPrice}
                        onChange={(e) => setQuickPrice(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            quickPriceRef.current?.focus();
                            quickPriceRef.current?.select();
                          }
                        }}
                        placeholder="0.000"
                        className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-center text-sm font-bold tabular-nums focus:border-sky-600 focus:outline-none"
                      />
                    </div>

                    <div className="col-span-3 sm:col-span-2">
                      <button
                        type="button"
                        onClick={handleCommitQuickAdd}
                        className="w-full h-9 inline-flex items-center justify-center gap-1 rounded-lg bg-sky-600 px-2.5 text-xs font-extrabold text-white hover:bg-sky-700"
                      >
                        <Plus className="h-4 w-4" />
                        إضافة
                      </button>
                    </div>
                  </div>

                  {/* Row 2: Customer + Phone + Company + Valid Until + Status */}
                  <div className="grid grid-cols-12 gap-1.5 items-center">
                    <div className="col-span-12 sm:col-span-4 relative">
                      <div className="relative flex items-center">
                        <input
                          type="text"
                          dir="auto"
                          value={customerName}
                          onFocus={() => setCustomerDropdownOpen(true)}
                          onClick={() => setCustomerDropdownOpen(true)}
                          onBlur={() => window.setTimeout(() => setCustomerDropdownOpen(false), 220)}
                          onChange={(e) => {
                            setCustomerName(e.target.value);
                            setCustomerDropdownOpen(true);
                          }}
                          placeholder={`اسم العميل * (${allSelectableCustomers.length} عميل)`}
                          className="w-full h-9 rounded-lg border border-slate-300 bg-white pr-2.5 pl-8 text-xs font-bold text-slate-900 focus:border-sky-600 focus:outline-none"
                        />
                        <button
                          type="button"
                          aria-label="عرض قائمة العملاء"
                          title="عرض قائمة العملاء"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            setCustomerDropdownOpen((v) => !v);
                          }}
                          className="absolute left-1 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-sky-50 hover:text-sky-700"
                        >
                          <ChevronDown className={`h-4 w-4 transition-transform ${customerDropdownOpen ? 'rotate-180 text-sky-700' : ''}`} />
                        </button>
                      </div>
                      {customerDropdownOpen && (
                        <div className="absolute right-0 left-0 top-full z-[80] mt-1 max-h-60 overflow-y-auto rounded-lg border border-sky-300 bg-white shadow-2xl divide-y divide-slate-100">
                          <div className="sticky top-0 bg-sky-50 px-2.5 py-1 text-[10.5px] font-extrabold text-sky-900 flex items-center justify-between">
                            <span>قائمة العملاء ({filteredCustomers.length})</span>
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setCustomerDropdownOpen(false);
                              }}
                              className="text-slate-500 hover:text-slate-800"
                            >
                              إغلاق
                            </button>
                          </div>
                          {filteredCustomers.length === 0 ? (
                            <div className="px-3 py-2.5 text-center text-[11px] text-slate-500">
                              {allSelectableCustomers.length === 0
                                ? 'لا يوجد عملاء مسجّلون في الدفتر بعد — اكتب اسم العميل مباشرة.'
                                : 'لا يوجد عميل مطابق — يمكنك كتابة اسم العميل مباشرة.'}
                            </div>
                          ) : (
                            filteredCustomers.map((c) => (
                              <button
                                key={c.id}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  setCustomerName(c.name);
                                  if (c.phone) setCustomerPhone(c.phone);
                                  if (c.company) setCustomerCompany(c.company);
                                  setCustomerDropdownOpen(false);
                                }}
                                onClick={() => {
                                  setCustomerName(c.name);
                                  if (c.phone) setCustomerPhone(c.phone);
                                  if (c.company) setCustomerCompany(c.company);
                                  setCustomerDropdownOpen(false);
                                }}
                                className="w-full px-3 py-2 text-right hover:bg-sky-600 hover:text-white flex items-center justify-between gap-2 text-xs transition-colors"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="font-bold truncate">{c.name}</div>
                                  {c.company && (
                                    <div className="text-[10px] opacity-75 truncate">{c.company}</div>
                                  )}
                                </div>
                                {c.phone && (
                                  <span dir="ltr" className="font-mono text-[11px] opacity-80 shrink-0">{c.phone}</span>
                                )}
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                    <input
                      type="tel"
                      dir="ltr"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="رقم الهاتف"
                      className="col-span-6 sm:col-span-2 h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-right focus:border-sky-600 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={customerCompany}
                      onChange={(e) => setCustomerCompany(e.target.value)}
                      placeholder="الشركة / الجهة"
                      className="col-span-6 sm:col-span-2 h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold focus:border-sky-600 focus:outline-none"
                    />
                    <div className="lg:hidden col-span-6 flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2 h-9">
                      <span className="text-[10.5px] font-bold text-sky-800 shrink-0">التاريخ:</span>
                      <input
                        type="date"
                        value={quotationDate}
                        disabled={Boolean(activeQuoteId)}
                        onChange={(e) => setQuotationDate(e.target.value || getTodayIsoQuote())}
                        aria-label="تاريخ عرض السعر"
                        className="w-full min-w-0 bg-transparent font-mono text-[11px] font-bold text-slate-800 focus:outline-none disabled:opacity-70"
                      />
                    </div>
                    <input
                      type="date"
                      value={validUntil}
                      onChange={(e) => setValidUntil(e.target.value)}
                      title="صالح حتى"
                      className="col-span-6 sm:col-span-2 h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold focus:border-sky-600 focus:outline-none"
                    />
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as QuotationStatus)}
                      className="col-span-6 sm:col-span-2 h-9 rounded-lg border border-slate-300 bg-slate-50 px-2 text-xs font-bold text-slate-800 focus:border-sky-600 focus:outline-none"
                    >
                      {Object.entries(QUOTATION_STATUS_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Left Summary Card in Top Bar */}
                <div className="hidden lg:flex w-[205px] shrink-0 rounded-xl border border-sky-200 bg-sky-50/80 px-2.5 py-2 flex-col justify-between gap-1">
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="font-bold text-sky-900">رقم العرض:</span>
                    <input
                      type="text"
                      dir="ltr"
                      value={quotationCode}
                      onChange={(e) => setQuotationCode(e.target.value)}
                      className="w-24 bg-transparent font-mono text-xs font-extrabold text-sky-950 text-left focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[10.5px] text-slate-600 tabular-nums">
                    <input
                      type="date"
                      value={quotationDate}
                      disabled={Boolean(activeQuoteId)}
                      onChange={(e) => setQuotationDate(e.target.value || getTodayIsoQuote())}
                      title={
                        activeQuoteId
                          ? 'التاريخ محفوظ لعرض السعر'
                          : 'تاريخ عرض السعر (الافتراضي اليوم — قابل للتغيير)'
                      }
                      aria-label="تاريخ عرض السعر"
                      className="min-w-0 flex-1 bg-white/90 rounded border border-sky-200 px-1 py-0.5 font-mono text-[11px] font-bold text-slate-800 focus:border-sky-600 focus:outline-none disabled:opacity-70"
                    />
                    <span dir="ltr" className="font-mono shrink-0 text-[10px] text-slate-500">{timeStr}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="text-[11px] font-bold text-sky-900">الإجمالي</span>
                    <span className="text-lg font-black tracking-tight text-sky-950 tabular-nums leading-none">
                      {formatOMR(computed.grandTotal)}
                    </span>
                  </div>
                </div>

                {quickDropdownOpen && (
                  <ProductSearchSplitDropdown
                    products={filteredQuickProducts}
                    highlightIdx={quickHighlightIdx}
                    accent="blue"
                    mode="sales"
                    canViewCost={canViewCost}
                    onHighlight={setQuickHighlightIdx}
                    onSelect={(prod) => handlePickQuickProduct(prod)}
                  />
                )}
              </section>

              {/* Table Toolbar */}
              <div className="shrink-0 flex items-center justify-between gap-2 bg-slate-100/90 border-b border-slate-200 px-2.5 py-1 text-[11px]">
                <span className="font-bold text-slate-600">
                  جدول أصناف عرض السعر — اسحب حدود الأعمدة لتعديل العرض (يُحفظ تلقائياً)
                </span>
                <ColumnPickerButton
                  columnDefs={columnDefs}
                  visible={visible}
                  accent="blue"
                  onToggle={toggleColumn}
                  onApplyAll={applyToAllScreens}
                  onReset={resetColumns}
                />
              </div>

              {/* Resizable Items Table */}
              <div className="flex-1 min-h-[240px] flex flex-col overflow-hidden bg-white">
                <div className="flex-1 min-h-0 overflow-auto">
                  <table
                    data-no-auto-resize="true"
                    style={{ width: `${totalTableWidth}px`, minWidth: '100%' }}
                    className="table-fixed border-collapse text-sm"
                  >
                    <colgroup>
                      {visibleColumns.map((col) => (
                        <col key={col.id} style={{ width: `${widths[col.id]}px` }} />
                      ))}
                    </colgroup>
                    <thead className="sticky top-0 z-20 bg-sky-50/95 text-sky-950 border-b border-sky-200 select-none">
                      <tr className="text-xs font-extrabold">
                        {visibleColumns.map((col) => (
                          <th
                            key={col.id}
                            className={`relative px-2 py-2 border-l border-slate-200 ${
                              col.id === 'name' ? 'text-right' : 'text-center'
                            }`}
                          >
                            <span className="block truncate">{col.label}</span>
                            <span
                              role="separator"
                              aria-orientation="vertical"
                              onMouseDown={(e) => startResize(col.id, e)}
                              className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-sky-500/60"
                            />
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-sm">
                      {rows.length === 0 ? (
                        <tr>
                          <td colSpan={visibleColumns.length} className="py-12 text-center text-slate-400">
                            <p className="text-sm font-bold text-slate-500">لا توجد أصناف في عرض السعر بعد</p>
                            <p className="mt-1 text-xs">ابحث عن الصنف بالأعلى أو اكتب خدمة جديدة واضغط Enter.</p>
                          </td>
                        </tr>
                      ) : (
                        rows.map((row, idx) => (
                          <tr
                            key={row.uid}
                            onClick={() => setSelectedRowIdx(idx)}
                            className={`cursor-pointer transition-colors ${
                              idx === selectedRowIdx
                                ? 'bg-sky-50/90 ring-1 ring-inset ring-sky-300'
                                : idx % 2 === 0
                                  ? 'bg-white hover:bg-slate-50'
                                  : 'bg-slate-50/50 hover:bg-slate-100/70'
                            }`}
                          >
                            {visibleColumns.map((col) => renderCell(col.id, row, idx))}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </main>

            {/* 3. LEFT NARROW COLUMN: Selected Row Actions + Item Reorder Arrows */}
            <aside className="hidden lg:flex w-[98px] shrink-0 bg-white border-r border-slate-300 flex-col justify-between p-1.5 gap-1.5">
              <div className="space-y-1.5">
                <p className="text-[11px] font-extrabold text-slate-600 text-center pb-1 border-b border-slate-200">
                  الصنف المحدد
                </p>
                <button
                  type="button"
                  onClick={() => focusSelectedRowField('qty')}
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-slate-50 px-1 py-1 text-center text-xs font-extrabold text-slate-900 hover:bg-sky-50 hover:border-sky-300"
                >
                  الكمية
                </button>
                <button
                  type="button"
                  onClick={() => focusSelectedRowField('price')}
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-slate-50 px-1 py-1 text-center text-xs font-extrabold text-slate-900 hover:bg-sky-50 hover:border-sky-300"
                >
                  السعر
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSelectedRow}
                  className="w-full min-h-[38px] rounded-lg border border-rose-200 bg-rose-50/70 px-1 py-1 text-center text-xs font-extrabold text-rose-900 hover:bg-rose-100"
                >
                  حذف
                </button>
              </div>

              <div className="space-y-1 pt-1.5 border-t border-slate-200">
                <p className="text-[10px] font-bold text-slate-400 text-center">ترتيب الصنف</p>
                <button
                  type="button"
                  title="رفع الصنف لأعلى"
                  disabled={rows.length < 2 || selectedRowIdx <= 0}
                  onClick={() => moveSelectedRow(-1)}
                  className="w-full h-9 flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-sky-50 hover:border-sky-300 disabled:opacity-40"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  title="خفض الصنف لأسفل"
                  disabled={rows.length < 2 || selectedRowIdx < 0 || selectedRowIdx >= rows.length - 1}
                  onClick={() => moveSelectedRow(1)}
                  className="w-full h-9 flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-sky-50 hover:border-sky-300 disabled:opacity-40"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
              </div>
            </aside>
          </div>

          {/* BOTTOM BAR: Discount + VAT + Notes + Mobile Save */}
          <section className="shrink-0 bg-white border-t border-slate-300 px-2.5 py-1.5 flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1">
              <label className="font-bold text-slate-600">خصم:</label>
              <input
                type="number"
                min="0"
                step="0.001"
                value={discountAmount}
                onChange={(e) => handleDiscountAmountChange(e.target.value)}
                className="h-7 w-[64px] rounded-md border border-slate-300 bg-white px-1.5 text-center font-mono text-xs tabular-nums focus:border-sky-600 focus:outline-none"
              />
              <input
                type="number"
                min="0"
                step="0.1"
                value={discountPercent}
                onChange={(e) => handleDiscountPercentChange(e.target.value)}
                className="h-7 w-[46px] rounded-md border border-slate-300 bg-white px-1 text-center font-mono text-xs tabular-nums focus:border-sky-600 focus:outline-none"
              />
              <span className="text-slate-500">%</span>
            </div>

            <div className="flex items-center gap-1">
              <label className="inline-flex items-center gap-1 font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={vatEnabled}
                  onChange={(e) => setVatEnabled(e.target.checked)}
                  className="h-3.5 w-3.5 accent-sky-600"
                />
                الضريبة:
              </label>
              <input
                type="number"
                min="0"
                max="30"
                step="0.5"
                disabled={!vatEnabled}
                value={vatPercent}
                onChange={(e) => {
                  const val = e.target.value;
                  setVatPercent(val);
                  const num = Math.max(0, Math.min(30, Number(val) || 0));
                  setRows((prev) => prev.map((r) => ({ ...r, taxPercent: num })));
                }}
                className="h-7 w-[50px] rounded-md border border-slate-300 bg-white px-1 text-center font-mono text-xs tabular-nums disabled:opacity-40"
              />
              <span className="text-slate-500">%</span>
            </div>

            <button
              type="button"
              onClick={() => setTermsPanelOpen((v) => !v)}
              className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-extrabold transition-colors whitespace-nowrap ${
                termsPanelOpen
                  ? 'border-sky-600 bg-sky-600 text-white'
                  : 'border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100'
              }`}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              <span>الشروط التجارية ({selectedTermIds.length})</span>
            </button>

            <input
              type="text"
              value={customTermsNote}
              onChange={(e) => handleCustomTermsChange(e.target.value)}
              placeholder="ملاحظة إضافية مخصصة (اختياري)..."
              className="flex-1 min-w-[150px] h-7 rounded-md border border-slate-300 bg-white px-2 text-xs focus:border-sky-600 focus:outline-none"
            />

            {termsPanelOpen && (
              <div className="w-full rounded-xl border border-sky-200 bg-sky-50/40 p-2.5 space-y-2 mt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11.5px] font-extrabold text-sky-950">
                    الشروط التجارية لعرض السعر — حدّد كل شرط بمربع منفصل واختر الصيغة المناسبة مقابله:
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const allIds = QUOTATION_COMMERCIAL_TERMS.map((t) => t.id);
                        setSelectedTermIds(allIds);
                        setNotes(buildNotesFromTerms(allIds, customTermsNote, termChoices));
                      }}
                      className="text-[11px] font-bold text-sky-700 hover:underline"
                    >
                      تحديد الكل
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTermIds([]);
                        setNotes(buildNotesFromTerms([], customTermsNote, termChoices));
                      }}
                      className="text-[11px] font-bold text-rose-700 hover:underline"
                    >
                      إلغاء الكل
                    </button>
                    <button
                      type="button"
                      onClick={() => setTermsPanelOpen(false)}
                      className="rounded-md bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white"
                    >
                      تم
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                  {QUOTATION_COMMERCIAL_TERMS.map((term) => {
                    const checked = selectedTermIds.includes(term.id);
                    const currentChoice = termChoices[term.id] || term.text;
                    return (
                      <div
                        key={term.id}
                        className={`flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors ${
                          checked
                            ? 'border-sky-400 bg-white text-slate-900 shadow-2xs'
                            : 'border-slate-200 bg-white/70 text-slate-500 hover:border-sky-300'
                        }`}
                      >
                        <label className="inline-flex items-center gap-2 cursor-pointer shrink-0 min-w-[140px]">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCommercialTerm(term.id)}
                            className="h-4 w-4 shrink-0 accent-sky-600"
                          />
                          <span className="text-[11.5px] font-extrabold text-slate-900">
                            {term.label}
                          </span>
                        </label>
                        {term.options ? (
                          <select
                            value={currentChoice}
                            onChange={(e) => handleTermChoiceChange(term.id, e.target.value)}
                            className="flex-1 min-w-0 rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-800 focus:border-sky-600 focus:bg-white focus:outline-none"
                          >
                            {!term.options.includes(currentChoice) && (
                              <option value={currentChoice}>{currentChoice}</option>
                            )}
                            {term.options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="flex-1 text-[10.5px] text-slate-600 leading-snug">
                            {term.text}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex lg:hidden items-center gap-1.5 w-full pt-1">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(true)}
                className="flex-1 h-10 rounded-lg bg-sky-600 text-xs font-extrabold text-white"
              >
                {saving ? 'جارٍ الحفظ...' : `حفظ عرض السعر · ${formatOMR(computed.grandTotal)}`}
              </button>
              <button
                type="button"
                onClick={() => {
                  const q = buildLocalQuotation();
                  setPreviewQuotation(q);
                  setShowCustSignPad(false);
                  setCustSignerName(q.customerSignedName || q.customerName);
                }}
                className="h-10 px-3 rounded-lg border border-sky-300 bg-sky-50 text-xs font-extrabold text-sky-900"
              >
                معاينة وطباعة
              </button>
            </div>
          </section>
        </div>
      )}

      {/* QUOTATIONS LIST VIEW */}
      {viewMode === 'list' && (
        filteredList.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
            لا توجد عروض أسعار مسجّلة حتى الآن.
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-sky-50/80 border-b border-sky-200 text-sky-950 font-extrabold">
                  <tr>
                    <th className="p-2 w-8 text-center">
                      <input
                        type="checkbox"
                        checked={filteredList.length > 0 && filteredList.every((q) => selectedQuoteIds.has(q.id))}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedQuoteIds(new Set(filteredList.map((q) => q.id)));
                          else setSelectedQuoteIds(new Set());
                        }}
                      />
                    </th>
                    <th className="p-2 text-right">رقم العرض</th>
                    <th className="p-2 text-right">التاريخ</th>
                    <th className="p-2 text-right">العميل</th>
                    <th className="p-2 text-center">الحالة</th>
                    <th className="p-2 text-center">الإجمالي</th>
                    <th className="p-2 text-center">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredList.map((q) => (
                    <tr
                      key={q.id}
                      onClick={() => {
                        if (allowQuoteEdit) {
                          loadQuotationIntoEditor(q);
                          setViewMode('sahl');
                        } else {
                          setPreviewQuotation(q);
                          setShowCustSignPad(false);
                          setMobilePreviewOptionsOpen(false);
                          setCustSignerName(q.customerSignedName || q.customerName);
                        }
                      }}
                      title={allowQuoteEdit ? 'اضغط على عرض السعر لفتحه' : 'اضغط لمعاينة عرض السعر'}
                      className="cursor-pointer hover:bg-sky-50/55 transition-colors"
                    >
                      <td className="p-2 text-center" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedQuoteIds.has(q.id)}
                          onChange={() =>
                            setSelectedQuoteIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(q.id)) next.delete(q.id);
                              else next.add(q.id);
                              return next;
                            })
                          }
                        />
                      </td>
                      <td className="p-2 font-mono font-extrabold text-sky-800 whitespace-nowrap">{q.quotationCode}</td>
                      <td className="p-2 text-slate-500 whitespace-nowrap">{formatShortDate(q.createdAt)}</td>
                      <td className="p-2 font-bold text-slate-900">
                        {q.customerName}
                        {q.customerCompany ? <span className="text-slate-500 font-normal"> — {q.customerCompany}</span> : null}
                      </td>
                      <td className="p-2 text-center">
                        <span className="rounded-md bg-sky-50 border border-sky-200 px-1.5 py-0.5 text-[10px] font-bold text-sky-800">
                          {QUOTATION_STATUS_LABELS[q.status]}
                        </span>
                      </td>
                      <td className="p-2 text-center font-mono font-extrabold text-sky-900 whitespace-nowrap">
                        {formatOMR(q.totalAmount)}
                      </td>
                      <td className="p-2" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewQuotation(q);
                              setShowCustSignPad(false);
                              setMobilePreviewOptionsOpen(false);
                              setCustSignerName(q.customerSignedName || q.customerName);
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-sky-700"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            معاينة
                          </button>
                          <button
                            type="button"
                            disabled={convertingId === q.id || q.status === 'converted'}
                            onClick={async () => {
                              setConvertingId(q.id);
                              try {
                                await onConvertToInvoice(q);
                              } finally {
                                setConvertingId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-45"
                          >
                            <ArrowLeftRight className="h-3 w-3" />
                            {q.status === 'converted' ? 'محوّل' : 'لفاتورة'}
                          </button>
                          {allowQuoteDelete && (
                            confirmDeleteId === q.id ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteId(null);
                                    onDeleteQuotation(q.id);
                                  }}
                                  className="rounded bg-rose-600 px-1.5 py-1 text-[10px] font-bold text-white"
                                >
                                  تأكيد
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded border border-slate-200 px-1.5 py-1 text-[10px]"
                                >
                                  إلغاء
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(q.id)}
                                className="rounded-md border border-rose-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      )}

      {/* Quick Search Saved Quotations Modal */}
      {searchQuoteModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3"
          onClick={() => setSearchQuoteModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-sky-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between bg-sky-50 px-4 py-3 border-b border-sky-200">
              <h4 className="text-sm font-extrabold text-sky-950">بحث واستدعاء عرض سعر محفوظ</h4>
              <button type="button" onClick={() => setSearchQuoteModalOpen(false)} className="rounded-lg p-1 text-slate-500 hover:bg-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-3 space-y-2">
              <input
                type="search"
                autoFocus
                value={searchModalQuery}
                onChange={(e) => setSearchModalQuery(e.target.value)}
                placeholder="ابحث برقم العرض أو اسم العميل..."
                className="w-full h-9 rounded-lg border border-slate-300 px-3 text-sm focus:border-sky-600 focus:outline-none"
              />
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
                {modalFilteredQuotes.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      loadQuotationIntoEditor(q);
                      setSearchQuoteModalOpen(false);
                    }}
                    className="w-full px-3 py-2 text-right hover:bg-sky-600 hover:text-white flex items-center justify-between gap-2 text-xs transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono font-bold">{q.quotationCode}</span>
                      <span className="font-bold truncate">{q.customerName}</span>
                    </div>
                    <span className="font-mono font-extrabold shrink-0">{formatOMR(q.totalAmount)}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add New Product Modal */}
      {onSaveProduct && (
        <ProductQuickModal
          open={quickNewProductOpen}
          customCategories={customCategories}
          accent="sky"
          onClose={() => setQuickNewProductOpen(false)}
          onAddStoreCategory={onAddStoreCategory}
          onSaveProduct={async (data) => {
            const created = await onSaveProduct(data);
            if (created && typeof created === 'object' && 'id' in created) {
              addProductRowDirectly(created as Product, 1, (created as Product).price);
            }
            return created;
          }}
          onNotify={onToast}
        />
      )}

      {/* Executive Commercial Proposal Print / PDF / Sign Preview Modal */}
      {previewQuotation &&
        createPortal(
          <div
            className="print-modal-backdrop fixed inset-0 z-50 flex items-start justify-center bg-slate-900/65 backdrop-blur-xs p-2 sm:p-5 overflow-y-auto"
            onClick={() => setPreviewQuotation(null)}
          >
            <div
              className="print-modal-card w-full max-w-[228mm] rounded-2xl bg-white shadow-2xl overflow-hidden my-2 sm:my-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="no-print border-b border-slate-200 bg-slate-50 px-3 sm:px-6 py-2.5 sm:py-3.5 space-y-2 sm:space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center justify-between gap-2 w-full sm:w-auto">
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                        معاينة عرض السعر — {previewQuotation.quotationCode}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="إغلاق المعاينة"
                      onClick={() => setPreviewQuotation(null)}
                      className="sm:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-600 bg-white border border-slate-200"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
                    <div className={`${mobilePreviewOptionsOpen ? 'inline-flex' : 'hidden'} sm:inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5 py-1 min-h-[36px]`}>
                      <Palette className="h-3.5 w-3.5 text-sky-700 shrink-0" />
                      <span className="text-[11px] font-bold text-slate-600 whitespace-nowrap">التصميم:</span>
                      <select
                        aria-label="اختيار تصميم عرض السعر"
                        value={quoteThemeId}
                        onChange={(e) => handleSelectQuoteTheme(e.target.value as QuotationThemeId)}
                        className="bg-transparent text-xs font-extrabold text-slate-900 focus:outline-none cursor-pointer pr-1"
                      >
                        {QUOTATION_THEMES.map((th) => (
                          <option key={th.id} value={th.id}>
                            {th.nameAr}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewTermsOpen((v) => !v)}
                      title="تحديد الشروط التجارية وطريقة الدفع والضمان ووقت التسليم قبل الطباعة"
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold min-h-[36px] whitespace-nowrap transition-colors ${
                        previewTermsOpen
                          ? 'border-sky-600 bg-sky-600 text-white'
                          : 'border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100'
                      }`}
                    >
                      <CheckSquare className="h-3.5 w-3.5" />
                      الشروط ({previewTermIds.length})
                    </button>
                    <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50/90 px-2.5 py-1 text-xs font-bold text-amber-950 min-h-[36px] whitespace-nowrap">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={previewVatEnabled}
                          onChange={(e) => setPreviewVatEnabled(e.target.checked)}
                          className="h-4 w-4 accent-amber-600"
                        />
                        <span>ضريبة VAT</span>
                      </label>
                      {previewVatEnabled && (
                        <div className="inline-flex items-center gap-0.5 border-r border-amber-300/80 pr-1.5 mr-0.5">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step={0.5}
                            value={previewVatPercent}
                            onChange={(e) =>
                              setPreviewVatPercent(Math.max(0, Number(e.target.value) || 0))
                            }
                            className="w-11 rounded border border-amber-300 bg-white px-1 py-0.5 text-center font-mono text-[11px] font-bold text-slate-900 focus:outline-none"
                          />
                          <span className="text-[10px] font-mono">%</span>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setQuoteReorderMode((p) => !p)}
                      title="تفعيل أو إيقاف تحريك وترتيب أقسام عرض السعر"
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold min-h-[36px] whitespace-nowrap transition-colors ${
                        quoteReorderMode
                          ? 'border-sky-600 bg-sky-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:text-sky-700'
                      }`}
                    >
                      <Move className="h-3.5 w-3.5" />
                      تحريك التصميم
                    </button>
                    {isCustomQuoteOrder && (
                      <button
                        type="button"
                        onClick={() => updateQuoteSectionOrder(DEFAULT_QUOTE_SECTION_ORDER)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:text-rose-700 hover:border-rose-300 min-h-[36px] whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        إعادة الترتيب
                      </button>
                    )}
                    <label className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50/80 px-2.5 sm:px-3 py-1.5 text-xs font-bold text-sky-900 cursor-pointer select-none min-h-[36px]">
                      <input
                        type="checkbox"
                        checked={showStamp}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setShowStamp(checked);
                          setShowElectronicSignature(checked);
                        }}
                        className="h-4 w-4 accent-sky-600"
                      />
                      إضافة الختم
                    </label>
                    <label className={`${mobilePreviewOptionsOpen ? 'inline-flex' : 'hidden'} sm:inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3 py-1.5 text-xs font-bold text-indigo-900 cursor-pointer select-none min-h-[36px]`}>
                      <input
                        type="checkbox"
                        checked={showElectronicSignature}
                        onChange={(e) => setShowElectronicSignature(e.target.checked)}
                        className="h-4 w-4 accent-indigo-600"
                      />
                      التوقيع الإلكتروني
                    </label>
                    {!previewQuotation.id.startsWith('draft-') && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!custSignerName.trim()) {
                            setCustSignerName(previewQuotation.customerSignedName || previewQuotation.customerName || '');
                          }
                          setShowCustSignPad((p) => !p);
                        }}
                        className={`${mobilePreviewOptionsOpen ? 'inline-flex' : 'hidden'} sm:inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 min-h-[36px]`}
                      >
                        <PenLine className="h-3.5 w-3.5" />
                        توقيع العميل
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSendWhatsAppSignLink(previewQuotation)}
                      title="إرسال رابط التوقيع الإلكتروني للعميل عبر واتساب"
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-400 bg-emerald-50 px-2.5 py-1.5 text-xs font-extrabold text-emerald-900 hover:bg-emerald-100 min-h-[36px]"
                    >
                      <PenLine className="h-3.5 w-3.5 text-emerald-700" />
                      رابط توقيع واتساب
                    </button>
                    <button
                      type="button"
                      disabled={sharingPdf}
                      onClick={() => handleSharePdf(previewQuotation)}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 min-h-[36px]"
                    >
                      {sharingPdf ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />}
                      واتساب PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrintPreview(previewQuotation)}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 min-h-[36px]"
                    >
                      <Printer className="h-4 w-4" />
                      طباعة / PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => setMobilePreviewOptionsOpen((p) => !p)}
                      className="sm:hidden inline-flex items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 min-h-[36px]"
                    >
                      <Palette className="h-3.5 w-3.5" />
                      خيارات
                    </button>
                    <button
                      type="button"
                      aria-label="إغلاق المعاينة"
                      onClick={() => setPreviewQuotation(null)}
                      className="hidden sm:flex h-9 w-9 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-200"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Print-Time Commercial Terms Selector (Each Term Separate Checkbox + Opposite Choices) */}
              {previewTermsOpen && (
                <div className="no-print border-b border-sky-200 bg-sky-50/60 px-4 sm:px-6 py-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-black text-sky-950 flex items-center gap-1.5">
                      <CheckSquare className="h-4 w-4 text-sky-700" />
                      تحديد الشروط التجارية وقت الطباعة (كل بند بمربع منفصل ومقابله اختياراته):
                    </p>
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewTermIds(QUOTATION_COMMERCIAL_TERMS.map((t) => t.id))
                        }
                        className="font-bold text-sky-700 hover:underline"
                      >
                        تحديد الكل
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTermIds([])}
                        className="font-bold text-rose-700 hover:underline"
                      >
                        إلغاء الكل
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTermsOpen(false)}
                        className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-white"
                      >
                        إخفاء القائمة
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {QUOTATION_COMMERCIAL_TERMS.map((term) => {
                      const checked = previewTermIds.includes(term.id);
                      const chosen = previewTermChoices[term.id] || term.text;
                      return (
                        <div
                          key={term.id}
                          className={`flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors ${
                            checked
                              ? 'border-sky-400 bg-white shadow-2xs'
                              : 'border-slate-200 bg-white/60 opacity-75'
                          }`}
                        >
                          <label className="inline-flex items-center gap-2 cursor-pointer shrink-0 min-w-[145px]">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePreviewTerm(term.id)}
                              className="h-4 w-4 shrink-0 accent-sky-600"
                            />
                            <span className="text-xs font-extrabold text-slate-900">
                              {term.label}
                            </span>
                          </label>
                          {term.options ? (
                            <select
                              value={chosen}
                              onChange={(e) =>
                                handlePreviewTermChoiceChange(term.id, e.target.value)
                              }
                              className="flex-1 min-w-0 rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-800 focus:border-sky-600 focus:bg-white focus:outline-none"
                            >
                              {!term.options.includes(chosen) && (
                                <option value={chosen}>{chosen}</option>
                              )}
                              {term.options.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="flex-1 text-[11px] text-slate-600 leading-snug">
                              {term.text}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-slate-700 shrink-0">
                      ملاحظة إضافية:
                    </span>
                    <input
                      type="text"
                      value={previewCustomTermText}
                      onChange={(e) => setPreviewCustomTermText(e.target.value)}
                      placeholder="أضف أي شرط خاص آخر للطباعة (اختياري)..."
                      className="flex-1 h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:border-sky-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {showCustSignPad && (
                <div className="no-print border-b border-sky-200 bg-sky-50/60 px-4 sm:px-6 py-4">
                  <SignaturePadBox
                    title="التوقيع الإلكتروني للعميل بالموافقة على عرض السعر"
                    nameLabel="اسم العميل / المفوّض"
                    namePlaceholder="اكتب الاسم الكامل"
                    signerName={custSignerName}
                    onSignerNameChange={setCustSignerName}
                    submitLabel="اعتماد توقيع العميل"
                    saving={savingSign}
                    accent="sky"
                    onCancel={() => setShowCustSignPad(false)}
                    onSave={async (payload) => {
                      setSavingSign(true);
                      try {
                        await onSignQuotationCustomer(previewQuotation, payload);
                        setPreviewQuotation((prev) =>
                          prev
                            ? {
                                ...prev,
                                customerSignature: payload.signatureDataUrl,
                                customerSignedName: payload.signedName,
                                status: 'approved',
                              }
                            : null,
                        );
                        setShowCustSignPad(false);
                      } finally {
                        setSavingSign(false);
                      }
                    }}
                  />
                </div>
              )}

              <A4PreviewViewport
                titleHint={`معاينة عرض السعر (${previewQuotation.customerName}) · ${previewQuotation.items.length} صنف`}
              >
                {(() => {
                  const qTaxRate = previewVatEnabled ? Math.max(0, Number(previewVatPercent) || 0) : 0;
                  const qSubtotal =
                    Number(previewQuotation.subtotal) > 0
                      ? Number(previewQuotation.subtotal)
                      : (previewQuotation.items || []).reduce(
                          (s, it) => s + Number(it.qty || 0) * Number(it.unitPrice || 0),
                          0,
                        );
                  const qNet = Math.max(
                    0,
                    Number((qSubtotal - (Number(previewQuotation.discount) || 0)).toFixed(3)),
                  );
                  const qTaxAmt =
                    qTaxRate > 0 ? Number(((qNet * qTaxRate) / 100).toFixed(3)) : 0;
                  const qGrandTotal = Number((qNet + qTaxAmt).toFixed(3));
                  const qAmountEn = amountToEnglishOMR(qGrandTotal);
                  const liveTermsText = buildNotesFromTerms(
                    previewTermIds,
                    previewCustomTermText,
                    previewTermChoices,
                  );
                  const qTermLines = liveTermsText
                    .split(/\r?\n/)
                    .map((l) => l.trim())
                    .filter(Boolean);

                  const quoteSectionsMap: Record<QuoteSectionKey, React.ReactNode> = {
                    header: (
                      <div className={`overflow-hidden rounded-lg border border-slate-300 ${activeQuoteTheme.bannerBg}`}>
                        <div className={`h-1 w-full ${activeQuoteTheme.bannerAccentBar}`} />
                        <div className="px-4 py-2.5 space-y-2">
                          <div className="flex items-start justify-between gap-4">
                            <div className="flex items-start gap-3">
                              <MtcBrandCrest
                                bg={activeQuoteTheme.crestBg}
                                stroke={activeQuoteTheme.crestStroke}
                                text={activeQuoteTheme.crestText}
                                size={46}
                              />
                              <div className="space-y-0.5">
                                <h1 className={`text-[18px] font-black leading-tight ${activeQuoteTheme.bannerTitle}`}>
                                  {SHOP_INFO.name}
                                </h1>
                                <p dir="ltr" className={`text-[11px] font-extrabold uppercase tracking-wider text-right ${activeQuoteTheme.bannerGoldText}`}>
                                  {SHOP_INFO.nameEn}
                                </p>
                                <p className={`text-[10px] ${activeQuoteTheme.bannerSub}`}>
                                  {SHOP_INFO.crLabelAr} · <span dir="ltr" className="font-mono">{SHOP_INFO.crLabelEn}</span>
                                </p>
                              </div>
                            </div>
                            <div dir="ltr" className="text-left shrink-0">
                              <p className={`text-[20px] font-black tracking-tight leading-tight ${activeQuoteTheme.bannerTitle}`}>
                                QUOTATION
                              </p>
                              <p dir="rtl" className={`text-[14px] font-black text-left ${activeQuoteTheme.bannerGoldText}`}>
                                عرض سعر
                              </p>
                            </div>
                          </div>
                          <div className="pt-1.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600">
                            <span>{SHOP_INFO.addressAr}</span>
                            <span dir="ltr" className="font-mono tabular-nums font-semibold">
                              Tel: {SHOP_INFO.phonesLine} · {SHOP_INFO.email}
                            </span>
                          </div>
                        </div>
                      </div>
                    ),
                    kpi: (
                      <div className={`grid grid-cols-4 divide-x divide-x-reverse rounded-lg border ${activeQuoteTheme.kpiStripBorder} bg-white overflow-hidden text-[11px]`}>
                        <div className="px-2.5 py-1.5 flex items-center justify-between gap-1">
                          <span className="text-[10px] font-bold text-slate-500 whitespace-nowrap">رقم العرض:</span>
                          <span dir="ltr" className={`font-mono text-xs font-black ${activeQuoteTheme.kpiAccent}`}>
                            {previewQuotation.quotationCode}
                          </span>
                        </div>
                        <div className="px-2.5 py-1.5 flex items-center justify-between gap-1">
                          <span className="text-[10px] font-bold text-slate-500 whitespace-nowrap">التاريخ:</span>
                          <span className="text-[11px] font-bold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatShortDate(previewQuotation.createdAt)}
                          </span>
                        </div>
                        <div className="px-2.5 py-1.5 flex items-center justify-between gap-1">
                          <span className="text-[10px] font-bold text-slate-500 whitespace-nowrap">الصلاحية:</span>
                          <span className={`text-[11px] font-extrabold tabular-nums truncate ${activeQuoteTheme.kpiAccent}`}>
                            {previewQuotation.validUntil || '7 أيام'}
                          </span>
                        </div>
                        <div className="px-2.5 py-1.5 flex items-center justify-between gap-1">
                          <span className="text-[10px] font-bold text-slate-500 whitespace-nowrap">الإجمالي:</span>
                          <span className={`font-mono text-xs font-black tabular-nums whitespace-nowrap ${activeQuoteTheme.kpiAccent}`}>
                            {formatOMR(qGrandTotal)}
                          </span>
                        </div>
                      </div>
                    ),
                    client: (
                      <div className="grid grid-cols-12 gap-3 text-[11px]">
                        <div className={`col-span-7 rounded-lg border ${activeQuoteTheme.clientCardBorder} bg-white px-3 py-1.5 space-y-0.5`}>
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-bold text-slate-500 whitespace-nowrap shrink-0">العميل / Customer:</span>
                            <span className="text-[13px] font-black text-slate-950 truncate">{previewQuotation.customerName}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                            <span className="inline-flex items-center gap-1">
                              <span className="text-[10px] font-bold text-slate-500 whitespace-nowrap">الهاتف / Tel:</span>
                              <span dir="ltr" className="font-mono font-semibold text-slate-700 tabular-nums">{previewQuotation.customerPhone}</span>
                            </span>
                            {previewQuotation.customerCompany && (
                              <span className="text-slate-600 font-semibold truncate">· {previewQuotation.customerCompany}</span>
                            )}
                          </div>
                        </div>
                        <div className={`col-span-5 rounded-lg border ${activeQuoteTheme.clientCardBorder} bg-white px-3 py-1.5 space-y-0.5`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500 whitespace-nowrap">حالة العرض:</span>
                            <span className="font-bold text-slate-900">{QUOTATION_STATUS_LABELS[previewQuotation.status]}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500 whitespace-nowrap">معدّ العرض:</span>
                            <span className="font-bold text-slate-900 truncate">{previewQuotation.createdByName}</span>
                          </div>
                        </div>
                      </div>
                    ),
                    items: (
                      <div className="overflow-hidden rounded-lg border border-slate-300">
                        <table className="w-full border-collapse text-[11.5px]">
                          <thead>
                            <tr className={`${activeQuoteTheme.tableHeadBg} ${activeQuoteTheme.tableHeadText} border-b-2 ${activeQuoteTheme.tableHeadBorder}`}>
                              <th className="py-1.5 px-2 text-center w-9 font-bold">#</th>
                              <th className="py-1.5 px-2.5 text-start font-bold">البند والمواصفات / Item Description</th>
                              <th className="py-1.5 px-2 text-center w-14 font-bold">الكمية</th>
                              <th className="py-1.5 px-2 text-end w-24 font-bold">سعر الوحدة</th>
                              {qTaxRate > 0 && (
                                <th className="py-1.5 px-2 text-end w-20 font-bold">VAT {qTaxRate}%</th>
                              )}
                              <th className="py-1.5 px-2 text-end w-26 font-bold">الإجمالي</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {previewQuotation.items.map((it, idx) => {
                              const lineBase = it.qty * it.unitPrice;
                              const lineVat = qTaxRate > 0 ? (lineBase * qTaxRate) / 100 : 0;
                              const lineTotal = lineBase + lineVat;
                              return (
                                <tr key={idx} className={idx % 2 === 1 ? activeQuoteTheme.tableStripeBg : 'bg-white'}>
                                  <td className="py-1.5 px-2 text-center align-top font-mono text-[11px] font-semibold text-slate-500 tabular-nums">
                                    {String(idx + 1).padStart(2, '0')}
                                  </td>
                                  <td className="py-1.5 px-2.5 align-top font-semibold text-slate-900 leading-snug whitespace-normal break-words">
                                    {it.description}
                                  </td>
                                  <td className="py-1.5 px-2 text-center align-top font-mono font-semibold text-slate-800 tabular-nums whitespace-nowrap">
                                    {it.qty}
                                  </td>
                                  <td className="py-1.5 px-2 text-end align-top font-mono text-slate-700 tabular-nums whitespace-nowrap">
                                    {formatOMR(it.unitPrice)}
                                  </td>
                                  {qTaxRate > 0 && (
                                    <td className="py-1.5 px-2 text-end align-top font-mono text-slate-600 tabular-nums whitespace-nowrap">
                                      {lineVat.toFixed(3)}
                                    </td>
                                  )}
                                  <td className="py-1.5 px-2 text-end align-top font-mono font-bold text-slate-950 tabular-nums whitespace-nowrap">
                                    {formatOMR(lineTotal)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ),
                    totals: (
                      <div className="space-y-2">
                        <div className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 flex items-center justify-between gap-3 text-xs">
                          <span className="font-bold text-slate-600 shrink-0">Amount in Words / المبلغ:</span>
                          <span dir="ltr" className="font-extrabold text-slate-900 text-left">
                            {qAmountEn}
                          </span>
                        </div>
                        <div className="grid grid-cols-12 gap-4 items-start">
                          <div className={`col-span-7 rounded-lg border ${activeQuoteTheme.termsBorder} ${activeQuoteTheme.termsBg} p-3 text-xs space-y-1.5`}>
                            <p className={`text-[11px] font-extrabold ${activeQuoteTheme.termsTitle}`}>
                              الشروط التجارية / Commercial Terms
                            </p>
                            {qTermLines.length > 0 ? (
                              <ol className="list-decimal pr-4 space-y-0.5 text-[10.5px] text-slate-700 leading-snug">
                                {qTermLines.map((line, i) => (
                                  <li key={i}>{line}</li>
                                ))}
                              </ol>
                            ) : (
                              <p className="text-[10.5px] text-slate-700 leading-snug">
                                الأسعار سارية خلال فترة صلاحية العرض المحددة أعلاه.
                              </p>
                            )}
                          </div>
                          <div className={`col-span-5 overflow-hidden rounded-lg border ${activeQuoteTheme.totalCardBorder} ${activeQuoteTheme.totalCardBg}`}>
                            <div className="p-3 space-y-1.5 text-xs">
                              <div className="flex items-center justify-between text-slate-600">
                                <span>المجموع الفرعي</span>
                                <span className="font-mono font-semibold text-slate-900 tabular-nums">{formatOMR(qSubtotal)}</span>
                              </div>
                              {previewQuotation.discount > 0 && (
                                <div className="flex items-center justify-between text-rose-700">
                                  <span>الخصم الخاص</span>
                                  <span className="font-mono font-semibold tabular-nums">-{formatOMR(previewQuotation.discount)}</span>
                                </div>
                              )}
                              {qTaxAmt > 0 && (
                                <div className="flex items-center justify-between text-slate-600">
                                  <span>الضريبة VAT ({qTaxRate}%)</span>
                                  <span className="font-mono font-semibold text-slate-900 tabular-nums">{formatOMR(qTaxAmt)}</span>
                                </div>
                              )}
                            </div>
                            <div className={`px-3.5 py-2.5 flex items-center justify-between ${activeQuoteTheme.grandBarBg}`}>
                              <div>
                                <p className={`text-[11px] font-bold ${activeQuoteTheme.grandBarText}`}>إجمالي عرض السعر</p>
                                <p className={`text-[9.5px] uppercase tracking-wider opacity-80 ${activeQuoteTheme.grandBarText}`}>QUOTATION TOTAL (OMR)</p>
                              </div>
                              <span className={`font-mono text-lg font-black tabular-nums ${activeQuoteTheme.grandAmountText}`}>
                                {formatOMR(qGrandTotal)}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    ),
                    signatures: (
                      <div className="print-avoid-break mt-4 pt-3 border-t border-slate-200">
                        <div className="grid grid-cols-2 gap-6 items-end text-xs">
                          <div className="space-y-1.5">
                            <p className="font-bold text-slate-800">توقيع العميل بالموافقة / Client Acceptance</p>
                            {previewQuotation.customerSignature ? (
                              <div className="space-y-1">
                                <div className="min-h-[64px] border-b border-slate-400 flex items-end max-w-[230px]">
                                  <SignatureImage src={previewQuotation.customerSignature} alt="توقيع العميل" className="h-15 w-auto object-contain" />
                                </div>
                                <p className="text-[11px] font-bold text-slate-900">
                                  {previewQuotation.customerSignedName || previewQuotation.customerName}
                                </p>
                              </div>
                            ) : (
                              <div className="pt-10">
                                <div className="w-52 border-b border-slate-400" />
                                <p className="mt-1 text-[10px] text-slate-400">الاسم والتوقيع والختم</p>
                              </div>
                            )}
                          </div>
                          <div className="flex items-end justify-end gap-4">
                            {showStamp && <CompanyStamp size="md" />}
                            <div className="text-end space-y-1.5 min-w-[160px]">
                              <p className="font-bold text-slate-800">توقيع الموظف / معدّ العرض</p>
                              {showElectronicSignature ? (
                                <ElectronicSignatureGraphic
                                  src={previewQuotation.staffSignature || approvedStaffSignature}
                                  signerName={previewQuotation.staffSignedName || previewQuotation.createdByName}
                                  align="end"
                                />
                              ) : (
                                <div className="pt-10">
                                  <div className="mr-auto w-44 border-b border-slate-400" />
                                  <p className="mt-1 text-[10px] text-slate-400">{previewQuotation.createdByName}</p>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                        <StationeryFooterBar />
                      </div>
                    ),
                  };

                  return (
                    <div
                      id="printable-quotation"
                      className="a4-sheet rounded-sm border border-slate-300 shadow-lg py-[2mm] px-4 sm:py-[2mm] sm:px-[7mm] bg-white text-slate-900"
                    >
                      <div className="flex flex-1 flex-col justify-between gap-2.5">
                        {quoteSectionOrder.map((key) =>
                          renderMovableQuoteSection(key, quoteSectionsMap[key]),
                        )}
                      </div>
                    </div>
                  );
                })()}
              </A4PreviewViewport>
            </div>
          </div>,
          document.body,
        )}
      <QuotationImportReviewModal
        report={importReviewReport}
        onClose={() => setImportReviewReport(null)}
        onConfirmAdd={({
          items: reviewedItems,
          customerName: impCust,
          customerPhone: impPhone,
          customerCompany: impComp,
          appendRequirementsNote,
        }) => {
          appendImportedQuotationItems(
            reviewedItems.map((it) => ({
              matchedProductId: it.matchedProductId || undefined,
              description: it.description,
              qty: it.qty,
              unitPrice: it.unitPrice,
            })),
            {
              customerName: impCust,
              customerPhone: impPhone,
              customerCompany: impComp,
              notes: appendRequirementsNote,
            },
            importReviewReport?.sourceType === 'pdf'
              ? 'ملف PDF'
              : importReviewReport?.sourceType === 'word'
                ? 'ملف Word'
                : 'ملف Excel (حسب التصنيف)',
          );
          setImportReviewReport(null);
        }}
      />
    </div>
  );
};
