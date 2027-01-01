import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  auth,
  getAuthErrorMessage,
  isInAppBrowser,
  isMobileDevice,
  isOwnerEmail,
  PENDING_DASHBOARD_REDIRECT_KEY,
  signInWithEmail,
  signInWithGoogle,
  signInWithGoogleRedirect,
  usernameToEmail,
} from '../lib/firebase';
import { SHOP_INFO } from '../data/catalog';
import { useLang } from '../lib/i18n';
import { type AuthPortalPurpose } from './AuthModal';

const LOGIN_GUARD_STORAGE_KEY = 'mtc_login_guard_v1';

interface LoginGuardState {
  fails: number;
  lockUntil: number;
}

function readLoginGuard(): LoginGuardState {
  try {
    const raw = localStorage.getItem(LOGIN_GUARD_STORAGE_KEY);
    if (!raw) return { fails: 0, lockUntil: 0 };
    const parsed = JSON.parse(raw) as Partial<LoginGuardState>;
    return {
      fails: Math.max(0, Number(parsed.fails) || 0),
      lockUntil: Math.max(0, Number(parsed.lockUntil) || 0),
    };
  } catch {
    return { fails: 0, lockUntil: 0 };
  }
}

function writeLoginGuard(state: LoginGuardState): void {
  try {
    localStorage.setItem(LOGIN_GUARD_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

interface LoginHomeScreenProps {
  isLocalMode: boolean;
  authReady: boolean;
  onOfflineLocalLogin?: (
    email: string,
    password: string,
    portal: 'owner' | 'staff',
  ) => Promise<{ ok: boolean; message?: string }>;
  onSuccess: (
    message: string,
    email?: string | null,
    uid?: string,
    portal?: AuthPortalPurpose,
  ) => void;
}

function withTimeout<T>(promise: Promise<T>, ms = 15000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject({ code: 'auth/network-request-failed' });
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

export const LoginHomeScreen: React.FC<LoginHomeScreenProps> = ({
  isLocalMode,
  authReady,
  onOfflineLocalLogin,
  onSuccess,
}) => {
  const { t } = useLang();
  const [portal, setPortal] = useState<'owner' | 'staff'>('owner');
  const [ownerEmail, setOwnerEmail] = useState<string>('');
  const [staffUsername, setStaffUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [guard, setGuard] = useState<LoginGuardState>(() => readLoginGuard());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const isLocked = guard.lockUntil > nowMs;
  const remainingSec = isLocked ? Math.ceil((guard.lockUntil - nowMs) / 1000) : 0;

  useEffect(() => {
    // Purge legacy stored owner email / auto-pin shortcuts for stricter security
    try {
      localStorage.removeItem('mtc_last_owner_email');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!isLocked) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isLocked]);

  const recordFailedAttempt = () => {
    const nextFails = guard.fails + 1;
    let lockUntil = guard.lockUntil;
    if (nextFails >= 10) {
      lockUntil = Date.now() + 15 * 60 * 1000;
    } else if (nextFails >= 5) {
      lockUntil = Date.now() + 5 * 60 * 1000;
    }
    const next = { fails: nextFails, lockUntil };
    setGuard(next);
    setNowMs(Date.now());
    writeLoginGuard(next);
  };

  const resetLoginGuard = () => {
    const clean = { fails: 0, lockUntil: 0 };
    setGuard(clean);
    writeLoginGuard(clean);
  };

  const inApp = isInAppBrowser();

  const saveLocalCredentialHint = (
    uid: string,
    emailVal: string,
    usernameVal: string,
    displayName: string,
    rawPwd: string,
  ) => {
    if (!isLocalMode || rawPwd.length < 6) return;
    try {
      sessionStorage.setItem('mtc_pending_local_pass', rawPwd);
    } catch {
      // ignore
    }
    void (auth.currentUser ? auth.currentUser.getIdToken().catch(() => '') : Promise.resolve(''))
      .then((idToken: string) =>
        fetch(`${window.location.origin}/api/local/save-local-credential`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          },
          body: JSON.stringify({
            uid,
            email: emailVal,
            username: usernameVal,
            displayName,
            password: rawPwd,
          }),
        }),
      )
      .catch(() => {});
  };

  const handleGoogleOwner = async () => {
    setErrorMsg(null);
    if (isLocked) {
      setErrorMsg(`تم قفل تسجيل الدخول مؤقتاً للحماية — انتظر ${remainingSec} ثانية.`);
      return;
    }
    if (inApp) {
      setErrorMsg('افتح الرابط في Chrome أو Safari للدخول عبر Google، أو أدخل بياناتك مباشرة.');
      return;
    }
    setLoading(true);
    try {
      const cred = await signInWithGoogle();
      if (!isOwnerEmail(cred.user.email)) {
        recordFailedAttempt();
        setErrorMsg('بيانات الدخول غير مصرح بها لهذه البوابة.');
        return;
      }
      resetLoginGuard();
      onSuccess(
        t('تم تسجيل الدخول بحساب المالك بنجاح', 'Owner signed in successfully'),
        cred.user.email,
        cred.user.uid,
        'owner',
      );
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        isMobileDevice() &&
        (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          sessionStorage.setItem(PENDING_DASHBOARD_REDIRECT_KEY, 'owner');
        } catch {
          // ignore
        }
        await signInWithGoogleRedirect();
        return;
      }
      const parsed = getAuthErrorMessage(err);
      setErrorMsg(parsed.detail || parsed.title);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (isLocked) {
      setErrorMsg(`تم تعليق المحاولات مؤقتاً للحماية — يرجى الانتظار ${remainingSec} ثانية.`);
      return;
    }

    const rawInput = portal === 'owner' ? ownerEmail.trim() : staffUsername.trim();
    const resolvedEmail = usernameToEmail(rawInput);

    if (!rawInput || !resolvedEmail) {
      setErrorMsg(
        portal === 'owner'
          ? 'يرجى إدخال البريد الإلكتروني وكلمة المرور.'
          : 'يرجى إدخال اسم المستخدم وكلمة المرور.',
      );
      return;
    }

    if (password.length < 6) {
      setErrorMsg('بيانات الدخول غير صحيحة.');
      return;
    }

    if (portal === 'owner' && !isOwnerEmail(resolvedEmail)) {
      recordFailedAttempt();
      setErrorMsg('بيانات الدخول غير صحيحة.');
      return;
    }

    if (portal === 'staff' && isOwnerEmail(resolvedEmail)) {
      recordFailedAttempt();
      setErrorMsg('بيانات الدخول غير صحيحة.');
      return;
    }

    setLoading(true);
    try {
      // Direct local offline login when offline on LAN server
      if (isLocalMode && onOfflineLocalLogin && typeof navigator !== 'undefined' && !navigator.onLine) {
        const localRes = await onOfflineLocalLogin(resolvedEmail || rawInput, password, portal);
        if (localRes.ok) {
          resetLoginGuard();
          setPassword('');
          return;
        }
        recordFailedAttempt();
        setErrorMsg(localRes.message || 'بيانات الدخول غير صحيحة.');
        return;
      }

      let cred;
      const primaryTarget = resolvedEmail || rawInput;
      try {
        cred = await withTimeout(signInWithEmail(primaryTarget, password), 12000);
      } catch (firstErr) {
        const firstCode = (firstErr as { code?: string })?.code || '';
        const isNetErr =
          firstCode === 'auth/network-request-failed' ||
          firstCode === 'auth/popup-blocked' ||
          (typeof navigator !== 'undefined' && !navigator.onLine);

        if (isNetErr && isLocalMode && onOfflineLocalLogin) {
          const localRes = await onOfflineLocalLogin(primaryTarget, password, portal);
          if (localRes.ok) {
            resetLoginGuard();
            setPassword('');
            return;
          }
          recordFailedAttempt();
          setErrorMsg(localRes.message || 'بيانات الدخول غير صحيحة.');
          return;
        }
        throw firstErr;
      }

      resetLoginGuard();
      saveLocalCredentialHint(
        cred.user.uid,
        cred.user.email || primaryTarget,
        rawInput.includes('@') ? rawInput.split('@')[0] : rawInput,
        cred.user.displayName || rawInput,
        password,
      );
      setPassword('');

      onSuccess(
        portal === 'owner'
          ? t('تم التحقق من دخول المالك بنجاح', 'Owner signed in successfully')
          : t('جارٍ التحقق من صلاحيات المستخدم...', 'Verifying staff permissions...'),
        cred.user.email,
        cred.user.uid,
        portal,
      );
    } catch (err) {
      recordFailedAttempt();
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setErrorMsg('بيانات الدخول غير صحيحة — يرجى التحقق والمحاولة مجدداً.');
      } else if (code === 'auth/too-many-requests') {
        setErrorMsg('تم تعليق الدخول مؤقتاً بسبب كثرة المحاولات — انتظر قليلاً ثم أعد المحاولة.');
      } else {
        const parsed = getAuthErrorMessage(err);
        setErrorMsg(parsed.detail || parsed.title);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      dir="rtl"
      className={`min-h-screen flex flex-col items-center justify-center p-4 ${
        isLocalMode
          ? 'bg-gradient-to-b from-emerald-50 via-[#e8f5ee] to-slate-100'
          : 'bg-gradient-to-b from-sky-50 via-[#f4f8fd] to-slate-100'
      }`}
    >
      <div className="w-full max-w-md rounded-3xl border border-slate-200/90 bg-white shadow-2xl overflow-hidden">
        {/* Top Accent Strip */}
        <div
          className={`h-1.5 w-full ${
            isLocalMode
              ? 'bg-gradient-to-l from-emerald-600 to-teal-500'
              : 'bg-gradient-to-l from-sky-600 to-indigo-600'
          }`}
        />

        {/* Brand Header */}
        <div className="px-6 pt-6 pb-4 text-center space-y-2 border-b border-slate-100">
          <div className="flex items-center justify-center gap-2">
            <span
              className={`inline-flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-md ${
                isLocalMode ? 'bg-emerald-600' : 'bg-sky-700'
              }`}
            >
              <ShieldCheck className="h-6 w-6" />
            </span>
          </div>
          <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
            {SHOP_INFO.name}
          </h1>
          <div className="flex items-center justify-center gap-2">
            <span
              className={`inline-flex items-center rounded-full px-3 py-0.5 text-[11px] font-extrabold text-white ${
                isLocalMode ? 'bg-emerald-600' : 'bg-sky-600'
              }`}
            >
              {isLocalMode ? 'نسخة محلية' : 'نسخة سحابية'}
            </span>
            <span className="text-[11px] font-semibold text-slate-500">
              بوابة النظام والإدارة
            </span>
          </div>
        </div>

        {/* Owner vs Staff Switcher */}
        <div className="px-6 pt-5">
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setPortal('owner');
                setErrorMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-extrabold transition-all ${
                portal === 'owner'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="h-4 w-4 text-amber-600" />
              دخول المالك
            </button>
            <button
              type="button"
              onClick={() => {
                setPortal('staff');
                setErrorMsg(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-extrabold transition-all ${
                portal === 'staff'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserCheck className="h-4 w-4 text-indigo-600" />
              دخول مستخدم
            </button>
          </div>
        </div>

        {/* Login Form */}
        <div className="px-6 py-5 space-y-4">
          {!authReady && (
            <div className="flex items-center justify-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-600" />
              جارٍ التحقق من الجلسة...
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-800">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {isLocked && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-bold text-amber-900">
              <Lock className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                تم تفعيل قفل الحماية المؤقت بعد محاولات فاشلة متكررة — المتبقي{' '}
                <strong className="font-mono tabular-nums">
                  {Math.floor(remainingSec / 60)}:{String(remainingSec % 60).padStart(2, '0')}
                </strong>
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit} autoComplete="off" className="space-y-3.5">
            {portal === 'owner' ? (
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  البريد الإلكتروني للمالك
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-amber-600" />
                  <input
                    type="email"
                    required
                    autoFocus
                    dir="ltr"
                    spellCheck={false}
                    autoCapitalize="none"
                    autoComplete="username"
                    value={ownerEmail}
                    onChange={(e) => setOwnerEmail(e.target.value)}
                    placeholder="name@domain.com"
                    className="w-full rounded-xl border border-amber-200 bg-amber-50/30 pr-10 pl-3.5 py-2.5 text-sm font-semibold text-slate-900 text-end focus:border-amber-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  اسم المستخدم
                </label>
                <div className="relative">
                  <UserCheck className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-indigo-500" />
                  <input
                    type="text"
                    required
                    autoFocus
                    dir="ltr"
                    spellCheck={false}
                    autoCapitalize="none"
                    autoComplete="username"
                    value={staffUsername}
                    onChange={(e) => setStaffUsername(e.target.value)}
                    placeholder="username"
                    className="w-full rounded-xl border border-slate-300 bg-white pr-10 pl-3.5 py-2.5 text-sm font-semibold text-slate-900 text-end focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-700">
                  {portal === 'owner' ? 'كلمة مرور المالك' : 'كلمة المرور'}
                </label>
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                  <Lock className="h-3 w-3" />
                  تشفير وحماية ضد التخمين
                </span>
              </div>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  minLength={6}
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-300 bg-white pr-10 pl-10 py-2.5 text-sm text-slate-900 text-end focus:border-sky-500 focus:outline-none"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || isLocked}
              className={`w-full inline-flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-extrabold text-white shadow-sm transition-all min-h-[46px] disabled:opacity-60 ${
                portal === 'owner'
                  ? isLocalMode
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-slate-900 hover:bg-slate-800'
                  : 'bg-indigo-600 hover:bg-indigo-700'
              }`}
            >
              {loading ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : portal === 'owner' ? (
                <ShieldCheck className="h-4 w-4" />
              ) : (
                <UserCheck className="h-4 w-4" />
              )}
              <span>{portal === 'owner' ? 'دخول المالك' : 'دخول المستخدم'}</span>
            </button>
          </form>

          {portal === 'owner' && (
            <button
              type="button"
              disabled={loading || isLocked}
              onClick={handleGoogleOwner}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-all min-h-[42px] disabled:opacity-60"
            >
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
              <span>الدخول بحساب Google للمالك</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
