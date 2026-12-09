import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { StaveNote, Voice, VoiceMode } from 'vexflow/bravura';
import { TEST_SCORE } from '../content';
import { parseScore, type ScoreModel } from '../score';
import {
  buildScoreNotation,
  computeJianpuRhythm,
  currentMeasure,
  jianpuKeyLabelFor,
  measureNotation,
  notationContentSignature,
  numberedPitch,
  pageIndexForMeasure,
  paginateMeasures,
} from './notationModel';
import { SongNotation } from './SongNotation';

const renderScore = (
  score: ScoreModel,
  measure: number,
  options?: { activeNoteIds?: string[]; mode?: 'numbered' | 'staff'; measuresPerPage?: number },
) =>
  renderToStaticMarkup(
    <SongNotation
      score={score}
      currentTick={score.measureStarts[measure]}
      activeNoteIds={options?.activeNoteIds ?? []}
      mode={options?.mode ?? 'numbered'}
      measuresPerPage={options?.measuresPerPage ?? 2}
      keyHint={midi => `key-${midi}`}
      onSeek={() => {}}
    />,
  );

function buildRichTestScore(): ScoreModel {
  // 包含：弱起小节（3/4 仅 1 拍）、调号变化（G 大调 → D 小调）、拍号变化（3/4 → 4/4）、
  // 多声部、和弦、附点二分/附点四分/十六分/三十二分、同小节变音与还原、休止。
  return parseScore({
    schemaVersion: 1,
    id: 'notation-feature-fixture',
    title: '谱面功能验证曲',
    artist: 'Test Fixture',
    contentStatus: 'score_verified',
    provenanceFile: 'test.json',
    ppq: 480,
    durationTick: 3840, // m1(pickup): 0..480 (1 beat), m2(3/4): 480..1920, m3(4/4): 1920..3840
    measureStarts: [0, 480, 1920],
    keySignatures: [
      { tick: 0, tonic: 'G', mode: 'major' },
      { tick: 1920, tonic: 'D', mode: 'minor' },
    ],
    timeSignatures: [
      { tick: 0, numerator: 3, denominator: 4 },
      { tick: 1920, numerator: 4, denominator: 4 },
    ],
    tempoMap: [{ tick: 0, bpm: 90 }],
    style: { mood: 'minimal', motif: 'none' },
    notes: [
      // m1 弱起 (0..480)
      { noteId: 'f-m1-r1', midi: 66, spelledPitch: 'F#4', startTick: 0, durationTick: 240, hand: 'right', voice: 1, staff: 'treble', velocity: 80 },
      { noteId: 'f-m1-r2', midi: 65, spelledPitch: 'F4', startTick: 240, durationTick: 240, hand: 'right', voice: 1, staff: 'treble', velocity: 80 },
      // m2 (480..1920, 3/4, G major): 附点二分 + 右手附点四分/八分/十六分/三十二分 + 同小节临时变音还原
      { noteId: 'f-m2-l1', midi: 43, spelledPitch: 'G2', startTick: 480, durationTick: 1440, hand: 'left', voice: 1, staff: 'bass', velocity: 72 },
      { noteId: 'f-m2-r1', midi: 67, spelledPitch: 'G4', startTick: 480, durationTick: 720, hand: 'right', voice: 1, staff: 'treble', velocity: 80 },
      { noteId: 'f-m2-r2', midi: 61, spelledPitch: 'C#4', startTick: 1200, durationTick: 240, hand: 'right', voice: 1, staff: 'treble', velocity: 80 },
      { noteId: 'f-m2-r3', midi: 60, spelledPitch: 'C4', startTick: 1440, durationTick: 120, hand: 'right', voice: 1, staff: 'treble', velocity: 80 },
      { noteId: 'f-m2-r4', midi: 62, spelledPitch: 'D4', startTick: 1560, durationTick: 60, hand: 'right', voice: 1, staff: 'treble', velocity: 80 },
      { noteId: 'f-m2-r5', midi: 64, spelledPitch: 'E4', startTick: 1620, durationTick: 60, hand: 'right', voice: 1, staff: 'treble', velocity: 80 },
      // m3 (1920..3840, 4/4, D minor -> 1=F4 (Dm)): 双手多声部 + 和弦 + 休止
      { noteId: 'f-m3-r1a', midi: 62, spelledPitch: 'D4', startTick: 1920, durationTick: 960, hand: 'right', voice: 1, staff: 'treble', velocity: 80, chordId: 'm3-ch' },
      { noteId: 'f-m3-r1b', midi: 65, spelledPitch: 'F4', startTick: 1920, durationTick: 960, hand: 'right', voice: 1, staff: 'treble', velocity: 80, chordId: 'm3-ch' },
      { noteId: 'f-m3-r1c', midi: 70, spelledPitch: 'Bb4', startTick: 1920, durationTick: 960, hand: 'right', voice: 1, staff: 'treble', velocity: 80, chordId: 'm3-ch' },
      { noteId: 'f-m3-l1', midi: 50, spelledPitch: 'D3', startTick: 1920, durationTick: 1920, hand: 'left', voice: 1, staff: 'bass', velocity: 72 },
    ],
    rests: [
      { restId: 'f-m1-l-rest', startTick: 0, durationTick: 480, hand: 'left', voice: 1, staff: 'bass' },
      { restId: 'f-m2-r-rest', startTick: 1680, durationTick: 240, hand: 'right', voice: 1, staff: 'treble' },
      { restId: 'f-m3-r-rest', startTick: 2880, durationTick: 960, hand: 'right', voice: 1, staff: 'treble' },
    ],
    pedalEvents: [],
    clips: [],
  });
}

