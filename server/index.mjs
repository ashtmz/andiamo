import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildTokenHint,
  createCreatorSpotClient,
  normalizeBaseUrl,
  validateApiPath,
  validateToken,
} from './spotClient.mjs';
import { createGeoService } from './geoProxy.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

const MAX_JSON_BYTES = 10 * 1024 * 1024;
const MAX_PHOTO_BYTES = 25 * 1024 * 1024;

const DEFAULT_CORS_ORIGINS = [
  'https://ashtmz.github.io',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4174',
  'http://localhost:4174',
];

function parseCorsOrigins(raw) {
  if (Array.isArray(raw)) {
    return raw.map((o) => String(o).trim().replace(/\/+$/, '')).filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter(Boolean);
  }
  return DEFAULT_CORS_ORIGINS;
}

function isAccessKeyValid(provided, expected) {
  const hashProvided = crypto.createHash('sha256').update(String(provided)).digest();
  const hashExpected = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(hashProvided, hashExpected);
}

const ALLOWED_IMAGE_TYPES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/jpg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
  ['image/heic', '.heic'],
  ['image/heif', '.heif'],
]);

const STATIC_MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, status, message, extra = {}) {
  sendJson(res, status, { error: message, ...extra });
}

async function readBodyBuffer(req, maxBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error(`データサイズが上限（${Math.round(maxBytes / (1024 * 1024))}MB）を超えています。`);
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJsonBody(req, maxBytes = MAX_JSON_BYTES) {
  const buf = await readBodyBuffer(req, maxBytes);
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    const err = new Error('JSON の形式が正しくありません。');
    err.status = 400;
    throw err;
  }
}

function sanitizeFilename(rawName, contentType) {
  const mime = (contentType || '').split(';')[0].trim().toLowerCase();
  const fallbackExt = ALLOWED_IMAGE_TYPES.get(mime) || '.jpg';

  if (typeof rawName === 'string' && rawName.trim()) {
    const base = path.basename(rawName.trim()).replace(/[^A-Za-z0-9._-]/g, '_');
    if (
      base &&
      !base.startsWith('.') &&
      !base.includes('..') &&
      /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(base)
    ) {
      return base;
    }
  }
  return `photo_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${fallbackExt}`;
}

