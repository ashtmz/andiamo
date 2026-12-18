import type { Spot, SpotPhoto, VisitLog } from '../types';
import { createId, getSpotImportance } from './constants';

export type SpotCopyFilter = 'all' | 'want' | 'visited' | 'frequent' | 'importance_high';

export interface CopySpotOptions {
  includeVisits?: boolean;
  includePhotos?: boolean;
  skipDuplicates?: boolean;
}

export type LocalPhotoCloner = (sourceLocalKey: string) => Promise<string | undefined>;

export function filterSpotsForCopy(spots: Spot[], filter: SpotCopyFilter): Spot[] {
  switch (filter) {
    case 'want':
      return spots.filter((s) => s.status === 'want');
    case 'visited':
      return spots.filter((s) => s.status === 'visited');
    case 'frequent':
      return spots.filter((s) => Boolean(s.isFrequent));
    case 'importance_high':
      return spots.filter((s) => getSpotImportance(s) === 'high');
    case 'all':
    default:
      return spots;
  }
}

export function normalizeSpotNameKey(name: string): string {
  return name.trim().toLowerCase();
}

export function partitionDuplicateSpots(
  sourceSpots: Spot[],
  targetSpots: Spot[],
  skipDuplicates: boolean,
): { toCopy: Spot[]; skippedCount: number } {
  if (!skipDuplicates) {
    return { toCopy: sourceSpots, skippedCount: 0 };
  }
  const existingNames = new Set(targetSpots.map((s) => normalizeSpotNameKey(s.name)));
  const toCopy: Spot[] = [];
  let skippedCount = 0;

  for (const spot of sourceSpots) {
    const key = normalizeSpotNameKey(spot.name);
    if (existingNames.has(key)) {
      skippedCount += 1;
    } else {
      toCopy.push(spot);
    }
  }
  return { toCopy, skippedCount };
}

export async function cloneSpotForCommunity(
  spot: Spot,
  targetCommunityId: string,
  options: CopySpotOptions = {},
  cloneLocalPhoto?: LocalPhotoCloner,
): Promise<Spot> {
  const includeVisits = options.includeVisits ?? true;
  const includePhotos = options.includePhotos ?? true;
  const now = new Date().toISOString();

  const nextVisits: VisitLog[] = includeVisits
    ? spot.visits.map((v) => ({ ...v, id: createId('visit') }))
    : [];

  const nextStatus = includeVisits ? spot.status : 'want';
  const importance = getSpotImportance(spot);

  const nextPhotos: SpotPhoto[] = [];
  if (includePhotos) {
    for (const photo of spot.photos) {
      let clonedLocalKey: string | undefined;
      if (photo.localKey && cloneLocalPhoto) {
        try {
          clonedLocalKey = await cloneLocalPhoto(photo.localKey);
        } catch {
          clonedLocalKey = undefined;
        }
      }

      if (!clonedLocalKey && !photo.spotPath) {
        continue;
      }

      // 元スポットのアップロード写真をコピー先からの削除で消さないよう参照扱い(spot_existing)にする
      const nextSource: SpotPhoto['source'] = photo.spotPath
        ? 'spot_existing'
        : 'local';

      nextPhotos.push({
        ...photo,
        id: createId('photo'),
        source: nextSource,
        localKey: clonedLocalKey,
        createdAt: now,
      });
    }
  }

  return {
    ...spot,
    id: createId('spot'),
    communityId: targetCommunityId,
    status: nextStatus,
    importance,
    isFrequent: spot.isFrequent || undefined,
    priority: nextStatus === 'want' ? importance : undefined,
    tags: [...spot.tags],
    visits: nextVisits,
    photos: nextPhotos,
    createdAt: now,
    updatedAt: now,
    deletedAt: undefined,
  };
}
