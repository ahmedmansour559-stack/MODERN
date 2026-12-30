import type { MaintenanceTicket, Quotation } from '../types';
import { formatShortDate } from '../types';

export interface RemoteSignPayload {
  /** 't' = maintenance ticket receipt, 'q' = quotation */
  k: 't' | 'q';
  id: string;
  code: string;
  cn: string; // customerName
  cp: string; // customerPhone
  cc?: string; // customerCompany (quotation)
  dt: string; // formatted date
  amt: number; // totalAmount or quoteAmount
  dev?: string; // deviceType + brand (ticket)
  area?: string; // area + address (ticket)
  note?: string; // issueSummary / quoteNote / notes
  vu?: string; // validUntil (quotation)
  it?: { d: string; q: number; p: number }[]; // items (quotation / partsUsed)
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): string {
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 ? '='.repeat(4 - (normalized.length % 4)) : '';
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function getBaseAppUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return 'https://modern-pied-tau.vercel.app';
}

export function buildTicketSignUrl(ticket: MaintenanceTicket): string {
  const payload: RemoteSignPayload = {
    k: 't',
    id: ticket.id,
    code: ticket.ticketCode,
    cn: (ticket.customerName || '').slice(0, 60),
    cp: (ticket.customerPhone || '').slice(0, 20),
    dt: formatShortDate(ticket.createdAt),
    amt: Number(ticket.quoteAmount || 0),
    dev: `${ticket.deviceType || ''} ${ticket.deviceBrand || ''}`.trim().slice(0, 70),
    area: `${ticket.area || ''}${ticket.address ? ` - ${ticket.address}` : ''}`.slice(0, 80),
    note: `${ticket.issueSummary || ''}${ticket.quoteNote ? `\nملاحظة العرض: ${ticket.quoteNote}` : ''}`.slice(0, 260),
    it: (ticket.partsUsed || []).slice(0, 10).map((p) => ({
      d: p.name.slice(0, 50),
      q: p.qty,
      p: p.unitPrice,
    })),
  };
  return `${getBaseAppUrl()}/?sign=1&d=${toBase64Url(JSON.stringify(payload))}`;
}

export function buildQuotationSignUrl(q: Quotation): string {
  const payload: RemoteSignPayload = {
    k: 'q',
    id: q.id,
    code: q.quotationCode,
    cn: (q.customerName || '').slice(0, 60),
    cp: (q.customerPhone || '').slice(0, 20),
    cc: (q.customerCompany || '').slice(0, 60),
    dt: formatShortDate(q.createdAt),
    amt: Number(q.totalAmount || 0),
    vu: q.validUntil || '',
    note: (q.notes || '').slice(0, 180),
    it: (q.items || []).slice(0, 15).map((item) => ({
      d: item.description.slice(0, 60),
      q: item.qty,
      p: item.unitPrice,
    })),
  };
  return `${getBaseAppUrl()}/?sign=1&d=${toBase64Url(JSON.stringify(payload))}`;
}

export function parseRemoteSignFromLocation(): RemoteSignPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('sign') !== '1') return null;
    const raw = params.get('d');
    if (!raw) return null;
    const parsed = JSON.parse(fromBase64Url(raw)) as RemoteSignPayload;
    if (!parsed || (parsed.k !== 't' && parsed.k !== 'q') || !parsed.code) return null;
    return parsed;
  } catch {
    return null;
  }
}
