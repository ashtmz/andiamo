import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  CheckCircle2,
  Compass,
  ExternalLink,
  Globe,
  LocateFixed,
  MapPin,
  Repeat,
  Search,
  Sparkles,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_MAP,
  DEFAULT_COMMUNITY_ID,
  getSpotImportance,
  IMPORTANCE_MAP,
  MAP_STYLE_MAP,
  resolveSpotCommunityId,
  STATUS_LABELS,
} from '../lib/constants';
import {
  reverseGeocode,
  searchPlaces,
  type GeoSearchResult,
} from '../lib/geocoding';
import {
  buildGoogleMapsBusinessSearchUrl,
  buildGoogleMapsEmbedUrl,
  buildGoogleMapsPinUrl,
  buildGoogleMapsSearchUrl,
  parseGoogleMapsInput,
  resolveGoogleMapsInput,
  type GoogleSubMapMode,
} from '../lib/googleMaps';
import {
  createDraftPinIcon,
  createPoiDivIcon,
  createSpotDivIcon,
} from '../lib/mapPin';
import {
  calcDistanceMeters,
  fetchNearbyPois,
  fetchPoisInBounds,
  type OsmPoi,
} from '../lib/overpass';
import { usePhotoSrc } from '../lib/photoUrl';
import type { Community, MapStyleId, Spot, SpotCategory, SpotStatus } from '../types';
import { CategoryIcon } from './CategoryIcon';
import { MapSpotDrawer, type DrawerPrefill } from './MapSpotDrawer';

interface MapViewProps {
  spots: Spot[];
  communities: Community[];
  activeCommunityId: 'all' | string;
  mapStyle: MapStyleId;
  openDraftTrigger: number;
  onSelectSpot: (spot: Spot) => void;
  onQuickVisit: (spot: Spot) => void;
  onSaveSpot: (spot: Spot) => Promise<void> | void;
  onLoadSamples: () => void;
}

const MAX_ACCUMULATED_POIS = 300;
const OVERLAP_RADIUS_PX = 26;

type MapClickableItem =
  | { kind: 'spot'; spot: Spot; lat: number; lng: number }
  | { kind: 'poi'; poi: OsmPoi; lat: number; lng: number };

