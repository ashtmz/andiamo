import { useEffect, useState } from 'react';
import type { SpotPhoto } from '../types';
import { isStaticDeployment } from './constants';
import { getLocalPhoto } from './localDb';

export function getSpotRemotePhotoUrl(spotPath: string, size?: number): string {
  const params = new URLSearchParams({ path: spotPath });
  if (size) params.set('size', String(size));
  return `/api/sync/photo?${params.toString()}`;
}

export function usePhotoSrc(photo: SpotPhoto | undefined, size = 1024): string | null {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!photo) {
      setSrc(null);
      return;
    }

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

      if (photo.spotPath && active && !isStaticDeployment()) {
        setSrc(getSpotRemotePhotoUrl(photo.spotPath, size));
      } else if (active) {
        setSrc(null);
      }
    }

    void resolveSrc();

    return () => {
      active = false;
      if (revokedUrl) {
        URL.revokeObjectURL(revokedUrl);
      }
    };
  }, [photo?.id, photo?.localKey, photo?.spotPath, size]);

  return src;
}
