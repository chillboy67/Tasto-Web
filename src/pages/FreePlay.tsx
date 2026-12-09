import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Hand, ScoreModel, ScoreNote } from '@/score';
import { PianoKeyboard } from '@/render/PianoKeyboard';
import { PhysicalKeymap } from '@/input/PhysicalKeymap';
import { LivePiano } from '@/audio/live';
import {
  DEFAULT_BASE_OCTAVE,
  KEY_PRESETS,
  KeyboardManager,
  MAX_BASE_OCTAVE,
  MIN_BASE_OCTAVE,
  MidiDeviceManager,
  detectBrowserKeyboardLayoutMap,
  isAssignableCode,
  isInputTarget,
  keyLabel,
  noteLabel,
  remapKey,
  resolveSongBindingsSafe,
  type ActiveVoiceRecord,
  type KeyBinding,
  type KeyMapPresetId,
  type KeyboardLayoutId,
  type MidiManagerState,
} from '@/input';
import {
  cloneDefaultKeyMaps,
  LEGACY_KEYMAP_STORAGE_KEY,
  type FreePlayKeyPresetId,
  type KeyMapCollection,
  type PracticeSettings,
} from '@/storage';

interface LocalKeymapSettings {
  preset: KeyMapPresetId;
  freePlayPreset: FreePlayKeyPresetId;
  octave: number;
  maps: KeyMapCollection;
}

function initialLocalSettings(): LocalKeymapSettings {
  const defaults: LocalKeymapSettings = {
    preset: 'split_hands',
    freePlayPreset: 'default_home_row',
    octave: DEFAULT_BASE_OCTAVE,
    maps: cloneDefaultKeyMaps(),
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const saved = JSON.parse(window.localStorage.getItem(LEGACY_KEYMAP_STORAGE_KEY) ?? 'null') as {
      preset?: KeyMapPresetId;
      octave?: number;
      maps?: KeyMapCollection;
    } | null;
    if (
      !saved ||
      !saved.preset ||
      !Object.hasOwn(KEY_PRESETS, saved.preset) ||
      typeof saved.octave !== 'number' ||
      !Number.isInteger(saved.octave) ||
      saved.octave < MIN_BASE_OCTAVE ||
      saved.octave > MAX_BASE_OCTAVE
    ) {
      return defaults;
    }
    for (const preset of Object.keys(KEY_PRESETS) as KeyMapPresetId[]) {
      const map = saved.maps?.[preset];
      if (
        !Array.isArray(map) ||
        map.length > 47 ||
        map.some(
          binding =>
            !binding ||
            !isAssignableCode(binding.code) ||
            !Number.isInteger(binding.semitoneOffset) ||
            Math.abs(binding.semitoneOffset) > 87,
        ) ||
        new Set(map.map(binding => binding.code)).size !== map.length ||
        new Set(map.map(binding => `${binding.hand ?? ''}:${binding.semitoneOffset}`)).size !== map.length
      ) {
        return defaults;
      }
    }
    return {
      preset: saved.preset,
      freePlayPreset: saved.preset === 'dual_octave' ? 'dual_octave' : 'default_home_row',
      octave: saved.octave,
      maps: saved.maps as KeyMapCollection,
    };
  } catch {
    return defaults;
  }
}

export interface PianoViewState {
  active: boolean;
  stop: () => void;
  prepare: () => Promise<boolean>;
  keyHint: (midi: number, hand?: Hand) => string;
  bindings: KeyBinding[];
  base: number;
  pressed: number[];
  voices: ActiveVoiceRecord[];
  keys: { midi: number; left: number; width: number }[];
  midi: MidiManagerState;
  connectMidi: () => Promise<boolean>;
  selectMidiDevice: (deviceId: string) => void;
  playTimedNote: (midi: number, velocity: number, durationSeconds: number, delaySeconds?: number) => void;
  unmappedPitchCount: number;
}

interface FreePlayProps {
  score?: ScoreModel;
  targetNotes?: ScoreNote[];
  soundingMidi?: number[];
  pianoVolume?: number;
  resetToken?: number;
  practiceSettings?: PracticeSettings;
  onUpdateSettings?: (patch: Partial<PracticeSettings>) => void;
  onStrike?: (midi: number, hand?: Hand) => ScoreNote | undefined;
  onReleaseNote?: (midi: number) => void;
  onInterrupted?: () => void;
  children?: (view: PianoViewState) => ReactNode;
  aboveKeys?: (view: PianoViewState) => ReactNode;
}

