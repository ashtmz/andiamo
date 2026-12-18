import type { Spot } from '../types';
import { getSpotImportance, IMPORTANCE_WEIGHT } from './constants';

export type SortOption =
  | 'updated'
  | 'importance'
  | 'frequent'
  | 'rating'
  | 'visitDate'
  | 'visitCount'
  | 'created'
  | 'name';

export type SortOrder = 'asc' | 'desc';

export interface SortOptionMeta {
  id: SortOption;
  label: string;
  defaultOrder: SortOrder;
}

export const SORT_OPTIONS: SortOptionMeta[] = [
  { id: 'updated', label: '更新日順', defaultOrder: 'desc' },
  { id: 'importance', label: '重要度順', defaultOrder: 'desc' },
  { id: 'frequent', label: 'よく行くスポット優先', defaultOrder: 'desc' },
  { id: 'rating', label: '評価順', defaultOrder: 'desc' },
  { id: 'visitDate', label: '最終訪問日順', defaultOrder: 'desc' },
  { id: 'visitCount', label: '訪問回数順', defaultOrder: 'desc' },
  { id: 'created', label: '登録日順', defaultOrder: 'desc' },
  { id: 'name', label: '名前順', defaultOrder: 'asc' },
];

export function getDefaultSortOrder(sortBy: SortOption): SortOrder {
  return SORT_OPTIONS.find((item) => item.id === sortBy)?.defaultOrder ?? 'desc';
}

export function getLatestVisitDate(spot: Spot): string {
  let latest = '';
  for (const visit of spot.visits) {
    if (visit.date && visit.date > latest) {
      latest = visit.date;
    }
  }
  return latest;
}

export function getMaxVisitRating(spot: Spot): number {
  let max = 0;
  for (const visit of spot.visits) {
    if (visit.rating > max) {
      max = visit.rating;
    }
  }
  return max;
}

export function sortSpots(spots: Spot[], sortBy: SortOption, sortOrder: SortOrder): Spot[] {
  const dir = sortOrder === 'asc' ? 1 : -1;

  return [...spots].sort((a, b) => {
    let cmp = 0;

    switch (sortBy) {
      case 'name':
        cmp = a.name.localeCompare(b.name, 'ja') * dir;
        break;
      case 'updated':
        cmp = a.updatedAt.localeCompare(b.updatedAt) * dir;
        break;
      case 'created':
        cmp = a.createdAt.localeCompare(b.createdAt) * dir;
        break;
      case 'importance': {
        const aImp = getSpotImportance(a);
        const bImp = getSpotImportance(b);
        const aW = aImp ? IMPORTANCE_WEIGHT[aImp] : 0;
        const bW = bImp ? IMPORTANCE_WEIGHT[bImp] : 0;
        if ((aW === 0) !== (bW === 0)) {
          // 未設定のスポットは昇順・降順にかかわらず末尾に配置する
          cmp = aW === 0 ? 1 : -1;
        } else {
          cmp = (aW - bW) * dir;
        }
        break;
      }
      case 'frequent': {
        const aFreq = a.isFrequent ? 1 : 0;
        const bFreq = b.isFrequent ? 1 : 0;
        if (aFreq !== bFreq) {
          cmp = (aFreq - bFreq) * dir;
        } else if (a.visits.length !== b.visits.length) {
          cmp = b.visits.length - a.visits.length;
        }
        break;
      }
      case 'rating': {
        const aRating = getMaxVisitRating(a);
        const bRating = getMaxVisitRating(b);
        if ((aRating === 0) !== (bRating === 0)) {
          cmp = aRating === 0 ? 1 : -1;
        } else {
          cmp = (aRating - bRating) * dir;
        }
        break;
      }
      case 'visitDate': {
        const aDate = getLatestVisitDate(a);
        const bDate = getLatestVisitDate(b);
        if (!aDate !== !bDate) {
          cmp = !aDate ? 1 : -1;
        } else if (aDate && bDate) {
          cmp = aDate.localeCompare(bDate) * dir;
        }
        break;
      }
      case 'visitCount':
        cmp = (a.visits.length - b.visits.length) * dir;
        break;
    }

    if (cmp !== 0) return cmp;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}
