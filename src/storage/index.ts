/**
 * 本地持久化模块入口（Settings、IndexedDB）
 * localStorage 仅保存小型偏好设置，大文件与练习历史使用 IndexedDB。
 */

import {
  DEFAULT_BASE_OCTAVE,
  KEY_PRESETS,
  MAX_BASE_OCTAVE,
  MIN_BASE_OCTAVE,
  isAssignableCode,
  isKeyboardLayoutId,
  type KeyBinding,
  type KeyMapPresetId,
  type KeyboardLayoutId,
} from '@/input';
import { isAudioOutputProfile, type AudioOutputProfile } from '@/audio/diagnostics';
import type { PracticeMode } from '@/practice';
import type { NotationMode } from '@/render/notationModel';
import {
  DEFAULT_THEME_PREFERENCE,
  isThemeMode,
  isThemeMood,
  type ThemeMode,
  type ThemeMood,
} from '@/theme';

export const SETTINGS_STORAGE_KEY = 'piano-simulator.settings.v1';
export const LEGACY_KEYMAP_STORAGE_KEY = 'piano.free-play.v2';
export const LEGACY_NOTATION_MODE_STORAGE_KEY = 'piano.notation-mode.v1';
export const STORAGE_MODULE_STATUS = 'ready' as const;

export type FreePlayKeyPresetId = Exclude<KeyMapPresetId, 'split_hands'>;
export type KeyMapCollection = Record<KeyMapPresetId, KeyBinding[]>;

export interface PracticeSettings {
  masterVolume: number;
  masterMuted: boolean;
  pianoVolume: number;
  pianoMuted: boolean;
  metronomeVolume: number;
  metronomeMuted: boolean;
  metronomeEnabled: boolean;
  freePlayMetronomeEnabled: boolean;
  countInEnabled: boolean;
  tempoScale: number;
  notationMode: NotationMode;
  notationZoom: number;
  themeMode: ThemeMode;
  fixedThemeMood: ThemeMood;
  keyPreset: KeyMapPresetId;
  freePlayKeyPreset: FreePlayKeyPresetId;
  baseOctave: number;
  keyMaps: KeyMapCollection;
  showKeyNoteNames: boolean;
  showKeyShortcuts: boolean;
  practiceMode: PracticeMode;
  accompanimentEnabled: boolean;
  scoringEnabled: boolean;
  latencyCalibrationMs: number;
  keyboardLayout: KeyboardLayoutId;
  audioOutputProfile: AudioOutputProfile;
}

const KEY_PRESET_IDS: readonly KeyMapPresetId[] = [
  'split_hands',
  'default_home_row',
  'dual_octave',
];

export function cloneDefaultKeyMaps(): KeyMapCollection {
  return {
    split_hands: KEY_PRESETS.split_hands.map(binding => ({ ...binding })),
    default_home_row: KEY_PRESETS.default_home_row.map(binding => ({ ...binding })),
    dual_octave: KEY_PRESETS.dual_octave.map(binding => ({ ...binding })),
  };
}

export const DEFAULT_PRACTICE_SETTINGS: PracticeSettings = {
  masterVolume: 0.85,
  masterMuted: false,
  pianoVolume: 0.9,
  pianoMuted: false,
  metronomeVolume: 0.75,
  metronomeMuted: false,
  metronomeEnabled: true,
  freePlayMetronomeEnabled: false,
  countInEnabled: true,
  tempoScale: 1,
  notationMode: 'numbered',
  notationZoom: 1,
  themeMode: DEFAULT_THEME_PREFERENCE.mode,
  fixedThemeMood: DEFAULT_THEME_PREFERENCE.fixedMood,
  keyPreset: 'split_hands',
  freePlayKeyPreset: 'default_home_row',
  baseOctave: DEFAULT_BASE_OCTAVE,
  keyMaps: cloneDefaultKeyMaps(),
  showKeyNoteNames: true,
  showKeyShortcuts: true,
  practiceMode: 'wait_for_note',
  accompanimentEnabled: false,
  scoringEnabled: true,
  latencyCalibrationMs: 0,
  keyboardLayout: 'auto',
  audioOutputProfile: 'wired',
};

export function createDefaultPracticeSettings(): PracticeSettings {
  return {
    ...DEFAULT_PRACTICE_SETTINGS,
    keyMaps: cloneDefaultKeyMaps(),
  };
}

