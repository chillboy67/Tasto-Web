import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Hand, ScoreModel, ScoreNote } from '@/score';
import {
  getContentStatusDisplay,
  listPracticeRanges,
  resolvePracticeRange,
  type LibrarySongEntry,
} from '@/content';
import { Transport } from '@/audio';
import { ScoreTimeline } from '@/audio/timeline';
import { resolveMeterPulse } from '@/audio/metronome';
import { atTick, formatKeyDisplay } from '@/render/notationModel';
import { SongNotation } from '@/render/SongNotation';
import { FallingNotes } from '@/render/FallingNotes';
import { FreePlay, type PianoViewState } from './FreePlay';
import {
  accompanimentNotesBetween,
  DEFAULT_TIMING_TOLERANCE,
  evaluatePracticeSession,
  noteGroups,
  PracticeCursor,
  practiceHandFromSwitches,
  summarizeWeakMeasures,
  toggleHandSwitch,
  type HandSwitches,
  type PracticeMode,
  type PracticeScoreReport,
  type ScoredInputEvent,
} from '@/practice';
import { noteLabel } from '@/input';
import {
  effectiveChannelVolume,
  loadPracticeSettings,
  savePracticeSettings,
  type PracticeSessionRecord,
  type PracticeSettings,
} from '@/storage';
import { Metronome } from './Metronome';

const SPEED_PRESETS = [0.5, 0.6, 0.75, 0.85, 1, 1.15, 1.25, 1.5] as const;

const PRACTICE_MODE_OPTIONS: readonly { id: PracticeMode; label: string; hint: string }[] = [
  { id: 'wait_for_note', label: '等待弹对', hint: '按当前提示弹对后推进，不跳过错音' },
  { id: 'free_follow', label: '自由跟弹', hint: '按设定速度连续推进并实时评判音准与节奏' },
  { id: 'demo', label: '示范播放', hint: '自动演奏所选声部，谱面与琴键同步高亮' },
];

function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

function handLabel(hand: 'both' | Hand): string {
  if (hand === 'left') return '仅左手';
  if (hand === 'right') return '仅右手';
  return '双手';
}

function modeLabel(mode: PracticeMode): string {
  if (mode === 'demo') return '示范播放';
  if (mode === 'free_follow') return '自由跟弹';
  return '等待弹对';
}

export interface ScorePlayerProps {
  score: ScoreModel;
  songMeta?: LibrarySongEntry;
  initialClipId?: string | null;
  settings?: PracticeSettings;
  onUpdateSettings?: (patch: Partial<PracticeSettings>) => void;
  onSavePracticeRecord?: (record: PracticeSessionRecord) => void;
  onBackToDetail?: () => void;
  onBackToLibrary?: () => void;
  onOpenFreePlay?: () => void;
  onOpenSettings?: () => void;
}

