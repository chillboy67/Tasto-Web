import { z } from 'zod';

const text = z.string().regex(/\S/, '需要非空文本');
const tick = z.int().nonnegative();
const positiveInteger = z.int().positive();
const hand = z.enum(['left', 'right']);
const staff = z.enum(['treble', 'bass']);
const contentStatus = z.enum([
  'candidate', 'sourced', 'rights_verified', 'score_verified', 'verified', 'published',
]);

const keySignature = z.strictObject({
  tick,
  tonic: z.string().regex(/^[A-G](?:#{1,2}|b{1,2})?$/),
  mode: z.enum(['major', 'minor']),
});

const timeSignature = z.strictObject({
  tick,
  numerator: positiveInteger,
  denominator: positiveInteger.refine(
    (value) => value === 2 ** Math.round(Math.log2(value)),
    '拍号分母须为 2 的幂',
  ),
});

const tempo = z.strictObject({ tick, bpm: z.number().positive() });

const voiceEventFields = {
  startTick: tick,
  durationTick: positiveInteger,
  hand,
  voice: positiveInteger,
  staff,
};

const note = z.strictObject({
  ...voiceEventFields,
  noteId: text,
  midi: z.int().min(21).max(108),
  spelledPitch: z.string().regex(/^[A-G](?:#{1,2}|b{1,2})?[0-8]$/),
  velocity: z.int().min(1).max(127),
  chordId: text.optional(),
  // 相对于一次击键的记谱续音起点，渲染延音线时使用。
  tieOffsetsTick: z.array(positiveInteger).min(1).optional(),
});

const rest = z.strictObject({ ...voiceEventFields, restId: text });
const pedal = z.strictObject({ tick, value: z.int().min(0).max(127) });

const clip = z.strictObject({
  id: text,
  sourceScoreId: text,
  title: text,
  startTick: tick,
  endTick: positiveInteger,
  startMeasure: positiveInteger,
  endMeasure: positiveInteger,
});

const style = z.strictObject({
  mood: z.preprocess(
    value => (value === 'amber' ? 'warm' : value),
    z.enum(['night', 'winter', 'rain', 'ink', 'forest', 'warm', 'velvet', 'dawn', 'minimal']),
  ),
  motif: z.enum(['none', 'stars', 'rain', 'bokeh', 'horizon', 'snow', 'mist', 'velvet']),
});

export const scoreSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: text,
  title: text,
  artist: text,
  contentStatus,
  provenanceFile: text,
  ppq: positiveInteger,
  durationTick: positiveInteger,
  measureStarts: z.array(tick).min(1),
  keySignatures: z.array(keySignature).min(1),
  timeSignatures: z.array(timeSignature).min(1),
  tempoMap: z.array(tempo).min(1),
  style,
  notes: z.array(note).min(1),
  rests: z.array(rest),
  pedalEvents: z.array(pedal),
  clips: z.array(clip),
});

export type ScoreModel = z.infer<typeof scoreSchema>;
export type ContentStatus = z.infer<typeof contentStatus>;
export type Hand = z.infer<typeof hand>;
export type StaffType = z.infer<typeof staff>;
export type KeySignatureEvent = z.infer<typeof keySignature>;
export type TimeSignatureEvent = z.infer<typeof timeSignature>;
export type TempoEvent = z.infer<typeof tempo>;
export type ScoreNote = z.infer<typeof note>;
export type ScoreRest = z.infer<typeof rest>;
export type PedalEvent = z.infer<typeof pedal>;
export type ScoreClip = z.infer<typeof clip>;
export type ScoreStyle = z.infer<typeof style>;
