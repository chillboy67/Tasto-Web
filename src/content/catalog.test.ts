import { describe, expect, it } from 'vitest';
import {
  canDisplayFullScoreIncluded,
  filterLibrarySongs,
  FULL_SCORE_INCLUDED_LABEL,
  getContentStatusDisplay,
  getLibrarySongEntry,
  SONG_CATALOG,
} from './index';
import { KNOWN_LIBRARY_CATALOG as LIBRARY_CATALOG } from './knownCatalog';
import type { ContentStatus } from '@/score';

describe('曲库筛选、元数据完整性与内容状态准入门槛', () => {
  it('未通过验证的歌曲绝不允许展示“完整谱已收录”', () => {
    const unverifiedStatuses: ContentStatus[] = [
      'candidate',
      'sourced',
      'rights_verified',
      'score_verified',
    ];

    for (const status of unverifiedStatuses) {
      for (const hasFullScore of [true, false]) {
        expect(canDisplayFullScoreIncluded(status, hasFullScore)).toBe(false);
        const display = getContentStatusDisplay(status, hasFullScore);
        expect(display.canShowFullScoreBadge).toBe(false);
        expect(display.label).not.toContain(FULL_SCORE_INCLUDED_LABEL);
        expect(display.shortLabel).not.toContain(FULL_SCORE_INCLUDED_LABEL);
        expect(display.description).not.toContain(FULL_SCORE_INCLUDED_LABEL);
      }
    }

    // 即便状态已验证，若仅收录片段（hasFullScore=false）仍不得标为“完整谱已收录”
    expect(canDisplayFullScoreIncluded('verified', false)).toBe(false);
    expect(getContentStatusDisplay('verified', false).label).not.toContain(FULL_SCORE_INCLUDED_LABEL);
    expect(canDisplayFullScoreIncluded('published', false)).toBe(false);
    expect(getContentStatusDisplay('published', false).label).not.toContain(FULL_SCORE_INCLUDED_LABEL);

    // 仅 verified / published 且确实具备完整谱时允许展示
    expect(canDisplayFullScoreIncluded('verified', true)).toBe(true);
    expect(getContentStatusDisplay('verified', true).label).toBe(FULL_SCORE_INCLUDED_LABEL);
    expect(canDisplayFullScoreIncluded('published', true)).toBe(true);
    expect(getContentStatusDisplay('published', true).label).toBe(FULL_SCORE_INCLUDED_LABEL);
  });

  it('曲库条目均包含完整调性/拍号/速度/谱面版本/内容状态，且当前所有未验证条目不标“完整谱已收录”', () => {
    expect(LIBRARY_CATALOG.length).toBeGreaterThan(SONG_CATALOG.length);

    for (const entry of LIBRARY_CATALOG) {
      expect(entry.title.trim().length).toBeGreaterThan(0);
      expect(entry.artist.trim().length).toBeGreaterThan(0);
      expect(entry.keyDisplay.trim().length).toBeGreaterThan(0);
      expect(entry.timeSignatureDisplay.trim().length).toBeGreaterThan(0);
      expect(entry.bpmDisplay.trim().length).toBeGreaterThan(0);
      expect(entry.scoreVersion.trim().length).toBeGreaterThan(0);

      const status = getContentStatusDisplay(entry.contentStatus, entry.hasFullScore);
      if (entry.contentStatus !== 'verified' && entry.contentStatus !== 'published') {
        expect(status.canShowFullScoreBadge).toBe(false);
        expect(status.label).not.toContain(FULL_SCORE_INCLUDED_LABEL);
      }

      if (entry.playable) {
        expect(Boolean(entry.score || entry.scoreFile)).toBe(true);
        expect(entry.totalMeasures).toBeGreaterThan(0);
        if (entry.score) {
          expect(entry.totalMeasures).toBe(entry.score.measureStarts.length);
        }
      } else {
        expect(entry.score).toBeUndefined();
        expect(entry.scoreFile).toBeUndefined();
        expect(entry.clips).toHaveLength(0);
      }
    }

    expect(getLibrarySongEntry('unknown-id').id).toBe(LIBRARY_CATALOG[0].id);
  });

  it('支持按关键词（曲名/作者/调性/拍号/版本）、分类与可用状态组合筛选', () => {
    // 分类筛选：全部归入音乐风格大类
    const countOf = (category: string) =>
      LIBRARY_CATALOG.filter(song => song.category === category).length;
    const classical = filterLibrarySongs(LIBRARY_CATALOG, { category: 'classical' });
    expect(classical).toHaveLength(countOf('classical'));
    expect(classical.every(song => song.category === 'classical')).toBe(true);

    // 可用状态筛选：全部完整曲可跟练
    const playable = filterLibrarySongs(LIBRARY_CATALOG, { availability: 'playable' });
    expect(playable.length).toBeGreaterThanOrEqual(SONG_CATALOG.length + 44);
    expect(playable.every(song => song.playable)).toBe(true);

    const candidates = filterLibrarySongs(LIBRARY_CATALOG, { availability: 'candidate' });
    expect(candidates).toHaveLength(0);

    // 多维度搜索：曲名、作者、拍号、调性、谱面版本
    expect(filterLibrarySongs(LIBRARY_CATALOG, { search: '巴赫' }).map(s => s.id)).toContain('bwv846-prelude-c');
    expect(filterLibrarySongs(LIBRARY_CATALOG, { search: '6/8' }).map(s => s.id)).toContain('study-forest-breeze');
    expect(filterLibrarySongs(LIBRARY_CATALOG, { search: 'BGA 1866' }).map(s => s.id)).toContain('bwv846-prelude-c');
    expect(filterLibrarySongs(LIBRARY_CATALOG, { search: '周杰伦 晴天' }).map(s => s.id)).toContain('pop-03-qing-tian');

    // 各风格分类与其可跟练曲目数量一致
    for (const category of ['mandopop', 'jpop_acg', 'western_pop'] as const) {
      expect(
        filterLibrarySongs(LIBRARY_CATALOG, { category, availability: 'playable' }),
      ).toHaveLength(countOf(category));
    }
    expect(filterLibrarySongs(LIBRARY_CATALOG, { category: 'jpop_acg', availability: 'candidate' })).toHaveLength(0);

    // 难度分层与电脑键盘全覆盖筛选
    const beginners = filterLibrarySongs(LIBRARY_CATALOG, { difficulty: 'beginner' });
    const intermediates = filterLibrarySongs(LIBRARY_CATALOG, { difficulty: 'intermediate' });
    const advanced = filterLibrarySongs(LIBRARY_CATALOG, { difficulty: 'advanced' });
    expect(beginners.length).toBeGreaterThan(0);
    expect(intermediates.length).toBeGreaterThan(0);
    expect(advanced.length).toBeGreaterThan(0);
    expect(beginners.length + intermediates.length + advanced.length).toBe(LIBRARY_CATALOG.length);

    const keyboardFull = filterLibrarySongs(LIBRARY_CATALOG, { keyboardOnly: true });
    expect(keyboardFull.length).toBeGreaterThan(30);
    expect(keyboardFull.every(song => song.keyboardFullCoverage)).toBe(true);
  });
});
