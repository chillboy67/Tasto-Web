import type { Hand, ScoreModel, ScoreNote } from '@/score';

export type PracticeMode = 'demo' | 'free_follow' | 'wait_for_note';
export type PracticeHand = 'both' | Hand;
export interface HandSwitches { left: boolean; right: boolean }
export interface TickRange { startTick: number; endTick: number }

export const PRACTICE_MODULE_STATUS = 'ready' as const;
export interface NoteGroup { tick: number; notes: ScoreNote[] }

export function handSwitchesFromPracticeHand(hand: PracticeHand): HandSwitches {
  return {
    left: hand === 'both' || hand === 'left',
    right: hand === 'both' || hand === 'right',
  };
}

export function practiceHandFromSwitches(switches: HandSwitches): PracticeHand {
  if (switches.left && switches.right) return 'both';
  if (switches.left) return 'left';
  if (switches.right) return 'right';
  return 'both';
}

/**
 * 切换单只手开关，确保至少保留一只手开启，避免无音符可跟练。
 */
export function toggleHandSwitch(
  current: HandSwitches,
  hand: Hand,
): { switches: HandSwitches; hand: PracticeHand; changed: boolean } {
  const next: HandSwitches = { ...current, [hand]: !current[hand] };
  if (!next.left && !next.right) {
    return { switches: current, hand: practiceHandFromSwitches(current), changed: false };
  }
  return { switches: next, hand: practiceHandFromSwitches(next), changed: true };
}

/**
 * 从完整谱直接按区间与手部分组；每个 NoteGroup 直接引用 score.notes 中的原音符对象。
 */
export function noteGroups(
  score: ScoreModel,
  hand: PracticeHand = 'both',
  range?: TickRange,
): NoteGroup[] {
  const startTick = range?.startTick ?? 0;
  const endTick = range?.endTick ?? score.durationTick;
  const groups = new Map<number, ScoreNote[]>();
  for (const note of score.notes) {
    if (note.startTick < startTick || note.startTick >= endTick) continue;
    if (hand !== 'both' && note.hand !== hand) continue;
    const notes = groups.get(note.startTick) ?? [];
    notes.push(note);
    groups.set(note.startTick, notes);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([tick, notes]) => ({ tick, notes }));
}

// 只按谱面实际起音推进；延音线的续音不会变成额外击键。
export class PracticeCursor {
  private index = 0;
  private readonly matched = new Set<string>();
  constructor(readonly groups: NoteGroup[]) {}
  get current() { return this.groups[this.index]; }
  get complete() { return this.index >= this.groups.length; }
  seek(tick: number) {
    const next = this.groups.findIndex(group => group.tick >= tick);
    this.index = next < 0 ? this.groups.length : next;
    this.matched.clear();
  }
  get remaining() { return this.current?.notes.filter(note => !this.matched.has(note.noteId)) ?? []; }
  match(midi: number, hand?: Hand) {
    return this.remaining.find(note => note.midi === midi && (!hand || note.hand === hand));
  }
  strike(midi: number, hand?: Hand): 'wrong' | 'partial' | 'advanced' | 'complete' {
    const note = this.match(midi, hand);
    if (!note) return 'wrong';
    this.matched.add(note.noteId);
    if (!this.current!.notes.every(item => this.matched.has(item.noteId))) return 'partial';
    this.index++;
    this.matched.clear();
    return this.complete ? 'complete' : 'advanced';
  }
}

/**
 * 分手练习伴奏：返回在 [fromTick, toTick) 区间内属于“非练习手”的谱面音符，
 * 用于用户在等待模式单手练习时由系统自动弹奏另一只手伴奏。
 */
export function accompanimentNotesBetween(
  score: ScoreModel,
  practiceHand: PracticeHand,
  fromTick: number,
  toTick: number,
): ScoreNote[] {
  if (practiceHand === 'both' || toTick <= fromTick) return [];
  const otherHand: Hand = practiceHand === 'right' ? 'left' : 'right';
  return score.notes.filter(
    note => note.hand === otherHand && note.startTick >= fromTick && note.startTick < toTick,
  );
}

export * from './scoring';
