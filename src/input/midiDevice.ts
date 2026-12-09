import type { ActiveVoiceRecord, LiveVoiceOutput } from './index';
import type { ScoreNote } from '@/score';

export interface MidiCapabilities {
  /** MIDI 文件本地解析能力（不依赖浏览器 Web MIDI API） */
  fileParsing: true;
  /** Web MIDI 硬件设备输入能力 */
  webMidiInput: boolean;
  /** Web MIDI 硬件设备输出能力 */
  webMidiOutput: boolean;
  /** 能力说明或降级提示 */
  summary: string;
}

export interface MidiDeviceInfo {
  id: string;
  name: string;
  manufacturer: string;
  state: 'connected' | 'disconnected';
}

export type MidiConnectionStatus =
  | 'idle'
  | 'unsupported'
  | 'connecting'
  | 'connected'
  | 'denied'
  | 'error';

export interface MidiManagerState {
  status: MidiConnectionStatus;
  devices: MidiDeviceInfo[];
  outputCount: number;
  selectedDeviceId: string; // 'all' 或具体设备 ID
  sustainPedalDown: boolean;
  activeVoices: ActiveVoiceRecord[];
  notice: string;
}

export type ParsedMidiMessage =
  | { type: 'note_on'; channel: number; midi: number; velocity: number }
  | { type: 'note_off'; channel: number; midi: number }
  | { type: 'sustain'; channel: number; pressed: boolean; value: number }
  | { type: 'all_notes_off'; channel: number }
  | { type: 'ignore' };

export interface MidiPortLike {
  id: string;
  name?: string | null;
  manufacturer?: string | null;
  type: 'input' | 'output';
  state: 'connected' | 'disconnected';
  onmidimessage: ((event: { data: Uint8Array | null }) => void) | null;
}

export interface MidiAccessLike {
  inputs: { values(): IterableIterator<MidiPortLike> };
  outputs: { values(): IterableIterator<Pick<MidiPortLike, 'id' | 'state'>> };
  onstatechange: ((event: { port?: MidiPortLike | null }) => void) | null;
}

export type RequestMidiAccessFn = () => Promise<MidiAccessLike>;

/**
 * 分别检测 MIDI 文件解析、MIDI 设备输入、MIDI 设备输出三种能力（《开发文档》第 10.3 条）。
 */
export function detectMidiCapabilities(): MidiCapabilities {
  const hasWebMidi =
    typeof navigator !== 'undefined' &&
    typeof (navigator as Navigator & { requestMIDIAccess?: unknown }).requestMIDIAccess === 'function';

  return {
    fileParsing: true,
    webMidiInput: hasWebMidi,
    webMidiOutput: hasWebMidi,
    summary: hasWebMidi
      ? '支持本地 MIDI 文件解析与 Web MIDI 硬件键盘输入（需用户点击连接授权）。'
      : '当前浏览器不支持 Web MIDI 硬件输入（建议使用桌面版 Chrome / Edge 或 Electron），本地 MIDI/MusicXML 文件导入与电脑键盘仍可正常使用。',
  };
}

export function parseMidiMessage(data: Uint8Array | null | undefined): ParsedMidiMessage {
  if (!data || data.length < 2) return { type: 'ignore' };
  const status = data[0];
  const command = status & 0xf0;
  const channel = status & 0x0f;

  if (command === 0x90 && data.length >= 3) {
    const midi = data[1] & 0x7f;
    const velocity = data[2] & 0x7f;
    if (velocity === 0) {
      return { type: 'note_off', channel, midi };
    }
    return { type: 'note_on', channel, midi, velocity };
  }
  if (command === 0x80 && data.length >= 3) {
    return { type: 'note_off', channel, midi: data[1] & 0x7f };
  }
  if (command === 0xb0 && data.length >= 3) {
    const controller = data[1] & 0x7f;
    const value = data[2] & 0x7f;
    if (controller === 64) {
      return { type: 'sustain', channel, pressed: value >= 64, value };
    }
    if (controller === 120 || controller === 123) {
      return { type: 'all_notes_off', channel };
    }
  }
  return { type: 'ignore' };
}

