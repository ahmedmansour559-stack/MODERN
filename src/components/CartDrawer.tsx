import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  CheckCircle2,
  CreditCard,
  Landmark,
  MessageCircle,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { SALALAH_AREAS } from '../data/catalog';
import {
  buildWhatsAppUrl,
  formatOMR,
  type CartItem,
  type CustomerLedger,
  type DeliveryMethod,
} from '../types';
import { MediaImage } from './MediaImage';
import { SearchableEntitySelect, type EntityOption } from './SearchableEntitySelect';

export type CheckoutPaymentMethod = 'cod' | 'online_card' | 'bank_muscat' | 'oman_arab_bank';

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  user: User | null;
  defaultPhone?: string;
  submitting: boolean;
  customersLedger?: CustomerLedger[];
  onClose: () => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onSignIn: () => void;
  onCheckout: (payload: {
    customerName: string;
    customerPhone: string;
    deliveryMethod: DeliveryMethod;
    deliveryArea?: string;
    deliverySlot?: string;
    deliveryFee?: number;
    paymentMethod?: CheckoutPaymentMethod;
    paymentReference?: string;
    address: string;
    notes: string;
  }) => Promise<string | null>;
  onGoToTracking: () => void;
}

const DELIVERY_SLOTS = [
  'صباحاً (9:30 ص - 1:00 م)',
  'عصراً (4:30 م - 7:00 م)',
  'مساءً (7:00 م - 10:00 م)',
  'أقرب وقت متاح اليوم',
];

