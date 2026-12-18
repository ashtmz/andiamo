import type { SpotCategory } from '../types';

export interface OsmPoi {
  id: string;
  name: string;
  category: SpotCategory;
  subLabel: string;
  lat: number;
  lng: number;
  distanceMeters?: number;
  area: string;
  address: string;
  url: string;
  memo: string;
}

export function calcDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export async function fetchNearbyPois(
  lat: number,
  lng: number,
  radiusMeters = 100,
  signal?: AbortSignal,
): Promise<OsmPoi[]> {
  const radiusKm = Math.max(0.08, radiusMeters / 1000);
  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lng),
    radius: radiusKm.toFixed(3),
    limit: '20',
  });
  const res = await fetch(`/api/geo/pois?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const json = (await res.json()) as { pois?: OsmPoi[] };
  return Array.isArray(json.pois) ? json.pois.slice(0, 8) : [];
}

export interface FetchPoisInBoundsOptions {
  category?: 'all' | SpotCategory;
  signal?: AbortSignal;
}

export async function fetchPoisInBounds(
  bounds: { south: number; west: number; north: number; east: number },
  optionsOrSignal?: FetchPoisInBoundsOptions | AbortSignal,
): Promise<OsmPoi[]> {
  let opts: FetchPoisInBoundsOptions = {};
  if (typeof AbortSignal !== 'undefined' && optionsOrSignal instanceof AbortSignal) {
    opts = { signal: optionsOrSignal };
  } else if (optionsOrSignal && !(optionsOrSignal instanceof AbortSignal)) {
    opts = optionsOrSignal;
  }

  const centerLat = (bounds.south + bounds.north) / 2;
  const centerLng = (bounds.west + bounds.east) / 2;
  const halfDiagKm =
    calcDistanceMeters(centerLat, centerLng, bounds.north, bounds.east) / 1000;
  const radiusKm = Math.max(0.25, Math.min(1.5, halfDiagKm));

  const params = new URLSearchParams({
    lat: String(centerLat),
    lon: String(centerLng),
    radius: radiusKm.toFixed(3),
    limit: '50',
    grid: '1',
    south: String(bounds.south),
    west: String(bounds.west),
    north: String(bounds.north),
    east: String(bounds.east),
  });

  if (opts.category && opts.category !== 'all') {
    params.set('category', opts.category);
  }

  const res = await fetch(`/api/geo/pois?${params.toString()}`, { signal: opts.signal });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const json = (await res.json()) as { pois?: OsmPoi[] };
  return Array.isArray(json.pois) ? json.pois : [];
}
