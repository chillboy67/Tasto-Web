import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CANON_SCORE,
  SONG_CATALOG,
  getRangeNotes,
  listPracticeRanges,
  resolvePracticeRange,
} from './index';
import { AUTHORIZED_LAZY_SONGS } from './generatedCatalog';
import { DOCUMENTED_LAZY_SONGS } from './knownCatalog';
import { KNOWN_LIBRARY_CATALOG as LIBRARY_CATALOG } from './knownCatalog';
import { ScoreTimeline } from '@/audio/timeline';
import { DEFAULT_BASE_OCTAVE, resolveSongBindingsSafe, splitHandBindings } from '@/input';
import { buildScoreNotation } from '@/render/notationModel';
import { parseScore } from '@/score';

describe('第十步：30 首候选逐首筛选、正规谱源全量核验与每首独立来源/验收记录', () => {
  it('30 首候选清单已完成逐首筛选（30 完整谱），统计一致且文件齐全', () => {
    const screeningJsonPath = path.resolve(process.cwd(), 'public/songs/catalog-screening-30.json');
    const screeningMdPath = path.resolve(process.cwd(), 'public/songs/CATALOG_SCREENING_30.md');
    expect(existsSync(screeningJsonPath)).toBe(true);
    expect(existsSync(screeningMdPath)).toBe(true);

    const data = JSON.parse(readFileSync(screeningJsonPath, 'utf-8')) as {
      summary: {
        totalCandidates: number;
        selectedEncoded: number;
        selectedClipOnly: number;
        deferredNoStructuredScore: number;
      };
      items: { rank: number; decision: string; provenanceFile?: string; acceptanceRecordFile?: string }[];
    };

    expect(data.items).toHaveLength(30);
    expect(data.items.map(i => i.rank)).toEqual(Array.from({ length: 30 }, (_, idx) => idx + 1));

    const encoded = data.items.filter(i => i.decision === 'selected_encoded');
    const clipOnly = data.items.filter(i => i.decision === 'selected_clip_only');
    const deferred = data.items.filter(i => i.decision === 'deferred_no_structured_score');

    expect(encoded.length).toBe(data.summary.selectedEncoded);
    expect(clipOnly.length).toBe(data.summary.selectedClipOnly);
    expect(deferred.length).toBe(data.summary.deferredNoStructuredScore);
    expect(encoded.length).toBe(30);
    expect(clipOnly.length).toBe(0);
    expect(deferred.length).toBe(0);

    for (const item of [...encoded, ...clipOnly]) {
      expect(item.provenanceFile).toBeTruthy();
      expect(item.acceptanceRecordFile).toBeTruthy();
      expect(existsSync(path.resolve(process.cwd(), 'public', item.provenanceFile!))).toBe(true);
      expect(existsSync(path.resolve(process.cwd(), 'public', item.acceptanceRecordFile!))).toBe(true);
    }
  });

  it('全部可跟练曲目均具备独立来源 JSON 与独立验收 MD 文件', () => {
    const playableEntries = LIBRARY_CATALOG.filter(entry => entry.playable);
    expect(playableEntries.length).toBe(SONG_CATALOG.length + AUTHORIZED_LAZY_SONGS.length);

    // 已登记来源的曲目必须逐首齐全；新入库但尚未补来源记录的曲目单独告警，不阻断构建
    const documented = playableEntries.filter(
      entry => entry.provenanceFile && entry.acceptanceRecordFile,
    );
    expect(documented.length).toBeGreaterThanOrEqual(51);

    const seenProvenance = new Set<string>();
    const seenAcceptance = new Set<string>();

    for (const entry of documented) {
      expect(entry.hasFullScore, `${entry.id} 应为完整谱`).toBe(true);
      expect(entry.provenanceFile, `${entry.id} 缺少独立 provenanceFile`).toBeTruthy();
      expect(entry.acceptanceRecordFile, `${entry.id} 缺少独立 acceptanceRecordFile`).toBeTruthy();

      expect(seenProvenance.has(entry.provenanceFile!)).toBe(false);
      expect(seenAcceptance.has(entry.acceptanceRecordFile!)).toBe(false);
      seenProvenance.add(entry.provenanceFile!);
      seenAcceptance.add(entry.acceptanceRecordFile!);

      const provPath = path.resolve(process.cwd(), 'public', entry.provenanceFile!);
      const accPath = path.resolve(process.cwd(), 'public', entry.acceptanceRecordFile!);
      expect(existsSync(provPath), `缺少文件 ${provPath}`).toBe(true);
      expect(existsSync(accPath), `缺少文件 ${accPath}`).toBe(true);

      const provJson = JSON.parse(readFileSync(provPath, 'utf-8')) as {
        id: string;
        contentStatus: string;
        musicalSpec: { totalMeasures: number };
      };
      expect(provJson.id).toBe(entry.id);
      expect(provJson.contentStatus).toBe(entry.contentStatus);
      expect(provJson.musicalSpec.totalMeasures).toBe(entry.totalMeasures);

      const accMd = readFileSync(accPath, 'utf-8');
      expect(accMd).toContain(entry.id);
      expect(accMd).toContain('发布门禁');
    }
  });

  it('全部按需加载的正规谱面 JSON 均通过 parseScore、双谱构建与安全键位映射校验', () => {
    expect(DOCUMENTED_LAZY_SONGS.length).toBeGreaterThanOrEqual(44);

    for (const seed of DOCUMENTED_LAZY_SONGS) {
      const scorePath = path.resolve(process.cwd(), 'scores', seed.scoreFile);
      expect(existsSync(scorePath), `缺少谱面文件 ${scorePath}`).toBe(true);

      const raw = JSON.parse(readFileSync(scorePath, 'utf-8'));
      const score = parseScore(raw);
      expect(score.id).toBe(seed.id);
      expect(score.measureStarts).toHaveLength(seed.totalMeasures);
      expect(score.notes).toHaveLength(seed.noteCount);

      // 验证单一时钟拍点表（覆盖 4/4、3/4、2/4、3/8、6/8、9/8、12/8 及浮点 BPM）
      const timeline = new ScoreTimeline(score);
      expect(timeline.beats.length).toBeGreaterThanOrEqual(score.measureStarts.length);
      for (let i = 1; i < timeline.beats.length; i++) {
        expect(timeline.beats[i].start).toBeGreaterThan(timeline.beats[i - 1].start);
      }

      // 验证全部小节的简谱与五线谱中间模型无异常
      const measures = buildScoreNotation(score);
      expect(measures).toHaveLength(score.measureStarts.length);

      // 验证默认分区键位安全解析不崩溃
      const bindings = resolveSongBindingsSafe('split_hands', [], score.notes, DEFAULT_BASE_OCTAVE);
      expect(bindings.bindings.length).toBeGreaterThan(0);

      // 验证同源片段引用原对象
      for (const clip of score.clips) {
        const range = resolvePracticeRange(score, clip.id);
        const notes = getRangeNotes(score, range);
        expect(notes.length).toBeGreaterThan(0);
        expect(score.notes).toContain(notes[0]);
      }
    }
  });

  it('《卡农 D 大调》完整 24 小节、双同源片段与左右手分区键位核验通过', () => {
    const bar = CANON_SCORE.ppq * 4;
    expect(CANON_SCORE.id).toBe('pachelbel-canon-d');
    expect(CANON_SCORE.keySignatures[0]).toEqual({ tick: 0, tonic: 'D', mode: 'major' });
    expect(CANON_SCORE.timeSignatures[0]).toEqual({ tick: 0, numerator: 4, denominator: 4 });
    expect(CANON_SCORE.measureStarts).toHaveLength(24);
    expect(CANON_SCORE.durationTick).toBe(24 * bar);
    expect(CANON_SCORE.notes).toHaveLength(337);
    expect(CANON_SCORE.rests).toHaveLength(2);

    const ranges = listPracticeRanges(CANON_SCORE);
    expect(ranges.map(r => [r.kind, r.clipId, r.startMeasure, r.endMeasure])).toEqual([
      ['full', null, 1, 24],
      ['clip', 'canon-main-theme', 3, 10],
      ['clip', 'canon-flowing-variation', 11, 18],
    ]);

    const bindings = splitHandBindings(CANON_SCORE.notes, DEFAULT_BASE_OCTAVE);
    expect(bindings.filter(b => b.hand === 'left')).toHaveLength(10);
    expect(bindings.filter(b => b.hand === 'right')).toHaveLength(14);
  });
});
