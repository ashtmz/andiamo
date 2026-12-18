const SYNC_SERVER_URL_KEY = 'andiamo-sync-server-url';
const SYNC_ACCESS_KEY_KEY = 'andiamo-sync-access-key';

function getEnvSyncServerUrl(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
  return env.VITE_SYNC_SERVER_URL || '';
}

export function normalizeSyncServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    parsed.hash = '';
    parsed.search = '';
    const cleanPath = parsed.pathname.replace(/\/api(?:\/.*)?$/i, '').replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return '';
  }
}

export function getSyncServerConfig(): { serverUrl: string; accessKey: string } {
  let savedUrl = '';
  let savedKey = '';

  if (typeof localStorage !== 'undefined') {
    try {
      savedUrl = normalizeSyncServerUrl(localStorage.getItem(SYNC_SERVER_URL_KEY) || '');
      savedKey = (localStorage.getItem(SYNC_ACCESS_KEY_KEY) || '').trim();
    } catch {
      // storage errors are non-fatal
    }
  }

  if (!savedUrl) {
    savedUrl = normalizeSyncServerUrl(getEnvSyncServerUrl());
  }

  return {
    serverUrl: savedUrl,
    accessKey: savedUrl ? savedKey : '',
  };
}

export function saveSyncServerConfig(
  serverUrl: string,
  accessKey: string,
): { serverUrl: string; accessKey: string } {
  const normalizedUrl = normalizeSyncServerUrl(serverUrl);
  const trimmedKey = accessKey.trim();

  if (!normalizedUrl) {
    clearSyncServerConfig();
    return { serverUrl: '', accessKey: '' };
  }

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SYNC_SERVER_URL_KEY, normalizedUrl);
      if (trimmedKey) {
        localStorage.setItem(SYNC_ACCESS_KEY_KEY, trimmedKey);
      } else {
        localStorage.removeItem(SYNC_ACCESS_KEY_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }

  return { serverUrl: normalizedUrl, accessKey: trimmedKey };
}

export function clearSyncServerConfig(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(SYNC_SERVER_URL_KEY);
    localStorage.removeItem(SYNC_ACCESS_KEY_KEY);
  } catch {
    // ignore storage errors
  }
}

export function hasRemoteSyncServer(): boolean {
  return Boolean(getSyncServerConfig().serverUrl);
}

export function hasSyncAuthKey(): boolean {
  return Boolean(getSyncServerConfig().accessKey);
}

export function resolveApiUrl(apiPath: string): string {
  const cleanPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const { serverUrl } = getSyncServerConfig();
  return serverUrl ? `${serverUrl}${cleanPath}` : cleanPath;
}

export function buildApiHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { ...extra };
  const { accessKey } = getSyncServerConfig();
  if (accessKey) {
    headers.Authorization = `Bearer ${accessKey}`;
  }
  return headers;
}
