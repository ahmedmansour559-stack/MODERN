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

function sendJson(res, status, data, req = null) {
  const rawBuf = Buffer.from(JSON.stringify(data), 'utf8');
  const acceptEnc = String(req?.headers?.['accept-encoding'] || '');
  const baseHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
  if (rawBuf.length > 2048 && acceptEnc.includes('gzip')) {
    const gz = zlib.gzipSync(rawBuf, { level: 1 });
    res.writeHead(status, { ...baseHeaders, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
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
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.end();
    return;
  }

  try {
    // 1. Local status HTML page
    if (pathname === '/local-status' && req.method === 'GET') {
      const html = renderLocalStatusPage(
        storage.getStats(),
        getLanUrls(PORT),
        cloudSync.getOnlineStatus(),
      );
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }

    // 2. Local Server Health & Stats API
    if (pathname === '/api/local/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        localServer: true,
        port: PORT,
        lanUrls: getLanUrls(PORT),
        online: cloudSync.getOnlineStatus().online,
        hasCloudAuthToken: cloudSync.hasAuthToken(),
        ...storage.getStats(),
      });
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
        return JSON.parse(storage.getMeta('local_creds_v1', '{}') || '{}');
      } catch {
        return {};
      }
    };
    const writeLocalCreds = (creds) => {
      storage.setMeta('local_creds_v1', JSON.stringify(creds));
    };

    // 2b. Save/sync Owner or Staff password hash + profile/permissions (called automatically on online login)
    if (
      (pathname === '/api/local/save-owner-password' || pathname === '/api/local/save-local-credential') &&
      req.method === 'POST'
    ) {
      const body = await readJsonBody(req);
      const rawEmail = String(body.email || '').trim().toLowerCase();
      const rawUsername = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!rawEmail || password.length < 6) {
        return sendJson(res, 400, { ok: false, message: 'بيانات غير صالحة.' });
      }
      const allowedOwners = ['ahmedmansour559@gmail.com', 'ghadmush@gmail.com'];
      const isOwnerAcc = allowedOwners.includes(rawEmail);
      const creds = readLocalCreds();
      creds[rawEmail] = {
        uid: String(body.uid || (isOwnerAcc ? 'local-owner' : `local-${rawUsername || rawEmail}`)),
        email: rawEmail,
        username: rawUsername || rawEmail.split('@')[0],
        displayName: String(body.displayName || (isOwnerAcc ? 'مالك المركز' : rawUsername || rawEmail)),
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
      return sendJson(res, 200, { ok: true });
    }

    // 2c. Strict Password-Protected Offline Local Login (Owner + all synced Staff users)
    if (pathname === '/api/local/offline-login' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const rawInput = String(body.email || '').trim().toLowerCase();
      const portal = String(body.portal || 'owner');
      const password = String(body.password || '');

      if (!rawInput || password.length < 6) {
        return sendJson(res, 400, {
          ok: false,
          message: 'يرجى إدخال اسم المستخدم وكلمة المرور (6 أحرف على الأقل).',
        });
      }

      const allowedOwners = ['ahmedmansour559@gmail.com', 'ghadmush@gmail.com'];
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
        if (!allowedOwners.includes(rawInput)) {
          return sendJson(res, 403, { ok: false, message: 'هذا الحساب غير مصرح له كمالك.' });
        }
        const savedHash = matchedEntry?.passHash || storage.getMeta('owner_local_pass_hash', '');
        if (!savedHash) {
          // First-time local offline setup: bind this password strictly so future logins require it
          const newHash = hashLocalPassword(password);
          storage.setMeta('owner_local_email', rawInput);
          storage.setMeta('owner_local_pass_hash', newHash);
          creds[rawInput] = {
            uid: 'local-owner',
            email: rawInput,
            username: rawInput.split('@')[0],
            displayName: 'مالك المركز (وضع محلي)',
            role: 'admin',
            passHash: newHash,
            updatedAt: Date.now(),
          };
          writeLocalCreds(creds);
        } else if (!verifyLocalPassword(password, savedHash)) {
          return sendJson(res, 401, { ok: false, message: 'كلمة مرور المالك غير صحيحة.' });
        }
        return sendJson(res, 200, {
          ok: true,
          localSession: {
            uid: matchedEntry?.uid || 'local-owner',
            email: rawInput,
            displayName: matchedEntry?.displayName || 'مالك المركز (وضع محلي)',
            role: 'admin',
            emailVerified: true,
            isOwner: true,
          },
        });
      }

      // Staff offline login: strictly verified against synced staff credentials + permissions
      if (!matchedEntry) {
        return sendJson(res, 401, {
          ok: false,
          message:
            'لم يتم حفظ بيانات هذا الموظف محلياً بعد — سجّل الدخول به مرة واحدة أثناء اتصال الإنترنت لتفعيل دخوله أوفلاين بنفس الصلاحيات.',
        });
      }
      if (!verifyLocalPassword(password, matchedEntry.passHash)) {
        return sendJson(res, 401, { ok: false, message: 'كلمة مرور المستخدم غير صحيحة.' });
      }
      return sendJson(res, 200, {
        ok: true,
        localSession: {
          uid: matchedEntry.uid,
          email: matchedEntry.email,
          displayName: matchedEntry.displayName,
          role: matchedEntry.role || 'sales',
          emailVerified: true,
          isOwner: false,
          permissions: matchedEntry.permissions || null,
          granularPermissions: matchedEntry.granularPermissions || null,
        },
      });
    }

    // 2c. Fast Bootstrap of all locally stored collections in 1 request
    if (pathname === '/api/local/bootstrap' && req.method === 'GET') {
      const cols = [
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
      ];
      const collections = {};
      for (const c of cols) {
        collections[c] = storage.listCollection(c);
      }
      return sendJson(res, 200, { ok: true, collections, stats: storage.getStats() }, req);
    }

    // 2d. Staged Sahl Products Import queue (consumed once by authenticated Owner session -> Firestore + SQLite)
    if (pathname === '/api/local/pending-import' && req.method === 'GET') {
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
      const pendingPath = path.join(DATA_DIR, 'pending-sahl-products-import.json');
      try {
        if (fs.existsSync(pendingPath)) fs.unlinkSync(pendingPath);
      } catch {
        // ignore
      }
      return sendJson(res, 200, { ok: true }, req);
    }

    // 2e. Staged Deduplication Merge queue (customers + products, consumed once by Owner session)
    if (pathname === '/api/local/pending-dedup' && req.method === 'GET') {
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
      const dedupPath = path.join(DATA_DIR, 'pending-dedup-merge.json');
      try {
        if (fs.existsSync(dedupPath)) fs.unlinkSync(dedupPath);
      } catch {
        // ignore
      }
      return sendJson(res, 200, { ok: true }, req);
    }

    // 3. Receive fresh Firebase Auth ID token from Owner/Admin browser to power background Delta Sync
    if (pathname === '/api/local/auth-token' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (body.token) {
        cloudSync.setAuthToken(String(body.token));
        const stats = storage.getStats();
        // Avoid redundant sync storms on every health check if already synced recently and outbox is empty
        if (stats.pendingSync > 0 || Date.now() - lastAutoSyncTriggerAt > 60000) {
          lastAutoSyncTriggerAt = Date.now();
          void cloudSync.runDeltaSync();
        }
      }
      return sendJson(res, 200, { ok: true, hasCloudAuthToken: cloudSync.hasAuthToken() });
    }

    // 4. Trigger immediate Delta Sync (only new/changed/deleted records!)
    if (pathname === '/api/local/sync-now' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const authHeader = String(req.headers.authorization || '');
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      lastAutoSyncTriggerAt = Date.now();
      const result = await cloudSync.runDeltaSync(String(body.token || bearer || ''));
      return sendJson(res, 200, { ...result, stats: storage.getStats() });
    }

    // 4b. Direct Live Mirror from Authenticated Browser -> Local SQLite (single-transaction, skips unchanged, prunes deleted/cleared!)
    if (pathname === '/api/local/mirror-from-app' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const collections = body.collections && typeof body.collections === 'object' ? body.collections : {};
      const partialSet = new Set(Array.isArray(body.partialCollections) ? body.partialCollections : []);
      let upsertedTotal = 0;
      let deletedTotal = 0;
      let unchangedTotal = 0;
      let collectionsProcessed = 0;
      const now = Date.now();
      for (const [col, items] of Object.entries(collections)) {
        if (!Array.isArray(items)) continue;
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
      });
    }

    // 5. Real-time LAN SSE stream (instant multi-device updates inside the shop even offline!)
    if (pathname === '/api/local/events' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });
      res.write(`data: ${JSON.stringify({ type: 'connected', stats: storage.getStats() })}\n\n`);
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    // 6. Local Collections CRUD with Field-Level Merge & Conflict Logging
    const colMatch = pathname.match(/^\/api\/local\/collections\/([a-z0-9_-]+)(?:\/([^/]+))?$/i);
    if (colMatch) {
      const collection = decodeURIComponent(colMatch[1]);
      const docId = colMatch[2] ? decodeURIComponent(colMatch[2]) : '';

      if (req.method === 'GET' && !docId) {
        return sendJson(res, 200, { ok: true, items: storage.listCollection(collection) });
      }
      if (req.method === 'GET' && docId) {
        return sendJson(res, 200, { ok: true, item: storage.getDocument(collection, docId) });
      }
      if ((req.method === 'POST' || req.method === 'PATCH') && docId) {
        const body = await readJsonBody(req);
        const saved = storage.upsertDocument({
          collection,
          id: docId,
          data: body.data || body,
          actor: String(body.actor || 'lan_staff'),
          baseVersion: typeof body.baseVersion === 'number' ? body.baseVersion : null,
          timestamp: Date.now(),
          queueForCloud: true,
        });
        broadcastLanEvent({ type: 'doc_updated', collection, id: docId, version: saved.version });
        return sendJson(res, 200, { ok: true, ...saved });
      }
      if (req.method === 'DELETE' && docId) {
        storage.upsertDocument({
          collection,
          id: docId,
          data: {},
          actor: 'lan_staff',
          timestamp: Date.now(),
          queueForCloud: true,
          deleted: true,
        });
        broadcastLanEvent({ type: 'doc_deleted', collection, id: docId });
        return sendJson(res, 200, { ok: true });
      }
    }

    // 7. Conflict-free additive Stock Delta endpoint
    if (pathname === '/api/local/stock-delta' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const resDelta = storage.applyStockDelta({
        opId: String(body.opId || `stk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
        productId: String(body.productId || ''),
        delta: Number(body.delta) || 0,
        reason: String(body.reason || ''),
        refCode: String(body.refCode || ''),
        actor: String(body.actor || 'lan_staff'),
      });
      broadcastLanEvent({ type: 'stock_delta', productId: body.productId, nextQty: resDelta.nextQty });
      return sendJson(res, 200, { ok: true, ...resDelta });
    }

    // 8. Owner Conflicts Viewer & 1-Click Resolution
    if (pathname === '/api/local/conflicts' && req.method === 'GET') {
      const includeAll = urlObj.searchParams.get('all') === '1';
      return sendJson(res, 200, { ok: true, conflicts: storage.listConflicts(includeAll) });
    }
    const resolveMatch = pathname.match(/^\/api\/local\/conflicts\/([^/]+)\/resolve$/);
    if (resolveMatch && req.method === 'POST') {
      const body = await readJsonBody(req);
      const ok = storage.resolveConflict(decodeURIComponent(resolveMatch[1]), String(body.choice || 'keep_current'));
      return sendJson(res, ok ? 200 : 404, { ok });
    }

    // 9. Instant Local Snapshot Backup (saves to local-server/data/snapshots/ & returns JSON)
    if (pathname === '/api/local/snapshot' && req.method === 'POST') {
      const snap = storage.exportSnapshot();
      return sendJson(res, 200, {
        ok: true,
        filePath: snap.filePath,
        exportedAt: snap.snapshot.exportedAt,
      });
    }

    // 10. Proxy AI endpoints (/api/voice-command & /api/scan-document) with built-in Offline Voice Fallback
    if (pathname === '/api/voice-command' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const online = await cloudSync.checkInternetOnline();
      if (online) {
        try {
          const upstream = await fetch('https://modern-pied-tau.vercel.app/api/voice-command', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          const text = await upstream.text();
          res.writeHead(upstream.status, {
            'Content-Type': 'application/json; charset=utf-8',
            'Access-Control-Allow-Origin': '*',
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
      const body = await readJsonBody(req);
      const online = await cloudSync.checkInternetOnline();
      if (!online) {
        return sendJson(res, 503, {
          ok: false,
          code: 'OFFLINE_AI',
          message: 'الإنترنت غير متصل حالياً — قراءة الفواتير بالذكاء الاصطناعي تحتاج إنترنت، ويمكنك تسجيل الفاتورة يدوياً وحفظها محلياً الآن.',
        });
      }
      const upstream = await fetch('https://modern-pied-tau.vercel.app/api/scan-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(text);
      return;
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
      });
      res.end(entry.gz);
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': entry.raw.length,
      'Cache-Control': cacheControl,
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
