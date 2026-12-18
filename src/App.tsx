import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, Plus, Search, Sparkles } from 'lucide-react';
import { CommunityModal } from './components/CommunityModal';
import { GalleryView } from './components/GalleryView';
import { Header, type ActiveTab } from './components/Header';
import { MapView } from './components/MapView';
import { SpotCard } from './components/SpotCard';
import { SpotDetailModal } from './components/SpotDetailModal';
import { SpotFormModal } from './components/SpotFormModal';
import { SyncSettingsModal } from './components/SyncSettingsModal';
import {
  CATEGORIES,
  DEFAULT_COMMUNITY_ID,
  ensureCommunities,
  resolveSpotCommunityId,
} from './lib/constants';
import { createEmptyData, loadLocalData, saveLocalData } from './lib/localDb';
import { createSampleSpots } from './lib/sampleData';
import {
  disconnectSync,
  fetchSyncStatus,
  mergeAndiamoData,
  saveSyncConfig,
  syncWithCreatorSpot,
} from './lib/syncService';
import type {
  AndiamoData,
  Community,
  Spot,
  SpotCategory,
  SpotStatus,
  SyncStatus,
} from './types';

type SortOption = 'updated' | 'name' | 'rating' | 'priority';

interface ToastMessage {
  id: number;
  text: string;
  isError?: boolean;
}

const PRIORITY_WEIGHT = { high: 3, medium: 2, low: 1 };

