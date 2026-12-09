import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildLazyPlayableLibraryEntry } from './catalog';
import { AUTHORIZED_LAZY_SONGS } from './generatedCatalog';
import { clearLoadedScoreCache, loadLibrarySongScoreDetailed } from './index';
import { fetchCloudLibrary } from './remoteCatalog';
import { clearScoreCache, readCachedScore } from '@/storage/scoreCache';

const ROOT = process.cwd();
const SEED = AUTHORIZED_LAZY_SONGS[0];
const SCORE_PATH = path.join(ROOT, 'scores', SEED.scoreFile);

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function buildEntry(overrides: { sha256?: string; bytes?: number } = {}) {
  return buildLazyPlayableLibraryEntry({ ...SEED, ...overrides });
}

describe('云端曲库：清单拉取、按需下载、SHA-256 校验与本地缓存', () => {
  beforeEach(async () => {
    await clearScoreCache();
    clearLoadedScoreCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('catalog.json 可拉取并完整还原全部云端曲目', async () => {
    const catalogBody = readFileSync(path.join(ROOT, 'scores/catalog.json'), 'utf-8');
    const result = await fetchCloudLibrary({
      baseUrl: 'https://example.test/scores',
      fetchImpl: vi.fn(async () => new Response(catalogBody, { status: 200 })),
    });
    expect(result.status).toBe('cloud');
    expect(result.entries).toHaveLength(AUTHORIZED_LAZY_SONGS.length);
    expect(result.entries.length).toBeGreaterThanOrEqual(44);
    expect(result.catalogVersion).toBeTruthy();
    expect(result.entries.map(entry => entry.id)).toEqual(
      AUTHORIZED_LAZY_SONGS.map(seed => seed.id),
    );
  });

  it('清单格式非法时不崩溃，回退为离线状态并给出中文提示', async () => {
    const result = await fetchCloudLibrary({
      baseUrl: 'https://example.test/scores',
      fetchImpl: vi.fn(async () => new Response('{"schemaVersion":2}', { status: 200 })),
    });
    expect(result.status).toBe('offline');
    expect(result.entries).toHaveLength(0);
    expect(result.error).toMatch(/格式不正确/);
  });

  it('下载谱面校验 SHA-256 与字节数后写入缓存', async () => {
    const body = readFileSync(SCORE_PATH, 'utf-8');
    const entry = buildEntry({ sha256: sha256(body), bytes: Buffer.byteLength(body) });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200 })),
    );

    const result = await loadLibrarySongScoreDetailed(entry);
    expect(result.source).toBe('network');
    expect(result.score.id).toBe(SEED.id);

    const cached = await readCachedScore(SEED.id);
    expect(cached?.sha256).toBe(sha256(body));
    expect(cached?.scoreVersion).toBe(entry.scoreVersion);
  });

  it('SHA-256 不匹配时拒绝使用谱面', async () => {
    const body = readFileSync(SCORE_PATH, 'utf-8');
    const entry = buildEntry({ sha256: 'f'.repeat(64) });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200 })),
    );

    await expect(loadLibrarySongScoreDetailed(entry)).rejects.toThrow(/SHA-256 不匹配/);
    expect(await readCachedScore(SEED.id)).toBeNull();
  });

  it('断网时复用已校验的缓存谱面', async () => {
    const body = readFileSync(SCORE_PATH, 'utf-8');
    const entry = buildEntry({ sha256: sha256(body), bytes: Buffer.byteLength(body) });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200 })),
    );
    await loadLibrarySongScoreDetailed(entry);

    clearLoadedScoreCache();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    const offline = await loadLibrarySongScoreDetailed(entry);
    expect(offline.score.id).toBe(SEED.id);
    expect(offline.source).toBe('cache');
    expect(offline.stale).toBeFalsy();
  });

  it('断网且无缓存时给出清晰提示，内置曲目仍可加载', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    await expect(loadLibrarySongScoreDetailed(buildEntry())).rejects.toThrow(
      /当前离线且没有可用的本机缓存/,
    );
  });
});
