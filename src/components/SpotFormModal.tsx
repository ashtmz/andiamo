import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { ExternalLink, MapPin, Repeat, Search, Star, X } from 'lucide-react';
import {
  CATEGORIES,
  createId,
  getSpotImportance,
  IMPORTANCE_OPTIONS,
  REVISIT_LABELS,
} from '../lib/constants';
import { reverseGeocode, searchPlaces, type GeoSearchResult } from '../lib/geocoding';
import {
  buildGoogleMapsSearchUrl,
  parseGoogleMapsInput,
  resolveGoogleMapsInput,
} from '../lib/googleMaps';
import { createDraftPinIcon } from '../lib/mapPin';
import type {
  Community,
  RevisitIntent,
  Spot,
  SpotCategory,
  SpotImportance,
  SpotStatus,
} from '../types';

interface SpotFormModalProps {
  communities: Community[];
  defaultCommunityId: string;
  initialSpot?: Spot | null;
  initialCoords?: { lat: number; lng: number } | null;
  onClose: () => void;
  onSave: (spot: Spot) => void;
}

export function SpotFormModal({
  communities,
  defaultCommunityId,
  initialSpot,
  initialCoords,
  onClose,
  onSave,
}: SpotFormModalProps) {
  const isEditing = Boolean(initialSpot);

  const [communityId, setCommunityId] = useState(initialSpot?.communityId || defaultCommunityId);
  const [name, setName] = useState(initialSpot?.name || '');
  const [status, setStatus] = useState<SpotStatus>(initialSpot?.status || 'want');
  const [category, setCategory] = useState<SpotCategory>(initialSpot?.category || 'gourmet');
  const [area, setArea] = useState(initialSpot?.area || '');
  const [importance, setImportance] = useState<SpotImportance>(
    (initialSpot ? getSpotImportance(initialSpot) : undefined) || 'medium',
  );
  const [isFrequent, setIsFrequent] = useState<boolean>(Boolean(initialSpot?.isFrequent));
  const [address, setAddress] = useState(initialSpot?.address || '');
  const [url, setUrl] = useState(initialSpot?.url || '');
  const [tagsText, setTagsText] = useState(initialSpot?.tags.join(', ') || '');
  const [memo, setMemo] = useState(initialSpot?.memo || '');

  const [latStr, setLatStr] = useState(
    initialSpot?.lat !== undefined
      ? String(initialSpot.lat)
      : initialCoords
        ? initialCoords.lat.toFixed(6)
        : '',
  );
  const [lngStr, setLngStr] = useState(
    initialSpot?.lng !== undefined
      ? String(initialSpot.lng)
      : initialCoords
        ? initialCoords.lng.toFixed(6)
        : '',
  );

  // 新規作成時に「行った」を選んだ場合用の初回訪問記録
  const [visitDate, setVisitDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [visitRating, setVisitRating] = useState(4);
  const [visitMemo, setVisitMemo] = useState('');
  const [visitRevisit, setVisitRevisit] = useState<RevisitIntent>('maybe');

  const [geoQuery, setGeoQuery] = useState('');
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoResults, setGeoResults] = useState<GeoSearchResult[]>([]);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const areaTouchedRef = useRef(Boolean(initialSpot?.area));
  const addressTouchedRef = useRef(Boolean(initialSpot?.address));
  const reverseAbortRef = useRef<AbortController | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);

  const parsedLat = latStr.trim() ? Number.parseFloat(latStr) : undefined;
  const parsedLng = lngStr.trim() ? Number.parseFloat(lngStr) : undefined;
  const hasValidCoords =
    parsedLat !== undefined &&
    parsedLng !== undefined &&
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180;

  const applyReverseAt = useCallback(async (lat: number, lng: number) => {
    reverseAbortRef.current?.abort();
    const controller = new AbortController();
    reverseAbortRef.current = controller;

    const rev = await reverseGeocode(lat, lng, controller.signal);
    if (!rev || controller.signal.aborted) return;

    if (!areaTouchedRef.current && rev.area) {
      setArea(rev.area);
    }
    if (!addressTouchedRef.current && rev.address) {
      setAddress(rev.address);
    }
  }, []);

  const applyReverseRef = useRef(applyReverseAt);
  applyReverseRef.current = applyReverseAt;

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const initialCenter: [number, number] = hasValidCoords
      ? [parsedLat!, parsedLng!]
      : [35.6812, 139.7671];
    const initialZoom = hasValidCoords ? 14 : 5;

    const map = L.map(container, { maxZoom: 21 }).setView(initialCenter, initialZoom);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 21,
      maxNativeZoom: 19,
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      setLatStr(e.latlng.lat.toFixed(6));
      setLngStr(e.latlng.lng.toFixed(6));
      void applyReverseRef.current(e.latlng.lat, e.latlng.lng);
    });

    mapRef.current = map;
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 120);

    return () => {
      clearTimeout(timer);
      reverseAbortRef.current?.abort();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // 初期化時のみ生成する
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }

    if (hasValidCoords) {
      const marker = L.marker([parsedLat!, parsedLng!], {
        icon: createDraftPinIcon(status),
        draggable: true,
      }).addTo(map);

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        setLatStr(pos.lat.toFixed(6));
        setLngStr(pos.lng.toFixed(6));
        void applyReverseRef.current(pos.lat, pos.lng);
      });

      markerRef.current = marker;
    }
  }, [hasValidCoords, parsedLat, parsedLng, status]);

  function applySearchResult(item: GeoSearchResult) {
    setLatStr(item.lat.toFixed(6));
    setLngStr(item.lng.toFixed(6));
    if (!name.trim() && item.name) {
      setName(item.name);
    }
    if (!areaTouchedRef.current && item.area) {
      setArea(item.area);
    }
    if (!addressTouchedRef.current && item.address) {
      setAddress(item.address);
    }
    setGeoResults([]);
    mapRef.current?.setView([item.lat, item.lng], 15);
  }

  async function handleGeocodeSearch() {
    const query = (geoQuery || name || address || area).trim();
    if (!query) {
      setGeoError('検索する地名や住所、または Google マップ URL を入力してください。');
      return;
    }
    setGeoLoading(true);
    setGeoError(null);
    try {
      const gmapsParsed = parseGoogleMapsInput(query);
      if (gmapsParsed) {
        const resolved = await resolveGoogleMapsInput(query);
        if (resolved?.needsFullUrlNotice) {
          setGeoResults([]);
          setGeoError(
            '短縮 URL（maps.app.goo.gl）は静的公開版では展開できません。Google マップで開いた後の長い URL（https://www.google.com/maps/...）を貼り付けてください。',
          );
          return;
        }
        if (typeof resolved?.lat === 'number' && typeof resolved?.lng === 'number') {
          setLatStr(resolved.lat.toFixed(6));
          setLngStr(resolved.lng.toFixed(6));
          if (!name.trim() && resolved.name) setName(resolved.name);
          if (!url.trim() && resolved.canonicalUrl) setUrl(resolved.canonicalUrl);
          setGeoResults([]);
          setGeoError(null);
          mapRef.current?.setView([resolved.lat, resolved.lng], 16);
          void applyReverseAt(resolved.lat, resolved.lng);
          return;
        }
        const fallbackQuery = resolved?.query || resolved?.name;
        if (fallbackQuery) {
          const results = await searchPlaces(fallbackQuery);
          if (results.length === 1) {
            applySearchResult(results[0]);
            return;
          }
          if (results.length > 1) {
            setGeoResults(results);
            return;
          }
        }
      }

      const results = await searchPlaces(query);
      if (results.length === 0) {
        setGeoResults([]);
        setGeoError('一致する場所が見つかりませんでした。下のリンクから Google マップで確認するか、地図をクリックして位置を指定できます。');
        return;
      }
      if (results.length === 1) {
        applySearchResult(results[0]);
      } else {
        setGeoResults(results);
      }
    } catch {
      setGeoResults([]);
      setGeoError('位置情報の検索に失敗しました（オフラインの可能性があります）。地図をクリックして直接指定できます。');
    } finally {
      setGeoLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('場所名を入力してください。');
      return;
    }

    if ((latStr.trim() || lngStr.trim()) && !hasValidCoords) {
      setFormError('緯度・経度の値が正しくありません。両方入力するか空欄にしてください。');
      return;
    }

    const parsedUrl = url.trim();
    if (parsedUrl && !/^https?:\/\//i.test(parsedUrl)) {
      setFormError('参考URLは http:// または https:// で始めてください。');
      return;
    }

    const now = new Date().toISOString();
    const tags = tagsText
      .split(/[,、\s]+/)
      .map((t) => t.replace(/^#/, '').trim())
      .filter(Boolean);

    const existingVisits = initialSpot?.visits || [];
    const shouldAddInitialVisit =
      !isEditing && status === 'visited' && (visitMemo.trim() || visitDate);

    const visits = shouldAddInitialVisit
      ? [
          {
            id: createId('visit'),
            date: visitDate || now.slice(0, 10),
            rating: visitRating,
            memo: visitMemo.trim(),
            revisitIntent: visitRevisit,
            createdAt: now,
          },
        ]
      : existingVisits;

    const spot: Spot = {
      id: initialSpot?.id || createId('spot'),
      communityId,
      name: trimmedName,
      status,
      category,
      area: area.trim(),
      address: address.trim() || undefined,
      lat: hasValidCoords ? parsedLat : undefined,
      lng: hasValidCoords ? parsedLng : undefined,
      url: parsedUrl || undefined,
      memo: memo.trim(),
      importance,
      isFrequent: isFrequent || undefined,
      priority: status === 'want' ? importance : undefined,
      tags,
      visits,
      photos: initialSpot?.photos || [],
      createdAt: initialSpot?.createdAt || now,
      updatedAt: now,
    };

    onSave(spot);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{isEditing ? 'スポットを編集' : '新しいスポットを追加'}</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="閉じる">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'contents' }}>
          <div className="modal-body">
            {formError && <div className="alert-banner error">{formError}</div>}

            {/* 地図ピッカーを最上部に配置 */}
            <div className="section-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 className="section-title">
                  <MapPin size={16} />
                  地図から位置を指定
                </h3>
                {hasValidCoords && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setLatStr('');
                      setLngStr('');
                    }}
                  >
                    位置をクリア
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  className="field-input"
                  style={{ flex: '1 1 200px' }}
                  value={geoQuery}
                  onChange={(e) => setGeoQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleGeocodeSearch();
                    }
                  }}
                  placeholder="地名・施設名、または Google マップ URL を貼り付け"
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleGeocodeSearch}
                  disabled={geoLoading}
                >
                  <Search size={15} />
                  {geoLoading ? '検索中...' : '地図で検索'}
                </button>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-light)' }}>
                  Google マップの URL や「緯度, 経度」をそのまま貼り付けて「地図で検索」でも取り込めます。
                </span>
                <a
                  href={buildGoogleMapsSearchUrl(
                    parseGoogleMapsInput(geoQuery) ? name || area : geoQuery || name || area,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="gmaps-sub-link"
                >
                  <ExternalLink size={12} />
                  Google マップで調べる
                </a>
              </div>

              {geoResults.length > 0 && (
                <div className="map-search-results" style={{ position: 'static', marginTop: 0 }}>
                  {geoResults.map((item, idx) => (
                    <button
                      key={`${item.lat}_${item.lng}_${idx}`}
                      type="button"
                      className="map-search-result-item"
                      onClick={() => applySearchResult(item)}
                    >
                      <MapPin size={14} color="var(--accent)" style={{ flexShrink: 0, marginTop: 2 }} />
                      <div style={{ minWidth: 0 }}>
                        <strong>{item.name}</strong>
                        <span>{item.displayName}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {geoError && <div className="alert-banner warn">{geoError}</div>}

              <div className="mini-map-box" ref={mapContainerRef} />
              <div style={{ fontSize: '0.78rem', color: 'var(--text-light)' }}>
                地図をクリック、またはピンをドラッグすると座標とエリア・住所を自動補完します。
              </div>

              <div className="form-grid">
                <div className="form-field">
                  <label className="form-label" htmlFor="spot-lat">
                    緯度
                  </label>
                  <input
                    id="spot-lat"
                    className="field-input"
                    value={latStr}
                    onChange={(e) => setLatStr(e.target.value)}
                    placeholder="35.681236"
                  />
                </div>
                <div className="form-field">
                  <label className="form-label" htmlFor="spot-lng">
                    経度
                  </label>
                  <input
                    id="spot-lng"
                    className="field-input"
                    value={lngStr}
                    onChange={(e) => setLngStr(e.target.value)}
                    placeholder="139.767125"
                  />
                </div>
              </div>
            </div>

            <div className="form-grid">
              {communities.length > 1 && (
                <div className="form-field full">
                  <label className="form-label" htmlFor="spot-community">
                    コミュニティ
                  </label>
                  <select
                    id="spot-community"
                    className="field-select"
                    value={communityId}
                    onChange={(e) => setCommunityId(e.target.value)}
                  >
                    {communities.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="form-field full">
                <label className="form-label" htmlFor="spot-name">
                  場所名 <span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <input
                  id="spot-name"
                  className="field-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例：鎌倉の海沿いカフェ、嵐山 渡月橋"
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="spot-status">
                  ステータス
                </label>
                <select
                  id="spot-status"
                  className="field-select"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as SpotStatus)}
                >
                  <option value="want">行きたい（目的地メモ）</option>
                  <option value="visited">行った（記録済み）</option>
                </select>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="spot-category">
                  カテゴリ
                </label>
                <select
                  id="spot-category"
                  className="field-select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as SpotCategory)}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="spot-area">
                  エリア・地域
                </label>
                <input
                  id="spot-area"
                  className="field-input"
                  value={area}
                  onChange={(e) => {
                    areaTouchedRef.current = true;
                    setArea(e.target.value);
                  }}
                  placeholder="例：京都府・嵐山、神奈川県・鎌倉"
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="spot-importance">
                  重要度
                </label>
                <select
                  id="spot-importance"
                  className="field-select"
                  value={importance}
                  onChange={(e) => setImportance(e.target.value as SpotImportance)}
                >
                  {IMPORTANCE_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.id === 'high'
                        ? '高（最優先・大事）'
                        : opt.id === 'medium'
                          ? '中（標準）'
                          : '低（参考・メモ）'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-field full">
                <label className={`frequent-toggle-card ${isFrequent ? 'active' : ''}`}>
                  <input
                    type="checkbox"
                    checked={isFrequent}
                    onChange={(e) => setIsFrequent(e.target.checked)}
                  />
                  <Repeat size={16} color={isFrequent ? '#4338ca' : 'var(--text-light)'} />
                  <div style={{ minWidth: 0 }}>
                    <strong>よく行くスポット（定番・リピート）に分類する</strong>
                    <span>重要度とは別に、日常的に行く・繰り返し訪れる場所として絞り込めます</span>
                  </div>
                </label>
              </div>

              <div className="form-field full">
                <label className="form-label" htmlFor="spot-tags">
                  タグ（カンマ・スペース区切り）
                </label>
                <input
                  id="spot-tags"
                  className="field-input"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="例：カフェ, ドライブ, 紅葉"
                />
              </div>

              <div className="form-field full">
                <label className="form-label" htmlFor="spot-address">
                  住所
                </label>
                <input
                  id="spot-address"
                  className="field-input"
                  value={address}
                  onChange={(e) => {
                    addressTouchedRef.current = true;
                    setAddress(e.target.value);
                  }}
                  placeholder="例：京都府京都市右京区..."
                />
              </div>

              <div className="form-field full">
                <label className="form-label" htmlFor="spot-url">
                  参考URL（公式サイト・食べログ・Instagram 等）
                </label>
                <input
                  id="spot-url"
                  className="field-input"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://..."
                />
              </div>

              <div className="form-field full">
                <label className="form-label" htmlFor="spot-memo">
                  目的地メモ（行き方・おすすめメニュー・ベストシーズンなど）
                </label>
                <textarea
                  id="spot-memo"
                  className="field-textarea"
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="気になった理由、営業時間、予約要否などをメモしておけます"
                />
              </div>
            </div>

            {!isEditing && status === 'visited' && (
              <div className="section-card">
                <h3 className="section-title">初回訪問の記録</h3>
                <div className="form-grid">
                  <div className="form-field">
                    <label className="form-label" htmlFor="init-visit-date">
                      訪問日
                    </label>
                    <input
                      id="init-visit-date"
                      type="date"
                      className="field-input"
                      value={visitDate}
                      onChange={(e) => setVisitDate(e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <span className="form-label">星評価</span>
                    <div style={{ display: 'flex', gap: 6, paddingTop: 4 }}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: 4 }}
                          onClick={() => setVisitRating(n)}
                          aria-label={`評価 ${n}`}
                        >
                          <Star
                            size={20}
                            fill={n <= visitRating ? '#f59e0b' : 'none'}
                            color={n <= visitRating ? '#f59e0b' : '#cbd5e1'}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="form-field full">
                    <label className="form-label" htmlFor="init-revisit">
                      再訪したい？
                    </label>
                    <select
                      id="init-revisit"
                      className="field-select"
                      value={visitRevisit}
                      onChange={(e) => setVisitRevisit(e.target.value as RevisitIntent)}
                    >
                      {Object.entries(REVISIT_LABELS).map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field full">
                    <label className="form-label" htmlFor="init-visit-memo">
                      感想メモ
                    </label>
                    <textarea
                      id="init-visit-memo"
                      className="field-textarea"
                      value={visitMemo}
                      onChange={(e) => setVisitMemo(e.target.value)}
                      placeholder="行ってみて良かった点・注意点などを記録できます"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              キャンセル
            </button>
            <button type="submit" className="btn btn-primary">
              {isEditing ? '変更を保存' : 'スポットを追加'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