export const CartDrawer: React.FC<CartDrawerProps> = ({
  open,
  items,
  user,
  defaultPhone = '',
  submitting,
  customersLedger = [],
  onClose,
  onUpdateQty,
  onRemoveItem,
  onSignIn,
  onCheckout,
  onGoToTracking,
}) => {
  const customerOptions: EntityOption[] = customersLedger.map((c) => ({
    id: c.id,
    label: c.name,
    sublabel: [c.phone, c.company].filter(Boolean).join(' · ') || undefined,
    searchText: `${c.phone || ''} ${c.company || ''}`,
  }));
  const [customerName, setCustomerName] = useState(user?.displayName || '');
  const [customerPhone, setCustomerPhone] = useState(defaultPhone);
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('pickup');
  const [deliveryArea, setDeliveryArea] = useState(SALALAH_AREAS[0]);
  const [deliverySlot, setDeliverySlot] = useState(DELIVERY_SLOTS[3]);
  const [address, setAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<CheckoutPaymentMethod>('cod');
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [createdOrderCode, setCreatedOrderCode] = useState<string | null>(null);

  useEffect(() => {
    if (user?.displayName && !customerName) {
      setCustomerName(user.displayName);
    }
    if (defaultPhone && !customerPhone) {
      setCustomerPhone(defaultPhone);
    }
  }, [open, user?.displayName, defaultPhone]);

  if (!open) return null;

  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const deliveryFee = deliveryMethod === 'delivery' ? (subtotal >= 100 ? 0 : 2) : 0;
  const grandTotal = Number((subtotal + deliveryFee).toFixed(2));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanName = customerName.trim();
    const cleanPhone = customerPhone.trim();
    if (cleanName.length < 2) {
      setFormError('يرجى إدخال الاسم الكامل.');
      return;
    }
    if (cleanPhone.length < 7) {
      setFormError('يرجى إدخال رقم هاتف صحيح للتواصل.');
      return;
    }
    if (deliveryMethod === 'delivery' && address.trim().length < 4) {
      setFormError('يرجى كتابة تفاصيل العنوان للتوصيل داخل صلالة.');
      return;
    }

    const code = await onCheckout({
      customerName: cleanName.slice(0, 100),
      customerPhone: cleanPhone.slice(0, 24),
      deliveryMethod,
      deliveryArea: deliveryMethod === 'delivery' ? deliveryArea : 'المحل الرئيسي - صلالة',
      deliverySlot: deliveryMethod === 'delivery' ? deliverySlot : 'استلام مباشر',
      deliveryFee,
      paymentMethod,
      paymentReference: paymentReference.trim().slice(0, 80),
      address:
        deliveryMethod === 'delivery'
          ? `${deliveryArea} — ${address.trim()}`.slice(0, 250)
          : 'استلام من المحل - صلالة مقابل المدخل الرئيسي للولو القديم',
      notes: notes.trim().slice(0, 500),
    });

    if (code) {
      setCreatedOrderCode(code);
    }
  };

  const whatsappSummary = buildWhatsAppUrl(
    `السلام عليكم مركز التقنية الحديثة - صلالة، أرغب في طلب:\n${items
      .map((i) => `- ${i.name} × ${i.qty} (${formatOMR(i.price * i.qty)})`)
      .join('\n')}\nالإجمالي: ${formatOMR(grandTotal)}`,
  );

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="h-5 w-5 text-sky-600" />
            <h2 className="text-base font-bold text-slate-900">سلة المشتريات والدفع والتوصيل</h2>
          </div>
          <button
            type="button"
            aria-label="إغلاق السلة"
            onClick={() => {
              setCreatedOrderCode(null);
              onClose();
            }}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {createdOrderCode ? (
            <div className="rounded-2xl bg-sky-50 border border-sky-100 p-6 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-sky-600" />
              <h3 className="mt-3 text-lg font-bold text-slate-900">تم تسجيل طلبك بنجاح</h3>
              <p className="mt-1.5 text-sm text-slate-600">رقم الطلب الخاص بك:</p>
              <p className="mt-1 font-mono text-xl font-bold text-sky-700 tabular-nums">
                {createdOrderCode}
              </p>
              <div className="mt-5 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreatedOrderCode(null);
                    onClose();
                    onGoToTracking();
                  }}
                  className="w-full rounded-xl bg-sky-600 py-3 text-sm font-medium text-white hover:bg-sky-700 min-h-[44px]"
                >
                  متابعة الطلب والمحادثة
                </button>
                <a
                  href={buildWhatsAppUrl(
                    `السلام عليكم، قمت بتأكيد الطلب رقم ${createdOrderCode} في تطبيق مركز التقنية الحديثة.`,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white py-3 text-sm font-medium text-emerald-700 hover:bg-emerald-50 min-h-[44px]"
                >
                  <MessageCircle className="h-4 w-4" />
                  تأكيد سريع عبر واتساب
                </a>
              </div>
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center">
              <ShoppingBag className="mx-auto h-10 w-10 text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-700">السلة فارغة حالياً</p>
              <p className="mt-1 text-xs text-slate-500">
                تصفّح الأجهزة والقطع وأضف ما تحتاجه لتأكيد الطلب بسهولة.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <ul className="divide-y divide-slate-100">
                {items.map((item) => (
                  <li key={item.productId} className="flex gap-3 py-3.5 first:pt-0">
                    <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                      <MediaImage
                        src={item.imageUrl}
                        alt={item.name}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <p className="truncate text-sm font-semibold text-slate-900">{item.name}</p>
                      <p className="mt-0.5 text-xs font-medium text-sky-700 tabular-nums">
                        {formatOMR(item.price * item.qty)}
                      </p>
                      <div className="mt-2 flex items-center justify-between">
                        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.productId, 1)}
                            className="flex h-8 w-8 items-center justify-center rounded-md bg-white text-slate-700 hover:text-sky-700 shadow-xs"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-[24px] text-center text-xs font-semibold tabular-nums">
                            {item.qty}
                          </span>
                          <button
                            type="button"
                            onClick={() => onUpdateQty(item.productId, -1)}
                            className="flex h-8 w-8 items-center justify-center rounded-md bg-white text-slate-700 hover:text-sky-700 shadow-xs"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.productId)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>

              {/* Totals Breakdown */}
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>المجموع الفرعي</span>
                  <span className="tabular-nums font-semibold">{formatOMR(subtotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>رسوم التوصيل (مجاني للطلبات فوق 100 ر.ع.)</span>
                  <span className="tabular-nums font-semibold">
                    {deliveryFee === 0 ? 'مجاني' : formatOMR(deliveryFee)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                  <span>الإجمالي النهائي</span>
                  <span className="tabular-nums text-sky-700">{formatOMR(grandTotal)}</span>
                </div>
              </div>

              {!user ? (
                <div className="space-y-3 rounded-2xl bg-slate-50 border border-slate-200 p-4">
                  <p className="text-xs leading-relaxed text-slate-700">
                    سجّل دخولك لحفظ الطلب والدفع الإلكتروني ومتابعة التوصيل، أو أرسل الطلب عبر واتساب.
                  </p>
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="w-full rounded-xl bg-sky-600 py-3 text-sm font-medium text-white hover:bg-sky-700 min-h-[44px]"
                  >
                    تسجيل الدخول وإتمام الطلب
                  </button>
                  <a
                    href={whatsappSummary}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white py-3 text-sm font-medium text-emerald-700 hover:bg-emerald-50 min-h-[44px]"
                  >
                    <MessageCircle className="h-4 w-4" />
                    إرسال الطلب عبر واتساب (99500475)
                  </a>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-3.5">
                  {/* Delivery Method */}
                  <div>
                    <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700">
                      <Truck className="h-3.5 w-3.5 text-sky-600" />
                      تفاصيل الاستلام والتوصيل
                    </label>
                    <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                      <button
                        type="button"
                        onClick={() => setDeliveryMethod('pickup')}
                        className={`rounded-lg py-2 text-xs font-semibold transition-colors min-h-[40px] ${
                          deliveryMethod === 'pickup'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        استلام من المحل (مجاني)
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeliveryMethod('delivery')}
                        className={`rounded-lg py-2 text-xs font-semibold transition-colors min-h-[40px] ${
                          deliveryMethod === 'delivery'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        توصيل داخل صلالة
                      </button>
                    </div>
                  </div>

                  {deliveryMethod === 'delivery' && (
                    <div className="rounded-2xl border border-sky-200 bg-sky-50/40 p-3 space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={deliveryArea}
                          onChange={(e) => setDeliveryArea(e.target.value)}
                          className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold"
                        >
                          {SALALAH_AREAS.map((area) => (
                            <option key={area} value={area}>
                              المنطقة: {area}
                            </option>
                          ))}
                        </select>
                        <select
                          value={deliverySlot}
                          onChange={(e) => setDeliverySlot(e.target.value)}
                          className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold"
                        >
                          {DELIVERY_SLOTS.map((slot) => (
                            <option key={slot} value={slot}>
                              {slot}
                            </option>
                          ))}
                        </select>
                      </div>
                      <input
                        type="text"
                        required
                        maxLength={200}
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="تفاصيل العنوان (الشارع / رقم المنزل / أقرب معلم) *"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                    </div>
                  )}

                  {/* Electronic Payment Selector */}
                  <div className="space-y-2">
                    <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                      <CreditCard className="h-3.5 w-3.5 text-emerald-600" />
                      طريقة الدفع (إلكتروني / بنكي / نقدي)
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          ['cod', 'الدفع عند الاستلام'],
                          ['online_card', 'بطاقة / دفع إلكتروني'],
                          ['bank_muscat', 'تحويل بنك مسقط'],
                          ['oman_arab_bank', 'تحويل بنك عمان العربي'],
                        ] as const
                      ).map(([val, lbl]) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => setPaymentMethod(val)}
                          className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition-colors ${
                            paymentMethod === val
                              ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>

                    {paymentMethod !== 'cod' && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-2 text-xs">
                        <p className="font-semibold text-emerald-900 flex items-center gap-1.5">
                          <Landmark className="h-3.5 w-3.5" />
                          {paymentMethod === 'online_card'
                            ? 'دفع إلكتروني آمن (بطاقة خصم / ائتمان / رابط دفع)'
                            : paymentMethod === 'bank_muscat'
                              ? 'تحويل فوري إلى حساب بنك مسقط — مركز التقنية الحديثة'
                              : 'تحويل فوري إلى حساب بنك عمان العربي — مركز التقنية الحديثة'}
                        </p>
                        <input
                          type="text"
                          value={paymentReference}
                          onChange={(e) => setPaymentReference(e.target.value)}
                          placeholder="رقم مرجع التحويل / آخر 4 أرقام للبطاقة (اختياري)"
                          className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs"
                        />
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {customerOptions.length > 0 ? (
                      <SearchableEntitySelect
                        required
                        maxLength={100}
                        value={customerName}
                        onChange={setCustomerName}
                        options={customerOptions}
                        placeholder="اختر العميل *"
                        inputClassName="py-2.5 min-h-[44px]"
                        onSelectOption={(opt) => {
                          const found = customersLedger.find((c) => c.id === opt.id);
                          if (found) {
                            if (found.phone) setCustomerPhone(found.phone);
                            if (found.address) setAddress(found.address);
                          }
                        }}
                      />
                    ) : (
                      <input
                        type="text"
                        required
                        maxLength={100}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="الاسم الكامل *"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm min-h-[44px]"
                      />
                    )}
                    <input
                      type="tel"
                      required
                      maxLength={24}
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="99XXXXXX *"
                      dir="ltr"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-end min-h-[44px]"
                    />
                  </div>

                  <textarea
                    rows={2}
                    maxLength={500}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="ملاحظات إضافية (تجهيز النظام / تركيب قطعة...)"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm"
                  />

                  {formError && <p className="text-xs font-medium text-rose-700">{formError}</p>}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-xl bg-sky-600 py-3 text-sm font-bold text-white hover:bg-sky-700 disabled:opacity-60 transition-colors min-h-[48px]"
                  >
                    {submitting ? 'جاري تسجيل الطلب...' : `تأكيد الطلب (${formatOMR(grandTotal)})`}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
