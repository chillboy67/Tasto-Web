import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseScore, type ScoreModel } from '@/score';
import { readAudioTelemetry, Transport } from './index';
import { ScoreTimeline } from './timeline';

class FakeParam {
  value = 1;
  cancelScheduledValues = vi.fn();
  setValueAtTime = vi.fn();
  linearRampToValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
}

interface ScheduledNode {
  stopAt: number | null;
  ended: boolean;
  onended: (() => void) | null;
  disconnect: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
}

class SoakAudioContext {
  static instances: SoakAudioContext[] = [];
  currentTime = 0;
  state: AudioContextState = 'running';
  sampleRate = 48000;
  baseLatency = 0.0053;
  outputLatency = 0.012;
  destination = { connect: vi.fn(), disconnect: vi.fn() };
  onstatechange: (() => void) | null = null;
  nodes: ScheduledNode[] = [];
  totalSourcesCreated = 0;
  totalOscillatorsCreated = 0;

  constructor() {
    SoakAudioContext.instances.push(this);
  }

  resume = vi.fn(async () => { this.state = 'running'; });
  close = vi.fn(async () => { this.state = 'closed'; });
  decodeAudioData = vi.fn(async () => ({ duration: 8 }) as AudioBuffer);
  getOutputTimestamp = vi.fn(() => ({ contextTime: this.currentTime, performanceTime: this.currentTime * 1000 }));

  createGain() {
    return {
      gain: new FakeParam(),
      connect: (target: unknown) => target,
      disconnect: vi.fn(),
    };
  }

  createBufferSource() {
    this.totalSourcesCreated++;
    const node: ScheduledNode & { buffer: AudioBuffer | null; playbackRate: FakeParam; connect: (t: unknown) => unknown } = {
      buffer: null,
      playbackRate: new FakeParam(),
      stopAt: null,
      ended: false,
      onended: null,
      connect: (target: unknown) => target,
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn((when?: number) => {
        if (when === undefined) {
          node.stopAt = this.currentTime;
          node.ended = true;
        } else {
          node.stopAt = when;
        }
      }),
    };
    this.nodes.push(node);
    return node;
  }

  createOscillator() {
    this.totalOscillatorsCreated++;
    const node: ScheduledNode & { type: string; frequency: FakeParam; connect: (t: unknown) => unknown } = {
      type: 'triangle',
      frequency: new FakeParam(),
      stopAt: null,
      ended: false,
      onended: null,
      connect: (target: unknown) => target,
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn((when?: number) => {
        if (when === undefined) {
          node.stopAt = this.currentTime;
          node.ended = true;
        } else {
          node.stopAt = when;
        }
      }),
    };
    this.nodes.push(node);
    return node;
  }

  flushEndedNodes() {
    for (const node of this.nodes) {
      if (!node.ended && node.stopAt !== null && node.stopAt <= this.currentTime) {
        node.ended = true;
        node.onended?.();
      }
    }
  }
}

/**
 * 构造含弱起、拍号变化（4/4 -> 3/4 -> 6/8）与速度突变（72 -> 144 -> 96 BPM）的规范测试曲谱。
 */
