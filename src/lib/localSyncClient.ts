import { auth } from './firebase';

const LOCAL_SERVER_URL_KEY = 'mtc_local_server_url_v1';

export interface LocalServerHealth {
  ok: boolean;
  localServer: boolean;
  port: number;
  lanUrls: string[];
  online: boolean;
  hasCloudAuthToken: boolean;
  engine: string;
  deviceId: string;
  totalDocs: number;
  pendingSync: number;
  unresolvedConflicts: number;
  lastCloudPullAt: number;
  lastCloudSyncAt: number;
  lastSyncError: string;
}

export interface LocalConflictItem {
  id: string;
  collection: string;
  docId: string;
  field: string;
  localValue: unknown;
  remoteValue: unknown;
  localActor: string;
  remoteActor: string;
  winner: string;
  detectedAt: number;
  resolved: boolean;
}

export function getConfiguredLocalServerUrl(): string {
  try {
    const saved = (localStorage.getItem(LOCAL_SERVER_URL_KEY) || '').trim().replace(/\/+$/, '');
    if (saved) return saved;
  } catch {
    // ignore
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.endsWith('.local') ||
      /^192\.168\./.test(host) ||
      /^10\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return window.location.origin;
    }
  }
  return '';
}

export function setConfiguredLocalServerUrl(url: string): void {
  try {
    const clean = url.trim().replace(/\/+$/, '');
    if (clean) localStorage.setItem(LOCAL_SERVER_URL_KEY, clean);
    else localStorage.removeItem(LOCAL_SERVER_URL_KEY);
  } catch {
    // ignore
  }
}

async function getFreshFirebaseToken(): Promise<string> {
  try {
    const u = auth.currentUser;
    if (!u) return '';
    return await u.getIdToken();
  } catch {
    return '';
  }
}

export async function getLocalAuthHeaders(includeJson = true): Promise<Record<string, string>> {
  const token = await getFreshFirebaseToken();
  const headers: Record<string, string> = {};
  if (includeJson) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

let lastTokenPushAt = 0;

export async function fetchLocalServerHealth(baseUrl?: string): Promise<LocalServerHealth | null> {
  const target = (baseUrl ?? getConfiguredLocalServerUrl()).replace(/\/+$/, '');
  if (!target) return null;
  try {
    const resp = await fetch(`${target}/api/local/health`, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!resp.ok) return null;
    const json = (await resp.json()) as LocalServerHealth;
    if (!json.localServer) return null;
    // Automatically refresh auth token on local server when owner/staff is logged in (throttled to 5 min)
    if (!json.hasCloudAuthToken || Date.now() - lastTokenPushAt > 5 * 60 * 1000) {
      const token = await getFreshFirebaseToken();
      if (token) {
        lastTokenPushAt = Date.now();
        void fetch(`${target}/api/local/auth-token`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        }).catch(() => {});
      }
    }
    return json;
  } catch {
    return null;
  }
}

export async function triggerLocalDeltaSync(
  baseUrl?: string,
): Promise<{
  ok: boolean;
  pushed?: number;
  pulled?: number;
  deleted?: number;
  conflicts?: number;
  reason?: string;
  error?: string;
}> {
  const target = (baseUrl ?? getConfiguredLocalServerUrl()).replace(/\/+$/, '');
  if (!target) return { ok: false, reason: 'no_local_server' };
  try {
    const token = await getFreshFirebaseToken();
    const resp = await fetch(`${target}/api/local/sync-now`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ token }),
    });
    return (await resp.json()) as {
      ok: boolean;
      pushed?: number;
      pulled?: number;
      deleted?: number;
      conflicts?: number;
      reason?: string;
      error?: string;
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function fetchLocalConflicts(baseUrl?: string): Promise<LocalConflictItem[]> {
  const target = (baseUrl ?? getConfiguredLocalServerUrl()).replace(/\/+$/, '');
  if (!target) return [];
  try {
    const token = await getFreshFirebaseToken();
    const resp = await fetch(`${target}/api/local/conflicts`, {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!resp.ok) return [];
    const json = (await resp.json()) as { ok: boolean; conflicts?: LocalConflictItem[] };
    return json.conflicts || [];
  } catch {
    return [];
  }
}

export async function resolveLocalConflict(
  conflictId: string,
  choice: 'keep_current' | 'restore_local' | 'apply_remote',
  baseUrl?: string,
): Promise<boolean> {
  const target = (baseUrl ?? getConfiguredLocalServerUrl()).replace(/\/+$/, '');
  if (!target) return false;
  try {
    const token = await getFreshFirebaseToken();
    const resp = await fetch(
      `${target}/api/local/conflicts/${encodeURIComponent(conflictId)}/resolve`,
      {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ choice }),
      },
    );
    return resp.ok;
  } catch {
    return false;
  }
}

export async function createLocalServerSnapshot(
  baseUrl?: string,
): Promise<{ ok: boolean; filePath?: string }> {
  const target = (baseUrl ?? getConfiguredLocalServerUrl()).replace(/\/+$/, '');
  if (!target) return { ok: false };
  try {
    const token = await getFreshFirebaseToken();
    const resp = await fetch(`${target}/api/local/snapshot`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    return (await resp.json()) as { ok: boolean; filePath?: string };
  } catch {
    return { ok: false };
  }
}
