import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Building2,
  CheckCircle2,
  MapPin,
  MessageCircle,
  Phone,
  Wrench,
} from 'lucide-react';
import { DEVICE_TYPES, IMAGES, SALALAH_AREAS, SHOP_INFO } from '../data/catalog';
import { buildWhatsAppUrl, type CustomerLedger, type ServiceMode } from '../types';
import { MediaImage } from './MediaImage';
import { SearchableEntitySelect, type EntityOption } from './SearchableEntitySelect';

interface MaintenanceViewProps {
  user: User | null;
  defaultPhone?: string;
  submitting: boolean;
  customersLedger?: CustomerLedger[];
  onSignIn: () => void;
  onCreateTicket: (payload: {
    customerName: string;
    customerPhone: string;
    serviceMode: ServiceMode;
    deviceType: string;
    deviceBrand: string;
    issueSummary: string;
    area: string;
    address: string;
    preferredSlot: string;
  }) => Promise<string | null>;
  onGoToTracking: () => void;
}

export const MaintenanceView: React.FC<MaintenanceViewProps> = ({
  user,
  defaultPhone = '',
  submitting,
  customersLedger = [],
  onSignIn,
  onCreateTicket,
  onGoToTracking,
}) => {
  const customerOptions = useMemo<EntityOption[]>(
    () =>
      customersLedger.map((c) => ({
        id: c.id,
        label: c.name,
        sublabel: [c.phone, c.company].filter(Boolean).join(' · ') || undefined,
        searchText: `${c.phone || ''} ${c.company || ''} ${c.address || ''}`,
      })),
    [customersLedger],
  );

  const [serviceMode, setServiceMode] = useState<ServiceMode>('in_shop');
  const [customerName, setCustomerName] = useState(user?.displayName || '');
  const [customerPhone, setCustomerPhone] = useState(defaultPhone);
  const [deviceType, setDeviceType] = useState(DEVICE_TYPES[0]);
  const [deviceBrand, setDeviceBrand] = useState('');
  const [issueSummary, setIssueSummary] = useState('');
  const [area, setArea] = useState(SALALAH_AREAS[0]);
  const [address, setAddress] = useState('');
  const [preferredSlot, setPreferredSlot] = useState('اليوم — الفترة المسائية (5:00 - 9:00)');
  const [error, setError] = useState('');
  const [createdCode, setCreatedCode] = useState<string | null>(null);

  useEffect(() => {
    if (user?.displayName && !customerName) {
      setCustomerName(user.displayName);
    }
    if (defaultPhone && !customerPhone) {
      setCustomerPhone(defaultPhone);
    }
  }, [user?.displayName, defaultPhone]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!user) {
      onSignIn();
      return;
    }
    if (customerName.trim().length < 2) {
      setError('يرجى إدخال اسمك الكامل.');
      return;
    }
    if (customerPhone.trim().length < 7) {
      setError('يرجى إدخال رقم هاتف صحيح للتواصل.');
      return;
    }
    if (deviceBrand.trim().length < 1) {
      setError('يرجى تحديد الماركة أو الموديل (مثال: Dell Inspiron).');
      return;
    }
    if (issueSummary.trim().length < 4) {
      setError('يرجى كتابة وصف مختصر للمشكلة.');
      return;
    }
    if (serviceMode === 'on_site' && address.trim().length < 3) {
      setError('يرجى كتابة تفاصيل الموقع أو رقم المبنى للزيارة الميدانية.');
      return;
    }

    const code = await onCreateTicket({
      customerName: customerName.trim().slice(0, 100),
      customerPhone: customerPhone.trim().slice(0, 24),
      serviceMode,
      deviceType: deviceType.slice(0, 80),
      deviceBrand: deviceBrand.trim().slice(0, 80),
      issueSummary: issueSummary.trim().slice(0, 1000),
      area: serviceMode === 'on_site' ? area.slice(0, 120) : 'فرع المركز - صلالة',
      address: serviceMode === 'on_site' ? address.trim().slice(0, 250) : 'تسليم داخل المحل',
      preferredSlot: preferredSlot.slice(0, 100),
    });

    if (code) {
      setCreatedCode(code);
      setIssueSummary('');
      setAddress('');
    }
  };

  if (createdCode) {
    return (
      <section className="mx-auto max-w-2xl px-4 sm:px-6 py-10">
        <div className="rounded-3xl bg-white border border-slate-200 p-8 text-center shadow-sm">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-50 text-sky-600">
            <CheckCircle2 className="h-8 w-8" />
          </div>
          <h2 className="mt-4 text-2xl font-bold text-slate-900">
            تم استلام طلب الصيانة
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            رقم التذكرة للمتابعة والتواصل المباشر:
          </p>
          <p className="mt-2 font-mono text-2xl font-bold text-sky-700 tabular-nums">
            {createdCode}
          </p>
          <p className="mt-3 text-sm leading-relaxed text-slate-600">
            {serviceMode === 'on_site'
              ? 'سيتواصل معك الفني لتأكيد موعد الزيارة الميدانية في صلالة عبر المحادثة أو الهاتف.'
              : 'يمكنك إحضار الجهاز في أي وقت خلال ساعات العمل، وسيتابع معك فريقنا حالة الفحص وعرض السعر.'}
          </p>

          <div className="mt-6 flex flex-col sm:flex-row justify-center gap-3">
            <button
              type="button"
              onClick={onGoToTracking}
              className="rounded-xl bg-sky-600 px-6 py-3 text-sm font-medium text-white hover:bg-sky-700 min-h-[48px]"
            >
              متابعة التذكرة والمحادثة
            </button>
            <button
              type="button"
              onClick={() => setCreatedCode(null)}
              className="rounded-xl border border-slate-200 bg-white px-6 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[48px]"
            >
              حجز صيانة جديدة
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-10">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5 space-y-6">
          <div>
            <p className="text-xs font-medium text-sky-700">
              خدمات الصيانة والدعم الفني · صلالة
            </p>
            <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-tight">
              احجز صيانة داخل المحل أو زيارة فني لموقعك
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              فحص دقيق للأجهزة، تبديل الشاشات والبطاريات، ترقية SSD والرام، صيانة البرمجيات والشبكات، مع عرض سعر واضح قبل البدء بالإصلاح.
            </p>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="aspect-[4/3]">
              <MediaImage
                src={IMAGES.repairLab}
                alt="معمل الصيانة في مركز التقنية الحديثة صلالة"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="p-5 space-y-3 text-sm text-slate-700">
              <div className="flex items-start gap-3">
                <Wrench className="h-4 w-4 text-sky-600 mt-1 shrink-0" />
                <div>
                  <p className="font-semibold text-slate-900">صيانة داخل المركز</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    تشخيص أعطال اللوحات، الشاشات، التبريد، واستعادة البيانات.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 pt-2 border-t border-slate-100">
                <MapPin className="h-4 w-4 text-sky-600 mt-1 shrink-0" />
                <div>
                  <p className="font-semibold text-slate-900">زيارة موقع العميل في صلالة</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    للمنازل والمكاتب والشركات — إعداد أجهزة، طابعات، شبكات، وصيانة فورية.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-slate-100/80 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs text-slate-500">للحالات المستعجلة</p>
              <p className="text-sm font-bold text-slate-900 tabular-nums" dir="ltr">
                {SHOP_INFO.phoneFormatted}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <a
                href={SHOP_INFO.phoneHref}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white border border-slate-200 px-3.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                <Phone className="h-3.5 w-3.5 text-sky-600" />
                اتصال
              </a>
              <a
                href={buildWhatsAppUrl('السلام عليكم، أحتاج خدمة صيانة كمبيوتر عاجلة في صلالة.')}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-medium text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                واتساب
              </a>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="rounded-3xl bg-white border border-slate-200 p-5 sm:p-8 shadow-xs">
            <h2 className="text-lg font-bold text-slate-900">بيانات طلب الصيانة</h2>
            <p className="mt-1 text-xs text-slate-500">
              ستحصل على رقم تذكرة فوري لمتابعة حالة الإصلاح والتواصل مع الفني.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-5">
              <div>
                <label className="mb-2 block text-xs font-semibold text-slate-700">
                  مكان الخدمة
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setServiceMode('in_shop')}
                    className={`flex items-center gap-3 rounded-2xl border p-4 text-start transition-colors min-h-[68px] ${
                      serviceMode === 'in_shop'
                        ? 'border-sky-500 bg-sky-50/70 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Building2
                      className={`h-5 w-5 shrink-0 ${
                        serviceMode === 'in_shop' ? 'text-sky-600' : 'text-slate-400'
                      }`}
                    />
                    <div>
                      <p className="text-sm font-semibold">داخل المحل</p>
                      <p className="text-xs text-slate-500">تسليم الجهاز للمركز</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setServiceMode('on_site')}
                    className={`flex items-center gap-3 rounded-2xl border p-4 text-start transition-colors min-h-[68px] ${
                      serviceMode === 'on_site'
                        ? 'border-sky-500 bg-sky-50/70 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <MapPin
                      className={`h-5 w-5 shrink-0 ${
                        serviceMode === 'on_site' ? 'text-sky-600' : 'text-slate-400'
                      }`}
                    />
                    <div>
                      <p className="text-sm font-semibold">في موقع العميل</p>
                      <p className="text-xs text-slate-500">زيارة فني داخل صلالة</p>
                    </div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    الاسم الكامل
                  </label>
                  {customerOptions.length > 0 ? (
                    <SearchableEntitySelect
                      required
                      maxLength={100}
                      value={customerName}
                      onChange={setCustomerName}
                      options={customerOptions}
                      placeholder="اختر اسم العميل من القائمة أو اكتب اسماً جديداً"
                      inputClassName="bg-slate-50/50 py-2.5 min-h-[44px] focus:bg-white"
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
                      placeholder="الاسم الثلاثي أو اسم المكتب"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:bg-white min-h-[44px]"
                    />
                  )}
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    رقم التواصل
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={24}
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="99XXXXXX"
                    dir="ltr"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 text-end focus:border-sky-500 focus:bg-white min-h-[44px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    نوع الجهاز
                  </label>
                  <select
                    value={deviceType}
                    onChange={(e) => setDeviceType(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:bg-white min-h-[44px]"
                  >
                    {DEVICE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    الماركة / الموديل
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={deviceBrand}
                    onChange={(e) => setDeviceBrand(e.target.value)}
                    placeholder="مثال: HP ProBook / Lenovo"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:bg-white min-h-[44px]"
                  />
                </div>
              </div>

              {serviceMode === 'on_site' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      المنطقة في صلالة
                    </label>
                    <select
                      value={area}
                      onChange={(e) => setArea(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:bg-white min-h-[44px]"
                    >
                      {SALALAH_AREAS.map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700">
                      تفاصيل العنوان / أقرب معلم
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={250}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="رقم المبنى أو أقرب مسجد/محل"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:bg-white min-h-[44px]"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  الوقت المناسب
                </label>
                <select
                  value={preferredSlot}
                  onChange={(e) => setPreferredSlot(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:bg-white min-h-[44px]"
                >
                  <option>اليوم — الفترة الصباحية (9:00 - 1:00)</option>
                  <option>اليوم — الفترة المسائية (5:00 - 9:00)</option>
                  <option>غداً — الفترة الصباحية (9:00 - 1:00)</option>
                  <option>غداً — الفترة المسائية (5:00 - 9:00)</option>
                  <option>تحديد الوقت عبر المحادثة</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  وصف المشكلة
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={1000}
                  value={issueSummary}
                  onChange={(e) => setIssueSummary(e.target.value)}
                  placeholder="اشرح العطل باختصار (مثلاً: الجهاز لا يعمل، بطء شديد، كسر في الشاشة، إعداد طابعة وشبكة...)"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:bg-white"
                />
              </div>

              {error && <p className="text-xs font-medium text-rose-700">{error}</p>}

              <div className="flex flex-col sm:flex-row gap-3 pt-1">
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 rounded-xl bg-sky-600 py-3.5 px-6 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-60 transition-colors min-h-[48px]"
                >
                  {submitting
                    ? 'جاري إرسال الطلب...'
                    : user
                      ? 'إرسال طلب الصيانة'
                      : 'تسجيل الدخول وإرسال الطلب'}
                </button>
                <a
                  href={buildWhatsAppUrl(
                    `السلام عليكم مركز التقنية الحديثة، أرغب بحجز صيانة (${
                      serviceMode === 'on_site' ? 'زيارة في الموقع' : 'داخل المحل'
                    }) - الجهاز: ${deviceType} ${deviceBrand} - المشكلة: ${issueSummary}`,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white px-5 py-3.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50 min-h-[48px] whitespace-nowrap"
                >
                  <MessageCircle className="h-4 w-4" />
                  عبر واتساب
                </a>
              </div>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
};
