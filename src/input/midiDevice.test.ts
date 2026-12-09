import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  detectMidiCapabilities,
  MidiDeviceManager,
  parseMidiMessage,
  type MidiAccessLike,
  type MidiManagerState,
  type MidiPortLike,
} from './midiDevice';

describe('第十步：Web MIDI 设备输入、CC64 延音踏板与断连处理', () => {
  let voiceSeq = 0;
  const audio = {
    noteOn: vi.fn<(midi: number, velocity?: number) => string | undefined>(() => `midi-v-${++voiceSeq}`),
    noteOff: vi.fn(),
    silence: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    voiceSeq = 0;
    audio.noteOn.mockImplementation(() => `midi-v-${++voiceSeq}`);
  });

  it('正确解析 Note On / Note Off / velocity=0 / CC64 踏板与 CC123 全静音消息', () => {
    expect(parseMidiMessage(new Uint8Array([0x90, 60, 96]))).toEqual({
      type: 'note_on',
      channel: 0,
      midi: 60,
      velocity: 96,
    });
    expect(parseMidiMessage(new Uint8Array([0x90, 60, 0]))).toEqual({
      type: 'note_off',
      channel: 0,
      midi: 60,
    });
    expect(parseMidiMessage(new Uint8Array([0x80, 60, 64]))).toEqual({
      type: 'note_off',
      channel: 0,
      midi: 60,
    });
    expect(parseMidiMessage(new Uint8Array([0xb0, 64, 127]))).toEqual({
      type: 'sustain',
      channel: 0,
      pressed: true,
      value: 127,
    });
    expect(parseMidiMessage(new Uint8Array([0xb0, 64, 0]))).toEqual({
      type: 'sustain',
      channel: 0,
      pressed: false,
      value: 0,
    });
    expect(parseMidiMessage(new Uint8Array([0xb0, 123, 0]))).toEqual({
      type: 'all_notes_off',
      channel: 0,
    });
  });

  it('CC64 延音踏板开启时视觉键按松键立即抬起、声音延后至踏板松开时释放', async () => {
    const port: MidiPortLike = {
      id: 'kb-1',
      name: 'Digital Piano 88',
      manufacturer: 'Test',
      type: 'input',
      state: 'connected',
      onmidimessage: null,
    };
    const access: MidiAccessLike = {
      inputs: { values: () => [port].values() },
      outputs: { values: () => [].values() },
      onstatechange: null,
    };

    let latestState!: MidiManagerState;
    const onStrike = vi.fn();
    const manager = new MidiDeviceManager(
      audio,
      state => {
        latestState = state;
      },
      onStrike,
      undefined,
      async () => access,
    );

    const connected = await manager.connect();
    expect(connected).toBe(true);
    expect(latestState.status).toBe('connected');
    expect(latestState.devices).toHaveLength(1);

    manager.setEnabled(true);

    // 1. 踩下 CC64 延音踏板
    port.onmidimessage?.({ data: new Uint8Array([0xb0, 64, 127]) });
    expect(latestState.sustainPedalDown).toBe(true);

    // 2. 按下 C4（力度 90）
    port.onmidimessage?.({ data: new Uint8Array([0x90, 60, 90]) });
    expect(audio.noteOn).toHaveBeenCalledWith(60, 90);
    expect(onStrike).toHaveBeenCalledWith(60, 90);
    expect(latestState.activeVoices).toHaveLength(1);

    // 3. 松开 C4：视觉按压立即清空，但声音因踏板踩下不立即 noteOff
    port.onmidimessage?.({ data: new Uint8Array([0x80, 60, 0]) });
    expect(latestState.activeVoices).toHaveLength(0);
    expect(audio.noteOff).not.toHaveBeenCalled();

    // 4. 松开 CC64 踏板：立即释放被挂起的声音
    port.onmidimessage?.({ data: new Uint8Array([0xb0, 64, 0]) });
    expect(latestState.sustainPedalDown).toBe(false);
    expect(audio.noteOff).toHaveBeenCalledExactlyOnceWith('midi-v-1');

    // 5. 模拟设备中途断开：自动释放声音、清除踏板并给出断连提示
    port.onmidimessage?.({ data: new Uint8Array([0xb0, 64, 127]) });
    port.onmidimessage?.({ data: new Uint8Array([0x90, 64, 88]) });
    port.state = 'disconnected';
    access.onstatechange?.({ port });
    expect(latestState.sustainPedalDown).toBe(false);
    expect(latestState.activeVoices).toHaveLength(0);
    expect(audio.noteOff).toHaveBeenLastCalledWith('midi-v-2');
    expect(latestState.notice).toContain('已断开');
  });

  it('权限被拒或不支持 Web MIDI 时清晰降级且本地文件解析能力仍为 true', async () => {
    const caps = detectMidiCapabilities();
    expect(caps.fileParsing).toBe(true);

    let latestState!: MidiManagerState;
    const denied = new MidiDeviceManager(
      audio,
      state => {
        latestState = state;
      },
      undefined,
      undefined,
      async () => {
        const err = new Error('User denied MIDI');
        err.name = 'SecurityError';
        throw err;
      },
    );
    const ok = await denied.connect();
    expect(ok).toBe(false);
    expect(latestState.status).toBe('denied');
    expect(latestState.notice).toContain('拒绝');
  });
});
