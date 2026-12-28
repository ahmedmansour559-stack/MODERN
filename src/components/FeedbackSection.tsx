import React, { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Heart,
  MessageSquarePlus,
  Send,
  Star,
  ThumbsUp,
  X,
} from 'lucide-react';
import { SHOP_INFO } from '../data/catalog';
import { useLang } from '../lib/i18n';

interface FeedbackSectionProps {
  defaultName?: string;
  defaultPhone?: string;
  onSubmitFeedback: (data: {
    customerName: string;
    customerPhone: string;
    kind: 'review' | 'complaint' | 'suggestion';
    rating: number;
    message: string;
  }) => Promise<void>;
}

export const FeedbackSection: React.FC<FeedbackSectionProps> = ({
  defaultName = '',
  defaultPhone = '',
  onSubmitFeedback,
}) => {
  const { t } = useLang();
  const [name, setName] = useState(defaultName);
  const [phone, setPhone] = useState(defaultPhone);
  const [kind, setKind] = useState<'review' | 'complaint' | 'suggestion'>('review');
  const [rating, setRating] = useState(5);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sentDone, setSentDone] = useState(false);

  const [socialModal, setSocialModal] = useState<'facebook' | 'instagram' | null>(null);
  const [likedPages, setLikedPages] = useState<{ facebook: boolean; instagram: boolean }>({
    facebook: false,
    instagram: false,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !message.trim()) return;
    setSending(true);
    try {
      await onSubmitFeedback({
        customerName: name.trim().slice(0, 100),
        customerPhone: phone.trim().slice(0, 24) || 'غير محدد',
        kind,
        rating,
        message: message.trim().slice(0, 600),
      });
      setMessage('');
      setSentDone(true);
      setTimeout(() => setSentDone(false), 5000);
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Direct Customer Opinion, Complaints & Contact */}
        <div className="lg:col-span-7 rounded-3xl border border-sky-100 bg-white p-6 shadow-sm space-y-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <MessageSquarePlus className="h-5 w-5 text-sky-600" />
              {t('رأيك يهمنا — الشكاوى والمقترحات والتواصل معنا', 'Feedback, Complaints & Contact Us')}
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              {t(
                'تصل رسالتك أو تقييمك مباشرة إلى مركز التقنية الحديثة مع تنبيه فوري لخدمتك بأفضل جودة.',
                'Your review or complaint goes directly to Modern Technology Center with an instant alert.',
              )}
            </p>
          </div>

          {sentDone && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs font-semibold text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              {t(
                'شكراً لتواصلك! تم استلام رسالتك وسيتم الرد عليك في أقرب وقت.',
                'Thank you! Your message has been received and we will respond shortly.',
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder={t('الاسم الكامل *', 'Full Name *')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm min-h-[44px]"
              />
              <input
                type="tel"
                placeholder={t('رقم الهاتف (للتواصل والرد)', 'Phone Number')}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm min-h-[44px]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['review', t('تقييم ورأي', 'Review')],
                    ['complaint', t('شكوى', 'Complaint')],
                    ['suggestion', t('مقترح تطوير', 'Suggestion')],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setKind(val)}
                    className={`rounded-xl px-3.5 py-2 text-xs font-bold border transition-colors ${
                      kind === val
                        ? val === 'complaint'
                          ? 'bg-rose-600 text-white border-rose-600'
                          : 'bg-sky-600 text-white border-sky-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    aria-label={`${star} stars`}
                    className="p-1"
                  >
                    <Star
                      className={`h-5 w-5 ${
                        star <= rating
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-slate-300'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>

            <textarea
              rows={3}
              required
              placeholder={t(
                'اكتب رأيك أو شكواك أو استفسارك هنا...',
                'Write your feedback, complaint, or message here...',
              )}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm"
            />

            <button
              type="submit"
              disabled={sending}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-sky-700 disabled:opacity-60 min-h-[44px]"
            >
              <Send className="h-4 w-4" />
              {sending ? t('جارٍ الإرسال...', 'Sending...') : t('إرسال الآن', 'Send Now')}
            </button>
          </form>
        </div>

        {/* Social Media Pages — Facebook & Instagram with Follow/Like */}
        <div className="lg:col-span-5 rounded-3xl border border-sky-100 bg-gradient-to-br from-slate-900 via-sky-950 to-indigo-950 text-white p-6 shadow-sm flex flex-col justify-between gap-5">
          <div className="space-y-2">
            <h3 className="text-lg font-bold">
              {t('تابع صفحات مركز التقنية الحديثة', 'Follow Modern Technology Center')}
            </h3>
            <p className="text-xs text-sky-200 leading-relaxed">
              {t(
                'اضغط على صفحة فيسبوك أو إنستغرام لمتابعة أحدث العروض والأجهزة وخدمات الصيانة في صلالة.',
                'Tap Facebook or Instagram to follow & like our latest offers and services in Salalah.',
              )}
            </p>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => setSocialModal('facebook')}
              className="w-full rounded-2xl bg-[#1877F2] hover:bg-[#1668d3] px-4 py-3.5 flex items-center justify-between gap-3 transition-all shadow-sm"
            >
              <div className="flex items-center gap-3 text-start">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 font-extrabold text-lg">
                  f
                </span>
                <div>
                  <p className="text-sm font-bold">{SHOP_INFO.name}</p>
                  <p className="text-[11px] text-blue-100">
                    {likedPages.facebook
                      ? t('تم تسجيل إعجابك ومتابعتك ✓', 'Liked & Followed ✓')
                      : t('صفحة فيسبوك الرسمية — اضغط للإعجاب والمتابعة', 'Official Facebook Page — Like & Follow')}
                  </p>
                </div>
              </div>
              <ThumbsUp className="h-5 w-5 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => setSocialModal('instagram')}
              className="w-full rounded-2xl bg-gradient-to-l from-[#833AB4] via-[#E1306C] to-[#F77737] hover:opacity-95 px-4 py-3.5 flex items-center justify-between gap-3 transition-all shadow-sm"
            >
              <div className="flex items-center gap-3 text-start">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 font-extrabold text-sm">
                  IG
                </span>
                <div>
                  <p className="text-sm font-bold">{SHOP_INFO.name}</p>
                  <p className="text-[11px] text-pink-100">
                    {likedPages.instagram
                      ? t('تمت المتابعة ✓', 'Following ✓')
                      : t('حساب إنستغرام الرسمي — اضغط للمتابعة', 'Official Instagram — Follow')}
                  </p>
                </div>
              </div>
              <Heart className="h-5 w-5 shrink-0" />
            </button>
          </div>

          <div className="rounded-2xl bg-white/10 border border-white/15 p-3.5 text-xs space-y-1 text-sky-100">
            <p className="font-bold text-white">{SHOP_INFO.addressAr}</p>
            <p dir="ltr" className="font-mono text-sky-200">
              {SHOP_INFO.phonesLine}
            </p>
            <p dir="ltr" className="text-sky-200/90">
              {SHOP_INFO.email}
            </p>
          </div>
        </div>
      </div>

      {/* Follow / Like Interactive Prompt Modal */}
      {socialModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          onClick={() => setSocialModal(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl space-y-4 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSocialModal(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div
              className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-white ${
                socialModal === 'facebook'
                  ? 'bg-[#1877F2]'
                  : 'bg-gradient-to-tr from-[#F77737] via-[#E1306C] to-[#833AB4]'
              }`}
            >
              {socialModal === 'facebook' ? (
                <ThumbsUp className="h-7 w-7" />
              ) : (
                <Heart className="h-7 w-7" />
              )}
            </div>
            <div>
              <h4 className="text-base font-bold text-slate-900">
                {socialModal === 'facebook'
                  ? t('إعجاب ومتابعة صفحة مركز التقنية الحديثة', 'Like & Follow Modern Technology Center')
                  : t('متابعة مركز التقنية الحديثة على إنستغرام', 'Follow Modern Technology Center on Instagram')}
              </h4>
              <p className="mt-1 text-xs text-slate-500">
                {t(
                  'اضغط الزر أدناه لتسجيل إعجابك وفتح الصفحة الرسمية مباشرة لمتابعة عروض صلالة.',
                  'Click below to like & open our official page directly.',
                )}
              </p>
            </div>
            <a
              href={socialModal === 'facebook' ? SHOP_INFO.facebookUrl : SHOP_INFO.instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                setLikedPages((prev) => ({ ...prev, [socialModal]: true }));
                setSocialModal(null);
              }}
              className={`w-full inline-flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white shadow-sm ${
                socialModal === 'facebook'
                  ? 'bg-[#1877F2] hover:bg-[#1668d3]'
                  : 'bg-gradient-to-l from-[#833AB4] via-[#E1306C] to-[#F77737]'
              }`}
            >
              {socialModal === 'facebook'
                ? t('إعجاب ومتابعة الصفحة الآن', 'Like & Follow Now')
                : t('متابعة الحساب الآن', 'Follow Account Now')}
              <ExternalLink className="h-4 w-4" />
            </a>
          </div>
        </div>
      )}
    </section>
  );
};
