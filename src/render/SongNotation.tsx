import { useMemo, useState, type CSSProperties } from 'react';
import type { Hand, ScoreModel } from '../score/structure';
import type { PracticeHand } from '../practice';
import {
  atTick,
  buildScoreNotation,
  currentMeasure,
  formatKeyDisplay,
  jianpuKeyLabelFor,
  pageIndexForMeasure,
  paginateMeasures,
  type NotationMode,
} from './notationModel';
import { NumberedScore } from './NumberedScore';
import { StaffView } from './StaffView';
import './SongNotation.css';

const NOTATION_MODE_KEY = 'piano.notation-mode.v1';
const NOTATION_ZOOM_KEY = 'piano.notation-zoom.v1';

export const NOTATION_ZOOM_STEPS = [0.75, 0.85, 1, 1.15, 1.3, 1.5] as const;
export const MIN_NOTATION_ZOOM = NOTATION_ZOOM_STEPS[0];
export const MAX_NOTATION_ZOOM = NOTATION_ZOOM_STEPS[NOTATION_ZOOM_STEPS.length - 1];

export interface MeasureRange {
  startMeasure: number;
  endMeasure: number;
}

export interface SongNotationProps {
  score: ScoreModel;
  currentTick: number;
  activeNoteIds: string[];
  keyHint: (midi: number, hand?: Hand) => string;
  onSeek: (tick: number) => void;
  mode?: NotationMode;
  defaultMode?: NotationMode;
  onModeChange?: (mode: NotationMode) => void;
  zoom?: number;
  defaultZoom?: number;
  onZoomChange?: (zoom: number) => void;
  measuresPerPage?: number;
  measureRange?: MeasureRange;
  loopRange?: MeasureRange | null;
  activeHand?: PracticeHand;
}

function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.round(Math.min(MAX_NOTATION_ZOOM, Math.max(MIN_NOTATION_ZOOM, value)) * 100) / 100;
}

function readSavedMode(fallback: NotationMode): NotationMode {
  if (typeof window === 'undefined') return fallback;
  try {
    const saved = window.localStorage.getItem(NOTATION_MODE_KEY);
    if (saved === 'numbered' || saved === 'staff') return saved;
  } catch {
    /* 隐私模式或存储不可用时回退默认谱面。 */
  }
  return fallback;
}

function readSavedZoom(fallback: number): number {
  if (typeof window === 'undefined') return clampZoom(fallback);
  try {
    const saved = Number(window.localStorage.getItem(NOTATION_ZOOM_KEY));
    if (Number.isFinite(saved) && saved >= MIN_NOTATION_ZOOM && saved <= MAX_NOTATION_ZOOM) {
      return clampZoom(saved);
    }
  } catch {
    /* 隐私模式或存储不可用时回退默认缩放。 */
  }
  return clampZoom(fallback);
}

