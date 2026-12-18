import type { AndiamoData, Spot, SpotDirectoryEntry, SyncStatus } from '../types';
import { ensureCommunities, isStaticDeployment } from './constants';
import { getLocalPhoto, saveLocalData } from './localDb';
import { buildApiHeaders, hasRemoteSyncServer, resolveApiUrl } from './syncEndpoint';

async function parseApiResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (!res.ok) {
    const errObj = json as { error?: string } | null;
    throw new Error(errObj?.error || `通信エラーが発生しました（HTTP ${res.status}）`);
  }
  return json as T;
}

export function createStaticSyncStatus(): SyncStatus {
  return {
    configured: false,
    connected: false,
    staticMode: true,
    baseUrl: '',
    tokenHint: '',
    connection: null,
    scopes: [],
    canWrite: false,
    error: null,
  };
}

export async function fetchSyncStatus(): Promise<SyncStatus> {
  const remoteConfigured = hasRemoteSyncServer();
  if (isStaticDeployment() && !remoteConfigured) {
    return createStaticSyncStatus();
  }
  try {
    const res = await fetch(resolveApiUrl('/api/sync/status'), {
      cache: 'no-store',
      headers: buildApiHeaders(),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 401) {
      return {
        configured: true,
        connected: false,
        staticMode: false,
        baseUrl: '',
        tokenHint: '',
        connection: null,
        scopes: [],
        canWrite: false,
        error: '同期サーバーのアクセスキーが正しくありません。',
      };
    }
    if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
      if (remoteConfigured) {
        return {
          configured: true,
          connected: false,
          staticMode: false,
          baseUrl: '',
          tokenHint: '',
          connection: null,
          scopes: [],
          canWrite: false,
          error: '指定された URL は Andiamo 同期サーバーではありません（API が見つかりません）。',
        };
      }
      return createStaticSyncStatus();
    }
    return parseApiResponse<SyncStatus>(res);
  } catch {
    if (remoteConfigured) {
      return {
        configured: true,
        connected: false,
        staticMode: false,
        baseUrl: '',
        tokenHint: '',
        connection: null,
        scopes: [],
        canWrite: false,
        error: '同期サーバーへ接続できませんでした。URL・HTTPS設定・サーバーの起動状態を確認してください。',
      };
    }
    return createStaticSyncStatus();
  }
}

export async function saveSyncConfig(baseUrl: string, token: string): Promise<SyncStatus> {
  const res = await fetch(resolveApiUrl('/api/sync/config'), {
    method: 'POST',
    headers: buildApiHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ baseUrl, token }),
  });
  return parseApiResponse<SyncStatus>(res);
}

export async function disconnectSync(): Promise<SyncStatus> {
  const res = await fetch(resolveApiUrl('/api/sync/config'), {
    method: 'POST',
    headers: buildApiHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ disconnect: true }),
  });
  return parseApiResponse<SyncStatus>(res);
}

export async function fetchSpotImages(path = '/'): Promise<{
  path: string;
  entries: SpotDirectoryEntry[];
  total: number;
}> {
  const url = resolveApiUrl(`/api/sync/spot-images?path=${encodeURIComponent(path)}`);
  const res = await fetch(url, { cache: 'no-store', headers: buildApiHeaders() });
  return parseApiResponse(res);
}

export async function uploadPhotoToSpot(
  blob: Blob,
  filename: string,
  mimeType: string,
): Promise<{ filename: string; spotPath: string }> {
  const res = await fetch(resolveApiUrl('/api/sync/photos'), {
    method: 'POST',
    headers: buildApiHeaders({
      'Content-Type': mimeType || blob.type || 'image/jpeg',
      'X-Filename': filename.replace(/[^A-Za-z0-9._-]/g, '_'),
    }),
    body: blob,
  });
  return parseApiResponse(res);
}

export async function deletePhotoFromSpot(spotPath: string): Promise<void> {
  if (!spotPath.startsWith('/photos/')) return;
  const filename = spotPath.slice('/photos/'.length);
  const res = await fetch(
    resolveApiUrl(`/api/sync/photo?filename=${encodeURIComponent(filename)}`),
    {
      method: 'DELETE',
      headers: buildApiHeaders(),
    },
  );
  await parseApiResponse(res);
}

function toTimestamp(iso?: string): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

function mergeEntitiesById<
  T extends { id: string; updatedAt: string; deletedAt?: string },
