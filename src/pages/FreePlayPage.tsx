import { useState } from 'react';
import { noteLabel } from '@/input';
import {
  effectiveChannelVolume,
  type PracticeSettings,
} from '@/storage';
import { FreePlay } from './FreePlay';
import { Metronome } from './Metronome';

export interface FreePlayPageProps {
  settings: PracticeSettings;
  onUpdateSettings: (patch: Partial<PracticeSettings>) => void;
  activeSongTitle?: string;
  onBackToLibrary: () => void;
  onBackToDetail?: () => void;
  onOpenSettings: () => void;
}

const METER_OPTIONS = [
  { label: '4/4', numerator: 4, denominator: 4 },
  { label: '3/4', numerator: 3, denominator: 4 },
  { label: '6/8', numerator: 6, denominator: 8 },
] as const;

export function FreePlayPage({
  settings,
  onUpdateSettings,
  activeSongTitle,
  onBackToLibrary,
  onBackToDetail,
  onOpenSettings,
}: FreePlayPageProps) {
  const [bpm, setBpm] = useState(80);
  const [meterIndex, setMeterIndex] = useState(0);
  const meter = METER_OPTIONS[meterIndex];

  const pianoVolume = effectiveChannelVolume(
    settings.masterVolume,
    settings.masterMuted,
    settings.pianoVolume,
    settings.pianoMuted,
  );
  const metronomeVolume = effectiveChannelVolume(
    settings.masterVolume,
    settings.masterMuted,
    settings.metronomeVolume,
    settings.metronomeMuted,
  );

  const volumeSummary = settings.masterMuted
    ? '音量 · 已静音'
    : `音量 · ${Math.round(settings.masterVolume * 100)}%`;

  return (
    <section className="free-play-page panel" aria-label="自由弹奏">
      <FreePlay
        pianoVolume={pianoVolume}
        practiceSettings={settings}
        onUpdateSettings={onUpdateSettings}
      >
        {view => (
          <>
            <Metronome
              active={view.active}
              complete={false}
              bpm={bpm}
              timeSignature={{ numerator: meter.numerator, denominator: meter.denominator }}
              enabled={settings.freePlayMetronomeEnabled}
              countInEnabled={false}
              volume={metronomeVolume}
              onBpmChange={setBpm}
              onEnabledChange={freePlayMetronomeEnabled =>
                onUpdateSettings({ freePlayMetronomeEnabled })
              }
            />

            <div className="practice-nav-row" aria-label="自由弹奏导航">
              <button
                type="button"
                className="ghost-nav-btn"
                onClick={() => {
                  view.stop();
                  onBackToLibrary();
                }}
              >
                ← 返回曲库
              </button>
              {onBackToDetail && activeSongTitle && (
                <button
                  type="button"
                  className="ghost-nav-btn"
                  onClick={() => {
                    view.stop();
                    onBackToDetail();
                  }}
                >
                  回到「{activeSongTitle}」详情
                </button>
              )}
              <button
                type="button"
                className="ghost-nav-btn"
                onClick={() => {
                  view.stop();
                  onOpenSettings();
                }}
              >
                设置
              </button>
            </div>

            <div className="player-heading song-heading">
              <div>
                <h2>自由弹奏</h2>
                <span>
                  电脑键盘与鼠标实时弹奏 · ← / → 切换八度（当前基准 C{settings.baseOctave}） · 空格键延音 · Esc 静音退出
                </span>
              </div>
              <span className="song-position">
                {view.pressed.length > 0
                  ? `发声：${view.pressed.map(midi => noteLabel(midi)).join(' ')}`
                  : view.active
                    ? '已就绪 · 请弹奏'
                    : '点击琴键或开始弹奏'}
              </span>
            </div>

            <div className="player-controls song-toolbar">
              <button
                type="button"
                className="player-primary"
                onClick={() => {
                  if (view.active) {
                    view.stop();
                    return;
                  }
                  void view.prepare();
                }}
              >
                <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                  {view.active ? (
                    <path d="M4 3h3v10H4zM9 3h3v10H9z" />
                  ) : (
                    <path d="M5 2.5 13 8l-8 5.5z" />
                  )}
                </svg>
                {view.active ? '暂停弹奏' : '开始自由弹奏'}
              </button>

              <label>
                节拍器拍号
                <select
                  aria-label="自由弹奏拍号"
                  value={meterIndex}
                  onChange={event => setMeterIndex(Number(event.target.value))}
                >
                  {METER_OPTIONS.map((item, idx) => (
                    <option key={item.label} value={idx}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                aria-pressed={settings.freePlayMetronomeEnabled}
                onClick={() =>
                  onUpdateSettings({
                    freePlayMetronomeEnabled: !settings.freePlayMetronomeEnabled,
                  })
                }
              >
                节拍器：{settings.freePlayMetronomeEnabled ? '已开启' : '默认关闭'}
              </button>

              <details className="control-popover volume-popover">
                <summary className={settings.masterMuted ? 'is-muted' : undefined}>
                  {volumeSummary}
                </summary>
                <div className="popover-panel volume-mixer" aria-label="独立音量设置">
                  <div className="mixer-row">
                    <label htmlFor="fp-vol-master">主音量</label>
                    <input
                      id="fp-vol-master"
                      aria-label="主音量"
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
                      {settings.masterMuted ? '取消' : '静音'}
                    </button>
                  </div>

                  <div className="mixer-row">
                    <label htmlFor="fp-vol-piano">钢琴</label>
                    <input
                      id="fp-vol-piano"
                      aria-label="钢琴音量"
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
                      {settings.pianoMuted ? '取消' : '静音'}
                    </button>
                  </div>

                  <div className="mixer-row">
                    <label htmlFor="fp-vol-metronome">节拍器</label>
                    <input
                      id="fp-vol-metronome"
                      aria-label="节拍器音量"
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
                      onClick={() =>
                        onUpdateSettings({ metronomeMuted: !settings.metronomeMuted })
                      }
                    >
                      {settings.metronomeMuted ? '取消' : '静音'}
                    </button>
                  </div>
                </div>
              </details>
            </div>
          </>
        )}
      </FreePlay>
    </section>
  );
}
