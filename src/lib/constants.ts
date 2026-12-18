import type {
  Community,
  MapStyleId,
  RevisitIntent,
  Spot,
  SpotCategory,
  SpotImportance,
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

export interface ImportanceMeta {
  id: SpotImportance;
  label: string;
  shortLabel: string;
  color: string;
  bgColor: string;
  borderColor: string;
}

export const IMPORTANCE_OPTIONS: ImportanceMeta[] = [
  {
    id: 'high',
    label: '重要度：高',
    shortLabel: '重要・高',
    color: '#b91c1c',
    bgColor: '#fef2f2',
    borderColor: '#fecaca',
  },
  {
    id: 'medium',
    label: '重要度：中',
    shortLabel: '重要・中',
    color: '#b45309',
    bgColor: '#fffbeb',
    borderColor: '#fde68a',
  },
  {
    id: 'low',
    label: '重要度：低',
    shortLabel: '重要・低',
    color: '#475569',
    bgColor: '#f1f5f9',
    borderColor: '#cbd5e1',
  },
];

export const IMPORTANCE_MAP: Record<SpotImportance, ImportanceMeta> = Object.fromEntries(
  IMPORTANCE_OPTIONS.map((item) => [item.id, item]),
) as Record<SpotImportance, ImportanceMeta>;

export const IMPORTANCE_LABELS: Record<SpotImportance, string> = {
  high: '重要度：高',
  medium: '重要度：中',
  low: '重要度：低',
};

export const IMPORTANCE_WEIGHT: Record<SpotImportance, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

export function getSpotImportance(
  spot: Pick<Spot, 'importance' | 'priority'>,
): SpotImportance | undefined {
  return spot.importance ?? spot.priority;
}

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

const SLUG_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function createCommunitySlug(): string {
  const len = 12;
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(len);
    crypto.getRandomValues(bytes);
    let out = '';
    for (let i = 0; i < len; i += 1) {
      out += SLUG_ALPHABET[bytes[i] % SLUG_ALPHABET.length];
    }
    return out;
  }
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += SLUG_ALPHABET[Math.floor(Math.random() * SLUG_ALPHABET.length)];
  }
  return out;
}

export function deriveLegacySlug(id: string): string {
  let h1 = 2166136261;
  let h2 = 3735928559;
  for (let i = 0; i < id.length; i += 1) {
    const ch = id.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 16777619);
    h2 = Math.imul(h2 ^ (ch + i), 2246822519);
  }
  let out = '';
  let state = (h1 >>> 0) + (h2 >>> 0) * 7;
  for (let i = 0; i < 12; i += 1) {
    state = (Math.imul(state ^ (state >>> 13), 1597334677) >>> 0) + i * 31;
    out += SLUG_ALPHABET[Math.abs(state) % SLUG_ALPHABET.length];
  }
  return out;
}

export function createDefaultCommunity(): Community {
  const epoch = new Date(0).toISOString();
  return {
    id: DEFAULT_COMMUNITY_ID,
    slug: deriveLegacySlug(DEFAULT_COMMUNITY_ID),
    name: '個人',
    description: '自分の旅・お出かけスポット',
    color: '#0d9488',
    mapStyle: 'standard',
    createdAt: epoch,
    updatedAt: epoch,
  };
}

export function ensureCommunities(communities?: Community[]): Community[] {
  let list = Array.isArray(communities) ? communities : [];
  const hasActive = list.some((c) => !c.deletedAt);
  if (!hasActive) {
    const hasDefault = list.some((c) => c.id === DEFAULT_COMMUNITY_ID);
    list = hasDefault
      ? list.map((c) =>
          c.id === DEFAULT_COMMUNITY_ID ? { ...c, deletedAt: undefined } : c,
        )
      : [createDefaultCommunity(), ...list];
  }

  const usedSlugs = new Set<string>();
  return list.map((c) => {
    let candidate =
      typeof c.slug === 'string' && /^[A-Za-z0-9_-]{3,64}$/.test(c.slug)
        ? c.slug
        : deriveLegacySlug(c.id);
    if (usedSlugs.has(candidate)) {
      let idx = 2;
      while (usedSlugs.has(`${candidate}${idx}`)) idx += 1;
      candidate = `${candidate}${idx}`;
    }
    usedSlugs.add(candidate);
    if (candidate === c.slug) return c;
    return { ...c, slug: candidate };
  });
}

export const DEFAULT_PUBLIC_SITE_URL = 'https://ashtmz.github.io/andiamo/';
const PUBLIC_URL_STORAGE_KEY = 'andiamo-public-base-url';

function getViteEnv(): Record<string, string | undefined> {
  return (import.meta as unknown as { env?: Record<string, string | undefined> }).env || {};
}

export function isStaticDeployment(): boolean {
  const env = getViteEnv();
  if (env.VITE_STATIC_MODE === 'true') return true;
  if ((env.BASE_URL || '/') !== '/') return true;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname || '';
    if (host.endsWith('.github.io') || window.location.protocol === 'file:') {
      return true;
    }
  }
  return false;
}

export function isLocalHostname(hostname: string): boolean {
  const lower = (hostname || '').toLowerCase();
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local')
  );
}

export interface CommunityRouteInfo {
  slug: string | null;
  sharePayload: string | null;
}

export function parseCommunitySlugFromPath(pathname: string): string | null {
  const match = /(?:^|\/)c\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
  return match ? match[1] : null;
}

