export interface MetronomeFrame {
  beat: number;
  preparatory: boolean;
  angle: number;
}

export interface MeterPulse {
  beatsPerBar: number;
  beatUnitQuarters: number;
  compound: boolean;
}

/**
 * 按拍号推导每小节打拍数与单拍时值（以四分音符为 1 拍单位）。
 * - 常规单拍子（如 4/4、3/4、2/4、2/2、3/8）：按分子打拍，单拍 = 4 / 分母。
 * - 复拍子（如 6/8、9/8、12/8）：按附点四分音符打拍（2、3、4 拍），单拍 = 1.5 四分音符。
 */
export function resolveMeterPulse(timeSignature: { numerator: number; denominator: number }): MeterPulse {
  const numerator = Number.isFinite(timeSignature.numerator)
    ? Math.min(16, Math.max(1, Math.round(timeSignature.numerator)))
    : 4;
  const rawDenom = Number.isFinite(timeSignature.denominator) && timeSignature.denominator > 0
    ? timeSignature.denominator
    : 4;
  const denominator = 2 ** Math.max(0, Math.round(Math.log2(rawDenom)));

  if (denominator === 8 && numerator >= 6 && numerator % 3 === 0) {
    return {
      beatsPerBar: numerator / 3,
      beatUnitQuarters: 1.5,
      compound: true,
    };
  }
  return {
    beatsPerBar: numerator,
    beatUnitQuarters: 4 / denominator,
    compound: false,
  };
}

interface Beat {
  time: number;
  index: number;
  duration: number;
  beatsPerBar: number;
  preparatory: boolean;
}

export class MetronomeClock {
  private context?: AudioContext;
  private timer?: ReturnType<typeof setInterval>;
  private sources = new Map<OscillatorNode, GainNode>();
  private beats: Beat[] = [];
  private bpm = 80;
  private beatsPerBar = 4;
  private beatUnitQuarters = 1;
  private countInEnabled = true;
  private volume = 1;
  private nextTime = 0;
  private nextIndex = 0;
  private disposed = false;

  configure(bpm: number, beatsPerBar: number, beatUnitQuarters = 1, countInEnabled = true): void {
    this.bpm = Number.isFinite(bpm) ? Math.min(240, Math.max(30, bpm)) : 80;
    this.beatsPerBar = Number.isFinite(beatsPerBar) ? Math.min(16, Math.max(1, Math.round(beatsPerBar))) : 4;
    this.beatUnitQuarters = Number.isFinite(beatUnitQuarters) && beatUnitQuarters > 0 ? beatUnitQuarters : 1;
    this.countInEnabled = Boolean(countInEnabled);
  }

  setVolume(volume: number): void {
    this.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1;
    if (this.volume <= 0) {
      this.clearSources();
    }
  }

  async start(): Promise<void> {
    if (this.disposed || this.context) return;
    const context = new AudioContext();
    this.context = context;
    context.addEventListener('statechange', this.onStateChange);
    try {
      await context.resume();
      if (this.context !== context || this.disposed) return;
      if (context.state !== 'running') throw new Error('节拍器音频未就绪');
      this.nextTime = context.currentTime;
      this.nextIndex = 0;
      this.schedule();
      this.timer = setInterval(this.schedule, 25);
    } catch (error) {
      this.stop();
      throw error;
    }
  }

  frame(): MetronomeFrame | undefined {
    const context = this.context;
    if (!context || context.state !== 'running') return;
    const now = context.currentTime;
    while (this.beats.length > 1 && this.beats[1].time <= now) this.beats.shift();
    const beat = this.beats[0];
    if (!beat || beat.time > now) return;
    const phase = Math.min(1, (now - beat.time) / beat.duration);
    // 真实机械节拍器在摆杆经过正中（0°）时击响，拍间交替摆至右侧 +24° / 左侧 -24° 顶点后回中。
    const rawAngle = Math.sin(phase * Math.PI) * (beat.index % 2 === 0 ? 24 : -24);
    const angle = Math.abs(rawAngle) < 1e-9 ? 0 : rawAngle;
    return {
      beat: beat.index % beat.beatsPerBar,
      preparatory: beat.preparatory,
      angle,
    };
  }

  stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    const context = this.context;
    this.context = undefined;
    this.beats = [];
    this.clearSources();
    if (context) {
      context.removeEventListener('statechange', this.onStateChange);
      void context.close().catch(() => {});
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
  }

  private clearSources(): void {
    for (const [source, gain] of this.sources) {
      source.onended = null;
      try { source.stop(); } catch { /* 已结束的节点已停止发声。 */ }
      source.disconnect();
      gain.disconnect();
    }
    this.sources.clear();
  }

  private readonly onStateChange = (): void => {
    if (this.context?.state !== 'running') this.stop();
  };

  private readonly schedule = (): void => {
    const context = this.context;
    if (!context || context.state !== 'running') return;
    const beatDuration = () => (60 / this.bpm) * this.beatUnitQuarters;
    // 跳过主线程停顿期间错过的拍点，避免恢复时挤在一起发声。
    while (this.nextTime < context.currentTime - 0.02) {
      this.nextTime += beatDuration();
      this.nextIndex++;
    }
    while (this.nextTime < context.currentTime + 0.1) {
      const time = Math.max(context.currentTime, this.nextTime);
      const accent = this.nextIndex % this.beatsPerBar === 0;
      const preparatory = this.countInEnabled && this.nextIndex < this.beatsPerBar;
      if (this.volume > 0) {
        const source = context.createOscillator();
        const gain = context.createGain();
        source.type = 'triangle';
        source.frequency.setValueAtTime(accent ? 1000 : 1400, time);
        const peak = (accent ? 0.24 : 0.14) * this.volume;
        gain.gain.setValueAtTime(peak, time);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.0004), time + 0.035);
        source.connect(gain);
        gain.connect(context.destination);
        this.sources.set(source, gain);
        source.onended = () => {
          source.disconnect();
          gain.disconnect();
          this.sources.delete(source);
        };
        source.start(time);
        source.stop(time + 0.04);
      }
      const duration = beatDuration();
      this.beats.push({ time, index: this.nextIndex, duration, beatsPerBar: this.beatsPerBar, preparatory });
      // 即使界面不读帧，也只保留当前拍与尚未到达的拍点。
      while (this.beats.length > 1 && this.beats[1].time <= context.currentTime) this.beats.shift();
      this.nextTime += duration;
      this.nextIndex++;
    }
  };
}
