import { describe, expect, it } from 'vitest';
import { CANON_SCORE } from '@/content';
import { DEFAULT_TIMING_TOLERANCE } from '@/practice';
import {
  MemoryLocalDataStore,
  normalizePracticeSettings,
  type ImportedScoreRecord,
  type PracticeSessionRecord,
} from './index';

describe('第十步：IndexedDB 练习历史与导入曲库本地存储', () => {
  it('可保存、按时间倒序读取、按歌曲筛选、删除与清空练习记录', async () => {
    const store = new MemoryLocalDataStore();
    const rec1: PracticeSessionRecord = {
      id: 'rec-1',
      recordedAt: '2026-12-08T10:00:00.000Z',
      songId: 'bwv846-prelude-c',
      songTitle: '十二平均律 C 大调前奏曲',
      clipId: 'opening-8-bars',
      rangeLabel: '开篇经典段落（第 1–8 小节）',
      mode: 'wait_for_note',
      hand: 'right',
      tempoScale: 0.85,
      latencyCalibrationMs: 0,
      tolerance: DEFAULT_TIMING_TOLERANCE,
      expectedCount: 96,
      matchedCount: 96,
      perfectCount: 96,
      goodCount: 0,
      lateOrEarlyCount: 0,
      missedCount: 0,
      extraNoteCount: 2,
      maxCombo: 60,
      pitchAccuracy: 98,
      timingAccuracy: null,
      holdAccuracy: null,
      avgTimingOffsetMs: null,
      totalScore: 99,
      grade: 'S',
      completed: true,
    };
    const rec2: PracticeSessionRecord = {
      ...rec1,
      id: 'rec-2',
      recordedAt: '2026-12-08T12:30:00.000Z',
      songId: 'pachelbel-canon-d',
      songTitle: '卡农（D 大调钢琴独奏版）',
      mode: 'free_follow',
      timingAccuracy: 88.5,
      totalScore: 90,
      grade: 'A',
    };

    await store.savePracticeRecord(rec1);
    await store.savePracticeRecord(rec2);

    const all = await store.listPracticeRecords();
    expect(all.map(r => r.id)).toEqual(['rec-2', 'rec-1']);

    const canonOnly = await store.listPracticeRecords('pachelbel-canon-d');
    expect(canonOnly).toHaveLength(1);
    expect(canonOnly[0].grade).toBe('A');

    await store.deletePracticeRecord('rec-1');
    expect((await store.listPracticeRecords()).map(r => r.id)).toEqual(['rec-2']);

    await store.clearPracticeRecords();
    expect(await store.listPracticeRecords()).toHaveLength(0);
  });

  it('可保存、列表与删除本地导入曲目记录', async () => {
    const store = new MemoryLocalDataStore();
    const imp: ImportedScoreRecord = {
      id: 'imp-1',
      importedAt: '2026-12-08T15:00:00.000Z',
      fileName: 'sample.mid',
      format: 'midi',
      score: CANON_SCORE,
      warnings: ['推导拼写音高待复核'],
    };

    await store.saveImportedScore(imp);
    const list = await store.listImportedScores();
    expect(list).toHaveLength(1);
    expect(list[0].fileName).toBe('sample.mid');
    expect(list[0].warnings).toEqual(['推导拼写音高待复核']);

    await store.deleteImportedScore('imp-1');
    expect(await store.listImportedScores()).toHaveLength(0);
  });

  it('规范化新增练习模式、评分开关、伴奏开关与延迟校准边界（-200..200ms）', () => {
    const normalized = normalizePracticeSettings({
      practiceMode: 'free_follow',
      accompanimentEnabled: true,
      scoringEnabled: false,
      latencyCalibrationMs: 350,
    });
    expect(normalized.practiceMode).toBe('free_follow');
    expect(normalized.accompanimentEnabled).toBe(true);
    expect(normalized.scoringEnabled).toBe(false);
    expect(normalized.latencyCalibrationMs).toBe(200);

    const fallback = normalizePracticeSettings({
      practiceMode: 'invalid_mode',
      latencyCalibrationMs: -500,
    });
    expect(fallback.practiceMode).toBe('wait_for_note');
    expect(fallback.latencyCalibrationMs).toBe(-200);
  });
});