/**
 * Web MIDI 硬件设备管理器：
 * - 支持多设备选择、实时力度、CC64 延音踏板（视觉键按真实松键抬起，声音延后释放）
 * - 支持设备热插拔与断连自动全静音防卡键
 */
export class MidiDeviceManager {
  private access: MidiAccessLike | null = null;
  private enabled = false;
  private status: MidiConnectionStatus;
  private selectedDeviceId = 'all';
  private sustainPedalDown = false;
  private notice = '';
  private readonly heldVoices = new Map<string, ActiveVoiceRecord>();
  private readonly sustainedVoices = new Map<string, string>();
  private readonly attachedInputs = new Map<string, MidiPortLike>();

  constructor(
    private readonly audio: LiveVoiceOutput,
    private readonly onStateChange: (state: MidiManagerState) => void,
    private readonly onStrike?: (midi: number, velocity: number) => ScoreNote | undefined,
    private readonly onReleaseNote?: (midi: number) => void,
    private readonly requestAccessFn?: RequestMidiAccessFn,
  ) {
    const caps = detectMidiCapabilities();
    this.status = caps.webMidiInput || requestAccessFn ? 'idle' : 'unsupported';
    if (this.status === 'unsupported') {
      this.notice = caps.summary;
    }
  }

  getState(): MidiManagerState {
    const devices = this.listInputDevices();
    const outputCount = this.access ? [...this.access.outputs.values()].filter(p => p.state === 'connected').length : 0;
    return {
      status: this.status,
      devices,
      outputCount,
      selectedDeviceId: this.selectedDeviceId,
      sustainPedalDown: this.sustainPedalDown,
      activeVoices: [...this.heldVoices.values()],
      notice: this.notice,
    };
  }

  setEnabled(enabled: boolean): void {
    if (!enabled) {
      this.allNotesOff();
    }
    this.enabled = enabled;
  }

  selectDevice(deviceId: string): void {
    this.allNotesOff();
    this.selectedDeviceId = deviceId || 'all';
    this.bindInputs();
    this.publish();
  }

  async connect(): Promise<boolean> {
    const requestFn: RequestMidiAccessFn | undefined =
      this.requestAccessFn ??
      (typeof navigator !== 'undefined' &&
      typeof navigator.requestMIDIAccess === 'function'
        ? () => navigator.requestMIDIAccess() as unknown as Promise<MidiAccessLike>
        : undefined);

    if (!requestFn) {
      this.status = 'unsupported';
      this.notice = detectMidiCapabilities().summary;
      this.publish();
      return false;
    }

    this.status = 'connecting';
    this.notice = '正在请求 Web MIDI 设备权限…';
    this.publish();

    try {
      const access = await requestFn();
      this.detachAllInputs();
      this.access = access;
      access.onstatechange = event => this.handlePortStateChange(event.port ?? null);
      this.bindInputs();
      this.status = 'connected';
      const devices = this.listInputDevices();
      this.notice =
        devices.length > 0
          ? `已连接 ${devices.length} 台 MIDI 输入设备`
          : '已获得 Web MIDI 权限，暂未检测到已连接的 MIDI 键盘（插入设备后将自动识别）';
      this.publish();
      return true;
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      if (name === 'SecurityError' || name === 'NotAllowedError') {
        this.status = 'denied';
        this.notice = 'MIDI 设备访问权限被拒绝，请在浏览器站点设置中允许 MIDI 访问后重试。';
      } else {
        this.status = 'error';
        this.notice = error instanceof Error ? `MIDI 连接失败：${error.message}` : 'MIDI 连接失败';
      }
      this.publish();
      return false;
    }
  }

