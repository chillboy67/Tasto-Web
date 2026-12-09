import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TEST_SCORE as score } from '@/content';
import { KeyboardManager, type ActiveVoiceRecord } from '@/input';
import { noteGroups, PracticeCursor } from '@/practice';
import { FallingNotes } from './FallingNotes';

const keys = Array.from({ length: 88 }, (_, i) => ({ midi: i + 21, left: i, width: 1 }));

describe('起音、落块与按键同源', () => {
  it('逐音核对全谱的待弹块、起音块和松键，系统重复输入不增加音符', () => {
    const cursor = new PracticeCursor(noteGroups(score));
    let voices: ActiveVoiceRecord[] = [];
    let onsets = 0;
    const manager = new KeyboardManager({ noteOn: () => String(++onsets), noteOff() {}, silence() {} },
      active => { voices = active; }, () => {}, () => {}, (midi, hand) => {
        const match = cursor.match(midi, hand);
        cursor.strike(midi, hand);
        return match;
      });
    manager.setEnabled(true);
    const frame = () => renderToStaticMarkup(<FallingNotes score={score} tick={cursor.current?.tick ?? score.durationTick}
      hand="both" targets={cursor.remaining} keys={keys} keyHint={String} voices={voices} active bpm={120} />);
    for (const group of cursor.groups) {
      for (const note of group.notes) {
        expect(frame().match(new RegExp(`data-note-id="${note.noteId}"`, 'g'))).toHaveLength(1);
        manager.press(note.noteId, note.midi, note.hand);
        manager.press(note.noteId, note.midi, note.hand);
        expect(voices.at(-1)).toMatchObject({ midi: note.midi, noteId: note.noteId, hand: note.hand });
        const html = frame();
        expect(html).toContain(`data-voice-id="${onsets}" data-note-id="${note.noteId}" data-midi="${note.midi}"`);
        expect(html.match(new RegExp(`data-note-id="${note.noteId}"`, 'g'))).toHaveLength(1);
      }
      for (const note of group.notes) manager.release(note.noteId);
      expect(voices).toHaveLength(0);
    }
    expect(onsets).toBe(score.notes.length);
    expect(cursor.complete).toBe(true);
  });

  it('同一音高的双手齐奏需两次起音，未指定手的输入只匹配剩余的一音', () => {
    const left = { ...score.notes[0], hand: 'left' as const };
    const right = { ...left, hand: 'right' as const, noteId: 'right' };
    const cursor = new PracticeCursor([{ tick: left.startTick, notes: [left, right] }]);
    expect(cursor.strike(left.midi)).toBe('partial');
    expect(cursor.strike(left.midi, 'left')).toBe('wrong');
    expect(cursor.match(left.midi)).toBe(right);
    expect(cursor.strike(left.midi)).toBe('complete');
  });

  it('片段模式下落块只显示片段边界内的音符，不泄漏下一小节事件', () => {
    const bar8Start = score.measureStarts[7];
    const clipEnd = score.measureStarts[8];
    const bar8Notes = score.notes.filter(note => note.startTick >= bar8Start && note.startTick < clipEnd);
    const bar9First = score.notes.find(note => note.startTick >= clipEnd)!;
    const html = renderToStaticMarkup(
      <FallingNotes
        score={score}
        tick={bar8Start}
        targets={[bar8Notes[0]]}
        hand="both"
        bpm={72}
        range={{ startTick: 0, endTick: clipEnd }}
        keys={keys}
        keyHint={String}
        voices={[]}
        active
      />,
    );
    expect(html).toContain(`data-note-id="${bar8Notes[0].noteId}"`);
    expect(html).not.toContain(`data-note-id="${bar9First.noteId}"`);
  });
});
