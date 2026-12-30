import { deleteApp, initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  linkWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  setLogLevel,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

setLogLevel('silent');

export const FIREBASE_AUTH_SETTINGS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;
export const FIREBASE_AUTH_PROVIDERS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`;
export const PENDING_DASHBOARD_REDIRECT_KEY = 'mtc_pending_dashboard_redirect';

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod|Android|Mobile|Silk/i.test(ua);
}

const app = initializeApp(firebaseConfig);
function createDb() {
  // iOS Safari, standalone PWAs, and Android mobile browsers frequently deadlock on
  // IndexedDB multi-tab persistence; use clean memory cache + auto-detect long polling
  // (fast native WebChannel streaming by default, falling back only behind restrictive proxies).
  if (isMobileDevice()) {
    try {
      return initializeFirestore(
        app,
        {
          localCache: memoryLocalCache(),
          experimentalAutoDetectLongPolling: true,
        },
        firebaseConfig.firestoreDatabaseId,
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        { localCache: memoryLocalCache(), experimentalAutoDetectLongPolling: true },
        firebaseConfig.firestoreDatabaseId,
      );
    } catch {
      return getFirestore(app, firebaseConfig.firestoreDatabaseId);
    }
  }
}
export const db = createDb();

// Use initializeAuth with deterministic persistence order so iPhone Safari, iOS PWA,
// and Android Chrome never hit the getAuth() vs setPersistence() race condition that
// drops sessions to inMemoryPersistence or wipes login state on page refresh.
function createAuth() {
  try {
    return initializeAuth(app, {
      persistence: [browserLocalPersistence, indexedDBLocalPersistence, inMemoryPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(app);
  }
}
export const auth = createAuth();

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const ADMIN_EMAIL = 'ahmedmansour559@gmail.com';
export const ADMIN_EMAILS = ['ahmedmansour559@gmail.com', 'ghadmush@gmail.com'];

export function isOwnerEmail(email?: string | null): boolean {
  if (!email) return false;
  return ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

export function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /FBAN|FBAV|Instagram|WhatsApp|Line|Snapchat|Twitter|wv\)|; wv/i.test(ua);
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithGoogleRedirect() {
  return signInWithRedirect(auth, googleProvider);
}

export async function checkGoogleRedirectResult() {
  try {
    return await getRedirectResult(auth);
  } catch (err) {
    console.warn('Redirect sign-in result error:', err);
    return null;
  }
}

export async function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function registerWithEmail(
  name: string,
  email: string,
  password: string,
) {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (name.trim()) {
    await updateProfile(cred.user, { displayName: name.trim().slice(0, 100) });
  }
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // Allow user to retry verification from modal
  }
  return cred;
}

export async function resetUserPassword(email: string) {
  return sendPasswordResetEmail(auth, email.trim());
}

export async function resendVerificationEmail() {
  if (!auth.currentUser) return;
  return sendEmailVerification(auth.currentUser);
}

export const OWNER_PRIMARY_EMAIL = 'ghadmush@gmail.com';

export async function linkOrUpdateOwnerPassword(
  newPassword: string,
): Promise<'linked' | 'updated'> {
  const current = auth.currentUser;
  if (!current || !current.email || !isOwnerEmail(current.email)) {
    throw new Error('يجب تسجيل الدخول بحساب المالك أولاً لتفعيل أو تحديث كلمة المرور.');
  }
  const cleanPwd = newPassword.trim();
  if (cleanPwd.length < 6) {
    throw { code: 'auth/weak-password' };
  }
  const hasPasswordProvider = current.providerData.some(
    (p) => p.providerId === 'password',
  );
  if (hasPasswordProvider) {
    await updatePassword(current, cleanPwd);
    return 'updated';
  }
  const cred = EmailAuthProvider.credential(current.email, cleanPwd);
  try {
    await linkWithCredential(current, cred);
    return 'linked';
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/provider-already-linked' || code === 'auth/credential-already-in-use') {
      await updatePassword(current, cleanPwd);
      return 'updated';
    }
    throw err;
  }
}

export async function verifyOwnerAndLinkPassword(
  newPassword: string,
  expectedEmail?: string,
): Promise<{ email: string | null; uid: string; action: 'linked' | 'updated' }> {
  const cleanPwd = newPassword.trim();
  if (cleanPwd.length < 6) {
    throw { code: 'auth/weak-password' };
  }
  const ownerProvider = new GoogleAuthProvider();
  ownerProvider.setCustomParameters({
    prompt: 'select_account',
    login_hint: expectedEmail?.trim() || OWNER_PRIMARY_EMAIL,
  });
  const cred = await signInWithPopup(auth, ownerProvider);
  if (!isOwnerEmail(cred.user.email)) {
    await signOut(auth);
    throw { code: 'auth/owner-email-mismatch' };
  }
  const action = await linkOrUpdateOwnerPassword(cleanPwd);
  return { email: cred.user.email, uid: cred.user.uid, action };
}

export function usernameToEmail(input: string): string {
  const cleaned = input.trim().toLowerCase();
  if (!cleaned) return '';
  if (cleaned.includes('@')) return cleaned;
  const safeUser = cleaned.replace(/[^a-z0-9._-]/g, '');
  return safeUser ? `${safeUser}@mtc-salalah.com` : '';
}

const ARABIC_DIGITS_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

export function normalizeCustomerPhone(input: string): string {
  const ascii = input
    .trim()
    .replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGITS_MAP[ch] ?? ch);
  let digits = ascii.replace(/[^0-9]/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  // Auto-prepend Oman country code (968) for standard 8-digit Omani numbers
  if (digits.length === 8 && /^[972]/.test(digits)) {
    digits = `968${digits}`;
  }
  return digits;
}

export function isValidCustomerPhone(input: string): boolean {
  const digits = normalizeCustomerPhone(input);
  return digits.length >= 7 && digits.length <= 15;
}

export function formatCustomerPhoneDisplay(input: string): string {
  const digits = normalizeCustomerPhone(input);
  if (!digits) return '';
  return `+${digits}`;
}

export function phoneToCustomerEmail(phoneInput: string): string {
  const digits = normalizeCustomerPhone(phoneInput);
  if (digits.length < 7 || digits.length > 15) return '';
  return `phone_${digits}@customer.mtc-salalah.com`;
}

export function isPhoneCustomerEmail(email?: string | null): boolean {
  if (!email) return false;
  return /^phone_[0-9]{7,15}@customer\.mtc-salalah\.com$/i.test(email.trim());
}

export function extractPhoneFromCustomerEmail(email?: string | null): string {
  if (!email) return '';
  const match = email.trim().toLowerCase().match(/^phone_([0-9]{7,15})@customer\.mtc-salalah\.com$/);
  return match ? `+${match[1]}` : '';
}

export async function registerWithPhone(
  name: string,
  phoneInput: string,
  pinOrPassword: string,
) {
  const email = phoneToCustomerEmail(phoneInput);
  if (!email) {
    throw { code: 'auth/invalid-phone-number' };
  }
  const cred = await createUserWithEmailAndPassword(auth, email, pinOrPassword);
  const cleanName = name.trim().slice(0, 100);
  if (cleanName) {
    await updateProfile(cred.user, { displayName: cleanName });
  }
  return cred;
}

export async function signInWithPhone(phoneInput: string, pinOrPassword: string) {
  const email = phoneToCustomerEmail(phoneInput);
  if (!email) {
    throw { code: 'auth/invalid-phone-number' };
  }
  return signInWithEmailAndPassword(auth, email, pinOrPassword);
}

export async function createStaffAuthAccount(
  usernameOrEmail: string,
  password: string,
  displayName: string,
): Promise<{ uid: string; email: string }> {
  const email = usernameToEmail(usernameOrEmail);
  if (!email) {
    throw new Error('اسم المستخدم أو البريد الإلكتروني غير صالح (استخدم حروفاً إنجليزية وأرقاماً).');
  }
  if (!password || password.length < 6) {
    throw new Error('كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل.');
  }
  const secondaryName = `mtc-staff-creator-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 100) });
    }
    const uid = cred.user.uid;
    await signOut(secondaryAuth);
    return { uid, email };
  } finally {
    try {
      await deleteApp(secondaryApp);
    } catch {
      // ignore cleanup errors
    }
  }
}

