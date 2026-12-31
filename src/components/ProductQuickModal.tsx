import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Coins,
  FolderPlus,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Package,
  Plus,
  RotateCcw,
  ShieldCheck,
  StickyNote,
  Tag,
  Wrench,
  X,
} from 'lucide-react';
import {
  getCategoryDefaultImage,
  IMAGES,
  resolveProductImage,
} from '../data/catalog';
import {
  isSafeCompactImageUrl,
  searchWebProductImages,
  WEB_IMAGE_SIZE_PRESETS,
  type WebImageSizePreset,
  type WebProductImageResult,
} from '../lib/webProductImages';
import {
  BUILT_IN_CATEGORY_KEYS,
  CATEGORY_LABELS,
  cleanProductSpecsDisplay,
  encodeOpeningStockSpecs,
  getProductOpeningStock,
  isServiceProduct,
  type Product,
  type ProductCategory,
  type StoreCategory,
} from '../types';
import { MediaImage } from './MediaImage';

export const WARRANTY_OPTIONS = [
  'بدون ضمان',
  'ضمان فحص 7 أيام',
  'ضمان 14 يوم',
  'ضمان شهر واحد',
  'ضمان 3 أشهر',
  'ضمان 6 أشهر',
  'ضمان سنة كاملة',
  'ضمان سنتان',
  'ضمان 3 سنوات',
] as const;