export function SongNotation({
  score,
  currentTick,
  activeNoteIds,
  keyHint,
  onSeek,
  mode: controlledMode,
  defaultMode,
  onModeChange,
  zoom: controlledZoom,
  defaultZoom = 1,
  onZoomChange,
  measuresPerPage = 2,
  measureRange,
  loopRange = null,
  activeHand = 'both',
}: SongNotationProps) {
  const [uncontrolledMode, setUncontrolledMode] = useState<NotationMode>(() =>
    defaultMode ?? readSavedMode('numbered'),
  );
  const [uncontrolledZoom, setUncontrolledZoom] = useState<number>(() =>
    readSavedZoom(defaultZoom),
  );
  const mode = controlledMode ?? uncontrolledMode;
  const zoom = clampZoom(controlledZoom ?? uncontrolledZoom);

  // 全曲谱面模型按 score 引用缓存；片段直接切片复用，不复制音符。
  const allMeasures = useMemo(() => buildScoreNotation(score), [score]);
  const startIdx = measureRange ? Math.max(0, Math.min(allMeasures.length - 1, measureRange.startMeasure - 1)) : 0;
  const endIdx = measureRange
    ? Math.max(startIdx, Math.min(allMeasures.length - 1, measureRange.endMeasure - 1))
    : allMeasures.length - 1;
  const isClipRange = startIdx > 0 || endIdx < allMeasures.length - 1;

  const visibleMeasures = useMemo(
    () => allMeasures.slice(startIdx, endIdx + 1),
    [allMeasures, startIdx, endIdx],
  );
  const pages = useMemo(
    () => paginateMeasures(visibleMeasures, measuresPerPage),
    [visibleMeasures, measuresPerPage],
  );

  const rawMeasure = currentMeasure(score, currentTick);
  const activeMeasure = Math.max(startIdx, Math.min(endIdx, rawMeasure));
  const activePage = pageIndexForMeasure(activeMeasure - startIdx, measuresPerPage);

  // 允许翻页预览而不改变播放位置；当播放进入新页或切换范围时自动跟随当前页。
  const [manualPage, setManualPage] = useState<{ scope: string; anchor: number; page: number } | null>(null);
  const scopeKey = `${startIdx}-${endIdx}`;
  const viewedPage =
    manualPage && manualPage.scope === scopeKey && manualPage.anchor === activePage
      ? Math.max(0, Math.min(pages.length - 1, manualPage.page))
      : activePage;
  const page = pages[viewedPage] ?? pages[0];

  const selectMode = (next: NotationMode) => {
    if (next === mode) return;
    if (controlledMode === undefined) {
      setUncontrolledMode(next);
      try {
        window.localStorage.setItem(NOTATION_MODE_KEY, next);
      } catch {
        /* 仅在本次会话生效。 */
      }
    }
    onModeChange?.(next);
  };

  const applyZoom = (next: number) => {
    const clamped = clampZoom(next);
    if (clamped === zoom) return;
    if (controlledZoom === undefined) {
      setUncontrolledZoom(clamped);
      try {
        window.localStorage.setItem(NOTATION_ZOOM_KEY, String(clamped));
      } catch {
        /* 仅在本次会话生效。 */
      }
    }
    onZoomChange?.(clamped);
  };

  const stepZoom = (direction: -1 | 1) => {
    if (direction > 0) {
      const next = NOTATION_ZOOM_STEPS.find(step => step > zoom + 0.001) ?? MAX_NOTATION_ZOOM;
      applyZoom(next);
    } else {
      const next = [...NOTATION_ZOOM_STEPS].reverse().find(step => step < zoom - 0.001) ?? MIN_NOTATION_ZOOM;
      applyZoom(next);
    }
  };

  const goPage = (targetPage: number) => {
    const clamped = Math.max(0, Math.min(pages.length - 1, targetPage));
    setManualPage(clamped === activePage ? null : { scope: scopeKey, anchor: activePage, page: clamped });
  };

  const clampedTick = Math.max(
    visibleMeasures[0]?.startTick ?? 0,
    Math.min(visibleMeasures.at(-1)?.endTick ?? score.durationTick, currentTick),
  );
  const currentKey = atTick(score.keySignatures, clampedTick);
  const currentTime = atTick(score.timeSignatures, clampedTick);
  const zoomPercent = Math.round(zoom * 100);

  return (
    <section
      className="song-notation"
      data-notation-mode={mode}
      data-notation-zoom={zoom}
      data-current-measure={activeMeasure + 1}
      data-current-page={page.pageNumber}
      style={{ '--notation-zoom': zoom } as CSSProperties}
      aria-label="歌曲谱面"
    >
      <div className="song-notation-toolbar">
        <strong>{jianpuKeyLabelFor(currentKey)}</strong>
        <span>
          {formatKeyDisplay(currentKey)} · {currentTime.numerator}/{currentTime.denominator}
        </span>

        <div className="song-notation-mode-switch" role="group" aria-label="谱面切换">
          <button
            type="button"
            aria-pressed={mode === 'numbered'}
            aria-label={mode === 'numbered' ? '当前：简谱' : '一键切换至简谱'}
            title={mode === 'numbered' ? '当前为简谱视图' : '切换至简谱（保持当前播放位置）'}
            onClick={() => selectMode('numbered')}
          >
            简谱
          </button>
          <button
            type="button"
            aria-pressed={mode === 'staff'}
            aria-label={mode === 'staff' ? '当前：五线谱' : '一键切换至五线谱'}
            title={mode === 'staff' ? '当前为五线谱视图' : '切换至五线谱（保持当前播放位置）'}
            onClick={() => selectMode('staff')}
          >
            五线谱
          </button>
        </div>

        <div className="song-notation-zoom" role="group" aria-label="谱面缩放">
          <button
            type="button"
            aria-label="缩小谱面"
            disabled={zoom <= MIN_NOTATION_ZOOM}
            onClick={() => stepZoom(-1)}
          >
            −
          </button>
          <button
            type="button"
            className="song-notation-zoom-value"
            aria-label={`谱面缩放 ${zoomPercent}%，点击重置为 100%`}
            title="点击重置谱面缩放为 100%"
            onClick={() => applyZoom(1)}
          >
            {zoomPercent}%
          </button>
          <button
            type="button"
            aria-label="放大谱面"
            disabled={zoom >= MAX_NOTATION_ZOOM}
            onClick={() => stepZoom(1)}
          >
            +
          </button>
        </div>

        <span className="song-notation-position">
          {isClipRange
            ? `第 ${activeMeasure + 1} 小节（${startIdx + 1}–${endIdx + 1}） · 第 ${page.pageNumber} / ${page.totalPages} 页`
            : `第 ${activeMeasure + 1} / ${allMeasures.length} 小节 · 第 ${page.pageNumber} / ${page.totalPages} 页`}
        </span>

        {viewedPage !== activePage && (
          <button
            type="button"
            className="song-notation-follow"
            onClick={() => setManualPage(null)}
            title="回到当前演奏所在页"
          >
            回到当前小节
          </button>
        )}

        <button type="button" disabled={viewedPage <= 0} onClick={() => goPage(viewedPage - 1)}>
          上一页
        </button>
        <button type="button" disabled={viewedPage >= pages.length - 1} onClick={() => goPage(viewedPage + 1)}>
          下一页
        </button>
      </div>

      <div className="song-notation-scroll">
        {mode === 'numbered' ? (
          <NumberedScore
            score={score}
            page={page}
            activeMeasure={activeMeasure}
            activeNoteIds={activeNoteIds}
            keyHint={keyHint}
            onSeek={onSeek}
            loopRange={loopRange}
            activeHand={activeHand}
          />
        ) : (
          <StaffView
            score={score}
            page={page}
            activeMeasure={activeMeasure}
            activeNoteIds={activeNoteIds}
            keyHint={keyHint}
            onSeek={onSeek}
            zoom={zoom}
            loopRange={loopRange}
          />
        )}
      </div>
    </section>
  );
}
