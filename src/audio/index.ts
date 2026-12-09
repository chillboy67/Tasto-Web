import type { Hand, ScoreModel } from '@/score';
import type { MetronomeFrame } from './metronome';
import { PianoSampler } from './sampler';
import { ScoreTimeline, type TimelineBeat } from './timeline';
import { readAudioTelemetry, type AudioRuntimeTelemetry } from './diagnostics';

export type TransportState = 'stopped' | 'loading' | 'count_in' | 'playing' | 'paused';
export type TransportHandFilter = 'both' | Hand | 'none';
export interface LoopRange { startTick: number; endTick: number }
export interface TransportMetronomeConfig {
  enabled: boolean;
  volume: number;
  countInEnabled: boolean;
}
export interface TransportSnapshot {
  state: TransportState;
  currentTick: number;
  tempoScale: number;
  generation: number;
  positionSeconds: number;
  durationSeconds: number;
  loop: LoopRange | null;
}

export const AUDIO_MODULE_STATUS = 'ready' as const;
const LOOKAHEAD = 0.15;

function pendulumAngle(phase: number, swingIndex: number): number {
  const clamped = Math.min(1, Math.max(0, phase));
  const raw = Math.sin(clamped * Math.PI) * (swingIndex % 2 === 0 ? 24 : -24);
  return Math.abs(raw) < 1e-9 ? 0 : raw;
}

export class Transport {
  private readonly timeline: ScoreTimeline;
  private context?: AudioContext;
  private sampler?: PianoSampler;
  private timer?: ReturnType<typeof setInterval>;
  private readonly clickSources = new Map<OscillatorNode, GainNode>();
  private state: TransportState = 'stopped';
  private generation = 0;
  private scale = 1;
  private volume = 1;
  private handFilter: TransportHandFilter = 'both';
  private metronome: TransportMetronomeConfig = {
    enabled: false,
    volume: 0.75,
    countInEnabled: true,
  };
  private playBounds: LoopRange | null = null;
  private loop: LoopRange | null = null;
  private rangeStart = 0;
  private limit: number;
  // 原速谱面秒与音频秒的锚点。调度游标可以提前跨入下一次循环，画面仍读取当前锚点。
  private origin = 0;
  private anchor = 0;
  private segmentStart = 0;
  private segmentTime = 0;
  private noteIndex = 0;
  private beatIndex = 0;
  // 预备拍状态（与音乐共用同一 AudioContext.currentTime）
  private countInStart = 0;
  private countInEnd = 0;
  private countInBeats = 0;
  private countInBeatDuration = 0;
  private nextCountInBeat = 0;
  private disposed = false;

  constructor(private readonly score: ScoreModel) {
    this.timeline = new ScoreTimeline(score);
    this.limit = this.timeline.duration;
  }

  private effectiveState(now: number): TransportState {
    if (this.state === 'count_in' && now >= this.countInEnd) {
      this.state = 'playing';
    }
    return this.state;
  }

  private position(now: number) {
    const state = this.effectiveState(now);
    if (state === 'count_in') return this.origin;
    if (state !== 'playing') return this.origin;
    const seconds = this.origin + Math.max(0, now - this.anchor) * this.scale;
    if (this.loop && seconds >= this.limit) {
      return this.rangeStart + (seconds - this.limit) % (this.limit - this.rangeStart);
    }
    return Math.min(seconds, this.limit);
  }

  /** 动画、进度显示与后续练习判定统一读取此快照。 */
  getSnapshot(): TransportSnapshot {
    const now = this.context?.currentTime ?? 0;
    const state = this.effectiveState(now);
    const positionSeconds = this.position(now);
    return {
      state,
      currentTick: this.timeline.tickAt(positionSeconds),
      positionSeconds,
      durationSeconds: this.timeline.duration,
      tempoScale: this.scale,
      loop: this.loop && { ...this.loop },
      generation: this.generation,
    };
  }

