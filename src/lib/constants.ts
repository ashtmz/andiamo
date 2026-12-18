import type {
  Community,
  MapStyleId,
  RevisitIntent,
  Spot,
  SpotCategory,
  SpotPriority,
  SpotStatus,
} from '../types';

export interface CategoryMeta {
  id: SpotCategory;
  label: string;
  color: string;
  bgColor: string;
}

export const CATEGORIES: CategoryMeta[] = [
  { id: 'gourmet', label: 'グルメ・カフェ', color: '#EA580C', bgColor: '#FFF7ED' },
  { id: 'scenic', label: '絶景・自然', color: '#059669', bgColor: '#ECFDF5' },
  { id: 'culture', label: '歴史・文化', color: '#7C3AED', bgColor: '#F5F3FF' },
  { id: 'stay', label: '宿・温泉', color: '#0284C7', bgColor: '#F0F9FF' },
  { id: 'shopping', label: 'お買い物・街歩き', color: '#DB2777', bgColor: '#FDF2F8' },
  { id: 'activity', label: 'アクティビティ', color: '#2563EB', bgColor: '#EFF6FF' },
  { id: 'other', label: 'その他', color: '#475569', bgColor: '#F1F5F9' },
];

export const CATEGORY_MAP: Record<SpotCategory, CategoryMeta> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c]),
) as Record<SpotCategory, CategoryMeta>;

export const STATUS_LABELS: Record<SpotStatus, string> = {
  want: '行きたい',
  visited: '行った',
};

export const PRIORITY_LABELS: Record<SpotPriority, string> = {
  high: '優先度：高',
  medium: '優先度：中',
  low: '優先度：低',
};

export const REVISIT_LABELS: Record<RevisitIntent, string> = {
  definitely: 'ぜひまた行きたい',
  maybe: '機会があれば再訪したい',
  satisfied: '一度行けて満足',
};

export const DEFAULT_COMMUNITY_ID = 'comm_personal';

export const COMMUNITY_COLORS = [
  '#0d9488',
  '#2563eb',
  '#e11d48',
  '#d97706',
  '#7c3aed',
  '#059669',
  '#0284c7',
  '#475569',
];

export interface MapStyleMeta {
  id: MapStyleId;
  label: string;
  description: string;
  url: string;
  attribution: string;
  maxNativeZoom: number;
  swatchBg: string;
}

export const MAP_STYLES: MapStyleMeta[] = [
  {
    id: 'standard',
    label: '標準マップ',
    description: '店舗名や道路が見やすい標準地図',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxNativeZoom: 19,
    swatchBg: '#e2e8f0',
  },
  {
    id: 'minimal',
    label: 'シンプル淡色',
    description: 'ピンや写真の色が映える控えめな地図',
    url: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    maxNativeZoom: 19,
    swatchBg: '#f1f5f9',
  },
  {
    id: 'gsi_pale',
    label: '淡色・日本（地理院）',
    description: '日本の地形・地名が読みやすい淡色地図',
    url: 'https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png',
    attribution: '出典：国土地理院',
    maxNativeZoom: 18,
    swatchBg: '#fef3c7',
  },
  {
    id: 'outdoor',
    label: '地形・アウトドア',
    description: '等高線や山・自然スポット向け',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors, SRTM | Style: &copy; OpenTopoMap',
    maxNativeZoom: 17,
    swatchBg: '#dcfce7',
  },
  {
    id: 'dark',
    label: 'ダークマップ',
    description: '夜景・バー・夜の街歩き向け',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    maxNativeZoom: 19,
    swatchBg: '#1e293b',
  },
];

export const MAP_STYLE_MAP: Record<MapStyleId, MapStyleMeta> = Object.fromEntries(
  MAP_STYLES.map((s) => [s.id, s]),
) as Record<MapStyleId, MapStyleMeta>;

export function createDefaultCommunity(): Community {
  const epoch = new Date(0).toISOString();
  return {
    id: DEFAULT_COMMUNITY_ID,
    name: '個人',
    description: '自分の旅・お出かけスポット',
    color: '#0d9488',
    mapStyle: 'standard',
    createdAt: epoch,
    updatedAt: epoch,
  };
}

export function ensureCommunities(communities?: Community[]): Community[] {
  const list = Array.isArray(communities) ? communities : [];
  const hasActive = list.some((c) => !c.deletedAt);
  if (hasActive) return list;
  const hasDefault = list.some((c) => c.id === DEFAULT_COMMUNITY_ID);
  if (hasDefault) {
    return list.map((c) =>
      c.id === DEFAULT_COMMUNITY_ID ? { ...c, deletedAt: undefined } : c,
    );
  }
  return [createDefaultCommunity(), ...list];
}

export function resolveSpotCommunityId(spot: Spot, activeCommunities: Community[]): string {
  if (spot.communityId && activeCommunities.some((c) => c.id === spot.communityId)) {
    return spot.communityId;
  }
  return activeCommunities[0]?.id || DEFAULT_COMMUNITY_ID;
}

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
