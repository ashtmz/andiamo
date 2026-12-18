import { isAbortError, markGeoBackendUnavailable, shouldBypassGeoBackend } from './clientGeo';
import { buildApiHeaders, resolveApiUrl } from './syncEndpoint';

export type GoogleSubMapMode = 'roadmap' | 'satellite';

export interface ParsedGoogleMapsInfo {
  lat?: number;
  lng?: number;
  name?: string;
  query?: string;
  canonicalUrl?: string;
  isShortUrl: boolean;
}

export interface ResolvedGoogleMapsResult extends ParsedGoogleMapsInfo {
  needsFullUrlNotice?: boolean;
}

export function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function isGoogleMapsShortUrl(input: string): boolean {
  const trimmed = input.trim();
  return /^https?:\/\/(maps\.app\.goo\.gl\/|goo\.gl\/maps\/|g\.co\/kgs\/)/i.test(trimmed);
}

export function isGoogleMapsUrl(input: string): boolean {
  const trimmed = input.trim();
  if (isGoogleMapsShortUrl(trimmed)) return true;
  return /^https?:\/\/((www|maps)\.)?google\.[a-z.]+\/maps/i.test(trimmed);
}

function cleanPlaceNameFromPath(rawSegment: string): string | undefined {
  try {
    const decoded = decodeURIComponent(rawSegment.replace(/\+/g, ' ')).trim();
    if (!decoded) return undefined;
    // DMS 座標や純粋な緯度経度文字列は店名・場所名として扱わない
    if (/^\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*$/.test(decoded)) return undefined;
    if (/^\d+°/.test(decoded)) return undefined;
    return decoded;
  } catch {
    return undefined;
  }
}

export function parseGoogleMapsInput(rawInput: string): ParsedGoogleMapsInfo | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // 生の「緯度, 経度」テキスト
  const coordMatch = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,、\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(trimmed);
  if (coordMatch) {
    const lat = Number.parseFloat(coordMatch[1]);
    const lng = Number.parseFloat(coordMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat, lng, isShortUrl: false };
    }
  }

  if (isGoogleMapsShortUrl(trimmed)) {
    return { canonicalUrl: trimmed, isShortUrl: true };
  }

  if (!isGoogleMapsUrl(trimmed)) {
    return null;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    return null;
  }

  let name: string | undefined;
  let query: string | undefined;
  let lat: number | undefined;
  let lng: number | undefined;

  const placeMatch = /\/maps\/place\/([^/]+)/i.exec(parsedUrl.pathname);
  if (placeMatch?.[1]) {
    name = cleanPlaceNameFromPath(placeMatch[1]);
  }

  // ピン位置 (!3d...!4d...) は表示中心 (@lat,lng) より精度が高いため最優先
  const bangMatches = Array.from(trimmed.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g));
  if (bangMatches.length > 0) {
    const last = bangMatches[bangMatches.length - 1];
    const pLat = Number.parseFloat(last[1]);
    const pLng = Number.parseFloat(last[2]);
    if (isValidLatLng(pLat, pLng)) {
      lat = pLat;
      lng = pLng;
    }
  }

  if (lat === undefined || lng === undefined) {
    const atMatch = /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(trimmed);
    if (atMatch) {
      const pLat = Number.parseFloat(atMatch[1]);
      const pLng = Number.parseFloat(atMatch[2]);
      if (isValidLatLng(pLat, pLng)) {
        lat = pLat;
        lng = pLng;
      }
    }
  }

  const paramKeys = ['q', 'query', 'll', 'destination', 'center'];
  for (const key of paramKeys) {
    const val = parsedUrl.searchParams.get(key)?.trim();
    if (!val) continue;
    const qCoord = /^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/.exec(val);
    if (qCoord) {
      if (lat === undefined || lng === undefined) {
        const pLat = Number.parseFloat(qCoord[1]);
        const pLng = Number.parseFloat(qCoord[2]);
        if (isValidLatLng(pLat, pLng)) {
          lat = pLat;
          lng = pLng;
        }
      }
    } else if (key === 'q' || key === 'query') {
      if (!query) query = val;
      if (!name) name = val;
    }
  }

  return {
    lat,
    lng,
    name,
    query,
    canonicalUrl: trimmed,
    isShortUrl: false,
  };
}

export async function resolveGoogleMapsInput(
  rawInput: string,
  signal?: AbortSignal,
): Promise<ResolvedGoogleMapsResult | null> {
  const parsed = parseGoogleMapsInput(rawInput);
  if (!parsed) return null;

  if (!parsed.isShortUrl) {
    return parsed;
  }

  if (shouldBypassGeoBackend()) {
    return { ...parsed, needsFullUrlNotice: true };
  }

  try {
    const res = await fetch(
      resolveApiUrl(`/api/geo/resolve-gmaps?url=${encodeURIComponent(rawInput.trim())}`),
      { signal, headers: buildApiHeaders() },
    );
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
      markGeoBackendUnavailable();
      return { ...parsed, needsFullUrlNotice: true };
    }
    if (!res.ok) {
      return { ...parsed, needsFullUrlNotice: true };
    }
    const json = (await res.json()) as { expandedUrl?: string };
    if (json.expandedUrl) {
      const expanded = parseGoogleMapsInput(json.expandedUrl);
      if (expanded && !expanded.isShortUrl) {
        return {
          ...expanded,
          canonicalUrl: json.expandedUrl,
          isShortUrl: false,
        };
      }
    }
    return { ...parsed, needsFullUrlNotice: true };
  } catch (err) {
    if (isAbortError(err)) throw err;
    return { ...parsed, needsFullUrlNotice: true };
  }
}

export function buildGoogleMapsSearchUrl(
  query: string,
  center?: { lat: number; lng: number },
): string {
  const trimmed = query.trim();
  if (trimmed) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`;
  }
  if (center) {
    return `https://www.google.com/maps/@${center.lat.toFixed(6)},${center.lng.toFixed(6)},16z`;
  }
  return 'https://www.google.com/maps';
}

export function buildGoogleMapsBusinessSearchUrl(
  name: string,
  areaOrAddress?: string,
): string {
  const q = [name.trim(), (areaOrAddress || '').trim()].filter(Boolean).join(' ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q || 'スポット')}`;
}

export function buildGoogleMapsPinUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

export function buildGoogleMapsDirectionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

export function buildGoogleMapsEmbedUrl(params: {
  lat?: number;
  lng?: number;
  query?: string;
  mode?: GoogleSubMapMode;
  zoom?: number;
}): string | null {
  const hasCoords = typeof params.lat === 'number' && typeof params.lng === 'number';
  const q = hasCoords
    ? `${params.lat!.toFixed(6)},${params.lng!.toFixed(6)}`
    : (params.query || '').trim();
  if (!q) return null;

  const t = params.mode === 'satellite' ? 'k' : 'm';
  const z = Math.max(3, Math.min(20, Math.round(params.zoom ?? 16)));
  return `https://maps.google.com/maps?q=${encodeURIComponent(q)}&t=${t}&z=${z}&ie=UTF8&iwloc=&output=embed&hl=ja`;
}