  /** 与当前音频时钟完全锁相的节拍器帧，供木质机械节拍器摆杆与拍点同步渲染。 */
  getMetronomeFrame(): MetronomeFrame | undefined {
    const context = this.context;
    if (!context || !this.metronome.enabled) return undefined;
    const now = context.currentTime;
    const state = this.effectiveState(now);
    if (state === 'count_in' && this.countInBeats > 0 && this.countInBeatDuration > 0) {
      const elapsed = Math.max(0, now - this.countInStart);
      const beatIndex = Math.min(
        this.countInBeats - 1,
        Math.floor(elapsed / this.countInBeatDuration),
      );
      const phase = (elapsed - beatIndex * this.countInBeatDuration) / this.countInBeatDuration;
      return {
        beat: beatIndex,
        preparatory: true,
        angle: pendulumAngle(phase, beatIndex),
      };
    }
    if (state !== 'playing') return undefined;
    const pos = this.position(now);
    if (!this.loop && pos >= this.limit) return undefined;
    const beat = this.findBeatAt(pos);
    if (!beat) return undefined;
    const span = Math.max(1e-6, beat.end - beat.start);
    const phase = (pos - beat.start) / span;
    const swingIndex = this.countInBeats + beat.globalIndex;
    return {
      beat: beat.beatInBar,
      preparatory: false,
      angle: pendulumAngle(phase, swingIndex),
    };
  }

  async play() {
    if (this.disposed || this.state === 'playing' || this.state === 'count_in' || this.state === 'loading') return;
    const shouldCountIn =
      this.state === 'stopped' &&
      this.metronome.enabled &&
      this.metronome.countInEnabled;
    this.invalidate();
    const generation = this.generation;
    this.state = 'loading';
    try {
      if (!this.context) {
        this.context = new AudioContext({ latencyHint: 'interactive' });
        this.context.onstatechange = () => {
          if ((this.state === 'playing' || this.state === 'count_in') && this.context?.state !== 'running') {
            this.pause();
          }
        };
        this.sampler = new PianoSampler(this.context);
        this.sampler.setVolume?.(this.volume);
      }
      // 在点击处理栈内恢复音频，不等待网络或解码后再请求用户手势。
      await Promise.all([this.context.resume(), this.sampler!.preload()]);
      if (this.generation !== generation) return;
      if (this.origin >= this.limit || this.origin < this.rangeStart) {
        this.origin = this.rangeStart;
      }
      this.startClock(shouldCountIn);
    } catch (error) {
      if (this.generation !== generation) return;
      this.invalidate();
      this.state = 'paused';
      throw error;
    }
  }

  pause() {
    const position = this.position(this.context?.currentTime ?? 0);
    this.invalidate();
    this.origin = position;
    if (this.state !== 'stopped') this.state = 'paused';
  }

  stop() {
    this.invalidate();
    this.origin = this.rangeStart;
    this.state = 'stopped';
  }

  seek(tick: number) {
    if (!Number.isFinite(tick)) throw new RangeError('跳转位置须为有限数值');
    const seconds = this.timeline.secondsAt(Math.max(0, Math.min(this.score.durationTick, tick)));
    this.move(seconds);
  }

  setVolume(volume: number) {
    this.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1;
    this.sampler?.setVolume?.(this.volume);
  }

  setHandFilter(filter: TransportHandFilter) {
    if (filter === this.handFilter) return;
    const position = this.position(this.context?.currentTime ?? 0);
    this.handFilter = filter;
    this.move(position);
  }

  setMetronome(patch: Partial<TransportMetronomeConfig>) {
    const next: TransportMetronomeConfig = {
      enabled: patch.enabled ?? this.metronome.enabled,
      volume:
        patch.volume !== undefined && Number.isFinite(patch.volume)
          ? Math.min(1, Math.max(0, patch.volume))
          : this.metronome.volume,
      countInEnabled: patch.countInEnabled ?? this.metronome.countInEnabled,
    };
    const changed =
      next.enabled !== this.metronome.enabled ||
      next.volume !== this.metronome.volume ||
      next.countInEnabled !== this.metronome.countInEnabled;
    if (!changed) return;
    const wasRunning = this.state === 'playing' || this.state === 'count_in';
    const position = this.position(this.context?.currentTime ?? 0);
    this.metronome = next;
    if (!next.enabled || next.volume <= 0) {
      this.clearClickSources();
    }
    if (wasRunning) {
      this.move(position);
    }
  }

  /** 限定片段练习区间（非循环时到达 endTick 精准停止，不向后多排音符或节拍点击）。 */
  setPlayBounds(bounds: LoopRange | null) {
    if (
      bounds &&
      (!Number.isInteger(bounds.startTick) ||
        !Number.isInteger(bounds.endTick) ||
        bounds.startTick < 0 ||
        bounds.startTick >= bounds.endTick ||
        bounds.endTick > this.score.durationTick)
    ) {
      throw new RangeError('播放区间须位于曲内且起点早于终点');
    }
    if (
      bounds?.startTick === this.playBounds?.startTick &&
      bounds?.endTick === this.playBounds?.endTick
    ) {
      return;
    }
    const position = this.position(this.context?.currentTime ?? 0);
    this.playBounds = bounds && { ...bounds };
    this.updateBounds();
    this.move(position);
  }

