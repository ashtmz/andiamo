import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Cloud,
  CloudOff,
  Images,
  Layers,
  LayoutGrid,
  Map as MapIcon,
  Plus,
  RefreshCw,
  Settings2,
} from 'lucide-react';
import { MAP_STYLE_MAP } from '../lib/constants';
import type { Community, SyncStatus } from '../types';

export type ActiveTab = 'list' | 'map' | 'gallery';

interface HeaderProps {
  activeTab: ActiveTab;
  onChangeTab: (tab: ActiveTab) => void;
  communities: Community[];
  activeCommunityId: 'all' | string;
  spotCounts: Record<string, number>;
  totalSpotCount: number;
  onSelectCommunity: (id: 'all' | string) => void;
  onOpenManageCommunities: () => void;
  syncStatus: SyncStatus | null;
  isSyncing: boolean;
  onOpenSyncSettings: () => void;
  onOpenNewSpot: () => void;
}

export function Header({
  activeTab,
  onChangeTab,
  communities,
  activeCommunityId,
  spotCounts,
  totalSpotCount,
  onSelectCommunity,
  onOpenManageCommunities,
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
                {activeCommunity ? activeCommunity.name : 'すべてのコミュニティ'}
              </span>
              <ChevronDown size={14} color="var(--text-light)" />
            </button>

            {menuOpen && (
              <div className="community-menu" role="listbox" aria-label="コミュニティ選択">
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
                    <strong>すべてのコミュニティ</strong>
                    <span>合計 {totalSpotCount} 件のスポット</span>
                  </div>
                </button>

                <div className="community-menu-divider" />

                {communities.map((comm) => {
                  const styleMeta = MAP_STYLE_MAP[comm.mapStyle] || MAP_STYLE_MAP.standard;
                  const count = spotCounts[comm.id] || 0;
                  return (
                    <button
                      key={comm.id}
                      type="button"
                      className={`community-menu-item ${activeCommunityId === comm.id ? 'active' : ''}`}
                      onClick={() => {
                        onSelectCommunity(comm.id);
                        setMenuOpen(false);
                      }}
                    >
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
                    <strong>コミュニティを作成・管理</strong>
                    <span>地図スタイル・色・名前の設定</span>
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
              title="Creator Spot 連携・データ管理"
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
