import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  MapPin,
  MessageCircle,
  Package,
  PenLine,
  Wrench,
} from 'lucide-react';
import {
  buildWhatsAppUrl,
  formatOMR,
  formatShortDate,
  ORDER_FLOW_STEPS,
  ORDER_STATUS_LABELS,
  TICKET_FLOW_STEPS,
  TICKET_STATUS_LABELS,
  type MaintenanceTicket,
  type OrderRecord,
} from '../types';
import { ChatThread } from './ChatThread';
import { buildInvoiceFromTicket, InvoicePreviewModal } from './InvoicePreviewModal';
import {
  MaintenanceReceiptModal,
  type ReceiptSignaturePayload,
} from './MaintenanceReceiptModal';
import { SignatureImage } from './SignatureImage';

interface TrackingViewProps {
  user: User | null;
  authReady: boolean;
  orders: OrderRecord[];
  tickets: MaintenanceTicket[];
  canManageMaintenance?: boolean;
  onSignIn: () => void;
  onApproveQuote: (ticketId: string, signature?: ReceiptSignaturePayload) => Promise<void>;
  onCancelTicket: (ticketId: string) => Promise<void>;
  onCancelOrder: (orderId: string) => Promise<void>;
  onGoToStore: () => void;
  onGoToMaintenance: () => void;
  onToast?: (msg: string, tone?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const TrackingView: React.FC<TrackingViewProps> = ({
  user,
  authReady,
  orders,
  tickets,
  canManageMaintenance = false,
  onSignIn,
  onApproveQuote,
  onCancelTicket,
  onCancelOrder,
  onGoToStore,
  onGoToMaintenance,
  onToast,
}) => {
  const [tab, setTab] = useState<'maintenance' | 'orders'>('maintenance');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [receiptModal, setReceiptModal] = useState<{
    ticketId: string;
    mode: 'view' | 'sign';
  } | null>(null);
  const [invoiceTicketId, setInvoiceTicketId] = useState<string | null>(null);

  const activeReceiptTicket = receiptModal
    ? tickets.find((t) => t.id === receiptModal.ticketId) || null
    : null;
  const activeInvoiceTicket = invoiceTicketId
    ? tickets.find((t) => t.id === invoiceTicketId) || null
    : null;

  if (!user) {
    return (
      <section className="mx-auto max-w-lg px-4 sm:px-6 py-16 text-center">
        <div className="rounded-3xl bg-white border border-slate-200 p-8 shadow-xs">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-50 text-sky-600">
            <MessageCircle className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-slate-900">
            متابعة طلباتك ومحادثات الصيانة
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            سجّل دخولك لاستعراض حالة أجهزتك ومشترياتك، والموافقة على عروض الأسعار، والتواصل المباشر مع فريق المركز.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="mt-6 w-full rounded-xl bg-sky-600 py-3 text-sm font-medium text-white hover:bg-sky-700 min-h-[48px]"
          >
            تسجيل الدخول بحساب Google
          </button>
          <a
            href={buildWhatsAppUrl('السلام عليكم مركز التقنية الحديثة، أود الاستفسار عن حالة طلبي.')}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 w-full inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-white py-3 text-sm font-medium text-emerald-700 hover:bg-emerald-50 min-h-[48px]"
          >
            <MessageCircle className="h-4 w-4" />
            الاستفسار عبر واتساب (99500475)
          </a>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-5xl px-3 sm:px-5 py-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h1 className="text-lg font-bold text-slate-900">طلباتي وصيانتي</h1>
          <p className="text-xs text-slate-500">
            تابع مراحل التنفيذ وتحدث مباشرة مع إدارة مركز التقنية الحديثة.
          </p>
        </div>

        <div className="inline-flex rounded-xl bg-slate-200/70 p-1 self-start">
          <button
            type="button"
            onClick={() => {
              setTab('maintenance');
              setExpandedId(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap min-h-[40px] ${
              tab === 'maintenance'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Wrench className="h-3.5 w-3.5" />
            الصيانة ({tickets.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('orders');
              setExpandedId(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap min-h-[40px] ${
              tab === 'orders'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            المشتريات ({orders.length})
          </button>
        </div>
      </div>

      {tab === 'maintenance' ? (
        tickets.length === 0 ? (
          <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center">
            <Wrench className="mx-auto h-9 w-9 text-slate-300" />
            <p className="mt-3 text-sm font-medium text-slate-700">
              لا توجد طلبات صيانة حالياً
            </p>
            <button
              type="button"
              onClick={onGoToMaintenance}
              className="mt-4 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-sky-700 min-h-[44px]"
            >
              احجز خدمة صيانة
            </button>
          </div>
        ) : (
          <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-100 overflow-hidden">
            {tickets.map((ticket) => {
              const isOpen = expandedId === ticket.id;
              const isMine = ticket.ownerId === user.uid;
              const canSignTicket = isMine || canManageMaintenance;
              const stepIdx = TICKET_FLOW_STEPS.indexOf(ticket.status);
              return (
                <article key={ticket.id} className="bg-white">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : ticket.id)}
                    className="w-full px-3 py-2 text-start flex items-center justify-between gap-2.5 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden text-xs">
                      <span className="font-mono font-bold text-sky-700 shrink-0">
                        {ticket.ticketCode}
                      </span>
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                          ticket.status === 'cancelled'
                            ? 'bg-rose-50 text-rose-700'
                            : ticket.status === 'quoted'
                              ? 'bg-amber-50 text-amber-700'
                              : ticket.status === 'ready' || ticket.status === 'delivered'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-sky-50 text-sky-700'
                        }`}
                      >
                        {TICKET_STATUS_LABELS[ticket.status]}
                      </span>
                      <span className="font-bold text-slate-900 truncate">
                        {ticket.deviceType} — {ticket.deviceBrand}
                      </span>
                      <span className="hidden md:inline text-slate-500 truncate">
                        · {ticket.issueSummary}
                      </span>
                      {ticket.assignedTechName && (
                        <span className="hidden lg:inline font-medium text-indigo-700 shrink-0">
                          · {ticket.assignedTechName}
                        </span>
                      )}
                      {ticket.customerSignature && (
                        <span className="inline-flex items-center gap-0.5 font-semibold text-emerald-700 shrink-0">
                          <CheckCircle2 className="h-3 w-3" />
                          موقّع
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {ticket.quoteAmount > 0 && (
                        <span className="text-xs font-bold text-slate-900 tabular-nums">
                          {formatOMR(ticket.quoteAmount)}
                        </span>
                      )}
                      {isOpen ? (
                        <ChevronUp className="h-4 w-4 text-slate-400" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-400" />
                      )}
                    </div>
                  </button>

                  {ticket.status === 'quoted' && !isOpen && (
                    <div className="border-t border-amber-200 bg-amber-50/90 px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <p className="text-xs font-semibold text-amber-950">
                        {canSignTicket
                          ? 'عرض السعر جاهز — يمكنك الموافقة مباشرة لبدء الإصلاح فوراً (التوقيع اختياري).'
                          : 'عرض السعر جاهز — بانتظار موافقة العميل لبدء الإصلاح.'}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {canSignTicket && (
                          <button
                            type="button"
                            onClick={() => onApproveQuote(ticket.id)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 min-h-[38px] whitespace-nowrap"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            موافقة وبدء الإصلاح
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setReceiptModal({
                              ticketId: ticket.id,
                              mode: 'view',
                            })
                          }
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 min-h-[38px] whitespace-nowrap"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          معاينة الإيصال
                        </button>
                      </div>
                    </div>
                  )}

                  {(ticket.status === 'ready' || ticket.status === 'delivered') && !isOpen && (
                    <div className="border-t border-emerald-200 bg-emerald-50/90 px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <p className="text-xs font-semibold text-emerald-950">
                        {ticket.status === 'ready'
                          ? 'جهازك جاهز للتسليم الآن — يمكنك استعراض وحفظ الفاتورة (PDF).'
                          : 'تم تسليم الجهاز — يمكنك استعراض وطباعة الفاتورة (PDF) في أي وقت.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setInvoiceTicketId(ticket.id)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 min-h-[38px] whitespace-nowrap"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        فتح الفاتورة (PDF)
                      </button>
                    </div>
                  )}

                  {isOpen && (
                    <div className="border-t border-slate-100 p-5 space-y-5">
                      {ticket.status !== 'cancelled' && (
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                          {TICKET_FLOW_STEPS.map((st, idx) => {
                            const done = stepIdx >= idx;
                            return (
                              <div key={st} className="space-y-1.5">
                                <div
                                  className={`h-1.5 rounded-full ${
                                    done ? 'bg-sky-600' : 'bg-slate-200'
                                  }`}
                                />
                                <p
                                  className={`text-[11px] leading-tight ${
                                    done ? 'font-semibold text-slate-900' : 'text-slate-400'
                                  }`}
                                >
                                  {TICKET_STATUS_LABELS[st]}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-600 bg-slate-50 rounded-xl p-4">
                        <p className="flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-sky-600 shrink-0" />
                          {ticket.area} — {ticket.address}
                        </p>
                        <p>الموعد: {ticket.preferredSlot}</p>
                        <p className="sm:col-span-2 leading-relaxed">
                          المشكلة: {ticket.issueSummary}
                        </p>
                        <p className="text-slate-400">
                          تاريخ التسجيل: {formatShortDate(ticket.createdAt)}
                        </p>
                      </div>

                      {ticket.quoteAmount > 0 && (
                        <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div>
                            <p className="text-xs font-medium text-sky-800">
                              عرض السعر المقدم من المركز
                            </p>
                            <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                              {formatOMR(ticket.quoteAmount)}
                            </p>
                            {ticket.quoteNote && (
                              <p className="text-xs text-slate-600 mt-1">{ticket.quoteNote}</p>
                            )}
                            {ticket.customerSignature && (
                              <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
                                <div className="rounded-lg bg-white border border-emerald-200 px-2 py-1">
                                  <SignatureImage
                                    src={ticket.customerSignature}
                                    alt={`توقيع ${ticket.customerSignedName || ticket.customerName}`}
                                    className="block h-12 w-auto max-w-[180px] object-contain"
                                  />
                                </div>
                                <div className="space-y-0.5">
                                  <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    تم التوقيع والموافقة
                                  </p>
                                  <p className="text-[11px] text-slate-600">
                                    {ticket.customerSignedName || ticket.customerName}
                                    {ticket.customerApprovedAt
                                      ? ` · ${formatShortDate(ticket.customerApprovedAt)}`
                                      : ''}
                                  </p>
                                </div>
                              </div>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {ticket.status === 'quoted' && canSignTicket && (
                              <button
                                type="button"
                                onClick={() => onApproveQuote(ticket.id)}
                                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 min-h-[44px] whitespace-nowrap"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                موافقة على التسعيرة وبدء الإصلاح
                              </button>
                            )}
                            {ticket.status !== 'cancelled' && canSignTicket && (
                              <button
                                type="button"
                                onClick={() => setReceiptModal({ ticketId: ticket.id, mode: 'sign' })}
                                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-sky-700 hover:bg-sky-50 min-h-[44px] whitespace-nowrap"
                              >
                                <PenLine className="h-4 w-4" />
                                {ticket.customerSignature ? 'تحديث التوقيع (اختياري)' : 'إضافة توقيع (اختياري)'}
                              </button>
                            )}
                            {ticket.status === 'quoted' && !canSignTicket && (
                              <span className="text-[11px] font-semibold text-amber-800 px-1">
                                بانتظار موافقة العميل
                              </span>
                            )}
                            {ticket.status === 'ready' || ticket.status === 'delivered' ? (
                              <button
                                type="button"
                                onClick={() => setInvoiceTicketId(ticket.id)}
                                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 min-h-[44px] whitespace-nowrap"
                              >
                                <FileText className="h-4 w-4" />
                                فتح وحفظ الفاتورة (PDF)
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setReceiptModal({ ticketId: ticket.id, mode: 'view' })}
                                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] whitespace-nowrap"
                              >
                                <FileText className="h-4 w-4 text-sky-600" />
                                {ticket.customerSignature ? 'حفظ الإيصال الموقّع (PDF)' : 'عرض الإيصال (PDF)'}
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      {ticket.quoteAmount <= 0 && ticket.status !== 'cancelled' && (
                        <div className="flex justify-start">
                          {ticket.status === 'ready' || ticket.status === 'delivered' ? (
                            <button
                              type="button"
                              onClick={() => setInvoiceTicketId(ticket.id)}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 min-h-[42px]"
                            >
                              <FileText className="h-4 w-4" />
                              فتح وحفظ الفاتورة (PDF)
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setReceiptModal({ ticketId: ticket.id, mode: 'view' })}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[42px]"
                            >
                              <FileText className="h-4 w-4 text-sky-600" />
                              عرض وحفظ إيصال الاستلام (PDF)
                            </button>
                          )}
                        </div>
                      )}

                      <div>
                        <div className="mb-2 flex items-center justify-between">
                          <h4 className="text-xs font-bold text-slate-800">
                            المحادثة المباشرة مع الفني
                          </h4>
                          <a
                            href={buildWhatsAppUrl(
                              `السلام عليكم، بخصوص تذكرة الصيانة رقم ${ticket.ticketCode}`,
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-medium text-emerald-700 hover:underline"
                          >
                            واتساب مباشر
                          </a>
                        </div>
                        <ChatThread
                          parentCollection="maintenance"
                          parentId={ticket.id}
                          senderRole={isMine ? 'customer' : 'admin'}
                          senderName={isMine ? user.displayName || ticket.customerName : 'إدارة المركز'}
                          authReady={authReady}
                          uid={user.uid}
                        />
                      </div>

                      {isMine && ['received', 'diagnosing', 'quoted'].includes(ticket.status) && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => onCancelTicket(ticket.id)}
                            className="text-xs font-medium text-rose-700 hover:underline min-h-[40px] px-2"
                          >
                            إلغاء الطلب
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )
      ) : orders.length === 0 ? (
        <div className="rounded-2xl bg-white border border-slate-200 p-10 text-center">
          <Package className="mx-auto h-9 w-9 text-slate-300" />
          <p className="mt-3 text-sm font-medium text-slate-700">
            لا توجد طلبات شراء حالياً
          </p>
          <button
            type="button"
            onClick={onGoToStore}
            className="mt-4 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-sky-700 min-h-[44px]"
          >
            تصفّح المتجر
          </button>
        </div>
      ) : (
        <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-100 overflow-hidden">
          {orders.map((order) => {
            const isOpen = expandedId === order.id;
            const stepIdx = ORDER_FLOW_STEPS.indexOf(order.status);
            return (
              <article key={order.id} className="bg-white">
                <button
                  type="button"
                  onClick={() => setExpandedId(isOpen ? null : order.id)}
                  className="w-full px-3 py-2 text-start flex items-center justify-between gap-2.5 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden text-xs">
                    <span className="font-mono font-bold text-sky-700 shrink-0">
                      {order.orderCode}
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                        order.status === 'cancelled'
                          ? 'bg-rose-50 text-rose-700'
                          : order.status === 'ready' || order.status === 'completed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-sky-50 text-sky-700'
                      }`}
                    >
                      {ORDER_STATUS_LABELS[order.status]}
                    </span>
                    <span className="font-bold text-slate-900 truncate">
                      {order.items.map((i) => `${i.name} × ${i.qty}`).join('، ')}
                    </span>
                    <span className="hidden md:inline text-slate-400 shrink-0">
                      · {formatShortDate(order.createdAt)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-bold text-slate-900 tabular-nums">
                      {formatOMR(order.totalAmount)}
                    </span>
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-400" />
                    )}
                  </div>
                </button>

                {isOpen && (
                  <div className="border-t border-slate-100 p-5 space-y-5">
                    {order.status !== 'cancelled' && (
                      <div className="grid grid-cols-5 gap-2">
                        {ORDER_FLOW_STEPS.map((st, idx) => {
                          const done = stepIdx >= idx;
                          return (
                            <div key={st} className="space-y-1.5">
                              <div
                                className={`h-1.5 rounded-full ${
                                  done ? 'bg-sky-600' : 'bg-slate-200'
                                }`}
                              />
                              <p
                                className={`text-[11px] leading-tight ${
                                  done ? 'font-semibold text-slate-900' : 'text-slate-400'
                                }`}
                              >
                                {ORDER_STATUS_LABELS[st]}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="rounded-xl bg-slate-50 p-4 space-y-2 text-xs text-slate-700">
                      {order.items.map((item) => (
                        <div key={item.productId} className="flex justify-between gap-3">
                          <span>
                            {item.name} × {item.qty}
                          </span>
                          <span className="font-semibold tabular-nums">
                            {formatOMR(item.price * item.qty)}
                          </span>
                        </div>
                      ))}
                      <div className="border-t border-slate-200 pt-2 flex justify-between font-bold text-slate-900">
                        <span>الإجمالي</span>
                        <span className="tabular-nums">{formatOMR(order.totalAmount)}</span>
                      </div>
                      <p className="text-slate-500 pt-1">
                        العنوان: {order.deliveryArea ? `${order.deliveryArea} — ` : ''}
                        {order.address}
                        {order.deliverySlot ? ` · الموعد: ${order.deliverySlot}` : ''}
                      </p>
                      {order.paymentMethod && (
                        <p className="text-slate-600">
                          الدفع:{' '}
                          {order.paymentMethod === 'online_card'
                            ? 'دفع إلكتروني (بطاقة)'
                            : order.paymentMethod === 'bank_muscat'
                              ? 'تحويل بنك مسقط'
                              : order.paymentMethod === 'oman_arab_bank'
                                ? 'تحويل بنك عُمان العربي'
                                : 'الدفع عند الاستلام'}
                          {order.paymentReference ? ` — مرجع: ${order.paymentReference}` : ''}
                        </p>
                      )}
                      {order.notes && <p className="text-slate-500">ملاحظات: {order.notes}</p>}
                    </div>

                    <div>
                      <h4 className="mb-2 text-xs font-bold text-slate-800">
                        التواصل بخصوص الطلب
                      </h4>
                      <ChatThread
                        parentCollection="orders"
                        parentId={order.id}
                        senderRole={order.ownerId === user.uid ? 'customer' : 'admin'}
                        senderName={
                          order.ownerId === user.uid
                            ? user.displayName || order.customerName
                            : 'إدارة المركز'
                        }
                        authReady={authReady}
                        uid={user.uid}
                      />
                    </div>

                    {order.ownerId === user.uid && order.status === 'new' && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => onCancelOrder(order.id)}
                          className="text-xs font-medium text-rose-700 hover:underline min-h-[40px] px-2"
                        >
                          إلغاء الطلب
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <MaintenanceReceiptModal
        ticket={activeReceiptTicket}
        receiverName="إدارة مركز التقنية الحديثة"
        mode={
          activeReceiptTicket && (activeReceiptTicket.ownerId === user.uid || canManageMaintenance)
            ? receiptModal?.mode || 'view'
            : 'view'
        }
        viewerRole={
          activeReceiptTicket && activeReceiptTicket.ownerId === user.uid
            ? 'customer'
            : 'admin'
        }
        onApproveWithSignature={
          activeReceiptTicket && (activeReceiptTicket.ownerId === user.uid || canManageMaintenance)
            ? (payload) => onApproveQuote(activeReceiptTicket.id, payload)
            : undefined
        }
        onToast={onToast}
        onClose={() => setReceiptModal(null)}
      />

      <InvoicePreviewModal
        invoice={
          activeInvoiceTicket
            ? buildInvoiceFromTicket(activeInvoiceTicket, null, 'إدارة مركز التقنية الحديثة')
            : null
        }
        linkedTicket={activeInvoiceTicket || undefined}
        viewerRole="customer"
        onCustomerSign={
          activeInvoiceTicket &&
          activeInvoiceTicket.status !== 'cancelled' &&
          (activeInvoiceTicket.ownerId === user.uid || canManageMaintenance)
            ? async (_inv, payload) => {
                await onApproveQuote(activeInvoiceTicket.id, payload);
              }
            : undefined
        }
        onToast={onToast}
        onClose={() => setInvoiceTicketId(null)}
      />
    </section>
  );
};
