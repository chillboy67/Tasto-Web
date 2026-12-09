import type { Hand, ScoreModel } from '@/score';
import { resolveMeterPulse } from './metronome';

export interface TimelineBeat {
  tick: number;
  start: number;
  end: number;
  measureIndex: number;
  beatInBar: number;
  beatsPerBar: number;
  accent: boolean;
  globalIndex: number;
}

export class ScoreTimeline {
  private readonly tempos: { tick: number; seconds: number; secondsPerTick: number }[] = [];
  readonly duration: number;
  readonly notes: { noteId: string; hand: Hand; midi: number; velocity: number; start: number; end: number }[];
  readonly beats: TimelineBeat[];

  constructor(score: ScoreModel) {
    for (const { tick, bpm } of score.tempoMap) {
      const seconds = this.tempos.length ? this.secondsAt(tick) : 0;
      this.tempos.push({ tick, seconds, secondsPerTick: 60 / (bpm * score.ppq) });
    }
    this.duration = this.secondsAt(score.durationTick);
    const releases = score.pedalEvents.filter(event => event.value < 64);
    this.notes = score.notes.map(({ noteId, hand, midi, velocity, startTick, durationTick }) => {
      let endTick = startTick + durationTick;
      const pedal = score.pedalEvents[upperBound(score.pedalEvents, event => event.tick <= endTick) - 1];
      if (pedal && pedal.value >= 64) {
        endTick = releases[upperBound(releases, event => event.tick <= endTick)]?.tick ?? score.durationTick;
      }
      return { noteId, hand, midi, velocity, start: this.secondsAt(startTick), end: this.secondsAt(endTick) };
    }).sort((a, b) => a.start - b.start);

    const beats: TimelineBeat[] = [];
    let globalIndex = 0;
    for (let measureIndex = 0; measureIndex < score.measureStarts.length; measureIndex++) {
      const barStart = score.measureStarts[measureIndex];
      const barEnd = score.measureStarts[measureIndex + 1] ?? score.durationTick;
      const sig = score.timeSignatures[upperBound(score.timeSignatures, item => item.tick <= barStart) - 1] ?? score.timeSignatures[0];
      const pulse = resolveMeterPulse(sig);
      const beatTicks = score.ppq * pulse.beatUnitQuarters;
      for (let beatInBar = 0; ; beatInBar++) {
        const tick = barStart + Math.round(beatInBar * beatTicks);
        if (tick >= barEnd) break;
        const nextTick = Math.min(barEnd, barStart + Math.round((beatInBar + 1) * beatTicks));
        beats.push({
          tick,
          start: this.secondsAt(tick),
          end: this.secondsAt(nextTick),
          measureIndex,
          beatInBar,
          beatsPerBar: pulse.beatsPerBar,
          accent: beatInBar === 0,
          globalIndex: globalIndex++,
        });
      }
    }
    this.beats = beats;
  }

  secondsAt(tick: number) {
    const segment = this.tempos[upperBound(this.tempos, point => point.tick <= tick) - 1];
    return segment.seconds + (tick - segment.tick) * segment.secondsPerTick;
  }

  tickAt(seconds: number) {
    const segment = this.tempos[upperBound(this.tempos, point => point.seconds <= seconds) - 1];
    return segment.tick + (seconds - segment.seconds) / segment.secondsPerTick;
  }
}

/** 已排序数组中第一个不满足条件的位置。 */
function upperBound<T>(items: T[], before: (item: T) => boolean) {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (before(items[mid])) low = mid + 1;
    else high = mid;
  }
  return low;
}
