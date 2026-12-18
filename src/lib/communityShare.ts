import type {
  AndiamoData,
  Community,
  MapStyleId,
  RevisitIntent,
  Spot,
  SpotCategory,
  SpotImportance,
  SpotStatus,
  VisitLog,
} from '../types';
import {
  CATEGORY_MAP,
  createId,
  ensureCommunities,
  getScopedCommunities,
  getSpotImportance,
  MAP_STYLE_MAP,
  resolveSpotCommunityId,
} from './constants';

export const MAX_SHARE_PAYLOAD_CHARS = 14000;

interface CompactCommunity {
  i: string;
  s: string;
  p?: string;
  n: string;
  d?: string;
  cl: string;
  m: MapStyleId;
  ca: string;
  ua: string;
}

interface CompactVisit {
  i: string;
  dt: string;
  r: number;
  m?: string;
  rv: RevisitIntent;
  ca: string;
}

interface CompactSpot {
  i: string;
  ci?: string;
  n: string;
  st: SpotStatus;
  cat: SpotCategory;
  ar: string;
  ad?: string;
  la?: number;
  ln?: number;
  u?: string;
  me?: string;
  im?: SpotImportance;
  fr?: 1;
  tg?: string[];
  vs?: CompactVisit[];
  ca: string;
  ua: string;
}

interface CompactSharePayload {
  v: 1;
  c: CompactCommunity[];
  sp: CompactSpot[];
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64url: string): Uint8Array | null {
  try {
    let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4 !== 0) {
      b64 += '=';
    }
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function readStreamBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function compressBytes(bytes: Uint8Array): Promise<{ prefix: 'z' | 'u'; bytes: Uint8Array }> {
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      await writer.write(new Uint8Array(bytes));
      await writer.close();
      const compressed = await readStreamBytes(cs.readable);
      if (compressed.byteLength > 0 && compressed.byteLength < bytes.byteLength) {
        return { prefix: 'z', bytes: compressed };
      }
    } catch {
      // 非圧縮へフォールバック
    }
  }
  return { prefix: 'u', bytes };
}

async function decompressBytes(prefix: string, bytes: Uint8Array): Promise<Uint8Array | null> {
  if (prefix === 'u') return bytes;
  if (prefix === 'z' && typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      await writer.write(new Uint8Array(bytes));
      await writer.close();
      return await readStreamBytes(ds.readable);
    } catch {
      return null;
    }
  }
  return null;
}

function sanitizeHttpUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : undefined;
}

