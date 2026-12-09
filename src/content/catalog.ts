import { ScoreTimeline } from '@/audio/timeline';
import { noteLabel } from '@/input';
import { formatKeyDisplay, jianpuKeyLabelFor } from '@/render/notationModel';
import type { ContentStatus, ScoreModel } from '@/score';
import { THEME_PRESETS, type ThemeMood } from '@/theme';
import { clipToPracticeRange, getRangeNotes } from './clips';

export const FULL_SCORE_INCLUDED_LABEL = '完整谱已收录' as const;

export type SongCategory =
  | 'classical'
  | 'mandopop'
  | 'jpop_acg'
  | 'western_pop'
  | 'imported';

export type SongCategoryId = 'all' | SongCategory;

export const SONG_CATEGORIES: readonly { id: SongCategoryId; label: string }[] = [
  { id: 'all', label: '全部曲目' },
  { id: 'classical', label: '古典与纯音乐' },
  { id: 'mandopop', label: '华语流行' },
  { id: 'jpop_acg', label: '日韩与 ACG' },
  { id: 'western_pop', label: '欧美流行' },
  { id: 'imported', label: '本地导入' },
] as const;

export const CATEGORY_LABELS: Record<SongCategory, string> = {
  classical: '古典与纯音乐',
  mandopop: '华语流行',
  jpop_acg: '日韩与 ACG',
  western_pop: '欧美流行',
  imported: '本地导入',
};

export type SongDifficulty = 'beginner' | 'intermediate' | 'advanced';
export type SongDifficultyFilter = 'all' | SongDifficulty;

export const DIFFICULTY_OPTIONS: readonly { id: SongDifficultyFilter; label: string }[] = [
  { id: 'all', label: '全部难度' },
  { id: 'beginner', label: '入门' },
  { id: 'intermediate', label: '进阶' },
  { id: 'advanced', label: '挑战' },
] as const;

export const DIFFICULTY_LABELS: Record<SongDifficulty, string> = {
  beginner: '入门',
  intermediate: '进阶',
  advanced: '挑战',
};

/** 电脑键盘左右手分区容量上限（对应 HAND_CODES.left / right）。 */
const LEFT_HAND_KEY_LIMIT = 21;
const RIGHT_HAND_KEY_LIMIT = 26;

export function assessSongPlayability(params: {
  totalMeasures: number;
  durationSeconds: number;
  noteCount: number;
  leftUnique: number;
  rightUnique: number;
}): {
  difficulty: SongDifficulty;
  difficultyLabel: string;
  keyboardFullCoverage: boolean;
} {
  const keyboardFullCoverage =
    params.leftUnique <= LEFT_HAND_KEY_LIMIT && params.rightUnique <= RIGHT_HAND_KEY_LIMIT;
  const nps = params.noteCount / Math.max(1, params.durationSeconds);

  let difficulty: SongDifficulty;
  if (!keyboardFullCoverage || nps > 7 || params.totalMeasures > 110) {
    difficulty = 'advanced';
  } else if (
    (nps <= 4.3 && params.leftUnique + params.rightUnique <= 34) ||
    (params.totalMeasures <= 12 && nps <= 6.2)
  ) {
    difficulty = 'beginner';
  } else {
    difficulty = 'intermediate';
  }

  return {
    difficulty,
    difficultyLabel: DIFFICULTY_LABELS[difficulty],
    keyboardFullCoverage,
  };
}

export interface ContentStatusDisplay {
  status: ContentStatus;
  label: string;
  shortLabel: string;
  description: string;
  canShowFullScoreBadge: boolean;
  isVerified: boolean;
  tone: 'verified' | 'review' | 'candidate';
}

export function isVerifiedContentStatus(status: ContentStatus): boolean {
  return status === 'verified' || status === 'published';
}

/**
 * 严格准入门槛：仅当内容状态通过最终验证（verified / published）且确实具备完整谱时，
 * 才允许展示“完整谱已收录”。
 */
export function canDisplayFullScoreIncluded(
  status: ContentStatus,
  hasFullScore: boolean,
): boolean {
  return isVerifiedContentStatus(status) && hasFullScore;
}