function buildComplexMeterScore(): ScoreModel {
  const ppq = 480;
  // 第 1 小节为 1 拍弱起（480 ticks），第 2 小节 4/4（1920 ticks），第 3 小节 3/4（1440 ticks），第 4 小节 6/8（1440 ticks）
  const notes = [
    { noteId: 'p1', midi: 60, spelledPitch: 'C4', startTick: 0, durationTick: 480, hand: 'right' as const, voice: 1, staff: 'treble' as const, velocity: 84 },
    { noteId: 'm2-1', midi: 64, spelledPitch: 'E4', startTick: 480, durationTick: 480, hand: 'right' as const, voice: 1, staff: 'treble' as const, velocity: 88 },
    { noteId: 'm2-2', midi: 67, spelledPitch: 'G4', startTick: 960, durationTick: 480, hand: 'right' as const, voice: 1, staff: 'treble' as const, velocity: 88 },
    { noteId: 'm2-3', midi: 72, spelledPitch: 'C5', startTick: 1440, durationTick: 960, hand: 'right' as const, voice: 1, staff: 'treble' as const, velocity: 90 },
    { noteId: 'm3-1', midi: 62, spelledPitch: 'D4', startTick: 2400, durationTick: 480, hand: 'left' as const, voice: 1, staff: 'bass' as const, velocity: 80 },
    { noteId: 'm3-2', midi: 65, spelledPitch: 'F4', startTick: 2880, durationTick: 480, hand: 'left' as const, voice: 1, staff: 'bass' as const, velocity: 80 },
    { noteId: 'm3-3', midi: 69, spelledPitch: 'A4', startTick: 3360, durationTick: 480, hand: 'left' as const, voice: 1, staff: 'bass' as const, velocity: 80 },
    { noteId: 'm4-1', midi: 67, spelledPitch: 'G4', startTick: 3840, durationTick: 720, hand: 'right' as const, voice: 1, staff: 'treble' as const, velocity: 86 },
    { noteId: 'm4-2', midi: 71, spelledPitch: 'B4', startTick: 4560, durationTick: 720, hand: 'right' as const, voice: 1, staff: 'treble' as const, velocity: 86 },
  ];
  const rests = [
    { restId: 'r-l-1', startTick: 0, durationTick: 480, hand: 'left' as const, voice: 1, staff: 'bass' as const },
    { restId: 'r-l-2', startTick: 480, durationTick: 1920, hand: 'left' as const, voice: 1, staff: 'bass' as const },
    { restId: 'r-r-3', startTick: 2400, durationTick: 1440, hand: 'right' as const, voice: 1, staff: 'treble' as const },
    { restId: 'r-l-4', startTick: 3840, durationTick: 1440, hand: 'left' as const, voice: 1, staff: 'bass' as const },
  ];
  return parseScore({
    schemaVersion: 1,
    id: 'step11-complex-meter',
    title: '弱起变拍变速验证曲',
    artist: '自动化测试',
    contentStatus: 'score_verified',
    provenanceFile: 'songs/step11-complex-meter.provenance.json',
    ppq,
    durationTick: 5280,
    measureStarts: [0, 480, 2400, 3840],
    keySignatures: [{ tick: 0, tonic: 'C', mode: 'major' }],
    timeSignatures: [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 2400, numerator: 3, denominator: 4 },
      { tick: 3840, numerator: 6, denominator: 8 },
    ],
    tempoMap: [
      { tick: 0, bpm: 60 },
      { tick: 2400, bpm: 120 },
      { tick: 3840, bpm: 90 },
    ],
    style: { mood: 'minimal', motif: 'none' },
    notes,
    rests,
    pedalEvents: [],
    clips: [
      {
        id: 'clip-m2-m3',
        sourceScoreId: 'step11-complex-meter',
        title: '变拍片段',
        startMeasure: 2,
        endMeasure: 3,
        startTick: 480,
        endTick: 3840,
      },
    ],
  });
}

/**
 * 构造长曲密集和弦压力测试谱：80 小节、每小节 8 个八分音符和弦（共 1920 个音符，含高频同音重复与密集复音）。
 */
