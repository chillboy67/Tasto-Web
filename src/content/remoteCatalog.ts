/**
 * 云端曲库清单：启动时只拉取 catalog.json，点开曲目时才下载对应谱面。
 * 清单会写入 IndexedDB；网络不可用时回退到上次成功緩存的清单与内置曲目。
 */

import { z } from 'zod';
import {
  buildLazyPlayableLibraryEntry,
  type LibrarySongEntry,
} from './catalog';
import type { LazySongCatalogSeed } from './generatedCatalog';
import { getCatalogUrl, getScoreBaseUrl } from './scoreSource';
import { readCachedCatalog, writeCachedCatalog } from '@/storage/scoreCache';

export type LibrarySyncStatus = 'loading' | 'cloud' | 'cached' | 'offline';

export interface CloudLibrarySnapshot {
  status: Exclude<LibrarySyncStatus, 'loading'>;
  entries: readonly LibrarySongEntry[];
  catalogVersion?: string;
  fetchedAt?: string;
  error?: string;
}

const clipSchema = z.looseObject({
  id: z.string().min(1),
  title: z.string().min(1),
  shortLabel: z.string().min(1),
  startMeasure: z.number().int().positive(),
  endMeasure: z.number().int().positive(),
  measureCount: z.number().int().positive(),
  startTick: z.number().int().nonnegative(),
  endTick: z.number().int().positive(),
  startSeconds: z.number().nonnegative(),
  endSeconds: z.number().nonnegative(),
  noteCount: z.number().int().nonnegative(),
});

const songSeedSchema = z.looseObject({
  id: z.string().min(1),
  title: z.string().min(1),
  artist: z.string().min(1),
  category: z.enum(['classical', 'mandopop', 'jpop_acg', 'western_pop', 'imported']),
  heatTag: z.string().min(1),
  snapshotNote: z.string(),
  mood: z.preprocess(
    value => (value === 'amber' ? 'warm' : value),
    z.enum(['night', 'winter', 'rain', 'ink', 'forest', 'warm', 'velvet', 'dawn', 'minimal']),
  ),
  contentStatus: z.enum([
    'candidate', 'sourced', 'rights_verified', 'score_verified', 'verified', 'published',
  ]),
  hasFullScore: z.boolean(),
  keySignature: z.looseObject({
    tick: z.number().int().nonnegative(),
    tonic: z.string().min(1),
    mode: z.enum(['major', 'minor']),
  }),
  timeSignature: z.looseObject({
    tick: z.number().int().nonnegative(),
    numerator: z.number().int().positive(),
    denominator: z.number().int().positive(),
  }),
  bpm: z.number().positive(),
  scoreVersion: z.string().min(1),
  totalMeasures: z.number().int().positive(),
  durationSeconds: z.number().nonnegative(),
  pitchRangeDisplay: z.string().min(1),
  noteCount: z.number().int().positive(),
  clips: z.array(clipSchema),
  scoreFile: z.string().min(1),
  provenanceFile: z.string().min(1).optional(),
  acceptanceRecordFile: z.string().min(1).optional(),
  creditLine: z.string().min(1).optional(),
  provenanceNote: z.string().min(1).optional(),
  leftUnique: z.number().int().nonnegative(),
  rightUnique: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  bytes: z.number().int().positive().optional(),
});

export const catalogSchema = z.looseObject({
  schemaVersion: z.literal(1),
  catalogVersion: z.string().min(1),
  generatedAt: z.string().min(1),
  songCount: z.number().int().nonnegative(),
  songs: z.array(songSeedSchema).min(1),
});

export type RemoteCatalog = z.infer<typeof catalogSchema>;

function entriesFromCatalog(catalog: RemoteCatalog): readonly LibrarySongEntry[] {
  return catalog.songs.map(song => {
    const seed = song as unknown as LazySongCatalogSeed;
    return buildLazyPlayableLibraryEntry({
      ...seed,
      provenanceFile: seed.provenanceFile ?? '',
      acceptanceRecordFile: seed.acceptanceRecordFile ?? '',
      provenanceNote: seed.provenanceNote ?? '来源记录待补充',
      creditLine: seed.creditLine ?? `${seed.title}：来源记录待补充`,
    });
  });
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** 读取本机缓存的曲库清单（不发网络请求）。 */
export async function readCachedLibrary(
  baseUrl = getScoreBaseUrl(),
): Promise<CloudLibrarySnapshot | null> {
  const cached = await readCachedCatalog(baseUrl);
  if (!cached) return null;
  const parsed = catalogSchema.safeParse(cached.payload);
  if (!parsed.success) return null;
  return {
    status: 'cached',
    entries: entriesFromCatalog(parsed.data),
    catalogVersion: cached.catalogVersion,
    fetchedAt: cached.fetchedAt,
  };
}

/** 拉取云端曲库清单；失败时回退到缓存清单，均不可用则返回离线状态。 */
export async function fetchCloudLibrary(options?: {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<CloudLibrarySnapshot> {
  const baseUrl = options?.baseUrl ?? getScoreBaseUrl();
  const doFetch = options?.fetchImpl ?? fetch;

  try {
    const response = await doFetch(getCatalogUrl(baseUrl), { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`云端曲库清单加载失败（HTTP ${response.status}）`);
    }
    const text = await response.text();
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error('云端曲库清单已损坏（JSON 解析失败）');
    }
    const parsed = catalogSchema.safeParse(payload);
    if (!parsed.success) {
      if (import.meta.env.DEV) {
        console.warn('[Tasto] 云端曲库清单校验失败', parsed.error.issues.slice(0, 3));
      }
      throw new Error('云端曲库清单格式不正确');
    }
    const fetchedAt = new Date().toISOString();
    await writeCachedCatalog({
      id: 'catalog',
      baseUrl,
      catalogVersion: parsed.data.catalogVersion,
      fetchedAt,
      payload,
    });
    return {
      status: 'cloud',
      entries: entriesFromCatalog(parsed.data),
      catalogVersion: parsed.data.catalogVersion,
      fetchedAt,
    };
  } catch (error) {
    const cached = await readCachedLibrary(baseUrl);
    if (cached) {
      return {
        ...cached,
        error: `云端曲库暂不可用，已使用本机缓存的曲库清单（${cached.catalogVersion ?? '未知版本'}）。`,
      };
    }
    return {
      status: 'offline',
      entries: [],
      error: errorMessage(error, '云端曲库暂不可用，当前仅显示内置曲目。'),
    };
  }
}

export function mergeLibraryEntries(
  builtin: readonly LibrarySongEntry[],
  cloud: readonly LibrarySongEntry[],
  imported: readonly LibrarySongEntry[] = [],
): LibrarySongEntry[] {
  const seen = new Set<string>();
  const merged: LibrarySongEntry[] = [];
  for (const entry of [...builtin, ...cloud, ...imported]) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    merged.push(entry);
  }
  return merged;
}
