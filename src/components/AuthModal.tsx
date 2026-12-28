import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  FIREBASE_AUTH_PROVIDERS_URL,
  FIREBASE_AUTH_SETTINGS_URL,
  getAuthErrorMessage,
  isInAppBrowser,
  isMobileDevice,
  PENDING_DASHBOARD_REDIRECT_KEY,
  registerWithEmail,
  resetUserPassword,
  signInWithEmail,
  signInWithGoogle,
  signInWithGoogleRedirect,
  usernameToEmail,
} from '../lib/firebase';
import { useLang } from '../lib/i18n';

interface AuthModalProps {
  open: boolean;
  purpose?: 'signin' | 'dashboard';
  onClose: () => void;
  onSuccess: (message: string, email?: string | null, uid?: string) => void;
}

function withTimeout<T>(promise: Promise<T>, ms = 15000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject({ code: 'auth/popup-blocked' });
    }, ms);
    promise
      .then((val) => {
        window.clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        window.clearTimeout(timer);
        reject(err);
      });
  });
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  purpose = 'signin',
  onClose,
  onSuccess,
}) => {
  const { t } = useLang();
  const isDashboard = purpose === 'dashboard';
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorInfo, setErrorInfo] = useState<{
    title: string;
    detail: string;
    code?: string;
    domain?: string;
  } | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Reset form fields whenever the modal opens so previous credentials never linger
  useEffect(() => {
    if (open) {
      setMode('signin');
      setPassword('');
      if (purpose === 'dashboard') {
        setEmail('');
      }
      setErrorInfo(null);
      setInfoMessage(null);
    }
  }, [open, purpose]);

  if (!open) return null;

  const currentDomain = typeof window !== 'undefined' ? window.location.hostname : '';
  const currentUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const inApp = isInAppBrowser();

  const copyDomain = async () => {
    try {
      await navigator.clipboard.writeText(currentDomain);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      // ignore
    }
  };

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleGoogleRedirect = async () => {
    setErrorInfo(null);
    setInfoMessage(null);
    setLoading(true);
    try {
      try {
        sessionStorage.setItem(PENDING_DASHBOARD_REDIRECT_KEY, isDashboard ? '1' : '0');
      } catch {
        // ignore storage restrictions
      }
      await signInWithGoogleRedirect();
    } catch (err) {
      setErrorInfo(getAuthErrorMessage(err));
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setErrorInfo(null);
    setInfoMessage(null);
    if (inApp) {
      setErrorInfo({
        title: 'تم فتح التطبيق داخل متصفح داخلي (مثل واتساب)',
        detail:
          'Google تمنع تسجيل الدخول داخل المتصفحات المدمجة. انسخ الرابط وافتحه في Safari (آيفون) أو Chrome (أندرويد)، أو سجّل الدخول باسم المستخدم وكلمة المرور أدناه.',
      });
      return;
    }
    setLoading(true);
    try {
      // Do not impose an artificial short timeout on Google sign-in, especially on mobile account pickers
      const cred = await signInWithGoogle();
      onSuccess(
        t('تم تسجيل الدخول بحساب Google بنجاح', 'Signed in with Google successfully'),
        cred.user.email,
        cred.user.uid,
      );
      onClose();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        isMobileDevice() &&
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
      ) {
        await handleGoogleRedirect();
        return;
      }
      setErrorInfo(getAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorInfo(null);
    setInfoMessage(null);
    setLoading(true);
    try {
      if (mode === 'signin') {
        const resolvedEmail = usernameToEmail(email);
        const cred = await withTimeout(signInWithEmail(resolvedEmail || email, password), 15000);
        if (!cred.user.emailVerified && !resolvedEmail.endsWith('@mtc-salalah.com')) {
          onSuccess(
            t(
              'تم الدخول — يرجى تفعيل بريدك الإلكتروني لفتح كل المميزات',
              'Signed in — please verify your email to unlock all features',
            ),
            cred.user.email,
            cred.user.uid,
          );
        } else {
          onSuccess(
            t('تم تسجيل الدخول بنجاح', 'Signed in successfully'),
            cred.user.email,
            cred.user.uid,
          );
        }
        onClose();
      } else if (mode === 'signup') {
        if (name.trim().length < 2) {
          setErrorInfo({
            title: 'الاسم مطلوب',
            detail: 'يرجى كتابة اسمك الكامل لإنشاء الحساب.',
          });
          setLoading(false);
          return;
        }
        const cred = await withTimeout(registerWithEmail(name, email, password), 15000);
        setInfoMessage(
          'تم إنشاء الحساب بنجاح وإرسال رابط تفعيل إلى بريدك الإلكتروني. افتح الرسالة واضغط رابط التفعيل ثم أكمل الاستخدام.',
        );
        onSuccess('تم إنشاء حسابك وإرسال رسالة التفعيل', cred.user.email, cred.user.uid);
      } else {
        await withTimeout(resetUserPassword(usernameToEmail(email) || email), 15000);
        setInfoMessage('تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني.');
      }
    } catch (err) {
      setErrorInfo(getAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-l from-sky-50 via-cyan-50/70 to-indigo-50/60 px-6 py-5 border-b border-slate-100 flex items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700">
              <ShieldCheck className="h-4 w-4" />
              {isDashboard
                ? t('التحقق من صلاحيات المستخدم', 'Staff Role Verification')
                : t('دخول آمن — مركز التقنية الحديثة', 'Secure Sign In — Modern Technology Center')}
            </div>
            <h2 className="mt-1 text-lg font-bold text-slate-900">
              {isDashboard
                ? mode === 'reset'
                  ? t('استعادة كلمة المرور', 'Reset Password')
                  : t('دخول لوحة التحكم', 'Dashboard Login')
                : mode === 'signin'
                  ? t('تسجيل الدخول إلى حسابك', 'Sign In to Your Account')
                  : mode === 'signup'
                    ? t('إنشاء حساب عميل جديد', 'Create Customer Account')
                    : t('استعادة كلمة المرور', 'Reset Password')}
            </h2>
            {isDashboard && mode === 'signin' && (
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                {t(
                  'أدخل اسم المستخدم وكلمة المرور لفتح الصلاحيات المخصّصة لنوع حسابك.',
                  'Enter your username and password to open the permissions for your role.',
                )}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label={t('إغلاق', 'Close')}
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-white/80 shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {inApp && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-2">
              <p className="font-bold">لأفضل تجربة على آيفون وأندرويد</p>
              <p className="leading-relaxed">
                أنت تتصفح داخل تطبيق آخر (مثل واتساب). افتح الرابط في Safari أو Chrome لتسجيل الدخول بسلاسة.
              </p>
              <button
                type="button"
                onClick={copyUrl}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-amber-300 px-3 py-1.5 font-medium text-amber-900"
              >
                <Copy className="h-3.5 w-3.5" />
                {copiedUrl ? 'تم نسخ الرابط!' : 'نسخ رابط التطبيق'}
              </button>
            </div>
          )}

          {/* Mode Tabs — hidden in Dashboard Login mode so only Username/Password sign-in is shown */}
          {!isDashboard && mode !== 'reset' && (
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setErrorInfo(null);
                  setInfoMessage(null);
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition-colors min-h-[38px] ${
                  mode === 'signin'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t('تسجيل الدخول', 'Sign In')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setErrorInfo(null);
                  setInfoMessage(null);
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition-colors min-h-[38px] ${
                  mode === 'signup'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t('حساب جديد', 'New Account')}
              </button>
            </div>
          )}

          {errorInfo && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900 space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-rose-600 mt-0.5 shrink-0" />
                <div>
                  <p className="font-bold">{errorInfo.title}</p>
                  <p className="mt-1 leading-relaxed text-rose-800">{errorInfo.detail}</p>
                </div>
              </div>
              {errorInfo.domain && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={copyDomain}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-rose-200 px-3 py-1.5 font-mono text-[11px] font-medium text-rose-800 hover:bg-rose-100"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copiedDomain ? 'تم نسخ النطاق!' : `نسخ النطاق: ${errorInfo.domain}`}
                  </button>
                  <a
                    href={FIREBASE_AUTH_SETTINGS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    فتح إعدادات النطاقات في Firebase
                  </a>
                </div>
              )}
              {errorInfo.code === 'auth/operation-not-allowed' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleGoogle}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-700"
                  >
                    الدخول بحساب Google الآن
                  </button>
                  <a
                    href={FIREBASE_AUTH_PROVIDERS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    تفعيل Email/Password في Firebase Console
                  </a>
                </div>
              )}
              {(errorInfo.code === 'auth/popup-blocked' ||
                errorInfo.code === 'auth/popup-closed-by-user' ||
                errorInfo.code === 'auth/cancelled-popup-request') && (
                <button
                  type="button"
                  onClick={handleGoogleRedirect}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-700"
                >
                  المتابعة بحساب Google عبر إعادة التوجيه (مناسب للجوال)
                </button>
              )}
            </div>
          )}

          {infoMessage && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" />
              <p className="leading-relaxed">{infoMessage}</p>
            </div>
          )}

          {/* Primary Google Sign-In — works immediately for Admin, Staff (Gmail), and Customers */}
          {mode !== 'reset' && (
            <>
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogle}
                className="w-full inline-flex items-center justify-center gap-3 rounded-xl border-2 border-sky-200 bg-sky-50/50 px-4 py-3 text-sm font-bold text-slate-900 hover:bg-sky-50 hover:border-sky-400 transition-all shadow-xs min-h-[48px] disabled:opacity-60"
              >
                <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                {isDashboard
                  ? t('الدخول السريع بحساب Google (للمدير والموظفين)', 'Quick Sign In with Google (Admin & Staff)')
                  : t('المتابعة بحساب Google (موصى به)', 'Continue with Google (Recommended)')}
              </button>

              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-slate-200" />
                <span className="mx-3 shrink-0 text-xs text-slate-400">
                  {t('أو باسم المستخدم وكلمة المرور', 'Or with username & password')}
                </span>
                <div className="flex-grow border-t border-slate-200" />
              </div>
            </>
          )}

          {/* Username / Email & Password form */}
          <form onSubmit={handleEmailSubmit} className="space-y-3">
            {mode === 'signup' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  الاسم الكامل
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: أحمد منصور"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:bg-white min-h-[44px]"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                {mode === 'signin'
                  ? t('اسم المستخدم أو البريد الإلكتروني', 'Username or Email')
                  : t('البريد الإلكتروني', 'Email Address')}
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type={mode === 'signin' ? 'text' : 'email'}
                  required
                  autoFocus={isDashboard}
                  autoComplete="username"
                  maxLength={160}
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={
                    mode === 'signin'
                      ? t('ali أو tech1 أو name@example.com', 'ali, tech1, or name@example.com')
                      : 'name@example.com'
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-3.5 py-2.5 text-sm text-slate-900 text-end focus:border-sky-500 focus:bg-white min-h-[44px]"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {t('كلمة المرور', 'Password')}
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="password"
                    required
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    minLength={6}
                    dir="ltr"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-3.5 py-2.5 text-sm text-slate-900 text-end focus:border-sky-500 focus:bg-white min-h-[44px]"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-sky-600 to-cyan-600 py-3 text-sm font-semibold text-white hover:from-sky-700 hover:to-cyan-700 shadow-sm shadow-sky-600/20 transition-all min-h-[48px] disabled:opacity-60"
            >
              {loading ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : mode === 'signup' ? (
                <UserPlus className="h-4 w-4" />
              ) : isDashboard ? (
                <ShieldCheck className="h-4 w-4" />
              ) : (
                <Mail className="h-4 w-4" />
              )}
              {mode === 'signin'
                ? isDashboard
                  ? t('دخول إلى لوحة التحكم', 'Sign In to Dashboard')
                  : t('دخول باسم المستخدم / البريد', 'Sign In with Username / Email')
                : mode === 'signup'
                  ? t('إنشاء الحساب', 'Create Account')
                  : t('إرسال رابط إعادة التعيين', 'Send Reset Link')}
            </button>
          </form>

          <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
            {mode === 'signin' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('reset');
                  setErrorInfo(null);
                  setInfoMessage(null);
                }}
                className="font-medium text-sky-700 hover:underline"
              >
                نسيت كلمة المرور؟
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setErrorInfo(null);
                  setInfoMessage(null);
                }}
                className="font-medium text-sky-700 hover:underline"
              >
                العودة لتسجيل الدخول
              </button>
            )}
            <span className="font-mono text-[11px] text-slate-400 truncate max-w-[170px]">
              {currentDomain}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
