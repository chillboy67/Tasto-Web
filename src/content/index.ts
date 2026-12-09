/**
 * 曲库、片段与内容准入验证模块入口（SongRepository、ClipResolver、ContentValidation）
 *
 * 曲库分两层：
 * - 内置曲目（7 首入门曲）随包发布，完全离线可用；
 * - 云端曲库启动时只拉 catalog.json，点开曲目时才按需下载谱面，并按版本号 + SHA-256 缓存到 IndexedDB。
 */

import { parseScore, type ContentStatus, type ScoreModel } from '@/score';
import { buildCandidateLibraryEntries, type LibrarySongEntry } from './catalog';
import { BUILTIN_LIBRARY_CATALOG } from './builtinCatalog';
import { sha256Hex } from './digest';
import { getScoreBaseUrl, resolveScoreAssetUrl } from './scoreSource';
import { readCachedScore, writeCachedScore } from '@/storage/scoreCache';

/** 内容是否达到可发布状态。 */
export function isReadyForPublishedLibrary(status: ContentStatus): boolean {
  return status === 'verified' || status === 'published';
}

/** 内置曲目（离线兜底）。 */
export function getBuiltinSongEntry(songId: string): LibrarySongEntry {
  return BUILTIN_LIBRARY_CATALOG.find(item => item.id === songId) ?? BUILTIN_LIBRARY_CATALOG[0];
}

/** 未随包发布的候选曲目（当前为空，保留准入结构）。 */export const CANDIDATE_LIBRARY_CATALOG: readonly LibrarySongEntry[] = buildCandidateLibraryEntries();

/** 无需联网即可显示的同步目录：内置曲目 + 候选曲目。 */
export const LIBRARY_CATALOG: readonly LibrarySongEntry[] = [
  ...BUILTIN_LIBRARY_CATALOG,
  ...CANDIDATE_LIBRARY_CATALOG,
];

export function getLibrarySongEntry(songId: string): LibrarySongEntry {
  return LIBRARY_CATALOG.find(item => item.id === songId) ?? LIBRARY_CATALOG[0];
}

const loadedScoreCache = new Map<string, ScoreModel>();

export function clearLoadedScoreCache(): void {
  loadedScoreCache.clear();
}

export interface ScoreLoadResult {
  score: ScoreModel;
  /** 谱面来源：内置随包、云端下载或本机缓存。 */
  source: 'builtin' | 'network' | 'cache';
  /** 是否使用了与当前清单版本不一致的历史缓存（仅在断网兜底时出现）。 */
  stale?: boolean;
}

function parseScoreBody(body: string, title: string): ScoreModel {
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    throw new Error(`曲谱文件已损坏（JSON 解析失败）：${title}`);
  }
  try {
    return parseScore(raw);
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : '谱面结构校验未通过';
    throw new Error(`曲谱数据损坏或格式不合法（${title}）：${detail}`);
  }
}

function memoryKey(entry: LibrarySongEntry): string {
  return `${getScoreBaseUrl()}::${entry.scoreFile ?? entry.id}::${entry.scoreVersion}`;
}

async function readVerifiedCache(entry: LibrarySongEntry, requireVersionMatch: boolean) {
  const cached = await readCachedScore(entry.id);
  if (!cached) return null;
  if (cached.baseUrl !== getScoreBaseUrl()) return null;
  if (requireVersionMatch && entry.scoreVersion && cached.scoreVersion !== entry.scoreVersion) {
    return null;
  }
  if (entry.sha256 && cached.sha256 !== entry.sha256) return null;
  const actualDigest = await sha256Hex(cached.body);
  if (actualDigest !== null && actualDigest !== cached.sha256) return null;
  try {
    return { score: parseScoreBody(cached.body, entry.title), stale: false };
  } catch {
    return null;
  }
}

/**
 * 按需加载曲目谱面。
 *
 * 顺序：内置谱面 → 内存缓存 → IndexedDB 缓存（校验版本与 SHA-256）→ 云端下载（校验 SHA-256 后写入缓存）。
 * 断网时若存在同曲缓存则回退使用；完全没有可用谱面时返回可理解的中文错误。
 */
export async function loadLibrarySongScoreDetailed(
  entry: LibrarySongEntry,
): Promise<ScoreLoadResult> {
  if (entry.score) return { score: entry.score, source: 'builtin' };

  const cachedInMemory = loadedScoreCache.get(memoryKey(entry));
  if (cachedInMemory) return { score: cachedInMemory, source: 'cache' };

  if (!entry.scoreFile) {
    throw new Error(`曲目「${entry.title}」尚未收录可加载的谱面文件`);
  }

  const freshCache = await readVerifiedCache(entry, true);
  if (freshCache) {
    loadedScoreCache.set(memoryKey(entry), freshCache.score);
    return { score: freshCache.score, source: 'cache' };
  }

  const url = resolveScoreAssetUrl(entry.scoreFile);

  let response: Response;
  try {
    response = await fetch(url, { cache: 'no-cache' });
  } catch (cause) {
    const staleCache = await readVerifiedCache(entry, false);
    if (staleCache) {
      loadedScoreCache.set(memoryKey(entry), staleCache.score);
      return { score: staleCache.score, source: 'cache', stale: true };
    }
    const detail = cause instanceof Error ? cause.message : '网络不可达';
    throw new Error(
      `无法读取曲谱「${entry.title}」（当前离线且没有可用的本机缓存：${detail}）。内置曲目仍可正常跟练。`,
    );
  }

  if (!response.ok) {
    throw new Error(`云端曲谱加载失败（HTTP ${response.status}）：${entry.title}`);
  }

  let body: string;
  try {
    body = await response.text();
  } catch {
    throw new Error(`曲谱文件读取失败：${entry.title}`);
  }

  const byteLength = new TextEncoder().encode(body).byteLength;
  if (entry.bytes && byteLength !== entry.bytes) {
    throw new Error(`曲谱文件大小与清单不一致，已拒绝使用：${entry.title}`);
  }

  const actualDigest = await sha256Hex(body);
  if (entry.sha256 && actualDigest !== null && actualDigest !== entry.sha256) {
    throw new Error(`曲谱文件校验失败（SHA-256 不匹配），已拒绝使用：${entry.title}`);
  }

  const parsed = parseScoreBody(body, entry.title);

  await writeCachedScore({
    id: entry.id,
    baseUrl: getScoreBaseUrl(),
    scoreVersion: entry.scoreVersion,
    sha256: actualDigest ?? entry.sha256 ?? '',
    bytes: byteLength,
    fetchedAt: new Date().toISOString(),
    body,
  });

  loadedScoreCache.set(memoryKey(entry), parsed);
  return { score: parsed, source: 'network' };
}

/** 兼容既有调用方：只返回谱面模型。 */
export async function loadLibrarySongScore(entry: LibrarySongEntry): Promise<ScoreModel> {
  const result = await loadLibrarySongScoreDetailed(entry);
  return result.score;
}

export * from './builtinCatalog';
export * from './catalog';
export * from './clips';
export * from './remoteCatalog';
export * from './scoreSource';
export * from './studies';