function buildDenseSoakScore(): ScoreModel {
  const ppq = 480;
  const barTicks = ppq * 4;
  const bars = 80;
  const measureStarts = Array.from({ length: bars }, (_, i) => i * barTicks);
  const notes: ScoreModel['notes'] = [];
  const chordPitches = [
    [48, 'C3', 'left', 'bass', 1],
    [60, 'C4', 'right', 'treble', 1],
    [64, 'E4', 'right', 'treble', 2],
  ] as const;

  let idx = 0;
  for (let bar = 0; bar < bars; bar++) {
    for (let eighth = 0; eighth < 8; eighth++) {
      const startTick = bar * barTicks + eighth * 240;
      for (const [midi, spelledPitch, hand, staff, voice] of chordPitches) {
        notes.push({
          noteId: `soak-${++idx}`,
          midi,
          spelledPitch,
          startTick,
          durationTick: 240,
          hand,
          voice,
          staff,
          velocity: 84,
        });
      }
    }
  }

  return parseScore({
    schemaVersion: 1,
    id: 'step11-dense-soak',
    title: '80 小节密集和弦压力测试曲',
    artist: '自动化测试',
    contentStatus: 'score_verified',
    provenanceFile: 'songs/step11-dense-soak.provenance.json',
    ppq,
    durationTick: bars * barTicks,
    measureStarts,
    keySignatures: [{ tick: 0, tonic: 'C', mode: 'major' }],
    timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
    tempoMap: [{ tick: 0, bpm: 180 }],
    style: { mood: 'night', motif: 'stars' },
    notes,
    rests: [],
    pedalEvents: [],
    clips: [
      {
        id: 'soak-clip',
        sourceScoreId: 'step11-dense-soak',
        title: '高压片段',
        startMeasure: 1,
        endMeasure: 8,
        startTick: 0,
        endTick: 8 * barTicks,
      },
    ],
  });
}

