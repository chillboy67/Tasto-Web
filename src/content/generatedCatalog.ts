// 曲目元数据清单：由 scores/ 目录正规下载谱源整理而来，数据本体见 generatedCatalog.json。
// 云端 catalog.json 由 scripts/build-score-catalog.mjs 基于同一份 JSON 生成（补充 sha256 与字节数），
// 避免元数据出现两套。新增曲目请同时更新 JSON、scores/ 谱面与来源/验收记录文件。
import type { ContentStatus, KeySignatureEvent, TimeSignatureEvent } from '@/score';
import type { ThemeMood } from '@/theme';
import type { LibraryClipSummary, SongCategory } from './catalog';
import rawSeeds from './generatedCatalog.json';

export interface LazySongCatalogSeed {
  id: string;
  rank: number;
  title: string;
  originalTitle?: string;
  artist: string;
  category: SongCategory;
  heatTag: string;
  snapshotNote: string;
  mood: ThemeMood;
  contentStatus: ContentStatus;
  hasFullScore: boolean;
  keySignature: KeySignatureEvent;
  timeSignature: TimeSignatureEvent;
  bpm: number;
  scoreVersion: string;
  totalMeasures: number;
  durationSeconds: number;
  pitchRangeDisplay: string;
  noteCount: number;
  clips: readonly LibraryClipSummary[];
  /** 相对曲库根地址的谱面路径，由构建脚本按 scores/ 实际文件重写。 */
  scoreFile: string;
  provenanceFile: string;
  acceptanceRecordFile: string;
  creditLine: string;
  provenanceNote: string;
  leftUnique: number;
  rightUnique: number;
  /** 云端清单补充字段：谱面内容 SHA-256（小写十六进制）。 */
  sha256?: string;
  /** 云端清单补充字段：谱面文件字节数。 */
  bytes?: number;
}

export const AUTHORIZED_LAZY_SONGS: readonly LazySongCatalogSeed[] =
  rawSeeds as unknown as readonly LazySongCatalogSeed[];