export interface ProductQuickModalProps {
  open: boolean;
  accent?: 'sky' | 'rose' | 'emerald';
  editingProduct?: Product | null;
  initialName?: string;
  customCategories?: StoreCategory[];
  canViewCost?: boolean;
  onAddStoreCategory?: (label: string, imageUrl?: string) => Promise<string | null>;
  onSaveProduct: (
    data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
    editId?: string,
  ) => Promise<Product | void | null>;
  onSaved?: (product: Product) => void;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const ProductQuickModal: React.FC<ProductQuickModalProps> = ({
  open,
  accent = 'sky',
  editingProduct = null,
  initialName = '',
  customCategories = [],
  canViewCost = true,
  onAddStoreCategory,
  onSaveProduct,
  onSaved,
  onClose,
  onNotify,
}) => {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ProductCategory>('laptops');
  const [isService, setIsService] = useState(false);
  const [price, setPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [openingStock, setOpeningStock] = useState('');
  const [warranty, setWarranty] = useState<string>('ضمان سنة كاملة');
  const [notes, setNotes] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageSizePreset, setImageSizePreset] = useState<WebImageSizePreset>('balanced');
  const [webPickerOpen, setWebPickerOpen] = useState(false);
  const [webResults, setWebResults] = useState<WebProductImageResult[]>([]);
  const [searchingWeb, setSearchingWeb] = useState(false);
  const [saving, setSaving] = useState(false);
  const [quickCatOpen, setQuickCatOpen] = useState(false);
  const [quickCatLabel, setQuickCatLabel] = useState('');
  const [savingQuickCat, setSavingQuickCat] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingProduct) {
      setName(editingProduct.name);
      setCategory(editingProduct.category);
      setIsService(isServiceProduct(editingProduct));
      setPrice(String(editingProduct.price ?? ''));
      setCostPrice(
        editingProduct.costPrice !== undefined ? String(editingProduct.costPrice) : '',
      );
      const savedOpen = getProductOpeningStock(editingProduct);
      setOpeningStock(savedOpen !== null ? String(savedOpen) : '');
      setWarranty(editingProduct.warranty || 'بدون ضمان');
      const cleanedNotes = cleanProductSpecsDisplay(editingProduct.specs);
      setNotes(cleanedNotes === 'لا توجد ملاحظات' ? '' : cleanedNotes);
      setImageUrl(resolveProductImage(editingProduct, customCategories));
    } else {
      setName(initialName.trim());
      setCategory('laptops');
      setIsService(false);
      setPrice('');
      setCostPrice('');
      setOpeningStock('');
      setWarranty('ضمان سنة كاملة');
      setNotes('');
      setImageUrl('');
    }
    setWebPickerOpen(false);
    setWebResults([]);
    setQuickCatOpen(false);
    setQuickCatLabel('');
    return () => {
      abortRef.current?.abort();
    };
  }, [open, editingProduct, initialName, customCategories]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 's' || e.key === 'Enter')) {
        e.preventDefault();
        e.stopPropagation();
        formRef.current?.requestSubmit();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const isEditing = Boolean(editingProduct);
  const numSale = Number(price) || 0;
  const numCost = Number(costPrice) || 0;
  const profitDiff = numSale > 0 && numCost > 0 ? numSale - numCost : null;
  const hasCustomWarranty =
    Boolean(warranty) && !(WARRANTY_OPTIONS as readonly string[]).includes(warranty);
  const autoPreviewImage =
    getCategoryDefaultImage(category, name, notes, customCategories) || IMAGES.laptopPro;
  const activePreviewImage =
    imageUrl && isSafeCompactImageUrl(imageUrl) ? imageUrl : autoPreviewImage;

  const headerGradient = isService
    ? 'from-indigo-600 via-violet-600 to-sky-600'
    : accent === 'rose'
      ? 'from-rose-600 via-rose-500 to-amber-500'
      : accent === 'emerald'
        ? 'from-emerald-600 via-teal-600 to-cyan-600'
        : 'from-sky-600 via-cyan-600 to-teal-600';

  const submitBtnClass = isService
    ? 'bg-gradient-to-l from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 shadow-indigo-600/20'
    : accent === 'rose'
      ? 'bg-gradient-to-l from-rose-600 to-orange-500 hover:from-rose-700 hover:to-orange-600 shadow-rose-600/20'
      : 'bg-gradient-to-l from-sky-600 to-teal-600 hover:from-sky-700 hover:to-teal-700 shadow-sky-600/20';

  const handleFetchWebImages = async (presetOverride?: WebImageSizePreset) => {
    const query = name.trim() || CATEGORY_LABELS[category] || 'laptop';
    const preset = presetOverride || imageSizePreset;
    setWebPickerOpen(true);
    setSearchingWeb(true);
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const results = await searchWebProductImages(query, preset, ctrl.signal);
      setWebResults(results);
      if (results.length === 0) {
        onNotify('لم يتم العثور على صور إضافية لهذا الاسم، تم استخدام الصورة الواقعية المطابقة تلقائياً.', 'info');
      }
    } finally {
      setSearchingWeb(false);
    }
  };

  const handleFormEnterAdvance = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const target = e.target as HTMLElement;
    if (target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON') return;
    if (target.tagName !== 'INPUT' && target.tagName !== 'SELECT') return;
    const form = formRef.current;
    if (!form) return;
    const focusables = Array.from(
      form.querySelectorAll<HTMLElement>(
        'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button[type="submit"]:not([disabled])',
      ),
    ).filter((el) => el.offsetParent !== null);
    const idx = focusables.indexOf(target);
    if (idx >= 0 && idx < focusables.length - 1) {
      e.preventDefault();
      const next = focusables[idx + 1];
      next.focus();
      if (next instanceof HTMLInputElement && (next.type === 'text' || next.type === 'number')) {
        next.select();
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim().slice(0, 120);
    if (cleanName.length < 2) {
      onNotify('اسم القطعة يجب أن يكون حرفين على الأقل', 'warning');
      return;
    }

    const numericPrice = Number.isFinite(Number(price))
      ? Math.max(0, Math.min(50000, Number(price)))
      : 0;
    const numericCost = Number.isFinite(Number(costPrice))
      ? Math.max(0, Math.min(50000, Number(costPrice)))
      : 0;

    const parsedOpen =
      openingStock.trim() !== '' && Number.isFinite(Number(openingStock))
        ? Math.max(-9999, Math.min(9999, Math.trunc(Number(openingStock))))
        : null;

    let finalStockQty = 0;
    if (isService) {
      finalStockQty = 0;
    } else if (editingProduct) {
      const prevOpen = getProductOpeningStock(editingProduct);
      if (parsedOpen !== null) {
        if (prevOpen !== null) {
          finalStockQty = editingProduct.stockQty + (parsedOpen - prevOpen);
        } else {
          finalStockQty = editingProduct.stockQty + parsedOpen;
        }
      } else {
        finalStockQty = editingProduct.stockQty;
      }
    } else {
      finalStockQty = parsedOpen !== null ? parsedOpen : 0;
    }

    const baseNotes =
      notes.trim().length >= 2 ? notes.trim().slice(0, 360) : 'لا توجد ملاحظات';
    const cleanNotes = isService
      ? baseNotes
      : encodeOpeningStockSpecs(baseNotes, parsedOpen);
    const cleanWarranty = (warranty.trim() || 'بدون ضمان').slice(0, 80);
    const resolvedImage =
      imageUrl && isSafeCompactImageUrl(imageUrl)
        ? imageUrl.trim()
        : getCategoryDefaultImage(category, cleanName, cleanNotes, customCategories) ||
          IMAGES.laptopPro;

    const payload: Omit<Product, 'id' | 'createdAt' | 'updatedAt'> = {
      name: cleanName,
      brand: editingProduct?.brand || 'متنوع',
      category,
      price: numericPrice,
      costPrice: numericCost,
      stockQty: finalStockQty,
      isService,
      status: isService
        ? 'in_stock'
        : finalStockQty <= 0
          ? 'out_of_stock'
          : finalStockQty <= 3
            ? 'low_stock'
            : 'in_stock',
      warranty: cleanWarranty,
      specs: cleanNotes,
      imageUrl: resolvedImage,
      featured: editingProduct ? editingProduct.featured : false,
    };

    setSaving(true);
    try {
      const savedProduct = await onSaveProduct(payload, editingProduct?.id);
      if (savedProduct && onSaved) {
        onSaved(savedProduct);
      }
      onClose();
    } catch {
      onNotify('تعذّر حفظ الصنف، تأكد من الحقول والصلاحيات.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEditing ? 'تعديل الصنف' : 'إضافة صنف جديد'}
        dir="rtl"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-200/90"
      >
        {/* Lively Compact Header */}
        <div
          className={`bg-gradient-to-l ${headerGradient} px-4 py-2.5 text-white flex items-center justify-between gap-2 transition-colors duration-200`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/20 backdrop-blur-xs">
              {isService ? <Wrench className="h-4 w-4" /> : <Package className="h-4 w-4" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold leading-tight truncate">
                {isEditing
                  ? 'تعديل بيانات الصنف'
                  : isService
                    ? 'إضافة خدمة جديدة'
                    : 'إضافة صنف جديد'}
              </h2>
              <p className="text-[10.5px] text-white/85 leading-tight">
                {isService
                  ? 'تُسجَّل كخدمة بدون كمية وتظهر في تقرير الخدمات'
                  : 'إدخال سريع ومختصر لبيانات القطعة والأسعار'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white hover:bg-white/25 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Compact Lively Body */}
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          onKeyDown={handleFormEnterAdvance}
          className="p-3.5 space-y-2.5 bg-gradient-to-b from-slate-50/70 to-white max-h-[84vh] overflow-y-auto"
        >
          {/* 1. Item Name */}
          <div>
            <label className="mb-1 flex items-center gap-1 text-[11px] font-bold text-slate-700">
              <Tag className="h-3 w-3 text-sky-600" />
              اسم القطعة <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              minLength={2}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: بطارية HP أصلية أو فورمات ويندوز 11..."
              className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15 focus:outline-none transition-all"
            />
          </div>

          {/* 2. Type Switcher (صنف / خدمة) + Category (فئة الصنف) */}
          <div className="grid grid-cols-12 gap-2 items-end">
            <div className="col-span-5">
              <label className="mb-1 block text-[11px] font-bold text-slate-700">
                النوع
              </label>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-0.5 border border-slate-200 h-9">
                <button
                  type="button"
                  onClick={() => setIsService(false)}
                  className={`inline-flex items-center justify-center gap-1 rounded-md text-[11px] font-extrabold transition-all ${
                    !isService
                      ? 'bg-white text-sky-700 shadow-xs ring-1 ring-sky-200'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Package className="h-3 w-3" />
                  صنف
                </button>
                <button
                  type="button"
                  onClick={() => setIsService(true)}
                  className={`inline-flex items-center justify-center gap-1 rounded-md text-[11px] font-extrabold transition-all ${
                    isService
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Wrench className="h-3 w-3" />
                  خدمة
                </button>
              </div>
            </div>

            <div className="col-span-7">
              <label className="mb-1 flex items-center gap-1 text-[11px] font-bold text-slate-700">
                <Layers className="h-3 w-3 text-teal-600" />
                فئة الصنف
              </label>
              <div className="flex items-center gap-1">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ProductCategory)}
                  className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-900 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/15 focus:outline-none"
                >
                  <optgroup label="التصنيفات الأساسية">
                    {BUILT_IN_CATEGORY_KEYS.map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_LABELS[c]}
                      </option>
                    ))}
                  </optgroup>
                  {customCategories.length > 0 && (
                    <optgroup label="تصنيفات مخصصة">
                      {customCategories.map((c) => (
                        <option key={c.id} value={c.slug}>
                          {c.label}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {onAddStoreCategory && (
                  <button
                    type="button"
                    title="إضافة فئة جديدة"
                    onClick={() => setQuickCatOpen((p) => !p)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-100 transition-colors"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {quickCatOpen && onAddStoreCategory && (
            <div className="flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/60 p-1.5">
              <input
                type="text"
                maxLength={60}
                value={quickCatLabel}
                onChange={(e) => setQuickCatLabel(e.target.value)}
                placeholder="اسم الفئة الجديدة..."
                className="flex-1 h-7 rounded-md border border-teal-200 bg-white px-2 text-xs text-slate-900 focus:outline-none focus:border-teal-500"
              />
              <button
                type="button"
                disabled={savingQuickCat || quickCatLabel.trim().length < 2}
                onClick={async () => {
                  setSavingQuickCat(true);
                  const slug = await onAddStoreCategory(quickCatLabel);
                  setSavingQuickCat(false);
                  if (slug) {
                    setCategory(slug);
                    setQuickCatLabel('');
                    setQuickCatOpen(false);
                  }
                }}
                className="h-7 rounded-md bg-teal-600 px-2.5 text-[11px] font-bold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                إضافة
              </button>
            </div>
          )}

          {/* 3. Sale Price & Purchase Price */}
          <div className={`grid gap-2 ${canViewCost ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="flex items-center gap-1 text-[11px] font-bold text-emerald-800">
                  <Coins className="h-3 w-3 text-emerald-600" />
                  سعر البيع (ر.ع.) <span className="text-rose-500">*</span>
                </label>
                {profitDiff !== null && (
                  <span
                    className={`text-[10px] font-bold tabular-nums ${
                      profitDiff >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {profitDiff >= 0 ? `+${profitDiff.toFixed(2)}` : profitDiff.toFixed(2)} ربح
                  </span>
                )}
              </div>
              <input
                type="number"
                required
                min={0}
                step="any"
                dir="ltr"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.000"
                className="w-full h-9 rounded-lg border border-emerald-200 bg-emerald-50/40 px-2.5 text-center text-xs font-extrabold text-emerald-950 tabular-nums focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-500/15 focus:outline-none transition-all"
              />
            </div>

            {canViewCost && (
              <div>
                <label className="mb-1 flex items-center gap-1 text-[11px] font-bold text-amber-800">
                  <Coins className="h-3 w-3 text-amber-600" />
                  سعر الشراء (ر.ع.)
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  dir="ltr"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  placeholder="0.000"
                  className="w-full h-9 rounded-lg border border-amber-200 bg-amber-50/40 px-2.5 text-center text-xs font-extrabold text-amber-950 tabular-nums focus:border-amber-500 focus:bg-white focus:ring-2 focus:ring-amber-500/15 focus:outline-none transition-all"
                />
              </div>
            )}
          </div>

          {/* 4. Opening Stock Balance (for goods) + Warranty Dropdown */}
          <div className={`grid gap-2 ${!isService ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {!isService && (
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="flex items-center gap-1 text-[11px] font-bold text-sky-900">
                    <Package className="h-3 w-3 text-sky-600" />
                    الرصيد الافتتاحي (كمية)
                  </label>
                  {editingProduct && (
                    <span className="text-[10px] font-bold text-slate-500 tabular-nums">
                      الحالي: {editingProduct.stockQty}
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  step={1}
                  min={-9999}
                  max={9999}
                  dir="ltr"
                  value={openingStock}
                  onChange={(e) => setOpeningStock(e.target.value)}
                  placeholder="0"
                  className="w-full h-9 rounded-lg border border-sky-200 bg-sky-50/40 px-2.5 text-center text-xs font-extrabold text-sky-950 tabular-nums focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-500/15 focus:outline-none transition-all"
                />
              </div>
            )}

            <div>
              <label className="mb-1 flex items-center gap-1 text-[11px] font-bold text-slate-700">
                <ShieldCheck className="h-3 w-3 text-violet-600" />
                حالة الضمان
              </label>
              <select
                value={warranty}
                onChange={(e) => setWarranty(e.target.value)}
                className="w-full h-9 rounded-lg border border-violet-200 bg-violet-50/25 px-2.5 text-xs font-semibold text-slate-900 focus:border-violet-500 focus:bg-white focus:ring-2 focus:ring-violet-500/15 focus:outline-none transition-all"
              >
                {hasCustomWarranty && <option value={warranty}>{warranty}</option>}
                {WARRANTY_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 5. Notes */}
          <div>
            <label className="mb-1 flex items-center gap-1 text-[11px] font-bold text-slate-700">
              <StickyNote className="h-3 w-3 text-slate-500" />
              ملاحظات
            </label>
            <textarea
              rows={2}
              maxLength={400}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="ملاحظات اختيارية عن القطعة أو الخدمة..."
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/15 focus:outline-none resize-none transition-all"
            />
          </div>

          {/* 6. Compact Store Photo & Web Size Control */}
          {!isService && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-2 space-y-2">
              <div className="flex items-center gap-2">
                <div className="h-11 w-14 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
                  <MediaImage
                    src={activePreviewImage}
                    fallbackSrc={autoPreviewImage}
                    alt={name || 'معاينة الصنف'}
                    className="h-full w-full object-contain p-0.5"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1 text-[11px] font-bold text-slate-800">
                    <ImageIcon className="h-3 w-3 text-sky-600 shrink-0" />
                    <span className="truncate">صورة المتجر (مضغوطة)</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    <select
                      aria-label="حجم الصورة"
                      value={imageSizePreset}
                      onChange={(e) => {
                        const next = e.target.value as WebImageSizePreset;
                        setImageSizePreset(next);
                        if (webPickerOpen) {
                          handleFetchWebImages(next);
                        }
                      }}
                      className="h-6 rounded-md border border-slate-200 bg-white px-1.5 text-[10px] font-bold text-slate-700 focus:border-sky-500 focus:outline-none"
                    >
                      {Object.values(WEB_IMAGE_SIZE_PRESETS).map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.labelAr} · {preset.approxKb}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={searchingWeb}
                      onClick={() => handleFetchWebImages()}
                      className="inline-flex h-6 items-center gap-1 rounded-md bg-sky-600 px-2 text-[10px] font-bold text-white hover:bg-sky-700 disabled:opacity-60"
                    >
                      {searchingWeb ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Globe className="h-3 w-3" />
                      )}
                      جلب من الويب
                    </button>
                    {imageUrl && imageUrl !== autoPreviewImage && (
                      <button
                        type="button"
                        title="استعادة الصورة التلقائية المطابقة"
                        onClick={() => setImageUrl('')}
                        className="inline-flex h-6 items-center gap-0.5 rounded-md border border-slate-200 bg-white px-1.5 text-[10px] font-bold text-slate-600 hover:bg-slate-100"
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                        تلقائي
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {webPickerOpen && (
                <div className="border-t border-slate-200/80 pt-2">
                  {searchingWeb ? (
                    <div className="flex items-center justify-center gap-1.5 py-3 text-[11px] font-semibold text-slate-500">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-600" />
                      جاري جلب صور واقعية مضغوطة بحجم {WEB_IMAGE_SIZE_PRESETS[imageSizePreset].widthPx}px...
                    </div>
                  ) : webResults.length > 0 ? (
                    <div className="grid grid-cols-3 gap-1.5 max-h-36 overflow-y-auto pr-0.5">
                      {webResults.map((item) => {
                        const selected = activePreviewImage === item.url;
                        return (
                          <button
                            key={item.url}
                            type="button"
                            onClick={() => setImageUrl(item.url)}
                            title={`${item.title} (${item.sizeHint})`}
                            className={`group relative overflow-hidden rounded-lg border bg-white p-1 text-right transition-all ${
                              selected
                                ? 'border-sky-500 ring-2 ring-sky-500/30'
                                : 'border-slate-200 hover:border-sky-300'
                            }`}
                          >
                            <div className="h-14 w-full overflow-hidden rounded bg-white">
                              <MediaImage
                                src={item.url}
                                fallbackSrc={autoPreviewImage}
                                alt={item.title}
                                className="h-full w-full object-contain"
                              />
                            </div>
                            <div className="mt-0.5 truncate text-[9px] font-bold text-slate-600">
                              {item.sizeHint}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {/* Compact Action Footer */}
          <div className="space-y-1.5 pt-0.5">
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={saving}
                className={`flex-1 h-9 inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-extrabold text-white shadow-sm transition-all active:scale-[0.99] disabled:opacity-60 ${submitBtnClass}`}
              >
                {isEditing ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                {saving ? 'جاري الحفظ...' : isEditing ? 'حفظ التعديلات' : 'حفظ الصنف'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="h-9 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                إلغاء
              </button>
            </div>
            <div className="flex items-center justify-center gap-2 text-[10px] text-slate-400 select-none">
              <span>Enter: الحقل التالي</span>
              <span>·</span>
              <span>Ctrl+S: حفظ</span>
              <span>·</span>
              <span>Esc: إغلاق</span>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
