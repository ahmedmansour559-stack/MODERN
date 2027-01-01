import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { mergeDocumentFields } from './conflictResolver.mjs';

/**
 * Durable local database storage engine:
 * 1) Automatically uses Node.js built-in `node:sqlite` (DatabaseSync) on Node 22.5+
 *    with WAL journal mode (zero npm install / zero native compilation!).
 * 2) Falls back seamlessly to an atomic WAL-backed JSON store on older Node versions.
 */
export async function createLocalStorage(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const backupsDir = path.join(dataDir, 'snapshots');
  fs.mkdirSync(backupsDir, { recursive: true });

  // Try native built-in node:sqlite first
  let sqliteMod = null;
  try {
    sqliteMod = await import('node:sqlite');
  } catch {
    sqliteMod = null;
  }

  if (sqliteMod?.DatabaseSync) {
    return createSqliteEngine(sqliteMod.DatabaseSync, dataDir, backupsDir);
  }
  return createJsonWalEngine(dataDir, backupsDir);
}

function createSqliteEngine(DatabaseSync, dataDir, backupsDir) {
  const dbPath = path.join(dataDir, 'mtc-local.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -16000;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS documents (
      collection TEXT NOT NULL,
      id TEXT NOT NULL,
      data_json TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at INTEGER NOT NULL,
      updated_by TEXT NOT NULL DEFAULT 'local',
      field_timestamps_json TEXT NOT NULL DEFAULT '{}',
      deleted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (collection, id)
    );
    CREATE INDEX IF NOT EXISTS idx_docs_col_updated ON documents(collection, updated_at);

    CREATE TABLE IF NOT EXISTS sync_outbox (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      collection TEXT NOT NULL,
      doc_id TEXT NOT NULL,
      op_type TEXT NOT NULL,
      changed_fields_json TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      base_version INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      synced_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_outbox_pending ON sync_outbox(synced_at, seq);

    CREATE TABLE IF NOT EXISTS stock_ledger (
      op_id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      delta REAL NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      ref_code TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL DEFAULT 'local',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conflicts (
      id TEXT PRIMARY KEY,
      collection TEXT NOT NULL,
      doc_id TEXT NOT NULL,
      field TEXT NOT NULL,
      local_value_json TEXT,
      remote_value_json TEXT,
      local_actor TEXT NOT NULL,
      remote_actor TEXT NOT NULL,
      winner TEXT NOT NULL,
      detected_at INTEGER NOT NULL,
      resolved INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS security_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT '',
      ip TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sec_audit_time ON security_audit(created_at DESC);
  `);

  // Machine-local AES-256-GCM master key for encrypting sensitive credentials & secrets at rest
  const keyFilePath = path.join(dataDir, '.mtc-master.key');
  let masterKeyBuf;
  try {
    if (fs.existsSync(keyFilePath)) {
      const hex = fs.readFileSync(keyFilePath, 'utf8').trim();
      if (/^[a-f0-9]{64}$/i.test(hex)) {
        masterKeyBuf = Buffer.from(hex, 'hex');
      }
    }
  } catch {
    masterKeyBuf = null;
  }
  if (!masterKeyBuf) {
    masterKeyBuf = crypto.randomBytes(32);
    try {
      fs.writeFileSync(keyFilePath, masterKeyBuf.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    } catch {
      // ignore
    }
  }

  const encryptSecret = (plainText) => {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', masterKeyBuf, iv);
    const enc = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `enc:v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
  };

  const decryptSecret = (stored) => {
    const raw = String(stored || '');
    if (!raw) return '';
    if (!raw.startsWith('enc:v1:')) return raw; // transparent migration for legacy plaintext
    const parts = raw.split(':');
    if (parts.length !== 5) return '';
    try {
      const iv = Buffer.from(parts[2], 'base64');
      const tag = Buffer.from(parts[3], 'base64');
      const data = Buffer.from(parts[4], 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', masterKeyBuf, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    } catch {
      return '';
    }
  };

  const insertAuditStmt = db.prepare(
    'INSERT INTO security_audit(event_type, actor, ip, detail, created_at) VALUES(?, ?, ?, ?, ?)',
  );
  const listAuditStmt = db.prepare(
    'SELECT id, event_type, actor, ip, detail, created_at FROM security_audit ORDER BY created_at DESC LIMIT ?',
  );
  const pruneAuditStmt = db.prepare(
    'DELETE FROM security_audit WHERE id NOT IN (SELECT id FROM security_audit ORDER BY created_at DESC LIMIT 2000)',
  );

  // Compact any bloated WAL file on startup so reads stay fast
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // ignore if busy
  }

  const getMetaStmt = db.prepare('SELECT value FROM meta WHERE key = ?');
  const setMetaStmt = db.prepare(
    'INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );

  const getMeta = (key, fallback = '') => {
    const row = getMetaStmt.get(key);
    return row ? String(row.value) : fallback;
  };
  const setMeta = (key, value) => setMetaStmt.run(key, String(value));

  if (!getMeta('device_id')) {
    setMeta('device_id', `LAN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`);
  }

  const getDocStmt = db.prepare('SELECT * FROM documents WHERE collection = ? AND id = ?');
  const listColStmt = db.prepare(
    'SELECT id, data_json, version, updated_at FROM documents WHERE collection = ? AND deleted = 0 ORDER BY updated_at DESC',
  );
  const listColRawStmt = db.prepare(
    'SELECT id, data_json, version, deleted FROM documents WHERE collection = ?',
  );
  const pendingOutboxIdsStmt = db.prepare(
    "SELECT DISTINCT doc_id FROM sync_outbox WHERE collection = ? AND synced_at IS NULL AND op_type = 'upsert'",
  );
  const markDeletedStmt = db.prepare(
    'UPDATE documents SET deleted = 1, updated_at = ?, updated_by = ? WHERE collection = ? AND id = ? AND deleted = 0',
  );
  const mirrorUpsertStmt = db.prepare(`
    INSERT INTO documents(collection, id, data_json, version, updated_at, updated_by, field_timestamps_json, deleted)
    VALUES(?, ?, ?, ?, ?, ?, '{}', 0)
    ON CONFLICT(collection, id) DO UPDATE SET
      data_json = excluded.data_json,
      version = documents.version + 1,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by,
      deleted = 0
  `);
  const upsertDocStmt = db.prepare(`
    INSERT INTO documents(collection, id, data_json, version, updated_at, updated_by, field_timestamps_json, deleted)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(collection, id) DO UPDATE SET
      data_json = excluded.data_json,
      version = excluded.version,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by,
      field_timestamps_json = excluded.field_timestamps_json,
      deleted = excluded.deleted
  `);
  const insertOutboxStmt = db.prepare(`
    INSERT INTO sync_outbox(collection, doc_id, op_type, changed_fields_json, payload_json, base_version, created_at, synced_at)
    VALUES(?, ?, ?, ?, ?, ?, ?, NULL)
  `);
  const insertConflictStmt = db.prepare(`
    INSERT INTO conflicts(id, collection, doc_id, field, local_value_json, remote_value_json, local_actor, remote_actor, winner, detected_at, resolved)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
  `);

  const parseRow = (row) =>
    row
      ? {
          collection: row.collection,
          id: row.id,
          data: JSON.parse(row.data_json),
          version: Number(row.version),
          updatedAt: Number(row.updated_at),
          updatedBy: row.updated_by,
          fieldTimestamps: JSON.parse(row.field_timestamps_json || '{}'),
          deleted: Boolean(row.deleted),
        }
      : null;

  let txDepth = 0;
  const runInTransaction = (fn) => {
    if (txDepth > 0) return fn();
    txDepth += 1;
    db.exec('BEGIN IMMEDIATE');
    try {
      const res = fn();
      db.exec('COMMIT');
      return res;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore
      }
      throw err;
    } finally {
      txDepth -= 1;
    }
  };

  return {
    engineName: 'SQLite (Built-in WAL)',
    dbPath,
    getMeta,
    setMeta,
    encryptSecret,
    decryptSecret,
    logSecurityEvent(eventType, actor = '', ip = '', detail = '') {
      try {
        insertAuditStmt.run(
          String(eventType || 'event').slice(0, 60),
          String(actor || '').slice(0, 120),
          String(ip || '').slice(0, 64),
          String(detail || '').slice(0, 300),
          Date.now(),
        );
        if (Math.random() < 0.05) pruneAuditStmt.run();
      } catch {
        // ignore audit write failure
      }
    },
    listSecurityAudit(maxRows = 100) {
      try {
        return listAuditStmt.all(Math.max(1, Math.min(500, Number(maxRows) || 100)));
      } catch {
        return [];
      }
    },
    runInTransaction,

    listCollection(collection) {
      const rows = listColStmt.all(collection);
      return rows.map((r) => ({
        id: r.id,
        ...JSON.parse(r.data_json),
        _version: Number(r.version),
        _updatedAt: Number(r.updated_at),
      }));
    },

    /**
     * Fast single-transaction mirror of an authoritative cloud collection snapshot.
     * - Skips unchanged documents completely (zero disk write).
     * - Soft-deletes local documents that were deleted/cleared online (preserving any unsynced local offline creates).
     */
    mirrorCollection(
      collection,
      items,
      timestamp = Date.now(),
      actor = 'firebase_live_mirror',
      pruneMissing = true,
    ) {
      return runInTransaction(() => {
        const existingRows = listColRawStmt.all(collection);
        const existingMap = new Map();
        for (const r of existingRows) {
          existingMap.set(r.id, r);
        }

        const pendingLocalIds = new Set(
          pendingOutboxIdsStmt.all(collection).map((r) => String(r.doc_id)),
        );

        const incomingIds = new Set();
        let upserted = 0;
        let unchanged = 0;
        let deleted = 0;

        for (const rawItem of items) {
          if (!rawItem || typeof rawItem !== 'object') continue;
          const id = String(rawItem.id || '').trim();
          if (!id) continue;
          incomingIds.add(id);

          // Do not overwrite an unsynced offline edit with stale mirror data
          if (pendingLocalIds.has(id)) {
            unchanged += 1;
            continue;
          }

          const { id: _ignoreId, _version: _v, _updatedAt: _u, ...rest } = rawItem;
          const nextJson = JSON.stringify(rest);
          const prev = existingMap.get(id);

          if (prev && Number(prev.deleted) === 0 && prev.data_json === nextJson) {
            unchanged += 1;
            continue;
          }

          mirrorUpsertStmt.run(
            collection,
            id,
            nextJson,
            prev ? Number(prev.version) + 1 : 1,
            timestamp,
            actor,
          );
          upserted += 1;
        }

        // Prune any local record that no longer exists in the authoritative cloud collection
        if (pruneMissing) {
          for (const [id, prev] of existingMap.entries()) {
            if (Number(prev.deleted) !== 0) continue;
            if (incomingIds.has(id)) continue;
            if (pendingLocalIds.has(id)) continue;
            markDeletedStmt.run(timestamp, actor, collection, id);
            deleted += 1;
          }
        }

        return { upserted, deleted, unchanged };
      });
    },

    /**
     * Prune local documents in a collection that are missing from a complete Cloud Firestore scan.
     */
    pruneMissingFromCloud(collection, liveIdsSet, timestamp = Date.now(), actor = 'firebase_cloud_prune') {
      return runInTransaction(() => {
        const existingRows = listColRawStmt.all(collection);
        const pendingLocalIds = new Set(
          pendingOutboxIdsStmt.all(collection).map((r) => String(r.doc_id)),
        );
        let deleted = 0;
        for (const r of existingRows) {
          if (Number(r.deleted) !== 0) continue;
          if (liveIdsSet.has(r.id)) continue;
          if (pendingLocalIds.has(r.id)) continue;
          markDeletedStmt.run(timestamp, actor, collection, r.id);
          deleted += 1;
        }
        return deleted;
      });
    },

    getDocument(collection, id) {
      return parseRow(getDocStmt.get(collection, id));
    },

    upsertDocument({
      collection,
      id,
      data,
      actor = 'local',
      baseVersion = null,
      timestamp = Date.now(),
      queueForCloud = true,
      deleted = false,
    }) {
      const existing = parseRow(getDocStmt.get(collection, id));
      const merged = mergeDocumentFields({
        collection,
        docId: id,
        existingRecord: existing,
        incomingData: data,
        incomingActor: actor,
        incomingTimestamp: timestamp,
        baseVersion,
      });

      upsertDocStmt.run(
        collection,
        id,
        JSON.stringify(merged.mergedData),
        merged.nextVersion,
        timestamp,
        actor,
        JSON.stringify(merged.fieldTimestamps),
        deleted ? 1 : 0,
      );

      for (const c of merged.conflicts) {
        insertConflictStmt.run(
          crypto.randomUUID(),
          c.collection,
          c.docId,
          c.field,
          JSON.stringify(c.localValue),
          JSON.stringify(c.remoteValue),
          c.localActor,
          c.remoteActor,
          c.winner,
          Date.now(),
        );
      }

      if (queueForCloud && (merged.changedFields.length > 0 || deleted)) {
        insertOutboxStmt.run(
          collection,
          id,
          deleted ? 'delete' : 'upsert',
          JSON.stringify(merged.changedFields),
          JSON.stringify(merged.mergedData),
          existing ? existing.version : 0,
          timestamp,
        );
      }

      return {
        id,
        data: merged.mergedData,
        version: merged.nextVersion,
        updatedAt: timestamp,
        conflictsCount: merged.conflicts.length,
      };
    },

    applyStockDelta({ opId, productId, delta, reason = '', refCode = '', actor = 'local' }) {
      const exists = db.prepare('SELECT op_id FROM stock_ledger WHERE op_id = ?').get(opId);
      if (exists) {
        return { duplicate: true, product: parseRow(getDocStmt.get('products', productId)) };
      }

      const now = Date.now();
      db.prepare(
        'INSERT INTO stock_ledger(op_id, product_id, delta, reason, ref_code, actor, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)',
      ).run(opId, productId, Number(delta) || 0, reason, refCode, actor, now);

      const prod = parseRow(getDocStmt.get('products', productId));
      if (!prod) return { duplicate: false, product: null };

      const currentQty = Number(prod.data.stockQty) || 0;
      const nextQty = Math.max(0, Number((currentQty + (Number(delta) || 0)).toFixed(3)));
      const nextStatus = nextQty <= 0 ? 'out_of_stock' : nextQty <= 3 ? 'low_stock' : 'in_stock';

      const updated = this.upsertDocument({
        collection: 'products',
        id: productId,
        data: { stockQty: nextQty, status: nextStatus },
        actor,
        timestamp: now,
        queueForCloud: true,
      });

      return { duplicate: false, product: updated, nextQty };
    },

    getPendingOutbox(limit = 100) {
      return db
        .prepare('SELECT * FROM sync_outbox WHERE synced_at IS NULL ORDER BY seq ASC LIMIT ?')
        .all(limit)
        .map((r) => ({
          seq: Number(r.seq),
          collection: r.collection,
          docId: r.doc_id,
          opType: r.op_type,
          changedFields: JSON.parse(r.changed_fields_json || '[]'),
          payload: JSON.parse(r.payload_json || '{}'),
          baseVersion: Number(r.base_version),
          createdAt: Number(r.created_at),
        }));
    },

    markOutboxSynced(seqs) {
      if (!seqs.length) return;
      const now = Date.now();
      const stmt = db.prepare('UPDATE sync_outbox SET synced_at = ? WHERE seq = ?');
      for (const s of seqs) stmt.run(now, s);
    },

    listConflicts(includeResolved = false) {
      const sql = includeResolved
        ? 'SELECT * FROM conflicts ORDER BY detected_at DESC LIMIT 100'
        : 'SELECT * FROM conflicts WHERE resolved = 0 ORDER BY detected_at DESC LIMIT 100';
      return db.prepare(sql).all().map((r) => ({
        id: r.id,
        collection: r.collection,
        docId: r.doc_id,
        field: r.field,
        localValue: JSON.parse(r.local_value_json || 'null'),
        remoteValue: JSON.parse(r.remote_value_json || 'null'),
        localActor: r.local_actor,
        remoteActor: r.remote_actor,
        winner: r.winner,
        detectedAt: Number(r.detected_at),
        resolved: Boolean(r.resolved),
      }));
    },

    resolveConflict(conflictId, choice = 'keep_current') {
      const row = db.prepare('SELECT * FROM conflicts WHERE id = ?').get(conflictId);
      if (!row) return false;
      if (choice === 'restore_local' || choice === 'apply_remote') {
        const valueToApply =
          choice === 'restore_local'
            ? JSON.parse(row.local_value_json || 'null')
            : JSON.parse(row.remote_value_json || 'null');
        this.upsertDocument({
          collection: row.collection,
          id: row.doc_id,
          data: { [row.field]: valueToApply },
          actor: 'owner_conflict_resolution',
          timestamp: Date.now(),
          queueForCloud: true,
        });
      }
      db.prepare('UPDATE conflicts SET resolved = 1 WHERE id = ?').run(conflictId);
      return true;
    },

    getStats() {
      const totalDocs = db.prepare('SELECT COUNT(*) AS c FROM documents WHERE deleted = 0').get().c;
      const pendingSync = db.prepare('SELECT COUNT(*) AS c FROM sync_outbox WHERE synced_at IS NULL').get().c;
      const unresolvedConflicts = db.prepare('SELECT COUNT(*) AS c FROM conflicts WHERE resolved = 0').get().c;
      return {
        engine: 'SQLite (Built-in WAL)',
        deviceId: getMeta('device_id'),
        totalDocs: Number(totalDocs),
        pendingSync: Number(pendingSync),
        unresolvedConflicts: Number(unresolvedConflicts),
        lastCloudPullAt: Number(getMeta('last_cloud_pull_at', '0')),
        lastCloudSyncAt: Number(getMeta('last_cloud_sync_at', '0')),
        lastSyncError: getMeta('last_sync_error', ''),
      };
    },

    exportSnapshot() {
      const rows = db.prepare('SELECT * FROM documents WHERE deleted = 0').all();
      const collections = {};
      for (const r of rows) {
        if (!collections[r.collection]) collections[r.collection] = [];
        collections[r.collection].push({ id: r.id, ...JSON.parse(r.data_json) });
      }
      const snapshot = {
        exportedAt: new Date().toISOString(),
        source: 'mtc-local-server',
        deviceId: getMeta('device_id'),
        collections,
      };
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const outPath = path.join(backupsDir, `mtc-local-backup-${stamp}.json`);
      fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2), 'utf8');
      return { filePath: outPath, snapshot };
    },
  };
}

