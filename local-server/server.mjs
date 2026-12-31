import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createLocalStorage } from './storage.mjs';
import { createCloudSync } from './cloudSync.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DATA_DIR = path.join(__dirname, 'data');

const PORT = Number(process.env.MTC_LOCAL_PORT || 3000);
const SYNC_INTERVAL_MS = Number(process.env.MTC_SYNC_INTERVAL_MS || 30000);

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

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 15 * 1024 * 1024) {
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

// Background Delta Sync timer (runs automatically whenever internet is back)
setInterval(() => {
  void cloudSync.runDeltaSync();
}, SYNC_INTERVAL_MS);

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

    // 3. Receive fresh Firebase Auth ID token from Owner/Admin browser to power background Delta Sync
    if (pathname === '/api/local/auth-token' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (body.token) {
        cloudSync.setAuthToken(String(body.token));
        // Trigger immediate background delta sync when token arrives
        void cloudSync.runDeltaSync();
      }
      return sendJson(res, 200, { ok: true, hasCloudAuthToken: cloudSync.hasAuthToken() });
    }

    // 4. Trigger immediate Delta Sync (only new/changed records!)
    if (pathname === '/api/local/sync-now' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const authHeader = String(req.headers.authorization || '');
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const result = await cloudSync.runDeltaSync(String(body.token || bearer || ''));
      return sendJson(res, 200, { ...result, stats: storage.getStats() });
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

    // 10. Proxy AI endpoints (/api/voice-command & /api/scan-document) to live Vercel when online
    if ((pathname === '/api/voice-command' || pathname === '/api/scan-document') && req.method === 'POST') {
      const body = await readJsonBody(req);
      const online = await cloudSync.checkInternetOnline();
      if (!online) {
        return sendJson(res, 503, {
          ok: false,
          code: 'OFFLINE_AI',
          message: 'الإنترنت غير متصل حالياً — ميزة الذكاء الاصطناعي تحتاج إنترنت، ويمكنك التسجيل يدوياً ومحلياً بشكل طبيعي.',
        });
      }
      const cloudUrl = `https://modern-pied-tau.vercel.app${pathname}`;
      const upstream = await fetch(cloudUrl, {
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
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error('[MTC Local Server Error]', err);
    sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : 'Server error' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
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
