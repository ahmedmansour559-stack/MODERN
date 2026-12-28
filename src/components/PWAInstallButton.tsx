import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Monitor,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  Tablet,
  WifiOff,
  X,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { useLang } from '../lib/i18n';

type PlatformGuide = 'android' | 'ios' | 'tablet' | 'desktop' | null;

const InstallGuideModal: React.FC<{
  platform: PlatformGuide;
  onClose: () => void;
}> = ({ platform, onClose }) => {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);

  if (!platform) return null;

  const url = typeof window !== 'undefined' ? window.location.origin : '';

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              {platform === 'desktop' ? (
                <Monitor className="h-5 w-5 text-sky-600" />
              ) : platform === 'tablet' ? (
                <Tablet className="h-5 w-5 text-sky-600" />
              ) : (
                <Smartphone className="h-5 w-5 text-sky-600" />
              )}
              {platform === 'ios'
                ? t('تثبيت التطبيق على آيفون', 'Install on iPhone')
                : platform === 'tablet'
                  ? t('تثبيت التطبيق على التابلت (iPad / Android)', 'Install on Tablet (iPad / Android)')
                  : platform === 'desktop'
                    ? t('تثبيت التطبيق على الكمبيوتر (Windows / Mac)', 'Install on Desktop (Windows / Mac)')
                    : t('تثبيت التطبيق على أندرويد', 'Install on Android')}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {t(
                'يُثبّت مباشرة على شاشة جهازك بملء الشاشة وأيقونة مستقلة.',
                'Installs directly with a standalone icon and full-screen layout.',
              )}
            </p>
          </div>
          <button
            type="button"
            aria-label={t('إغلاق', 'Close')}
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {platform === 'ios' ? (
            <div className="rounded-2xl bg-sky-50/80 border border-sky-100 p-4 space-y-3">
              <ol className="space-y-3 text-sm text-slate-800 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-600 text-xs font-bold text-white">
                    1
                  </span>
                  <span>
                    {t('افتح الرابط في متصفح Safari (وليس داخل واتساب).', 'Open this link in Safari (not inside WhatsApp).')}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-600 text-xs font-bold text-white">
                    2
                  </span>
                  <span className="inline-flex flex-wrap items-center gap-1">
                    {t('اضغط زر المشاركة', 'Tap Share')} <Share className="h-4 w-4 text-sky-700" />{' '}
                    {t('أسفل الشاشة.', 'at the bottom.')}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-600 text-xs font-bold text-white">
                    3
                  </span>
                  <span className="inline-flex flex-wrap items-center gap-1">
                    {t('اختر إضافة إلى الصفحة الرئيسية', 'Select Add to Home Screen')}{' '}
                    <PlusSquare className="h-4 w-4 text-sky-700" />
                  </span>
                </li>
              </ol>
            </div>
          ) : platform === 'tablet' ? (
            <div className="rounded-2xl bg-purple-50/80 border border-purple-100 p-4 space-y-3">
              <ol className="space-y-3 text-sm text-slate-800 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-purple-600 text-xs font-bold text-white">
                    1
                  </span>
                  <span>
                    {t(
                      'على iPad: افتح الرابط في Safari واضغط زر المشاركة أعلى الشاشة ثم «إضافة إلى الصفحة الرئيسية».',
                      'On iPad: Open in Safari, tap Share at top right, then Add to Home Screen.',
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-purple-600 text-xs font-bold text-white">
                    2
                  </span>
                  <span>
                    {t(
                      'على تابلت Android (Samsung / Huawei): افتح الرابط في Chrome واضغط القائمة (⋮) ثم «تثبيت التطبيق».',
                      'On Android Tablet: Open in Chrome, tap menu (⋮), then Install App.',
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-purple-600 text-xs font-bold text-white">
                    3
                  </span>
                  <span>
                    {t(
                      'يعمل بوضع أفقي وعمودي بواجهة مريحة لشاشات التابلت واللمس.',
                      'Optimized for both landscape & portrait tablet displays.',
                    )}
                  </span>
                </li>
              </ol>
            </div>
          ) : platform === 'desktop' ? (
            <div className="rounded-2xl bg-indigo-50/80 border border-indigo-100 p-4 space-y-3">
              <ol className="space-y-3 text-sm text-slate-800 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                    1
                  </span>
                  <span>
                    {t(
                      'افتح رابط التطبيق المنشور في Google Chrome أو Microsoft Edge على Windows / Mac.',
                      'Open the published app link in Google Chrome or Microsoft Edge on Windows / Mac.',
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                    2
                  </span>
                  <span>
                    {t(
                      'اضغط أيقونة «تثبيت التطبيق» في طرف شريط العنوان بالأعلى ثم اضغط «تثبيت (Install)».',
                      'Click the Install App icon in the address bar and click Install.',
                    )}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                    3
                  </span>
                  <span>
                    {t(
                      'يعمل بملء عرض الشاشة الكاملة على ويندوز مع دعم النسخ الاحتياطي المحلي.',
                      'Runs full-width on Windows with local folder backup & restore.',
                    )}
                  </span>
                </li>
              </ol>
            </div>
          ) : (
            <div className="rounded-2xl bg-emerald-50/80 border border-emerald-100 p-4 space-y-3">
              <ol className="space-y-3 text-sm text-slate-800 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">
                    1
                  </span>
                  <span>{t('افتح الرابط في متصفح Google Chrome.', 'Open the link in Google Chrome.')}</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">
                    2
                  </span>
                  <span className="inline-flex flex-wrap items-center gap-1">
                    {t('اضغط القائمة', 'Tap menu')} <MoreVertical className="h-4 w-4 text-emerald-700" />{' '}
                    {t('أعلى المتصفح.', 'at the top.')}
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">
                    3
                  </span>
                  <span>
                    {t('اختر تثبيت التطبيق (Install app) أو الإضافة للشاشة الرئيسية.', 'Select Install app or Add to Home screen.')}
                  </span>
                </li>
              </ol>
            </div>
          )}

          <button
            type="button"
            onClick={copyLink}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 min-h-[42px]"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 text-emerald-600" />
                {t('تم نسخ رابط التطبيق', 'App link copied')}
              </>
            ) : (
              <>
                <Copy className="h-4 w-4 text-sky-600" />
                {t('نسخ رابط التطبيق', 'Copy app link')}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl bg-sky-600 py-3 text-sm font-semibold text-white hover:bg-sky-700 transition-colors min-h-[44px]"
          >
            {t('حسناً، فهمت', 'Got it')}
          </button>
        </div>
      </div>
    </div>
  );
};

export const AppDownloadButtons: React.FC<{ layout?: 'row' | 'strip' }> = ({
  layout = 'strip',
}) => {
  const { t } = useLang();
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [guide, setGuide] = useState<PlatformGuide>(null);

  if (isInstalled) return null;

  const handleInstallOrGuide = async (fallback: PlatformGuide) => {
    if (isInstallable) {
      const ok = await install();
      if (!ok) setGuide(fallback);
    } else {
      setGuide(fallback);
    }
  };

  if (layout === 'row') {
    return (
      <>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setGuide('ios')}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            {t('للآيفون', 'iPhone')}
          </button>
          <button
            type="button"
            onClick={() => handleInstallOrGuide('android')}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            {t('لأندرويد', 'Android')}
          </button>
          <button
            type="button"
            onClick={() => handleInstallOrGuide('tablet')}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-purple-600 px-3.5 text-xs font-semibold text-white hover:bg-purple-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Tablet className="h-3.5 w-3.5" />
            {t('نسخة التابلت', 'Tablet')}
          </button>
          <button
            type="button"
            onClick={() => handleInstallOrGuide('desktop')}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Monitor className="h-3.5 w-3.5" />
            {t('نسخة الكمبيوتر', 'Desktop')}
          </button>
        </div>
        <InstallGuideModal platform={guide} onClose={() => setGuide(null)} />
      </>
    );
  }

  return (
    <>
      <div className="rounded-3xl bg-white border border-sky-100 p-5 sm:p-6 shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Monitor className="h-5 w-5 text-sky-600" />
            {t('حمّل التطبيق على جوالك أو التابلت أو الكمبيوتر', 'Install on Phone, Tablet, or Desktop')}
          </h3>
          <p className="mt-1 text-xs text-slate-500 leading-relaxed">
            {t(
              'ثبّت تطبيق مركز التقنية الحديثة على آيفون، أندرويد، تابلت (iPad / Android) أو كمبيوتر Windows / Mac بملء الشاشة.',
              'Install Modern Technology Center on iPhone, Android, Tablet, or full-screen Windows / Mac desktop.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setGuide('ios')}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 transition-all hover:-translate-y-0.5 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            {t('للآيفون (iPhone)', 'iPhone')}
          </button>
          <button
            type="button"
            onClick={() => handleInstallOrGuide('android')}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 transition-all hover:-translate-y-0.5 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            {t('لأندرويد (Android)', 'Android')}
          </button>
          <button
            type="button"
            onClick={() => handleInstallOrGuide('tablet')}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-purple-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-purple-700 transition-all hover:-translate-y-0.5 whitespace-nowrap shrink-0"
          >
            <Tablet className="h-4 w-4" />
            {t('للتابلت (Tablet)', 'Tablet')}
          </button>
          <button
            type="button"
            onClick={() => handleInstallOrGuide('desktop')}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-indigo-700 transition-all hover:-translate-y-0.5 whitespace-nowrap shrink-0"
          >
            <Monitor className="h-4 w-4" />
            {t('للكمبيوتر (Windows / Mac)', 'Windows / Mac')}
          </button>
        </div>
      </div>

      <InstallGuideModal platform={guide} onClose={() => setGuide(null)} />
    </>
  );
};

export const PWAInstallButton: React.FC<{ variant?: 'compact' | 'banner' }> = ({
  variant = 'compact',
}) => {
  const { t } = useLang();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guide, setGuide] = useState<PlatformGuide>(null);

  if (isInstalled) return null;

  const isAndroid =
    typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);

  const label = isInstallable
    ? t('تثبيت التطبيق', 'Install App')
    : isIOS
      ? t('تثبيت للآيفون', 'Install iOS')
      : isAndroid
        ? t('تثبيت لأندرويد', 'Install Android')
        : t('نسخة الكمبيوتر / التابلت', 'Desktop / Tablet');

  return (
    <>
      <button
        type="button"
        onClick={
          isInstallable
            ? install
            : () => setGuide(isIOS ? 'ios' : isAndroid ? 'android' : 'desktop')
        }
        className={
          variant === 'banner'
            ? 'inline-flex items-center justify-center gap-2 rounded-xl bg-white border border-sky-200 px-4 py-2.5 text-sm font-semibold text-sky-700 hover:bg-sky-50 transition-colors whitespace-nowrap shrink-0 min-h-[44px]'
            : 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-white px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-50 transition-colors whitespace-nowrap shrink-0 min-h-[40px]'
        }
      >
        <Download className="h-4 w-4 text-sky-600" />
        {label}
      </button>
      <InstallGuideModal platform={guide} onClose={() => setGuide(null)} />
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const { t } = useLang();
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 lg:bottom-5 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg">
      <WifiOff className="h-4 w-4" />
      {t('لا يوجد اتصال بالإنترنت — يتم عرض البيانات المحفوظة', 'Offline — showing cached data')}
    </div>
  );
};
