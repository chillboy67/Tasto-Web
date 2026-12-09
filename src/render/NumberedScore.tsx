import { memo } from 'react';
import type { Hand, ScoreModel } from '../score/structure';
import type { PracticeHand } from '../practice';
import {
  computeJianpuRhythm,
  numberedPitch,
  type MeasureNotation,
  type NotationPage,
} from './notationModel';

export interface NumberedScoreProps {
  score: ScoreModel;
  page: NotationPage;
  activeMeasure: number;
  activeNoteIds: string[];
  keyHint: (midi: number, hand?: Hand) => string;
  onSeek: (tick: number) => void;
  loopRange?: { startMeasure: number; endMeasure: number } | null;
  activeHand?: PracticeHand;
}

function renderOctaveDots(count: number, position: 'high' | 'low') {
  if (count <= 0) return <span className={`jianpu-octave jianpu-octave-${position} is-empty`} aria-hidden="true" />;
  return (
    <span className={`jianpu-octave jianpu-octave-${position}`} aria-hidden="true">
      {Array.from({ length: count }, (_, idx) => (
        <i key={idx} className="jianpu-dot-mark">•</i>
      ))}
    </span>
  );
}

function renderUnderlines(count: number) {
  if (count <= 0) return null;
  return (
    <span className="jianpu-underlines" data-underlines={count} aria-hidden="true">
      {Array.from({ length: count }, (_, idx) => (
        <i key={idx} className="jianpu-underline" />
      ))}
    </span>
  );
}

function resolveMeasureAccidentals(measure: MeasureNotation): Map<string, boolean> {
  // 记录同一谱表、同一音名与八度在本小节内是否已发生变音，用于后续同小节还原提示 ♮。
  const altered = new Map<string, string>();
  const forceNatural = new Map<string, boolean>();
  for (const segment of measure.segments) {
    for (const note of segment.notes) {
      const pitch = numberedPitch(note, measure.keySignature);
      const slot = `${segment.staff}:${note.spelledPitch[0]}${note.spelledPitch.at(-1)}`;
      const previous = altered.get(slot);
      if (pitch.accidental) {
        altered.set(slot, pitch.accidental);
      } else if (previous) {
        forceNatural.set(`${segment.id}:${note.noteId}`, true);
        altered.delete(slot);
      }
    }
  }
  return forceNatural;
}

