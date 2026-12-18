import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Download,
  HelpCircle,
  RefreshCw,
  Server,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { isStaticDeployment } from '../lib/constants';
import type { SyncStatus } from '../types';

interface SyncSettingsModalProps {
  syncStatus: SyncStatus | null;
  syncServerUrl: string;
  hasSyncAccessKey: boolean;
  autoSync: boolean;
  isSyncing: boolean;
  onToggleAutoSync: (enabled: boolean) => void;
  onSaveSyncServer: (serverUrl: string, accessKey: string) => Promise<void>;
  onDisconnectSyncServer: () => Promise<void>;
  onSaveConfig: (baseUrl: string, token: string) => Promise<void>;
  onDisconnect: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onExportJson: () => void;
  onImportJson: (file: File) => Promise<void>;
  onLoadSampleData: () => void;
  onClose: () => void;
}

export function SyncSettingsModal({
  syncStatus,
  syncServerUrl,
  hasSyncAccessKey,
  autoSync,
  isSyncing,
  onToggleAutoSync,
  onSaveSyncServer,
  onDisconnectSyncServer,
  onSaveConfig,
  onDisconnect,
  onSyncNow,
  onExportJson,
  onImportJson,
  onLoadSampleData,
  onClose,
}: SyncSettingsModalProps) {
  const [serverUrlInput, setServerUrlInput] = useState(syncServerUrl);
  const [serverKeyInput, setServerKeyInput] = useState('');
  const [savingServer, setSavingServer] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [showServerGuide, setShowServerGuide] = useState(false);

  const [baseUrl, setBaseUrl] = useState(syncStatus?.baseUrl || 'http://127.0.0.1:8787/api/v1');
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const expiresMs = syncStatus?.connection?.expires;
  const daysUntilExpire =
    typeof expiresMs === 'number'
      ? Math.ceil((expiresMs - Date.now()) / (1000 * 60 * 60 * 24))
      : null;

  async function handleConnectServer(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    setSavingServer(true);
    try {
      await onSaveSyncServer(serverUrlInput, serverKeyInput);
      setServerKeyInput('');
    } catch (err) {
      setServerError(err instanceof Error ? err.message : '同期サーバーへの接続に失敗しました。');
    } finally {
      setSavingServer(false);
    }
  }

  async function handleDisconnectServer() {
    setServerError(null);
    setSavingServer(true);
    try {
      await onDisconnectSyncServer();
      setServerUrlInput('');
      setServerKeyInput('');
    } catch (err) {
      setServerError(err instanceof Error ? err.message : '同期サーバーの解除に失敗しました。');
    } finally {
      setSavingServer(false);
    }
  }

  async function handleConnect(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await onSaveConfig(baseUrl, token);
      setToken('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '接続設定の保存に失敗しました。');
    } finally {
      setSaving(false);
    }
  }

  async function handleDisconnect() {
    setError(null);
    setSaving(true);
    try {
      await onDisconnect();
    } catch (err) {
      setError(err instanceof Error ? err.message : '切断に失敗しました。');
    } finally {
      setSaving(false);
    }
  }

  const isStatic = Boolean(syncStatus?.staticMode);
  const showServerSection = isStatic || Boolean(syncServerUrl) || isStaticDeployment();

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>
            {isStatic && !syncServerUrl ? 'データ管理・サーバー接続' : 'Creator Spot 連携・データ管理'}
          </h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="閉じる">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {showServerSection && (
            <div className="section-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 className="section-title">
                  <Server size={16} />
                  同期サーバー接続（Web から自宅サーバーへ保存）
                </h3>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowServerGuide((prev) => !prev)}
                >
                  <HelpCircle size={14} />
                  公開手順
                </button>
              </div>

              {showServerGuide && (
                <div className="alert-banner info" style={{ lineHeight: 1.6 }}>
                  <strong>GitHub Pages から自宅の Creator Spot へ保存するには：</strong>
                  <ol style={{ margin: '6px 0 0 18px', padding: 0 }}>
                    <li>
                      自宅 PC でアクセスキー付きで Andiamo サーバーを起動します：
                      <br />
                      <code>ANDIAMO_ACCESS_KEY=任意のパスワード npm start</code>
                    </li>
                    <li>
                      Tailscale Serve などでそのポート（<code>4174</code>）を HTTPS 公開し、表示された URL（例：
                      <code>https://pc名.ネットワーク名.ts.net</code>）とアクセスキーを下に設定します。
                    </li>
                    <li>
                      ※ HTTPS の Web ページから接続するため、接続先 URL も <code>https://</code> を使用してください。
                    </li>
                  </ol>
                </div>
              )}

              {syncServerUrl ? (
                <div className="alert-banner success" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                      同期サーバー指定中
                    </div>
                    <code style={{ fontSize: '0.78rem', wordBreak: 'break-all' }}>
                      {syncServerUrl}
                    </code>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={handleDisconnectServer}
                    disabled={savingServer}
                  >
                    サーバー接続を解除
                  </button>
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                  現在はブラウザ内（IndexedDB）のみに保存されています。下の欄に自宅などで稼働中の Andiamo サーバー URL を接続すると、Web 版からも Creator Spot へ直接保存・写真同期ができます。
                </p>
              )}

              {serverError && <div className="alert-banner error">{serverError}</div>}

              <form
                onSubmit={handleConnectServer}
                style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 2 }}
              >
                <div className="form-field">
                  <label className="form-label" htmlFor="sync-server-url">
                    Andiamo 同期サーバー URL
                  </label>
                  <input
                    id="sync-server-url"
                    className="field-input"
                    value={serverUrlInput}
                    onChange={(e) => setServerUrlInput(e.target.value)}
                    placeholder="https://pc名.ネットワーク名.ts.net"
                  />
                </div>
                <div className="form-field">
                  <label className="form-label" htmlFor="sync-server-key">
                    サーバーアクセスキー（設定している場合）
                  </label>
                  <input
                    id="sync-server-key"
                    type="password"
                    className="field-input"
                    value={serverKeyInput}
                    onChange={(e) => setServerKeyInput(e.target.value)}
                    placeholder={
                      hasSyncAccessKey ? '設定済み（変更する場合のみ入力）' : 'ANDIAMO_ACCESS_KEY の値'
                    }
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={savingServer}>
                    {savingServer ? '接続確認中...' : '同期サーバーに接続'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Creator Spot 接続ステータス */}
          {!isStatic && (
            <div className="section-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 className="section-title">
                  <Cloud size={16} />
                  Creator Spot クラウド同期
                </h3>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowGuide((prev) => !prev)}
                >
                  <HelpCircle size={14} />
                  設定手順
                </button>
              </div>

              {showGuide && (
              <div className="alert-banner info" style={{ lineHeight: 1.6 }}>
                <strong>Creator Spot 側の準備手順：</strong>
                <ol style={{ margin: '6px 0 0 18px', padding: 0 }}>
                  <li>Creator Spot を開き、管理者アカウントでログインします。</li>
                  <li>Andiamo 用の空フォルダ（例：<code>andiamo</code>）を用意し、書き込み可の共有フォルダへ配置します。</li>
                  <li>「設定 → 外部ソフト連携」でそのフォルダを許可し、<strong>外部からの書き込みを許可</strong>をオンにします。</li>
                  <li>
                    接続キーを発行する際、権限で <code>files:list</code>・<code>files:read</code>・
                    <code>images:preview</code>・<code>dav:read</code>・<code>dav:write</code> を選択します。
                  </li>
                  <li>表示された API の接続先 URL と接続キー（<code>cs1_...</code>）を下に貼り付けます。</li>
                </ol>
              </div>
            )}

            {syncStatus?.connected ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="alert-banner success">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                    <CheckCircle2 size={15} />
                    接続中：{syncStatus.connection?.label || syncStatus.connection?.name || 'Creator Spot'}
                  </div>
                  <div style={{ fontSize: '0.8rem', marginTop: 4 }}>
                    接続先: <code>{syncStatus.baseUrl}</code>（キー: {syncStatus.tokenHint}）
                    <br />
                    同期モード:{' '}
                    <strong>
                      {syncStatus.canWrite ? '読み書き双方向同期（写真アップロード対応）' : '読み取り専用'}
                    </strong>
                    {typeof daysUntilExpire === 'number' && (
                      <>
                        <br />
                        キー有効期限: {new Date(expiresMs!).toLocaleDateString('ja-JP')}（あと{' '}
                        {daysUntilExpire} 日）
                      </>
                    )}
                  </div>
                </div>

                {typeof daysUntilExpire === 'number' && daysUntilExpire <= 7 && (
                  <div className="alert-banner warn">
                    接続キーの有効期限まであと {daysUntilExpire} 日です。Creator Spot 側で再発行して更新してください。
                  </div>
                )}

                {!syncStatus.canWrite && (
                  <div className="alert-banner warn">
                    {syncStatus.writeBlockedReason === 'folder_readonly' ? (
                      <>
                        接続キーには書き込み権限がありますが、Creator Spot の許可フォルダ設定で
                        <strong>「外部からの書き込みを許可」</strong>
                        がオフ（または元の共有フォルダが書き込み不可）のため、現在は読み取り専用です。Creator Spot
                        の「設定 → 外部ソフト連携」で対象フォルダの書き込みを許可してください。
                      </>
                    ) : (
                      <>
                        この接続キーには <code>dav:read</code> / <code>dav:write</code>
                        （WebDAV 書き込み）権限がないため、現在は読み取り専用です。
                      </>
                    )}
                  </div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={onSyncNow}
                    disabled={isSyncing}
                  >
                    <RefreshCw size={15} className={isSyncing ? 'spin' : ''} />
                    {isSyncing ? '同期中...' : '今すぐ同期する'}
                  </button>

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.86rem' }}>
                    <input
                      type="checkbox"
                      checked={autoSync}
                      onChange={(e) => onToggleAutoSync(e.target.checked)}
                    />
                    編集時に自動で同期する
                  </label>

                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    style={{ marginLeft: 'auto' }}
                    onClick={handleDisconnect}
                    disabled={saving}
                  >
                    接続を解除
                  </button>
                </div>
              </div>
            ) : (
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                現在はブラウザのローカルストレージ（IndexedDB）のみに保存されています。Creator Spot と連携すると、自宅の HDD や Tailscale 経由で複数端末と同期できます。
              </p>
            )}

            {syncStatus?.error && <div className="alert-banner error">{syncStatus.error}</div>}
            {error && <div className="alert-banner error">{error}</div>}

            <form
              onSubmit={handleConnect}
              style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}
            >
              <div className="form-field">
                <label className="form-label" htmlFor="sync-url">
                  Creator Spot API URL
                </label>
                <input
                  id="sync-url"
                  className="field-input"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="http://127.0.0.1:8787/api/v1 または https://pc名.ネットワーク名.ts.net/api/v1"
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="sync-token">
                  接続キー（cs1_...）
                </label>
                <input
                  id="sync-token"
                  type="password"
                  className="field-input"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={
                    syncStatus?.configured
                      ? `設定済み (${syncStatus.tokenHint}) — 変更する場合のみ入力`
                      : 'cs1_...'
                  }
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-secondary" disabled={saving}>
                  {saving ? '接続テスト中...' : '接続テストして保存'}
                </button>
              </div>
            </form>
            </div>
          )}

          {/* ローカルデータ管理 */}
          <div className="section-card">
            <h3 className="section-title">ローカルデータ管理（バックアップ・お試し）</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onExportJson}>
                <Download size={14} />
                JSON 書き出し
              </button>

              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) await onImportJson(file);
                }}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => importInputRef.current?.click()}
              >
                <Upload size={14} />
                JSON 読み込み（統合）
              </button>

              <button type="button" className="btn btn-secondary btn-sm" onClick={onLoadSampleData}>
                <Sparkles size={14} />
                サンプルスポットを追加
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