  getSoundingMidis(): number[] {
    const now = this.context?.currentTime ?? 0;
    const state = this.effectiveState(now);
    if (state !== 'playing' || this.handFilter === 'none') return [];
    const pos = this.position(now);
    const midis = new Set<number>();
    for (const note of this.timeline.notes) {
      if (note.start > pos) break;
      if (note.end <= pos) continue;
      if (this.handFilter !== 'both' && note.hand !== this.handFilter) continue;
      midis.add(note.midi);
    }
    return [...midis];
  }

  setTempoScale(scale: number) {
    if (!Number.isFinite(scale) || scale < 0.25 || scale > 4) throw new RangeError('播放速度须为 0.25 至 4 倍');
    if (scale === this.scale) return;
    const position = this.position(this.context?.currentTime ?? 0);
    this.scale = scale;
    this.move(position);
  }

  setLoop(loop: LoopRange | null) {
    if (loop && (!Number.isInteger(loop.startTick) || !Number.isInteger(loop.endTick) ||
      loop.startTick < 0 || loop.startTick >= loop.endTick || loop.endTick > this.score.durationTick)) {
      throw new RangeError('循环区间须位于曲内且起点早于终点');
    }
    if (loop?.startTick === this.loop?.startTick && loop?.endTick === this.loop?.endTick) return;
    const position = this.position(this.context?.currentTime ?? 0);
    this.loop = loop && { ...loop };
    this.updateBounds();
    this.move(position);
  }

  private updateBounds() {
    const active = this.loop ?? this.playBounds;
    this.rangeStart = active ? this.timeline.secondsAt(active.startTick) : 0;
    this.limit = active ? this.timeline.secondsAt(active.endTick) : this.timeline.duration;
  }

  private move(position: number) {
    this.origin =
      position < this.rangeStart || (this.loop && position >= this.limit)
        ? this.rangeStart
        : Math.min(position, this.limit);
    // 预加载期间只更新目标位置，原来的用户手势完成后将采用最新参数。
    if (this.state === 'loading') return;
    const running = this.state === 'playing' || this.state === 'count_in';
    this.invalidate();
    if (running) this.startClock(false);
  }

  private invalidate() {
    this.generation++;
    clearInterval(this.timer);
    this.timer = undefined;
    this.sampler?.silence();
    this.clearClickSources();
    this.countInBeats = 0;
    this.countInBeatDuration = 0;
    this.countInStart = 0;
    this.countInEnd = 0;
    this.nextCountInBeat = 0;
  }

  private clearClickSources() {
    for (const [source, gain] of this.clickSources) {
      source.onended = null;
      try { source.stop(); } catch { /* 已结束节点忽略 */ }
      source.disconnect();
      gain.disconnect();
    }
    this.clickSources.clear();
  }

  private startClock(withCountIn: boolean) {
    const now = this.context!.currentTime;
    this.origin = Math.max(this.origin, this.rangeStart);

    if (withCountIn && this.metronome.enabled && this.metronome.countInEnabled) {
      const startBeat = this.findBeatAt(this.origin) ?? this.timeline.beats[0];
      const beatSec = startBeat
        ? Math.max(0.1, (startBeat.end - startBeat.start) / this.scale)
        : 60 / (80 * this.scale);
      const beatsPerBar = startBeat?.beatsPerBar ?? 4;
      this.countInStart = now;
      this.countInBeatDuration = beatSec;
      this.countInBeats = beatsPerBar;
      this.countInEnd = now + beatsPerBar * beatSec;
      this.nextCountInBeat = 0;
      this.anchor = this.countInEnd;
      this.state = 'count_in';
      this.beginSegment(this.origin, this.countInEnd);
    } else {
      this.countInBeats = 0;
      this.countInBeatDuration = 0;
      this.countInStart = now;
      this.countInEnd = now;
      this.nextCountInBeat = 0;
      this.anchor = now;
      this.state = 'playing';
      this.beginSegment(this.origin, now);
    }

    this.timer = setInterval(() => this.fillQueue(), 25);
    this.fillQueue();
  }

  private beginSegment(position: number, time: number) {
    this.segmentStart = position;
    this.segmentTime = time;
    this.noteIndex = 0;
    const notes = this.timeline.notes;
    while (this.noteIndex < notes.length && notes[this.noteIndex].start < position) {
      const note = notes[this.noteIndex++];
      if (note.end > position) this.scheduleNote(note, time);
    }
    this.beatIndex = 0;
    const beats = this.timeline.beats;
    while (this.beatIndex < beats.length && beats[this.beatIndex].start < position - 1e-6) {
      this.beatIndex++;
    }
  }