export async function signOutUser() {
  return signOut(auth);
}

export function getAuthErrorMessage(error: unknown): {
  title: string;
  detail: string;
  code: string;
  domain?: string;
} {
  const errObj = error as { code?: string; message?: string };
  const code = errObj?.code || '';
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';

  switch (code) {
    case 'auth/unauthorized-domain':
      return {
        code,
        domain: hostname,
        title: 'هذا الرابط غير مضاف ضمن النطاقات المصرح بها لتسجيل الدخول',
        detail: `لعمل تسجيل الدخول عبر Google على الرابط المشارَك، أضف النطاق (${hostname}) داخل Firebase Console → Authentication → Settings → Authorized domains.`,
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        title: 'طريقة تسجيل الدخول غير مفعّلة بعد',
        detail:
          'يرجى تفعيل مزود Email/Password من Firebase Console → Authentication → Sign-in method، أو استخدام الدخول بحساب Google.',
      };
    case 'auth/popup-blocked':
      return {
        code,
        title: 'قام المتصفح بحظر نافذة تسجيل الدخول',
        detail: 'اسمح بالنوافذ المنبثقة لهذا الموقع أو سجّل الدخول عبر البريد الإلكتروني وكلمة المرور.',
      };
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return {
        code,
        title: 'تم إغلاق نافذة تسجيل الدخول قبل الإكمال',
        detail: 'اضغط مرة أخرى لإتمام الدخول أو استخدم البريد الإلكتروني وكلمة المرور.',
      };
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        code,
        title: 'البريد الإلكتروني أو كلمة المرور غير صحيحة',
        detail: 'تأكد من البيانات المدخلة أو اضغط على "نسيت كلمة المرور" لإعادة تعيينها.',
      };
    case 'auth/email-already-in-use':
      return {
        code,
        title: 'هذا البريد الإلكتروني مسجّل بالفعل',
        detail: 'انتقل إلى تبويب "دخول" وأدخل كلمة المرور الخاصة بك.',
      };
    case 'auth/weak-password':
      return {
        code,
        title: 'كلمة المرور ضعيفة',
        detail: 'اختر كلمة مرور من 6 أحرف أو أرقام على الأقل.',
      };
    case 'auth/invalid-email':
      return {
        code,
        title: 'صيغة البريد الإلكتروني غير صحيحة',
        detail: 'تحقق من كتابة البريد الإلكتروني مثل name@example.com.',
      };
    case 'auth/invalid-phone-number':
      return {
        code,
        title: 'رقم الهاتف غير صالح',
        detail: 'يرجى إدخال رقم هاتف صحيح (مثال: 99123456 أو 96899123456).',
      };
    case 'auth/too-many-requests':
      return {
        code,
        title: 'محاولات كثيرة متتالية',
        detail: 'انتظر بضع دقائق ثم أعد المحاولة.',
      };
    case 'auth/network-request-failed':
      return {
        code,
        title: 'مشكلة في الاتصال بالإنترنت',
        detail: 'تحقق من الاتصال بالشبكة ثم أعد المحاولة.',
      };
    default:
      return {
        code,
        title: 'تعذّر إتمام تسجيل الدخول',
        detail: 'تأكد من اتصال الإنترنت أو جرّب طريقة الدخول الأخرى.',
      };
  }
}

export async function ensureFirestoreOnline() {
  try {
    await enableNetwork(db);
  } catch {
    // ignore transient reconnection errors
  }
}

export async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      console.warn(
        'Firestore backend is temporarily unreachable; operating in offline mode until reconnected.',
      );
    }
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
