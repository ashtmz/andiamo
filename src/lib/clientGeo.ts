import type { SpotCategory } from '../types';
import { isStaticDeployment } from './constants';
import type { GeoSearchResult, ReverseGeoResult } from './geocoding';
import type { OsmPoi } from './overpass';
import { hasRemoteSyncServer } from './syncEndpoint';

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_SIZE = 120;

let geoBackendUnavailable = false;

export function shouldBypassGeoBackend(): boolean {
  return geoBackendUnavailable || (isStaticDeployment() && !hasRemoteSyncServer());
}

export function markGeoBackendUnavailable(): void {
  geoBackendUnavailable = true;
}

export function resetGeoBackendAvailability(): void {
  geoBackendUnavailable = false;
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

const cache = new Map<string, { timestamp: number; data: unknown }>();

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setCached(key: string, data: unknown): void {
  if (cache.size >= MAX_CACHE_SIZE) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { timestamp: Date.now(), data });
}

function calcDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function fetchJsonDirect<T>(
  url: string,
  externalSignal?: AbortSignal,
  timeoutMs = 8000,
): Promise<T> {
  if (externalSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

const EXCLUDED_OSM_VALUES = new Set([
  'parking',
  'bicycle_parking',
  'motorcycle_parking',
  'toilets',
  'post_box',
  'vending_machine',
  'bench',
  'waste_basket',
  'atm',
  'bank',
  'recycling',
  'telephone',
  'fuel',
  'charging_station',
  'drinking_water',
  'shelter',
  'taxi',
  'police',
  'fire_station',
  'hospital',
  'clinic',
  'dentist',
  'pharmacy',
  'school',
  'kindergarten',
  'university',
  'college',
  'townhall',
  'post_office',
  'community_centre',
  'parcel_locker',
  'smoking_area',
  'clock',
  'convenience',
  'travel_agency',
  'mobile_phone',
  'insurance',
  'estate_agent',
  'hairdresser',
  'laundry',
  'dry_cleaning',
  'car_repair',
  'supermarket',
]);

const GOURMET_VALUES = new Map([
  ['restaurant', 'レストラン'],
  ['cafe', 'カフェ'],
  ['bar', 'バー'],
  ['pub', 'パブ・居酒屋'],
  ['izakaya', '居酒屋'],
  ['fast_food', 'ファストフード'],
  ['ice_cream', 'スイーツ・アイス'],
  ['food_court', 'フードコート'],
  ['biergarten', 'ビアガーデン'],
  ['bakery', 'パン・ベーカリー'],
  ['pastry', '洋菓子・スイーツ'],
  ['confectionery', '和菓子・スイーツ'],
  ['coffee', 'コーヒー・カフェ'],
  ['tea', 'お茶・日本茶'],
  ['chocolate', 'チョコレート'],
  ['wine', 'ワインショップ'],
  ['alcohol', '酒類販売'],
]);

const CULTURE_VALUES = new Map([
  ['museum', '美術館・博物館'],
  ['gallery', 'ギャラリー'],
  ['artwork', 'アート・モニュメント'],
  ['theatre', '劇場'],
  ['cinema', '映画館'],
  ['arts_centre', '文化施設'],
  ['library', '図書館'],
  ['castle', '城・城跡'],
  ['ruins', '史跡'],
  ['monument', '記念碑・史跡'],
  ['memorial', '記念碑'],
  ['place_of_worship', '寺社'],
  ['shrine', '神社'],
  ['temple', '寺院'],
]);

const STAY_VALUES = new Map([
  ['hotel', 'ホテル'],
  ['ryokan', '旅館'],
  ['guest_house', 'ゲストハウス'],
  ['hostel', 'ホステル'],
  ['motel', 'モーテル'],
  ['resort', 'リゾート'],
  ['chalet', 'ロッジ・コテージ'],
  ['spa', '温泉・スパ'],
  ['public_bath', '温泉・銭湯'],
  ['onsen', '温泉'],
]);

const SCENIC_VALUES = new Map([
  ['viewpoint', '展望台・絶景'],
  ['park', '公園'],
  ['garden', '庭園'],
  ['nature_reserve', '自然保護区'],
  ['camp_site', 'キャンプ場'],
  ['beach', 'ビーチ'],
  ['waterfall', '滝'],
  ['picnic_site', 'ピクニック広場'],
]);

const ACTIVITY_VALUES = new Map([
  ['theme_park', 'テーマパーク'],
  ['zoo', '動物園'],
  ['aquarium', '水族館'],
  ['attraction', '観光スポット'],
  ['water_park', 'プール'],
  ['marina', 'マリーナ'],
  ['sports_centre', 'スポーツ施設'],
  ['bowling_alley', 'ボウリング'],
  ['amusement_arcade', 'アミューズメント'],
]);

const SHOP_LABELS = new Map([
  ['books', '書店'],
  ['department_store', '百貨店'],
  ['mall', 'ショッピングモール'],
  ['gift', 'お土産・ギフト'],
  ['clothes', 'ショップ'],
  ['variety_store', '雑貨店'],
  ['florist', 'フラワーショップ'],
]);

const PHOTON_POI_OSM_TAGS = [
  'amenity:restaurant',
  'amenity:cafe',
  'amenity:bar',
  'amenity:pub',
  'amenity:izakaya',
  'amenity:fast_food',
  'amenity:ice_cream',
  'amenity:food_court',
  'amenity:place_of_worship',
  'amenity:public_bath',
  'amenity:arts_centre',
  'amenity:theatre',
  'tourism',
  'shop',
  'historic',
  'leisure',
];

const CATEGORY_PHOTON_TAGS: Partial<Record<SpotCategory, string[]>> = {
  gourmet: [
    'amenity:restaurant',
    'amenity:cafe',
    'amenity:bar',
    'amenity:pub',
    'amenity:izakaya',
    'amenity:fast_food',
    'amenity:ice_cream',
    'amenity:food_court',
    'shop:bakery',
    'shop:pastry',
    'shop:confectionery',
    'shop:coffee',
    'shop:tea',
  ],
  scenic: [
    'tourism:viewpoint',
    'tourism:camp_site',
    'tourism:picnic_site',
    'leisure:park',
    'leisure:garden',
    'leisure:nature_reserve',
    'natural:waterfall',
    'natural:beach',
  ],
  culture: [
    'tourism:museum',
    'tourism:gallery',
    'tourism:artwork',
    'amenity:place_of_worship',
    'amenity:arts_centre',
    'amenity:theatre',
    'historic',
  ],
  stay: [
    'tourism:hotel',
    'tourism:guest_house',
    'tourism:hostel',
    'tourism:motel',
    'tourism:resort',
    'tourism:chalet',
    'amenity:public_bath',
    'leisure:spa',
  ],
  shopping: [
    'shop:books',
    'shop:department_store',
    'shop:mall',
    'shop:gift',
    'shop:clothes',
    'shop:variety_store',
    'shop:florist',
    'shop:antiques',
    'shop:art',
    'shop:craft',
    'shop:stationery',
  ],
  activity: [
    'tourism:theme_park',
    'tourism:zoo',
    'tourism:aquarium',
    'tourism:attraction',
    'leisure:water_park',
    'leisure:marina',
    'leisure:sports_centre',
    'leisure:bowling_alley',
    'leisure:amusement_arcade',
  ],
};

function classifyOsmKeyValue(
  osmKey: string,
  osmValue: string,
): { category: SpotCategory; subLabel: string } {
  if (osmValue === 'public_bath' || osmValue === 'spa') {
    return { category: 'stay', subLabel: '温泉・スパ' };
  }
  if (osmValue === 'place_of_worship') {
    return { category: 'culture', subLabel: '寺社' };
  }
  if (GOURMET_VALUES.has(osmValue)) {
    return { category: 'gourmet', subLabel: GOURMET_VALUES.get(osmValue)! };
  }
  if (STAY_VALUES.has(osmValue)) {
    return { category: 'stay', subLabel: STAY_VALUES.get(osmValue)! };
  }
  if (CULTURE_VALUES.has(osmValue) || osmKey === 'historic') {
    return { category: 'culture', subLabel: CULTURE_VALUES.get(osmValue) || '歴史スポット' };
  }
  if (SCENIC_VALUES.has(osmValue)) {
    return { category: 'scenic', subLabel: SCENIC_VALUES.get(osmValue)! };
  }
  if (ACTIVITY_VALUES.has(osmValue)) {
    return { category: 'activity', subLabel: ACTIVITY_VALUES.get(osmValue)! };
  }
  if (osmKey === 'shop') {
    return { category: 'shopping', subLabel: SHOP_LABELS.get(osmValue) || 'ショップ' };
  }
  if (osmValue === 'information') {
    return { category: 'other', subLabel: '観光案内所' };
  }
  return { category: 'other', subLabel: 'スポット' };
}

function extractAreaFromNominatimAddress(addr: Record<string, string | undefined> = {}): string {
  const pref = addr.province || addr.state || '';
  const city = addr.city || addr.town || addr.village || addr.county || addr.suburb || '';
  if (pref && city && pref !== city) return `${pref}・${city}`;
  return pref || city || '';
}

function extractAreaAndAddressFromPhoton(props: Record<string, unknown> = {}): {
  area: string;
  address: string;
} {
  const state = typeof props.state === 'string' ? props.state : '';
  const city =
    (typeof props.city === 'string' && props.city) ||
    (typeof props.county === 'string' && props.county) ||
    (typeof props.district === 'string' && props.district) ||
    '';
  const locality = typeof props.locality === 'string' ? props.locality : '';
  const area = state && city && state !== city ? `${state}・${city}` : state || city || locality;
  const address = [props.state, props.city, props.district, props.locality, props.street, props.housenumber]
    .filter((v): v is string => typeof v === 'string' && Boolean(v))
    .join('');
  return { area, address };
}

interface NominatimItem {
  lat: string;
  lon: string;
  name?: string;
  display_name?: string;
  address?: Record<string, string | undefined>;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: Record<string, unknown>;
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

export async function searchPlacesDirect(
  query: string,
  opts: { lat?: number; lng?: number; signal?: AbortSignal } = {},
): Promise<GeoSearchResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const hasCenter = typeof opts.lat === 'number' && typeof opts.lng === 'number';
  const cacheKey = `search:${trimmed}:${hasCenter ? `${opts.lat!.toFixed(2)},${opts.lng!.toFixed(2)}` : 'none'}`;
  const cached = getCached<GeoSearchResult[]>(cacheKey);
  if (cached) return cached;

  const photonUrl = new URL('https://photon.komoot.io/api/');
  photonUrl.searchParams.set('q', trimmed);
  photonUrl.searchParams.set('limit', '6');
  if (hasCenter) {
    photonUrl.searchParams.set('lat', String(opts.lat));
    photonUrl.searchParams.set('lon', String(opts.lng));
  }

  const nominatimUrl = new URL('https://nominatim.openstreetmap.org/search');
  nominatimUrl.searchParams.set('format', 'json');
  nominatimUrl.searchParams.set('addressdetails', '1');
  nominatimUrl.searchParams.set('accept-language', 'ja');
  nominatimUrl.searchParams.set('limit', '5');
  nominatimUrl.searchParams.set('q', trimmed);

  const [photonRes, nominatimRes] = await Promise.allSettled([
    fetchJsonDirect<PhotonResponse>(photonUrl.href, opts.signal),
    fetchJsonDirect<NominatimItem[]>(nominatimUrl.href, opts.signal),
  ]);

  if (opts.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  if (photonRes.status === 'rejected' && nominatimRes.status === 'rejected') {
    throw new Error('地図検索サービスへの接続に失敗しました。');
  }

  const combined: GeoSearchResult[] = [];

  if (nominatimRes.status === 'fulfilled' && Array.isArray(nominatimRes.value)) {
    for (const item of nominatimRes.value) {
      const itemLat = Number.parseFloat(item.lat);
      const itemLng = Number.parseFloat(item.lon);
      if (!Number.isFinite(itemLat) || !Number.isFinite(itemLng)) continue;
      const area = extractAreaFromNominatimAddress(item.address);
      const displayName = item.display_name || trimmed;
      const name = item.name?.trim() || displayName.split(',')[0]?.trim() || trimmed;
      combined.push({
        displayName,
        name,
        area,
        address: displayName,
        lat: itemLat,
        lng: itemLng,
      });
    }
  }

  if (photonRes.status === 'fulfilled' && Array.isArray(photonRes.value?.features)) {
    for (const f of photonRes.value.features) {
      const coords = f.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const itemLng = Number(coords[0]);
      const itemLat = Number(coords[1]);
      if (!Number.isFinite(itemLat) || !Number.isFinite(itemLng)) continue;
      const props = f.properties || {};
      const { area, address } = extractAreaAndAddressFromPhoton(props);
      const name = String(props.name || address || trimmed).trim();
      const suffix = address || area;
      const displayName = suffix ? `${name}（${suffix}）` : name;
      combined.push({
        displayName,
        name,
        area,
        address,
        lat: itemLat,
        lng: itemLng,
      });
    }
  }

  const deduped: GeoSearchResult[] = [];
  for (const item of combined) {
    const dup = deduped.some(
      (existing) =>
        existing.name === item.name &&
        calcDistanceMeters(existing.lat, existing.lng, item.lat, item.lng) <= 150,
    );
    if (!dup) deduped.push(item);
    if (deduped.length >= 8) break;
  }

  setCached(cacheKey, deduped);
  return deduped;
}

export async function reverseGeocodeDirect(
  lat: number,
  lng: number,
  signal?: AbortSignal,
): Promise<ReverseGeoResult | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const cacheKey = `rev:${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = getCached<ReverseGeoResult>(cacheKey);
  if (cached) return cached;

  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('format', 'json');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('accept-language', 'ja');
    url.searchParams.set('zoom', '16');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lng));

    const item = await fetchJsonDirect<NominatimItem>(url.href, signal, 6000);
    if (item) {
      const addr = item.address || {};
      const result: ReverseGeoResult = {
        area: extractAreaFromNominatimAddress(addr),
        address: item.display_name || '',
        suggestedName:
          item.name?.trim() || addr.amenity || addr.tourism || addr.shop || addr.leisure || '',
      };
      setCached(cacheKey, result);
      return result;
    }
  } catch (err) {
    if (isAbortError(err)) return null;
  }

  try {
    const url = new URL('https://photon.komoot.io/reverse');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lng));
    url.searchParams.set('limit', '1');
    const json = await fetchJsonDirect<PhotonResponse>(url.href, signal, 6000);
    const props = json.features?.[0]?.properties;
    if (props) {
      const { area, address } = extractAreaAndAddressFromPhoton(props);
      const result: ReverseGeoResult = {
        area,
        address,
        suggestedName: String(props.name || '').trim(),
      };
      setCached(cacheKey, result);
      return result;
    }
  } catch {
    return null;
  }

  return null;
}

async function fetchPhotonPoiBlock(params: {
  lat: number;
  lon: number;
  radiusKm: number;
  limit: number;
  bounds?: { south: number; west: number; north: number; east: number };
  category: 'all' | SpotCategory;
  signal?: AbortSignal;
}): Promise<OsmPoi[]> {
  const { lat, lon, radiusKm, limit, bounds, category, signal } = params;
  const tags =
    (category !== 'all' && CATEGORY_PHOTON_TAGS[category]) || PHOTON_POI_OSM_TAGS;
  const strictCategoryFilter =
    category !== 'all' && category !== 'other' && Boolean(CATEGORY_PHOTON_TAGS[category]);

  const blockKey = `photon-block:${lat.toFixed(4)},${lon.toFixed(4)}:${radiusKm.toFixed(2)}:${limit}:${category}`;
  let features = getCached<PhotonFeature[]>(blockKey);

  if (!features) {
    const url = new URL('https://photon.komoot.io/reverse');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lon));
    url.searchParams.set('radius', String(radiusKm));
    url.searchParams.set('limit', String(limit));
    for (const tag of tags) {
      url.searchParams.append('osm_tag', tag);
    }
    const json = await fetchJsonDirect<PhotonResponse>(url.href, signal, 8000);
    features = Array.isArray(json.features) ? json.features : [];
    setCached(blockKey, features);
  }

  const seen = new Set<string>();
  const pois: OsmPoi[] = [];

  for (const f of features) {
    const coords = f.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const itemLng = Number(coords[0]);
    const itemLat = Number(coords[1]);
    if (!Number.isFinite(itemLat) || !Number.isFinite(itemLng)) continue;

    const props = f.properties || {};
    const name = String(props.name || '').trim();
    if (!name) continue;

    const osmKey = String(props.osm_key || '');
    const osmValue = String(props.osm_value || '');
    if (EXCLUDED_OSM_VALUES.has(osmValue)) continue;

    if (bounds) {
      const pad = 0.0015;
      if (
        itemLat < bounds.south - pad ||
        itemLat > bounds.north + pad ||
        itemLng < bounds.west - pad ||
        itemLng > bounds.east + pad
      ) {
        continue;
      }
    }

    const classified = classifyOsmKeyValue(osmKey, osmValue);
    if (strictCategoryFilter && classified.category !== category) continue;

    const dedupKey = `${name}_${itemLat.toFixed(4)}_${itemLng.toFixed(4)}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const { area, address } = extractAreaAndAddressFromPhoton(props);
    const distanceMeters = Math.round(calcDistanceMeters(lat, lon, itemLat, itemLng));

    pois.push({
      id: `${String(props.osm_type || 'N')}/${String(props.osm_id || dedupKey)}`,
      name,
      category: classified.category,
      subLabel: classified.subLabel,
      lat: itemLat,
      lng: itemLng,
      distanceMeters,
      area,
      address,
      url: '',
      memo: `業種: ${classified.subLabel}`,
    });
  }

  return pois.sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
}

export async function fetchNearbyPoisDirect(
  lat: number,
  lng: number,
  radiusMeters = 100,
  signal?: AbortSignal,
): Promise<OsmPoi[]> {
  const radiusKm = Math.max(0.08, Math.min(2, radiusMeters / 1000));
  const pois = await fetchPhotonPoiBlock({
    lat,
    lon: lng,
    radiusKm,
    limit: 20,
    category: 'all',
    signal,
  });
  return pois.slice(0, 8);
}

export async function fetchPoisInBoundsDirect(
  bounds: { south: number; west: number; north: number; east: number },
  category: 'all' | SpotCategory = 'all',
  signal?: AbortSignal,
): Promise<OsmPoi[]> {
  const centerLat = (bounds.south + bounds.north) / 2;
  const centerLng = (bounds.west + bounds.east) / 2;
  const midLat = centerLat;
  const midLng = centerLng;

  const subBoxes = [
    { south: bounds.south, west: bounds.west, north: midLat, east: midLng },
    { south: bounds.south, west: midLng, north: midLat, east: bounds.east },
    { south: midLat, west: bounds.west, north: bounds.north, east: midLng },
    { south: midLat, west: midLng, north: bounds.north, east: bounds.east },
  ];

  const runBlock = (box: { south: number; west: number; north: number; east: number }) => {
    const subLat = (box.south + box.north) / 2;
    const subLng = (box.west + box.east) / 2;
    const halfDiagKm = calcDistanceMeters(subLat, subLng, box.north, box.east) / 1000;
    const subRadiusKm = Math.max(0.25, Math.min(1.0, halfDiagKm));
    return fetchPhotonPoiBlock({
      lat: subLat,
      lon: subLng,
      radiusKm: subRadiusKm,
      limit: 50,
      bounds,
      category,
      signal,
    });
  };

  const batch1 = await Promise.allSettled([runBlock(subBoxes[0]), runBlock(subBoxes[1])]);
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  await new Promise((resolve) => setTimeout(resolve, 150));
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const batch2 = await Promise.allSettled([runBlock(subBoxes[2]), runBlock(subBoxes[3])]);

  const fulfilled = [...batch1, ...batch2].filter(
    (r): r is PromiseFulfilledResult<OsmPoi[]> => r.status === 'fulfilled',
  );
  if (fulfilled.length === 0) {
    throw new Error('周辺スポットの取得に失敗しました。');
  }

  const seen = new Set<string>();
  const merged: OsmPoi[] = [];
  for (const res of fulfilled) {
    for (const poi of res.value) {
      const dedupKey = `${poi.name}_${poi.lat.toFixed(4)}_${poi.lng.toFixed(4)}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);
      merged.push({
        ...poi,
        distanceMeters: Math.round(calcDistanceMeters(centerLat, centerLng, poi.lat, poi.lng)),
      });
    }
  }

  return merged
    .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0))
    .slice(0, 150);
}
