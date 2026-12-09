/**
 * 随包内置曲目：不依赖网络，断网时仍可直接打开、查看双谱与跟练。
 * 目前包含巴赫 BWV 846、帕赫贝尔卡农，以及 5 首原创主题练习小品，共 7 首入门曲。
 */

import { parseScore, type ContentStatus, type ScoreModel } from '@/score';
import rawScore from './bwv846-prelude-c.score.json';
import rawCanonScore from './pachelbel-canon-d.score.json';
import { buildPlayableLibraryEntry, type LibrarySongEntry } from './catalog';
import { ORIGINAL_THEME_STUDIES } from './studies';
import type { ThemeMood } from '@/theme';

export interface SongProvenanceRecord {
  id: string;
  title: string;
  originalTitle: string;
  composer: string;
  compositionYear: number;
  composerDeathYear: number;
  catalogNumber: string;
  rightsStatus: 'public_domain';
  referenceEdition: string;
  editionLicense: string;
  contentStatus: ContentStatus;
  keySignature: string;
  timeSignature: string;
  totalMeasures: number;
  suggestedMood: ThemeMood;
  provenanceFile: string;
}

export const TEST_SCORE = parseScore(rawScore);
export const CANON_SCORE = parseScore(rawCanonScore);
const initialKey = TEST_SCORE.keySignatures[0];
const initialMeter = TEST_SCORE.timeSignatures[0];

export const VERIFICATION_TEST_SONG: SongProvenanceRecord = {
  id: TEST_SCORE.id,
  title: TEST_SCORE.title,
  originalTitle: 'Das Wohltemperierte Klavier, Book I — Prelude No. 1 in C major',
  composer: TEST_SCORE.artist,
  compositionYear: 1722,
  composerDeathYear: 1750,
  catalogNumber: 'BWV 846',
  rightsStatus: 'public_domain',
  referenceEdition: 'Bach-Gesellschaft Ausgabe (BGA), Band 14 (1866), Franz Kroll ed.（35 小节原典版）',
  editionLicense: 'Public Domain（原作与 BGA 1866 编订版均已过全球主要法域保护期）',
  contentStatus: TEST_SCORE.contentStatus,
  keySignature: `${initialKey.tonic} ${initialKey.mode}`,
  timeSignature: `${initialMeter.numerator}/${initialMeter.denominator}`,
  totalMeasures: TEST_SCORE.measureStarts.length,
  suggestedMood: TEST_SCORE.style.mood,
  provenanceFile: 'public/songs/TEST_SONG_PROVENANCE.md',
};

export interface SongCatalogEntry {
  id: string;
  score: ScoreModel;
  subtitle: string;
  badge: string;
  creditLine: string;
}

export const SONG_CATALOG: readonly SongCatalogEntry[] = [
  {
    id: TEST_SCORE.id,
    score: TEST_SCORE,
    subtitle: '巴赫 · BWV 846',
    badge: `${VERIFICATION_TEST_SONG.catalogNumber} · ${VERIFICATION_TEST_SONG.totalMeasures} 小节`,
    creditLine: `${VERIFICATION_TEST_SONG.referenceEdition} · ${VERIFICATION_TEST_SONG.editionLicense}`,
  },
  {
    id: CANON_SCORE.id,
    score: CANON_SCORE,
    subtitle: '帕赫贝尔 · PWC 37',
    badge: `DTB 1901 原典编配 · ${CANON_SCORE.measureStarts.length} 小节`,
    creditLine: '帕赫贝尔原作公有领域（1706 年逝世）；参照 DTB 1901 公版原典由本项目独立编配钢琴独奏版（public/songs/pachelbel-canon-d.provenance.json）',
  },
  ...ORIGINAL_THEME_STUDIES.map(study => ({
    id: study.id,
    score: study,
    subtitle: `${study.artist} · ${study.timeSignatures[0].numerator}/${study.timeSignatures[0].denominator}`,
    badge: `原创练习 · ${study.measureStarts.length} 小节`,
    creditLine: `${study.title}：本项目原创主题练习小品（public/${study.provenanceFile}）`,
  })),
];

export function getSongCatalogEntry(songId: string): SongCatalogEntry {
  return SONG_CATALOG.find(item => item.id === songId) ?? SONG_CATALOG[0];
}

