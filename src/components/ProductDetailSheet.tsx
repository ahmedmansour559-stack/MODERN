import React, { useEffect } from 'react';
import { MessageCircle, ShieldCheck, ShoppingBag, X } from 'lucide-react';
import {
  getCategoryLabel,
  resolveProductCategory,
  resolveProductImage,
} from '../data/catalog';
import {
  buildWhatsAppUrl,
  formatOMR,
  PRODUCT_STATUS_LABELS,
  type Product,
  type StoreCategory,
} from '../types';
import { MediaImage } from './MediaImage';

interface ProductDetailSheetProps {
  product: Product | null;
  customCategories?: StoreCategory[];
  onClose: () => void;
  onAddToCart: (product: Product) => void;
}

export const ProductDetailSheet: React.FC<ProductDetailSheetProps> = ({
  product,
  customCategories = [],
  onClose,
  onAddToCart,
}) => {
  useEffect(() => {
    if (!product) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, onClose]);

  if (!product) return null;
  const unavailable = product.status === 'out_of_stock' || product.stockQty === 0;
  const effectiveCategory = resolveProductCategory(product, customCategories);
  const displayImage = resolveProductImage(product, customCategories);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl overflow-hidden rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-3 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />

        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            {product.brand && product.brand.trim() !== '0' && product.brand.trim() !== '-' && (
              <>
                <span>{product.brand}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>{getCategoryLabel(effectiveCategory, customCategories)}</span>
          </div>
          <button
            type="button"
            aria-label="إغلاق التفاصيل"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-y-auto grid grid-cols-1 md:grid-cols-2">
          <div className="aspect-[4/3] md:aspect-auto bg-white border-b md:border-b-0 md:border-l border-slate-100 flex items-center justify-center p-3">
            <MediaImage
              src={displayImage}
              fallbackSrc={resolveProductImage({ ...product, imageUrl: '' }, customCategories)}
              alt={product.name}
              fallbackLabel={product.name}
              className="h-full w-full object-contain"
            />
          </div>

          <div className="flex flex-col p-6">
            <h2 className="text-xl font-bold leading-snug text-slate-900">
              {product.name}
            </h2>

            <div className="mt-3 flex items-baseline gap-3">
              <span className="text-2xl font-bold text-sky-700 tabular-nums">
                {formatOMR(product.price)}
              </span>
              <span
                className={`text-xs font-medium ${
                  unavailable
                    ? 'text-rose-700'
                    : product.status === 'low_stock'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                {PRODUCT_STATUS_LABELS[product.status]}
                {!unavailable ? ` (${product.stockQty} متاح)` : ''}
              </span>
            </div>

            <div className="mt-5 border-t border-slate-100 pt-4 space-y-3 text-sm text-slate-700">
              <div>
                <p className="text-xs font-medium text-slate-500">المواصفات الأساسية</p>
                <p className="mt-1 leading-relaxed">{product.specs}</p>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <ShieldCheck className="h-4 w-4 text-sky-600 shrink-0" />
                <span>{product.warranty} · فحص وتجهيز داخل مركز صلالة</span>
              </div>
            </div>

            <div className="mt-auto pt-6 flex flex-col gap-2.5">
              <button
                type="button"
                disabled={unavailable}
                onClick={() => {
                  onAddToCart(product);
                  onClose();
                }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 py-3 text-sm font-medium text-white hover:bg-sky-700 disabled:bg-slate-200 disabled:text-slate-500 transition-colors min-h-[48px]"
              >
                <ShoppingBag className="h-4 w-4" />
                {unavailable ? 'غير متوفر حالياً' : 'إضافة إلى السلة'}
              </button>

              <a
                href={buildWhatsAppUrl(
                  `السلام عليكم مركز التقنية الحديثة - صلالة، أود الاستفسار وطلب المنتج: ${product.name} (${formatOMR(product.price)})`,
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white py-3 text-sm font-medium text-emerald-700 hover:bg-emerald-50 transition-colors min-h-[48px]"
              >
                <MessageCircle className="h-4 w-4" />
                استفسار مباشر عبر واتساب
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