  handleMidiData(deviceId: string, data: Uint8Array | null | undefined): void {
    if (!this.enabled) return;
    if (this.selectedDeviceId !== 'all' && this.selectedDeviceId !== deviceId) return;

    const msg = parseMidiMessage(data);
    if (msg.type === 'ignore') return;

    if (msg.type === 'all_notes_off') {
      this.allNotesOff();
      return;
    }

    if (msg.type === 'sustain') {
      const wasDown = this.sustainPedalDown;
      this.sustainPedalDown = msg.pressed;
      if (wasDown && !msg.pressed) {
        // 松开 CC64 延音踏板时统一释放所有被延音挂起的声音
        for (const voiceId of this.sustainedVoices.values()) {
          this.audio.noteOff(voiceId);
        }
        this.sustainedVoices.clear();
      }
      this.publish();
      return;
    }

    const key = `midi:${deviceId}:${msg.midi}`;
    if (msg.type === 'note_on') {
      if (msg.midi < 21 || msg.midi > 108) return;
      // 重击同一音时，先释放此前的同键声音或踏板挂起声音，防止复音堆叠
      const existingHeld = this.heldVoices.get(key);
      if (existingHeld) {
        this.audio.noteOff(existingHeld.voiceId);
        this.heldVoices.delete(key);
      }
      const existingSustained = this.sustainedVoices.get(key);
      if (existingSustained) {
        this.audio.noteOff(existingSustained);
        this.sustainedVoices.delete(key);
      }

      const voiceId = this.audio.noteOn(msg.midi, msg.velocity);
      if (!voiceId) return;
      const matchedNote = this.onStrike?.(msg.midi, msg.velocity);
      this.heldVoices.set(key, {
        code: key,
        midi: msg.midi,
        voiceId,
        hand: matchedNote?.hand,
        noteId: matchedNote?.noteId,
      });
      this.publish();
      return;
    }

    if (msg.type === 'note_off') {
      const held = this.heldVoices.get(key);
      if (!held) return;
      // 视觉键始终按真实松键立即抬起
      this.heldVoices.delete(key);
      this.onReleaseNote?.(msg.midi);
      if (this.sustainPedalDown) {
        this.sustainedVoices.set(key, held.voiceId);
      } else {
        this.audio.noteOff(held.voiceId);
      }
      this.publish();
    }
  }

  allNotesOff(): void {
    for (const voice of this.heldVoices.values()) {
      this.audio.noteOff(voice.voiceId);
    }
    for (const voiceId of this.sustainedVoices.values()) {
      this.audio.noteOff(voiceId);
    }
    this.heldVoices.clear();
    this.sustainedVoices.clear();
    this.sustainPedalDown = false;
    this.publish();
  }

  dispose(): void {
    this.allNotesOff();
    this.detachAllInputs();
    if (this.access) {
      this.access.onstatechange = null;
      this.access = null;
    }
  }

  private listInputDevices(): MidiDeviceInfo[] {
    if (!this.access) return [];
    const list: MidiDeviceInfo[] = [];
    for (const port of this.access.inputs.values()) {
      if (port.state !== 'connected') continue;
      list.push({
        id: port.id,
        name: port.name || `MIDI 输入 ${port.id}`,
        manufacturer: port.manufacturer || '',
        state: port.state,
      });
    }
    return list;
  }

  private detachAllInputs(): void {
    for (const port of this.attachedInputs.values()) {
      port.onmidimessage = null;
    }
    this.attachedInputs.clear();
  }

  private bindInputs(): void {
    this.detachAllInputs();
    if (!this.access) return;
    for (const port of this.access.inputs.values()) {
      if (port.state !== 'connected') continue;
      if (this.selectedDeviceId !== 'all' && port.id !== this.selectedDeviceId) continue;
      port.onmidimessage = event => this.handleMidiData(port.id, event.data);
      this.attachedInputs.set(port.id, port);
    }
  }

  private handlePortStateChange(port: MidiPortLike | null): void {
    if (port && port.type === 'input' && port.state === 'disconnected') {
      // 设备断连时立即全静音，防止卡键或踏板无限延音
      this.allNotesOff();
      this.notice = `MIDI 设备「${port.name || port.id}」已断开，已自动清除按压与踏板声音。`;
    } else if (port && port.type === 'input' && port.state === 'connected') {
      this.notice = `检测到 MIDI 设备「${port.name || port.id}」已连接。`;
    }
    this.bindInputs();
    if (
      this.selectedDeviceId !== 'all' &&
      !this.listInputDevices().some(device => device.id === this.selectedDeviceId)
    ) {
      this.selectedDeviceId = 'all';
      this.bindInputs();
    }
    this.publish();
  }

  private publish(): void {
    this.onStateChange(this.getState());
  }
}
