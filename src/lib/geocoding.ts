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

  const params = new URLSearchParams({ q: trimmed });
  if (typeof opts.lat === 'number' && typeof opts.lng === 'number') {
    params.set('lat', String(opts.lat));
    params.set('lon', String(opts.lng));
  }

  const res = await fetch(`/api/geo/search?${params.toString()}`, {
    signal: opts.signal,
  });

  if (!res.ok) {
    throw new Error('地図検索サービスへの接続に失敗しました。');
  }

  const json = (await res.json()) as { results?: GeoSearchResult[] };
  return Array.isArray(json.results) ? json.results : [];
}

export async function reverseGeocode(
  lat: number,
  lng: number,
  signal?: AbortSignal,
): Promise<ReverseGeoResult | null> {
  try {
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lng),
    });
    const res = await fetch(`/api/geo/reverse?${params.toString()}`, { signal });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: ReverseGeoResult | null };
    return json.result || null;
  } catch {
    return null;
  }
}
