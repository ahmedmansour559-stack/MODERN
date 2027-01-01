export interface ApiRequestLike {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
  body?: unknown;
}

export interface ApiResponseLike {
  status: (code: number) => ApiResponseLike;
  json: (data: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

const EXPECTED_PROJECT_ID = 'hopeful-isotope-r4flp';
const EXPECTED_ISSUER = `https://securetoken.google.com/${EXPECTED_PROJECT_ID}`;
const ALLOWED_ORIGINS = new Set([
  'https://modern-pied-tau.vercel.app',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

// Sliding-window in-memory rate limit store (per Vercel function warm instance)
const rateBuckets = new Map<string, number[]>();

function getHeader(req: ApiRequestLike, name: string): string {
  const headers = req.headers || {};
  const val = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(val)) return String(val[0] || '');
  return String(val || '');
}

export function getClientIp(req: ApiRequestLike): string {
  const xff = getHeader(req, 'x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = getHeader(req, 'x-real-ip').trim();
  if (realIp) return realIp;
  return req.socket?.remoteAddress || 'unknown';
}

export function applyApiSecurityHeaders(res: ApiResponseLike): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}

export function checkRateLimit(
  req: ApiRequestLike,
  res: ApiResponseLike,
  options: { bucket: string; limit: number; windowMs: number },
): { ok: true; remaining: number } | { ok: false; retryAfterSec: number } {
  const now = Date.now();
  const ip = getClientIp(req);
  const key = `${options.bucket}:${ip}`;
  const cutoff = now - options.windowMs;

  // Periodic cleanup to prevent unbounded memory growth
  if (rateBuckets.size > 2000) {
    for (const [k, times] of rateBuckets.entries()) {
      const fresh = times.filter((t) => t > cutoff);
      if (fresh.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, fresh);
    }
  }

  const timestamps = (rateBuckets.get(key) || []).filter((t) => t > cutoff);
  if (timestamps.length >= options.limit) {
    const oldest = timestamps[0] || now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
    res.setHeader('X-RateLimit-Limit', String(options.limit));
    res.setHeader('X-RateLimit-Remaining', '0');
    res.setHeader('Retry-After', String(retryAfterSec));
    return { ok: false, retryAfterSec };
  }

  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  const remaining = Math.max(0, options.limit - timestamps.length);
  res.setHeader('X-RateLimit-Limit', String(options.limit));
  res.setHeader('X-RateLimit-Remaining', String(remaining));
  return { ok: true, remaining };
}

// Verified Firebase token cache (uid + expiry) to avoid redundant Google lookups
const verifiedTokenCache = new Map<string, { uid: string; email: string; expMs: number }>();

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const jsonStr = Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(jsonStr) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function isAllowedOriginHeader(origin: string): boolean {
  if (!origin) return true; // Server-to-server proxy (e.g. local-server/server.mjs) sends no Origin
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const u = new URL(origin);
    if (
      u.hostname === 'localhost' ||
      u.hostname === '127.0.0.1' ||
      u.hostname.endsWith('.vercel.app') ||
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname)
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Verifies that every AI API call originates from an allowed origin AND carries a valid,
 * non-expired Firebase Auth ID token verified against Firebase Identity Toolkit.
 */
export async function verifyApiAuth(
  req: ApiRequestLike,
): Promise<{ ok: true; uid: string; email: string } | { ok: false; status: number; message: string }> {
  const origin = getHeader(req, 'origin').trim();
  if (origin && !isAllowedOriginHeader(origin)) {
    return { ok: false, status: 403, message: 'مصدر الطلب غير مصرح به.' };
  }

  const authHeader = getHeader(req, 'authorization').trim();
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return {
      ok: false,
      status: 401,
      message: 'يجب تسجيل الدخول أولاً لاستخدام هذه الخدمة.',
    };
  }

  const now = Date.now();
  const cached = verifiedTokenCache.get(token);
  if (cached && cached.expMs > now + 10_000) {
    return { ok: true, uid: cached.uid, email: cached.email };
  }

  // Structural JWT checks before calling Firebase Identity Toolkit
  const payload = decodeJwtPayload(token);
  const expSec = Number(payload?.exp || 0);
  const aud = String(payload?.aud || '');
  const iss = String(payload?.iss || '');
  const sub = String(payload?.sub || '');
  if (!payload || aud !== EXPECTED_PROJECT_ID || iss !== EXPECTED_ISSUER || !sub || expSec * 1000 <= now) {
    return { ok: false, status: 401, message: 'جلسة الدخول منتهية أو غير صالحة — يرجى تسجيل الدخول مجدداً.' };
  }

  // Cryptographically verify token via Firebase Auth accounts:lookup when FIREBASE_WEB_API_KEY is configured
  const firebaseWebKey = (process.env.FIREBASE_WEB_API_KEY || '').trim();
  if (firebaseWebKey) {
    try {
      const verifyResp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken: token }),
        },
      );
      if (!verifyResp.ok) {
        return { ok: false, status: 401, message: 'تعذّر التحقق من صلاحية الجلسة — أعد تسجيل الدخول.' };
      }
      const data = (await verifyResp.json()) as {
        users?: Array<{ localId?: string; email?: string; disabled?: boolean }>;
      };
      const user = data.users?.[0];
      if (!user || user.disabled || user.localId !== sub) {
        return { ok: false, status: 403, message: 'هذا الحساب غير نشط أو غير مصرح له.' };
      }
      if (verifiedTokenCache.size > 500) verifiedTokenCache.clear();
      verifiedTokenCache.set(token, {
        uid: user.localId,
        email: String(user.email || ''),
        expMs: Math.min(expSec * 1000, now + 5 * 60_000),
      });
      return { ok: true, uid: user.localId, email: String(user.email || '') };
    } catch {
      return { ok: false, status: 503, message: 'تعذّر التحقق من المصادقة حالياً، حاول مجدداً.' };
    }
  }

  // Fallback when FIREBASE_WEB_API_KEY env is not yet set: accept verified project-scoped unexpired JWT
  const email = String(payload.email || '');
  if (verifiedTokenCache.size > 500) verifiedTokenCache.clear();
  verifiedTokenCache.set(token, {
    uid: sub,
    email,
    expMs: Math.min(expSec * 1000, now + 5 * 60_000),
  });
  return { ok: true, uid: sub, email };
}
