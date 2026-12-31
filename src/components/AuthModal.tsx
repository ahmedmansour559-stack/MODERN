import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  Lock,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  FIREBASE_AUTH_PROVIDERS_URL,
  FIREBASE_AUTH_SETTINGS_URL,
  formatCustomerPhoneDisplay,
  getAuthErrorMessage,
  isInAppBrowser,
  isMobileDevice,
  isOwnerEmail,
  isValidCustomerPhone,
  OWNER_PRIMARY_EMAIL,
  PENDING_DASHBOARD_REDIRECT_KEY,
  registerWithEmail,
  registerWithPhone,
  resetUserPassword,
  signInWithEmail,
  signInWithGoogle,
  signInWithGoogleRedirect,
  signInWithPhone,
  usernameToEmail,
  verifyOwnerAndLinkPassword,
} from '../lib/firebase';
import { useLang } from '../lib/i18n';
import { buildWhatsAppUrl } from '../types';

export const OWNER_PINNED_DEVICE_KEY = 'mtc_pinned_owner_device_v1';

export type AuthPortalPurpose = 'customer' | 'staff' | 'owner';

interface AuthModalProps {
  open: boolean;
  purpose?: AuthPortalPurpose;
  onClose: () => void;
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
  purpose = 'customer',
  onClose,
  onOfflineLocalLogin,
  onSuccess,
}) => {
  const { t } = useLang();
  const isStaffPortal = purpose === 'staff';
  const isOwnerPortal = purpose === 'owner';
  const isCustomerPortal = purpose === 'customer';

  const [authChannel, setAuthChannel] = useState<'phone' | 'account'>(
    isCustomerPortal ? 'phone' : 'account',
  );
  const [phoneMode, setPhoneMode] = useState<'register' | 'login'>('login');
  const [phoneName, setPhoneName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [phonePin, setPhonePin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [offerWhatsAppAfterRegister, setOfferWhatsAppAfterRegister] = useState(false);
  const [registeredWhatsAppCard, setRegisteredWhatsAppCard] = useState<{
    name: string;
    phoneDisplay: string;
  } | null>(null);

  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pinOwnerDevice, setPinOwnerDevice] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(OWNER_PINNED_DEVICE_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [loading, setLoading] = useState(false);
  const [errorInfo, setErrorInfo] = useState<{
    title: string;
    detail: string;
    code?: string;
    domain?: string;
    channel?: 'phone' | 'account';
  } | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Reset form fields whenever the modal opens or portal switches so credentials never linger
  useEffect(() => {
    if (open) {
      setAuthChannel(purpose === 'customer' ? 'phone' : 'account');
      setPhoneMode('login');
      setPhonePin('');
      setShowPin(false);
      setShowPassword(false);
      setOfferWhatsAppAfterRegister(false);
      setRegisteredWhatsAppCard(null);
      setMode('signin');
      setPassword('');
      if (purpose === 'owner') {
        setEmail(OWNER_PRIMARY_EMAIL);
      } else {
        setEmail('');
      }
      setErrorInfo(null);
      setInfoMessage(null);
    }
  }, [open, purpose]);

  if (!open) return null;

  const currentDomain = typeof window !== 'undefined' ? window.location.hostname : '';
  const currentUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const isLocalLanHost =
    currentDomain === 'localhost' ||
    currentDomain === '127.0.0.1' ||
    currentDomain.endsWith('.local') ||
    /^192\.168\./.test(currentDomain) ||
    /^10\./.test(currentDomain) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(currentDomain);
  const inApp = isInAppBrowser();
  const normalizedPhonePreview = isValidCustomerPhone(phoneNumber)
    ? formatCustomerPhoneDisplay(phoneNumber)
    : '';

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

  const applyOwnerPinPreference = () => {
    if (!isOwnerPortal) return;
    try {
      if (pinOwnerDevice) {
        localStorage.setItem(OWNER_PINNED_DEVICE_KEY, '1');
      } else {
        localStorage.removeItem(OWNER_PINNED_DEVICE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  };

  const handleGoogleRedirect = async () => {
    setErrorInfo(null);
    setInfoMessage(null);
    setLoading(true);
    try {
      applyOwnerPinPreference();
      try {
        sessionStorage.setItem(
          PENDING_DASHBOARD_REDIRECT_KEY,
          isOwnerPortal ? 'owner' : 'customer',
        );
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
        detail: isOwnerPortal
          ? 'Google تمنع تسجيل الدخول داخل المتصفحات المدمجة. أدخل بريد المالك وكلمة المرور أعلاه، أو افتح الرابط في Safari / Chrome.'
          : 'Google تمنع تسجيل الدخول داخل المتصفحات المدمجة. يمكنك التسجيل فوراً برقم الهاتف، أو فتح الرابط في Safari / Chrome.',
      });
      return;
    }
    setLoading(true);
    try {
      const cred = await signInWithGoogle();
      if (isOwnerPortal) applyOwnerPinPreference();
      onSuccess(
        t('تم تسجيل الدخول بحساب Google بنجاح', 'Signed in with Google successfully'),
        cred.user.email,
        cred.user.uid,
        purpose,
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

  const handleActivateOwnerPassword = async () => {
    setErrorInfo(null);
    setInfoMessage(null);
    if (inApp) {
      setErrorInfo({
        channel: 'account',
        title: 'افتح التطبيق في Safari أو Chrome لتأكيد Google',
        detail:
          'Google تمنع نوافذ التأكيد داخل المتصفحات المدمجة مثل واتساب. افتح الرابط في متصفح عادي ثم اضغط تفعيل كلمة مرور المالك.',
      });
      return;
    }
    const cleanPwd = password.trim();
    if (cleanPwd.length < 6) {
      setErrorInfo({
        code: 'auth/weak-password',
        channel: 'account',
        title: t('أدخل كلمة المرور المطلوبة أولاً', 'Enter your desired password first'),
        detail: t(
          'اكتب كلمة مرور المالك الجديدة (6 أحرف أو أرقام على الأقل) في حقل كلمة المرور أعلاه، ثم اضغط زر التفعيل عبر Google.',
          'Type your owner password (at least 6 characters) in the password field above, then click Activate via Google.',
        ),
      });
      return;
    }
    setLoading(true);
    try {
      const targetEmail = isOwnerEmail(email) ? email.trim() : OWNER_PRIMARY_EMAIL;
      const res = await verifyOwnerAndLinkPassword(cleanPwd, targetEmail);
      onSuccess(
        res.action === 'linked'
          ? t(
              'تم تفعيل كلمة مرور المالك بنجاح — يمكنك من الآن الدخول بها مباشرة من رمز لوحة التحكم',
              'Owner password activated — you can now sign in directly with email and password',
            )
          : t(
              'تم تحديث كلمة مرور المالك بنجاح وفتح لوحة التحكم',
              'Owner password updated and Dashboard unlocked',
            ),
        res.email,
        res.uid,
        'owner',
      );
      onClose();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/owner-email-mismatch') {
        setErrorInfo({
          code,
          channel: 'account',
          title: t('الحساب المختار ليس حساب المالك', 'Selected account is not the Owner account'),
          detail: t(
            `يرجى اختيار حساب المالك (${OWNER_PRIMARY_EMAIL}) داخل نافذة Google لتفعيل كلمة المرور.`,
            `Please select the owner account (${OWNER_PRIMARY_EMAIL}) in the Google window.`,
          ),
        });
      } else {
        setErrorInfo(getAuthErrorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePhoneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorInfo(null);
    setInfoMessage(null);

    if (!isValidCustomerPhone(phoneNumber)) {
      setErrorInfo({
        code: 'auth/invalid-phone-number',
        channel: 'phone',
        title: t('رقم الهاتف غير صالح', 'Invalid phone number'),
        detail: t(
          'أدخل رقم هاتف صحيح من 8 أرقام عُمانية (مثال: 99123456) أو رقم دولي كامل.',
          'Enter a valid 8-digit Omani phone number (e.g. 99123456) or full international number.',
        ),
      });
      return;
    }

    if (phoneMode === 'register' && phoneName.trim().length < 2) {
      setErrorInfo({
        channel: 'phone',
        title: t('الاسم مطلوب', 'Full name required'),
        detail: t(
          'يرجى كتابة اسمك لتسجيل الحساب ومتابعة طلباتك بسهولة.',
          'Please enter your name so we can track your orders and repairs.',
        ),
      });
      return;
    }

    if (phonePin.length < 6) {
      setErrorInfo({
        code: 'auth/weak-password',
        channel: 'phone',
        title: t('الرمز السري قصير', 'PIN / Password too short'),
        detail: t(
          'اختر رمزاً سرياً من 6 أرقام أو أحرف على الأقل لحماية طلباتك وبياناتك.',
          'Choose a PIN or password of at least 6 digits/characters to protect your orders.',
        ),
      });
      return;
    }

    setLoading(true);
    try {
      if (phoneMode === 'register') {
        const cleanName = phoneName.trim().slice(0, 100);
        const formattedPhone = formatCustomerPhoneDisplay(phoneNumber);
        const cred = await withTimeout(
          registerWithPhone(cleanName, phoneNumber, phonePin),
          15000,
        );
        onSuccess(
          t(
            `مرحباً ${cleanName} — تم تسجيل حسابك برقم الهاتف بنجاح`,
            `Welcome ${cleanName} — Phone account registered successfully`,
          ),
          cred.user.email,
          cred.user.uid,
          'customer',
        );
        if (offerWhatsAppAfterRegister) {
          setRegisteredWhatsAppCard({ name: cleanName, phoneDisplay: formattedPhone });
        } else {
          onClose();
        }
      } else {
        const cred = await withTimeout(signInWithPhone(phoneNumber, phonePin), 15000);
        onSuccess(
          t('تم تسجيل الدخول برقم الهاتف بنجاح', 'Signed in with phone number successfully'),
          cred.user.email,
          cred.user.uid,
          'customer',
        );
        onClose();
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/email-already-in-use') {
        setErrorInfo({
          code,
          channel: 'phone',
          title: t('رقم الهاتف هذا مسجّل بالفعل', 'This phone number is already registered'),
          detail: t(
            'يوجد حساب مرتبط بهذا الرقم. انتقل لتبويب "دخول برقم الهاتف" وأدخل رمزك السري.',
            'An account already exists for this phone number. Switch to Sign In and enter your PIN.',
          ),
        });
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setErrorInfo({
          code,
          channel: 'phone',
          title: t('رقم الهاتف أو الرمز السري غير صحيح', 'Incorrect phone number or PIN'),
          detail: t(
            'تأكد من رقم الهاتف والرمز السري، أو سجّل كعميل جديد إذا كانت هذه أول مرة لك.',
            'Check your phone number and PIN, or register as a new customer if this is your first time.',
          ),
        });
      } else {
        setErrorInfo({ ...getAuthErrorMessage(err), channel: 'phone' });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorInfo(null);
    setInfoMessage(null);

    const rawInput = email.trim();
    const resolvedEmail = usernameToEmail(rawInput);

    // Strict portal separation checks before calling Firebase
    if (isOwnerPortal && mode === 'signin') {
      if (!isOwnerEmail(resolvedEmail)) {
        setErrorInfo({
          channel: 'account',
          title: t('مدخل مخصص للمالك فقط', 'Owner Portal Only'),
          detail: t(
            `هذا المدخل مخصص لحساب المالك (${OWNER_PRIMARY_EMAIL}) فقط. لدخول الموظفين المصرح لهم (hedia / turky) استخدم زر «دخول المصرح لهم» المجاور.`,
            `This login is restricted to the system owner (${OWNER_PRIMARY_EMAIL}). Staff users (hedia / turky) should use the Authorized Staff button.`,
          ),
        });
        return;
      }
    }

    if (isStaffPortal) {
      if (!resolvedEmail) {
        setErrorInfo({
          channel: 'account',
          title: t('اسم المستخدم غير صالح', 'Invalid username'),
          detail: t(
            'أدخل اسم المستخدم المسجل في النظام (مثل: hedia أو turky).',
            'Enter the registered staff username (e.g. hedia or turky).',
          ),
        });
        return;
      }
      if (isOwnerEmail(resolvedEmail)) {
        setErrorInfo({
          channel: 'account',
          title: t('هذا المدخل مخصص للموظفين المصرح لهم فقط', 'Authorized Staff Portal Only'),
          detail: t(
            'لدخول المالك استخدم رمز «لوحة التحكم» المجاور، أما هذا الزر فهو لدخول الموظفين المصرح لهم (مثل hedia و turky) حسب صلاحياتهم.',
            'Use the Dashboard button for Owner sign-in. This portal is exclusively for authorized staff members.',
          ),
        });
        return;
      }
    }

    setLoading(true);
    try {
      // If on Local LAN Server and offline, verify password locally for Owner or Staff
      if (
        (isOwnerPortal || isStaffPortal) &&
        isLocalLanHost &&
        onOfflineLocalLogin &&
        typeof navigator !== 'undefined' &&
        !navigator.onLine
      ) {
        if (isOwnerPortal) applyOwnerPinPreference();
        const localRes = await onOfflineLocalLogin(
          resolvedEmail || rawInput || OWNER_PRIMARY_EMAIL,
          password,
          isOwnerPortal ? 'owner' : 'staff',
        );
        if (localRes.ok) {
          onClose();
          return;
        }
        setErrorInfo({
          channel: 'account',
          title: 'فشل الدخول المحلي',
          detail: localRes.message || 'اسم المستخدم أو كلمة المرور غير صحيحة.',
        });
        return;
      }

      if (mode === 'signin' || isStaffPortal) {
        const cred = await withTimeout(
          signInWithEmail(resolvedEmail || rawInput, password),
          15000,
        );
        if (isOwnerPortal) applyOwnerPinPreference();
        if ((isOwnerPortal || isStaffPortal) && isLocalLanHost && password.length >= 6) {
          try {
            sessionStorage.setItem('mtc_pending_local_pass', password);
          } catch {
            // ignore
          }
          void fetch(`${window.location.origin}/api/local/save-local-credential`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              uid: cred.user.uid,
              email: cred.user.email || resolvedEmail,
              username: rawInput.includes('@') ? rawInput.split('@')[0] : rawInput,
              displayName: cred.user.displayName || rawInput,
              password,
            }),
          }).catch(() => {});
        }
        if (isOwnerPortal) {
          onSuccess(
            t('تم التحقق من دخول المالك بنجاح', 'Owner signed in successfully'),
            cred.user.email,
            cred.user.uid,
            'owner',
          );
        } else if (isStaffPortal) {
          onSuccess(
            t('جارٍ التحقق من صلاحيات المستخدم...', 'Verifying staff permissions...'),
            cred.user.email,
            cred.user.uid,
            'staff',
          );
        } else if (!cred.user.emailVerified && !resolvedEmail.endsWith('@mtc-salalah.com')) {
          onSuccess(
            t(
              'تم الدخول — يرجى تفعيل بريدك الإلكتروني لفتح كل المميزات',
              'Signed in — please verify your email to unlock all features',
            ),
            cred.user.email,
            cred.user.uid,
            'customer',
          );
        } else {
          onSuccess(
            t('تم تسجيل الدخول بنجاح', 'Signed in successfully'),
            cred.user.email,
            cred.user.uid,
            'customer',
          );
        }
        onClose();
      } else if (mode === 'signup' && isCustomerPortal) {
        if (name.trim().length < 2) {
          setErrorInfo({
            title: 'الاسم مطلوب',
            detail: 'يرجى كتابة اسمك الكامل لإنشاء الحساب.',
          });
          setLoading(false);
          return;
        }
        const cred = await withTimeout(registerWithEmail(name, rawInput, password), 15000);
        setInfoMessage(
          'تم إنشاء الحساب بنجاح وإرسال رابط تفعيل إلى بريدك الإلكتروني. افتح الرسالة واضغط رابط التفعيل ثم أكمل الاستخدام.',
        );
        onSuccess(
          'تم إنشاء حسابك وإرسال رسالة التفعيل',
          cred.user.email,
          cred.user.uid,
          'customer',
        );
      } else if (mode === 'reset') {
        await withTimeout(resetUserPassword(resolvedEmail || rawInput), 15000);
        setInfoMessage('تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني.');
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        (isOwnerPortal || isStaffPortal) &&
        isLocalLanHost &&
        onOfflineLocalLogin &&
        (code === 'auth/network-request-failed' ||
          code === 'auth/popup-blocked' ||
          (typeof navigator !== 'undefined' && !navigator.onLine))
      ) {
        if (isOwnerPortal) applyOwnerPinPreference();
        const localRes = await onOfflineLocalLogin(
          resolvedEmail || rawInput || OWNER_PRIMARY_EMAIL,
          password,
          isOwnerPortal ? 'owner' : 'staff',
        );
        if (localRes.ok) {
          onClose();
          return;
        }
        setErrorInfo({
          channel: 'account',
          title: 'فشل الدخول المحلي',
          detail: localRes.message || 'اسم المستخدم أو كلمة المرور غير صحيحة.',
        });
        return;
      }
      if (
        isOwnerPortal &&
        (code === 'auth/invalid-credential' ||
          code === 'auth/wrong-password' ||
          code === 'auth/user-not-found')
      ) {
        setErrorInfo({
          code,
          channel: 'account',
          title: t(
            'كلمة المرور غير مربوطة بحساب المالك بعد أو غير مطابقة',
            'Owner password is not linked yet or does not match',
          ),
          detail: t(
            'لحفظ وتفعيل كلمة المرور التي كتبتها الآن على حساب المالك في Firebase، اضغط الزر أدناه لتأكيد ملكيتك بضغطة Google واحدة — وبعدها سيعمل الدخول المباشر بكلمة المرور فوراً في كل مرة.',
            'Click the button below to confirm ownership via Google once and bind the password you entered to your Firebase owner account.',
          ),
        });
      } else if (
        isStaffPortal &&
        (code === 'auth/invalid-credential' ||
          code === 'auth/wrong-password' ||
          code === 'auth/user-not-found')
      ) {
        setErrorInfo({
          code,
          channel: 'account',
          title: t('اسم المستخدم أو كلمة المرور غير صحيحة', 'Incorrect username or password'),
          detail: t(
            'تأكد من كتابة اسم المستخدم المسجّل داخل النظام (مثل hedia أو turky) وكلمة المرور بدقة، أو راجع المالك لتفعيل الحساب من «المستخدمون والصلاحيات».',
            'Verify your registered username (e.g. hedia or turky) and password, or ask the owner to activate your account in Users & Permissions.',
          ),
        });
      } else {
        setErrorInfo(getAuthErrorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  };

  // Distinct visual theming for each of the 3 separate login screens
  const headerGradient = isOwnerPortal
    ? 'from-amber-50 via-orange-50/70 to-slate-100/80'
    : isStaffPortal
      ? 'from-indigo-50 via-violet-50/70 to-sky-50/70'
      : 'from-emerald-50 via-teal-50/60 to-sky-50/60';

  const badgeTone = isOwnerPortal
    ? 'text-amber-800'
    : isStaffPortal
      ? 'text-indigo-700'
      : 'text-emerald-700';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Portal-Specific Header */}
        <div
          className={`bg-gradient-to-l ${headerGradient} px-6 py-5 border-b border-slate-100 flex items-start justify-between gap-4`}
        >
          <div>
            <div className={`inline-flex items-center gap-1.5 text-xs font-bold ${badgeTone}`}>
              {isOwnerPortal ? (
                <ShieldCheck className="h-4 w-4" />
              ) : isStaffPortal ? (
                <UserCheck className="h-4 w-4" />
              ) : (
                <Lock className="h-4 w-4" />
              )}
              {isOwnerPortal
                ? t('لوحة التحكم — دخول المالك', 'Dashboard — Owner Access')
                : isStaffPortal
                  ? t('بوابة المصرح لهم فقط', 'Authorized Staff Only')
                  : t('بوابة العملاء — مركز التقنية الحديثة', 'Customer Portal — Modern Technology Center')}
            </div>

            <h2 className="mt-1 text-lg font-extrabold text-slate-900">
              {isOwnerPortal
                ? mode === 'reset'
                  ? t('استعادة كلمة مرور المالك', 'Reset Owner Password')
                  : t('دخول المالك إلى لوحة التحكم', 'Owner Dashboard Sign In')
                : isStaffPortal
                  ? t('دخول المصرح لهم (الموظفون)', 'Authorized Staff Sign In')
                  : authChannel === 'phone'
                    ? phoneMode === 'register'
                      ? t('تسجيل عميل جديد برقم الهاتف', 'New Customer Registration')
                      : t('دخول العملاء', 'Customer Sign In')
                    : mode === 'signin'
                      ? t('دخول العملاء بالبريد الإلكتروني', 'Customer Email Sign In')
                      : mode === 'signup'
                        ? t('إنشاء حساب عميل بالبريد', 'Create Customer Account')
                        : t('استعادة كلمة المرور', 'Reset Password')}
            </h2>

            {isOwnerPortal && mode === 'signin' && (
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                {t(
                  'أدخل بريد المالك وكلمة المرور لفتح لوحة التحكم الكاملة وإدارة الصلاحيات.',
                  'Enter the owner email and password to access full Dashboard controls.',
                )}
              </p>
            )}

            {isStaffPortal && (
              <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                {t(
                  'مخصص للمستخدمين المصرح لهم داخل النظام (مثل: hedia · turky) بنفس اسم المستخدم وكلمة المرور حسب صلاحيات كل مستخدم.',
                  'For authorized registered staff only (e.g. hedia · turky) using their assigned username and password.',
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
          {/* Post-Registration Optional WhatsApp Confirmation Card (Customers Only) */}
          {registeredWhatsAppCard ? (
            <div className="space-y-4 py-2 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900">
                  {t('تم تسجيل حسابك بنجاح!', 'Your account is ready!')}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {t(
                    `مرحباً ${registeredWhatsAppCard.name} (${registeredWhatsAppCard.phoneDisplay}). يمكنك الآن إرسال رسالة تأكيد سريعة عبر واتساب لربط رقمك مع خدمة العملاء أو المتابعة مباشرة.`,
                    `Welcome ${registeredWhatsAppCard.name} (${registeredWhatsAppCard.phoneDisplay}). You can send an optional WhatsApp confirmation message or continue straight to the store.`,
                  )}
                </p>
              </div>
              <a
                href={buildWhatsAppUrl(
                  `مرحباً مركز التقنية الحديثة، قمت بتسجيل حسابي الجديد في التطبيق:\nالاسم: ${registeredWhatsAppCard.name}\nرقم الهاتف: ${registeredWhatsAppCard.phoneDisplay}`,
                )}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-700 shadow-sm min-h-[48px]"
              >
                <MessageCircle className="h-4 w-4" />
                {t('إرسال تأكيد التسجيل عبر واتساب', 'Send Confirmation via WhatsApp')}
              </a>
              <button
                type="button"
                onClick={onClose}
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[42px]"
              >
                {t('متابعة بدون رسالة واتساب', 'Continue without WhatsApp')}
              </button>
            </div>
          ) : (
            <>
              {/* Customer back-to-phone button when viewing Customer Email channel */}
              {isCustomerPortal && authChannel === 'account' && (
                <button
                  type="button"
                  onClick={() => {
                    setAuthChannel('phone');
                    setErrorInfo(null);
                    setInfoMessage(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:text-emerald-900"
                >
                  <span>→</span>
                  <span>
                    {t(
                      'العودة لدخول العملاء السريع برقم الهاتف أو Google',
                      'Back to quick Phone / Google customer sign-in',
                    )}
                  </span>
                </button>
              )}

              {inApp && !isStaffPortal && authChannel === 'account' && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-2">
                  <p className="font-bold">لأفضل تجربة على آيفون وأندرويد</p>
                  <p className="leading-relaxed">
                    أنت تتصفح داخل تطبيق آخر (مثل واتساب). يمكنك الدخول بكلمة المرور مباشرة أو فتح
                    الرابط في Safari أو Chrome.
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

              {errorInfo && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900 space-y-2">
                    <div className="flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 text-rose-600 mt-0.5 shrink-0" />
                    <div>
                      <p className="font-bold">{errorInfo.title}</p>
                      <p className="mt-1 leading-relaxed text-rose-800">{errorInfo.detail}</p>
                    </div>
                  </div>
                  {isOwnerPortal &&
                    (errorInfo.code === 'auth/invalid-credential' ||
                      errorInfo.code === 'auth/wrong-password' ||
                      errorInfo.code === 'auth/user-not-found') && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={handleActivateOwnerPassword}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2.5 text-xs font-extrabold text-white hover:bg-amber-700 shadow-xs transition-colors disabled:opacity-60"
                      >
                        <KeyRound className="h-4 w-4 shrink-0" />
                        <span>
                          {t(
                            'تفعيل / تحديث كلمة المرور هذه لحساب المالك عبر تأكيد Google الآن',
                            'Activate / Update this Owner password via Google now',
                          )}
                        </span>
                      </button>
                    )}
                  {errorInfo.channel === 'phone' &&
                    errorInfo.code === 'auth/email-already-in-use' && (
                      <button
                        type="button"
                        onClick={() => {
                          setPhoneMode('login');
                          setErrorInfo(null);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        {t('الانتقال لتسجيل الدخول بهذا الرقم', 'Switch to Sign In with this number')}
                      </button>
                    )}
                  {errorInfo.channel === 'phone' &&
                    phoneMode === 'login' &&
                    (errorInfo.code === 'auth/invalid-credential' ||
                      errorInfo.code === 'auth/user-not-found') && (
                      <button
                        type="button"
                        onClick={() => {
                          setPhoneMode('register');
                          setErrorInfo(null);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                      >
                        {t('عميل جديد؟ سجّل بهذا الرقم الآن', 'New customer? Register this number')}
                      </button>
                    )}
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
                      {!isStaffPortal && (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={handleGoogle}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-sky-700"
                        >
                          الدخول بحساب Google الآن
                        </button>
                      )}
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
                  {!isStaffPortal &&
                    (errorInfo.code === 'auth/popup-blocked' ||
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

              {/* ============================================================
                  PORTAL 1: SEPARATE CUSTOMER SIGN-IN (Phone+PIN / 1-Tap Google)
                 ============================================================ */}
              {isCustomerPortal && authChannel === 'phone' ? (
                <div className="space-y-4">
                  {!inApp && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleGoogle}
                      className="w-full inline-flex items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-800 hover:bg-slate-50 hover:border-emerald-300 transition-all shadow-xs min-h-[46px] disabled:opacity-60"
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
                      <span>{t('الدخول بضغطة واحدة عبر Google', '1-Tap Sign In with Google')}</span>
                    </button>
                  )}

                  {!inApp && (
                    <div className="relative flex items-center">
                      <div className="flex-grow border-t border-slate-200" />
                      <span className="mx-3 shrink-0 text-[11px] font-semibold text-slate-400">
                        {t('أو برقم هاتفك في ثوانٍ', 'Or with your phone in seconds')}
                      </span>
                      <div className="flex-grow border-t border-slate-200" />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneMode('login');
                        setErrorInfo(null);
                      }}
                      className={`rounded-lg py-2 text-xs font-bold transition-all min-h-[36px] ${
                        phoneMode === 'login'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {t('دخول برقم الهاتف', 'Sign In')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPhoneMode('register');
                        setErrorInfo(null);
                      }}
                      className={`rounded-lg py-2 text-xs font-bold transition-all min-h-[36px] ${
                        phoneMode === 'register'
                          ? 'bg-white text-emerald-800 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {t('عميل جديد', 'New Customer')}
                    </button>
                  </div>

                  <form onSubmit={handlePhoneSubmit} className="space-y-3">
                    {phoneMode === 'register' && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          {t('الاسم', 'Your Name')}
                        </label>
                        <input
                          type="text"
                          required
                          autoFocus
                          maxLength={100}
                          value={phoneName}
                          onChange={(e) => setPhoneName(e.target.value)}
                          placeholder={t('مثال: محمد سالم', 'e.g. Mohammed Salim')}
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white min-h-[44px]"
                        />
                      </div>
                    )}

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700">
                          {t('رقم الهاتف', 'Phone Number')}
                        </label>
                        {normalizedPhonePreview && (
                          <span
                            dir="ltr"
                            className="font-mono text-[11px] font-semibold text-emerald-700"
                          >
                            {normalizedPhonePreview}
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <Phone className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600" />
                        <input
                          type="tel"
                          inputMode="tel"
                          required
                          autoFocus={phoneMode === 'login'}
                          autoComplete="tel"
                          maxLength={24}
                          dir="ltr"
                          value={phoneNumber}
                          onChange={(e) => setPhoneNumber(e.target.value)}
                          placeholder="99123456"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-3.5 py-2.5 text-sm font-mono text-slate-900 text-end focus:border-emerald-500 focus:bg-white min-h-[44px]"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700">
                          {phoneMode === 'register'
                            ? t('رمز أمان (6 أرقام أو أحرف)', 'Security PIN (6+ digits)')
                            : t('رمز الأمان', 'Security PIN')}
                        </label>
                        <span
                          className={`text-[10px] font-semibold ${
                            phonePin.length >= 6 ? 'text-emerald-600' : 'text-slate-400'
                          }`}
                        >
                          {phonePin.length >= 6
                            ? t('آمن ✓', 'Secure ✓')
                            : t('6 خانات على الأقل', 'Min 6 chars')}
                        </span>
                      </div>
                      <div className="relative">
                        <KeyRound className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                          type={showPin ? 'text' : 'password'}
                          inputMode="numeric"
                          required
                          minLength={6}
                          maxLength={64}
                          autoComplete={
                            phoneMode === 'register' ? 'new-password' : 'current-password'
                          }
                          dir="ltr"
                          value={phonePin}
                          onChange={(e) => setPhonePin(e.target.value)}
                          placeholder="••••••"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-10 py-2.5 text-sm font-mono text-slate-900 text-end focus:border-emerald-500 focus:bg-white min-h-[44px]"
                        />
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => setShowPin((v) => !v)}
                          aria-label={showPin ? 'إخفاء الرمز' : 'إظهار الرمز'}
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                        >
                          {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-emerald-600 to-teal-600 py-3 text-sm font-bold text-white hover:from-emerald-700 hover:to-teal-700 shadow-sm shadow-emerald-600/20 transition-all min-h-[46px] disabled:opacity-60"
                    >
                      {loading ? (
                        <RefreshCw className="h-4 w-4 animate-spin" />
                      ) : phoneMode === 'register' ? (
                        <UserPlus className="h-4 w-4" />
                      ) : (
                        <ShieldCheck className="h-4 w-4" />
                      )}
                      {phoneMode === 'register'
                        ? t('إنشاء حسابي والدخول فوراً', 'Create Account & Continue')
                        : t('دخول آمن لحسابي', 'Sign In Securely')}
                    </button>
                  </form>

                  <div className="pt-1 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthChannel('account');
                          setErrorInfo(null);
                          setInfoMessage(null);
                        }}
                        className="font-semibold text-slate-500 hover:text-emerald-700 transition-colors"
                      >
                        {t('الدخول بالبريد الإلكتروني', 'Use Email instead')}
                      </button>
                      {phoneMode === 'login' && (
                        <a
                          href={buildWhatsAppUrl(
                            `مرحباً مركز التقنية الحديثة، نسيت الرمز السري لحسابي برقم الهاتف: ${
                              normalizedPhonePreview || phoneNumber || ''
                            }`,
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                        >
                          <MessageCircle className="h-3 w-3" />
                          {t('نسيت الرمز؟ واتساب', 'Forgot PIN?')}
                        </a>
                      )}
                    </div>
                    <p className="flex items-center justify-center gap-1.5 text-[10.5px] text-slate-400">
                      <Lock className="h-3 w-3 text-emerald-600 shrink-0" />
                      <span>
                        {t(
                          'شاشة مخصصة للعملاء فقط — بياناتك وطلباتك محمية بتشفير كامل',
                          'Customer-only sign-in — your orders & repairs stay strictly private',
                        )}
                      </span>
                    </p>
                  </div>
                </div>
              ) : isStaffPortal ? (
                /* ============================================================
                   PORTAL 2: AUTHORIZED STAFF ONLY (Username + Password ONLY)
                   ============================================================ */
                <div className="space-y-4">
                  <form onSubmit={handleEmailSubmit} className="space-y-3.5">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        {t('اسم المستخدم المسجّل', 'Registered Username')}
                      </label>
                      <div className="relative">
                        <UserCheck className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-indigo-500" />
                        <input
                          type="text"
                          required
                          autoFocus
                          autoComplete="username"
                          maxLength={120}
                          dir="ltr"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="hedia / turky"
                          className="w-full rounded-xl border border-indigo-200 bg-indigo-50/30 pr-10 pl-3.5 py-2.5 text-sm font-semibold text-slate-900 text-end focus:border-indigo-500 focus:bg-white focus:outline-none min-h-[46px]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        {t('كلمة المرور', 'Password')}
                      </label>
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
                          placeholder="••••••"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-10 py-2.5 text-sm text-slate-900 text-end focus:border-indigo-500 focus:bg-white focus:outline-none min-h-[46px]"
                        />
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                          className="absolute left-2.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-indigo-600 to-violet-600 py-3 text-sm font-bold text-white hover:from-indigo-700 hover:to-violet-700 shadow-sm shadow-indigo-600/20 transition-all min-h-[48px] disabled:opacity-60"
                    >
                      {loading ? (
                        <RefreshCw className="h-4 w-4 animate-spin" />
                      ) : (
                        <UserCheck className="h-4 w-4" />
                      )}
                      {t('دخول المصرح لهم حسب الصلاحيات', 'Sign In as Authorized Staff')}
                    </button>
                  </form>

                  <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 px-3.5 py-2.5 text-[11px] text-indigo-900 leading-relaxed flex items-start gap-2">
                    <Lock className="h-3.5 w-3.5 text-indigo-600 mt-0.5 shrink-0" />
                    <span>
                      {t(
                        'يتم فتح الشاشات والأقسام المصرح بها لحسابك فقط وفق الصلاحيات المعتمدة من المالك.',
                        'Only modules permitted for your staff account will be unlocked upon sign-in.',
                      )}
                    </span>
                  </div>
                </div>
              ) : isOwnerPortal ? (
                /* ============================================================
                   PORTAL 3: OWNER DASHBOARD ACCESS (ghadmush@gmail.com + Password)
                   ============================================================ */
                <div className="space-y-4">
                  <form onSubmit={handleEmailSubmit} className="space-y-3.5">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        {t('اسم مستخدم المالك (البريد الإلكتروني)', 'Owner Email')}
                      </label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-amber-600" />
                        <input
                          type="email"
                          required
                          autoComplete="username"
                          maxLength={160}
                          dir="ltr"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder={OWNER_PRIMARY_EMAIL}
                          className="w-full rounded-xl border border-amber-200 bg-amber-50/30 pr-10 pl-3.5 py-2.5 text-sm font-semibold text-slate-900 text-end focus:border-amber-500 focus:bg-white focus:outline-none min-h-[46px]"
                        />
                      </div>
                    </div>

                    {mode !== 'reset' && (
                      <div>
                        <label className="mb-1 block text-xs font-bold text-slate-700">
                          {t('كلمة مرور المالك', 'Owner Password')}
                        </label>
                        <div className="relative">
                          <KeyRound className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                          <input
                            type={showPassword ? 'text' : 'password'}
                            required
                            autoFocus
                            autoComplete="current-password"
                            minLength={6}
                            dir="ltr"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-10 py-2.5 text-sm text-slate-900 text-end focus:border-amber-500 focus:bg-white focus:outline-none min-h-[46px]"
                          />
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    {mode !== 'reset' && (
                      <label className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={pinOwnerDevice}
                          onChange={(e) => setPinOwnerDevice(e.target.checked)}
                          className="h-4 w-4 rounded border-amber-400 text-amber-700 focus:ring-amber-500"
                        />
                        <span className="text-[11.5px] font-bold text-amber-950 leading-snug">
                          {t(
                            'تثبيت حساب المالك على هذا الهاتف فقط (يفتح التطبيق مباشرة على المالك بدون تسجيل دخول متكرر)',
                            'Pin Owner account on this device only (auto-open directly into Owner Dashboard)',
                          )}
                        </span>
                      </label>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-slate-900 via-slate-800 to-amber-800 py-3 text-sm font-bold text-white hover:from-slate-950 hover:to-amber-900 shadow-sm transition-all min-h-[48px] disabled:opacity-60"
                    >
                      {loading ? (
                        <RefreshCw className="h-4 w-4 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-4 w-4 text-amber-300" />
                      )}
                      {mode === 'reset'
                        ? t('إرسال رابط إعادة تعيين كلمة المرور', 'Send Password Reset Link')
                        : t('دخول المالك إلى لوحة التحكم', 'Owner Sign In to Dashboard')}
                    </button>

                    {isLocalLanHost && onOfflineLocalLogin && mode !== 'reset' && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={async () => {
                          if (password.trim().length < 6) {
                            setErrorInfo({
                              channel: 'account',
                              title: 'كلمة المرور مطلوبة',
                              detail: 'أدخل كلمة مرور المالك في الخانة أعلاه أولاً للدخول بالوضع المحلي.',
                            });
                            return;
                          }
                          setLoading(true);
                          setErrorInfo(null);
                          try {
                            applyOwnerPinPreference();
                            const localRes = await onOfflineLocalLogin(
                              email.trim() || OWNER_PRIMARY_EMAIL,
                              password,
                              'owner',
                            );
                            if (localRes.ok) onClose();
                            else {
                              setErrorInfo({
                                channel: 'account',
                                title: 'فشل الدخول المحلي',
                                detail: localRes.message || 'كلمة مرور المالك غير صحيحة.',
                              });
                            }
                          } finally {
                            setLoading(false);
                          }
                        }}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-extrabold text-white hover:bg-emerald-700 shadow-sm transition-all min-h-[46px] disabled:opacity-60"
                      >
                        <ShieldCheck className="h-4 w-4 shrink-0" />
                        {t(
                          'دخول المالك بالوضع المحلي (بكلمة المرور أعلاه)',
                          'Owner Local Login (With Password Above)',
                        )}
                      </button>
                    )}
                  </form>

                  {mode !== 'reset' && (
                    <>
                      <div className="relative flex items-center py-0.5">
                        <div className="flex-grow border-t border-slate-200" />
                        <span className="mx-3 shrink-0 text-[11px] text-slate-400">
                          {t('أو بحساب Google الموثّق للمالك', 'Or via verified Owner Google account')}
                        </span>
                        <div className="flex-grow border-t border-slate-200" />
                      </div>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={handleActivateOwnerPassword}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50/80 px-4 py-2.5 text-xs font-bold text-amber-950 hover:bg-amber-100 transition-all min-h-[42px] disabled:opacity-60"
                      >
                        <KeyRound className="h-4 w-4 text-amber-700 shrink-0" />
                        <span>
                          {t(
                            'تفعيل أو تغيير كلمة المرور المكتوبة أعلاه لحساب المالك (تأكيد Google)',
                            'Link or update the password above for Owner (Google verify)',
                          )}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={loading}
                        onClick={handleGoogle}
                        className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-800 hover:bg-amber-50/50 hover:border-amber-300 transition-all min-h-[44px] disabled:opacity-60"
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
                        <span>{t('الدخول بحساب Google للمالك', 'Sign In with Owner Google Account')}</span>
                      </button>

                      {isMobileDevice() && !inApp && (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={handleGoogleRedirect}
                          className="w-full text-center text-[11px] font-semibold text-amber-800 hover:underline py-0.5 disabled:opacity-50"
                        >
                          {t(
                            'هل تعثّرت النافذة المنبثقة على الجوال؟ اضغط هنا للدخول عبر إعادة التوجيه',
                            'Popup blocked on mobile? Tap here to sign in via redirect',
                          )}
                        </button>
                      )}
                    </>
                  )}

                  <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                    {mode === 'signin' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset');
                          setErrorInfo(null);
                          setInfoMessage(null);
                        }}
                        className="font-medium text-amber-800 hover:underline"
                      >
                        {t('نسيت كلمة المرور؟', 'Forgot password?')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('signin');
                          setErrorInfo(null);
                          setInfoMessage(null);
                        }}
                        className="font-medium text-amber-800 hover:underline"
                      >
                        {t('العودة لدخول المالك', 'Back to Owner Sign In')}
                      </button>
                    )}
                    <span className="font-mono text-[11px] text-slate-400 truncate max-w-[170px]">
                      {currentDomain}
                    </span>
                  </div>
                </div>
              ) : (
                /* ============================================================
                   CUSTOMER SECONDARY EMAIL CHANNEL
                   ============================================================ */
                <>
                  {mode !== 'reset' && (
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
                        {t('حساب بالبريد', 'Email Sign Up')}
                      </button>
                    </div>
                  )}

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
                          placeholder="مثال: أحمد سالم"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white min-h-[44px]"
                        />
                      </div>
                    )}

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        {t('البريد الإلكتروني', 'Email Address')}
                      </label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          maxLength={160}
                          dir="ltr"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="name@example.com"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-3.5 py-2.5 text-sm text-slate-900 text-end focus:border-emerald-500 focus:bg-white min-h-[44px]"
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
                            type={showPassword ? 'text' : 'password'}
                            required
                            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                            minLength={6}
                            dir="ltr"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="••••••"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50/50 pr-10 pl-10 py-2.5 text-sm text-slate-900 text-end focus:border-emerald-500 focus:bg-white min-h-[44px]"
                          />
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-emerald-600 to-teal-600 py-3 text-sm font-semibold text-white hover:from-emerald-700 hover:to-teal-700 shadow-sm shadow-emerald-600/20 transition-all min-h-[48px] disabled:opacity-60"
                    >
                      {loading ? (
                        <RefreshCw className="h-4 w-4 animate-spin" />
                      ) : mode === 'signup' ? (
                        <UserPlus className="h-4 w-4" />
                      ) : (
                        <Mail className="h-4 w-4" />
                      )}
                      {mode === 'signin'
                        ? t('دخول العملاء', 'Customer Sign In')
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
                        className="font-medium text-emerald-700 hover:underline"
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
                        className="font-medium text-emerald-700 hover:underline"
                      >
                        العودة لتسجيل الدخول
                      </button>
                    )}
                    <span className="font-mono text-[11px] text-slate-400 truncate max-w-[170px]">
                      {currentDomain}
                    </span>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
