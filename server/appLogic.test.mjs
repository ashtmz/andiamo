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
