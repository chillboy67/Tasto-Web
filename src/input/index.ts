import type { Hand, ScoreNote } from '@/score';
import { formatKeyLabel, type KeyboardLayoutId } from './keyboardLayout';
export type KeyMapPresetId = 'default_home_row' | 'dual_octave' | 'split_hands';
export interface KeyBinding { code: string; semitoneOffset: number; hand?: Hand }
export interface ActiveVoiceRecord { code: string; midi: number; voiceId: string; hand?: Hand; noteId?: string }
export const DEFAULT_BASE_OCTAVE = 4;
export const INPUT_MODULE_STATUS = 'ready' as const;
export const MIN_BASE_OCTAVE = 1;
export const MAX_BASE_OCTAVE = 6;

const white = [0, 2, 4, 5, 7, 9, 11];
const black = [1, 3, 6, 8, 10];
function bindings(codes: string[], offsets: number[]): KeyBinding[] {
  return codes.map((code, index) => ({ code, semitoneOffset: offsets[index] }));
}
export const KEY_PRESETS: Record<KeyMapPresetId, KeyBinding[]> = {
  split_hands: [],
  default_home_row: [
    ...bindings(['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon'], [...white, 12, 14, 16]),
    ...bindings(['KeyW', 'KeyE', 'KeyT', 'KeyY', 'KeyU', 'KeyO', 'KeyP'], [...black, 13, 15]),
  ],
  dual_octave: [
    ...bindings(['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM'], white),
    ...bindings(['KeyS', 'KeyD', 'KeyG', 'KeyH', 'KeyJ'], black),
    ...bindings(['KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU'], white.map(offset => offset + 12)),
    ...bindings(['Digit2', 'Digit3', 'Digit5', 'Digit6', 'Digit7'], black.map(offset => offset + 12)),
  ],
};

export const HAND_CODES = {
  left: ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyT', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Backquote'],
  right: ['KeyN', 'KeyM', 'Comma', 'Period', 'Slash', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'Semicolon', 'Quote', 'KeyY', 'KeyU', 'KeyI', 'KeyO', 'KeyP', 'BracketLeft', 'BracketRight', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus', 'Equal', 'Backslash'],
};
export function splitHandBindings(notes: Pick<ScoreNote, 'midi' | 'hand'>[], octave: number): KeyBinding[] {
  return (['left', 'right'] as const).flatMap(hand => {
    const pitches = [...new Set(notes.filter(note => note.hand === hand).map(note => note.midi))].sort((a, b) => a - b);
    if (pitches.length > HAND_CODES[hand].length) throw new Error('当前声部超出分区键位容量');
    return pitches.map((midi, index) => ({ code: HAND_CODES[hand][index], semitoneOffset: midi - (octave + 1) * 12, hand }));
  });
}

// 保留用户选择的主键位，再用空闲物理键补齐歌曲实际出现的音高。
export function completeSongBindings(map: KeyBinding[], octave: number, pitches: number[]): KeyBinding[] {
  const base = (octave + 1) * 12;
  const required = new Set(pitches);
  const codes = [...new Set([
    ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(letter => `Key${letter}`),
    ...'1234567890'.split('').map(digit => `Digit${digit}`),
    'Comma', 'Period', 'Slash', 'Semicolon', 'Quote', 'BracketLeft', 'BracketRight', 'Backslash', 'Minus', 'Equal', 'Backquote',
  ])];
  const missing = [...required].filter(midi => !map.some(binding => base + binding.semitoneOffset === midi)).length;
  const result = map.filter(binding => missing <= codes.length - map.length || required.has(base + binding.semitoneOffset))
    .map(binding => ({ ...binding }));
  const available = [
    ...'ZXCVBNMQRIOPASDFGHJKLWETYU'.split('').map(letter => `Key${letter}`),
    ...'1234567890'.split('').map(digit => `Digit${digit}`),
    'Comma', 'Period', 'Slash', 'Semicolon', 'Quote', 'BracketLeft', 'BracketRight', 'Backslash', 'Minus', 'Equal', 'Backquote',
  ].filter(code => !result.some(binding => binding.code === code));
  for (const midi of [...new Set(pitches)].sort((a, b) => a - b)) {
    if (result.some(binding => base + binding.semitoneOffset === midi)) continue;
    const code = available.shift();
    if (!code) throw new Error('歌曲音高超出电脑键盘可分配数量');
    result.push({ code, semitoneOffset: midi - base });
  }
  return result;
}

