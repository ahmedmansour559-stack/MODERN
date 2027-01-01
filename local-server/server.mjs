import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createLocalStorage } from './storage.mjs';
import { createCloudSync } from './cloudSync.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DATA_DIR = path.join(__dirname, 'data');

const PORT = Number(process.env.MTC_LOCAL_PORT || 3000);
const SYNC_INTERVAL_MS = Number(process.env.MTC_SYNC_INTERVAL_MS || 120000);

// Load optional local-server/.env (e.g. GEMINI_API_KEY)
function loadLocalEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
    const idx = trimmed.indexOf('=');
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
    if (key && !process.env[key]) process.env[key] = val;
  }
}
loadLocalEnv();

const firebaseConfigPath = path.join(ROOT_DIR, 'firebase-applet-config.json');
const firebaseConfig = fs.existsSync(firebaseConfigPath)
  ? JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'))
  : { projectId: 'hopeful-isotope-r4flp', firestoreDatabaseId: '(default)' };

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function getLanUrls(port) {
  const nets = os.networkInterfaces();
  const urls = [];
  for (const ifaces of Object.values(nets)) {
    for (const iface of ifaces || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

const ALLOWED_OWNERS = ['ahmedmansour559@gmail.com', 'ghadmush@gmail.com'];
const ALLOWED_COLLECTIONS = new Set([
  'products',
  'store_categories',
  'invoices',
  'quotations',
  'maintenance',
  'orders',
  'customers_ledger',
  'suppliers',
  'purchases',
  'expenses',
  'customer_receipts',
  'returns_ledger',
  'treasury_transfers',
  'technicians',
  'shortages',
  'feedback',
  'official_reports',
  'ui_prefs',
  'daily_activity_logs',
]);
const EXPECTED_FIREBASE_PROJECT = firebaseConfig.projectId || 'hopeful-isotope-r4flp';
const EXPECTED_FIREBASE_ISSUER = `https://securetoken.google.com/${EXPECTED_FIREBASE_PROJECT}`;
const SESSION_COOKIE_NAME = 'mtc_local_sess';
const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(), payment=(), usb=(), camera=(self), microphone=(self)',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' blob: data:; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com http://localhost:* http://127.0.0.1:* http://192.168.*:* http://10.*:*; frame-src 'self' https://*.firebaseapp.com https://accounts.google.com; object-src 'none'; base-uri 'self'; frame-ancestors 'self';",
};

function resolveAllowedOrigin(req) {
  const origin = String(req?.headers?.origin || '').trim();
  if (!origin) return '';
  try {
    const u = new URL(origin);
    if (
      u.origin === 'https://modern-pied-tau.vercel.app' ||
      u.hostname === 'localhost' ||
      u.hostname === '127.0.0.1' ||
      u.hostname.endsWith('.local') ||
      /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname)
    ) {
      return origin;
    }
  } catch {
    return '';
  }
  return '';
}

function buildCorsHeaders(req) {
  const allowedOrigin = resolveAllowedOrigin(req);
  if (!allowedOrigin) return {};
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
}

// Multi-tier sliding-window rate limiter per IP
const localRateBuckets = new Map();
function getReqIp(req) {
  const xff = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0]?.trim();
  return xff || req?.socket?.remoteAddress || 'local';
}
function checkLocalRateLimit(req, bucket, limit, windowMs) {
  const now = Date.now();
  const key = `${bucket}:${getReqIp(req)}`;
  const cutoff = now - windowMs;
  if (localRateBuckets.size > 2000) {
    for (const [k, arr] of localRateBuckets.entries()) {
      const fresh = arr.filter((t) => t > cutoff);
      if (fresh.length === 0) localRateBuckets.delete(k);
      else localRateBuckets.set(k, fresh);
    }
  }
  const hits = (localRateBuckets.get(key) || []).filter((t) => t > cutoff);
  if (hits.length >= limit) {
    const retryAfterSec = Math.max(1, Math.ceil(((hits[0] || now) + windowMs - now) / 1000));
    return { ok: false, retryAfterSec };
  }
  hits.push(now);
  localRateBuckets.set(key, hits);
  return { ok: true, remaining: Math.max(0, limit - hits.length) };
}

// Deep XSS / prototype-pollution sanitizer for local SQLite writes
const SAFE_IMAGE_KEYS = new Set([
  'imageUrl',
  'staffSignature',
  'customerSignature',
  'approvedSignature',
  'signatureDataUrl',
]);
function sanitizeTextVal(str) {
  return String(str)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/<\s*(script|style|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/\b(?:javascript|vbscript)\s*:/gi, '')
    .replace(/data\s*:\s*text\/html/gi, '');
}
function sanitizeDeep(val, depth = 0) {
  if (depth > 8 || val === null || val === undefined) return val;
  if (typeof val === 'string') return sanitizeTextVal(val);
  if (typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map((x) => sanitizeDeep(x, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (typeof v === 'string' && SAFE_IMAGE_KEYS.has(k)) {
      const trimmed = v.trim();
      out[k] =
        /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed) ||
        /^https?:\/\//i.test(trimmed) ||
        (trimmed.startsWith('/') && !trimmed.startsWith('//'))
          ? trimmed
          : '';
    } else {
      out[k] = sanitizeDeep(v, depth + 1);
    }
  }
  return out;
}

function sendJson(res, status, data, req = null, extraHeaders = {}) {
  const rawBuf = Buffer.from(JSON.stringify(data), 'utf8');
  const acceptEnc = String(req?.headers?.['accept-encoding'] || '');
  const baseHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...buildCorsHeaders(req),
    ...extraHeaders,
  };
  if (rawBuf.length > 2048 && acceptEnc.includes('gzip')) {
    const gz = zlib.gzipSync(rawBuf, { level: 1 });
    res.writeHead(status, { ...baseHeaders, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding, Origin' });
    res.end(gz);
    return;
  }
  res.writeHead(status, baseHeaders);
  res.end(rawBuf);
}

// Fast in-memory cache for static dist assets (pre-gzipped once for instant LAN/localhost loads)
const staticAssetCache = new Map();
const COMPRESSIBLE_EXTS = new Set(['.js', '.mjs', '.css', '.html', '.json', '.svg', '.webmanifest']);

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 35 * 1024 * 1024) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

const storage = await createLocalStorage(DATA_DIR);

// Persistent HMAC-SHA256 signing secret for HttpOnly local sessions (never exposed to browser JS)
let SESSION_SECRET = (process.env.MTC_LOCAL_SESSION_SECRET || '').trim();
if (!SESSION_SECRET) {
  SESSION_SECRET = storage.getMeta('local_session_secret_v1', '');
  if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
    SESSION_SECRET = crypto.randomBytes(32).toString('hex');
    storage.setMeta('local_session_secret_v1', SESSION_SECRET);
  }
}

