/**
 * 谱面与曲库清单的本地缓存（IndexedDB，受限环境回退到内存）。
 * 记录基准地址、谱面版本与内容 SHA-256，用于离线复用与完整性校验。
 */

import {
  CATALOG_CACHE_STORE,
  SCORE_CACHE_STORE,
  openLocalDatabase,
} from './indexedDb';

export interface CachedScoreRecord {
  id: string;
  baseUrl: string;
  scoreVersion: string;
  sha256: string;
  bytes: number;
  fetchedAt: string;
  body: string;
}

export interface CachedCatalogRecord {
  id: 'catalog';
  baseUrl: string;
  catalogVersion: string;
  fetchedAt: string;
  payload: unknown;
}

const memoryScores = new Map<string, CachedScoreRecord>();
const memoryCatalog = new Map<string, CachedCatalogRecord>();

function hasIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function runStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openLocalDatabase().then(
    db =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const request = executor(tx.objectStore(storeName));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('本机谱面缓存读写失败'));
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
      }),
  );
}

export async function readCachedScore(id: string): Promise<CachedScoreRecord | null> {
  if (!hasIndexedDb()) return memoryScores.get(id) ?? null;
  try {
    const record = await runStore<CachedScoreRecord | undefined>(SCORE_CACHE_STORE, 'readonly', store =>
      store.get(id),
    );
    return record ?? null;
  } catch {
    return memoryScores.get(id) ?? null;
  }
}

export async function writeCachedScore(record: CachedScoreRecord): Promise<void> {
  memoryScores.set(record.id, record);
  if (!hasIndexedDb()) return;
  try {
    await runStore(SCORE_CACHE_STORE, 'readwrite', store => store.put(record));
  } catch {
    /* 写入失败时保留内存缓存，不影响本次播放 */
  }
}

export async function readCachedCatalog(baseUrl: string): Promise<CachedCatalogRecord | null> {
  if (!hasIndexedDb()) {
    const record = memoryCatalog.get(baseUrl);
    return record ?? null;
  }
  try {
    const record = await runStore<CachedCatalogRecord | undefined>(CATALOG_CACHE_STORE, 'readonly', store =>
      store.get(baseUrl),
    );
    return record ?? null;
  } catch {
    return memoryCatalog.get(baseUrl) ?? null;
  }
}

export async function writeCachedCatalog(record: CachedCatalogRecord): Promise<void> {
  memoryCatalog.set(record.baseUrl, record);
  if (!hasIndexedDb()) return;
  try {
    await runStore(CATALOG_CACHE_STORE, 'readwrite', store => store.put(record));
  } catch {
    /* 缓存清单失败不影响本次会话 */
  }
}

/** 清空本机缓存的谱面与曲库清单（练习记录与导入谱不受影响）。 */
export async function clearScoreCache(): Promise<void> {
  memoryScores.clear();
  memoryCatalog.clear();
  if (!hasIndexedDb()) return;
  try {
    await Promise.all([
      runStore(SCORE_CACHE_STORE, 'readwrite', store => store.clear()),
      runStore(CATALOG_CACHE_STORE, 'readwrite', store => store.clear()),
    ]);
  } catch {
    /* 清空失败时至少已清空内存缓存 */
  }
}
