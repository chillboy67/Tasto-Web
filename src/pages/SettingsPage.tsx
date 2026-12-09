import { useEffect, useState } from 'react';
import {
  AUDIO_OUTPUT_PROFILES,
  inspectOfflineEnvironment,
  readAudioTelemetry,
  type AudioOutputProfile,
  type AudioRuntimeTelemetry,
  type OfflineEnvironmentStatus,
} from '@/audio/diagnostics';
import {
  detectBrowserKeyboardLayoutMap,
  detectMidiCapabilities,
  inferDetectedLayoutName,
  KEY_PRESETS,
  KEYBOARD_LAYOUT_OPTIONS,
  MAX_BASE_OCTAVE,
  MIN_BASE_OCTAVE,
  type KeyboardLayoutId,
  type KeyMapPresetId,
} from '@/input';
import type { PracticeMode } from '@/practice';
import { NOTATION_ZOOM_STEPS } from '@/render/SongNotation';
import {
  cloneDefaultKeyMaps,
  type FreePlayKeyPresetId,
  type PracticeSettings,
} from '@/storage';
import {
  restoreAutoTheme,
  selectFixedTheme,
  THEME_MOODS,
  THEME_PRESETS,
  type ThemeMood,
} from '@/theme';

export interface SettingsPageProps {
  settings: PracticeSettings;
  activeSongMood: ThemeMood;
  activeSongTitle: string;
  practiceHistoryCount?: number;
  scoreBaseUrl?: string;
  scoreBaseUrlDefault?: string;
  scoreBaseUrlCustomized?: boolean;
  cloudCatalogStatus?: 'loading' | 'cloud' | 'cached' | 'offline';
  cloudCatalogVersion?: string;
  onSaveScoreBaseUrl?: (url: string) => void;
  onResetScoreBaseUrl?: () => void;
  onClearScoreCache?: () => void;
  onClearPracticeHistory?: () => void;
  onUpdateSettings: (patch: Partial<PracticeSettings>) => void;
  onResetAllSettings: () => void;
  onBack: () => void;
  onGoLibrary: () => void;
  onGoFreePlay: () => void;
}

const SPEED_OPTIONS = [0.5, 0.6, 0.75, 0.85, 1, 1.15, 1.25, 1.5] as const;

