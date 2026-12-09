import { ScoreTimeline } from '@/audio/timeline';
import type { Hand, ScoreModel, ScoreNote } from '@/score';
import type { PracticeHand, PracticeMode } from './index';

export interface TimingTolerance {
  perfectMs: number;
  goodMs: number;
  missWindowMs: number;
}

export const DEFAULT_TIMING_TOLERANCE: TimingTolerance = {
  perfectMs: 65,
  goodMs: 145,
  missWindowMs: 260,
};

export interface ScoredInputEvent {
  midi: number;
  hand?: Hand;
  /** 基于同一运输时钟的时间（秒，相对于当前练习区间起点）。 */
  timestampSeconds: number;
  /** 可选：松键时间（秒），用于评估必要保持度。 */
  releaseSeconds?: number;
  /** 等待模式下已由游标确认命中的目标音符 ID。 */
  matchedNoteId?: string;
  /** 等待模式下是否判为错音。 */
  isWrongStrike?: boolean;
}

export interface ScoringConfig {
  mode: PracticeMode;
  hand: PracticeHand;
  tempoScale: number;
  rangeStartTick: number;
  rangeEndTick: number;
  latencyCalibrationMs: number;
  tolerance?: Partial<TimingTolerance>;
}

export type ScoreGrade = 'S' | 'A' | 'B' | 'C' | 'D';

export type StrikeJudgement = 'perfect' | 'good' | 'early_or_late' | 'miss' | 'extra';

export interface NoteJudgementDetail {
  noteId: string;
  midi: number;
  hand: Hand;
  expectedSeconds: number;
  actualSeconds: number | null;
  offsetMs: number | null;
  holdRatio: number | null;
  judgement: Exclude<StrikeJudgement, 'extra'>;
}

export interface PracticeScoreReport {
  mode: PracticeMode;
  hand: PracticeHand;
  tempoScale: number;
  latencyCalibrationMs: number;
  tolerance: TimingTolerance;
  expectedCount: number;
  matchedCount: number;
  perfectCount: number;
  goodCount: number;
  lateOrEarlyCount: number;
  missedCount: number;
  extraNoteCount: number;
  maxCombo: number;
  /** 0–100 音高准确率 */
  pitchAccuracy: number;
  /** 0–100 起音时机准确率（等待模式不按节拍强制扣分，返回 null） */
  timingAccuracy: number | null;
  /** 0–100 必要保持度（仅当输入日志包含有效松键记录时计算） */
  holdAccuracy: number | null;
  /** 平均起音偏移（ms，正值偏晚、负值偏早） */
  avgTimingOffsetMs: number | null;
  /** 综合得分 0–100 */
  totalScore: number;
  grade: ScoreGrade;
  completed: boolean;
  details: NoteJudgementDetail[];
}

export function resolveTimingTolerance(partial?: Partial<TimingTolerance>): TimingTolerance {
  const perfectMs = Math.max(15, Math.round(partial?.perfectMs ?? DEFAULT_TIMING_TOLERANCE.perfectMs));
  const goodMs = Math.max(perfectMs + 10, Math.round(partial?.goodMs ?? DEFAULT_TIMING_TOLERANCE.goodMs));
  const missWindowMs = Math.max(goodMs + 15, Math.round(partial?.missWindowMs ?? DEFAULT_TIMING_TOLERANCE.missWindowMs));
  return { perfectMs, goodMs, missWindowMs };
}

