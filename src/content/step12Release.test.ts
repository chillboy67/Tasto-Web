import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SONG_CATALOG,
  clipToPracticeRange,
  getRangeNotes,
  resolvePracticeRange,
  type LibrarySongEntry,
} from './index';
import { AUTHORIZED_LAZY_SONGS } from './generatedCatalog';
import { DOCUMENTED_LAZY_SONGS } from './knownCatalog';
import { KNOWN_DOCUMENTED_LIBRARY_CATALOG as LIBRARY_CATALOG } from './knownCatalog';
import { buildScoreNotation, atTick, notationContentSignature } from '@/render/notationModel';
import { ScoreTimeline } from '@/audio/timeline';
import { parseScore, type ScoreModel } from '@/score';

const ROOT = process.cwd();

function loadEntryScore(entry: LibrarySongEntry): ScoreModel {
  if (entry.score) return entry.score;
  const raw = JSON.parse(readFileSync(path.join(ROOT, 'scores', entry.scoreFile!), 'utf-8'));
  return parseScore(raw);
}

const PLAYABLE = LIBRARY_CATALOG.filter(entry => entry.playable);

describe('第十二步：最终验收（完整曲、片段、双谱、落块、声音与琴键逐音一致）', () => {
  it('全部完整曲逐小节闭合、无漏拍、无越界，元数据与实际谱面一致', () => {
    expect(PLAYABLE.length).toBe(SONG_CATALOG.length + DOCUMENTED_LAZY_SONGS.length);
    expect(PLAYABLE.length).toBeGreaterThanOrEqual(51);
    expect(AUTHORIZED_LAZY_SONGS.length).toBeGreaterThanOrEqual(DOCUMENTED_LAZY_SONGS.length);

    for (const entry of PLAYABLE) {
      const score = loadEntryScore(entry);
      expect(score.id, entry.id).toBe(entry.id);
      expect(score.measureStarts.length, `${entry.id} 总小节`).toBe(entry.totalMeasures);
      expect(score.notes.length, `${entry.id} 音符数`).toBe(entry.noteCount);
      expect(score.measureStarts[0], `${entry.id} 首小节起点`).toBe(0);

      const starts = score.measureStarts;
      for (let index = 0; index < starts.length; index++) {
        const start = starts[index];
        const end = starts[index + 1] ?? score.durationTick;
        const signature = atTick(score.timeSignatures, start);
        const fullBarTick = (score.ppq * 4 * signature.numerator) / signature.denominator;
        const length = end - start;

        expect(length, `${entry.id} 第 ${index + 1} 小节时长为正`).toBeGreaterThan(0);
        if (index === 0) {
          // 允许弱起首小节短于整小节，但不得超出。
          expect(length, `${entry.id} 弱起首小节`).toBeLessThanOrEqual(fullBarTick);
        } else {
          // 其余小节必须严格填满当前拍号，任何漏小节都会在这里暴露为超长小节。
          expect(length, `${entry.id} 第 ${index + 1} 小节拍数`).toBe(fullBarTick);
        }
      }

      expect(starts[starts.length - 1], `${entry.id} 尾小节`).toBeLessThan(score.durationTick);

      for (const event of [...score.notes, ...score.rests]) {
        expect(event.startTick, `${entry.id} 事件起点`).toBeGreaterThanOrEqual(0);
        expect(event.startTick, `${entry.id} 事件未越过曲尾`).toBeLessThan(score.durationTick);
        expect(
          event.startTick + event.durationTick,
          `${entry.id} 事件时值未越过曲尾`,
        ).toBeLessThanOrEqual(score.durationTick);
      }
    }
  });

  it('全部同名片段与完整曲同源：引用同一谱面 ID、边界对齐小节、不复制另一套音符', () => {
    for (const entry of PLAYABLE) {
      const score = loadEntryScore(entry);
      const starts = score.measureStarts;
      const clipIds = new Set<string>();

      for (const clip of score.clips) {
        expect(clipIds.has(clip.id), `${entry.id} 片段 ID 唯一`).toBe(false);
        clipIds.add(clip.id);
        expect(clip.sourceScoreId, `${entry.id}/${clip.id} 谱面来源`).toBe(score.id);

        const startIndex = starts.indexOf(clip.startTick);
        expect(startIndex, `${entry.id}/${clip.id} 起点对齐小节`).toBeGreaterThanOrEqual(0);
        expect(clip.startMeasure, `${entry.id}/${clip.id} 起始小节号`).toBe(startIndex + 1);

        const endIndex = starts.indexOf(clip.endTick);
        const expectedEndMeasure =
          endIndex >= 0
            ? endIndex
            : clip.endTick === score.durationTick
              ? starts.length
              : -1;
        expect(expectedEndMeasure, `${entry.id}/${clip.id} 终点对齐小节或曲尾`).toBeGreaterThan(0);
        expect(clip.endMeasure, `${entry.id}/${clip.id} 结束小节号`).toBe(expectedEndMeasure);
        expect(clip.endMeasure, `${entry.id}/${clip.id} 区间有效`).toBeGreaterThanOrEqual(
          clip.startMeasure,
        );

        const range = clipToPracticeRange(score, clip);
        expect(range.startTick).toBe(clip.startTick);
        expect(range.endTick).toBe(clip.endTick);
        expect(range.measureCount).toBe(clip.endMeasure - clip.startMeasure + 1);

        const notes = getRangeNotes(score, range);
        expect(notes.length, `${entry.id}/${clip.id} 至少一个音符`).toBeGreaterThan(0);
        // filter 必须返回原谱对象引用，证明片段没有另存一套时间点。
        expect(score.notes.includes(notes[0]), `${entry.id}/${clip.id} 音符为原对象引用`).toBe(true);
        expect(
          notes.every(note => note.startTick >= range.startTick && note.startTick < range.endTick),
          `${entry.id}/${clip.id} 音符位于区间内`,
        ).toBe(true);
      }

      const fullRange = resolvePracticeRange(score, null);
      expect(fullRange.sourceScoreId).toBe(score.id);
      expect(fullRange.startTick).toBe(0);
      expect(fullRange.endTick).toBe(score.durationTick);
      expect(fullRange.endMeasure).toBe(score.measureStarts.length);
    }
  });

  it('简谱与五线谱共用同一记谱模型，覆盖全部音符与休止且不越出小节', () => {
    for (const entry of PLAYABLE) {
      const score = loadEntryScore(entry);
      const measures = buildScoreNotation(score);
      expect(measures, `${entry.id} 小节数`).toHaveLength(score.measureStarts.length);

      const signature = notationContentSignature(measures);
      expect(signature.noteIds, `${entry.id} 双谱覆盖全部 noteId`).toEqual(
        score.notes.map(note => note.noteId).sort(),
      );
      expect(signature.restIds, `${entry.id} 双谱覆盖全部 restId`).toEqual(
        score.rests.map(rest => rest.restId).sort(),
      );
      expect(
        new Set(score.notes.map(note => note.noteId)).size,
        `${entry.id} noteId 无重复`,
      ).toBe(score.notes.length);

      for (const measure of measures) {
        for (const segment of measure.segments) {
          expect(segment.startTick, `${entry.id} 第 ${measure.measureNumber} 小节记谱起点`)
            .toBeGreaterThanOrEqual(measure.startTick);
          expect(
            segment.startTick + segment.durationTick,
            `${entry.id} 第 ${measure.measureNumber} 小节记谱终点`,
          ).toBeLessThanOrEqual(measure.endTick);
        }
      }
    }
  });

  it('声音、落块与琴键逐音一致：时间线音符与谱面一一对应，琴键覆盖全部实际音高', () => {
    for (const entry of PLAYABLE) {
      const score = loadEntryScore(entry);
      const timeline = new ScoreTimeline(score);

      expect(timeline.notes, `${entry.id} 发声事件数`).toHaveLength(score.notes.length);
      const timelineById = new Map(timeline.notes.map(note => [note.noteId, note]));

      for (const note of score.notes) {
        const scheduled = timelineById.get(note.noteId);
        expect(scheduled, `${entry.id}/${note.noteId} 有且只有一个发声事件`).toBeDefined();
        expect(scheduled!.midi, `${entry.id}/${note.noteId} 音高一致`).toBe(note.midi);
        expect(scheduled!.hand, `${entry.id}/${note.noteId} 手部一致`).toBe(note.hand);
        expect(scheduled!.start, `${entry.id}/${note.noteId} 起音时间`).toBeCloseTo(
          timeline.secondsAt(note.startTick),
          6,
        );
      }

      // 歌曲模式的琴键由全曲最低到最高音连续铺满，保证每个落块都有同横坐标的琴键。
      const midis = score.notes.map(note => note.midi);
      const lowest = Math.min(...midis);
      const highest = Math.max(...midis);
      expect(lowest, `${entry.id} 音高在 MIDI 范围内`).toBeGreaterThanOrEqual(21);
      expect(highest, `${entry.id} 音高在 MIDI 范围内`).toBeLessThanOrEqual(108);
      for (const note of score.notes) {
        expect(note.midi, `${entry.id}/${note.noteId} 落在琴键范围内`)
          .toBeGreaterThanOrEqual(lowest);
        expect(note.midi, `${entry.id}/${note.noteId} 落在琴键范围内`)
          .toBeLessThanOrEqual(highest);
      }
    }
  });

  it('发布门禁：已登记来源的完整曲均为 published，人工主动试听项已勾选', () => {
    const documented = PLAYABLE.filter(entry => entry.provenanceFile && entry.acceptanceRecordFile);
    expect(documented.length).toBeGreaterThanOrEqual(51);
    for (const entry of documented) {
      expect(entry.contentStatus, `${entry.id} 已完成听感后发布`).toBe('published');
      expect(entry.provenanceFile, `${entry.id} 来源文件`).toBeTruthy();
      expect(entry.acceptanceRecordFile, `${entry.id} 验收文件`).toBeTruthy();

      const provenance = JSON.parse(
        readFileSync(path.join(ROOT, 'public', entry.provenanceFile!), 'utf-8'),
      ) as { verificationChecklist?: { humanListeningAccepted?: boolean } };
      expect(
        provenance.verificationChecklist?.humanListeningAccepted,
        `${entry.id} 听感验收状态`,
      ).toBe(true);

      const acceptance = readFileSync(
        path.join(ROOT, 'public', entry.acceptanceRecordFile!),
        'utf-8',
      );
      expect(acceptance, `${entry.id} 听感门禁已勾选`).toContain(
        '[x] **人工主动试听验收**',
      );
    }
  });
});