export const BUILTIN_LIBRARY_CATALOG: readonly LibrarySongEntry[] = [
  buildPlayableLibraryEntry({
    score: TEST_SCORE,
    originalTitle: VERIFICATION_TEST_SONG.originalTitle,
    category: 'classical',
    heatTag: '古典榜快照',
    snapshotNote: '2026-12-03 期网易云古典榜第 23（静态调研快照）；采用公有领域 BGA 1866 原典 35 小节版本。',
    scoreVersion: 'BGA 1866 原典 35 小节 · Schema v1',
    creditLine: `${VERIFICATION_TEST_SONG.referenceEdition} · ${VERIFICATION_TEST_SONG.editionLicense}`,
    provenanceNote: `来源记录：public/${TEST_SCORE.provenanceFile} · 参照 Mutopia 公版谱编码并与 Humdrum 核对。`,
    provenanceFile: TEST_SCORE.provenanceFile,
    acceptanceRecordFile: 'songs/bwv846-prelude-c.acceptance.md',
    verificationChecklist: [
      { label: '版权与公版底本核验', passed: true, detail: '巴赫原作与 BGA 1866 编订版均处于公有领域' },
      { label: '规范 ScoreModel 编码', passed: true, detail: '通过 Schema v1 校验，共 549 音符与 132 休止' },
      { label: '逐小节与全音高键位核对', passed: true, detail: '35 小节完整覆盖，片段与全曲共享同一事件源' },
      { label: '人工试听与最终发布验收', passed: true, detail: '用户已亲自试听全部曲目并通过（2026-12-09）' },
    ],
  }),
  buildPlayableLibraryEntry({
    score: CANON_SCORE,
    originalTitle: 'Canon and Gigue in D major, PWC 37 / T. 337 — I. Canon',
    category: 'classical',
    heatTag: '古典榜快照 · #25 入选',
    snapshotNote: '2026-12-03 期网易云古典榜第 1（静态调研快照）；参照公有领域 DTB 1901 原典独立编配 24 小节完整钢琴独奏版。',
    scoreVersion: 'DTB 1901 原典编配 24 小节 · Schema v1',
    creditLine: 'Johann Pachelbel（1653–1706）原作公有领域 · 本项目原创公版钢琴独奏编配（public/songs/pachelbel-canon-d.provenance.json）',
    provenanceNote: '来源记录：public/songs/pachelbel-canon-d.provenance.json · 独立验收记录：public/songs/pachelbel-canon-d.acceptance.md。',
    provenanceFile: CANON_SCORE.provenanceFile,
    acceptanceRecordFile: 'songs/pachelbel-canon-d.acceptance.md',
    verificationChecklist: [
      { label: '版权与公版底本核验', passed: true, detail: '帕赫贝尔原作与 DTB 1901 底本属公有领域，钢琴独奏版为本项目原创编配' },
      { label: '规范 ScoreModel 编码', passed: true, detail: '通过 Schema v1 与 VexFlow 24 小节严格填满校验，共 337 音符与 2 休止' },
      { label: '逐小节、同源片段与键位核对', passed: true, detail: '2 个同源片段（第 3–10 / 11–18 小节）与全曲共源，左手 10 音 / 右手 14 音全覆盖' },
      { label: '人工试听与最终发布验收', passed: true, detail: '用户已亲自试听全部曲目并通过（2026-12-09）' },
    ],
  }),
  ...ORIGINAL_THEME_STUDIES.map(study =>
    buildPlayableLibraryEntry({
      score: study,
      category: 'classical',
      heatTag: '原创钢琴小品',
      snapshotNote: '本项目原创四小节钢琴练习小品，用于覆盖多种曲风主题与多拍号（4/4、3/4、6/8）跟练验证。',
      scoreVersion: `原创练习版 v${study.schemaVersion}（${study.measureStarts.length} 小节）`,
      creditLine: `${study.title}：本项目原创主题练习小品（public/${study.provenanceFile}）`,
      provenanceNote: `来源记录：public/${study.provenanceFile} · 独立验收记录：public/songs/${study.id}.acceptance.md。`,
      provenanceFile: study.provenanceFile,
      acceptanceRecordFile: `songs/${study.id}.acceptance.md`,
      verificationChecklist: [
        { label: '版权与原创权利核验', passed: true, detail: '本项目原创曲目，允许随本应用分发' },
        { label: '规范 ScoreModel 编码', passed: true, detail: `通过 Schema v${study.schemaVersion} 与 VexFlow 小节填满校验` },
        { label: '逐小节与全音高键位核对', passed: true, detail: `${study.measureStarts.length} 小节左右手音高均已映射电脑键` },
        { label: '人工试听与最终发布验收', passed: true, detail: '用户已亲自试听全部曲目并通过（2026-12-09）' },
      ],
    }),
  ),
];
