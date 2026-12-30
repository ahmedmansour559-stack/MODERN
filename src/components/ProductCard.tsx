import React from 'react';
import { MessageCircle, ShoppingBag } from 'lucide-react';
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

interface ProductCardProps {
  product: Product;
  customCategories?: StoreCategory[];
  onSelect: (product: Product) => void;
  onAddToCart: (product: Product) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  customCategories = [],
  onSelect,
  onAddToCart,
}) => {
  const unavailable = product.status === 'out_of_stock' || product.stockQty === 0;
  const effectiveCategory = resolveProductCategory(product, customCategories);
  const displayImage = resolveProductImage(product, customCategories);
  const studioFallback = resolveProductImage(
    { ...product, imageUrl: '' },
    customCategories,
  );

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl bg-white border border-slate-200/80 transition-all duration-200 hover:-translate-y-0.5 hover:border-sky-200 hover:shadow-md hover:shadow-sky-900/5">
      <button
        type="button"
        onClick={() => onSelect(product)}
        className="relative aspect-[4/3] w-full overflow-hidden bg-white border-b border-slate-100 text-start"
      >
        <MediaImage
          src={displayImage}
          fallbackSrc={studioFallback}
          alt={product.name}
          fallbackLabel={product.name}
          className="h-full w-full object-contain p-2 transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </button>

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center gap-1.5 text-xs text-slate-500">
          {product.brand && product.brand.trim() !== '0' && product.brand.trim() !== '-' && (
            <>
              <span>{product.brand}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <span>{getCategoryLabel(effectiveCategory, customCategories)}</span>
          <span aria-hidden="true">·</span>
          <span
            className={
              unavailable
                ? 'text-rose-700 font-medium'
                : product.status === 'low_stock'
                  ? 'text-amber-700 font-medium'
                  : 'text-emerald-700 font-medium'
            }
          >
            {PRODUCT_STATUS_LABELS[product.status]}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onSelect(product)}
          className="mt-2 text-start text-[15px] font-semibold leading-snug text-slate-900 hover:text-sky-700 transition-colors line-clamp-2"
        >
          {product.name}
        </button>

        <p className="mt-1.5 text-xs leading-relaxed text-slate-500 line-clamp-2">
          {product.specs}
        </p>

        <div className="mt-auto pt-4 flex items-center justify-between gap-2 border-t border-slate-100">
          <div className="text-base font-bold text-slate-900 tabular-nums whitespace-nowrap">
            {formatOMR(product.price)}
          </div>

          <div className="flex items-center gap-1.5">
            <a
              href={buildWhatsAppUrl(
                `السلام عليكم مركز التقنية الحديثة - صلالة، أود الاستفسار عن: ${product.name} (${formatOMR(product.price)})`,
              )}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`استفسار واتساب عن ${product.name}`}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 transition-colors"
            >
              <MessageCircle className="h-4 w-4" />
            </a>
            <button
              type="button"
              disabled={unavailable}
              onClick={() => onAddToCart(product)}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-l from-sky-600 to-cyan-600 px-3.5 text-xs font-semibold text-white hover:from-sky-700 hover:to-cyan-700 shadow-xs shadow-sky-600/20 disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-500 disabled:shadow-none transition-all whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              {unavailable ? 'نفدت الكمية' : 'أضف للسلة'}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
};
