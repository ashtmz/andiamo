import { useEffect, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  ExternalLink,
  MapPin,
  Repeat,
  Star,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_MAP,
  createId,
  IMPORTANCE_OPTIONS,
  REVISIT_LABELS,
} from '../lib/constants';
import { buildGoogleMapsPinUrl } from '../lib/googleMaps';
import type { OsmPoi } from '../lib/overpass';
import type {
  Community,
  RevisitIntent,
  Spot,
  SpotCategory,
  SpotImportance,
  SpotStatus,
} from '../types';

export interface DrawerPrefill {
  name?: string;
  category?: SpotCategory;
  area?: string;
  address?: string;
  url?: string;
  memo?: string;
  replaceAll?: boolean;
}

interface MapSpotDrawerProps {
  communities: Community[];
  defaultCommunityId: string;
  draftCoords: { lat: number; lng: number } | null;
  draftStatus: SpotStatus;
  onChangeStatus: (status: SpotStatus) => void;
  prefill: DrawerPrefill | null;
  reverseLoading: boolean;
  nearbyPois: OsmPoi[];
  nearbyLoading: boolean;
  onPickPoi: (poi: OsmPoi) => void;
  onClearCoords: () => void;
  onClose: () => void;
  onSave: (spot: Spot) => Promise<void> | void;
}