describe('SongNotation 简谱与五线谱同源模型', () => {
  it('首小节显示实际音高、休止、左右手、八度点、下划线与键位', () => {
    const html = renderScore(TEST_SCORE, 0, { activeNoteIds: ['n-m01-low-00-60'] });
    expect(html).toContain('1=C4');
    expect(html).toContain('C 大调 · 4/4');
    expect(html).toContain('n-m01-low-00-60');
    expect(html).toContain('n-m01-upper-03-72');
    expect(html).toContain('休止 0.5 拍');
    expect(html).toContain('key-72');
    expect(html).toContain('data-underlines="2"');
    expect(html).toContain('data-current-measure="true"');
    expect(html).toContain('aria-current="true"');
    expect(numberedPitch(TEST_SCORE.notes.find(note => note.spelledPitch === 'C5')!)).toEqual({
      degree: 1,
      accidental: '',
      digit: '1',
      octave: 1,
    });
    expect(numberedPitch(TEST_SCORE.notes.find(note => note.spelledPitch === 'B3')!)).toEqual({
      degree: 7,
      accidental: '',
      digit: '7',
      octave: -1,
    });
  });

  it('保留变音拼写与尾小节全部五个和弦音，且和弦按高音在上排列', () => {
    expect(renderScore(TEST_SCORE, 5)).toContain('♯');
    const final = measureNotation(TEST_SCORE, 34);
    expect(final.flatMap(segment => segment.notes).map(note => note.midi).sort((a, b) => a - b)).toEqual([36, 48, 64, 67, 72]);
    expect(final.find(segment => segment.staff === 'treble')?.notes).toHaveLength(3);

    const html = renderScore(TEST_SCORE, 34);
    TEST_SCORE.notes.slice(-5).forEach(note => expect(html).toContain(note.noteId));
    expect(html).toContain('data-chord="true"');
    expect(html).toContain('data-chord-size="3"');
    // 高音 C5 在 G4 上方，G4 在 E4 上方
    expect(html.indexOf('n-m35-upper-00-72')).toBeLessThan(html.indexOf('n-m35-upper-00-67'));
    expect(html.indexOf('n-m35-upper-00-67')).toBeLessThan(html.indexOf('n-m35-upper-00-64'));
  });

  it('续音保持同一个 noteId 和原起音，840 tick 拆为附点八分加四分', () => {
    const source = TEST_SCORE.notes.find(note => note.noteId === 'n-m01-inner-01-64')!;
    const segments = measureNotation(TEST_SCORE, 0).filter(segment => segment.notes.includes(source));
    expect(segments.map(segment => [segment.startTick, segment.durationTick, segment.dots, segment.underlines])).toEqual([
      [120, 360, 1, 1],
      [480, 480, 0, 0],
    ]);
    expect(segments.every(segment => segment.notes[0].startTick === 120)).toBe(true);
    expect(renderScore(TEST_SCORE, 0)).toContain('延音不重弹');
  });

  it('简谱节奏计算正确区分下划线、附点与增时线（附点二分用两条增时线而非附点）', () => {
    expect(computeJianpuRhythm('1', 0)).toEqual({ underlines: 0, prolongDashes: 3, jianpuDots: 0, restCount: 4 });
    expect(computeJianpuRhythm('2', 1)).toEqual({ underlines: 0, prolongDashes: 2, jianpuDots: 0, restCount: 3 });
    expect(computeJianpuRhythm('2', 0)).toEqual({ underlines: 0, prolongDashes: 1, jianpuDots: 0, restCount: 2 });
    expect(computeJianpuRhythm('4', 1)).toEqual({ underlines: 0, prolongDashes: 0, jianpuDots: 1, restCount: 1 });
    expect(computeJianpuRhythm('8', 1)).toEqual({ underlines: 1, prolongDashes: 0, jianpuDots: 1, restCount: 1 });
    expect(computeJianpuRhythm('16', 0)).toEqual({ underlines: 2, prolongDashes: 0, jianpuDots: 0, restCount: 1 });
    expect(computeJianpuRhythm('32', 0)).toEqual({ underlines: 3, prolongDashes: 0, jianpuDots: 0, restCount: 1 });
    expect(computeJianpuRhythm('64', 0)).toEqual({ underlines: 4, prolongDashes: 0, jianpuDots: 0, restCount: 1 });
  });

  it('支持非 C 大调、小调、临时升降号与同小节还原号', () => {
    const gMajor = { tick: 0, tonic: 'G', mode: 'major' as const };
    const fMajor = { tick: 0, tonic: 'F', mode: 'major' as const };
    const dMinor = { tick: 0, tonic: 'D', mode: 'minor' as const };

    expect(jianpuKeyLabelFor(gMajor)).toBe('1=G4');
    expect(jianpuKeyLabelFor(dMinor)).toBe('1=F4 (Dm)');

    // G 大调中 F#4 是自然七级 7，F4 才是 ♭7
    expect(numberedPitch({ spelledPitch: 'F#4' }, gMajor)).toEqual({ degree: 7, accidental: '', digit: '7', octave: -1 });
    expect(numberedPitch({ spelledPitch: 'F4' }, gMajor)).toEqual({ degree: 7, accidental: '♭', digit: '♭7', octave: -1 });
    // F 大调中 Bb4 是自然四级 4，B4 才是 ♯4
    expect(numberedPitch({ spelledPitch: 'Bb4' }, fMajor)).toEqual({ degree: 4, accidental: '', digit: '4', octave: 0 });
    expect(numberedPitch({ spelledPitch: 'B4' }, fMajor)).toEqual({ degree: 4, accidental: '♯', digit: '♯4', octave: 0 });
    // D 小调（1=F4）中 D4=6，Bb4=4，C#5=♯5
    expect(numberedPitch({ spelledPitch: 'D4' }, dMinor)).toEqual({ degree: 6, accidental: '', digit: '6', octave: -1 });
    expect(numberedPitch({ spelledPitch: 'Bb4' }, dMinor)).toEqual({ degree: 4, accidental: '', digit: '4', octave: 0 });
    expect(numberedPitch({ spelledPitch: 'C#5' }, dMinor)).toEqual({ degree: 5, accidental: '♯', digit: '♯5', octave: 0 });
    // 重升与重降
    expect(numberedPitch({ spelledPitch: 'F##4' })).toEqual({ degree: 4, accidental: '𝄪', digit: '𝄪4', octave: 0 });
    expect(numberedPitch({ spelledPitch: 'Bbb4' })).toEqual({ degree: 7, accidental: '𝄫', digit: '𝄫7', octave: 0 });

    const rich = buildRichTestScore();
    const htmlM2 = renderScore(rich, 1);
    expect(htmlM2).toContain('1=G4');
    expect(htmlM2).toContain('data-underlines="3"'); // 三十二分音符 3 条下划线
    expect(htmlM2).toContain('♮'); // 同小节 C#4 后还原为 C4
    expect(htmlM2).toContain('不完整小节'); // m1 弱起小节同页展示

    const htmlM3 = renderScore(rich, 2);
    expect(htmlM3).toContain('1=F4 (Dm)');
    expect(htmlM3).toContain('4/4');
    expect(htmlM3).toContain('0 0'); // 二分休止符
  });

  it('分页固定按页切分，同页内切换当前小节只改变高亮目标', () => {
    const measures = buildScoreNotation(TEST_SCORE);
    const pages = paginateMeasures(measures, 2);
    expect(pages).toHaveLength(18);
    expect(pages[0].measures.map(m => m.measureNumber)).toEqual([1, 2]);
    expect(pages[1].measures.map(m => m.measureNumber)).toEqual([3, 4]);
    expect(pages[17].measures.map(m => m.measureNumber)).toEqual([35]);
    expect(pageIndexForMeasure(0, 2)).toBe(0);
    expect(pageIndexForMeasure(1, 2)).toBe(0);
    expect(pageIndexForMeasure(2, 2)).toBe(1);

    // 第 2 小节（index 1）仍在第 1 页，高亮应落在第 2 小节而非第 1 小节
    const htmlM2 = renderScore(TEST_SCORE, 1);
    expect(htmlM2).toContain('第 2 / 35 小节 · 第 1 / 18 页');
    expect(htmlM2).toContain('data-measure="1" data-current-measure="false"');
    expect(htmlM2).toContain('data-measure="2" data-current-measure="true"');
  });

  it('35 小节每个声部的 VexFlow 时值严格填满，简谱与五线谱覆盖全部 noteId 与 restId', () => {
    const allMeasures = buildScoreNotation(TEST_SCORE);
    const signature = notationContentSignature(allMeasures);
    expect(signature.noteIds).toHaveLength(TEST_SCORE.notes.length);
    expect(signature.restIds).toHaveLength(TEST_SCORE.rests.length);

    const ids = new Set<string>();
    const restIds = new Set<string>();
    allMeasures.forEach(measure => {
      measure.lanes.forEach(lane => {
        const tickables = lane.segments.map(segment => {
          segment.notes.forEach(note => ids.add(note.noteId));
          if (segment.rest) restIds.add(segment.rest.restId);
          return new StaveNote({
            keys: segment.notes.length
              ? segment.notes.map(note => `${note.spelledPitch.slice(0, -1).toLowerCase()}/${note.spelledPitch.at(-1)}`)
              : [lane.staff === 'treble' ? 'b/4' : 'd/3'],
            clef: lane.staff,
            duration: segment.duration + (segment.rest ? 'r' : ''),
            dots: segment.dots,
          });
        });
        const voice = new Voice({
          numBeats: measure.timeSignature.numerator,
          beatValue: measure.timeSignature.denominator,
        }).addTickables(tickables);
        expect(voice.isComplete(), `小节 ${measure.measureNumber} 声部 ${lane.key}`).toBe(true);
      });
    });

    expect([...ids].sort()).toEqual(signature.noteIds);
    expect([...restIds].sort()).toEqual(signature.restIds);
    expect(currentMeasure(TEST_SCORE, 1920)).toBe(1);
    expect(currentMeasure(TEST_SCORE, TEST_SCORE.durationTick)).toBe(34);
  });

  it('弱起小节、调号与拍号变化在五线谱模型下合法通过 VexFlow 校验', () => {
    const rich = buildRichTestScore();
    const measures = buildScoreNotation(rich);
    expect(measures[0].isPartial).toBe(true);
    expect(measures[1].isPartial).toBe(false);
    expect(measures[2].keyChanged).toBe(true);
    expect(measures[2].timeChanged).toBe(true);
    expect(measures[2].vexKeySignature).toBe('Dm');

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
        });
        if (measure.isPartial) voice.setMode(VoiceMode.SOFT);
        voice.addTickables(tickables);
        if (!measure.isPartial) {
          expect(voice.isComplete(), `小节 ${measure.measureNumber} 声部 ${lane.key}`).toBe(true);
        }
      });
    });
  });

  it('简谱与五线谱两种模式在同一位置渲染同一页与同源小节，不触发播放跳转', () => {
    const onSeek = vi.fn();
    const numberedHtml = renderToStaticMarkup(
      <SongNotation
        score={TEST_SCORE}
        currentTick={TEST_SCORE.measureStarts[5]}
        activeNoteIds={['n-m06-low-00-60']}
        mode="numbered"
        keyHint={midi => `key-${midi}`}
        onSeek={onSeek}
      />,
    );
    const staffHtml = renderToStaticMarkup(
      <SongNotation
        score={TEST_SCORE}
        currentTick={TEST_SCORE.measureStarts[5]}
        activeNoteIds={['n-m06-low-00-60']}
        mode="staff"
        keyHint={midi => `key-${midi}`}
        onSeek={onSeek}
      />,
    );

    expect(numberedHtml).toContain('data-notation-mode="numbered"');
    expect(numberedHtml).toContain('第 6 / 35 小节 · 第 3 / 18 页');
    expect(staffHtml).toContain('data-notation-mode="staff"');
    expect(staffHtml).toContain('第 6 / 35 小节 · 第 3 / 18 页');
    expect(staffHtml).toContain('高低音大谱表');
    expect(staffHtml).toContain('一键切换至简谱');
    expect(numberedHtml).toContain('一键切换至五线谱');
    expect(onSeek).not.toHaveBeenCalled();
  });

  it('支持片段小节切片、谱面缩放、A/B 循环高亮与非当前声部弱化', () => {
    const html = renderToStaticMarkup(
      <SongNotation
        score={TEST_SCORE}
        currentTick={0}
        activeNoteIds={['n-m01-low-00-60']}
        mode="numbered"
        measureRange={{ startMeasure: 1, endMeasure: 8 }}
        loopRange={{ startMeasure: 1, endMeasure: 2 }}
        activeHand="right"
        zoom={1.3}
        keyHint={midi => `key-${midi}`}
        onSeek={() => {}}
      />,
    );
    expect(html).toContain('data-notation-zoom="1.3"');
    expect(html).toContain('--notation-zoom:1.3');
    expect(html).toContain('130%');
    expect(html).toContain('第 1 小节（1–8） · 第 1 / 4 页');
    expect(html).toContain('data-in-loop="true"');
    expect(html).toContain('is-muted-hand');
  });
});
