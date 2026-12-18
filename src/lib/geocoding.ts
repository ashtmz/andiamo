import {
  isAbortError,
  markGeoBackendUnavailable,
  reverseGeocodeDirect,
  searchPlacesDirect,
  shouldBypassGeoBackend,
} from './clientGeo';
import { buildApiHeaders, resolveApiUrl } from './syncEndpoint';

export interface GeoSearchResult {
  displayName: string;
  name: string;
  area: string;
  address: string;
  lat: number;
  lng: number;
}

export interface ReverseGeoResult {
  area: string;
  address: string;
  suggestedName: string;
}

export interface SearchPlacesOptions {
  lat?: number;
  lng?: number;
  signal?: AbortSignal;
}

function isJsonResponse(res: Response): boolean {
  return (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
}

export async function searchPlaces(
  query: string,
  optionsOrSignal?: SearchPlacesOptions | AbortSignal,
): Promise<GeoSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  let opts: SearchPlacesOptions = {};
  if (typeof AbortSignal !== 'undefined' && optionsOrSignal instanceof AbortSignal) {
    opts = { signal: optionsOrSignal };
  } else if (optionsOrSignal && !(optionsOrSignal instanceof AbortSignal)) {
    opts = optionsOrSignal;
  }

  if (shouldBypassGeoBackend()) {
    return searchPlacesDirect(trimmed, opts);
  }

  const params = new URLSearchParams({ q: trimmed });
  if (typeof opts.lat === 'number' && typeof opts.lng === 'number') {
    params.set('lat', String(opts.lat));
    params.set('lon', String(opts.lng));
  }

  try {
    const res = await fetch(resolveApiUrl(`/api/geo/search?${params.toString()}`), {
      signal: opts.signal,
      headers: buildApiHeaders(),
    });

    if (res.status === 404 || res.status === 405 || !isJsonResponse(res)) {
      markGeoBackendUnavailable();
      return searchPlacesDirect(trimmed, opts);
    }

    if (!res.ok) {
      throw new Error('地図検索サービスへの接続に失敗しました。');
    }

    const json = (await res.json()) as { results?: GeoSearchResult[] };
    return Array.isArray(json.results) ? json.results : [];
  } catch (err) {
    if (isAbortError(err)) throw err;
    if (!shouldBypassGeoBackend()) {
      markGeoBackendUnavailable();
      return searchPlacesDirect(trimmed, opts);
    }
    throw err;
  }
}

export async function reverseGeocode(
  lat: number,
  lng: number,
  signal?: AbortSignal,
): Promise<ReverseGeoResult | null> {
  if (shouldBypassGeoBackend()) {
    return reverseGeocodeDirect(lat, lng, signal);
  }

  try {
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lng),
    });
    const res = await fetch(resolveApiUrl(`/api/geo/reverse?${params.toString()}`), {
      signal,
      headers: buildApiHeaders(),
    });
    if (res.status === 404 || res.status === 405 || !isJsonResponse(res)) {
      markGeoBackendUnavailable();
      return reverseGeocodeDirect(lat, lng, signal);
    }
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: ReverseGeoResult | null };
    return json.result || null;
  } catch (err) {
    if (isAbortError(err)) return null;
    markGeoBackendUnavailable();
    return reverseGeocodeDirect(lat, lng, signal);
  }
}