function signLocalSessionToken(payload) {
  const body = Buffer.from(
    JSON.stringify({ ...payload, exp: Date.now() + SESSION_TTL_SECONDS * 1000 }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyLocalSessionToken(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const raw = String(req?.headers?.cookie || '');
  const map = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) map[k] = decodeURIComponent(v);
  }
  return map;
}

function buildSessionCookieHeader(sessionPayload) {
  const token = signLocalSessionToken(sessionPayload);
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`;
}

function buildClearSessionCookieHeader() {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function decodeFirebaseJwtUnsafe(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
    const expMs = Number(payload?.exp || 0) * 1000;
    if (
      payload?.aud !== EXPECTED_FIREBASE_PROJECT ||
      payload?.iss !== EXPECTED_FIREBASE_ISSUER ||
      !payload?.sub ||
      expMs <= Date.now()
    ) {
      return null;
    }
    return {
      uid: String(payload.sub),
      email: String(payload.email || '').trim().toLowerCase(),
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

// Real-time Server-Sent Events (SSE) clients on the local shop Wi-Fi
const sseClients = new Set();
function broadcastLanEvent(event) {
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

const cloudSync = createCloudSync({
  storage,
  firebaseConfig,
  onBroadcast: broadcastLanEvent,
});

// Background Delta Sync timer (runs automatically every 2 min, or faster when local outbox has pending edits)
let lastAutoSyncTriggerAt = 0;
setInterval(() => {
  const stats = storage.getStats();
  if (stats.pendingSync > 0 || Date.now() - lastAutoSyncTriggerAt >= SYNC_INTERVAL_MS) {
    lastAutoSyncTriggerAt = Date.now();
    void cloudSync.runDeltaSync();
  }
}, 30000);

// Initial internet connectivity probe
void cloudSync.checkInternetOnline();

function renderLocalStatusPage(stats, lanUrls, onlineInfo) {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>حالة السيرفر المحلي — مركز التقنية الحديثة</title>
  <style>
    body { font-family: Tahoma, Arial, sans-serif; background: #f1f5f9; color: #0f172a; margin: 0; padding: 24px; }
    .card { max-width: 720px; margin: 0 auto; background: #fff; border-radius: 16px; padding: 24px; box-shadow: 0 8px 30px rgba(15,23,42,.08); }
    h1 { margin: 0 0 8px; font-size: 20px; color: #0369a1; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin: 16px 0; }
    .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px; }
    .label { font-size: 12px; color: #64748b; }
    .val { font-size: 18px; font-weight: bold; margin-top: 4px; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: bold; }
    .ok { background: #dcfce7; color: #166534; }
    .warn { background: #fef3c7; color: #92400e; }
    code { background: #e2e8f0; padding: 3px 8px; border-radius: 6px; direction: ltr; display: inline-block; }
    a.btn { display: inline-block; margin-top: 12px; background: #0284c7; color: #fff; text-decoration: none; padding: 10px 18px; border-radius: 10px; font-weight: bold; font-size: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>السيرفر المحلي — مركز التقنية الحديثة (صلالة)</h1>
    <span class="badge ${onlineInfo.online ? 'ok' : 'warn'}">${onlineInfo.online ? 'الإنترنت متصل — المزامنة السحابية جاهزة' : 'وضع العمل المحلي (بدون إنترنت)'}</span>
    <div class="grid">
      <div class="box"><div class="label">محرك قاعدة البيانات</div><div class="val" style="font-size:14px">${stats.engine}</div></div>
      <div class="box"><div class="label">السجلات المحفوظة محلياً</div><div class="val">${stats.totalDocs}</div></div>
      <div class="box"><div class="label">تغييرات بانتظار المزامنة</div><div class="val">${stats.pendingSync}</div></div>
      <div class="box"><div class="label">تعارضات تحتاج مراجعة</div><div class="val">${stats.unresolvedConflicts}</div></div>
    </div>
    <p><strong>روابط الدخول من هواتف وأجهزة المحل (نفس الواي فاي):</strong></p>
    <p>${lanUrls.map((u) => `<code>${u}</code>`).join(' &nbsp; ') || `<code>http://localhost:${PORT}</code>`}</p>
    <a class="btn" href="/">فتح التطبيق الآن</a>
  </div>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  if (req.method === 'OPTIONS') {
    const cors = buildCorsHeaders(req);
    res.writeHead(204, { ...SECURITY_HEADERS, ...cors });
    res.end();
    return;
  }

  // Global rate limit on all /api/ routes
  if (pathname.startsWith('/api/')) {
    const globalRl = checkLocalRateLimit(req, 'api', 300, 60_000);
    if (!globalRl.ok) {
      return sendJson(
        res,
        429,
        { ok: false, code: 'RATE_LIMITED', message: `طلبات كثيرة جداً — أعد المحاولة بعد ${globalRl.retryAfterSec} ثانية.` },
        req,
        { 'Retry-After': String(globalRl.retryAfterSec) },
      );
    }
  }

  try {
    // 1. Local status HTML page (only show detailed internal counts to authenticated sessions!)
    if (pathname === '/local-status' && req.method === 'GET') {
      const cookies = parseCookies(req);
      const authed = Boolean(verifyLocalSessionToken(cookies[SESSION_COOKIE_NAME]));
      if (!authed) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...SECURITY_HEADERS });
        res.end(
          '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>السيرفر المحلي — مركز التقنية الحديثة</title></head><body style="font-family:Tahoma,Arial;padding:32px;background:#f8fafc;color:#0f172a;text-align:center"><h2>السيرفر المحلي يعمل بنجاح (وضع مؤمّن)</h2><p>سجّل الدخول من التطبيق لعرض التفاصيل الإدارية.</p><a href="/" style="display:inline-block;margin-top:12px;background:#0284c7;color:#fff;padding:10px 20px;border-radius:10px;text-decoration:none;font-weight:bold">فتح صفحة تسجيل الدخول</a></body></html>',
        );
        return;
      }
      const html = renderLocalStatusPage(
        storage.getStats(),
        getLanUrls(PORT),
        cloudSync.getOnlineStatus(),
      );
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...SECURITY_HEADERS });
      res.end(html);
      return;
    }

    // 2. Local Server Health & Stats API (public non-sensitive status)
    if (pathname === '/api/local/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        localServer: true,
        port: PORT,
        lanUrls: getLanUrls(PORT),
        online: cloudSync.getOnlineStatus().online,
        hasCloudAuthToken: cloudSync.hasAuthToken(),
        ...storage.getStats(),
      }, req);
    }

    // Helper: hash & verify local credentials (Owner + all Staff users) with scrypt + salt
    const hashLocalPassword = (plain) => {
      const salt = crypto.randomBytes(16).toString('hex');
      const derived = crypto.scryptSync(String(plain), salt, 32).toString('hex');
      return `${salt}:${derived}`;
    };
    const verifyLocalPassword = (plain, stored) => {
      const parts = String(stored || '').split(':');
      if (parts.length !== 2) return false;
      const [salt, expectedHex] = parts;
      const actualBuf = crypto.scryptSync(String(plain), salt, 32);
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
    };
    const readLocalCreds = () => {
      try {
        const raw = storage.getMeta('local_creds_v1', '');
        if (!raw) return {};
        const decrypted = typeof storage.decryptSecret === 'function' ? storage.decryptSecret(raw) : raw;
        const parsed = JSON.parse(decrypted || '{}');
        // Auto-upgrade legacy plaintext credentials to AES-256-GCM at rest
        if (raw && !raw.startsWith('enc:v1:') && typeof storage.encryptSecret === 'function') {
          storage.setMeta('local_creds_v1', storage.encryptSecret(JSON.stringify(parsed)));
        }
        return parsed;
      } catch {
        return {};
      }
    };
    const writeLocalCreds = (creds) => {
      const jsonStr = JSON.stringify(creds);
      const val = typeof storage.encryptSecret === 'function' ? storage.encryptSecret(jsonStr) : jsonStr;
      storage.setMeta('local_creds_v1', val);
    };

    // Resolve authenticated local session (HttpOnly HMAC cookie OR Firebase Bearer JWT)
    const getAuthSession = () => {
      const cookies = parseCookies(req);
      const cookieSess = verifyLocalSessionToken(cookies[SESSION_COOKIE_NAME]);
      if (cookieSess) return cookieSess;

      const authHeader = String(req.headers.authorization || '').trim();
      if (authHeader.startsWith('Bearer ')) {
        const jwt = decodeFirebaseJwtUnsafe(authHeader.slice(7).trim());
        if (jwt) {
          const isOwner = ALLOWED_OWNERS.includes(jwt.email) && jwt.emailVerified;
          const creds = readLocalCreds();
          const saved = creds[jwt.email];
          return {
            uid: jwt.uid,
            email: jwt.email,
            isOwner,
            role: isOwner ? 'admin' : saved?.role || 'staff',
            permissions: isOwner ? null : saved?.permissions || null,
          };
        }
      }
      return null;
    };

    const requireAuth = () => {
      const sess = getAuthSession();
      if (!sess) {
        sendJson(res, 401, { ok: false, code: 'UNAUTHORIZED', message: 'يرجى تسجيل الدخول أولاً.' }, req);
        return null;
      }
      return sess;
    };

    const requireAdmin = () => {
      const sess = requireAuth();
      if (!sess) return null;
      if (!sess.isOwner && sess.role !== 'admin') {
        sendJson(res, 403, { ok: false, code: 'FORBIDDEN', message: 'هذا الإجراء مخصص للمالك أو المدير فقط.' }, req);
        return null;
      }
      return sess;
    };

    // Logout endpoint: revokes HttpOnly local session cookie
    if (pathname === '/api/local/logout' && req.method === 'POST') {
      const cur = getAuthSession();
      storage.logSecurityEvent?.('logout', cur?.email || 'unknown', getReqIp(req), 'user signed out');
      return sendJson(res, 200, { ok: true }, req, {
        'Set-Cookie': buildClearSessionCookieHeader(),
      });
    }

    // Security audit log endpoint (Owner/Admin ONLY)
    if (pathname === '/api/local/security-audit' && req.method === 'GET') {
      if (!requireAdmin()) return;
      const limitN = Number(urlObj.searchParams.get('limit') || 100);
      const events = typeof storage.listSecurityAudit === 'function' ? storage.listSecurityAudit(limitN) : [];
      return sendJson(res, 200, { ok: true, events }, req);
    }

    // 2b. Save/sync Owner or Staff password hash + profile/permissions (strictly authenticated!)
    if (
      (pathname === '/api/local/save-owner-password' || pathname === '/api/local/save-local-credential') &&
      req.method === 'POST'
    ) {
      const sess = requireAuth();
      if (!sess) return;
      const body = await readJsonBody(req);
      const rawEmail = String(body.email || '').trim().toLowerCase();
      const rawUsername = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!rawEmail || password.length < 6) {
        return sendJson(res, 400, { ok: false, message: 'بيانات غير صالحة.' }, req);
      }
      // Only Owner/Admin can update arbitrary credentials; regular users may only sync their own email
      if (!sess.isOwner && sess.role !== 'admin' && sess.email !== rawEmail) {
        return sendJson(res, 403, { ok: false, message: 'غير مصرح بتعديل بيانات مستخدم آخر.' }, req);
      }
      const isOwnerAcc = ALLOWED_OWNERS.includes(rawEmail);
      const creds = readLocalCreds();
      creds[rawEmail] = {
        uid: String(body.uid || (isOwnerAcc ? 'local-owner' : `local-${rawUsername || rawEmail}`)),
        email: rawEmail,
        username: rawUsername || rawEmail.split('@')[0],
        displayName: sanitizeTextVal(String(body.displayName || (isOwnerAcc ? 'مالك المركز' : rawUsername || rawEmail))).slice(0, 100),
        role: isOwnerAcc ? 'admin' : String(body.role || 'sales'),
        permissions: body.permissions || null,
        granularPermissions: body.granularPermissions || null,
        passHash: hashLocalPassword(password),
        updatedAt: Date.now(),
      };
      writeLocalCreds(creds);
      if (isOwnerAcc) {
        storage.setMeta('owner_local_email', rawEmail);
        storage.setMeta('owner_local_pass_hash', creds[rawEmail].passHash);
      }
      return sendJson(res, 200, { ok: true }, req);
    }

    // 2c. Strict Password-Protected Offline Local Login (5 failed attempts -> 15 min lockout per IP & account!)
    if (pathname === '/api/local/offline-login' && req.method === 'POST') {
      const reqIp = getReqIp(req);
      const loginRl = checkLocalRateLimit(req, 'offline-login', 5, 15 * 60_000);
      if (!loginRl.ok) {
        storage.logSecurityEvent?.('login_lockout', 'ip_blocked', reqIp, `retryAfter=${loginRl.retryAfterSec}s`);
        return sendJson(
          res,
          429,
          {
            ok: false,
            code: 'LOGIN_RATE_LIMITED',
            message: `تم تعليق محاولات الدخول مؤقتاً للحماية — يرجى الانتظار ${loginRl.retryAfterSec} ثانية.`,
          },
          req,
          { 'Retry-After': String(loginRl.retryAfterSec) },
        );
      }

      const body = await readJsonBody(req);
      const rawInput = String(body.email || '').trim().toLowerCase();
      const portal = String(body.portal || 'owner');
      const password = String(body.password || '');

      if (!rawInput || password.length < 6) {
        return sendJson(res, 400, {
          ok: false,
          message: 'بيانات الدخول غير صحيحة.',
        }, req);
      }

      // Per-account brute-force bucket (prevents distributed guessing against one account)
      const acctRl = checkLocalRateLimit(
        { headers: { 'x-forwarded-for': `acct:${rawInput}` } },
        'offline-login-acct',
        5,
        15 * 60_000,
      );
      if (!acctRl.ok) {
        storage.logSecurityEvent?.('login_lockout', rawInput, reqIp, `account locked ${acctRl.retryAfterSec}s`);
        return sendJson(
          res,
          429,
          {
            ok: false,
            code: 'LOGIN_RATE_LIMITED',
            message: `تم قفل المحاولات لهذا الحساب مؤقتاً — انتظر ${acctRl.retryAfterSec} ثانية.`,
          },
          req,
          { 'Retry-After': String(acctRl.retryAfterSec) },
        );
      }

      const creds = readLocalCreds();

      // Resolve by email or username
      const matchedEntry =
        creds[rawInput] ||
        Object.values(creds).find(
          (c) =>
            c &&
            (c.email === rawInput ||
              c.username === rawInput ||
              `${c.username}@mtc-salalah.com` === rawInput),
        );

      if (portal === 'owner') {
        if (!ALLOWED_OWNERS.includes(rawInput)) {
          storage.logSecurityEvent?.('login_failed', rawInput, reqIp, 'owner portal unauthorized email');
          return sendJson(res, 401, { ok: false, message: 'بيانات الدخول غير صحيحة.' }, req);
        }
        const savedHash = matchedEntry?.passHash || storage.getMeta('owner_local_pass_hash', '');
        if (!savedHash) {
          storage.logSecurityEvent?.('login_failed', rawInput, reqIp, 'no local owner password synced yet');
          return sendJson(res, 401, {
            ok: false,
            message: 'يرجى تسجيل الدخول مرة واحدة أثناء اتصال الإنترنت لتفعيل وتشفير كلمة المرور محلياً.',
          }, req);
        }
        if (!verifyLocalPassword(password, savedHash)) {
          storage.logSecurityEvent?.('login_failed', rawInput, reqIp, 'wrong owner password');
          return sendJson(res, 401, { ok: false, message: 'بيانات الدخول غير صحيحة.' }, req);
        }
        const sessionObj = {
          uid: matchedEntry?.uid || 'local-owner',
          email: rawInput,
          displayName: matchedEntry?.displayName || 'مالك المركز (وضع محلي)',
          role: 'admin',
          emailVerified: true,
          isOwner: true,
        };
        storage.logSecurityEvent?.('login_success', rawInput, reqIp, 'owner local login');
        return sendJson(res, 200, { ok: true, localSession: sessionObj }, req, {
          'Set-Cookie': buildSessionCookieHeader(sessionObj),
        });
      }

      // Staff offline login: strictly verified against encrypted synced staff credentials + permissions
      if (!matchedEntry || !verifyLocalPassword(password, matchedEntry.passHash)) {
        storage.logSecurityEvent?.('login_failed', rawInput, reqIp, 'staff login failed');
        return sendJson(res, 401, { ok: false, message: 'بيانات الدخول غير صحيحة.' }, req);
      }
      const staffSessionObj = {
        uid: matchedEntry.uid,
        email: matchedEntry.email,
        displayName: matchedEntry.displayName,
        role: matchedEntry.role || 'sales',
        emailVerified: true,
        isOwner: false,
        permissions: matchedEntry.permissions || null,
        granularPermissions: matchedEntry.granularPermissions || null,
      };
      storage.logSecurityEvent?.('login_success', matchedEntry.email, reqIp, `staff role=${staffSessionObj.role}`);
      return sendJson(res, 200, { ok: true, localSession: staffSessionObj }, req, {
        'Set-Cookie': buildSessionCookieHeader(staffSessionObj),
      });
    }

    // 2c. Fast Bootstrap of all locally stored collections (Auth-protected + Per-User Isolation!)
    if (pathname === '/api/local/bootstrap' && req.method === 'GET') {
      const sess = requireAuth();
      if (!sess) return;
      const isFullStaffOrAdmin = Boolean(sess.isOwner || sess.role === 'admin' || sess.role === 'manager' || sess.role === 'sales' || sess.role === 'technician');
      const cols = isFullStaffOrAdmin
        ? [
            'products',
            'store_categories',
            'invoices',
            'quotations',
            'maintenance',
            'orders',
            'customers_ledger',
            'suppliers',
            'purchases',
            'expenses',
            'customer_receipts',
            'returns_ledger',
            'treasury_transfers',
            'technicians',
            'shortages',
            'feedback',
          ]
        : ['products', 'store_categories', 'maintenance', 'orders'];
      const collections = {};
      for (const c of cols) {
        const list = storage.listCollection(c);
        // Enforce strict per-user data isolation for non-staff customer accounts
        if (!isFullStaffOrAdmin && (c === 'maintenance' || c === 'orders')) {
          collections[c] = list.filter((item) => item && item.ownerId === sess.uid);
        } else {
          collections[c] = list;
        }
      }
      return sendJson(res, 200, { ok: true, collections, stats: storage.getStats() }, req);
    }

    // 2d. Staged Sahl Products Import queue (Owner/Admin ONLY)
    if (pathname === '/api/local/pending-import' && req.method === 'GET') {
      if (!requireAdmin()) return;
      const pendingPath = path.join(DATA_DIR, 'pending-sahl-products-import.json');
      if (!fs.existsSync(pendingPath)) {
        return sendJson(res, 200, { ok: true, pending: null }, req);
      }
      try {
        const parsed = JSON.parse(fs.readFileSync(pendingPath, 'utf8'));
        return sendJson(res, 200, { ok: true, pending: parsed }, req);
      } catch (err) {
        return sendJson(res, 500, { ok: false, message: String(err) }, req);
      }
    }

    if (pathname === '/api/local/pending-import/done' && req.method === 'POST') {
      if (!requireAdmin()) return;
      const pendingPath = path.join(DATA_DIR, 'pending-sahl-products-import.json');
      try {
        if (fs.existsSync(pendingPath)) fs.unlinkSync(pendingPath);
      } catch {
        // ignore
      }
      return sendJson(res, 200, { ok: true }, req);
    }

    // 2e. Staged Deduplication Merge queue (Owner/Admin ONLY)
    if (pathname === '/api/local/pending-dedup' && req.method === 'GET') {
      if (!requireAdmin()) return;
      const dedupPath = path.join(DATA_DIR, 'pending-dedup-merge.json');
      if (!fs.existsSync(dedupPath)) {
        return sendJson(res, 200, { ok: true, pending: null }, req);
      }
      try {
        const parsed = JSON.parse(fs.readFileSync(dedupPath, 'utf8'));
        return sendJson(res, 200, { ok: true, pending: parsed }, req);
      } catch (err) {
        return sendJson(res, 500, { ok: false, message: String(err) }, req);
      }
    }

    if (pathname === '/api/local/pending-dedup/done' && req.method === 'POST') {
      if (!requireAdmin()) return;
      const dedupPath = path.join(DATA_DIR, 'pending-dedup-merge.json');
      try {
        if (fs.existsSync(dedupPath)) fs.unlinkSync(dedupPath);
      } catch {
        // ignore
      }
      return sendJson(res, 200, { ok: true }, req);
    }

    // 3. Receive & verify Firebase Auth ID token -> issues signed HttpOnly local session cookie + powers Delta Sync
    if (pathname === '/api/local/auth-token' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const token = String(body.token || '').trim();
      const jwt = decodeFirebaseJwtUnsafe(token);
      if (!jwt) {
        return sendJson(res, 401, { ok: false, message: 'رمز الجلسة غير صالح أو منتهي.' }, req);
      }
      cloudSync.setAuthToken(token);
      const isOwner = ALLOWED_OWNERS.includes(jwt.email) && jwt.emailVerified;
      const creds = readLocalCreds();
      const saved = creds[jwt.email];
      const sessPayload = {
        uid: jwt.uid,
        email: jwt.email,
        isOwner,
        role: isOwner ? 'admin' : saved?.role || 'staff',
        permissions: isOwner ? null : saved?.permissions || null,
      };
      const stats = storage.getStats();
      if (stats.pendingSync > 0 || Date.now() - lastAutoSyncTriggerAt > 60000) {
        lastAutoSyncTriggerAt = Date.now();
        void cloudSync.runDeltaSync();
      }
      return sendJson(
        res,
        200,
        { ok: true, hasCloudAuthToken: cloudSync.hasAuthToken() },
        req,
        { 'Set-Cookie': buildSessionCookieHeader(sessPayload) },
      );
    }

    // 4. Trigger immediate Delta Sync (Authenticated staff/admin only)
    if (pathname === '/api/local/sync-now' && req.method === 'POST') {
      if (!requireAuth()) return;
      const body = await readJsonBody(req);
      const authHeader = String(req.headers.authorization || '');
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      lastAutoSyncTriggerAt = Date.now();
      const result = await cloudSync.runDeltaSync(String(body.token || bearer || ''));
      return sendJson(res, 200, { ...result, stats: storage.getStats() }, req);
    }

    // 4b. Direct Live Mirror from Authenticated Browser -> Local SQLite (Authenticated staff/admin only)
    if (pathname === '/api/local/mirror-from-app' && req.method === 'POST') {
      const sess = requireAuth();
      if (!sess) return;
      if (sess.role === 'customer') {
        return sendJson(res, 403, { ok: false, message: 'غير مصرح للعميل بالمزامنة الكاملة.' }, req);
      }
      const body = await readJsonBody(req);
      const collections = body.collections && typeof body.collections === 'object' ? body.collections : {};
      const partialSet = new Set(Array.isArray(body.partialCollections) ? body.partialCollections : []);
      let upsertedTotal = 0;
      let deletedTotal = 0;
      let unchangedTotal = 0;
      let collectionsProcessed = 0;
      const now = Date.now();
      for (const [col, items] of Object.entries(collections)) {
        if (!Array.isArray(items) || !ALLOWED_COLLECTIONS.has(col)) continue;
        collectionsProcessed += 1;
        const r = storage.mirrorCollection(
          col,
          items,
          now,
          'firebase_live_mirror',
          !partialSet.has(col),
        );
        upsertedTotal += r.upserted;
        deletedTotal += r.deleted;
        unchangedTotal += r.unchanged;
      }
      if (collectionsProcessed > 0) {
        storage.setMeta('last_cloud_sync_at', String(now));
        storage.setMeta('last_sync_error', '');
      }
      if (upsertedTotal > 0 || deletedTotal > 0) {
        broadcastLanEvent({
          type: 'mirror_complete',
          mirroredCount: upsertedTotal,
          deletedCount: deletedTotal,
          syncedAt: now,
        });
      }
      return sendJson(res, 200, {
        ok: true,
        mirroredCount: upsertedTotal + unchangedTotal,
        upserted: upsertedTotal,
        deleted: deletedTotal,
        unchanged: unchangedTotal,
        stats: storage.getStats(),
      }, req);
    }

    // 5. Real-time LAN SSE stream (Authenticated only, restricted CORS)
    if (pathname === '/api/local/events' && req.method === 'GET') {
      if (!requireAuth()) return;
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        ...SECURITY_HEADERS,
        ...buildCorsHeaders(req),
      });
      res.write(`data: ${JSON.stringify({ type: 'connected', stats: storage.getStats() })}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    // 6. Local Collections CRUD with Allowlist, Auth, Per-User Isolation & XSS Sanitization
    const colMatch = pathname.match(/^\/api\/local\/collections\/([a-z0-9_-]+)(?:\/([^/]+))?$/i);
    if (colMatch) {
      const collection = decodeURIComponent(colMatch[1]);
      const docId = colMatch[2] ? decodeURIComponent(colMatch[2]) : '';

      if (!ALLOWED_COLLECTIONS.has(collection)) {
        return sendJson(res, 400, { ok: false, message: 'مجموعة بيانات غير مسموحة.' }, req);
      }

      // UI column preferences are non-sensitive layout metadata; all business collections require auth!
      const isUiPrefs = collection === 'ui_prefs';
      const sess = isUiPrefs ? getAuthSession() : requireAuth();
      if (!isUiPrefs && !sess) return;

      // Block direct reads/writes to sensitive system tables by non-admins
      if (['users', 'admins', 'staff_invites'].includes(collection) && !(sess?.isOwner || sess?.role === 'admin')) {
        return sendJson(res, 403, { ok: false, message: 'غير مصرح بالوصول إلى جدول المستخدمين.' }, req);
      }

      const isCustomerOnly = Boolean(sess && sess.role === 'customer' && !sess.isOwner);
      if (isCustomerOnly && !['products', 'store_categories', 'orders', 'maintenance', 'ui_prefs'].includes(collection)) {
        return sendJson(res, 403, { ok: false, message: 'غير مصرح بالوصول لهذه البيانات.' }, req);
      }

      if (req.method === 'GET' && !docId) {
        let items = storage.listCollection(collection);
        if (isCustomerOnly && (collection === 'orders' || collection === 'maintenance')) {
          items = items.filter((it) => it && it.ownerId === sess.uid);
        }
        return sendJson(res, 200, { ok: true, items }, req);
      }
      if (req.method === 'GET' && docId) {
        const item = storage.getDocument(collection, docId);
        if (isCustomerOnly && (collection === 'orders' || collection === 'maintenance') && item && item.ownerId !== sess.uid) {
          return sendJson(res, 403, { ok: false, message: 'غير مصرح بعرض بيانات مستخدم آخر.' }, req);
        }
        return sendJson(res, 200, { ok: true, item }, req);
      }
      if ((req.method === 'POST' || req.method === 'PATCH') && docId) {
        const body = await readJsonBody(req);
        const cleanData = sanitizeDeep(body.data || body);
        if (isCustomerOnly && (collection === 'orders' || collection === 'maintenance')) {
          cleanData.ownerId = sess.uid;
        }
        const saved = storage.upsertDocument({
          collection,
          id: docId,
          data: cleanData,
          actor: String(sess?.email || body.actor || 'lan_staff'),
          baseVersion: typeof body.baseVersion === 'number' ? body.baseVersion : null,
          timestamp: Date.now(),
          queueForCloud: !isUiPrefs,
        });
        broadcastLanEvent({ type: 'doc_updated', collection, id: docId, version: saved.version });
        return sendJson(res, 200, { ok: true, ...saved }, req);
      }
      if (req.method === 'DELETE' && docId) {
        if (isCustomerOnly) {
          return sendJson(res, 403, { ok: false, message: 'غير مصرح بحذف السجلات.' }, req);
        }
        storage.upsertDocument({
          collection,
          id: docId,
          data: {},
          actor: String(sess?.email || 'lan_staff'),
          timestamp: Date.now(),
          queueForCloud: !isUiPrefs,
          deleted: true,
        });
        broadcastLanEvent({ type: 'doc_deleted', collection, id: docId });
        return sendJson(res, 200, { ok: true }, req);
      }
    }

    // 7. Conflict-free additive Stock Delta endpoint (Authenticated staff/admin only)
    if (pathname === '/api/local/stock-delta' && req.method === 'POST') {
      const sess = requireAuth();
      if (!sess) return;
      if (sess.role === 'customer') {
        return sendJson(res, 403, { ok: false, message: 'غير مصرح بتعديل المخزون.' }, req);
      }
      const body = await readJsonBody(req);
      const resDelta = storage.applyStockDelta({
        opId: String(body.opId || `stk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
        productId: String(body.productId || ''),
        delta: Number(body.delta) || 0,
        reason: sanitizeTextVal(String(body.reason || '')),
        refCode: sanitizeTextVal(String(body.refCode || '')),
        actor: String(sess.email || body.actor || 'lan_staff'),
      });
      broadcastLanEvent({ type: 'stock_delta', productId: body.productId, nextQty: resDelta.nextQty });
      return sendJson(res, 200, { ok: true, ...resDelta }, req);
    }

    // 8. Owner Conflicts Viewer & 1-Click Resolution (Owner/Admin ONLY)
    if (pathname === '/api/local/conflicts' && req.method === 'GET') {
      if (!requireAdmin()) return;
      const includeAll = urlObj.searchParams.get('all') === '1';
      return sendJson(res, 200, { ok: true, conflicts: storage.listConflicts(includeAll) }, req);
    }
    const resolveMatch = pathname.match(/^\/api\/local\/conflicts\/([^/]+)\/resolve$/);
    if (resolveMatch && req.method === 'POST') {
      if (!requireAdmin()) return;
      const body = await readJsonBody(req);
      const ok = storage.resolveConflict(decodeURIComponent(resolveMatch[1]), String(body.choice || 'keep_current'));
      return sendJson(res, ok ? 200 : 404, { ok }, req);
    }

    // 9. Instant Local Snapshot Backup (Owner/Admin ONLY)
    if (pathname === '/api/local/snapshot' && req.method === 'POST') {
      if (!requireAdmin()) return;
      const snap = storage.exportSnapshot();
      return sendJson(res, 200, {
        ok: true,
        filePath: snap.filePath,
        exportedAt: snap.snapshot.exportedAt,
      }, req);
    }

    // 10. Proxy AI endpoints (/api/voice-command & /api/scan-document) — Authenticated + Rate-Limited!
    if (pathname === '/api/voice-command' && req.method === 'POST') {
      const aiRl = checkLocalRateLimit(req, 'ai-voice', 30, 60_000);
      if (!aiRl.ok) {
        return sendJson(
          res,
          429,
          { ok: false, code: 'RATE_LIMITED', message: `طلبات كثيرة — انتظر ${aiRl.retryAfterSec} ثانية.` },
          req,
          { 'Retry-After': String(aiRl.retryAfterSec) },
        );
      }
      if (!requireAuth()) return;
      const body = await readJsonBody(req);
      const online = await cloudSync.checkInternetOnline();
      const clientAuth = String(req.headers.authorization || '').trim();
      const upstreamAuth = clientAuth || (cloudSync.getAuthToken() ? `Bearer ${cloudSync.getAuthToken()}` : '');
      if (online && upstreamAuth) {
        try {
          const upstream = await fetch('https://modern-pied-tau.vercel.app/api/voice-command', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: upstreamAuth,
            },
            body: JSON.stringify(body),
          });
          const text = await upstream.text();
          res.writeHead(upstream.status, {
            'Content-Type': 'application/json; charset=utf-8',
            ...SECURITY_HEADERS,
            ...buildCorsHeaders(req),
          });
          res.end(text);
          return;
        } catch {
          // Fall through to offline parser
        }
      }
      // Offline Local Arabic Command Parser (works 100% without internet for text/dictated commands!)
      const txt = String(body.textCommand || '').trim();
      if (!txt) {
        return sendJson(res, 503, {
          ok: false,
          code: 'OFFLINE_VOICE_TEXT',
          message: 'الإنترنت غير متصل — اكتب الأمر في خانة الإملاء أسفل نافذة الصوت وسينفذه السيرفر محلياً فوراً بدون إنترنت!',
        });
      }
      const norm = txt.toLowerCase();
      let targetTab = 'sales';
      let intent = 'navigate';
      if (/(صيان|تيكت|تذكر|كرت)/.test(norm)) { targetTab = 'tickets'; intent = /(ل|عطل|شاش|بطار|طابع|لابتوب|رقم)/.test(norm) ? 'ticket' : 'navigate'; }
      else if (/(عرض\s*سعر|عروض)/.test(norm)) { targetTab = 'quotations'; intent = /(كاميرا|لابتوب|ماوس|شرك|ل)/.test(norm) ? 'quotation' : 'navigate'; }
      else if (/(مشتري|شراء)/.test(norm)) { targetTab = 'purchases'; intent = 'navigate'; }
      else if (/(مصروف|صرف|كهرب|ايجار|إيجار|راتب)/.test(norm)) { targetTab = 'payment_voucher'; intent = /\d/.test(norm) ? 'expense' : 'navigate'; }
      else if (/(قبض|تحصيل)/.test(norm)) { targetTab = 'receipt_voucher'; }
      else if (/(خزين|صندوق|بنك)/.test(norm)) { targetTab = 'treasury'; }
      else if (/(جرد)/.test(norm)) { targetTab = 'stocktake'; }
      else if (/(بضاع|اصناف|أصناف|مخزن)/.test(norm)) { targetTab = 'products'; }
      else if (/(عملا|عميل)/.test(norm)) { targetTab = 'customers_dir'; }
      else if (/(مورد)/.test(norm)) { targetTab = 'suppliers_dir'; }
      else if (/(تقرير|تقارير|ارباح|أرباح)/.test(norm)) { targetTab = 'reports'; }
      else if (/(يومي)/.test(norm)) { targetTab = 'daily_report'; }
      else if (/(فني)/.test(norm)) { targetTab = 'technicians'; }
      else if (/(نواقص)/.test(norm)) { targetTab = 'shortages'; }
      else if (/(مبيع|فاتور|بيع|لابتوب|ماوس|كاميرا)/.test(norm)) { targetTab = 'sales'; intent = /(لابتوب|ماوس|كاميرا|حبر|طابع|شاحن)/.test(norm) ? 'sales' : 'navigate'; }

      const nums = txt.match(/\d+(?:\.\d+)?/g) || [];
      const phoneMatch = txt.match(/\b\d{7,12}\b/);
      const payload = { transcript: txt, intent, targetTab, summaryAr: `تنفيذ محلي أوفلاين: ${txt.slice(0, 60)}` };
      if (intent === 'sales' || intent === 'quotation') {
        const qtyNum = Number((txt.match(/(\d+)\s*(?:كاميرا|لابتوب|ماوس|طابع|حبر)/) || [])[1]) || 1;
        payload[intent] = {
          transcript: txt,
          customerName: 'عميل نقدي',
          paymentChoice: 'cash',
          items: [{ name: txt, qty: qtyNum, unitPrice: 0 }],
        };
      } else if (intent === 'expense') {
        payload.expense = {
          transcript: txt,
          title: txt.slice(0, 80),
          category: 'مصروفات أخرى',
          amount: Number(nums[0]) || 0,
          paymentAccount: 'cash',
        };
      } else if (intent === 'ticket') {
        payload.ticket = {
          transcript: txt,
          customerName: 'عميل',
          customerPhone: phoneMatch ? phoneMatch[0] : '',
          deviceType: /طابع/.test(norm) ? 'طابعة' : /كاميرا/.test(norm) ? 'كاميرا' : 'لابتوب',
          deviceBrand: '',
          issueSummary: txt,
          quoteAmount: 0,
          serviceMode: 'in_shop',
        };
      }
      return sendJson(res, 200, { ok: true, mode: body.mode || 'global', data: payload });
    }

    if (pathname === '/api/scan-document' && req.method === 'POST') {
      const scanRl = checkLocalRateLimit(req, 'ai-scan', 25, 60_000);
      if (!scanRl.ok) {
        return sendJson(
          res,
          429,
          { ok: false, code: 'RATE_LIMITED', message: `طلبات مسح كثيرة — انتظر ${scanRl.retryAfterSec} ثانية.` },
          req,
          { 'Retry-After': String(scanRl.retryAfterSec) },
        );
      }
      if (!requireAuth()) return;
      const body = await readJsonBody(req);
      const online = await cloudSync.checkInternetOnline();
      if (!online) {
        return sendJson(res, 503, {
          ok: false,
          code: 'OFFLINE_AI',
          message: 'الإنترنت غير متصل حالياً — قراءة الفواتير بالذكاء الاصطناعي تحتاج إنترنت، ويمكنك تسجيل الفاتورة يدوياً وحفظها محلياً الآن.',
        }, req);
      }
      const clientAuth = String(req.headers.authorization || '').trim();
      const upstreamAuth = clientAuth || (cloudSync.getAuthToken() ? `Bearer ${cloudSync.getAuthToken()}` : '');
      if (!upstreamAuth) {
        return sendJson(res, 401, {
          ok: false,
          code: 'CLOUD_AUTH_REQUIRED',
          message: 'يرجى تسجيل الدخول بحساب السحابة (البريد/Google) لتفعيل قراءة الفواتير بالكاميرا.',
        }, req);
      }
      try {
        const upstream = await fetch('https://modern-pied-tau.vercel.app/api/scan-document', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: upstreamAuth,
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(45000),
        });
        const text = await upstream.text();
        res.writeHead(upstream.status, {
          'Content-Type': 'application/json; charset=utf-8',
          ...SECURITY_HEADERS,
          ...buildCorsHeaders(req),
        });
        res.end(text);
        return;
      } catch (err) {
        return sendJson(res, 502, {
          ok: false,
          code: 'UPSTREAM_ERROR',
          message: 'تعذّر الاتصال بخدمة تحليل الفواتير السحابية مؤقتاً — أعد المحاولة بعد ثوانٍ.',
        }, req);
      }
    }

    // 11. Serve built production frontend (dist/) over Local Wi-Fi (works 100% offline!)
    if (!fs.existsSync(DIST_DIR)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(
        '<html dir="rtl"><body style="font-family:Tahoma;padding:30px"><h2>لم يتم بناء الواجهة (dist) بعد</h2><p>شغّل ملف <code>start-local-server.bat</code> وسيقوم ببناء الواجهة تلقائياً.</p><p><a href="/local-status">عرض حالة السيرفر المحلي</a></p></body></html>',
      );
      return;
    }

    const safeRel = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
    let filePath = path.join(DIST_DIR, safeRel === '/' || safeRel === '\\' ? 'index.html' : safeRel);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(DIST_DIR, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    const stat = fs.statSync(filePath);
    const cacheKey = `${filePath}:${stat.mtimeMs}`;
    let entry = staticAssetCache.get(cacheKey);
    if (!entry) {
      // Prevent unbounded memory growth across rebuilds
      if (staticAssetCache.size > 120) staticAssetCache.clear();
      const raw = fs.readFileSync(filePath);
      const gz =
        COMPRESSIBLE_EXTS.has(ext) && raw.length > 1024 ? zlib.gzipSync(raw, { level: 6 }) : null;
      entry = { raw, gz };
      staticAssetCache.set(cacheKey, entry);
    }
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    const cacheControl = ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable';
    if (entry.gz && acceptEnc.includes('gzip')) {
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Content-Encoding': 'gzip',
        'Content-Length': entry.gz.length,
        'Cache-Control': cacheControl,
        Vary: 'Accept-Encoding',
        ...SECURITY_HEADERS,
      });
      res.end(entry.gz);
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': entry.raw.length,
      'Cache-Control': cacheControl,
      ...SECURITY_HEADERS,
    });
    res.end(entry.raw);
  } catch (err) {
    console.error('[MTC Local Server Error]', err);
    sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Server error' });
  }
});

server.listen(PORT, () => {
  const lanUrls = getLanUrls(PORT);
  console.log('');
  console.log('===============================================================');
  console.log('  MTC SALALAH - LOCAL LAN SERVER (OFFLINE-READY + DELTA SYNC)');
  console.log('===============================================================');
  console.log(`  Database Engine : ${storage.engineName}`);
  console.log(`  Database File   : ${storage.dbPath}`);
  console.log(`  Local PC URL    : http://localhost:${PORT}`);
  if (lanUrls.length > 0) {
    console.log('  Shop Wi-Fi URLs (open on phones & cashier PCs):');
    for (const u of lanUrls) console.log(`    -> ${u}`);
  }
  console.log(`  Status Page     : http://localhost:${PORT}/local-status`);
  console.log('===============================================================');
  console.log('');
});
