import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function importTsModule(relPath) {
  const result = await build({
    entryPoints: [path.join(ROOT_DIR, relPath)],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    write: false,
    logLevel: 'silent',
  });
  const code = result.outputFiles[0].text;
  const encoded = Buffer.from(code, 'utf8').toString('base64');
  return import(`data:text/javascript;base64,${encoded}`);
}

function makeSpot(overrides = {}) {
  return {
    id: overrides.id || 'spot_1',
    name: overrides.name || 'テストスポット',
    status: overrides.status || 'want',
    category: overrides.category || 'gourmet',
    area: overrides.area || '東京都',
    memo: '',
    tags: [],
    visits: [],
    photos: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('sortSpots sorts all sort options in both desc and asc', async () => {
  const { sortSpots } = await importTsModule('src/lib/spotSort.ts');

  const sHigh = makeSpot({
    id: 's_high',
    name: 'あカフェ',
    importance: 'high',
    isFrequent: true,
    visits: [
      { id: 'v1', date: '2026-10-01', rating: 5, memo: '', revisitIntent: 'definitely', createdAt: '2026-10-01T00:00:00.000Z' },
      { id: 'v2', date: '2026-11-15', rating: 4, memo: '', revisitIntent: 'definitely', createdAt: '2026-11-15T00:00:00.000Z' },
    ],
    createdAt: '2026-01-03T00:00:00.000Z',
    updatedAt: '2026-02-03T00:00:00.000Z',
  });

  const sLowLegacy = makeSpot({
    id: 's_low',
    name: 'い公園',
    priority: 'low',
    isFrequent: false,
    visits: [
      { id: 'v3', date: '2026-09-01', rating: 2, memo: '', revisitIntent: 'maybe', createdAt: '2026-09-01T00:00:00.000Z' },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-02-01T00:00:00.000Z',
  });

  const sNone = makeSpot({
    id: 's_none',
    name: 'う神社',
    isFrequent: false,
    visits: [],
    createdAt: '2026-01-02T00:00:00.000Z',
    updatedAt: '2026-02-02T00:00:00.000Z',
  });

  const list = [sLowLegacy, sNone, sHigh];

  assert.deepEqual(
    sortSpots(list, 'updated', 'desc').map((s) => s.id),
    ['s_high', 's_none', 's_low'],
  );
  assert.deepEqual(
    sortSpots(list, 'updated', 'asc').map((s) => s.id),
    ['s_low', 's_none', 's_high'],
  );

  // 重要度: 未設定は昇順でも降順でも末尾に保持される
  assert.deepEqual(
    sortSpots(list, 'importance', 'desc').map((s) => s.id),
    ['s_high', 's_low', 's_none'],
  );
  assert.deepEqual(
    sortSpots(list, 'importance', 'asc').map((s) => s.id),
    ['s_low', 's_high', 's_none'],
  );

  // よく行くスポット優先
  assert.deepEqual(
    sortSpots(list, 'frequent', 'desc').map((s) => s.id),
    ['s_high', 's_low', 's_none'],
  );

  // 評価・最終訪問日: 未訪問は末尾
  assert.deepEqual(
    sortSpots(list, 'rating', 'asc').map((s) => s.id),
    ['s_low', 's_high', 's_none'],
  );
  assert.deepEqual(
    sortSpots(list, 'visitDate', 'desc').map((s) => s.id),
    ['s_high', 's_low', 's_none'],
  );

  // 訪問回数・登録日・名前
  assert.deepEqual(
    sortSpots(list, 'visitCount', 'desc').map((s) => s.id),
    ['s_high', 's_low', 's_none'],
  );
  assert.deepEqual(
    sortSpots(list, 'created', 'asc').map((s) => s.id),
    ['s_low', 's_none', 's_high'],
  );
  assert.deepEqual(
    sortSpots(list, 'name', 'desc').map((s) => s.id),
    ['s_none', 's_low', 's_high'],
  );
});

test('community URL generation prefers public URL even on localhost and parses hash/path slugs', async () => {
  const {
    DEFAULT_PUBLIC_SITE_URL,
    buildCommunityUrl,
    normalizePublicBaseUrl,
    parseCommunitySlugFromLocation,
  } = await importTsModule('src/lib/constants.ts');

  assert.equal(DEFAULT_PUBLIC_SITE_URL, 'https://ashtmz.github.io/andiamo/');

  const origWindow = globalThis.window;
  globalThis.window = {
    location: {
      protocol: 'http:',
      hostname: '127.0.0.1',
      origin: 'http://127.0.0.1:4174',
      pathname: '/',
      hash: '',
    },
  };

  try {
    // ローカル起動中でもデフォルトは GitHub Pages 公開 URL を返す
    assert.equal(
      buildCommunityUrl('abc123def456'),
      'https://ashtmz.github.io/andiamo/#/c/abc123def456',
    );
    assert.equal(
      normalizePublicBaseUrl('https://example.com/custom/#/c/oldslug'),
      'https://example.com/custom/',
    );
    assert.equal(
      buildCommunityUrl('abc123def456', 'https://example.com/custom'),
      'https://example.com/custom/#/c/abc123def456',
    );
  } finally {
    globalThis.window = origWindow;
  }

  assert.equal(
    parseCommunitySlugFromLocation({ pathname: '/andiamo/', hash: '#/c/xyz789abc123' }),
    'xyz789abc123',
  );
  assert.equal(
    parseCommunitySlugFromLocation({ pathname: '/andiamo/c/xyz789abc123/', hash: '' }),
    'xyz789abc123',
  );
  assert.equal(
    parseCommunitySlugFromLocation({ pathname: '/c/xyz789abc123', hash: '' }),
    'xyz789abc123',
  );
});

test('public/404.html converts /c/<slug> direct paths to hash URLs without losing subpath', async () => {
  const html = await fs.readFile(path.join(ROOT_DIR, 'public/404.html'), 'utf8');
  assert.match(html, /#\/c\//);

  const match = /^(.*)\/c\/([A-Za-z0-9_-]+)\/?$/.exec('/andiamo/c/abc123def456/');
  assert.ok(match);
  const base = (match[1] || '').replace(/\/$/, '') + '/';
  assert.equal(`${base}#/c/${match[2]}`, '/andiamo/#/c/abc123def456');
});

test('cloneSpotForCommunity preserves classifications, protects NAS photos, and supports excluding visits/photos', async () => {
  const { cloneSpotForCommunity } = await importTsModule('src/lib/spotCopy.ts');

  const source = makeSpot({
    id: 'spot_orig',
    communityId: 'comm_a',
    name: '京都カフェ',
    status: 'visited',
    importance: 'high',
    isFrequent: true,
    tags: ['カフェ', '京都'],
    visits: [
      {
        id: 'visit_orig',
        date: '2026-10-18',
        rating: 5,
        memo: '最高',
        revisitIntent: 'definitely',
        createdAt: '2026-10-18T00:00:00.000Z',
      },
    ],
    photos: [
      {
        id: 'p_nas',
        source: 'spot_upload',
        spotPath: '/photos/p1.jpg',
        localKey: 'local_1',
        filename: 'p1.jpg',
        createdAt: '2026-10-18T00:00:00.000Z',
      },
      {
        id: 'p_local',
        source: 'local',
        localKey: 'local_2',
        filename: 'p2.jpg',
        createdAt: '2026-10-18T00:00:00.000Z',
      },
    ],
    deletedAt: '2026-11-01T00:00:00.000Z',
  });

  const clonedFull = await cloneSpotForCommunity(
    source,
    'comm_b',
    { includeVisits: true, includePhotos: true },
    async (key) => `${key}_cloned`,
  );

  assert.notEqual(clonedFull.id, source.id);
  assert.equal(clonedFull.communityId, 'comm_b');
  assert.equal(clonedFull.status, 'visited');
  assert.equal(clonedFull.importance, 'high');
  assert.equal(clonedFull.isFrequent, true);
  assert.equal(clonedFull.deletedAt, undefined);
  assert.equal(clonedFull.visits.length, 1);
  assert.notEqual(clonedFull.visits[0].id, 'visit_orig');
  assert.equal(clonedFull.photos.length, 2);
  // 元スポットのアップロード写真がコピー先削除で消されないよう spot_existing に変換される
  assert.equal(clonedFull.photos[0].source, 'spot_existing');
  assert.equal(clonedFull.photos[0].localKey, 'local_1_cloned');
  assert.equal(clonedFull.photos[1].source, 'local');
  assert.equal(clonedFull.photos[1].localKey, 'local_2_cloned');

  const clonedWantOnly = await cloneSpotForCommunity(
    source,
    'comm_c',
    { includeVisits: false, includePhotos: false },
  );
  assert.equal(clonedWantOnly.status, 'want');
  assert.equal(clonedWantOnly.priority, 'high');
  assert.deepEqual(clonedWantOnly.visits, []);
  assert.deepEqual(clonedWantOnly.photos, []);
});

test('filterSpotsForCopy and partitionDuplicateSpots filter and deduplicate accurately', async () => {
  const { filterSpotsForCopy, partitionDuplicateSpots } = await importTsModule('src/lib/spotCopy.ts');

  const spots = [
    makeSpot({ id: '1', name: 'A店', status: 'want', importance: 'high', isFrequent: true }),
    makeSpot({ id: '2', name: 'B公園', status: 'visited', importance: 'medium', isFrequent: false }),
    makeSpot({ id: '3', name: 'C神社', status: 'visited', importance: 'low', isFrequent: true }),
  ];

  assert.deepEqual(filterSpotsForCopy(spots, 'all').map((s) => s.id), ['1', '2', '3']);
  assert.deepEqual(filterSpotsForCopy(spots, 'want').map((s) => s.id), ['1']);
  assert.deepEqual(filterSpotsForCopy(spots, 'visited').map((s) => s.id), ['2', '3']);
  assert.deepEqual(filterSpotsForCopy(spots, 'frequent').map((s) => s.id), ['1', '3']);
  assert.deepEqual(filterSpotsForCopy(spots, 'importance_high').map((s) => s.id), ['1']);

  const target = [makeSpot({ id: 't1', name: ' b公園 ' })];
  const skipped = partitionDuplicateSpots(spots, target, true);
  assert.deepEqual(skipped.toCopy.map((s) => s.id), ['1', '3']);
  assert.equal(skipped.skippedCount, 1);

  const notSkipped = partitionDuplicateSpots(spots, target, false);
  assert.equal(notSkipped.toCopy.length, 3);
  assert.equal(notSkipped.skippedCount, 0);
});

test('communityShare round-trips scoped communities and spots while isolating unrelated communities and sanitizing URLs', async () => {
  const {
    decodeCommunitySharePayload,
    encodeCommunitySharePayload,
    encodeCommunitySharePayloadSync,
  } = await importTsModule('src/lib/communityShare.ts');
  const { buildCommunityUrl, parseCommunityRouteFromLocation } = await importTsModule(
    'src/lib/constants.ts',
  );

  const communities = [
    {
      id: 'comm_root',
      slug: 'rootslug1234',
      name: '旅行サークル',
      description: '共有グループ',
      color: '#2563eb',
      mapStyle: 'outdoor',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'comm_child',
      slug: 'childslug123',
      parentId: 'comm_root',
      name: 'カフェ班',
      color: '#059669',
      mapStyle: 'minimal',
      createdAt: '2026-01-02T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    },
    {
      id: 'comm_other',
      slug: 'otherslug123',
      name: '個人メモ（非共有）',
      color: '#0d9488',
      mapStyle: 'standard',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const spots = [
    makeSpot({
      id: 'sp_1',
      communityId: 'comm_root',
      name: '富士山展望台',
      status: 'visited',
      category: 'scenic',
      importance: 'high',
      isFrequent: true,
      lat: 35.4,
      lng: 138.8,
      url: 'https://example.com/fuji',
      tags: ['絶景', '静岡'],
      visits: [
        {
          id: 'v_1',
          date: '2026-10-10',
          rating: 5,
          memo: '快晴',
          revisitIntent: 'definitely',
          createdAt: '2026-10-10T00:00:00.000Z',
        },
      ],
    }),
    makeSpot({
      id: 'sp_child',
      communityId: 'comm_child',
      name: '清澄白河カフェ',
      url: 'javascript:alert(1)',
    }),
    makeSpot({
      id: 'sp_private',
      communityId: 'comm_other',
      name: '非公開スポット',
    }),
  ];

  const encodedAsync = await encodeCommunitySharePayload('comm_root', communities, spots);
  const encodedSync = encodeCommunitySharePayloadSync('comm_root', communities, spots);
  assert.ok(encodedAsync.startsWith('z.') || encodedAsync.startsWith('u.'));
  assert.ok(encodedSync.startsWith('u.'));

  const decoded = await decodeCommunitySharePayload(encodedAsync);
  assert.ok(decoded);
  assert.deepEqual(
    decoded.communities.map((c) => c.id),
    ['comm_root', 'comm_child'],
  );
  assert.deepEqual(
    decoded.spots.map((s) => s.id),
    ['sp_1', 'sp_child'],
  );
  assert.equal(decoded.spots[0].importance, 'high');
  assert.equal(decoded.spots[0].isFrequent, true);
  assert.equal(decoded.spots[0].url, 'https://example.com/fuji');
  assert.equal(decoded.spots[1].url, undefined);

  assert.equal(await decodeCommunitySharePayload('z.corrupted_data!!!'), null);
  assert.equal(await decodeCommunitySharePayload('invalid'), null);

  const shareUrl = buildCommunityUrl('rootslug1234', 'https://ashtmz.github.io/andiamo/', encodedAsync);
  assert.ok(shareUrl.startsWith('https://ashtmz.github.io/andiamo/#/c/rootslug1234?d='));
  const parsedUrl = new URL(shareUrl);
  const routeInfo = parseCommunityRouteFromLocation({
    pathname: parsedUrl.pathname,
    hash: parsedUrl.hash,
    search: parsedUrl.search,
  });
  assert.equal(routeInfo.slug, 'rootslug1234');
  assert.equal(routeInfo.sharePayload, encodedAsync);
});

test('googleMaps parses place URLs, pin coordinates, short URLs, raw coordinates, and builds embed URLs', async () => {
  const {
    buildGoogleMapsEmbedUrl,
    parseGoogleMapsInput,
  } = await importTsModule('src/lib/googleMaps.ts');

  const placeUrl =
    'https://www.google.com/maps/place/%E5%B5%90%E5%B1%B1%E6%B8%A1%E6%9C%88%E6%A9%8B/@35.011000,135.675000,16z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d35.012900!4d135.677700';
  const parsedPlace = parseGoogleMapsInput(placeUrl);
  assert.ok(parsedPlace);
  assert.equal(parsedPlace.name, '嵐山渡月橋');
  assert.equal(parsedPlace.lat, 35.0129);
  assert.equal(parsedPlace.lng, 135.6777);
  assert.equal(parsedPlace.isShortUrl, false);

  const parsedAt = parseGoogleMapsInput('https://maps.google.com/maps/@35.681236,139.767125,15z');
  assert.ok(parsedAt);
  assert.equal(parsedAt.lat, 35.681236);
  assert.equal(parsedAt.lng, 139.767125);

  const parsedQuery = parseGoogleMapsInput('https://www.google.com/maps/search/?api=1&query=35.3088,139.5349');
  assert.ok(parsedQuery);
  assert.equal(parsedQuery.lat, 35.3088);
  assert.equal(parsedQuery.lng, 139.5349);

  const parsedRaw = parseGoogleMapsInput('35.6812, 139.7671');
  assert.ok(parsedRaw);
  assert.equal(parsedRaw.lat, 35.6812);
  assert.equal(parsedRaw.lng, 139.7671);

  const parsedShort = parseGoogleMapsInput('https://maps.app.goo.gl/AbCdEf123');
  assert.ok(parsedShort);
  assert.equal(parsedShort.isShortUrl, true);

  assert.equal(parseGoogleMapsInput('https://example.com/cafe'), null);

  const roadUrl = buildGoogleMapsEmbedUrl({ lat: 35.6812, lng: 139.7671, mode: 'roadmap' });
  const satUrl = buildGoogleMapsEmbedUrl({ lat: 35.6812, lng: 139.7671, mode: 'satellite' });
  assert.ok(roadUrl && roadUrl.includes('t=m') && roadUrl.includes('output=embed'));
  assert.ok(satUrl && satUrl.includes('t=k') && satUrl.includes('output=embed'));
  assert.equal(buildGoogleMapsEmbedUrl({ query: '   ' }), null);
});

test('syncEndpoint normalizes server URLs and builds Bearer auth headers safely', async () => {
  const {
    buildApiHeaders,
    clearSyncServerConfig,
    getSyncServerConfig,
    normalizeSyncServerUrl,
    resolveApiUrl,
    saveSyncServerConfig,
  } = await importTsModule('src/lib/syncEndpoint.ts');

  assert.equal(
    normalizeSyncServerUrl('https://my-mac.tail123.ts.net/api/sync/status?x=1#/c/abc'),
    'https://my-mac.tail123.ts.net',
  );
  assert.equal(
    normalizeSyncServerUrl('https://example.com/andiamo-api/'),
    'https://example.com/andiamo-api',
  );
  assert.equal(normalizeSyncServerUrl('ftp://example.com'), '');

  const store = new Map();
  const origStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  try {
    assert.deepEqual(getSyncServerConfig(), { serverUrl: '', accessKey: '' });
    assert.equal(resolveApiUrl('/api/sync/status'), '/api/sync/status');

    saveSyncServerConfig('https://my-mac.tail123.ts.net/', 'my-secret');
    assert.equal(resolveApiUrl('/api/sync/data'), 'https://my-mac.tail123.ts.net/api/sync/data');
    assert.deepEqual(buildApiHeaders({ 'X-Filename': 'a.jpg' }), {
      'X-Filename': 'a.jpg',
      Authorization: 'Bearer my-secret',
    });

    clearSyncServerConfig();
    assert.equal(resolveApiUrl('/api/sync/data'), '/api/sync/data');
    assert.deepEqual(buildApiHeaders(), {});
  } finally {
    globalThis.localStorage = origStorage;
  }
});
