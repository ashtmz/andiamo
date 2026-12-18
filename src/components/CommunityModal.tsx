import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  CornerDownRight,
  Edit3,
  ExternalLink,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  buildCommunityUrl,
  COMMUNITY_COLORS,
  createCommunitySlug,
  createId,
  DEFAULT_PUBLIC_SITE_URL,
  formatCommunityRouteLabel,
  getDescendantCommunityIds,
  getEffectivePublicBaseUrl,
  getSavedPublicBaseUrl,
  MAP_STYLE_MAP,
  MAP_STYLES,
  normalizePublicBaseUrl,
  savePublicBaseUrl,
  sortCommunitiesHierarchically,
} from '../lib/constants';
import type { Community, MapStyleId } from '../types';

interface CommunityModalProps {
  communities: Community[];
  scopedRootCommunity: Community | null;
  spotCounts: Record<string, number>;
  activeCommunityId: 'all' | string;
  onSelectCommunity: (id: string) => void;
  onSaveCommunity: (community: Community) => Promise<void> | void;
  onDeleteCommunity: (communityId: string) => Promise<void> | void;
  onCopyUrl: (community: Community) => void;
  onClose: () => void;
}

export function CommunityModal({
  communities,
  scopedRootCommunity,
  spotCounts,
  activeCommunityId,
  onSelectCommunity,
  onSaveCommunity,
  onDeleteCommunity,
  onCopyUrl,
  onClose,
}: CommunityModalProps) {
  const defaultParentId = scopedRootCommunity?.id || '';

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [parentId, setParentId] = useState<string>(defaultParentId);
  const [color, setColor] = useState<string>(COMMUNITY_COLORS[1]);
  const [mapStyle, setMapStyle] = useState<MapStyleId>('standard');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [publicBaseUrl, setPublicBaseUrl] = useState<string>(() => getEffectivePublicBaseUrl());
  const [publicUrlInput, setPublicUrlInput] = useState<string>(() => getEffectivePublicBaseUrl());
  const [hasCustomPublicUrl, setHasCustomPublicUrl] = useState<boolean>(() =>
    Boolean(getSavedPublicBaseUrl()),
  );
  const [publicUrlError, setPublicUrlError] = useState<string | null>(null);

  function handleApplyPublicUrl() {
    const normalized = normalizePublicBaseUrl(publicUrlInput);
    if (!normalized) {
      setPublicUrlError('https:// または http:// で始まる正しい URL を入力してください。');
      return;
    }
    const saved = savePublicBaseUrl(normalized);
    setPublicBaseUrl(saved || normalized);
    setPublicUrlInput(saved || normalized);
    setHasCustomPublicUrl(true);
    setPublicUrlError(null);
  }

  function handleResetPublicUrl() {
    savePublicBaseUrl('');
    const effective = getEffectivePublicBaseUrl();
    setPublicBaseUrl(effective);
    setPublicUrlInput(effective);
    setHasCustomPublicUrl(false);
    setPublicUrlError(null);
  }

  const hierarchical = useMemo(
    () => sortCommunitiesHierarchically(communities, scopedRootCommunity?.id ?? null),
    [communities, scopedRootCommunity?.id],
  );

  const parentCandidates = useMemo(() => {
    if (!editingId) return hierarchical;
    const forbidden = getDescendantCommunityIds(editingId, communities);
    return hierarchical.filter(({ community }) => !forbidden.has(community.id));
  }, [editingId, communities, hierarchical]);

  function startCreate() {
    setEditingId(null);
    setName('');
    setDescription('');
    setParentId(scopedRootCommunity?.id || '');
    setColor(COMMUNITY_COLORS[communities.length % COMMUNITY_COLORS.length]);
    setMapStyle('standard');
    setError(null);
  }

  function startEdit(comm: Community) {
    setEditingId(comm.id);
    setName(comm.name);
    setDescription(comm.description || '');
    setParentId(comm.parentId || '');
    setColor(comm.color);
    setMapStyle(comm.mapStyle);
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('コミュニティ名を入力してください。');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const existing = editingId ? communities.find((c) => c.id === editingId) : null;

      let resolvedParentId: string | undefined;
      if (scopedRootCommunity && existing?.id === scopedRootCommunity.id) {
        resolvedParentId = existing.parentId;
      } else if (scopedRootCommunity) {
        resolvedParentId = parentId || scopedRootCommunity.id;
      } else {
        resolvedParentId = parentId || undefined;
      }

      const saved: Community = {
        id: existing?.id || createId('comm'),
        slug: existing?.slug || createCommunitySlug(),
        parentId: resolvedParentId,
        name: trimmed,
        description: description.trim() || undefined,
        color,
        mapStyle,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      await onSaveCommunity(saved);
      if (!existing) {
        onSelectCommunity(saved.id);
      }
      startCreate();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存に失敗しました。');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (communities.length <= 1) return;
    if (scopedRootCommunity && id === scopedRootCommunity.id) return;
    await onDeleteCommunity(id);
    setConfirmDeleteId(null);
    if (editingId === id) {
      startCreate();
    }
  }

  const isEditingScopedRoot = Boolean(scopedRootCommunity && editingId === scopedRootCommunity.id);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={18} />
            {scopedRootCommunity
              ? `${scopedRootCommunity.name}・サブコミュニティ管理`
              : 'コミュニティ・地図の管理'}
          </h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="閉じる">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* 登録済み一覧 */}
          <div className="section-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 className="section-title">
                {scopedRootCommunity
                  ? `利用可能なコミュニティ（${communities.length}）`
                  : `登録済みコミュニティ（${communities.length}）`}
              </h3>
              {editingId && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={startCreate}>
                  <Plus size={14} />
                  新規作成に切り替え
                </button>
              )}
            </div>

            <div className="public-url-box">
              <label className="form-label" htmlFor="comm-public-base-url">
                共有用 公開ベース URL（ローカル環境からでも公開 URL で発行）
              </label>
              <div className="public-url-row">
                <input
                  id="comm-public-base-url"
                  className="field-input"
                  value={publicUrlInput}
                  onChange={(e) => {
                    setPublicUrlInput(e.target.value);
                    if (publicUrlError) setPublicUrlError(null);
                  }}
                  placeholder={DEFAULT_PUBLIC_SITE_URL}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleApplyPublicUrl}
                >
                  適用
                </button>
                {hasCustomPublicUrl && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={handleResetPublicUrl}
                  >
                    初期値に戻す
                  </button>
                )}
              </div>
              {publicUrlError && (
                <div style={{ fontSize: '0.78rem', color: 'var(--danger)' }}>{publicUrlError}</div>
              )}
            </div>

            <div className="community-manage-list">
              {hierarchical.map(({ community: comm, depth }) => {
                const count = spotCounts[comm.id] || 0;
                const styleMeta = MAP_STYLE_MAP[comm.mapStyle] || MAP_STYLE_MAP.standard;
                const isSelected = activeCommunityId === comm.id;
                const canDelete =
                  communities.length > 1 && comm.id !== scopedRootCommunity?.id;

                return (
                  <div
                    key={comm.id}
                    className={`community-manage-row ${isSelected ? 'active' : ''}`}
                    style={{ paddingLeft: 12 + depth * 18 }}
                  >
                    {depth > 0 && (
                      <CornerDownRight
                        size={14}
                        color="var(--text-light)"
                        style={{ flexShrink: 0 }}
                      />
                    )}
                    <span className="community-dot lg" style={{ backgroundColor: comm.color }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong>{comm.name}</strong>
                        <span className="tag-chip">{styleMeta.label}</span>
                        <span className="tag-chip">{count}件</span>
                        <code
                          className="community-url-pill"
                          title={buildCommunityUrl(comm.slug, publicBaseUrl)}
                        >
                          {formatCommunityRouteLabel(comm.slug)}
                        </code>
                        {isSelected && (
                          <span className="status-badge want" style={{ padding: '2px 7px' }}>
                            表示中
                          </span>
                        )}
                      </div>
                      {comm.description && (
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-light)', marginTop: 2 }}>
                          {comm.description}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                      {!isSelected && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            onSelectCommunity(comm.id);
                            onClose();
                          }}
                        >
                          表示
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => onCopyUrl(comm)}
                        title="独自 URL をコピー"
                      >
                        <Copy size={14} />
                      </button>
                      <a
                        href={buildCommunityUrl(comm.slug, publicBaseUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-ghost btn-sm"
                        title="独自 URL を新しいタブで開く"
                      >
                        <ExternalLink size={14} />
                      </a>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => startEdit(comm)}
                        title="編集"
                      >
                        <Edit3 size={14} />
                      </button>
                      {canDelete &&
                        (confirmDeleteId === comm.id ? (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => void handleDelete(comm.id)}
                          >
                            削除確定
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setConfirmDeleteId(comm.id)}
                            title="削除（スポットは親または他コミュニティへ引き継がれます）"
                          >
                            <Trash2 size={14} />
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 作成・編集フォーム */}
          <form onSubmit={handleSubmit} className="section-card">
            <h3 className="section-title">
              {editingId
                ? 'コミュニティを編集'
                : scopedRootCommunity
                  ? '新しいサブコミュニティを作成'
                  : '新しいコミュニティを作成'}
            </h3>

            {error && <div className="alert-banner error">{error}</div>}

            <div className="form-grid">
              <div className="form-field">
                <label className="form-label" htmlFor="comm-name">
                  コミュニティ名 <span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <input
                  id="comm-name"
                  className="field-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={
                    scopedRootCommunity
                      ? '例：カフェ巡り、紅葉ドライブ、2026夏旅行'
                      : '例：家族、友人、グルメ部、アウトドア'
                  }
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="comm-desc">
                  メモ・説明（任意）
                </label>
                <input
                  id="comm-desc"
                  className="field-input"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="例：週末に行く場所まとめ"
                />
              </div>

              {!isEditingScopedRoot && (
                <div className="form-field full">
                  <label className="form-label" htmlFor="comm-parent">
                    親コミュニティ（階層）
                  </label>
                  <select
                    id="comm-parent"
                    className="field-select"
                    value={parentId}
                    onChange={(e) => setParentId(e.target.value)}
                  >
                    {!scopedRootCommunity && (
                      <option value="">なし（独立したトップコミュニティ）</option>
                    )}
                    {parentCandidates.map(({ community: c, depth }) => (
                      <option key={c.id} value={c.id}>
                        {'　'.repeat(depth)}
                        {depth > 0 ? '↳ ' : ''}
                        {c.name}
                        {scopedRootCommunity?.id === c.id ? '（このマップの直下）' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="form-field">
              <span className="form-label">テーマカラー</span>
              <div className="color-swatch-row">
                {COMMUNITY_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`color-swatch ${color === c ? 'active' : ''}`}
                    style={{ backgroundColor: c }}
                    onClick={() => setColor(c)}
                    aria-label={`カラー ${c}`}
                  >
                    {color === c && <Check size={14} color="#ffffff" />}
                  </button>
                ))}
              </div>
            </div>

            <div className="form-field">
              <span className="form-label">このコミュニティで使う地図スタイル</span>
              <div className="map-style-grid">
                {MAP_STYLES.map((style) => (
                  <button
                    key={style.id}
                    type="button"
                    className={`map-style-option ${mapStyle === style.id ? 'active' : ''}`}
                    onClick={() => setMapStyle(style.id)}
                  >
                    <span
                      className="map-style-swatch"
                      style={{ backgroundColor: style.swatchBg }}
                    />
                    <div style={{ minWidth: 0, textAlign: 'left' }}>
                      <strong>{style.label}</strong>
                      <span>{style.description}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              {editingId && (
                <button type="button" className="btn btn-secondary" onClick={startCreate}>
                  キャンセル
                </button>
              )}
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving
                  ? '保存中...'
                  : editingId
                    ? '変更を保存'
                    : scopedRootCommunity
                      ? 'サブコミュニティを作成'
                      : 'コミュニティを作成'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