export interface SafeSongBindingsResult {
  bindings: KeyBinding[];
  unmappedCount: number;
  totalRequired: number;
}

/**
 * 面向宽音域导入曲目的安全映射入口：
 * 正常曲目直接沿用 splitHandBindings / completeSongBindings；
 * 若外部导入的曲目音高数超过电脑键盘物理键容量，优先为最高频音高分配键位而不崩溃。
 */
export function resolveSongBindingsSafe(
  preset: KeyMapPresetId,
  presetMap: KeyBinding[],
  notes: Pick<ScoreNote, 'midi' | 'hand'>[],
  octave: number,
): SafeSongBindingsResult {
  const base = (octave + 1) * 12;
  if (preset === 'split_hands') {
    if (presetMap.length > 0) {
      return { bindings: presetMap, unmappedCount: 0, totalRequired: presetMap.length };
    }
    try {
      const full = splitHandBindings(notes, octave);
      return { bindings: full, unmappedCount: 0, totalRequired: full.length };
    } catch {
      let unmapped = 0;
      let total = 0;
      const result: KeyBinding[] = [];
      for (const hand of ['left', 'right'] as const) {
        const freq = new Map<number, number>();
        for (const note of notes) {
          if (note.hand === hand) freq.set(note.midi, (freq.get(note.midi) ?? 0) + 1);
        }
        total += freq.size;
        const limit = HAND_CODES[hand].length;
        const selected = [...freq.entries()]
          .sort((a, b) => b[1] - a[1] || a[0] - b[0])
          .slice(0, limit)
          .map(([midi]) => midi)
          .sort((a, b) => a - b);
        unmapped += Math.max(0, freq.size - selected.length);
        selected.forEach((midi, idx) => {
          result.push({ code: HAND_CODES[hand][idx], semitoneOffset: midi - base, hand });
        });
      }
      return { bindings: result, unmappedCount: unmapped, totalRequired: total };
    }
  }

  const uniquePitches = [...new Set(notes.map(n => n.midi))];
  try {
    const full = completeSongBindings(presetMap, octave, uniquePitches);
    return { bindings: full, unmappedCount: 0, totalRequired: uniquePitches.length };
  } catch {
    const freq = new Map<number, number>();
    for (const note of notes) freq.set(note.midi, (freq.get(note.midi) ?? 0) + 1);
    const top47 = [...freq.entries()]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, 47)
      .map(([midi]) => midi);
    const bindings = completeSongBindings([], octave, top47);
    return {
      bindings,
      unmappedCount: Math.max(0, uniquePitches.length - top47.length),
      totalRequired: uniquePitches.length,
    };
  }
}

export function keyLabel(
  code: string,
  layout: KeyboardLayoutId = 'qwerty',
  detectedMap?: ReadonlyMap<string, string> | null,
) {
  return formatKeyLabel(code, layout, detectedMap);
}
export function noteLabel(midi: number) {
  return `${['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'][midi % 12]}${Math.floor(midi / 12) - 1}`;
}
export function isAssignableCode(code: string) {
  return /^(Key[A-Z]|Digit[0-9]|Semicolon|Quote|Comma|Period|Slash|Backslash|BracketLeft|BracketRight|Minus|Equal|Backquote)$/.test(code);
}
export function isInputTarget(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="dialog"], [aria-modal="true"]');
}

export function remapKey(map: KeyBinding[], offset: number, code: string, resolution: 'swap' | 'overwrite', hand?: Hand): KeyBinding[] {
  const target = (binding: KeyBinding) => binding.semitoneOffset === offset && binding.hand === hand;
  const previous = map.find(target)?.code;
  return map.filter(binding => !target(binding) && (binding.code !== code || (resolution === 'swap' && previous)))
    .map(binding => binding.code === code ? { ...binding, code: previous! } : { ...binding })
    .concat({ code, semitoneOffset: offset, ...(hand ? { hand } : {}) });
}

export interface LiveVoiceOutput {
  noteOn(midi: number, velocity?: number): string | undefined;
  noteOff(voiceId: string): void;
  silence(): void;
}
interface KeyEvent {
  code: string; repeat: boolean; isComposing: boolean; keyCode?: number;
  ctrlKey: boolean; metaKey: boolean; altKey: boolean; preventDefault(): void;
}

