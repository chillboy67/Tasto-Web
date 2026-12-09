import { parseScore, type Hand, type ScoreModel, type ScoreNote, type ScoreRest, type StaffType } from '@/score';
import type { ThemeMood, ThemeMotif } from '@/theme';

const PPQ = 480;
const PITCH_CLASS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function midiOf(spelledPitch: string): number {
  const match = /^([A-G])([#b]?)(-?\d+)$/.exec(spelledPitch);
  if (!match) throw new Error(`无效拼写音高: ${spelledPitch}`);
  const alter = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  return (Number(match[3]) + 1) * 12 + PITCH_CLASS[match[1]] + alter;
}

type VoiceToken =
  | { pitch: string; duration: number; velocity?: number }
  | { rest: true; duration: number };

interface StudySpec {
  id: string;
  title: string;
  mood: ThemeMood;
  motif: ThemeMotif;
  tonic: string;
  mode: 'major' | 'minor';
  numerator: number;
  denominator: number;
  bpm: number;
  clipTitle: string;
  right: VoiceToken[];
  left: VoiceToken[];
}

function buildVoice(
  prefix: string,
  hand: Hand,
  staff: StaffType,
  tokens: VoiceToken[],
): { notes: ScoreNote[]; rests: ScoreRest[]; endTick: number } {
  const notes: ScoreNote[] = [];
  const rests: ScoreRest[] = [];
  let cursor = 0;

  tokens.forEach((token, idx) => {
    const tag = String(idx + 1).padStart(2, '0');
    if ('rest' in token) {
      rests.push({
        restId: `${prefix}-${hand[0]}r-${tag}`,
        startTick: cursor,
        durationTick: token.duration,
        hand,
        voice: 1,
        staff,
      });
    } else {
      notes.push({
        noteId: `${prefix}-${hand[0]}n-${tag}`,
        midi: midiOf(token.pitch),
        spelledPitch: token.pitch,
        startTick: cursor,
        durationTick: token.duration,
        hand,
        voice: 1,
        staff,
        velocity: token.velocity ?? (hand === 'right' ? 78 : 68),
      });
    }
    cursor += token.duration;
  });

  return { notes, rests, endTick: cursor };
}

function buildStudyScore(spec: StudySpec): ScoreModel {
  const barTicks = (PPQ * 4 * spec.numerator) / spec.denominator;
  const right = buildVoice(spec.id, 'right', 'treble', spec.right);
  const left = buildVoice(spec.id, 'left', 'bass', spec.left);
  if (right.endTick !== left.endTick) {
    throw new Error(`练习曲 ${spec.id} 左右手总时长不一致`);
  }
  const measureCount = Math.round(right.endTick / barTicks);
  const measureStarts = Array.from({ length: measureCount }, (_, i) => i * barTicks);
  const notes = [...left.notes, ...right.notes].sort((a, b) => a.startTick - b.startTick || a.midi - b.midi);
  const rests = [...left.rests, ...right.rests].sort((a, b) => a.startTick - b.startTick);

  return parseScore({
    schemaVersion: 1,
    id: spec.id,
    title: spec.title,
    artist: '原创主题练习小品',
    contentStatus: 'published',
    provenanceFile: `songs/${spec.id}.provenance.json`,
    ppq: PPQ,
    durationTick: right.endTick,
    measureStarts,
    keySignatures: [{ tick: 0, tonic: spec.tonic, mode: spec.mode }],
    timeSignatures: [{ tick: 0, numerator: spec.numerator, denominator: spec.denominator }],
    tempoMap: [{ tick: 0, bpm: spec.bpm }],
    style: { mood: spec.mood, motif: spec.motif },
    notes,
    rests,
    pedalEvents: [],
    clips: [
      {
        id: `${spec.id}-opening`,
        sourceScoreId: spec.id,
        title: spec.clipTitle,
        startTick: 0,
        endTick: barTicks * 2,
        startMeasure: 1,
        endMeasure: 2,
      },
    ],
  });
}

const Q = 480; // 四分音符
const H = 960; // 二分音符
const DH = 1440; // 附点二分音符
const W = 1920; // 全音符
const E = 240; // 八分音符
const DQ = 720; // 附点四分音符

/**
 * 五首原创短练习曲，与巴赫 BWV 846（minimal）共同覆盖全部六套曲风主题，
 * 便于切歌自动换主题与固定主题验证，不引入任何未经授权的第三方乐谱。
 */
export const ORIGINAL_THEME_STUDIES: readonly ScoreModel[] = [
  buildStudyScore({
    id: 'study-night-cruise',
    title: '夜航微光',
    mood: 'night',
    motif: 'stars',
    tonic: 'A',
    mode: 'minor',
    numerator: 4,
    denominator: 4,
    bpm: 78,
    clipTitle: '前奏乐句（第 1–2 小节）',
    // Am -> F -> C -> E -> Am 夜间律动（4 小节 4/4）
    right: [
      { pitch: 'E5', duration: Q }, { pitch: 'C5', duration: Q }, { pitch: 'B4', duration: Q }, { pitch: 'A4', duration: Q },
      { pitch: 'C5', duration: H }, { pitch: 'A4', duration: Q }, { pitch: 'G4', duration: Q },
      { pitch: 'G4', duration: Q }, { pitch: 'C5', duration: Q }, { pitch: 'D5', duration: Q }, { pitch: 'E5', duration: Q },
      { pitch: 'B4', duration: H }, { pitch: 'A4', duration: H },
    ],
    left: [
      { pitch: 'A2', duration: Q }, { pitch: 'E3', duration: Q }, { pitch: 'A3', duration: H },
      { pitch: 'F2', duration: Q }, { pitch: 'C3', duration: Q }, { pitch: 'F3', duration: H },
      { pitch: 'C3', duration: Q }, { pitch: 'G3', duration: Q }, { pitch: 'C4', duration: H },
      { pitch: 'E2', duration: H }, { pitch: 'A2', duration: H },
    ],
  }),
  buildStudyScore({
    id: 'study-rain-window',
    title: '窗畔细雨',
    mood: 'rain',
    motif: 'rain',
    tonic: 'D',
    mode: 'minor',
    numerator: 3,
    denominator: 4,
    bpm: 68,
    clipTitle: '雨声主题（第 1–2 小节）',
    // Dm -> Bb -> Gm -> A -> Dm 抒情 3/4（4 小节）
    right: [
      { pitch: 'A4', duration: Q }, { pitch: 'F4', duration: Q }, { pitch: 'D4', duration: Q },
      { pitch: 'Bb4', duration: H }, { pitch: 'A4', duration: Q },
      { pitch: 'G4', duration: Q }, { pitch: 'A4', duration: Q }, { pitch: 'F4', duration: Q },
      { pitch: 'E4', duration: H }, { pitch: 'D4', duration: Q },
    ],
    left: [
      { pitch: 'D3', duration: Q }, { pitch: 'A3', duration: H },
      { pitch: 'Bb2', duration: Q }, { pitch: 'F3', duration: H },
      { pitch: 'G2', duration: Q }, { pitch: 'D3', duration: H },
      { pitch: 'A2', duration: H }, { pitch: 'D3', duration: Q },
    ],
  }),
  buildStudyScore({
    id: 'study-warm-lamp',
    title: '暖灯民谣',
    mood: 'warm',
    motif: 'bokeh',
    tonic: 'G',
    mode: 'major',
    numerator: 4,
    denominator: 4,
    bpm: 84,
    clipTitle: '温暖主旋律（第 1–2 小节）',
    // G -> Em -> C -> D -> G 民谣分解（4 小节 4/4）
    right: [
      { pitch: 'B4', duration: Q }, { pitch: 'D5', duration: Q }, { pitch: 'G5', duration: Q }, { pitch: 'F#5', duration: Q },
      { pitch: 'E5', duration: H }, { pitch: 'D5', duration: Q }, { pitch: 'B4', duration: Q },
      { pitch: 'C5', duration: Q }, { pitch: 'E5', duration: Q }, { pitch: 'D5', duration: Q }, { pitch: 'B4', duration: Q },
      { pitch: 'A4', duration: H }, { pitch: 'G4', duration: H },
    ],
    left: [
      { pitch: 'G2', duration: Q }, { pitch: 'D3', duration: Q }, { pitch: 'G3', duration: H },
      { pitch: 'E2', duration: Q }, { pitch: 'B2', duration: Q }, { pitch: 'E3', duration: H },
      { pitch: 'C3', duration: Q }, { pitch: 'G3', duration: Q }, { pitch: 'D3', duration: H },
      { pitch: 'D3', duration: H }, { pitch: 'G2', duration: H },
    ],
  }),
  buildStudyScore({
    id: 'study-forest-breeze',
    title: '林间微风',
    mood: 'forest',
    motif: 'bokeh',
    tonic: 'F',
    mode: 'major',
    numerator: 6,
    denominator: 8,
    bpm: 92,
    clipTitle: '轻盈摇曳（第 1–2 小节）',
    // F 大调 6/8（每小节 1440 tick = 2 个附点四分）
    right: [
      { pitch: 'A4', duration: E }, { pitch: 'C5', duration: E }, { pitch: 'F5', duration: E },
      { pitch: 'E5', duration: E }, { pitch: 'D5', duration: E }, { pitch: 'C5', duration: E },
      { pitch: 'D5', duration: DQ }, { pitch: 'Bb4', duration: DQ },
      { pitch: 'C5', duration: E }, { pitch: 'A4', duration: E }, { pitch: 'G4', duration: E },
      { pitch: 'A4', duration: E }, { pitch: 'Bb4', duration: E }, { pitch: 'G4', duration: E },
      { pitch: 'F4', duration: DH },
    ],
    left: [
      { pitch: 'F3', duration: DQ }, { pitch: 'C3', duration: DQ },
      { pitch: 'Bb2', duration: DQ }, { pitch: 'F3', duration: DQ },
      { pitch: 'C3', duration: DQ }, { pitch: 'C3', duration: DQ },
      { pitch: 'F2', duration: DH },
    ],
  }),
  buildStudyScore({
    id: 'study-dawn-horizon',
    title: '晨曦渐明',
    mood: 'dawn',
    motif: 'horizon',
    tonic: 'D',
    mode: 'major',
    numerator: 4,
    denominator: 4,
    bpm: 80,
    clipTitle: '渐强乐句（第 1–2 小节）',
    // D -> Bm -> G -> A -> D 上行渐明（4 小节 4/4）
    right: [
      { pitch: 'F#4', duration: Q }, { pitch: 'A4', duration: Q }, { pitch: 'D5', duration: H },
      { pitch: 'C#5', duration: Q }, { pitch: 'B4', duration: Q }, { pitch: 'A4', duration: H },
      { pitch: 'B4', duration: Q }, { pitch: 'D5', duration: Q }, { pitch: 'E5', duration: Q }, { pitch: 'F#5', duration: Q },
      { pitch: 'E5', duration: H }, { pitch: 'D5', duration: H },
    ],
    left: [
      { pitch: 'D3', duration: H }, { pitch: 'A3', duration: H },
      { pitch: 'B2', duration: H }, { pitch: 'F#3', duration: H },
      { pitch: 'G2', duration: H }, { pitch: 'A2', duration: H },
      { pitch: 'D3', duration: W },
    ],
  }),
];
