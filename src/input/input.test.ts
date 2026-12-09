import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KEY_PRESETS, KeyboardManager, MAX_BASE_OCTAVE, MIN_BASE_OCTAVE, HAND_CODES, splitHandBindings, completeSongBindings, remapKey } from './index';
import { TEST_SCORE } from '@/content';

const event = (code: string, extra = {}) => ({ code, repeat: false, isComposing: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault: vi.fn(), ...extra });
let serial = 0;
const audio = { noteOn: vi.fn<(midi: number) => string | undefined>(() => `voice-${++serial}`), noteOff: vi.fn(), silence: vi.fn() };
const changed = vi.fn();
const octave = vi.fn();
const exit = vi.fn();
let manager: KeyboardManager;
beforeEach(() => {
  vi.clearAllMocks(); serial = 0;
  audio.noteOn.mockImplementation(() => `voice-${++serial}`);
  manager = new KeyboardManager(audio, changed, octave, exit);
  manager.setEnabled(true);
});

describe('自由弹奏输入生命周期', () => {
  it('默认 A=C4，多键独立，重复事件不重复起音', () => {
    manager.keyDown(event('KeyA'));
    manager.keyDown(event('KeyS'));
    manager.keyDown(event('KeyA', { repeat: true }));
    manager.keyDown(event('KeyA'));
    expect(audio.noteOn.mock.calls).toEqual([[60], [62]]);
    manager.keyUp('KeyA');
    expect(audio.noteOff).toHaveBeenCalledExactlyOnceWith('voice-1');
    expect(changed).toHaveBeenLastCalledWith([expect.objectContaining({ midi: 62, voiceId: 'voice-2' })]);
    manager.keyUp('KeyS');
    expect(changed).toHaveBeenLastCalledWith([]);
  });
  it('双八度物理键映射互斥且含全部半音', () => {
    manager.configure(KEY_PRESETS.dual_octave, 4);
    for (const binding of KEY_PRESETS.dual_octave) manager.keyDown(event(binding.code));
    expect(audio.noteOn.mock.calls.map(call => call[0]).sort((a, b) => a - b)).toEqual(Array.from({ length: 24 }, (_, i) => i + 60));
    manager.keyDown(event('KeyA'));
    expect(audio.noteOn).toHaveBeenCalledTimes(24);
  });
  it('键盘与鼠标按同音时分别释放各自 voice', () => {
    manager.keyDown(event('KeyA'));
    manager.press('pointer:1', 60);
    manager.keyUp('KeyA');
    expect(audio.noteOff).toHaveBeenLastCalledWith('voice-1');
    expect(changed).toHaveBeenLastCalledWith([expect.objectContaining({ midi: 60, voiceId: 'voice-2' })]);
    manager.release('pointer:1');
    manager.release('pointer:1');
    expect(audio.noteOff).toHaveBeenCalledTimes(2);
    expect(audio.noteOff).toHaveBeenLastCalledWith('voice-2');
  });
  it('切八度和换键清音，旧 keyup 不释放新 voice', () => {
    manager.keyDown(event('KeyA'));
    manager.keyDown(event('ArrowRight'));
    expect(octave).toHaveBeenLastCalledWith(5);
    expect(changed).toHaveBeenLastCalledWith([]);
    manager.keyUp('KeyA');
    expect(audio.noteOff).not.toHaveBeenCalled();
    manager.keyDown(event('KeyA'));
    expect(audio.noteOn).toHaveBeenLastCalledWith(72);
    manager.configure(KEY_PRESETS.dual_octave, 4);
    manager.keyUp('KeyA');
    expect(changed).toHaveBeenLastCalledWith([]);
  });
  it('八度到钢琴有效边界停止', () => {
    manager.configure(KEY_PRESETS.dual_octave, MIN_BASE_OCTAVE);
    manager.keyDown(event('ArrowLeft'));
    expect(octave).toHaveBeenLastCalledWith(MIN_BASE_OCTAVE);
    manager.configure(KEY_PRESETS.dual_octave, MAX_BASE_OCTAVE);
    manager.keyDown(event('ArrowRight'));
    expect(octave).toHaveBeenLastCalledWith(MAX_BASE_OCTAVE);
  });
  it.each([{ isComposing: true }, { keyCode: 229 }, { ctrlKey: true }, { metaKey: true }, { altKey: true }])('输入法或系统组合键清除按压 %o', extra => {
    manager.keyDown(event('KeyA'));
    manager.keyDown(event('KeyS', extra));
    expect(audio.noteOn).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenLastCalledWith([]);
  });
  it('输入框不捕获，keyup 仍释放此前按下的原 voice', () => {
    manager.keyDown(event('KeyA'));
    const blocked = event('KeyS');
    manager.keyDown(blocked, true);
    expect(blocked.preventDefault).not.toHaveBeenCalled();
    manager.keyUp('KeyA');
    expect(audio.noteOff).toHaveBeenLastCalledWith('voice-1');
  });
  it('停止或失焦后释放全部按压且不会重播迟到事件', () => {
    manager.keyDown(event('KeyA'));
    manager.press('pointer:1', 60);
    manager.setEnabled(false);
    manager.keyUp('KeyA');
    manager.release('pointer:1');
    manager.keyDown(event('KeyS'));
    expect(audio.silence).toHaveBeenCalledOnce();
    expect(changed).toHaveBeenLastCalledWith([]);
    expect(audio.noteOn).toHaveBeenCalledTimes(2);
    manager.setEnabled(true);
    manager.keyDown(event('KeyS', { repeat: true }));
    expect(audio.noteOn).toHaveBeenCalledTimes(2);
  });
  it('Esc 退出，未就绪的音频不产生虚假高亮', () => {
    audio.noteOn.mockReturnValue(undefined);
    manager.keyDown(event('KeyA'));
    expect(changed).not.toHaveBeenCalled();
    manager.keyDown(event('Escape'));
    expect(exit).toHaveBeenCalledOnce();
    expect(changed).toHaveBeenLastCalledWith([]);
  });
});

