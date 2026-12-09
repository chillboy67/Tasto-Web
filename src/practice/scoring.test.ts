import { describe, expect, it } from 'vitest';
import { CANON_SCORE, TEST_SCORE } from '@/content';
import { ScoreTimeline } from '@/audio/timeline';
import {
  accompanimentNotesBetween,
  evaluatePracticeSession,
  noteGroups,
  summarizeWeakMeasures,
  type ScoredInputEvent,
} from './index';

describe('第十步：确定性评分引擎与分手伴奏辅助', () => {
  it('相同输入日志与参数在自由跟弹模式下必定输出完全一致的结果', () => {
    const rangeEnd = TEST_SCORE.measureStarts[1]; // 第 1 小节
    const expected = noteGroups(TEST_SCORE, 'both', { startTick: 0, endTick: rangeEnd }).flatMap(g => g.notes);
    const timeline = new ScoreTimeline(TEST_SCORE);

    const inputLog: ScoredInputEvent[] = expected.map((note, idx) => ({
      midi: note.midi,
      hand: note.hand,
      // 模拟稳定 +25ms 偏移，前 12 音 Perfect，后 4 音偏移 +95ms Good
      timestampSeconds: timeline.secondsAt(note.startTick) + (idx < 12 ? 0.025 : 0.095),
      releaseSeconds:
        timeline.secondsAt(note.startTick + note.durationTick) + (idx < 12 ? 0.025 : 0.095),
    }));

    const config = {
      mode: 'free_follow' as const,
      hand: 'both' as const,
      tempoScale: 1,
      rangeStartTick: 0,
      rangeEndTick: rangeEnd,
      latencyCalibrationMs: 0,
    };

    const reportA = evaluatePracticeSession(expected, TEST_SCORE, inputLog, config);
    const reportB = evaluatePracticeSession(expected, TEST_SCORE, inputLog, config);

    expect(reportA).toEqual(reportB);
    expect(reportA.expectedCount).toBe(16);
    expect(reportA.perfectCount).toBe(12);
    expect(reportA.goodCount).toBe(4);
    expect(reportA.missedCount).toBe(0);
    expect(reportA.extraNoteCount).toBe(0);
    expect(reportA.maxCombo).toBe(16);
    expect(reportA.pitchAccuracy).toBe(100);
    expect(reportA.holdAccuracy).toBe(100);
    expect(reportA.grade).toBe('S');

    // 应用 +30ms 延迟校准后，+95ms 变为 +65ms（命中 Perfect 边界！）
    const calibrated = evaluatePracticeSession(expected, TEST_SCORE, inputLog, {
      ...config,
      latencyCalibrationMs: 30,
    });
    expect(calibrated.perfectCount).toBe(16);
    expect(calibrated.goodCount).toBe(0);
  });

  it('和弦逐音匹配、重复音逐次一对一匹配、额外音与漏音分别统计', () => {
    const bar24Start = CANON_SCORE.measureStarts[23];
    const bar24End = CANON_SCORE.durationTick;
    const expected = noteGroups(CANON_SCORE, 'both', { startTick: bar24Start, endTick: bar24End }).flatMap(g => g.notes);
    // 第 24 小节为 6 音主和弦（左手 D2 A2 D3 + 右手 F#4 A4 D5）
    expect(expected).toHaveLength(6);

    // 弹中其中 5 音，漏 1 音，并多按 1 个额外音（C5 = 72）
    const inputLog: ScoredInputEvent[] = [
      ...expected.slice(0, 5).map(note => ({
        midi: note.midi,
        hand: note.hand,
        timestampSeconds: 0.01,
      })),
      { midi: 72, timestampSeconds: 0.02 },
    ];

    const report = evaluatePracticeSession(expected, CANON_SCORE, inputLog, {
      mode: 'free_follow',
      hand: 'both',
      tempoScale: 1,
      rangeStartTick: bar24Start,
      rangeEndTick: bar24End,
      latencyCalibrationMs: 0,
    });

    expect(report.matchedCount).toBe(5);
    expect(report.missedCount).toBe(1);
    expect(report.extraNoteCount).toBe(1);
  });

  it('等待模式统计错音、一次命中率与最大连击，且不伪造节拍时机分', () => {
    const expected = noteGroups(CANON_SCORE, 'right', {
      startTick: CANON_SCORE.measureStarts[2],
      endTick: CANON_SCORE.measureStarts[3],
    }).flatMap(g => g.notes);
    expect(expected).toHaveLength(4); // F#5 E5 D5 C#5

    const inputLog: ScoredInputEvent[] = [
      { midi: expected[0].midi, hand: 'right', timestampSeconds: 0.2, matchedNoteId: expected[0].noteId },
      { midi: 60, hand: 'right', timestampSeconds: 0.5, isWrongStrike: true },
      { midi: expected[1].midi, hand: 'right', timestampSeconds: 0.8, matchedNoteId: expected[1].noteId },
      { midi: expected[2].midi, hand: 'right', timestampSeconds: 1.2, matchedNoteId: expected[2].noteId },
      { midi: expected[3].midi, hand: 'right', timestampSeconds: 1.6, matchedNoteId: expected[3].noteId },
    ];

    const report = evaluatePracticeSession(expected, CANON_SCORE, inputLog, {
      mode: 'wait_for_note',
      hand: 'right',
      tempoScale: 1,
      rangeStartTick: CANON_SCORE.measureStarts[2],
      rangeEndTick: CANON_SCORE.measureStarts[3],
      latencyCalibrationMs: 0,
    });

    expect(report.completed).toBe(true);
    expect(report.matchedCount).toBe(4);
    expect(report.extraNoteCount).toBe(1);
    expect(report.pitchAccuracy).toBe(80);
    expect(report.timingAccuracy).toBeNull();
    expect(report.maxCombo).toBe(3);
    expect(report.totalScore).toBe(93);
    expect(report.grade).toBe('A');
  });

  it('分手练习伴奏提取只返回非练习手的音符事件', () => {
    const start = CANON_SCORE.measureStarts[2];
    const end = CANON_SCORE.measureStarts[3];
    const leftAccomp = accompanimentNotesBetween(CANON_SCORE, 'right', start, end);
    expect(leftAccomp.length).toBeGreaterThan(0);
    expect(leftAccomp.every(n => n.hand === 'left')).toBe(true);

    const rightAccomp = accompanimentNotesBetween(CANON_SCORE, 'left', start, end);
    expect(rightAccomp.length).toBeGreaterThan(0);
    expect(rightAccomp.every(n => n.hand === 'right')).toBe(true);

    expect(accompanimentNotesBetween(CANON_SCORE, 'both', start, end)).toHaveLength(0);
  });

  it('薄弱小节诊断能按漏音与偏拍严重度准确排序，全精准时返回空列表', () => {
    const startTick = TEST_SCORE.measureStarts[0];
    const endTick = TEST_SCORE.measureStarts[3]; // 前 3 小节
    const expected = noteGroups(TEST_SCORE, 'both', { startTick, endTick }).flatMap(g => g.notes);
    const timeline = new ScoreTimeline(TEST_SCORE);

    const m1End = TEST_SCORE.measureStarts[1];
    const m2End = TEST_SCORE.measureStarts[2];

    // 第 1 小节全精准；第 2 小节全偏拍 (+175ms)；第 3 小节漏掉前 4 音
    const inputLog: ScoredInputEvent[] = [];
    let m3Skipped = 0;
    for (const note of expected) {
      if (note.startTick < m1End) {
        inputLog.push({ midi: note.midi, hand: note.hand, timestampSeconds: timeline.secondsAt(note.startTick) + 0.01 });
      } else if (note.startTick < m2End) {
        inputLog.push({ midi: note.midi, hand: note.hand, timestampSeconds: timeline.secondsAt(note.startTick) + 0.175 });
      } else {
        if (m3Skipped < 4) {
          m3Skipped += 1;
          continue;
        }
        inputLog.push({ midi: note.midi, hand: note.hand, timestampSeconds: timeline.secondsAt(note.startTick) + 0.01 });
      }
    }

    const report = evaluatePracticeSession(expected, TEST_SCORE, inputLog, {
      mode: 'free_follow',
      hand: 'both',
      tempoScale: 1,
      rangeStartTick: startTick,
      rangeEndTick: endTick,
      latencyCalibrationMs: 0,
    });

    const weak = summarizeWeakMeasures(TEST_SCORE, report, 3);
    expect(weak.map(item => item.measureNumber)).toEqual([2, 3]);
    expect(weak[0].lateOrEarlyCount).toBeGreaterThan(0);
    expect(weak[0].summary).toContain('偏拍');
    expect(weak[1].missedCount).toBe(4);
    expect(weak[1].summary).toContain('漏 4 音');

    // 全精准时返回空列表
    const perfectLog: ScoredInputEvent[] = expected.map(note => ({
      midi: note.midi,
      hand: note.hand,
      timestampSeconds: timeline.secondsAt(note.startTick),
    }));
    const perfectReport = evaluatePracticeSession(expected, TEST_SCORE, perfectLog, {
      mode: 'free_follow',
      hand: 'both',
      tempoScale: 1,
      rangeStartTick: startTick,
      rangeEndTick: endTick,
      latencyCalibrationMs: 0,
    });
    expect(summarizeWeakMeasures(TEST_SCORE, perfectReport, 3)).toEqual([]);
  });
});
