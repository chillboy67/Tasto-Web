import type {
  Hand,
  KeySignatureEvent,
  ScoreModel,
  ScoreNote,
  ScoreRest,
  StaffType,
  TimeSignatureEvent,
} from '../score/structure';

export type NotationMode = 'numbered' | 'staff';

export interface NotationSegment {
  id: string;
  startTick: number;
  durationTick: number;
  duration: string;
  dots: number;
  underlines: number;
  prolongDashes: number;
  jianpuDots: number;
  notes: ScoreNote[];
  rest?: ScoreRest;
  hand: Hand;
  staff: StaffType;
  voice: number;
  laneKey: string;
}

export interface NotationLane {
  key: string;
  staff: StaffType;
  hand: Hand;
  voice: number;
  segments: NotationSegment[];
}

export interface MeasureNotation {
  measureIndex: number;
  measureNumber: number;
  startTick: number;
  endTick: number;
  durationTick: number;
  fullBarTick: number;
  isPartial: boolean;
  keySignature: KeySignatureEvent;
  vexKeySignature: string;
  jianpuKeyLabel: string;
  timeSignature: TimeSignatureEvent;
  keyChanged: boolean;
  timeChanged: boolean;
  segments: NotationSegment[];
  lanes: NotationLane[];
}

export interface NotationPage {
  pageIndex: number;
  pageNumber: number;
  totalPages: number;
  measures: MeasureNotation[];
}

export interface NumberedPitchInfo {
  degree: number;
  accidental: string;
  digit: string;
  octave: number;
}

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
type PitchLetter = (typeof LETTERS)[number];

const LETTER_SEMITONES: Record<PitchLetter, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const MAJOR_SCALE_INTERVALS = [0, 2, 4, 5, 7, 9, 11] as const;

const DEFAULT_KEY: KeySignatureEvent = { tick: 0, tonic: 'C', mode: 'major' };

const scoreNotationCache = new WeakMap<ScoreModel, MeasureNotation[]>();

export function atTick<T extends { tick: number }>(events: T[], tick: number): T {
  return events.reduce(
    (current, event) => (event.tick <= tick && event.tick >= current.tick ? event : current),
    events[0],
  );
}

export function currentMeasure(score: ScoreModel, tick: number): number {
  return score.measureStarts.reduce((index, start, candidate) => (start <= tick ? candidate : index), 0);
}

function parseAlter(accidental: string): number {
  if (accidental === '#') return 1;
  if (accidental === '##') return 2;
  if (accidental === 'b') return -1;
  if (accidental === 'bb') return -2;
  return 0;
}

function alterToAscii(alter: number): string {
  if (alter === 1) return '#';
  if (alter === 2) return '##';
  if (alter === -1) return 'b';
  if (alter === -2) return 'bb';
  return '';
}

function prettyAccidental(text: string): string {
  return text.replaceAll('##', '𝄪').replaceAll('bb', '𝄫').replaceAll('#', '♯').replaceAll('b', '♭');
}

function relativeMajorTonic(key: KeySignatureEvent): { letter: PitchLetter; alter: number; tonic: string } {
  const letter = key.tonic[0] as PitchLetter;
  const alter = parseAlter(key.tonic.slice(1));
  if (key.mode === 'major') {
    return { letter, alter, tonic: key.tonic };
  }
  const letterIndex = LETTERS.indexOf(letter);
  const relLetter = LETTERS[(letterIndex + 2) % 7];
  const minorPc = (LETTER_SEMITONES[letter] + alter + 12) % 12;
  const relPc = (minorPc + 3) % 12;
  const relAlter = ((relPc - LETTER_SEMITONES[relLetter] + 18) % 12) - 6;
  return { letter: relLetter, alter: relAlter, tonic: `${relLetter}${alterToAscii(relAlter)}` };
}

function keyDiatonicAlters(relMajor: { letter: PitchLetter; alter: number }): Record<PitchLetter, number> {
  const tonicIndex = LETTERS.indexOf(relMajor.letter);
  const tonicPc = (LETTER_SEMITONES[relMajor.letter] + relMajor.alter + 12) % 12;
  const alters = {} as Record<PitchLetter, number>;
  for (let step = 0; step < 7; step++) {
    const letter = LETTERS[(tonicIndex + step) % 7];
    const targetPc = (tonicPc + MAJOR_SCALE_INTERVALS[step]) % 12;
    const alter = ((targetPc - LETTER_SEMITONES[letter] + 18) % 12) - 6;
    alters[letter] = alter;
  }
  return alters;
}

export function vexKeySignatureFor(key: KeySignatureEvent): string {
  return key.tonic + (key.mode === 'minor' ? 'm' : '');
}

export function keySignatureAt(score: ScoreModel, tick: number): string {
  return vexKeySignatureFor(atTick(score.keySignatures, tick));
}

