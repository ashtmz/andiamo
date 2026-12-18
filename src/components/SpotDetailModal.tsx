import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Bookmark,
  Camera,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  FolderOpen,
  MapPin,
  Navigation,
  Plus,
  Repeat,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  createId,
  getSpotImportance,
  IMPORTANCE_MAP,
  IMPORTANCE_OPTIONS,
  REVISIT_LABELS,
  sortCommunitiesHierarchically,
  STATUS_LABELS,
} from '../lib/constants';
import {
  buildGoogleMapsBusinessSearchUrl,
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsEmbedUrl,
  buildGoogleMapsPinUrl,
} from '../lib/googleMaps';
import { deleteLocalPhoto, resizeImageFile, saveLocalPhoto } from '../lib/localDb';
import { createSpotDivIcon } from '../lib/mapPin';
import { usePhotoSrc, useRemotePhotoSrc } from '../lib/photoUrl';
import type { CopySpotOptions } from '../lib/spotCopy';
import { deletePhotoFromSpot, fetchSpotImages, uploadPhotoToSpot } from '../lib/syncService';
import type {
  Community,
  RevisitIntent,
  Spot,
  SpotDirectoryEntry,
  SpotImportance,
  SpotPhoto,
  SyncStatus,
} from '../types';
import { CategoryIcon } from './CategoryIcon';

interface SpotDetailModalProps {
  spot: Spot;
  community?: Community;
  communities: Community[];
  scopedRootCommunityId?: string | null;
  syncStatus: SyncStatus | null;
  initialOpenVisitForm?: boolean;
  onClose: () => void;
  onEdit: (spot: Spot) => void;
  onDelete: (spotId: string) => void;
  onUpdateSpot: (updated: Spot) => void;
  onCopyToCommunity: (
    spot: Spot,
    targetCommunityId: string,
    options: CopySpotOptions,
  ) => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

function PhotoThumbItem({
  photo,
  onClick,
  onRemove,
}: {
  photo: SpotPhoto;
  onClick: () => void;
  onRemove: () => void;
}) {
  const src = usePhotoSrc(photo, 512);
  return (
    <div className="photo-thumb-card">
      {src ? (
        <img src={src} alt={photo.caption || photo.filename} onClick={onClick} />
      ) : (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'grid',
            placeItems: 'center',
            color: 'var(--text-light)',
            fontSize: '0.74rem',
            padding: 8,
            textAlign: 'center',
          }}
        >
          読み込み不可
        </div>
      )}
      <button
        type="button"
        className="photo-delete-btn"
        title="写真を削除"
        aria-label="写真を削除"
        onClick={(e) => {
          e.stopPropagation();
          onRemove();
        }}
      >
        <X size={13} />
      </button>
    </div>
  );
}

function SpotLightbox({
  photo,
  onClose,
  onSaveCaption,
}: {
  photo: SpotPhoto;
  onClose: () => void;
  onSaveCaption: (caption: string) => void;
}) {
  const src = usePhotoSrc(photo, 1920);
  const [caption, setCaption] = useState(photo.caption || '');

  return (
    <div className="lightbox-backdrop" onClick={onClose}>
      <div
        style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center' }}
        onClick={(e) => e.stopPropagation()}
      >
        {src ? (
          <img className="lightbox-img" src={src} alt={photo.caption || photo.filename} />
        ) : (
          <div style={{ color: '#fff', padding: 40 }}>画像を読み込めませんでした</div>
        )}
        <div className="lightbox-bar">
          <input
            className="field-input"
            style={{ width: 260, background: 'rgba(255,255,255,0.95)' }}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="写真のメモ・キャプション"
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              onSaveCaption(caption.trim());
              onClose();
            }}
          >
            メモを保存
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}

function RemoteSpotImageThumb({
  entry,
  onPick,
}: {
  entry: SpotDirectoryEntry;
  onPick: (entry: SpotDirectoryEntry) => void;
}) {
  const src = useRemotePhotoSrc(entry.path, 512);
  return (
    <div
      className="photo-thumb-card"
      style={{ cursor: 'pointer' }}
      onClick={() => onPick(entry)}
      title={entry.name}
    >
      {src ? (
        <img src={src} alt={entry.name} loading="lazy" />
      ) : (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'grid',
            placeItems: 'center',
            color: 'var(--text-light)',
            fontSize: '0.72rem',
          }}
        >
          読込中...
        </div>
      )}
    </div>
  );
}

