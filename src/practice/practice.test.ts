import { describe, expect, it } from 'vitest';
import { TEST_SCORE, resolvePracticeRange } from '@/content';
import { noteGroups, PracticeCursor, practiceHandFromSwitches, toggleHandSwitch } from './index';

describe('照谱逐音练习', () => {
  it('首小节按真实起音 C4 E4 G4 C5 E5 推进，错音不跳过', () => {
    const cursor = new PracticeCursor(noteGroups(TEST_SCORE));
    expect(cursor.current?.notes.map(note => note.midi)).toEqual([60]);
    expect(cursor.strike(62)).toBe('wrong');
    expect(cursor.current?.tick).toBe(0);
    for (const [index, midi] of [60, 64, 67, 72, 76].entries()) {
      expect(cursor.current?.tick).toBe(index * 120);
      expect(cursor.strike(midi)).toBe('advanced');
    }
    expect(cursor.current?.tick).toBe(600);
  });
  it('左右手共用音高也按手部识别，重复按错手不会推进', () => {
    const cursor = new PracticeCursor(noteGroups(TEST_SCORE));
    expect(cursor.strike(60, 'right')).toBe('wrong');
    expect(cursor.current?.tick).toBe(0);
    expect(cursor.strike(60, 'left')).toBe('advanced');
    expect(cursor.current?.tick).toBe(120);
  });
  it('保留所有实际击键，连音线不会生成额外按键', () => {
    const groups = noteGroups(TEST_SCORE);
    expect(groups.flatMap(group => group.notes).length).toBe(TEST_SCORE.notes.length);
    const firstInner = TEST_SCORE.notes.find(note => note.tieOffsetsTick)!;
    expect(groups.find(group => group.tick === firstInner.startTick)?.notes).toContainEqual(firstInner);
    expect(groups.filter(group => group.notes.some(note => note.noteId === firstInner.noteId))).toHaveLength(1);
  });
  it('只练右手跳过左手起音，尾和弦收齐后才完成', () => {
    const right = new PracticeCursor(noteGroups(TEST_SCORE, 'right'));
    expect(right.current?.notes.map(note => note.midi)).toEqual([67]);
    const cursor = new PracticeCursor(noteGroups(TEST_SCORE));
    cursor.seek(TEST_SCORE.measureStarts.at(-1)!);
    const chord = cursor.current!.notes;
    expect(chord.length).toBe(5);
    chord.forEach((note, index) => expect(cursor.strike(note.midi)).toBe(index === chord.length - 1 ? 'complete' : 'partial'));
    expect(cursor.complete).toBe(true);
    cursor.seek(0);
    expect(cursor.current?.tick).toBe(0);
  });
  it('热门片段可完整跟练到底，且所有音符直接引用完整谱原对象', () => {
    const clip = resolvePracticeRange(TEST_SCORE, 'opening-8-bars');
    const groups = noteGroups(TEST_SCORE, 'both', clip);
    const clipNotes = groups.flatMap(group => group.notes);
    expect(clipNotes).toHaveLength(128);
    expect(clipNotes.every(note => note.startTick >= clip.startTick && note.startTick < clip.endTick)).toBe(true);
    clipNotes.forEach((note, idx) => expect(note).toBe(TEST_SCORE.notes[idx]));

    const cursor = new PracticeCursor(groups);
    let struck = 0;
    while (!cursor.complete) {
      const target = cursor.remaining[0];
      const status = cursor.strike(target.midi, target.hand);
      struck++;
      expect(status === 'advanced' || status === 'partial' || status === 'complete').toBe(true);
    }
    expect(struck).toBe(128);
    expect(cursor.complete).toBe(true);
  });
  it('左右手开关可独立切换并确保至少保留一只手开启', () => {
    const both = { left: true, right: true };
    expect(practiceHandFromSwitches(both)).toBe('both');

    const onlyRight = toggleHandSwitch(both, 'left');
    expect(onlyRight).toEqual({ switches: { left: false, right: true }, hand: 'right', changed: true });

    const blocked = toggleHandSwitch(onlyRight.switches, 'right');
    expect(blocked).toEqual({ switches: { left: false, right: true }, hand: 'right', changed: false });

    const restored = toggleHandSwitch(onlyRight.switches, 'left');
    expect(restored).toEqual({ switches: { left: true, right: true }, hand: 'both', changed: true });

    const onlyLeft = toggleHandSwitch(restored.switches, 'right');
    expect(onlyLeft).toEqual({ switches: { left: true, right: false }, hand: 'left', changed: true });

    const clip = resolvePracticeRange(TEST_SCORE, 'opening-8-bars');
    const leftClip = noteGroups(TEST_SCORE, onlyLeft.hand, clip);
    expect(leftClip.flatMap(group => group.notes).every(note => note.hand === 'left')).toBe(true);
    expect(leftClip).toHaveLength(32);
  });
});
