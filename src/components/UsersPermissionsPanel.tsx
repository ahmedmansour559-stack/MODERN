import React, { useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Clock,
  Edit3,
  ExternalLink,
  KeyRound,
  PenLine,
  Percent,
  Phone,
  Plus,
  Printer,
  Save,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import {
  createStaffAuthAccount,
  db,
  FIREBASE_AUTH_PROVIDERS_URL,
  getAuthErrorMessage,
  handleFirestoreError,
  isOwnerEmail,
  OperationType,
  usernameToEmail,
} from '../lib/firebase';
import {
  PERMISSION_LABELS,
  ROLE_LABELS,
  ROLE_PRESET_PERMISSIONS,
  type CustomerLedger,
  type StaffInvite,
  type UserPermissions,
  type UserProfile,
  type UserRole,
} from '../types';
import { smartMatch } from '../lib/smartSearch';
import { SearchableEntitySelect, type EntityOption } from './SearchableEntitySelect';
import { SignatureImage } from './SignatureImage';
import { SignaturePadBox } from './SignaturePadBox';

interface UsersPermissionsPanelProps {
  users: UserProfile[];
  invites: StaffInvite[];
  customersLedger?: CustomerLedger[];
  currentUserId: string;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

const ROLE_ORDER: UserRole[] = ['customer', 'technician', 'sales', 'manager', 'admin'];
const PERM_KEYS: (keyof UserPermissions)[] = [
  'manageProducts',
  'manageOrders',
  'manageMaintenance',
  'manageTechnicians',
  'manageInvoices',
  'manageQuotations',
  'manageSuppliers',
  'manageAccounting',
  'viewDailyReport',
  'viewFinancialTotals',
  'manageUsers',
  'deleteRecords',
];

function normalizePermissions(perms?: Partial<UserPermissions>): UserPermissions {
  return {
    manageProducts: perms?.manageProducts === true,
    manageOrders: perms?.manageOrders === true,
    manageMaintenance: perms?.manageMaintenance === true,
    manageTechnicians: perms?.manageTechnicians === true,
    manageInvoices: perms?.manageInvoices === true,
    manageQuotations: perms?.manageQuotations === true,
    manageSuppliers: perms?.manageSuppliers === true,
    manageAccounting: perms?.manageAccounting === true,
    viewDailyReport: perms?.viewDailyReport === true,
    viewFinancialTotals: perms?.viewFinancialTotals === true,
    manageUsers: perms?.manageUsers === true,
    deleteRecords: perms?.deleteRecords === true,
  };
}

function hasAnyTruePermission(perms: UserPermissions): boolean {
  return Object.values(perms).some(Boolean);
}

function resolveRoleWithPermissions(role: UserRole, perms: UserPermissions): UserRole {
  if (role === 'customer' && hasAnyTruePermission(perms)) {
    return perms.manageMaintenance && !perms.manageInvoices && !perms.manageAccounting
      ? 'technician'
      : 'sales';
  }
  return role;
}

export const UsersPermissionsPanel: React.FC<UsersPermissionsPanelProps> = ({
  users,
  invites,
  customersLedger = [],
  currentUserId,
  onNotify,
}) => {
  const customerOptions = useMemo<EntityOption[]>(
    () =>
      customersLedger.map((c) => ({
        id: c.id,
        label: c.name,
        sublabel: [c.phone, c.company].filter(Boolean).join(' · ') || undefined,
        searchText: `${c.phone || ''} ${c.company || ''}`,
      })),
    [customersLedger],
  );

  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Add user form (supports username + password + approved signature + discount/print limits)
  const [showAddForm, setShowAddForm] = useState(true);
  const [newName, setNewName] = useState('');
  const [newUsernameOrEmail, setNewUsernameOrEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('technician');
  const [newPerms, setNewPerms] = useState<UserPermissions>({
    ...ROLE_PRESET_PERMISSIONS.technician,
  });
  const [newMaxDiscount, setNewMaxDiscount] = useState('0');
  const [newDiscountCustomer, setNewDiscountCustomer] = useState('');
  const [newMaxPrintCount, setNewMaxPrintCount] = useState('0');
  const [newApprovedSignature, setNewApprovedSignature] = useState('');
  const [showNewSignPad, setShowNewSignPad] = useState(false);
  const [savingNew, setSavingNew] = useState(false);

  // Signature editor modal target for existing user
  const [signingUserId, setSigningUserId] = useState<string | null>(null);

  // Full inline record editor for both registered users and pending invites
  interface EditRecordDraft {
    kind: 'user' | 'invite';
    id: string;
    email: string;
    locked: boolean;
    owner: boolean;
    displayName: string;
    username: string;
    phone: string;
    role: UserRole;
    permissions: UserPermissions;
    maxDiscountPercent: string;
    allowedDiscountCustomer: string;
    maxPrintCount: string;
    active: boolean;
    approvedSignature: string;
    showSignPad: boolean;
  }
  const [editDraft, setEditDraft] = useState<EditRecordDraft | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [emailProviderDisabled, setEmailProviderDisabled] = useState(false);
  const [activatingInviteId, setActivatingInviteId] = useState<string | null>(null);
  const [inviteActivationPassword, setInviteActivationPassword] = useState('');

  const filteredUsers = users.filter((u) =>
    smartMatch(search, u.displayName, u.email, u.username, u.phone, ROLE_LABELS[u.role]),
  );

  const existingEmailSet = new Set(users.map((u) => u.email.trim().toLowerCase()));

  const filteredInvites = invites.filter((inv) => {
    if (existingEmailSet.has(inv.email.trim().toLowerCase())) return false;
    return smartMatch(search, inv.displayName, inv.email, inv.username, inv.phone, ROLE_LABELS[inv.role]);
  });

  const isPrimaryOwner = (email: string) => isOwnerEmail(email);

  const saveInviteRecord = async (params: {
    resolvedEmail: string;
    cleanUsername: string;
    cleanName: string;
    cleanPhone: string;
    maxDiscountPercent: number;
    allowedDiscountCustomer: string;
    maxPrintCount: number;
  }) => {
    const inviteRef = doc(db, 'staff_invites', params.resolvedEmail);
    const existingInviteSnap = await getDoc(inviteRef);
    const commonFields = {
      username: params.cleanUsername,
      displayName: params.cleanName,
      phone: params.cleanPhone,
      role: newRole,
      permissions: normalizePermissions(newPerms),
      approvedSignature: newApprovedSignature || '',
      maxDiscountPercent: params.maxDiscountPercent,
      allowedDiscountCustomer: params.allowedDiscountCustomer,
      maxPrintCount: params.maxPrintCount,
      active: true,
      updatedAt: serverTimestamp(),
    };
    if (existingInviteSnap.exists()) {
      await updateDoc(inviteRef, commonFields);
    } else {
      await setDoc(inviteRef, {
        ...commonFields,
        email: params.resolvedEmail,
        invitedBy: currentUserId,
        createdAt: serverTimestamp(),
      });
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim().slice(0, 100);
    const rawLogin = newUsernameOrEmail.trim();
    const resolvedEmail = usernameToEmail(rawLogin);
    const cleanUsername = (rawLogin.includes('@') ? rawLogin.split('@')[0] : rawLogin)
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 60);
    const cleanPhone = newPhone.trim().slice(0, 24);
    const maxDiscountPercent = Math.max(0, Math.min(100, Number(newMaxDiscount) || 0));
    const maxPrintCount = Math.max(0, Math.min(999, Math.trunc(Number(newMaxPrintCount) || 0)));
    const allowedDiscountCustomer = newDiscountCustomer.trim().slice(0, 100);

    if (cleanName.length < 2) {
      onNotify('يرجى إدخال الاسم الكامل للموظف أو الفني.', 'warning');
      return;
    }
    if (!resolvedEmail) {
      onNotify('أدخل اسم مستخدم بالإنجليزية (مثل ali أو tech1) أو بريداً إلكترونياً صحيحاً.', 'warning');
      return;
    }
    if (isOwnerEmail(resolvedEmail)) {
      onNotify('هذا البريد هو حساب المالك الأساسي ويملك كامل الصلاحيات بالفعل.', 'info');
      return;
    }

    setSavingNew(true);
    try {
      const existingUser = users.find(
        (u) => u.email.trim().toLowerCase() === resolvedEmail,
      );

      const normalizedNewPerms = normalizePermissions(newPerms);
      const effectiveRole = resolveRoleWithPermissions(newRole, normalizedNewPerms);

      if (existingUser) {
        await updateDoc(doc(db, 'users', existingUser.id), {
          role: effectiveRole,
          username: cleanUsername,
          permissions: normalizedNewPerms,
          maxDiscountPercent,
          allowedDiscountCustomer,
          maxPrintCount,
          ...(newApprovedSignature ? { approvedSignature: newApprovedSignature } : {}),
          active: true,
          displayName: cleanName,
          phone: (cleanPhone || existingUser.phone || '').slice(0, 24),
          updatedAt: serverTimestamp(),
        });
        onNotify(`تم تحديث صلاحيات وحدود ${cleanName} بنجاح وتفعيلها فوراً.`, 'success');
      } else if (newPassword.trim().length > 0) {
        if (newPassword.trim().length < 6) {
          onNotify('كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل.', 'warning');
          setSavingNew(false);
          return;
        }

        // Step 1: Attempt direct Firebase Auth account creation (separated from Firestore write)
        let createdAuth: { uid: string; email: string } | null = null;
        let authFallbackCode = '';
        try {
          createdAuth = await createStaffAuthAccount(
            rawLogin,
            newPassword.trim(),
            cleanName,
          );
        } catch (authErr) {
          authFallbackCode = (authErr as { code?: string })?.code || 'auth/unknown';
        }

        // Step 2: Persist staff profile to Firestore (users/{uid} or staff_invites fallback)
        if (createdAuth) {
          const userRef = doc(db, 'users', createdAuth.uid);
          const existingSnap = await getDoc(userRef);
          if (existingSnap.exists()) {
            await updateDoc(userRef, {
              username: cleanUsername,
              displayName: cleanName,
              phone: cleanPhone,
              role: effectiveRole,
              permissions: normalizedNewPerms,
              approvedSignature: newApprovedSignature || '',
              maxDiscountPercent,
              allowedDiscountCustomer,
              maxPrintCount,
              active: true,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(userRef, {
              uid: createdAuth.uid,
              email: createdAuth.email,
              username: cleanUsername,
              displayName: cleanName,
              phone: cleanPhone,
              role: effectiveRole,
              permissions: normalizedNewPerms,
              approvedSignature: newApprovedSignature || '',
              maxDiscountPercent,
              allowedDiscountCustomer,
              maxPrintCount,
              active: true,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          onNotify(
            `تم إنشاء حساب ${cleanName} بنجاح! يمكنه الدخول فوراً باسم المستخدم (${cleanUsername}) وكلمة المرور المحددة.`,
            'success',
          );
        } else {
          // Graceful fallback: save full staff profile & permissions to staff_invites so record is never lost
          await saveInviteRecord({
            resolvedEmail,
            cleanUsername,
            cleanName,
            cleanPhone,
            maxDiscountPercent,
            allowedDiscountCustomer,
            maxPrintCount,
          });
          if (authFallbackCode === 'auth/operation-not-allowed') {
            setEmailProviderDisabled(true);
            onNotify(
              `تم حفظ سجل ${cleanName} وصلاحياته وتوقيعه بنجاح! لتفعيل دخوله بكلمة مرور فعّل Email/Password من الرابط الظاهر أعلى النموذج، أو أضف بريد Gmail للدخول فوراً عبر Google.`,
              'warning',
            );
          } else if (authFallbackCode === 'auth/email-already-in-use') {
            onNotify(
              `تم حفظ صلاحيات وتوقيع ${cleanName} في السجل بنجاح (هذا البريد مسجّل مسبقاً في النظام).`,
              'success',
            );
          } else {
            const parsed = getAuthErrorMessage({ code: authFallbackCode });
            onNotify(
              `تم حفظ سجل ${cleanName} في الدعوات بنجاح (${parsed.title}).`,
              'warning',
            );
          }
        }
      } else {
        // Pre-authorized invite without password (user signs in via Google or Email)
        await saveInviteRecord({
          resolvedEmail,
          cleanUsername,
          cleanName,
          cleanPhone,
          maxDiscountPercent,
          allowedDiscountCustomer,
          maxPrintCount,
        });
        onNotify(`تم حفظ سجل ${cleanName} — ستُفعّل صلاحياته وتوقيعه تلقائياً عند أول دخول.`, 'success');
      }

      setNewName('');
      setNewUsernameOrEmail('');
      setNewPassword('');
      setNewPhone('');
      setNewRole('technician');
      setNewPerms({ ...ROLE_PRESET_PERMISSIONS.technician });
      setNewMaxDiscount('0');
      setNewDiscountCustomer('');
      setNewMaxPrintCount('0');
      setNewApprovedSignature('');
      setShowNewSignPad(false);
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : '';
      if (errMsg.toLowerCase().includes('permission')) {
        onNotify(
          'تعذّر حفظ السجل لعدم توفر صلاحية إدارة المستخدمين أو عدم تفعيل بريد المدير.',
          'error',
        );
      } else {
        onNotify('تعذّر حفظ سجل المستخدم، تحقق من الاتصال وحاول مرة أخرى.', 'error');
      }
      console.error('Failed to save user record:', error);
    } finally {
      setSavingNew(false);
    }
  };

  const updateUserAccess = async (
    target: UserProfile,
    updates: Partial<
      Pick<
        UserProfile,
        | 'role'
        | 'permissions'
        | 'active'
        | 'approvedSignature'
        | 'maxDiscountPercent'
        | 'allowedDiscountCustomer'
        | 'maxPrintCount'
      >
    >,
  ) => {
    setBusyId(target.id);
    try {
      const nextPerms = normalizePermissions(updates.permissions ?? target.permissions);
      const nextRole = updates.role
        ? updates.role
        : resolveRoleWithPermissions(target.role, nextPerms);
      const safeName = (target.displayName || target.email?.split('@')[0] || 'موظف')
        .trim()
        .slice(0, 100);
      const safePhone = (target.phone || '').trim().slice(0, 24);
      await updateDoc(doc(db, 'users', target.id), {
        role: nextRole,
        permissions: nextPerms,
        active: updates.active ?? (target.active !== false),
        displayName: safeName.length >= 1 ? safeName : 'موظف',
        phone: safePhone,
        ...(updates.approvedSignature !== undefined
          ? { approvedSignature: updates.approvedSignature }
          : {}),
        ...(updates.maxDiscountPercent !== undefined
          ? { maxDiscountPercent: updates.maxDiscountPercent }
          : {}),
        ...(updates.allowedDiscountCustomer !== undefined
          ? { allowedDiscountCustomer: updates.allowedDiscountCustomer }
          : {}),
        ...(updates.maxPrintCount !== undefined
          ? { maxPrintCount: updates.maxPrintCount }
          : {}),
        updatedAt: serverTimestamp(),
      });
      onNotify(`تم تحديث صلاحيات وإعدادات ${safeName} وتطبيقها مباشرة`, 'success');
    } catch (error) {
      onNotify('تعذّر تحديث صلاحيات المستخدم، تحقق من الاتصال وصلاحية إدارة المستخدمين.', 'error');
      handleFirestoreError(error, OperationType.UPDATE, `users/${target.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteInvite = async (invite: StaffInvite) => {
    setBusyId(invite.id);
    try {
      await deleteDoc(doc(db, 'staff_invites', invite.id));
      if (editDraft?.kind === 'invite' && editDraft.id === invite.id) {
        setEditDraft(null);
      }
      onNotify(`تم حذف ${invite.displayName} من الدعوات`, 'info');
    } catch (error) {
      onNotify('تعذّر حذف الدعوة.', 'error');
      handleFirestoreError(error, OperationType.DELETE, `staff_invites/${invite.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleActivateInviteWithPassword = async (invite: StaffInvite) => {
    const cleanPassword = inviteActivationPassword.trim();
    if (cleanPassword.length < 6) {
      onNotify('كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل.', 'warning');
      return;
    }
    setBusyId(invite.id);
    try {
      const createdAuth = await createStaffAuthAccount(
        invite.email,
        cleanPassword,
        invite.displayName,
      );
      const normalizedPerms = normalizePermissions(invite.permissions);
      const effectiveRole = resolveRoleWithPermissions(invite.role, normalizedPerms);
      const userRef = doc(db, 'users', createdAuth.uid);
      await setDoc(
        userRef,
        {
          uid: createdAuth.uid,
          email: createdAuth.email,
          username: invite.username || '',
          displayName: invite.displayName,
          phone: invite.phone || '',
          role: effectiveRole,
          permissions: normalizedPerms,
          approvedSignature: invite.approvedSignature || '',
          maxDiscountPercent: invite.maxDiscountPercent ?? 0,
          allowedDiscountCustomer: invite.allowedDiscountCustomer || '',
          maxPrintCount: invite.maxPrintCount ?? 0,
          active: invite.active !== false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      try {
        await deleteDoc(doc(db, 'staff_invites', invite.id));
      } catch {
        // invite cleanup is optional once user profile exists
      }
      setEmailProviderDisabled(false);
      setActivatingInviteId(null);
      setInviteActivationPassword('');
      onNotify(
        `تم تفعيل حساب ${invite.displayName} بنجاح! يمكنه الدخول الآن باسم المستخدم (${invite.username || invite.email}) وكلمة المرور المحددة.`,
        'success',
      );
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setEmailProviderDisabled(true);
        onNotify(
          'مزود Email/Password ما زال غير مفعّل في Firebase Console. اضغط رابط التفعيل بالأعلى ثم أعد المحاولة.',
          'warning',
        );
      } else {
        const parsed = getAuthErrorMessage(error);
        onNotify(`${parsed.title}: ${parsed.detail}`, 'error');
      }
    } finally {
      setBusyId(null);
    }
  };

  const startEditUser = (u: UserProfile) => {
    const owner = isPrimaryOwner(u.email);
    const locked = owner || u.uid === currentUserId;
    setSigningUserId(null);
    setEditDraft({
      kind: 'user',
      id: u.id,
      email: u.email,
      locked,
      owner,
      displayName: u.displayName || '',
      username: u.username || '',
      phone: u.phone || '',
      role: owner ? 'admin' : u.role,
      permissions: normalizePermissions(owner ? ROLE_PRESET_PERMISSIONS.admin : u.permissions),
      maxDiscountPercent: String(u.maxDiscountPercent ?? 0),
      allowedDiscountCustomer: u.allowedDiscountCustomer || '',
      maxPrintCount: String(u.maxPrintCount ?? 0),
      active: u.active,
      approvedSignature: u.approvedSignature || '',
      showSignPad: false,
    });
  };

  const startEditInvite = (inv: StaffInvite) => {
    setSigningUserId(null);
    setEditDraft({
      kind: 'invite',
      id: inv.id,
      email: inv.email,
      locked: false,
      owner: false,
      displayName: inv.displayName || '',
      username: inv.username || '',
      phone: inv.phone || '',
      role: inv.role,
      permissions: normalizePermissions(inv.permissions),
      maxDiscountPercent: String(inv.maxDiscountPercent ?? 0),
      allowedDiscountCustomer: inv.allowedDiscountCustomer || '',
      maxPrintCount: String(inv.maxPrintCount ?? 0),
      active: inv.active,
      approvedSignature: inv.approvedSignature || '',
      showSignPad: false,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDraft) return;

    const cleanName = editDraft.displayName.trim().slice(0, 100);
    if (cleanName.length < 2) {
      onNotify('الاسم الكامل يجب أن يكون حرفين على الأقل.', 'warning');
      return;
    }

    const cleanUsername = editDraft.username
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 60);
    const cleanPhone = editDraft.phone.trim().slice(0, 24);
    const maxDiscountPercent = Math.max(
      0,
      Math.min(100, Number(editDraft.maxDiscountPercent) || 0),
    );
    const maxPrintCount = Math.max(
      0,
      Math.min(999, Math.trunc(Number(editDraft.maxPrintCount) || 0)),
    );
    const allowedDiscountCustomer = editDraft.allowedDiscountCustomer.trim().slice(0, 100);
    const cleanSignature =
      editDraft.approvedSignature === '' ||
      (editDraft.approvedSignature.startsWith('data:image/png;base64,') &&
        editDraft.approvedSignature.length <= 100000)
        ? editDraft.approvedSignature
        : '';

    setSavingEdit(true);
    setBusyId(editDraft.id);
    const path =
      editDraft.kind === 'user' ? `users/${editDraft.id}` : `staff_invites/${editDraft.id}`;
    try {
      const nextPerms = normalizePermissions(editDraft.permissions);
      const effectiveEditRole = resolveRoleWithPermissions(editDraft.role, nextPerms);
      if (editDraft.kind === 'user') {
        const updatePayload: Record<string, unknown> = {
          displayName: cleanName,
          username: cleanUsername,
          phone: cleanPhone,
          approvedSignature: cleanSignature,
          updatedAt: serverTimestamp(),
        };
        if (!editDraft.locked) {
          updatePayload.role = effectiveEditRole;
          updatePayload.permissions = nextPerms;
          updatePayload.active = editDraft.active;
          updatePayload.maxDiscountPercent = maxDiscountPercent;
          updatePayload.allowedDiscountCustomer = allowedDiscountCustomer;
          updatePayload.maxPrintCount = maxPrintCount;
        }
        await updateDoc(doc(db, 'users', editDraft.id), updatePayload);
      } else {
        await updateDoc(doc(db, 'staff_invites', editDraft.id), {
          displayName: cleanName,
          username: cleanUsername,
          phone: cleanPhone,
          role: effectiveEditRole,
          permissions: nextPerms,
          active: editDraft.active,
          maxDiscountPercent,
          allowedDiscountCustomer,
          maxPrintCount,
          approvedSignature: cleanSignature,
          updatedAt: serverTimestamp(),
        });
      }

      onNotify(`تم حفظ تعديلات سجل ${cleanName} بنجاح.`, 'success');
      setEditDraft(null);
    } catch (error) {
      onNotify('تعذّر حفظ تعديلات السجل، تحقق من الحقول والصلاحيات.', 'error');
      handleFirestoreError(error, OperationType.UPDATE, path);
    } finally {
      setSavingEdit(false);
      setBusyId(null);
    }
  };

  const renderInlineEditor = () => {
    if (!editDraft) return null;
    return (
      <form
        onSubmit={handleSaveEdit}
        className="mt-4 rounded-2xl border-2 border-sky-300 bg-sky-50/40 p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2 border-b border-sky-200/70 pb-2.5">
          <div className="flex items-center gap-2">
            <Edit3 className="h-4 w-4 text-sky-700" />
            <h5 className="text-sm font-bold text-slate-900">
              تعديل سجل المستخدم: {editDraft.displayName || editDraft.email}
            </h5>
          </div>
          <button
            type="button"
            onClick={() => setEditDraft(null)}
            aria-label="إغلاق التعديل"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="space-y-1">
            <span className="text-[11px] font-bold text-slate-700">الاسم الكامل *</span>
            <input
              type="text"
              required
              minLength={2}
              maxLength={100}
              value={editDraft.displayName}
              onChange={(e) =>
                setEditDraft((prev) => (prev ? { ...prev, displayName: e.target.value } : prev))
              }
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm min-h-[42px]"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] font-bold text-slate-700">اسم المستخدم (إنجليزي)</span>
            <input
              type="text"
              maxLength={60}
              dir="ltr"
              value={editDraft.username}
              onChange={(e) =>
                setEditDraft((prev) => (prev ? { ...prev, username: e.target.value } : prev))
              }
              placeholder="مثال: ali"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-end min-h-[42px]"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] font-bold text-slate-700">رقم الهاتف</span>
            <input
              type="tel"
              maxLength={24}
              dir="ltr"
              value={editDraft.phone}
              onChange={(e) =>
                setEditDraft((prev) => (prev ? { ...prev, phone: e.target.value } : prev))
              }
              placeholder="9xxxxxxx"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-end min-h-[42px]"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[11px] font-bold text-slate-700">الدور الوظيفي</span>
            <select
              disabled={editDraft.locked}
              value={editDraft.role}
              onChange={(e) => {
                const nextRole = e.target.value as UserRole;
                setEditDraft((prev) =>
                  prev
                    ? {
                        ...prev,
                        role: nextRole,
                        permissions: { ...ROLE_PRESET_PERMISSIONS[nextRole] },
                      }
                    : prev,
                );
              }}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 min-h-[42px] disabled:opacity-60"
            >
              {ROLE_ORDER.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {!editDraft.locked && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl bg-white border border-slate-200 p-3">
              <label className="space-y-1">
                <span className="flex items-center gap-1 text-[11px] font-bold text-slate-700">
                  <Percent className="h-3.5 w-3.5 text-sky-600" />
                  أقصى نسبة خصم مسموحة (%)
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editDraft.maxDiscountPercent}
                  onChange={(e) =>
                    setEditDraft((prev) =>
                      prev ? { ...prev, maxDiscountPercent: e.target.value } : prev,
                    )
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs"
                />
              </label>

              <div className="space-y-1">
                <span className="block text-[11px] font-bold text-slate-700">
                  تخصيص الخصم لعميل محدد (اختياري)
                </span>
                <SearchableEntitySelect
                  maxLength={100}
                  value={editDraft.allowedDiscountCustomer}
                  onChange={(val) =>
                    setEditDraft((prev) =>
                      prev ? { ...prev, allowedDiscountCustomer: val } : prev,
                    )
                  }
                  options={customerOptions}
                  placeholder="اختر عميلاً أو اتركه فارغاً للجميع"
                  emptyLabel="لا يوجد عملاء مسجّلون بعد"
                  inputClassName="rounded-lg bg-slate-50/50 text-xs"
                />
              </div>

              <label className="space-y-1">
                <span className="flex items-center gap-1 text-[11px] font-bold text-slate-700">
                  <Printer className="h-3.5 w-3.5 text-indigo-600" />
                  الحد الأقصى لطباعة الفاتورة (0 = مفتوح)
                </span>
                <input
                  type="number"
                  min={0}
                  max={999}
                  value={editDraft.maxPrintCount}
                  onChange={(e) =>
                    setEditDraft((prev) =>
                      prev ? { ...prev, maxPrintCount: e.target.value } : prev,
                    )
                  }
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs"
                />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-700">الصلاحيات التفصيلية:</p>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editDraft.active}
                    onChange={(e) =>
                      setEditDraft((prev) =>
                        prev ? { ...prev, active: e.target.checked } : prev,
                      )
                    }
                    className="h-4 w-4 accent-emerald-600"
                  />
                  <span>{editDraft.active ? 'الحساب نشط ومفعّل' : 'الحساب موقوف مؤقتاً'}</span>
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                {PERM_KEYS.map((key) => {
                  const checked = editDraft.permissions[key] === true;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() =>
                        setEditDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                permissions: {
                                  ...prev.permissions,
                                  [key]: !checked,
                                },
                              }
                            : prev,
                        )
                      }
                      className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors min-h-[38px] ${
                        checked
                          ? 'border-sky-500 bg-sky-100/70 text-sky-900'
                          : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      {checked ? '✓ ' : ''}
                      {PERMISSION_LABELS[key]}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* Approved Signature inside editor */}
        <div className="rounded-xl border border-indigo-200 bg-white p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
              <PenLine className="h-4 w-4 text-indigo-600" />
              التوقيع المعتمد للمستخدم
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setEditDraft((prev) =>
                    prev ? { ...prev, showSignPad: !prev.showSignPad } : prev,
                  )
                }
                className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                {editDraft.showSignPad
                  ? 'إخفاء لوحة التوقيع'
                  : editDraft.approvedSignature
                    ? 'تغيير التوقيع'
                    : 'رسم التوقيع'}
              </button>
              {editDraft.approvedSignature && (
                <button
                  type="button"
                  onClick={() =>
                    setEditDraft((prev) =>
                      prev ? { ...prev, approvedSignature: '', showSignPad: false } : prev,
                    )
                  }
                  className="rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                >
                  إزالة التوقيع
                </button>
              )}
            </div>
          </div>

          {editDraft.approvedSignature && !editDraft.showSignPad && (
            <div className="inline-flex items-center gap-3 rounded-lg border border-indigo-100 bg-indigo-50/30 px-3 py-1.5">
              <SignatureImage
                src={editDraft.approvedSignature}
                alt="توقيع معتمد"
                className="h-11 w-auto object-contain"
              />
              <span className="text-xs font-semibold text-emerald-700">توقيع معتمد جاهز للحفظ</span>
            </div>
          )}

          {editDraft.showSignPad && (
            <SignaturePadBox
              title="ارسم التوقيع المعتمد الجديد"
              nameLabel="اسم صاحب التوقيع"
              signerName={editDraft.displayName}
              onSignerNameChange={(val) =>
                setEditDraft((prev) => (prev ? { ...prev, displayName: val } : prev))
              }
              onSignatureChange={(dataUrl) =>
                setEditDraft((prev) => (prev ? { ...prev, approvedSignature: dataUrl } : prev))
              }
              accent="indigo"
              placeholderText="وقّع هنا ثم اضغط حفظ التعديلات بالأسفل"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={savingEdit}
            onClick={() => setEditDraft(null)}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[42px]"
          >
            إلغاء
          </button>
          <button
            type="submit"
            disabled={savingEdit}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-5 py-2 text-xs font-bold text-white hover:bg-sky-700 min-h-[42px] disabled:opacity-60"
          >
            <Save className="h-4 w-4" />
            {savingEdit ? 'جاري حفظ التعديلات...' : 'حفظ التعديلات'}
          </button>
        </div>
      </form>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Shield className="h-5 w-5 text-sky-600" />
            إدارة المستخدمين والصلاحيات واعتماد التواقيع
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            أنشئ حسابات الموظفين والفنيين باسم مستخدم وكلمة مرور، اعتمد تواقيعهم تلقائياً لكل الفواتير والإيصالات، وحدّد نسبة الخصم وعدد مرات الطباعة.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 min-h-[42px] whitespace-nowrap shrink-0"
          >
            <UserPlus className="h-4 w-4" />
            {showAddForm ? 'إخفاء النموذج' : 'إضافة مستخدم'}
          </button>
          <div className="relative flex-1 sm:w-64">
            <Search className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث بالاسم أو اسم المستخدم..."
              className="w-full rounded-xl border border-slate-200 bg-white pr-10 pl-3.5 py-2 text-sm min-h-[42px]"
            />
          </div>
        </div>
      </div>

      {showAddForm && (
        <form
          onSubmit={handleAddUser}
          className="rounded-2xl bg-white border-2 border-sky-200/80 p-5 space-y-4 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-sky-600" />
              إنشاء حساب موظف / فني جديد (بالبريد الإلكتروني أو اسم المستخدم)
            </h3>
            <a
              href={FIREBASE_AUTH_PROVIDERS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-800 hover:bg-sky-100"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              إعدادات مزوّد Email/Password في Firebase
            </a>
          </div>

          {emailProviderDisabled && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2">
              <p className="font-bold">
                لتفعيل الدخول باسم المستخدم وكلمة المرور لجميع الموظفين:
              </p>
              <p className="leading-relaxed">
                1) افتح إعدادات Sign-in method من الزر أدناه ← 2) اضغط <strong>Email/Password</strong> ← 3) فعّل <strong>Enable</strong> واضغط <strong>Save</strong>. وبعدها يمكنك تفعيل كلمات المرور للموظفين المعلّقين أدناه مباشرة، أو إضافة بريد Gmail للموظف ليدخل فوراً عبر Google.
              </p>
              <a
                href={FIREBASE_AUTH_PROVIDERS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                فتح Firebase Console ← تفعيل Email/Password
              </a>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <input
              type="text"
              required
              minLength={2}
              maxLength={100}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="الاسم الكامل *"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm min-h-[44px] focus:bg-white focus:border-sky-500"
            />
            <input
              type="text"
              required
              maxLength={160}
              dir="ltr"
              value={newUsernameOrEmail}
              onChange={(e) => setNewUsernameOrEmail(e.target.value)}
              placeholder="اسم المستخدم (مثل: ali) أو إيميل"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-end min-h-[44px] focus:bg-white focus:border-sky-500"
            />
            <input
              type="password"
              minLength={6}
              dir="ltr"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="كلمة المرور (6+ أحرف)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-end min-h-[44px] focus:bg-white focus:border-sky-500"
            />
            <input
              type="tel"
              maxLength={24}
              dir="ltr"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="الهاتف (اختياري)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-end min-h-[44px] focus:bg-white focus:border-sky-500"
            />
            <select
              value={newRole}
              onChange={(e) => {
                const role = e.target.value as UserRole;
                setNewRole(role);
                setNewPerms({ ...ROLE_PRESET_PERMISSIONS[role] });
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-xs font-semibold text-slate-800 min-h-[44px] focus:bg-white focus:border-sky-500"
            >
              {ROLE_ORDER.map((r) => (
                <option key={r} value={r}>
                  الدور: {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>

          {/* Discount & Print Limit Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
            <div>
              <label className="mb-1 flex items-center gap-1 text-[11px] font-bold text-slate-700">
                <Percent className="h-3.5 w-3.5 text-sky-600" />
                أقصى نسبة خصم مسموحة (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={newMaxDiscount}
                onChange={(e) => setNewMaxDiscount(e.target.value)}
                placeholder="0 = بدون خصم"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-slate-700">
                الخصم مسموح لعميل محدد (اتركه فارغاً للجميع)
              </label>
              <SearchableEntitySelect
                maxLength={100}
                value={newDiscountCustomer}
                onChange={setNewDiscountCustomer}
                options={customerOptions}
                placeholder="اختر عميلاً من القائمة أو اتركه فارغاً"
                emptyLabel="لا يوجد عملاء مسجّلون بعد"
                inputClassName="rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="mb-1 flex items-center gap-1 text-[11px] font-bold text-slate-700">
                <Printer className="h-3.5 w-3.5 text-indigo-600" />
                الحد الأقصى لطباعة الفاتورة (0 = غير محدود)
              </label>
              <input
                type="number"
                min={0}
                max={50}
                value={newMaxPrintCount}
                onChange={(e) => setNewMaxPrintCount(e.target.value)}
                placeholder="مثال: 2"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              />
            </div>
          </div>

          {/* Approved Staff Signature */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                <PenLine className="h-4 w-4 text-indigo-600" />
                اعتماد توقيع الفني / الموظف (يُثبّت تلقائياً في الفواتير والإيصالات وعروض الأسعار)
              </p>
              <button
                type="button"
                onClick={() => setShowNewSignPad((p) => !p)}
                className="rounded-lg border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
              >
                {showNewSignPad ? 'إخفاء لوحة التوقيع' : newApprovedSignature ? 'تغيير التوقيع' : 'رسم التوقيع المعتمد'}
              </button>
            </div>
            {newApprovedSignature && !showNewSignPad && (
              <div className="inline-flex items-center gap-3 rounded-lg border border-indigo-200 bg-white px-3 py-1.5">
                <SignatureImage src={newApprovedSignature} alt="توقيع معتمد" className="h-12 w-auto object-contain" />
                <span className="text-xs font-semibold text-emerald-700">تم اعتماد التوقيع باللون الأزرق</span>
              </div>
            )}
            {showNewSignPad && (
              <SignaturePadBox
                title="ارسم التوقيع المعتمد للموظف / الفني"
                nameLabel="اسم صاحب التوقيع"
                signerName={newName}
                onSignerNameChange={setNewName}
                onSignatureChange={setNewApprovedSignature}
                accent="indigo"
                placeholderText="وقّع هنا ليُعتمد تلقائياً في جميع المعاملات"
              />
            )}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-600">تخصيص الصلاحيات التفصيلية:</p>
            <div className="flex flex-wrap gap-2">
              {PERM_KEYS.map((key) => {
                const checked = newPerms[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() =>
                      setNewPerms((prev) => ({
                        ...prev,
                        [key]: !prev[key],
                      }))
                    }
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors min-h-[38px] ${
                      checked
                        ? 'border-sky-500 bg-sky-50 text-sky-800'
                        : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                    }`}
                  >
                    {checked ? '✓ ' : ''}
                    {PERMISSION_LABELS[key]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingNew}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-sky-600 to-cyan-600 px-5 py-2.5 text-sm font-semibold text-white hover:from-sky-700 hover:to-cyan-700 min-h-[44px] disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {savingNew ? 'جاري الإنشاء والحفظ...' : 'حفظ الحساب والصلاحيات والتوقيع'}
            </button>
          </div>
        </form>
      )}

      {/* Pending Invites */}
      {filteredInvites.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-xs font-bold text-slate-600 flex items-center gap-1.5 px-1">
            <Clock className="h-3.5 w-3.5 text-amber-600" />
            مستخدمون مضافون بانتظار أول دخول ({filteredInvites.length})
          </h3>
          {filteredInvites.map((inv) => {
            const isEditing = editDraft?.kind === 'invite' && editDraft.id === inv.id;
            const activePermsCount = PERM_KEYS.filter((k) => inv.permissions?.[k] === true).length;
            return (
              <article
                key={inv.id}
                className="rounded-2xl border border-amber-200/80 bg-amber-50/30 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-900">{inv.displayName}</p>
                      <span className="text-xs font-semibold text-sky-700">
                        · {ROLE_LABELS[inv.role]}
                      </span>
                      {inv.username && (
                        <span className="rounded-md bg-white border border-amber-200/70 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                          @{inv.username}
                        </span>
                      )}
                      {!inv.active && (
                        <span className="text-xs font-semibold text-rose-700">· موقوف</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span dir="ltr">{inv.email}</span>
                      {inv.phone && (
                        <span className="inline-flex items-center gap-1" dir="ltr">
                          <Phone className="h-3 w-3 text-slate-400" />
                          {inv.phone}
                        </span>
                      )}
                      <span>الصلاحيات: {activePermsCount}</span>
                      {(inv.maxDiscountPercent || 0) > 0 && (
                        <span>الخصم: {inv.maxDiscountPercent}%</span>
                      )}
                      {(inv.maxPrintCount || 0) > 0 && (
                        <span>حد الطباعة: {inv.maxPrintCount}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === inv.id}
                      onClick={() => {
                        setActivatingInviteId((prev) => (prev === inv.id ? null : inv.id));
                        setInviteActivationPassword('');
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold min-h-[40px] transition-colors ${
                        activatingInviteId === inv.id
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50'
                      }`}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {activatingInviteId === inv.id ? 'إغلاق التفعيل' : 'تفعيل بكلمة مرور'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === inv.id}
                      onClick={() => (isEditing ? setEditDraft(null) : startEditInvite(inv))}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold min-h-[40px] transition-colors ${
                        isEditing
                          ? 'border-sky-600 bg-sky-600 text-white'
                          : 'border-sky-200 bg-white text-sky-700 hover:bg-sky-50'
                      }`}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      {isEditing ? 'إغلاق التعديل' : 'تعديل السجل'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === inv.id}
                      onClick={() => handleDeleteInvite(inv)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 min-h-[40px]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      حذف
                    </button>
                  </div>
                </div>

                {activatingInviteId === inv.id && (
                  <div className="rounded-xl border border-emerald-200 bg-white p-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                    <input
                      type="password"
                      minLength={6}
                      dir="ltr"
                      value={inviteActivationPassword}
                      onChange={(e) => setInviteActivationPassword(e.target.value)}
                      placeholder="أدخل كلمة مرور (6 أحرف/أرقام فأكثر) لتفعيل الحساب"
                      className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-end min-h-[42px] focus:bg-white focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      disabled={busyId === inv.id}
                      onClick={() => handleActivateInviteWithPassword(inv)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 min-h-[42px] disabled:opacity-60"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      {busyId === inv.id ? 'جاري التفعيل...' : 'إنشاء وتفعيل الدخول الآن'}
                    </button>
                  </div>
                )}

                {inv.approvedSignature && !isEditing && (
                  <div className="inline-flex items-center gap-2.5 rounded-xl border border-indigo-100 bg-white px-3 py-1.5">
                    <SignatureImage
                      src={inv.approvedSignature}
                      alt={`توقيع ${inv.displayName}`}
                      className="h-10 w-auto object-contain"
                    />
                    <span className="text-[11px] font-semibold text-indigo-800">
                      توقيع معتمد محفوظ
                    </span>
                  </div>
                )}

                {isEditing && renderInlineEditor()}
              </article>
            );
          })}
        </div>
      )}

      {/* Registered Users */}
      <div className="space-y-3">
        <h3 className="text-xs font-bold text-slate-600 px-1">
          المستخدمون المسجّلون حالياً ({filteredUsers.length})
        </h3>
        {filteredUsers.map((u) => {
          const owner = isPrimaryOwner(u.email);
          const locked = owner || u.uid === currentUserId;
          const busy = busyId === u.id;
          const isEditingSig = signingUserId === u.id;
          const isEditingRecord = editDraft?.kind === 'user' && editDraft.id === u.id;

          return (
            <article
              key={u.id}
              className={`rounded-2xl border p-5 space-y-4 transition-colors ${
                u.active ? 'bg-white border-slate-200' : 'bg-slate-50 border-rose-200/80 opacity-85'
              }`}
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-bold text-slate-900">{u.displayName}</h4>
                    <span className="text-xs text-sky-700 font-semibold">
                      · {owner ? ROLE_LABELS.admin : ROLE_LABELS[u.role]}
                    </span>
                    {u.username && (
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-700">
                        @{u.username}
                      </span>
                    )}
                    {owner && (
                      <span className="text-[11px] text-emerald-700 font-semibold">· المالك الأساسي</span>
                    )}
                    {!u.active && (
                      <span className="text-xs font-semibold text-rose-700">· موقوف</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 mt-0.5">
                    <span className="truncate" dir="ltr">
                      {u.email}
                    </span>
                    {u.phone && (
                      <span className="inline-flex items-center gap-1" dir="ltr">
                        <Phone className="h-3 w-3 text-slate-400" />
                        {u.phone}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => (isEditingRecord ? setEditDraft(null) : startEditUser(u))}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold min-h-[40px] transition-colors ${
                      isEditingRecord
                        ? 'border-sky-600 bg-sky-600 text-white'
                        : 'border-sky-200 bg-sky-50/60 text-sky-800 hover:bg-sky-100'
                    }`}
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    {isEditingRecord ? 'إغلاق التعديل' : 'تعديل السجل'}
                  </button>

                  {!isEditingRecord && (
                    <>
                      <button
                        type="button"
                        onClick={() => setSigningUserId(isEditingSig ? null : u.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 min-h-[40px]"
                      >
                        <PenLine className="h-3.5 w-3.5" />
                        {u.approvedSignature ? 'تحديث التوقيع' : 'اعتماد توقيع'}
                      </button>

                      <select
                        disabled={locked || busy}
                        value={owner ? 'admin' : u.role}
                        onChange={(e) => {
                          const nextRole = e.target.value as UserRole;
                          updateUserAccess(u, {
                            role: nextRole,
                            permissions: ROLE_PRESET_PERMISSIONS[nextRole],
                          });
                        }}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 min-h-[40px] disabled:opacity-60"
                      >
                        {ROLE_ORDER.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>

                      {!locked && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => updateUserAccess(u, { active: !u.active })}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium min-h-[40px] ${
                            u.active
                              ? 'border-rose-200 text-rose-700 hover:bg-rose-50'
                              : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                          }`}
                        >
                          {u.active ? (
                            <>
                              <UserX className="h-3.5 w-3.5" />
                              إيقاف
                            </>
                          ) : (
                            <>
                              <UserCheck className="h-3.5 w-3.5" />
                              تفعيل
                            </>
                          )}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {isEditingRecord ? (
                renderInlineEditor()
              ) : (
                <>
                  {/* Approved Signature Preview / Editor */}
                  {u.approvedSignature && !isEditingSig && (
                    <div className="flex items-center gap-3 rounded-xl border border-indigo-100 bg-indigo-50/30 px-3 py-2">
                      <SignatureImage
                        src={u.approvedSignature}
                        alt={`توقيع ${u.displayName}`}
                        className="h-11 w-auto object-contain"
                      />
                      <span className="text-[11px] font-semibold text-indigo-800">
                        توقيع معتمد تلقائياً في الفواتير والإيصالات وعروض الأسعار
                      </span>
                    </div>
                  )}

                  {isEditingSig && (
                    <SignaturePadBox
                      title={`اعتماد التوقيع الدائم لـ ${u.displayName}`}
                      nameLabel="اسم الموظف / الفني"
                      signerName={u.displayName}
                      onSignerNameChange={() => {}}
                      submitLabel="اعتماد وتثبيت التوقيع تلقائياً"
                      saving={busy}
                      accent="indigo"
                      onCancel={() => setSigningUserId(null)}
                      onSave={async (payload) => {
                        await updateUserAccess(u, { approvedSignature: payload.signatureDataUrl });
                        setSigningUserId(null);
                      }}
                    />
                  )}

                  {/* Discount & Print Controls for Staff */}
                  {!owner && (
                    <div
                      key={`${u.id}-${u.maxDiscountPercent ?? 0}-${u.maxPrintCount ?? 0}-${u.allowedDiscountCustomer ?? ''}`}
                      className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl bg-slate-50 border border-slate-200/80 p-3 text-xs"
                    >
                      <label className="space-y-1">
                        <span className="text-[11px] font-semibold text-slate-600">
                          حد الخصم % (الحالي: {u.maxDiscountPercent || 0}%)
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          defaultValue={u.maxDiscountPercent || 0}
                          onBlur={(e) => {
                            const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                            if (val !== (u.maxDiscountPercent || 0)) {
                              updateUserAccess(u, { maxDiscountPercent: val });
                            }
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] font-semibold text-slate-600">
                          تخصيص الخصم لعميل محدد (اختياري)
                        </span>
                        <select
                          value={u.allowedDiscountCustomer || ''}
                          onChange={(e) => {
                            const val = e.target.value.trim().slice(0, 100);
                            if (val !== (u.allowedDiscountCustomer || '')) {
                              updateUserAccess(u, { allowedDiscountCustomer: val });
                            }
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="">كل العملاء (غير مقيّد)</option>
                          {u.allowedDiscountCustomer &&
                            !customersLedger.some((c) => c.name === u.allowedDiscountCustomer) && (
                              <option value={u.allowedDiscountCustomer}>
                                {u.allowedDiscountCustomer}
                              </option>
                            )}
                          {customersLedger.map((c) => (
                            <option key={c.id} value={c.name}>
                              {c.name}
                              {c.phone ? ` (${c.phone})` : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] font-semibold text-slate-600">
                          حد الطباعة للفاتورة (0 = مفتوح)
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={999}
                          defaultValue={u.maxPrintCount || 0}
                          onBlur={(e) => {
                            const val = Math.max(0, Math.min(999, Math.trunc(Number(e.target.value) || 0)));
                            if (val !== (u.maxPrintCount || 0)) {
                              updateUserAccess(u, { maxPrintCount: val });
                            }
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </label>
                    </div>
                  )}

                  {/* Granular Permission Chips */}
                  <div className="border-t border-slate-100 pt-3 flex flex-wrap gap-2">
                    {PERM_KEYS.map((key) => {
                      const checked = owner || u.permissions?.[key] === true;
                      return (
                        <button
                          key={key}
                          type="button"
                          disabled={locked || busy}
                          onClick={() =>
                            updateUserAccess(u, {
                              permissions: {
                                ...normalizePermissions(u.permissions),
                                [key]: !checked,
                              },
                            })
                          }
                          className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors min-h-[36px] disabled:opacity-60 ${
                            checked
                              ? 'border-sky-500 bg-sky-50 text-sky-800'
                              : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                          }`}
                        >
                          {checked ? '✓ ' : ''}
                          {PERMISSION_LABELS[key]}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
};