/**
 * Atomic JSON + WAL fallback engine for Node 18 / 20 environments where `node:sqlite` isn't present.
 */
function createJsonWalEngine(dataDir, backupsDir) {
  const dbPath = path.join(dataDir, 'mtc-local-db.json');
  const tmpPath = path.join(dataDir, 'mtc-local-db.json.tmp');

  let state = {
    meta: {
      device_id: `LAN-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      last_cloud_pull_at: '0',
      last_cloud_sync_at: '0',
      last_sync_error: '',
    },
    documents: {}, // key: `${collection}::${id}`
    outboxSeq: 0,
    outbox: [],
    stockOps: {},
    conflicts: [],
  };

  if (fs.existsSync(dbPath)) {
    try {
      state = { ...state, ...JSON.parse(fs.readFileSync(dbPath, 'utf8')) };
    } catch {
      // keep fresh state if corrupted
    }
  }

  const persist = () => {
    fs.writeFileSync(tmpPath, JSON.stringify(state), 'utf8');
    fs.renameSync(tmpPath, dbPath);
  };
  persist();

  const getMeta = (k, fb = '') => (state.meta[k] !== undefined ? String(state.meta[k]) : fb);
  const setMeta = (k, v) => {
    state.meta[k] = String(v);
    persist();
  };

  return {
    engineName: 'Atomic JSON Store (Fallback)',
    dbPath,
    getMeta,
    setMeta,

    runInTransaction(fn) {
      return fn();
    },

    mirrorCollection(
      collection,
      items,
      timestamp = Date.now(),
      actor = 'firebase_live_mirror',
      pruneMissing = true,
    ) {
      const pendingLocalIds = new Set(
        state.outbox
          .filter((o) => !o.syncedAt && o.collection === collection && o.opType === 'upsert')
          .map((o) => String(o.docId)),
      );
      const incomingIds = new Set();
      let upserted = 0;
      let unchanged = 0;
      let deleted = 0;

      for (const rawItem of items) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const id = String(rawItem.id || '').trim();
        if (!id) continue;
        incomingIds.add(id);
        if (pendingLocalIds.has(id)) {
          unchanged += 1;
          continue;
        }
        const { id: _ignoreId, _version: _v, _updatedAt: _u, ...rest } = rawItem;
        const key = `${collection}::${id}`;
        const prev = state.documents[key];
        const nextJson = JSON.stringify(rest);
        if (prev && !prev.deleted && JSON.stringify(prev.data) === nextJson) {
          unchanged += 1;
          continue;
        }
        state.documents[key] = {
          collection,
          id,
          data: rest,
          version: prev ? prev.version + 1 : 1,
          updatedAt: timestamp,
          updatedBy: actor,
          fieldTimestamps: {},
          deleted: false,
        };
        upserted += 1;
      }

      if (pruneMissing) {
        for (const [key, docObj] of Object.entries(state.documents)) {
          if (docObj.collection !== collection || docObj.deleted) continue;
          if (incomingIds.has(docObj.id) || pendingLocalIds.has(docObj.id)) continue;
          state.documents[key] = { ...docObj, deleted: true, updatedAt: timestamp, updatedBy: actor };
          deleted += 1;
        }
      }

      if (upserted > 0 || deleted > 0) persist();
      return { upserted, deleted, unchanged };
    },

    pruneMissingFromCloud(collection, liveIdsSet, timestamp = Date.now(), actor = 'firebase_cloud_prune') {
      const pendingLocalIds = new Set(
        state.outbox
          .filter((o) => !o.syncedAt && o.collection === collection && o.opType === 'upsert')
          .map((o) => String(o.docId)),
      );
      let deleted = 0;
      for (const [key, docObj] of Object.entries(state.documents)) {
        if (docObj.collection !== collection || docObj.deleted) continue;
        if (liveIdsSet.has(docObj.id) || pendingLocalIds.has(docObj.id)) continue;
        state.documents[key] = { ...docObj, deleted: true, updatedAt: timestamp, updatedBy: actor };
        deleted += 1;
      }
      if (deleted > 0) persist();
      return deleted;
    },

    listCollection(collection) {
      return Object.values(state.documents)
        .filter((d) => d.collection === collection && !d.deleted)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((d) => ({ id: d.id, ...d.data, _version: d.version, _updatedAt: d.updatedAt }));
    },

    getDocument(collection, id) {
      return state.documents[`${collection}::${id}`] || null;
    },

    upsertDocument({
      collection,
      id,
      data,
      actor = 'local',
      baseVersion = null,
      timestamp = Date.now(),
      queueForCloud = true,
      deleted = false,
    }) {
      const key = `${collection}::${id}`;
      const existing = state.documents[key] || null;
      const merged = mergeDocumentFields({
        collection,
        docId: id,
        existingRecord: existing,
        incomingData: data,
        incomingActor: actor,
        incomingTimestamp: timestamp,
        baseVersion,
      });

      state.documents[key] = {
        collection,
        id,
        data: merged.mergedData,
        version: merged.nextVersion,
        updatedAt: timestamp,
        updatedBy: actor,
        fieldTimestamps: merged.fieldTimestamps,
        deleted: Boolean(deleted),
      };

      for (const c of merged.conflicts) {
        state.conflicts.unshift({
          id: crypto.randomUUID(),
          ...c,
          detectedAt: Date.now(),
          resolved: false,
        });
      }
      if (state.conflicts.length > 200) state.conflicts.length = 200;

      if (queueForCloud && (merged.changedFields.length > 0 || deleted)) {
        state.outboxSeq += 1;
        state.outbox.push({
          seq: state.outboxSeq,
          collection,
          docId: id,
          opType: deleted ? 'delete' : 'upsert',
          changedFields: merged.changedFields,
          payload: merged.mergedData,
          baseVersion: existing ? existing.version : 0,
          createdAt: timestamp,
          syncedAt: null,
        });
      }

      persist();
      return {
        id,
        data: merged.mergedData,
        version: merged.nextVersion,
        updatedAt: timestamp,
        conflictsCount: merged.conflicts.length,
      };
    },

    applyStockDelta({ opId, productId, delta, actor = 'local' }) {
      if (state.stockOps[opId]) {
        return { duplicate: true, product: this.getDocument('products', productId) };
      }
      state.stockOps[opId] = Date.now();
      const prod = this.getDocument('products', productId);
      if (!prod) {
        persist();
        return { duplicate: false, product: null };
      }
      const nextQty = Math.max(0, Number(((Number(prod.data.stockQty) || 0) + (Number(delta) || 0)).toFixed(3)));
      const nextStatus = nextQty <= 0 ? 'out_of_stock' : nextQty <= 3 ? 'low_stock' : 'in_stock';
      const updated = this.upsertDocument({
        collection: 'products',
        id: productId,
        data: { stockQty: nextQty, status: nextStatus },
        actor,
        timestamp: Date.now(),
        queueForCloud: true,
      });
      return { duplicate: false, product: updated, nextQty };
    },

    getPendingOutbox(limit = 100) {
      return state.outbox.filter((o) => !o.syncedAt).slice(0, limit);
    },

    markOutboxSynced(seqs) {
      const set = new Set(seqs);
      const now = Date.now();
      for (const o of state.outbox) {
        if (set.has(o.seq)) o.syncedAt = now;
      }
      if (state.outbox.length > 2000) {
        state.outbox = state.outbox.filter((o) => !o.syncedAt).slice(-500);
      }
      persist();
    },

    listConflicts(includeResolved = false) {
      return state.conflicts.filter((c) => includeResolved || !c.resolved).slice(0, 100);
    },

    resolveConflict(conflictId, choice = 'keep_current') {
      const c = state.conflicts.find((x) => x.id === conflictId);
      if (!c) return false;
      if (choice === 'restore_local' || choice === 'apply_remote') {
        this.upsertDocument({
          collection: c.collection,
          id: c.docId,
          data: { [c.field]: choice === 'restore_local' ? c.localValue : c.remoteValue },
          actor: 'owner_conflict_resolution',
          timestamp: Date.now(),
          queueForCloud: true,
        });
      }
      c.resolved = true;
      persist();
      return true;
    },

    getStats() {
      const totalDocs = Object.values(state.documents).filter((d) => !d.deleted).length;
      const pendingSync = state.outbox.filter((o) => !o.syncedAt).length;
      const unresolvedConflicts = state.conflicts.filter((c) => !c.resolved).length;
      return {
        engine: 'Atomic JSON Store (Fallback)',
        deviceId: getMeta('device_id'),
        totalDocs,
        pendingSync,
        unresolvedConflicts,
        lastCloudPullAt: Number(getMeta('last_cloud_pull_at', '0')),
        lastCloudSyncAt: Number(getMeta('last_cloud_sync_at', '0')),
        lastSyncError: getMeta('last_sync_error', ''),
      };
    },

    exportSnapshot() {
      const collections = {};
      for (const d of Object.values(state.documents)) {
        if (d.deleted) continue;
        if (!collections[d.collection]) collections[d.collection] = [];
        collections[d.collection].push({ id: d.id, ...d.data });
      }
      const snapshot = {
        exportedAt: new Date().toISOString(),
        source: 'mtc-local-server',
        deviceId: getMeta('device_id'),
        collections,
      };
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const outPath = path.join(backupsDir, `mtc-local-backup-${stamp}.json`);
      fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2), 'utf8');
      return { filePath: outPath, snapshot };
    },
  };
}
