import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  Cpu,
  Droplets,
  FolderPlus,
  Globe,
  Headphones,
  Home,
  Info,
  KeyRound,
  Laptop,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  MailCheck,
  MapPin,
  MessageCircle,
  Monitor,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Store,
  Tag,
  User as UserIcon,
  Wifi,
  Wrench,
  X,
} from 'lucide-react';
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard })),
);
const PublicSignPage = lazy(() =>
  import('./components/PublicSignPage').then((m) => ({ default: m.PublicSignPage })),
);
import { parseRemoteSignFromLocation, type RemoteSignPayload } from './lib/remoteSignLink';
import { dispatchGlobalVoiceCommand } from './lib/globalVoiceBus';
import { useGlobalTableColumnResize } from './lib/globalTableResizer';
import { getLocalAuthHeaders } from './lib/localSyncClient';
import { sanitizeFormPayload, sanitizePlainText } from './lib/sanitize';
import { VoiceCommandButton, type VoiceGlobalResult } from './components/VoiceCommandButton';
import { LoginHomeScreen } from './components/LoginHomeScreen';
import { AuthModal, OWNER_PINNED_DEVICE_KEY, type AuthPortalPurpose } from './components/AuthModal';
import { CartDrawer, type CheckoutPaymentMethod } from './components/CartDrawer';
import { FeedbackSection } from './components/FeedbackSection';
import { MaintenanceView } from './components/MaintenanceView';
import { MediaImage } from './components/MediaImage';
import { ProductCard } from './components/ProductCard';
import { ProductDetailSheet } from './components/ProductDetailSheet';
import { OfflineIndicator, AppDownloadButtons } from './components/PWAInstallButton';
import { type SignaturePayload } from './components/SignaturePadBox';
import { TrackingView } from './components/TrackingView';
import {
  getCategoryLabel,
  IMAGES,
  isLegacyProductImageUrl,
  MODEL_IMAGE_OPTIONS,
  resolveProductCategory,
  resolveProductImage,
  SHOP_INFO,
  STARTER_PRODUCTS,
} from './data/catalog';
import { useLang } from './lib/i18n';
import {
  getSoundAlertsEnabled,
  playTransactionAlert,
  setSoundAlertsEnabled,
  unlockSoundAlerts,
} from './lib/soundAlerts';
import { smartMatch } from './lib/smartSearch';
import {
  auth,
  checkGoogleRedirectResult,
  db,
  ensureFirestoreOnline,
  extractPhoneFromCustomerEmail,
  handleFirestoreError,
  isOwnerEmail,
  isPhoneCustomerEmail,
  OperationType,
  PENDING_DASHBOARD_REDIRECT_KEY,
  resendVerificationEmail,
  signOutUser,
  testConnection,
} from './lib/firebase';
import { hasMenuPerm } from './lib/permissions';
import {
  BUILT_IN_CATEGORY_KEYS,
  buildWhatsAppUrl,
  CATEGORY_LABELS,
  EMPTY_PERMISSIONS,
  encodeNegStockSpecs,
  generateCode,
  getEffectiveStockQty,
  getTodayDayKey,
  hasAnyStaffPermission,
  isServiceProduct,
  ROLE_LABELS,
  ROLE_PRESET_PERMISSIONS,
  stripNegStockTag,
  TREASURY_OPENING_DOC_ID,
  TREASURY_OPENING_LS_KEY,
  TREASURY_OPENING_NOTES_PREFIX,
  type AppView,
  type CartItem,
  type CustomerLedger,
  type CustomerReceiptRecord,
  type DailyActivityLog,
  type DeliveryMethod,
  type ExpenseRecord,
  type FeedbackItem,
  type Invoice,
  type MaintenanceTicket,
  type OrderRecord,
  type OrderStatus,
  type Product,
  type ProductCategory,
  type PurchaseRecord,
  type Quotation,
  type ReturnRecord,
  type ServiceMode,
  type ShortageItem,
  type StaffInvite,
  type StoreCategory,
  type Supplier,
  type Technician,
  type TicketPartUsed,
  type TicketStatus,
  type ToastTone,
  type TreasuryAccount,
  type TreasuryTransfer,
  type UserPermissions,
  type UserProfile,
} from './types';

function isInternalStaffEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase().endsWith('@mtc-salalah.com'));
}

const SESSION_LAST_VIEW_KEY = 'mtc_last_view_v1';
const SESSION_DASHBOARD_UID_KEY = 'mtc_dashboard_uid_v1';
const SESSION_CACHED_PROFILE_KEY = 'mtc_cached_profile_v1';
const LOCAL_OFFLINE_SESSION_KEY = 'mtc_local_offline_session_v2';

interface LocalOfflineSession {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  emailVerified: true;
  isOwner?: boolean;
  permissions?: UserPermissions | null;
  granularPermissions?: Record<string, boolean> | null;
}

function isLocalLanOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const h = window.location.hostname;
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h.endsWith('.local') ||
    /^192\.168\./.test(h) ||
    /^10\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(h)
  );
}

const LOCAL_UNLOCKED_SESSION_KEY = 'mtc_local_unlocked_session_v1';

