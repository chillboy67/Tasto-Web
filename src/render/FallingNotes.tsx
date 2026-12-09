import { useLayoutEffect, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';
import type { ScoreModel, ScoreNote } from '@/score';
import type { PianoViewState } from '@/pages/FreePlay';
import type { PracticeHand } from '@/practice';
import { noteLabel } from '@/input';

const pixelsPerBeat = 48;
interface Props extends Pick<PianoViewState, 'keys' | 'keyHint' | 'voices' | 'active'> {
  score: ScoreModel;
  tick: number;
  targets: ScoreNote[];
  hand: PracticeHand;
  bpm: number;
  range?: { startTick: number; endTick: number };
  /** 仅在“等待弹对”的离散跳拍模式下启用步进补间；连续时钟驱动模式直接跟随逐帧位置，避免每帧重复新建动画。 */
  animateStep?: boolean;
}

export function FallingNotes({
  score,
  tick,
  targets,
  hand,
  bpm,
  range,
  keys,
  keyHint,
  voices,
  active,
  animateStep = true,
}: Props) {
  const track = useRef<HTMLDivElement>(null);
  const previousTick = useRef(tick);
  const byId = useMemo(() => new Map(score.notes.map(note => [note.noteId, note])), [score]);
  const lanes = new Map(keys.map(key => [key.midi, key]));
  const blockWidth = Math.max(...keys.map(key => key.width)) * 0.48;
  const pending = new Set(targets.map(note => note.noteId));
  const rangeStart = range?.startTick ?? 0;
  const rangeEnd = range?.endTick ?? score.durationTick;
  const preview = score.notes.filter(note =>
    note.startTick >= rangeStart &&
    note.startTick < rangeEnd &&
    (hand === 'both' || note.hand === hand) &&
    (note.startTick > tick || pending.has(note.noteId)) &&
    note.startTick < tick + score.ppq * 5,
  );
  const beatsToPixels = pixelsPerBeat / score.ppq;

  // 每次推进只动画滚动谱面。实际击中的音块在同一次渲染直接贴到击键线。
  useLayoutEffect(() => {
    const delta = tick - previousTick.current;
    previousTick.current = tick;
    if (!active || !animateStep || delta <= 0 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const beats = Math.min(delta / score.ppq, 4);
    const animation = track.current?.animate([
      { transform: `translateY(${-beats * pixelsPerBeat}px)` }, { transform: 'translateY(0)' },
    ], { duration: beats * 60000 / bpm, easing: 'linear' });
    return () => animation?.cancel();
  }, [tick, bpm, score.ppq, active, animateStep]);

  function laneStyle(midi: number, index: number, count: number): CSSProperties {
    const lane = lanes.get(midi)!;
    // 收窄白键轨道，让相邻半音的落块在黑白键交界处也能并排辨认。
    const width = blockWidth;
    return { left: `${lane.left + (lane.width - width) / 2 + index * width / count}%`, width: `${width / count}%` };
  }
  return <div className="falling-notes" aria-label="与琴键对齐的下落音符">
    {keys.map(key => <div key={key.midi} className="note-lane" style={{ left: `${key.left + key.width / 2}%` }} />)}
    <div className="roll-track" ref={track}>
      {preview.map(note => {
        const peers = preview.filter(other => other.midi === note.midi && other.startTick === note.startTick);
        const hint = keyHint(note.midi, note.hand);
        return <div key={note.noteId} data-note-id={note.noteId} data-midi={note.midi} className={`falling-note ${note.hand}`}
          title={`${noteLabel(note.midi)} · ${hint}`} style={{ ...laneStyle(note.midi, peers.indexOf(note), peers.length),
            bottom: (note.startTick - tick) * beatsToPixels, height: note.durationTick * beatsToPixels }}><span>{hint}</span></div>;
      })}
    </div>
    {voices.map(voice => {
      const note = voice.noteId ? byId.get(voice.noteId) : undefined;
      const peers = voices.filter(other => other.midi === voice.midi);
      return <div key={voice.voiceId} data-voice-id={voice.voiceId} data-note-id={voice.noteId} data-midi={voice.midi}
        className={`falling-note struck ${voice.hand ?? 'unassigned'}`} title={noteLabel(voice.midi)}
        style={{ ...laneStyle(voice.midi, peers.indexOf(voice), peers.length), bottom: 0,
          height: note ? Math.max(2, note.durationTick * beatsToPixels) : 6,
          animationDuration: note ? `${note.durationTick / score.ppq * 60 / bpm}s` : undefined }} />;
    })}
    <div className="strike-line"><span>到线弹下</span></div>
  </div>;
}