// 按输入来源保存实际 voice，避免切八度或同音重叠时松错声音；自由弹奏支持 Space 作为延音踏板。
export class KeyboardManager {
  private readonly voices = new Map<string, ActiveVoiceRecord>();
  private readonly sustainedVoices = new Map<string, string>();
  private enabled = false;
  private map = KEY_PRESETS.default_home_row;
  private octave = DEFAULT_BASE_OCTAVE;
  private allowOctaveShift = true;
  private allowSpaceSustain = false;
  private sustainPedalDown = false;

  constructor(private readonly audio: LiveVoiceOutput, private readonly onChange: (voices: ActiveVoiceRecord[]) => void,
    private readonly onOctave: (octave: number) => void, private readonly onExit: () => void,
    private readonly onStrike?: (midi: number, hand?: Hand) => ScoreNote | undefined,
    private readonly onSustainChange?: (down: boolean) => void) {}

  configure(map: KeyBinding[], octave: number, allowOctaveShift = true, allowSpaceSustain = false) {
    this.allNotesOff();
    this.allowOctaveShift = allowOctaveShift;
    this.allowSpaceSustain = allowSpaceSustain;
    this.map = map;
    this.octave = Math.min(MAX_BASE_OCTAVE, Math.max(MIN_BASE_OCTAVE, octave));
  }
  setEnabled(enabled: boolean) {
    if (!enabled) this.allNotesOff();
    this.enabled = enabled;
  }
  isSustainPedalDown() {
    return this.sustainPedalDown;
  }
  keyDown(event: KeyEvent, blocked = false) {
    if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey) {
      this.allNotesOff();
      return;
    }
    if (!this.enabled || blocked || event.repeat) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      this.setEnabled(false);
      this.onExit();
      return;
    }
    if (this.allowSpaceSustain && event.code === 'Space') {
      event.preventDefault();
      if (!this.sustainPedalDown) {
        this.sustainPedalDown = true;
        this.onSustainChange?.(true);
      }
      return;
    }
    if (this.allowOctaveShift && (event.code === 'ArrowLeft' || event.code === 'ArrowRight')) {
      event.preventDefault();
      const next = Math.min(MAX_BASE_OCTAVE, Math.max(MIN_BASE_OCTAVE, this.octave + (event.code === 'ArrowRight' ? 1 : -1)));
      this.configure(this.map, next, this.allowOctaveShift, this.allowSpaceSustain);
      this.onOctave(next);
      return;
    }
    const binding = this.map.find(item => item.code === event.code);
    if (!binding) return;
    event.preventDefault();
    this.press(`key:${event.code}`, (this.octave + 1) * 12 + binding.semitoneOffset, binding.hand);
  }
  keyUp(code: string) {
    if (code === 'Space' && this.sustainPedalDown) {
      this.sustainPedalDown = false;
      for (const voiceId of this.sustainedVoices.values()) {
        this.audio.noteOff(voiceId);
      }
      this.sustainedVoices.clear();
      this.onSustainChange?.(false);
      return;
    }
    this.release(`key:${code}`);
  }
  press(source: string, midi: number, hand?: Hand) {
    if (!this.enabled || midi < 21 || midi > 108 || this.voices.has(source)) return;
    const sustained = this.sustainedVoices.get(source);
    if (sustained) {
      this.audio.noteOff(sustained);
      this.sustainedVoices.delete(source);
    }
    const voiceId = this.audio.noteOn(midi);
    if (voiceId === undefined) return;
    const note = this.onStrike?.(midi, hand);
    this.voices.set(source, { code: source, midi, voiceId, hand: hand ?? note?.hand, noteId: note?.noteId });
    this.publish();
  }
  release(source: string) {
    const voice = this.voices.get(source);
    if (!voice) return;
    this.voices.delete(source);
    if (this.sustainPedalDown) {
      this.sustainedVoices.set(source, voice.voiceId);
    } else {
      this.audio.noteOff(voice.voiceId);
    }
    this.publish();
  }
  allNotesOff() {
    const wasSustain = this.sustainPedalDown;
    this.audio.silence();
    this.voices.clear();
    this.sustainedVoices.clear();
    this.sustainPedalDown = false;
    if (wasSustain) this.onSustainChange?.(false);
    this.publish();
  }
  private publish() { this.onChange([...this.voices.values()]); }
}

export * from './keyboardLayout';
export * from './midiDevice';