export function App() {
  const [data, setData] = useState<AndiamoData>(createEmptyData);
  const [loaded, setLoaded] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('map');
  const [openDraftTrigger, setOpenDraftTrigger] = useState(0);
  const [activeCommunityId, setActiveCommunityId] = useState<'all' | string>(() => {
    return localStorage.getItem('andiamo-active-community') || DEFAULT_COMMUNITY_ID;
  });
  const [communityModalOpen, setCommunityModalOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | SpotStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | SpotCategory>('all');
  const [areaFilter, setAreaFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('updated');

  const [detailSpotId, setDetailSpotId] = useState<string | null>(null);
  const [detailOpenVisitForm, setDetailOpenVisitForm] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingSpot, setEditingSpot] = useState<Spot | null>(null);
  const [initialCoords, setInitialCoords] = useState<{ lat: number; lng: number } | null>(null);

  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [autoSync, setAutoSync] = useState<boolean>(() => {
    return localStorage.getItem('andiamo-auto-sync') !== 'false';
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const dataRef = useRef(data);
  dataRef.current = data;
  const syncTimerRef = useRef<number | null>(null);

  const notify = useCallback((text: string, isError = false) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, text, isError }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const runSync = useCallback(
    async (statusOverride?: SyncStatus | null, silent = false) => {
      const targetStatus = statusOverride ?? syncStatus;
      if (!targetStatus?.connected) return;
      setIsSyncing(true);
      try {
        const result = await syncWithCreatorSpot(dataRef.current, targetStatus.canWrite);
        setData(result.data);
        if (!silent) {
          notify(result.message);
        }
      } catch (err) {
        if (!silent) {
          notify(err instanceof Error ? err.message : '同期に失敗しました。', true);
        }
      } finally {
        setIsSyncing(false);
      }
    },
    [syncStatus, notify],
  );

  // 初期ロード
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const local = await loadLocalData();
        if (active) {
          setData(local);
          setLoaded(true);
        }

        const status = await fetchSyncStatus().catch(() => null);
        if (active && status) {
          setSyncStatus(status);
          if (status.connected) {
            setIsSyncing(true);
            try {
              const result = await syncWithCreatorSpot(local, status.canWrite);
              if (active) setData(result.data);
            } catch {
              // 初回自動同期失敗時はローカルデータのまま利用継続
            } finally {
              if (active) setIsSyncing(false);
            }
          }
        }
      } catch {
        if (active) setLoaded(true);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  const persistAndMaybeSync = useCallback(
    async (nextData: AndiamoData) => {
      setData(nextData);
      await saveLocalData(nextData);

      if (autoSync && syncStatus?.connected) {
        if (syncTimerRef.current) {
          window.clearTimeout(syncTimerRef.current);
        }
        syncTimerRef.current = window.setTimeout(() => {
          void runSync(syncStatus, true);
        }, 1200);
      }
    },
    [autoSync, syncStatus, runSync],
  );

  const activeCommunities = useMemo(
    () => ensureCommunities(data.communities).filter((c) => !c.deletedAt),
    [data.communities],
  );

  const communityMap = useMemo(
    () => new Map(activeCommunities.map((c) => [c.id, c])),
    [activeCommunities],
  );

  const resolvedCommunityId =
    activeCommunityId === 'all' || communityMap.has(activeCommunityId)
      ? activeCommunityId
      : activeCommunities[0]?.id || DEFAULT_COMMUNITY_ID;

  const defaultCommunityId =
    resolvedCommunityId === 'all'
      ? activeCommunities[0]?.id || DEFAULT_COMMUNITY_ID
      : resolvedCommunityId;

  const currentMapStyle =
    resolvedCommunityId === 'all'
      ? 'standard'
      : communityMap.get(resolvedCommunityId)?.mapStyle || 'standard';

  const activeSpots = useMemo(() => data.spots.filter((s) => !s.deletedAt), [data.spots]);

  const spotCountsByCommunity = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of activeSpots) {
      const cid = resolveSpotCommunityId(s, activeCommunities);
      counts[cid] = (counts[cid] || 0) + 1;
    }
    return counts;
  }, [activeSpots, activeCommunities]);

  const visibleSpots = useMemo(() => {
    if (resolvedCommunityId === 'all') return activeSpots;
    return activeSpots.filter(
      (s) => resolveSpotCommunityId(s, activeCommunities) === resolvedCommunityId,
    );
  }, [activeSpots, activeCommunities, resolvedCommunityId]);

  const areas = useMemo(() => {
    const set = new Set<string>();
    for (const s of visibleSpots) {
      if (s.area.trim()) set.add(s.area.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ja'));
  }, [visibleSpots]);

  const filteredSpots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = visibleSpots.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && s.category !== categoryFilter) return false;
      if (areaFilter !== 'all' && s.area.trim() !== areaFilter) return false;
      if (q) {
        const hay = [s.name, s.area, s.address || '', s.memo, ...s.tags].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name') {
        return a.name.localeCompare(b.name, 'ja');
      }
      if (sortBy === 'rating') {
        const aMax = a.visits.reduce((m, v) => Math.max(m, v.rating), 0);
        const bMax = b.visits.reduce((m, v) => Math.max(m, v.rating), 0);
        if (bMax !== aMax) return bMax - aMax;
      }
      if (sortBy === 'priority') {
        const aW = a.priority ? PRIORITY_WEIGHT[a.priority] : 0;
        const bW = b.priority ? PRIORITY_WEIGHT[b.priority] : 0;
        if (bW !== aW) return bW - aW;
      }
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [visibleSpots, statusFilter, categoryFilter, areaFilter, searchQuery, sortBy]);

  const wantCount = useMemo(
    () => visibleSpots.filter((s) => s.status === 'want').length,
    [visibleSpots],
  );
  const visitedCount = useMemo(
    () => visibleSpots.filter((s) => s.status === 'visited').length,
    [visibleSpots],
  );

  const detailSpot = useMemo(
    () => activeSpots.find((s) => s.id === detailSpotId) || null,
    [activeSpots, detailSpotId],
  );

  function handleSelectCommunity(id: 'all' | string) {
    setActiveCommunityId(id);
    localStorage.setItem('andiamo-active-community', id);
    setAreaFilter('all');
  }

  async function handleSaveCommunity(community: Community) {
    const existingList = ensureCommunities(data.communities);
    const exists = existingList.some((c) => c.id === community.id);
    const nextCommunities = exists
      ? existingList.map((c) => (c.id === community.id ? community : c))
      : [...existingList, community];

    const nextData: AndiamoData = {
      version: 1,
      updatedAt: new Date().toISOString(),
      communities: nextCommunities,
      spots: data.spots,
    };
    await persistAndMaybeSync(nextData);
    notify(exists ? 'コミュニティを更新しました。' : `コミュニティ「${community.name}」を作成しました。`);
  }

  async function handleDeleteCommunity(communityId: string) {
    if (activeCommunities.length <= 1) return;
    const fallbackId = activeCommunities.find((c) => c.id !== communityId)?.id || DEFAULT_COMMUNITY_ID;
    const now = new Date().toISOString();

    const nextCommunities = ensureCommunities(data.communities).map((c) =>
      c.id === communityId ? { ...c, deletedAt: now, updatedAt: now } : c,
    );
    const nextSpots = data.spots.map((s) =>
      !s.deletedAt && s.communityId === communityId
        ? { ...s, communityId: fallbackId, updatedAt: now }
        : s,
    );

    const nextData: AndiamoData = {
      version: 1,
      updatedAt: now,
      communities: nextCommunities,
      spots: nextSpots,
    };
    await persistAndMaybeSync(nextData);
    if (resolvedCommunityId === communityId) {
      handleSelectCommunity(fallbackId);
    }
    notify('コミュニティを削除しました（登録済みスポットは他のコミュニティへ移動しました）。');
  }

  async function handleSaveSpot(spot: Spot) {
    const spotWithCommunity: Spot = {
      ...spot,
      communityId: spot.communityId || defaultCommunityId,
    };
    const exists = data.spots.some((s) => s.id === spotWithCommunity.id);
    const nextSpots = exists
      ? data.spots.map((s) => (s.id === spotWithCommunity.id ? spotWithCommunity : s))
      : [spotWithCommunity, ...data.spots];

    const nextData: AndiamoData = {
      version: 1,
      updatedAt: new Date().toISOString(),
      communities: ensureCommunities(data.communities),
      spots: nextSpots,
    };

    await persistAndMaybeSync(nextData);
    setFormOpen(false);
    setEditingSpot(null);
    setInitialCoords(null);
    notify(exists ? 'スポットを更新しました。' : '新しいスポットを追加しました。');
  }

  async function handleUpdateSpot(updated: Spot) {
    const nextData: AndiamoData = {
      version: 1,
      updatedAt: new Date().toISOString(),
      communities: ensureCommunities(data.communities),
      spots: data.spots.map((s) => (s.id === updated.id ? updated : s)),
    };
    await persistAndMaybeSync(nextData);
  }

  async function handleDeleteSpot(spotId: string) {
    const now = new Date().toISOString();
    const nextData: AndiamoData = {
      version: 1,
      updatedAt: now,
      communities: ensureCommunities(data.communities),
      spots: data.spots.map((s) =>
        s.id === spotId ? { ...s, deletedAt: now, updatedAt: now } : s,
      ),
    };
    await persistAndMaybeSync(nextData);
    setDetailSpotId(null);
    notify('スポットを削除しました。');
  }

  async function handleSaveSyncConfig(baseUrl: string, token: string) {
    const nextStatus = await saveSyncConfig(baseUrl, token);
    setSyncStatus(nextStatus);
    notify('Creator Spot に接続しました。');
    if (nextStatus.connected) {
      await runSync(nextStatus);
    }
  }

  async function handleDisconnectSync() {
    const nextStatus = await disconnectSync();
    setSyncStatus(nextStatus);
    notify('Creator Spot との接続を解除しました。');
  }

  function handleExportJson() {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `andiamo-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('JSON バックアップを書き出しました。');
  }

  async function handleImportJson(file: File) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as AndiamoData;
      if (!parsed || !Array.isArray(parsed.spots)) {
        throw new Error('Andiamo のバックアップ形式ではありません。');
      }
      const merged = mergeAndiamoData(data, parsed);
      await persistAndMaybeSync(merged);
      notify('JSON データを統合しました。');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'JSON の読み込みに失敗しました。', true);
    }
  }

  async function handleLoadSamples() {
    const samples = createSampleSpots().map((s) => ({
      ...s,
      communityId: defaultCommunityId,
    }));
    const existingNames = new Set(activeSpots.map((s) => s.name));
    const toAdd = samples.filter((s) => !existingNames.has(s.name));
    if (toAdd.length === 0) {
      notify('サンプルスポットはすでに追加されています。');
      return;
    }
    const nextData: AndiamoData = {
      version: 1,
      updatedAt: new Date().toISOString(),
      communities: ensureCommunities(data.communities),
      spots: [...toAdd, ...data.spots],
    };
    await persistAndMaybeSync(nextData);
    notify(`サンプルスポット ${toAdd.length} 件を追加しました。`);
  }

  const handleHeaderNewSpot = useCallback(() => {
    setActiveTab('map');
    setOpenDraftTrigger((n) => n + 1);
  }, []);

  if (!loaded) {
    return (
      <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)' }}>
        読み込み中...
      </div>
    );
  }

  return (
    <div>
      <Header
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        communities={activeCommunities}
        activeCommunityId={resolvedCommunityId}
        spotCounts={spotCountsByCommunity}
        totalSpotCount={activeSpots.length}
        onSelectCommunity={handleSelectCommunity}
        onOpenManageCommunities={() => setCommunityModalOpen(true)}
        syncStatus={syncStatus}
        isSyncing={isSyncing}
        onOpenSyncSettings={() => setSyncModalOpen(true)}
        onOpenNewSpot={handleHeaderNewSpot}
      />

      <main className={`app-main ${activeTab === 'map' ? 'map-mode' : ''}`}>
        {activeTab === 'list' && (
          <>
            <div className="summary-strip">
              <div className="stat-chips">
                <button
                  type="button"
                  className={`stat-chip ${statusFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setStatusFilter('all')}
                >
                  すべて ({visibleSpots.length})
                </button>
                <button
                  type="button"
                  className={`stat-chip want ${statusFilter === 'want' ? 'active' : ''}`}
                  onClick={() => setStatusFilter('want')}
                >
                  行きたい ({wantCount})
                </button>
                <button
                  type="button"
                  className={`stat-chip visited ${statusFilter === 'visited' ? 'active' : ''}`}
                  onClick={() => setStatusFilter('visited')}
                >
                  行った ({visitedCount})
                </button>
              </div>
            </div>

            <div className="filter-toolbar">
              <div className="search-box">
                <Search size={16} />
                <input
                  className="search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="場所名・エリア・メモ・タグで検索..."
                />
              </div>

              <select
                className="field-select"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'all' | SpotCategory)}
                aria-label="カテゴリで絞り込む"
              >
                <option value="all">すべてのカテゴリ</option>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>

              <select
                className="field-select"
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value)}
                aria-label="エリアで絞り込む"
              >
                <option value="all">すべてのエリア</option>
                {areas.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>

              <select
                className="field-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="並び替え"
              >
                <option value="updated">更新が新しい順</option>
                <option value="rating">評価が高い順</option>
                <option value="priority">優先度が高い順</option>
                <option value="name">名前順</option>
              </select>
            </div>

            {visibleSpots.length === 0 ? (
              <div className="empty-state">
                <MapPin size={38} color="var(--accent)" />
                <h3>最初の旅・お出かけスポットを記録しましょう</h3>
                <p>
                  「行きたい場所」のメモから「行った場所」の感想・星評価・写真まで、ひとつに整理できます。
                </p>
                <div className="empty-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setEditingSpot(null);
                      setInitialCoords(null);
                      setFormOpen(true);
                    }}
                  >
                    <Plus size={16} />
                    スポットを追加する
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleLoadSamples}
                  >
                    <Sparkles size={16} />
                    サンプルデータを入れて試す
                  </button>
                </div>
              </div>
            ) : filteredSpots.length === 0 ? (
              <div className="empty-state">
                <h3>条件に一致するスポットがありません</h3>
                <p>検索キーワードや絞り込み条件を変更してみてください。</p>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setStatusFilter('all');
                    setCategoryFilter('all');
                    setAreaFilter('all');
                    setSearchQuery('');
                  }}
                >
                  絞り込みをリセット
                </button>
              </div>
            ) : (
              <div className="spot-grid">
                {filteredSpots.map((spot) => (
                  <SpotCard
                    key={spot.id}
                    spot={spot}
                    community={
                      resolvedCommunityId === 'all'
                        ? communityMap.get(resolveSpotCommunityId(spot, activeCommunities))
                        : undefined
                    }
                    onSelect={(s) => {
                      setDetailOpenVisitForm(false);
                      setDetailSpotId(s.id);
                    }}
                    onQuickVisit={(s) => {
                      setDetailOpenVisitForm(true);
                      setDetailSpotId(s.id);
                    }}
                  />
                ))}
              </div>
            )}
          </>
        )}

        {activeTab === 'map' && (
          <MapView
            spots={visibleSpots}
            communities={activeCommunities}
            activeCommunityId={resolvedCommunityId}
            mapStyle={currentMapStyle}
            openDraftTrigger={openDraftTrigger}
            onSelectSpot={(s) => {
              setDetailOpenVisitForm(false);
              setDetailSpotId(s.id);
            }}
            onQuickVisit={(s) => {
              setDetailOpenVisitForm(true);
              setDetailSpotId(s.id);
            }}
            onSaveSpot={handleSaveSpot}
            onLoadSamples={handleLoadSamples}
          />
        )}

        {activeTab === 'gallery' && (
          <GalleryView
            spots={visibleSpots}
            onSelectSpot={(s) => {
              setDetailOpenVisitForm(false);
              setDetailSpotId(s.id);
            }}
          />
        )}
      </main>

      {formOpen && (
        <SpotFormModal
          communities={activeCommunities}
          defaultCommunityId={defaultCommunityId}
          initialSpot={editingSpot}
          initialCoords={initialCoords}
          onClose={() => {
            setFormOpen(false);
            setEditingSpot(null);
            setInitialCoords(null);
          }}
          onSave={handleSaveSpot}
        />
      )}

      {detailSpot && (
        <SpotDetailModal
          spot={detailSpot}
          community={communityMap.get(resolveSpotCommunityId(detailSpot, activeCommunities))}
          syncStatus={syncStatus}
          initialOpenVisitForm={detailOpenVisitForm}
          onClose={() => {
            setDetailSpotId(null);
            setDetailOpenVisitForm(false);
          }}
          onEdit={(s) => {
            setDetailSpotId(null);
            setEditingSpot(s);
            setInitialCoords(null);
            setFormOpen(true);
          }}
          onDelete={handleDeleteSpot}
          onUpdateSpot={handleUpdateSpot}
          onNotify={notify}
        />
      )}

      {communityModalOpen && (
        <CommunityModal
          communities={activeCommunities}
          spotCounts={spotCountsByCommunity}
          activeCommunityId={resolvedCommunityId}
          onSelectCommunity={handleSelectCommunity}
          onSaveCommunity={handleSaveCommunity}
          onDeleteCommunity={handleDeleteCommunity}
          onClose={() => setCommunityModalOpen(false)}
        />
      )}

      {syncModalOpen && (
        <SyncSettingsModal
          syncStatus={syncStatus}
          autoSync={autoSync}
          isSyncing={isSyncing}
          onToggleAutoSync={(enabled) => {
            setAutoSync(enabled);
            localStorage.setItem('andiamo-auto-sync', String(enabled));
          }}
          onSaveConfig={handleSaveSyncConfig}
          onDisconnect={handleDisconnectSync}
          onSyncNow={() => runSync()}
          onExportJson={handleExportJson}
          onImportJson={handleImportJson}
          onLoadSampleData={handleLoadSamples}
          onClose={() => setSyncModalOpen(false)}
        />
      )}

      {toasts.length > 0 && (
        <div className="toast-container" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.isError ? 'error' : ''}`}>
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
export default App;
