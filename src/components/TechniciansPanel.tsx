import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  Check,
  Clock,
  Edit3,
  History,
  Link2,
  MapPin,
  Navigation,
  PenTool,
  Phone,
  Plus,
  Save,
  Search,
  Trash2,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import { SALALAH_AREAS } from '../data/catalog';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { smartMatch } from '../lib/smartSearch';
import {
  formatShortDate,
  TECH_SPECIALTIES,
  TECH_STATUS_LABELS,
  type MaintenanceTicket,
  type Technician,
  type TechnicianLog,
  type TechnicianStatus,
  type UserProfile,
} from '../types';
import { SignatureImage } from './SignatureImage';
import { SignaturePadBox } from './SignaturePadBox';

interface TechniciansPanelProps {
  technicians: Technician[];
  tickets: MaintenanceTicket[];
  users: UserProfile[];
  actorId: string;
  actorName: string;
  onNotify: (msg: string) => void;
}

const STATUS_TEXT_COLOR: Record<TechnicianStatus, string> = {
  available: 'text-emerald-700',
  in_shop: 'text-sky-700',
  on_site: 'text-indigo-700',
  on_break: 'text-amber-700',
  off_duty: 'text-slate-500',
};

const LOCATION_OPTIONS = ['فرع المركز - صلالة', ...SALALAH_AREAS];
const CUSTOM_OPTION = '__custom__';

interface TechEditDraft {
  name: string;
  phone: string;
  specialtySelect: string;
  customSpecialty: string;
  status: TechnicianStatus;
  locationSelect: string;
  customLocation: string;
  userId: string;
  lastNote: string;
  approvedSignature: string;
  showSignPad: boolean;
}

interface LogEditDraft {
  id: string;
  status: TechnicianStatus;
  location: string;
  ticketCode: string;
  note: string;
}

function buildTechEditDraft(tech: Technician): TechEditDraft {
  const isKnownSpecialty = TECH_SPECIALTIES.includes(tech.specialty);
  const isKnownLocation = LOCATION_OPTIONS.includes(tech.currentLocation);
  return {
    name: tech.name || '',
    phone: tech.phone || '',
    specialtySelect: isKnownSpecialty ? tech.specialty : CUSTOM_OPTION,
    customSpecialty: isKnownSpecialty ? '' : tech.specialty || '',
    status: tech.status,
    locationSelect: isKnownLocation ? tech.currentLocation : CUSTOM_OPTION,
    customLocation: isKnownLocation ? '' : tech.currentLocation || '',
    userId: tech.userId || '',
    lastNote: tech.lastNote || '',
    approvedSignature: tech.approvedSignature || '',
    showSignPad: false,
  };
}

