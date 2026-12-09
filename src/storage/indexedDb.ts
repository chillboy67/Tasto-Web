import type { ScoreModel } from '@/score';
import type { PracticeHand, PracticeMode } from '@/practice';
import type { ScoreGrade, TimingTolerance } from '@/practice/scoring';

export const IDB_NAME = 'piano-simulator-db';
export const IDB_VERSION = 2;
export const PRACTICE_HISTORY_STORE = 'practice_records';
export const IMPORTED_SCORES_STORE = 'imported_scores';
export const SCORE_CACHE_STORE = 'score_cache';
export const CATALOG_CACHE_STORE = 'catalog_cache';

export interface PracticeSessionRecord {
  id: string;
  recordedAt: string;
  songId: string;
  songTitle: string;
  clipId: string | null;
  rangeLabel: string;
  mode: PracticeMode;
  hand: PracticeHand;
  tempoScale: number;
  latencyCalibrationMs: number;
  tolerance: TimingTolerance;
  expectedCount: number;
  matchedCount: number;
  perfectCount: number;
  goodCount: number;
  lateOrEarlyCount: number;
  missedCount: number;
  extraNoteCount: number;
  maxCombo: number;
  pitchAccuracy: number;
  timingAccuracy: number | null;
  holdAccuracy: number | null;
  avgTimingOffsetMs: number | null;
  totalScore: number;
  grade: ScoreGrade;
  completed: boolean;
}

export interface ImportedScoreRecord {
  id: string;
  importedAt: string;
  fileName: string;
  format: 'midi' | 'musicxml';
  score: ScoreModel;
  warnings: string[];
}

export interface LocalDataStore {
  savePracticeRecord(record: PracticeSessionRecord): Promise<void>;
  listPracticeRecords(songId?: string): Promise<PracticeSessionRecord[]>;
  deletePracticeRecord(id: string): Promise<void>;
  clearPracticeRecords(): Promise<void>;
  saveImportedScore(record: ImportedScoreRecord): Promise<void>;
  listImportedScores(): Promise<ImportedScoreRecord[]>;
  deleteImportedScore(id: string): Promise<void>;
  clearImportedScores(): Promise<void>;
}

/** 内存实现：供无 IndexedDB 环境（SSR/隐私受限/单元测试）使用。 */
export class MemoryLocalDataStore implements LocalDataStore {
  private readonly records = new Map<string, PracticeSessionRecord>();
  private readonly imports = new Map<string, ImportedScoreRecord>();

  async savePracticeRecord(record: PracticeSessionRecord): Promise<void> {
    this.records.set(record.id, structuredClone(record));
  }

  async listPracticeRecords(songId?: string): Promise<PracticeSessionRecord[]> {
    const all = [...this.records.values()];
    const filtered = songId ? all.filter(item => item.songId === songId) : all;
    return filtered.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }

  async deletePracticeRecord(id: string): Promise<void> {
    this.records.delete(id);
  }

  async clearPracticeRecords(): Promise<void> {
    this.records.clear();
  }

  async saveImportedScore(record: ImportedScoreRecord): Promise<void> {
    this.imports.set(record.id, structuredClone(record));
  }

  async listImportedScores(): Promise<ImportedScoreRecord[]> {
    return [...this.imports.values()].sort((a, b) => b.importedAt.localeCompare(a.importedAt));
  }

  async deleteImportedScore(id: string): Promise<void> {
    this.imports.delete(id);
  }

  async clearImportedScores(): Promise<void> {
    this.imports.clear();
  }
}

export function openLocalDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PRACTICE_HISTORY_STORE)) {
        const store = db.createObjectStore(PRACTICE_HISTORY_STORE, { keyPath: 'id' });
        store.createIndex('songId', 'songId', { unique: false });
        store.createIndex('recordedAt', 'recordedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(IMPORTED_SCORES_STORE)) {
        const store = db.createObjectStore(IMPORTED_SCORES_STORE, { keyPath: 'id' });
        store.createIndex('importedAt', 'importedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(SCORE_CACHE_STORE)) {
        db.createObjectStore(SCORE_CACHE_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(CATALOG_CACHE_STORE)) {
        db.createObjectStore(CATALOG_CACHE_STORE, { keyPath: 'baseUrl' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('无法打开本机 IndexedDB 数据库'));
  });
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openLocalDatabase().then(
    db =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const request = executor(store);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('本机数据库读写失败'));
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
      }),
  );
}

export class IndexedDbLocalDataStore implements LocalDataStore {
  private readonly fallback = new MemoryLocalDataStore();

  private hasIndexedDb(): boolean {
    return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
  }

  async savePracticeRecord(record: PracticeSessionRecord): Promise<void> {
    if (!this.hasIndexedDb()) return this.fallback.savePracticeRecord(record);
    try {
      await runTx(PRACTICE_HISTORY_STORE, 'readwrite', store => store.put(record));
    } catch {
      await this.fallback.savePracticeRecord(record);
    }
  }

  async listPracticeRecords(songId?: string): Promise<PracticeSessionRecord[]> {
    if (!this.hasIndexedDb()) return this.fallback.listPracticeRecords(songId);
    try {
      const all = await runTx<PracticeSessionRecord[]>(PRACTICE_HISTORY_STORE, 'readonly', store => store.getAll());
      const filtered = songId ? all.filter(item => item.songId === songId) : all;
      return filtered.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
    } catch {
      return this.fallback.listPracticeRecords(songId);
    }
  }

  async deletePracticeRecord(id: string): Promise<void> {
    if (!this.hasIndexedDb()) return this.fallback.deletePracticeRecord(id);
    try {
      await runTx(PRACTICE_HISTORY_STORE, 'readwrite', store => store.delete(id));
    } catch {
      await this.fallback.deletePracticeRecord(id);
    }
  }

  async clearPracticeRecords(): Promise<void> {
    if (!this.hasIndexedDb()) return this.fallback.clearPracticeRecords();
    try {
      await runTx(PRACTICE_HISTORY_STORE, 'readwrite', store => store.clear());
    } catch {
      await this.fallback.clearPracticeRecords();
    }
  }

  async saveImportedScore(record: ImportedScoreRecord): Promise<void> {
    if (!this.hasIndexedDb()) return this.fallback.saveImportedScore(record);
    try {
      await runTx(IMPORTED_SCORES_STORE, 'readwrite', store => store.put(record));
    } catch {
      await this.fallback.saveImportedScore(record);
    }
  }

  async listImportedScores(): Promise<ImportedScoreRecord[]> {
    if (!this.hasIndexedDb()) return this.fallback.listImportedScores();
    try {
      const all = await runTx<ImportedScoreRecord[]>(IMPORTED_SCORES_STORE, 'readonly', store => store.getAll());
      return all.sort((a, b) => b.importedAt.localeCompare(a.importedAt));
    } catch {
      return this.fallback.listImportedScores();
    }
  }

  async deleteImportedScore(id: string): Promise<void> {
    if (!this.hasIndexedDb()) return this.fallback.deleteImportedScore(id);
    try {
      await runTx(IMPORTED_SCORES_STORE, 'readwrite', store => store.delete(id));
    } catch {
      await this.fallback.deleteImportedScore(id);
    }
  }

  async clearImportedScores(): Promise<void> {
    if (!this.hasIndexedDb()) return this.fallback.clearImportedScores();
    try {
      await runTx(IMPORTED_SCORES_STORE, 'readwrite', store => store.clear());
    } catch {
      await this.fallback.clearImportedScores();
    }
  }
}

export const localDataStore: LocalDataStore = new IndexedDbLocalDataStore();
