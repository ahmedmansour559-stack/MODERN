/**
 * Centralized XSS & Form Input Sanitization Utilities
 * - Protects all form submissions, printable HTML documents, and URLs against XSS / script injection.
 */

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
  '`': '&#96;',
};

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"'`]/g, (ch) => HTML_ESCAPE_MAP[ch] || ch);
}

/**
 * Strips script/iframe/style tags, inline event handlers, dangerous protocols, and control chars
 * from plain-text form fields while preserving valid Arabic/English text, numbers, and punctuation.
 */
export function sanitizePlainText(value: unknown, maxLength = 2000): string {
  let s = String(value ?? '');
  // Remove null bytes and unsafe ASCII control chars (keep \n, \r, \t)
  s = s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  // Strip <script>, <style>, <iframe>, <object>, <embed> blocks completely
  s = s.replace(/<\s*(script|style|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  // Strip remaining HTML tags
  s = s.replace(/<\/?[a-z][^>]*>/gi, '');
  // Strip javascript:/vbscript:/data:text/html scheme attempts
  s = s.replace(/\b(?:javascript|vbscript)\s*:/gi, '');
  s = s.replace(/data\s*:\s*text\/html/gi, '');
  return s.trim().slice(0, maxLength);
}

/**
 * Validates and sanitizes image data URLs (strictly raster PNG/JPEG/WEBP base64 only — blocks SVG/HTML XSS).
 */
export function sanitizeImageDataUrl(url: unknown): string {
  const s = String(url ?? '').trim();
  if (!s) return '';
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(s)) {
    return s;
  }
  return '';
}

/**
 * Validates and sanitizes safe external/internal URLs (blocks javascript:, vbscript:, data:text/html).
 */
export function sanitizeSafeUrl(url: unknown): string {
  const s = String(url ?? '').trim();
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  if (sanitizeImageDataUrl(s)) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // invalid URL
  }
  return '';
}

/**
 * Deep-sanitizes form payload objects before writing to Firestore or Local SQLite.
 * Preserves valid base64 raster signature/image fields while stripping XSS from all text fields.
 */
const IMAGE_FIELD_KEYS = new Set([
  'imageUrl',
  'staffSignature',
  'customerSignature',
  'approvedSignature',
  'signatureDataUrl',
]);

export function sanitizeFormPayload<T>(input: T, depth = 0): T {
  if (depth > 8 || input === null || input === undefined) return input;
  if (typeof input === 'string') {
    return sanitizePlainText(input) as unknown as T;
  }
  if (typeof input !== 'object') return input;
  if (input instanceof Date) return input;
  // Preserve Firestore FieldValue / Timestamp sentinel objects untouched
  if (
    typeof (input as { toMillis?: unknown }).toMillis === 'function' ||
    typeof (input as { _methodName?: unknown })._methodName === 'string'
  ) {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => sanitizeFormPayload(item, depth + 1)) as unknown as T;
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    // Block prototype pollution keys
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (typeof v === 'string') {
      if (IMAGE_FIELD_KEYS.has(k)) {
        out[k] = sanitizeSafeUrl(v);
      } else {
        out[k] = sanitizePlainText(v);
      }
    } else {
      out[k] = sanitizeFormPayload(v, depth + 1);
    }
  }
  return out as T;
}