  private findBeatAt(seconds: number): TimelineBeat | undefined {
    const beats = this.timeline.beats;
    if (beats.length === 0) return undefined;
    let low = 0;
    let high = beats.length - 1;
    let answer = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (beats[mid].start <= seconds + 1e-6) {
        answer = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    return beats[answer];
  }

  private scheduleClick(time: number, accent: boolean) {
    const context = this.context;
    if (!context || !this.metronome.enabled || this.metronome.volume <= 0) return;
    if (typeof context.createOscillator !== 'function' || typeof context.createGain !== 'function') return;
    const when = Math.max(context.currentTime, time);
    const source = context.createOscillator();
    const gain = context.createGain();
    source.type = 'triangle';
    source.frequency.setValueAtTime(accent ? 1000 : 1400, when);
    const peak = (accent ? 0.24 : 0.14) * this.metronome.volume;
    gain.gain.setValueAtTime(peak, when);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak * 0.0004), when + 0.035);
    source.connect(gain);
    gain.connect(context.destination);
    this.clickSources.set(source, gain);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      this.clickSources.delete(source);
    };
    source.start(when);
    source.stop(when + 0.04);
  }

  private scheduleNote(note: ScoreTimeline['notes'][number], earliest: number) {
    if (this.handFilter === 'none') return;
    if (this.handFilter !== 'both' && note.hand !== this.handFilter) return;
    const onset = this.segmentTime + (note.start - this.segmentStart) / this.scale;
    const end = this.segmentTime + (Math.min(note.end, this.limit) - this.segmentStart) / this.scale;
    const start = Math.max(earliest, onset);
    if (end <= start) return;
    const cutoff = this.loop ? this.segmentTime + (this.limit - this.segmentStart) / this.scale : undefined;
    this.sampler!.schedule(note.midi, note.velocity, start, end, start - onset, cutoff);
  }

  private fillQueue() {
    const now = this.context!.currentTime;
    const state = this.effectiveState(now);
    if (!this.loop && state === 'playing' && this.position(now) >= this.limit) {
      clearInterval(this.timer);
      this.timer = undefined;
      this.origin = this.limit;
      this.state = 'stopped';
      return;
    }

    const horizon = now + LOOKAHEAD;

    // 1. 预备拍点击调度（与首拍音符共享同一 AudioContext.currentTime）
    while (this.nextCountInBeat < this.countInBeats) {
      const clickTime = this.countInStart + this.nextCountInBeat * this.countInBeatDuration;
      if (clickTime >= horizon) break;
      if (clickTime >= now - 0.02) {
        this.scheduleClick(clickTime, this.nextCountInBeat === 0);
      }
      this.nextCountInBeat++;
    }

    // 2. 曲内音符与锁相节拍器点击调度
    while (this.segmentTime < horizon) {
      const boundary = this.segmentTime + (this.limit - this.segmentStart) / this.scale;
      const notes = this.timeline.notes;
      while (this.noteIndex < notes.length) {
        const note = notes[this.noteIndex];
        const time = this.segmentTime + (note.start - this.segmentStart) / this.scale;
        if (note.start >= this.limit || time >= horizon) break;
        this.scheduleNote(note, now);
        this.noteIndex++;
      }

      const beats = this.timeline.beats;
      while (this.beatIndex < beats.length) {
        const beat = beats[this.beatIndex];
        const time = this.segmentTime + (beat.start - this.segmentStart) / this.scale;
        if (beat.start >= this.limit - 1e-6 || time >= horizon) break;
        if (time >= now - 0.02) {
          this.scheduleClick(time, beat.accent);
        }
        this.beatIndex++;
      }

      if (!this.loop || boundary >= horizon) break;
      const period = (this.limit - this.rangeStart) / this.scale;
      // 主线程滞后时直接追上音频时钟，跳过已过期的循环。
      const next = boundary + Math.max(0, Math.floor((now - boundary) / period)) * period;
      this.beginSegment(this.rangeStart, next);
    }
  }

  getTelemetry(manualCalibrationMs = 0): AudioRuntimeTelemetry & { clickSourceCount: number } {
    const base = readAudioTelemetry(this.context, manualCalibrationMs, this.sampler?.getStats());
    return {
      ...base,
      clickSourceCount: this.clickSources.size,
    };
  }

  dispose() {
    this.stop();
    this.disposed = true;
    this.sampler?.dispose();
    if (this.context) {
      this.context.onstatechange = null;
      void this.context.close();
    }
  }
}

export * from './diagnostics';