export function jianpuKeyLabelFor(key: KeySignatureEvent): string {
  const rel = relativeMajorTonic(key);
  const base = `1=${prettyAccidental(rel.tonic)}4`;
  if (key.mode === 'minor') {
    return `${base} (${prettyAccidental(key.tonic)}m)`;
  }
  return base;
}

export function formatKeyDisplay(key: KeySignatureEvent): string {
  return `${prettyAccidental(key.tonic)}${key.mode === 'minor' ? ' 小调' : ' 大调'}`;
}

export function numberedPitch(
  note: Pick<ScoreNote, 'spelledPitch'>,
  key: KeySignatureEvent = DEFAULT_KEY,
  forceNatural = false,
): NumberedPitchInfo {
  const match = /^([A-G])(#{1,2}|b{1,2})?([0-8])$/.exec(note.spelledPitch);
  if (!match) {
    throw new Error(`无法解析拼写音高：${note.spelledPitch}`);
  }
  const letter = match[1] as PitchLetter;
  const noteAlter = parseAlter(match[2] ?? '');
  const pitchOctave = Number(match[3]);

  const relMajor = relativeMajorTonic(key);
  const alters = keyDiatonicAlters(relMajor);
  const tonicLetterIndex = LETTERS.indexOf(relMajor.letter);
  const noteLetterIndex = LETTERS.indexOf(letter);
  const degree = ((noteLetterIndex - tonicLetterIndex + 7) % 7) + 1;

  const diatonicIndex = pitchOctave * 7 + noteLetterIndex;
  const referenceIndex = 4 * 7 + tonicLetterIndex;
  const octave = Math.floor((diatonicIndex - referenceIndex) / 7);

  const diff = noteAlter - alters[letter];
  let accidental = '';
  if (diff === 1) accidental = '♯';
  else if (diff === -1) accidental = '♭';
  else if (diff === 2) accidental = '𝄪';
  else if (diff === -2) accidental = '𝄫';
  else if (diff > 2) accidental = '♯'.repeat(diff);
  else if (diff < -2) accidental = '♭'.repeat(-diff);
  else if (forceNatural) accidental = '♮';

  return {
    degree,
    accidental,
    digit: `${accidental}${degree}`,
    octave,
  };
}

export function computeJianpuRhythm(duration: string, dots: number): {
  underlines: number;
  prolongDashes: number;
  jianpuDots: number;
  restCount: number;
} {
  const denom = Number(duration);
  const underlines = denom > 4 ? Math.round(Math.log2(denom / 4)) : 0;
  if (denom <= 2) {
    const quarterUnits = (4 / denom) * (2 - 1 / 2 ** dots);
    const wholeQuarters = Math.floor(quarterUnits);
    const prolongDashes = Math.max(0, wholeQuarters - 1);
    const jianpuDots = quarterUnits > wholeQuarters ? 1 : 0;
    return { underlines: 0, prolongDashes, jianpuDots, restCount: wholeQuarters };
  }
  return { underlines, prolongDashes: 0, jianpuDots: dots, restCount: 1 };
}

function laneOrder(a: NotationLane, b: NotationLane): number {
  if (a.staff !== b.staff) return a.staff === 'treble' ? -1 : 1;
  if (a.hand !== b.hand) return a.hand === 'right' ? -1 : 1;
  return a.voice - b.voice;
}

// 延音片段只用于记谱，各片段始终引用原来的实际起音。
export function measureNotation(score: ScoreModel, measure: number): NotationSegment[] {
  const start = score.measureStarts[measure];
  const end = score.measureStarts[measure + 1] ?? score.durationTick;
  const segments: NotationSegment[] = [];
  const rhythms = [1, 2, 4, 8, 16, 32, 64]
    .flatMap(denominator =>
      [0, 1, 2].map(dots => ({
        duration: String(denominator),
        dots,
        ticks: ((score.ppq * 4) / denominator) * (2 - 1 / 2 ** dots),
      })),
    )
    .sort((a, b) => b.ticks - a.ticks);

  const split = (event: ScoreNote | ScoreRest) => {
    const eventEnd = event.startTick + event.durationTick;
    if (event.startTick >= end || eventEnd <= start) return;
    const boundaries = [
      Math.max(start, event.startTick),
      ...('noteId' in event ? (event.tieOffsetsTick ?? []) : [])
        .map(offset => event.startTick + offset)
        .filter(tick => tick > start && tick < end),
      Math.min(end, eventEnd),
    ].sort((a, b) => a - b);

    const laneKey = `${event.staff}:${event.hand}:${event.voice}`;
    for (let i = 0; i < boundaries.length - 1; i++) {
      let cursor = boundaries[i];
      while (cursor < boundaries[i + 1]) {
        const rhythm = rhythms.find(value => value.ticks <= boundaries[i + 1] - cursor);
        if (!rhythm) throw new Error(`无法记谱的时值：${boundaries[i + 1] - cursor} tick`);
        const note = 'noteId' in event ? event : undefined;
        const chord =
          note &&
          segments.find(
            segment =>
              segment.startTick === cursor &&
              segment.durationTick === rhythm.ticks &&
              segment.laneKey === laneKey &&
              !segment.rest &&
              (note.chordId === undefined || segment.notes[0]?.chordId === note.chordId),
          );
        if (chord) {
          chord.notes.push(note);
        } else {
          const metrics = computeJianpuRhythm(rhythm.duration, rhythm.dots);
          segments.push({
            id: `${laneKey}@${cursor}:${rhythm.ticks}:${'restId' in event ? event.restId : event.noteId}`,
            startTick: cursor,
            durationTick: rhythm.ticks,
            duration: rhythm.duration,
            dots: rhythm.dots,
            underlines: metrics.underlines,
            prolongDashes: metrics.prolongDashes,
            jianpuDots: metrics.jianpuDots,
            notes: note ? [note] : [],
            rest: 'restId' in event ? event : undefined,
            hand: event.hand,
            staff: event.staff,
            voice: event.voice,
            laneKey,
          });
        }
        cursor += rhythm.ticks;
      }
    }
  };

  score.notes.forEach(split);
  score.rests.forEach(split);

  segments.forEach(segment => {
    segment.notes.sort((a, b) => a.midi - b.midi || a.noteId.localeCompare(b.noteId));
  });

  return segments.sort((a, b) => a.startTick - b.startTick || a.laneKey.localeCompare(b.laneKey));
}

export function buildScoreNotation(score: ScoreModel): MeasureNotation[] {
  const cached = scoreNotationCache.get(score);
  if (cached) return cached;

  const measures: MeasureNotation[] = score.measureStarts.map((startTick, measureIndex) => {
    const endTick = score.measureStarts[measureIndex + 1] ?? score.durationTick;
    const durationTick = endTick - startTick;
    const keySignature = atTick(score.keySignatures, startTick);
    const timeSignature = atTick(score.timeSignatures, startTick);
    const prevKey = measureIndex > 0 ? atTick(score.keySignatures, score.measureStarts[measureIndex - 1]) : null;
    const prevTime = measureIndex > 0 ? atTick(score.timeSignatures, score.measureStarts[measureIndex - 1]) : null;
    const fullBarTick = (score.ppq * 4 * timeSignature.numerator) / timeSignature.denominator;
    const segments = measureNotation(score, measureIndex);

    const laneMap = new Map<string, NotationLane>();
    for (const segment of segments) {
      let lane = laneMap.get(segment.laneKey);
      if (!lane) {
        lane = {
          key: segment.laneKey,
          staff: segment.staff,
          hand: segment.hand,
          voice: segment.voice,
          segments: [],
        };
        laneMap.set(segment.laneKey, lane);
      }
      lane.segments.push(segment);
    }
    const lanes = [...laneMap.values()].sort(laneOrder);

    return {
      measureIndex,
      measureNumber: measureIndex + 1,
      startTick,
      endTick,
      durationTick,
      fullBarTick,
      isPartial: durationTick < fullBarTick,
      keySignature,
      vexKeySignature: vexKeySignatureFor(keySignature),
      jianpuKeyLabel: jianpuKeyLabelFor(keySignature),
      timeSignature,
      keyChanged:
        prevKey !== null && (prevKey.tonic !== keySignature.tonic || prevKey.mode !== keySignature.mode),
      timeChanged:
        prevTime !== null &&
        (prevTime.numerator !== timeSignature.numerator || prevTime.denominator !== timeSignature.denominator),
      segments,
      lanes,
    };
  });

  scoreNotationCache.set(score, measures);
  return measures;
}

export function paginateMeasures(measures: MeasureNotation[], measuresPerPage = 2): NotationPage[] {
  const perPage = Math.max(1, Math.floor(measuresPerPage));
  const totalPages = Math.max(1, Math.ceil(measures.length / perPage));
  const pages: NotationPage[] = [];
  for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
    pages.push({
      pageIndex,
      pageNumber: pageIndex + 1,
      totalPages,
      measures: measures.slice(pageIndex * perPage, (pageIndex + 1) * perPage),
    });
  }
  return pages;
}

export function pageIndexForMeasure(measureIndex: number, measuresPerPage = 2): number {
  return Math.floor(Math.max(0, measureIndex) / Math.max(1, Math.floor(measuresPerPage)));
}

/** 提取小节内实际记谱的所有音符与休止摘要，用于核验简谱与五线谱同源一致。 */
export function notationContentSignature(measures: MeasureNotation[]): {
  noteIds: string[];
  restIds: string[];
  segmentCount: number;
} {
  const noteIds = new Set<string>();
  const restIds = new Set<string>();
  let segmentCount = 0;
  for (const measure of measures) {
    for (const segment of measure.segments) {
      segmentCount++;
      for (const note of segment.notes) noteIds.add(note.noteId);
      if (segment.rest) restIds.add(segment.rest.restId);
    }
  }
  return {
    noteIds: [...noteIds].sort(),
    restIds: [...restIds].sort(),
    segmentCount,
  };
}
