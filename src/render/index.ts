/**
 * 渲染模块入口（FallingNotes、PianoKeyboard、StaffView、NumberedScore）
 * 谱面、下落音符和琴键共享歌曲数据及运输层位置。
 */

export { SongNotation } from './SongNotation';
export type { SongNotationProps } from './SongNotation';
export { NumberedScore } from './NumberedScore';
export type { NumberedScoreProps } from './NumberedScore';
export { StaffView } from './StaffView';
export type { StaffViewProps } from './StaffView';
export {
  atTick,
  buildScoreNotation,
  computeJianpuRhythm,
  currentMeasure,
  formatKeyDisplay,
  jianpuKeyLabelFor,
  keySignatureAt,
  measureNotation,
  notationContentSignature,
  numberedPitch,
  pageIndexForMeasure,
  paginateMeasures,
  vexKeySignatureFor,
} from './notationModel';
export type {
  MeasureNotation,
  NotationLane,
  NotationMode,
  NotationPage,
  NotationSegment,
  NumberedPitchInfo,
} from './notationModel';

export const RENDER_MODULE_STATUS = 'ready' as const;
