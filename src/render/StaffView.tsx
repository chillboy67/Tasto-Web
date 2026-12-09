import { memo, useEffect, useRef, useState } from 'react';
import {
  Accidental,
  BarlineType,
  Beam,
  Dot,
  Formatter,
  Renderer,
  Stave,
  StaveConnector,
  StaveNote,
  StaveTie,
  Voice,
  VoiceMode,
} from 'vexflow/bravura';
import type { Hand, ScoreModel } from '../score/structure';
import type { MeasureNotation, NotationPage, NotationSegment } from './notationModel';

export interface StaffViewProps {
  score: ScoreModel;
  page: NotationPage;
  activeMeasure: number;
  activeNoteIds: string[];
  keyHint: (midi: number, hand?: Hand) => string;
  onSeek: (tick: number) => void;
  zoom?: number;
  loopRange?: { startMeasure: number; endMeasure: number } | null;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const SCALE = 0.6;
const LOGICAL_HEIGHT = 256;
const TREBLE_Y = 28;
const BASS_Y = 138;
const LEFT_MARGIN = 22;
const RIGHT_MARGIN = 18;
const FIRST_MEASURE_WIDTH = 980;
const OTHER_MEASURE_WIDTH = 860;
const CHANGE_EXTRA_WIDTH = 90;

interface RenderedTieEntry {
  segment: NotationSegment;
  note: StaveNote;
  index: number;
}

function measureWidthFor(measure: MeasureNotation, pageIdx: number): number {
  if (pageIdx === 0) return FIRST_MEASURE_WIDTH;
  const extra = (measure.keyChanged ? CHANGE_EXTRA_WIDTH : 0) + (measure.timeChanged ? CHANGE_EXTRA_WIDTH : 0);
  return OTHER_MEASURE_WIDTH + extra;
}

function createSvgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
}

function applyHighlights(
  host: HTMLElement,
  activeMeasureNumber: number,
  activeNoteIds: string[],
  loopRange: { startMeasure: number; endMeasure: number } | null,
) {
  const activeSet = new Set(activeNoteIds);
  host.querySelectorAll<SVGElement | HTMLElement>('[data-measure]').forEach(el => {
    const measureNo = Number(el.dataset.measure);
    const isCurrent = measureNo === activeMeasureNumber;
    const isInLoop = !!loopRange && measureNo >= loopRange.startMeasure && measureNo <= loopRange.endMeasure;
    el.classList.toggle('is-current-measure', isCurrent);
    el.classList.toggle('is-in-loop', isInLoop);
    el.setAttribute('data-current-measure', isCurrent ? 'true' : 'false');
    if (isInLoop) el.setAttribute('data-in-loop', 'true');
    else el.removeAttribute('data-in-loop');
  });
  host.querySelectorAll<SVGElement | HTMLElement>('[data-note-id]').forEach(el => {
    const isActive = activeSet.has(el.dataset.noteId ?? '');
    el.classList.toggle('is-active', isActive);
    el.setAttribute('aria-current', isActive ? 'true' : 'false');
  });
}