export function FreePlay({
  score,
  targetNotes = [],
  soundingMidi = [],
  pianoVolume = 1,
  resetToken = 0,
  practiceSettings,
  onUpdateSettings,
  onStrike,
  onReleaseNote,
  onInterrupted,
  children,
  aboveKeys,
}: FreePlayProps) {
  const stage = useRef<HTMLDivElement>(null);
  const manager = useRef<KeyboardManager | null>(null);
  const midiManager = useRef<MidiDeviceManager | null>(null);
  const audio = useRef<LivePiano | null>(null);
  const attempt = useRef(0);

  const [localSettings, setLocalSettings] = useState(initialLocalSettings);
  const controlled = Boolean(practiceSettings && onUpdateSettings);

  const activePreset: KeyMapPresetId = controlled
    ? score
      ? practiceSettings!.keyPreset
      : practiceSettings!.freePlayKeyPreset
    : score
      ? localSettings.preset
      : localSettings.freePlayPreset;
  const activeOctave = controlled ? practiceSettings!.baseOctave : localSettings.octave;
  const activeMaps = controlled ? practiceSettings!.keyMaps : localSettings.maps;
  const showNoteNames = practiceSettings?.showKeyNoteNames ?? true;
  const showKeyLabels = practiceSettings?.showKeyShortcuts ?? true;
  const keyboardLayout: KeyboardLayoutId = practiceSettings?.keyboardLayout ?? 'auto';
  const [detectedLayoutMap, setDetectedLayoutMap] = useState<ReadonlyMap<string, string> | null>(null);
  const [spaceSustainDown, setSpaceSustainDown] = useState(false);

  useEffect(() => {
    let activeFlag = true;
    void detectBrowserKeyboardLayoutMap().then(layoutMap => {
      if (activeFlag) setDetectedLayoutMap(layoutMap);
    });
    return () => {
      activeFlag = false;
    };
  }, []);

  const [active, setActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [keyboardVoices, setKeyboardVoices] = useState<ActiveVoiceRecord[]>([]);
  const [midiState, setMidiState] = useState<MidiManagerState>({
    status: 'idle',
    devices: [],
    outputCount: 0,
    selectedDeviceId: 'all',
    sustainPedalDown: false,
    activeVoices: [],
    notice: '',
  });
  const voices = useMemo(
    () => [...keyboardVoices, ...midiState.activeVoices],
    [keyboardVoices, midiState.activeVoices],
  );
  const pressed = useMemo(() => voices.map(voice => voice.midi), [voices]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [showPhysicalKeymap, setShowPhysicalKeymap] = useState(true);
  const [offset, setOffset] = useState(0);
  const [bindingHand, setBindingHand] = useState<Hand | undefined>();
  const [recording, setRecording] = useState(false);
  const [conflict, setConflict] = useState<{ code: string; offset: number } | null>(null);
  const activeRef = useRef(false);
  const pendingPointerPresses = useRef(new Map<number, { midi: number; released: boolean }>());
  const quickReleaseTimers = useRef(new Set<ReturnType<typeof setTimeout>>());

  const updateOctaveRef = useRef<(next: number) => void>(() => {});
  updateOctaveRef.current = (next: number) => {
    const bounded = Math.max(MIN_BASE_OCTAVE, Math.min(MAX_BASE_OCTAVE, next));
    if (controlled) {
      onUpdateSettings!({ baseOctave: bounded });
    } else {
      setLocalSettings(previous => ({ ...previous, octave: bounded }));
    }
  };

  const presetMap = activeMaps[activePreset];
  const baseOctave = score ? DEFAULT_BASE_OCTAVE : activeOctave;
  const bindingResolution = useMemo(
    () =>
      score
        ? resolveSongBindingsSafe(activePreset, presetMap, score.notes, baseOctave)
        : { bindings: presetMap, unmappedCount: 0, totalRequired: presetMap.length },
    [presetMap, activePreset, baseOctave, score],
  );
  const map = bindingResolution.bindings;
  const unmappedPitchCount = bindingResolution.unmappedCount;

  const base = (baseOctave + 1) * 12;
  const range = activePreset === 'dual_octave' ? 24 : 17;
  const keys = useMemo(() => {
    let lowest = 108;
    let highest = 21;
    function include(midi: number) {
      if (midi < 21 || midi > 108) return;
      lowest = Math.min(lowest, midi);
      highest = Math.max(highest, midi);
    }
    if (score?.notes.length) score.notes.forEach(note => include(note.midi));
    else {
      include(base);
      include(Math.min(108, base + range - 1));
    }
    map.forEach(binding => include(base + binding.semitoneOffset));
    const isBlack = (midi: number) => [1, 3, 6, 8, 10].includes(midi % 12);
    let first: number;
    let last: number;
    if (score?.notes.length) {
      // 歌曲模式紧贴实际音域并两端各留少量边白键，整曲一次全显、不逐小节缩放跳动。
      first = Math.max(21, lowest - 1);
      while (first > 21 && isBlack(first)) first--;
      last = Math.min(108, highest + 1);
      while (last < 108 && isBlack(last)) last++;
    } else {
      first = Math.max(21, Math.floor(lowest / 12) * 12);
      last = Math.min(108, Math.floor(highest / 12) * 12 + 11);
    }
    let whiteCount = 0;
    const layout = Array.from({ length: last - first + 1 }, (_, index) => {
      const midi = first + index;
      const black = isBlack(midi);
      const left = black ? whiteCount - 0.32 : whiteCount++;
      return { midi, black, left, width: black ? 0.64 : 1 };
    });
    return layout.map(key => ({
      ...key,
      left: (key.left * 100) / whiteCount,
      width: (key.width * 100) / whiteCount,
    }));
  }, [base, map, range, score]);

  const whiteKeyCount = useMemo(() => keys.filter(key => !key.black).length, [keys]);

  const strikeRef = useRef(onStrike);
  const releaseRef = useRef(onReleaseNote);
  const interruptionRef = useRef(onInterrupted);
  const pianoVolumeRef = useRef(pianoVolume);
  useEffect(() => {
    strikeRef.current = onStrike;
    releaseRef.current = onReleaseNote;
    interruptionRef.current = onInterrupted;
  }, [onStrike, onReleaseNote, onInterrupted]);
  useEffect(() => {
    pianoVolumeRef.current = pianoVolume;
    audio.current?.setVolume(pianoVolume);
  }, [pianoVolume]);
  useEffect(() => {
    manager.current?.allNotesOff();
    midiManager.current?.allNotesOff();
  }, [resetToken]);

  function keyHint(midi: number, hand?: Hand) {
    const binding = map.find(
      item => base + item.semitoneOffset === midi && (!hand || !item.hand || item.hand === hand),
    );
    if (binding) return keyLabel(binding.code, keyboardLayout, detectedLayoutMap);
    for (let shift = 1; shift <= 5; shift++) {
      for (const direction of [-1, 1]) {
        const candidateOctave = activeOctave + shift * direction;
        if (candidateOctave < MIN_BASE_OCTAVE || candidateOctave > MAX_BASE_OCTAVE) continue;
        const shifted = map.find(item => (candidateOctave + 1) * 12 + item.semitoneOffset === midi);
        if (shifted) {
          return `${direction < 0 ? '←' : '→'}${shift > 1 ? `×${shift}` : ''} 后 ${keyLabel(shifted.code, keyboardLayout, detectedLayoutMap)}`;
        }
      }
    }
    return '鼠标点琴键';
  }

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    function deactivate() {
      attempt.current++;
      pendingPointerPresses.current.clear();
      for (const timer of quickReleaseTimers.current) clearTimeout(timer);
      quickReleaseTimers.current.clear();
      manager.current?.setEnabled(false);
      midiManager.current?.setEnabled(false);
      activeRef.current = false;
      setActive(false);
      setLoading(false);
      setRecording(false);
      interruptionRef.current?.();
    }
    const piano = new LivePiano(deactivate);
    piano.setVolume(pianoVolumeRef.current);
    const input = new KeyboardManager(
      piano,
      nextVoices => {
        setKeyboardVoices(prev => {
          for (const oldVoice of prev) {
            if (!nextVoices.some(v => v.voiceId === oldVoice.voiceId)) {
              releaseRef.current?.(oldVoice.midi);
            }
          }
          return nextVoices;
        });
      },
      nextOctave => updateOctaveRef.current(nextOctave),
      deactivate,
      (midi, hand) => strikeRef.current?.(midi, hand),
      setSpaceSustainDown,
    );
    const midiDevice = new MidiDeviceManager(
      piano,
      setMidiState,
      midi => strikeRef.current?.(midi),
      midi => releaseRef.current?.(midi),
    );
    setMidiState(midiDevice.getState());
    audio.current = piano;
    manager.current = input;
    midiManager.current = midiDevice;
    function hide() {
      if (document.hidden) deactivate();
    }
    function release(event: PointerEvent) {
      input.release(`pointer:${event.pointerId}`);
    }
    function isThemeControl(target: EventTarget | null) {
      return target instanceof Element && !!target.closest('[data-theme-control]');
    }
    function focus(event: FocusEvent) {
      if (isThemeControl(event.target)) return;
      if (!stage.current?.contains(event.target as Node)) deactivate();
      else if (
        isInputTarget(event.target) ||
        (event.target instanceof Element && event.target.closest('button, summary'))
      ) {
        input.allNotesOff();
      }
    }
    function pointer(event: PointerEvent) {
      if (isThemeControl(event.target)) return;
      if (!stage.current?.contains(event.target as Node)) deactivate();
      else if (
        event.target instanceof Element &&
        event.target.closest('.player-controls, .range-switch-row, .song-progress, .practice-nav-row')
      ) {
        input.allNotesOff();
      }
    }
    document.addEventListener('pointerdown', pointer);
    window.addEventListener('blur', deactivate);
    window.addEventListener('pagehide', deactivate);
    document.addEventListener('visibilitychange', hide);
    document.addEventListener('focusin', focus);
    document.addEventListener('compositionstart', deactivate);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    return () => {
      deactivate();
      document.removeEventListener('pointerdown', pointer);
      window.removeEventListener('blur', deactivate);
      window.removeEventListener('pagehide', deactivate);
      document.removeEventListener('visibilitychange', hide);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('compositionstart', deactivate);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      input.setEnabled(false);
      midiDevice.dispose();
      piano.dispose();
      manager.current = null;
      midiManager.current = null;
      audio.current = null;
    };
  }, []);

  useEffect(() => {
    manager.current?.configure(map, baseOctave, !score, !score);
    if (!controlled) {
      try {
        window.localStorage.setItem(
          LEGACY_KEYMAP_STORAGE_KEY,
          JSON.stringify({
            preset: localSettings.preset,
            octave: localSettings.octave,
            maps: localSettings.maps,
          }),
        );
      } catch {
        /* 隐私模式下仍可在本次会话改键。 */
      }
    }
  }, [map, localSettings, baseOctave, score, controlled]);

  useEffect(() => {
    function down(event: KeyboardEvent) {
      if (recording) {
        if (
          event.repeat ||
          event.isComposing ||
          event.keyCode === 229 ||
          event.ctrlKey ||
          event.altKey ||
          event.metaKey
        ) {
          return;
        }
        event.preventDefault();
        if (event.code === 'Escape') {
          setRecording(false);
          return;
        }
        if (!isAssignableCode(event.code)) {
          setError('请选择字母、数字或标点键；方向键、Esc 和系统键保留。');
          return;
        }
        setRecording(false);
        setError('');
        const occupied = map.find(
          binding =>
            binding.code === event.code &&
            (binding.semitoneOffset !== offset || binding.hand !== bindingHand),
        );
        if (occupied) setConflict({ code: event.code, offset: occupied.semitoneOffset });
        else applyMap(remapKey(map, offset, event.code, 'overwrite', bindingHand));
        return;
      }
      manager.current?.keyDown(
        event,
        editing ||
          isInputTarget(event.target) ||
          (event.target instanceof Element && !!event.target.closest('button, summary')) ||
          !stage.current?.contains(document.activeElement),
      );
    }
    function up(event: KeyboardEvent) {
      manager.current?.keyUp(event.code);
    }
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  });

  function applyMap(next: KeyBinding[]) {
    manager.current?.allNotesOff();
    if (controlled) {
      onUpdateSettings!({
        keyMaps: { ...practiceSettings!.keyMaps, [activePreset]: next },
      });
    } else {
      setLocalSettings(previous => ({
        ...previous,
        maps: { ...previous.maps, [activePreset]: next },
      }));
    }
  }

  function selectPreset(nextPreset: KeyMapPresetId) {
    stop();
    if (controlled) {
      if (score) {
        const patch: Partial<PracticeSettings> = { keyPreset: nextPreset };
        if (nextPreset !== 'split_hands') {
          patch.freePlayKeyPreset = nextPreset;
        }
        onUpdateSettings!(patch);
      } else if (nextPreset !== 'split_hands') {
        onUpdateSettings!({ freePlayKeyPreset: nextPreset });
      }
    } else {
      setLocalSettings(previous => ({
        ...previous,
        preset: score ? nextPreset : previous.preset,
        freePlayPreset: nextPreset !== 'split_hands' ? nextPreset : previous.freePlayPreset,
      }));
    }
    setOffset(0);
    setBindingHand(undefined);
    setConflict(null);
    setRecording(false);
  }

  function stop() {
    attempt.current++;
    pendingPointerPresses.current.clear();
    for (const timer of quickReleaseTimers.current) clearTimeout(timer);
    quickReleaseTimers.current.clear();
    manager.current?.setEnabled(false);
    midiManager.current?.setEnabled(false);
    activeRef.current = false;
    setActive(false);
    setLoading(false);
    interruptionRef.current?.();
  }

  async function activate() {
    const piano = audio.current;
    if (!piano) return false;
    const request = ++attempt.current;
    stage.current?.focus();
    setLoading(true);
    setError('');
    try {
      await piano.prepare();
      if (request !== attempt.current) return false;
      manager.current?.setEnabled(true);
      midiManager.current?.setEnabled(true);
      activeRef.current = true;
      setActive(true);
      return true;
    } catch (cause) {
      if (request === attempt.current) {
        setError(cause instanceof Error ? `钢琴准备失败：${cause.message}` : '钢琴准备失败，请重试。');
      }
      return false;
    } finally {
      if (request === attempt.current) setLoading(false);
    }
  }

  function handleKeyPointerPress(pointerId: number, midi: number) {
    if (editing) return;
    stage.current?.focus();
    if (activeRef.current) {
      manager.current?.press(`pointer:${pointerId}`, midi);
      return;
    }
    // 首次直接点击琴键即视为显式用户手势：自动激活音频并立即发声，避免“点了没反应”。
    pendingPointerPresses.current.set(pointerId, { midi, released: false });
    void activate().then(ready => {
      const pending = pendingPointerPresses.current.get(pointerId);
      pendingPointerPresses.current.delete(pointerId);
      if (!ready || !pending) return;
      const source = `pointer:${pointerId}`;
      manager.current?.press(source, pending.midi);
      if (pending.released) {
        const timer = setTimeout(() => {
          quickReleaseTimers.current.delete(timer);
          manager.current?.release(source);
        }, 180);
        quickReleaseTimers.current.add(timer);
      }
    });
  }

  function handleKeyPointerRelease(pointerId: number) {
    const pending = pendingPointerPresses.current.get(pointerId);
    if (pending) {
      pending.released = true;
      return;
    }
    manager.current?.release(`pointer:${pointerId}`);
  }

  async function connectMidi() {
    if (!midiManager.current) return false;
    return midiManager.current.connect();
  }

  function selectMidiDevice(deviceId: string) {
    midiManager.current?.selectDevice(deviceId);
  }

  function playTimedNote(midi: number, velocity: number, durationSeconds: number, delaySeconds = 0) {
    audio.current?.playTimedNote(midi, velocity, durationSeconds, delaySeconds);
  }

  function octave(next: number) {
    manager.current?.allNotesOff();
    updateOctaveRef.current(next);
    stage.current?.focus();
  }

  function toggleEditor() {
    stop();
    setRecording(false);
    setConflict(null);
    const firstBinding = map[0];
    if (firstBinding) {
      setOffset(firstBinding.semitoneOffset);
      setBindingHand(firstBinding.hand);
    }
    setEditing(!editing);
  }

  return (
    <section className="free-play" aria-label={score ? '歌曲演奏工作区' : '自由弹奏工作区'}>
      <div
        ref={stage}
        tabIndex={0}
        className="performance-area"
        aria-label="钢琴演奏区域"
        onClick={event => {
          if (event.target instanceof Element && event.target.closest('button')) stage.current?.focus();
        }}
      >
        {children?.({
          keyHint,
          keys,
          prepare: activate,
          active,
          stop,
          bindings: map,
          base,
          pressed,
          voices,
          midi: midiState,
          connectMidi,
          selectMidiDevice,
          playTimedNote,
          unmappedPitchCount,
        })}
        <div className="piano-control-strip">
          {score && (
            <div className="note-guide" aria-label="当前弹奏提示">
              {targetNotes.length ? (
                targetNotes.map(note => (
                  <span
                    key={note.noteId}
                    className={`guide-note ${note.hand}`}
                    data-midi={note.midi}
                    data-hand={note.hand}
                    data-hint={keyHint(note.midi, note.hand)}
                  >
                    {note.hand === 'left' ? '左手' : '右手'} {noteLabel(note.midi)}{' '}
                    <kbd>{keyHint(note.midi, note.hand)}</kbd>
                  </span>
                ))
              ) : (
                <span>本段结束，可从谱面选位置继续</span>
              )}
            </div>
          )}
          <div className="player-controls piano-tools">
            <span role="status" className="piano-status">
              {loading ? '加载音色…' : active ? `${pressed.length} 键按下` : '点键即响'}
            </span>
            {midiState.status === 'connected' ? (
              <label className="midi-device-picker">
                <span>MIDI</span>
                <select
                  aria-label="选择 MIDI 输入设备"
                  value={midiState.selectedDeviceId}
                  onChange={event => selectMidiDevice(event.target.value)}
                >
                  <option value="all">
                    {midiState.devices.length > 0
                      ? `全部 MIDI 设备 (${midiState.devices.length})`
                      : '等待接入 MIDI 键盘'}
                  </option>
                  {midiState.devices.map(device => (
                    <option key={device.id} value={device.id}>
                      {device.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <button
                type="button"
                className="midi-connect-btn"
                disabled={midiState.status === 'connecting' || midiState.status === 'unsupported'}
                title={midiState.notice || '连接外接 MIDI 键盘（支持力度与延音踏板）'}
                onClick={() => void connectMidi()}
              >
                {midiState.status === 'unsupported'
                  ? 'MIDI 不可用'
                  : midiState.status === 'connecting'
                    ? '连接 MIDI…'
                    : '连接 MIDI 键盘'}
              </button>
            )}
            {midiState.sustainPedalDown && (
              <span className="sustain-badge" role="status">
                延音踏板踩下
              </span>
            )}
            {!score && spaceSustainDown && (
              <span className="sustain-badge" role="status">
                空格键延音
              </span>
            )}
            <label>
              键位预设
              <select
                aria-label="键位预设"
                value={activePreset}
                onChange={event => selectPreset(event.target.value as KeyMapPresetId)}
              >
                {score && <option value="split_hands">左右手分区</option>}
                <option value="default_home_row">主键区 · A = C4</option>
                <option value="dual_octave">ZXC / QWE · 双八度</option>
              </select>
            </label>
            <button
              type="button"
              hidden={!!score || activePreset === 'split_hands'}
              disabled={activeOctave === MIN_BASE_OCTAVE}
              onClick={() => octave(activeOctave - 1)}
            >
              ← 降八度
            </button>
            {!score && activePreset !== 'split_hands' && <span className="octave-indicator">C{activeOctave}</span>}
            <button
              type="button"
              hidden={!!score || activePreset === 'split_hands'}
              disabled={activeOctave === MAX_BASE_OCTAVE}
              onClick={() => octave(activeOctave + 1)}
            >
              升八度 →
            </button>
            {score && activePreset === 'split_hands' && (
              <button
                type="button"
                aria-pressed={showPhysicalKeymap}
                onClick={() => setShowPhysicalKeymap(prev => !prev)}
              >
                {showPhysicalKeymap ? '收起键位图' : '显示键位图'}
              </button>
            )}
            <button type="button" aria-expanded={editing} onClick={toggleEditor}>
              自定义键位
            </button>
          </div>
        </div>

        {unmappedPitchCount > 0 && (
          <p className="wide-range-notice" role="status">
            当前曲目有 {unmappedPitchCount} 个音高超出电脑键盘可映射范围，已优先映射常用音高；超出范围的音符可点击琴键或连接 MIDI 键盘弹奏。
          </p>
        )}
        {midiState.notice && (midiState.status === 'denied' || midiState.status === 'error' || midiState.notice.includes('已断开')) && (
          <p className="midi-notice" role="status">
            {midiState.notice}
          </p>
        )}
        {score && activePreset === 'split_hands' && showPhysicalKeymap && (
          <PhysicalKeymap
            bindings={map}
            base={base}
            targets={targetNotes}
            voices={voices}
            keyboardLayout={keyboardLayout}
            detectedLayoutMap={detectedLayoutMap}
          />
        )}
        <div className="piano-scroll" aria-label="音符与琴键统一滚动区域">
          <div
            className="piano-roll-content"
            style={{
              width: '100%',
              minWidth: whiteKeyCount * 18,
            }}
          >
            {aboveKeys?.({
              keyHint,
              keys,
              prepare: activate,
              active,
              stop,
              bindings: map,
              base,
              pressed,
              voices,
              midi: midiState,
              connectMidi,
              selectMidiDevice,
              playTimedNote,
              unmappedPitchCount,
            })}
            <PianoKeyboard
              keys={keys}
              base={base}
              bindings={map}
              score={score}
              targets={targetNotes}
              pressed={pressed}
              voices={voices}
              sounding={soundingMidi}
              disabled={editing}
              showNoteNames={showNoteNames}
              showKeyLabels={showKeyLabels}
              keyboardLayout={keyboardLayout}
              detectedLayoutMap={detectedLayoutMap}
              onPress={handleKeyPointerPress}
              onRelease={handleKeyPointerRelease}
            />
          </div>
        </div>
      </div>
      {editing && (
        <div className="key-editor" aria-label="自定义键位设置">
          <div className="player-controls">
            <label>
              改键音符
              <select
                value={`${bindingHand ?? ''}:${offset}`}
                disabled={recording || !!conflict}
                onChange={event => {
                  const [hand, value] = event.target.value.split(':');
                  setOffset(Number(value));
                  setBindingHand(hand ? (hand as Hand) : undefined);
                }}
              >
                {map.map(binding => (
                  <option
                    key={`${binding.hand ?? ''}:${binding.semitoneOffset}:${binding.code}`}
                    value={`${binding.hand ?? ''}:${binding.semitoneOffset}`}
                  >
                    {binding.hand === 'left' ? '左 ' : binding.hand === 'right' ? '右 ' : ''}
                    {noteLabel(base + binding.semitoneOffset)} · {keyLabel(binding.code, keyboardLayout, detectedLayoutMap)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={recording || !!conflict}
              onClick={() => {
                setRecording(true);
                setError('');
              }}
            >
              录入新键
            </button>
            <button
              type="button"
              onClick={() => {
                setRecording(false);
                setConflict(null);
                applyMap(KEY_PRESETS[activePreset].map(binding => ({ ...binding })));
              }}
            >
              恢复此预设
            </button>
          </div>
          {recording && <p role="status">请按新的字母、数字或标点键，Esc 取消。</p>}
          {conflict && (
            <div role="dialog" aria-modal="true" aria-label="键位冲突" className="binding-conflict">
              <p>
                {keyLabel(conflict.code, keyboardLayout, detectedLayoutMap)} 已绑定 {noteLabel(base + conflict.offset)}。如何处理？
              </p>
              <div className="player-controls">
                {(['swap', 'overwrite'] as const).map(action => (
                  <button
                    key={action}
                    type="button"
                    onClick={() => {
                      applyMap(remapKey(map, offset, conflict.code, action, bindingHand));
                      setConflict(null);
                    }}
                  >
                    {action === 'swap' ? '交换键位' : '覆盖（原音取消绑定）'}
                  </button>
                ))}
                <button type="button" onClick={() => setConflict(null)}>
                  取消
                </button>
              </div>
            </div>
          )}
          <p className="performance-help">设置自动保存在本机。改键结束后关闭设置并重新启用演奏。</p>
        </div>
      )}
      {error && (
        <p className="player-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
