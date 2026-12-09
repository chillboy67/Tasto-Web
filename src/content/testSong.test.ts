import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SONG_CATALOG,
  TEST_SCORE,
  VERIFICATION_TEST_SONG,
  getRangeNotes,
  getSongCatalogEntry,
  isReadyForPublishedLibrary,
  listPracticeRanges,
  resolvePracticeRange,
} from './index';
import { KNOWN_LIBRARY_CATALOG as LIBRARY_CATALOG } from './knownCatalog';
import { DEFAULT_BASE_OCTAVE, splitHandBindings } from '@/input';
import { buildScoreNotation } from '@/render/notationModel';
import { THEME_MOODS } from '@/theme';
import { StaveNote, Voice } from 'vexflow/bravura';

describe('BWV 846 完整谱与同源片段', () => {
  it('覆盖全部 35 个 4/4 小节，第 1–8 小节片段引用相同的事件时间线', () => {
    const bar = TEST_SCORE.ppq * 4;
    expect(TEST_SCORE.measureStarts).toEqual(Array.from({ length: 35 }, (_, i) => i * bar));
    expect(TEST_SCORE.durationTick).toBe(35 * bar);
    expect(TEST_SCORE.clips).toContainEqual(expect.objectContaining({
      id: 'opening-8-bars', sourceScoreId: TEST_SCORE.id,
      startMeasure: 1, endMeasure: 8, startTick: 0, endTick: 8 * bar,
    }));
    const byMeasure = TEST_SCORE.measureStarts.map(start => TEST_SCORE.notes.filter(
      note => note.startTick >= start && note.startTick < start + bar,
    ));
    expect(byMeasure.every(notes => notes.length > 0)).toBe(true);
    expect(byMeasure[0].map(note => note.midi).sort((a, b) => a - b)).toEqual([
      60, 60, 64, 64, 67, 67, 67, 67, 72, 72, 72, 72, 76, 76, 76, 76,
    ]);
    expect(TEST_SCORE.notes).toHaveLength(549);
    expect(TEST_SCORE.rests).toHaveLength(132);
    expect(byMeasure[0].find(note => note.spelledPitch === 'E4')?.tieOffsetsTick).toEqual([360]);
    expect(byMeasure[34].map(note => note.midi).sort((a, b) => a - b)).toEqual([36, 48, 64, 67, 72]);
    expect(byMeasure[34].every(note => note.startTick === 34 * bar && note.durationTick === bar)).toBe(true);
  });

  it('片段解析直接引用原谱区间与原音符对象，不复制另一份音符', () => {
    const ranges = listPracticeRanges(TEST_SCORE);
    expect(ranges.map(item => [item.kind, item.clipId, item.startMeasure, item.endMeasure])).toEqual([
      ['full', null, 1, 35],
      ['clip', 'opening-8-bars', 1, 8],
    ]);

    const clipRange = resolvePracticeRange(TEST_SCORE, 'opening-8-bars');
    expect(clipRange).toMatchObject({
      kind: 'clip',
      sourceScoreId: TEST_SCORE.id,
      startTick: 0,
      endTick: 8 * TEST_SCORE.ppq * 4,
      startMeasure: 1,
      endMeasure: 8,
      measureCount: 8,
    });

    const clipNotes = getRangeNotes(TEST_SCORE, clipRange);
    expect(clipNotes).toHaveLength(128);
    // 严格引用同一对象实例，禁止克隆复制音符数组。
    clipNotes.forEach((note, index) => {
      expect(note).toBe(TEST_SCORE.notes[index]);
    });

    // 中段区间同样直接引用原谱音符对象。
    const midRange = { startTick: TEST_SCORE.measureStarts[8], endTick: TEST_SCORE.measureStarts[16] };
    const midNotes = getRangeNotes(TEST_SCORE, midRange);
    expect(midNotes).toHaveLength(128);
    expect(midNotes[0]).toBe(TEST_SCORE.notes[128]);
    expect(() => resolvePracticeRange(TEST_SCORE, 'non-existent-clip')).toThrow(RangeError);
  });
});

describe('verification test song provenance', () => {
  it('selects a public-domain complete work and marks it published after user listening', () => {
    expect(VERIFICATION_TEST_SONG.id).toBe('bwv846-prelude-c');
    expect(VERIFICATION_TEST_SONG.rightsStatus).toBe('public_domain');
    expect(VERIFICATION_TEST_SONG.totalMeasures).toBe(35);
    expect(VERIFICATION_TEST_SONG.contentStatus).toBe('published');
    expect(isReadyForPublishedLibrary(VERIFICATION_TEST_SONG.contentStatus)).toBe(true);
  });

  it('keeps machine-readable provenance JSON aligned with code metadata', () => {
    const provenancePath = path.resolve(
      process.cwd(),
      'public', TEST_SCORE.provenanceFile,
    );
    const raw = JSON.parse(readFileSync(provenancePath, 'utf-8')) as {
      id: string;
      contentStatus: string;
      musicalSpec: { totalMeasures: number };
      rights: { composition: { status: string }; referenceEdition: { status: string } };
    };

    expect(raw.id).toBe(VERIFICATION_TEST_SONG.id);
    expect(raw.contentStatus).toBe(VERIFICATION_TEST_SONG.contentStatus);
    expect(raw.musicalSpec.totalMeasures).toBe(VERIFICATION_TEST_SONG.totalMeasures);
    expect(raw.rights.composition.status).toBe('public_domain');
    expect(raw.rights.referenceEdition.status).toBe('public_domain');
  });

  it('全曲库覆盖全部十套曲风主题，内置曲目均通过谱面时值与全音高键位校验', () => {
    const libraryMoods = new Set(LIBRARY_CATALOG.map(entry => entry.mood));
    expect(libraryMoods).toEqual(new Set(THEME_MOODS));
    expect(getSongCatalogEntry('unknown-song').id).toBe(TEST_SCORE.id);

    for (const entry of SONG_CATALOG) {
      const { score } = entry;
      // 检查左右手分区键位覆盖该曲全部音高
      const bindings = splitHandBindings(score.notes, DEFAULT_BASE_OCTAVE);
      const baseMidi = (DEFAULT_BASE_OCTAVE + 1) * 12;
      for (const note of score.notes) {
        const covered = bindings.some(
          binding =>
            baseMidi + binding.semitoneOffset === note.midi &&
            (!binding.hand || binding.hand === note.hand),
        );
        expect(covered, `${score.id} 缺少音符 ${note.spelledPitch} (${note.hand}) 键位`).toBe(true);
      }

      // 检查非 BWV 846 的原创主题练习曲在 VexFlow 中每小节严格填满
      if (score.id !== TEST_SCORE.id) {
        const measures = buildScoreNotation(score);
        measures.forEach(measure => {
          measure.lanes.forEach(lane => {
            const tickables = lane.segments.map(segment =>
              new StaveNote({
                keys: segment.notes.length
                  ? segment.notes.map(note => `${note.spelledPitch.slice(0, -1).toLowerCase()}/${note.spelledPitch.at(-1)}`)
                  : [lane.staff === 'treble' ? 'b/4' : 'd/3'],
                clef: lane.staff,
                duration: segment.duration + (segment.rest ? 'r' : ''),
                dots: segment.dots,
              }),
            );
            const voice = new Voice({
              numBeats: measure.timeSignature.numerator,
              beatValue: measure.timeSignature.denominator,
            }).addTickables(tickables);
            expect(voice.isComplete(), `${score.id} 第 ${measure.measureNumber} 小节`).toBe(true);
          });
        });
      }
    }
  });
});
