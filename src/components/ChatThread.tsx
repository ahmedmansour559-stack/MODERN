import React, { useEffect, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
} from 'firebase/firestore';
import { Send } from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { sanitizePlainText } from '../lib/sanitize';
import { formatShortDate, type ChatMessage } from '../types';

interface ChatThreadProps {
  parentCollection: 'orders' | 'maintenance';
  parentId: string;
  senderRole: 'customer' | 'admin';
  senderName: string;
  authReady: boolean;
  uid?: string | null;
}

export const ChatThread: React.FC<ChatThreadProps> = ({
  parentCollection,
  parentId,
  senderRole,
  senderName,
  authReady,
  uid,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  const path = `${parentCollection}/${parentId}/messages`;

  useEffect(() => {
    if (!authReady || !uid || !parentId) return;
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(50));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: ChatMessage[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ChatMessage, 'id'>),
        }));
        setMessages(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return unsubscribe;
  }, [authReady, uid, parentId, path]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sanitizePlainText(draft, 1000);
    if (!clean || !auth.currentUser) return;
    setSending(true);
    setErrorMsg('');
    try {
      await addDoc(collection(db, path), {
        senderId: auth.currentUser.uid,
        senderName: sanitizePlainText(senderName || 'عميل', 80) || 'عميل',
        senderRole,
        text: clean,
        createdAt: serverTimestamp(),
      });
      setDraft('');
    } catch (error) {
      setErrorMsg('تعذّر إرسال الرسالة، يرجى المحاولة مرة أخرى.');
      handleFirestoreError(error, OperationType.CREATE, path);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col rounded-2xl border border-slate-200 bg-slate-50/70">
      <div className="max-h-72 min-h-[160px] overflow-y-auto p-4 space-y-3">
        {messages.length === 0 ? (
          <p className="py-8 text-center text-xs text-slate-500">
            لا توجد رسائل بعد. يمكنك بدء المحادثة للاستفسار عن التفاصيل أو الموعد.
          </p>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderRole === senderRole;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-start' : 'items-end'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    isMine
                      ? 'bg-sky-600 text-white rounded-br-md'
                      : 'bg-white text-slate-900 border border-slate-200 rounded-bl-md'
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                </div>
                <div className="mt-1 flex items-center gap-1.5 px-1 text-[11px] text-slate-400">
                  <span>{msg.senderRole === 'admin' ? 'إدارة المركز' : msg.senderName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatShortDate(msg.createdAt)}</span>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={handleSend}
        className="flex items-center gap-2 border-t border-slate-200 bg-white p-2.5 rounded-b-2xl"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={1000}
          placeholder="اكتب رسالتك هنا..."
          className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:bg-white min-h-[44px]"
        />
        <button
          type="submit"
          disabled={sending || !draft.trim()}
          aria-label="إرسال الرسالة"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white hover:bg-sky-700 disabled:bg-slate-200 disabled:text-slate-400 transition-colors"
        >
          <Send className="h-4 w-4 rotate-180" />
        </button>
      </form>
      {errorMsg && <p className="px-4 pb-2 text-xs text-rose-700">{errorMsg}</p>}
    </div>
  );
};
