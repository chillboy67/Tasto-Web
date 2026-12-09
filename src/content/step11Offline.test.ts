import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearLoadedScoreCache,
  loadLibrarySongScore,
} from './index';
import { KNOWN_LIBRARY_CATALOG as LIBRARY_CATALOG } from './knownCatalog';

const ROOT = process.cwd();

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectSourceFiles(full));
    else if (/\.(ts|tsx|css|html|js)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('第十一步：本地化采样、字体、歌曲、离线缓存与损坏曲谱错误提示', () => {
  afterEach(() => {
    clearLoadedScoreCache();
    vi.unstubAllGlobals();
  });

  it('全部 30 个钢琴采样、许可证与本地化字体文件（WOFF2 + OFL 许可）均存在于 public/', () => {
    const expectedSamples = Array.from({ length: 30 }, (_, index) => {
      const midi = 21 + index * 3;
      const pitch = ['C', 'Ds', 'Fs', 'A'][(midi % 12) / 3];
      return `${pitch}${Math.floor(midi / 12) - 1}.mp3`;
    });
    for (const file of [...expectedSamples, 'ATTRIBUTION.txt', 'LICENSE-CC-BY-3.0.txt']) {
      expect(existsSync(path.join(ROOT, 'public/samples', file)), `缺少本地采样文件 ${file}`).toBe(true);
    }

    const expectedFonts = [
      'Bravura.woff2',
      'Academico-Regular.woff2',
      'Academico-Bold.woff2',
      'ATTRIBUTION.txt',
      'LICENSE-OFL-1.1.txt',
    ];
    for (const fontFile of expectedFonts) {
      const fullPath = path.join(ROOT, 'public/fonts', fontFile);
      expect(existsSync(fullPath), `缺少本地字体文件 ${fontFile}`).toBe(true);
      if (fontFile.endsWith('.woff2')) {
        const header = readFileSync(fullPath).subarray(0, 4).toString('ascii');
        expect(header, `${fontFile} 应为有效 WOFF2 字体`).toBe('wOF2');
      }
    }

    expect(existsSync(path.join(ROOT, 'public/sw.js'))).toBe(true);
    expect(existsSync(path.join(ROOT, 'public/manifest.webmanifest'))).toBe(true);
    expect(existsSync(path.join(ROOT, 'public/icon.svg'))).toBe(true);
  });

  it('应用源码与入口 HTML 不含任何外部网络资源 URL（仅允许 W3C SVG 命名空间常量）', () => {
    const files = [
      ...collectSourceFiles(path.join(ROOT, 'src')),
      path.join(ROOT, 'index.html'),
      path.join(ROOT, 'public/sw.js'),
    ];
    const urlPattern = /https?:\/\/[^\s'"`)]+/g;
    const allowed = new Set(['http://www.w3.org/2000/svg']);

    for (const file of files) {
      const content = readFileSync(file, 'utf-8');
      const matches = content.match(urlPattern) ?? [];
      const unexpected = matches.filter(url => !allowed.has(url));
      expect(unexpected, `${path.relative(ROOT, file)} 包含非离线外链`).toEqual([]);
    }
  });

  it('离线不可达、HTTP 异常、JSON 损坏与结构非法曲谱均给出清晰中文错误且不污染缓存', async () => {
    const lazySong = LIBRARY_CATALOG.find(item => Boolean(item.scoreFile) && !item.score)!;
    expect(lazySong).toBeDefined();

    // 1. 离线不可达
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(loadLibrarySongScore(lazySong)).rejects.toThrow(/当前离线且没有可用的本机缓存/);

    // 2. HTTP 503（云端不可用）
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503 })));
    await expect(loadLibrarySongScore(lazySong)).rejects.toThrow(/HTTP 503/);

    // 3. 损坏 JSON 文本
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => '{ not valid json',
      })),
    );
    await expect(loadLibrarySongScore(lazySong)).rejects.toThrow(/JSON 解析失败/);

    // 4. Schema 非法对象
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ schemaVersion: 1, id: 'broken', notes: [] }),
      })),
    );
    await expect(loadLibrarySongScore(lazySong)).rejects.toThrow(/曲谱数据损坏或格式不合法/);

    // 5. 修复后读取真实谱面可成功加载（说明此前失败未污染缓存）
    const realBody = readFileSync(path.join(ROOT, 'scores', lazySong.scoreFile!), 'utf-8');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        text: async () => realBody,
      })),
    );
    const parsed = await loadLibrarySongScore(lazySong);
    expect(parsed.id).toBe(lazySong.id);
    expect(parsed.notes.length).toBeGreaterThan(0);
  });
});