describe('左右手分区', () => {
  it('左手19音与右手22音使用完全隔离的键区，同音也有独立键', () => {
    const map = splitHandBindings(TEST_SCORE.notes, 4);
    expect(map.filter(binding => binding.hand === 'left')).toHaveLength(19);
    expect(map.filter(binding => binding.hand === 'right')).toHaveLength(22);
    expect(new Set(map.map(binding => binding.code)).size).toBe(41);
    for (const binding of map) expect(HAND_CODES[binding.hand!]).toContain(binding.code);
    const shared = map.filter(binding => binding.semitoneOffset === 0);
    expect(shared.map(binding => binding.hand).sort()).toEqual(['left', 'right']);
    const onStrike = vi.fn();
    manager = new KeyboardManager(audio, changed, octave, exit, onStrike);
    manager.configure(map, 4); manager.setEnabled(true);
    manager.keyDown(event(shared[0].code));
    manager.keyDown(event(shared[1].code));
    expect(audio.noteOn.mock.calls).toEqual([[60], [60]]);
    expect(onStrike.mock.calls).toEqual([[60, 'left'], [60, 'right']]);
    manager.keyUp(shared[0].code);
    expect(changed).toHaveBeenLastCalledWith([expect.objectContaining({ midi: 60, voiceId: 'voice-2' })]);
    manager.keyUp(shared[1].code);
    expect(changed).toHaveBeenLastCalledWith([]);
  });
});

describe('歌曲全音域电脑键', () => {
  it.each([1, 2, 3, 4, 5, 6])('八度 %s 下完整补键不会耗尽键位并崩溃', octave => {
    const pitches = [...new Set(TEST_SCORE.notes.map(note => note.midi))];
    for (const preset of ['default_home_row', 'dual_octave'] as const) {
      const map = completeSongBindings(KEY_PRESETS[preset], octave, pitches);
      expect(new Set(map.map(binding => binding.code)).size).toBe(map.length);
      expect(map.length).toBeLessThanOrEqual(47);
      for (const midi of pitches) expect(map.some(binding => binding.semitoneOffset + (octave + 1) * 12 === midi)).toBe(true);
    }
  });
  it('歌曲模式忽略方向键八度切换，A始终C4', () => {
    manager.configure(KEY_PRESETS.default_home_row, 4, false);
    for (let i = 0; i < 30; i++) manager.keyDown(event('ArrowRight'));
    manager.keyDown(event('KeyA'));
    expect(audio.noteOn).toHaveBeenLastCalledWith(60);
    expect(octave).not.toHaveBeenCalled();
  });
  it.each(['default_home_row', 'dual_octave'] as const)('%s 保留预设且为32个实际音高分配唯一键', preset => {
    const original = KEY_PRESETS[preset];
    const pitches = [...new Set(TEST_SCORE.notes.map(note => note.midi))];
    const map = completeSongBindings(original, 4, pitches);
    expect(pitches).toHaveLength(32);
    expect(map.slice(0, original.length)).toEqual(original);
    expect(new Set(map.map(binding => binding.code)).size).toBe(map.length);
    expect(new Set(map.map(binding => binding.semitoneOffset)).size).toBe(map.length);
    for (const midi of pitches) {
      const binding = map.find(binding => binding.semitoneOffset + 60 === midi);
      expect(binding, `缺少 MIDI ${midi} 的电脑键`).toBeDefined();
      manager.configure(map, 4);
      manager.keyDown(event(binding!.code));
      expect(audio.noteOn).toHaveBeenLastCalledWith(midi);
      manager.keyUp(binding!.code);
    }
    expect(KEY_PRESETS[preset]).toEqual(original);
  });
});

describe('改键冲突', () => {
  it('同音分手改键只修改指定手部，不丢另只手', () => {
    const map = splitHandBindings(TEST_SCORE.notes, 4);
    const right = map.find(binding => binding.semitoneOffset === 0 && binding.hand === 'right')!;
    const remapped = remapKey(map, 0, 'Backquote', 'overwrite', 'left');
    expect(remapped.find(binding => binding.semitoneOffset === 0 && binding.hand === 'right')).toEqual(right);
    expect(remapped.find(binding => binding.semitoneOffset === 0 && binding.hand === 'left')?.code).toBe('Backquote');
    expect(new Set(remapped.map(binding => binding.code)).size).toBe(remapped.length);
  });
  it('交换保留两个音，覆盖解除旧音，恢复预设不受突变影响', () => {
    const original = structuredClone(KEY_PRESETS.default_home_row);
    const swapped = remapKey(original, 0, 'KeyS', 'swap');
    expect(swapped.find(binding => binding.semitoneOffset === 0)?.code).toBe('KeyS');
    expect(swapped.find(binding => binding.semitoneOffset === 2)?.code).toBe('KeyA');
    const overwritten = remapKey(original, 0, 'KeyS', 'overwrite');
    expect(overwritten.some(binding => binding.semitoneOffset === 2)).toBe(false);
    expect(new Set(overwritten.map(binding => binding.code)).size).toBe(overwritten.length);
    expect(original).toEqual(KEY_PRESETS.default_home_row);
  });
});