export function getContentStatusDisplay(
  status: ContentStatus,
  hasFullScore: boolean,
): ContentStatusDisplay {
  if (canDisplayFullScoreIncluded(status, hasFullScore)) {
    return {
      status,
      label: FULL_SCORE_INCLUDED_LABEL,
      shortLabel: FULL_SCORE_INCLUDED_LABEL,
      description: '完整曲谱已收录，可查看简谱 / 五线谱并跟练。',
      canShowFullScoreBadge: true,
      isVerified: true,
      tone: 'verified',
    };
  }

  if (isVerifiedContentStatus(status) && !hasFullScore) {
    return {
      status,
      label: '仅收录片段',
      shortLabel: '仅片段',
      description: '当前仅收录片段，暂未收录完整曲谱。',
      canShowFullScoreBadge: false,
      isVerified: true,
      tone: 'review',
    };
  }

  switch (status) {
    case 'score_verified':
      return {
        status,
        label: '可跟练',
        shortLabel: '可跟练',
        description: '谱面已逐音校验，支持简谱 / 五线谱查看、试弹与跟练。',
        canShowFullScoreBadge: false,
        isVerified: false,
        tone: 'review',
      };
    case 'rights_verified':
      return {
        status,
        label: '待制谱',
        shortLabel: '待制谱',
        description: '暂未收录可跟练谱面。',
        canShowFullScoreBadge: false,
        isVerified: false,
        tone: 'candidate',
      };
    case 'sourced':
      return {
        status,
        label: '待整理',
        shortLabel: '待整理',
        description: '暂未收录可跟练谱面。',
        canShowFullScoreBadge: false,
        isVerified: false,
        tone: 'candidate',
      };
    case 'candidate':
    default:
      return {
        status: 'candidate',
        label: '暂未收录',
        shortLabel: '待收录',
        description: '暂未收录可跟练谱面。',
        canShowFullScoreBadge: false,
        isVerified: false,
        tone: 'candidate',
      };
  }
}

export interface LibraryClipSummary {
  id: string;
  title: string;
  shortLabel: string;
  startMeasure: number;
  endMeasure: number;
  measureCount: number;
  startTick: number;
  endTick: number;
  startSeconds: number;
  endSeconds: number;
  noteCount: number;
}

export interface VerificationStepStatus {
  label: string;
  passed: boolean;
  detail: string;
}

export interface LibrarySongEntry {
  id: string;
  title: string;
  originalTitle?: string;
  artist: string;
  category: SongCategory;
  categoryLabel: string;
  heatTag: string;
  snapshotNote: string;
  mood: ThemeMood;
  contentStatus: ContentStatus;
  hasFullScore: boolean;
  playable: boolean;
  score?: ScoreModel;
  scoreFile?: string;
  /** 云端清单提供：谱面内容 SHA-256。 */
  sha256?: string;
  /** 云端清单提供：谱面文件字节数。 */
  bytes?: number;
  keyDisplay: string;
  timeSignatureDisplay: string;
  bpm: number | null;
  bpmDisplay: string;
  scoreVersion: string;
  totalMeasures: number | null;
  durationSeconds: number | null;
  pitchRangeDisplay: string | null;
  noteCount: number | null;
  difficulty: SongDifficulty;
  difficultyLabel: string;
  keyboardFullCoverage: boolean;
  clips: readonly LibraryClipSummary[];
  creditLine: string;
  provenanceNote: string;
  provenanceFile?: string;
  acceptanceRecordFile?: string;
  isImported?: boolean;
  importWarnings?: readonly string[];
  verificationChecklist: readonly VerificationStepStatus[];
  searchText: string;
}

