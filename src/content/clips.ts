import type { ScoreClip, ScoreModel, ScoreNote } from '@/score';

export interface PracticeRange {
  kind: 'full' | 'clip';
  sourceScoreId: string;
  clipId: string | null;
  title: string;
  shortLabel: string;
  startTick: number;
  endTick: number;
  startMeasure: number;
  endMeasure: number;
  measureCount: number;
}

/**
 * 解析完整曲或指定片段的练习区间。
 * 片段直接引用原谱的起止边界，不复制任何音符对象。
 */
export function resolvePracticeRange(score: ScoreModel, clipId: string | null): PracticeRange {
  const totalMeasures = score.measureStarts.length;
  if (!clipId) {
    return {
      kind: 'full',
      sourceScoreId: score.id,
      clipId: null,
      title: `完整曲（第 1–${totalMeasures} 小节）`,
      shortLabel: `完整曲 · 1–${totalMeasures}`,
      startTick: 0,
      endTick: score.durationTick,
      startMeasure: 1,
      endMeasure: totalMeasures,
      measureCount: totalMeasures,
    };
  }

  const clip = score.clips.find(item => item.id === clipId);
  if (!clip) {
    throw new RangeError(`未找到曲目 ${score.id} 的片段 ${clipId}`);
  }
  return clipToPracticeRange(score, clip);
}

export function clipToPracticeRange(score: ScoreModel, clip: ScoreClip): PracticeRange {
  if (clip.sourceScoreId !== score.id) {
    throw new Error(`片段 ${clip.id} 引用的谱面 ${clip.sourceScoreId} 与当前曲目 ${score.id} 不一致`);
  }
  return {
    kind: 'clip',
    sourceScoreId: clip.sourceScoreId,
    clipId: clip.id,
    title: clip.title,
    shortLabel: `${clip.title.replace(/（.*?）|\(.*?\)/g, '').trim() || clip.title} · ${clip.startMeasure}–${clip.endMeasure}`,
    startTick: clip.startTick,
    endTick: clip.endTick,
    startMeasure: clip.startMeasure,
    endMeasure: clip.endMeasure,
    measureCount: clip.endMeasure - clip.startMeasure + 1,
  };
}

export function listPracticeRanges(score: ScoreModel): PracticeRange[] {
  return [
    resolvePracticeRange(score, null),
    ...score.clips.map(clip => clipToPracticeRange(score, clip)),
  ];
}

/**
 * 返回区间内直接引用原谱的音符数组（保持与 score.notes 相同的对象引用）。
 */
export function getRangeNotes(
  score: ScoreModel,
  range: Pick<PracticeRange, 'startTick' | 'endTick'>,
): ScoreNote[] {
  return score.notes.filter(note => note.startTick >= range.startTick && note.startTick < range.endTick);
}
