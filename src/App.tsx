import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  MapPin,
  Plus,
  Repeat,
  Search,
  Sparkles,
} from 'lucide-react';
import { CommunityModal } from './components/CommunityModal';
import { GalleryView } from './components/GalleryView';
import { Header, type ActiveTab } from './components/Header';
import { MapView } from './components/MapView';
import { SpotCard } from './components/SpotCard';
import { SpotDetailModal } from './components/SpotDetailModal';
import { SpotFormModal } from './components/SpotFormModal';
import { SyncSettingsModal } from './components/SyncSettingsModal';
import { resetGeoBackendAvailability } from './lib/clientGeo';
import {
  decodeCommunitySharePayload,
  encodeCommunitySharePayload,
  encodeCommunitySharePayloadSync,
} from './lib/communityShare';
import {
  clearSyncServerConfig,
  getSyncServerConfig,
  saveSyncServerConfig,
} from './lib/syncEndpoint';
import {
  buildCommunityUrl,
  CATEGORIES,
  DEFAULT_COMMUNITY_ID,
  ensureCommunities,
  getScopedCommunities,
  getSpotImportance,
  IMPORTANCE_OPTIONS,
  parseCommunityRouteFromLocation,
  resolveSpotCommunityId,
  type CommunityRouteInfo,
} from './lib/constants';
import { createEmptyData, cloneLocalPhotoBlob, loadLocalData, saveLocalData } from './lib/localDb';
import { createSampleSpots } from './lib/sampleData';
import {
  cloneSpotForCommunity,
  filterSpotsForCopy,
  partitionDuplicateSpots,
  type CopySpotOptions,
  type SpotCopyFilter,
} from './lib/spotCopy';
import {
  getDefaultSortOrder,
  SORT_OPTIONS,
  sortSpots,
  type SortOption,
  type SortOrder,
} from './lib/spotSort';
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
  SpotImportance,
  SpotStatus,
  SyncStatus,
} from './types';

interface ToastMessage {
  id: number;
  text: string;
  isError?: boolean;
}