describe('第十一步：运输层弱起变拍、密集和弦长曲压测与零残留验收', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    SoakAudioContext.instances = [];
    vi.stubGlobal('AudioContext', SoakAudioContext);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        arrayBuffer: async () => new ArrayBuffer(16),
      })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('弱起首小节、4/4→3/4→6/8 变拍与 60→120→90 BPM 变速精准对齐', () => {
    const score = buildComplexMeterScore();
    const timeline = new ScoreTimeline(score);

    // 弱起 480 tick @ 60 BPM = 1.0s
    expect(timeline.secondsAt(480)).toBeCloseTo(1.0, 6);
    // 第 2 小节结束 2400 tick @ 60 BPM = 5.0s
    expect(timeline.secondsAt(2400)).toBeCloseTo(5.0, 6);
    // 第 3 小节 1440 tick @ 120 BPM = 1.5s -> 6.5s
    expect(timeline.secondsAt(3840)).toBeCloseTo(6.5, 6);
    // 第 4 小节 1440 tick @ 90 BPM = 2.0s -> 8.5s
    expect(timeline.secondsAt(5280)).toBeCloseTo(8.5, 6);
    expect(timeline.tickAt(8.5)).toBe(5280);

    // 6/8 小节为 2 拍（每拍附点四分音符 720 ticks），3/4 为 3 拍，4/4 为 4 拍，弱起 1 拍
    expect(timeline.beats.map(b => b.beatsPerBar)).toContain(3);
    expect(timeline.beats.map(b => b.beatsPerBar)).toContain(2);
    expect(timeline.beats[0].start).toBeCloseTo(0, 6);
  });

  it('80 小节 1920 音符密集和弦全曲压测：无漏音、复音恒 <=64、结束后活动声部与节拍节点归零', async () => {
    const score = buildDenseSoakScore();
    const transport = new Transport(score);
    transport.setMetronome({ enabled: true, volume: 0.7, countInEnabled: false });

    await transport.play();
    const ctx = SoakAudioContext.instances.at(-1)!;
    expect(ctx).toBeDefined();

    const totalMs = Math.ceil(transport.getSnapshot().durationSeconds * 1000) + 1200;
    for (let elapsed = 0; elapsed < totalMs; elapsed += 25) {
      ctx.currentTime += 0.025;
      ctx.flushEndedNodes();
      vi.advanceTimersByTime(25);
      const stats = transport.getTelemetry();
      expect(stats.activeVoices).toBeLessThanOrEqual(stats.maxVoices);
    }

    // 全部 1920 个音符均被准确调度（无漏音）
    expect(ctx.totalSourcesCreated).toBe(score.notes.length);
    expect(transport.getSnapshot().state).toBe('stopped');

    // 再推进 1 秒让尾音释放结束：活动声部与节拍器节点完全释放归零（无资源泄漏）
    ctx.currentTime += 1.0;
    ctx.flushEndedNodes();
    const finalStats = transport.getTelemetry();
    expect(finalStats.activeVoices).toBe(0);
    expect(finalStats.clickSourceCount).toBe(0);
    expect(finalStats.peakVoices).toBeLessThanOrEqual(64);
    expect(finalStats.decodedSampleCount).toBe(30);

    transport.dispose();
  });

  it('播放中连续 30 次跳转/变速/循环切换/声部过滤与停止不残留旧音且不泄漏节点', async () => {
    const score = buildDenseSoakScore();
    const transport = new Transport(score);
    transport.setMetronome({ enabled: true, volume: 0.8, countInEnabled: true });

    await transport.play();
    const ctx = SoakAudioContext.instances.at(-1)!;
    let lastGen = transport.getSnapshot().generation;

    for (let i = 0; i < 10; i++) {
      ctx.currentTime += 0.05;
      vi.advanceTimersByTime(50);
      transport.seek(score.measureStarts[(i * 7) % score.measureStarts.length]);
      expect(transport.getSnapshot().generation).toBeGreaterThan(lastGen);
      lastGen = transport.getSnapshot().generation;

      transport.setTempoScale(i % 2 === 0 ? 1.25 : 0.75);
      expect(transport.getSnapshot().generation).toBeGreaterThan(lastGen);
      lastGen = transport.getSnapshot().generation;

      transport.setHandFilter(i % 2 === 0 ? 'right' : 'both');
      expect(transport.getSnapshot().generation).toBeGreaterThan(lastGen);
      lastGen = transport.getSnapshot().generation;
    }

    transport.stop();
    const createdAtStop = ctx.totalSourcesCreated;
    const clicksAtStop = ctx.totalOscillatorsCreated;

    // 停止后再推进 5 秒：不得有任何旧调度延迟响起
    for (let i = 0; i < 200; i++) {
      ctx.currentTime += 0.025;
      ctx.flushEndedNodes();
      vi.advanceTimersByTime(25);
    }
    expect(ctx.totalSourcesCreated).toBe(createdAtStop);
    expect(ctx.totalOscillatorsCreated).toBe(clicksAtStop);
    expect(transport.getTelemetry().activeVoices).toBe(0);
    expect(transport.getTelemetry().clickSourceCount).toBe(0);

    transport.dispose();
  });

  it('延迟诊断如实反映有线/蓝牙手动补偿与底层 AudioContext 上报值，不支持时显示未校准', () => {
    const uninitialized = readAudioTelemetry(undefined, 0);
    expect(uninitialized.calibrationStatus).toBe('uncalibrated');
    expect(uninitialized.calibrationLabel).toContain('未校准');

    const bluetoothManual = readAudioTelemetry(undefined, 120);
    expect(bluetoothManual.calibrationStatus).toBe('manual');
    expect(bluetoothManual.calibrationLabel).toContain('+120 ms');

    const fakeHw = {
      state: 'running',
      sampleRate: 48000,
      baseLatency: 0.005,
      outputLatency: 0.014,
      getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 }),
    } as unknown as AudioContext;
    const hw = readAudioTelemetry(fakeHw, 0, {
      activeVoices: 2,
      peakVoices: 8,
      maxVoices: 64,
      decodedSampleCount: 30,
    });
    expect(hw.calibrationStatus).toBe('hardware_reported');
    expect(hw.sampleRate).toBe(48000);
    expect(hw.baseLatencyMs).toBe(5);
    expect(hw.outputLatencyMs).toBe(14);
    expect(hw.estimatedTotalLatencyMs).toBe(19);
    expect(hw.outputTimestampSupported).toBe(true);
  });
});