function clampUnit(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

function clampRange(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function readThemeMode(value: unknown, fallback: ThemeMode): ThemeMode {
  return isThemeMode(value) ? value : fallback;
}

function readThemeMood(value: unknown, fallback: ThemeMood): ThemeMood {
  if (value === 'amber') return 'warm';
  return isThemeMood(value) ? value : fallback;
}

function readNotationMode(value: unknown, fallback: NotationMode): NotationMode {
  return value === 'numbered' || value === 'staff' ? value : fallback;
}

function readPracticeMode(value: unknown, fallback: PracticeMode): PracticeMode {
  return value === 'demo' || value === 'free_follow' || value === 'wait_for_note' ? value : fallback;
}

function isKeyMapPresetId(value: unknown): value is KeyMapPresetId {
  return typeof value === 'string' && Object.hasOwn(KEY_PRESETS, value);
}

function isFreePlayKeyPresetId(value: unknown): value is FreePlayKeyPresetId {
  return value === 'default_home_row' || value === 'dual_octave';
}

function readOctave(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) return fallback;
  if (value < MIN_BASE_OCTAVE || value > MAX_BASE_OCTAVE) return fallback;
  return value;
}

function normalizeBindingList(raw: unknown, fallback: KeyBinding[]): KeyBinding[] {
  if (!Array.isArray(raw) || raw.length > 47) {
    return fallback.map(binding => ({ ...binding }));
  }

  const parsed: KeyBinding[] = [];
  const seenCodes = new Set<string>();
  const seenTargets = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      return fallback.map(binding => ({ ...binding }));
    }
    const candidate = item as Partial<KeyBinding>;
    if (
      typeof candidate.code !== 'string' ||
      !isAssignableCode(candidate.code) ||
      typeof candidate.semitoneOffset !== 'number' ||
      !Number.isInteger(candidate.semitoneOffset) ||
      Math.abs(candidate.semitoneOffset) > 87 ||
      (candidate.hand !== undefined && candidate.hand !== 'left' && candidate.hand !== 'right')
    ) {
      return fallback.map(binding => ({ ...binding }));
    }

    const targetKey = `${candidate.hand ?? ''}:${candidate.semitoneOffset}`;
    if (seenCodes.has(candidate.code) || seenTargets.has(targetKey)) {
      return fallback.map(binding => ({ ...binding }));
    }
    seenCodes.add(candidate.code);
    seenTargets.add(targetKey);
    parsed.push({
      code: candidate.code,
      semitoneOffset: candidate.semitoneOffset,
      ...(candidate.hand ? { hand: candidate.hand } : {}),
    });
  }

  return parsed;
}

function normalizeKeyMaps(raw: unknown): KeyMapCollection {
  const defaults = cloneDefaultKeyMaps();
  if (!raw || typeof raw !== 'object') return defaults;
  const input = raw as Partial<Record<KeyMapPresetId, unknown>>;
  const result = cloneDefaultKeyMaps();
  for (const preset of KEY_PRESET_IDS) {
    if (input[preset] !== undefined) {
      result[preset] = normalizeBindingList(input[preset], defaults[preset]);
    }
  }
  return result;
}

