/**
 * Delta Cloud Sync Worker between MTC Local LAN Server and Google Cloud Firestore.
 * - Zero external dependencies (uses Node built-in `fetch` + Firestore REST API).
 * - Pushes ONLY unsynced local changes from `sync_outbox`.
 * - Pulls ONLY changed cloud documents (`updatedAt > lastCloudPullAt`, or full mirror on first run).
 * - Resolves multi-user conflicts via `storage.upsertDocument` (field-level merge + conflict log).
 */

export const SYNCED_COLLECTIONS = [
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

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val) && Math.abs(val) < 9e15) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(toFirestoreValue) } };
  }
  if (typeof val === 'object') {
    if (typeof val.__mtcTimestamp === 'string') {
      return { timestampValue: val.__mtcTimestamp };
    }
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(fv) {
  if (!fv || typeof fv !== 'object') return null;
  if ('nullValue' in fv) return null;
  if ('booleanValue' in fv) return Boolean(fv.booleanValue);
  if ('integerValue' in fv) return Number(fv.integerValue);
  if ('doubleValue' in fv) return Number(fv.doubleValue);
  if ('stringValue' in fv) return String(fv.stringValue);
  if ('timestampValue' in fv) return String(fv.timestampValue);
  if ('arrayValue' in fv) {
    return Array.isArray(fv.arrayValue?.values)
      ? fv.arrayValue.values.map(fromFirestoreValue)
      : [];
  }
  if ('mapValue' in fv) {
    const out = {};
    const fields = fv.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

function fromFirestoreDoc(docObj) {
  const nameParts = String(docObj.name || '').split('/');
  const id = nameParts[nameParts.length - 1] || '';
  const data = {};
  for (const [k, v] of Object.entries(docObj.fields || {})) {
    data[k] = fromFirestoreValue(v);
  }
  const updateTimeMs = docObj.updateTime ? Date.parse(docObj.updateTime) : Date.now();
  return { id, data, updateTimeMs: Number.isFinite(updateTimeMs) ? updateTimeMs : Date.now() };
}

export function createCloudSync({ storage, firebaseConfig, onBroadcast }) {
  const projectId = firebaseConfig.projectId;
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;

  let activeIdToken = '';
  let tokenUpdatedAt = 0;
  let syncing = false;
  let lastOnlineCheck = { online: false, checkedAt: 0 };

  function setAuthToken(token) {
    if (token && typeof token === 'string' && token.length > 20) {
      activeIdToken = token.trim();
      tokenUpdatedAt = Date.now();
    }
  }

  async function checkInternetOnline() {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 3500);
      const r = await fetch('https://firestore.googleapis.com/', {
        method: 'HEAD',
        signal: controller.signal,
      });
      clearTimeout(t);
      lastOnlineCheck = { online: Boolean(r), checkedAt: Date.now() };
      return true;
    } catch {
      lastOnlineCheck = { online: false, checkedAt: Date.now() };
      return false;
    }
  }

  async function runDeltaSync(overrideToken = '') {
    if (overrideToken) setAuthToken(overrideToken);
    if (syncing) return { ok: false, skipped: true, reason: 'sync_in_progress' };

    const online = await checkInternetOnline();
    if (!online) {
      return { ok: false, offline: true, reason: 'no_internet' };
    }

    if (!activeIdToken) {
      return {
        ok: false,
        needsAuth: true,
        reason: 'waiting_for_owner_browser_token',
      };
    }

    syncing = true;
    let pushed = 0;
    let pulled = 0;
    let conflicts = 0;

    try {
      const headers = {
        Authorization: `Bearer ${activeIdToken}`,
        'Content-Type': 'application/json',
      };

      // 1) PUSH DELTA: Upload ONLY unsynced local changes from sync_outbox
      const pending = storage.getPendingOutbox(120);
      const syncedSeqs = [];

      for (const item of pending) {
        const docUrl = `${baseUrl}/${encodeURIComponent(item.collection)}/${encodeURIComponent(item.docId)}`;
        if (item.opType === 'delete') {
          const resp = await fetch(docUrl, { method: 'DELETE', headers });
          if (resp.ok || resp.status === 404) {
            syncedSeqs.push(item.seq);
            pushed += 1;
          }
        } else {
          // Field-level updateMask so we ONLY overwrite fields changed locally!
          const maskFields =
            Array.isArray(item.changedFields) && item.changedFields.length > 0
              ? item.changedFields
              : Object.keys(item.payload || {});
          const maskQuery = maskFields
            .map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`)
            .join('&');
          const fields = {};
          for (const [k, v] of Object.entries(item.payload || {})) {
            if (v !== undefined) fields[k] = toFirestoreValue(v);
          }
          const resp = await fetch(`${docUrl}${maskQuery ? `?${maskQuery}` : ''}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ fields }),
          });
          if (resp.ok) {
            syncedSeqs.push(item.seq);
            pushed += 1;
          } else if (resp.status === 401 || resp.status === 403) {
            storage.setMeta('last_sync_error', `Auth ${resp.status} — افتح التطبيق على المتصفح لتحديث الجلسة`);
            break;
          }
        }
      }

      if (syncedSeqs.length > 0) {
        storage.markOutboxSynced(syncedSeqs);
      }

      // 2) PULL DELTA: Fetch cloud updates newer than last_cloud_pull_at
      const lastPullMs = Number(storage.getMeta('last_cloud_pull_at', '0')) || 0;
      const pullStartMs = Date.now();

      for (const col of SYNCED_COLLECTIONS) {
        const resp = await fetch(`${baseUrl}/${encodeURIComponent(col)}?pageSize=300`, {
          method: 'GET',
          headers,
        });
        if (!resp.ok) {
          if (resp.status === 401 || resp.status === 403) break;
          continue;
        }
        const json = await resp.json();
        const docs = Array.isArray(json.documents) ? json.documents : [];
        for (const rawDoc of docs) {
          const parsed = fromFirestoreDoc(rawDoc);
          if (!parsed.id) continue;
          // Delta filter: skip documents unchanged since last pull
          if (lastPullMs > 0 && parsed.updateTimeMs <= lastPullMs) continue;

          const existing = storage.getDocument(col, parsed.id);
          const result = storage.upsertDocument({
            collection: col,
            id: parsed.id,
            data: parsed.data,
            actor: 'firebase_cloud',
            baseVersion: existing ? existing.version : null,
            timestamp: parsed.updateTimeMs,
            queueForCloud: false,
          });
          pulled += 1;
          conflicts += result.conflictsCount;
        }
      }

      storage.setMeta('last_cloud_pull_at', String(pullStartMs));
      storage.setMeta('last_cloud_sync_at', String(Date.now()));
      storage.setMeta('last_sync_error', '');

      onBroadcast?.({
        type: 'sync_complete',
        pushed,
        pulled,
        conflicts,
        syncedAt: Date.now(),
      });

      return { ok: true, pushed, pulled, conflicts };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      storage.setMeta('last_sync_error', msg.slice(0, 200));
      return { ok: false, error: msg };
    } finally {
      syncing = false;
    }
  }

  return {
    setAuthToken,
    hasAuthToken: () => Boolean(activeIdToken),
    tokenAgeMs: () => (tokenUpdatedAt ? Date.now() - tokenUpdatedAt : null),
    checkInternetOnline,
    getOnlineStatus: () => lastOnlineCheck,
    runDeltaSync,
  };
}