function readLocalOfflineSession(): LocalOfflineSession | null {
  if (!isLocalLanOrigin()) return null;
  try {
    // Clean up any legacy persistent passwordless local sessions
    localStorage.removeItem('mtc_local_offline_session_v1');
    localStorage.removeItem('mtc_local_offline_session_v2');
    const raw = sessionStorage.getItem(LOCAL_OFFLINE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalOfflineSession;
    return parsed?.uid ? parsed : null;
  } catch {
    return null;
  }
}

function isLocalSessionUnlocked(): boolean {
  if (!isLocalLanOrigin()) return true;
  try {
    return sessionStorage.getItem(LOCAL_UNLOCKED_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

interface CachedSessionProfile {
  uid: string;
  profile: UserProfile | null;
  permissions: UserPermissions;
  accountActive: boolean;
}

function readCachedSessionProfile(uid: string): CachedSessionProfile | null {
  try {
    const raw = localStorage.getItem(SESSION_CACHED_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedSessionProfile;
    if (parsed && parsed.uid === uid) return parsed;
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCachedSessionProfile(entry: CachedSessionProfile | null) {
  try {
    if (!entry) {
      localStorage.removeItem(SESSION_CACHED_PROFILE_KEY);
    } else {
      localStorage.setItem(SESSION_CACHED_PROFILE_KEY, JSON.stringify(entry));
    }
  } catch {
    // ignore storage errors
  }
}

function clearPersistedSessionState() {
  try {
    localStorage.removeItem(SESSION_LAST_VIEW_KEY);
    localStorage.removeItem(SESSION_DASHBOARD_UID_KEY);
    localStorage.removeItem(SESSION_CACHED_PROFILE_KEY);
  } catch {
    // ignore storage errors
  }
}

function isOwnerDevicePinned(): boolean {
  try {
    return localStorage.getItem(OWNER_PINNED_DEVICE_KEY) === '1';
  } catch {
    return false;
  }
}

export default function App() {
  const { lang, toggleLang, t } = useLang();
  const [ownerDevicePinned, setOwnerDevicePinned] = useState<boolean>(() => isOwnerDevicePinned());
  const [view, setView] = useState<AppView>(() => {
    try {
      // On Local LAN version, require password unlock per fresh window session (never bypass silently!)
      if (isLocalLanOrigin() && !isLocalSessionUnlocked()) {
        return 'home';
      }
      if (isOwnerDevicePinned()) return 'admin';
      const saved = localStorage.getItem(SESSION_LAST_VIEW_KEY) as AppView | null;
      if (saved === 'home' || saved === 'store' || saved === 'maintenance' || saved === 'tracking' || saved === 'admin') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'home';
  });
  const [user, setUser] = useState<User | null>(null);
  const [localOfflineSession, setLocalOfflineSession] = useState<LocalOfflineSession | null>(() =>
    readLocalOfflineSession(),
  );
  const [authReady, setAuthReady] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalPurpose, setAuthModalPurpose] = useState<AuthPortalPurpose>('customer');
  const [dashboardUnlocked, setDashboardUnlocked] = useState<boolean>(() => {
    try {
      if (isLocalLanOrigin()) return isLocalSessionUnlocked();
      return isOwnerDevicePinned() || Boolean(localStorage.getItem(SESSION_DASHBOARD_UID_KEY));
    } catch {
      return false;
    }
  });
  const [profileSyncedUid, setProfileSyncedUid] = useState<string | null>(null);
  const [pendingDashboardAuth, setPendingDashboardAuth] = useState<{
    uid: string;
    portal: AuthPortalPurpose;
  } | null>(null);
  const [permissions, setPermissions] = useState<UserPermissions>(EMPTY_PERMISSIONS);
  const [currentUserProfile, setCurrentUserProfile] = useState<UserProfile | null>(null);
  const [accountActive, setAccountActive] = useState(true);

  // Enable drag-to-resize columns across every table in Reports & all screens
  useGlobalTableColumnResize();

  // Catalog & Custom Store Categories state
  const [remoteProducts, setRemoteProducts] = useState<Product[]>([]);
  const [storeCategories, setStoreCategories] = useState<StoreCategory[]>([]);
  const [addCatOpen, setAddCatOpen] = useState(false);
  const [newCatLabel, setNewCatLabel] = useState('');
  const [newCatImage, setNewCatImage] = useState(IMAGES.accessoriesKit);
  const [savingCat, setSavingCat] = useState(false);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  const [pendingImportProgress, setPendingImportProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<ProductCategory | 'all'>('all');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  // Cart state
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('mtc_salalah_cart');
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch {
      return [];
    }
  });
  const [cartOpen, setCartOpen] = useState(false);

  // Business & ERP records
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [tickets, setTickets] = useState<MaintenanceTicket[]>([]);
  const [technicians, setTechnicians] = useState<Technician[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [customersLedger, setCustomersLedger] = useState<CustomerLedger[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [receipts, setReceipts] = useState<CustomerReceiptRecord[]>([]);
  const [returnsLedger, setReturnsLedger] = useState<ReturnRecord[]>([]);
  const [transfers, setTransfers] = useState<TreasuryTransfer[]>([]);
  const [feedbackList, setFeedbackList] = useState<FeedbackItem[]>([]);
  const [dailyLogs, setDailyLogs] = useState<DailyActivityLog[]>([]);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [staffInvites, setStaffInvites] = useState<StaffInvite[]>([]);
  const [shortages, setShortages] = useState<ShortageItem[]>([]);
  const [initialAdminTab, setInitialAdminTab] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: ToastTone } | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => getSoundAlertsEnabled());
  const soundEnabledRef = useRef<boolean>(soundEnabled);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const unlockOnce = () => unlockSoundAlerts();
    window.addEventListener('pointerdown', unlockOnce, { once: true });
    return () => window.removeEventListener('pointerdown', unlockOnce);
  }, []);

  const showToast = (msg: string, tone: ToastTone = 'info') => {
    setToast({ msg, tone });
    window.setTimeout(() => {
      setToast((curr) => (curr && curr.msg === msg ? null : curr));
    }, 4400);
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setSoundAlertsEnabled(next);
    if (next) {
      unlockSoundAlerts();
      playTransactionAlert('test');
      showToast('تم تفعيل التنبيه الصوتي للمعاملات الجديدة', 'success');
    } else {
      showToast('تم كتم التنبيه الصوتي', 'warning');
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem('mtc_salalah_cart', JSON.stringify(cart));
    } catch {
      // ignore storage quota failures
    }
  }, [cart]);

  // Persist current view across page refreshes (especially on mobile Safari / Android Chrome / PWA)
  useEffect(() => {
    try {
      localStorage.setItem(SESSION_LAST_VIEW_KEY, view);
    } catch {
      // ignore storage errors
    }
  }, [view]);

  // Persist unlocked dashboard session for the signed-in user so refreshing never boots them out
  useEffect(() => {
    if (!authReady) return;
    try {
      if (dashboardUnlocked && user) {
        localStorage.setItem(SESSION_DASHBOARD_UID_KEY, user.uid);
      } else if (!user) {
        localStorage.removeItem(SESSION_DASHBOARD_UID_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, [dashboardUnlocked, user, authReady]);

  // Boot connectivity check + redirect auth result + Auth state + /users profile sync
  useEffect(() => {
    testConnection();
    checkGoogleRedirectResult().then((res) => {
      if (res?.user) {
        let redirectPortal: string | null = null;
        try {
          redirectPortal = sessionStorage.getItem(PENDING_DASHBOARD_REDIRECT_KEY);
          sessionStorage.removeItem(PENDING_DASHBOARD_REDIRECT_KEY);
        } catch {
          // ignore storage errors
        }
        if (redirectPortal === 'owner' || redirectPortal === '1') {
          setPendingDashboardAuth({ uid: res.user.uid, portal: 'owner' });
        }
      }
    });
    let cancelled = false;
    let unsub: (() => void) | null = null;

    const initAuthListener = async () => {
      try {
        if (typeof auth.authStateReady === 'function') {
          await auth.authStateReady();
        }
      } catch {
        // ignore if unavailable
      }
      if (cancelled) return;

      unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (!currentUser) {
        const offlineSaved = readLocalOfflineSession();
        if (offlineSaved) {
          setLocalOfflineSession(offlineSaved);
          setPermissions(ROLE_PRESET_PERMISSIONS.admin);
          setAccountActive(true);
          setDashboardUnlocked(true);
          setProfileSyncedUid(offlineSaved.uid);
          if (isOwnerDevicePinned()) setView('admin');
          setAuthReady(true);
          return;
        }
        setPermissions(EMPTY_PERMISSIONS);
        setCurrentUserProfile(null);
        setAccountActive(true);
        setProfileSyncedUid(null);
        setDashboardUnlocked(false);
        setPendingDashboardAuth(null);
        clearPersistedSessionState();
        setView((prev) => (prev === 'admin' ? 'home' : prev));
        setAuthReady(true);
        return;
      }

      const isOwner = currentUser.emailVerified && isOwnerEmail(currentUser.email);
      const isTrustedForStaff =
        currentUser.emailVerified || isInternalStaffEmail(currentUser.email);
      const cachedSession = readCachedSessionProfile(currentUser.uid);
      const pinnedOwner = isOwnerDevicePinned();
      let persistedAdminUid: string | null = null;
      try {
        persistedAdminUid = localStorage.getItem(SESSION_DASHBOARD_UID_KEY);
      } catch {
        persistedAdminUid = null;
      }

      if (isOwner) {
        setPermissions(ROLE_PRESET_PERMISSIONS.admin);
        setAccountActive(true);
        if (cachedSession?.profile) {
          setCurrentUserProfile(cachedSession.profile);
        }
        // On Local LAN server, require explicit password login once per fresh session instead of silent bypass
        if (!isLocalLanOrigin() || isLocalSessionUnlocked()) {
          setDashboardUnlocked(true);
          try {
            localStorage.setItem(SESSION_DASHBOARD_UID_KEY, currentUser.uid);
          } catch {
            // ignore
          }
          if (pinnedOwner && !isLocalLanOrigin()) {
            setOwnerDevicePinned(true);
            setView('admin');
            try {
              localStorage.setItem(SESSION_LAST_VIEW_KEY, 'admin');
            } catch {
              // ignore
            }
          }
        }
        setProfileSyncedUid(currentUser.uid);
        setAuthReady(true);
      } else if (cachedSession) {
        // Restore cached profile & permissions immediately on refresh so mobile users
        // stay seamlessly inside the Dashboard while Firestore re-verifies in background.
        setCurrentUserProfile(cachedSession.profile);
        setAccountActive(cachedSession.accountActive);
        setPermissions(cachedSession.permissions);
        if (
          persistedAdminUid === currentUser.uid &&
          cachedSession.accountActive &&
          hasAnyStaffPermission(cachedSession.permissions)
        ) {
          setDashboardUnlocked(true);
        }
        setAuthReady(true);
      } else {
        // Clear previous user's permissions immediately so admin listeners never fire with stale state on account switch
        setPermissions(EMPTY_PERMISSIONS);
        setCurrentUserProfile(null);
        setAccountActive(false);
        setProfileSyncedUid(null);
      }

      const isOfflineError = (err: unknown) => {
        const code = (err as { code?: string })?.code || '';
        const msg = err instanceof Error ? err.message : String(err);
        return code === 'unavailable' || msg.includes('client is offline');
      };

      const syncProfile = async (attempt = 0): Promise<void> => {
        try {
          const userRef = doc(db, 'users', currentUser.uid);
          const snap = await getDoc(userRef);
          const emailLower = (currentUser.email || '').trim().toLowerCase();

          let inviteData: Omit<StaffInvite, 'id'> | null = null;
          if (!isOwner && isTrustedForStaff && emailLower) {
            try {
              const inviteSnap = await getDoc(doc(db, 'staff_invites', emailLower));
              if (inviteSnap.exists()) {
                inviteData = inviteSnap.data() as Omit<StaffInvite, 'id'>;
              }
            } catch {
              // ignore if no invite exists
            }
          }

          if (!snap.exists()) {
            const phoneFromEmail = extractPhoneFromCustomerEmail(currentUser.email);
            const newProfile: Record<string, unknown> = {
              uid: currentUser.uid,
              email: (currentUser.email || 'user@example.com').slice(0, 160),
              displayName: (
                inviteData?.displayName ||
                currentUser.displayName ||
                phoneFromEmail ||
                currentUser.email?.split('@')[0] ||
                'عميل'
              ).slice(0, 100),
              phone: (inviteData?.phone || phoneFromEmail || '').slice(0, 24),
              role: inviteData ? inviteData.role : 'customer',
              permissions: inviteData ? inviteData.permissions : EMPTY_PERMISSIONS,
              active: inviteData ? inviteData.active : true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (inviteData?.username) newProfile.username = inviteData.username;
            if (inviteData?.granularPermissions) {
              newProfile.granularPermissions = inviteData.granularPermissions;
            }
            if (inviteData?.approvedSignature) {
              newProfile.approvedSignature = inviteData.approvedSignature;
            }
            if (typeof inviteData?.maxDiscountPercent === 'number') {
              newProfile.maxDiscountPercent = inviteData.maxDiscountPercent;
            }
            if (typeof inviteData?.maxDiscountAmount === 'number') {
              newProfile.maxDiscountAmount = inviteData.maxDiscountAmount;
            }
            if (inviteData?.allowedDiscountCustomer) {
              newProfile.allowedDiscountCustomer = inviteData.allowedDiscountCustomer;
            }
            if (typeof inviteData?.maxPrintCount === 'number') {
              newProfile.maxPrintCount = inviteData.maxPrintCount;
            }
            await setDoc(userRef, newProfile);
            setCurrentUserProfile({
              id: currentUser.uid,
              ...(newProfile as unknown as Omit<UserProfile, 'id'>),
            });
            if (!isOwner) {
              setAccountActive(inviteData ? inviteData.active !== false : true);
              setPermissions(
                inviteData && inviteData.active !== false
                  ? inviteData.role === 'admin'
                    ? ROLE_PRESET_PERMISSIONS.admin
                    : { ...EMPTY_PERMISSIONS, ...(inviteData.permissions || {}) }
                  : EMPTY_PERMISSIONS,
              );
            }
          } else {
            const data = snap.data() as Omit<UserProfile, 'id'>;
            const resolvedProfile: UserProfile = { id: snap.id, ...data };
            setCurrentUserProfile(resolvedProfile);

            if (!isOwner) {
              const isDefaultCustomer =
                data.role === 'customer' &&
                !hasAnyStaffPermission(data.permissions || EMPTY_PERMISSIONS);

              if (inviteData && isDefaultCustomer && isTrustedForStaff) {
                const mergeUpdates: Record<string, unknown> = {
                  role: inviteData.role,
                  permissions: inviteData.permissions,
                  active: inviteData.active,
                  updatedAt: serverTimestamp(),
                };
                if (inviteData.granularPermissions) {
                  mergeUpdates.granularPermissions = inviteData.granularPermissions;
                }
                if (inviteData.approvedSignature) {
                  mergeUpdates.approvedSignature = inviteData.approvedSignature;
                }
                if (typeof inviteData.maxDiscountPercent === 'number') {
                  mergeUpdates.maxDiscountPercent = inviteData.maxDiscountPercent;
                }
                if (typeof inviteData.maxDiscountAmount === 'number') {
                  mergeUpdates.maxDiscountAmount = inviteData.maxDiscountAmount;
                }
                if (inviteData.allowedDiscountCustomer) {
                  mergeUpdates.allowedDiscountCustomer = inviteData.allowedDiscountCustomer;
                }
                if (typeof inviteData.maxPrintCount === 'number') {
                  mergeUpdates.maxPrintCount = inviteData.maxPrintCount;
                }
                await updateDoc(userRef, mergeUpdates);
                const mergedProfile = {
                  id: snap.id,
                  ...data,
                  ...(mergeUpdates as Partial<UserProfile>),
                };
                const nextActive = inviteData.active !== false;
                const nextPerms =
                  nextActive
                    ? inviteData.role === 'admin'
                      ? ROLE_PRESET_PERMISSIONS.admin
                      : { ...EMPTY_PERMISSIONS, ...(inviteData.permissions || {}) }
                    : EMPTY_PERMISSIONS;
                setCurrentUserProfile(mergedProfile);
                setAccountActive(nextActive);
                setPermissions(nextPerms);
                writeCachedSessionProfile({
                  uid: currentUser.uid,
                  profile: mergedProfile,
                  permissions: nextPerms,
                  accountActive: nextActive,
                });
                if (
                  persistedAdminUid === currentUser.uid &&
                  nextActive &&
                  hasAnyStaffPermission(nextPerms)
                ) {
                  setDashboardUnlocked(true);
                }
              } else {
                const isProvisionedStaff =
                  data.active !== false &&
                  (data.role !== 'customer' ||
                    hasAnyStaffPermission(data.permissions || EMPTY_PERMISSIONS));
                const nextActive = data.active !== false;
                const nextPerms =
                  (isTrustedForStaff || isProvisionedStaff) && nextActive
                    ? data.role === 'admin'
                      ? ROLE_PRESET_PERMISSIONS.admin
                      : { ...EMPTY_PERMISSIONS, ...(data.permissions || {}) }
                    : EMPTY_PERMISSIONS;
                setAccountActive(nextActive);
                setPermissions(nextPerms);
                writeCachedSessionProfile({
                  uid: currentUser.uid,
                  profile: resolvedProfile,
                  permissions: nextPerms,
                  accountActive: nextActive,
                });
                if (
                  persistedAdminUid === currentUser.uid &&
                  nextActive &&
                  hasAnyStaffPermission(nextPerms)
                ) {
                  setDashboardUnlocked(true);
                }
              }
            } else {
              writeCachedSessionProfile({
                uid: currentUser.uid,
                profile: resolvedProfile,
                permissions: ROLE_PRESET_PERMISSIONS.admin,
                accountActive: true,
              });
            }
          }
        } catch (err) {
          if (isOfflineError(err)) {
            if (attempt < 2) {
              await new Promise((res) => window.setTimeout(res, 1500));
              if (auth.currentUser?.uid === currentUser.uid) {
                return syncProfile(attempt + 1);
              }
            }
          } else {
            console.error('Profile sync error:', err);
          }
          // Preserve cached permissions on transient mobile refresh errors instead of logging staff out
          if (!isOwner && !cachedSession) {
            setPermissions(EMPTY_PERMISSIONS);
          }
        } finally {
          if (auth.currentUser?.uid === currentUser.uid) {
            setProfileSyncedUid(currentUser.uid);
          }
          setAuthReady(true);
        }
      };

      await syncProfile();
      });
    };

    void initAuthListener();

    const handleOnline = () => {
      ensureFirestoreOnline().finally(() => {
        if (auth.currentUser) {
          const u = auth.currentUser;
          if (u.emailVerified && isOwnerEmail(u.email)) {
            setPermissions(ROLE_PRESET_PERMISSIONS.admin);
            setAccountActive(true);
          }
          getDoc(doc(db, 'users', u.uid))
            .then((snap) => {
              if (snap.exists()) {
                const data = snap.data() as Omit<UserProfile, 'id'>;
                setCurrentUserProfile({ id: snap.id, ...data });
                if (!(u.emailVerified && isOwnerEmail(u.email))) {
                  const isProvisionedStaff =
                    data.active !== false &&
                    (data.role !== 'customer' ||
                      hasAnyStaffPermission(data.permissions || EMPTY_PERMISSIONS));
                  setAccountActive(data.active !== false);
                  if (
                    (u.emailVerified || isInternalStaffEmail(u.email) || isProvisionedStaff) &&
                    data.active !== false
                  ) {
                    setPermissions(
                      data.role === 'admin'
                        ? ROLE_PRESET_PERMISSIONS.admin
                        : { ...EMPTY_PERMISSIONS, ...(data.permissions || {}) },
                    );
                  } else {
                    setPermissions(EMPTY_PERMISSIONS);
                  }
                }
              }
            })
            .catch(() => {
              // ignore offline retry errors
            });
        }
      });
    };
    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      unsub?.();
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const effectiveUser: User | null =
    user ||
    (localOfflineSession
      ? ({
          uid: localOfflineSession.uid,
          email: localOfflineSession.email,
          displayName: localOfflineSession.displayName,
          emailVerified: true,
        } as User)
      : null);
  const isLocalOfflineOwner = Boolean(localOfflineSession && localOfflineSession.isOwner !== false);
  const canAccessAdmin =
    isLocalOfflineOwner ||
    Boolean(localOfflineSession?.permissions && hasAnyStaffPermission(localOfflineSession.permissions)) ||
    (accountActive && hasAnyStaffPermission(permissions));
  const isOwner =
    isLocalOfflineOwner || Boolean(user?.emailVerified && isOwnerEmail(user?.email));

  // Sync verified online staff permissions into local server credentials so offline login matches online permissions
  useEffect(() => {
    if (!isLocalLanOrigin() || !user || !currentUserProfile) return;
    let pendingPass = '';
    try {
      pendingPass = sessionStorage.getItem('mtc_pending_local_pass') || '';
    } catch {
      pendingPass = '';
    }
    if (!pendingPass) return;
    try {
      sessionStorage.removeItem('mtc_pending_local_pass');
    } catch {
      // ignore
    }
    void getLocalAuthHeaders(true).then((headers) =>
      fetch(`${window.location.origin}/api/local/save-local-credential`, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          uid: user.uid,
          email: user.email || currentUserProfile.email,
          username: currentUserProfile.username || (user.email || '').split('@')[0],
          displayName: currentUserProfile.displayName || user.displayName || '',
          role: currentUserProfile.role,
          permissions: currentUserProfile.permissions,
          granularPermissions: currentUserProfile.granularPermissions || null,
          password: pendingPass,
        }),
      }),
    ).catch(() => {});
  }, [user, currentUserProfile]);

  // Automatically push fresh Firebase Auth ID token to the Local LAN Server so background Delta Sync runs continuously
  useEffect(() => {
    if (!isLocalLanOrigin() || !user) return;
    let active = true;
    const pushToken = async () => {
      try {
        const token = await user.getIdToken();
        if (!active || !token) return;
        await fetch(`${window.location.origin}/api/local/auth-token`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
      } catch {
        // ignore if offline
      }
    };
    void pushToken();
    const timer = window.setInterval(() => void pushToken(), 40 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [user]);

  // Track which Firestore collections have received an authoritative server-confirmed snapshot
  // and the last React array reference mirrored to Local SQLite (incremental, zero-lag mirroring).
  const loadedCloudColsRef = useRef<Set<string>>(new Set());
  const lastMirroredRefsRef = useRef<Record<string, unknown[]>>({});

  const markCloudColLoaded = (col: string, fromCache = false) => {
    if (!fromCache) {
      loadedCloudColsRef.current.add(col);
    }
  };

  useEffect(() => {
    if (!user) {
      loadedCloudColsRef.current.clear();
      lastMirroredRefsRef.current = {};
    }
  }, [user]);

  // Automatically mirror ONLY changed server-confirmed Firebase collections into Local SQLite
  // (includes emptied [] collections so deletions & clearing sync immediately without re-sending unchanged tables!)
  useEffect(() => {
    if (!isLocalLanOrigin() || !user || !canAccessAdmin) return;
    if (loadedCloudColsRef.current.size === 0) return;

    const allCollections: Record<string, unknown[]> = {
      products: remoteProducts,
      store_categories: storeCategories,
      invoices,
      quotations,
      maintenance: tickets,
      orders,
      customers_ledger: customersLedger,
      suppliers,
      purchases,
      expenses,
      customer_receipts: receipts,
      returns_ledger: returnsLedger,
      treasury_transfers: transfers,
      technicians,
      shortages,
      feedback: feedbackList,
    };

    const queryLimits: Record<string, number> = {
      invoices: 300,
      quotations: 120,
      maintenance: 100,
      orders: 100,
      customers_ledger: 3000,
      suppliers: 1000,
      purchases: 200,
      expenses: 250,
      customer_receipts: 250,
      returns_ledger: 120,
      treasury_transfers: 80,
      shortages: 200,
      feedback: 80,
    };

    const dirtyEntries: [string, unknown[]][] = [];
    for (const [col, arr] of Object.entries(allCollections)) {
      if (!loadedCloudColsRef.current.has(col)) continue;
      if (lastMirroredRefsRef.current[col] === arr) continue;
      dirtyEntries.push([col, arr]);
    }
    if (dirtyEntries.length === 0 || pendingImportProgress) return;

    let idleHandle: number | null = null;
    const runMirror = () => {
      const cleanVal = (v: unknown): unknown => {
        if (v === null || v === undefined) return v;
        if (typeof v === 'object') {
          const obj = v as Record<string, unknown>;
          if (typeof obj.toDate === 'function') {
            return (obj.toDate as () => Date)().toISOString();
          }
          if (Array.isArray(v)) return v.map(cleanVal);
          const out: Record<string, unknown> = {};
          for (const [k, val] of Object.entries(obj)) {
            if (val !== undefined) out[k] = cleanVal(val);
          }
          return out;
        }
        return v;
      };
      const collectionsPayload: Record<string, unknown> = {};
      const partialCollections: string[] = [];
      for (const [col, arr] of dirtyEntries) {
        collectionsPayload[col] = cleanVal(arr);
        if (queryLimits[col] && arr.length >= queryLimits[col]) {
          partialCollections.push(col);
        }
      }
      void getLocalAuthHeaders(true)
        .then((headers) =>
          fetch(`${window.location.origin}/api/local/mirror-from-app`, {
            method: 'POST',
            credentials: 'same-origin',
            headers,
            body: JSON.stringify({ collections: collectionsPayload, partialCollections }),
          }),
        )
        .then((r) => {
          if (r.ok) {
            for (const [col, arr] of dirtyEntries) {
              lastMirroredRefsRef.current[col] = arr;
            }
          }
        })
        .catch(() => {});
    };

    const timer = window.setTimeout(() => {
      const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
        .requestIdleCallback;
      if (typeof ric === 'function') {
        idleHandle = ric(runMirror, { timeout: 3500 });
      } else {
        runMirror();
      }
    }, 3000);

    return () => {
      window.clearTimeout(timer);
      if (idleHandle !== null) {
        const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
        cic?.(idleHandle);
      }
    };
  }, [
    user,
    canAccessAdmin,
    remoteProducts,
    storeCategories,
    invoices,
    quotations,
    tickets,
    orders,
    customersLedger,
    suppliers,
    purchases,
    expenses,
    receipts,
    returnsLedger,
    transfers,
    technicians,
    shortages,
    feedbackList,
    pendingImportProgress,
  ]);

  // When running on the Local LAN Server without internet, bootstrap locally stored SQLite records
  useEffect(() => {
    if (!localOfflineSession || !isLocalLanOrigin()) return;
    let active = true;
    void getLocalAuthHeaders(false)
      .then((headers) =>
        fetch(`${window.location.origin}/api/local/bootstrap`, {
          cache: 'no-store',
          credentials: 'same-origin',
          headers,
        }),
      )
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { ok?: boolean; collections?: Record<string, unknown[]> } | null) => {
        if (!active || !json?.ok || !json.collections) return;
        const c = json.collections;
        if (Array.isArray(c.products)) setRemoteProducts(c.products as Product[]);
        if (Array.isArray(c.store_categories)) setStoreCategories(c.store_categories as StoreCategory[]);
        if (Array.isArray(c.invoices)) setInvoices(c.invoices as Invoice[]);
        if (Array.isArray(c.quotations)) setQuotations(c.quotations as Quotation[]);
        if (Array.isArray(c.maintenance)) setTickets(c.maintenance as MaintenanceTicket[]);
        if (Array.isArray(c.orders)) setOrders(c.orders as OrderRecord[]);
        if (Array.isArray(c.customers_ledger)) setCustomersLedger(c.customers_ledger as CustomerLedger[]);
        if (Array.isArray(c.suppliers)) setSuppliers(c.suppliers as Supplier[]);
        if (Array.isArray(c.purchases)) setPurchases(c.purchases as PurchaseRecord[]);
        if (Array.isArray(c.expenses)) setExpenses(c.expenses as ExpenseRecord[]);
        if (Array.isArray(c.customer_receipts)) setReceipts(c.customer_receipts as CustomerReceiptRecord[]);
        if (Array.isArray(c.returns_ledger)) setReturnsLedger(c.returns_ledger as ReturnRecord[]);
        if (Array.isArray(c.treasury_transfers)) setTransfers(c.treasury_transfers as TreasuryTransfer[]);
        if (Array.isArray(c.technicians)) setTechnicians(c.technicians as Technician[]);
        if (Array.isArray(c.shortages)) setShortages(c.shortages as ShortageItem[]);
        if (Array.isArray(c.feedback)) setFeedbackList(c.feedback as FeedbackItem[]);
      })
      .catch(() => {
        // ignore if server unavailable
      });
    return () => {
      active = false;
    };
  }, [localOfflineSession]);

  const handleOfflineLocalLogin = async (
    email: string,
    password: string,
    portal: 'owner' | 'staff' = 'owner',
  ): Promise<{ ok: boolean; message?: string }> => {
    if (!isLocalLanOrigin()) return { ok: false, message: 'متاح فقط على السيرفر المحلي.' };
    try {
      const resp = await fetch(`${window.location.origin}/api/local/offline-login`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, portal }),
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        message?: string;
        localSession?: LocalOfflineSession;
      };
      if (!resp.ok || !json.ok || !json.localSession) {
        return { ok: false, message: json.message || 'اسم المستخدم أو كلمة المرور غير صحيحة.' };
      }
      const sess = json.localSession;
      setLocalOfflineSession(sess);
      const isOffOwner = sess.isOwner !== false;
      const resolvedPerms = isOffOwner
        ? ROLE_PRESET_PERMISSIONS.admin
        : { ...EMPTY_PERMISSIONS, ...(sess.permissions || {}) };
      try {
        sessionStorage.setItem(LOCAL_OFFLINE_SESSION_KEY, JSON.stringify(sess));
        sessionStorage.setItem(LOCAL_UNLOCKED_SESSION_KEY, '1');
        localStorage.setItem(SESSION_LAST_VIEW_KEY, 'admin');
      } catch {
        // ignore
      }
      if (isOffOwner) setOwnerDevicePinned(true);
      setPermissions(resolvedPerms);
      setAccountActive(true);
      setDashboardUnlocked(true);
      setProfileSyncedUid(sess.uid);
      setView('admin');
      showToast(
        isOffOwner
          ? 'تم الدخول بنجاح إلى لوحة المالك بالوضع المحلي (محمي بكلمة المرور)'
          : `مرحباً ${sess.displayName} — تم الدخول المحلي بنفس صلاحياتك`,
        'success',
      );
      return { ok: true };
    } catch {
      return { ok: false, message: 'تعذّر الاتصال بالسيرفر المحلي.' };
    }
  };

  // Real-time /users/{uid} listener so any permission/role/active change by Admin takes effect immediately
  useEffect(() => {
    if (!authReady || !user) return;
    const currentUid = user.uid;
    const isOwnerUser = Boolean(user.emailVerified && isOwnerEmail(user.email));
    const unsubProfile = onSnapshot(
      doc(db, 'users', currentUid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Omit<UserProfile, 'id'>;
        setCurrentUserProfile({ id: snap.id, ...data });
        if (!isOwnerUser) {
          const isProvisionedStaff =
            data.active !== false &&
            (data.role !== 'customer' ||
              hasAnyStaffPermission(data.permissions || EMPTY_PERMISSIONS));
          const trusted =
            Boolean(user.emailVerified) ||
            isInternalStaffEmail(user.email) ||
            isProvisionedStaff;
          setAccountActive(data.active !== false);
          if (trusted && data.active !== false) {
            setPermissions(
              data.role === 'admin'
                ? ROLE_PRESET_PERMISSIONS.admin
                : { ...EMPTY_PERMISSIONS, ...(data.permissions || {}) },
            );
          } else {
            setPermissions(EMPTY_PERMISSIONS);
          }
        }
        setProfileSyncedUid(currentUid);
      },
      (err) => {
        if (auth.currentUser?.uid === currentUid) {
          console.warn('Live user profile listener error:', err);
        }
      },
    );
    return () => unsubProfile();
  }, [authReady, user]);

  // Temporarily detach public storefront so the home screen opens directly on Login (Owner / Staff)
  const STOREFRONT_DETACHED = true;

  // Keep dashboard unlocked seamlessly on refresh for already-authenticated owner/staff
  useEffect(() => {
    if (!authReady || pendingDashboardAuth) return;
    if (STOREFRONT_DETACHED && effectiveUser && canAccessAdmin && (!isLocalLanOrigin() || isLocalSessionUnlocked())) {
      if (!dashboardUnlocked) setDashboardUnlocked(true);
      if (view !== 'admin') setView('admin');
      return;
    }
    if (view !== 'admin') return;
    if (!effectiveUser) {
      setView('home');
      return;
    }
    if (canAccessAdmin && !dashboardUnlocked) {
      setDashboardUnlocked(true);
      return;
    }
    if (
      !canAccessAdmin &&
      profileSyncedUid === effectiveUser.uid &&
      !isOwnerEmail(effectiveUser.email)
    ) {
      setDashboardUnlocked(false);
      setView('home');
    }
  }, [authReady, pendingDashboardAuth, view, effectiveUser, canAccessAdmin, dashboardUnlocked, profileSyncedUid]);

  // Complete role-gated Dashboard unlock after Firestore profile & permissions finish syncing
  useEffect(() => {
    if (!pendingDashboardAuth || !authReady || !user) return;
    if (user.uid !== pendingDashboardAuth.uid || profileSyncedUid !== user.uid) return;

    const { portal } = pendingDashboardAuth;
    setPendingDashboardAuth(null);

    if (portal === 'owner') {
      if (isOwner) {
        const displayName = currentUserProfile?.displayName || user.displayName || user.email || '';
        const pinnedNow = isOwnerDevicePinned();
        setOwnerDevicePinned(pinnedNow);
        setDashboardUnlocked(true);
        setView('admin');
        try {
          if (isLocalLanOrigin()) sessionStorage.setItem(LOCAL_UNLOCKED_SESSION_KEY, '1');
          localStorage.setItem(SESSION_DASHBOARD_UID_KEY, user.uid);
          localStorage.setItem(SESSION_LAST_VIEW_KEY, 'admin');
        } catch {
          // ignore
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
        showToast(
          pinnedNow
            ? t(
                `مرحباً ${displayName} — تم تثبيت حساب المالك على هذا الهاتف للفتح المباشر`,
                `Welcome ${displayName} — Owner account pinned on this device`,
              )
            : t(
                `مرحباً ${displayName} — تم فتح لوحة التحكم بصلاحيات المالك الكاملة`,
                `Welcome ${displayName} — Owner Dashboard unlocked`,
              ),
          'admin',
        );
      } else if (!user.emailVerified && isOwnerEmail(user.email)) {
        setDashboardUnlocked(false);
        setView('admin');
        showToast(
          t(
            'يرجى تفعيل بريد المالك الإلكتروني أو الدخول عبر Google مرة واحدة لفتح لوحة التحكم',
            'Please verify the owner email or sign in once with Google to open the Dashboard',
          ),
          'warning',
        );
      } else {
        setDashboardUnlocked(false);
        if (view === 'admin') setView('home');
        void signOutUser();
        showToast(
          t(
            'هذا المدخل مخصص لحساب المالك فقط — لدخول الموظفين المصرح لهم استخدم زر «دخول المصرح لهم»',
            'This portal is restricted to the system owner — staff should use Authorized Staff Sign In',
          ),
          'error',
        );
      }
      return;
    }

    if (portal === 'staff') {
      if (canAccessAdmin && !isOwner) {
        const roleLabel = currentUserProfile?.role
          ? ROLE_LABELS[currentUserProfile.role]
          : t('موظف', 'Staff');
        const displayName =
          currentUserProfile?.displayName ||
          currentUserProfile?.username ||
          user.displayName ||
          user.email ||
          '';
        setDashboardUnlocked(true);
        setView('admin');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        showToast(
          t(
            `مرحباً ${displayName} — تم فتح لوحة التحكم بصلاحيات (${roleLabel})`,
            `Welcome ${displayName} — Dashboard unlocked (${roleLabel})`,
          ),
          'admin',
        );
      } else if (isOwner) {
        setDashboardUnlocked(false);
        if (view === 'admin') setView('home');
        void signOutUser();
        showToast(
          t(
            'لدخول المالك استخدم رمز «لوحة التحكم» المجاور',
            'Please use the Dashboard button for Owner login',
          ),
          'warning',
        );
      } else if (!accountActive) {
        setDashboardUnlocked(false);
        if (view === 'admin') setView('home');
        void signOutUser();
        showToast(
          t(
            'هذا الحساب موقوف حالياً — تواصل مع المالك لتفعيله',
            'This account is currently suspended — contact the owner',
          ),
          'error',
        );
      } else {
        setDashboardUnlocked(false);
        if (view === 'admin') setView('home');
        void signOutUser();
        showToast(
          t(
            'هذا الحساب غير مصرح له بدخول المصرح لهم — تواصل مع المالك لمنح الصلاحيات',
            'This account is not authorized for Staff access — contact the owner',
          ),
          'error',
        );
      }
      return;
    }

    // Customer portal: always stay on customer-facing views (never auto-jump into admin)
    const customerName =
      currentUserProfile?.displayName ||
      user.displayName ||
      extractPhoneFromCustomerEmail(user.email) ||
      user.email ||
      '';
    showToast(
      t(
        `أهلاً بك ${customerName} — تم تسجيل دخول العميل بنجاح`,
        `Welcome ${customerName} — Customer signed in`,
      ),
      'success',
    );
  }, [
    pendingDashboardAuth,
    authReady,
    user,
    profileSyncedUid,
    canAccessAdmin,
    isOwner,
    accountActive,
    currentUserProfile,
    view,
  ]);

  // Load public catalog
  const loadProducts = async () => {
    const path = 'products';
    try {
      const snap = await getDocs(collection(db, path));
      const list: Product[] = snap.docs.map((d) => {
        const raw = d.data() as Omit<Product, 'id'>;
        const effectiveQty = getEffectiveStockQty(raw);
        return {
          id: d.id,
          ...raw,
          stockQty: effectiveQty,
          specs: stripNegStockTag(raw.specs),
        };
      });
      if (!snap.metadata.fromCache || navigator.onLine) {
        markCloudColLoaded('products', snap.metadata.fromCache);
      }
      setRemoteProducts(list);
    } catch (error) {
      console.warn('Products load error (falling back to starter catalog):', error);
    } finally {
      setCatalogLoaded(true);
    }
  };

  useEffect(() => {
    loadProducts();
  }, []);

  // Live public custom store categories listener
  useEffect(() => {
    const q = query(collection(db, 'store_categories'), orderBy('createdAt', 'asc'), limit(100));
    const unsub = onSnapshot(
      q,
      (snap) => {
        markCloudColLoaded('store_categories', snap.metadata.fromCache);
        setStoreCategories(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StoreCategory, 'id'>),
          })),
        );
      },
      (err) => {
        console.warn('Store categories listener error:', err);
      },
    );
    return () => unsub();
  }, []);

  const uid = user?.uid ?? null;
  const isProvisionedStaffProfile = Boolean(
    currentUserProfile &&
      currentUserProfile.active !== false &&
      (currentUserProfile.role !== 'customer' ||
        hasAnyStaffPermission(currentUserProfile.permissions || EMPTY_PERMISSIONS)),
  );
  const emailVerifiedOrStaff = Boolean(
    user &&
      (user.emailVerified ||
        isInternalStaffEmail(user.email) ||
        isPhoneCustomerEmail(user.email) ||
        isProvisionedStaffProfile),
  );
  const listenersReady = Boolean(
    authReady && uid && emailVerifiedOrStaff && accountActive && (isOwner || profileSyncedUid === uid),
  );
  // Heavy admin ERP collections only subscribe while the user is inside the Admin Dashboard
  // (keeps Store, Home, Maintenance, and Tracking pages instant and lightweight).
  const adminListenersReady = Boolean(listenersReady && (view === 'admin' || dashboardUnlocked));

  // Live orders & maintenance listeners
  useEffect(() => {
    if (!listenersReady || !uid) {
      setOrders([]);
      setTickets([]);
      return;
    }

    const ordersQuery =
      permissions.manageOrders || permissions.viewDailyReport || permissions.viewFinancialTotals
        ? query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(100))
        : query(
            collection(db, 'orders'),
            where('ownerId', '==', uid),
            orderBy('createdAt', 'desc'),
            limit(50),
          );

    const ticketsQuery =
      permissions.manageMaintenance || permissions.viewDailyReport || permissions.viewFinancialTotals
        ? query(collection(db, 'maintenance'), orderBy('createdAt', 'desc'), limit(100))
        : query(
            collection(db, 'maintenance'),
            where('ownerId', '==', uid),
            orderBy('createdAt', 'desc'),
            limit(50),
          );

    let ordersInitialized = false;
    let ticketsInitialized = false;
    const prevTicketMap = new Map<string, { status: TicketStatus; hasSig: boolean }>();

    const unsubOrders = onSnapshot(
      ordersQuery,
      (snap) => {
        if (ordersInitialized) {
          const added = snap
            .docChanges()
            .filter((c) => c.type === 'added')
            .map((c) => c.doc.data() as Omit<OrderRecord, 'id'>);
          if (added.length > 0 && permissions.manageOrders) {
            const first = added[0];
            if (soundEnabledRef.current) playTransactionAlert('new');
            showToast(`طلب شراء جديد: ${first.orderCode} — ${first.customerName}`, 'admin');
          }
        }
        ordersInitialized = true;
        if (permissions.manageOrders || permissions.viewDailyReport || permissions.viewFinancialTotals) {
          markCloudColLoaded('orders', snap.metadata.fromCache);
        }
        setOrders(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<OrderRecord, 'id'>),
          })),
        );
      },
      (error) => {
        if (auth.currentUser?.uid === uid) console.error('Orders listener error:', error);
      },
    );

    const unsubTickets = onSnapshot(
      ticketsQuery,
      (snap) => {
        if (ticketsInitialized) {
          snap.docChanges().forEach((change) => {
            const data = change.doc.data() as Omit<MaintenanceTicket, 'id'>;
            const prev = prevTicketMap.get(change.doc.id);
            const hasSig = Boolean(data.customerSignature);

            if (change.type === 'added' && permissions.manageMaintenance) {
              if (soundEnabledRef.current) playTransactionAlert('new');
              showToast(`تذكرة صيانة جديدة: ${data.ticketCode} — ${data.customerName}`, 'admin');
            } else if (change.type === 'modified' && prev) {
              if (
                permissions.manageMaintenance &&
                ((!prev.hasSig && hasSig) ||
                  (prev.status === 'quoted' && data.status === 'in_progress'))
              ) {
                if (soundEnabledRef.current) playTransactionAlert('signed');
                showToast(
                  `وقّع العميل ووافق على عرض السعر (${data.ticketCode})`,
                  'success',
                );
              } else if (
                data.ownerId === uid &&
                prev.status !== data.status &&
                (data.status === 'quoted' || data.status === 'ready')
              ) {
                if (soundEnabledRef.current) playTransactionAlert('signed');
                showToast(
                  data.status === 'quoted'
                    ? `عرض السعر جاهز للتوقيع على التذكرة ${data.ticketCode}`
                    : `جهازك جاهز للتسليم — الفاتورة جاهزة للعرض والطباعة (${data.ticketCode})`,
                  'customer',
                );
              }
            }
          });
        }
        prevTicketMap.clear();
        snap.docs.forEach((d) => {
          const data = d.data() as Omit<MaintenanceTicket, 'id'>;
          prevTicketMap.set(d.id, {
            status: data.status,
            hasSig: Boolean(data.customerSignature),
          });
        });
        ticketsInitialized = true;
        if (permissions.manageMaintenance || permissions.viewDailyReport || permissions.viewFinancialTotals) {
          markCloudColLoaded('maintenance', snap.metadata.fromCache);
        }
        setTickets(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<MaintenanceTicket, 'id'>),
          })),
        );
      },
      (error) => {
        if (auth.currentUser?.uid === uid) console.error('Tickets listener error:', error);
      },
    );

    return () => {
      unsubOrders();
      unsubTickets();
    };
  }, [
    listenersReady,
    uid,
    permissions.manageOrders,
    permissions.manageMaintenance,
    permissions.viewDailyReport,
    permissions.viewFinancialTotals,
  ]);

  // Live technicians listener
  useEffect(() => {
    if (!listenersReady || !uid || !permissions.manageTechnicians) {
      setTechnicians([]);
      return;
    }
    const q = query(collection(db, 'technicians'), limit(50));
    return onSnapshot(
      q,
      (snap) => {
        markCloudColLoaded('technicians', snap.metadata.fromCache);
        setTechnicians(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Technician, 'id'>),
          })),
        );
      },
      (err) => {
        if (auth.currentUser?.uid === uid) console.error('Technicians listener error:', err);
      },
    );
  }, [listenersReady, uid, permissions.manageTechnicians]);

  // Live invoices listener
  useEffect(() => {
    if (
      !adminListenersReady ||
      !uid ||
      !(permissions.manageInvoices || permissions.viewDailyReport || permissions.viewFinancialTotals)
    ) {
      setInvoices([]);
      return;
    }
    let initialized = false;
    const q = query(collection(db, 'invoices'), orderBy('createdAt', 'desc'), limit(300));
    return onSnapshot(
      q,
      (snap) => {
        if (initialized) {
          const addedOther = snap
            .docChanges()
            .filter((c) => c.type === 'added')
            .map((c) => c.doc.data() as Omit<Invoice, 'id'>)
            .filter((inv) => inv.createdBy !== uid);
          if (addedOther.length > 0) {
            const first = addedOther[0];
            if (soundEnabledRef.current) playTransactionAlert('new');
            showToast(
              `إشعار إداري: فاتورة جديدة ${first.invoiceCode} بواسطة ${first.createdByName}`,
              'admin',
            );
          }
        }
        initialized = true;
        markCloudColLoaded('invoices', snap.metadata.fromCache);
        setInvoices(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Invoice, 'id'>),
          })),
        );
      },
      (err) => {
        if (auth.currentUser?.uid === uid) console.error('Invoices listener error:', err);
      },
    );
  }, [
    adminListenersReady,
    uid,
    permissions.manageInvoices,
    permissions.viewDailyReport,
    permissions.viewFinancialTotals,
  ]);

  // Live quotations listener
  useEffect(() => {
    if (
      !adminListenersReady ||
      !uid ||
      !(
        permissions.manageQuotations ||
        permissions.manageInvoices ||
        permissions.viewDailyReport ||
        permissions.viewFinancialTotals
      )
    ) {
      setQuotations([]);
      return;
    }
    let initialized = false;
    const q = query(collection(db, 'quotations'), orderBy('createdAt', 'desc'), limit(120));
    return onSnapshot(
      q,
      (snap) => {
        if (initialized) {
          const addedOther = snap
            .docChanges()
            .filter((c) => c.type === 'added')
            .map((c) => c.doc.data() as Omit<Quotation, 'id'>)
            .filter((qt) => qt.createdBy !== uid);
          if (addedOther.length > 0) {
            const first = addedOther[0];
            if (soundEnabledRef.current) playTransactionAlert('new');
            showToast(
              `إشعار إداري: عرض سعر جديد ${first.quotationCode} بواسطة ${first.createdByName}`,
              'admin',
            );
          }
        }
        initialized = true;
        markCloudColLoaded('quotations', snap.metadata.fromCache);
        setQuotations(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Quotation, 'id'>),
          })),
        );
      },
      (err) => {
        if (auth.currentUser?.uid === uid) console.error('Quotations listener error:', err);
      },
    );
  }, [
    adminListenersReady,
    uid,
    permissions.manageQuotations,
    permissions.manageInvoices,
    permissions.viewDailyReport,
    permissions.viewFinancialTotals,
  ]);

  // Live Accounting, Customers & Suppliers listeners (strictly hidden from customers; scoped by RBAC)
  useEffect(() => {
    const canReadSuppliers =
      isOwner ||
      permissions.manageSuppliers ||
      permissions.manageAccounting ||
      permissions.manageInvoices ||
      permissions.viewDailyReport ||
      permissions.viewFinancialTotals;
    const canReadPurchases =
      isOwner ||
      permissions.manageInvoices ||
      permissions.manageSuppliers ||
      permissions.manageAccounting ||
      permissions.viewDailyReport ||
      permissions.viewFinancialTotals;
    const canReadCustomersLedger =
      isOwner ||
      permissions.manageAccounting ||
      permissions.manageInvoices ||
      permissions.manageQuotations ||
      permissions.manageOrders ||
      permissions.manageUsers ||
      permissions.viewDailyReport ||
      permissions.viewFinancialTotals;
    const canReadAccounting =
      isOwner ||
      permissions.manageAccounting ||
      permissions.viewDailyReport ||
      permissions.viewFinancialTotals;

    if (
      !adminListenersReady ||
      !uid ||
      !(canReadSuppliers || canReadPurchases || canReadCustomersLedger || canReadAccounting)
    ) {
      setSuppliers([]);
      setCustomersLedger([]);
      setPurchases([]);
      setExpenses([]);
      setReceipts([]);
      setReturnsLedger([]);
      setTransfers([]);
      return;
    }

    const unsubs: (() => void)[] = [];

    if (canReadSuppliers) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'suppliers'), limit(1000)),
          (snap) => {
            markCloudColLoaded('suppliers', snap.metadata.fromCache);
            setSuppliers(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Supplier, 'id'>) })),
            );
          },
          (err) => {
            if (auth.currentUser?.uid === uid) console.error('Suppliers listener error:', err);
          },
        ),
      );
    } else {
      setSuppliers([]);
    }

    if (canReadPurchases) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'purchases'), orderBy('createdAt', 'desc'), limit(200)),
          (snap) => {
            markCloudColLoaded('purchases', snap.metadata.fromCache);
            setPurchases(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PurchaseRecord, 'id'>) })),
            );
          },
          (err) => {
            if (auth.currentUser?.uid === uid) console.error('Purchases listener error:', err);
          },
        ),
      );
    } else {
      setPurchases([]);
    }

    if (canReadCustomersLedger) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'customers_ledger'), limit(3000)),
          (snap) => {
            markCloudColLoaded('customers_ledger', snap.metadata.fromCache);
            setCustomersLedger(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CustomerLedger, 'id'>) })),
            );
          },
          (err) => {
            if (auth.currentUser?.uid === uid) console.error('Customers ledger listener error:', err);
          },
        ),
      );
    } else {
      setCustomersLedger([]);
    }

    if (canReadAccounting) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'expenses'), orderBy('createdAt', 'desc'), limit(250)),
          (snap) => {
            markCloudColLoaded('expenses', snap.metadata.fromCache);
            setExpenses(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExpenseRecord, 'id'>) })),
            );
          },
          (err) => {
            if (auth.currentUser?.uid === uid) console.error('Expenses listener error:', err);
          },
        ),
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'customer_receipts'), orderBy('createdAt', 'desc'), limit(250)),
          (snap) => {
            markCloudColLoaded('customer_receipts', snap.metadata.fromCache);
            setReceipts(
              snap.docs.map((d) => ({
                id: d.id,
                ...(d.data() as Omit<CustomerReceiptRecord, 'id'>),
              })),
            );
          },
          (err) => {
            if (auth.currentUser?.uid === uid) console.error('Receipts listener error:', err);
          },
        ),
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'returns_ledger'), orderBy('createdAt', 'desc'), limit(120)),
          (snap) => {
            markCloudColLoaded('returns_ledger', snap.metadata.fromCache);
            setReturnsLedger(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReturnRecord, 'id'>) })),
            );
          },
          (err) => {
            if (auth.currentUser?.uid === uid) console.error('Returns listener error:', err);
          },
        ),
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'treasury_transfers'), orderBy('createdAt', 'desc'), limit(80)),
          (snap) => {
            markCloudColLoaded('treasury_transfers', snap.metadata.fromCache);
            setTransfers(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TreasuryTransfer, 'id'>) })),
            );
          },
          (err) => {
            if (auth.currentUser?.uid === uid) console.error('Transfers listener error:', err);
          },
        ),
      );
    } else {
      setExpenses([]);
      setReceipts([]);
      setReturnsLedger([]);
      setTransfers([]);
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [
    adminListenersReady,
    uid,
    isOwner,
    permissions.manageAccounting,
    permissions.manageSuppliers,
    permissions.manageInvoices,
    permissions.manageQuotations,
    permissions.manageOrders,
    permissions.manageUsers,
    permissions.viewDailyReport,
    permissions.viewFinancialTotals,
  ]);

  // Live Feedback listener (Owner & User Managers)
  useEffect(() => {
    if (!adminListenersReady || !uid || !(isOwner || permissions.manageUsers)) {
      setFeedbackList([]);
      return;
    }

    let feedbackInit = false;
    const unsubFeedback = onSnapshot(
      query(collection(db, 'feedback'), orderBy('createdAt', 'desc'), limit(80)),
      (snap) => {
        if (feedbackInit) {
          const added = snap
            .docChanges()
            .filter((c) => c.type === 'added')
            .map((c) => c.doc.data() as Omit<FeedbackItem, 'id'>);
          if (added.length > 0) {
            const first = added[0];
            if (soundEnabledRef.current) playTransactionAlert('new');
            showToast(
              first.kind === 'complaint'
                ? `شكوى جديدة من العميل ${first.customerName} — يرجى المراجعة فوراً`
                : `رأي وتقييم جديد من العميل ${first.customerName}`,
              first.kind === 'complaint' ? 'error' : 'warning',
            );
          }
        }
        feedbackInit = true;
        markCloudColLoaded('feedback', snap.metadata.fromCache);
        setFeedbackList(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<FeedbackItem, 'id'>) })),
        );
      },
      (err) => {
        if (auth.currentUser?.uid === uid) console.error('Feedback listener error:', err);
      },
    );

    return () => {
      unsubFeedback();
    };
  }, [adminListenersReady, uid, isOwner, permissions.manageUsers]);

  // Live Daily Activity Logs listener (Owner, User Managers & Daily Report viewers)
  useEffect(() => {
    if (
      !adminListenersReady ||
      !uid ||
      !(isOwner || permissions.manageUsers || permissions.viewDailyReport)
    ) {
      setDailyLogs([]);
      return;
    }

    let logsInit = false;
    const unsubLogs = onSnapshot(
      query(collection(db, 'daily_activity_logs'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => {
        const todayKey = getTodayDayKey();
        const allDocs = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<DailyActivityLog, 'id'>),
        }));

        // Automatically purge expired daily logs after 12:00 AM midnight (Owner cleanup)
        if (isOwner) {
          const expired = allDocs.filter((l) => l.dayKey && l.dayKey < todayKey);
          expired.forEach((oldLog) => {
            deleteDoc(doc(db, 'daily_activity_logs', oldLog.id)).catch(() => {
              // ignore concurrent cleanup errors
            });
          });
        }

        if (logsInit && isOwner) {
          const added = snap
            .docChanges()
            .filter((c) => c.type === 'added')
            .map((c) => c.doc.data() as Omit<DailyActivityLog, 'id'>)
            .filter((l) => l.actorUid !== uid && l.dayKey === todayKey);
          if (added.length > 0) {
            const first = added[0];
            if (soundEnabledRef.current) playTransactionAlert('new');
            showToast(`سجل يومي: ${first.actorName} — ${first.summary}`, 'admin');
          }
        }
        logsInit = true;
        setDailyLogs(allDocs.filter((l) => l.dayKey === todayKey));
      },
      (err) => {
        if (auth.currentUser?.uid === uid) console.error('Daily logs listener error:', err);
      },
    );

    return () => {
      unsubLogs();
    };
  }, [adminListenersReady, uid, isOwner, permissions.manageUsers, permissions.viewDailyReport]);

  // Live users & staff invites RBAC directory listeners
  useEffect(() => {
    if (!adminListenersReady || !uid || !permissions.manageUsers) {
      setUsersList([]);
      setStaffInvites([]);
      return;
    }
    const qUsers = query(collection(db, 'users'), limit(100));
    const unsubUsers = onSnapshot(
      qUsers,
      (snap) => {
        setUsersList(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<UserProfile, 'id'>),
          })),
        );
      },
      (err) => {
        if (auth.currentUser?.uid === uid) console.error('Users listener error:', err);
      },
    );
    const qInvites = query(collection(db, 'staff_invites'), limit(100));
    const unsubInvites = onSnapshot(
      qInvites,
      (snap) => {
        setStaffInvites(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StaffInvite, 'id'>),
          })),
        );
      },
      (err) => {
        if (auth.currentUser?.uid === uid) console.error('Staff invites listener error:', err);
      },
    );
    return () => {
      unsubUsers();
      unsubInvites();
    };
  }, [adminListenersReady, uid, permissions.manageUsers]);

  // Live Manual Shortages register listener
  useEffect(() => {
    const canReadShortages =
      isOwner ||
      permissions.manageProducts ||
      permissions.manageSuppliers ||
      permissions.manageInvoices;
    if (!adminListenersReady || !uid || !canReadShortages) {
      setShortages([]);
      return;
    }
    const qShortages = query(collection(db, 'shortages'), orderBy('createdAt', 'desc'), limit(200));
    const unsubShortages = onSnapshot(
      qShortages,
      (snap) => {
        markCloudColLoaded('shortages', snap.metadata.fromCache);
        setShortages(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ShortageItem, 'id'>),
          })),
        );
      },
      (err) => {
        if (auth.currentUser?.uid === uid) console.error('Shortages listener error:', err);
      },
    );
    return () => unsubShortages();
  }, [
    adminListenersReady,
    uid,
    isOwner,
    permissions.manageProducts,
    permissions.manageSuppliers,
    permissions.manageInvoices,
  ]);

  const products = remoteProducts;

  // Store & Home show ONLY in-stock items (out-of-stock / depleted items are hidden from customers)
  const availableStoreProducts = useMemo(
    () => products.filter((p) => p.stockQty > 0 && p.status !== 'out_of_stock'),
    [products],
  );

  const allCategorySlugs = useMemo<ProductCategory[]>(() => {
    const seen = new Set<string>(BUILT_IN_CATEGORY_KEYS);
    const ordered: ProductCategory[] = [...BUILT_IN_CATEGORY_KEYS];
    for (const c of storeCategories) {
      if (c.slug && !seen.has(c.slug)) {
        seen.add(c.slug);
        ordered.push(c.slug);
      }
    }
    return ordered;
  }, [storeCategories]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: availableStoreProducts.length,
    };
    for (const slug of allCategorySlugs) {
      counts[slug] = 0;
    }
    for (const p of availableStoreProducts) {
      const cat = resolveProductCategory(p, storeCategories);
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [availableStoreProducts, allCategorySlugs, storeCategories]);

  const filteredProducts = useMemo(() => {
    return availableStoreProducts.filter((p) => {
      const effectiveCat = resolveProductCategory(p, storeCategories);
      const catOk = activeCategory === 'all' || effectiveCat === activeCategory;
      const catLabel = getCategoryLabel(effectiveCat, storeCategories);
      const textOk = smartMatch(searchQuery, p.name, p.brand, p.specs, catLabel, p.warranty, p.price);
      return catOk && textOk;
    });
  }, [availableStoreProducts, activeCategory, searchQuery, storeCategories]);

  const groupedStoreSections = useMemo(() => {
    const slugs = [...allCategorySlugs];
    for (const p of filteredProducts) {
      const cat = resolveProductCategory(p, storeCategories);
      if (!slugs.includes(cat)) slugs.push(cat);
    }
    return slugs
      .map((cat) => ({
        category: cat,
        label: getCategoryLabel(cat, storeCategories),
        items: filteredProducts.filter((p) => resolveProductCategory(p, storeCategories) === cat),
      }))
      .filter((sec) => sec.items.length > 0);
  }, [filteredProducts, allCategorySlugs, storeCategories]);

  const featuredProducts = useMemo(() => {
    const explicit = availableStoreProducts.filter((p) => p.featured);
    if (explicit.length > 0) return explicit.slice(0, 6);
    const priced = availableStoreProducts.filter((p) => p.price > 0);
    return (priced.length > 0 ? priced : availableStoreProducts).slice(0, 6);
  }, [availableStoreProducts]);

  const cartCount = cart.reduce((sum, i) => sum + i.qty, 0);

  const openOwnerDashboardLogin = () => {
    setAuthModalPurpose('owner');
    setAuthModalOpen(true);
  };

  const openStaffLogin = () => {
    setAuthModalPurpose('staff');
    setAuthModalOpen(true);
  };

  const navigate = (next: AppView) => {
    if (next === 'admin') {
      if (effectiveUser && canAccessAdmin && (!isLocalLanOrigin() || isLocalSessionUnlocked())) {
        setDashboardUnlocked(true);
        setView('admin');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      openOwnerDashboardLogin();
      return;
    }
    setView(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openSignIn = () => {
    setAuthModalPurpose('customer');
    setAuthModalOpen(true);
  };

  // Guard mobile Back button / edge-swipe inside Admin Dashboard so accidental gestures never kick user out
  useEffect(() => {
    if (view !== 'admin' || !dashboardUnlocked || !canAccessAdmin) return;
    try {
      window.history.pushState({ mtcAdminLock: true }, '', window.location.href);
    } catch {
      // ignore history errors
    }
    const handlePopState = () => {
      try {
        window.history.pushState({ mtcAdminLock: true }, '', window.location.href);
      } catch {
        // ignore
      }
      showToast(
        t('أنت داخل لوحة التحكم — استخدم القائمة للتنقل بين الشاشات', 'Inside Dashboard — use menu to navigate'),
        'info',
      );
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [view, dashboardUnlocked, canAccessAdmin]);

  const handleToggleOwnerDevicePin = () => {
    const next = !ownerDevicePinned;
    setOwnerDevicePinned(next);
    try {
      if (next) {
        localStorage.setItem(OWNER_PINNED_DEVICE_KEY, '1');
        if (user) localStorage.setItem(SESSION_DASHBOARD_UID_KEY, user.uid);
        localStorage.setItem(SESSION_LAST_VIEW_KEY, 'admin');
      } else {
        localStorage.removeItem(OWNER_PINNED_DEVICE_KEY);
      }
    } catch {
      // ignore
    }
    showToast(
      next
        ? t(
            'تم تثبيت حساب المالك على هذا الهاتف فقط — سيفتح التطبيق مباشرة على لوحة التحكم',
            'Owner account pinned on this device only — opens directly to Dashboard',
          )
        : t('تم إلغاء التثبيت التلقائي على هذا الهاتف', 'Auto-pin disabled on this device'),
      next ? 'success' : 'info',
    );
  };

  const handleSignOut = async () => {
    clearPersistedSessionState();
    try {
      localStorage.removeItem(OWNER_PINNED_DEVICE_KEY);
      localStorage.removeItem(LOCAL_OFFLINE_SESSION_KEY);
      sessionStorage.removeItem(LOCAL_OFFLINE_SESSION_KEY);
      sessionStorage.removeItem(LOCAL_UNLOCKED_SESSION_KEY);
    } catch {
      // ignore
    }
    setOwnerDevicePinned(false);
    setLocalOfflineSession(null);
    if (isLocalLanOrigin()) {
      void fetch(`${window.location.origin}/api/local/logout`, {
        method: 'POST',
        credentials: 'same-origin',
      }).catch(() => {});
    }
    await signOutUser();
    setPermissions(EMPTY_PERMISSIONS);
    setCurrentUserProfile(null);
    setProfileSyncedUid(null);
    setDashboardUnlocked(false);
    setPendingDashboardAuth(null);
    if (view === 'admin') setView('home');
    showToast(t('تم تسجيل الخروج', 'Signed out'), 'info');
  };

  const handleRefreshVerification = async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    if (auth.currentUser.emailVerified) {
      window.location.reload();
    } else {
      showToast('لم يتم تفعيل البريد بعد — افتح الرسالة في بريدك الإلكتروني', 'warning');
    }
  };

  const handleAddToCart = (product: Product) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        return prev.map((i) =>
          i.productId === product.id ? { ...i, qty: Math.min(99, i.qty + 1) } : i,
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name.slice(0, 120),
          price: product.price,
          qty: 1,
          imageUrl: resolveProductImage(product, storeCategories).slice(0, 300),
        },
      ];
    });
    showToast(`تمت إضافة "${product.name}" إلى السلة`, 'success');
  };

  const handleUpdateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) =>
          i.productId === productId ? { ...i, qty: Math.min(99, i.qty + delta) } : i,
        )
        .filter((i) => i.qty > 0),
    );
  };

  const handleRemoveCartItem = (productId: string) => {
    setCart((prev) => prev.filter((i) => i.productId !== productId));
  };

  const handleCheckout = async (payload: {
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
  }): Promise<string | null> => {
    if (!auth.currentUser || cart.length === 0) return null;
    if (
      !auth.currentUser.emailVerified &&
      !isInternalStaffEmail(auth.currentUser.email) &&
      !isPhoneCustomerEmail(auth.currentUser.email)
    ) {
      showToast('يرجى تفعيل بريدك الإلكتروني أولاً لإرسال الطلب', 'warning');
      return null;
    }
    setSubmitting(true);
    const orderCode = generateCode('ORD');
    const items = cart.slice(0, 20);
    const deliveryFee = payload.deliveryMethod === 'delivery' ? Number(payload.deliveryFee) || 0 : 0;
    const totalAmount = items.reduce((sum, i) => sum + i.price * i.qty, 0) + deliveryFee;
    const path = 'orders';
    try {
      const orderDoc: Record<string, unknown> = {
        orderCode,
        ownerId: auth.currentUser.uid,
        customerName: payload.customerName,
        customerPhone: payload.customerPhone,
        deliveryMethod: payload.deliveryMethod,
        address: payload.address,
        items,
        totalAmount,
        notes: payload.notes,
        status: 'new',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (payload.deliveryArea) orderDoc.deliveryArea = payload.deliveryArea.slice(0, 120);
      if (payload.deliverySlot) orderDoc.deliverySlot = payload.deliverySlot.slice(0, 100);
      if (deliveryFee > 0) orderDoc.deliveryFee = deliveryFee;
      if (payload.paymentMethod) orderDoc.paymentMethod = payload.paymentMethod;
      if (payload.paymentReference) {
        orderDoc.paymentReference = payload.paymentReference.slice(0, 120);
      }

      await addDoc(collection(db, path), sanitizeFormPayload(orderDoc));
      setCart([]);
      showToast(`تم تأكيد الطلب ${orderCode}`, 'customer');
      return orderCode;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
      return null;
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateTicket = async (payload: {
    customerName: string;
    customerPhone: string;
    serviceMode: ServiceMode;
    deviceType: string;
    deviceBrand: string;
    issueSummary: string;
    area: string;
    address: string;
    preferredSlot: string;
  }): Promise<string | null> => {
    if (!auth.currentUser) return null;
    if (
      !auth.currentUser.emailVerified &&
      !isInternalStaffEmail(auth.currentUser.email) &&
      !isPhoneCustomerEmail(auth.currentUser.email)
    ) {
      showToast('يرجى تفعيل بريدك الإلكتروني أولاً لإرسال طلب الصيانة', 'warning');
      return null;
    }
    setSubmitting(true);
    const ticketCode = generateCode('MTC');
    const path = 'maintenance';
    try {
      await addDoc(
        collection(db, path),
        sanitizeFormPayload({
          ticketCode,
          ownerId: auth.currentUser.uid,
          source: 'online',
          ...payload,
          status: 'received',
          quoteAmount: 0,
          quoteNote: '',
          assignedTechId: '',
          assignedTechName: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      showToast(`تم فتح تذكرة الصيانة ${ticketCode}`, 'customer');
      return ticketCode;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
      return null;
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminCreateTicket = async (payload: {
    customerName: string;
    customerPhone: string;
    serviceMode: ServiceMode;
    deviceType: string;
    deviceBrand: string;
    issueSummary: string;
    area: string;
    address: string;
    preferredSlot: string;
    quoteAmount?: number;
    quoteNote?: string;
    assignedTechId?: string;
    assignedTechName?: string;
  }): Promise<string | null> => {
    if (!auth.currentUser) return null;
    const ticketCode = generateCode('MTC');
    try {
      await addDoc(
        collection(db, 'maintenance'),
        sanitizeFormPayload({
          ticketCode,
          ownerId: auth.currentUser.uid,
          source: 'admin',
          customerName: payload.customerName.trim().slice(0, 100),
          customerPhone: payload.customerPhone.trim().slice(0, 24),
          serviceMode: payload.serviceMode,
          deviceType: payload.deviceType.trim().slice(0, 80),
          deviceBrand: payload.deviceBrand.trim().slice(0, 80),
          issueSummary: payload.issueSummary.trim().slice(0, 600),
          area: (payload.area || 'صلالة').trim().slice(0, 80),
          address: (payload.address || 'داخل المحل').trim().slice(0, 240),
          preferredSlot: (payload.preferredSlot || 'داخل المحل').trim().slice(0, 100),
          status: 'received',
          quoteAmount: Math.max(0, Number(payload.quoteAmount) || 0),
          quoteNote: (payload.quoteNote || '').trim().slice(0, 500),
          assignedTechId: (payload.assignedTechId || '').slice(0, 128),
          assignedTechName: (payload.assignedTechName || '').trim().slice(0, 100),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      showToast(`تم تسجيل كرت صيانة جديد من لوحة التحكم (${ticketCode})`, 'success');
      return ticketCode;
    } catch (error) {
      showToast('تعذّر تسجيل كرت الصيانة، تحقق من الصلاحيات.', 'error');
      handleFirestoreError(error, OperationType.CREATE, 'maintenance');
      return null;
    }
  };

  const handleApproveQuote = async (
    ticketId: string,
    signature?: { signatureDataUrl: string; signedName: string },
  ) => {
    const ticket = tickets.find((t) => t.id === ticketId);
    const canStaffSignCounter = permissions.manageMaintenance || isOwner;
    if (
      !auth.currentUser ||
      (ticket && ticket.ownerId !== auth.currentUser.uid && !canStaffSignCounter)
    ) {
      showToast('يتم الموافقة من حساب العميل صاحب التذكرة أو موظف الصيانة.', 'warning');
      throw new Error('Not authorized to sign ticket');
    }
    try {
      const payload: Record<string, unknown> = {
        customerApprovedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (!ticket || ticket.status === 'quoted') {
        payload.status = 'in_progress';
      }
      if (signature) {
        const cleanName = signature.signedName.trim().slice(0, 100);
        if (
          cleanName.length < 2 ||
          !signature.signatureDataUrl.startsWith('data:image/png;base64,') ||
          signature.signatureDataUrl.length < 30 ||
          signature.signatureDataUrl.length > 100000
        ) {
          showToast('تأكد من كتابة الاسم الكامل ورسم التوقيع بشكل واضح.', 'warning');
          throw new Error('Invalid signature payload');
        }
        payload.customerSignature = signature.signatureDataUrl;
        payload.customerSignedName = cleanName;
      }
      await updateDoc(doc(db, 'maintenance', ticketId), payload);
      showToast(
        signature
          ? 'تم اعتماد توقيع العميل بالموافقة بنجاح — يمكنك حفظ المستند كـ PDF'
          : 'تمت الموافقة على عرض السعر وبدء الإصلاح',
        'success',
      );
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message === 'Invalid signature payload' || error.message === 'Not ticket owner')
      ) {
        throw error;
      }
      showToast('تعذر حفظ الموافقة والتوقيع. يرجى المحاولة مجدداً.', 'error');
      handleFirestoreError(error, OperationType.UPDATE, `maintenance/${ticketId}`);
    }
  };

  const handleCancelTicket = async (ticketId: string) => {
    const ticket = tickets.find((t) => t.id === ticketId);
    if (!auth.currentUser || (ticket && ticket.ownerId !== auth.currentUser.uid)) {
      showToast('يمكن إلغاء التذكرة من حساب العميل صاحب الطلب فقط.', 'warning');
      return;
    }
    try {
      await updateDoc(doc(db, 'maintenance', ticketId), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      showToast('تم إلغاء طلب الصيانة', 'info');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `maintenance/${ticketId}`);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    const order = orders.find((o) => o.id === orderId);
    if (!auth.currentUser || (order && order.ownerId !== auth.currentUser.uid)) {
      showToast('يمكن إلغاء الطلب من حساب العميل صاحب الطلب فقط.', 'warning');
      return;
    }
    try {
      await updateDoc(doc(db, 'orders', orderId), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      showToast('تم إلغاء الطلب', 'info');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
    }
  };

  // Daily Activity Log writer
  const handleLogDailyActivity = async (entry: {
    actionType: 'invoice' | 'quotation' | 'print';
    documentCode: string;
    customerName: string;
    amount?: number;
    summary: string;
  }) => {
    if (!auth.currentUser) return;
    try {
      await addDoc(collection(db, 'daily_activity_logs'), {
        dayKey: getTodayDayKey(),
        actorUid: auth.currentUser.uid,
        actorName: (auth.currentUser.displayName || currentUserProfile?.displayName || 'موظف').slice(0, 100),
        actionType: entry.actionType,
        documentCode: entry.documentCode.slice(0, 32),
        customerName: entry.customerName.slice(0, 100),
        amount: Number(entry.amount) || 0,
        summary: entry.summary.slice(0, 260),
        createdAt: serverTimestamp(),
      });
    } catch {
      // non-blocking audit log
    }
  };

  // Staff / Admin product actions
  const handleClearRecords = async (targetCollections: string[]): Promise<number> => {
    if (!isOwner || !auth.currentUser) {
      showToast('هذه العملية متاحة لمدير النظام (المالك) فقط.', 'error');
      return 0;
    }
    const allowed = new Set([
      'products',
      'invoices',
      'customers_ledger',
      'maintenance',
      'customer_receipts',
      'expenses',
      'purchases',
      'returns_ledger',
      'treasury_transfers',
      'orders',
      'quotations',
    ]);
    const cols = targetCollections.filter((c) => allowed.has(c));
    if (cols.length === 0) return 0;

    let totalDeleted = 0;
    for (const colName of cols) {
      try {
        let safetyRounds = 0;
        while (safetyRounds < 25) {
          safetyRounds += 1;
          const snap = await getDocs(query(collection(db, colName), limit(400)));
          if (snap.empty) break;
          const batch = writeBatch(db);
          snap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          totalDeleted += snap.size;
          if (snap.size < 400) break;
        }
      } catch (error) {
        showToast(`تعذّر حذف بعض سجلات (${colName})، تحقق من الاتصال والصلاحيات.`, 'error');
        handleFirestoreError(error, OperationType.DELETE, colName);
        throw error;
      }
    }

    // Immediately mirror the cleared collections to Local SQLite if running on the Local LAN server
    if (isLocalLanOrigin()) {
      const emptyPayload: Record<string, unknown[]> = {};
      for (const colName of cols) emptyPayload[colName] = [];
      void getLocalAuthHeaders(true)
        .then((headers) =>
          fetch(`${window.location.origin}/api/local/mirror-from-app`, {
            method: 'POST',
            credentials: 'same-origin',
            headers,
            body: JSON.stringify({ collections: emptyPayload }),
          }),
        )
        .catch(() => {});
    }

    if (cols.includes('products')) {
      setRemoteProducts([]);
      setCart([]);
      await loadProducts();
    }

    showToast(
      totalDeleted > 0
        ? `تم حذف جميع السجلات المحددة بنجاح (إجمالي ${totalDeleted} سجل).`
        : 'السجلات المحددة فارغة بالفعل.',
      'success',
    );
    return totalDeleted;
  };

  const handleSeedCatalog = async () => {
    try {
      const batch = writeBatch(db);
      STARTER_PRODUCTS.forEach((p, idx) => {
        const ref = doc(db, 'products', `starter-${idx + 1}`);
        batch.set(ref, {
          ...p,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      await loadProducts();
      showToast('تم نشر المنتجات النموذجية في قاعدة البيانات', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'products');
    }
  };

  // Permanently purge the 10 legacy demo/test tickets & store orders (MTC-7101..7105, ORD-8101..8105) if still present
  const demoOpsCleanupDoneRef = useRef(false);
  useEffect(() => {
    if (demoOpsCleanupDoneRef.current) return;
    if (!auth.currentUser || !isOwner) return;
    const sampleTicketIds = new Set([
      'sample-ticket-7101',
      'sample-ticket-7102',
      'sample-ticket-7103',
      'sample-ticket-7104',
      'sample-ticket-7105',
    ]);
    const sampleTicketCodes = new Set(['MTC-7101', 'MTC-7102', 'MTC-7103', 'MTC-7104', 'MTC-7105']);
    const sampleOrderIds = new Set([
      'sample-order-8101',
      'sample-order-8102',
      'sample-order-8103',
      'sample-order-8104',
      'sample-order-8105',
    ]);
    const sampleOrderCodes = new Set(['ORD-8101', 'ORD-8102', 'ORD-8103', 'ORD-8104', 'ORD-8105']);

    const demoTickets = tickets.filter(
      (tk) => sampleTicketIds.has(tk.id) || sampleTicketCodes.has(tk.ticketCode),
    );
    const demoOrders = orders.filter(
      (ord) => sampleOrderIds.has(ord.id) || sampleOrderCodes.has(ord.orderCode),
    );
    if (demoTickets.length === 0 && demoOrders.length === 0) return;

    demoOpsCleanupDoneRef.current = true;
    void (async () => {
      try {
        const batch = writeBatch(db);
        demoTickets.forEach((tk) => batch.delete(doc(db, 'maintenance', tk.id)));
        demoOrders.forEach((ord) => batch.delete(doc(db, 'orders', ord.id)));
        await batch.commit();
        showToast(
          `تم تنظيف ${demoTickets.length + demoOrders.length} كروت تجريبية قديمة (صيانة/متجر) نهائياً`,
          'info',
        );
      } catch (err) {
        demoOpsCleanupDoneRef.current = false;
        console.warn('Demo sample ops cleanup warning:', err);
      }
    })();
  }, [isOwner, tickets, orders]);

  // Automatic staged Sahl Excel products import (Owner session on local server -> Cloud Firestore + Local SQLite)
  const pendingSahlImportStartedRef = useRef(false);
  useEffect(() => {
    if (pendingSahlImportStartedRef.current) return;
    if (!isLocalLanOrigin() || !isOwner || !auth.currentUser || !catalogLoaded) return;
    pendingSahlImportStartedRef.current = true;

    let cancelled = false;
    void (async () => {
      try {
        const headers = await getLocalAuthHeaders(false);
        const res = await fetch(`${window.location.origin}/api/local/pending-import`, {
          cache: 'no-store',
          credentials: 'same-origin',
          headers,
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          pending?: {
            items?: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[];
            source?: string;
          } | null;
        };
        const items = json?.pending?.items;
        if (!Array.isArray(items) || items.length === 0 || cancelled) return;

        setPendingImportProgress({
          done: 0,
          total: items.length,
          label: 'جاري مزامنة واستيراد أصناف سهل بالكامل بدون تكرار...',
        });

        const result = await handleBulkImportProducts(items, (done, total) => {
          if (!cancelled) {
            setPendingImportProgress({
              done,
              total,
              label: 'جاري مزامنة واستيراد أصناف سهل بالكامل بدون تكرار...',
            });
          }
        });

        if (result.saved > 0 && result.failed < items.length) {
          const doneHeaders = await getLocalAuthHeaders(false);
          await fetch(`${window.location.origin}/api/local/pending-import/done`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: doneHeaders,
          }).catch(() => {});
          showToast(
            `تم استيراد أصناف سهل بنجاح: تحديث ${result.updated ?? 0} صنف موجود وإضافة ${result.added ?? 0} صنف جديد (الإجمالي ${result.saved} صنف بدون تكرار)`,
            'success',
          );
        } else {
          pendingSahlImportStartedRef.current = false;
          showToast(
            `تعذّر إكمال استيراد الأصناف: ${result.firstError || 'تحقق من اتصال الإنترنت'}`,
            'error',
          );
        }
      } catch (err) {
        pendingSahlImportStartedRef.current = false;
        console.warn('Pending Sahl import error:', err);
      } finally {
        if (!cancelled) setPendingImportProgress(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOwner, catalogLoaded, user]);

  // Automatic staged Customer & Product deduplication merge (Owner session on local server -> Firestore + SQLite)
  const pendingDedupStartedRef = useRef(false);
  useEffect(() => {
    if (pendingDedupStartedRef.current) return;
    if (!isLocalLanOrigin() || !isOwner || !auth.currentUser || !catalogLoaded) return;
    pendingDedupStartedRef.current = true;

    void (async () => {
      try {
        const headers = await getLocalAuthHeaders(false);
        const res = await fetch(`${window.location.origin}/api/local/pending-dedup`, {
          cache: 'no-store',
          credentials: 'same-origin',
          headers,
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          pending?: {
            customerMerges?: Array<{
              keepId: string;
              removeIds: string[];
              needsUpdate?: boolean;
              patch?: {
                phone?: string;
                company?: string;
                address?: string;
                notes?: string;
                openingBalance?: number;
              };
            }>;
            productMerges?: Array<{
              keepId: string;
              removeIds: string[];
              patch?: {
                name?: string;
                stockQty?: number;
                status?: Product['status'];
                price?: number;
                costPrice?: number;
              };
            }>;
          } | null;
        };
        const cMerges = json?.pending?.customerMerges || [];
        const pMerges = json?.pending?.productMerges || [];
        if (cMerges.length === 0 && pMerges.length === 0) return;

        const batch = writeBatch(db);
        let removedCustomers = 0;
        let removedProducts = 0;

        for (const m of cMerges) {
          if (m.needsUpdate && m.patch) {
            batch.update(doc(db, 'customers_ledger', m.keepId), {
              phone: String(m.patch.phone || '').slice(0, 24),
              company: String(m.patch.company || '').slice(0, 120),
              address: String(m.patch.address || '').slice(0, 240),
              notes: String(m.patch.notes || '').slice(0, 300),
              openingBalance: Number(m.patch.openingBalance || 0),
              updatedAt: serverTimestamp(),
            });
          }
          for (const rid of m.removeIds) {
            batch.delete(doc(db, 'customers_ledger', rid));
            removedCustomers += 1;
          }
        }

        for (const m of pMerges) {
          if (m.patch) {
            batch.update(doc(db, 'products', m.keepId), {
              name: String(m.patch.name || '').slice(0, 120),
              stockQty: Math.round(Number(m.patch.stockQty || 0)),
              status: m.patch.status || 'out_of_stock',
              price: Number(m.patch.price || 0),
              costPrice: Number(m.patch.costPrice || 0),
              updatedAt: serverTimestamp(),
            });
          }
          for (const rid of m.removeIds) {
            batch.delete(doc(db, 'products', rid));
            removedProducts += 1;
          }
        }

        await batch.commit();
        const doneHeaders = await getLocalAuthHeaders(false);
        await fetch(`${window.location.origin}/api/local/pending-dedup/done`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: doneHeaders,
        }).catch(() => {});
        await loadProducts();
        showToast(
          `تم دمج التكرارات بنجاح: حذف ${removedCustomers} عميل مكرر و${removedProducts} صنف مكرر مع حفظ جميع الأرصدة`,
          'success',
        );
      } catch (err) {
        pendingDedupStartedRef.current = false;
        console.warn('Pending dedup merge error:', err);
      }
    })();
  }, [isOwner, catalogLoaded, user]);

  const handleSaveProduct = async (
    data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>,
    editId?: string,
  ): Promise<Product | null> => {
    if (!auth.currentUser || !emailVerifiedOrStaff) {
      showToast('يرجى تسجيل الدخول بحساب مفعّل أولاً لحفظ المنتجات', 'warning');
      return null;
    }

    const rawSpecs = (data.specs || '').trim();
    const resolvedQty = data.isService
      ? 0
      : Number.isFinite(data.stockQty)
        ? Math.max(-9999, Math.min(9999, Math.trunc(data.stockQty)))
        : 0;
    const sanitized: Omit<Product, 'id' | 'createdAt' | 'updatedAt'> = {
      name: data.name.trim().slice(0, 120),
      category: data.category,
      brand: (data.brand.trim() || 'متنوع').slice(0, 60),
      price: Number.isFinite(data.price) ? Math.max(0, Math.min(50000, data.price)) : 0,
      costPrice: Number.isFinite(data.costPrice)
        ? Math.max(0, Math.min(50000, Number(data.costPrice)))
        : 0,
      stockQty: resolvedQty,
      isService: Boolean(data.isService),
      status: data.isService
        ? 'in_stock'
        : resolvedQty <= 0
          ? 'out_of_stock'
          : resolvedQty <= 3
            ? 'low_stock'
            : data.status,
      warranty: (data.warranty.trim() || 'بدون ضمان').slice(0, 80),
      specs: encodeNegStockSpecs(rawSpecs.length >= 2 ? rawSpecs : 'لا توجد ملاحظات', resolvedQty),
      imageUrl: (data.imageUrl.trim() || IMAGES.laptopPro).slice(0, 300),
      featured: Boolean(data.featured),
    };

    const path = editId ? `products/${editId}` : 'products';
    try {
      let savedId = editId || '';
      const writeProduct = async (payloadToWrite: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>) => {
        const cleanProd = sanitizeFormPayload(payloadToWrite);
        if (editId) {
          await updateDoc(doc(db, 'products', editId), {
            ...cleanProd,
            updatedAt: serverTimestamp(),
          });
          showToast('تم تحديث بيانات الصنف', 'success');
        } else {
          const docRef = await addDoc(collection(db, 'products'), {
            ...cleanProd,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          savedId = docRef.id;
          showToast('تمت إضافة الصنف بنجاح', 'success');
        }
      };

      try {
        await writeProduct(sanitized);
      } catch (firstErr) {
        const code = (firstErr as { code?: string })?.code || '';
        if (resolvedQty < 0 && code === 'permission-denied') {
          await writeProduct({
            ...sanitized,
            stockQty: 0,
            status: 'out_of_stock',
            specs: encodeNegStockSpecs(rawSpecs.length >= 2 ? rawSpecs : 'لا توجد ملاحظات', resolvedQty),
          });
        } else {
          throw firstErr;
        }
      }
      await loadProducts();
      return {
        id: savedId,
        ...sanitized,
        specs: stripNegStockTag(sanitized.specs),
        createdAt: null,
        updatedAt: null,
      };
    } catch (error) {
      handleFirestoreError(error, editId ? OperationType.UPDATE : OperationType.CREATE, path);
      return null;
    }
  };

  const handleBulkImportProducts = async (
    items: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>[],
    onProgress?: (savedSoFar: number, total: number) => void,
  ): Promise<{ saved: number; updated: number; added: number; failed: number; firstError?: string }> => {
    if (!auth.currentUser || !emailVerifiedOrStaff) {
      showToast('يرجى تسجيل الدخول بحساب مفعّل أولاً لحفظ المنتجات', 'warning');
      return {
        saved: 0,
        updated: 0,
        added: 0,
        failed: items.length,
        firstError: 'يجب تسجيل الدخول بحساب مصرح له ومفعّل أولاً.',
      };
    }

    const normKey = (name: string) => name.replace(/\s+/g, ' ').trim().toLowerCase();

    const sanitizeProduct = (data: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>) => {
      const rawName = (data.name || '').replace(/\s+/g, ' ').trim();
      const cleanName = (rawName.length === 1 ? `صنف ${rawName}` : rawName).slice(0, 120);
      const cleanBrand = ((data.brand || '').trim() || 'متنوع').slice(0, 60);
      const rawSpecs = stripNegStockTag((data.specs || '').trim()).slice(0, 360);
      const baseSpecs =
        rawSpecs.length >= 2 ? rawSpecs : `${cleanBrand} — ${cleanName}`.slice(0, 360);
      const cleanCat = /^[a-z0-9_-]{2,40}$/.test(String(data.category || ''))
        ? data.category
        : 'accessories';
      const detectedService = isServiceProduct({
        isService: data.isService,
        category: cleanCat,
        name: cleanName,
      });
      const resolvedQty = detectedService
        ? 0
        : Number.isFinite(data.stockQty)
          ? Math.max(-9999, Math.min(9999, Math.round(Number(data.stockQty))))
          : 0;
      const resolvedStatus: Product['status'] = detectedService
        ? 'in_stock'
        : resolvedQty <= 0
          ? 'out_of_stock'
          : resolvedQty <= 3
            ? 'low_stock'
            : 'in_stock';
      return {
        name: cleanName,
        category: cleanCat,
        brand: cleanBrand,
        price: Number.isFinite(data.price) ? Math.max(0, Math.min(50000, Number(data.price))) : 0,
        costPrice: Number.isFinite(data.costPrice)
          ? Math.max(0, Math.min(50000, Number(data.costPrice)))
          : 0,
        stockQty: resolvedQty,
        isService: detectedService,
        status: resolvedStatus,
        warranty: ((data.warranty || '').trim() || 'ضمان المركز').slice(0, 80),
        specs: encodeNegStockSpecs(baseSpecs, resolvedQty),
        imageUrl: ((data.imageUrl || '').trim() || IMAGES.laptopPro).slice(0, 300),
        featured: Boolean(data.featured),
      };
    };

    // Map existing products by normalized name to UPDATE instead of creating duplicates
    const existingByName = new Map<string, Product>();
    for (const p of remoteProducts) {
      const k = normKey(p.name || '');
      if (k && !existingByName.has(k)) existingByName.set(k, p);
    }

    // Deduplicate incoming items by normalized name
    const dedupedIncoming: ReturnType<typeof sanitizeProduct>[] = [];
    const seenIncoming = new Set<string>();
    let failed = 0;
    let firstError: string | undefined;
    for (const raw of items) {
      const clean = sanitizeProduct(raw);
      if (clean.name.length < 2 || clean.specs.length < 2) {
        failed += 1;
        if (!firstError) firstError = 'بعض الصفوف تحتوي على اسم صنف أقل من حرفين.';
        continue;
      }
      const k = normKey(clean.name);
      if (seenIncoming.has(k)) continue;
      seenIncoming.add(k);
      dedupedIncoming.push(clean);
    }

    let saved = 0;
    let updated = 0;
    let added = 0;
    const CHUNK_SIZE = isOwner ? 80 : 15;
    const colRef = collection(db, 'products');
    const total = dedupedIncoming.length;
    onProgress?.(0, total);

    const buildOpPayload = (
      docData: ReturnType<typeof sanitizeProduct>,
      forceNonNegStock: boolean,
    ) => {
      const safeQty = forceNonNegStock && docData.stockQty < 0 ? 0 : docData.stockQty;
      const safeSpecs = encodeNegStockSpecs(stripNegStockTag(docData.specs), docData.stockQty);
      const existing = existingByName.get(normKey(docData.name));
      if (existing) {
        return {
          mode: 'update' as const,
          id: existing.id,
          data: {
            name: docData.name,
            category: docData.category || existing.category,
            brand: docData.brand || existing.brand || 'متنوع',
            price: docData.price > 0 ? docData.price : Number(existing.price || 0),
            costPrice: docData.costPrice > 0 ? docData.costPrice : Number(existing.costPrice || 0),
            stockQty: safeQty,
            isService: docData.isService,
            status: docData.status,
            warranty: existing.warranty || docData.warranty,
            specs: safeSpecs,
            imageUrl: existing.imageUrl || docData.imageUrl,
            featured: Boolean(existing.featured),
            updatedAt: serverTimestamp(),
          },
        };
      }
      return {
        mode: 'create' as const,
        id: '',
        data: {
          ...docData,
          stockQty: safeQty,
          specs: safeSpecs,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      };
    };

    const commitChunk = async (
      chunkDocs: ReturnType<typeof sanitizeProduct>[],
      forceNonNegStock: boolean,
    ) => {
      let lastErr: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const batch = writeBatch(db);
          let chunkUpdated = 0;
          let chunkAdded = 0;
          chunkDocs.forEach((docData) => {
            const op = buildOpPayload(docData, forceNonNegStock);
            if (op.mode === 'update') {
              batch.update(doc(db, 'products', op.id), op.data);
              chunkUpdated += 1;
            } else {
              batch.set(doc(colRef), op.data);
              chunkAdded += 1;
            }
          });
          await batch.commit();
          return { chunkUpdated, chunkAdded };
        } catch (err) {
          lastErr = err;
          const code = (err as { code?: string })?.code || '';
          if (code === 'permission-denied') throw err;
          await new Promise((r) => window.setTimeout(r, 400 * (attempt + 1)));
        }
      }
      throw lastErr;
    };

    let useNonNegFallback = false;

    for (let i = 0; i < total; i += CHUNK_SIZE) {
      const chunk = dedupedIncoming.slice(i, i + CHUNK_SIZE);
      try {
        const { chunkUpdated, chunkAdded } = await commitChunk(chunk, useNonNegFallback);
        saved += chunk.length;
        updated += chunkUpdated;
        added += chunkAdded;
        onProgress?.(saved, total);
        if (i + CHUNK_SIZE < total) {
          await new Promise((r) => window.setTimeout(r, 40));
        }
      } catch (batchErr) {
        const code = (batchErr as { code?: string })?.code || '';
        const hasNegInChunk = chunk.some((d) => d.stockQty < 0);
        if (code === 'permission-denied' && hasNegInChunk && !useNonNegFallback) {
          try {
            useNonNegFallback = true;
            const { chunkUpdated, chunkAdded } = await commitChunk(chunk, true);
            saved += chunk.length;
            updated += chunkUpdated;
            added += chunkAdded;
            onProgress?.(saved, total);
            continue;
          } catch {
            // fall through to row-by-row
          }
        }
        if (!firstError) {
          firstError = batchErr instanceof Error ? batchErr.message : String(batchErr);
        }
        for (const docData of chunk) {
          try {
            const op = buildOpPayload(docData, useNonNegFallback);
            if (op.mode === 'update') {
              await updateDoc(doc(db, 'products', op.id), op.data);
              updated += 1;
            } else {
              await addDoc(colRef, op.data);
              added += 1;
            }
            saved += 1;
          } catch (rowErr) {
            const rowCode = (rowErr as { code?: string })?.code || '';
            if (rowCode === 'permission-denied' && docData.stockQty < 0 && !useNonNegFallback) {
              try {
                useNonNegFallback = true;
                const op = buildOpPayload(docData, true);
                if (op.mode === 'update') {
                  await updateDoc(doc(db, 'products', op.id), op.data);
                  updated += 1;
                } else {
                  await addDoc(colRef, op.data);
                  added += 1;
                }
                saved += 1;
                onProgress?.(saved, total);
                continue;
              } catch {
                // count failed below
              }
            }
            failed += 1;
            if (!firstError) {
              firstError = rowErr instanceof Error ? rowErr.message : String(rowErr);
            }
          }
          onProgress?.(saved, total);
        }
      }
    }

    await loadProducts();
    return { saved, updated, added, failed, firstError };
  };

  const handleDeleteProduct = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'products', id));
      setRemoteProducts((prev) => prev.filter((p) => p.id !== id));
      showToast('تم حذف المنتج', 'info');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `products/${id}`);
    }
  };

  const handleUpdateProductStock = async (productId: string, newStockQty: number) => {
    const safeQty = Math.max(0, Math.min(99999, Math.trunc(Number(newStockQty) || 0)));
    const nextStatus = safeQty === 0 ? 'out_of_stock' : safeQty <= 3 ? 'low_stock' : 'in_stock';
    try {
      await updateDoc(doc(db, 'products', productId), {
        stockQty: safeQty,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setRemoteProducts((prev) =>
        prev.map((p) =>
          p.id === productId ? { ...p, stockQty: safeQty, status: nextStatus } : p,
        ),
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `products/${productId}`);
      throw error;
    }
  };

  const handleBulkUpdateProductStocks = async (
    updates: { productId: string; newStockQty: number }[],
  ) => {
    if (updates.length === 0) return;
    const sanitized = updates.map((u) => {
      const safeQty = Math.max(0, Math.min(99999, Math.trunc(Number(u.newStockQty) || 0)));
      const nextStatus: Product['status'] =
        safeQty === 0 ? 'out_of_stock' : safeQty <= 3 ? 'low_stock' : 'in_stock';
      return { productId: u.productId, stockQty: safeQty, status: nextStatus };
    });

    const CHUNK_SIZE = isOwner ? 50 : 10;
    try {
      for (let i = 0; i < sanitized.length; i += CHUNK_SIZE) {
        const chunk = sanitized.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const item of chunk) {
          batch.update(doc(db, 'products', item.productId), {
            stockQty: item.stockQty,
            status: item.status,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      const patchMap = new Map(sanitized.map((item) => [item.productId, item]));
      setRemoteProducts((prev) =>
        prev.map((p) => {
          const hit = patchMap.get(p.id);
          return hit ? { ...p, stockQty: hit.stockQty, status: hit.status } : p;
        }),
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'products/batch_stock');
      throw error;
    }
  };

  const handleAddShortage = async (
    data: Omit<ShortageItem, 'id' | 'createdAt' | 'updatedAt'>,
  ) => {
    try {
      await addDoc(collection(db, 'shortages'), {
        ...sanitizeFormPayload(data),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      showToast('تعذّر إضافة الناقص، تحقق من الصلاحيات.', 'error');
      handleFirestoreError(error, OperationType.CREATE, 'shortages');
      throw error;
    }
  };

  const handleUpdateShortage = async (id: string, patch: Partial<ShortageItem>) => {
    try {
      await updateDoc(doc(db, 'shortages', id), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      showToast('تعذّر تحديث حالة الناقص.', 'error');
      handleFirestoreError(error, OperationType.UPDATE, `shortages/${id}`);
      throw error;
    }
  };

  const handleDeleteShortage = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'shortages', id));
    } catch (error) {
      showToast('تعذّر حذف الناقص.', 'error');
      handleFirestoreError(error, OperationType.DELETE, `shortages/${id}`);
      throw error;
    }
  };

  const handleAddStoreCategory = async (
    label: string,
    imageUrl?: string,
  ): Promise<string | null> => {
    if (!auth.currentUser || !(isOwner || permissions.manageProducts)) {
      showToast('إضافة التصنيفات متاحة للمدير أو موظف إدارة البضائع فقط.', 'warning');
      return null;
    }
    const cleanLabel = label.trim().slice(0, 60);
    if (cleanLabel.length < 2) {
      showToast('يرجى كتابة اسم التصنيف (حرفان على الأقل).', 'warning');
      return null;
    }
    const normalized = cleanLabel.toLowerCase();
    const existsBuiltIn = Object.values(CATEGORY_LABELS).some(
      (v) => v.trim().toLowerCase() === normalized,
    );
    const existsCustom = storeCategories.some(
      (c) => c.label.trim().toLowerCase() === normalized,
    );
    if (existsBuiltIn || existsCustom) {
      showToast('هذا التصنيف موجود بالفعل في المتجر.', 'warning');
      return null;
    }

    const slug = `cat_${Date.now().toString(36)}_${Math.floor(Math.random() * 900 + 100)}`;
    const payload: Record<string, unknown> = {
      slug,
      label: cleanLabel,
      createdBy: auth.currentUser.uid,
      createdAt: serverTimestamp(),
    };
    const cleanImg = (imageUrl || '').trim().slice(0, 300);
    if (cleanImg) payload.imageUrl = cleanImg;

    try {
      await addDoc(collection(db, 'store_categories'), payload);
      showToast(`تمت إضافة تصنيف "${cleanLabel}" إلى المتجر بنجاح`, 'success');
      return slug;
    } catch (error) {
      showToast('تعذّر إضافة التصنيف، تحقق من الصلاحيات والاتصال.', 'error');
      handleFirestoreError(error, OperationType.CREATE, 'store_categories');
      return null;
    }
  };

  const handleDeleteStoreCategory = async (catId: string) => {
    if (!auth.currentUser || !(isOwner || permissions.manageProducts)) {
      showToast('حذف التصنيفات متاحة للمدير أو موظف إدارة البضائع فقط.', 'warning');
      return;
    }
    const target = storeCategories.find((c) => c.id === catId);
    try {
      await deleteDoc(doc(db, 'store_categories', catId));
      if (target && activeCategory === target.slug) {
        setActiveCategory('all');
      }
      showToast(`تم حذف التصنيف "${target?.label || ''}"`, 'info');
    } catch (error) {
      showToast('تعذّر حذف التصنيف، تحقق من الصلاحيات.', 'error');
      handleFirestoreError(error, OperationType.DELETE, `store_categories/${catId}`);
    }
  };

  const handleAdminUpdateTicket = async (
    id: string,
    updates: {
      status: TicketStatus;
      quoteAmount: number;
      quoteNote: string;
      preferredSlot: string;
      assignedTechId: string;
      assignedTechName: string;
      partsUsed?: TicketPartUsed[];
      autoStaffSignature?: string;
      autoStaffSignedName?: string;
    },
  ) => {
    const safeAmount = Number.isFinite(updates.quoteAmount)
      ? Math.max(0, Math.min(50000, updates.quoteAmount))
      : 0;
    const prevTicket = tickets.find((t) => t.id === id);

    try {
      const payload: Record<string, unknown> = {
        status: updates.status,
        quoteAmount: safeAmount,
        quoteNote: (updates.quoteNote || '').trim().slice(0, 500),
        preferredSlot: (updates.preferredSlot || '').trim().slice(0, 100),
        assignedTechId: (updates.assignedTechId || '').slice(0, 128),
        assignedTechName: (updates.assignedTechName || '').trim().slice(0, 100),
        updatedAt: serverTimestamp(),
      };
      if (updates.partsUsed) {
        payload.partsUsed = updates.partsUsed;
      }
      if (
        updates.autoStaffSignature &&
        updates.autoStaffSignature.startsWith('data:image/png;base64,') &&
        updates.autoStaffSignature.length <= 100000
      ) {
        payload.staffSignature = updates.autoStaffSignature;
        payload.staffSignedName = (
          updates.autoStaffSignedName ||
          updates.assignedTechName ||
          'إدارة المركز'
        ).slice(0, 100);
        payload.staffSignedAt = serverTimestamp();
      }
      await updateDoc(doc(db, 'maintenance', id), payload);

      // Deduct newly added spare parts from inventory stock
      if (updates.partsUsed && permissions.manageProducts) {
        const prevCounts = new Map<string, number>();
        (prevTicket?.partsUsed || []).forEach((p) => {
          if (p.productId) {
            prevCounts.set(p.productId, (prevCounts.get(p.productId) || 0) + p.qty);
          }
        });
        const nextCounts = new Map<string, number>();
        updates.partsUsed.forEach((p) => {
          if (p.productId) {
            nextCounts.set(p.productId, (nextCounts.get(p.productId) || 0) + p.qty);
          }
        });
        let stockChanged = false;
        for (const [prodId, nextQty] of nextCounts.entries()) {
          const delta = nextQty - (prevCounts.get(prodId) || 0);
          if (delta > 0 && !prodId.startsWith('demo-')) {
            const prod = remoteProducts.find((p) => p.id === prodId);
            if (prod && !isServiceProduct(prod)) {
              const newStock = Math.max(0, prod.stockQty - delta);
              await updateDoc(doc(db, 'products', prodId), {
                stockQty: newStock,
                status: newStock === 0 ? 'out_of_stock' : newStock <= 3 ? 'low_stock' : 'in_stock',
                updatedAt: serverTimestamp(),
              });
              stockChanged = true;
            }
          }
        }
        if (stockChanged) await loadProducts();
      }

      showToast('تم تحديث حالة تذكرة الصيانة بنجاح', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `maintenance/${id}`);
    }
  };

  const handleStaffSignTicket = async (
    id: string,
    payload: { signatureDataUrl: string; signedName: string },
  ) => {
    const cleanName = payload.signedName.trim().slice(0, 100);
    if (
      cleanName.length < 2 ||
      !payload.signatureDataUrl.startsWith('data:image/png;base64,') ||
      payload.signatureDataUrl.length < 30 ||
      payload.signatureDataUrl.length > 100000
    ) {
      showToast('تأكد من كتابة اسم الفني ورسم التوقيع بشكل واضح.', 'warning');
      throw new Error('Invalid staff signature payload');
    }
    try {
      await updateDoc(doc(db, 'maintenance', id), {
        staffSignature: payload.signatureDataUrl,
        staffSignedName: cleanName,
        staffSignedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast('تم حفظ توقيع الفني على إيصال الصيانة', 'success');
    } catch (error) {
      showToast('تعذّر حفظ توقيع الفني على الإيصال.', 'error');
      handleFirestoreError(error, OperationType.UPDATE, `maintenance/${id}`);
    }
  };

  const handleAdminUpdateOrder = async (
    id: string,
    updates: { status: OrderStatus; notes: string },
  ) => {
    try {
      await updateDoc(doc(db, 'orders', id), {
        ...updates,
        updatedAt: serverTimestamp(),
      });
      showToast('تم تحديث حالة الطلب', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `orders/${id}`);
    }
  };

  const handleDeleteTicket = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'maintenance', id));
      showToast('تم حذف كرت الصيانة', 'info');
    } catch (error) {
      showToast('تعذّر حذف كرت الصيانة، تحقق من الصلاحيات.', 'error');
      handleFirestoreError(error, OperationType.DELETE, `maintenance/${id}`);
    }
  };

  const handleDeleteOrder = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'orders', id));
      showToast('تم حذف طلب المتجر', 'info');
    } catch (error) {
      showToast('تعذّر حذف طلب المتجر، تحقق من الصلاحيات.', 'error');
      handleFirestoreError(error, OperationType.DELETE, `orders/${id}`);
    }
  };

  // Quotations CRUD + Sign + Print + Convert to Invoice
  const handleSaveQuotation = async (
    payload: Omit<Quotation, 'id' | 'createdAt' | 'updatedAt'>,
    editingId?: string,
    customDate?: Date | null,
  ) => {
    const isPermErr = (err: unknown) => {
      const code = (err as { code?: string })?.code || '';
      return code === 'permission-denied';
    };
    const minimalItems = (payload.items || []).map((it) => ({
      description: it.description,
      qty: Math.max(1, Math.min(999, Math.round(it.qty) || 1)),
      unitPrice: it.unitPrice,
    }));

    if (editingId) {
      // Do NOT send immutable quotationCode/createdBy on update
      const { quotationCode: _qc, createdBy: _cb, createdByName: _cbn, ...updateData } =
        sanitizeFormPayload(payload);
      try {
        await updateDoc(doc(db, 'quotations', editingId), {
          ...updateData,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        if (!isPermErr(err)) throw err;
        await updateDoc(
          doc(db, 'quotations', editingId),
          sanitizeFormPayload({
            customerName: payload.customerName,
            customerPhone: payload.customerPhone,
            items: minimalItems,
            subtotal: payload.subtotal,
            discount: payload.discount,
            taxPercent: payload.taxPercent,
            taxAmount: payload.taxAmount,
            totalAmount: payload.totalAmount,
            status: payload.status,
            notes: payload.notes,
            updatedAt: serverTimestamp(),
          }),
        );
      }
      showToast(`تم تحديث عرض السعر ${payload.quotationCode}`, 'success');
    } else {
      const createdAtVal =
        customDate instanceof Date && !Number.isNaN(customDate.getTime())
          ? Timestamp.fromDate(customDate)
          : serverTimestamp();
      try {
        await addDoc(collection(db, 'quotations'), {
          ...sanitizeFormPayload(payload),
          createdAt: createdAtVal,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        if (!isPermErr(err)) throw err;
        await addDoc(collection(db, 'quotations'), {
          quotationCode: payload.quotationCode,
          customerName: payload.customerName,
          customerPhone: payload.customerPhone,
          items: minimalItems,
          subtotal: payload.subtotal,
          discount: payload.discount,
          taxPercent: payload.taxPercent,
          taxAmount: payload.taxAmount,
          totalAmount: payload.totalAmount,
          status: payload.status,
          notes: payload.notes,
          createdBy: auth.currentUser?.uid || payload.createdBy,
          createdByName: payload.createdByName,
          createdAt: createdAtVal,
          updatedAt: serverTimestamp(),
        });
      }
      try {
        await handleLogDailyActivity({
          actionType: 'quotation',
          documentCode: payload.quotationCode,
          customerName: payload.customerName,
          amount: payload.totalAmount,
          summary: `إصدار عرض سعر جديد ${payload.quotationCode} للعميل ${payload.customerName}`.slice(0, 250),
        });
      } catch {
        // Never fail an already-saved quotation because of activity-log write issues
      }
      showToast(`تم إصدار عرض السعر ${payload.quotationCode}`, 'success');
    }
  };

  const handleDeleteQuotation = async (id: string) => {
    await deleteDoc(doc(db, 'quotations', id));
    showToast('تم حذف عرض السعر', 'info');
  };

  const handleRecordQuotationPrint = async (quotation: Quotation): Promise<boolean> => {
    const limit = currentUserProfile?.maxPrintCount || 0;
    const currentCount = quotation.printCount || 0;
    if (!isOwner && limit > 0 && currentCount >= limit) {
      showToast(`تجاوزت الحد المسموح لطباعة عرض السعر (${limit} مرات)`, 'error');
      return false;
    }
    await updateDoc(doc(db, 'quotations', quotation.id), {
      printCount: currentCount + 1,
      lastPrintedBy: (user?.displayName || 'إدارة المركز').slice(0, 100),
      lastPrintedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await handleLogDailyActivity({
      actionType: 'print',
      documentCode: quotation.quotationCode,
      customerName: quotation.customerName,
      amount: quotation.totalAmount,
      summary: `طباعة عرض السعر ${quotation.quotationCode} بواسطة ${user?.displayName || 'إدارة المركز'}`,
    });
    return true;
  };

  const handleSignQuotationCustomer = async (
    quotation: Quotation,
    payload: SignaturePayload,
  ) => {
    try {
      await updateDoc(doc(db, 'quotations', quotation.id), {
        customerSignature: payload.signatureDataUrl,
        customerSignedName: payload.signedName.trim().slice(0, 100),
        status: 'approved',
        updatedAt: serverTimestamp(),
      });
      showToast(`تم حفظ توقيع العميل وموافقته على عرض السعر ${quotation.quotationCode}`, 'success');
    } catch (error) {
      showToast('تعذّر حفظ توقيع العميل على عرض السعر، تحقق من الصلاحيات.', 'error');
      handleFirestoreError(error, OperationType.UPDATE, `quotations/${quotation.id}`);
      throw error;
    }
  };

  const handleConvertQuotationToInvoice = async (quotation: Quotation) => {
    if (!user) return;
    const invoiceCode = generateCode('INV');
    const invoicePayload: Record<string, unknown> = {
      invoiceCode,
      linkedType: 'quotation',
      linkedId: quotation.id,
      linkedCode: quotation.quotationCode,
      customerName: quotation.customerName,
      customerPhone: quotation.customerPhone,
      items: quotation.items,
      subtotal: quotation.subtotal,
      discount: quotation.discount,
      taxPercent: quotation.taxPercent,
      taxAmount: quotation.taxAmount,
      totalAmount: quotation.totalAmount,
      paymentMethod: 'cash',
      paymentAccount: 'cash',
      status: 'issued',
      templateId: 'classic_blue',
      warrantyPeriod: 'حسب شروط العرض',
      notes: quotation.notes || '',
      printCount: 0,
      createdBy: user.uid,
      createdByName: (user.displayName || 'إدارة المركز').slice(0, 100),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (quotation.staffSignature || currentUserProfile?.approvedSignature) {
      invoicePayload.staffSignature =
        quotation.staffSignature || currentUserProfile?.approvedSignature;
      invoicePayload.staffSignedName =
        quotation.staffSignedName || user.displayName || 'إدارة المركز';
      invoicePayload.staffSignedAt = serverTimestamp();
    }
    if (quotation.customerSignature) {
      invoicePayload.customerSignature = quotation.customerSignature;
      invoicePayload.customerSignedName =
        quotation.customerSignedName || quotation.customerName;
    }

    await addDoc(collection(db, 'invoices'), sanitizeFormPayload(invoicePayload));
    await updateDoc(doc(db, 'quotations', quotation.id), {
      status: 'converted',
      convertedInvoiceCode: invoiceCode,
      updatedAt: serverTimestamp(),
    });
    await handleLogDailyActivity({
      actionType: 'invoice',
      documentCode: invoiceCode,
      customerName: quotation.customerName,
      amount: quotation.totalAmount,
      summary: `تحويل عرض السعر ${quotation.quotationCode} إلى الفاتورة ${invoiceCode}`,
    });
    showToast(`تم تحويل عرض السعر إلى الفاتورة ${invoiceCode} بنجاح`, 'success');
  };

  // Build strict Firestore-rule-compliant party payload (matching isValidParty keys)
  const sanitizePartyPayload = (
    data: Partial<Omit<CustomerLedger, 'id' | 'createdAt' | 'updatedAt'>>,
    isCreate: boolean,
  ) => {
    const cleanTax =
      typeof data.taxNumber === 'string' ? sanitizePlainText(data.taxNumber, 40) : '';
    const creditNum = Number(data.creditLimit) || 0;
    const rawNotes = typeof data.notes === 'string' ? sanitizePlainText(data.notes, 300) : '';
    const hasCreditNote = rawNotes.includes('الحد الائتماني:');
    const mergedNotes = [
      rawNotes,
      creditNum > 0 && !hasCreditNote ? `الحد الائتماني: ${creditNum}` : '',
    ]
      .filter(Boolean)
      .join(' | ')
      .slice(0, 300);

    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (isCreate) {
      payload.createdAt = serverTimestamp();
    }
    if (isCreate || typeof data.name === 'string') {
      payload.name = sanitizePlainText(data.name || '', 100);
    }
    if (isCreate || typeof data.phone === 'string') {
      payload.phone = sanitizePlainText(data.phone || '', 24);
    }
    if (isCreate || typeof data.company === 'string') {
      payload.company = sanitizePlainText(data.company || '', 120);
    }
    if (cleanTax) {
      payload.taxNumber = cleanTax;
    } else if (!isCreate && typeof data.taxNumber === 'string') {
      payload.taxNumber = '';
    }
    if (typeof data.email === 'string') {
      payload.email = sanitizePlainText(data.email, 160);
    }
    if (typeof data.address === 'string') {
      payload.address = sanitizePlainText(data.address, 240);
    }
    if (isCreate || typeof data.notes === 'string' || creditNum > 0) {
      payload.notes = mergedNotes;
    }
    if (isCreate || typeof data.openingBalance === 'number') {
      const ob = Number(data.openingBalance);
      payload.openingBalance = Number.isFinite(ob) ? Math.max(-500000, Math.min(500000, ob)) : 0;
    }
    return { payload, cleanTax, mergedNotes };
  };

  // Accounting & ERP handlers
  const handleAddSupplier = async (
    data: Omit<Supplier, 'id' | 'createdAt' | 'updatedAt'>,
    options?: { silent?: boolean },
  ) => {
    const cleanName = String(data.name || '').trim();
    if (cleanName.length < 2) {
      showToast('يرجى إدخال اسم المورد (حرفان على الأقل).', 'warning');
      throw new Error('اسم المورد يجب أن يكون حرفين على الأقل');
    }
    const { payload, cleanTax, mergedNotes } = sanitizePartyPayload(data, true);
    try {
      await addDoc(collection(db, 'suppliers'), payload);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'permission-denied') {
        const fallbackPayload: Record<string, unknown> = {
          name: payload.name,
          phone: payload.phone,
          company: payload.company || '',
          openingBalance: payload.openingBalance ?? 0,
          notes: [mergedNotes, cleanTax ? `الرقم الضريبي: ${cleanTax}` : '']
            .filter(Boolean)
            .join(' | ')
            .slice(0, 300),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await addDoc(collection(db, 'suppliers'), fallbackPayload);
      } else {
        throw err;
      }
    }
    if (!options?.silent) {
      showToast(`تم تسجيل المورد ${cleanName}`, 'success');
    }
  };

  const handleUpdateSupplier = async (
    id: string,
    updates: Partial<Omit<Supplier, 'id' | 'createdAt' | 'updatedAt'>>,
  ) => {
    const { payload, cleanTax, mergedNotes } = sanitizePartyPayload(updates, false);
    try {
      await updateDoc(doc(db, 'suppliers', id), payload);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'permission-denied') {
        const { taxNumber: _t, email: _e, address: _a, ...safeBase } = payload;
        await updateDoc(doc(db, 'suppliers', id), {
          ...safeBase,
          notes: [mergedNotes, cleanTax ? `الرقم الضريبي: ${cleanTax}` : '']
            .filter(Boolean)
            .join(' | ')
            .slice(0, 300),
          updatedAt: serverTimestamp(),
        });
      } else {
        throw err;
      }
    }
    showToast(`تم تحديث بيانات المورد ${updates.name || ''} بنجاح`, 'success');
  };

  const handleDeleteSupplier = async (id: string) => {
    await deleteDoc(doc(db, 'suppliers', id));
    showToast('تم حذف المورد', 'info');
  };

  const handleAddCustomerLedger = async (
    data: Omit<CustomerLedger, 'id' | 'createdAt' | 'updatedAt'>,
    options?: { silent?: boolean },
  ) => {
    const cleanName = String(data.name || '').trim();
    if (cleanName.length < 2) {
      showToast('يرجى إدخال اسم العميل (حرفان على الأقل).', 'warning');
      throw new Error('اسم العميل يجب أن يكون حرفين على الأقل');
    }
    const { payload, cleanTax, mergedNotes } = sanitizePartyPayload(data, true);
    try {
      await addDoc(collection(db, 'customers_ledger'), payload);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'permission-denied') {
        const fallbackPayload: Record<string, unknown> = {
          name: payload.name,
          phone: payload.phone,
          company: payload.company || '',
          openingBalance: payload.openingBalance ?? 0,
          notes: [mergedNotes, cleanTax ? `الرقم الضريبي: ${cleanTax}` : '']
            .filter(Boolean)
            .join(' | ')
            .slice(0, 300),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await addDoc(collection(db, 'customers_ledger'), fallbackPayload);
      } else {
        throw err;
      }
    }
    if (!options?.silent) {
      showToast(`تم إضافة العميل ${cleanName} لدفتر المديونية`, 'success');
    }
  };

  const handleUpdateCustomerLedger = async (
    id: string,
    updates: Partial<Omit<CustomerLedger, 'id' | 'createdAt' | 'updatedAt'>>,
  ) => {
    const { payload, cleanTax, mergedNotes } = sanitizePartyPayload(updates, false);
    try {
      await updateDoc(doc(db, 'customers_ledger', id), payload);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'permission-denied') {
        const { taxNumber: _t, email: _e, address: _a, ...safeBase } = payload;
        await updateDoc(doc(db, 'customers_ledger', id), {
          ...safeBase,
          notes: [mergedNotes, cleanTax ? `الرقم الضريبي: ${cleanTax}` : '']
            .filter(Boolean)
            .join(' | ')
            .slice(0, 300),
          updatedAt: serverTimestamp(),
        });
      } else {
        throw err;
      }
    }
    showToast(`تم تحديث بيانات العميل ${updates.name || ''} بنجاح`, 'success');
  };

  const handleDeleteCustomerLedger = async (id: string) => {
    await deleteDoc(doc(db, 'customers_ledger', id));
    showToast('تم حذف سجل العميل', 'info');
  };

  const handleBulkImportParties = async (
    kind: 'customers' | 'suppliers',
    items: Omit<CustomerLedger, 'id' | 'createdAt' | 'updatedAt'>[],
    onProgress?: (savedSoFar: number, total: number) => void,
  ): Promise<{ saved: number; failed: number; firstError?: string }> => {
    if (!auth.currentUser || !emailVerifiedOrStaff) {
      showToast('يرجى تسجيل الدخول بحساب مفعّل أولاً لحفظ السجلات', 'warning');
      return {
        saved: 0,
        failed: items.length,
        firstError: 'يجب تسجيل الدخول بحساب مصرح له ومفعّل أولاً.',
      };
    }

    const colName = kind === 'suppliers' ? 'suppliers' : 'customers_ledger';
    const colRef = collection(db, colName);

    const sanitizeParty = (data: Omit<CustomerLedger, 'id' | 'createdAt' | 'updatedAt'>) => {
      const numBal = Number(data.openingBalance);
      const safeBal = Number.isFinite(numBal)
        ? Number(Math.max(-500000, Math.min(500000, numBal)).toFixed(3))
        : 0;
      const rawName = (data.name || '').trim();
      const safeName = (rawName.length === 1 ? `حساب ${rawName}` : rawName).slice(0, 100);
      return {
        name: safeName,
        phone: (data.phone || '').trim().slice(0, 24),
        company: (data.company || '').trim().slice(0, 120),
        email: (data.email || '').trim().slice(0, 160),
        address: (data.address || '').trim().slice(0, 240),
        notes: (data.notes || 'مستورد من Excel').trim().slice(0, 300),
        openingBalance: safeBal,
      };
    };

    let saved = 0;
    let failed = 0;
    let firstError: string | undefined;
    const CHUNK_SIZE = isOwner ? 50 : 10;
    const total = items.length;
    onProgress?.(0, total);

    const commitWithRetry = async (docsToSave: ReturnType<typeof sanitizeParty>[]) => {
      let lastErr: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const batch = writeBatch(db);
          docsToSave.forEach((docData) => {
            batch.set(doc(colRef), {
              ...docData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          });
          await batch.commit();
          return;
        } catch (err) {
          lastErr = err;
          const code = (err as { code?: string })?.code || '';
          if (code === 'permission-denied') throw err;
          await new Promise((r) => window.setTimeout(r, 400 * (attempt + 1)));
        }
      }
      throw lastErr;
    };

    for (let i = 0; i < total; i += CHUNK_SIZE) {
      const chunk = items.slice(i, i + CHUNK_SIZE);
      const validDocs = chunk.map(sanitizeParty).filter((d) => d.name.length >= 2);
      const skippedInChunk = chunk.length - validDocs.length;
      failed += skippedInChunk;
      if (skippedInChunk > 0 && !firstError) {
        firstError = 'بعض الصفوف تحتوي على اسم أقل من حرفين.';
      }
      if (validDocs.length === 0) {
        onProgress?.(saved, total);
        continue;
      }

      try {
        await commitWithRetry(validDocs);
        saved += validDocs.length;
        onProgress?.(saved, total);
        if (i + CHUNK_SIZE < total) {
          await new Promise((r) => window.setTimeout(r, 50));
        }
      } catch (batchErr) {
        if (!firstError) {
          firstError = batchErr instanceof Error ? batchErr.message : String(batchErr);
        }
        for (const docData of validDocs) {
          try {
            await addDoc(colRef, {
              ...docData,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            saved += 1;
          } catch (rowErr) {
            failed += 1;
            if (!firstError) {
              firstError = rowErr instanceof Error ? rowErr.message : String(rowErr);
            }
          }
          onProgress?.(saved, total);
        }
      }
    }

    return { saved, failed, firstError };
  };

  const handleRecordPurchase = async (data: Omit<PurchaseRecord, 'id' | 'createdAt'>) => {
    const cleanCode = String(data.purchaseCode || '').trim();
    const normCode = cleanCode.replace(/[\s\-_/]+/g, '').toLowerCase();
    // Strict global guard against duplicate purchase invoice numbers (manual, camera, or voice)
    const dupLocal = purchases.find((p) => {
      const pClean = String(p.purchaseCode || '').trim();
      return (
        pClean.toLowerCase() === cleanCode.toLowerCase() ||
        (normCode.length >= 3 && pClean.replace(/[\s\-_/]+/g, '').toLowerCase() === normCode)
      );
    });
    if (dupLocal) {
      showToast(
        `رقم فاتورة الشراء «${cleanCode}» مسجّل مسبقاً (المورد: ${dupLocal.supplierName}) — لا يُسمح بتكرار فواتير الشراء.`,
        'error',
      );
      throw new Error('DUPLICATE_PURCHASE_CODE');
    }
    try {
      const dupSnap = await getDocs(
        query(collection(db, 'purchases'), where('purchaseCode', '==', cleanCode), limit(1)),
      );
      if (!dupSnap.empty) {
        showToast(
          `رقم فاتورة الشراء «${cleanCode}» مسجّل مسبقاً في قاعدة البيانات — لا يُسمح بتكرار فواتير الشراء.`,
          'error',
        );
        throw new Error('DUPLICATE_PURCHASE_CODE');
      }
    } catch (chkErr) {
      if (chkErr instanceof Error && chkErr.message === 'DUPLICATE_PURCHASE_CODE') throw chkErr;
    }

    try {
      await addDoc(collection(db, 'purchases'), {
        ...sanitizeFormPayload(data),
        purchaseCode: cleanCode,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'permission-denied') {
        // Fallback for older live Firestore rules that do not yet allow subtotal/taxPercent/taxAmount
        const {
          subtotal: _s,
          taxPercent: _tp,
          taxAmount: _ta,
          ...legacyData
        } = data as Omit<PurchaseRecord, 'id' | 'createdAt'> & {
          subtotal?: number;
          taxPercent?: number;
          taxAmount?: number;
        };
        await addDoc(collection(db, 'purchases'), {
          ...legacyData,
          createdAt: serverTimestamp(),
        });
      } else {
        throw err;
      }
    }
    // Increment inventory stock, update costPrice, AND automatically reconcile any negative-stock / zero-cost sales invoices!
    let stockUpdated = false;
    const reconciledInvoiceIds = new Set<string>();
    try {
      for (const item of data.items) {
        const normItemName = (item.name || '').trim().toLowerCase();
        const prod =
          (item.productId && !item.productId.startsWith('demo-')
            ? remoteProducts.find((p) => p.id === item.productId)
            : undefined) ||
          remoteProducts.find((p) => p.name.trim().toLowerCase() === normItemName);

        if (prod && !isServiceProduct(prod)) {
          const prevQty = getEffectiveStockQty(prod);
          const newQty = Math.trunc(prevQty + item.qty);
          const nextStatus = newQty <= 0 ? 'out_of_stock' : newQty <= 3 ? 'low_stock' : 'in_stock';
          const nextSpecs = encodeNegStockSpecs(prod.specs || 'مواصفات قياسية', newQty);
          try {
            await updateDoc(doc(db, 'products', prod.id), {
              stockQty: newQty,
              costPrice: item.unitCost,
              specs: nextSpecs,
              status: nextStatus,
              updatedAt: serverTimestamp(),
            });
          } catch (stkErr) {
            const stkCode = (stkErr as { code?: string })?.code || '';
            if (newQty < 0 && stkCode === 'permission-denied') {
              await updateDoc(doc(db, 'products', prod.id), {
                stockQty: 0,
                costPrice: item.unitCost,
                specs: nextSpecs,
                status: 'out_of_stock',
                updatedAt: serverTimestamp(),
              });
            }
          }
          stockUpdated = true;

          // Retroactive Cost & Profit Reconciliation for items previously sold at negative stock / missing cost (0 cost)
          if (item.unitCost > 0 && (prevQty < 0 || (Number(prod.costPrice) || 0) <= 0)) {
            let remainingToReconcile = prevQty < 0 ? Math.min(item.qty, Math.abs(prevQty)) : item.qty;
            const normProdName = prod.name.trim().toLowerCase();
            // Sort oldest-first among recent invoices or iterate all invoices containing zero-cost lines for this product
            for (const inv of invoices) {
              if (remainingToReconcile <= 0) break;
              let changed = false;
              const updatedItems = (inv.items || []).map((invIt) => {
                if (remainingToReconcile <= 0) return invIt;
                const matchesItem =
                  (invIt.productId && invIt.productId === prod.id) ||
                  (invIt.description || '').trim().toLowerCase() === normProdName ||
                  (invIt.description || '').trim().toLowerCase() === normItemName;
                const currentCost = Number(invIt.unitCost) || 0;
                if (matchesItem && currentCost <= 0) {
                  changed = true;
                  remainingToReconcile -= Number(invIt.qty) || 1;
                  return {
                    ...invIt,
                    productId: prod.id,
                    unitCost: item.unitCost,
                  };
                }
                return invIt;
              });
              if (changed) {
                const newCostTotal = Number(
                  updatedItems
                    .reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.unitCost) || 0), 0)
                    .toFixed(3),
                );
                try {
                  await updateDoc(doc(db, 'invoices', inv.id), {
                    items: updatedItems,
                    costTotal: newCostTotal,
                    updatedAt: serverTimestamp(),
                  });
                  reconciledInvoiceIds.add(inv.id);
                } catch {
                  // Never fail purchase save if invoice reconciliation update is restricted
                }
              }
            }
          }
        }
      }
      if (stockUpdated) await loadProducts();
    } catch (stockErr) {
      console.warn('Purchase saved, but inventory stock update skipped:', stockErr);
    }
    const reconcileMsg =
      reconciledInvoiceIds.size > 0
        ? ` — وتمت معالجة الكمية السالبة وخصم التكلفة من ربح ${reconciledInvoiceIds.size} فاتورة بيع سابقة تلقائياً!`
        : '';
    showToast(`تم تسجيل فاتورة الشراء ${data.purchaseCode} وتحديث المخزون${reconcileMsg}`, 'success');
  };

  const handleUpdatePurchase = async (
    id: string,
    data: Omit<PurchaseRecord, 'id' | 'createdAt' | 'createdBy' | 'createdByName' | 'purchaseCode'>,
    previousPurchase?: PurchaseRecord,
  ) => {
    const legacyPayload: Record<string, unknown> = {
      supplierName: data.supplierName,
      items: data.items,
      totalAmount: data.totalAmount,
      paidAmount: data.paidAmount,
      paymentAccount: data.paymentAccount,
    };
    if (data.supplierId !== undefined) legacyPayload.supplierId = data.supplierId;
    if (data.supplierPhone !== undefined) legacyPayload.supplierPhone = data.supplierPhone;
    if (data.notes !== undefined) legacyPayload.notes = data.notes;

    const cleanPayload: Record<string, unknown> = {
      ...legacyPayload,
      updatedAt: serverTimestamp(),
    };
    if (data.subtotal !== undefined) cleanPayload.subtotal = data.subtotal;
    if (data.taxPercent !== undefined) cleanPayload.taxPercent = data.taxPercent;
    if (data.taxAmount !== undefined) cleanPayload.taxAmount = data.taxAmount;

    try {
      await updateDoc(doc(db, 'purchases', id), cleanPayload);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'permission-denied') {
        await updateDoc(doc(db, 'purchases', id), legacyPayload);
      } else {
        throw err;
      }
    }

    // Reconcile inventory stock deltas when quantities/items changed
    const deltaMap = new Map<string, { delta: number; lastCost?: number }>();
    if (previousPurchase) {
      for (const oldItem of previousPurchase.items) {
        if (oldItem.productId && !oldItem.productId.startsWith('demo-')) {
          const cur = deltaMap.get(oldItem.productId) || { delta: 0 };
          cur.delta -= oldItem.qty;
          deltaMap.set(oldItem.productId, cur);
        }
      }
    }
    for (const newItem of data.items) {
      if (newItem.productId && !newItem.productId.startsWith('demo-')) {
        const cur = deltaMap.get(newItem.productId) || { delta: 0 };
        cur.delta += newItem.qty;
        cur.lastCost = newItem.unitCost;
        deltaMap.set(newItem.productId, cur);
      }
    }

    let stockUpdated = false;
    try {
      for (const [productId, { delta, lastCost }] of deltaMap.entries()) {
        const prod = remoteProducts.find((p) => p.id === productId);
        if (prod && !isServiceProduct(prod) && (delta !== 0 || (lastCost !== undefined && lastCost !== prod.costPrice))) {
          const newQty = Math.max(0, prod.stockQty + delta);
          await updateDoc(doc(db, 'products', prod.id), {
            stockQty: newQty,
            ...(lastCost !== undefined ? { costPrice: lastCost } : {}),
            status: newQty === 0 ? 'out_of_stock' : newQty <= 3 ? 'low_stock' : 'in_stock',
            updatedAt: serverTimestamp(),
          });
          stockUpdated = true;
        }
      }
      if (stockUpdated) await loadProducts();
    } catch (stockErr) {
      console.warn('Purchase updated, but inventory stock sync skipped:', stockErr);
    }
    showToast(
      `تم تحديث فاتورة الشراء ${previousPurchase?.purchaseCode || ''} بنجاح`,
      'success',
    );
  };

  const handleRecordExpense = async (data: Omit<ExpenseRecord, 'id' | 'createdAt'>) => {
    const legacyPayload: Record<string, unknown> = {
      title: data.title,
      category: data.category,
      amount: data.amount,
      paymentAccount: data.paymentAccount,
      notes: data.notes ?? '',
      createdBy: data.createdBy,
      createdByName: data.createdByName,
      createdAt: serverTimestamp(),
    };
    const cleanPayload: Record<string, unknown> = { ...legacyPayload };
    if (data.voucherCode) cleanPayload.voucherCode = data.voucherCode;
    if (data.referenceNumber) cleanPayload.referenceNumber = data.referenceNumber.trim().slice(0, 60);
    if (data.beneficiary) cleanPayload.beneficiary = data.beneficiary.trim().slice(0, 120);
    if (data.expenseDate) cleanPayload.expenseDate = data.expenseDate.trim().slice(0, 20);
    if (typeof data.taxAmount === 'number' && data.taxAmount > 0) cleanPayload.taxAmount = Number(data.taxAmount.toFixed(3));
    if (data.taxNumber) cleanPayload.taxNumber = data.taxNumber.trim().slice(0, 40);
    if (data.supplierId) cleanPayload.supplierId = data.supplierId;
    if (data.supplierName) cleanPayload.supplierName = data.supplierName;
    if (data.isSupplierPayment) cleanPayload.isSupplierPayment = true;

    try {
      await addDoc(collection(db, 'expenses'), sanitizeFormPayload(cleanPayload));
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'permission-denied') {
        const extra = [
          data.referenceNumber ? `رقم الفاتورة/المعاملة: ${data.referenceNumber.trim()}` : '',
          data.beneficiary ? `المستفيد: ${data.beneficiary.trim()}` : '',
          data.expenseDate ? `تاريخ الفاتورة: ${data.expenseDate.trim()}` : '',
          typeof data.taxAmount === 'number' && data.taxAmount > 0 ? `ضريبة VAT: ${Number(data.taxAmount.toFixed(3))}` : '',
          data.taxNumber ? `الرقم الضريبي: ${data.taxNumber.trim()}` : '',
          data.notes ?? '',
        ]
          .filter(Boolean)
          .join(' | ')
          .slice(0, 300);
        // Retry 1: keep known core expense fields + pack new fields into notes
        try {
          const coreFallback: Record<string, unknown> = { ...legacyPayload, notes: extra };
          if (data.voucherCode) coreFallback.voucherCode = data.voucherCode;
          if (data.supplierId) coreFallback.supplierId = data.supplierId;
          if (data.supplierName) coreFallback.supplierName = data.supplierName;
          if (data.isSupplierPayment) coreFallback.isSupplierPayment = true;
          await addDoc(collection(db, 'expenses'), coreFallback);
        } catch (err2) {
          const code2 = (err2 as { code?: string })?.code || '';
          if (code2 === 'permission-denied') {
            await addDoc(collection(db, 'expenses'), { ...legacyPayload, notes: extra });
          } else {
            throw err2;
          }
        }
      } else {
        throw err;
      }
    }
    showToast(
      data.isSupplierPayment && data.supplierName
        ? `تم تسجيل سند الصرف وسداد دين المورد ${data.supplierName} بنجاح`
        : `تم تسجيل سند الصرف وخصمه من الرصيد (${data.title})`,
      'success',
    );
  };

  const handleDeleteExpense = async (id: string) => {
    await deleteDoc(doc(db, 'expenses', id));
    showToast('تم حذف بند المصروف', 'info');
  };

  const handleRecordReceipt = async (data: Omit<CustomerReceiptRecord, 'id' | 'createdAt'>) => {
    await addDoc(collection(db, 'customer_receipts'), {
      ...sanitizeFormPayload(data),
      createdAt: serverTimestamp(),
    });
    // Note: Customer receivables are computed live as openingBalance + issuedInvoices - customerReceipts
    showToast(`تم تسجيل سند القبض ${data.receiptCode} وخصمه من مديونية العميل`, 'success');
  };

  const handleRecordReturn = async (data: Omit<ReturnRecord, 'id' | 'createdAt'>) => {
    await addDoc(collection(db, 'returns_ledger'), {
      ...sanitizeFormPayload(data),
      createdAt: serverTimestamp(),
    });
    // Update stock for returned product
    if (data.productId && !data.productId.startsWith('demo-')) {
      const prod = remoteProducts.find((p) => p.id === data.productId);
      if (prod && !isServiceProduct(prod)) {
        const nextQty =
          data.returnType === 'sales'
            ? prod.stockQty + data.qty
            : Math.max(0, prod.stockQty - data.qty);
        await updateDoc(doc(db, 'products', prod.id), {
          stockQty: nextQty,
          status: nextQty === 0 ? 'out_of_stock' : nextQty <= 3 ? 'low_stock' : 'in_stock',
          updatedAt: serverTimestamp(),
        });
        await loadProducts();
      }
    }
    showToast(
      data.returnType === 'sales'
        ? `تم تسجيل مرتجع مبيعات ${data.returnCode} وإعادة الكمية للمخزون`
        : `تم تسجيل مرتجع مشتريات ${data.returnCode} وخصم الكمية من المخزون`,
      'success',
    );
  };

  const handleRecordTransfer = async (data: Omit<TreasuryTransfer, 'id' | 'createdAt'>) => {
    await addDoc(collection(db, 'treasury_transfers'), {
      ...data,
      createdAt: serverTimestamp(),
    });
    showToast('تم ترحيل المبلغ بين الحسابات بنجاح', 'success');
  };

  const handleSaveTreasuryOpeningBalances = async (opening: Record<TreasuryAccount, number>) => {
    const clean: Record<TreasuryAccount, number> = {
      cash: Number.isFinite(Number(opening.cash)) ? Number(Number(opening.cash).toFixed(3)) : 0,
      bank_muscat: Number.isFinite(Number(opening.bank_muscat))
        ? Number(Number(opening.bank_muscat).toFixed(3))
        : 0,
      oman_arab_bank: Number.isFinite(Number(opening.oman_arab_bank))
        ? Number(Number(opening.oman_arab_bank).toFixed(3))
        : 0,
    };
    try {
      localStorage.setItem(TREASURY_OPENING_LS_KEY, JSON.stringify(clean));
    } catch {
      // ignore localStorage errors
    }
    try {
      await setDoc(doc(db, 'treasury_transfers', TREASURY_OPENING_DOC_ID), {
        fromAccount: 'cash',
        toAccount: 'bank_muscat',
        amount: 0.001,
        notes: `${TREASURY_OPENING_NOTES_PREFIX}${JSON.stringify(clean)}`,
        createdBy: user?.uid || 'owner',
        createdByName: currentUserProfile?.displayName || 'المالك',
        createdAt: serverTimestamp(),
      });
      showToast('تم حفظ الأرصدة الافتتاحية للخزائن والبنوك بنجاح', 'success');
    } catch (error) {
      showToast('تم حفظ الأرصدة محلياً، وتعذّرت مزامنتها سحابياً — تحقق من الصلاحيات.', 'warning');
      handleFirestoreError(error, OperationType.WRITE, `treasury_transfers/${TREASURY_OPENING_DOC_ID}`);
    }
  };

  const handleDeletePurchase = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'purchases', id));
      showToast('تم حذف فاتورة الشراء', 'info');
    } catch (error) {
      showToast('تعذّر حذف فاتورة الشراء، تحقق من الصلاحيات.', 'error');
      handleFirestoreError(error, OperationType.DELETE, `purchases/${id}`);
    }
  };

  const handleDeleteReceipt = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'customer_receipts', id));
      showToast('تم حذف سند القبض', 'info');
    } catch (error) {
      showToast('تعذّر حذف سند القبض، تحقق من الصلاحيات.', 'error');
      handleFirestoreError(error, OperationType.DELETE, `customer_receipts/${id}`);
    }
  };

  const handleDeleteReturn = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'returns_ledger', id));
      showToast('تم حذف سجل المرتجع', 'info');
    } catch (error) {
      showToast('تعذّر حذف المرتجع، تحقق من الصلاحيات.', 'error');
      handleFirestoreError(error, OperationType.DELETE, `returns_ledger/${id}`);
    }
  };

  const handleDeleteTransfer = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'treasury_transfers', id));
      showToast('تم حذف سجل الترحيل', 'info');
    } catch (error) {
      showToast('تعذّر حذف الترحيل، تحقق من الصلاحيات.', 'error');
      handleFirestoreError(error, OperationType.DELETE, `treasury_transfers/${id}`);
    }
  };

  const handleSubmitFeedback = async (data: {
    customerName: string;
    customerPhone: string;
    kind: 'review' | 'complaint' | 'suggestion';
    rating: number;
    message: string;
  }) => {
    await addDoc(
      collection(db, 'feedback'),
      sanitizeFormPayload({
        ...data,
        ...(auth.currentUser?.uid ? { ownerId: auth.currentUser.uid } : {}),
        status: 'new',
        createdAt: serverTimestamp(),
      }),
    );
    showToast('شكراً لك! وصلت رسالتك مباشرة إلى مركز التقنية الحديثة', 'customer');
  };

  const handleUpdateFeedbackStatus = async (id: string, status: 'read' | 'resolved') => {
    await updateDoc(doc(db, 'feedback', id), { status });
    showToast('تم تحديث حالة الرسالة', 'success');
  };

  const handleDeleteFeedback = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'feedback', id));
      showToast('تم حذف الرسالة/الشكوى', 'info');
    } catch (error) {
      showToast('تعذّر حذف الرسالة، تحقق من الصلاحيات.', 'error');
      handleFirestoreError(error, OperationType.DELETE, `feedback/${id}`);
    }
  };

  const activeTicketsCount = useMemo(
    () => tickets.filter((tk) => !['delivered', 'cancelled'].includes(tk.status)).length,
    [tickets],
  );
  const activeOrdersCount = useMemo(
    () => orders.filter((o) => !['completed', 'cancelled'].includes(o.status)).length,
    [orders],
  );
  const canOpenTicketsNav =
    canAccessAdmin &&
    hasMenuPerm(currentUserProfile, isOwner, 'menu_tickets', permissions.manageMaintenance);
  const canOpenOrdersNav =
    canAccessAdmin &&
    hasMenuPerm(currentUserProfile, isOwner, 'menu_orders', permissions.manageOrders);

  const openAdminAtTab = (targetTab: string) => {
    setInitialAdminTab(targetTab);
    navigate('admin');
  };

  const navItems: { id: AppView; label: string }[] = [
    { id: 'home', label: t('الرئيسية', 'Home') },
    { id: 'maintenance', label: t('الصيانة', 'Maintenance') },
    { id: 'tracking', label: t('طلباتي', 'My Orders') },
    ...(canAccessAdmin ? [{ id: 'admin' as AppView, label: t('لوحة التحكم', 'Dashboard') }] : []),
  ];

  const categoryShortcuts: { id: ProductCategory; label: string; icon: React.ReactNode }[] = [
    { id: 'laptops', label: t('لابتوبات', 'Laptops'), icon: <Laptop className="h-5 w-5 text-sky-600" /> },
    { id: 'printers', label: t('طابعات وسكانر', 'Printers & Scanners'), icon: <Printer className="h-5 w-5 text-violet-600" /> },
    { id: 'inks', label: t('أحبار ومستهلكات', 'Inks & Toners'), icon: <Droplets className="h-5 w-5 text-amber-600" /> },
    { id: 'desktops', label: t('أجهزة مكتبية', 'Desktops'), icon: <Cpu className="h-5 w-5 text-indigo-600" /> },
    { id: 'monitors', label: t('شاشات عرض', 'Monitors'), icon: <Monitor className="h-5 w-5 text-cyan-600" /> },
    { id: 'networking', label: t('شبكات وراوترات', 'Networking'), icon: <Wifi className="h-5 w-5 text-teal-600" /> },
    { id: 'components', label: t('قطع وتخزين', 'Parts & Storage'), icon: <Wrench className="h-5 w-5 text-emerald-600" /> },
    { id: 'security', label: t('كاميرات مراقبة', 'CCTV & Security'), icon: <Camera className="h-5 w-5 text-rose-600" /> },
    { id: 'accessories', label: t('إكسسوارات', 'Accessories'), icon: <Headphones className="h-5 w-5 text-slate-600" /> },
    ...storeCategories.map((c) => ({
      id: c.slug as ProductCategory,
      label: c.label,
      icon: <Tag className="h-5 w-5 text-sky-600" />,
    })),
  ];

  const categoryIconMap: Record<string, React.ReactNode> = {
    laptops: <Laptop className="h-4 w-4 text-sky-600" />,
    desktops: <Cpu className="h-4 w-4 text-indigo-600" />,
    printers: <Printer className="h-4 w-4 text-violet-600" />,
    inks: <Droplets className="h-4 w-4 text-amber-600" />,
    monitors: <Monitor className="h-4 w-4 text-cyan-600" />,
    networking: <Wifi className="h-4 w-4 text-teal-600" />,
    components: <Wrench className="h-4 w-4 text-emerald-600" />,
    security: <Camera className="h-4 w-4 text-rose-600" />,
    accessories: <Headphones className="h-4 w-4 text-slate-600" />,
  };

  const toastStyles: Record<ToastTone, { bg: string; icon: React.ReactNode }> = {
    success: {
      bg: 'bg-emerald-700 text-white border border-emerald-500',
      icon: <CheckCircle2 className="h-4 w-4 text-emerald-200 shrink-0" />,
    },
    error: {
      bg: 'bg-rose-700 text-white border border-rose-500',
      icon: <ShieldAlert className="h-4 w-4 text-rose-200 shrink-0" />,
    },
    warning: {
      bg: 'bg-amber-600 text-white border border-amber-400',
      icon: <AlertTriangle className="h-4 w-4 text-amber-100 shrink-0" />,
    },
    info: {
      bg: 'bg-sky-700 text-white border border-sky-500',
      icon: <Info className="h-4 w-4 text-sky-200 shrink-0" />,
    },
    admin: {
      bg: 'bg-indigo-800 text-white border border-indigo-500',
      icon: <Bell className="h-4 w-4 text-indigo-200 shrink-0" />,
    },
    customer: {
      bg: 'bg-teal-700 text-white border border-teal-400',
      icon: <CheckCircle2 className="h-4 w-4 text-teal-200 shrink-0" />,
    },
  };

  const [remoteSignPayload, setRemoteSignPayload] = useState<RemoteSignPayload | null>(() =>
    parseRemoteSignFromLocation(),
  );

  if (remoteSignPayload) {
    return (
      <Suspense
        fallback={
          <div dir="rtl" className="min-h-screen flex items-center justify-center bg-slate-100 text-sm font-bold text-slate-600">
            جارٍ فتح صفحة التوقيع الإلكتروني...
          </div>
        }
      >
        <PublicSignPage
          data={remoteSignPayload}
          onExitToStore={() => {
            setRemoteSignPayload(null);
            try {
              window.history.replaceState({}, '', '/');
            } catch {
              // ignore
            }
          }}
        />
      </Suspense>
    );
  }

  const isLocalMode = isLocalLanOrigin();
  const isAuthenticatedAdmin = Boolean(effectiveUser && canAccessAdmin && dashboardUnlocked);

  // Storefront temporarily detached: show clean Login-Only Home Screen until Owner or Staff signs in
  if (STOREFRONT_DETACHED && !isAuthenticatedAdmin) {
    return (
      <>
        <LoginHomeScreen
          isLocalMode={isLocalMode}
          authReady={authReady}
          onOfflineLocalLogin={handleOfflineLocalLogin}
          onSuccess={(msg, email, signedInUid, portal) => {
            const targetUid = signedInUid || auth.currentUser?.uid || '';
            const resolvedPortal: AuthPortalPurpose = portal || 'owner';
            if (targetUid) {
              setPendingDashboardAuth({ uid: targetUid, portal: resolvedPortal });
              if (user && targetUid === user.uid) {
                getDoc(doc(db, 'users', targetUid))
                  .then((snap) => {
                    if (snap.exists()) {
                      const data = snap.data() as Omit<UserProfile, 'id'>;
                      setCurrentUserProfile({ id: snap.id, ...data });
                      if (!(auth.currentUser?.emailVerified && isOwnerEmail(email))) {
                        const isProvisionedStaff =
                          data.active !== false &&
                          (data.role !== 'customer' ||
                            hasAnyStaffPermission(data.permissions || EMPTY_PERMISSIONS));
                        setAccountActive(data.active !== false);
                        if (
                          (auth.currentUser?.emailVerified ||
                            isInternalStaffEmail(email) ||
                            isProvisionedStaff) &&
                          data.active !== false
                        ) {
                          setPermissions(
                            data.role === 'admin'
                              ? ROLE_PRESET_PERMISSIONS.admin
                              : { ...EMPTY_PERMISSIONS, ...(data.permissions || {}) },
                          );
                        } else {
                          setPermissions(EMPTY_PERMISSIONS);
                        }
                      }
                    }
                    setProfileSyncedUid(targetUid);
                  })
                  .catch(() => {
                    setProfileSyncedUid(targetUid);
                  });
              }
            } else {
              showToast(msg, 'success');
            }
          }}
        />
        {toast && (
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[120] px-4">
            <div
              className={`inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold shadow-xl ${
                toastStyles[toast.tone].bg
              }`}
            >
              {toastStyles[toast.tone].icon}
              <span>{toast.msg}</span>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div
      className={`min-h-screen text-slate-900 flex flex-col ${
        isLocalMode ? 'bg-[#e8f5ee]' : 'bg-[#f4f8fd]'
      }`}
    >
      {/* Top Bar — Slim edge-to-edge in Admin ERP mode to maximize workspace */}
      <header
        className={`app-global-header no-print sticky top-0 z-30 border-b backdrop-blur-md pt-safe ${
          isLocalMode
            ? 'border-t-[3px] border-t-emerald-600 border-b-emerald-200/90 bg-emerald-50/95'
            : 'border-t-[3px] border-t-sky-600 border-b-slate-200/80 bg-white/95'
        }`}
      >
        <div
          className={`mx-auto flex items-center justify-between gap-2 ${
            view === 'admin'
              ? 'h-11 w-full max-w-none px-3'
              : 'h-14 sm:h-16 w-full max-w-[1280px] lg:max-w-[80%] px-4 sm:px-6 xl:px-10'
          }`}
        >
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (view === 'admin') {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                } else {
                  navigate('home');
                }
              }}
              className={`${
                view === 'admin' ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
              } font-bold tracking-tight bg-gradient-to-l from-slate-900 via-sky-900 to-sky-700 bg-clip-text text-transparent whitespace-nowrap shrink-0`}
            >
              {t(SHOP_INFO.name, SHOP_INFO.nameEn)}
            </button>
            {isLocalMode ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white whitespace-nowrap shadow-xs">
                نسخة محلية
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white whitespace-nowrap shadow-xs">
                نسخة سحابية
              </span>
            )}
          </div>

          {!STOREFRONT_DETACHED && (
            <nav
              className={`hidden lg:flex items-center font-medium text-slate-600 ${
                view === 'admin' ? 'gap-4 text-xs' : 'gap-6 text-sm'
              }`}
            >
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`whitespace-nowrap shrink-0 transition-colors py-1 border-b-2 ${
                    view === item.id
                      ? 'border-sky-600 text-slate-900 font-semibold'
                      : 'border-transparent hover:text-sky-700'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Prominent AR / EN Language Toggle */}
            <button
              type="button"
              onClick={toggleLang}
              title={t('Switch to English', 'التبديل للعربية')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-xs font-bold text-sky-800 hover:bg-sky-100 transition-colors whitespace-nowrap shrink-0 ${
                view === 'admin' ? 'h-8' : 'h-10 sm:px-3 rounded-xl'
              }`}
            >
              <Globe className="h-3.5 w-3.5 text-sky-600" />
              <span>{lang === 'ar' ? 'EN' : 'عربي'}</span>
            </button>

            {/* Separate Customer Login / Account Button */}
            {!user ? (
              <button
                type="button"
                onClick={openSignIn}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 hover:border-emerald-300 transition-colors whitespace-nowrap shrink-0 ${
                  view === 'admin' ? 'h-8' : 'h-10 sm:px-3 rounded-xl'
                }`}
              >
                <LogIn className="h-3.5 w-3.5 text-emerald-600" />
                <span>{t('دخول العملاء', 'Customers')}</span>
              </button>
            ) : !canAccessAdmin ? (
              <button
                type="button"
                onClick={() => navigate('tracking')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 ${
                  view === 'admin' ? 'h-8' : 'h-10 sm:px-3 rounded-xl'
                }`}
              >
                <UserIcon className="h-3.5 w-3.5 text-emerald-600" />
                <span>{t('حسابي', 'Account')}</span>
              </button>
            ) : null}

            {/* Dedicated Authorized Staff Login Button — hidden while already inside Admin to prevent accidental logout */}
            {!(view === 'admin' && user && canAccessAdmin) && (
              <button
                type="button"
                onClick={openStaffLogin}
                title={t(
                  'دخول المصرح لهم فقط (الموظفون المسجّلون مثل hedia و turky)',
                  'Authorized Staff Sign In Only (hedia & turky)',
                )}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50/90 px-2.5 text-xs font-bold text-indigo-800 hover:bg-indigo-100 hover:border-indigo-300 transition-colors whitespace-nowrap shrink-0 ${
                  view === 'admin' ? 'h-8' : 'h-10 sm:px-3 rounded-xl'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                <span className="hidden sm:inline">{t('دخول المصرح لهم', 'Staff Login')}</span>
                <span className="sm:hidden">{t('المصرح لهم', 'Staff')}</span>
              </button>
            )}

            {/* Dashboard / Storefront button hidden while storefront is detached inside Admin */}
            {!STOREFRONT_DETACHED && (
              <button
                type="button"
                onClick={() => {
                  if (effectiveUser && canAccessAdmin && (!isLocalLanOrigin() || isLocalSessionUnlocked())) {
                    navigate(view === 'admin' ? 'home' : 'admin');
                  } else {
                    openOwnerDashboardLogin();
                  }
                }}
                title={
                  user && canAccessAdmin
                    ? view === 'admin'
                      ? t('زيارة واجهة المتجر', 'Open Storefront')
                      : t('فتح لوحة التحكم', 'Open Dashboard')
                    : t('دخول المالك إلى لوحة التحكم', 'Owner Dashboard Login')
                }
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  user && canAccessAdmin
                    ? view === 'admin'
                      ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      : 'border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100'
                    : 'border-amber-300 bg-amber-50/90 text-amber-900 hover:bg-amber-100'
                } ${view === 'admin' ? 'h-8' : 'h-10 sm:px-3 rounded-xl'}`}
              >
                {user && canAccessAdmin && view === 'admin' ? (
                  <>
                    <Store className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                    <span className="text-[11px]">{t('المتجر', 'Store')}</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck
                      className={`h-4 w-4 shrink-0 ${
                        user && canAccessAdmin ? 'text-sky-600' : 'text-amber-600'
                      }`}
                    />
                    <span className="hidden sm:inline">{t('لوحة التحكم', 'Dashboard')}</span>
                  </>
                )}
              </button>
            )}

            {view !== 'admin' && (
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-l from-sky-600 to-cyan-600 px-3 sm:px-4 text-xs sm:text-sm font-semibold text-white hover:from-sky-700 hover:to-cyan-700 shadow-xs shadow-sky-600/20 transition-all whitespace-nowrap shrink-0"
              >
                <ShoppingBag className="h-4 w-4" />
                <span>{t('السلة', 'Cart')}</span>
                {cartCount > 0 && (
                  <span className="font-mono tabular-nums">({cartCount})</span>
                )}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Email Verification Reminder Banner (skip for @mtc-salalah.com staff and phone-registered customer accounts) */}
      {user && !user.emailVerified && !isInternalStaffEmail(user.email) && !isPhoneCustomerEmail(user.email) && (
        <div className="no-print bg-amber-50 border-b border-amber-200 px-4 py-2.5">
          <div className="mx-auto max-w-[1280px] lg:max-w-[80%] flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <div className="flex items-center gap-2">
              <MailCheck className="h-4 w-4 text-amber-600 shrink-0" />
              <span>
                {t(
                  `يرجى تفعيل بريدك الإلكتروني (${user.email}) من الرسالة المرسلة لك لتتمكن من إرسال الطلبات والمحادثة.`,
                  `Please verify your email (${user.email}) to place orders and chat with support.`,
                )}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await resendVerificationEmail();
                  showToast('تمت إعادة إرسال رابط التفعيل إلى بريدك', 'info');
                }}
                className="font-semibold text-amber-800 hover:underline"
              >
                {t('إعادة الإرسال', 'Resend')}
              </button>
              <button
                type="button"
                onClick={handleRefreshVerification}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-white font-medium hover:bg-amber-700"
              >
                <RefreshCw className="h-3 w-3" />
                {t('تحقق الآن', 'Check Now')}
              </button>
            </div>
          </div>
        </div>
      )}

      <main className={view === 'admin' ? 'flex-1 pb-2 lg:pb-1' : 'flex-1 pb-24 lg:pb-12'}>
        {view === 'home' && (
          <div className="animate-fade-up">
            {/* Section 1: Vibrant Light-Tech Hero */}
            <section className="relative overflow-hidden bg-gradient-to-bl from-[#e6f4ff] via-[#f6fbff] to-[#eef2ff] bg-tech-grid border-b border-sky-100/80">
              <div className="mx-auto w-full max-w-[1280px] lg:max-w-[80%] px-4 sm:px-6 xl:px-10 pt-7 sm:pt-12 pb-10 sm:pb-14">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
                  <div className="lg:col-span-6 flex flex-col justify-center">
                    <p className="text-xs font-semibold text-sky-700">
                      {t(
                        `صلالة، سلطنة عُمان · السجل التجاري ${SHOP_INFO.crNumber}`,
                        `Salalah, Oman · C.R ${SHOP_INFO.crNumber}`,
                      )}
                    </p>
                    <h1 className="mt-3 text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-tight text-slate-900 leading-[1.2] text-balance">
                      {t('تقنية حديثة وصيانة ', 'Modern Tech & ')}
                      <span className="bg-gradient-to-l from-sky-600 to-cyan-500 bg-clip-text text-transparent">
                        {t('سريعة وموثوقة', 'Fast Reliable Repair')}
                      </span>{' '}
                      {t('في صلالة', 'in Salalah')}
                    </h1>
                    <p className="mt-4 text-[15px] sm:text-base leading-relaxed text-slate-600 max-w-xl">
                      {t(
                        'اكتشف أحدث اللابتوبات والتجميعات والطابعات والقطع الأصلية، أو احجز صيانة فورية داخل المركز أو في موقعك مع متابعة حية للفنيين.',
                        'Explore laptops, desktops, printers & genuine parts, or book instant in-shop and on-site repair with live tracking.',
                      )}
                    </p>

                    <div className="mt-7 flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => navigate('store')}
                        className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-sky-600 to-cyan-600 px-6 text-sm font-semibold text-white hover:from-sky-700 hover:to-cyan-700 shadow-md shadow-sky-600/20 transition-all hover:-translate-y-0.5 whitespace-nowrap shrink-0"
                      >
                        {t('تصفّح المتجر', 'Browse Store')}
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('maintenance')}
                        className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white border border-sky-200/90 px-6 text-sm font-semibold text-slate-800 hover:border-sky-400 hover:text-sky-700 shadow-xs transition-all hover:-translate-y-0.5 whitespace-nowrap shrink-0"
                      >
                        <Wrench className="h-4 w-4 text-sky-600" />
                        {t('احجز صيانة', 'Book Repair')}
                      </button>
                    </div>

                    <div className="mt-8 pt-6 border-t border-sky-200/60 flex flex-wrap items-center gap-4 text-xs text-slate-700">
                      <a
                        href={SHOP_INFO.phoneHref}
                        className="inline-flex items-center gap-1.5 font-bold text-slate-900 hover:text-sky-700 tabular-nums whitespace-nowrap"
                      >
                        <Phone className="h-3.5 w-3.5 text-sky-600" />
                        <span dir="ltr">{SHOP_INFO.phonesLine}</span>
                      </a>
                      <span aria-hidden="true" className="text-sky-300">
                        ·
                      </span>
                      <a
                        href={buildWhatsAppUrl('السلام عليكم مركز التقنية الحديثة - صلالة')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 hover:underline whitespace-nowrap"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        {t('واتساب مباشر', 'Direct WhatsApp')}
                      </a>
                    </div>
                  </div>

                  <div className="lg:col-span-6 overflow-hidden rounded-3xl border border-white bg-white shadow-xl shadow-sky-900/10 min-h-[250px]">
                    <MediaImage
                      src={IMAGES.heroStudio}
                      alt="صالة عرض ومعمل مركز التقنية الحديثة في صلالة"
                      className="h-full w-full object-cover"
                    />
                  </div>
                </div>

                {/* Lively Category Quick-Jump Row */}
                <div className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {categoryShortcuts.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveCategory(item.id);
                        navigate('store');
                      }}
                      className="group flex items-center gap-3 rounded-2xl bg-white/90 border border-white p-4 text-start shadow-sm shadow-sky-900/5 transition-all hover:-translate-y-0.5 hover:border-sky-200 hover:bg-white"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 group-hover:bg-sky-100 transition-colors">
                        {item.icon}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900">{item.label}</p>
                        <p className="text-xs text-slate-500">{t('تصفّح القسم', 'Explore')}</p>
                      </div>
                    </button>
                  ))}
                </div>

                {/* Download Buttons for iPhone, Android, Tablet & Windows PC */}
                <div className="mt-8">
                  <AppDownloadButtons layout="strip" />
                </div>
              </div>
            </section>

            {/* Section 2: Featured Products */}
            <section className="mx-auto w-full max-w-[1280px] lg:max-w-[80%] px-4 sm:px-6 xl:px-10 py-10 sm:py-14">
              <div className="flex items-end justify-between gap-4 mb-6">
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
                    {t('أبرز الأجهزة والقطع المتوفرة', 'Featured Devices & Parts')}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {t(
                      'أسعار واضحة بالريال العُماني مع ضمان المركز وفحص قبل التسليم.',
                      'Transparent OMR pricing with center warranty & pre-delivery check.',
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('store')}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-sky-700 hover:text-sky-800 whitespace-nowrap shrink-0 min-h-[40px]"
                >
                  {t('عرض الكل', 'View All')}
                  <ArrowLeft className="h-4 w-4" />
                </button>
              </div>

              {!catalogLoaded && remoteProducts.length === 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-80 rounded-2xl bg-white border border-slate-200 animate-pulse"
                    />
                  ))}
                </div>
              ) : featuredProducts.length === 0 ? (
                <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center text-sm text-slate-500">
                  {t(
                    'لا توجد أصناف مضافة في المتجر حالياً.',
                    'No products are currently listed in the store.',
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {featuredProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      customCategories={storeCategories}
                      onSelect={setSelectedProduct}
                      onAddToCart={handleAddToCart}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Section 3: Maintenance Showcase */}
            <section className="mx-auto w-full max-w-[1280px] lg:max-w-[80%] px-4 sm:px-6 xl:px-10 py-6 sm:py-10">
              <div className="rounded-3xl bg-gradient-to-l from-white via-sky-50/40 to-indigo-50/40 border border-sky-100 overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-sm">
                <div className="lg:col-span-5 aspect-[4/3] lg:aspect-auto bg-slate-100">
                  <MediaImage
                    src={IMAGES.repairLab}
                    alt="خدمة صيانة اللابتوبات وأجهزة الكمبيوتر في صلالة"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center">
                  <p className="text-xs font-semibold text-sky-700">
                    {t('الصيانة ومتابعة الفنيين', 'Repair & Live Technician Tracking')}
                  </p>
                  <h2 className="mt-2 text-2xl font-bold text-slate-900">
                    {t(
                      'نصل إليك في صلالة أو نستقبلك في المركز',
                      'On-Site Across Salalah or In-Shop Lab',
                    )}
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">
                    {t(
                      'نظام متكامل لمتابعة حالة جهازك والفني المسؤول عنه من لحظة الاستلام وحتى التسليم، مع عروض أسعار واضحة وتوقيع إلكتروني ومحادثة مباشرة.',
                      'Track your repair status from intake to delivery with clear quotes, e-signature approval, and direct chat.',
                    )}
                  </p>

                  <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-5 border-t border-sky-100">
                    <div className="flex items-start gap-3">
                      <Building2 className="h-5 w-5 text-sky-600 mt-0.5 shrink-0" />
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {t('داخل المحل', 'In-Shop Center')}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                          {t(SHOP_INFO.addressAr, SHOP_INFO.addressEn)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <MapPin className="h-5 w-5 text-indigo-600 mt-0.5 shrink-0" />
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {t('في موقع العميل', 'On-Site Visit')}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                          {t(
                            'دعم ميداني للمنازل والشركات في السعادة وعوقد والدهاريز وجميع أحياء صلالة.',
                            'Field support for homes & businesses across Al Saada, Awqad, Dahariz & Salalah.',
                          )}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-7 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => navigate('maintenance')}
                      className="inline-flex h-11 items-center justify-center rounded-xl bg-gradient-to-l from-sky-600 to-cyan-600 px-5 text-sm font-semibold text-white hover:from-sky-700 hover:to-cyan-700 shadow-sm shadow-sky-600/20 transition-all"
                    >
                      {t('اطلب صيانة الآن', 'Book Repair Now')}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('tracking')}
                      className="inline-flex h-11 items-center justify-center rounded-xl bg-white border border-slate-200 px-5 text-sm font-medium text-slate-700 hover:border-sky-300 hover:text-sky-700 transition-colors"
                    >
                      {t('تتبّع تذكرة حالية', 'Track Existing Ticket')}
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* Section 4: Customer Feedback, Complaints & Social Follow (Facebook / Instagram) */}
            <section className="mx-auto w-full max-w-[1280px] lg:max-w-[80%] px-4 sm:px-6 xl:px-10 py-6 sm:py-10">
              <FeedbackSection
                defaultName={user?.displayName || ''}
                defaultPhone={currentUserProfile?.phone || ''}
                onSubmitFeedback={handleSubmitFeedback}
              />
            </section>
          </div>
        )}

        {view === 'store' && (
          <section className="animate-fade-up mx-auto w-full max-w-[1280px] lg:max-w-[80%] px-4 sm:px-6 xl:px-10 py-6 sm:py-10 space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">
                  {t('متجر البضائع والأجهزة', 'Devices & Parts Store')}
                </h1>
                <p className="mt-1 text-sm text-slate-600">
                  {t(
                    'استعرض كافة الأجهزة والقطع المتوفرة لدى مركز التقنية الحديثة - صلالة.',
                    'Browse all laptops, desktops, printers & genuine parts at Modern Technology Center.',
                  )}
                </p>
              </div>
              <div className="relative w-full md:w-80">
                <Search className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('ابحث باسم الجهاز أو المواصفات...', 'Search devices or specs...')}
                  className="w-full rounded-xl border border-slate-200 bg-white pr-10 pl-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 min-h-[44px]"
                />
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setActiveCategory('all')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
                    activeCategory === 'all'
                      ? 'bg-gradient-to-l from-sky-600 to-cyan-600 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>{CATEGORY_LABELS.all}</span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      activeCategory === 'all'
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {categoryCounts.all || 0}
                  </span>
                </button>

                {BUILT_IN_CATEGORY_KEYS.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
                      activeCategory === cat
                        ? 'bg-gradient-to-l from-sky-600 to-cyan-600 text-white shadow-xs'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{CATEGORY_LABELS[cat]}</span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        activeCategory === cat
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {categoryCounts[cat] || 0}
                    </span>
                  </button>
                ))}

                {storeCategories.map((customCat) => {
                  const isActive = activeCategory === customCat.slug;
                  const canManageCats = isOwner || permissions.manageProducts;
                  return (
                    <div
                      key={customCat.id}
                      className={`inline-flex items-center rounded-xl transition-colors whitespace-nowrap shrink-0 min-h-[40px] ${
                        isActive
                          ? 'bg-gradient-to-l from-sky-600 to-cyan-600 text-white shadow-xs'
                          : 'bg-white border border-sky-200 text-slate-800 hover:bg-sky-50/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveCategory(customCat.slug)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium min-h-[40px]"
                      >
                        <Tag className={`h-3.5 w-3.5 ${isActive ? 'text-white' : 'text-sky-600'}`} />
                        <span>{customCat.label}</span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : 'bg-sky-50 text-sky-700'
                          }`}
                        >
                          {categoryCounts[customCat.slug] || 0}
                        </span>
                      </button>
                      {canManageCats && (
                        confirmDeleteCatId === customCat.id ? (
                          <div className="flex items-center gap-1 pl-2 pr-1">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteCatId(null);
                                handleDeleteStoreCategory(customCat.id);
                              }}
                              className="rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-rose-700"
                            >
                              حذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCatId(null)}
                              className={`rounded-md px-1 py-0.5 text-[10px] ${
                                isActive ? 'text-white/90 hover:bg-white/15' : 'text-slate-500 hover:bg-slate-100'
                              }`}
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            title={`حذف تصنيف ${customCat.label}`}
                            onClick={() => setConfirmDeleteCatId(customCat.id)}
                            className={`pl-2 pr-1.5 py-2 rounded-l-xl transition-colors ${
                              isActive
                                ? 'text-white/80 hover:text-white'
                                : 'text-slate-400 hover:text-rose-600'
                            }`}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  );
                })}

                {(isOwner || permissions.manageProducts) && (
                  <button
                    type="button"
                    onClick={() => setAddCatOpen((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[40px] border ${
                      addCatOpen
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'
                    }`}
                  >
                    <FolderPlus className="h-4 w-4" />
                    <span>{t('إضافة تصنيف', 'Add Category')}</span>
                  </button>
                )}
              </div>

              {(isOwner || permissions.manageProducts) && addCatOpen && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newCatLabel.trim()) return;
                    setSavingCat(true);
                    const createdSlug = await handleAddStoreCategory(newCatLabel, newCatImage);
                    setSavingCat(false);
                    if (createdSlug) {
                      setNewCatLabel('');
                      setAddCatOpen(false);
                      setActiveCategory(createdSlug);
                    }
                  }}
                  className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-sky-200 bg-white p-3.5 shadow-xs"
                >
                  <div className="flex-1 min-w-[200px]">
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={60}
                      value={newCatLabel}
                      onChange={(e) => setNewCatLabel(e.target.value)}
                      placeholder="اسم التصنيف الجديد (مثال: نقاط بيع POS، أجهزة صوتية، مستعمل بحالة ممتازة...)"
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-sky-500 min-h-[40px]"
                    />
                  </div>
                  <select
                    value={newCatImage}
                    onChange={(e) => setNewCatImage(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 min-h-[40px]"
                    aria-label="الصورة الافتراضية للتصنيف"
                  >
                    {MODEL_IMAGE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        صورة: {opt.labelAr}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={savingCat}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-60 min-h-[40px]"
                  >
                    <Plus className="h-4 w-4" />
                    {savingCat ? 'جاري الحفظ...' : 'حفظ التصنيف'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAddCatOpen(false);
                      setNewCatLabel('');
                    }}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 min-h-[40px]"
                  >
                    إلغاء
                  </button>
                </form>
              )}
            </div>

            {filteredProducts.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-12 text-center">
                <p className="text-sm font-medium text-slate-700">
                  {t('لا توجد أصناف متوفرة حالياً في هذا القسم', 'No available products in this section')}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveCategory('all');
                  }}
                  className="mt-3 text-sm font-medium text-sky-700 hover:underline"
                >
                  {t('عرض جميع المنتجات المتوفرة', 'Show all available products')}
                </button>
              </div>
            ) : activeCategory === 'all' && !searchQuery.trim() ? (
              <div className="space-y-8">
                {groupedStoreSections.map((sec) => (
                  <div key={sec.category} className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2">
                      <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                        {categoryIconMap[sec.category] || <Tag className="h-4 w-4 text-sky-600" />}
                        <span>{sec.label}</span>
                        <span className="rounded-lg bg-sky-50 border border-sky-200 px-2 py-0.5 text-xs font-bold text-sky-700 tabular-nums">
                          {sec.items.length}
                        </span>
                      </h2>
                      <button
                        type="button"
                        onClick={() => setActiveCategory(sec.category)}
                        className="text-xs font-semibold text-sky-700 hover:underline"
                      >
                        {t('عرض هذا القسم فقط', 'View section')}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                      {sec.items.map((product) => (
                        <ProductCard
                          key={product.id}
                          product={product}
                          customCategories={storeCategories}
                          onSelect={setSelectedProduct}
                          onAddToCart={handleAddToCart}
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                {filteredProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    customCategories={storeCategories}
                    onSelect={setSelectedProduct}
                    onAddToCart={handleAddToCart}
                  />
                ))}
              </div>
            )}
          </section>
        )}

        {view === 'maintenance' && (
          <div className="animate-fade-up">
            <MaintenanceView
              user={user}
              defaultPhone={currentUserProfile?.phone || extractPhoneFromCustomerEmail(user?.email)}
              submitting={submitting}
              customersLedger={canAccessAdmin ? customersLedger : []}
              onSignIn={openSignIn}
              onCreateTicket={handleCreateTicket}
              onGoToTracking={() => navigate('tracking')}
            />
          </div>
        )}

        {view === 'tracking' && (
          <div className="animate-fade-up">
            <TrackingView
              user={user}
              authReady={authReady}
              orders={orders}
              tickets={tickets}
              canManageMaintenance={permissions.manageMaintenance || isOwner}
              onSignIn={openSignIn}
              onApproveQuote={handleApproveQuote}
              onCancelTicket={handleCancelTicket}
              onCancelOrder={handleCancelOrder}
              onGoToStore={() => navigate('store')}
              onGoToMaintenance={() => navigate('maintenance')}
              onToast={showToast}
            />
          </div>
        )}

        {view === 'admin' && !authReady && (
          <div className="flex min-h-[55vh] flex-col items-center justify-center gap-3 text-slate-500">
            <Loader2 className="h-7 w-7 animate-spin text-sky-600" />
            <p className="text-sm font-semibold">
              {t('جاري استعادة جلستك...', 'Restoring your session...')}
            </p>
          </div>
        )}

        {view === 'admin' && authReady && user && !user.emailVerified && isOwnerEmail(user.email) && (
          <section className="mx-auto max-w-lg px-4 sm:px-6 py-16 text-center">
            <div className="rounded-3xl bg-white border border-amber-200 p-8 shadow-sm space-y-4">
              <MailCheck className="mx-auto h-10 w-10 text-amber-600" />
              <h2 className="text-xl font-bold text-slate-900">
                تأكيد ملكية البريد لفتح لوحة الإدارة
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                أرسلنا رابط تفعيل إلى بريدك <strong>{user.email}</strong>. افتح الرسالة واضغط رابط التفعيل ثم اضغط الزر أدناه لفتح كامل صلاحيات الإدارة.
              </p>
              <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
                <button
                  type="button"
                  onClick={handleRefreshVerification}
                  className="rounded-xl bg-sky-600 px-5 py-3 text-sm font-semibold text-white hover:bg-sky-700 min-h-[44px]"
                >
                  تم التفعيل — افتح الإدارة
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await resendVerificationEmail();
                    showToast('تمت إعادة إرسال رابط التفعيل', 'info');
                  }}
                  className="rounded-xl border border-slate-200 px-5 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  إعادة إرسال الرابط
                </button>
              </div>
            </div>
          </section>
        )}

        {view === 'admin' && dashboardUnlocked && canAccessAdmin && effectiveUser && (
          <div className="animate-fade-up">
            <Suspense
              fallback={
                <div className="flex min-h-[50vh] items-center justify-center p-8 text-sm font-bold text-slate-600">
                  جارٍ تحميل لوحة التحكم...
                </div>
              }
            >
              <AdminDashboard
                user={effectiveUser}
                authReady={authReady}
                permissions={permissions}
                currentUserProfile={currentUserProfile}
                products={products}
                customCategories={storeCategories}
                onAddStoreCategory={handleAddStoreCategory}
                onDeleteStoreCategory={handleDeleteStoreCategory}
                orders={orders}
                tickets={tickets}
                technicians={technicians}
                invoices={invoices}
                quotations={quotations}
                suppliers={suppliers}
                customersLedger={customersLedger}
                purchases={purchases}
                expenses={expenses}
                receipts={receipts}
                returnsLedger={returnsLedger}
                transfers={transfers}
                feedbackList={feedbackList}
                dailyLogs={dailyLogs}
                usersList={usersList}
                staffInvites={staffInvites}
                shortages={shortages}
                initialTab={initialAdminTab}
                onClearInitialTab={() => setInitialAdminTab(null)}
                hasRemoteProducts={remoteProducts.length > 0}
                onNotify={showToast}
                onSeedCatalog={handleSeedCatalog}
                onClearRecords={handleClearRecords}
                onSaveProduct={handleSaveProduct}
                onUpdateProductStock={handleUpdateProductStock}
                onBulkUpdateProductStocks={handleBulkUpdateProductStocks}
                onBulkImportProducts={handleBulkImportProducts}
                onDeleteProduct={handleDeleteProduct}
                onAddShortage={handleAddShortage}
                onUpdateShortage={handleUpdateShortage}
                onDeleteShortage={handleDeleteShortage}
                onAdminCreateTicket={handleAdminCreateTicket}
                onUpdateTicket={handleAdminUpdateTicket}
                onDeleteTicket={handleDeleteTicket}
                onStaffSignTicket={handleStaffSignTicket}
                onUpdateOrder={handleAdminUpdateOrder}
                onDeleteOrder={handleDeleteOrder}
                onSaveQuotation={handleSaveQuotation}
                onDeleteQuotation={handleDeleteQuotation}
                onRecordQuotationPrint={handleRecordQuotationPrint}
                onConvertQuotationToInvoice={handleConvertQuotationToInvoice}
                onSignQuotationCustomer={handleSignQuotationCustomer}
                onAddSupplier={handleAddSupplier}
                onUpdateSupplier={handleUpdateSupplier}
                onDeleteSupplier={handleDeleteSupplier}
                onAddCustomerLedger={handleAddCustomerLedger}
                onUpdateCustomerLedger={handleUpdateCustomerLedger}
                onBulkImportParties={handleBulkImportParties}
                onDeleteCustomerLedger={handleDeleteCustomerLedger}
                onRecordPurchase={handleRecordPurchase}
                onUpdatePurchase={handleUpdatePurchase}
                onDeletePurchase={handleDeletePurchase}
                onRecordExpense={handleRecordExpense}
                onDeleteExpense={handleDeleteExpense}
                onRecordReceipt={handleRecordReceipt}
                onDeleteReceipt={handleDeleteReceipt}
                onRecordReturn={handleRecordReturn}
                onDeleteReturn={handleDeleteReturn}
                onRecordTransfer={handleRecordTransfer}
                onSaveTreasuryOpeningBalances={handleSaveTreasuryOpeningBalances}
                onDeleteTransfer={handleDeleteTransfer}
                onUpdateFeedbackStatus={handleUpdateFeedbackStatus}
                onDeleteFeedback={handleDeleteFeedback}
                onLogDailyActivity={handleLogDailyActivity}
                soundEnabled={soundEnabled}
                onToggleSound={handleToggleSound}
                onSwitchUser={openStaffLogin}
                onSignOut={handleSignOut}
              />
            </Suspense>
          </div>
        )}
      </main>

      {/* Bilingual Official Footer — Customer-facing screens ONLY */}
      {view !== 'admin' && (
      <footer className="no-print border-t border-slate-200/80 bg-white pb-20 lg:pb-0">
        <div className="mx-auto w-full max-w-[1280px] lg:max-w-[80%] px-4 sm:px-6 xl:px-10 py-8 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
          <div className="space-y-1.5">
            <p className="font-bold text-slate-900">{SHOP_INFO.fullTitle}</p>
            <p className="text-xs font-semibold text-sky-800">{SHOP_INFO.nameEn}</p>
            <p className="text-xs text-slate-600">
              السجل التجاري: <strong className="font-mono">{SHOP_INFO.crNumber}</strong> · C.R: {SHOP_INFO.crNumber}
            </p>
            <p className="text-xs text-slate-500">
              {SHOP_INFO.addressAr}
              <br />
              {SHOP_INFO.addressEn}
            </p>
            <p className="text-xs leading-relaxed text-slate-500 pt-1">
              {SHOP_INFO.hours} · {SHOP_INFO.fridayHours}
            </p>
          </div>

          <div className="space-y-2.5 text-xs text-slate-600">
            <p className="font-semibold text-slate-900">
              {t('التواصل السريع وتحميل التطبيق', 'Contact & App Download')}
            </p>
            <a href={SHOP_INFO.phoneHref} className="flex items-center gap-2 hover:text-sky-700">
              <Phone className="h-3.5 w-3.5 text-sky-600" />
              <span dir="ltr" className="tabular-nums font-semibold">
                {SHOP_INFO.phonesLine}
              </span>
            </a>
            <a
              href={`mailto:${SHOP_INFO.email}`}
              className="flex items-center gap-2 hover:text-sky-700"
            >
              <Mail className="h-3.5 w-3.5 text-sky-600" />
              <span dir="ltr">{SHOP_INFO.email}</span>
            </a>
            <a
              href={buildWhatsAppUrl('السلام عليكم مركز التقنية الحديثة - صلالة')}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 hover:text-emerald-700 font-semibold"
            >
              <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
              <span>{t('محادثة واتساب مباشرة', 'Direct WhatsApp Chat')}</span>
            </a>
            <div className="pt-2">
              <AppDownloadButtons layout="row" />
            </div>
          </div>

          <div className="flex flex-col items-start md:items-end justify-between gap-3">
            {user ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                  <UserIcon className="h-3.5 w-3.5 text-sky-600" />
                  {user.displayName || extractPhoneFromCustomerEmail(user.email) || user.email}
                </span>
                {canAccessAdmin && (
                  <button
                    type="button"
                    onClick={() => navigate('admin')}
                    className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-100"
                  >
                    {t('لوحة التحكم', 'Dashboard')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {t('خروج', 'Sign Out')}
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={openSignIn}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 min-h-[38px]"
                >
                  <LogIn className="h-3.5 w-3.5 text-emerald-600" />
                  {t('دخول العملاء', 'Customer Sign In')}
                </button>
                <button
                  type="button"
                  onClick={openStaffLogin}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/80 px-3.5 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 min-h-[38px]"
                >
                  <KeyRound className="h-3.5 w-3.5 text-indigo-600" />
                  {t('دخول المصرح لهم', 'Authorized Staff')}
                </button>
                <button
                  type="button"
                  onClick={openOwnerDashboardLogin}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 min-h-[38px]"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />
                  {t('دخول المالك', 'Owner Login')}
                </button>
              </div>
            )}
            <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" />
              © {new Date().getFullYear()} {SHOP_INFO.fullTitle}
            </p>
          </div>
        </div>
      </footer>
      )}

      {/* Mobile / Tablet Bottom Tab Bar (Hidden inside Admin Dashboard so bottom browser icons never cover admin screens) */}
      {view !== 'admin' && (
      <nav
        aria-label="التنقل الرئيسي"
        className="app-mobile-bottom-nav no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200/90 bg-white/92 backdrop-blur-md pb-safe"
      >
        <div
          className={`grid h-16 items-center ${
            canAccessAdmin ? 'grid-cols-5' : 'grid-cols-4'
          }`}
        >
          <button
            type="button"
            onClick={() => navigate('home')}
            className={`flex flex-col items-center justify-center gap-1 h-full ${
              view === 'home' ? 'text-sky-600' : 'text-slate-500'
            }`}
          >
            <Home className="h-5 w-5" />
            <span className="text-[10px] font-medium">{t('الرئيسية', 'Home')}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('store')}
            className={`flex flex-col items-center justify-center gap-1 h-full ${
              view === 'store' ? 'text-sky-600' : 'text-slate-500'
            }`}
          >
            <Store className="h-5 w-5" />
            <span className="text-[10px] font-medium">{t('المتجر', 'Store')}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('maintenance')}
            className={`flex flex-col items-center justify-center gap-1 h-full ${
              view === 'maintenance' ? 'text-sky-600' : 'text-slate-500'
            }`}
          >
            <Wrench className="h-5 w-5" />
            <span className="text-[10px] font-medium">{t('الصيانة', 'Repair')}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('tracking')}
            className={`flex flex-col items-center justify-center gap-1 h-full ${
              view === 'tracking' ? 'text-sky-600' : 'text-slate-500'
            }`}
          >
            <Clock className="h-5 w-5" />
            <span className="text-[10px] font-medium">{t('طلباتي', 'Orders')}</span>
          </button>

          {canAccessAdmin && (
            <button
              type="button"
              onClick={() => navigate('admin')}
              className={`flex flex-col items-center justify-center gap-1 h-full ${
                view === 'admin' ? 'text-sky-600' : 'text-slate-500'
              }`}
            >
              <ShieldCheck className="h-5 w-5" />
              <span className="text-[10px] font-medium">{t('التحكم', 'Panel')}</span>
            </button>
          )}
        </div>
      </nav>
      )}

      {/* Floating Draggable Global Voice Assistant across the entire application */}
      {effectiveUser && canAccessAdmin && (
        <VoiceCommandButton
          mode="global"
          variant="fab"
          fabOffsetClass="bottom-5 left-5"
          label="مساعد صوتي"
          context={{
            customers: customersLedger.map((c) => ({ id: c.id, name: c.name, phone: c.phone })),
            suppliers: suppliers.map((s) => ({ id: s.id, name: s.name, company: s.company })),
            technicians: technicians.map((tc) => ({ id: tc.id, name: tc.name })),
            products: products.map((p) => ({
              id: p.id,
              name: p.name,
              brand: p.brand,
              category: p.category,
              specs: p.specs ? p.specs.slice(0, 60) : '',
              price: p.price,
              stockQty: p.stockQty,
            })),
          }}
          onResult={(raw) => {
            const data = raw as VoiceGlobalResult;
            const intent = data.intent || 'navigate';
            const fallbackTabByIntent: Record<string, string> = {
              ticket: 'tickets',
              sales: 'sales',
              quotation: 'quotations',
              expense: 'payment_voucher',
              purchase: 'purchases',
              navigate: 'sales',
            };
            const targetTab = (data.targetTab || fallbackTabByIntent[intent] || 'sales').trim();

            if (!dashboardUnlocked) setDashboardUnlocked(true);
            if (view !== 'admin') setView('admin');
            setInitialAdminTab(targetTab);

            if (intent === 'ticket' && data.ticket) {
              dispatchGlobalVoiceCommand('ticket', {
                ...data.ticket,
                transcript: data.transcript || data.ticket.transcript,
              });
            } else if (intent === 'sales' && data.sales) {
              dispatchGlobalVoiceCommand('sales', {
                ...data.sales,
                transcript: data.transcript || data.sales.transcript,
              });
            } else if (intent === 'quotation' && data.quotation) {
              dispatchGlobalVoiceCommand('quotation', {
                ...data.quotation,
                transcript: data.transcript || data.quotation.transcript,
              });
            } else if (intent === 'expense' && data.expense) {
              dispatchGlobalVoiceCommand('expense', {
                ...data.expense,
                transcript: data.transcript || data.expense.transcript,
              });
            } else if (intent === 'purchase' && data.purchase) {
              dispatchGlobalVoiceCommand('purchase', data.purchase);
            } else {
              showToast(data.summaryAr || 'تم الانتقال للشاشة المطلوبة بالصوت.', 'info');
            }
          }}
          onNotify={(msg, tone) => showToast(msg, tone || 'info')}
        />
      )}

      {/* Modals & Drawers */}
      {pendingImportProgress && (
        <div
          dir="rtl"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[120] w-[min(92vw,460px)] rounded-2xl border border-emerald-300 bg-white/95 backdrop-blur-md px-4 py-3 shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-emerald-900">
            <span>{pendingImportProgress.label}</span>
            <span className="tabular-nums text-emerald-700">
              {pendingImportProgress.done} / {pendingImportProgress.total}
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-emerald-100">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-200"
              style={{
                width: `${Math.min(
                  100,
                  Math.round(
                    (pendingImportProgress.done / Math.max(1, pendingImportProgress.total)) * 100,
                  ),
                )}%`,
              }}
            />
          </div>
        </div>
      )}
      <AuthModal
        open={authModalOpen}
        purpose={authModalPurpose}
        onOfflineLocalLogin={handleOfflineLocalLogin}
        onClose={() => {
          setAuthModalOpen(false);
        }}
        onSuccess={(msg, email, signedInUid, portal) => {
          const targetUid = signedInUid || auth.currentUser?.uid || '';
          const resolvedPortal: AuthPortalPurpose = portal || authModalPurpose;
          if (targetUid) {
            setPendingDashboardAuth({ uid: targetUid, portal: resolvedPortal });
            // If re-authenticating as the same user, refresh Firestore permissions immediately
            if (user && targetUid === user.uid) {
              getDoc(doc(db, 'users', targetUid))
                .then((snap) => {
                  if (snap.exists()) {
                    const data = snap.data() as Omit<UserProfile, 'id'>;
                    setCurrentUserProfile({ id: snap.id, ...data });
                    if (!(auth.currentUser?.emailVerified && isOwnerEmail(email))) {
                      const isProvisionedStaff =
                        data.active !== false &&
                        (data.role !== 'customer' ||
                          hasAnyStaffPermission(data.permissions || EMPTY_PERMISSIONS));
                      setAccountActive(data.active !== false);
                      if (
                        (auth.currentUser?.emailVerified ||
                          isInternalStaffEmail(email) ||
                          isProvisionedStaff) &&
                        data.active !== false
                      ) {
                        setPermissions(
                          data.role === 'admin'
                            ? ROLE_PRESET_PERMISSIONS.admin
                            : { ...EMPTY_PERMISSIONS, ...(data.permissions || {}) },
                        );
                      } else {
                        setPermissions(EMPTY_PERMISSIONS);
                      }
                    }
                  }
                  setProfileSyncedUid(targetUid);
                })
                .catch(() => {
                  setProfileSyncedUid(targetUid);
                });
            }
          } else {
            showToast(msg, 'success');
          }
        }}
      />

      <ProductDetailSheet
        product={selectedProduct}
        customCategories={storeCategories}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={handleAddToCart}
      />

      <CartDrawer
        open={cartOpen}
        items={cart}
        user={user}
        defaultPhone={currentUserProfile?.phone || extractPhoneFromCustomerEmail(user?.email)}
        submitting={submitting}
        customersLedger={canAccessAdmin ? customersLedger : []}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveCartItem}
        onSignIn={openSignIn}
        onCheckout={handleCheckout}
        onGoToTracking={() => navigate('tracking')}
      />

      <OfflineIndicator />

      {/* Semantic Multi-Color Notifications (Admin vs Customer, Green/Red/Amber/Blue/Indigo/Teal) */}
      {toast && (
        <div
          role="status"
          className={`no-print fixed ${
            view === 'admin' ? 'bottom-4 lg:bottom-6' : 'bottom-20 lg:bottom-6'
          } left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-2 rounded-2xl px-4 py-3 text-xs font-bold shadow-xl max-w-[92vw] ${
            toastStyles[toast.tone].bg
          }`}
        >
          {toastStyles[toast.tone].icon}
          <span className="truncate">{toast.msg}</span>
        </div>
      )}
    </div>
  );
}
