const TOKEN_PATTERN = /^cs1_[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{43}$/;

const STATUS_MESSAGES = {
  400: 'リクエストの形式またはパスが不正です。',
  401: '接続キーが無効・取り消し済み、または有効期限切れです。',
  403: '権限が不足しているか、書き込みが許可されていません。',
  404: '対象のファイルまたは外部ソフト連携の設定が見つかりません。',
  405: 'Creator Spot 側が読み取り専用のため保存できません。接続キーの「WebDAV 書き込み」権限と、許可フォルダ側の「外部からの書き込みを許可」の両方がオンか確認してください。',
  409: '保存先の状態が競合しました。',
  413: '画像サイズが大きすぎるためプレビューを作成できませんでした。',
  423: '対象ファイルが他の操作でロックされています。',
  429: 'アクセス回数の上限に達しました。しばらく待ってから再試行してください。',
  503: 'Creator Spot の保存先ディスクまたは変換機能が利用できません。',
  507: 'Creator Spot 側のディスク空き容量が不足しています。',
};

export function normalizeBaseUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('接続先URLを入力してください。');
  }
  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error('接続先URLの形式が正しくありません。');
  }

  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback))
  ) {
    throw new Error('接続先URLは HTTPS、またはローカル環境の http://127.0.0.1 / localhost を指定してください。');
  }

  if (url.pathname === '' || url.pathname === '/') {
    url.pathname = '/api/v1/';
  } else if (/^\/api\/v1\/?$/.test(url.pathname)) {
    url.pathname = '/api/v1/';
  } else {
    throw new Error('接続先URLのパスは末尾が /api/v1 になるように指定してください。');
  }

  return url;
}

export function validateToken(token) {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token.trim())) {
    throw new Error('接続キー（cs1_...）の形式が正しくありません。');
  }
  return token.trim();
}

export function buildTokenHint(token) {
  if (typeof token !== 'string' || token.length < 8) return '';
  return `${token.slice(0, 8)}...`;
}

export function validateApiPath(apiPath) {
  if (typeof apiPath !== 'string' || !apiPath.startsWith('/')) {
    throw new Error('パスは / で始めてください。');
  }
  if (apiPath.includes('\\') || /[\x00-\x1f\x7f]/.test(apiPath)) {
    throw new Error('パスに使用できない文字が含まれています。');
  }
  const segments = apiPath.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || seg.startsWith('.')) {
      throw new Error('不正なパスセグメントが含まれています。');
    }
  }
  return '/' + segments.join('/');
}

export function validateSafeRelativePath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath || relativePath.startsWith('/')) {
    throw new Error('相対パスが不正です。');
  }
  if (relativePath.includes('\\') || /[\x00-\x1f\x7f]/.test(relativePath)) {
    throw new Error('相対パスに使用できない文字が含まれています。');
  }
  const segments = relativePath.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..' || seg.startsWith('.'))) {
    throw new Error('相対パスに不正なセグメントが含まれています。');
  }
  return segments;
}

function createSpotError(status, retryAfter = null, fallbackMessage = null) {
  const message =
    STATUS_MESSAGES[status] ||
    fallbackMessage ||
    `Creator Spot API からエラー応答（HTTP ${status}）が返されました。`;
  const error = new Error(message);
  error.status = status;
  if (retryAfter) {
    error.retryAfter = retryAfter;
  }
  return error;
}