>(localList: T[], remoteList: T[]): T[] {
  const map = new Map<string, T>();
  for (const item of remoteList) {
    map.set(item.id, item);
  }
  for (const localItem of localList) {
    const remoteItem = map.get(localItem.id);
    if (!remoteItem) {
      map.set(localItem.id, localItem);
      continue;
    }
    const localTime = Math.max(toTimestamp(localItem.updatedAt), toTimestamp(localItem.deletedAt));
    const remoteTime = Math.max(toTimestamp(remoteItem.updatedAt), toTimestamp(remoteItem.deletedAt));
    map.set(localItem.id, localTime >= remoteTime ? localItem : remoteItem);
  }
  return Array.from(map.values()).sort(
    (a, b) => toTimestamp(b.updatedAt) - toTimestamp(a.updatedAt),
  );
}

export function mergeAndiamoData(local: AndiamoData, remote: AndiamoData | null): AndiamoData {
  if (!remote || !Array.isArray(remote.spots)) {
    return {
      ...local,
      communities: ensureCommunities(local.communities),
    };
  }

  const mergedSpots = mergeEntitiesById(local.spots, remote.spots);
  const mergedCommunities = ensureCommunities(
    mergeEntitiesById(
      ensureCommunities(local.communities),
      Array.isArray(remote.communities) ? remote.communities : [],
    ),
  );

  const maxUpdated = Math.max(toTimestamp(local.updatedAt), toTimestamp(remote.updatedAt));
  return {
    version: 1,
    updatedAt: maxUpdated > 0 ? new Date(maxUpdated).toISOString() : new Date().toISOString(),
    communities: mergedCommunities,
    spots: mergedSpots,
  };
}

export interface SyncExecutionResult {
  data: AndiamoData;
  readOnly: boolean;
  uploadedPhotos: number;
  message: string;
}

export async function syncWithCreatorSpot(
  localData: AndiamoData,
  canWrite: boolean,
): Promise<SyncExecutionResult> {
  const remoteResp = await fetch(resolveApiUrl('/api/sync/data'), {
    cache: 'no-store',
    headers: buildApiHeaders(),
  });
  const { data: remoteData } = await parseApiResponse<{
    exists: boolean;
    data: AndiamoData | null;
  }>(remoteResp);

  const merged = mergeAndiamoData(localData, remoteData);
  let uploadedPhotos = 0;

  if (canWrite) {
    const updatedSpots: Spot[] = [];
    for (const spot of merged.spots) {
      if (spot.deletedAt) {
        updatedSpots.push(spot);
        continue;
      }

      let spotChanged = false;
      const updatedPhotos = [];
      for (const photo of spot.photos) {
        if (photo.source === 'local' && photo.localKey) {
          const localRecord = await getLocalPhoto(photo.localKey);
          if (localRecord) {
            const uploaded = await uploadPhotoToSpot(
              localRecord.blob,
              localRecord.filename,
              localRecord.mimeType,
            );
            updatedPhotos.push({
              ...photo,
              source: 'spot_upload' as const,
              spotPath: uploaded.spotPath,
              filename: uploaded.filename,
            });
            uploadedPhotos += 1;
            spotChanged = true;
            continue;
          }
        }
        updatedPhotos.push(photo);
      }

      updatedSpots.push(
        spotChanged
          ? { ...spot, photos: updatedPhotos, updatedAt: new Date().toISOString() }
          : spot,
      );
    }

    const finalData: AndiamoData = {
      version: 1,
      updatedAt: new Date().toISOString(),
      communities: ensureCommunities(merged.communities),
      spots: updatedSpots,
    };

    const putRes = await fetch(resolveApiUrl('/api/sync/data'), {
      method: 'PUT',
      headers: buildApiHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(finalData),
    });
    await parseApiResponse(putRes);
    await saveLocalData(finalData);

    return {
      data: finalData,
      readOnly: false,
      uploadedPhotos,
      message:
        uploadedPhotos > 0
          ? `Creator Spot と同期しました（写真 ${uploadedPhotos} 枚をアップロード）。`
          : 'Creator Spot と同期しました。',
    };
  }

  await saveLocalData(merged);
  return {
    data: merged,
    readOnly: true,
    uploadedPhotos: 0,
    message: '読み取り専用キーのため、Creator Spot のデータを取得して反映しました。',
  };
}