export function ScorePlayer({
  score,
  songMeta,
  initialClipId = null,
  settings: controlledSettings,
  onUpdateSettings,
  onSavePracticeRecord,
  onBackToDetail,
}: ScorePlayerProps) {
  const [localSettings, setLocalSettings] = useState<PracticeSettings>(() => loadPracticeSettings());
  const settings = controlledSettings ?? localSettings;
  const practiceMode = settings.practiceMode;

  const [selectedClipId, setSelectedClipId] = useState<string | null>(() => {
    if (initialClipId && score.clips.some(clip => clip.id === initialClipId)) {
      return initialClipId;
    }
    return null;
  });
  const [handSwitches, setHandSwitches] = useState<HandSwitches>({ left: true, right: true });
  const hand = practiceHandFromSwitches(handSwitches);

  const ranges = useMemo(() => listPracticeRanges(score), [score]);
  const range = useMemo(() => resolvePracticeRange(score, selectedClipId), [score, selectedClipId]);
  const timeline = useMemo(() => new ScoreTimeline(score), [score]);
  const groups = useMemo(() => noteGroups(score, hand, range), [score, hand, range]);
  const expectedNotes = useMemo(() => groups.flatMap(group => group.notes), [groups]);
  const cursor = useRef(new PracticeCursor(groups));

  const [tick, setTick] = useState(() => cursor.current.current?.tick ?? range.startTick);
  const [targets, setTargets] = useState(() => cursor.current.remaining);
  const [soundingMidi, setSoundingMidi] = useState<number[]>([]);
  const [transportPlaying, setTransportPlaying] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [feedbackKind, setFeedbackKind] = useState<'info' | 'error' | 'success'>('info');
  const [resetToken, setResetToken] = useState(0);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [loopStart, setLoopStart] = useState(range.startMeasure - 1);
  const [loopEnd, setLoopEnd] = useState(range.endMeasure - 1);
  const [compactMode, setCompactMode] = useState(false);

  // 评分会话日志与结算报告
  const inputLogRef = useRef<ScoredInputEvent[]>([]);
  const pendingReleasesRef = useRef<Map<number, ScoredInputEvent>>(new Map());
  const [strikeCount, setStrikeCount] = useState(0);
  const [lastReport, setLastReport] = useState<PracticeScoreReport | null>(null);
  const viewRef = useRef<PianoViewState | null>(null);

  // 单一音频运输时钟（供 demo 与 free_follow 模式使用）
  const transportRef = useRef<Transport | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!controlledSettings) {
      savePracticeSettings(localSettings);
    }
  }, [controlledSettings, localSettings]);

  const updateSettings = useCallback(
    (patch: Partial<PracticeSettings>) => {
      if (onUpdateSettings) {
        onUpdateSettings(patch);
        return;
      }
      setLocalSettings(previous => ({ ...previous, ...patch }));
    },
    [onUpdateSettings],
  );

  const clampedTick = Math.max(range.startTick, Math.min(range.endTick, tick));
  const currentKey = atTick(score.keySignatures, clampedTick);
  const currentTimeSig = atTick(score.timeSignatures, clampedTick);
  const currentTempo = atTick(score.tempoMap, clampedTick);
  const meterPulse = useMemo(() => resolveMeterPulse(currentTimeSig), [currentTimeSig]);

  const minScale = Math.max(0.25, 30 / currentTempo.bpm);
  const maxScale = Math.min(2.5, 240 / currentTempo.bpm);
  const tempoScale = Math.min(maxScale, Math.max(minScale, settings.tempoScale));
  const exactBpm = Math.min(240, Math.max(30, currentTempo.bpm * tempoScale));
  const bpm = Math.round(exactBpm);
  const speedPercent = Math.round(tempoScale * 100);

  const pianoVolume = effectiveChannelVolume(
    settings.masterVolume,
    settings.masterMuted,
    settings.pianoVolume,
    settings.pianoMuted,
  );
  const metronomeVolume = effectiveChannelVolume(
    settings.masterVolume,
    settings.masterMuted,
    settings.metronomeVolume,
    settings.metronomeMuted,
  );

  const loopStartTick = score.measureStarts[loopStart] ?? range.startTick;
  const loopEndTick = Math.min(range.endTick, score.measureStarts[loopEnd + 1] ?? score.durationTick);

  const rangeStartSeconds = timeline.secondsAt(range.startTick);
  const elapsedSeconds = Math.max(0, timeline.secondsAt(clampedTick) - rangeStartSeconds) / tempoScale;
  const totalSeconds = Math.max(0, timeline.secondsAt(range.endTick) - rangeStartSeconds) / tempoScale;

  // 创建与释放 Transport
  useEffect(() => {
    const transport = new Transport(score);
    transportRef.current = transport;
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      transport.dispose();
      transportRef.current = null;
    };
  }, [score]);

  // 同步 Transport 音量、速度、手部过滤与循环区间
  const desiredTransportFilter = useMemo(() => {
    if (practiceMode === 'demo') return hand;
    if (practiceMode === 'free_follow') {
      if (settings.accompanimentEnabled && hand !== 'both') {
        return hand === 'right' ? 'left' : 'right';
      }
      return 'none';
    }
    return 'none';
  }, [practiceMode, hand, settings.accompanimentEnabled]);

  useEffect(() => {
    const transport = transportRef.current;
    if (!transport) return;
    transport.setVolume(pianoVolume);
    transport.setTempoScale(tempoScale);
    transport.setHandFilter(desiredTransportFilter);
    transport.setPlayBounds({ startTick: range.startTick, endTick: range.endTick });
    transport.setMetronome({
      enabled: practiceMode !== 'wait_for_note' && settings.metronomeEnabled,
      volume: metronomeVolume,
      countInEnabled: settings.countInEnabled,
    });
    if (loopEnabled) {
      transport.setLoop({ startTick: loopStartTick, endTick: loopEndTick });
    } else {
      transport.setLoop(null);
    }
  }, [
    pianoVolume,
    metronomeVolume,
    tempoScale,
    desiredTransportFilter,
    practiceMode,
    settings.metronomeEnabled,
    settings.countInEnabled,
    loopEnabled,
    loopStartTick,
    loopEndTick,
    range.startTick,
    range.endTick,
  ]);

  const stopTransport = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    transportRef.current?.pause();
    setTransportPlaying(false);
    setSoundingMidi([]);
  }, []);

  const clearScoringSession = useCallback(() => {
    inputLogRef.current = [];
    pendingReleasesRef.current.clear();
    setStrikeCount(0);
    setLastReport(null);
  }, []);

  const finalizePracticeReport = useCallback(
    (completed: boolean) => {
      if (!settings.scoringEnabled || practiceMode === 'demo') return null;
      if (inputLogRef.current.length === 0) return null;

      const report = evaluatePracticeSession(expectedNotes, score, inputLogRef.current, {
        mode: practiceMode,
        hand,
        tempoScale,
        rangeStartTick: range.startTick,
        rangeEndTick: range.endTick,
        latencyCalibrationMs: settings.latencyCalibrationMs,
        tolerance: DEFAULT_TIMING_TOLERANCE,
      });
      const finalReport: PracticeScoreReport = {
        ...report,
        completed: completed || report.completed,
      };
      setLastReport(finalReport);

      if (onSavePracticeRecord) {
        const record: PracticeSessionRecord = {
          id: `rec-${score.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          recordedAt: new Date().toISOString(),
          songId: score.id,
          songTitle: score.title,
          clipId: range.clipId,
          rangeLabel: range.kind === 'clip' ? range.title : `完整曲（第 1–${score.measureStarts.length} 小节）`,
          mode: finalReport.mode,
          hand: finalReport.hand,
          tempoScale: finalReport.tempoScale,
          latencyCalibrationMs: finalReport.latencyCalibrationMs,
          tolerance: finalReport.tolerance,
          expectedCount: finalReport.expectedCount,
          matchedCount: finalReport.matchedCount,
          perfectCount: finalReport.perfectCount,
          goodCount: finalReport.goodCount,
          lateOrEarlyCount: finalReport.lateOrEarlyCount,
          missedCount: finalReport.missedCount,
          extraNoteCount: finalReport.extraNoteCount,
          maxCombo: finalReport.maxCombo,
          pitchAccuracy: finalReport.pitchAccuracy,
          timingAccuracy: finalReport.timingAccuracy,
          holdAccuracy: finalReport.holdAccuracy,
          avgTimingOffsetMs: finalReport.avgTimingOffsetMs,
          totalScore: finalReport.totalScore,
          grade: finalReport.grade,
          completed: finalReport.completed,
        };
        onSavePracticeRecord(record);
      }
      return finalReport;
    },
    [
      settings.scoringEnabled,
      settings.latencyCalibrationMs,
      practiceMode,
      expectedNotes,
      score,
      hand,
      tempoScale,
      range.startTick,
      range.endTick,
      range.clipId,
      range.kind,
      range.title,
      onSavePracticeRecord,
    ],
  );

  // 驱动 demo 与 free_follow 的单一时钟刷新循环
  useEffect(() => {
    if (!transportPlaying || practiceMode === 'wait_for_note') return;

    const frame = () => {
      const transport = transportRef.current;
      if (!transport) return;
      const snap = transport.getSnapshot();
      const bounded = Math.max(range.startTick, Math.min(range.endTick, snap.currentTick));
      setTick(bounded);
      setSoundingMidi(transport.getSoundingMidis());

      // 高亮当前位置附近的音符
      const windowTicks = score.ppq * 0.45;
      const activeNotes = expectedNotes.filter(
        note =>
          note.startTick <= bounded + windowTicks &&
          note.startTick + note.durationTick >= bounded - windowTicks * 0.25,
      );
      setTargets(activeNotes.slice(0, 8));

      const reachedEnd =
        !loopEnabled &&
        snap.state !== 'count_in' &&
        (snap.state === 'stopped' || snap.currentTick >= range.endTick - 1);
      if (reachedEnd) {
        transport.pause();
        setTransportPlaying(false);
        setSoundingMidi([]);
        setTick(range.endTick);
        setTargets([]);
        if (practiceMode === 'free_follow') {
          const report = finalizePracticeReport(true);
          setFeedbackKind('success');
          setFeedback(
            report
              ? `跟弹完成 · 综合 ${report.totalScore} 分（${report.grade}）`
              : range.kind === 'clip'
                ? '片段跟弹完成'
                : '跟弹完成',
          );
        } else {
          setFeedbackKind('success');
          setFeedback(range.kind === 'clip' ? '片段示范播放完成' : '示范播放完成');
        }
        rafRef.current = null;
        return;
      }

      rafRef.current = requestAnimationFrame(frame);
    };

    rafRef.current = requestAnimationFrame(frame);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [
    transportPlaying,
    practiceMode,
    range.startTick,
    range.endTick,
    range.kind,
    score.ppq,
    expectedNotes,
    loopEnabled,
    finalizePracticeReport,
  ]);

  function seek(position: number) {
    const bounded = Math.max(range.startTick, Math.min(range.endTick, position));
    cursor.current.seek(bounded);
    transportRef.current?.seek(bounded);
    setTargets(cursor.current.remaining);
    setTick(practiceMode === 'wait_for_note' ? (cursor.current.current?.tick ?? range.endTick) : bounded);
    setResetToken(value => value + 1);
    setFeedback('');
  }

  function applyTempoScale(nextScale: number) {
    const clamped = Math.min(maxScale, Math.max(minScale, Math.round(nextScale * 1000) / 1000));
    updateSettings({ tempoScale: clamped });
  }

  function handleBpmChange(nextBpm: number) {
    const clampedBpm = Math.min(240, Math.max(30, Math.round(nextBpm)));
    applyTempoScale(clampedBpm / currentTempo.bpm);
  }

  function handleModeChange(nextMode: PracticeMode, stopLive: () => void) {
    if (nextMode === practiceMode) return;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    transportRef.current?.stop();
    setTransportPlaying(false);
    setSoundingMidi([]);
    stopLive();
    clearScoringSession();
    updateSettings({ practiceMode: nextMode });
    cursor.current.seek(clampedTick);
    transportRef.current?.seek(clampedTick);
    setTargets(cursor.current.remaining);
    setFeedbackKind('info');
    setFeedback(`已切换为「${modeLabel(nextMode)}」模式，请点击开始按钮启动`);
  }

  function selectRange(nextClipId: string | null, stopPlayback: () => void) {
    if (nextClipId === selectedClipId) return;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    transportRef.current?.stop();
    setTransportPlaying(false);
    setSoundingMidi([]);
    stopPlayback();
    clearScoringSession();
    const nextRange = resolvePracticeRange(score, nextClipId);
    const nextGroups = noteGroups(score, hand, nextRange);
    cursor.current = new PracticeCursor(nextGroups);
    transportRef.current?.setPlayBounds({ startTick: nextRange.startTick, endTick: nextRange.endTick });
    transportRef.current?.seek(nextRange.startTick);
    setSelectedClipId(nextClipId);
    setTargets(cursor.current.remaining);
    setTick(cursor.current.current?.tick ?? nextRange.startTick);
    setLoopEnabled(false);
    setLoopStart(nextRange.startMeasure - 1);
    setLoopEnd(nextRange.endMeasure - 1);
    setResetToken(value => value + 1);
    setFeedback('');
  }

  function handleToggleHand(side: Hand) {
    const result = toggleHandSwitch(handSwitches, side);
    if (!result.changed) {
      setFeedbackKind('error');
      setFeedback('至少开启左手或右手之一');
      return;
    }
    const nextGroups = noteGroups(score, result.hand, range);
    cursor.current = new PracticeCursor(nextGroups);
    cursor.current.seek(clampedTick);
    setHandSwitches(result.switches);
    setTargets(cursor.current.remaining);
    setTick(cursor.current.current?.tick ?? range.endTick);
    setResetToken(value => value + 1);
    setFeedback('');
  }

  function toggleLoop(nextEnabled: boolean) {
    setLoopEnabled(nextEnabled);
    if (nextEnabled && (clampedTick < loopStartTick || clampedTick >= loopEndTick)) {
      seek(loopStartTick);
    }
  }

  function setLoopBounds(nextStart: number, nextEnd: number) {
    const minMeasureIdx = range.startMeasure - 1;
    const maxMeasureIdx = range.endMeasure - 1;
    const boundedStart = Math.max(minMeasureIdx, Math.min(maxMeasureIdx, nextStart));
    const boundedEnd = Math.max(boundedStart, Math.min(maxMeasureIdx, nextEnd));
    setLoopStart(boundedStart);
    setLoopEnd(boundedEnd);
    if (loopEnabled) {
      const nextStartTick = score.measureStarts[boundedStart] ?? range.startTick;
      const nextEndTick = Math.min(range.endTick, score.measureStarts[boundedEnd + 1] ?? score.durationTick);
      if (clampedTick < nextStartTick || clampedTick >= nextEndTick) {
        seek(nextStartTick);
      }
    }
  }

  function playWaitAccompaniment(fromTick: number, toTick: number) {
    if (!settings.accompanimentEnabled || hand === 'both') return;
    const accomp = accompanimentNotesBetween(score, hand, fromTick, toTick);
    if (accomp.length === 0) return;
    const startSec = timeline.secondsAt(fromTick);
    for (const acc of accomp) {
      const delaySec = Math.max(0, (timeline.secondsAt(acc.startTick) - startSec) / tempoScale);
      const durSec = Math.max(
        0.12,
        (timeline.secondsAt(acc.startTick + acc.durationTick) - timeline.secondsAt(acc.startTick)) / tempoScale,
      );
      viewRef.current?.playTimedNote(acc.midi, Math.round(acc.velocity * 0.85), durSec, delaySec);
    }
  }

  function strike(midi: number, playedHand?: Hand): ScoreNote | undefined {
    // 示范模式允许用户随手试弹，不计入评分与游标推进
    if (practiceMode === 'demo') return undefined;

    // 自由跟弹模式：直接读取同一 Transport 时钟记录起音时间并即时反馈
    if (practiceMode === 'free_follow') {
      const snap = transportRef.current?.getSnapshot();
      const nowSec = snap
        ? Math.max(0, (snap.positionSeconds - rangeStartSeconds) / tempoScale)
        : elapsedSeconds;

      const event: ScoredInputEvent = {
        midi,
        hand: playedHand,
        timestampSeconds: nowSec,
      };
      inputLogRef.current.push(event);
      pendingReleasesRef.current.set(midi, event);
      setStrikeCount(inputLogRef.current.length);

      // 实时查找容差窗内最接近的预期音给出直观提示
      const calSec = settings.latencyCalibrationMs / 1000;
      const adjusted = nowSec - calSec;
      const windowSec = DEFAULT_TIMING_TOLERANCE.missWindowMs / 1000;
      let nearest: { note: ScoreNote; diffMs: number } | null = null;
      for (const note of expectedNotes) {
        if (note.midi !== midi) continue;
        if (playedHand && note.hand !== playedHand) continue;
        const expSec = (timeline.secondsAt(note.startTick) - rangeStartSeconds) / tempoScale;
        const diffSec = adjusted - expSec;
        if (Math.abs(diffSec) <= windowSec) {
          if (!nearest || Math.abs(diffSec * 1000) < Math.abs(nearest.diffMs)) {
            nearest = { note, diffMs: Math.round(diffSec * 1000) };
          }
        }
      }
      if (!nearest) {
        setFeedbackKind('error');
        setFeedback(`${noteLabel(midi)} · 额外音`);
        return undefined;
      }
      const absMs = Math.abs(nearest.diffMs);
      if (absMs <= DEFAULT_TIMING_TOLERANCE.perfectMs) {
        setFeedbackKind('success');
        setFeedback(`${noteLabel(midi)} · 精准（${nearest.diffMs >= 0 ? '+' : ''}${nearest.diffMs}ms）`);
      } else if (absMs <= DEFAULT_TIMING_TOLERANCE.goodMs) {
        setFeedbackKind('info');
        setFeedback(`${noteLabel(midi)} · 良好（${nearest.diffMs >= 0 ? '偏晚 +' : '偏早 '}${nearest.diffMs}ms）`);
      } else {
        setFeedbackKind('info');
        setFeedback(`${noteLabel(midi)} · ${nearest.diffMs >= 0 ? '偏晚' : '偏早'} (${nearest.diffMs}ms)`);
      }
      return nearest.note;
    }

    // 等待弹对模式
    const currentTickBefore = cursor.current.current?.tick ?? clampedTick;
    const note = cursor.current.match(midi, playedHand);
    const result = cursor.current.strike(midi, playedHand);
    const eventTime = elapsedSeconds;

    if (result === 'wrong') {
      const wrongEvent: ScoredInputEvent = {
        midi,
        hand: playedHand,
        timestampSeconds: eventTime,
        isWrongStrike: true,
      };
      inputLogRef.current.push(wrongEvent);
      setStrikeCount(inputLogRef.current.length);
      setFeedbackKind('error');
      setFeedback(`${noteLabel(midi)} · 请按当前提示`);
      return undefined;
    }

    const hitEvent: ScoredInputEvent = {
      midi,
      hand: playedHand ?? note?.hand,
      timestampSeconds: eventTime,
      matchedNoteId: note?.noteId,
    };
    inputLogRef.current.push(hitEvent);
    pendingReleasesRef.current.set(midi, hitEvent);
    setStrikeCount(inputLogRef.current.length);

    if (result === 'partial') {
      setTargets(cursor.current.remaining);
      setFeedbackKind('info');
      setFeedback('请弹齐和弦');
      return note;
    }

    const next = cursor.current.current?.tick ?? range.endTick;
    playWaitAccompaniment(currentTickBefore, next);

    if (loopEnabled && (result === 'complete' || next >= loopEndTick)) {
      cursor.current.seek(loopStartTick);
      setTick(cursor.current.current?.tick ?? range.endTick);
      setTargets(cursor.current.remaining);
      setFeedbackKind('info');
      setFeedback('');
      return note;
    }
    setTargets(cursor.current.remaining);
    setTick(next);
    if (result === 'complete') {
      const report = finalizePracticeReport(true);
      setFeedbackKind('success');
      setFeedback(
        report
          ? `${range.kind === 'clip' ? '片段练习完成' : '练习完成'} · 综合 ${report.totalScore} 分（${report.grade}）`
          : range.kind === 'clip'
            ? '片段练习完成'
            : '练习完成',
      );
    } else {
      setFeedbackKind('info');
      setFeedback('');
    }
    return note;
  }

  function handleReleaseNote(midi: number) {
    const pending = pendingReleasesRef.current.get(midi);
    if (!pending) return;
    pendingReleasesRef.current.delete(midi);
    if (practiceMode === 'free_follow') {
      const snap = transportRef.current?.getSnapshot();
      pending.releaseSeconds = snap
        ? Math.max(pending.timestampSeconds, (snap.positionSeconds - rangeStartSeconds) / tempoScale)
        : pending.timestampSeconds + 0.2;
    }
  }

  async function startOrToggleSession(view: PianoViewState) {
    if (practiceMode === 'demo') {
      if (transportPlaying) {
        stopTransport();
        return;
      }
      view.stop();
      const startFrom = clampedTick >= range.endTick ? range.startTick : clampedTick;
      if (clampedTick >= range.endTick) {
        transportRef.current?.stop();
      }
      transportRef.current?.seek(startFrom);
      try {
        await transportRef.current?.play();
        setTransportPlaying(true);
        setFeedbackKind('info');
        setFeedback(`示范播放中（${handLabel(hand)}）`);
      } catch (err) {
        setFeedbackKind('error');
        setFeedback(err instanceof Error ? `示范播放失败：${err.message}` : '示范播放启动失败');
      }
      return;
    }

    if (practiceMode === 'free_follow') {
      if (transportPlaying || view.active) {
        stopTransport();
        view.stop();
        return;
      }
      const startFrom = clampedTick >= range.endTick ? range.startTick : clampedTick;
      if (startFrom === range.startTick) {
        clearScoringSession();
        transportRef.current?.stop();
      }
      const liveReady = await view.prepare();
      if (!liveReady) return;
      transportRef.current?.seek(startFrom);
      try {
        await transportRef.current?.play();
        setTransportPlaying(true);
        setFeedbackKind('info');
        setFeedback(
          settings.accompanimentEnabled && hand !== 'both'
            ? `自由跟弹中（练习${handLabel(hand)} · 自动伴奏另手）`
            : `自由跟弹中（${handLabel(hand)}）`,
        );
      } catch (err) {
        view.stop();
        setFeedbackKind('error');
        setFeedback(err instanceof Error ? `跟弹启动失败：${err.message}` : '跟弹启动失败');
      }
      return;
    }

    // wait_for_note 模式
    if (view.active) {
      view.stop();
      return;
    }
    if (complete) {
      clearScoringSession();
      seek(range.startTick);
    }
    await view.prepare();
  }

  const activeIds = targets.map(note => note.noteId);
  const complete =
    practiceMode === 'wait_for_note'
      ? targets.length === 0 && clampedTick >= range.endTick
      : !transportPlaying && clampedTick >= range.endTick;
  const isSessionRunning = practiceMode === 'wait_for_note' ? false : transportPlaying;
  const nextMeasure = score.measureStarts.findIndex(position => position > clampedTick);
  const rawMeasure = nextMeasure < 0 ? score.measureStarts.length : Math.max(1, nextMeasure);
  const measure = Math.max(range.startMeasure, Math.min(range.endMeasure, rawMeasure));

  const measureIndices = useMemo(
    () => Array.from({ length: range.measureCount }, (_, offset) => range.startMeasure - 1 + offset),
    [range.measureCount, range.startMeasure],
  );

  const isPresetScale = SPEED_PRESETS.some(preset => Math.abs(preset - tempoScale) < 0.005);
  const selectedScaleValue = isPresetScale
    ? String(SPEED_PRESETS.find(preset => Math.abs(preset - tempoScale) < 0.005)!)
    : String(tempoScale);

  const volumeSummary = settings.masterMuted
    ? '音量 · 已静音'
    : `音量 · ${Math.round(settings.masterVolume * 100)}%`;

  const loopSummary = loopEnabled
    ? `A/B 循环 · ${loopStart + 1}–${loopEnd + 1}`
    : 'A/B 循环';

  const statusDisplay = getContentStatusDisplay(score.contentStatus, songMeta?.hasFullScore ?? true);

  const weakMeasures = useMemo(
    () => (lastReport ? summarizeWeakMeasures(score, lastReport, 3) : []),
    [score, lastReport],
  );

  function drillMeasureRange(startIdx: number, endIdx: number, view: PianoViewState) {
    const minIdx = range.startMeasure - 1;
    const maxIdx = range.endMeasure - 1;
    const boundedStart = Math.max(minIdx, Math.min(maxIdx, startIdx));
    const boundedEnd = Math.max(boundedStart, Math.min(maxIdx, endIdx));
    const drillScale = Math.min(tempoScale, 0.75);

    stopTransport();
    view.stop();
    clearScoringSession();
    setLoopStart(boundedStart);
    setLoopEnd(boundedEnd);
    setLoopEnabled(true);
    if (drillScale < tempoScale - 0.001) {
      applyTempoScale(drillScale);
    }
    const targetTick = score.measureStarts[boundedStart] ?? range.startTick;
    seek(targetTick);
    setFeedbackKind('info');
    const spanText =
      boundedStart === boundedEnd
        ? `第 ${boundedStart + 1} 小节`
        : `第 ${boundedStart + 1}–${boundedEnd + 1} 小节`;
    setFeedback(`已锁定${spanText}（${Math.round(drillScale * 100)}% 慢速循环），点击开始即可专项攻克`);
  }

  return (
    <section
      className={`song-workspace panel${compactMode ? ' is-compact-focus' : ''}`}
      aria-label="歌曲跟练"
      data-range-kind={range.kind}
      data-clip-id={range.clipId ?? 'full'}
      data-practice-mode={practiceMode}
    >
      <FreePlay
        score={score}
        targetNotes={targets}
        soundingMidi={soundingMidi}
        pianoVolume={pianoVolume}
        resetToken={resetToken}
        practiceSettings={settings}
        onUpdateSettings={updateSettings}
        onStrike={strike}
        onReleaseNote={handleReleaseNote}
        onInterrupted={stopTransport}
        aboveKeys={view => (
          <FallingNotes
            key={resetToken}
            score={score}
            tick={clampedTick}
            targets={targets}
            hand={hand}
            bpm={bpm}
            range={range}
            animateStep={practiceMode === 'wait_for_note'}
            {...view}
          />
        )}
      >
        {view => {
          viewRef.current = view;
          const running = practiceMode === 'wait_for_note' ? view.active : isSessionRunning;
          const otherHandLabel = hand === 'right' ? '左手' : '右手';

          return (
            <>
              <Metronome
                active={running}
                complete={complete}
                bpm={bpm}
                exactBpm={exactBpm}
                timeSignature={currentTimeSig}
                enabled={settings.metronomeEnabled}
                countInEnabled={settings.countInEnabled}
                volume={metronomeVolume}
                syncedFrame={
                  practiceMode !== 'wait_for_note'
                    ? () => transportRef.current?.getMetronomeFrame()
                    : undefined
                }
                onBpmChange={handleBpmChange}
                onEnabledChange={enabled => updateSettings({ metronomeEnabled: enabled })}
              />

              <div className="practice-nav-row" aria-label="跟练导航">
                {onBackToDetail && (
                  <button
                    type="button"
                    className="ghost-nav-btn"
                    onClick={() => {
                      stopTransport();
                      view.stop();
                      onBackToDetail();
                    }}
                  >
                    ← 歌曲详情
                  </button>
                )}
                <button
                  type="button"
                  className="ghost-nav-btn"
                  aria-pressed={compactMode}
                  title="收拢顶部标题与片段栏，在笔记本屏幕上一屏看全谱面、落块与琴键"
                  onClick={() => setCompactMode(prev => !prev)}
                >
                  {compactMode ? '退出专注视图' : '专注视图'}
                </button>
                <span className={`status-pill is-${statusDisplay.tone}`} data-content-status={score.contentStatus}>
                  {statusDisplay.label}
                </span>
              </div>

              {!compactMode && (
                <div className="player-heading song-heading">
                  <div>
                    <h2>{score.title}</h2>
                    <span>
                      {formatKeyDisplay(currentKey)} · {currentTimeSig.numerator}/{currentTimeSig.denominator} · ♩={bpm}（{speedPercent}%）
                      {songMeta ? ` · ${songMeta.scoreVersion}` : ''}
                      {settings.latencyCalibrationMs !== 0 && (
                        <>
                          {' · '}
                          校准 {settings.latencyCalibrationMs > 0 ? '+' : ''}
                          {settings.latencyCalibrationMs}ms
                        </>
                      )}
                    </span>
                  </div>
                  <span className="song-position">
                    {range.kind === 'clip'
                      ? `第 ${measure} 小节 · 片段 ${range.startMeasure}–${range.endMeasure}`
                      : `第 ${measure} / ${score.measureStarts.length} 小节`}
                  </span>
                </div>
              )}

              {!compactMode && ranges.length > 1 && (
                <div className="range-switch-row" role="group" aria-label="完整曲与热门片段切换">
                  {ranges.map(item => {
                    const activeRange = item.clipId === selectedClipId;
                    return (
                      <button
                        key={item.clipId ?? 'full'}
                        type="button"
                        aria-pressed={activeRange}
                        data-range-id={item.clipId ?? 'full'}
                        onClick={() => selectRange(item.clipId, view.stop)}
                      >
                        <span>{item.kind === 'full' ? '完整曲' : item.title}</span>
                        <small>
                          {item.kind === 'full' ? `第 1–${item.endMeasure} 小节` : `片段 · 共 ${item.measureCount} 小节`}
                        </small>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="player-controls song-toolbar">
                <button
                  type="button"
                  className="player-primary"
                  onClick={() => void startOrToggleSession(view)}
                >
                  <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                    {running ? <path d="M4 3h3v10H4zM9 3h3v10H9z" /> : <path d="M5 2.5 13 8l-8 5.5z" />}
                  </svg>
                  {running
                    ? practiceMode === 'demo'
                      ? '暂停示范'
                      : '暂停弹奏'
                    : clampedTick > range.startTick && !complete
                      ? practiceMode === 'demo'
                        ? '继续示范'
                        : '继续弹奏'
                      : practiceMode === 'demo'
                        ? '开始示范'
                        : practiceMode === 'free_follow'
                          ? '开始跟弹'
                          : '开始弹奏'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (rafRef.current !== null) {
                      cancelAnimationFrame(rafRef.current);
                      rafRef.current = null;
                    }
                    transportRef.current?.stop();
                    setTransportPlaying(false);
                    setSoundingMidi([]);
                    view.stop();
                    clearScoringSession();
                    seek(range.startTick);
                    setFeedback('');
                  }}
                >
                  {range.kind === 'clip' ? '停止 / 回到段首' : '停止 / 回到曲首'}
                </button>

                <div className="mode-switches" role="group" aria-label="练习模式切换">
                  {PRACTICE_MODE_OPTIONS.map(option => (
                    <button
                      key={option.id}
                      type="button"
                      data-mode={option.id}
                      aria-pressed={practiceMode === option.id}
                      title={option.hint}
                      onClick={() => handleModeChange(option.id, view.stop)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>

                <div className="hand-switches" role="group" aria-label="左右手开关">
                  <button
                    type="button"
                    className="hand-switch is-left"
                    aria-pressed={handSwitches.left}
                    onClick={() => handleToggleHand('left')}
                  >
                    <i aria-hidden="true" />左手
                  </button>
                  <button
                    type="button"
                    className="hand-switch is-right"
                    aria-pressed={handSwitches.right}
                    onClick={() => handleToggleHand('right')}
                  >
                    <i aria-hidden="true" />右手
                  </button>
                </div>

                {hand !== 'both' && practiceMode !== 'demo' && (
                  <button
                    type="button"
                    className="accomp-toggle-btn"
                    aria-pressed={settings.accompanimentEnabled}
                    title={`开启后单手跟练时自动播放${otherHandLabel}伴奏`}
                    onClick={() =>
                      updateSettings({ accompanimentEnabled: !settings.accompanimentEnabled })
                    }
                  >
                    伴奏{otherHandLabel}：{settings.accompanimentEnabled ? '开' : '关'}
                  </button>
                )}

                {practiceMode !== 'demo' && (
                  <button
                    type="button"
                    className="scoring-toggle-btn"
                    aria-pressed={settings.scoringEnabled}
                    title="开启或关闭练习评分（关闭后不影响正常跟练）"
                    onClick={() => updateSettings({ scoringEnabled: !settings.scoringEnabled })}
                  >
                    评分：{settings.scoringEnabled ? '开' : '关'}
                  </button>
                )}

                {practiceMode !== 'demo' && settings.scoringEnabled && strikeCount > 0 && (
                  <button
                    type="button"
                    className="score-finish-btn"
                    onClick={() => {
                      stopTransport();
                      view.stop();
                      const report = finalizePracticeReport(false);
                      if (report) {
                        setFeedbackKind('success');
                        setFeedback(`已结算并保存本次练习：${report.totalScore} 分（${report.grade}）`);
                      }
                    }}
                  >
                    结算并记录
                  </button>
                )}

                <div className="speed-control" role="group" aria-label="速度控制">
                  <button
                    type="button"
                    className="speed-step"
                    aria-label="降低速度"
                    disabled={tempoScale <= minScale + 0.001}
                    onClick={() => applyTempoScale(tempoScale - 0.05)}
                  >
                    −
                  </button>
                  <label>
                    <span>速度</span>
                    <select
                      aria-label="练习速度"
                      value={selectedScaleValue}
                      onChange={event => applyTempoScale(Number(event.target.value))}
                    >
                      {!isPresetScale && (
                        <option value={selectedScaleValue}>
                          {speedPercent}% · {bpm} BPM
                        </option>
                      )}
                      {SPEED_PRESETS.map(preset => {
                        const presetBpm = Math.min(240, Math.max(30, Math.round(currentTempo.bpm * preset)));
                        return (
                          <option key={preset} value={String(preset)}>
                            {Math.round(preset * 100)}%{preset === 1 ? ' 原速' : ''} · {presetBpm} BPM
                          </option>
                        );
                      })}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="speed-step"
                    aria-label="提高速度"
                    disabled={tempoScale >= maxScale - 0.001}
                    onClick={() => applyTempoScale(tempoScale + 0.05)}
                  >
                    +
                  </button>
                </div>

                <label>
                  跳至小节
                  <select
                    aria-label="跳至小节"
                    value={measure - 1}
                    onChange={event => seek(score.measureStarts[Number(event.target.value)])}
                  >
                    {measureIndices.map(index => (
                      <option key={score.measureStarts[index]} value={index}>
                        第 {index + 1} 小节
                      </option>
                    ))}
                  </select>
                </label>

                <details className="control-popover volume-popover">
                  <summary className={settings.masterMuted ? 'is-muted' : undefined}>{volumeSummary}</summary>
                  <div className="popover-panel volume-mixer" aria-label="独立音量与预备拍设置">
                    <div className="mixer-row">
                      <label htmlFor="vol-master">主音量</label>
                      <input
                        id="vol-master"
                        aria-label="主音量"
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(settings.masterVolume * 100)}
                        onChange={event => updateSettings({ masterVolume: Number(event.target.value) / 100 })}
                      />
                      <span className="mixer-percent">{settings.masterMuted ? '静音' : `${Math.round(settings.masterVolume * 100)}%`}</span>
                      <button
                        type="button"
                        aria-label="主音量静音"
                        aria-pressed={settings.masterMuted}
                        onClick={() => updateSettings({ masterMuted: !settings.masterMuted })}
                      >
                        {settings.masterMuted ? '取消' : '静音'}
                      </button>
                    </div>

                    <div className="mixer-row">
                      <label htmlFor="vol-piano">钢琴</label>
                      <input
                        id="vol-piano"
                        aria-label="钢琴音量"
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(settings.pianoVolume * 100)}
                        onChange={event => updateSettings({ pianoVolume: Number(event.target.value) / 100 })}
                      />
                      <span className="mixer-percent">{settings.pianoMuted ? '静音' : `${Math.round(settings.pianoVolume * 100)}%`}</span>
                      <button
                        type="button"
                        aria-label="钢琴静音"
                        aria-pressed={settings.pianoMuted}
                        onClick={() => updateSettings({ pianoMuted: !settings.pianoMuted })}
                      >
                        {settings.pianoMuted ? '取消' : '静音'}
                      </button>
                    </div>

                    <div className="mixer-row">
                      <label htmlFor="vol-metronome">节拍器</label>
                      <input
                        id="vol-metronome"
                        aria-label="节拍器音量"
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(settings.metronomeVolume * 100)}
                        onChange={event => updateSettings({ metronomeVolume: Number(event.target.value) / 100 })}
                      />
                      <span className="mixer-percent">{settings.metronomeMuted ? '静音' : `${Math.round(settings.metronomeVolume * 100)}%`}</span>
                      <button
                        type="button"
                        aria-label="节拍器静音"
                        aria-pressed={settings.metronomeMuted}
                        onClick={() => updateSettings({ metronomeMuted: !settings.metronomeMuted })}
                      >
                        {settings.metronomeMuted ? '取消' : '静音'}
                      </button>
                    </div>

                    <label className="mixer-checkbox">
                      <input
                        type="checkbox"
                        checked={settings.countInEnabled}
                        onChange={event => updateSettings({ countInEnabled: event.target.checked })}
                      />
                      按拍号预备拍（{currentTimeSig.numerator}/{currentTimeSig.denominator} · {meterPulse.beatsPerBar} 拍）
                    </label>
                  </div>
                </details>
              </div>

              {lastReport && settings.scoringEnabled && (
                <div className="practice-score-card" role="region" aria-label="本次练习评分报告">
                  <div className="score-card-top">
                    <div className="score-card-main">
                      <span className={`score-grade is-${lastReport.grade.toLowerCase()}`}>
                        {lastReport.grade}
                      </span>
                      <div>
                        <strong>综合得分 {lastReport.totalScore} / 100</strong>
                        <p>
                          {modeLabel(lastReport.mode)} · {handLabel(lastReport.hand)} · {Math.round(lastReport.tempoScale * 100)}% 速度 ·{' '}
                          容差 ±{lastReport.tolerance.perfectMs}/{lastReport.tolerance.goodMs}ms
                          {lastReport.latencyCalibrationMs !== 0
                            ? ` · 校准 ${lastReport.latencyCalibrationMs}ms`
                            : ''}
                        </p>
                      </div>
                    </div>
                    <dl className="score-card-metrics">
                      <div>
                        <dt>音高准确</dt>
                        <dd>{lastReport.pitchAccuracy}%</dd>
                      </div>
                      {lastReport.timingAccuracy !== null && (
                        <div>
                          <dt>起音时机</dt>
                          <dd>{lastReport.timingAccuracy}%</dd>
                        </div>
                      )}
                      <div>
                        <dt>命中 / 总音</dt>
                        <dd>{lastReport.matchedCount} / {lastReport.expectedCount}</dd>
                      </div>
                      <div>
                        <dt>漏音 / 额外音</dt>
                        <dd>{lastReport.missedCount} / {lastReport.extraNoteCount}</dd>
                      </div>
                      <div>
                        <dt>最大连击</dt>
                        <dd>{lastReport.maxCombo}</dd>
                      </div>
                    </dl>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => setLastReport(null)}
                    >
                      收起报告
                    </button>
                  </div>

                  {weakMeasures.length > 0 ? (
                    <div className="weak-measures-panel" aria-label="薄弱小节诊断与循环攻克">
                      <div className="weak-measures-head">
                        <span>
                          <strong>薄弱小节诊断</strong>（按逐音明细定位，一键降速 A/B 循环攻克）
                        </span>
                        {(() => {
                          const worst = weakMeasures[0];
                          const minIdx = Math.min(...weakMeasures.map(item => item.measureIndex));
                          const maxIdx = Math.max(...weakMeasures.map(item => item.measureIndex));
                          const drillStart = maxIdx - minIdx <= 3 ? minIdx : worst.measureIndex;
                          const drillEnd = maxIdx - minIdx <= 3 ? maxIdx : worst.measureIndex;
                          const drillLabel =
                            drillStart === drillEnd
                              ? `第 ${drillStart + 1} 小节`
                              : `第 ${drillStart + 1}–${drillEnd + 1} 小节`;
                          return (
                            <button
                              type="button"
                              className="btn-primary weak-drill-primary"
                              onClick={() => drillMeasureRange(drillStart, drillEnd, view)}
                            >
                              一键 75% 循环攻克（{drillLabel}）
                            </button>
                          );
                        })()}
                      </div>
                      <div className="weak-measure-list">
                        {weakMeasures.map(item => (
                          <div key={item.measureIndex} className="weak-measure-item">
                            <div>
                              <strong>第 {item.measureNumber} 小节</strong>
                              <span>{item.summary}</span>
                            </div>
                            <button
                              type="button"
                              className="btn-secondary"
                              onClick={() => drillMeasureRange(item.measureIndex, item.measureIndex, view)}
                            >
                              循环此小节
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    lastReport.completed && (
                      <p className="weak-measures-perfect">
                        各小节音准与起音时机表现均衡，可尝试提高速度或切换双手模式进阶练习。
                      </p>
                    )
                  )}
                </div>
              )}

              <div className="song-progress">
                <input
                  aria-label="歌曲进度"
                  type="range"
                  min={range.startTick}
                  max={range.endTick}
                  value={clampedTick}
                  onChange={event => seek(Number(event.target.value))}
                />
                <span>{clock(elapsedSeconds)} / {clock(totalSeconds)}</span>
                <details className="control-popover loop-popover">
                  <summary className={loopEnabled ? 'is-active' : undefined}>{loopSummary}</summary>
                  <div className="popover-panel loop-panel" aria-label="A/B 循环设置">
                    <label className="loop-toggle">
                      <input
                        type="checkbox"
                        checked={loopEnabled}
                        onChange={event => toggleLoop(event.target.checked)}
                      />
                      弹奏 A/B 循环
                    </label>
                    <div className="loop-bounds">
                      <label>
                        A 起点
                        <select
                          aria-label="循环起点 A"
                          value={loopStart}
                          onChange={event => {
                            const first = Number(event.target.value);
                            setLoopBounds(first, Math.max(first, loopEnd));
                          }}
                        >
                          {measureIndices.map(index => (
                            <option key={score.measureStarts[index]} value={index}>
                              第 {index + 1} 小节
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        onClick={() => setLoopBounds(measure - 1, Math.max(measure - 1, loopEnd))}
                      >
                        设为当前
                      </button>
                    </div>
                    <div className="loop-bounds">
                      <label>
                        B 终点
                        <select
                          aria-label="循环终点 B"
                          value={loopEnd}
                          onChange={event => setLoopBounds(loopStart, Number(event.target.value))}
                        >
                          {measureIndices.map(index => (
                            <option key={score.measureStarts[index]} value={index} disabled={index < loopStart}>
                              第 {index + 1} 小节
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        onClick={() => setLoopBounds(Math.min(loopStart, measure - 1), measure - 1)}
                      >
                        设为当前
                      </button>
                    </div>
                    <div className="loop-actions">
                      <button
                        type="button"
                        onClick={() => {
                          setLoopEnabled(false);
                          setLoopStart(range.startMeasure - 1);
                          setLoopEnd(range.endMeasure - 1);
                        }}
                      >
                        重置区间
                      </button>
                    </div>
                  </div>
                </details>
              </div>

              <SongNotation
                score={score}
                currentTick={clampedTick}
                activeNoteIds={activeIds}
                keyHint={view.keyHint}
                onSeek={seek}
                mode={settings.notationMode}
                onModeChange={notationMode => updateSettings({ notationMode })}
                measureRange={{ startMeasure: range.startMeasure, endMeasure: range.endMeasure }}
                loopRange={loopEnabled ? { startMeasure: loopStart + 1, endMeasure: loopEnd + 1 } : null}
                activeHand={hand}
                zoom={settings.notationZoom}
                onZoomChange={notationZoom => updateSettings({ notationZoom })}
              />
              <span className="practice-feedback" role="status" data-kind={feedbackKind}>{feedback}</span>
            </>
          );
        }}
      </FreePlay>
    </section>
  );
}