export function createCreatorSpotClient({ baseUrl, token, timeoutMs = 30000 } = {}) {
  const base = normalizeBaseUrl(baseUrl);
  const validatedToken = validateToken(token);

  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300000) {
    throw new Error('timeoutMs は 1〜300000 の整数で指定してください。');
  }

  async function apiRequest(endpoint, { method = 'GET', params = {}, headers = {}, body } = {}) {
    const url = new URL(endpoint, base);
    for (const [name, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(name, String(value));
      }
    }
    const response = await fetch(url, {
      method,
      headers: {
        ...headers,
        Authorization: 'Bearer ' + validatedToken,
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response;
  }

  function buildDavUrl(relativePath, { trailingSlash = false } = {}) {
    const segments = validateSafeRelativePath(relativePath);
    const encoded = segments.map((s) => encodeURIComponent(s)).join('/');
    return new URL('dav/' + encoded + (trailingSlash ? '/' : ''), base);
  }

  async function davRequest(relativePath, { method, headers = {}, body, trailingSlash = false } = {}) {
    const url = buildDavUrl(relativePath, { trailingSlash });
    return fetch(url, {
      method,
      headers: {
        ...headers,
        Authorization: 'Bearer ' + validatedToken,
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  async function expectOk(response) {
    if (!response.ok) {
      const retryAfter = response.headers.get('retry-after');
      await response.body?.cancel();
      throw createSpotError(response.status, retryAfter);
    }
    return response;
  }

  return Object.freeze({
    baseUrl: base.href.replace(/\/$/, ''),

    async info() {
      const res = await expectOk(await apiRequest('info'));
      return res.json();
    },

    async list({ path = '/', offset, limit, sort, order, q, only } = {}) {
      const safePath = validateApiPath(path);
      const res = await expectOk(
        await apiRequest('files', {
          params: { path: safePath, offset, limit, sort, order, q, only },
        }),
      );
      return res.json();
    },

    async getFile(path) {
      const safePath = validateApiPath(path);
      return expectOk(await apiRequest('file', { params: { path: safePath } }));
    },

    async getPreview(path, size = 1024) {
      const safePath = validateApiPath(path);
      return expectOk(await apiRequest('preview', { params: { path: safePath, size } }));
    },

    async ping() {
      const res = await expectOk(await apiRequest('ping'));
      return res.json();
    },

    async davCapabilities() {
      const url = new URL('dav/', base);
      const res = await fetch(url, {
        method: 'OPTIONS',
        headers: {
          Authorization: 'Bearer ' + validatedToken,
        },
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 403 || res.status === 404 || res.status === 405) {
        await res.body?.cancel();
        return { writable: false, allow: '', dav: '' };
      }
      if (!res.ok) {
        const retryAfter = res.headers.get('retry-after');
        await res.body?.cancel();
        throw createSpotError(res.status, retryAfter);
      }
      const allow = res.headers.get('allow') || '';
      const dav = res.headers.get('dav') || '';
      await res.body?.cancel();
      const allowMethods = allow
        .split(',')
        .map((m) => m.trim().toUpperCase())
        .filter(Boolean);
      const davTokens = dav
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const writable = allowMethods.includes('PUT') || davTokens.includes('2');
      return { writable, allow, dav };
    },

    async ensureDir(dirName) {
      const res = await davRequest(dirName, { method: 'MKCOL', trailingSlash: true });
      if (res.status === 201 || res.status === 405 || res.status === 200 || res.status === 204) {
        await res.body?.cancel();
        return;
      }
      const retryAfter = res.headers.get('retry-after');
      await res.body?.cancel();
      throw createSpotError(res.status, retryAfter);
    },

    async putFile(relativePath, body, contentType = 'application/octet-stream') {
      const res = await davRequest(relativePath, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body,
      });
      if (res.status === 200 || res.status === 201 || res.status === 204) {
        await res.body?.cancel();
        return;
      }
      const retryAfter = res.headers.get('retry-after');
      await res.body?.cancel();
      throw createSpotError(res.status, retryAfter);
    },

    async deleteFile(relativePath) {
      const res = await davRequest(relativePath, { method: 'DELETE' });
      if (res.status === 200 || res.status === 204 || res.status === 404) {
        await res.body?.cancel();
        return;
      }
      const retryAfter = res.headers.get('retry-after');
      await res.body?.cancel();
      throw createSpotError(res.status, retryAfter);
    },

    async readDataJson() {
      const res = await apiRequest('file', { params: { path: '/andiamo-data.json' } });
      if (res.status === 404) {
        await res.body?.cancel();
        return null;
      }
      if (!res.ok) {
        const retryAfter = res.headers.get('retry-after');
        await res.body?.cancel();
        throw createSpotError(res.status, retryAfter);
      }
      return res.json();
    },

    async writeDataJson(data) {
      const payload = JSON.stringify(data, null, 2);
      await this.putFile('andiamo-data.json', payload, 'application/json; charset=utf-8');
    },

    async uploadPhoto(filename, buffer, contentType = 'image/jpeg') {
      validateSafeRelativePath(filename);
      if (filename.includes('/')) {
        throw new Error('写真ファイル名にスラッシュは含められません。');
      }
      await this.ensureDir('photos');
      await this.putFile(`photos/${filename}`, buffer, contentType);
      return `/photos/${filename}`;
    },

    async deletePhoto(filename) {
      validateSafeRelativePath(filename);
      if (filename.includes('/')) {
        throw new Error('写真ファイル名にスラッシュは含められません。');
      }
      await this.deleteFile(`photos/${filename}`);
    },
  });
}