export const NumberedScore = memo(function NumberedScore({
  score,
  page,
  activeMeasure,
  activeNoteIds,
  keyHint,
  onSeek,
  loopRange = null,
  activeHand = 'both',
}: NumberedScoreProps) {
  const activeSet = new Set(activeNoteIds);

  return (
    <div className="song-notation-numbered" data-page={page.pageNumber} aria-label="简谱视图">
      {page.measures.map(measure => {
        const isCurrent = measure.measureIndex === activeMeasure;
        const isInLoop = !!loopRange &&
          measure.measureNumber >= loopRange.startMeasure &&
          measure.measureNumber <= loopRange.endMeasure;
        const naturalMarks = resolveMeasureAccidentals(measure);
        const span = Math.max(1, measure.durationTick);

        return (
          <div
            className={`song-notation-bar${isCurrent ? ' is-current-measure' : ''}${isInLoop ? ' is-in-loop' : ''}`}
            key={measure.measureIndex}
            data-measure={measure.measureNumber}
            data-current-measure={isCurrent ? 'true' : 'false'}
            data-in-loop={isInLoop ? 'true' : undefined}
          >
            <div className="song-notation-bar-header">
              <button
                type="button"
                className="song-notation-bar-title"
                onClick={() => onSeek(measure.startTick)}
                title={`跳至第 ${measure.measureNumber} 小节`}
              >
                第 {measure.measureNumber} 小节
              </button>
              {(measure.keyChanged || measure.timeChanged || measure.isPartial) && (
                <span className="song-notation-bar-meta">
                  {measure.keyChanged ? `${measure.jianpuKeyLabel} ` : ''}
                  {measure.timeChanged ? `${measure.timeSignature.numerator}/${measure.timeSignature.denominator} ` : ''}
                  {measure.isPartial ? '不完整小节' : ''}
                </span>
              )}
            </div>

            {measure.lanes.map(lane => {
              const mutedHand = activeHand !== 'both' && lane.hand !== activeHand;
              return (
              <div
                className={`song-notation-lane is-${lane.hand}${mutedHand ? ' is-muted-hand' : ''}`}
                key={lane.key}
                data-staff={lane.staff}
                data-hand={lane.hand}
                data-voice={lane.voice}
              >
                <span className={`song-notation-hand is-${lane.hand}`}>
                  {lane.hand === 'right' ? '右' : '左'}
                  {lane.voice}
                </span>

                <div className="song-notation-events">
                  {lane.segments.map(segment => {
                    const beats = Number((segment.durationTick / score.ppq).toFixed(3));
                    const leftPct = ((segment.startTick - measure.startTick) / span) * 100;
                    const widthPct = (segment.durationTick / span) * 100;
                    const rhythm = computeJianpuRhythm(segment.duration, segment.dots);

                    if (segment.rest) {
                      const restLabel = `休止 ${beats} 拍`;
                      const restDigits = Array.from({ length: rhythm.restCount }, () => '0').join(' ');
                      return (
                        <div
                          className="song-notation-event"
                          key={segment.id}
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        >
                          <span
                            className="song-notation-rest"
                            data-rest-id={segment.rest.restId}
                            data-duration={segment.duration}
                            data-underlines={segment.underlines}
                            data-dots={segment.dots}
                            title={restLabel}
                            aria-label={restLabel}
                          >
                            <span className="jianpu-rest-body">
                              <span className="jianpu-digit-row">
                                <span className="jianpu-digit">{restDigits}</span>
                                {segment.jianpuDots > 0 && (
                                  <span className="jianpu-dot">{'·'.repeat(segment.jianpuDots)}</span>
                                )}
                              </span>
                              {renderUnderlines(segment.underlines)}
                            </span>
                            <small>{beats}拍</small>
                          </span>
                        </div>
                      );
                    }

                    // 简谱和弦从高音到低音纵向排列。
                    const stackedNotes = [...segment.notes].reverse();
                    const isChord = stackedNotes.length > 1;

                    return (
                      <div
                        className="song-notation-event"
                        key={segment.id}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      >
                        <div
                          className={`song-notation-chord${isChord ? ' is-chord' : ''}`}
                          data-chord={isChord ? 'true' : 'false'}
                          data-chord-size={stackedNotes.length}
                        >
                          {stackedNotes.map((note, noteIndex) => {
                            const needsNatural = naturalMarks.get(`${segment.id}:${note.noteId}`) ?? false;
                            const pitch = numberedPitch(note, measure.keySignature, needsNatural);
                            const continuation = segment.startTick > note.startTick;
                            const active = activeSet.has(note.noteId);
                            const hint = keyHint(note.midi, note.hand);
                            const showRhythmLines = !isChord || noteIndex === stackedNotes.length - 1;

                            return (
                              <button
                                type="button"
                                className={`song-notation-note${active ? ' is-active' : ''}${continuation ? ' is-continuation' : ''}`}
                                key={note.noteId}
                                data-note-id={note.noteId}
                                data-start-tick={note.startTick}
                                data-segment-tick={segment.startTick}
                                data-duration={segment.duration}
                                data-underlines={segment.underlines}
                                data-dots={segment.dots}
                                data-octave={pitch.octave}
                                data-accidental={pitch.accidental}
                                aria-current={active ? 'true' : 'false'}
                                onClick={() => onSeek(note.startTick)}
                                aria-label={`${note.spelledPitch}，简谱 ${pitch.digit}，${beats}拍${continuation ? '，延音不重弹' : ''}，电脑键 ${hint || '未映射'}`}
                                title={`${note.spelledPitch} · ${pitch.digit} · ${beats}拍${continuation ? ' · 延音不重弹' : ''}`}
                              >
                                <span className="song-notation-pitch">
                                  {renderOctaveDots(Math.max(0, pitch.octave), 'high')}
                                  <span className="jianpu-digit-row">
                                    {continuation && <span className="jianpu-tie">⌒</span>}
                                    {pitch.accidental && <span className="jianpu-accidental">{pitch.accidental}</span>}
                                    <span className="jianpu-digit">{pitch.degree}</span>
                                    {segment.jianpuDots > 0 && (
                                      <span className="jianpu-dot">{'·'.repeat(segment.jianpuDots)}</span>
                                    )}
                                    {segment.prolongDashes > 0 && (
                                      <span className="jianpu-dash">{' −'.repeat(segment.prolongDashes)}</span>
                                    )}
                                  </span>
                                  {showRhythmLines && renderUnderlines(segment.underlines)}
                                  {renderOctaveDots(Math.max(0, -pitch.octave), 'low')}
                                </span>
                                <kbd>{continuation ? '续' : hint || '—'}</kbd>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
});