export const TechniciansPanel: React.FC<TechniciansPanelProps> = ({
  technicians,
  tickets,
  users,
  actorId,
  actorName,
  onNotify,
}) => {
  // Add technician form
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [specialtySelect, setSpecialtySelect] = useState(TECH_SPECIALTIES[0]);
  const [customSpecialty, setCustomSpecialty] = useState('');
  const [linkedUserId, setLinkedUserId] = useState('');
  const [savingNew, setSavingNew] = useState(false);

  // Directory search & status filter
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<TechnicianStatus | 'all'>('all');

  // Selected technician & movement check-in
  const [selectedTechId, setSelectedTechId] = useState<string | null>(null);
  const [moveStatus, setMoveStatus] = useState<TechnicianStatus>('in_shop');
  const [moveLocationSelect, setMoveLocationSelect] = useState(LOCATION_OPTIONS[0]);
  const [moveCustomLocation, setMoveCustomLocation] = useState('');
  const [moveTicketId, setMoveTicketId] = useState('');
  const [moveNote, setMoveNote] = useState('');
  const [updatingMove, setUpdatingMove] = useState(false);

  // Inline Edit Technician Record
  const [isEditingTech, setIsEditingTech] = useState(false);
  const [editDraft, setEditDraft] = useState<TechEditDraft | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Safe delete confirmation
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingTech, setDeletingTech] = useState(false);

  // Movement logs & inline log editing
  const [logs, setLogs] = useState<TechnicianLog[]>([]);
  const [editingLog, setEditingLog] = useState<LogEditDraft | null>(null);
  const [savingLogId, setSavingLogId] = useState<string | null>(null);

  const activeTech = technicians.find((t) => t.id === selectedTechId) || null;

  useEffect(() => {
    if (!activeTech) {
      setLogs([]);
      setIsEditingTech(false);
      setEditDraft(null);
      setEditingLog(null);
      setConfirmDeleteId(null);
      return;
    }

    setMoveStatus(activeTech.status);
    if (LOCATION_OPTIONS.includes(activeTech.currentLocation)) {
      setMoveLocationSelect(activeTech.currentLocation);
      setMoveCustomLocation('');
    } else if (activeTech.currentLocation) {
      setMoveLocationSelect(CUSTOM_OPTION);
      setMoveCustomLocation(activeTech.currentLocation);
    } else {
      setMoveLocationSelect(LOCATION_OPTIONS[0]);
      setMoveCustomLocation('');
    }
    setMoveTicketId(activeTech.assignedTicketId || '');
    setMoveNote('');
    setEditingLog(null);
    setConfirmDeleteId(null);

    const path = `technicians/${activeTech.id}/logs`;
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(30));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setLogs(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TechnicianLog, 'id'>),
          })),
        );
      },
      (err) => {
        console.error('Technician logs error:', err);
      },
    );
    return unsub;
  }, [activeTech?.id]);

  // Keep editDraft synced only when opening edit mode explicitly
  const startEditingTech = (tech: Technician) => {
    setSelectedTechId(tech.id);
    setEditDraft(buildTechEditDraft(tech));
    setIsEditingTech(true);
    setConfirmDeleteId(null);
  };

  const cancelEditingTech = () => {
    setIsEditingTech(false);
    setEditDraft(null);
  };

  const filteredTechnicians = useMemo(() => {
    return technicians.filter((tech) => {
      if (statusFilter !== 'all' && tech.status !== statusFilter) return false;
      return smartMatch(
        searchTerm,
        tech.name,
        tech.phone,
        tech.specialty,
        tech.currentLocation,
        tech.assignedTicketCode,
        tech.lastNote,
      );
    });
  }, [technicians, searchTerm, statusFilter]);

  const handleAddTechnician = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim().slice(0, 100);
    const cleanPhone = phone.trim().slice(0, 24);
    const resolvedSpecialty = (
      specialtySelect === CUSTOM_OPTION ? customSpecialty : specialtySelect
    )
      .trim()
      .slice(0, 80);

    if (cleanName.length < 2) {
      onNotify('اسم الفني يجب أن يكون حرفين على الأقل');
      return;
    }
    if (cleanPhone.length < 7) {
      onNotify('يرجى إدخال رقم هاتف صحيح (7 أرقام على الأقل)');
      return;
    }
    if (resolvedSpecialty.length < 2) {
      onNotify('يرجى تحديد تخصص الفني');
      return;
    }

    setSavingNew(true);
    try {
      const ref = await addDoc(collection(db, 'technicians'), {
        name: cleanName,
        phone: cleanPhone,
        specialty: resolvedSpecialty,
        status: 'available',
        currentLocation: 'فرع المركز - صلالة',
        assignedTicketId: '',
        assignedTicketCode: '',
        lastNote: 'تم تسجيل الفني في النظام',
        userId: linkedUserId.slice(0, 128),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, `technicians/${ref.id}/logs`), {
        actorId,
        actorName: actorName.slice(0, 80),
        status: 'available',
        location: 'فرع المركز - صلالة',
        note: 'تسجيل مبدئي في النظام',
        ticketCode: '',
        createdAt: serverTimestamp(),
      });
      setName('');
      setPhone('');
      setCustomSpecialty('');
      setSpecialtySelect(TECH_SPECIALTIES[0]);
      setLinkedUserId('');
      setSelectedTechId(ref.id);
      setIsEditingTech(false);
      onNotify('تم تسجيل الفني بنجاح');
    } catch (error) {
      onNotify('تعذّر تسجيل الفني، تأكد من الصلاحيات والبيانات.');
      handleFirestoreError(error, OperationType.CREATE, 'technicians');
    } finally {
      setSavingNew(false);
    }
  };

  const handleSaveTechEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTech || !editDraft) return;

    const cleanName = editDraft.name.trim().slice(0, 100);
    const cleanPhone = editDraft.phone.trim().slice(0, 24);
    const resolvedSpecialty = (
      editDraft.specialtySelect === CUSTOM_OPTION
        ? editDraft.customSpecialty
        : editDraft.specialtySelect
    )
      .trim()
      .slice(0, 80);
    const resolvedLocation = (
      editDraft.locationSelect === CUSTOM_OPTION
        ? editDraft.customLocation
        : editDraft.locationSelect
    )
      .trim()
      .slice(0, 120);
    const cleanNote = editDraft.lastNote.trim().slice(0, 250);
    const cleanSignature =
      editDraft.approvedSignature === '' ||
      (editDraft.approvedSignature.startsWith('data:image/png;base64,') &&
        editDraft.approvedSignature.length <= 100000)
        ? editDraft.approvedSignature
        : '';

    if (cleanName.length < 2) {
      onNotify('اسم الفني يجب أن يكون حرفين على الأقل');
      return;
    }
    if (cleanPhone.length < 7) {
      onNotify('يرجى إدخال رقم هاتف صحيح (7 أرقام على الأقل)');
      return;
    }
    if (resolvedSpecialty.length < 2) {
      onNotify('يرجى إدخال تخصص صحيح (حرفين على الأقل)');
      return;
    }
    if (resolvedLocation.length < 1) {
      onNotify('يرجى تحديد الموقع الحالي للفني');
      return;
    }

    setSavingEdit(true);
    try {
      const payload: Record<string, unknown> = {
        name: cleanName,
        phone: cleanPhone,
        specialty: resolvedSpecialty,
        status: editDraft.status,
        currentLocation: resolvedLocation,
        userId: editDraft.userId.slice(0, 128),
        lastNote: cleanNote,
        approvedSignature: cleanSignature,
        updatedAt: serverTimestamp(),
      };

      await updateDoc(doc(db, 'technicians', activeTech.id), payload);

      // Log change if status or location was modified during profile edit
      if (
        editDraft.status !== activeTech.status ||
        resolvedLocation !== activeTech.currentLocation
      ) {
        await addDoc(collection(db, `technicians/${activeTech.id}/logs`), {
          actorId,
          actorName: actorName.slice(0, 80),
          status: editDraft.status,
          location: resolvedLocation,
          note: cleanNote || 'تحديث بيانات وحالة الفني',
          ticketCode: (activeTech.assignedTicketCode || '').slice(0, 24),
          createdAt: serverTimestamp(),
        });
      }

      // Keep open assigned maintenance tickets synced if technician name changed
      if (cleanName !== activeTech.name) {
        const assignedOpenTickets = tickets.filter(
          (t) => t.assignedTechId === activeTech.id && !['delivered', 'cancelled'].includes(t.status),
        );
        for (const tk of assignedOpenTickets) {
          try {
            await updateDoc(doc(db, 'maintenance', tk.id), {
              assignedTechName: cleanName,
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Non-blocking if user lacks manageMaintenance permission
          }
        }
      }

      setMoveStatus(editDraft.status);
      if (LOCATION_OPTIONS.includes(resolvedLocation)) {
        setMoveLocationSelect(resolvedLocation);
        setMoveCustomLocation('');
      } else {
        setMoveLocationSelect(CUSTOM_OPTION);
        setMoveCustomLocation(resolvedLocation);
      }

      setIsEditingTech(false);
      setEditDraft(null);
      onNotify(`تم حفظ تعديلات بيانات الفني ${cleanName}`);
    } catch (error) {
      onNotify('تعذّر حفظ تعديلات الفني، تأكد من الصلاحيات والبيانات.');
      handleFirestoreError(error, OperationType.UPDATE, `technicians/${activeTech.id}`);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleUpdateMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTech) return;

    const resolvedLocation = (
      moveLocationSelect === CUSTOM_OPTION ? moveCustomLocation : moveLocationSelect
    )
      .trim()
      .slice(0, 120);

    if (!resolvedLocation) {
      onNotify('يرجى تحديد الموقع الحالي قبل الحفظ');
      return;
    }

    setUpdatingMove(true);
    const chosenTicket = tickets.find((t) => t.id === moveTicketId);
    const ticketCode = chosenTicket ? chosenTicket.ticketCode : '';
    const cleanNote =
      moveNote.trim().slice(0, 250) || `تحديث الحالة إلى ${TECH_STATUS_LABELS[moveStatus]}`;
    try {
      await updateDoc(doc(db, 'technicians', activeTech.id), {
        status: moveStatus,
        currentLocation: resolvedLocation,
        assignedTicketId: moveTicketId.slice(0, 128),
        assignedTicketCode: ticketCode.slice(0, 24),
        lastNote: cleanNote,
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, `technicians/${activeTech.id}/logs`), {
        actorId,
        actorName: actorName.slice(0, 80),
        status: moveStatus,
        location: resolvedLocation,
        note: cleanNote,
        ticketCode: ticketCode.slice(0, 24),
        createdAt: serverTimestamp(),
      });
      if (chosenTicket && chosenTicket.assignedTechId !== activeTech.id) {
        try {
          await updateDoc(doc(db, 'maintenance', chosenTicket.id), {
            assignedTechId: activeTech.id,
            assignedTechName: activeTech.name.slice(0, 100),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Non-blocking if user only has manageTechnicians
        }
      }
      setMoveNote('');
      onNotify(`تم تحديث حركة ${activeTech.name}`);
    } catch (error) {
      onNotify('تعذّر تحديث حركة الفني، تأكد من الصلاحيات.');
      handleFirestoreError(error, OperationType.UPDATE, `technicians/${activeTech.id}`);
    } finally {
      setUpdatingMove(false);
    }
  };

  const handleSaveLogEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTech || !editingLog) return;
    const cleanLocation = editingLog.location.trim().slice(0, 120);
    if (!cleanLocation) {
      onNotify('يرجى إدخال الموقع في سجل الحركة');
      return;
    }
    setSavingLogId(editingLog.id);
    try {
      await updateDoc(doc(db, `technicians/${activeTech.id}/logs`, editingLog.id), {
        status: editingLog.status,
        location: cleanLocation,
        ticketCode: editingLog.ticketCode.trim().slice(0, 24),
        note: editingLog.note.trim().slice(0, 250),
      });
      setEditingLog(null);
      onNotify('تم تعديل سجل الحركة بنجاح');
    } catch (error) {
      onNotify('تعذّر تعديل سجل الحركة.');
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `technicians/${activeTech.id}/logs/${editingLog.id}`,
      );
    } finally {
      setSavingLogId(null);
    }
  };

  const handleDeleteLog = async (logId: string) => {
    if (!activeTech) return;
    setSavingLogId(logId);
    try {
      await deleteDoc(doc(db, `technicians/${activeTech.id}/logs`, logId));
      if (editingLog?.id === logId) setEditingLog(null);
      onNotify('تم حذف السجل من سجل الحركة');
    } catch (error) {
      onNotify('تعذّر حذف سجل الحركة.');
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `technicians/${activeTech.id}/logs/${logId}`,
      );
    } finally {
      setSavingLogId(null);
    }
  };

  const handleDeleteTech = async (tech: Technician) => {
    setDeletingTech(true);
    try {
      await deleteDoc(doc(db, 'technicians', tech.id));
      if (selectedTechId === tech.id) setSelectedTechId(null);
      setConfirmDeleteId(null);
      setIsEditingTech(false);
      onNotify(`تم حذف الفني ${tech.name}`);
    } catch (error) {
      onNotify('تعذّر حذف الفني.');
      handleFirestoreError(error, OperationType.DELETE, `technicians/${tech.id}`);
    } finally {
      setDeletingTech(false);
    }
  };

  const activeTickets = tickets.filter((t) => !['delivered', 'cancelled'].includes(t.status));

  const countByStatus = (st: TechnicianStatus) =>
    technicians.filter((t) => t.status === st).length;

  const linkedUserForActive = activeTech?.userId
    ? users.find((u) => u.uid === activeTech.userId || u.id === activeTech.userId)
    : undefined;

  const activeEffectiveSignature =
    activeTech?.approvedSignature || linkedUserForActive?.approvedSignature || '';

  return (
    <div className="space-y-3.5">
      {/* Compact Live Movement Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-[11px] text-emerald-700 font-semibold">متاحون وجاهزون</span>
          <span className="text-base font-extrabold text-slate-900 tabular-nums">
            {countByStatus('available')}
          </span>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-[11px] text-sky-700 font-semibold">داخل المحل</span>
          <span className="text-base font-extrabold text-slate-900 tabular-nums">
            {countByStatus('in_shop')}
          </span>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-[11px] text-indigo-700 font-semibold">في مهمة ميدانية</span>
          <span className="text-base font-extrabold text-slate-900 tabular-nums">
            {countByStatus('on_site')}
          </span>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-600 font-semibold">إجمالي الفنيين</span>
          <span className="text-base font-extrabold text-slate-900 tabular-nums">
            {technicians.length}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left: Add Technician + Searchable Directory */}
        <div className="lg:col-span-5 space-y-5">
          <form
            onSubmit={handleAddTechnician}
            className="rounded-2xl bg-white border border-slate-200 p-5 space-y-3.5"
          >
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-sky-600" />
              تسجيل فني جديد
            </h2>
            <input
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="اسم الفني الكامل"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm min-h-[44px] focus:bg-white focus:border-sky-500"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="tel"
                required
                maxLength={24}
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="99XXXXXX"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-end min-h-[44px] focus:bg-white focus:border-sky-500"
              />
              <select
                value={specialtySelect}
                onChange={(e) => setSpecialtySelect(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-xs min-h-[44px] focus:bg-white focus:border-sky-500"
              >
                {TECH_SPECIALTIES.map((sp) => (
                  <option key={sp} value={sp}>
                    {sp}
                  </option>
                ))}
                <option value={CUSTOM_OPTION}>تخصص آخر (كتابة يدوية)...</option>
              </select>
            </div>
            {specialtySelect === CUSTOM_OPTION && (
              <input
                type="text"
                required
                maxLength={80}
                value={customSpecialty}
                onChange={(e) => setCustomSpecialty(e.target.value)}
                placeholder="اكتب التخصص (مثال: صيانة شاشات وكاميرات مراقبة)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm min-h-[42px] focus:border-sky-500"
              />
            )}
            {users.length > 0 && (
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">
                  ربط بحساب مستخدم (اختياري — لربط التوقيع المعتمد وتحديث الموقع)
                </label>
                <select
                  value={linkedUserId}
                  onChange={(e) => setLinkedUserId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs min-h-[40px]"
                >
                  <option value="">بدون ربط حساب حالياً</option>
                  {users.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName} ({u.username || u.email})
                    </option>
                  ))}
                </select>
              </div>
            )}
            <button
              type="submit"
              disabled={savingNew}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 py-3 text-sm font-medium text-white hover:bg-sky-700 min-h-[44px] disabled:opacity-60 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              {savingNew ? 'جاري التسجيل...' : 'إضافة الفني'}
            </button>
          </form>

          {/* Directory + Search & Filter */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 px-1">
              <h3 className="text-xs font-bold text-slate-700">
                قائمة الفنيين المسجّلين ({filteredTechnicians.length} / {technicians.length})
              </h3>
            </div>

            {technicians.length > 0 && (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="ابحث بالاسم أو الهاتف أو التخصص أو الموقع..."
                    className="w-full rounded-xl border border-slate-200 bg-white pr-9 pl-3 py-2 text-xs min-h-[40px] focus:border-sky-500"
                  />
                </div>
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setStatusFilter('all')}
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      statusFilter === 'all'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    الكل ({technicians.length})
                  </button>
                  {(Object.keys(TECH_STATUS_LABELS) as TechnicianStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                        statusFilter === st
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {TECH_STATUS_LABELS[st]} ({countByStatus(st)})
                    </button>
                  ))}
                </div>
              </div>
            )}

            {technicians.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-8 text-center text-xs text-slate-500">
                لم يتم تسجيل أي فني بعد. أضف أول فني لمتابعة موقعه ومهامه وتعديل بياناته.
              </div>
            ) : filteredTechnicians.length === 0 ? (
              <div className="rounded-2xl bg-white border border-slate-200 p-6 text-center text-xs text-slate-500">
                لا توجد نتائج مطابقة لخيارات البحث أو التصفية الحالية.
              </div>
            ) : (
              filteredTechnicians.map((tech) => {
                const selected = tech.id === selectedTechId;
                return (
                  <div
                    key={tech.id}
                    onClick={() => {
                      setSelectedTechId(tech.id);
                      if (selectedTechId !== tech.id) {
                        setIsEditingTech(false);
                        setEditDraft(null);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        setSelectedTechId(tech.id);
                      }
                    }}
                    className={`cursor-pointer rounded-2xl border p-4 transition-colors ${
                      selected
                        ? 'border-sky-500 bg-sky-50/50'
                        : 'border-slate-200 bg-white hover:border-sky-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 truncate">{tech.name}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span>{tech.specialty}</span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-semibold ${STATUS_TEXT_COLOR[tech.status]}`}>
                            {TECH_STATUS_LABELS[tech.status]}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          startEditingTech(tech);
                        }}
                        title="تعديل بيانات الفني"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:border-sky-400 hover:text-sky-700 whitespace-nowrap shrink-0"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        تعديل
                      </button>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-sky-600" />
                        {tech.currentLocation}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span dir="ltr" className="font-mono text-[11px] text-slate-600 tabular-nums">
                        {tech.phone}
                      </span>
                      {tech.assignedTicketCode && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="font-mono font-semibold text-indigo-700">
                            {tech.assignedTicketCode}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Technician Details, Full Edit Form, Movement Check-in & Editable Chronological Log */}
        <div className="lg:col-span-7">
          {!activeTech ? (
            <div className="rounded-2xl bg-white border border-slate-200 border-dashed p-12 text-center">
              <Navigation className="mx-auto h-10 w-10 text-sky-300" />
              <p className="mt-3 text-sm font-semibold text-slate-700">
                اختر فنياً من القائمة لتعديل بياناته أو متابعة حركته
              </p>
              <p className="mt-1 text-xs text-slate-500">
                يمكنك تعديل الاسم والهاتف والتخصص والتوقيع المعتمد وربط الحساب، أو تسجيل وتعديل سجل حركته.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 space-y-6">
              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-slate-900">{activeTech.name}</h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Wrench className="h-3.5 w-3.5 text-sky-600" />
                      {activeTech.specialty}
                    </span>
                    <span aria-hidden="true">·</span>
                    <a
                      href={`tel:${activeTech.phone}`}
                      className="inline-flex items-center gap-1 text-sky-700 font-medium font-mono tabular-nums"
                      dir="ltr"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      {activeTech.phone}
                    </a>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${STATUS_TEXT_COLOR[activeTech.status]}`}>
                      {TECH_STATUS_LABELS[activeTech.status]}
                    </span>
                  </div>
                  {(linkedUserForActive || activeTech.lastNote) && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      {linkedUserForActive && (
                        <span className="inline-flex items-center gap-1 text-slate-600">
                          <Link2 className="h-3 w-3 text-sky-600" />
                          مرتبط بحساب: {linkedUserForActive.displayName} (
                          {linkedUserForActive.username || linkedUserForActive.email})
                        </span>
                      )}
                      {linkedUserForActive && activeTech.lastNote && (
                        <span aria-hidden="true">·</span>
                      )}
                      {activeTech.lastNote && <span>{activeTech.lastNote}</span>}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!isEditingTech ? (
                    <button
                      type="button"
                      onClick={() => startEditingTech(activeTech)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700 min-h-[40px] whitespace-nowrap"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      تعديل بيانات الفني
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={cancelEditingTech}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 min-h-[40px] whitespace-nowrap"
                    >
                      <X className="h-3.5 w-3.5" />
                      إلغاء التعديل
                    </button>
                  )}

                  {confirmDeleteId === activeTech.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deletingTech}
                        onClick={() => handleDeleteTech(activeTech)}
                        className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-700 min-h-[40px] whitespace-nowrap disabled:opacity-60"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {deletingTech ? 'جاري الحذف...' : 'تأكيد الحذف'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="inline-flex items-center rounded-xl border border-slate-200 px-2.5 py-2 text-xs text-slate-600 hover:bg-slate-50 min-h-[40px]"
                      >
                        تراجع
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(activeTech.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 min-h-[40px] whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      حذف الفني
                    </button>
                  )}
                </div>
              </div>

              {/* Approved Signature Preview (when not in edit mode) */}
              {!isEditingTech && activeEffectiveSignature && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3">
                  <div>
                    <p className="text-xs font-bold text-slate-800">التوقيع الإلكتروني المعتمد للفني</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      يُرفق تلقائياً على الفواتير والإيصالات المسندة لهذا الفني
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-1.5">
                    <SignatureImage
                      src={activeEffectiveSignature}
                      alt={`توقيع الفني ${activeTech.name}`}
                      className="h-11 w-auto max-w-[160px] object-contain"
                    />
                  </div>
                </div>
              )}

              {/* FULL INLINE EDIT TECHNICIAN FORM */}
              {isEditingTech && editDraft && (
                <form
                  onSubmit={handleSaveTechEdit}
                  className="rounded-xl border border-sky-200 bg-sky-50/35 p-4 sm:p-5 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Edit3 className="h-4 w-4 text-sky-600" />
                      تعديل سجل الفني
                    </h4>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        اسم الفني الكامل
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={100}
                        value={editDraft.name}
                        onChange={(e) =>
                          setEditDraft((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm min-h-[44px] focus:border-sky-500"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        رقم الهاتف
                      </label>
                      <input
                        type="tel"
                        required
                        minLength={7}
                        maxLength={24}
                        dir="ltr"
                        value={editDraft.phone}
                        onChange={(e) =>
                          setEditDraft((prev) => (prev ? { ...prev, phone: e.target.value } : prev))
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-end font-mono min-h-[44px] focus:border-sky-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">التخصص</label>
                      <select
                        value={editDraft.specialtySelect}
                        onChange={(e) =>
                          setEditDraft((prev) =>
                            prev ? { ...prev, specialtySelect: e.target.value } : prev,
                          )
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm min-h-[44px] focus:border-sky-500"
                      >
                        {TECH_SPECIALTIES.map((sp) => (
                          <option key={sp} value={sp}>
                            {sp}
                          </option>
                        ))}
                        <option value={CUSTOM_OPTION}>تخصص آخر (كتابة يدوية)...</option>
                      </select>
                      {editDraft.specialtySelect === CUSTOM_OPTION && (
                        <input
                          type="text"
                          required
                          minLength={2}
                          maxLength={80}
                          value={editDraft.customSpecialty}
                          onChange={(e) =>
                            setEditDraft((prev) =>
                              prev ? { ...prev, customSpecialty: e.target.value } : prev,
                            )
                          }
                          placeholder="اكتب التخصص..."
                          className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm min-h-[42px] focus:border-sky-500"
                        />
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        الحالة الحالية
                      </label>
                      <select
                        value={editDraft.status}
                        onChange={(e) =>
                          setEditDraft((prev) =>
                            prev
                              ? { ...prev, status: e.target.value as TechnicianStatus }
                              : prev,
                          )
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm min-h-[44px] focus:border-sky-500"
                      >
                        {(Object.entries(TECH_STATUS_LABELS) as [TechnicianStatus, string][]).map(
                          ([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ),
                        )}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        الموقع الحالي
                      </label>
                      <select
                        value={editDraft.locationSelect}
                        onChange={(e) =>
                          setEditDraft((prev) =>
                            prev ? { ...prev, locationSelect: e.target.value } : prev,
                          )
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm min-h-[44px] focus:border-sky-500"
                      >
                        {LOCATION_OPTIONS.map((loc) => (
                          <option key={loc} value={loc}>
                            {loc}
                          </option>
                        ))}
                        <option value={CUSTOM_OPTION}>موقع آخر (كتابة يدوية)...</option>
                      </select>
                      {editDraft.locationSelect === CUSTOM_OPTION && (
                        <input
                          type="text"
                          required
                          maxLength={120}
                          value={editDraft.customLocation}
                          onChange={(e) =>
                            setEditDraft((prev) =>
                              prev ? { ...prev, customLocation: e.target.value } : prev,
                            )
                          }
                          placeholder="اكتب الموقع الحالي..."
                          className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm min-h-[42px] focus:border-sky-500"
                        />
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        ربط بحساب مستخدم
                      </label>
                      <select
                        value={editDraft.userId}
                        onChange={(e) =>
                          setEditDraft((prev) =>
                            prev ? { ...prev, userId: e.target.value } : prev,
                          )
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm min-h-[44px] focus:border-sky-500"
                      >
                        <option value="">بدون ربط حساب</option>
                        {users.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.displayName} ({u.username || u.email})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      ملاحظات الفني
                    </label>
                    <input
                      type="text"
                      maxLength={250}
                      value={editDraft.lastNote}
                      onChange={(e) =>
                        setEditDraft((prev) =>
                          prev ? { ...prev, lastNote: e.target.value } : prev,
                        )
                      }
                      placeholder="ملاحظة إدارية أو وصف إضافي..."
                      className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm min-h-[44px] focus:border-sky-500"
                    />
                  </div>

                  {/* Approved Signature Editor inside Technician Edit */}
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                        <PenTool className="h-3.5 w-3.5 text-indigo-600" />
                        التوقيع الإلكتروني المعتمد للفني
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setEditDraft((prev) =>
                              prev ? { ...prev, showSignPad: !prev.showSignPad } : prev,
                            )
                          }
                          className="rounded-lg border border-indigo-200 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 whitespace-nowrap"
                        >
                          {editDraft.showSignPad
                            ? 'إخفاء لوحة التوقيع'
                            : editDraft.approvedSignature
                              ? 'تغيير التوقيع'
                              : 'رسم توقيع معتمد'}
                        </button>
                        {editDraft.approvedSignature && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditDraft((prev) =>
                                prev
                                  ? { ...prev, approvedSignature: '', showSignPad: false }
                                  : prev,
                              )
                            }
                            className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 hover:bg-rose-50 whitespace-nowrap"
                          >
                            إزالة التوقيع
                          </button>
                        )}
                      </div>
                    </div>

                    {editDraft.approvedSignature && !editDraft.showSignPad && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2 inline-flex">
                        <SignatureImage
                          src={editDraft.approvedSignature}
                          alt="توقيع الفني المعتمد"
                          className="h-14 w-auto max-w-[200px] object-contain"
                        />
                      </div>
                    )}

                    {editDraft.showSignPad && (
                      <SignaturePadBox
                        title="ارسم التوقيع المعتمد للفني"
                        nameLabel="اسم الفني"
                        signerName={editDraft.name}
                        onSignerNameChange={(val) =>
                          setEditDraft((prev) => (prev ? { ...prev, name: val } : prev))
                        }
                        accent="indigo"
                        helperNote="سيتم حفظ التوقيع تلقائياً عند الضغط على «حفظ التعديلات» بالأسفل."
                        onSignatureChange={(dataUrl) =>
                          setEditDraft((prev) =>
                            prev ? { ...prev, approvedSignature: dataUrl } : prev,
                          )
                        }
                      />
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={savingEdit}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 min-h-[44px] disabled:opacity-60 whitespace-nowrap"
                    >
                      <Save className="h-4 w-4" />
                      {savingEdit ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                    </button>
                    <button
                      type="button"
                      onClick={cancelEditingTech}
                      className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap"
                    >
                      إلغاء
                    </button>
                  </div>
                </form>
              )}

              {/* Movement Check-In Form */}
              <form onSubmit={handleUpdateMovement} className="space-y-4">
                <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Navigation className="h-4 w-4 text-sky-600" />
                  تسجيل حركة / تحديث الحالة الحالية
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs text-slate-600">الحالة</label>
                    <select
                      value={moveStatus}
                      onChange={(e) => setMoveStatus(e.target.value as TechnicianStatus)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm min-h-[44px]"
                    >
                      {Object.entries(TECH_STATUS_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-600">الموقع الحالي</label>
                    <select
                      value={moveLocationSelect}
                      onChange={(e) => setMoveLocationSelect(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm min-h-[44px]"
                    >
                      {LOCATION_OPTIONS.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc}
                        </option>
                      ))}
                      <option value={CUSTOM_OPTION}>موقع آخر (كتابة يدوية)...</option>
                    </select>
                    {moveLocationSelect === CUSTOM_OPTION && (
                      <input
                        type="text"
                        required
                        maxLength={120}
                        value={moveCustomLocation}
                        onChange={(e) => setMoveCustomLocation(e.target.value)}
                        placeholder="اكتب اسم الموقع أو الجهة..."
                        className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm min-h-[40px]"
                      />
                    )}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-slate-600">
                    إسناد تذكرة صيانة (اختياري)
                  </label>
                  <select
                    value={moveTicketId}
                    onChange={(e) => setMoveTicketId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm min-h-[44px]"
                  >
                    <option value="">بدون مهمة محددة</option>
                    {activeTickets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.ticketCode} — {t.customerName} ({t.area})
                      </option>
                    ))}
                  </select>
                </div>

                <input
                  type="text"
                  maxLength={250}
                  value={moveNote}
                  onChange={(e) => setMoveNote(e.target.value)}
                  placeholder="ملاحظة سريعة (مثال: متجه إلى السعادة لفحص طابعة الشركة)"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm min-h-[44px]"
                />

                <button
                  type="submit"
                  disabled={updatingMove}
                  className="rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 min-h-[44px] disabled:opacity-60 whitespace-nowrap"
                >
                  {updatingMove ? 'جاري التحديث...' : 'حفظ الحركة في السجل'}
                </button>
              </form>

              {/* Editable Chronological Movement Log */}
              <div className="border-t border-slate-100 pt-5">
                <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5 mb-3">
                  <History className="h-4 w-4 text-sky-600" />
                  سجل الحركة الزمني ({logs.length})
                </h4>
                {logs.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    لا توجد حركات مسجّلة بعد.
                  </p>
                ) : (
                  <ul className="space-y-3 max-h-96 overflow-y-auto pl-1">
                    {logs.map((log) => {
                      const isLogEditing = editingLog?.id === log.id;
                      const busy = savingLogId === log.id;

                      if (isLogEditing && editingLog) {
                        return (
                          <li
                            key={log.id}
                            className="rounded-xl border border-sky-300 bg-sky-50/40 p-3.5"
                          >
                            <form onSubmit={handleSaveLogEdit} className="space-y-2.5">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <select
                                  value={editingLog.status}
                                  onChange={(e) =>
                                    setEditingLog((prev) =>
                                      prev
                                        ? { ...prev, status: e.target.value as TechnicianStatus }
                                        : prev,
                                    )
                                  }
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs min-h-[38px]"
                                >
                                  {(
                                    Object.entries(TECH_STATUS_LABELS) as [
                                      TechnicianStatus,
                                      string,
                                    ][]
                                  ).map(([k, v]) => (
                                    <option key={k} value={k}>
                                      {v}
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="text"
                                  required
                                  maxLength={120}
                                  value={editingLog.location}
                                  onChange={(e) =>
                                    setEditingLog((prev) =>
                                      prev ? { ...prev, location: e.target.value } : prev,
                                    )
                                  }
                                  placeholder="الموقع"
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs min-h-[38px]"
                                />
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <input
                                  type="text"
                                  maxLength={24}
                                  dir="ltr"
                                  value={editingLog.ticketCode}
                                  onChange={(e) =>
                                    setEditingLog((prev) =>
                                      prev ? { ...prev, ticketCode: e.target.value } : prev,
                                    )
                                  }
                                  placeholder="رقم التذكرة (اختياري)"
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-mono min-h-[38px]"
                                />
                                <input
                                  type="text"
                                  maxLength={250}
                                  value={editingLog.note}
                                  onChange={(e) =>
                                    setEditingLog((prev) =>
                                      prev ? { ...prev, note: e.target.value } : prev,
                                    )
                                  }
                                  placeholder="الملاحظة"
                                  className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs min-h-[38px]"
                                />
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="submit"
                                  disabled={busy}
                                  className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-60"
                                >
                                  <Save className="h-3.5 w-3.5" />
                                  {busy ? 'جاري الحفظ...' : 'حفظ'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingLog(null)}
                                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                                >
                                  إلغاء
                                </button>
                              </div>
                            </form>
                          </li>
                        );
                      }

                      return (
                        <li
                          key={log.id}
                          className="rounded-xl bg-slate-50 border border-slate-100 p-3 text-xs space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">
                              <span className={STATUS_TEXT_COLOR[log.status]}>
                                {TECH_STATUS_LABELS[log.status]}
                              </span>{' '}
                              · {log.location}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="text-slate-400 inline-flex items-center gap-1 tabular-nums">
                                <Clock className="h-3 w-3" />
                                {formatShortDate(log.createdAt)}
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  setEditingLog({
                                    id: log.id,
                                    status: log.status,
                                    location: log.location,
                                    ticketCode: log.ticketCode || '',
                                    note: log.note || '',
                                  })
                                }
                                title="تعديل السجل"
                                className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-sky-700"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleDeleteLog(log.id)}
                                title="حذف السجل"
                                className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          {log.note && <p className="text-slate-600">{log.note}</p>}
                          <div className="flex items-center gap-2 text-[11px] text-slate-400">
                            <span>بواسطة: {log.actorName}</span>
                            {log.ticketCode && (
                              <span className="font-mono text-indigo-700">· {log.ticketCode}</span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
