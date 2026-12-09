import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MetronomeClock, resolveMeterPulse, type MetronomeFrame } from '../audio/metronome';
import './Metronome.css';

export interface MetronomeProps {
  active: boolean;
  complete: boolean;
  bpm: number;
  /** 精确浮点速度（如 72 × 0.85 = 61.2 BPM），避免四舍五入导致与曲速长期漂移。 */
  exactBpm?: number;
  timeSignature: { numerator: number; denominator: number };
  enabled: boolean;
  countInEnabled: boolean;
  volume: number;
  /** 当外部单一音频时钟（如 Transport）接管节拍器点击与预备拍时，直接读取其锁相帧，不再创建第二套 AudioContext。 */
  syncedFrame?: () => MetronomeFrame | undefined;
  onBpmChange: (bpm: number) => void;
  onEnabledChange: (enabled: boolean) => void;
}

export function Metronome({
  active,
  complete,
  bpm,
  exactBpm,
  timeSignature,
  enabled,
  countInEnabled,
  volume,
  syncedFrame,
  onBpmChange,
  onEnabledChange,
}: MetronomeProps) {
  const effectiveBpm = exactBpm ?? bpm;
  const [pulse, setPulse] = useState<{ beat: number; preparatory: boolean } | null>(null);
  const [error, setError] = useState(false);
  const clock = useRef<MetronomeClock | null>(null);
  const rod = useRef<SVGGElement>(null);
  const meterPulse = useMemo(() => resolveMeterPulse(timeSignature), [timeSignature]);
  const settings = useRef({ bpm: effectiveBpm, meterPulse, countInEnabled, volume });
  const syncedFrameRef = useRef(syncedFrame);
  syncedFrameRef.current = syncedFrame;
  const isExternallySynced = Boolean(syncedFrame);

  useLayoutEffect(() => {
    settings.current = { bpm: effectiveBpm, meterPulse, countInEnabled, volume };
    clock.current?.configure(effectiveBpm, meterPulse.beatsPerBar, meterPulse.beatUnitQuarters, countInEnabled);
    clock.current?.setVolume(volume);
  }, [effectiveBpm, meterPulse, countInEnabled, volume]);

  useLayoutEffect(() => {
    if (!active || complete || !enabled) {
      rod.current?.setAttribute('transform', 'rotate(0 55 85)');
      setPulse(null);
      return;
    }

    // 外部共享音频时钟模式（demo / free_follow）：只同步动画与拍点，不再另开 AudioContext。
    if (isExternallySynced) {
      const rodElement = rod.current;
      let cancelled = false;
      let animation = 0;
      const drawSynced = () => {
        if (cancelled) return;
        const frame = syncedFrameRef.current?.();
        rodElement?.setAttribute('transform', `rotate(${frame?.angle ?? 0} 55 85)`);
        setPulse(previous => {
          if (!frame) return null;
          if (previous?.beat === frame.beat && previous.preparatory === frame.preparatory) return previous;
          return { beat: frame.beat, preparatory: frame.preparatory };
        });
        animation = requestAnimationFrame(drawSynced);
      };
      setError(false);
      drawSynced();
      return () => {
        cancelled = true;
        cancelAnimationFrame(animation);
        rodElement?.setAttribute('transform', 'rotate(0 55 85)');
        setPulse(null);
      };
    }

    if (document.hidden || !document.hasFocus()) return;
    const engine = new MetronomeClock();
    clock.current = engine;
    const current = settings.current;
    engine.configure(
      current.bpm,
      current.meterPulse.beatsPerBar,
      current.meterPulse.beatUnitQuarters,
      current.countInEnabled,
    );
    engine.setVolume(current.volume);
    let cancelled = false;
    let animation = 0;
    const stop = () => {
      cancelled = true;
      cancelAnimationFrame(animation);
      engine.dispose();
      if (clock.current === engine) clock.current = null;
      rod.current?.setAttribute('transform', 'rotate(0 55 85)');
      setPulse(null);
    };
    const visibility = () => { if (document.hidden) stop(); };
    const draw = () => {
      if (cancelled) return;
      const frame = engine.frame();
      rod.current?.setAttribute('transform', `rotate(${frame?.angle ?? 0} 55 85)`);
      setPulse(previous => {
        if (!frame) return null;
        if (previous?.beat === frame.beat && previous.preparatory === frame.preparatory) return previous;
        return { beat: frame.beat, preparatory: frame.preparatory };
      });
      animation = requestAnimationFrame(draw);
    };
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', visibility);
    void engine.start().then(() => {
      if (!cancelled) { setError(false); draw(); }
    }).catch(() => {
      if (!cancelled) { stop(); setError(true); }
    });
    return () => {
      stop();
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [active, complete, enabled, isExternallySynced]);

  // 根据当前速度动态定位游砣（60 BPM 在下、120 BPM 在中、240 BPM 在上）。
  const weightTop = Math.round(Math.max(20, Math.min(64, 57 - Math.log2(Math.max(30, bpm) / 60) * 18)));
  const weightBottom = weightTop + 12;
  const muted = volume <= 0;
  const statusText = error
    ? '音频未就绪'
    : complete
      ? '练习完成'
      : !enabled
        ? '节拍器已关'
        : pulse
          ? pulse.preparatory
            ? `预备 ${pulse.beat + 1}/${meterPulse.beatsPerBar}`
            : muted
              ? `静音 ${pulse.beat + 1}/${meterPulse.beatsPerBar}`
              : `跟练 ${pulse.beat + 1}/${meterPulse.beatsPerBar}`
          : countInEnabled
            ? `${timeSignature.numerator}/${timeSignature.denominator} · ${meterPulse.beatsPerBar}拍预备`
            : `${timeSignature.numerator}/${timeSignature.denominator} · 等待开始`;

  return <aside className="wood-metronome" aria-label="机械节拍器" data-preparatory={pulse?.preparatory ? 'true' : 'false'}>
    <svg className="wood-metronome__body" viewBox="0 0 110 105" role="img" aria-label="木质机械节拍器，金属刻度、游砣和底座">
      <path className="wood-metronome__case" d="M27 3 H83 L102 97 H8 Z" />
      <path className="wood-metronome__grain" d="M24 18 L14 91 M29 12 L18 94 M84 20 L97 91 M80 10 L92 94" />
      <path className="wood-metronome__face" d="M36 10 H74 L86 88 H24 Z" />
      <path className="wood-metronome__scale" d="M50 16 H60 M47 25 H63 M50 34 H60 M47 43 H63 M50 52 H60 M47 61 H63 M50 70 H60" />
      <g className="wood-metronome__numbers"><text x="66" y="27">240</text><text x="66" y="45">120</text><text x="66" y="63">60</text></g>
      <g ref={rod} transform="rotate(0 55 85)">
        <path className="wood-metronome__rod" d="M55 85 V15" />
        <path className="wood-metronome__weight" d={`M49 ${weightTop} L61 ${weightTop} L63 ${weightBottom} H47 Z`} />
        <path className="wood-metronome__shine" d={`M51 ${weightTop + 2} H59`} />
      </g>
      <circle className="wood-metronome__pivot" cx="55" cy="85" r="4" />
      <path className="wood-metronome__base" d="M5 96 H105 V103 H5 Z" />
    </svg>
    <div className="wood-metronome__controls">
      <label className="wood-metronome__tempo"><span>BPM</span><input aria-label="节拍器速度" type="number" min={30} max={240} step={1} value={bpm}
        onChange={event => {
          const value = event.currentTarget.valueAsNumber;
          if (Number.isFinite(value)) onBpmChange(Math.min(240, Math.max(30, Math.round(value))));
        }} /></label>
      <button type="button" aria-label="节拍器开关" aria-pressed={enabled} onClick={() => onEnabledChange(!enabled)}>{enabled ? '开' : '关'}</button>
    </div>
    <div className="wood-metronome__beats" aria-label={pulse?.preparatory ? '按拍号预备拍' : '节拍拍点'}>
      {Array.from({ length: meterPulse.beatsPerBar }, (_, beat) => {
        const isCurrent = pulse?.beat === beat;
        const isPrep = isCurrent && pulse?.preparatory;
        return (
          <span
            key={beat}
            className={`${beat === 0 ? 'is-downbeat ' : ''}${isCurrent ? 'is-current ' : ''}${isPrep ? 'is-preparatory' : ''}`.trim()}
          />
        );
      })}
    </div>
    <span className={`wood-metronome__status${pulse?.preparatory ? ' is-preparatory' : ''}`} role="status">{statusText}</span>
  </aside>;
}
