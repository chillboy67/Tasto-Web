import { describe, expect, it } from 'vitest';
import { KEY_PRESETS, remapKey } from '@/input';
import {
  DEFAULT_PRACTICE_SETTINGS,
  LEGACY_KEYMAP_STORAGE_KEY,
  LEGACY_NOTATION_MODE_STORAGE_KEY,
  effectiveChannelVolume,
  loadPracticeSettings,
  normalizePracticeSettings,
  savePracticeSettings,
} from './index';

describe('跟练与主题设置持久化及独立音量换算', () => {
  it('规范化配置会裁剪越界值并回退非法字段（含主题、键位、八度与谱面）', () => {
    expect(normalizePracticeSettings(null)).toEqual(DEFAULT_PRACTICE_SETTINGS);
    expect(
      normalizePracticeSettings({
        masterVolume: 2,
        pianoVolume: -0.5,
        metronomeVolume: Number.NaN,
        masterMuted: true,
        pianoMuted: 'yes',
        countInEnabled: false,
        freePlayMetronomeEnabled: true,
        tempoScale: 10,
        notationMode: 'staff',
        notationZoom: 0.2,
        themeMode: 'fixed',
        fixedThemeMood: 'dawn',
        keyPreset: 'dual_octave',
        freePlayKeyPreset: 'dual_octave',
        baseOctave: 5,
        showKeyNoteNames: false,
        showKeyShortcuts: false,
      }),
    ).toEqual({
      ...DEFAULT_PRACTICE_SETTINGS,
      masterVolume: 1,
      pianoVolume: 0,
      metronomeVolume: DEFAULT_PRACTICE_SETTINGS.metronomeVolume,
      masterMuted: true,
      pianoMuted: false,
      countInEnabled: false,
      freePlayMetronomeEnabled: true,
      tempoScale: 2.5,
      notationMode: 'staff',
      notationZoom: 0.75,
      themeMode: 'fixed',
      fixedThemeMood: 'dawn',
      keyPreset: 'dual_octave',
      freePlayKeyPreset: 'dual_octave',
      baseOctave: 5,
      showKeyNoteNames: false,
      showKeyShortcuts: false,
    });

    // 非法主题模式、未知主题名、越界八度或重复键位会安全回退默认值
    expect(
      normalizePracticeSettings({
        themeMode: 'manual',
        fixedThemeMood: 'cyberpunk',
        notationMode: 'tabs',
        keyPreset: 'invalid_preset',
        baseOctave: 99,
        keyMaps: {
          default_home_row: [
            { code: 'KeyA', semitoneOffset: 0 },
            { code: 'KeyA', semitoneOffset: 2 },
          ],
        },
      }),
    ).toEqual(DEFAULT_PRACTICE_SETTINGS);
  });

  it('可保存并在重新加载后恢复主题、键位、八度、音量与显示标签设置', () => {
    const store = new Map<string, string>();
    const memoryStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };

    const customHomeRow = remapKey(KEY_PRESETS.default_home_row, 0, 'KeyQ', 'overwrite');

    savePracticeSettings(
      {
        ...DEFAULT_PRACTICE_SETTINGS,
        themeMode: 'fixed',
        fixedThemeMood: 'forest',
        keyPreset: 'dual_octave',
        freePlayKeyPreset: 'dual_octave',
        baseOctave: 3,
        keyMaps: {
          ...DEFAULT_PRACTICE_SETTINGS.keyMaps,
          default_home_row: customHomeRow,
        },
        masterVolume: 0.65,
        pianoVolume: 0.8,
        metronomeMuted: true,
        notationMode: 'staff',
        showKeyNoteNames: false,
      },
      memoryStorage,
    );

    const restored = loadPracticeSettings(memoryStorage);
    expect(restored).toMatchObject({
      themeMode: 'fixed',
      fixedThemeMood: 'forest',
      keyPreset: 'dual_octave',
      freePlayKeyPreset: 'dual_octave',
      baseOctave: 3,
      masterVolume: 0.65,
      pianoVolume: 0.8,
      metronomeMuted: true,
      notationMode: 'staff',
      showKeyNoteNames: false,
    });
    expect(restored.keyMaps.default_home_row.find(b => b.semitoneOffset === 0)?.code).toBe('KeyQ');

    savePracticeSettings(
      { ...restored, themeMode: 'auto', fixedThemeMood: 'forest' },
      memoryStorage,
    );
    expect(loadPracticeSettings(memoryStorage)).toMatchObject({
      themeMode: 'auto',
      fixedThemeMood: 'forest',
    });
  });

  it('兼容读取早期键位与谱面模式的本地存储记录', () => {
    const store = new Map<string, string>([
      [
        LEGACY_KEYMAP_STORAGE_KEY,
        JSON.stringify({
          preset: 'dual_octave',
          octave: 5,
          maps: KEY_PRESETS,
        }),
      ],
      [LEGACY_NOTATION_MODE_STORAGE_KEY, 'staff'],
    ]);
    const memoryStorage = {
      getItem: (key: string) => store.get(key) ?? null,
    };

    const loaded = loadPracticeSettings(memoryStorage);
    expect(loaded.keyPreset).toBe('dual_octave');
    expect(loaded.freePlayKeyPreset).toBe('dual_octave');
    expect(loaded.baseOctave).toBe(5);
    expect(loaded.notationMode).toBe('staff');
  });

  it('主音量与独立声道音量相乘，任一静音输出 0', () => {
    expect(effectiveChannelVolume(0.8, false, 0.5, false)).toBeCloseTo(0.4, 6);
    expect(effectiveChannelVolume(0.8, true, 0.5, false)).toBe(0);
    expect(effectiveChannelVolume(0.8, false, 0.5, true)).toBe(0);
    expect(effectiveChannelVolume(0, false, 1, false)).toBe(0);
  });
});