export function buildCompactShareObject(
  rootCommunityId: string,
  activeCommunities: Community[],
  activeSpots: Spot[],
  maxSpots?: number,
): CompactSharePayload | null {
  const scoped = getScopedCommunities(rootCommunityId, activeCommunities);
  if (scoped.length === 0) return null;
  const scopedIds = new Set(scoped.map((c) => c.id));

  const scopedSpots = activeSpots
    .filter((s) => !s.deletedAt && scopedIds.has(resolveSpotCommunityId(s, activeCommunities)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const targetSpots = typeof maxSpots === 'number' ? scopedSpots.slice(0, maxSpots) : scopedSpots;

  return {
    v: 1,
    c: scoped.map((c) => {
      const item: CompactCommunity = {
        i: c.id,
        s: c.slug,
        n: c.name,
        cl: c.color,
        m: c.mapStyle,
        ca: c.createdAt,
        ua: c.updatedAt,
      };
      if (c.parentId && scopedIds.has(c.parentId)) item.p = c.parentId;
      if (c.description) item.d = c.description;
      return item;
    }),
    sp: targetSpots.map((s) => {
      const importance = getSpotImportance(s);
      const item: CompactSpot = {
        i: s.id,
        ci: resolveSpotCommunityId(s, activeCommunities),
        n: s.name,
        st: s.status,
        cat: s.category,
        ar: s.area,
        ca: s.createdAt,
        ua: s.updatedAt,
      };
      if (s.address) item.ad = s.address;
      if (typeof s.lat === 'number' && typeof s.lng === 'number') {
        item.la = Number(s.lat.toFixed(6));
        item.ln = Number(s.lng.toFixed(6));
      }
      const safeUrl = sanitizeHttpUrl(s.url);
      if (safeUrl) item.u = safeUrl;
      if (s.memo) item.me = s.memo;
      if (importance) item.im = importance;
      if (s.isFrequent) item.fr = 1;
      if (s.tags.length > 0) item.tg = s.tags;
      if (s.visits.length > 0) {
        item.vs = s.visits.map((v) => {
          const cv: CompactVisit = {
            i: v.id,
            dt: v.date,
            r: v.rating,
            rv: v.revisitIntent,
            ca: v.createdAt,
          };
          if (v.memo) cv.m = v.memo;
          return cv;
        });
      }
      return item;
    }),
  };
}

export function encodeCommunitySharePayloadSync(
  rootCommunityId: string,
  activeCommunities: Community[],
  activeSpots: Spot[],
): string {
  const initial = buildCompactShareObject(rootCommunityId, activeCommunities, activeSpots);
  if (!initial) return '';

  const textEncoder = new TextEncoder();
  let limit = initial.sp.length;

  while (limit >= 0) {
    const obj =
      limit === initial.sp.length
        ? initial
        : buildCompactShareObject(rootCommunityId, activeCommunities, activeSpots, limit)!;
    const encoded = `u.${bytesToBase64Url(textEncoder.encode(JSON.stringify(obj)))}`;
    if (encoded.length <= MAX_SHARE_PAYLOAD_CHARS || limit === 0) {
      return encoded;
    }
    limit = limit > 20 ? Math.floor(limit * 0.65) : limit > 1 ? Math.floor(limit / 2) : 0;
  }
  return '';
}

export async function encodeCommunitySharePayload(
  rootCommunityId: string,
  activeCommunities: Community[],
  activeSpots: Spot[],
): Promise<string> {
  const initial = buildCompactShareObject(rootCommunityId, activeCommunities, activeSpots);
  if (!initial) return '';

  const textEncoder = new TextEncoder();
  let limit = initial.sp.length;

  while (limit >= 0) {
    const obj =
      limit === initial.sp.length
        ? initial
        : buildCompactShareObject(rootCommunityId, activeCommunities, activeSpots, limit)!;
    const rawBytes = textEncoder.encode(JSON.stringify(obj));
    const { prefix, bytes } = await compressBytes(rawBytes);
    const encoded = `${prefix}.${bytesToBase64Url(bytes)}`;
    if (encoded.length <= MAX_SHARE_PAYLOAD_CHARS || limit === 0) {
      return encoded;
    }
    limit = limit > 20 ? Math.floor(limit * 0.65) : limit > 1 ? Math.floor(limit / 2) : 0;
  }
  return '';
}

function isValidImportance(val: unknown): val is SpotImportance {
  return val === 'high' || val === 'medium' || val === 'low';
}

function isValidRevisit(val: unknown): val is RevisitIntent {
  return val === 'definitely' || val === 'maybe' || val === 'satisfied';
}

export async function decodeCommunitySharePayload(encoded: string): Promise<AndiamoData | null> {
  if (typeof encoded !== 'string') return null;
  const dotIdx = encoded.indexOf('.');
  if (dotIdx !== 1) return null;

  const prefix = encoded.slice(0, 1);
  const body = encoded.slice(2);
  if (!body) return null;

  const rawBytes = base64UrlToBytes(body);
  if (!rawBytes) return null;

  const bytes = await decompressBytes(prefix, rawBytes);
  if (!bytes) return null;

  let parsed: CompactSharePayload;
  try {
    const jsonText = new TextDecoder().decode(bytes);
    parsed = JSON.parse(jsonText) as CompactSharePayload;
  } catch {
    return null;
  }

  if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.c) || parsed.c.length === 0) {
    return null;
  }

  const now = new Date().toISOString();
  const communities: Community[] = ensureCommunities(
    parsed.c
      .filter((c) => c && typeof c.i === 'string' && typeof c.n === 'string')
      .map((c) => ({
        id: c.i,
        slug: typeof c.s === 'string' ? c.s : '',
        parentId: typeof c.p === 'string' ? c.p : undefined,
        name: c.n.trim() || '共有コミュニティ',
        description: typeof c.d === 'string' ? c.d : undefined,
        color: typeof c.cl === 'string' && c.cl ? c.cl : '#0d9488',
        mapStyle: c.m && c.m in MAP_STYLE_MAP ? c.m : 'standard',
        createdAt: typeof c.ca === 'string' ? c.ca : now,
        updatedAt: typeof c.ua === 'string' ? c.ua : now,
      })),
  );

  const spots: Spot[] = Array.isArray(parsed.sp)
    ? parsed.sp
        .filter((s) => s && typeof s.i === 'string' && typeof s.n === 'string')
        .map((s) => {
          const status: SpotStatus = s.st === 'visited' ? 'visited' : 'want';
          const category: SpotCategory = s.cat && s.cat in CATEGORY_MAP ? s.cat : 'other';
          const importance = isValidImportance(s.im) ? s.im : undefined;
          const visits: VisitLog[] = Array.isArray(s.vs)
            ? s.vs
                .filter((v) => v && typeof v.dt === 'string')
                .map((v) => ({
                  id: typeof v.i === 'string' && v.i ? v.i : createId('visit'),
                  date: v.dt,
                  rating:
                    typeof v.r === 'number' && Number.isFinite(v.r)
                      ? Math.max(1, Math.min(5, Math.round(v.r)))
                      : 4,
                  memo: typeof v.m === 'string' ? v.m : '',
                  revisitIntent: isValidRevisit(v.rv) ? v.rv : 'maybe',
                  createdAt: typeof v.ca === 'string' ? v.ca : now,
                }))
            : [];

          return {
            id: s.i,
            communityId: typeof s.ci === 'string' ? s.ci : communities[0]?.id,
            name: s.n,
            status,
            category,
            area: typeof s.ar === 'string' ? s.ar : '',
            address: typeof s.ad === 'string' ? s.ad : undefined,
            lat: typeof s.la === 'number' && Number.isFinite(s.la) ? s.la : undefined,
            lng: typeof s.ln === 'number' && Number.isFinite(s.ln) ? s.ln : undefined,
            url: sanitizeHttpUrl(s.u),
            memo: typeof s.me === 'string' ? s.me : '',
            importance,
            isFrequent: s.fr === 1 ? true : undefined,
            priority: status === 'want' ? importance : undefined,
            tags: Array.isArray(s.tg)
              ? s.tg.filter((t): t is string => typeof t === 'string' && Boolean(t))
              : [],
            visits,
            photos: [],
            createdAt: typeof s.ca === 'string' ? s.ca : now,
            updatedAt: typeof s.ua === 'string' ? s.ua : now,
          };
        })
    : [];

  let maxUpdated = 0;
  for (const c of communities) {
    const t = Date.parse(c.updatedAt);
    if (Number.isFinite(t) && t > maxUpdated) maxUpdated = t;
  }
  for (const s of spots) {
    const t = Date.parse(s.updatedAt);
    if (Number.isFinite(t) && t > maxUpdated) maxUpdated = t;
  }

  return {
    version: 1,
    updatedAt: maxUpdated > 0 ? new Date(maxUpdated).toISOString() : now,
    communities,
    spots,
  };
}