export function gradeFromScore(score: number): ScoreGrade {
  if (score >= 95) return 'S';
  if (score >= 85) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  return 'D';
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * 确定性评分纯函数：
 * 严格遵循《开发文档》第 12 节——只评价音高、起音时机与必要保持，不伪装成音乐表现力评价；
 * 相同预期音符、输入日志与容差/校准参数必定产出完全一致的结果。
 */
export function evaluatePracticeSession(
  expectedNotes: readonly ScoreNote[],
  score: ScoreModel,
  inputLog: readonly ScoredInputEvent[],
  config: ScoringConfig,
): PracticeScoreReport {
  const tolerance = resolveTimingTolerance(config.tolerance);
  const timeline = new ScoreTimeline(score);
  const tempoScale = Math.max(0.25, config.tempoScale);
  const rangeStartSeconds = timeline.secondsAt(config.rangeStartTick);

  const sortedExpected = [...expectedNotes].sort(
    (a, b) => a.startTick - b.startTick || a.midi - b.midi || a.noteId.localeCompare(b.noteId),
  );
  const expectedTimes = sortedExpected.map(note => {
    const startSec = (timeline.secondsAt(note.startTick) - rangeStartSeconds) / tempoScale;
    const endSec = (timeline.secondsAt(note.startTick + note.durationTick) - rangeStartSeconds) / tempoScale;
    return {
      note,
      expectedSeconds: Math.max(0, startSec),
      expectedHoldSeconds: Math.max(0.05, endSec - startSec),
    };
  });

  if (config.mode === 'wait_for_note') {
    return evaluateWaitMode(expectedTimes, inputLog, config, tolerance);
  }

  return evaluateTimedFollowMode(expectedTimes, inputLog, config, tolerance);
}

interface ExpectedTimingItem {
  note: ScoreNote;
  expectedSeconds: number;
  expectedHoldSeconds: number;
}

function evaluateWaitMode(
  expectedItems: readonly ExpectedTimingItem[],
  inputLog: readonly ScoredInputEvent[],
  config: ScoringConfig,
  tolerance: TimingTolerance,
): PracticeScoreReport {
  const matchedById = new Map<string, ScoredInputEvent>();
  let extraNoteCount = 0;
  let currentCombo = 0;
  let maxCombo = 0;

  for (const event of inputLog) {
    if (event.isWrongStrike || !event.matchedNoteId) {
      extraNoteCount += 1;
      currentCombo = 0;
      continue;
    }
    if (!matchedById.has(event.matchedNoteId)) {
      matchedById.set(event.matchedNoteId, event);
      currentCombo += 1;
      if (currentCombo > maxCombo) maxCombo = currentCombo;
    } else {
      extraNoteCount += 1;
    }
  }

  const holdRatios: number[] = [];
  const details: NoteJudgementDetail[] = expectedItems.map(item => {
    const hit = matchedById.get(item.note.noteId);
    if (!hit) {
      return {
        noteId: item.note.noteId,
        midi: item.note.midi,
        hand: item.note.hand,
        expectedSeconds: item.expectedSeconds,
        actualSeconds: null,
        offsetMs: null,
        holdRatio: null,
        judgement: 'miss',
      };
    }
    let holdRatio: number | null = null;
    if (hit.releaseSeconds !== undefined && hit.releaseSeconds >= hit.timestampSeconds) {
      const held = hit.releaseSeconds - hit.timestampSeconds;
      holdRatio = Math.min(1, Math.max(0, held / Math.min(item.expectedHoldSeconds, 1.5)));
      holdRatios.push(holdRatio);
    }
    return {
      noteId: item.note.noteId,
      midi: item.note.midi,
      hand: item.note.hand,
      expectedSeconds: item.expectedSeconds,
      actualSeconds: hit.timestampSeconds,
      offsetMs: null,
      holdRatio,
      judgement: 'perfect',
    };
  });

  const expectedCount = expectedItems.length;
  const matchedCount = matchedById.size;
  const missedCount = Math.max(0, expectedCount - matchedCount);
  const totalStrikes = matchedCount + extraNoteCount;
  const pitchAccuracy = totalStrikes > 0 ? round1((matchedCount / totalStrikes) * 100) : 0;
  const completionRatio = expectedCount > 0 ? matchedCount / expectedCount : 1;
  const holdAccuracy =
    holdRatios.length > 0
      ? round1((holdRatios.reduce((sum, ratio) => sum + ratio, 0) / holdRatios.length) * 100)
      : null;

  // 等待模式：完成度 65% + 音高一次命中率 35%（如有保持采样则微调 10% 权重）
  const rawScore =
    holdAccuracy !== null
      ? completionRatio * 60 + (pitchAccuracy / 100) * 30 + (holdAccuracy / 100) * 10
      : completionRatio * 65 + (pitchAccuracy / 100) * 35;
  const totalScore = Math.min(100, Math.max(0, Math.round(rawScore)));

  return {
    mode: config.mode,
    hand: config.hand,
    tempoScale: config.tempoScale,
    latencyCalibrationMs: config.latencyCalibrationMs,
    tolerance,
    expectedCount,
    matchedCount,
    perfectCount: matchedCount,
    goodCount: 0,
    lateOrEarlyCount: 0,
    missedCount,
    extraNoteCount,
    maxCombo,
    pitchAccuracy,
    timingAccuracy: null,
    holdAccuracy,
    avgTimingOffsetMs: null,
    totalScore,
    grade: gradeFromScore(totalScore),
    completed: expectedCount > 0 && missedCount === 0,
    details,
  };
}

function evaluateTimedFollowMode(
  expectedItems: readonly ExpectedTimingItem[],
  inputLog: readonly ScoredInputEvent[],
  config: ScoringConfig,
  tolerance: TimingTolerance,
): PracticeScoreReport {
  const windowSec = tolerance.missWindowMs / 1000;
  const calibrationSec = config.latencyCalibrationMs / 1000;

  const sortedInputs = [...inputLog].sort((a, b) => a.timestampSeconds - b.timestampSeconds);
  const matchedIndexToEvent = new Map<number, { event: ScoredInputEvent; offsetMs: number; judgement: 'perfect' | 'good' | 'early_or_late' }>();

  let extraNoteCount = 0;

  // 逐次按时间顺序一对一匹配：和弦逐音匹配，重复音按先后顺序逐次匹配。
  for (const event of sortedInputs) {
    const adjustedTime = event.timestampSeconds - calibrationSec;
    let bestIdx = -1;
    let bestAbsDiff = Infinity;

    for (let i = 0; i < expectedItems.length; i++) {
      if (matchedIndexToEvent.has(i)) continue;
      const candidate = expectedItems[i];
      if (candidate.note.midi !== event.midi) continue;
      if (event.hand && candidate.note.hand !== event.hand) continue;
      const diff = adjustedTime - candidate.expectedSeconds;
      const absDiff = Math.abs(diff);
      if (absDiff <= windowSec && absDiff < bestAbsDiff) {
        bestAbsDiff = absDiff;
        bestIdx = i;
      }
    }

    if (bestIdx < 0) {
      extraNoteCount += 1;
      continue;
    }

    const offsetMs = round1((adjustedTime - expectedItems[bestIdx].expectedSeconds) * 1000);
    const absMs = Math.abs(offsetMs);
    const judgement: 'perfect' | 'good' | 'early_or_late' =
      absMs <= tolerance.perfectMs
        ? 'perfect'
        : absMs <= tolerance.goodMs
          ? 'good'
          : 'early_or_late';
    matchedIndexToEvent.set(bestIdx, { event, offsetMs, judgement });
  }

  let perfectCount = 0;
  let goodCount = 0;
  let lateOrEarlyCount = 0;
  let missedCount = 0;
  let currentCombo = 0;
  let maxCombo = 0;
  const offsets: number[] = [];
  const holdRatios: number[] = [];

  const details: NoteJudgementDetail[] = expectedItems.map((item, idx) => {
    const match = matchedIndexToEvent.get(idx);
    if (!match) {
      missedCount += 1;
      currentCombo = 0;
      return {
        noteId: item.note.noteId,
        midi: item.note.midi,
        hand: item.note.hand,
        expectedSeconds: item.expectedSeconds,
        actualSeconds: null,
        offsetMs: null,
        holdRatio: null,
        judgement: 'miss',
      };
    }

    if (match.judgement === 'perfect') {
      perfectCount += 1;
      currentCombo += 1;
    } else if (match.judgement === 'good') {
      goodCount += 1;
      currentCombo += 1;
    } else {
      lateOrEarlyCount += 1;
      currentCombo = 0;
    }
    if (currentCombo > maxCombo) maxCombo = currentCombo;
    offsets.push(match.offsetMs);

    let holdRatio: number | null = null;
    if (match.event.releaseSeconds !== undefined && match.event.releaseSeconds >= match.event.timestampSeconds) {
      const held = match.event.releaseSeconds - match.event.timestampSeconds;
      holdRatio = Math.min(1, Math.max(0, held / Math.min(item.expectedHoldSeconds, 2)));
      holdRatios.push(holdRatio);
    }

    return {
      noteId: item.note.noteId,
      midi: item.note.midi,
      hand: item.note.hand,
      expectedSeconds: item.expectedSeconds,
      actualSeconds: match.event.timestampSeconds - calibrationSec,
      offsetMs: match.offsetMs,
      holdRatio,
      judgement: match.judgement,
    };
  });

  const expectedCount = expectedItems.length;
  const matchedCount = perfectCount + goodCount + lateOrEarlyCount;
  const pitchDenominator = expectedCount + extraNoteCount;
  const pitchAccuracy = pitchDenominator > 0 ? round1((matchedCount / pitchDenominator) * 100) : 0;

  const timingPoints = perfectCount * 1 + goodCount * 0.78 + lateOrEarlyCount * 0.45;
  const timingAccuracy = expectedCount > 0 ? round1((timingPoints / expectedCount) * 100) : 0;
  const holdAccuracy =
    holdRatios.length > 0
      ? round1((holdRatios.reduce((sum, ratio) => sum + ratio, 0) / holdRatios.length) * 100)
      : null;

  const avgTimingOffsetMs =
    offsets.length > 0 ? round1(offsets.reduce((sum, value) => sum + value, 0) / offsets.length) : null;

  const extraPenalty = expectedCount > 0 ? Math.min(20, (extraNoteCount / expectedCount) * 25) : 0;
  const baseScore =
    holdAccuracy !== null
      ? timingAccuracy * 0.55 + pitchAccuracy * 0.35 + holdAccuracy * 0.1
      : timingAccuracy * 0.6 + pitchAccuracy * 0.4;
  const totalScore = Math.min(100, Math.max(0, Math.round(baseScore - extraPenalty)));

  return {
    mode: config.mode,
    hand: config.hand,
    tempoScale: config.tempoScale,
    latencyCalibrationMs: config.latencyCalibrationMs,
    tolerance,
    expectedCount,
    matchedCount,
    perfectCount,
    goodCount,
    lateOrEarlyCount,
    missedCount,
    extraNoteCount,
    maxCombo,
    pitchAccuracy,
    timingAccuracy,
    holdAccuracy,
    avgTimingOffsetMs,
    totalScore,
    grade: gradeFromScore(totalScore),
    completed: expectedCount > 0 && matchedCount > 0,
    details,
  };
}

export interface MeasureWeaknessSummary {
  measureIndex: number;
  measureNumber: number;
  expectedCount: number;
  missedCount: number;
  lateOrEarlyCount: number;
  avgAbsOffsetMs: number | null;
  avgSignedOffsetMs: number | null;
  issueScore: number;
  summary: string;
}

function measureIndexForTick(measureStarts: readonly number[], tick: number): number {
  let low = 0;
  let high = measureStarts.length - 1;
  let answer = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (measureStarts[mid] <= tick) {
      answer = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return answer;
}

/**
 * 基于本次练习的逐音明细（details），确定性地聚合各小节的漏音与节奏偏差，
 * 返回最需要加强的前 maxCount 个薄弱小节，用于一键联动 A/B 降速循环攻克。
 */
export function summarizeWeakMeasures(
  score: ScoreModel,
  report: PracticeScoreReport,
  maxCount = 3,
): MeasureWeaknessSummary[] {
  if (report.details.length === 0 || score.measureStarts.length === 0) return [];

  const noteStartTickById = new Map<string, number>();
  for (const note of score.notes) {
    noteStartTickById.set(note.noteId, note.startTick);
  }

  interface Bucket {
    measureIndex: number;
    expectedCount: number;
    missedCount: number;
    lateOrEarlyCount: number;
    offsets: number[];
  }

  const buckets = new Map<number, Bucket>();
  for (const detail of report.details) {
    const startTick = noteStartTickById.get(detail.noteId);
    if (startTick === undefined) continue;
    const measureIndex = measureIndexForTick(score.measureStarts, startTick);
    let bucket = buckets.get(measureIndex);
    if (!bucket) {
      bucket = {
        measureIndex,
        expectedCount: 0,
        missedCount: 0,
        lateOrEarlyCount: 0,
        offsets: [],
      };
      buckets.set(measureIndex, bucket);
    }
    bucket.expectedCount += 1;
    if (detail.judgement === 'miss') {
      bucket.missedCount += 1;
    } else if (detail.judgement === 'early_or_late') {
      bucket.lateOrEarlyCount += 1;
    }
    if (detail.offsetMs !== null) {
      bucket.offsets.push(detail.offsetMs);
    }
  }

  const summaries: MeasureWeaknessSummary[] = [];
  for (const bucket of buckets.values()) {
    const avgAbsOffsetMs =
      bucket.offsets.length > 0
        ? Math.round(bucket.offsets.reduce((sum, value) => sum + Math.abs(value), 0) / bucket.offsets.length)
        : null;
    const avgSignedOffsetMs =
      bucket.offsets.length > 0
        ? Math.round(bucket.offsets.reduce((sum, value) => sum + value, 0) / bucket.offsets.length)
        : null;

    const timingDriftExceedsPerfect =
      avgAbsOffsetMs !== null && avgAbsOffsetMs > report.tolerance.perfectMs;
    if (bucket.missedCount === 0 && bucket.lateOrEarlyCount === 0 && !timingDriftExceedsPerfect) {
      continue;
    }

    const issueScore = round1(
      bucket.missedCount * 3 +
        bucket.lateOrEarlyCount * 1.5 +
        (timingDriftExceedsPerfect && avgAbsOffsetMs !== null ? avgAbsOffsetMs / 100 : 0),
    );

    const parts: string[] = [];
    if (bucket.missedCount > 0) parts.push(`漏 ${bucket.missedCount} 音`);
    if (bucket.lateOrEarlyCount > 0) parts.push(`${bucket.lateOrEarlyCount} 音偏拍`);
    if (avgAbsOffsetMs !== null && avgSignedOffsetMs !== null && (bucket.lateOrEarlyCount > 0 || timingDriftExceedsPerfect)) {
      const dir = avgSignedOffsetMs > 8 ? '偏晚' : avgSignedOffsetMs < -8 ? '偏早' : '波动';
      parts.push(`均${dir} ${avgAbsOffsetMs}ms`);
    }

    summaries.push({
      measureIndex: bucket.measureIndex,
      measureNumber: bucket.measureIndex + 1,
      expectedCount: bucket.expectedCount,
      missedCount: bucket.missedCount,
      lateOrEarlyCount: bucket.lateOrEarlyCount,
      avgAbsOffsetMs,
      avgSignedOffsetMs,
      issueScore,
      summary: parts.join(' · ') || '节奏待稳固',
    });
  }

  summaries.sort((a, b) => b.issueScore - a.issueScore || a.measureNumber - b.measureNumber);
  return summaries.slice(0, Math.max(1, maxCount));
}
