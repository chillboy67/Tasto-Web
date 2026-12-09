import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatKeyLabel,
  inferDetectedLayoutName,
  KEY_PRESETS,
  KeyboardManager,
  keyLabel,
  MidiDeviceManager,
  type MidiAccessLike,
  type MidiManagerState,
  type MidiPortLike,
} from './index';

const keyEvt = (code: string, extra = {}) => ({
  code,
  repeat: false,
  isComposing: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  preventDefault: vi.fn(),
  ...extra,
});

describe('第十一步：非 QWERTY 键盘布局、自由弹奏延音与防卡键自动化测试', () => {
  let serial = 0;
  const audio = {
    noteOn: vi.fn<(midi: number, velocity?: number) => string | undefined>(() => `v-${++serial}`),
    noteOff: vi.fn(),
    silence: vi.fn(),
  };
  const onChange = vi.fn();
  const onOctave = vi.fn();
  const onExit = vi.fn();
  const onSustain = vi.fn();
  let manager: KeyboardManager;

  beforeEach(() => {
    vi.clearAllMocks();
    serial = 0;
    audio.noteOn.mockImplementation(() => `v-${++serial}`);
    manager = new KeyboardManager(audio, onChange, onOctave, onExit, undefined, onSustain);
    manager.configure(KEY_PRESETS.default_home_row, 4, true, true);
    manager.setEnabled(true);
  });

  it('QWERTY、AZERTY、QWERTZ、Dvorak 与浏览器检测映射正确区分物理 code 与界面标签', () => {
    // 物理 KeyA / KeyW / Semicolon 在不同布局下展示不同键帽，但底层物理触发恒为 C4 / C#4 / E5
    expect(keyLabel('KeyA', 'qwerty')).toBe('A');
    expect(keyLabel('KeyA', 'azerty')).toBe('Q');
    expect(keyLabel('KeyW', 'azerty')).toBe('Z');
    expect(keyLabel('Semicolon', 'azerty')).toBe('M');

    expect(keyLabel('KeyY', 'qwertz')).toBe('Z');
    expect(keyLabel('KeyZ', 'qwertz')).toBe('Y');
    expect(keyLabel('Semicolon', 'qwertz')).toBe('Ö');

    expect(keyLabel('KeyS', 'dvorak')).toBe('O');
    expect(keyLabel('KeyD', 'dvorak')).toBe('E');
    expect(keyLabel('KeyF', 'dvorak')).toBe('U');

    const detectedAzerty = new Map<string, string>([
      ['KeyQ', 'a'],
      ['KeyW', 'z'],
      ['KeyA', 'q'],
      ['Semicolon', 'm'],
    ]);
    expect(formatKeyLabel('KeyA', 'auto', detectedAzerty)).toBe('Q');
    expect(formatKeyLabel('Semicolon', 'auto', detectedAzerty)).toBe('M');
    expect(inferDetectedLayoutName(detectedAzerty)).toBe('自动检测：AZERTY');
    expect(inferDetectedLayoutName(null)).toContain('QWERTY');

    // 无论界面标签如何变化，物理 KeyA 始终触发 C4 (MIDI 60)，KeyW 始终触发 C#4 (MIDI 61)
    manager.keyDown(keyEvt('KeyA'));
    manager.keyDown(keyEvt('KeyW'));
    expect(audio.noteOn.mock.calls).toEqual([[60], [61]]);
    manager.keyUp('KeyA');
    manager.keyUp('KeyW');
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('自由弹奏支持 Space 延音踏板：松键即抬起视觉键、松开 Space 统一释放声音，失焦无残留', () => {
    manager.keyDown(keyEvt('Space'));
    expect(manager.isSustainPedalDown()).toBe(true);
    expect(onSustain).toHaveBeenLastCalledWith(true);

    manager.keyDown(keyEvt('KeyA')); // C4 -> v-1
    manager.keyDown(keyEvt('KeyD')); // E4 -> v-2
    manager.keyUp('KeyA');
    manager.keyUp('KeyD');

    // 视觉按压立即清除，但踏板踩下期间不触发 noteOff
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(audio.noteOff).not.toHaveBeenCalled();

    // 踏板期间重击同一物理键：先释放旧挂起声部，再起新音，不产生复音堆叠
    manager.keyDown(keyEvt('KeyA')); // C4 -> v-3
    expect(audio.noteOff).toHaveBeenCalledExactlyOnceWith('v-1');
    manager.keyUp('KeyA');

    // 松开 Space：统一释放剩余挂起声部（v-2, v-3）
    manager.keyUp('Space');
    expect(manager.isSustainPedalDown()).toBe(false);
    expect(onSustain).toHaveBeenLastCalledWith(false);
    expect(audio.noteOff).toHaveBeenCalledWith('v-2');
    expect(audio.noteOff).toHaveBeenCalledWith('v-3');

    // 失焦/禁用时强制清音并重置延音，迟到 keyUp 不触发错误释放
    manager.keyDown(keyEvt('Space'));
    manager.keyDown(keyEvt('KeyG'));
    manager.setEnabled(false);
    expect(manager.isSustainPedalDown()).toBe(false);
    expect(audio.silence).toHaveBeenCalled();
    const noteOffCountBefore = audio.noteOff.mock.calls.length;
    manager.keyUp('KeyG');
    manager.keyUp('Space');
    expect(audio.noteOff).toHaveBeenCalledTimes(noteOffCountBefore);
  });

  it('跟练模式关闭 Space 延音，避免与运输控制语义冲突', () => {
    manager.configure(KEY_PRESETS.default_home_row, 4, false, false);
    manager.keyDown(keyEvt('Space'));
    expect(manager.isSustainPedalDown()).toBe(false);
    expect(onSustain).not.toHaveBeenCalled();
  });

  it('丢失 keyup 与高频多键和弦压测后切出/失焦无卡键残留', () => {
    const chordCodes = ['KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK'];
    for (let round = 0; round < 30; round++) {
      for (const code of chordCodes) {
        manager.keyDown(keyEvt(code));
      }
      // 模拟部分键丢失 keyup，仅松开一半键后触发失焦/清音
      for (const code of chordCodes.slice(0, 4)) {
        manager.keyUp(code);
      }
      manager.allNotesOff();
      expect(onChange).toHaveBeenLastCalledWith([]);
    }
    expect(audio.noteOn).toHaveBeenCalledTimes(30 * chordCodes.length);
  });
});

describe('第十一步：MIDI 多设备切换、热插拔断连重连与复音释放测试', () => {
  let seq = 0;
  const audio = {
    noteOn: vi.fn<(midi: number, velocity?: number) => string | undefined>(() => `m-${++seq}`),
    noteOff: vi.fn(),
    silence: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    seq = 0;
    audio.noteOn.mockImplementation(() => `m-${++seq}`);
  });

  it('支持多设备隔离过滤，以及断连清音后再热插拔重连不产生重复监听器', async () => {
    const portA: MidiPortLike = {
      id: 'usb-a',
      name: 'Yamaha P-125',
      manufacturer: 'Yamaha',
      type: 'input',
      state: 'connected',
      onmidimessage: null,
    };
    const portB: MidiPortLike = {
      id: 'ble-b',
      name: 'Bluetooth MIDI Key',
      manufacturer: 'Generic',
      type: 'input',
      state: 'connected',
      onmidimessage: null,
    };
    const access: MidiAccessLike = {
      inputs: { values: () => [portA, portB].values() },
      outputs: { values: () => [{ id: 'out-1', state: 'connected' as const }].values() },
      onstatechange: null,
    };

    let latest!: MidiManagerState;
    const midi = new MidiDeviceManager(audio, state => { latest = state; }, undefined, undefined, async () => access);
    expect(await midi.connect()).toBe(true);
    midi.setEnabled(true);
    expect(latest.devices).toHaveLength(2);
    expect(latest.outputCount).toBe(1);

    // 指定仅监听 usb-a，ble-b 不应触发声音
    midi.selectDevice('usb-a');
    expect(portB.onmidimessage).toBeNull();
    portA.onmidimessage?.({ data: new Uint8Array([0x90, 60, 100]) });
    expect(audio.noteOn).toHaveBeenCalledExactlyOnceWith(60, 100);

    // 模拟 usb-a 拔出：自动释放卡住的音符、回退到 all 并保留 ble-b
    portA.state = 'disconnected';
    access.onstatechange?.({ port: portA });
    expect(audio.noteOff).toHaveBeenCalledWith('m-1');
    expect(latest.activeVoices).toHaveLength(0);
    expect(latest.selectedDeviceId).toBe('all');
    expect(latest.devices.map(d => d.id)).toEqual(['ble-b']);

    // 模拟 usb-a 重新插入：重新绑定且每次按键只触发一次（无重复绑定）
    portA.state = 'connected';
    access.onstatechange?.({ port: portA });
    expect(latest.devices).toHaveLength(2);
    expect(latest.notice).toContain('已连接');
    portA.onmidimessage?.({ data: new Uint8Array([0x90, 64, 92]) });
    expect(audio.noteOn).toHaveBeenCalledTimes(2);
    expect(audio.noteOn).toHaveBeenLastCalledWith(64, 92);

    midi.dispose();
    expect(portA.onmidimessage).toBeNull();
    expect(portB.onmidimessage).toBeNull();
  });
});
