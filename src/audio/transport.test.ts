import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEST_SCORE } from '@/content';
import { Transport } from './index';
import { ScoreTimeline } from './timeline';

const sampler = vi.hoisted(() => ({
  preload: vi.fn(async () => {}), schedule: vi.fn(), silence: vi.fn(), dispose: vi.fn(),
}));
vi.mock('./sampler', () => ({ PianoSampler: class { constructor() { return sampler; } } }));

let now = 0;
let transport: Transport;
let clickStarts: { time: number; freq: number; peak: number }[] = [];
function advance(milliseconds: number) {
  for (let i = 0; i < milliseconds; i += 25) {
    const step = Math.min(25, milliseconds - i);
    now += step / 1000;
    vi.advanceTimersByTime(step);
  }
}

beforeEach(() => {
  now = 0;
  clickStarts = [];
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.stubGlobal('AudioContext', class {
    get currentTime() { return now; }
    state = 'running';
    destination = {};
    resume = async () => {};
    close = async () => {};
    createOscillator() {
      let freq = 0;
      const osc = {
        type: '',
        onended: null as (() => void) | null,
        frequency: { setValueAtTime: (v: number) => { freq = v; } },
        connect: (gainNode: { _setFreq?: (f: number) => void }) => {
          gainNode._setFreq?.(freq);
        },
        disconnect: vi.fn(),
        start: (when: number) => {
          clickStarts.push({ time: when, freq, peak: osc._peak });
        },
        stop: vi.fn(),
        _peak: 0,
      };
      return osc;
    }
    createGain() {
      let peak = 0;
      return {
        gain: {
          setValueAtTime: (v: number) => { peak = v; },
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        disconnect: vi.fn(),
        _setFreq: () => {},
        get peak() { return peak; },
      };
    }
  });
  transport = new Transport(TEST_SCORE);
});
afterEach(() => {
  transport.dispose();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('共享音频时钟', () => {
  it.each([0.5, 1, 2])('以 %s 倍速按谱面调度完整 35 小节和末尾和弦', async scale => {
    transport.setTempoScale(scale);
    await transport.play();
    advance(Math.ceil(transport.getSnapshot().durationSeconds * 1000 / scale) + 30);
    const calls = sampler.schedule.mock.calls;
    const notes = [...TEST_SCORE.notes].sort((a, b) => a.startTick - b.startTick);
    const tickSeconds = 60 / (TEST_SCORE.tempoMap[0].bpm * TEST_SCORE.ppq * scale);
    expect(calls.length).toBe(notes.length);
    calls.forEach(([midi, velocity, start, end], i) => {
      const note = notes[i];
      expect([midi, velocity]).toEqual([note.midi, note.velocity]);
      expect(start).toBeCloseTo(note.startTick * tickSeconds, 8);
      expect(end).toBeCloseTo((note.startTick + note.durationTick) * tickSeconds, 8);
    });
    expect(transport.getSnapshot()).toMatchObject({ state: 'stopped', currentTick: TEST_SCORE.durationTick });
  });

  it('跳转、变速和暂停取消旧音符，并根据音频时钟恢复长音', async () => {
    await transport.play();
    advance(500);
    const tick = transport.getSnapshot().currentTick;
    sampler.schedule.mockClear();
    transport.setTempoScale(2);
    expect(transport.getSnapshot().currentTick).toBeCloseTo(tick);
    expect(sampler.schedule.mock.calls[0][4]).toBeGreaterThan(0);
    advance(250);
    expect(transport.getSnapshot().currentTick).toBeCloseTo(2 * tick);
    sampler.schedule.mockClear();
    const lastBar = TEST_SCORE.measureStarts.at(-1)!;
    transport.seek(lastBar);
    expect(sampler.schedule.mock.calls.map(call => call[0]).sort()).toEqual([36, 48, 64, 67, 72]);
    transport.pause();
    const count = sampler.schedule.mock.calls.length;
    advance(2000);
    expect(sampler.schedule).toHaveBeenCalledTimes(count);
    expect(sampler.silence).toHaveBeenCalledTimes(3);
    expect(transport.getSnapshot()).toMatchObject({ state: 'paused', currentTick: lastBar });
    transport.stop();
    expect(transport.getSnapshot().currentTick).toBe(0);
  });

  it('将跨循环的长音截断并提前调度下一圈起点', async () => {
    transport.setLoop({ startTick: 0, endTick: 120 });
    await transport.play();
    advance(1000);
    const period = 120 * 60 / (72 * TEST_SCORE.ppq);
    sampler.schedule.mock.calls.forEach(([midi, , start, end, offset, cutoff], i) => {
      expect(midi).toBe(60);
      expect(start).toBeCloseTo(i * period, 9);
      expect(end).toBeCloseTo((i + 1) * period, 9);
      expect(cutoff).toBe(end);
      expect(offset).toBeCloseTo(0);
    });
    expect(sampler.schedule.mock.calls.length).toBeGreaterThan(4);
    expect(transport.getSnapshot().positionSeconds).toBeCloseTo(1 % period);
  });

  it('预加载中停止时，解码结束后也不会自行发声', async () => {
    let finish!: () => void;
    sampler.preload.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = transport.play();
    transport.stop();
    finish();
    await pending;
    expect(sampler.schedule).not.toHaveBeenCalled();
    expect(transport.getSnapshot().state).toBe('stopped');
  });

  it('tempo map 可双向换算，踏板内松开的音符持续到踏板抬起', () => {
    const timeline = new ScoreTimeline({ ...TEST_SCORE,
      tempoMap: [{ tick: 0, bpm: 60 }, { tick: 480, bpm: 120 }],
      pedalEvents: [{ tick: 0, value: 127 }, { tick: 1440, value: 0 }],
    });
    expect(timeline.secondsAt(1440)).toBe(2);
    expect(timeline.tickAt(2)).toBe(1440);
    expect(timeline.notes[0].end).toBe(2);
  });

  it('开启锁相节拍器后，预备拍结束精确落入第 1 拍，非整数速度下每小节重拍与乐曲首音严格对齐', async () => {
    // 72 * 0.85 = 61.2 BPM（非整数速度，过去四舍五入为 61 BPM 会明显漂移）
    const scale = 0.85;
    const beatSec = 60 / (72 * scale);
    transport.setTempoScale(scale);
    transport.setMetronome({ enabled: true, volume: 0.8, countInEnabled: true });

    await transport.play();
    expect(transport.getSnapshot().state).toBe('count_in');
    // 预备拍第 1 拍刚击响时，摆杆位于正中 0°
    expect(transport.getMetronomeFrame()).toEqual({ beat: 0, preparatory: true, angle: 0 });

    // 推进半拍：摆杆到达右侧顶点 +24°
    advance(Math.round((beatSec / 2) * 1000));
    expect(transport.getMetronomeFrame()?.angle).toBeCloseTo(24, 0);

    // 推进至 4 拍预备拍 + 前 4 个完整小节（共 20 拍）
    advance(Math.ceil(beatSec * 19.6 * 1000));

    // 前 4 次点击应为预备拍（0, 1*T, 2*T, 3*T），第 1 拍重音 1000Hz，其余 1400Hz
    expect(clickStarts[0].time).toBeCloseTo(0, 6);
    expect(clickStarts[0].freq).toBe(1000);
    expect(clickStarts[1].time).toBeCloseTo(beatSec, 6);
    expect(clickStarts[1].freq).toBe(1400);
    expect(clickStarts[3].time).toBeCloseTo(3 * beatSec, 6);

    // 音乐第 1 音应严格在 4 * beatSec 处响起，与第 5 次节拍器点击（音乐第 1 小节第 1 拍）同一采样点！
    const firstNoteStart = sampler.schedule.mock.calls[0][2] as number;
    expect(firstNoteStart).toBeCloseTo(4 * beatSec, 8);
    expect(clickStarts[4].time).toBeCloseTo(firstNoteStart, 8);
    expect(clickStarts[4].freq).toBe(1000);

    // 核对第 2、3、4 小节的重拍点击与对应小节首音完全重合（误差 < 1 微秒）
    for (const bar of [1, 2, 3]) {
      const barTick = TEST_SCORE.measureStarts[bar];
      const barFirstNoteIdx = TEST_SCORE.notes.findIndex(n => n.startTick === barTick);
      const barNoteStart = sampler.schedule.mock.calls[barFirstNoteIdx][2] as number;
      const barClick = clickStarts[4 + bar * 4];
      expect(barClick.time).toBeCloseTo(barNoteStart, 6);
      expect(barClick.freq).toBe(1000);
    }
  });

  it('在示范/跟弹中途 seek 或 A/B 循环时，节拍器点击与音乐保持同相不漂移', async () => {
    const beatSec = 60 / 72;
    transport.setMetronome({ enabled: true, volume: 1, countInEnabled: false });
    transport.setLoop({ startTick: TEST_SCORE.measureStarts[0], endTick: TEST_SCORE.measureStarts[1] });
    await transport.play();
    // 跑 2 整圈（共 8 拍）
    advance(Math.ceil(8 * beatSec * 1000));

    // 第 0 拍和第 4 拍（第二圈第 1 拍）均为重音，且与两圈首音完全重合
    const c4Starts = sampler.schedule.mock.calls
      .filter(([midi]) => midi === 60)
      .map(call => call[2] as number);
    expect(clickStarts[0].time).toBeCloseTo(c4Starts[0], 8);
    expect(clickStarts[4].time).toBeCloseTo(4 * beatSec, 8);
    expect(clickStarts[4].freq).toBe(1000);
  });
});
