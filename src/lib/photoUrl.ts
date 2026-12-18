import { useEffect, useState } from 'react';
import type { SpotPhoto } from '../types';
import { isStaticDeployment } from './constants';
import { getLocalPhoto } from './localDb';
import {
  buildApiHeaders,
  hasRemoteSyncServer,
  hasSyncAuthKey,
  resolveApiUrl,
} from './syncEndpoint';

export function getSpotRemotePhotoUrl(spotPath: string, size?: number): string {
  const params = new URLSearchParams({ path: spotPath });
  if (size) params.set('size', String(size));
  return resolveApiUrl(`/api/sync/photo?${params.toString()}`);
}

async function fetchRemoteBlobUrl(
  spotPath: string,
  size: number,
  signal: AbortSignal,
): Promise<string | null> {
  const url = getSpotRemotePhotoUrl(spotPath, size);
  const res = await fetch(url, {
    headers: buildApiHeaders(),
    signal,
  });
  if (!res.ok) return null;
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export function useRemotePhotoSrc(spotPath: string | undefined, size = 512): string | null {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!spotPath || (isStaticDeployment() && !hasRemoteSyncServer())) {
      setSrc(null);
      return;
    }

    const requiresAuthFetch = hasRemoteSyncServer() || hasSyncAuthKey();
    if (!requiresAuthFetch) {
      setSrc(getSpotRemotePhotoUrl(spotPath, size));
      return;
    }

    const controller = new AbortController();
    let revokedUrl: string | null = null;
    let active = true;

    async function load() {
      try {
        const blobUrl = await fetchRemoteBlobUrl(spotPath!, size, controller.signal);
        if (active && blobUrl) {
          revokedUrl = blobUrl;
          setSrc(blobUrl);
        } else if (blobUrl) {
          URL.revokeObjectURL(blobUrl);
        }
      } catch {
        if (active) setSrc(null);
      }
    }

    void load();

    return () => {
      active = false;
      controller.abort();
      if (revokedUrl) {
        URL.revokeObjectURL(revokedUrl);
      }
    };
  }, [spotPath, size]);

  return src;
}

export function usePhotoSrc(photo: SpotPhoto | undefined, size = 1024): string | null {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!photo) {
      setSrc(null);
      return;
    }

    const controller = new AbortController();
    let revokedUrl: string | null = null;
    let active = true;

    async function resolveSrc() {
      if (!photo) return;
      if (photo.localKey) {
        try {
          const localRecord = await getLocalPhoto(photo.localKey);
          if (localRecord && active) {
            revokedUrl = URL.createObjectURL(localRecord.blob);
            setSrc(revokedUrl);
            return;
          }
        } catch {
          // ローカルになければリモートへフォールバック
        }
      }

      if (photo.spotPath && active && (!isStaticDeployment() || hasRemoteSyncServer())) {
        if (hasRemoteSyncServer() || hasSyncAuthKey()) {
          try {
            const blobUrl = await fetchRemoteBlobUrl(photo.spotPath, size, controller.signal);
            if (active && blobUrl) {
              revokedUrl = blobUrl;
              setSrc(blobUrl);
            } else if (blobUrl) {
              URL.revokeObjectURL(blobUrl);
            }
          } catch {
            if (active) setSrc(null);
          }
          return;
        }
        setSrc(getSpotRemotePhotoUrl(photo.spotPath, size));
      } else if (active) {
        setSrc(null);
      }
    }

    void resolveSrc();

    return () => {
      active = false;
      controller.abort();
      if (revokedUrl) {
        URL.revokeObjectURL(revokedUrl);
      }
    };
  }, [photo?.id, photo?.localKey, photo?.spotPath, size]);

  return src;
}