export function formatDurationClock(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export interface PlayableSongMeta {
  score: ScoreModel;
  originalTitle?: string;
  category: SongCategory;
  heatTag: string;
  snapshotNote: string;
  scoreVersion: string;
  creditLine: string;
  provenanceNote: string;
  provenanceFile?: string;
  acceptanceRecordFile?: string;
  isImported?: boolean;
  importWarnings?: readonly string[];
  verificationChecklist: readonly VerificationStepStatus[];
}

export function buildPlayableLibraryEntry(meta: PlayableSongMeta): LibrarySongEntry {
  const { score } = meta;
  const timeline = new ScoreTimeline(score);
  const firstKey = score.keySignatures[0];
  const firstMeter = score.timeSignatures[0];
  const firstTempo = score.tempoMap[0];

  const keyDisplay = `${formatKeyDisplay(firstKey)}（${jianpuKeyLabelFor(firstKey)}）`;
  const timeSignatureDisplay = `${firstMeter.numerator}/${firstMeter.denominator}`;
  const bpm = Math.round(firstTempo.bpm);
  const bpmDisplay = `♩ = ${bpm} BPM`;
  const durationSeconds = timeline.secondsAt(score.durationTick);

  const midis = score.notes.map(note => note.midi);
  const lowMidi = Math.min(...midis);
  const highMidi = Math.max(...midis);
  const pitchRangeDisplay = `${noteLabel(lowMidi)}–${noteLabel(highMidi)}`;
  const leftUnique = new Set(score.notes.filter(note => note.hand === 'left').map(note => note.midi)).size;
  const rightUnique = new Set(score.notes.filter(note => note.hand === 'right').map(note => note.midi)).size;
  const playability = assessSongPlayability({
    totalMeasures: score.measureStarts.length,
    durationSeconds,
    noteCount: score.notes.length,
    leftUnique,
    rightUnique,
  });

  const clips: LibraryClipSummary[] = score.clips.map(clip => {
    const range = clipToPracticeRange(score, clip);
    const notes = getRangeNotes(score, range);
    return {
      id: clip.id,
      title: clip.title,
      shortLabel: range.shortLabel,
      startMeasure: range.startMeasure,
      endMeasure: range.endMeasure,
      measureCount: range.measureCount,
      startTick: range.startTick,
      endTick: range.endTick,
      startSeconds: timeline.secondsAt(range.startTick),
      endSeconds: timeline.secondsAt(range.endTick),
      noteCount: notes.length,
    };
  });

  const moodLabel = THEME_PRESETS[score.style.mood].label;
  const categoryLabel = CATEGORY_LABELS[meta.category];
  const statusDisplay = getContentStatusDisplay(score.contentStatus, true);

  const searchText = [
    score.title,
    meta.originalTitle ?? '',
    score.artist,
    categoryLabel,
    meta.heatTag,
    keyDisplay,
    timeSignatureDisplay,
    `${bpm} bpm`,
    meta.scoreVersion,
    moodLabel,
    score.style.mood,
    statusDisplay.label,
    playability.difficultyLabel,
    playability.keyboardFullCoverage ? '键盘全覆盖' : '宽音域',
    ...clips.map(clip => clip.title),
  ]
    .join(' ')
    .toLowerCase();

  return {
    id: score.id,
    title: score.title,
    originalTitle: meta.originalTitle,
    artist: score.artist,
    category: meta.category,
    categoryLabel,
    heatTag: meta.heatTag,
    snapshotNote: meta.snapshotNote,
    mood: score.style.mood,
    contentStatus: score.contentStatus,
    hasFullScore: true,
    playable: true,
    score,
    keyDisplay,
    timeSignatureDisplay,
    bpm,
    bpmDisplay,
    scoreVersion: meta.scoreVersion,
    totalMeasures: score.measureStarts.length,
    durationSeconds,
    pitchRangeDisplay,
    noteCount: score.notes.length,
    difficulty: playability.difficulty,
    difficultyLabel: playability.difficultyLabel,
    keyboardFullCoverage: playability.keyboardFullCoverage,
    clips,
    creditLine: meta.creditLine,
    provenanceNote: meta.provenanceNote,
    provenanceFile: meta.provenanceFile ?? score.provenanceFile,
    acceptanceRecordFile: meta.acceptanceRecordFile,
    isImported: meta.isImported,
    importWarnings: meta.importWarnings,
    verificationChecklist: meta.verificationChecklist,
    searchText,
  };
}

export interface ImportedLibraryInput {
  score: ScoreModel;
  fileName: string;
  format: 'midi' | 'musicxml';
  importedAt: string;
  warnings: readonly string[];
}

export function buildImportedLibraryEntry(item: ImportedLibraryInput): LibrarySongEntry {
  const entry = buildPlayableLibraryEntry({
    score: item.score,
    category: 'imported',
    heatTag: item.format === 'midi' ? '本地 MIDI 导入' : '本地 MusicXML 导入',
    snapshotNote: `本机离线导入自 ${item.fileName}（仅保存在本机，不上传或公开分享）。`,
    scoreVersion: `${item.format === 'midi' ? 'MIDI' : 'MusicXML'} 本地导入 · ${item.score.measureStarts.length} 小节`,
    creditLine: `用户本地导入文件：${item.fileName}（导入时间 ${item.importedAt.slice(0, 16).replace('T', ' ')}）`,
    provenanceNote: `本地导入文件（${item.fileName}），推导结果需由用户自行核对。`,
    provenanceFile: item.score.provenanceFile,
    isImported: true,
    importWarnings: item.warnings,
    verificationChecklist: [
      { label: '本机隐私隔离', passed: true, detail: '仅在本机离线解析并保存在本机，不上传服务器' },
      { label: '规范 ScoreModel 校验', passed: true, detail: `已通过 Schema v1 校验（${item.score.notes.length} 音符，${item.score.measureStarts.length} 小节）` },
      { label: '推导信息人工复核', passed: item.warnings.length === 0, detail: item.warnings.length > 0 ? `有 ${item.warnings.length} 条导入推导提示待复核` : '无额外推导警告' },
    ],
  });
  return {
    ...entry,
    hasFullScore: false,
  };
}

interface CandidateSeed {
  id: string;
  title: string;
  originalTitle?: string;
  artist: string;
  category: SongCategory;
  heatTag: string;
  snapshotNote: string;
  mood: ThemeMood;
  contentStatus: 'candidate' | 'sourced' | 'rights_verified';
  scoreVersion: string;
  provenanceNote: string;
}

export interface LazyPlayableInput {
  id: string;
  title: string;
  originalTitle?: string;
  artist: string;
  category: SongCategory;
  heatTag: string;
  snapshotNote: string;
  mood: ThemeMood;
  contentStatus: ContentStatus;
  hasFullScore: boolean;
  keySignature: { tick: number; tonic: string; mode: 'major' | 'minor' };
  timeSignature: { tick: number; numerator: number; denominator: number };
  bpm: number;
  scoreVersion: string;
  totalMeasures: number;
  durationSeconds: number;
  pitchRangeDisplay: string;
  noteCount: number;
  clips: readonly LibraryClipSummary[];
  scoreFile: string;
  provenanceFile: string;
  acceptanceRecordFile: string;
  creditLine: string;
  provenanceNote: string;
  leftUnique: number;
  rightUnique: number;
  sha256?: string;
  bytes?: number;
}

export function buildLazyPlayableLibraryEntry(seed: LazyPlayableInput): LibrarySongEntry {
  const keyDisplay = `${formatKeyDisplay(seed.keySignature)}（${jianpuKeyLabelFor(seed.keySignature)}）`;
  const timeSignatureDisplay = `${seed.timeSignature.numerator}/${seed.timeSignature.denominator}`;
  const bpmDisplay = `♩ = ${Math.round(seed.bpm)} BPM`;
  const moodLabel = THEME_PRESETS[seed.mood].label;
  const categoryLabel = CATEGORY_LABELS[seed.category];
  const statusDisplay = getContentStatusDisplay(seed.contentStatus, seed.hasFullScore);
  const playability = assessSongPlayability({
    totalMeasures: seed.totalMeasures,
    durationSeconds: seed.durationSeconds,
    noteCount: seed.noteCount,
    leftUnique: seed.leftUnique,
    rightUnique: seed.rightUnique,
  });

  const searchText = [
    seed.title,
    seed.originalTitle ?? '',
    seed.artist,
    categoryLabel,
    seed.heatTag,
    keyDisplay,
    timeSignatureDisplay,
    `${Math.round(seed.bpm)} bpm`,
    seed.scoreVersion,
    moodLabel,
    seed.mood,
    statusDisplay.label,
    playability.difficultyLabel,
    playability.keyboardFullCoverage ? '键盘全覆盖' : '宽音域',
    ...seed.clips.map(clip => clip.title),
  ]
    .join(' ')
    .toLowerCase();

  return {
    id: seed.id,
    title: seed.title,
    originalTitle: seed.originalTitle,
    artist: seed.artist,
    category: seed.category,
    categoryLabel,
    heatTag: seed.heatTag,
    snapshotNote: seed.snapshotNote,
    mood: seed.mood,
    contentStatus: seed.contentStatus,
    hasFullScore: seed.hasFullScore,
    playable: true,
    scoreFile: seed.scoreFile,
    sha256: seed.sha256,
    bytes: seed.bytes,
    keyDisplay,
    timeSignatureDisplay,
    bpm: Math.round(seed.bpm),
    bpmDisplay,
    scoreVersion: seed.scoreVersion,
    totalMeasures: seed.totalMeasures,
    durationSeconds: seed.durationSeconds,
    pitchRangeDisplay: seed.pitchRangeDisplay,
    noteCount: seed.noteCount,
    difficulty: playability.difficulty,
    difficultyLabel: playability.difficultyLabel,
    keyboardFullCoverage: playability.keyboardFullCoverage,
    clips: seed.clips,
    creditLine: seed.creditLine,
    provenanceNote: seed.provenanceNote,
    provenanceFile: seed.provenanceFile,
    acceptanceRecordFile: seed.acceptanceRecordFile,
    verificationChecklist: [
      { label: '谱源登记与来源留痕', passed: true, detail: seed.creditLine },
      { label: '规范 ScoreModel 编码与 Schema 校验', passed: true, detail: `${seed.totalMeasures} 小节 · ${seed.noteCount} 音符通过严格校验` },
      { label: '双谱解析、片段边界与键位核对', passed: true, detail: `左手 ${seed.leftUnique} 音 / 右手 ${seed.rightUnique} 音，${seed.clips.length} 个同源片段` },
      { label: '人工试听与最终发布验收', passed: false, detail: '待人工主动试听验收后方可升级为 published' },
    ],
    searchText,
  };
}

const CANDIDATE_SEEDS: readonly CandidateSeed[] = [];

export function buildCandidateLibraryEntries(): LibrarySongEntry[] {
  return CANDIDATE_SEEDS.map(seed => {
    const categoryLabel = CATEGORY_LABELS[seed.category];
    const moodLabel = THEME_PRESETS[seed.mood].label;
    const statusDisplay = getContentStatusDisplay(seed.contentStatus, false);

    const searchText = [
      seed.title,
      seed.originalTitle ?? '',
      seed.artist,
      categoryLabel,
      seed.heatTag,
      seed.scoreVersion,
      moodLabel,
      seed.mood,
      statusDisplay.label,
    ]
      .join(' ')
      .toLowerCase();

    return {
      id: seed.id,
      title: seed.title,
      originalTitle: seed.originalTitle,
      artist: seed.artist,
      category: seed.category,
      categoryLabel,
      heatTag: seed.heatTag,
      snapshotNote: seed.snapshotNote,
      mood: seed.mood,
      contentStatus: seed.contentStatus,
      hasFullScore: false,
      playable: false,
      keyDisplay: '待核验',
      timeSignatureDisplay: '待核验',
      bpm: null,
      bpmDisplay: '待核验',
      scoreVersion: seed.scoreVersion,
      totalMeasures: null,
      durationSeconds: null,
      pitchRangeDisplay: null,
      noteCount: null,
      difficulty: 'intermediate',
      difficultyLabel: DIFFICULTY_LABELS.intermediate,
      keyboardFullCoverage: true,
      clips: [],
      creditLine: seed.provenanceNote,
      provenanceNote: seed.provenanceNote,
      verificationChecklist: [
        {
          label: '版权与谱源授权核验',
          passed: seed.contentStatus === 'rights_verified',
          detail: seed.contentStatus === 'sourced' ? '已记录古典公版线索，尚未核清编订版许可' : '尚未取得可分发授权谱源',
        },
        {
          label: '规范 ScoreModel 编码',
          passed: false,
          detail: '尚未生成经过 Schema 校验的规范谱面',
        },
        {
          label: '逐小节音高、时值与手部核对',
          passed: false,
          detail: '待编码后执行逐音核对',
        },
        {
          label: '人工试听与最终准入验收',
          passed: false,
          detail: '未完成全部验收前不得对外标为已收录',
        },
      ],
      searchText,
    };
  });
}

export type LibraryAvailabilityFilter = 'all' | 'playable' | 'candidate';

export interface LibraryFilterQuery {
  search?: string;
  category?: SongCategoryId;
  availability?: LibraryAvailabilityFilter;
  difficulty?: SongDifficultyFilter;
  keyboardOnly?: boolean;
  mood?: ThemeMood | 'all';
}

export function filterLibrarySongs(
  entries: readonly LibrarySongEntry[],
  query: LibraryFilterQuery,
): LibrarySongEntry[] {
  const normalizedSearch = (query.search ?? '').trim().toLowerCase();
  const tokens = normalizedSearch ? normalizedSearch.split(/\s+/).filter(Boolean) : [];
  const category = query.category ?? 'all';
  const availability = query.availability ?? 'all';
  const difficulty = query.difficulty ?? 'all';
  const keyboardOnly = query.keyboardOnly ?? false;
  const mood = query.mood ?? 'all';

  return entries.filter(entry => {
    if (category !== 'all' && entry.category !== category) return false;
    if (availability === 'playable' && !entry.playable) return false;
    if (availability === 'candidate' && entry.playable) return false;
    if (difficulty !== 'all' && entry.difficulty !== difficulty) return false;
    if (keyboardOnly && !entry.keyboardFullCoverage) return false;
    if (mood !== 'all' && entry.mood !== mood) return false;
    if (tokens.length > 0 && !tokens.every(token => entry.searchText.includes(token))) {
      return false;
    }
    return true;
  });
}
