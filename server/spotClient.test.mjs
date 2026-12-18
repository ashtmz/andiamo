import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createCreatorSpotClient,
  normalizeBaseUrl,
  validateApiPath,
  validateSafeRelativePath,
  validateToken,
} from './spotClient.mjs';
import { createAppServer } from './index.mjs';
import { createGeoService } from './geoProxy.mjs';

const VALID_TOKEN = 'cs1_AbCdEfGh12345678.AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdefg';

function createMockCreatorSpot({ folderWritable = true } = {}) {
  const files = new Map();
  const dirs = new Set(['/']);
  const requests = [];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    requests.push({ method: req.method, pathname: url.pathname, search: url.search });

    if (req.headers.authorization !== `Bearer ${VALID_TOKEN}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    if (url.pathname === '/api/v1/info' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          version: 1,
          connection: { name: 'Andiamo Mock Spot', expires: Date.now() + 86400000 * 30 },
          scopes: ['files:list', 'files:read', 'images:preview', 'dav:read', 'dav:write'],
          limits: { previewSizes: [64, 128, 256, 512, 1024, 1920, 3000] },
        }),
      );
      return;
    }

    if (url.pathname === '/api/v1/files' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          path: url.searchParams.get('path') || '/',
          entries: [
            {
              name: 'photos',
              path: '/photos',
              dir: true,
              kind: 'dir',
              size: 0,
              mtime: Date.now(),
              thumb: false,
            },
            {
              name: 'trip.jpg',
              path: '/trip.jpg',
              dir: false,
              kind: 'image',
              size: 1234,
              mtime: Date.now(),
              thumb: true,
            },
          ],
          total: 2,
        }),
      );
      return;
    }

    if (url.pathname === '/api/v1/file' && req.method === 'GET') {
      const targetPath = url.searchParams.get('path') || '/';
      const entry = files.get(targetPath);
      if (!entry) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': entry.contentType });
      res.end(entry.body);
      return;
    }

    if (url.pathname === '/api/v1/preview' && req.method === 'GET') {
      const targetPath = url.searchParams.get('path') || '/';
      if (targetPath === '/too-large.jpg') {
        res.writeHead(413, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Too large' }));
        return;
      }
      const entry = files.get(targetPath);
      if (!entry) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Not found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      res.end(entry.body);
      return;
    }

    if (url.pathname.startsWith('/api/v1/dav')) {
      const rel = decodeURIComponent(url.pathname.slice('/api/v1/dav'.length)).replace(/^\/+|\/+$/g, '');
      const absPath = '/' + rel;

      if (req.method === 'OPTIONS') {
        const allow = folderWritable
          ? 'OPTIONS, PROPFIND, GET, HEAD, PUT, DELETE, MKCOL, COPY, MOVE, LOCK, UNLOCK, PROPPATCH'
          : 'OPTIONS, PROPFIND, GET, HEAD';
        res.writeHead(200, {
          Allow: allow,
          DAV: folderWritable ? '1, 2' : '1',
          'Content-Length': 0,
        });
        res.end();
        return;
      }

      if (!folderWritable && ['MKCOL', 'PUT', 'DELETE'].includes(req.method)) {
        res.writeHead(405, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: '読み取り専用です' }));
        return;
      }

      if (req.method === 'MKCOL') {
        if (dirs.has(absPath)) {
          res.writeHead(405);
          res.end();
        } else {
          dirs.add(absPath);
          res.writeHead(201);
          res.end();
        }
        return;
      }

      if (req.method === 'PUT') {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const existed = files.has(absPath);
        files.set(absPath, {
          contentType: req.headers['content-type'] || 'application/octet-stream',
          body: Buffer.concat(chunks),
        });
        res.writeHead(existed ? 204 : 201);
        res.end();
        return;
      }

      if (req.method === 'DELETE') {
        if (files.delete(absPath)) {
          res.writeHead(204);
        } else {
          res.writeHead(404);
        }
        res.end();
        return;
      }
    }

    res.writeHead(404);
    res.end();
  });

  return { server, files, dirs, requests };
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return `http://127.0.0.1:${addr.port}`;
}

describe('Creator Spot クライアントと同期サーバー', () => {
  const serversToClose = [];
  const tempDirs = [];

  afterEach(async () => {
    while (serversToClose.length > 0) {
      const s = serversToClose.pop();
      await new Promise((resolve) => s.close(resolve));
    }
    while (tempDirs.length > 0) {
      const d = tempDirs.pop();
      await fs.rm(d, { recursive: true, force: true });
    }
  });

  it('URL とトークンの検証および /api/v1 自動補完が正しく動作する', () => {
    assert.equal(
      normalizeBaseUrl('http://127.0.0.1:8787').href,
      'http://127.0.0.1:8787/api/v1/',
    );
    assert.equal(
      normalizeBaseUrl('https://my-mac.ts.net/api/v1').href,
      'https://my-mac.ts.net/api/v1/',
    );
    assert.throws(() => normalizeBaseUrl('http://example.com:8787/api/v1'));
    assert.throws(() => normalizeBaseUrl('https://example.com/other'));
    assert.throws(() => normalizeBaseUrl('https://user:pass@example.com/api/v1'));

    assert.equal(validateToken(VALID_TOKEN), VALID_TOKEN);
    assert.throws(() => validateToken('invalid_token'));
    assert.throws(() => validateToken('cs1_short'));
  });

  it('パストラバーサルやドット始まりファイル名を拒否する', () => {
    assert.equal(validateApiPath('/photos/pic.jpg'), '/photos/pic.jpg');
    assert.throws(() => validateApiPath('photos/pic.jpg'));
    assert.throws(() => validateApiPath('/photos/../secret'));
    assert.throws(() => validateApiPath('/photos/.DS_Store'));

    assert.deepEqual(validateSafeRelativePath('photos/pic.jpg'), ['photos', 'pic.jpg']);
    assert.throws(() => validateSafeRelativePath('/photos/pic.jpg'));
    assert.throws(() => validateSafeRelativePath('photos/../secret'));
    assert.throws(() => validateSafeRelativePath('.hidden'));
  });

  it('Creator Spot モックに対して読み書き・写真アップロード・削除が動作する', async () => {
    const mock = createMockCreatorSpot();
    serversToClose.push(mock.server);
    const origin = await listen(mock.server);

    const client = createCreatorSpotClient({
      baseUrl: origin,
      token: VALID_TOKEN,
    });

    const info = await client.info();
    assert.equal(info.connection.name, 'Andiamo Mock Spot');

    const listing = await client.list({ path: '/' });
    assert.equal(listing.entries.length, 2);

    // 初期状態は 404 → null
    assert.equal(await client.readDataJson(), null);

    // JSON 書き込み＆読み込み
    const sample = { version: 1, updatedAt: '2026-12-18T00:00:00.000Z', spots: [{ id: 's1', name: '京都' }] };
    await client.writeDataJson(sample);
    const loaded = await client.readDataJson();
    assert.deepEqual(loaded, sample);

    // 写真アップロード（1回目 MKCOL 201、2回目 MKCOL 405 でも成功すること）
    const p1 = await client.uploadPhoto('one.jpg', Buffer.from('img1'), 'image/jpeg');
    const p2 = await client.uploadPhoto('two.jpg', Buffer.from('img2'), 'image/jpeg');
    assert.equal(p1, '/photos/one.jpg');
    assert.equal(p2, '/photos/two.jpg');

    await client.deletePhoto('one.jpg');
    assert.equal(mock.files.has('/photos/one.jpg'), false);
    assert.equal(mock.files.has('/photos/two.jpg'), true);
  });

  it('AppServer の /api/sync/* エンドポイントが正しく動作し秘密キーを漏洩しない', async () => {
    const mock = createMockCreatorSpot();
    serversToClose.push(mock.server);
    const mockOrigin = await listen(mock.server);

    mock.files.set('/too-large.jpg', {
      contentType: 'image/jpeg',
      body: Buffer.from('fallback-image-bytes'),
    });

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'andiamo-test-'));
    tempDirs.push(tmpDir);
    const configPath = path.join(tmpDir, 'sync.json');

    const appServer = createAppServer({ configPath });
    serversToClose.push(appServer);
    const appOrigin = await listen(appServer);

    // 未設定時のステータス
    const st1 = await (await fetch(`${appOrigin}/api/sync/status`)).json();
    assert.equal(st1.configured, false);
    assert.equal(st1.connected, false);

    // 設定保存（秘密キーのフル文字列がレスポンスに含まれないこと）
    const cfgRes = await fetch(`${appOrigin}/api/sync/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: mockOrigin, token: VALID_TOKEN }),
    });
    const cfgText = await cfgRes.text();
    assert.equal(cfgRes.status, 200);
    assert.equal(cfgText.includes(VALID_TOKEN), false);
    const cfgJson = JSON.parse(cfgText);
    assert.equal(cfgJson.connected, true);
    assert.equal(cfgJson.canWrite, true);

    // 設定ファイルのパーミッションが 0600 であること
    const stat = await fs.stat(configPath);
    assert.equal(stat.mode & 0o777, 0o600);

    // PUT /api/sync/data -> GET /api/sync/data
    const payload = {
      version: 1,
      updatedAt: '2026-12-18T01:00:00.000Z',
      communities: [
        {
          id: 'comm_personal',
          name: '個人',
          color: '#0d9488',
          mapStyle: 'standard',
          createdAt: '2026-12-18T00:00:00.000Z',
          updatedAt: '2026-12-18T00:00:00.000Z',
        },
      ],
      spots: [],
    };
    const putRes = await fetch(`${appOrigin}/api/sync/data`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    assert.equal(putRes.status, 200);

    const getRes = await (await fetch(`${appOrigin}/api/sync/data`)).json();
    assert.equal(getRes.exists, true);
    assert.deepEqual(getRes.data, payload);

    // POST /api/sync/photos
    const uploadRes = await fetch(`${appOrigin}/api/sync/photos`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg', 'X-Filename': 'memory.jpg' },
      body: Buffer.from('jpeg-binary'),
    });
    assert.equal(uploadRes.status, 200);
    const uploadJson = await uploadRes.json();
    assert.equal(uploadJson.spotPath, '/photos/memory.jpg');

    // プレビュー 413 時に元ファイル取得へフォールバックすること
    const fallbackRes = await fetch(`${appOrigin}/api/sync/photo?path=/too-large.jpg&size=512`);
    assert.equal(fallbackRes.status, 200);
    assert.equal(await fallbackRes.text(), 'fallback-image-bytes');

    // パストラバーサル拒否
    const badPhotoRes = await fetch(`${appOrigin}/api/sync/photo?path=/../secret`);
    assert.equal(badPhotoRes.status, 500);
  });

  it('キーに dav:write があるがフォルダ側が読み取り専用のとき folder_readonly を返す', async () => {
    const mock = createMockCreatorSpot({ folderWritable: false });
    serversToClose.push(mock.server);
    const mockOrigin = await listen(mock.server);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'andiamo-ro-test-'));
    tempDirs.push(tmpDir);
    const configPath = path.join(tmpDir, 'sync.json');

    const appServer = createAppServer({ configPath });
    serversToClose.push(appServer);
    const appOrigin = await listen(appServer);

    const cfgRes = await fetch(`${appOrigin}/api/sync/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: mockOrigin, token: VALID_TOKEN }),
    });
    assert.equal(cfgRes.status, 200);
    const cfgJson = await cfgRes.json();
    assert.equal(cfgJson.connected, true);
    assert.equal(cfgJson.canWrite, false);
    assert.equal(cfgJson.writeBlockedReason, 'folder_readonly');
  });

  it('GeoService が場所検索の統合・重複除去・POI抽出・Overpassフォールバックを行う', async () => {
    const mockFetch = async (url) => {
      if (url.startsWith('https://nominatim.openstreetmap.org/search')) {
        return new Response(
          JSON.stringify([
            {
              lat: '35.3192',
              lon: '139.5504',
              name: '鎌倉茶近',
              display_name: '鎌倉茶近, 鎌倉市, 神奈川県, 日本',
              address: { province: '神奈川県', city: '鎌倉市' },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('https://photon.komoot.io/api/')) {
        return new Response(
          JSON.stringify({
            features: [
              {
                geometry: { coordinates: [139.55041, 35.31921] },
                properties: { name: '鎌倉茶近', state: '神奈川県', city: '鎌倉市' },
              },
              {
                geometry: { coordinates: [139.5349, 35.3088] },
                properties: { name: '海沿いカフェ', state: '神奈川県', city: '鎌倉市' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.startsWith('https://photon.komoot.io/reverse')) {
        return new Response(
          JSON.stringify({
            features: [
              {
                geometry: { coordinates: [139.5504, 35.3192] },
                properties: {
                  osm_type: 'N',
                  osm_id: 101,
                  osm_key: 'amenity',
                  osm_value: 'cafe',
                  name: '鎌倉茶近',
                  state: '神奈川県',
                  city: '鎌倉市',
                },
              },
              {
                geometry: { coordinates: [139.5505, 35.3193] },
                properties: {
                  osm_type: 'N',
                  osm_id: 102,
                  osm_key: 'amenity',
                  osm_value: 'atm',
                  name: 'ATMコーナー',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    };

    const geo = createGeoService({ fetchImpl: mockFetch });
    const searchResults = await geo.searchPlaces({ query: '鎌倉', lat: 35.319, lon: 139.55 });
    // 同名かつ150m以内の鎌倉茶近は重複除去されて2件になること
    assert.equal(searchResults.length, 2);
    assert.equal(searchResults[0].name, '鎌倉茶近');
    assert.equal(searchResults[1].name, '海沿いカフェ');

    const pois = await geo.fetchPois({ lat: 35.3192, lon: 139.5504, radiusKm: 0.5, limit: 20 });
    // atm は除外されて鎌倉茶近のみ返ること
    assert.equal(pois.length, 1);
    assert.equal(pois[0].name, '鎌倉茶近');
    assert.equal(pois[0].category, 'gourmet');
    assert.equal(pois[0].subLabel, 'カフェ');

    // Photon 失敗時に Overpass out center フォールバックが動くこと
    const fallbackGeo = createGeoService({
      fetchImpl: async (url) => {
        if (url.startsWith('https://photon.komoot.io/')) {
          return new Response('error', { status: 502 });
        }
        return new Response(
          JSON.stringify({
            elements: [
              {
                type: 'way',
                id: 999,
                center: { lat: 35.0129, lon: 135.6777 },
                tags: { tourism: 'viewpoint', name: '渡月橋', website: 'https://example.com' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });
    const fbPois = await fallbackGeo.fetchPois({ lat: 35.0129, lon: 135.6777, radiusKm: 0.5 });
    assert.equal(fbPois.length, 1);
    assert.equal(fbPois[0].name, '渡月橋');
    assert.equal(fbPois[0].category, 'scenic');
    assert.equal(fbPois[0].url, 'https://example.com');

    // AppServer の /api/geo/search および /api/geo/pois 疎通
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'andiamo-geo-test-'));
    tempDirs.push(tmpDir);
    const appServer = createAppServer({
      configPath: path.join(tmpDir, 'sync.json'),
      geoService: geo,
    });
    serversToClose.push(appServer);
    const appOrigin = await listen(appServer);

    const apiSearch = await (await fetch(`${appOrigin}/api/geo/search?q=鎌倉`)).json();
    assert.equal(apiSearch.results.length, 2);

    const apiPois = await (
      await fetch(`${appOrigin}/api/geo/pois?lat=35.3192&lon=139.5504&radius=0.5&limit=20`)
    ).json();
    assert.equal(apiPois.pois.length, 1);
  });

  it('GeoService が 4 分割取得とカテゴリ連動フィルタを行う', async () => {
    const calledUrls = [];
    const gridGeo = createGeoService({
      batchDelayMs: 0,
      fetchImpl: async (url) => {
        calledUrls.push(url);
        const u = new URL(url);
        const lat = Number.parseFloat(u.searchParams.get('lat') || '0');
        const lon = Number.parseFloat(u.searchParams.get('lon') || '0');
        const isNorth = lat > 35.319;
        const isEast = lon > 139.55;
        const suffix = `${isNorth ? 'N' : 'S'}${isEast ? 'E' : 'W'}`;
        return new Response(
          JSON.stringify({
            features: [
              {
                geometry: { coordinates: [lon, lat] },
                properties: {
                  osm_type: 'N',
                  osm_id: suffix,
                  osm_key: 'amenity',
                  osm_value: 'cafe',
                  name: `カフェ${suffix}`,
                },
              },
              {
                geometry: { coordinates: [139.55, 35.319] },
                properties: {
                  osm_type: 'N',
                  osm_id: 'shared',
                  osm_key: 'amenity',
                  osm_value: 'restaurant',
                  name: '共通レストラン',
                },
              },
              {
                geometry: { coordinates: [lon + 0.0001, lat + 0.0001] },
                properties: {
                  osm_type: 'N',
                  osm_id: `hotel_${suffix}`,
                  osm_key: 'tourism',
                  osm_value: 'hotel',
                  name: `ホテル${suffix}`,
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const bounds = { south: 35.312, west: 139.54, north: 35.326, east: 139.56 };
    const gridPois = await gridGeo.fetchPois({
      lat: 35.319,
      lon: 139.55,
      radiusKm: 0.8,
      limit: 50,
      bounds,
      category: 'gourmet',
      grid: true,
    });

    // 4ブロック分（4回）のリクエストが行われ、gourmet 用 osm_tag が含まれること
    assert.equal(calledUrls.length, 4);
    for (const u of calledUrls) {
      const tags = new URL(u).searchParams.getAll('osm_tag');
      assert.equal(tags.includes('amenity:cafe'), true);
      assert.equal(tags.includes('amenity:restaurant'), true);
      assert.equal(tags.includes('tourism'), false);
    }

    // 4ブロックのカフェ + 重複除去された共通レストラン1件 = 5件（hotel は除外）
    assert.equal(gridPois.length, 5);
    assert.equal(gridPois.every((p) => p.category === 'gourmet'), true);

    // AppServer の /api/geo/pois?grid=1&category=gourmet 疎通
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'andiamo-grid-test-'));
    tempDirs.push(tmpDir);
    const appServer = createAppServer({
      configPath: path.join(tmpDir, 'sync.json'),
      geoService: gridGeo,
    });
    serversToClose.push(appServer);
    const appOrigin = await listen(appServer);

    const apiGridRes = await (
      await fetch(
        `${appOrigin}/api/geo/pois?lat=35.319&lon=139.55&radius=0.8&limit=50&grid=1&category=gourmet&south=35.312&west=139.54&north=35.326&east=139.56`,
      )
    ).json();
    assert.equal(apiGridRes.pois.length, 5);
  });

  it('コミュニティ独自 URL (/c/<slug>) にアクセスした際に SPA フォールバックで index.html を返す', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'andiamo-spa-test-'));
    tempDirs.push(tmpDir);
    const distDir = path.join(tmpDir, 'dist');
    await fs.mkdir(distDir, { recursive: true });
    await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><html><body>ANDIAMO_SPA</body></html>');

    const appServer = createAppServer({
      configPath: path.join(tmpDir, 'sync.json'),
      distDir,
    });
    serversToClose.push(appServer);
    const appOrigin = await listen(appServer);

    const res = await fetch(`${appOrigin}/c/k8m2p9x4a7b3`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
    const html = await res.text();
    assert.equal(html.includes('ANDIAMO_SPA'), true);
  });

  it('Google マップ短縮 URL 展開 API が許可ドメインのみ展開し、不正 URL を拒否する', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'andiamo-gmaps-test-'));
    tempDirs.push(tmpDir);

    const gmapsGeo = createGeoService({
      fetchImpl: async (url) => {
        if (String(url).startsWith('https://maps.app.goo.gl/')) {
          return {
            ok: true,
            status: 200,
            url: 'https://www.google.com/maps/place/%E6%9D%B1%E4%BA%AC%E9%A7%85/@35.681236,139.767125,17z',
            body: { cancel: async () => {} },
          };
        }
        throw new Error(`unexpected fetch: ${url}`);
      },
    });

    const appServer = createAppServer({
      configPath: path.join(tmpDir, 'sync.json'),
      geoService: gmapsGeo,
    });
    serversToClose.push(appServer);
    const appOrigin = await listen(appServer);

    const okRes = await fetch(
      `${appOrigin}/api/geo/resolve-gmaps?url=${encodeURIComponent('https://maps.app.goo.gl/test123')}`,
    );
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.match(okJson.expandedUrl, /35\.681236,139\.767125/);

    const badLocalRes = await fetch(
      `${appOrigin}/api/geo/resolve-gmaps?url=${encodeURIComponent('http://127.0.0.1:4174/api/sync/status')}`,
    );
    assert.equal(badLocalRes.status, 400);

    const badHostRes = await fetch(
      `${appOrigin}/api/geo/resolve-gmaps?url=${encodeURIComponent('https://example.com/maps')}`,
    );
    assert.equal(badHostRes.status, 400);
  });

  it('GitHub Pages からの CORS と任意アクセスキー認証が正しく機能する', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'andiamo-cors-test-'));
    tempDirs.push(tmpDir);

    const appServer = createAppServer({
      configPath: path.join(tmpDir, 'sync.json'),
      accessKey: 'secret-pass-123',
    });
    serversToClose.push(appServer);
    const appOrigin = await listen(appServer);

    // プリフライト OPTIONS は認証前でも許可オリジンなら 204 を返す
    const preflightOk = await fetch(`${appOrigin}/api/sync/status`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://ashtmz.github.io' },
    });
    assert.equal(preflightOk.status, 204);
    assert.equal(preflightOk.headers.get('access-control-allow-origin'), 'https://ashtmz.github.io');
    assert.match(preflightOk.headers.get('access-control-allow-headers') || '', /Authorization/i);

    // 未許可オリジンには Access-Control-Allow-Origin を返さない
    const preflightDenied = await fetch(`${appOrigin}/api/sync/status`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(preflightDenied.status, 204);
    assert.equal(preflightDenied.headers.get('access-control-allow-origin'), null);

    // アクセスキーなし・不一致は 401
    const noAuthRes = await fetch(`${appOrigin}/api/sync/status`, {
      headers: { Origin: 'https://ashtmz.github.io' },
    });
    assert.equal(noAuthRes.status, 401);

    const wrongAuthRes = await fetch(`${appOrigin}/api/sync/status`, {
      headers: {
        Origin: 'https://ashtmz.github.io',
        Authorization: 'Bearer wrong-key',
      },
    });
    assert.equal(wrongAuthRes.status, 401);

    // 正しい Bearer キーで 200 かつ CORS ヘッダー付きで返る
    const okRes = await fetch(`${appOrigin}/api/sync/status`, {
      headers: {
        Origin: 'https://ashtmz.github.io',
        Authorization: 'Bearer secret-pass-123',
      },
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('access-control-allow-origin'), 'https://ashtmz.github.io');
  });
});