export function createAppServer({
  configPath = path.join(PROJECT_ROOT, '.andiamo-sync.json'),
  distDir = path.join(PROJECT_ROOT, 'dist'),
  geoService = createGeoService(),
  corsOrigins = process.env.ANDIAMO_CORS_ORIGINS,
  accessKey = process.env.ANDIAMO_ACCESS_KEY || '',
} = {}) {
  const allowedOrigins = parseCorsOrigins(corsOrigins);
  const expectedAccessKey = String(accessKey || '').trim();
  async function loadConfig() {
    try {
      const raw = await fs.readFile(configPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.baseUrl && parsed.token) {
        return {
          baseUrl: String(parsed.baseUrl),
          token: String(parsed.token),
          source: 'file',
        };
      }
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        // 設定ファイル破損時は環境変数にフォールバック
      }
    }

    const envUrl = process.env.SPOT_API_URL;
    const envToken = process.env.SPOT_API_TOKEN;
    if (envUrl && envToken) {
      return {
        baseUrl: envUrl,
        token: envToken,
        source: 'env',
      };
    }

    return null;
  }

  async function saveConfig({ baseUrl, token }) {
    const normalizedUrl = normalizeBaseUrl(baseUrl).href.replace(/\/$/, '');
    const validatedToken = validateToken(token);
    const payload = JSON.stringify({ baseUrl: normalizedUrl, token: validatedToken }, null, 2);
    await fs.writeFile(configPath, payload, { encoding: 'utf8', mode: 0o600 });
    await fs.chmod(configPath, 0o600);
    return { baseUrl: normalizedUrl, token: validatedToken };
  }

  async function removeConfig() {
    try {
      await fs.unlink(configPath);
    } catch (err) {
      if (err && err.code !== 'ENOENT') throw err;
    }
  }

  async function buildStatusResponse() {
    const cfg = await loadConfig();
    if (!cfg) {
      return {
        configured: false,
        connected: false,
        baseUrl: '',
        tokenHint: '',
        connection: null,
        scopes: [],
        canWrite: false,
        writeBlockedReason: null,
        error: null,
      };
    }

    try {
      const client = createCreatorSpotClient({ baseUrl: cfg.baseUrl, token: cfg.token });
      const info = await client.info();
      const scopes = Array.isArray(info?.scopes)
        ? info.scopes
        : Array.isArray(info?.connection?.scopes)
          ? info.connection.scopes
          : [];
      const hasWriteScope = scopes.includes('dav:read') && scopes.includes('dav:write');
      let davWritable = false;
      if (hasWriteScope) {
        const davCap = await client.davCapabilities();
        davWritable = davCap.writable;
      }
      const canWrite = hasWriteScope && davWritable;
      const writeBlockedReason = canWrite
        ? null
        : !hasWriteScope
          ? 'missing_scope'
          : 'folder_readonly';

      return {
        configured: true,
        connected: true,
        source: cfg.source,
        baseUrl: client.baseUrl,
        tokenHint: buildTokenHint(cfg.token),
        connection: info?.connection || null,
        limits: info?.limits || null,
        scopes,
        canWrite,
        writeBlockedReason,
        error: null,
      };
    } catch (err) {
      return {
        configured: true,
        connected: false,
        source: cfg.source,
        baseUrl: cfg.baseUrl,
        tokenHint: buildTokenHint(cfg.token),
        connection: null,
        scopes: [],
        canWrite: false,
        writeBlockedReason: null,
        error: err instanceof Error ? err.message : '接続の確認に失敗しました。',
      };
    }
  }

  async function requireClient() {
    const cfg = await loadConfig();
    if (!cfg) {
      const err = new Error('Creator Spot の接続設定がまだ登録されていません。');
      err.status = 400;
      throw err;
    }
    return createCreatorSpotClient({ baseUrl: cfg.baseUrl, token: cfg.token });
  }

  async function serveStatic(req, res, pathname) {
    try {
      await fs.access(distDir);
    } catch {
      sendJson(res, 200, {
        message: 'Andiamo API server is running. フロントエンドは開発サーバー（Vite）または npm run build 後にご利用ください。',
      });
      return;
    }

    let decodedPath;
    try {
      decodedPath = decodeURIComponent(pathname);
    } catch {
      sendError(res, 400, '不正なURLパスです。');
      return;
    }

    const relPath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
    const resolved = path.resolve(distDir, relPath);
    const normalizedDist = path.resolve(distDir);
    if (resolved !== normalizedDist && !resolved.startsWith(normalizedDist + path.sep)) {
      sendError(res, 403, 'アクセスが拒否されました。');
      return;
    }

    let targetFile = resolved;
    try {
      const stat = await fs.stat(targetFile);
      if (stat.isDirectory()) {
        targetFile = path.join(targetFile, 'index.html');
      }
      await fs.access(targetFile);
    } catch {
      targetFile = path.join(normalizedDist, 'index.html');
    }

    try {
      const ext = path.extname(targetFile).toLowerCase();
      const contentType = STATIC_MIME_TYPES[ext] || 'application/octet-stream';
      const content = await fs.readFile(targetFile);
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    } catch {
      sendError(res, 404, 'ファイルが見つかりません。');
    }
  }

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    if (!pathname.startsWith('/api/')) {
      await serveStatic(req, res, pathname);
      return;
    }

    const requestOrigin = String(req.headers.origin || '').replace(/\/+$/, '');
    if (requestOrigin) {
      if (allowedOrigins.includes('*')) {
        res.setHeader('Access-Control-Allow-Origin', '*');
      } else if (allowedOrigins.includes(requestOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', requestOrigin);
        res.setHeader('Vary', 'Origin');
      }
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Filename');
      res.setHeader('Access-Control-Max-Age', '86400');
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (expectedAccessKey) {
      const authHeader = String(req.headers.authorization || '');
      const match = /^Bearer\s+(.+)$/i.exec(authHeader);
      if (!match || !isAccessKeyValid(match[1].trim(), expectedAccessKey)) {
        sendError(res, 401, 'サーバーのアクセスキーが正しくありません。');
        return;
      }
    }

    try {
      if (pathname === '/api/sync/status' && req.method === 'GET') {
        const status = await buildStatusResponse();
        sendJson(res, 200, status);
        return;
      }

      if (pathname === '/api/sync/config' && req.method === 'POST') {
        const body = await readJsonBody(req);
        if (body && body.disconnect === true) {
          await removeConfig();
          const status = await buildStatusResponse();
          sendJson(res, 200, status);
          return;
        }

        const baseUrl = body?.baseUrl;
        const token = body?.token;
        const client = createCreatorSpotClient({ baseUrl, token });
        await client.info();
        await saveConfig({ baseUrl, token });
        const status = await buildStatusResponse();
        sendJson(res, 200, status);
        return;
      }

      if (pathname === '/api/sync/data' && req.method === 'GET') {
        const client = await requireClient();
        const data = await client.readDataJson();
        sendJson(res, 200, { exists: data !== null, data });
        return;
      }

      if (pathname === '/api/sync/data' && req.method === 'PUT') {
        const client = await requireClient();
        const data = await readJsonBody(req, MAX_JSON_BYTES);
        if (!data || typeof data !== 'object' || !Array.isArray(data.spots)) {
          sendError(res, 400, '同期データの形式が不正です。');
          return;
        }
        await client.writeDataJson(data);
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/sync/photo' && req.method === 'GET') {
        const client = await requireClient();
        const rawPath = reqUrl.searchParams.get('path');
        const safePath = validateApiPath(rawPath || '');
        const rawSize = reqUrl.searchParams.get('size');

        let upstream;
        if (rawSize) {
          const sizeNum = Number.parseInt(rawSize, 10);
          if (Number.isFinite(sizeNum) && sizeNum >= 64 && sizeNum <= 3000) {
            try {
              upstream = await client.getPreview(safePath, sizeNum);
            } catch (err) {
              const status = err && typeof err === 'object' ? err.status : 0;
              if (status === 413 || status === 404 || status === 503 || status === 400) {
                upstream = await client.getFile(safePath);
              } else {
                throw err;
              }
            }
          } else {
            upstream = await client.getFile(safePath);
          }
        } else {
          upstream = await client.getFile(safePath);
        }

        const contentType = upstream.headers.get('content-type') || 'image/jpeg';
        const arrayBuf = await upstream.arrayBuffer();
        res.writeHead(200, {
          'Content-Type': contentType,
          'Cache-Control': 'private, max-age=3600',
        });
        res.end(Buffer.from(arrayBuf));
        return;
      }

      if (pathname === '/api/sync/photos' && req.method === 'POST') {
        const client = await requireClient();
        const contentTypeHeader = req.headers['content-type'] || 'image/jpeg';
        const mime = contentTypeHeader.split(';')[0].trim().toLowerCase();
        if (!ALLOWED_IMAGE_TYPES.has(mime)) {
          sendError(res, 400, '対応していない画像形式です（JPEG / PNG / WebP / GIF / HEIC に対応）。');
          return;
        }

        const rawHeaderName = req.headers['x-filename'];
        const filename = sanitizeFilename(
          Array.isArray(rawHeaderName) ? rawHeaderName[0] : rawHeaderName,
          mime,
        );
        const buf = await readBodyBuffer(req, MAX_PHOTO_BYTES);
        if (buf.length === 0) {
          sendError(res, 400, '空の画像ファイルはアップロードできません。');
          return;
        }

        const spotPath = await client.uploadPhoto(filename, buf, mime);
        sendJson(res, 200, { filename, spotPath });
        return;
      }

      if (pathname === '/api/sync/photo' && req.method === 'DELETE') {
        const client = await requireClient();
        const filename = reqUrl.searchParams.get('filename') || '';
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(filename) || filename.includes('..')) {
          sendError(res, 400, '削除対象のファイル名が不正です。');
          return;
        }
        await client.deletePhoto(filename);
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === '/api/sync/spot-images' && req.method === 'GET') {
        const client = await requireClient();
        const rawPath = reqUrl.searchParams.get('path') || '/';
        const safePath = validateApiPath(rawPath);
        const listing = await client.list({ path: safePath, limit: 200, only: 'media' });
        const entries = Array.isArray(listing?.entries)
          ? listing.entries.filter((entry) => entry.dir || entry.kind === 'image')
          : [];
        sendJson(res, 200, {
          path: listing?.path || safePath,
          entries,
          total: listing?.total ?? entries.length,
        });
        return;
      }

      if (pathname === '/api/geo/search' && req.method === 'GET') {
        const q = reqUrl.searchParams.get('q') || '';
        const latParam = reqUrl.searchParams.get('lat');
        const lonParam = reqUrl.searchParams.get('lon');
        const lat = latParam !== null ? Number.parseFloat(latParam) : Number.NaN;
        const lon = lonParam !== null ? Number.parseFloat(lonParam) : Number.NaN;
        const results = await geoService.searchPlaces({ query: q, lat, lon });
        sendJson(res, 200, { results });
        return;
      }

      if (pathname === '/api/geo/reverse' && req.method === 'GET') {
        const lat = Number.parseFloat(reqUrl.searchParams.get('lat') || '');
        const lon = Number.parseFloat(reqUrl.searchParams.get('lon') || '');
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
          sendError(res, 400, '緯度・経度が正しくありません。');
          return;
        }
        const result = await geoService.reverseGeocode({ lat, lon });
        sendJson(res, 200, { result });
        return;
      }

      if (pathname === '/api/geo/resolve-gmaps' && req.method === 'GET') {
        const rawUrl = reqUrl.searchParams.get('url') || '';
        const result = await geoService.resolveGoogleMapsShortUrl(rawUrl);
        sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/geo/pois' && req.method === 'GET') {
        const lat = Number.parseFloat(reqUrl.searchParams.get('lat') || '');
        const lon = Number.parseFloat(reqUrl.searchParams.get('lon') || '');
        const radiusKm = Number.parseFloat(reqUrl.searchParams.get('radius') || '0.5');
        const limit = Number.parseInt(reqUrl.searchParams.get('limit') || '50', 10);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
          sendError(res, 400, '緯度・経度が正しくありません。');
          return;
        }
        const south = Number.parseFloat(reqUrl.searchParams.get('south') || '');
        const west = Number.parseFloat(reqUrl.searchParams.get('west') || '');
        const north = Number.parseFloat(reqUrl.searchParams.get('north') || '');
        const east = Number.parseFloat(reqUrl.searchParams.get('east') || '');
        const hasBounds =
          Number.isFinite(south) &&
          Number.isFinite(west) &&
          Number.isFinite(north) &&
          Number.isFinite(east);

        const rawCategory = reqUrl.searchParams.get('category') || 'all';
        const allowedCategories = new Set([
          'all',
          'gourmet',
          'scenic',
          'culture',
          'stay',
          'shopping',
          'activity',
          'other',
        ]);
        const category = allowedCategories.has(rawCategory) ? rawCategory : 'all';
        const grid = reqUrl.searchParams.get('grid') === '1';

        const pois = await geoService.fetchPois({
          lat,
          lon,
          radiusKm: Number.isFinite(radiusKm) ? radiusKm : 0.5,
          limit: Number.isFinite(limit) ? limit : 50,
          bounds: hasBounds ? { south, west, north, east } : null,
          category,
          grid,
        });
        sendJson(res, 200, { pois });
        return;
      }

      sendError(res, 404, 'API エンドポイントが見つかりません。');
    } catch (err) {
      const status = err && typeof err === 'object' && Number.isInteger(err.status) ? err.status : 500;
      const message = err instanceof Error ? err.message : 'サーバー内部エラーが発生しました。';
      const extra = err && typeof err === 'object' && err.retryAfter ? { retryAfter: err.retryAfter } : {};
      sendError(res, status, message, extra);
    }
  });

  return server;
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const port = Number.parseInt(process.env.PORT || '4174', 10);
  const host = process.env.HOST || '127.0.0.1';
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`Andiamo server listening on http://${host}:${port}`);
  });
}