function SpotRemotePickerModal({
  onClose,
  onPick,
}: {
  onClose: () => void;
  onPick: (entry: SpotDirectoryEntry) => void;
}) {
  const [currentPath, setCurrentPath] = useState('/');
  const [entries, setEntries] = useState<SpotDirectoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchSpotImages(currentPath);
        if (active) setEntries(res.entries);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : '画像一覧の取得に失敗しました。');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [currentPath]);

  const parentPath =
    currentPath === '/'
      ? null
      : currentPath.split('/').slice(0, -1).join('/') || '/';

  return (
    <div className="modal-backdrop" style={{ zIndex: 80 }} onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Creator Spot の写真から選ぶ</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {parentPath && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setCurrentPath(parentPath)}
              >
                上のフォルダへ
              </button>
            )}
            <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              現在地: <code>{currentPath}</code>
            </span>
          </div>

          {error && <div className="alert-banner error">{error}</div>}
          {loading ? (
            <p style={{ color: 'var(--text-muted)' }}>読み込み中...</p>
          ) : entries.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>このフォルダに画像はありません。</p>
          ) : (
            <div className="photo-grid-sm">
              {entries.map((entry) =>
                entry.dir ? (
                  <button
                    key={entry.path}
                    type="button"
                    className="btn btn-secondary"
                    style={{
                      height: '100%',
                      minHeight: 110,
                      flexDirection: 'column',
                      justifyContent: 'center',
                      wordBreak: 'break-all',
                    }}
                    onClick={() => setCurrentPath(entry.path)}
                  >
                    <FolderOpen size={24} />
                    <span style={{ fontSize: '0.78rem' }}>{entry.name}</span>
                  </button>
                ) : (
                  <RemoteSpotImageThumb key={entry.path} entry={entry} onPick={onPick} />
                ),
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function SpotDetailModal({
  spot,
  community,
  communities,
  scopedRootCommunityId = null,
  syncStatus,
  initialOpenVisitForm = false,
  onClose,
  onEdit,
  onDelete,
  onUpdateSpot,
  onCopyToCommunity,
  onNotify,
}: SpotDetailModalProps) {
  const category = CATEGORY_MAP[spot.category] || CATEGORY_MAP.other;
  const [confirmDelete, setConfirmDelete] = useState(false);

  const targetCommunities = useMemo(
    () =>
      sortCommunitiesHierarchically(communities, scopedRootCommunityId).filter(
        ({ community: c }) => c.id !== community?.id,
      ),
    [communities, scopedRootCommunityId, community?.id],
  );
  const [showCopyPanel, setShowCopyPanel] = useState(false);
  const [copyTargetId, setCopyTargetId] = useState('');
  const [copyIncludeVisits, setCopyIncludeVisits] = useState(true);
  const [copyIncludePhotos, setCopyIncludePhotos] = useState(true);
  const [copying, setCopying] = useState(false);

  useEffect(() => {
    if (targetCommunities.length === 0) {
      setCopyTargetId('');
    } else if (!targetCommunities.some(({ community: c }) => c.id === copyTargetId)) {
      setCopyTargetId(targetCommunities[0].community.id);
    }
  }, [targetCommunities, copyTargetId]);

  // 訪問記録フォーム
  const [showVisitForm, setShowVisitForm] = useState(initialOpenVisitForm);
  const [visitDate, setVisitDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [visitRating, setVisitRating] = useState(5);
  const [visitRevisit, setVisitRevisit] = useState<RevisitIntent>('definitely');
  const [visitMemo, setVisitMemo] = useState('');

  // 写真関連
  const [uploading, setUploading] = useState(false);
  const [showSpotPicker, setShowSpotPicker] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<SpotPhoto | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // ミニ地図
  const miniMapContainerRef = useRef<HTMLDivElement | null>(null);
  const hasCoords = typeof spot.lat === 'number' && typeof spot.lng === 'number';
  type DetailMapMode = 'osm' | 'gmaps_road' | 'gmaps_sat';
  const [detailMapMode, setDetailMapMode] = useState<DetailMapMode>(() =>
    hasCoords ? 'osm' : 'gmaps_road',
  );

  useEffect(() => {
    setDetailMapMode(typeof spot.lat === 'number' && typeof spot.lng === 'number' ? 'osm' : 'gmaps_road');
  }, [spot.id, spot.lat, spot.lng]);

  useEffect(() => {
    if (!hasCoords || detailMapMode !== 'osm' || !miniMapContainerRef.current) return;
    const map = L.map(miniMapContainerRef.current, {
      scrollWheelZoom: false,
      maxZoom: 21,
    }).setView([spot.lat!, spot.lng!], 14);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 21,
      maxNativeZoom: 19,
    }).addTo(map);

    L.marker([spot.lat!, spot.lng!], { icon: createSpotDivIcon(spot.status) }).addTo(map);

    const timer = setTimeout(() => map.invalidateSize(), 120);
    return () => {
      clearTimeout(timer);
      map.remove();
    };
  }, [hasCoords, detailMapMode, spot.lat, spot.lng, spot.status]);

  const googleEmbedUrl =
    detailMapMode !== 'osm'
      ? buildGoogleMapsEmbedUrl({
          lat: spot.lat,
          lng: spot.lng,
          query: [spot.name, spot.address || spot.area].filter(Boolean).join(' '),
          mode: detailMapMode === 'gmaps_sat' ? 'satellite' : 'roadmap',
          zoom: 16,
        })
      : null;

  function handleAddVisit(e: React.FormEvent) {
    e.preventDefault();
    const now = new Date().toISOString();
    const newVisit = {
      id: createId('visit'),
      date: visitDate || now.slice(0, 10),
      rating: visitRating,
      memo: visitMemo.trim(),
      revisitIntent: visitRevisit,
      createdAt: now,
    };

    const updated: Spot = {
      ...spot,
      status: 'visited',
      visits: [newVisit, ...spot.visits],
      updatedAt: now,
    };
    onUpdateSpot(updated);
    setVisitMemo('');
    setShowVisitForm(false);
    onNotify('訪問記録を追加しました。');
  }

  function handleDeleteVisit(visitId: string) {
    const now = new Date().toISOString();
    const updatedVisits = spot.visits.filter((v) => v.id !== visitId);
    onUpdateSpot({
      ...spot,
      visits: updatedVisits,
      updatedAt: now,
    });
    onNotify('訪問記録を削除しました。');
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setUploading(true);
    try {
      const addedPhotos: SpotPhoto[] = [];
      const canUploadDirectly = Boolean(syncStatus?.connected && syncStatus?.canWrite);

      for (const file of files) {
        const processed = await resizeImageFile(file);
        const localKey = createId('photo');
        const createdAt = new Date().toISOString();

        await saveLocalPhoto({
          id: localKey,
          filename: processed.filename,
          blob: processed.blob,
          mimeType: processed.mimeType,
          createdAt,
        });

        if (canUploadDirectly) {
          try {
            const uploaded = await uploadPhotoToSpot(
              processed.blob,
              processed.filename,
              processed.mimeType,
            );
            addedPhotos.push({
              id: localKey,
              source: 'spot_upload',
              spotPath: uploaded.spotPath,
              localKey,
              filename: uploaded.filename,
              createdAt,
            });
            continue;
          } catch {
            // 接続失敗時はローカル保存のみにとどめる（後の同期で再送される）
          }
        }

        addedPhotos.push({
          id: localKey,
          source: 'local',
          localKey,
          filename: processed.filename,
          createdAt,
        });
      }

      onUpdateSpot({
        ...spot,
        photos: [...spot.photos, ...addedPhotos],
        updatedAt: new Date().toISOString(),
      });
      onNotify(`写真 ${addedPhotos.length} 枚を追加しました。`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '写真の追加に失敗しました。', true);
    } finally {
      setUploading(false);
    }
  }

  function handlePickRemotePhoto(entry: SpotDirectoryEntry) {
    const createdAt = new Date().toISOString();
    const newPhoto: SpotPhoto = {
      id: createId('photo'),
      source: 'spot_existing',
      spotPath: entry.path,
      filename: entry.name,
      createdAt,
    };
    onUpdateSpot({
      ...spot,
      photos: [...spot.photos, newPhoto],
      updatedAt: createdAt,
    });
    setShowSpotPicker(false);
    onNotify('Creator Spot の写真をスポットに紐づけました。');
  }

  async function handleRemovePhoto(photo: SpotPhoto) {
    if (photo.localKey) {
      await deleteLocalPhoto(photo.localKey).catch(() => {});
    }
    if (
      photo.source === 'spot_upload' &&
      photo.spotPath &&
      syncStatus?.connected &&
      syncStatus?.canWrite
    ) {
      await deletePhotoFromSpot(photo.spotPath).catch(() => {});
    }
    onUpdateSpot({
      ...spot,
      photos: spot.photos.filter((p) => p.id !== photo.id),
      updatedAt: new Date().toISOString(),
    });
    onNotify('写真を削除しました。');
  }

  function handleSaveCaption(photoId: string, caption: string) {
    onUpdateSpot({
      ...spot,
      photos: spot.photos.map((p) => (p.id === photoId ? { ...p, caption: caption || undefined } : p)),
      updatedAt: new Date().toISOString(),
    });
  }

  const sortedVisits = [...spot.visits].sort((a, b) => b.date.localeCompare(a.date));
  const currentImportance = getSpotImportance(spot);
  const importanceMeta = currentImportance ? IMPORTANCE_MAP[currentImportance] : null;

  function handleToggleFrequent() {
    const next = !spot.isFrequent;
    onUpdateSpot({
      ...spot,
      isFrequent: next || undefined,
      updatedAt: new Date().toISOString(),
    });
    onNotify(next ? '「よく行くスポット」に設定しました。' : '「よく行くスポット」を解除しました。');
  }

  function handleChangeImportance(nextValue: string) {
    const nextImportance = (nextValue || undefined) as SpotImportance | undefined;
    onUpdateSpot({
      ...spot,
      importance: nextImportance,
      priority: spot.status === 'want' ? nextImportance : undefined,
      updatedAt: new Date().toISOString(),
    });
    onNotify(
      nextImportance ? `${IMPORTANCE_MAP[nextImportance].label} に変更しました。` : '重要度を未設定にしました。',
    );
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span className={`status-badge ${spot.status}`}>
              {spot.status === 'want' ? <Bookmark size={12} /> : <CheckCircle2 size={12} />}
              {STATUS_LABELS[spot.status]}
            </span>
            <h2 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {spot.name}
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onEdit(spot)}>
              <Edit3 size={14} />
              編集
            </button>
            {!confirmDelete ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setConfirmDelete(true)}
                title="スポットを削除"
              >
                <Trash2 size={15} />
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => onDelete(spot.id)}
              >
                本当に削除
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="閉じる">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {/* メタ情報 */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            {community && (
              <span className="community-badge">
                <span className="community-dot sm" style={{ backgroundColor: community.color }} />
                {community.name}
              </span>
            )}
            <span
              className="category-tag"
              style={{ backgroundColor: category.bgColor, color: category.color }}
            >
              <CategoryIcon category={spot.category} size={13} />
              {category.label}
            </span>
            {spot.area && (
              <span className="tag-chip">
                <MapPin size={12} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                {spot.area}
              </span>
            )}
            {spot.isFrequent && (
              <span className="frequent-badge inline">
                <Repeat size={12} />
                よく行くスポット
              </span>
            )}
            {importanceMeta && (
              <span
                className="importance-badge"
                style={{
                  backgroundColor: importanceMeta.bgColor,
                  color: importanceMeta.color,
                  borderColor: importanceMeta.borderColor,
                }}
              >
                {importanceMeta.label}
              </span>
            )}
            {spot.tags.map((tag) => (
              <span key={tag} className="tag-chip">
                #{tag}
              </span>
            ))}
          </div>

          <div className="detail-classify-bar">
            <button
              type="button"
              className={`frequent-toggle-btn ${spot.isFrequent ? 'active' : ''}`}
              onClick={handleToggleFrequent}
              aria-pressed={Boolean(spot.isFrequent)}
            >
              <Repeat size={14} />
              <span>{spot.isFrequent ? 'よく行くスポット（解除）' : 'よく行くスポットに設定'}</span>
            </button>

            <label className="detail-importance-control">
              <span>重要度</span>
              <select
                className="field-select"
                style={{ padding: '4px 10px', fontSize: '0.82rem' }}
                value={currentImportance || ''}
                onChange={(e) => handleChangeImportance(e.target.value)}
                aria-label="重要度を変更"
              >
                {!currentImportance && <option value="">未設定</option>}
                {IMPORTANCE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.id === 'high' ? '高' : opt.id === 'medium' ? '中' : '低'}
                  </option>
                ))}
              </select>
            </label>

            {targetCommunities.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowCopyPanel((prev) => !prev)}
              >
                <Copy size={14} />
                他のコミュニティへコピー
              </button>
            )}
          </div>

          {showCopyPanel && targetCommunities.length > 0 && (
            <div className="detail-copy-panel">
              <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-main)' }}>
                別のコミュニティへこのスポットをコピー
              </div>
              <div className="public-url-row">
                <select
                  className="field-select"
                  style={{ flex: '1 1 220px' }}
                  value={copyTargetId}
                  onChange={(e) => setCopyTargetId(e.target.value)}
                  aria-label="コピー先コミュニティ"
                >
                  {targetCommunities.map(({ community: c, depth }) => (
                    <option key={c.id} value={c.id}>
                      {'　'.repeat(depth)}
                      {depth > 0 ? '↳ ' : ''}
                      {c.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={copying || !copyTargetId}
                  onClick={async () => {
                    if (!copyTargetId) return;
                    setCopying(true);
                    try {
                      await onCopyToCommunity(spot, copyTargetId, {
                        includeVisits: copyIncludeVisits,
                        includePhotos: copyIncludePhotos,
                      });
                      setShowCopyPanel(false);
                    } finally {
                      setCopying(false);
                    }
                  }}
                >
                  {copying ? 'コピー中...' : 'コピーを実行'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowCopyPanel(false)}
                >
                  キャンセル
                </button>
              </div>
              {(spot.visits.length > 0 || spot.photos.length > 0) && (
                <div className="copy-options-row">
                  {spot.visits.length > 0 && (
                    <label>
                      <input
                        type="checkbox"
                        checked={copyIncludeVisits}
                        onChange={(e) => setCopyIncludeVisits(e.target.checked)}
                      />
                      訪問記録（{spot.visits.length}件）も含める
                    </label>
                  )}
                  {spot.photos.length > 0 && (
                    <label>
                      <input
                        type="checkbox"
                        checked={copyIncludePhotos}
                        onChange={(e) => setCopyIncludePhotos(e.target.checked)}
                      />
                      写真（{spot.photos.length}枚）も含める
                    </label>
                  )}
                </div>
              )}
            </div>
          )}

          {spot.memo && (
            <div className="section-card" style={{ background: '#ffffff' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-light)' }}>
                目的地メモ
              </div>
              <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.94rem' }}>{spot.memo}</div>
            </div>
          )}

          {(spot.address || spot.url || hasCoords || spot.name.trim()) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              {spot.address && (
                <span style={{ fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                  住所: {spot.address}
                </span>
              )}
              {spot.url && (
                <a
                  href={spot.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-secondary btn-sm"
                >
                  <ExternalLink size={13} />
                  参考リンクを開く
                </a>
              )}
              {hasCoords && (
                <>
                  <a
                    href={buildGoogleMapsPinUrl(spot.lat!, spot.lng!)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    <MapPin size={13} />
                    Googleマップで位置を開く
                  </a>
                  <a
                    href={buildGoogleMapsDirectionsUrl(spot.lat!, spot.lng!)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary btn-sm"
                  >
                    <Navigation size={13} />
                    ルート案内
                  </a>
                </>
              )}
              <a
                href={buildGoogleMapsBusinessSearchUrl(spot.name, spot.area || spot.address)}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <Search size={13} />
                Googleで店舗・クチコミ検索
              </a>
            </div>
          )}

          {(hasCoords || googleEmbedUrl) && (
            <div className="detail-map-wrapper">
              <div className="detail-map-tabs" role="tablist" aria-label="詳細地図の種類切り替え">
                {hasCoords && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={detailMapMode === 'osm'}
                    className={`detail-map-tab ${detailMapMode === 'osm' ? 'active' : ''}`}
                    onClick={() => setDetailMapMode('osm')}
                  >
                    OSM地図
                  </button>
                )}
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailMapMode === 'gmaps_road'}
                  className={`detail-map-tab ${detailMapMode === 'gmaps_road' ? 'active' : ''}`}
                  onClick={() => setDetailMapMode('gmaps_road')}
                >
                  Googleマップ
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={detailMapMode === 'gmaps_sat'}
                  className={`detail-map-tab ${detailMapMode === 'gmaps_sat' ? 'active' : ''}`}
                  onClick={() => setDetailMapMode('gmaps_sat')}
                >
                  Google航空写真
                </button>
              </div>
              {detailMapMode === 'osm' && hasCoords ? (
                <div className="mini-map-box" style={{ height: 210 }} ref={miniMapContainerRef} />
              ) : (
                googleEmbedUrl && (
                  <iframe
                    className="mini-map-iframe"
                    src={googleEmbedUrl}
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                    title={`${spot.name} の Google マップ プレビュー`}
                  />
                )
              )}
            </div>
          )}

          {/* 訪問記録 */}
          <div className="section-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 className="section-title">
                <CheckCircle2 size={16} color="var(--visited-color)" />
                行った記録（{spot.visits.length}件）
              </h3>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowVisitForm((prev) => !prev)}
              >
                <Plus size={14} />
                {showVisitForm ? '入力を閉じる' : '訪問記録を追加'}
              </button>
            </div>

            {showVisitForm && (
              <form
                onSubmit={handleAddVisit}
                style={{
                  background: '#ffffff',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-sm)',
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div className="form-grid">
                  <div className="form-field">
                    <label className="form-label" htmlFor="detail-visit-date">
                      訪問日
                    </label>
                    <input
                      id="detail-visit-date"
                      type="date"
                      className="field-input"
                      value={visitDate}
                      onChange={(e) => setVisitDate(e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <span className="form-label">星評価</span>
                    <div style={{ display: 'flex', gap: 4, paddingTop: 4 }}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ padding: 4 }}
                          onClick={() => setVisitRating(n)}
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
                    <label className="form-label" htmlFor="detail-revisit">
                      再訪メモ
                    </label>
                    <select
                      id="detail-revisit"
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
                    <label className="form-label" htmlFor="detail-visit-memo">
                      感想・メモ
                    </label>
                    <textarea
                      id="detail-visit-memo"
                      className="field-textarea"
                      value={visitMemo}
                      onChange={(e) => setVisitMemo(e.target.value)}
                      placeholder="注文したもの、混雑具合、次回やりたいこと等"
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowVisitForm(false)}
                  >
                    キャンセル
                  </button>
                  <button type="submit" className="btn btn-primary btn-sm">
                    記録を保存
                  </button>
                </div>
              </form>
            )}

            {sortedVisits.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-light)' }}>
                まだ訪問記録がありません。行った日付や感想を記録できます。
              </p>
            ) : (
              sortedVisits.map((visit) => (
                <div key={visit.id} className="visit-item">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <strong>{visit.date}</strong>
                      <span className="rating-stars">
                        {Array.from({ length: 5 }).map((_, idx) => (
                          <Star
                            key={idx}
                            size={14}
                            fill={idx < visit.rating ? '#f59e0b' : 'none'}
                            color={idx < visit.rating ? '#f59e0b' : '#cbd5e1'}
                          />
                        ))}
                      </span>
                      <span className="tag-chip">{REVISIT_LABELS[visit.revisitIntent]}</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => handleDeleteVisit(visit.id)}
                      title="この訪問記録を削除"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  {visit.memo && (
                    <div style={{ fontSize: '0.88rem', whiteSpace: 'pre-wrap' }}>{visit.memo}</div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* 写真セクション */}
          <div className="section-card">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              <h3 className="section-title">
                <Camera size={16} />
                写真（{spot.photos.length}枚）
              </h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  style={{ display: 'none' }}
                  onChange={handleFileSelect}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                >
                  <Upload size={14} />
                  {uploading ? '処理中...' : '端末から写真を追加'}
                </button>
                {syncStatus?.connected && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setShowSpotPicker(true)}
                  >
                    <FolderOpen size={14} />
                    Creator Spot から選ぶ
                  </button>
                )}
              </div>
            </div>

            {spot.photos.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-light)' }}>
                写真はまだありません。旅の思い出写真やメニュー写真を添付できます。
              </p>
            ) : (
              <div className="photo-grid-sm">
                {spot.photos.map((photo) => (
                  <PhotoThumbItem
                    key={photo.id}
                    photo={photo}
                    onClick={() => setLightboxPhoto(photo)}
                    onRemove={() => handleRemovePhoto(photo)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {showSpotPicker && (
        <SpotRemotePickerModal
          onClose={() => setShowSpotPicker(false)}
          onPick={handlePickRemotePhoto}
        />
      )}

      {lightboxPhoto && (
        <SpotLightbox
          photo={lightboxPhoto}
          onClose={() => setLightboxPhoto(null)}
          onSaveCaption={(caption) => handleSaveCaption(lightboxPhoto.id, caption)}
        />
      )}
    </div>
  );
}