export function MapView({
  spots,
  communities,
  activeCommunityId,
  mapStyle,
  openDraftTrigger,
  onSelectSpot,
  onQuickVisit,
  onSaveSpot,
  onLoadSamples,
}: MapViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | SpotStatus>('all');
  const [frequentOnly, setFrequentOnly] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'all' | SpotCategory>('all');
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null);

  // 場所検索
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<GeoSearchResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  // 周辺のスポットオブジェクト（地図表示 & クリック周辺候補）
  const [mapPois, setMapPois] = useState<OsmPoi[]>([]);
  const [loadingMapPois, setLoadingMapPois] = useState(false);
  const [poiNotice, setPoiNotice] = useState<string | null>(null);
  const [nearbyPois, setNearbyPois] = useState<OsmPoi[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);

  // 新規記録ドロワー＆仮ピン
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [draftCoords, setDraftCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [draftStatus, setDraftStatus] = useState<SpotStatus>('want');
  const [prefill, setPrefill] = useState<DrawerPrefill | null>(null);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [overlappingItems, setOverlappingItems] = useState<MapClickableItem[]>([]);
  const [showGoogleSubMap, setShowGoogleSubMap] = useState(false);
  const [googleSubMapMode, setGoogleSubMapMode] = useState<GoogleSubMapMode>('roadmap');
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>({
    lat: 35.6812,
    lng: 139.7671,
  });

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const poiLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const draftMarkerRef = useRef<L.Marker | null>(null);
  const hasInitialFitRef = useRef(false);
  const prevCommunityIdRef = useRef(activeCommunityId);
  const reverseAbortRef = useRef<AbortController | null>(null);
  const nearbyAbortRef = useRef<AbortController | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const communityMap = useMemo(
    () => new Map(communities.map((c) => [c.id, c])),
    [communities],
  );

  const defaultCommunityId =
    activeCommunityId !== 'all' && communityMap.has(activeCommunityId)
      ? activeCommunityId
      : communities[0]?.id || DEFAULT_COMMUNITY_ID;

  const filteredSpots = useMemo(() => {
    return spots.filter((s) => {
      if (typeof s.lat !== 'number' || typeof s.lng !== 'number') return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (frequentOnly && !s.isFrequent) return false;
      if (categoryFilter !== 'all' && s.category !== categoryFilter) return false;
      return true;
    });
  }, [spots, statusFilter, frequentOnly, categoryFilter]);

  const selectedSpot = useMemo(
    () => filteredSpots.find((s) => s.id === selectedSpotId) || null,
    [filteredSpots, selectedSpotId],
  );

  const previewPhotoSrc = usePhotoSrc(selectedSpot?.photos[0], 512);

  const runReverseGeocode = useCallback(async (lat: number, lng: number) => {
    reverseAbortRef.current?.abort();
    const controller = new AbortController();
    reverseAbortRef.current = controller;

    setReverseLoading(true);
    const result = await reverseGeocode(lat, lng, controller.signal);
    if (controller.signal.aborted) return;
    setReverseLoading(false);

    if (result) {
      setPrefill({
        name: result.suggestedName || undefined,
        area: result.area,
        address: result.address,
      });
    }
  }, []);

  const runNearbyLookup = useCallback(async (lat: number, lng: number) => {
    nearbyAbortRef.current?.abort();
    const controller = new AbortController();
    nearbyAbortRef.current = controller;

    setNearbyLoading(true);
    try {
      const pois = await fetchNearbyPois(lat, lng, 80, controller.signal);
      if (!controller.signal.aborted) {
        setNearbyPois(pois);
      }
    } catch {
      if (!controller.signal.aborted) {
        setNearbyPois([]);
      }
    } finally {
      if (!controller.signal.aborted) {
        setNearbyLoading(false);
      }
    }
  }, []);

  const openDraftAtCoords = useCallback(
    (lat: number, lng: number, initialPrefill?: DrawerPrefill) => {
      setSelectedSpotId(null);
      setOverlappingItems([]);
      setSearchResults([]);
      setSearchError(null);
      setDraftCoords({ lat, lng });
      setDrawerOpen(true);

      if (initialPrefill) {
        reverseAbortRef.current?.abort();
        nearbyAbortRef.current?.abort();
        setReverseLoading(false);
        setNearbyLoading(false);
        setNearbyPois([]);
        setPrefill(initialPrefill);
      } else {
        void runReverseGeocode(lat, lng);
        void runNearbyLookup(lat, lng);
      }
    },
    [runReverseGeocode, runNearbyLookup],
  );

  const handleSelectPoi = useCallback(
    (poi: OsmPoi) => {
      setSelectedSpotId(null);
      setOverlappingItems([]);
      setSearchResults([]);
      setSearchError(null);
      setDraftCoords({ lat: poi.lat, lng: poi.lng });
      setDrawerOpen(true);
      setPrefill({
        name: poi.name,
        category: poi.category,
        area: poi.area,
        address: poi.address,
        url: poi.url,
        memo: poi.memo,
        replaceAll: true,
      });
      mapRef.current?.panTo([poi.lat, poi.lng], { animate: true });

      if (!poi.area || !poi.address) {
        void runReverseGeocode(poi.lat, poi.lng);
      } else {
        reverseAbortRef.current?.abort();
        setReverseLoading(false);
      }
    },
    [runReverseGeocode],
  );

  const openDraftRef = useRef(openDraftAtCoords);
  openDraftRef.current = openDraftAtCoords;
  const handleSelectPoiRef = useRef(handleSelectPoi);
  handleSelectPoiRef.current = handleSelectPoi;

  // Leaflet マップ初期化
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const map = L.map(container, { zoomControl: false, maxZoom: 21 }).setView(
      [36.2048, 138.2529],
      5,
    );
    L.control.zoom({ position: 'bottomleft' }).addTo(map);
    const initialStyle = MAP_STYLE_MAP[mapStyle] || MAP_STYLE_MAP.standard;
    tileLayerRef.current = L.tileLayer(initialStyle.url, {
      attribution: initialStyle.attribution,
      maxZoom: 21,
      maxNativeZoom: initialStyle.maxNativeZoom,
    }).addTo(map);

    const poiGroup = L.layerGroup().addTo(map);
    const group = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      openDraftRef.current(e.latlng.lat, e.latlng.lng);
    });
    map.on('moveend', () => {
      const c = map.getCenter();
      setMapCenter({ lat: c.lat, lng: c.lng });
    });

    mapRef.current = map;
    poiLayerGroupRef.current = poiGroup;
    layerGroupRef.current = group;

    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 100);

    return () => {
      clearTimeout(timer);
      reverseAbortRef.current?.abort();
      nearbyAbortRef.current?.abort();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      poiLayerGroupRef.current = null;
      layerGroupRef.current = null;
      draftMarkerRef.current = null;
      hasInitialFitRef.current = false;
    };
    // 初期マウント時のみマップを生成し、タイル切替は別 effect で行う
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 地図スタイルの動的切替
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const meta = MAP_STYLE_MAP[mapStyle] || MAP_STYLE_MAP.standard;
    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
    }
    tileLayerRef.current = L.tileLayer(meta.url, {
      attribution: meta.attribution,
      maxZoom: 21,
      maxNativeZoom: meta.maxNativeZoom,
    }).addTo(map);
  }, [mapStyle]);

  // コミュニティ切り替え時の状態リセットとカメラ移動
  useEffect(() => {
    if (prevCommunityIdRef.current === activeCommunityId) return;
    prevCommunityIdRef.current = activeCommunityId;

    setSelectedSpotId(null);
    setOverlappingItems([]);
    setDrawerOpen(false);
    setDraftCoords(null);
    setPrefill(null);
    setNearbyPois([]);
    hasInitialFitRef.current = false;
  }, [activeCommunityId]);

  // ヘッダーの「追加」ボタン押下時
  useEffect(() => {
    if (openDraftTrigger === 0) return;
    setSelectedSpotId(null);
    setOverlappingItems([]);
    setDrawerOpen(true);
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
  }, [openDraftTrigger]);

  const visibleMapPois = useMemo(() => {
    return mapPois.filter((poi) => {
      if (categoryFilter !== 'all' && poi.category !== categoryFilter) return false;
      const isDuplicateSaved = spots.some(
        (s) =>
          typeof s.lat === 'number' &&
          typeof s.lng === 'number' &&
          s.name === poi.name &&
          calcDistanceMeters(s.lat, s.lng, poi.lat, poi.lng) <= 15,
      );
      return !isDuplicateSaved;
    });
  }, [mapPois, spots, categoryFilter]);

  const filteredSpotsRef = useRef(filteredSpots);
  filteredSpotsRef.current = filteredSpots;
  const visibleMapPoisRef = useRef(visibleMapPois);
  visibleMapPoisRef.current = visibleMapPois;

  const handleMarkerClick = useCallback((clicked: MapClickableItem) => {
    const map = mapRef.current;
    const candidates: Array<{ item: MapClickableItem; distPx: number }> = [];

    if (map) {
      const centerPt = map.latLngToContainerPoint([clicked.lat, clicked.lng]);

      for (const s of filteredSpotsRef.current) {
        if (typeof s.lat !== 'number' || typeof s.lng !== 'number') continue;
        const pt = map.latLngToContainerPoint([s.lat, s.lng]);
        const distPx = centerPt.distanceTo(pt);
        if (distPx <= OVERLAP_RADIUS_PX) {
          candidates.push({
            item: { kind: 'spot', spot: s, lat: s.lat, lng: s.lng },
            distPx,
          });
        }
      }

      for (const p of visibleMapPoisRef.current) {
        const pt = map.latLngToContainerPoint([p.lat, p.lng]);
        const distPx = centerPt.distanceTo(pt);
        if (distPx <= OVERLAP_RADIUS_PX) {
          candidates.push({
            item: { kind: 'poi', poi: p, lat: p.lat, lng: p.lng },
            distPx,
          });
        }
      }
    }

    if (candidates.length <= 1) {
      setOverlappingItems([]);
      if (clicked.kind === 'spot') {
        setDrawerOpen(false);
        setDraftCoords(null);
        setSelectedSpotId(clicked.spot.id);
      } else {
        handleSelectPoiRef.current(clicked.poi);
      }
      return;
    }

    candidates.sort((a, b) => {
      if (a.item.kind !== b.item.kind) {
        return a.item.kind === 'spot' ? -1 : 1;
      }
      return a.distPx - b.distPx;
    });

    setSelectedSpotId(null);
    setDrawerOpen(false);
    setDraftCoords(null);
    setOverlappingItems(candidates.map((c) => c.item));
  }, []);

  const handleMarkerClickRef = useRef(handleMarkerClick);
  handleMarkerClickRef.current = handleMarkerClick;

  // 既存スポットピンの描画と初回カメラ合わせ
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds: L.LatLngTuple[] = [];

    for (const spot of filteredSpots) {
      if (typeof spot.lat !== 'number' || typeof spot.lng !== 'number') continue;
      const lat = spot.lat;
      const lng = spot.lng;
      const marker = L.marker([lat, lng], {
        icon: createSpotDivIcon(spot.status),
        title: spot.name,
        zIndexOffset: 400,
      });
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        handleMarkerClickRef.current({ kind: 'spot', spot, lat, lng });
      });
      marker.addTo(group);
      bounds.push([lat, lng]);
    }

    if (!hasInitialFitRef.current && bounds.length > 0) {
      hasInitialFitRef.current = true;
      if (bounds.length === 1) {
        map.setView(bounds[0], 13);
      } else {
        map.fitBounds(bounds, { padding: [56, 56], maxZoom: 14 });
      }
    }
  }, [filteredSpots]);

  // 地図上のスポットオブジェクト（Overpass POI）マーカー描画
  useEffect(() => {
    const poiGroup = poiLayerGroupRef.current;
    if (!poiGroup) return;

    poiGroup.clearLayers();
    for (const poi of visibleMapPois) {
      const marker = L.marker([poi.lat, poi.lng], {
        icon: createPoiDivIcon(poi.category),
        title: poi.name,
        zIndexOffset: 100,
      });
      marker.bindTooltip(`${poi.name}（${poi.subLabel}）`, {
        direction: 'top',
        offset: [0, -10],
      });
      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        handleMarkerClickRef.current({ kind: 'poi', poi, lat: poi.lat, lng: poi.lng });
      });
      marker.addTo(poiGroup);
    }
  }, [visibleMapPois]);

  // 仮ピンの表示とドラッグ微調整
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (draftMarkerRef.current) {
      draftMarkerRef.current.remove();
      draftMarkerRef.current = null;
    }

    if (drawerOpen && draftCoords) {
      const marker = L.marker([draftCoords.lat, draftCoords.lng], {
        icon: createDraftPinIcon(draftStatus),
        draggable: true,
        zIndexOffset: 1000,
      }).addTo(map);

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        setDraftCoords({ lat: pos.lat, lng: pos.lng });
        void runReverseGeocode(pos.lat, pos.lng);
        void runNearbyLookup(pos.lat, pos.lng);
      });

      draftMarkerRef.current = marker;
    }
  }, [drawerOpen, draftCoords, draftStatus, runReverseGeocode, runNearbyLookup]);

  async function handleLoadMapPois() {
    const map = mapRef.current;
    if (!map) return;

    const zoom = map.getZoom();
    if (zoom < 14) {
      setPoiNotice(`もう少し地図を拡大してから押してください（現在ズーム ${zoom} / 14以上）。`);
      return;
    }

    setLoadingMapPois(true);
    setPoiNotice(null);
    try {
      const b = map.getBounds();
      const fetched = await fetchPoisInBounds(
        {
          south: b.getSouth(),
          west: b.getWest(),
          north: b.getNorth(),
          east: b.getEast(),
        },
        { category: categoryFilter },
      );

      const newOnly = fetched.filter(
        (incoming) =>
          !mapPois.some(
            (existing) =>
              existing.id === incoming.id ||
              (existing.name === incoming.name &&
                calcDistanceMeters(existing.lat, existing.lng, incoming.lat, incoming.lng) <= 20),
          ),
      );
      const merged = [...newOnly, ...mapPois].slice(0, MAX_ACCUMULATED_POIS);
      setMapPois(merged);

      if (merged.length === 0) {
        setPoiNotice('この表示範囲に該当するスポットが見つかりませんでした。');
      } else if (newOnly.length === 0) {
        setPoiNotice(`この範囲の新しいスポットはありませんでした（合計 ${merged.length} 件表示中）。`);
      } else {
        setPoiNotice(
          `新しく ${newOnly.length} 件を追加しました（合計 ${merged.length} 件表示中・丸いアイコンをクリックで記録）。`,
        );
      }
    } catch {
      setPoiNotice('スポットデータの取得に失敗しました。しばらく待ってから再度お試しください。');
    } finally {
      setLoadingMapPois(false);
    }
  }

  async function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;

    setSearching(true);
    setSearchError(null);
    try {
      const gmapsParsed = parseGoogleMapsInput(q);
      if (gmapsParsed) {
        const resolved = await resolveGoogleMapsInput(q);
        if (resolved?.needsFullUrlNotice) {
          setSearchResults([]);
          setSearchError(
            '短縮 URL（maps.app.goo.gl）は GitHub Pages などの静的版では展開できません。Google マップで開いた後の長い URL（https://www.google.com/maps/...）を貼り付けてください。',
          );
          return;
        }
        if (typeof resolved?.lat === 'number' && typeof resolved?.lng === 'number') {
          setSearchResults([]);
          setSearchError(null);
          mapRef.current?.setView([resolved.lat, resolved.lng], 16, { animate: true });
          openDraftAtCoords(resolved.lat, resolved.lng, {
            name: resolved.name,
            url: resolved.canonicalUrl,
            replaceAll: Boolean(resolved.name || resolved.canonicalUrl),
          });
          return;
        }
        const fallbackQuery = resolved?.query || resolved?.name;
        if (fallbackQuery) {
          const center = mapRef.current?.getCenter();
          const results = await searchPlaces(
            fallbackQuery,
            center ? { lat: center.lat, lng: center.lng } : undefined,
          );
          setSearchResults(results);
          if (results.length === 0) {
            setSearchError('Google マップ URL から座標を取得できませんでした。地図をクリックしてピンを置けます。');
          }
          return;
        }
      }

      const center = mapRef.current?.getCenter();
      const results = await searchPlaces(
        q,
        center ? { lat: center.lat, lng: center.lng } : undefined,
      );
      setSearchResults(results);
      if (results.length === 0) {
        setSearchError('一致する場所が見つかりませんでした。下のリンクから Google マップで確認するか、URL を直接貼り付けできます。');
      }
    } catch {
      setSearchResults([]);
      setSearchError('場所の検索に失敗しました（オフラインの可能性があります）。地図をクリックして直接登録できます。');
    } finally {
      setSearching(false);
    }
  }

  function handleSelectSearchResult(item: GeoSearchResult) {
    setSearchResults([]);
    setSearchError(null);
    mapRef.current?.setView([item.lat, item.lng], 15, { animate: true });
    openDraftAtCoords(item.lat, item.lng, {
      name: item.name,
      area: item.area,
      address: item.address,
      replaceAll: true,
    });
  }

  function handleMoveToCurrentLocation() {
    if (!navigator.geolocation) {
      setSearchError('このブラウザは現在地取得に対応していません。');
      return;
    }
    setLocating(true);
    setSearchError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const { latitude, longitude } = pos.coords;
        mapRef.current?.setView([latitude, longitude], 15, { animate: true });
        openDraftAtCoords(latitude, longitude);
      },
      () => {
        setLocating(false);
        setSearchError('現在地を取得できませんでした。位置情報の許可設定を確認するか、地図をクリックしてください。');
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }

  async function handleSaveFromDrawer(spot: Spot) {
    await onSaveSpot(spot);
    hasInitialFitRef.current = true;
    setDrawerOpen(false);
    setDraftCoords(null);
    setPrefill(null);
    setNearbyPois([]);
    if (typeof spot.lat === 'number' && typeof spot.lng === 'number') {
      mapRef.current?.panTo([spot.lat, spot.lng], { animate: true });
    }
  }

  const unmappedCount = spots.filter(
    (s) => typeof s.lat !== 'number' || typeof s.lng !== 'number',
  ).length;

  const isQueryGoogleUrl = Boolean(parseGoogleMapsInput(searchQuery));
  const subMapLat = draftCoords?.lat ?? selectedSpot?.lat ?? mapCenter.lat;
  const subMapLng = draftCoords?.lng ?? selectedSpot?.lng ?? mapCenter.lng;
  const subMapLabel = draftCoords
    ? '登録中の仮ピン'
    : selectedSpot
      ? selectedSpot.name
      : '表示中の地図中心';
  const subMapEmbedUrl = showGoogleSubMap
    ? buildGoogleMapsEmbedUrl({
        lat: subMapLat,
        lng: subMapLng,
        query: selectedSpot && typeof selectedSpot.lat !== 'number' ? selectedSpot.name : undefined,
        mode: googleSubMapMode,
        zoom: draftCoords || selectedSpot ? 17 : 15,
      })
    : null;

  return (
    <div className="map-view-container">
      <div className="map-overlay-controls">
        {/* 場所検索＆現在地 */}
        <div className="map-search-wrapper">
          <form className="map-search-bar" onSubmit={handleSearchSubmit}>
            <Search size={16} color="var(--text-light)" />
            <input
              ref={searchInputRef}
              className="map-search-input"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (!e.target.value.trim()) {
                  setSearchResults([]);
                  setSearchError(null);
                }
              }}
              placeholder="スポット検索、または Google マップ URL を貼り付け..."
            />
            {searchQuery && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: 4 }}
                onClick={() => {
                  setSearchQuery('');
                  setSearchResults([]);
                  setSearchError(null);
                }}
                aria-label="検索をクリア"
              >
                <X size={14} />
              </button>
            )}
            <button type="submit" className="btn btn-primary btn-sm" disabled={searching}>
              {searching ? '検索中...' : '検索'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleMoveToCurrentLocation}
              disabled={locating}
              title="現在地にピンを置いて記録"
            >
              <LocateFixed size={15} />
              <span className="hide-sm">{locating ? '測位中' : '現在地'}</span>
            </button>
          </form>

          {searchError && (
            <div className="map-search-results">
              <div style={{ padding: '10px 12px', fontSize: '0.82rem', color: 'var(--danger)' }}>
                <div>{searchError}</div>
                {searchQuery.trim() && !isQueryGoogleUrl && (
                  <a
                    href={buildGoogleMapsSearchUrl(searchQuery, mapCenter)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="gmaps-sub-link"
                  >
                    <ExternalLink size={13} />
                    Google マップで「{searchQuery.trim()}」を調べる
                  </a>
                )}
              </div>
            </div>
          )}

          {searchResults.length > 0 && (
            <div className="map-search-results" role="listbox" aria-label="検索候補">
              {searchResults.map((item, idx) => (
                <button
                  key={`${item.lat}_${item.lng}_${idx}`}
                  type="button"
                  className="map-search-result-item"
                  onClick={() => handleSelectSearchResult(item)}
                >
                  <MapPin size={15} color="var(--accent)" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div style={{ minWidth: 0 }}>
                    <strong>{item.name}</strong>
                    <span>{item.displayName}</span>
                  </div>
                </button>
              ))}
              {searchQuery.trim() && !isQueryGoogleUrl && (
                <div className="map-search-gmaps-footer">
                  <a
                    href={buildGoogleMapsSearchUrl(searchQuery, mapCenter)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="gmaps-sub-link"
                  >
                    <ExternalLink size={13} />
                    Google マップでも「{searchQuery.trim()}」を確認する
                  </a>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 絞り込み＋周辺のスポット表示コントロール */}
        <div className="map-control-card">
          <button
            type="button"
            className={`stat-chip ${statusFilter === 'all' ? 'active' : ''}`}
            onClick={() => setStatusFilter('all')}
          >
            すべて ({spots.length - unmappedCount})
          </button>
          <button
            type="button"
            className={`stat-chip want ${statusFilter === 'want' ? 'active' : ''}`}
            onClick={() => setStatusFilter('want')}
          >
            行きたい
          </button>
          <button
            type="button"
            className={`stat-chip visited ${statusFilter === 'visited' ? 'active' : ''}`}
            onClick={() => setStatusFilter('visited')}
          >
            行った
          </button>

          <button
            type="button"
            className={`stat-chip frequent ${frequentOnly ? 'active' : ''}`}
            onClick={() => setFrequentOnly((prev) => !prev)}
          >
            <Repeat size={13} />
            よく行く
          </button>

          <select
            className="field-select"
            style={{ padding: '5px 8px', fontSize: '0.82rem' }}
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | SpotCategory)}
            aria-label="カテゴリ絞り込み"
          >
            <option value="all">全カテゴリ</option>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleLoadMapPois}
            disabled={loadingMapPois}
            title="現在の地図範囲にあるスポットをクリック可能なアイコンで表示"
          >
            <Compass size={14} />
            {loadingMapPois
              ? 'スポットを取得中...'
              : mapPois.length > 0
                ? `周辺のスポットを追加 (${visibleMapPois.length})`
                : 'この周辺のスポットを表示'}
          </button>

          {mapPois.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setMapPois([]);
                setPoiNotice(null);
                setOverlappingItems([]);
              }}
              title="周辺のスポット表示を消す"
            >
              非表示
            </button>
          )}

          <button
            type="button"
            className={`stat-chip gmaps ${showGoogleSubMap ? 'active' : ''}`}
            onClick={() => setShowGoogleSubMap((prev) => !prev)}
            title="右下に Google マップをサブ表示して位置や周辺店舗名を確認"
          >
            <Globe size={13} />
            Googleサブ地図
          </button>

          {unmappedCount > 0 && (
            <span style={{ fontSize: '0.76rem', color: 'var(--text-light)', paddingRight: 4 }}>
              座標なし: {unmappedCount}件
            </span>
          )}
        </div>

        {poiNotice && (
          <div className="map-poi-notice">
            <span>{poiNotice}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: 2 }}
              onClick={() => setPoiNotice(null)}
              aria-label="案内を閉じる"
            >
              <X size={13} />
            </button>
          </div>
        )}
      </div>

      <div className="map-canvas" ref={mapContainerRef} />

      {!drawerOpen && !selectedSpot && overlappingItems.length === 0 && (
        <div className="map-hint-bar">
          <span>地図をクリックしてピンを置くか、「この周辺のスポットを表示」からスポットを選べます</span>
          {spots.length === 0 && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onLoadSamples}>
              <Sparkles size={13} />
              サンプルデータで試す
            </button>
          )}
        </div>
      )}

      {!drawerOpen && overlappingItems.length > 0 && (
        <div className="map-overlap-card" role="region" aria-label="重なっているスポット選択">
          <div className="map-overlap-header">
            <strong>重なっているスポット（{overlappingItems.length}件）</strong>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {(mapRef.current?.getZoom() ?? 0) < 21 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    const first = overlappingItems[0];
                    const map = mapRef.current;
                    if (map && first) {
                      map.setView([first.lat, first.lng], Math.min(21, map.getZoom() + 2), {
                        animate: true,
                      });
                    }
                    setOverlappingItems([]);
                  }}
                >
                  <ZoomIn size={13} />
                  さらに拡大
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: 3 }}
                onClick={() => setOverlappingItems([])}
                aria-label="閉じる"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          <div className="map-overlap-list">
            {overlappingItems.map((item) => {
              if (item.kind === 'spot') {
                const comm =
                  activeCommunityId === 'all'
                    ? communityMap.get(resolveSpotCommunityId(item.spot, communities))
                    : null;
                return (
                  <button
                    key={`spot_${item.spot.id}`}
                    type="button"
                    className="map-overlap-item"
                    onClick={() => {
                      setOverlappingItems([]);
                      setSelectedSpotId(item.spot.id);
                    }}
                  >
                    <span className={`status-badge ${item.spot.status}`}>
                      {STATUS_LABELS[item.spot.status]}
                    </span>
                    <div className="map-overlap-item-text">
                      <strong>{item.spot.name}</strong>
                      <span>
                        {comm ? `${comm.name}・` : ''}
                        {item.spot.area || CATEGORY_MAP[item.spot.category]?.label || 'スポット'}
                      </span>
                    </div>
                  </button>
                );
              }
              const catColor = CATEGORY_MAP[item.poi.category]?.color || '#475569';
              return (
                <button
                  key={`poi_${item.poi.id}`}
                  type="button"
                  className="map-overlap-item"
                  onClick={() => handleSelectPoi(item.poi)}
                >
                  <span className="nearby-poi-dot" style={{ backgroundColor: catColor }} />
                  <div className="map-overlap-item-text">
                    <strong>{item.poi.name}</strong>
                    <span>{item.poi.subLabel}（未登録スポット）</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {drawerOpen && (
        <MapSpotDrawer
          communities={communities}
          defaultCommunityId={defaultCommunityId}
          draftCoords={draftCoords}
          draftStatus={draftStatus}
          onChangeStatus={setDraftStatus}
          prefill={prefill}
          reverseLoading={reverseLoading}
          nearbyPois={nearbyPois}
          nearbyLoading={nearbyLoading}
          onPickPoi={handleSelectPoi}
          onClearCoords={() => setDraftCoords(null)}
          onClose={() => {
            setDrawerOpen(false);
            setDraftCoords(null);
            setPrefill(null);
            setNearbyPois([]);
          }}
          onSave={handleSaveFromDrawer}
        />
      )}

      {selectedSpot && !drawerOpen && (
        <div className="map-preview-card">
          {previewPhotoSrc ? (
            <img className="map-preview-thumb" src={previewPhotoSrc} alt={selectedSpot.name} />
          ) : (
            <div
              className="map-preview-thumb"
              style={{
                display: 'grid',
                placeItems: 'center',
                backgroundColor: CATEGORY_MAP[selectedSpot.category]?.bgColor || '#f1f5f9',
                color: CATEGORY_MAP[selectedSpot.category]?.color || '#475569',
              }}
            >
              <CategoryIcon category={selectedSpot.category} size={26} />
            </div>
          )}

          <div className="map-preview-body">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span className={`status-badge ${selectedSpot.status}`}>
                  {STATUS_LABELS[selectedSpot.status]}
                </span>
                {selectedSpot.isFrequent && (
                  <span className="frequent-badge inline">
                    <Repeat size={11} />
                    よく行く
                  </span>
                )}
                {(() => {
                  const imp = getSpotImportance(selectedSpot);
                  const impMeta = imp ? IMPORTANCE_MAP[imp] : null;
                  if (!impMeta) return null;
                  return (
                    <span
                      className="importance-badge"
                      style={{
                        backgroundColor: impMeta.bgColor,
                        color: impMeta.color,
                        borderColor: impMeta.borderColor,
                      }}
                    >
                      {impMeta.shortLabel}
                    </span>
                  );
                })()}
                {activeCommunityId === 'all' && (() => {
                  const comm = communityMap.get(resolveSpotCommunityId(selectedSpot, communities));
                  if (!comm) return null;
                  return (
                    <span className="community-badge">
                      <span className="community-dot sm" style={{ backgroundColor: comm.color }} />
                      {comm.name}
                    </span>
                  );
                })()}
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: 2 }}
                onClick={() => setSelectedSpotId(null)}
                aria-label="プレビューを閉じる"
              >
                <X size={15} />
              </button>
            </div>
            <strong
              style={{
                fontSize: '0.95rem',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {selectedSpot.name}
            </strong>
            {selectedSpot.area && (
              <span className="area-text" style={{ fontSize: '0.78rem' }}>
                <MapPin size={12} />
                {selectedSpot.area}
              </span>
            )}
            <div style={{ marginTop: 'auto', paddingTop: 4, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => onSelectSpot(selectedSpot)}
              >
                詳細・記録を見る
              </button>
              {selectedSpot.status === 'want' && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onQuickVisit(selectedSpot)}
                >
                  <CheckCircle2 size={13} />
                  行った記録
                </button>
              )}
              <a
                href={
                  typeof selectedSpot.lat === 'number' && typeof selectedSpot.lng === 'number'
                    ? buildGoogleMapsPinUrl(selectedSpot.lat, selectedSpot.lng)
                    : buildGoogleMapsBusinessSearchUrl(selectedSpot.name, selectedSpot.area)
                }
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-ghost btn-sm"
                title="Google マップで確認"
              >
                <ExternalLink size={13} />
                Google
              </a>
            </div>
          </div>
        </div>
      )}

      {showGoogleSubMap && subMapEmbedUrl && (
        <aside
          className={`google-submap-panel ${drawerOpen ? 'drawer-open' : ''}`}
          aria-label="Google サブ地図"
        >
          <div className="google-submap-header">
            <div style={{ minWidth: 0 }}>
              <strong>Google サブ地図</strong>
              <span>{subMapLabel}</span>
            </div>
            <div className="google-submap-actions">
              <div className="google-submap-mode-group">
                <button
                  type="button"
                  className={`google-submap-mode-btn ${googleSubMapMode === 'roadmap' ? 'active' : ''}`}
                  onClick={() => setGoogleSubMapMode('roadmap')}
                >
                  地図
                </button>
                <button
                  type="button"
                  className={`google-submap-mode-btn ${googleSubMapMode === 'satellite' ? 'active' : ''}`}
                  onClick={() => setGoogleSubMapMode('satellite')}
                >
                  航空写真
                </button>
              </div>
              <a
                href={buildGoogleMapsPinUrl(subMapLat, subMapLng)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-ghost btn-sm"
                style={{ padding: 4 }}
                title="Google マップで開く"
              >
                <ExternalLink size={14} />
              </a>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: 4 }}
                onClick={() => setShowGoogleSubMap(false)}
                aria-label="Google サブ地図を閉じる"
              >
                <X size={14} />
              </button>
            </div>
          </div>
          <iframe
            className="google-submap-iframe"
            src={subMapEmbedUrl}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            title="Google マップ サブ表示"
          />
        </aside>
      )}
    </div>
  );
}