export const StaffView = memo(function StaffView({
  score,
  page,
  activeMeasure,
  activeNoteIds,
  keyHint,
  onSeek,
  zoom = 1,
  loopRange = null,
}: StaffViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const logicalSize = useRef({ width: 0, height: LOGICAL_HEIGHT });
  const callbacks = useRef({ keyHint, onSeek });
  const [renderVersion, setRenderVersion] = useState(0);

  useEffect(() => {
    callbacks.current = { keyHint, onSeek };
  }, [keyHint, onSeek]);

  // 仅当曲谱或当前页改变时执行 VexFlow 排版，播放步进或同页切小节不重排。
  useEffect(() => {
    let cancelled = false;
    const draw = () => {
      if (cancelled || !container.current) return;
      const host = container.current;
      host.replaceChildren();

      const widths = page.measures.map((measure, idx) => measureWidthFor(measure, idx));
      const totalLogicalWidth = LEFT_MARGIN + widths.reduce((sum, w) => sum + w, 0) + RIGHT_MARGIN;
      logicalSize.current = { width: totalLogicalWidth, height: LOGICAL_HEIGHT };
      const renderer = new Renderer(host, Renderer.Backends.SVG);
      renderer.resize(Math.ceil(totalLogicalWidth * SCALE), Math.ceil(LOGICAL_HEIGHT * SCALE));
      const context = renderer.getContext();
      context.setFillStyle('currentColor');
      context.setStrokeStyle('currentColor');
      context.scale(SCALE, SCALE);

      const renderedTies = new Map<string, RenderedTieEntry[]>();
      const measureBoxes: { measure: MeasureNotation; x: number; width: number }[] = [];

      let cursorX = LEFT_MARGIN;
      page.measures.forEach((measure, pageIdx) => {
        const width = widths[pageIdx];
        const x = cursorX;
        cursorX += width;
        measureBoxes.push({ measure, x, width });

        const isLastScoreMeasure = measure.measureIndex === score.measureStarts.length - 1;
        const showClef = pageIdx === 0;
        const showKey = pageIdx === 0 || measure.keyChanged;
        const showTime = (page.pageIndex === 0 && pageIdx === 0) || measure.timeChanged;

        const staves = (['treble', 'bass'] as const).map((clef, row) => {
          const stave = new Stave(x, row === 0 ? TREBLE_Y : BASS_Y, width);
          if (showClef) stave.addClef(clef);
          if (showKey) stave.addKeySignature(measure.vexKeySignature);
          if (showTime) {
            stave.addTimeSignature(`${measure.timeSignature.numerator}/${measure.timeSignature.denominator}`);
          }
          if (isLastScoreMeasure) {
            stave.setEndBarType(BarlineType.END);
          }
          stave.setContext(context).draw();
          return stave;
        });

        // 谱号、调号和拍号之后，对齐上下谱表的音符起点。
        const noteStart = Math.max(staves[0].getNoteStartX(), staves[1].getNoteStartX());
        staves.forEach(stave => stave.setNoteStartX(noteStart));

        if (pageIdx === 0) {
          new StaveConnector(staves[0], staves[1]).setType(StaveConnector.type.BRACE).setContext(context).draw();
          new StaveConnector(staves[0], staves[1]).setType(StaveConnector.type.SINGLE_LEFT).setContext(context).draw();
        }
        new StaveConnector(staves[0], staves[1])
          .setType(isLastScoreMeasure ? StaveConnector.type.BOLD_DOUBLE_RIGHT : StaveConnector.type.SINGLE_RIGHT)
          .setContext(context)
          .draw();

        const allVoices: Voice[] = [];
        const byStaff: Voice[][] = [];
        const drawn: { note: StaveNote; segment: NotationSegment; measure: MeasureNotation }[] = [];

        staves.forEach((stave, row) => {
          const clef = row === 0 ? 'treble' : 'bass';
          const staffLanes = measure.lanes.filter(lane => lane.staff === clef);
          const voices = staffLanes.map((lane, laneIdx) => {
            const voice = new Voice({
              numBeats: measure.timeSignature.numerator,
              beatValue: measure.timeSignature.denominator,
            });
            if (measure.isPartial) {
              voice.setMode(VoiceMode.SOFT);
            }

            const tickables = lane.segments.map(segment => {
              const keys = segment.notes.length
                ? segment.notes.map(item => `${item.spelledPitch.slice(0, -1).toLowerCase()}/${item.spelledPitch.at(-1)}`)
                : [row === 0 ? 'b/4' : 'd/3'];
              const note = new StaveNote({
                clef,
                keys,
                duration: segment.duration + (segment.rest ? 'r' : ''),
                dots: segment.dots,
                stemDirection: staffLanes.length > 1 ? (laneIdx === 0 ? 1 : -1) : undefined,
                autoStem: staffLanes.length === 1,
              });
              for (let dot = 0; dot < segment.dots; dot++) {
                Dot.buildAndAttach([note]);
              }
              drawn.push({ note, segment, measure });
              segment.notes.forEach((source, index) => {
                const entries = renderedTies.get(source.noteId) ?? [];
                entries.push({ segment, note, index });
                renderedTies.set(source.noteId, entries);
              });
              return note;
            });

            voice.addTickables(tickables).setStave(stave);
            return voice;
          });

          if (voices.length > 0) {
            Accidental.applyAccidentals(voices, measure.vexKeySignature);
          }
          byStaff.push(voices);
          allVoices.push(...voices);
        });

        if (allVoices.length > 0) {
          const formatter = new Formatter();
          byStaff.forEach(voices => {
            if (voices.length > 0) formatter.joinVoices(voices);
          });
          const formatWidth = Math.max(80, width - (noteStart - x) - 36);
          formatter.format(allVoices, formatWidth);

          const beams = allVoices.flatMap(voice =>
            Beam.generateBeams(
              voice.getTickables().filter((tickable): tickable is StaveNote => tickable instanceof StaveNote),
              { maintainStemDirections: true },
            ),
          );
          allVoices.forEach(voice => voice.draw(context));
          beams.forEach(beam => beam.setContext(context).draw());
        }

        drawn.forEach(({ note, segment }) => {
          if (segment.rest) {
            const restEl = note.getSVGElement();
            if (restEl) {
              restEl.setAttribute('data-rest-id', segment.rest.restId);
              restEl.setAttribute('data-measure-ref', String(measure.measureNumber));
            }
            return;
          }
          segment.notes.forEach((source, index) => {
            const head = note.noteHeads[index]?.getSVGElement();
            if (!head) return;
            head.setAttribute('data-note-id', source.noteId);
            head.setAttribute('data-start-tick', String(source.startTick));
            head.setAttribute('data-segment-tick', String(segment.startTick));
            head.setAttribute('data-measure-ref', String(measure.measureNumber));
            head.setAttribute('tabindex', '0');
            head.setAttribute('role', 'button');
            head.setAttribute(
              'aria-label',
              `${source.spelledPitch}，电脑键 ${callbacks.current.keyHint(source.midi, source.hand) || '未映射'}，定位原起音`,
            );
            const seek = (event?: Event) => {
              event?.stopPropagation();
              callbacks.current.onSeek(source.startTick);
            };
            head.addEventListener('click', seek);
            head.addEventListener('keydown', event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                seek(event);
              }
            });
          });
        });
      });

      // 绘制同页连音/延音线，以及跨页入线/出线。
      renderedTies.forEach(entries => {
        const source = entries[0].segment.notes[entries[0].index];
        entries.forEach((entry, i) => {
          const previous = entries[i - 1];
          if (previous) {
            new StaveTie({
              firstNote: previous.note,
              lastNote: entry.note,
              firstIndexes: [previous.index],
              lastIndexes: [entry.index],
            })
              .setContext(context)
              .draw();
          } else if (entry.segment.startTick > source.startTick) {
            new StaveTie({
              lastNote: entry.note,
              firstIndexes: [entry.index],
              lastIndexes: [entry.index],
            })
              .setContext(context)
              .draw();
          }
        });
        const last = entries.at(-1);
        if (last && last.segment.startTick + last.segment.durationTick < source.startTick + source.durationTick) {
          new StaveTie({
            firstNote: last.note,
            firstIndexes: [last.index],
            lastIndexes: [last.index],
          })
            .setContext(context)
            .draw();
        }
      });

      // 在谱线下方插入可高亮、可点击定位的小节背景层与小节号标签。
      const svg = host.querySelector('svg');
      if (svg) {
        // VexFlow 5 的 context.scale 已通过 SVG viewBox 缩放坐标系，不再重复缩放。
        if (!svg.hasAttribute('viewBox')) {
          svg.setAttribute('viewBox', `0 0 ${totalLogicalWidth} ${LOGICAL_HEIGHT}`);
        }
        const layer = createSvgElement('g', { class: 'staff-measure-layer' });
        measureBoxes.forEach(({ measure, x, width }) => {
          const group = createSvgElement('g', {
            class: 'staff-measure-box',
            'data-measure': measure.measureNumber,
            'data-current-measure': 'false',
          });
          const bg = createSvgElement('rect', {
            class: 'staff-measure-bg',
            x,
            y: 4,
            width,
            height: LOGICAL_HEIGHT - 8,
            rx: 8,
          });
          const accent = createSvgElement('rect', {
            class: 'staff-measure-accent',
            x,
            y: 4,
            width,
            height: 4,
            rx: 2,
          });
          const label = createSvgElement('text', {
            class: 'staff-measure-number',
            x: x + 12,
            y: 25,
            role: 'button',
            tabindex: '0',
            'aria-label': `跳至第 ${measure.measureNumber} 小节`,
          });
          label.textContent = `第 ${measure.measureNumber} 小节`;

          const seekMeasure = () => callbacks.current.onSeek(measure.startTick);
          bg.addEventListener('click', seekMeasure);
          label.addEventListener('click', seekMeasure);
          label.addEventListener('keydown', event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              seekMeasure();
            }
          });

          group.append(bg, accent, label);
          layer.append(group);
        });
        svg.prepend(layer);
      }

      setRenderVersion(version => version + 1);
      host.dispatchEvent(new Event('notation-ready', { bubbles: true }));
    };

    // Bravura 和 Academico 字体内嵌在本地 vexflow/bravura 入口中。
    if (typeof document !== 'undefined' && 'fonts' in document) {
      void Promise.all([document.fonts.load('16px Bravura'), document.fonts.load('12px Academico')])
        .then(() => document.fonts.ready)
        .then(draw);
    } else {
      draw();
    }
    return () => {
      cancelled = true;
    };
  }, [score, page]);

  // 缩放只调整 SVG 输出尺寸（利用 viewBox 保持矢量清晰），不重排 VexFlow。
  useEffect(() => {
    const svg = container.current?.querySelector('svg');
    if (!svg || !logicalSize.current.width) return;
    svg.setAttribute('width', String(Math.ceil(logicalSize.current.width * SCALE * zoom)));
    svg.setAttribute('height', String(Math.ceil(logicalSize.current.height * SCALE * zoom)));
  }, [zoom, renderVersion]);

  // 播放步进或切换当前小节时只更新高亮类，不触发 VexFlow 重排。
  useEffect(() => {
    const host = container.current;
    if (!host) return;
    applyHighlights(host, activeMeasure + 1, activeNoteIds, loopRange);
  }, [activeMeasure, activeNoteIds, loopRange, renderVersion]);

  return (
    <div className="song-notation-staff-wrap" data-page={page.pageNumber}>
      <div className="song-notation-staff" ref={container} aria-label="高低音大谱表" />
      <div className="song-notation-hints">
        {page.measures.map((measure, idx) => {
          const isCurrent = measure.measureIndex === activeMeasure;
          const uniqueHints = Array.from(
            new Set(
              measure.segments.flatMap(segment =>
                segment.notes.map(note => `${note.spelledPitch}=${keyHint(note.midi, note.hand) || '未映射'}`),
              ),
            ),
          );
          return (
            <span
              key={measure.measureIndex}
              className={isCurrent ? 'is-current-measure' : undefined}
              data-measure-hint={measure.measureNumber}
              style={{ width: `${Math.round(measureWidthFor(measure, idx) * SCALE * zoom)}px` }}
            >
              第 {measure.measureNumber} 小节 · {uniqueHints.join('　')}
            </span>
          );
        })}
      </div>
    </div>
  );
});