export function normalizePracticeSettings(raw: unknown): PracticeSettings {
  if (!raw || typeof raw !== 'object') return createDefaultPracticeSettings();
  const input = raw as Partial<Record<keyof PracticeSettings, unknown>>;
  const keyPreset = isKeyMapPresetId(input.keyPreset)
    ? input.keyPreset
    : DEFAULT_PRACTICE_SETTINGS.keyPreset;
  const freePlayKeyPreset = isFreePlayKeyPresetId(input.freePlayKeyPreset)
    ? input.freePlayKeyPreset
    : keyPreset === 'dual_octave'
      ? 'dual_octave'
      : DEFAULT_PRACTICE_SETTINGS.freePlayKeyPreset;

  return {
    masterVolume: clampUnit(input.masterVolume, DEFAULT_PRACTICE_SETTINGS.masterVolume),
    masterMuted: readBoolean(input.masterMuted, DEFAULT_PRACTICE_SETTINGS.masterMuted),
    pianoVolume: clampUnit(input.pianoVolume, DEFAULT_PRACTICE_SETTINGS.pianoVolume),
    pianoMuted: readBoolean(input.pianoMuted, DEFAULT_PRACTICE_SETTINGS.pianoMuted),
    metronomeVolume: clampUnit(input.metronomeVolume, DEFAULT_PRACTICE_SETTINGS.metronomeVolume),
    metronomeMuted: readBoolean(input.metronomeMuted, DEFAULT_PRACTICE_SETTINGS.metronomeMuted),
    metronomeEnabled: readBoolean(input.metronomeEnabled, DEFAULT_PRACTICE_SETTINGS.metronomeEnabled),
    freePlayMetronomeEnabled: readBoolean(
      input.freePlayMetronomeEnabled,
      DEFAULT_PRACTICE_SETTINGS.freePlayMetronomeEnabled,
    ),
    countInEnabled: readBoolean(input.countInEnabled, DEFAULT_PRACTICE_SETTINGS.countInEnabled),
    tempoScale: clampRange(input.tempoScale, 0.25, 2.5, DEFAULT_PRACTICE_SETTINGS.tempoScale),
    notationMode: readNotationMode(input.notationMode, DEFAULT_PRACTICE_SETTINGS.notationMode),
    notationZoom: clampRange(input.notationZoom, 0.75, 1.5, DEFAULT_PRACTICE_SETTINGS.notationZoom),
    themeMode: readThemeMode(input.themeMode, DEFAULT_PRACTICE_SETTINGS.themeMode),
    fixedThemeMood: readThemeMood(input.fixedThemeMood, DEFAULT_PRACTICE_SETTINGS.fixedThemeMood),
    keyPreset,
    freePlayKeyPreset,
    baseOctave: readOctave(input.baseOctave, DEFAULT_PRACTICE_SETTINGS.baseOctave),
    keyMaps: normalizeKeyMaps(input.keyMaps),
    showKeyNoteNames: readBoolean(input.showKeyNoteNames, DEFAULT_PRACTICE_SETTINGS.showKeyNoteNames),
    showKeyShortcuts: readBoolean(input.showKeyShortcuts, DEFAULT_PRACTICE_SETTINGS.showKeyShortcuts),
    practiceMode: readPracticeMode(input.practiceMode, DEFAULT_PRACTICE_SETTINGS.practiceMode),
    accompanimentEnabled: readBoolean(
      input.accompanimentEnabled,
      DEFAULT_PRACTICE_SETTINGS.accompanimentEnabled,
    ),
    scoringEnabled: readBoolean(input.scoringEnabled, DEFAULT_PRACTICE_SETTINGS.scoringEnabled),
    latencyCalibrationMs: Math.round(
      clampRange(input.latencyCalibrationMs, -200, 200, DEFAULT_PRACTICE_SETTINGS.latencyCalibrationMs),
    ),
    keyboardLayout: isKeyboardLayoutId(input.keyboardLayout)
      ? input.keyboardLayout
      : DEFAULT_PRACTICE_SETTINGS.keyboardLayout,
    audioOutputProfile: isAudioOutputProfile(input.audioOutputProfile)
      ? input.audioOutputProfile
      : DEFAULT_PRACTICE_SETTINGS.audioOutputProfile,
  };
}

function readLegacyOverrides(target: Pick<Storage, 'getItem'>): Partial<Record<keyof PracticeSettings, unknown>> {
  const overrides: Partial<Record<keyof PracticeSettings, unknown>> = {};
  try {
    const legacyKeymapText = target.getItem(LEGACY_KEYMAP_STORAGE_KEY);
    if (legacyKeymapText) {
      const legacy = JSON.parse(legacyKeymapText) as {
        preset?: unknown;
        octave?: unknown;
        maps?: unknown;
      } | null;
      if (legacy && typeof legacy === 'object') {
        if (legacy.preset !== undefined) overrides.keyPreset = legacy.preset;
        if (legacy.octave !== undefined) overrides.baseOctave = legacy.octave;
        if (legacy.maps !== undefined) overrides.keyMaps = legacy.maps;
      }
    }
  } catch {
    /* 忽略损坏的历史键位记录 */
  }
  try {
    const legacyNotation = target.getItem(LEGACY_NOTATION_MODE_STORAGE_KEY);
    if (legacyNotation === 'numbered' || legacyNotation === 'staff') {
      overrides.notationMode = legacyNotation;
    }
  } catch {
    /* 忽略读取失败 */
  }
  return overrides;
}

export function loadPracticeSettings(storage?: Pick<Storage, 'getItem'>): PracticeSettings {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return createDefaultPracticeSettings();
  try {
    const legacy = readLegacyOverrides(target);
    const text = target.getItem(SETTINGS_STORAGE_KEY);
    if (!text) {
      return normalizePracticeSettings(legacy);
    }
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') {
      return normalizePracticeSettings(legacy);
    }
    return normalizePracticeSettings({ ...legacy, ...(parsed as Record<string, unknown>) });
  } catch {
    return createDefaultPracticeSettings();
  }
}

export function savePracticeSettings(
  settings: PracticeSettings,
  storage?: Pick<Storage, 'setItem'>,
): void {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  const normalized = normalizePracticeSettings(settings);
  try {
    target.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    /* 隐私模式或存储不可用时仅保留本次会话状态。 */
  }
}

export function effectiveChannelVolume(
  masterVolume: number,
  masterMuted: boolean,
  channelVolume: number,
  channelMuted: boolean,
): number {
  if (masterMuted || channelMuted) return 0;
  return clampUnit(masterVolume, 1) * clampUnit(channelVolume, 1);
}

export * from './indexedDb';
export * from './scoreCache';