export function App() {
  const [data, setData] = useState<AndiamoData>(createEmptyData);
  const [loaded, setLoaded] = useState(false);
  const [initialSyncDone, setInitialSyncDone] = useState(false);
  const [routeInfo, setRouteInfo] = useState<CommunityRouteInfo>(() =>
    parseCommunityRouteFromLocation(),
  );
  const routeSlug = routeInfo.slug;

  const [activeTab, setActiveTab] = useState<ActiveTab>('map');
  const [openDraftTrigger, setOpenDraftTrigger] = useState(0);
  const [activeCommunityId, setActiveCommunityId] = useState<'all' | string>(() => {
    if (parseCommunityRouteFromLocation().slug) {
      return '';
    }
    return localStorage.getItem('andiamo-active-community') || DEFAULT_COMMUNITY_ID;
  });
  const [communityModalOpen, setCommunityModalOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | SpotStatus>('all');
  const [frequentOnly, setFrequentOnly] = useState(false);
  const [importanceFilter, setImportanceFilter] = useState<'all' | SpotImportance | 'none'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | SpotCategory>('all');
  const [areaFilter, setAreaFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('updated');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  const [detailSpotId, setDetailSpotId] = useState<string | null>(null);
  const [detailOpenVisitForm, setDetailOpenVisitForm] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingSpot, setEditingSpot] = useState<Spot | null>(null);
  const [initialCoords, setInitialCoords] = useState<{ lat: number; lng: number } | null>(null);

  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncServerConfig, setSyncServerConfig] = useState(() => getSyncServerConfig());
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [autoSync, setAutoSync] = useState<boolean>(() => {
    return localStorage.getItem('andiamo-auto-sync') !== 'false';
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [sharePayloadMap, setSharePayloadMap] = useState<Record<string, string>>({});
  const dataRef = useRef(data);
  dataRef.current = data;
  const syncTimerRef = useRef<number | null>(null);
  const appliedSharePayloadsRef = useRef<Set<string>>(new Set());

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

  useEffect(() => {
    function handleRouteChange() {
      setRouteInfo(parseCommunityRouteFromLocation());
    }
    window.addEventListener('popstate', handleRouteChange);
    window.addEventListener('hashchange', handleRouteChange);
    return () => {
      window.removeEventListener('popstate', handleRouteChange);
      window.removeEventListener('hashchange', handleRouteChange);
    };
  }, []);

  // 初期ロード
  useEffect(() => {
    let active = true;
    async function init() {
      try {
        let local = await loadLocalData();
        const initialRoute = parseCommunityRouteFromLocation();
        if (initialRoute.sharePayload) {
          appliedSharePayloadsRef.current.add(initialRoute.sharePayload);
          const shared = await decodeCommunitySharePayload(initialRoute.sharePayload);
          if (shared) {
            local = mergeAndiamoData(local, shared);
            await saveLocalData(local);
          }
        }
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
      } finally {
        if (active) setInitialSyncDone(true);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const payload = routeInfo.sharePayload;
    if (!loaded || !payload) return;
    if (appliedSharePayloadsRef.current.has(payload)) return;
    appliedSharePayloadsRef.current.add(payload);

    let active = true;
    async function applyIncomingShare() {
      const shared = await decodeCommunitySharePayload(payload!);
      if (!shared || !active) return;
      const merged = mergeAndiamoData(dataRef.current, shared);
      await saveLocalData(merged);
      if (active) {
        setData(merged);
        notify('共有されたコミュニティデータを取り込みました。');
      }
    }
    void applyIncomingShare();
    return () => {
      active = false;
    };
  }, [loaded, routeInfo.sharePayload, notify]);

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

  const allActiveCommunities = useMemo(
    () => ensureCommunities(data.communities).filter((c) => !c.deletedAt),
    [data.communities],
  );

  const scopedRootCommunity = useMemo(() => {
    if (!routeSlug) return null;
    return allActiveCommunities.find((c) => c.slug === routeSlug) || null;
  }, [routeSlug, allActiveCommunities]);

  const scopedCommunities = useMemo(
    () => getScopedCommunities(scopedRootCommunity?.id ?? null, allActiveCommunities),
    [scopedRootCommunity?.id, allActiveCommunities],
  );

  const scopedCommunityMap = useMemo(
    () => new Map(scopedCommunities.map((c) => [c.id, c])),
    [scopedCommunities],
  );

  const scopedCommunityIds = useMemo(
    () => new Set(scopedCommunities.map((c) => c.id)),
    [scopedCommunities],
  );

  const resolvedCommunityId = scopedRootCommunity
    ? activeCommunityId === 'all' && scopedCommunities.length > 1
      ? 'all'
      : scopedCommunityIds.has(activeCommunityId)
        ? activeCommunityId
        : scopedRootCommunity.id
    : activeCommunityId === 'all' || scopedCommunityMap.has(activeCommunityId)
      ? activeCommunityId
      : scopedCommunities[0]?.id || DEFAULT_COMMUNITY_ID;

  const defaultCommunityId =
    resolvedCommunityId === 'all'
      ? scopedRootCommunity?.id || scopedCommunities[0]?.id || DEFAULT_COMMUNITY_ID
      : resolvedCommunityId;

  const currentMapStyle =
    resolvedCommunityId === 'all'
      ? scopedRootCommunity?.mapStyle || 'standard'
      : scopedCommunityMap.get(resolvedCommunityId)?.mapStyle || 'standard';

  const activeSpots = useMemo(() => data.spots.filter((s) => !s.deletedAt), [data.spots]);

  useEffect(() => {
    let active = true;
    async function buildSharePayloads() {
      const next: Record<string, string> = {};
      for (const comm of scopedCommunities) {
        next[comm.id] = await encodeCommunitySharePayload(
          comm.id,
          allActiveCommunities,
          activeSpots,
        );
      }
      if (active) {
        setSharePayloadMap(next);
      }
    }
    void buildSharePayloads();
    return () => {
      active = false;
    };
  }, [scopedCommunities, allActiveCommunities, activeSpots]);

  const getCommunityShareUrl = useCallback(
    (comm: Community, baseUrlOverride?: string) => {
      const payload =
        sharePayloadMap[comm.id] ||
        encodeCommunitySharePayloadSync(comm.id, allActiveCommunities, activeSpots);
      return buildCommunityUrl(comm.slug, baseUrlOverride, payload);
    },
    [sharePayloadMap, allActiveCommunities, activeSpots],
  );

  const scopedActiveSpots = useMemo(() => {
    if (!scopedRootCommunity) return activeSpots;
    return activeSpots.filter((s) =>
      scopedCommunityIds.has(resolveSpotCommunityId(s, allActiveCommunities)),
    );
  }, [activeSpots, scopedRootCommunity, scopedCommunityIds, allActiveCommunities]);

  const spotCountsByCommunity = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of scopedActiveSpots) {
      const cid = resolveSpotCommunityId(s, allActiveCommunities);
      if (scopedCommunityIds.has(cid)) {
        counts[cid] = (counts[cid] || 0) + 1;
      }
    }
    return counts;
  }, [scopedActiveSpots, allActiveCommunities, scopedCommunityIds]);

  const visibleSpots = useMemo(() => {
    if (resolvedCommunityId === 'all') return scopedActiveSpots;
    return scopedActiveSpots.filter(
      (s) => resolveSpotCommunityId(s, allActiveCommunities) === resolvedCommunityId,
    );
  }, [scopedActiveSpots, allActiveCommunities, resolvedCommunityId]);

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
      if (frequentOnly && !s.isFrequent) return false;
      if (categoryFilter !== 'all' && s.category !== categoryFilter) return false;
      if (areaFilter !== 'all' && s.area.trim() !== areaFilter) return false;
      if (importanceFilter === 'none') {
        if (getSpotImportance(s)) return false;
      } else if (importanceFilter !== 'all') {
        if (getSpotImportance(s) !== importanceFilter) return false;
      }
      if (q) {
        const hay = [s.name, s.area, s.address || '', s.memo, ...s.tags].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return sortSpots(list, sortBy, sortOrder);
  }, [
    visibleSpots,
    statusFilter,
    frequentOnly,
    categoryFilter,
    areaFilter,
    importanceFilter,
    searchQuery,
    sortBy,
    sortOrder,
  ]);

  const wantCount = useMemo(
    () => visibleSpots.filter((s) => s.status === 'want').length,
    [visibleSpots],
  );
  const visitedCount = useMemo(
    () => visibleSpots.filter((s) => s.status === 'visited').length,
    [visibleSpots],
  );
  const frequentCount = useMemo(
    () => visibleSpots.filter((s) => s.isFrequent).length,
    [visibleSpots],
  );

  const detailSpot = useMemo(
    () => scopedActiveSpots.find((s) => s.id === detailSpotId) || null,
    [scopedActiveSpots, detailSpotId],
  );

  function handleSelectCommunity(id: 'all' | string) {
    if (scopedRootCommunity) {
      if (id === 'all' ? scopedCommunities.length > 1 : scopedCommunityIds.has(id)) {
        setActiveCommunityId(id);
        setAreaFilter('all');
      }
      return;
    }
    setActiveCommunityId(id);
    localStorage.setItem('andiamo-active-community', id);
    setAreaFilter('all');
  }

  async function handleCopyCommunityUrl(comm: Community) {
    const url = getCommunityShareUrl(comm);
    try {
      await navigator.clipboard.writeText(url);
      notify(`共有用 URL をコピーしました（${comm.name}）`);
    } catch {
      window.prompt('このコミュニティの共有用 URL（コピーしてご利用ください）:', url);
    }
  }

  async function handleSaveCommunity(community: Community) {
    const existingList = ensureCommunities(data.communities);
    const exists = existingList.some((c) => c.id === community.id);

    let normalizedCommunity = community;
    if (scopedRootCommunity) {
      if (community.id === scopedRootCommunity.id) {
        normalizedCommunity = { ...community, parentId: scopedRootCommunity.parentId };
      } else if (!community.parentId || !scopedCommunityIds.has(community.parentId)) {
        normalizedCommunity = { ...community, parentId: scopedRootCommunity.id };
      }
    }

    const nextCommunities = exists
      ? existingList.map((c) => (c.id === normalizedCommunity.id ? normalizedCommunity : c))
      : [...existingList, normalizedCommunity];

    const nextData: AndiamoData = {
      version: 1,
      updatedAt: new Date().toISOString(),
      communities: nextCommunities,
      spots: data.spots,
    };
    await persistAndMaybeSync(nextData);
    notify(
      exists
        ? 'コミュニティを更新しました。'
        : `コミュニティ「${normalizedCommunity.name}」を作成しました。`,
    );
  }

  async function handleDeleteCommunity(communityId: string) {
    if (scopedCommunities.length <= 1) return;
    if (scopedRootCommunity && communityId === scopedRootCommunity.id) return;

    const target = scopedCommunityMap.get(communityId);
    const parentCandidate =
      target?.parentId &&
      target.parentId !== communityId &&
      scopedCommunityMap.has(target.parentId)
        ? target.parentId
        : null;
    const fallbackId =
      parentCandidate ||
      scopedRootCommunity?.id ||
      scopedCommunities.find((c) => c.id !== communityId)?.id ||
      DEFAULT_COMMUNITY_ID;

    const now = new Date().toISOString();

    const nextCommunities = ensureCommunities(data.communities).map((c) => {
      if (c.id === communityId) {
        return { ...c, deletedAt: now, updatedAt: now };
      }
      if (!c.deletedAt && c.parentId === communityId) {
        return {
          ...c,
          parentId:
            scopedRootCommunity && fallbackId === scopedRootCommunity.id
              ? scopedRootCommunity.id
              : parentCandidate || undefined,
          updatedAt: now,
        };
      }
      return c;
    });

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
    notify('コミュニティを削除しました（登録済みスポットは引き継がれました）。');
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

  async function handleCopySpotToCommunity(
    spot: Spot,
    targetCommunityId: string,
    options: CopySpotOptions = {},
  ) {
    if (!scopedCommunityIds.has(targetCommunityId)) return;
    const cloned = await cloneSpotForCommunity(
      spot,
      targetCommunityId,
      options,
      cloneLocalPhotoBlob,
    );
    const nextData: AndiamoData = {
      version: 1,
      updatedAt: new Date().toISOString(),
      communities: ensureCommunities(data.communities),
      spots: [cloned, ...data.spots],
    };
    await persistAndMaybeSync(nextData);
    const targetName = scopedCommunityMap.get(targetCommunityId)?.name || '別コミュニティ';
    notify(`「${spot.name}」を「${targetName}」へコピーしました。`);
  }

  async function handleCopyCommunitySpots(
    sourceCommunityId: string,
    targetCommunityId: string,
    filter: SpotCopyFilter,
    options: CopySpotOptions = {},
  ): Promise<{ copiedCount: number; skippedCount: number }> {
    if (
      sourceCommunityId === targetCommunityId ||
      !scopedCommunityIds.has(sourceCommunityId) ||
      !scopedCommunityIds.has(targetCommunityId)
    ) {
      return { copiedCount: 0, skippedCount: 0 };
    }

    const sourceSpots = scopedActiveSpots.filter(
      (s) => resolveSpotCommunityId(s, allActiveCommunities) === sourceCommunityId,
    );
    const filteredSource = filterSpotsForCopy(sourceSpots, filter);
    const targetSpots = scopedActiveSpots.filter(
      (s) => resolveSpotCommunityId(s, allActiveCommunities) === targetCommunityId,
    );

    const { toCopy, skippedCount } = partitionDuplicateSpots(
      filteredSource,
      targetSpots,
      options.skipDuplicates ?? true,
    );

    if (toCopy.length === 0) {
      notify(
        skippedCount > 0
          ? `コピー対象のスポットはすでにコピー先に存在するためスキップしました（${skippedCount}件）。`
          : 'コピー対象のスポットがありませんでした。',
      );
      return { copiedCount: 0, skippedCount };
    }

    const clonedSpots: Spot[] = [];
    for (const spot of toCopy) {
      const cloned = await cloneSpotForCommunity(
        spot,
        targetCommunityId,
        options,
        cloneLocalPhotoBlob,
      );
      clonedSpots.push(cloned);
    }

    const nextData: AndiamoData = {
      version: 1,
      updatedAt: new Date().toISOString(),
      communities: ensureCommunities(data.communities),
      spots: [...clonedSpots, ...data.spots],
    };
    await persistAndMaybeSync(nextData);

    const sourceName = scopedCommunityMap.get(sourceCommunityId)?.name || '';
    const targetName = scopedCommunityMap.get(targetCommunityId)?.name || '';
    notify(
      `「${sourceName}」から「${targetName}」へ ${clonedSpots.length} 件コピーしました${skippedCount > 0 ? `（重複 ${skippedCount} 件スキップ）` : ''}。`,
    );

    return { copiedCount: clonedSpots.length, skippedCount };
  }

  async function handleSaveSyncServer(serverUrl: string, accessKey: string) {
    const saved = saveSyncServerConfig(serverUrl, accessKey);
    if (!saved.serverUrl) {
      throw new Error('https:// または http:// で始まる正しいサーバー URL を入力してください。');
    }
    setSyncServerConfig(saved);
    resetGeoBackendAvailability();
    const nextStatus = await fetchSyncStatus();
    setSyncStatus(nextStatus);
    if (nextStatus.error) {
      throw new Error(nextStatus.error);
    }
    notify('同期サーバーに接続しました。');
    if (nextStatus.connected) {
      await runSync(nextStatus);
    }
  }

  async function handleDisconnectSyncServer() {
    clearSyncServerConfig();
    setSyncServerConfig({ serverUrl: '', accessKey: '' });
    resetGeoBackendAvailability();
    const nextStatus = await fetchSyncStatus();
    setSyncStatus(nextStatus);
    notify('同期サーバーとの接続を解除しました。');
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
    const exportPayload: AndiamoData = scopedRootCommunity
      ? {
          version: 1,
          updatedAt: data.updatedAt,
          communities: scopedCommunities,
          spots: scopedActiveSpots,
        }
      : data;
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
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

  if (!loaded || (routeSlug && !scopedRootCommunity && !initialSyncDone)) {
    return (
      <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)' }}>
        読み込み中...
      </div>
    );
  }

  if (routeSlug && !scopedRootCommunity) {
    return (
      <div style={{ padding: 24 }}>
        <div className="empty-state">
          <MapPin size={38} color="var(--text-light)" />
          <h3>指定されたコミュニティが見つかりませんでした</h3>
          <p>
            URL が正しいかご確認ください。この端末または同期先（Creator Spot）に該当するコミュニティが存在しません。
          </p>
          <div className="empty-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setSyncModalOpen(true)}
            >
              {syncStatus?.staticMode
                ? 'データ管理（JSON読み込み）を開く'
                : 'Creator Spot 同期設定を確認'}
            </button>
          </div>
        </div>
        {syncModalOpen && (
          <SyncSettingsModal
            syncStatus={syncStatus}
            syncServerUrl={syncServerConfig.serverUrl}
            hasSyncAccessKey={Boolean(syncServerConfig.accessKey)}
            autoSync={autoSync}
            isSyncing={isSyncing}
            onToggleAutoSync={(enabled) => {
              setAutoSync(enabled);
              localStorage.setItem('andiamo-auto-sync', String(enabled));
            }}
            onSaveSyncServer={handleSaveSyncServer}
            onDisconnectSyncServer={handleDisconnectSyncServer}
            onSaveConfig={handleSaveSyncConfig}
            onDisconnect={handleDisconnectSync}
            onSyncNow={() => runSync()}
            onExportJson={handleExportJson}
            onImportJson={handleImportJson}
            onLoadSampleData={handleLoadSamples}
            onClose={() => setSyncModalOpen(false)}
          />
        )}
      </div>
    );
  }

  return (
    <div>
      <Header
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        communities={scopedCommunities}
        scopedRootCommunity={scopedRootCommunity}
        activeCommunityId={resolvedCommunityId}
        spotCounts={spotCountsByCommunity}
        totalSpotCount={scopedActiveSpots.length}
        onSelectCommunity={handleSelectCommunity}
        onOpenManageCommunities={() => setCommunityModalOpen(true)}
        onCopyCommunityUrl={(comm) => void handleCopyCommunityUrl(comm)}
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
                <button
                  type="button"
                  className={`stat-chip frequent ${frequentOnly ? 'active' : ''}`}
                  onClick={() => setFrequentOnly((prev) => !prev)}
                >
                  <Repeat size={13} />
                  よく行く ({frequentCount})
                </button>
              </div>
              <span className="summary-count">
                表示中: {filteredSpots.length} / {visibleSpots.length} 件
              </span>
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
                value={importanceFilter}
                onChange={(e) =>
                  setImportanceFilter(e.target.value as 'all' | SpotImportance | 'none')
                }
                aria-label="重要度で絞り込む"
              >
                <option value="all">すべての重要度</option>
                {IMPORTANCE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
                <option value="none">重要度：未設定</option>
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

              <div className="sort-control-group">
                <select
                  className="field-select"
                  value={sortBy}
                  onChange={(e) => {
                    const next = e.target.value as SortOption;
                    setSortBy(next);
                    setSortOrder(getDefaultSortOrder(next));
                  }}
                  aria-label="並び替え項目"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm sort-order-btn"
                  onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                  title={sortOrder === 'desc' ? '現在：降順（クリックで昇順に切替）' : '現在：昇順（クリックで降順に切替）'}
                  aria-label={sortOrder === 'desc' ? '降順を昇順に切り替え' : '昇順を降順に切り替え'}
                >
                  {sortOrder === 'desc' ? (
                    <>
                      <ArrowDownWideNarrow size={15} />
                      <span>降順</span>
                    </>
                  ) : (
                    <>
                      <ArrowUpNarrowWide size={15} />
                      <span>昇順</span>
                    </>
                  )}
                </button>
              </div>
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
                    setFrequentOnly(false);
                    setImportanceFilter('all');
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
                        ? scopedCommunityMap.get(
                            resolveSpotCommunityId(spot, allActiveCommunities),
                          )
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
            communities={scopedCommunities}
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
          communities={scopedCommunities}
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
          community={scopedCommunityMap.get(
            resolveSpotCommunityId(detailSpot, allActiveCommunities),
          )}
          communities={scopedCommunities}
          scopedRootCommunityId={scopedRootCommunity?.id ?? null}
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
          onCopyToCommunity={handleCopySpotToCommunity}
          onNotify={notify}
        />
      )}

      {communityModalOpen && (
        <CommunityModal
          communities={scopedCommunities}
          scopedRootCommunity={scopedRootCommunity}
          spots={scopedActiveSpots}
          spotCounts={spotCountsByCommunity}
          activeCommunityId={resolvedCommunityId}
          onSelectCommunity={handleSelectCommunity}
          onSaveCommunity={handleSaveCommunity}
          onDeleteCommunity={handleDeleteCommunity}
          onCopyCommunitySpots={handleCopyCommunitySpots}
          getCommunityUrl={getCommunityShareUrl}
          onCopyUrl={(comm) => void handleCopyCommunityUrl(comm)}
          onClose={() => setCommunityModalOpen(false)}
        />
      )}

      {syncModalOpen && (
        <SyncSettingsModal
          syncStatus={syncStatus}
          syncServerUrl={syncServerConfig.serverUrl}
          hasSyncAccessKey={Boolean(syncServerConfig.accessKey)}
          autoSync={autoSync}
          isSyncing={isSyncing}
          onToggleAutoSync={(enabled) => {
            setAutoSync(enabled);
            localStorage.setItem('andiamo-auto-sync', String(enabled));
          }}
          onSaveSyncServer={handleSaveSyncServer}
          onDisconnectSyncServer={handleDisconnectSyncServer}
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
