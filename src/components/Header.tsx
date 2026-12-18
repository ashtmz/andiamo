import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Cloud,
  CloudOff,
  Copy,
  CornerDownRight,
  Images,
  Layers,
  LayoutGrid,
  Map as MapIcon,
  Plus,
  RefreshCw,
  Settings2,
} from 'lucide-react';
import {
  buildCommunityUrl,
  MAP_STYLE_MAP,
  sortCommunitiesHierarchically,
} from '../lib/constants';
import type { Community, SyncStatus } from '../types';

export type ActiveTab = 'list' | 'map' | 'gallery';

interface HeaderProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  communities: Community[];
  scopedRootCommunity: Community | null;
  activeCommunityId: 'all' | string;
  spotCounts: Record<string, number>;
  totalSpotCount: number;
  onSelectCommunity: (id: 'all' | string) => void;
  onOpenManageCommunities: () => void;
  onCopyCommunityUrl: (community: Community) => void;
  syncStatus: SyncStatus | null;
  isSyncing: boolean;
  onOpenSyncSettings: () => void;
  onOpenNewSpot: () => void;
}

export function Header({
  activeTab,
  onChangeTab,
  communities,
  scopedRootCommunity,
  activeCommunityId,
  spotCounts,
  totalSpotCount,
  onSelectCommunity,
  onOpenManageCommunities,
  onCopyCommunityUrl,
  syncStatus,
  isSyncing,
  onOpenSyncSettings,
  onOpenNewSpot,
}: HeaderProps) {
  const isConnected = Boolean(syncStatus?.connected);
  const hasError = Boolean(syncStatus?.configured && !syncStatus.connected);

  const [menuOpen, setMenuOpen] = useState(false);
  const switcherRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutside(e: MouseEvent) {
      if (switcherRef.current && !switcherRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const activeCommunity =
    activeCommunityId === 'all'
      ? null
      : communities.find((c) => c.id === activeCommunityId) || null;

  const hierarchical = useMemo(
    () => sortCommunitiesHierarchically(communities, scopedRootCommunity?.id ?? null),
    [communities, scopedRootCommunity?.id],
  );

  const showAllOption = !scopedRootCommunity || communities.length > 1;
  const copyTarget = activeCommunity || scopedRootCommunity;

  return (
    <>
      <header className="app-header">
        <div className="header-inner">
          <div className="community-switcher" ref={switcherRef}>
            <button
              type="button"
              className="community-trigger"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-haspopup="listbox"
              title="表示するコミュニティ・地図を切り替え"
            >
              {activeCommunity ? (
                <span
                  className="community-dot"
                  style={{ backgroundColor: activeCommunity.color }}
                />
              ) : (
                <Layers size={15} color="var(--text-muted)" />
              )}
              <span className="community-trigger-name">
                {activeCommunity
                  ? activeCommunity.name
                  : scopedRootCommunity
                    ? `${scopedRootCommunity.name}（すべて）`
                    : 'すべてのコミュニティ'}
              </span>
              <ChevronDown size={14} color="var(--text-light)" />
            </button>

            {menuOpen && (
              <div className="community-menu" role="listbox" aria-label="コミュニティ選択">
                {showAllOption && (
                  <>
                    <button
                      type="button"
                      className={`community-menu-item ${activeCommunityId === 'all' ? 'active' : ''}`}
                      onClick={() => {
                        onSelectCommunity('all');
                        setMenuOpen(false);
                      }}
                    >
                      <Layers size={14} color="var(--text-muted)" />
                      <div className="community-menu-text">
                        <strong>
                          {scopedRootCommunity
                            ? `${scopedRootCommunity.name}（サブ含むすべて）`
                            : 'すべてのコミュニティ'}
                        </strong>
                        <span>合計 {totalSpotCount} 件のスポット</span>
                      </div>
                    </button>
                    <div className="community-menu-divider" />
                  </>
                )}

                {hierarchical.map(({ community: comm, depth }) => {
                  const styleMeta = MAP_STYLE_MAP[comm.mapStyle] || MAP_STYLE_MAP.standard;
                  const count = spotCounts[comm.id] || 0;
                  return (
                    <button
                      key={comm.id}
                      type="button"
                      className={`community-menu-item ${activeCommunityId === comm.id ? 'active' : ''}`}
                      style={{ paddingLeft: 10 + depth * 14 }}
                      onClick={() => {
                        onSelectCommunity(comm.id);
                        setMenuOpen(false);
                      }}
                    >
                      {depth > 0 && (
                        <CornerDownRight
                          size={12}
                          color="var(--text-light)"
                          style={{ flexShrink: 0 }}
                        />
                      )}
                      <span className="community-dot" style={{ backgroundColor: comm.color }} />
                      <div className="community-menu-text">
                        <strong>{comm.name}</strong>
                        <span>
                          {styleMeta.label}・{count}件
                        </span>
                      </div>
                    </button>
                  );
                })}

                <div className="community-menu-divider" />

                {copyTarget && (
                  <button
                    type="button"
                    className="community-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onCopyCommunityUrl(copyTarget);
                    }}
                  >
                    <Copy size={14} color="var(--text-muted)" />
                    <div className="community-menu-text">
                      <strong>このコミュニティの URL をコピー</strong>
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {buildCommunityUrl(copyTarget.slug)}
                      </span>
                    </div>
                  </button>
                )}

                <button
                  type="button"
                  className="community-menu-item manage"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenManageCommunities();
                  }}
                >
                  <Settings2 size={14} color="var(--accent)" />
                  <div className="community-menu-text">
                    <strong>
                      {scopedRootCommunity
                        ? 'サブコミュニティを作成・管理'
                        : 'コミュニティを作成・管理'}
                    </strong>
                    <span>地図スタイル・色・URL設定</span>
                  </div>
                </button>
              </div>
            )}
          </div>

          <nav className="header-nav" aria-label="表示切り替え">
            <button
              type="button"
              className={`nav-tab ${activeTab === 'map' ? 'active' : ''}`}
              onClick={() => onChangeTab('map')}
            >
              <MapIcon size={16} />
              地図
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'list' ? 'active' : ''}`}
              onClick={() => onChangeTab('list')}
            >
              <LayoutGrid size={16} />
              スポット一覧
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'gallery' ? 'active' : ''}`}
              onClick={() => onChangeTab('gallery')}
            >
              <Images size={16} />
              写真
            </button>
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className={`sync-pill ${isConnected ? 'connected' : hasError ? 'error' : ''}`}
              onClick={onOpenSyncSettings}
              title={
                syncStatus?.staticMode
                  ? 'データ管理・バックアップ'
                  : 'Creator Spot 連携・データ管理'
              }
            >
              {isSyncing ? (
                <RefreshCw size={15} className="spin" />
              ) : isConnected ? (
                <Cloud size={15} />
              ) : (
                <CloudOff size={15} />
              )}
              <span className="hide-sm">
                {isSyncing
                  ? '同期中...'
                  : isConnected
                    ? 'Creator Spot 接続中'
                    : hasError
                      ? '同期エラー'
                      : syncStatus?.staticMode
                        ? 'ブラウザ保存'
                        : 'ローカル保存'}
              </span>
            </button>

            <button type="button" className="btn btn-primary" onClick={onOpenNewSpot}>
              <Plus size={16} />
              <span>追加</span>
            </button>
          </div>
        </div>
      </header>

      <nav className="mobile-bottom-nav" aria-label="モバイルナビゲーション">
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'map' ? 'active' : ''}`}
          onClick={() => onChangeTab('map')}
        >
          <MapIcon size={20} />
          <span>地図</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'list' ? 'active' : ''}`}
          onClick={() => onChangeTab('list')}
        >
          <LayoutGrid size={20} />
          <span>一覧</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'gallery' ? 'active' : ''}`}
          onClick={() => onChangeTab('gallery')}
        >
          <Images size={20} />
          <span>写真</span>
        </button>
      </nav>
    </>
  );
}