export function parseCommunityRouteFromLocation(
  loc: { pathname: string; hash: string; search?: string } = window.location,
): CommunityRouteInfo {
  const hashMatch = /^#\/c\/([A-Za-z0-9_-]+)\/?(?:\?(.*))?$/.exec(loc.hash || '');
  if (hashMatch) {
    const sharePayload = hashMatch[2]
      ? new URLSearchParams(hashMatch[2]).get('d') || null
      : null;
    return { slug: hashMatch[1], sharePayload };
  }
  const pathSlug = parseCommunitySlugFromPath(loc.pathname || '');
  if (pathSlug) {
    const sharePayload = loc.search
      ? new URLSearchParams(loc.search).get('d') || null
      : null;
    return { slug: pathSlug, sharePayload };
  }
  return { slug: null, sharePayload: null };
}

export function parseCommunitySlugFromLocation(
  loc: { pathname: string; hash: string; search?: string } = window.location,
): string | null {
  return parseCommunityRouteFromLocation(loc).slug;
}

export function shouldUseHashRouting(): boolean {
  if (isStaticDeployment()) return true;
  if (typeof window !== 'undefined' && /^#\/c\//.test(window.location.hash || '')) {
    return true;
  }
  return false;
}

export function getAppBasePath(): string {
  const base = getViteEnv().BASE_URL || '/';
  if (base && base.startsWith('/')) {
    return base.endsWith('/') ? base : `${base}/`;
  }
  if (typeof window !== 'undefined') {
    const stripped = window.location.pathname.replace(/(?:^|\/)c\/[A-Za-z0-9_-]+\/?$/, '');
    if (!stripped || stripped === '/') return '/';
    return stripped.endsWith('/') ? stripped : `${stripped}/`;
  }
  return '/';
}

export function normalizePublicBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    parsed.hash = '';
    parsed.search = '';
    let path = parsed.pathname.replace(/(?:^|\/)c\/[A-Za-z0-9_-]+\/?$/, '');
    if (!path.endsWith('/')) path += '/';
    return `${parsed.origin}${path}`;
  } catch {
    return '';
  }
}

export function getSavedPublicBaseUrl(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    const saved = localStorage.getItem(PUBLIC_URL_STORAGE_KEY) || '';
    return normalizePublicBaseUrl(saved);
  } catch {
    return '';
  }
}

export function savePublicBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(PUBLIC_URL_STORAGE_KEY);
      } catch {
        // ignore storage errors
      }
    }
    return '';
  }
  const normalized = normalizePublicBaseUrl(trimmed);
  if (!normalized) return '';
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(PUBLIC_URL_STORAGE_KEY, normalized);
    } catch {
      // ignore storage errors
    }
  }
  return normalized;
}

export function getEffectivePublicBaseUrl(): string {
  const saved = getSavedPublicBaseUrl();
  if (saved) return saved;

  const envUrl = normalizePublicBaseUrl(getViteEnv().VITE_PUBLIC_SITE_URL || '');
  if (envUrl) return envUrl;

  if (
    typeof window !== 'undefined' &&
    window.location.protocol.startsWith('http') &&
    !isLocalHostname(window.location.hostname || '')
  ) {
    return `${window.location.origin}${getAppBasePath()}`;
  }

  return DEFAULT_PUBLIC_SITE_URL;
}

export function buildCommunityUrl(
  slug: string,
  baseUrlOverride?: string,
  sharePayload?: string,
): string {
  const base =
    (baseUrlOverride ? normalizePublicBaseUrl(baseUrlOverride) : '') ||
    getEffectivePublicBaseUrl();
  const baseRoute = `${base}#/c/${encodeURIComponent(slug)}`;
  if (sharePayload) {
    return `${baseRoute}?d=${encodeURIComponent(sharePayload)}`;
  }
  return baseRoute;
}

export function formatCommunityRouteLabel(slug: string): string {
  return `#/c/${slug}`;
}

export function getDescendantCommunityIds(
  rootId: string,
  activeCommunities: Community[],
): Set<string> {
  const result = new Set<string>([rootId]);
  const childrenByParent = new Map<string, string[]>();
  for (const c of activeCommunities) {
    if (!c.parentId) continue;
    const arr = childrenByParent.get(c.parentId) || [];
    arr.push(c.id);
    childrenByParent.set(c.parentId, arr);
  }
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const children = childrenByParent.get(current) || [];
    for (const childId of children) {
      if (!result.has(childId)) {
        result.add(childId);
        queue.push(childId);
      }
    }
  }
  return result;
}

export function getScopedCommunities(
  rootId: string | null,
  activeCommunities: Community[],
): Community[] {
  if (!rootId) return activeCommunities;
  const allowed = getDescendantCommunityIds(rootId, activeCommunities);
  return activeCommunities.filter((c) => allowed.has(c.id));
}

export function sortCommunitiesHierarchically(
  communities: Community[],
  rootId: string | null = null,
): Array<{ community: Community; depth: number }> {
  const byId = new Map(communities.map((c) => [c.id, c]));
  const childrenMap = new Map<string | null, Community[]>();

  for (const c of communities) {
    const hasValidParent = Boolean(c.parentId && byId.has(c.parentId) && c.parentId !== c.id);
    const parentKey = rootId && c.id === rootId ? null : hasValidParent ? c.parentId! : null;
    const arr = childrenMap.get(parentKey) || [];
    arr.push(c);
    childrenMap.set(parentKey, arr);
  }

  const visited = new Set<string>();
  const out: Array<{ community: Community; depth: number }> = [];

  function walk(parentKey: string | null, depth: number) {
    const nodes = childrenMap.get(parentKey) || [];
    for (const node of nodes) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      out.push({ community: node, depth });
      walk(node.id, depth + 1);
    }
  }

  walk(null, 0);

  for (const c of communities) {
    if (!visited.has(c.id)) {
      out.push({ community: c, depth: 0 });
    }
  }
  return out;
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
