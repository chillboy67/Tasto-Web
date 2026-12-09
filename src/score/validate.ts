import { scoreSchema, type ScoreModel } from './structure';

function fail(path: string, message: string): never {
  throw new Error(`${path}：${message}`);
}

function validateTimeline(score: ScoreModel) {
  const { measureStarts, durationTick, timeSignatures } = score;
  const boundaries = new Set(measureStarts);
  for (const name of ['timeSignatures', 'keySignatures', 'tempoMap', 'pedalEvents'] as const) {
    const events = score[name];
    if (name !== 'pedalEvents' && events[0]?.tick !== 0) fail(name, '缺少 tick 0 的初始值');
    let previous = -1;
    for (const [index, { tick }] of events.entries()) {
      // 末端允许松开踏板。其他变化点必须在曲内生效。
      const terminalRelease = name === 'pedalEvents' && tick === durationTick && score.pedalEvents[index].value === 0;
      if (tick <= previous || (tick >= durationTick && !terminalRelease)) {
        fail(`${name}[${index}].tick`, '变化点须严格递增且在曲内');
      }
      if (name === 'timeSignatures' && !boundaries.has(tick)) fail(`${name}[${index}]`, '拍号须从小节起点生效');
      previous = tick;
    }
  }

  if (measureStarts[0] !== 0) fail('measureStarts', '第一小节须从 tick 0 开始');
  let signatureIndex = 0;
  for (const [index, start] of measureStarts.entries()) {
    if (timeSignatures[signatureIndex + 1]?.tick === start) signatureIndex++;
    const { numerator, denominator } = timeSignatures[signatureIndex];
    const barLength = score.ppq * 4 * numerator / denominator;
    const length = (measureStarts[index + 1] ?? durationTick) - start;
    const partialAllowed = index === 0 || index === measureStarts.length - 1;
    if (length <= 0 || length > barLength || (length < barLength && !partialAllowed)) {
      fail(`measureStarts[${index}]`, '小节长度与拍号或全曲终点不符');
    }
  }
}

interface Interval {
  start: number;
  end: number;
  path: string;
}

function append(map: Map<string, Interval[]>, key: string, interval: Interval) {
  const intervals = map.get(key);
  if (intervals) intervals.push(interval);
  else map.set(key, [interval]);
}

function checkIntervals(intervals: Interval[], coverageEnd?: number) {
  let previousEnd = 0;
  for (const { start, end, path } of intervals.sort((a, b) => a.start - b.start)) {
    if (start < previousEnd) fail(path, '事件时间重叠');
    if (coverageEnd !== undefined && start > previousEnd) fail(path, '声部有空缺，须补入休止');
    previousEnd = end;
  }
  if (coverageEnd !== undefined && previousEnd !== coverageEnd) fail(intervals.at(-1)!.path, '声部缺少结尾事件或休止');
}

const pitchClasses: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function pitchToMidi(spelling: string) {
  const [, letter, accidental, octave] = /^([A-G])([#b]*)(-?\d+)$/.exec(spelling)!;
  const alter = accidental.startsWith('b') ? -accidental.length : accidental.length;
  return (Number(octave) + 1) * 12 + pitchClasses[letter] + alter;
}

function validateEvents(score: ScoreModel) {
  const ids = new Set<string>();
  const keys = new Map<string, Interval[]>();
  const voices = new Map<string, Interval[]>();
  const chords = new Map<string, { interval: Interval; voice: string; staff: string; size: number }>();

  for (const name of ['notes', 'rests'] as const) {
    for (const [index, event] of score[name].entries()) {
      const path = `${name}[${index}]`;
      const id = 'noteId' in event ? event.noteId : event.restId;
      if (ids.has(id)) fail(path, `事件 ID 重复 ${id}`);
      ids.add(id);
      const interval = { start: event.startTick, end: event.startTick + event.durationTick, path };
      if (interval.end > score.durationTick) fail(path, '事件超出全曲范围');
      const voice = `${event.hand}/${event.voice}`;
      if ('noteId' in event) {
        if (pitchToMidi(event.spelledPitch) !== event.midi) fail(`${path}.spelledPitch`, '与 MIDI 音高不符');
        let previousOffset = 0;
        for (const offset of event.tieOffsetsTick ?? []) {
          if (offset <= previousOffset || offset >= event.durationTick) fail(`${path}.tieOffsetsTick`, '延音续接位置须递增且在音符时值内');
          previousOffset = offset;
        }
        append(keys, String(event.midi), interval);
        if (event.chordId !== undefined) {
          const chord = chords.get(event.chordId);
          if (chord) {
            if (chord.voice !== voice || chord.staff !== event.staff || chord.interval.start !== interval.start || chord.interval.end !== interval.end) {
              fail(`${path}.chordId`, '和弦成员须在同一声部与谱表同时起止');
            }
            chord.size++;
            continue;
          }
          chords.set(event.chordId, { interval, voice, staff: event.staff, size: 1 });
        }
      }
      append(voices, voice, interval);
    }
  }
  for (const chord of chords.values()) {
    if (chord.size < 2) fail(`${chord.interval.path}.chordId`, '和弦缺少其他成员');
  }
  for (const intervals of keys.values()) checkIntervals(intervals);
  for (const intervals of voices.values()) checkIntervals(intervals, score.durationTick);
}

function validateClips(score: ScoreModel) {
  const ids = new Set<string>();
  for (const [index, clip] of score.clips.entries()) {
    const path = `clips[${index}]`;
    if (ids.has(clip.id)) fail(`${path}.id`, '片段 ID 重复');
    ids.add(clip.id);
    if (clip.sourceScoreId !== score.id) fail(`${path}.sourceScoreId`, '片段须引用本曲');
    if (clip.startTick >= clip.endTick || clip.endTick > score.durationTick) fail(path, '片段起止范围无效');
    if (clip.startMeasure > clip.endMeasure || clip.endMeasure > score.measureStarts.length) fail(path, '片段小节范围无效');
    // 片段使用 [startTick, endTick)，小节号从 1 开始，两端均计入。
    const contains = (measure: number, tick: number) => score.measureStarts[measure - 1] <= tick && tick < (score.measureStarts[measure] ?? score.durationTick);
    if (!contains(clip.startMeasure, clip.startTick) || !contains(clip.endMeasure, clip.endTick - 1)) fail(path, '片段 tick 与所标小节不符');
  }
}

/** 外部 JSON 进入播放、渲染或练习模块前共用此入口。 */
export function parseScore(input: unknown): ScoreModel {
  const score = scoreSchema.parse(input);
  validateTimeline(score);
  validateEvents(score);
  validateClips(score);
  return score;
}
