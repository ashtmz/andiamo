import type { AndiamoData } from '../types';
import { createDefaultCommunity, createId, ensureCommunities } from './constants';

const DB_NAME = 'andiamo-db';
const DB_VERSION = 1;
const META_STORE = 'meta';
const PHOTOS_STORE = 'photos';
const DATA_KEY = 'data';

export interface StoredLocalPhoto {
  id: string;
  filename: string;
  blob: Blob;
  mimeType: string;
  createdAt: string;
}

export function createEmptyData(): AndiamoData {
  return {
    version: 1,
    updatedAt: new Date(0).toISOString(),
    communities: [createDefaultCommunity()],
    spots: [],
  };
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE);
      }
      if (!db.objectStoreNames.contains(PHOTOS_STORE)) {
        db.createObjectStore(PHOTOS_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('ローカルデータベースを開けませんでした。'));
  });
}

export async function loadLocalData(): Promise<AndiamoData> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readonly');
    const store = tx.objectStore(META_STORE);
    const req = store.get(DATA_KEY);
    req.onsuccess = () => {
      const val = req.result as AndiamoData | undefined;
      if (val && Array.isArray(val.spots)) {
        resolve({
          ...val,
          communities: ensureCommunities(val.communities),
        });
      } else {
        resolve(createEmptyData());
      }
    };
    req.onerror = () => reject(req.error || new Error('データの読み込みに失敗しました。'));
    tx.oncomplete = () => db.close();
  });
}

export async function saveLocalData(data: AndiamoData): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META_STORE, 'readwrite');
    const store = tx.objectStore(META_STORE);
    const req = store.put(data, DATA_KEY);
    req.onerror = () => reject(req.error || new Error('データの保存に失敗しました。'));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error || new Error('データの保存に失敗しました。'));
  });
}

export async function saveLocalPhoto(entry: StoredLocalPhoto): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readwrite');
    const store = tx.objectStore(PHOTOS_STORE);
    store.put(entry);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error || new Error('写真のローカル保存に失敗しました。'));
  });
}

export async function getLocalPhoto(id: string): Promise<StoredLocalPhoto | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readonly');
    const store = tx.objectStore(PHOTOS_STORE);
    const req = store.get(id);
    req.onsuccess = () => resolve((req.result as StoredLocalPhoto | undefined) || null);
    req.onerror = () => reject(req.error || new Error('写真の読み込みに失敗しました。'));
    tx.oncomplete = () => db.close();
  });
}

export async function deleteLocalPhoto(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTOS_STORE, 'readwrite');
    const store = tx.objectStore(PHOTOS_STORE);
    store.delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error || new Error('写真の削除に失敗しました。'));
  });
}

export async function cloneLocalPhotoBlob(sourceLocalKey: string): Promise<string | undefined> {
  const record = await getLocalPhoto(sourceLocalKey);
  if (!record) return undefined;
  const newKey = createId('photo');
  await saveLocalPhoto({
    ...record,
    id: newKey,
    createdAt: new Date().toISOString(),
  });
  return newKey;
}

export async function resizeImageFile(
  file: File,
  maxEdge = 1920,
  quality = 0.85,
): Promise<{ blob: Blob; mimeType: string; filename: string }> {
  const fallback = {
    blob: file,
    mimeType: file.type || 'image/jpeg',
    filename: file.name || `photo_${Date.now()}.jpg`,
  };

  if (!file.type.startsWith('image/') || file.type === 'image/gif') {
    return fallback;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const { width, height } = bitmap;
    const longest = Math.max(width, height);

    if (longest <= maxEdge && file.size <= 1.5 * 1024 * 1024) {
      bitmap.close();
      return fallback;
    }

    const scale = longest > maxEdge ? maxEdge / longest : 1;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return fallback;
    }

    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const outputMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), outputMime, quality),
    );
    if (!blob) return fallback;

    const baseName = (file.name || 'photo').replace(/\.[^.]+$/, '');
    const ext = outputMime === 'image/png' ? '.png' : '.jpg';
    return {
      blob,
      mimeType: outputMime,
      filename: `${baseName}${ext}`,
    };
  } catch {
    return fallback;
  }
}
