import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetronomeClock, resolveMeterPulse } from './metronome';

class SilentParam {
  setValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
}
class SilentNode {
  frequency = new SilentParam();
  gain = new SilentParam();
  type = '';
  onended: (() => void) | null = null;
  connect = vi.fn();
  disconnect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}
class SilentContext extends EventTarget {
  static instances: SilentContext[] = [];
  currentTime = 0;
  state = 'suspended';
  destination = new SilentNode();
  sources: SilentNode[] = [];
  gains: SilentNode[] = [];
  constructor() { super(); SilentContext.instances.push(this); }
  resume = vi.fn(async () => { this.state = 'running'; });
  close = vi.fn(async () => { this.state = 'closed'; });
  createOscillator() { const node = new SilentNode(); this.sources.push(node); return node; }
  createGain() { const node = new SilentNode(); this.gains.push(node); return node; }
}
const context = () => SilentContext.instances.at(-1)!;

beforeEach(() => {
  vi.useFakeTimers();
  SilentContext.instances = [];
  vi.stubGlobal('AudioContext', SilentContext);
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('独立节拍器（只使用静音 WebAudio mock）', () => {
  it('构造及配置不创建音频，开始后立即在音频当前时刻点击', async () => {
    const clock = new MetronomeClock();
    clock.configure(120, 4);
    expect(SilentContext.instances).toHaveLength(0);
    const started = clock.start();
    context().currentTime = 7;
    await started;
    expect(context().resume).toHaveBeenCalledOnce();
    expect(context().sources).toHaveLength(1);
    expect(context().sources[0].start).toHaveBeenCalledWith(7);
    expect(clock.frame()).toEqual({ beat: 0, preparatory: true, angle: 0 });
    clock.dispose();
  });

  it('首拍居中重音，音频时钟 lookahead 排程，第一小节后持续给拍', async () => {
    const clock = new MetronomeClock();
    clock.configure(120, 4);
    await clock.start();
    const audio = context();
    expect(audio.sources[0].frequency.setValueAtTime).toHaveBeenCalledWith(1000, 0);
    expect(audio.gains[0].gain.setValueAtTime).toHaveBeenCalledWith(0.24, 0);
    expect(audio.gains[0].connect).toHaveBeenCalledWith(audio.destination);
    audio.currentTime = 0.42;
    vi.advanceTimersByTime(25);
    expect(audio.sources[1].start).toHaveBeenCalledWith(0.5);
    expect(audio.gains[1].gain.setValueAtTime).toHaveBeenCalledWith(0.14, 0.5);
    expect(clock.frame()?.beat).toBe(0);
    // 半拍时摆杆到达右侧顶点 +24°，到下一拍击响时回到正中 0°
    audio.currentTime = 0.25;
    expect(clock.frame()).toEqual({ beat: 0, preparatory: true, angle: 24 });
    audio.currentTime = 0.5;
    expect(clock.frame()).toEqual({ beat: 1, preparatory: true, angle: 0 });
    audio.currentTime = 0.75;
    expect(clock.frame()).toEqual({ beat: 1, preparatory: true, angle: -24 });
    for (const time of [0.92, 1.42, 1.92]) {
      audio.currentTime = time;
      vi.advanceTimersByTime(25);
    }
    audio.currentTime = 2;
    expect(clock.frame()).toEqual({ beat: 0, preparatory: false, angle: 0 });
    expect(audio.gains[4].gain.setValueAtTime).toHaveBeenCalledWith(0.24, 2);
    clock.dispose();
  });

  it('关闭立即停止包括未来 source，清理节点、定时器和 context，可重新开始', async () => {
    const clock = new MetronomeClock();
    clock.configure(120, 4);
    await clock.start();
    const audio = context();
    audio.currentTime = 0.42;
    vi.advanceTimersByTime(25);
    clock.stop();
    for (const source of audio.sources) {
      expect(source.stop).toHaveBeenLastCalledWith();
      expect(source.disconnect).toHaveBeenCalledOnce();
      expect(source.onended).toBeNull();
    }
    for (const gain of audio.gains) expect(gain.disconnect).toHaveBeenCalledOnce();
    expect(audio.close).toHaveBeenCalledOnce();
    expect(clock.frame()).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    await clock.start();
    expect(SilentContext.instances).toHaveLength(2);
    expect(context().sources[0].start).toHaveBeenCalledWith(0);
    clock.dispose();
  });

  it('dispose 幂等且不能恢复，resume 未完成时释放也不会发声', async () => {
    const clock = new MetronomeClock();
    const started = clock.start();
    const audio = context();
    clock.dispose();
    clock.dispose();
    await started;
    await clock.start();
    expect(audio.sources).toHaveLength(0);
    expect(audio.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    expect(SilentContext.instances).toHaveLength(1);
  });

  it('自然结束清理 source，音频被系统中断时停止并关闭', async () => {
    const clock = new MetronomeClock();
    await clock.start();
    const audio = context();
    audio.sources[0].onended!();
    expect(audio.sources[0].disconnect).toHaveBeenCalledOnce();
    expect(audio.gains[0].disconnect).toHaveBeenCalledOnce();
    audio.state = 'interrupted';
    audio.dispatchEvent(new Event('statechange'));
    expect(audio.close).toHaveBeenCalledOnce();
    expect(clock.frame()).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    clock.dispose();
  });

  it('主线程迟到时跳过错过的拍子，不集中补播', async () => {
    const clock = new MetronomeClock();
    clock.configure(120, 4);
    await clock.start();
    context().currentTime = 10;
    vi.advanceTimersByTime(25);
    expect(context().sources).toHaveLength(2);
    expect(context().sources[1].start).toHaveBeenCalledWith(10);
    clock.dispose();
  });

  it('按拍号推导每小节预备拍拍数与打拍单位（单拍子与复拍子）', () => {
    expect(resolveMeterPulse({ numerator: 4, denominator: 4 })).toEqual({ beatsPerBar: 4, beatUnitQuarters: 1, compound: false });
    expect(resolveMeterPulse({ numerator: 3, denominator: 4 })).toEqual({ beatsPerBar: 3, beatUnitQuarters: 1, compound: false });
    expect(resolveMeterPulse({ numerator: 2, denominator: 4 })).toEqual({ beatsPerBar: 2, beatUnitQuarters: 1, compound: false });
    expect(resolveMeterPulse({ numerator: 2, denominator: 2 })).toEqual({ beatsPerBar: 2, beatUnitQuarters: 2, compound: false });
    expect(resolveMeterPulse({ numerator: 6, denominator: 8 })).toEqual({ beatsPerBar: 2, beatUnitQuarters: 1.5, compound: true });
    expect(resolveMeterPulse({ numerator: 9, denominator: 8 })).toEqual({ beatsPerBar: 3, beatUnitQuarters: 1.5, compound: true });
    expect(resolveMeterPulse({ numerator: 3, denominator: 8 })).toEqual({ beatsPerBar: 3, beatUnitQuarters: 0.5, compound: false });
  });

  it('3/4 与 6/8 拍各自给出整小节预备拍，关闭预备拍则直接进入跟练拍', async () => {
    const waltz = new MetronomeClock();
    const waltzPulse = resolveMeterPulse({ numerator: 3, denominator: 4 });
    waltz.configure(120, waltzPulse.beatsPerBar, waltzPulse.beatUnitQuarters, true);
    await waltz.start();
    const audio1 = context();
    expect(waltz.frame()).toEqual({ beat: 0, preparatory: true, angle: 0 });
    for (const t of [0.45, 0.95, 1.45]) {
      audio1.currentTime = t;
      vi.advanceTimersByTime(25);
    }
    audio1.currentTime = 1;
    expect(waltz.frame()).toEqual({ beat: 2, preparatory: true, angle: 0 });
    audio1.currentTime = 1.25;
    expect(waltz.frame()).toEqual({ beat: 2, preparatory: true, angle: 24 });
    audio1.currentTime = 1.5;
    // 3/4 拍第 4 下（索引 3）在正中 0° 击响并结束预备拍，随后半拍摆向左侧 -24°。
    expect(waltz.frame()).toEqual({ beat: 0, preparatory: false, angle: 0 });
    audio1.currentTime = 1.75;
    expect(waltz.frame()).toEqual({ beat: 0, preparatory: false, angle: -24 });
    waltz.dispose();

    const compound = new MetronomeClock();
    const compoundPulse = resolveMeterPulse({ numerator: 6, denominator: 8 });
    compound.configure(120, compoundPulse.beatsPerBar, compoundPulse.beatUnitQuarters, true);
    await compound.start();
    const audio2 = context();
    audio2.currentTime = 0.7;
    vi.advanceTimersByTime(25);
    expect(audio2.sources[1].start).toHaveBeenCalledWith(0.75);
    audio2.currentTime = 1.45;
    vi.advanceTimersByTime(25);
    audio2.currentTime = 1.5;
    expect(compound.frame()).toEqual({ beat: 0, preparatory: false, angle: 0 });
    compound.dispose();

    const direct = new MetronomeClock();
    direct.configure(120, 4, 1, false);
    await direct.start();
    expect(direct.frame()).toEqual({ beat: 0, preparatory: false, angle: 0 });
    direct.dispose();
  });

  it('节拍器支持独立音量缩放与即时静音，静音后摆杆帧仍可继续推进', async () => {
    const clock = new MetronomeClock();
    clock.configure(120, 4);
    clock.setVolume(0.5);
    await clock.start();
    const audio = context();
    expect(audio.gains[0].gain.setValueAtTime).toHaveBeenCalledWith(0.12, 0);
    audio.currentTime = 0.45;
    vi.advanceTimersByTime(25);
    expect(audio.gains[1].gain.setValueAtTime).toHaveBeenCalledWith(0.07, 0.5);

    clock.setVolume(0);
    expect(audio.sources[0].disconnect).toHaveBeenCalledOnce();
    const silentSourcesBefore = audio.sources.length;
    audio.currentTime = 0.95;
    vi.advanceTimersByTime(25);
    expect(audio.sources.length).toBe(silentSourcesBefore);
    audio.currentTime = 1;
    expect(clock.frame()?.beat).toBe(2);
    clock.dispose();
  });
});
