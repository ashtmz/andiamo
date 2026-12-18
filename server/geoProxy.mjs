const USER_AGENT = 'Andiamo/1.0 (local travel app)';
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_SIZE = 200;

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

export function calcDistanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function classifyOsmKeyValue(osmKey, osmValue, extraTags = {}) {
  if (extraTags.bath === 'onsen' || osmValue === 'public_bath' || osmValue === 'spa') {
    return { category: 'stay', subLabel: '温泉・スパ' };
  }
  if (osmValue === 'place_of_worship') {
    if (extraTags.religion === 'shinto') return { category: 'culture', subLabel: '神社' };
    if (extraTags.religion === 'buddhist') return { category: 'culture', subLabel: '寺院' };
    return { category: 'culture', subLabel: '寺社' };
  }
  if (GOURMET_VALUES.has(osmValue)) {
    return { category: 'gourmet', subLabel: GOURMET_VALUES.get(osmValue) };
  }
  if (STAY_VALUES.has(osmValue)) {
    return { category: 'stay', subLabel: STAY_VALUES.get(osmValue) };
  }
  if (CULTURE_VALUES.has(osmValue) || osmKey === 'historic') {
    return { category: 'culture', subLabel: CULTURE_VALUES.get(osmValue) || '歴史スポット' };
  }
  if (SCENIC_VALUES.has(osmValue)) {
    return { category: 'scenic', subLabel: SCENIC_VALUES.get(osmValue) };
  }
  if (ACTIVITY_VALUES.has(osmValue)) {
    return { category: 'activity', subLabel: ACTIVITY_VALUES.get(osmValue) };
  }
  if (osmKey === 'shop') {
    return { category: 'shopping', subLabel: SHOP_LABELS.get(osmValue) || 'ショップ' };
  }
  if (osmValue === 'information') {
    return { category: 'other', subLabel: '観光案内所' };
  }
  return { category: 'other', subLabel: 'スポット' };
}

function extractAreaFromNominatimAddress(addr = {}) {
  const pref = addr.province || addr.state || '';
  const city = addr.city || addr.town || addr.village || addr.county || addr.suburb || '';
  if (pref && city && pref !== city) return `${pref}・${city}`;
  return pref || city || '';
}

function extractAreaAndAddressFromPhoton(props = {}) {
  const pref = props.state || '';
  const city = props.city || props.county || props.district || '';
  const area = pref && city && pref !== city ? `${pref}・${city}` : pref || city || props.locality || '';
  const address = [
    props.state,
    props.city,
    props.district,
    props.locality,
    props.street,
    props.housenumber,
  ]
    .filter(Boolean)
    .join('');
  return { area, address };
}

function extractWebsiteUrl(tags = {}) {
  const raw = String(tags.website || tags['contact:website'] || tags.url || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^www\./i.test(raw)) return `https://${raw}`;
  return '';
}

function buildPoiMemo(tags, subLabel) {
  const parts = [];
  if (subLabel) parts.push(`業種: ${subLabel}`);
  if (tags.cuisine) parts.push(`ジャンル: ${String(tags.cuisine).replace(/;/g, ' / ')}`);
  if (tags.opening_hours) parts.push(`営業時間: ${tags.opening_hours}`);
  const phone = tags.phone || tags['contact:phone'];
  if (phone) parts.push(`電話: ${phone}`);
  return parts.join('\n');
}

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