export function SettingsPage({
  settings,
  activeSongMood,
  activeSongTitle,
  practiceHistoryCount = 0,
  scoreBaseUrl = '',
  scoreBaseUrlDefault = '',
  scoreBaseUrlCustomized = false,
  cloudCatalogStatus = 'loading',
  cloudCatalogVersion,
  onSaveScoreBaseUrl,
  onResetScoreBaseUrl,
  onClearScoreCache,
  onClearPracticeHistory,
  onUpdateSettings,
  onResetAllSettings,
  onBack,
  onGoLibrary,
  onGoFreePlay,
}: SettingsPageProps) {
  const isAutoTheme = settings.themeMode === 'auto';
  const activeMoodLabel = THEME_PRESETS[activeSongMood].label;
  const fixedMoodLabel = THEME_PRESETS[settings.fixedThemeMood].label;
  const midiCaps = detectMidiCapabilities();
  const [detectedLayoutText, setDetectedLayoutText] = useState('检测中…');
  const [offlineStatus, setOfflineStatus] = useState<OfflineEnvironmentStatus | null>(null);
  const [audioProbe, setAudioProbe] = useState<AudioRuntimeTelemetry | null>(null);
  const [scoreBaseUrlDraft, setScoreBaseUrlDraft] = useState(scoreBaseUrl);
  const [scoreSourceFeedback, setScoreSourceFeedback] = useState('');

  useEffect(() => {
    setScoreBaseUrlDraft(scoreBaseUrl);
  }, [scoreBaseUrl]);

  useEffect(() => {
    let active = true;
    void detectBrowserKeyboardLayoutMap().then(layoutMap => {
      if (active) setDetectedLayoutText(inferDetectedLayoutName(layoutMap));
    });
    void inspectOfflineEnvironment().then(status => {
      if (active) setOfflineStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleProbeAudioDevice = async () => {
    if (typeof AudioContext === 'undefined') {
      setAudioProbe(readAudioTelemetry(undefined, settings.latencyCalibrationMs));
      return;
    }
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    try {
      await ctx.resume();
    } catch {
      /* 若系统挂起仍读取基础字段 */
    }
    setAudioProbe(readAudioTelemetry(ctx, settings.latencyCalibrationMs));
    void ctx.close().catch(() => {});
  };

  const handleSelectTheme = (mood: ThemeMood) => {
    const next = selectFixedTheme(mood);
    onUpdateSettings({ themeMode: next.mode, fixedThemeMood: next.fixedMood });
  };

  const handleRestoreAuto = () => {
    const next = restoreAutoTheme({ mode: settings.themeMode, fixedMood: settings.fixedThemeMood });
    onUpdateSettings({ themeMode: next.mode, fixedThemeMood: next.fixedMood });
  };

  const handleResetKeyMaps = () => {
    onUpdateSettings({ keyMaps: cloneDefaultKeyMaps() });
  };

  const customCount = (preset: KeyMapPresetId) => {
    const current = settings.keyMaps[preset];
    const baseline = KEY_PRESETS[preset];
    if (current.length !== baseline.length) return true;
    return current.some(
      (item, index) =>
        item.code !== baseline[index]?.code ||
        item.semitoneOffset !== baseline[index]?.semitoneOffset ||
        item.hand !== baseline[index]?.hand,
    );
  };

  return (
    <section className="settings-page panel" aria-label="应用设置">
      <div className="detail-top-bar">
        <button type="button" className="btn-ghost" onClick={onBack}>
          ← 返回上一页
        </button>
        <div className="detail-top-actions">
          <button type="button" className="btn-ghost" onClick={onGoLibrary}>
            返回曲库
          </button>
          <button type="button" className="btn-ghost" onClick={onGoFreePlay}>
            自由弹奏
          </button>
        </div>
      </div>

      <header className="settings-header">
        <div>
          <h2 className="page-title">设置</h2>
          <p className="page-lead">
            键位预设、曲风主题、独立音量、节拍器与谱面偏好均保存在本机，刷新后自动恢复。
          </p>
        </div>
        <button type="button" className="btn-secondary" onClick={onResetAllSettings}>
          恢复全部默认设置
        </button>
      </header>

      <div className="settings-grid">
        <section className="settings-card" aria-label="键位与琴键显示设置">
          <h3 className="section-heading">键位与琴键显示</h3>

          <div className="settings-row">
            <label htmlFor="setting-practice-preset">
              <strong>歌曲跟练键位预设</strong>
              <small>进入歌曲跟练时使用的默认键位布局</small>
            </label>
            <select
              id="setting-practice-preset"
              aria-label="歌曲跟练键位预设"
              value={settings.keyPreset}
              onChange={event => {
                const next = event.target.value as KeyMapPresetId;
                const patch: Partial<PracticeSettings> = { keyPreset: next };
                if (next !== 'split_hands') {
                  patch.freePlayKeyPreset = next;
                }
                onUpdateSettings(patch);
              }}
            >
              <option value="split_hands">左右手分区（自动按声部分配）</option>
              <option value="default_home_row">主键区 · A = C4</option>
              <option value="dual_octave">ZXC / QWE · 双八度</option>
            </select>
          </div>

          <div className="settings-row">
            <label htmlFor="setting-freeplay-preset">
              <strong>自由弹奏键位预设</strong>
              <small>自由弹奏使用的键位方案（与歌曲分区互不冲突）</small>
            </label>
            <select
              id="setting-freeplay-preset"
              aria-label="自由弹奏键位预设"
              value={settings.freePlayKeyPreset}
              onChange={event =>
                onUpdateSettings({ freePlayKeyPreset: event.target.value as FreePlayKeyPresetId })
              }
            >
              <option value="default_home_row">主键区 · A = C4</option>
              <option value="dual_octave">ZXC / QWE · 双八度</option>
            </select>
          </div>

          <div className="settings-row">
            <label htmlFor="setting-base-octave">
              <strong>自由弹奏基准八度</strong>
              <small>对应主键区 A 键起始音高，方向键 ← / → 也可在弹奏中调整</small>
            </label>
            <select
              id="setting-base-octave"
              aria-label="自由弹奏基准八度"
              value={settings.baseOctave}
              onChange={event => onUpdateSettings({ baseOctave: Number(event.target.value) })}
            >
              {Array.from(
                { length: MAX_BASE_OCTAVE - MIN_BASE_OCTAVE + 1 },
                (_, idx) => MIN_BASE_OCTAVE + idx,
              ).map(oct => (
                <option key={oct} value={oct}>
                  C{oct}（第 {oct} 八度）
                </option>
              ))}
            </select>
          </div>

          <div className="settings-row">
            <label htmlFor="setting-keyboard-layout">
              <strong>物理键盘布局标签</strong>
              <small>按键位置固定，仅键帽文字随布局变化 · {detectedLayoutText}</small>
            </label>
            <select
              id="setting-keyboard-layout"
              aria-label="物理键盘布局标签"
              value={settings.keyboardLayout}
              onChange={event =>
                onUpdateSettings({ keyboardLayout: event.target.value as KeyboardLayoutId })
              }
            >
              {KEYBOARD_LAYOUT_OPTIONS.map(option => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="settings-toggles">
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={settings.showKeyShortcuts}
                onChange={event => onUpdateSettings({ showKeyShortcuts: event.target.checked })}
              />
              <span>在琴键上显示电脑键位提示（如 A / S / 左 Z）</span>
            </label>
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={settings.showKeyNoteNames}
                onChange={event => onUpdateSettings({ showKeyNoteNames: event.target.checked })}
              />
              <span>在琴键上显示音名（如 C4 / F♯4）</span>
            </label>
          </div>

          <div className="settings-keymap-status">
            <span>
              自定义改键状态：
              {customCount('default_home_row') || customCount('dual_octave') || customCount('split_hands')
                ? '已保存自定义键位'
                : '使用预设默认键位'}
            </span>
            <button type="button" className="btn-ghost" onClick={handleResetKeyMaps}>
              重置自定义键位
            </button>
          </div>
        </section>

        <section className="settings-card" aria-label="主题与视觉设置">
          <h3 className="section-heading">曲风主题</h3>
          <p className="settings-hint">
            {isAutoTheme
              ? `当前为「随歌曲自动切换」，对应曲目「${activeSongTitle}」的「${activeMoodLabel}」主题。`
              : `当前已手动固定为「${fixedMoodLabel}」主题，切歌时保持不变。`}
          </p>

          <div className="settings-theme-mode">
            <button
              type="button"
              className={isAutoTheme ? 'btn-primary' : 'btn-secondary'}
              aria-pressed={isAutoTheme}
              onClick={handleRestoreAuto}
            >
              {isAutoTheme ? '已开启：随歌曲自动切换' : '恢复随歌曲自动切换'}
            </button>
          </div>

          <div className="settings-theme-grid" role="group" aria-label="选择固定主题">
            {THEME_MOODS.map(mood => {
              const preset = THEME_PRESETS[mood];
              const isSelected = !isAutoTheme && settings.fixedThemeMood === mood;
              const isEffective = isAutoTheme
                ? activeSongMood === mood
                : settings.fixedThemeMood === mood;
              return (
                <button
                  key={mood}
                  type="button"
                  className={`theme-option-card${isEffective ? ' is-effective' : ''}`}
                  data-theme-control="true"
                  data-settings-mood={mood}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectTheme(mood)}
                >
                  <span
                    className="theme-option-preview"
                    aria-hidden="true"
                    style={{
                      background: `linear-gradient(135deg, ${preset.backgroundTop} 0%, ${preset.backgroundMid} 52%, ${preset.backgroundBottom} 100%)`,
                    }}
                  >
                    <i style={{ background: preset.leftHand }} />
                    <i style={{ background: preset.rightHand }} />
                  </span>
                  <strong>{preset.label}</strong>
                  <small>{preset.genreHint}</small>
                </button>
              );
            })}
          </div>
        </section>

        <section className="settings-card" aria-label="音量与节拍器设置">
          <h3 className="section-heading">音量与节拍器</h3>

          <div className="settings-mixer">
            <div className="mixer-row">
              <label htmlFor="settings-vol-master">主音量</label>
              <input
                id="settings-vol-master"
                aria-label="设置页主音量"
                type="range"
                min={0}
                max={100}
                value={Math.round(settings.masterVolume * 100)}
                onChange={event =>
                  onUpdateSettings({ masterVolume: Number(event.target.value) / 100 })
                }
              />
              <span className="mixer-percent">
                {settings.masterMuted ? '静音' : `${Math.round(settings.masterVolume * 100)}%`}
              </span>
              <button
                type="button"
                aria-pressed={settings.masterMuted}
                onClick={() => onUpdateSettings({ masterMuted: !settings.masterMuted })}
              >
                {settings.masterMuted ? '取消静音' : '静音'}
              </button>
            </div>

            <div className="mixer-row">
              <label htmlFor="settings-vol-piano">钢琴</label>
              <input
                id="settings-vol-piano"
                aria-label="设置页钢琴音量"
                type="range"
                min={0}
                max={100}
                value={Math.round(settings.pianoVolume * 100)}
                onChange={event =>
                  onUpdateSettings({ pianoVolume: Number(event.target.value) / 100 })
                }
              />
              <span className="mixer-percent">
                {settings.pianoMuted ? '静音' : `${Math.round(settings.pianoVolume * 100)}%`}
              </span>
              <button
                type="button"
                aria-pressed={settings.pianoMuted}
                onClick={() => onUpdateSettings({ pianoMuted: !settings.pianoMuted })}
              >
                {settings.pianoMuted ? '取消静音' : '静音'}
              </button>
            </div>

            <div className="mixer-row">
              <label htmlFor="settings-vol-metronome">节拍器</label>
              <input
                id="settings-vol-metronome"
                aria-label="设置页节拍器音量"
                type="range"
                min={0}
                max={100}
                value={Math.round(settings.metronomeVolume * 100)}
                onChange={event =>
                  onUpdateSettings({ metronomeVolume: Number(event.target.value) / 100 })
                }
              />
              <span className="mixer-percent">
                {settings.metronomeMuted
                  ? '静音'
                  : `${Math.round(settings.metronomeVolume * 100)}%`}
              </span>
              <button
                type="button"
                aria-pressed={settings.metronomeMuted}
                onClick={() => onUpdateSettings({ metronomeMuted: !settings.metronomeMuted })}
              >
                {settings.metronomeMuted ? '取消静音' : '静音'}
              </button>
            </div>
          </div>

          <div className="settings-toggles">
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={settings.metronomeEnabled}
                onChange={event => onUpdateSettings({ metronomeEnabled: event.target.checked })}
              />
              <span>跟练模式默认开启机械节拍器</span>
            </label>
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={settings.countInEnabled}
                onChange={event => onUpdateSettings({ countInEnabled: event.target.checked })}
              />
              <span>跟练开始时按当前拍号播放一小节预备拍</span>
            </label>
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={settings.freePlayMetronomeEnabled}
                onChange={event =>
                  onUpdateSettings({ freePlayMetronomeEnabled: event.target.checked })
                }
              />
              <span>自由弹奏默认开启节拍器</span>
            </label>
          </div>
        </section>

        <section className="settings-card" aria-label="谱面与跟练偏好设置">
          <h3 className="section-heading">谱面与跟练偏好</h3>

          <div className="settings-row">
            <label htmlFor="setting-notation-mode">
              <strong>默认谱面视图</strong>
              <small>进入歌曲跟练时优先显示的记谱方式</small>
            </label>
            <select
              id="setting-notation-mode"
              aria-label="默认谱面视图"
              value={settings.notationMode}
              onChange={event =>
                onUpdateSettings({ notationMode: event.target.value as 'numbered' | 'staff' })
              }
            >
              <option value="numbered">简谱（1–7 唱名）</option>
              <option value="staff">五线谱（大谱表）</option>
            </select>
          </div>

          <div className="settings-row">
            <label htmlFor="setting-notation-zoom">
              <strong>默认谱面缩放</strong>
              <small>调整简谱与五线谱的默认阅读尺寸</small>
            </label>
            <select
              id="setting-notation-zoom"
              aria-label="默认谱面缩放"
              value={String(settings.notationZoom)}
              onChange={event => onUpdateSettings({ notationZoom: Number(event.target.value) })}
            >
              {NOTATION_ZOOM_STEPS.map(step => (
                <option key={step} value={String(step)}>
                  {Math.round(step * 100)}%{step === 1 ? '（默认）' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="settings-row">
            <label htmlFor="setting-tempo-scale">
              <strong>默认跟练速度</strong>
              <small>按歌曲原速缩放，变速保持原音高</small>
            </label>
            <select
              id="setting-tempo-scale"
              aria-label="默认跟练速度"
              value={String(
                SPEED_OPTIONS.find(option => Math.abs(option - settings.tempoScale) < 0.005) ??
                  settings.tempoScale,
              )}
              onChange={event => onUpdateSettings({ tempoScale: Number(event.target.value) })}
            >
              {!SPEED_OPTIONS.some(option => Math.abs(option - settings.tempoScale) < 0.005) && (
                <option value={String(settings.tempoScale)}>
                  {Math.round(settings.tempoScale * 100)}%
                </option>
              )}
              {SPEED_OPTIONS.map(scale => (
                <option key={scale} value={String(scale)}>
                  {Math.round(scale * 100)}%{scale === 1 ? '（原速）' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="settings-row">
            <label htmlFor="setting-practice-mode">
              <strong>默认练习模式</strong>
              <small>区分等待弹对、自由跟弹与示范播放三种模式</small>
            </label>
            <select
              id="setting-practice-mode"
              aria-label="默认练习模式"
              value={settings.practiceMode}
              onChange={event =>
                onUpdateSettings({ practiceMode: event.target.value as PracticeMode })
              }
            >
              <option value="wait_for_note">等待弹对（按提示弹对后推进）</option>
              <option value="free_follow">自由跟弹（按时钟推进并计分）</option>
              <option value="demo">示范播放（仅聆听与观察）</option>
            </select>
          </div>

          <div className="settings-toggles">
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={settings.scoringEnabled}
                onChange={event => onUpdateSettings({ scoringEnabled: event.target.checked })}
              />
              <span>开启练习评分与自动保存本机记录（仅评音高、时机与保持，可随时关闭）</span>
            </label>
            <label className="settings-checkbox">
              <input
                type="checkbox"
                checked={settings.accompanimentEnabled}
                onChange={event => onUpdateSettings({ accompanimentEnabled: event.target.checked })}
              />
              <span>分手练习时默认开启另一只手伴奏</span>
            </label>
          </div>

          <div className="settings-row">
            <label htmlFor="setting-audio-profile">
              <strong>音频输出设备类型</strong>
              <small>区分有线耳机、扬声器与蓝牙输出，辅助设置延迟补偿</small>
            </label>
            <select
              id="setting-audio-profile"
              aria-label="音频输出设备类型"
              value={settings.audioOutputProfile}
              onChange={event => {
                const profile = event.target.value as AudioOutputProfile;
                const found = AUDIO_OUTPUT_PROFILES.find(item => item.id === profile);
                onUpdateSettings({
                  audioOutputProfile: profile,
                  ...(found ? { latencyCalibrationMs: found.recommendedCalibrationMs } : {}),
                });
              }}
            >
              {AUDIO_OUTPUT_PROFILES.map(profile => (
                <option key={profile.id} value={profile.id}>
                  {profile.label}
                </option>
              ))}
            </select>
          </div>

          <div className="settings-row">
            <label htmlFor="setting-latency-calibration">
              <strong>
                输入延迟校准：{settings.latencyCalibrationMs === 0 ? '0 ms（默认）' : `${settings.latencyCalibrationMs > 0 ? '+' : ''}${settings.latencyCalibrationMs} ms`}
              </strong>
              <small>用于蓝牙耳机或外接音频设备补偿，随每次评分结果一同记录</small>
            </label>
            <input
              id="setting-latency-calibration"
              aria-label="输入延迟校准"
              type="range"
              min={-200}
              max={200}
              step={5}
              value={settings.latencyCalibrationMs}
              onChange={event =>
                onUpdateSettings({ latencyCalibrationMs: Number(event.target.value) })
              }
            />
          </div>
        </section>

        <section className="settings-card" aria-label="云端曲库与本地缓存">
          <h3 className="section-heading">云端曲库与本地缓存</h3>

          <div className="settings-row">
            <label htmlFor="setting-score-base-url">
              <strong>曲库根地址</strong>
              <small>
                目录下需同时提供 catalog.json 与各曲目的 &lt;id&gt;.score.json，可整体切换到 GitHub Raw、Pages 或对象存储
              </small>
            </label>
            <input
              id="setting-score-base-url"
              className="settings-text-input"
              aria-label="曲库根地址"
              type="url"
              inputMode="url"
              spellCheck={false}
              placeholder={scoreBaseUrlDefault}
              value={scoreBaseUrlDraft}
              onChange={event => setScoreBaseUrlDraft(event.target.value)}
            />
          </div>

          <div className="settings-keymap-status">
            <span>
              当前状态：
              {cloudCatalogStatus === 'cloud'
                ? `云端清单已同步${cloudCatalogVersion ? `（${cloudCatalogVersion}）` : ''}`
                : cloudCatalogStatus === 'cached'
                  ? '使用本机缓存清单'
                  : cloudCatalogStatus === 'offline'
                    ? '云端不可达，仅内置曲目'
                    : '正在同步…'}
              {scoreBaseUrlCustomized ? ' · 已自定义地址' : ' · 默认地址'}
            </span>
            <div className="settings-inline-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  onSaveScoreBaseUrl?.(scoreBaseUrlDraft);
                  setScoreSourceFeedback('曲库地址已保存，正在重新同步清单…');
                }}
              >
                保存并同步
              </button>
              <button
                type="button"
                className="btn-ghost"
                disabled={!scoreBaseUrlCustomized}
                onClick={() => {
                  onResetScoreBaseUrl?.();
                  setScoreSourceFeedback('已恢复默认曲库地址');
                }}
              >
                恢复默认
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  onClearScoreCache?.();
                  setScoreSourceFeedback('已清除本机谱面缓存，云端曲目下次打开时会重新下载');
                }}
              >
                清除谱面缓存
              </button>
            </div>
          </div>

          <p className="settings-hint">
            生效地址：<code>{scoreBaseUrl}</code>
          </p>
          <p className="settings-hint">
            内置入门曲随包发布，断网也能直接打开跟练；云端曲目首次打开时按需下载，并按版本号与 SHA-256 校验后缓存到本机。
          </p>
          {scoreSourceFeedback && <p className="settings-hint">{scoreSourceFeedback}</p>}
        </section>

        <section className="settings-card" aria-label="MIDI 能力检测与练习记录">
          <h3 className="section-heading">MIDI 与本机记录</h3>
          <dl className="midi-capability-list">
            <div>
              <dt>本地 MIDI / MusicXML 文件解析</dt>
              <dd className="is-supported">{midiCaps.fileParsing ? '已支持（纯本机离线解析）' : '不可用'}</dd>
            </div>
            <div>
              <dt>MIDI 键盘输入（含延音踏板）</dt>
              <dd className={midiCaps.webMidiInput ? 'is-supported' : 'is-unsupported'}>
                {midiCaps.webMidiInput ? '已支持（在演奏区点击连接授权）' : '当前浏览器不支持'}
              </dd>
            </div>
            <div>
              <dt>MIDI 输出端口</dt>
              <dd className={midiCaps.webMidiOutput ? 'is-supported' : 'is-unsupported'}>
                {midiCaps.webMidiOutput ? '已支持' : '当前浏览器不支持'}
              </dd>
            </div>
          </dl>
          <p className="settings-hint">{midiCaps.summary}</p>
          <dl className="midi-capability-list" aria-label="运行环境与离线状态">
            <div>
              <dt>运行方式</dt>
              <dd className={!offlineStatus?.isFileProtocol ? 'is-supported' : 'is-unsupported'}>
                {offlineStatus
                  ? offlineStatus.desktopRuntime.isElectron
                    ? '桌面版'
                    : '网页版'
                  : '检测中…'}
              </dd>
            </div>
            <div>
              <dt>离线运行与缓存状态</dt>
              <dd
                className={
                  offlineStatus?.serviceWorkerStatus === 'electron_protocol' ||
                  offlineStatus?.serviceWorkerStatus === 'active'
                    ? 'is-supported'
                    : 'is-unsupported'
                }
              >
                {offlineStatus?.serviceWorkerStatus === 'electron_protocol'
                  ? '本地桌面资源包（完全离线可运行）'
                  : offlineStatus?.serviceWorkerStatus === 'active'
                    ? `离线缓存已就绪（当前${offlineStatus.online ? '在线' : '离线'}）`
                    : offlineStatus?.serviceWorkerStatus === 'installing'
                      ? '离线缓存正在初始化…'
                      : '离线缓存未启用（本地预览或受限环境）'}
              </dd>
            </div>
            <div>
              <dt>音频设备采样率与延迟自检</dt>
              <dd className={audioProbe?.sampleRate ? 'is-supported' : undefined}>
                {audioProbe
                  ? `${audioProbe.sampleRate ? `${audioProbe.sampleRate} Hz` : '未知采样率'} · 基础缓冲 ${audioProbe.baseLatencyMs !== null ? `${audioProbe.baseLatencyMs} ms` : '未知'} · 输出延迟 ${audioProbe.outputLatencyMs !== null ? `${audioProbe.outputLatencyMs} ms` : '未上报'} · ${audioProbe.calibrationLabel}`
                  : '点击下方按钮检测音频延迟'}
              </dd>
            </div>
          </dl>
          <div className="settings-keymap-status">
            <button type="button" className="btn-ghost" onClick={() => void handleProbeAudioDevice()}>
              检测音频采样率与延迟
            </button>
          </div>
          <div className="settings-keymap-status">
            <span>本机已保存练习记录：{practiceHistoryCount} 条</span>
            {onClearPracticeHistory && practiceHistoryCount > 0 && (
              <button type="button" className="btn-ghost" onClick={onClearPracticeHistory}>
                清空练习记录
              </button>
            )}
          </div>
        </section>
      </div>
    </section>
  );
}
