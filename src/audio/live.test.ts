import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LivePiano } from './live';
import { PianoSampler } from './sampler';

class SilentParam {
  value = 1;
  cancelScheduledValues = vi.fn();
  setValueAtTime = vi.fn();
  linearRampToValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
}

class SilentNode {
  gain = new SilentParam();
  playbackRate = new SilentParam();
  buffer: AudioBuffer | null = null;
  onended: (() => void) | null = null;
  connect(node: SilentNode) { return node; }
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
  resume = vi.fn(async () => { this.changeState('running'); });
  close = vi.fn(async () => { this.changeState('closed'); });
  decodeAudioData = vi.fn(async () => ({ duration: 12 }) as AudioBuffer);
  createBufferSource() { const node = new SilentNode(); this.sources.push(node); return node; }
  createGain() { const node = new SilentNode(); this.gains.push(node); return node; }
  changeState(state: string) { this.state = state; this.dispatchEvent(new Event('statechange')); }
}

function context() { return SilentContext.instances.at(-1)!; }
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const response = () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) });

beforeEach(() => {
  SilentContext.instances = [];
  vi.stubGlobal('AudioContext', SilentContext);
  vi.stubGlobal('fetch', vi.fn(async () => response()));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('实时采样 voice（静音节点）', () => {
  it('同音独立释放，保留自然起音并在松键后释放约 0.45 秒', async () => {
    const audio = new SilentContext();
    const sampler = new PianoSampler(audio as unknown as AudioContext);
    await sampler.preload();
    const first = sampler.noteOn(60)!;
    const second = sampler.noteOn(60)!;
    expect(first).not.toBe(second);
    expect(audio.sources[0].start).toHaveBeenCalledWith(0, 0);
    audio.currentTime = 1;
    sampler.noteOff(first);
    expect(audio.sources[0].stop).toHaveBeenLastCalledWith(1.45);
    expect(audio.sources[1].stop).toHaveBeenCalledTimes(1);
    expect(audio.gains[0].gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(expect.any(Number), 1.45);
    sampler.noteOff(first);
    expect(audio.sources[0].stop).toHaveBeenCalledTimes(2);
    sampler.noteOff(second);
    expect(audio.sources[1].stop).toHaveBeenLastCalledWith(1.45);
    sampler.dispose();
  });

  it('与谱面共享 64 复音预算，被抢占或清音后的旧 ID 无效', async () => {
    const audio = new SilentContext();
    const sampler = new PianoSampler(audio as unknown as AudioContext);
    await sampler.preload();
    const old = sampler.noteOn(60)!;
    for (let i = 0; i < 63; i++) sampler.noteOn(60);
    sampler.schedule(60, 100, 0, 2, 0);
    expect(audio.sources[0].stop).toHaveBeenLastCalledWith(0.006);
    sampler.noteOff(old);
    expect(audio.sources[0].stop).toHaveBeenCalledTimes(2);
    sampler.silence();
    for (const source of audio.sources) expect(source.disconnect).toHaveBeenCalledOnce();
    const fresh = sampler.noteOn(60)!;
    expect(fresh).not.toBe(old);
    sampler.noteOff(old);
    expect(audio.sources.at(-1)!.stop).toHaveBeenCalledTimes(1);
    sampler.dispose();
    expect(audio.sources.at(-1)!.disconnect).toHaveBeenCalledOnce();
    expect(sampler.noteOn(60)).toBeUndefined();
    sampler.noteOff(fresh);
  });

  it('自然结束清理实时 voice，跨实例 ID 不会释放新 voice', async () => {
    const audio = new SilentContext();
    const sampler = new PianoSampler(audio as unknown as AudioContext);
    const other = new PianoSampler(audio as unknown as AudioContext);
    await Promise.all([sampler.preload(), other.preload()]);
    const old = sampler.noteOn(60)!;
    const fresh = other.noteOn(60)!;
    expect(fresh).not.toBe(old);
    other.noteOff(old);
    expect(audio.sources[1].stop).toHaveBeenCalledTimes(1);
    audio.sources[0].onended!();
    sampler.noteOff(old);
    expect(audio.sources[0].stop).toHaveBeenCalledTimes(1);
    expect(audio.sources[0].disconnect).toHaveBeenCalledOnce();
    sampler.dispose();
    other.dispose();
  });

  it('钢琴采样器支持独立音量设置、实时调节与即时静音', async () => {
    const audio = new SilentContext();
    const sampler = new PianoSampler(audio as unknown as AudioContext);
    await sampler.preload();
    sampler.setVolume(0.5);
    sampler.noteOn(60);
    // gains[0] 为包络，gains[1] 为输出 gate
    expect(audio.gains[1].gain.setValueAtTime).toHaveBeenCalledWith(0.5, 0);
    audio.currentTime = 0.2;
    sampler.setVolume(0);
    expect(audio.gains[1].gain.cancelScheduledValues).toHaveBeenCalledWith(0.2);
    expect(audio.gains[1].gain.setValueAtTime).toHaveBeenCalledWith(0, 0.2);
    sampler.dispose();
  });
});

describe('LivePiano 生命周期（静音上下文）', () => {
  it('在 prepare 调用栈创建并 resume，并发复用且加载完成不自动发声', async () => {
    const loaded = deferred<ReturnType<typeof response>>();
    vi.mocked(fetch).mockImplementation(() => loaded.promise as unknown as Promise<Response>);
    const piano = new LivePiano(vi.fn());
    const preparing = piano.prepare();
    expect(context().resume).toHaveBeenCalledOnce();
    expect(piano.prepare()).toBe(preparing);
    expect(piano.noteOn(60)).toBeUndefined();
    loaded.resolve(response());
    await preparing;
    expect(context().sources).toHaveLength(0);
    expect(piano.noteOn(60)).toBeTypeOf('string');
    piano.dispose();
  });

  it('加载失败后可重试，未准备好时不接受音符', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline'));
    const piano = new LivePiano(vi.fn());
    await expect(piano.prepare()).rejects.toThrow('offline');
    expect(piano.noteOn(60)).toBeUndefined();
    await piano.prepare();
    expect(piano.noteOn(60)).toBeTypeOf('string');
    piano.dispose();
  });

  it('resume 失败后可重试', async () => {
    const piano = new LivePiano(vi.fn());
    const initial = piano.prepare();
    await initial;
    context().changeState('suspended');
    context().resume.mockRejectedValueOnce(new Error('blocked'));
    await expect(piano.prepare()).rejects.toThrow('blocked');
    expect(piano.noteOn(60)).toBeUndefined();
    await piano.prepare();
    expect(piano.noteOn(60)).toBeTypeOf('string');
    piano.dispose();
  });

  it('非 running 状态清音并通知，恢复 running 后须重新准备且不自动发声', async () => {
    const interrupted = vi.fn();
    const piano = new LivePiano(interrupted);
    await piano.prepare();
    const id = piano.noteOn(60)!;
    context().changeState('interrupted');
    expect(interrupted).toHaveBeenCalledOnce();
    expect(context().sources[0].disconnect).toHaveBeenCalledOnce();
    context().changeState('running');
    expect(piano.noteOn(60)).toBeUndefined();
    await piano.prepare();
    expect(context().sources).toHaveLength(1);
    piano.noteOff(id);
    expect(context().sources[0].stop).toHaveBeenCalledTimes(2);
    piano.dispose();
    expect(interrupted).toHaveBeenCalledOnce();
  });

  it('解码期间 dispose 后异步完成不能恢复，样本也不再可用', async () => {
    const loaded = deferred<AudioBuffer>();
    const piano = new LivePiano(vi.fn());
    const preparing = piano.prepare();
    context().decodeAudioData.mockImplementation(() => loaded.promise);
    await vi.waitFor(() => expect(context().decodeAudioData).toHaveBeenCalledTimes(30));
    piano.dispose();
    loaded.resolve({ duration: 12 } as AudioBuffer);
    await expect(preparing).rejects.toThrow('已释放');
    expect(piano.noteOn(60)).toBeUndefined();
    await expect(piano.prepare()).rejects.toThrow('已释放');
    expect(context().sources).toHaveLength(0);
    expect(context().close).toHaveBeenCalledOnce();
  });

  it('加载中 dispose 会中止请求，后续失败不能重新初始化', async () => {
    const loaded = deferred<ReturnType<typeof response>>();
    vi.mocked(fetch).mockImplementation(() => loaded.promise as unknown as Promise<Response>);
    const piano = new LivePiano(vi.fn());
    const preparing = piano.prepare();
    const signal = vi.mocked(fetch).mock.calls[0][1]!.signal!;
    piano.dispose();
    expect(signal.aborted).toBe(true);
    loaded.reject(new Error('aborted'));
    await expect(preparing).rejects.toThrow('aborted');
    await expect(piano.prepare()).rejects.toThrow('已释放');
    expect(SilentContext.instances).toHaveLength(1);
  });

  it('prepare 前设置的音量会在采样器创建后自动生效', async () => {
    const piano = new LivePiano(vi.fn());
    piano.setVolume(0.4);
    await piano.prepare();
    piano.noteOn(60);
    expect(context().gains[1].gain.setValueAtTime).toHaveBeenCalledWith(0.4, 0);
    piano.dispose();
  });
});