const CATEGORY_PHOTON_TAGS = {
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

const OVERPASS_FALLBACK_ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

export function createGeoService({ fetchImpl = fetch, batchDelayMs = 150 } = {}) {
  const cache = new Map();

  function getCached(key) {
    const entry = cache.get(key);
    if (!entry) return null;
    if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
      cache.delete(key);
      return null;
    }
    return entry.data;
  }

  function setCached(key, data) {
    if (cache.size >= MAX_CACHE_SIZE) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
    cache.set(key, { timestamp: Date.now(), data });
  }

  async function fetchJson(url, options = {}, timeoutMs = 8000) {
    const res = await fetchImpl(url, {
      ...options,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        ...(options.headers || {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res.json();
  }

  async function searchPlaces({ query, lat, lon } = {}) {
    const trimmed = String(query || '').trim();
    if (!trimmed) return [];

    const hasCenter = Number.isFinite(lat) && Number.isFinite(lon);
    const cacheKey = `search:${trimmed}:${hasCenter ? `${lat.toFixed(2)},${lon.toFixed(2)}` : 'none'}`;
    const cached = getCached(cacheKey);
    if (cached) return cached;

    const photonUrl = new URL('https://photon.komoot.io/api/');
    photonUrl.searchParams.set('q', trimmed);
    photonUrl.searchParams.set('limit', '6');
    if (hasCenter) {
      photonUrl.searchParams.set('lat', String(lat));
      photonUrl.searchParams.set('lon', String(lon));
    }

    const nominatimUrl = new URL('https://nominatim.openstreetmap.org/search');
    nominatimUrl.searchParams.set('format', 'json');
    nominatimUrl.searchParams.set('addressdetails', '1');
    nominatimUrl.searchParams.set('accept-language', 'ja');
    nominatimUrl.searchParams.set('limit', '5');
    nominatimUrl.searchParams.set('q', trimmed);

    const [photonRes, nominatimRes] = await Promise.allSettled([
      fetchJson(photonUrl.href),
      fetchJson(nominatimUrl.href),
    ]);

    if (photonRes.status === 'rejected' && nominatimRes.status === 'rejected') {
      throw new Error('地図検索サービスへの接続に失敗しました。');
    }

    const combined = [];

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
        const coords = f?.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const itemLng = Number(coords[0]);
        const itemLat = Number(coords[1]);
        if (!Number.isFinite(itemLat) || !Number.isFinite(itemLng)) continue;
        const props = f.properties || {};
        const { area, address } = extractAreaAndAddressFromPhoton(props);
        const name = String(props.name || address || trimmed).trim();
        const displayName = [name, address || area].filter(Boolean).join('（') + (address || area ? '）' : '');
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

    // 重複除去（同名かつ150m以内）
    const deduped = [];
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

  async function reverseGeocode({ lat, lon } = {}) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const cacheKey = `rev:${lat.toFixed(4)},${lon.toFixed(4)}`;
    const cached = getCached(cacheKey);
    if (cached !== null) return cached;

    try {
      const url = new URL('https://nominatim.openstreetmap.org/reverse');
      url.searchParams.set('format', 'json');
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('accept-language', 'ja');
      url.searchParams.set('zoom', '16');
      url.searchParams.set('lat', String(lat));
      url.searchParams.set('lon', String(lon));

      const item = await fetchJson(url.href, {}, 6000);
      if (item) {
        const result = {
          area: extractAreaFromNominatimAddress(item.address),
          address: item.display_name || '',
          suggestedName:
            item.name?.trim() ||
            item.address?.amenity ||
            item.address?.tourism ||
            item.address?.shop ||
            item.address?.leisure ||
            '',
        };
        setCached(cacheKey, result);
        return result;
      }
    } catch {
      // Photon Reverse へフォールバック
    }

    try {
      const url = new URL('https://photon.komoot.io/reverse');
      url.searchParams.set('lat', String(lat));
      url.searchParams.set('lon', String(lon));
      url.searchParams.set('limit', '1');
      const json = await fetchJson(url.href, {}, 6000);
      const feature = json?.features?.[0];
      if (feature?.properties) {
        const props = feature.properties;
        const { area, address } = extractAreaAndAddressFromPhoton(props);
        const result = {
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

  async function fetchPoisViaPhoton({ lat, lon, radiusKm, limit, bounds, category = 'all' }) {
    const tags = CATEGORY_PHOTON_TAGS[category] || PHOTON_POI_OSM_TAGS;
    const strictCategoryFilter =
      category && category !== 'all' && category !== 'other' && Boolean(CATEGORY_PHOTON_TAGS[category]);

    const blockKey = `photon-block:${lat.toFixed(4)},${lon.toFixed(4)}:${radiusKm.toFixed(2)}:${limit}:${category}`;
    let features = getCached(blockKey);

    if (!features) {
      const url = new URL('https://photon.komoot.io/reverse');
      url.searchParams.set('lat', String(lat));
      url.searchParams.set('lon', String(lon));
      url.searchParams.set('radius', String(radiusKm));
      url.searchParams.set('limit', String(limit));
      for (const tag of tags) {
        url.searchParams.append('osm_tag', tag);
      }

      const json = await fetchJson(url.href, {}, 8000);
      features = Array.isArray(json?.features) ? json.features : [];
      setCached(blockKey, features);
    }

    const seen = new Set();
    const pois = [];

    for (const f of features) {
      const coords = f?.geometry?.coordinates;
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
      if (strictCategoryFilter && classified.category !== category) {
        continue;
      }

      const dedupKey = `${name}_${itemLat.toFixed(4)}_${itemLng.toFixed(4)}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      const { area, address } = extractAreaAndAddressFromPhoton(props);
      const distanceMeters = Math.round(calcDistanceMeters(lat, lon, itemLat, itemLng));

      pois.push({
        id: `${props.osm_type || 'N'}/${props.osm_id || dedupKey}`,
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

  async function fetchPoisViaOverpassFallback({ lat, lon, radiusKm, bounds }) {
    const rMeters = Math.max(80, Math.min(800, Math.round(radiusKm * 1000)));
    const areaFilter = bounds
      ? `(${bounds.south.toFixed(4)},${bounds.west.toFixed(4)},${bounds.north.toFixed(4)},${bounds.east.toFixed(4)})`
      : `(around:${rMeters},${lat},${lon})`;

    const query = `
[out:json][timeout:7];
(
  node["amenity"~"^(restaurant|cafe|bar|pub|izakaya|fast_food|ice_cream|place_of_worship|public_bath)$"]["name"]${areaFilter};
  node["tourism"]["name"]${areaFilter};
  node["shop"]["name"]${areaFilter};
  way["tourism"]["name"]${areaFilter};
);
out center 50;
`.trim();

    let elements = null;
    for (const endpoint of OVERPASS_FALLBACK_ENDPOINTS) {
      try {
        const json = await fetchJson(
          endpoint,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: `data=${encodeURIComponent(query)}`,
          },
          8000,
        );
        if (Array.isArray(json?.elements)) {
          elements = json.elements;
          break;
        }
      } catch {
        // 次のフォールバックへ
      }
    }

    if (!elements) {
      throw new Error('スポットデータの取得に失敗しました。');
    }

    const seen = new Set();
    const pois = [];
    for (const el of elements) {
      const tags = el.tags || {};
      const name = String(tags['name:ja'] || tags.name || '').trim();
      if (!name) continue;
      const itemLat = el.lat ?? el.center?.lat;
      const itemLng = el.lon ?? el.center?.lon;
      if (!Number.isFinite(itemLat) || !Number.isFinite(itemLng)) continue;

      const osmKey = tags.amenity
        ? 'amenity'
        : tags.tourism
          ? 'tourism'
          : tags.shop
            ? 'shop'
            : tags.historic
              ? 'historic'
              : 'leisure';
      const osmValue = tags[osmKey] || '';
      if (EXCLUDED_OSM_VALUES.has(osmValue)) continue;

      const dedupKey = `${name}_${itemLat.toFixed(4)}_${itemLng.toFixed(4)}`;
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      const { category, subLabel } = classifyOsmKeyValue(osmKey, osmValue, tags);
      const pref = tags['addr:province'] || tags['addr:state'] || '';
      const city = tags['addr:city'] || tags['addr:town'] || tags['addr:village'] || '';
      const area = pref && city && pref !== city ? `${pref}・${city}` : pref || city;
      const address = tags['addr:full'] || '';
      const distanceMeters = Math.round(calcDistanceMeters(lat, lon, itemLat, itemLng));

      pois.push({
        id: `${el.type}/${el.id}`,
        name,
        category,
        subLabel,
        lat: itemLat,
        lng: itemLng,
        distanceMeters,
        area,
        address,
        url: extractWebsiteUrl(tags),
        memo: buildPoiMemo(tags, subLabel),
      });
    }

    return pois.sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0));
  }

  async function fetchPoisViaPhotonGrid({ centerLat, centerLon, limit, bounds, category }) {
    const midLat = (bounds.south + bounds.north) / 2;
    const midLng = (bounds.west + bounds.east) / 2;
    const subBoxes = [
      { south: bounds.south, west: bounds.west, north: midLat, east: midLng },
      { south: bounds.south, west: midLng, north: midLat, east: bounds.east },
      { south: midLat, west: bounds.west, north: bounds.north, east: midLng },
      { south: midLat, west: midLng, north: bounds.north, east: bounds.east },
    ];

    const runBlock = (box) => {
      const subLat = (box.south + box.north) / 2;
      const subLng = (box.west + box.east) / 2;
      const halfDiagKm = calcDistanceMeters(subLat, subLng, box.north, box.east) / 1000;
      const subRadiusKm = Math.max(0.25, Math.min(1.0, halfDiagKm));
      return fetchPoisViaPhoton({
        lat: subLat,
        lon: subLng,
        radiusKm: subRadiusKm,
        limit,
        bounds,
        category,
      });
    };

    const batch1 = await Promise.allSettled([runBlock(subBoxes[0]), runBlock(subBoxes[1])]);
    if (batchDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, batchDelayMs));
    }
    const batch2 = await Promise.allSettled([runBlock(subBoxes[2]), runBlock(subBoxes[3])]);

    const allResults = [...batch1, ...batch2];
    const fulfilled = allResults.filter((r) => r.status === 'fulfilled');
    if (fulfilled.length === 0) {
      throw new Error('周辺データの取得に失敗しました。');
    }

    const seen = new Set();
    const merged = [];
    for (const res of fulfilled) {
      for (const poi of res.value) {
        const dedupKey = `${poi.name}_${poi.lat.toFixed(4)}_${poi.lng.toFixed(4)}`;
        if (seen.has(dedupKey)) continue;
        seen.add(dedupKey);
        merged.push({
          ...poi,
          distanceMeters: Math.round(calcDistanceMeters(centerLat, centerLon, poi.lat, poi.lng)),
        });
      }
    }

    return merged
      .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0))
      .slice(0, 150);
  }

  async function fetchPois({
    lat,
    lon,
    radiusKm = 0.5,
    limit = 50,
    bounds = null,
    category = 'all',
    grid = false,
  } = {}) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new Error('緯度・経度が正しくありません。');
    }
    const clampedRadius = Math.max(0.08, Math.min(2, Number(radiusKm) || 0.5));
    const clampedLimit = Math.max(1, Math.min(50, Number(limit) || 50));
    const normalizedCat = typeof category === 'string' && category ? category : 'all';
    const boundsKey = bounds
      ? `${bounds.south.toFixed(3)},${bounds.west.toFixed(3)},${bounds.north.toFixed(3)},${bounds.east.toFixed(3)}`
      : 'none';
    const cacheKey = `pois:${lat.toFixed(4)},${lon.toFixed(4)}:${clampedRadius.toFixed(2)}:${clampedLimit}:${boundsKey}:${normalizedCat}:${grid ? '1' : '0'}`;
    const cached = getCached(cacheKey);
    if (cached) return cached;

    let pois;
    try {
      if (grid && bounds) {
        pois = await fetchPoisViaPhotonGrid({
          centerLat: lat,
          centerLon: lon,
          limit: clampedLimit,
          bounds,
          category: normalizedCat,
        });
      } else {
        pois = await fetchPoisViaPhoton({
          lat,
          lon,
          radiusKm: clampedRadius,
          limit: clampedLimit,
          bounds,
          category: normalizedCat,
        });
      }
    } catch {
      pois = await fetchPoisViaOverpassFallback({
        lat,
        lon,
        radiusKm: clampedRadius,
        bounds,
      });
      if (normalizedCat !== 'all' && normalizedCat !== 'other') {
        pois = pois.filter((p) => p.category === normalizedCat);
      }
    }

    setCached(cacheKey, pois);
    return pois;
  }

  async function resolveGoogleMapsShortUrl(rawUrl) {
    let parsed;
    try {
      parsed = new URL(String(rawUrl || '').trim());
    } catch {
      const err = new Error('URL の形式が正しくありません。');
      err.status = 400;
      throw err;
    }

    const host = parsed.hostname.toLowerCase();
    const isAllowedShortHost =
      parsed.protocol === 'https:' &&
      (host === 'maps.app.goo.gl' ||
        (host === 'goo.gl' && parsed.pathname.startsWith('/maps')) ||
        (host === 'g.co' && parsed.pathname.startsWith('/kgs')));

    if (!isAllowedShortHost) {
      const err = new Error('Google マップの短縮 URL のみ展開できます。');
      err.status = 400;
      throw err;
    }

    const res = await fetchImpl(parsed.href, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(6000),
    });
    res.body?.cancel?.().catch(() => {});

    let finalUrl;
    try {
      finalUrl = new URL(res.url || parsed.href);
    } catch {
      const err = new Error('Google マップの展開先 URL を解釈できませんでした。');
      err.status = 400;
      throw err;
    }

    if (!/(^|\.)google\.[a-z.]+$/i.test(finalUrl.hostname)) {
      const err = new Error('Google マップの URL に解決されませんでした。');
      err.status = 400;
      throw err;
    }

    return { expandedUrl: finalUrl.href };
  }

  return {
    searchPlaces,
    reverseGeocode,
    fetchPois,
    resolveGoogleMapsShortUrl,
  };
}