export function MapSpotDrawer({
  communities,
  defaultCommunityId,
  draftCoords,
  draftStatus,
  onChangeStatus,
  prefill,
  reverseLoading,
  nearbyPois,
  nearbyLoading,
  onPickPoi,
  onClearCoords,
  onClose,
  onSave,
}: MapSpotDrawerProps) {
  const [communityId, setCommunityId] = useState(defaultCommunityId);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<SpotCategory>('gourmet');
  const [area, setArea] = useState('');
  const [memo, setMemo] = useState('');

  // 行った場合
  const [visitDate, setVisitDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [visitRating, setVisitRating] = useState(5);
  const [visitMemo, setVisitMemo] = useState('');
  const [visitRevisit, setVisitRevisit] = useState<RevisitIntent>('definitely');

  // 詳細項目
  const [showMore, setShowMore] = useState(false);
  const [address, setAddress] = useState('');
  const [url, setUrl] = useState('');
  const [importance, setImportance] = useState<SpotImportance>('medium');
  const [isFrequent, setIsFrequent] = useState(false);
  const [tagsText, setTagsText] = useState('');

  // 手動編集保護フラグ
  const [nameTouched, setNameTouched] = useState(false);
  const [areaTouched, setAreaTouched] = useState(false);
  const [addressTouched, setAddressTouched] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setCommunityId(defaultCommunityId);
  }, [defaultCommunityId]);

  useEffect(() => {
    if (!prefill) return;

    if (prefill.replaceAll) {
      setName(prefill.name || '');
      if (prefill.category) setCategory(prefill.category);
      setArea(prefill.area || '');
      setAddress(prefill.address || '');
      if (prefill.url !== undefined) setUrl(prefill.url);
      if (prefill.memo !== undefined) setMemo(prefill.memo);
      if (prefill.url) setShowMore(true);
      setNameTouched(Boolean(prefill.name));
      setAreaTouched(Boolean(prefill.area));
      setAddressTouched(Boolean(prefill.address));
      return;
    }

    if (!nameTouched && prefill.name) {
      setName(prefill.name);
    }
    if (!areaTouched && prefill.area !== undefined) {
      setArea(prefill.area);
    }
    if (!addressTouched && prefill.address !== undefined) {
      setAddress(prefill.address);
    }
  }, [prefill, nameTouched, areaTouched, addressTouched]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('場所名を入力してください。');
      return;
    }

    const parsedUrl = url.trim();
    if (parsedUrl && !/^https?:\/\//i.test(parsedUrl)) {
      setError('参考URLは http:// または https:// で始めてください。');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const tags = tagsText
        .split(/[,、\s]+/)
        .map((t) => t.replace(/^#/, '').trim())
        .filter(Boolean);

      const visits =
        draftStatus === 'visited'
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
          : [];

      const spot: Spot = {
        id: createId('spot'),
        communityId,
        name: trimmedName,
        status: draftStatus,
        category,
        area: area.trim(),
        address: address.trim() || undefined,
        lat: draftCoords ? Number(draftCoords.lat.toFixed(6)) : undefined,
        lng: draftCoords ? Number(draftCoords.lng.toFixed(6)) : undefined,
        url: parsedUrl || undefined,
        memo: memo.trim(),
        importance,
        isFrequent: isFrequent || undefined,
        priority: draftStatus === 'want' ? importance : undefined,
        tags,
        visits,
        photos: [],
        createdAt: now,
        updatedAt: now,
      };

      await onSave(spot);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存に失敗しました。');
    } finally {
      setSaving(false);
    }
  }

  return (
    <aside className="map-drawer" aria-label="スポット記録パネル">
      <div className="map-drawer-header">
        <div>
          <h3>{draftCoords ? 'この場所を記録' : '新しいスポットを記録'}</h3>
          <span className="map-drawer-sub">
            {draftCoords
              ? 'ピンをドラッグするか別の場所をクリックで位置調整'
              : '地図をクリックまたは検索すると座標も自動設定されます'}
          </span>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onClose}
          aria-label="パネルを閉じる"
        >
          <X size={18} />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="map-drawer-form">
        <div className="map-drawer-body">
          {error && <div className="alert-banner error">{error}</div>}

          <div className="coord-status-chip">
            <MapPin size={14} color={draftCoords ? 'var(--accent)' : 'var(--text-light)'} />
            <div style={{ flex: 1, minWidth: 0 }}>
              {reverseLoading ? (
                <span>住所・エリアを取得中...</span>
              ) : draftCoords ? (
                <span>
                  {draftCoords.lat.toFixed(5)}, {draftCoords.lng.toFixed(5)}
                </span>
              ) : (
                <span>位置未設定（任意）</span>
              )}
            </div>
            {draftCoords && (
              <>
                <a
                  href={buildGoogleMapsPinUrl(draftCoords.lat, draftCoords.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost btn-sm"
                  title="この座標を Google マップで確認"
                >
                  <ExternalLink size={13} />
                </a>
                <button type="button" className="btn btn-ghost btn-sm" onClick={onClearCoords}>
                  クリア
                </button>
              </>
            )}
          </div>

          {(nearbyLoading || nearbyPois.length > 0) && (
            <div className="nearby-poi-section">
              <div className="nearby-poi-title">
                <Compass size={13} color="var(--accent)" />
                <span>
                  {nearbyLoading
                    ? '近くのスポットを取得中...'
                    : '近くのスポット（1クリックで自動入力）'}
                </span>
              </div>
              {nearbyPois.length > 0 && (
                <div className="nearby-poi-list">
                  {nearbyPois.map((poi) => {
                    const catColor = CATEGORY_MAP[poi.category]?.color || '#475569';
                    return (
                      <button
                        key={poi.id}
                        type="button"
                        className="nearby-poi-chip"
                        onClick={() => onPickPoi(poi)}
                      >
                        <span className="nearby-poi-dot" style={{ backgroundColor: catColor }} />
                        <span className="nearby-poi-name">{poi.name}</span>
                        <span className="nearby-poi-meta">
                          {poi.subLabel}
                          {poi.distanceMeters !== undefined ? `・${poi.distanceMeters}m` : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="status-toggle-group" role="group" aria-label="ステータス選択">
            <button
              type="button"
              className={`status-toggle-btn want ${draftStatus === 'want' ? 'active' : ''}`}
              onClick={() => onChangeStatus('want')}
            >
              <Bookmark size={15} />
              行きたい
            </button>
            <button
              type="button"
              className={`status-toggle-btn visited ${draftStatus === 'visited' ? 'active' : ''}`}
              onClick={() => onChangeStatus('visited')}
            >
              <CheckCircle2 size={15} />
              行った
            </button>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="drawer-spot-name">
              場所名 <span style={{ color: 'var(--danger)' }}>*</span>
            </label>
            <input
              id="drawer-spot-name"
              className="field-input"
              value={name}
              onChange={(e) => {
                setNameTouched(true);
                setName(e.target.value);
              }}
              placeholder="例：カフェ〇〇、嵐山 渡月橋"
              autoFocus
            />
          </div>

          {communities.length > 1 && (
            <div className="form-field">
              <label className="form-label" htmlFor="drawer-spot-community">
                コミュニティ
              </label>
              <select
                id="drawer-spot-community"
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

          <div className="form-grid" style={{ gap: 10 }}>
            <div className="form-field">
              <label className="form-label" htmlFor="drawer-spot-category">
                カテゴリ
              </label>
              <select
                id="drawer-spot-category"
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
              <label className="form-label" htmlFor="drawer-spot-area">
                エリア
              </label>
              <input
                id="drawer-spot-area"
                className="field-input"
                value={area}
                onChange={(e) => {
                  setAreaTouched(true);
                  setArea(e.target.value);
                }}
                placeholder="自動入力または手入力"
              />
            </div>
          </div>

          <div className="form-grid" style={{ gap: 10 }}>
            <div className="form-field">
              <label className="form-label" htmlFor="drawer-spot-importance">
                重要度
              </label>
              <select
                id="drawer-spot-importance"
                className="field-select"
                value={importance}
                onChange={(e) => setImportance(e.target.value as SpotImportance)}
              >
                {IMPORTANCE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.id === 'high' ? '高（大事）' : opt.id === 'medium' ? '中（標準）' : '低（参考）'}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <span className="form-label">利用頻度分類</span>
              <button
                type="button"
                className={`frequent-toggle-btn ${isFrequent ? 'active' : ''}`}
                onClick={() => setIsFrequent((prev) => !prev)}
                aria-pressed={isFrequent}
              >
                <Repeat size={14} />
                <span>{isFrequent ? 'よく行く（定番）' : '通常スポット'}</span>
              </button>
            </div>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="drawer-spot-memo">
              {draftStatus === 'want' ? '行きたい理由・メモ' : 'スポットメモ'}
            </label>
            <textarea
              id="drawer-spot-memo"
              className="field-textarea"
              style={{ minHeight: 68 }}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="気になるポイント、営業時間、アクセスなど"
            />
          </div>

          {draftStatus === 'visited' && (
            <div className="section-card" style={{ padding: 12, gap: 10 }}>
              <div className="form-grid" style={{ gap: 10 }}>
                <div className="form-field">
                  <label className="form-label" htmlFor="drawer-visit-date">
                    訪問日
                  </label>
                  <input
                    id="drawer-visit-date"
                    type="date"
                    className="field-input"
                    value={visitDate}
                    onChange={(e) => setVisitDate(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <span className="form-label">評価</span>
                  <div style={{ display: 'flex', gap: 2, paddingTop: 4 }}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ padding: 3 }}
                        onClick={() => setVisitRating(n)}
                        aria-label={`評価 ${n}`}
                      >
                        <Star
                          size={18}
                          fill={n <= visitRating ? '#f59e0b' : 'none'}
                          color={n <= visitRating ? '#f59e0b' : '#cbd5e1'}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="drawer-revisit">
                  再訪したい？
                </label>
                <select
                  id="drawer-revisit"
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

              <div className="form-field">
                <label className="form-label" htmlFor="drawer-visit-memo">
                  行った感想
                </label>
                <textarea
                  id="drawer-visit-memo"
                  className="field-textarea"
                  style={{ minHeight: 64 }}
                  value={visitMemo}
                  onChange={(e) => setVisitMemo(e.target.value)}
                  placeholder="料理の感想、雰囲気、また来たい理由など"
                />
              </div>
            </div>
          )}

          <div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ paddingLeft: 0 }}
              onClick={() => setShowMore((prev) => !prev)}
            >
              {showMore ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              詳細項目（住所・URL・タグ）
            </button>

            {showMore && (
              <div className="section-card" style={{ marginTop: 6, padding: 12, gap: 10 }}>
                <div className="form-field">
                  <label className="form-label" htmlFor="drawer-address">
                    住所
                  </label>
                  <input
                    id="drawer-address"
                    className="field-input"
                    value={address}
                    onChange={(e) => {
                      setAddressTouched(true);
                      setAddress(e.target.value);
                    }}
                    placeholder="自動で補完されます"
                  />
                </div>

                <div className="form-field">
                  <label className="form-label" htmlFor="drawer-url">
                    参考URL
                  </label>
                  <input
                    id="drawer-url"
                    className="field-input"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://..."
                  />
                </div>

                <div className="form-field">
                  <label className="form-label" htmlFor="drawer-tags">
                    タグ（カンマ・スペース区切り）
                  </label>
                  <input
                    id="drawer-tags"
                    className="field-input"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="カフェ, ドライブ, 絶景"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="map-drawer-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            キャンセル
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? '保存中...' : '保存する'}
          </button>
        </div>
      </form>
    </aside>
  );
}
