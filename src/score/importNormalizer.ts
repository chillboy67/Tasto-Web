import {
  type Hand,
  type KeySignatureEvent,
  type PedalEvent,
  type ScoreClip,
  type ScoreModel,
  type ScoreNote,
  type ScoreRest,
  type StaffType,
  type TempoEvent,
  type TimeSignatureEvent,
} from './structure';
import { parseScore } from './validate';

export const IMPORT_PPQ = 480;
/** 最小量化网格：60 tick = 1/32 音符（在 PPQ=480 下可无损拆分为合法二进制时值） */
export const IMPORT_GRID_TICK = 60;

export interface RawImportedNote {
  midi: number;
  spelledPitch?: string;
  startTick: number;
  durationTick: number;
  hand: Hand;
  staff?: StaffType;
  voice?: number;
  velocity?: number;
  tieOffsetsTick?: number[];
}

export interface NormalizeImportInput {
  id: string;
  title: string;
  artist: string;
  sourceFileName: string;
  format: 'midi' | 'musicxml';
  sourcePpq: number;
  notes: RawImportedNote[];
  keySignatures: KeySignatureEvent[];
  timeSignatures: TimeSignatureEvent[];
  tempoMap: TempoEvent[];
  pedalEvents?: PedalEvent[];
  warnings?: string[];
  quantize?: boolean;
}

export interface ImportedScoreResult {
  score: ScoreModel;
  warnings: string[];
  format: 'midi' | 'musicxml';
  sourceFileName: string;
}

const FLAT_TONICS = new Set(['F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb']);
const FLAT_MINOR_TONICS = new Set(['D', 'G', 'C', 'F', 'Bb', 'Eb', 'Ab']);
const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

export function keyPrefersFlats(key: KeySignatureEvent): boolean {
  return key.mode === 'minor' ? FLAT_MINOR_TONICS.has(key.tonic) : FLAT_TONICS.has(key.tonic);
}

export function midiToSpelledPitch(midi: number, preferFlats: boolean): string {
  const clamped = Math.min(108, Math.max(21, Math.round(midi)));
  const octave = Math.floor(clamped / 12) - 1;
  const names = preferFlats ? FLAT_NAMES : SHARP_NAMES;
  return `${names[clamped % 12]}${octave}`;
}

export function fifthsToKeySignature(fifths: number, mode: 'major' | 'minor', tick = 0): KeySignatureEvent {
  const clamped = Math.min(7, Math.max(-7, Math.round(fifths)));
  const majorTable: Record<number, string> = {
    [-7]: 'Cb', [-6]: 'Gb', [-5]: 'Db', [-4]: 'Ab', [-3]: 'Eb', [-2]: 'Bb', [-1]: 'F',
    0: 'C', 1: 'G', 2: 'D', 3: 'A', 4: 'E', 5: 'B', 6: 'F#', 7: 'C#',
  };
  const minorTable: Record<number, string> = {
    [-7]: 'Ab', [-6]: 'Eb', [-5]: 'Bb', [-4]: 'F', [-3]: 'C', [-2]: 'G', [-1]: 'D',
    0: 'A', 1: 'E', 2: 'B', 3: 'F#', 4: 'C#', 5: 'G#', 6: 'D#', 7: 'A#',
  };
  return {
    tick,
    tonic: mode === 'minor' ? minorTable[clamped] : majorTable[clamped],
    mode,
  };
}

function quantizeTick(tick: number, grid: number): number {
  return Math.max(0, Math.round(tick / grid) * grid);
}

function scaleTick(tick: number, sourcePpq: number, quantize: boolean): number {
  const scaled = (tick * IMPORT_PPQ) / sourcePpq;
  return quantize ? quantizeTick(scaled, IMPORT_GRID_TICK) : Math.max(0, Math.round(scaled));
}

function sanitizePositiveDuration(duration: number, sourcePpq: number, quantize: boolean): number {
  const scaled = (duration * IMPORT_PPQ) / sourcePpq;
  if (quantize) {
    return Math.max(IMPORT_GRID_TICK, Math.round(scaled / IMPORT_GRID_TICK) * IMPORT_GRID_TICK);
  }
  const rounded = Math.max(IMPORT_GRID_TICK, Math.round(scaled));
  // 确保任何时值均为最小网格的整数倍，以供简谱与五线谱精确拆分
  return Math.max(IMPORT_GRID_TICK, Math.round(rounded / IMPORT_GRID_TICK) * IMPORT_GRID_TICK);
}

function activeEventAt<T extends { tick: number }>(events: readonly T[], tick: number): T {
  let active = events[0];
  for (const event of events) {
    if (event.tick <= tick) active = event;
    else break;
  }
  return active;
}

function dedupeTimelineEvents<T extends { tick: number }>(events: T[], durationTick: number): T[] {
  const map = new Map<number, T>();
  for (const event of events) {
    if (event.tick >= 0 && event.tick < durationTick) {
      map.set(event.tick, event);
    }
  }
  return [...map.values()].sort((a, b) => a.tick - b.tick);
}

function buildMeasureStarts(timeSignatures: TimeSignatureEvent[], lastEventEndTick: number): {
  measureStarts: number[];
  durationTick: number;
  alignedTimeSignatures: TimeSignatureEvent[];
} {
  const rawSigs = [...timeSignatures].sort((a, b) => a.tick - b.tick);
  const measureStarts: number[] = [0];
  const alignedTimeSignatures: TimeSignatureEvent[] = [];

  let cursor = 0;
  let sigIdx = 0;
  alignedTimeSignatures.push({ ...rawSigs[0], tick: 0 });

  const minEnd = Math.max(lastEventEndTick, IMPORT_PPQ);
  let guard = 0;

  while (cursor < minEnd && guard < 2000) {
    guard++;
    const currentSig = alignedTimeSignatures.at(-1)!;
    const barLength = Math.round((IMPORT_PPQ * 4 * currentSig.numerator) / currentSig.denominator);
    const nextCursor = cursor + barLength;

    // 若下一个拍号变化位于当前小节内或恰好在小节起点，对齐到下一个小节起点生效。
    while (sigIdx + 1 < rawSigs.length && rawSigs[sigIdx + 1].tick <= nextCursor) {
      sigIdx++;
      const candidate = rawSigs[sigIdx];
      if (
        candidate.numerator !== currentSig.numerator ||
        candidate.denominator !== currentSig.denominator
      ) {
        if (nextCursor < minEnd) {
          alignedTimeSignatures.push({
            tick: nextCursor,
            numerator: candidate.numerator,
            denominator: candidate.denominator,
          });
        }
      }
    }

    cursor = nextCursor;
    if (cursor < minEnd) {
      measureStarts.push(cursor);
    }
  }

  const firstBarLen = Math.round(
    (IMPORT_PPQ * 4 * alignedTimeSignatures[0].numerator) / alignedTimeSignatures[0].denominator,
  );
  return {
    measureStarts,
    durationTick: Math.max(cursor, firstBarLen),
    alignedTimeSignatures,
  };
}

/**
 * 将外部导入（MIDI 或 MusicXML）的原始音符与元事件规范化为严格通过 `parseScore()` 校验的 `ScoreModel`。
 */
export function normalizeImportedScore(input: NormalizeImportInput): ImportedScoreResult {
  const warnings = [...(input.warnings ?? [])];
  const quantize = input.quantize ?? true;

  if (!Number.isFinite(input.sourcePpq) || input.sourcePpq <= 0) {
    throw new Error('导入文件缺少有效的时间分辨率（PPQ / Divisions）');
  }

  // 过滤超出 88 键钢琴音域（MIDI 21–108）的极端音高并给出提示。
  let clampedPitchCount = 0;
  const scaledRaw = input.notes
    .map(raw => {
      let midi = Math.round(raw.midi);
      if (midi < 21 || midi > 108) {
        clampedPitchCount++;
        midi = Math.min(108, Math.max(21, midi));
      }
      const startTick = scaleTick(raw.startTick, input.sourcePpq, quantize);
      const durationTick = sanitizePositiveDuration(raw.durationTick, input.sourcePpq, quantize);
      return {
        ...raw,
        midi,
        startTick,
        durationTick,
        velocity: Math.min(127, Math.max(1, Math.round(raw.velocity ?? 80))),
        staff: raw.staff ?? (raw.hand === 'left' ? 'bass' : 'treble'),
      };
    })
    .filter(item => item.durationTick > 0);

  if (scaledRaw.length === 0) {
    throw new Error('文件中未找到可演奏的钢琴音符事件');
  }

  if (clampedPitchCount > 0) {
    warnings.push(`有 ${clampedPitchCount} 个音符超出 88 键钢琴音域（A0–C8），已自动裁剪至有效边界。`);
  }

  // 1. 先消除同音高（相同 MIDI）的重叠区间，避免触发同音重叠冲突。
  const byMidi = new Map<number, typeof scaledRaw>();
  for (const item of scaledRaw) {
    const list = byMidi.get(item.midi) ?? [];
    list.push(item);
    byMidi.set(item.midi, list);
  }

  const dedupedNotes: typeof scaledRaw = [];
  let trimmedOverlapCount = 0;
  for (const list of byMidi.values()) {
    list.sort((a, b) => a.startTick - b.startTick || b.durationTick - a.durationTick);
    const uniqueByStart: typeof scaledRaw = [];
    for (const current of list) {
      if (uniqueByStart.length > 0 && current.startTick === uniqueByStart.at(-1)!.startTick) {
        trimmedOverlapCount++;
        continue;
      }
      uniqueByStart.push(current);
    }
    for (let i = 0; i < uniqueByStart.length; i++) {
      const current = uniqueByStart[i];
      const next = uniqueByStart[i + 1];
      if (next && current.startTick + current.durationTick > next.startTick) {
        current.durationTick = Math.max(IMPORT_GRID_TICK, next.startTick - current.startTick);
        trimmedOverlapCount++;
      }
      dedupedNotes.push(current);
    }
  }
  if (trimmedOverlapCount > 0) {
    warnings.push(`已自动整理 ${trimmedOverlapCount} 处同音高重叠或重复起音，确保每个琴键起止清晰。`);
  }

  // 2. 构建时间线、拍号、小节边界与总长度。
  const maxEndTick = dedupedNotes.reduce((max, item) => Math.max(max, item.startTick + item.durationTick), 0);
  const rawTimeSigs: TimeSignatureEvent[] =
    input.timeSignatures.length > 0
      ? input.timeSignatures.map(ts => ({
          tick: scaleTick(ts.tick, input.sourcePpq, quantize),
          numerator: Math.max(1, Math.round(ts.numerator)),
          denominator: [1, 2, 4, 8, 16].includes(ts.denominator) ? ts.denominator : 4,
        }))
      : [{ tick: 0, numerator: 4, denominator: 4 }];
  if (rawTimeSigs[0].tick !== 0) {
    rawTimeSigs.unshift({ tick: 0, numerator: 4, denominator: 4 });
  }

  const { measureStarts, durationTick, alignedTimeSignatures } = buildMeasureStarts(rawTimeSigs, maxEndTick);

  const rawKeySigs: KeySignatureEvent[] =
    input.keySignatures.length > 0
      ? input.keySignatures.map(ks => ({
          tick: scaleTick(ks.tick, input.sourcePpq, quantize),
          tonic: ks.tonic,
          mode: ks.mode,
        }))
      : [{ tick: 0, tonic: 'C', mode: 'major' }];
  if (rawKeySigs[0].tick !== 0) {
    rawKeySigs.unshift({ tick: 0, tonic: 'C', mode: 'major' });
  }
  const keySignatures = dedupeTimelineEvents(rawKeySigs, durationTick);

  const rawTempos: TempoEvent[] =
    input.tempoMap.length > 0
      ? input.tempoMap.map(t => ({
          tick: scaleTick(t.tick, input.sourcePpq, quantize),
          bpm: Math.min(240, Math.max(30, Math.round(t.bpm * 10) / 10)),
        }))
      : [{ tick: 0, bpm: 96 }];
  if (rawTempos[0].tick !== 0) {
    rawTempos.unshift({ tick: 0, bpm: rawTempos[0].bpm });
  }
  const tempoMap = dedupeTimelineEvents(rawTempos, durationTick);

  // 3. 分手按起音分组并分配声部（最多保留每手 2 声部以保证双谱清晰），同时填满所有休止符。
  const finalNotes: ScoreNote[] = [];
  const finalRests: ScoreRest[] = [];
  let noteCounter = 0;
  let restCounter = 0;
  let chordCounter = 0;

  for (const hand of ['left', 'right'] as const) {
    const handNotes = dedupedNotes
      .filter(item => item.hand === hand)
      .sort((a, b) => a.startTick - b.startTick || a.midi - b.midi);
    if (handNotes.length === 0) continue;

    const staff: StaffType = hand === 'left' ? 'bass' : 'treble';

    // 将同时起音且相近时值的同手音符打包为和弦块，避免无谓拆分过多声部。
    interface PackedGroup {
      startTick: number;
      durationTick: number;
      items: typeof handNotes;
    }

    const groupsByStart = new Map<number, typeof handNotes>();
    for (const item of handNotes) {
      const bucket = groupsByStart.get(item.startTick) ?? [];
      bucket.push(item);
      groupsByStart.set(item.startTick, bucket);
    }

    const packedGroups: PackedGroup[] = [];
    for (const [startTick, bucket] of [...groupsByStart.entries()].sort((a, b) => a[0] - b[0])) {
      // 按时值再细分，最多 2 个不同时值组（其余合并为较短时值防止声部爆炸）
      const byDur = new Map<number, typeof handNotes>();
      for (const item of bucket) {
        const list = byDur.get(item.durationTick) ?? [];
        list.push(item);
        byDur.set(item.durationTick, list);
      }
      const durEntries = [...byDur.entries()].sort((a, b) => a[0] - b[0]);
      if (durEntries.length <= 2) {
        for (const [dur, items] of durEntries) {
          packedGroups.push({ startTick, durationTick: dur, items });
        }
      } else {
        const mergedDur = durEntries[0][0];
        packedGroups.push({ startTick, durationTick: mergedDur, items: bucket });
      }
    }

    // 分配到最多 2 条声部通道（voice 1 / voice 2），必要时裁短前音避免声部重叠。
    const voiceBuckets: { endTick: number; events: PackedGroup[] }[] = [{ endTick: 0, events: [] }];

    for (const group of packedGroups) {
      let chosen = voiceBuckets.find(bucket => bucket.endTick <= group.startTick);
      if (!chosen && voiceBuckets.length < 2) {
        chosen = { endTick: 0, events: [] };
        voiceBuckets.push(chosen);
      }
      if (!chosen) {
        // 选结束最早的声部并截断其上一个事件至当前 startTick
        chosen = voiceBuckets.reduce((a, b) => (a.endTick <= b.endTick ? a : b));
        const prev = chosen.events.at(-1);
        if (prev && prev.startTick < group.startTick) {
          prev.durationTick = Math.max(IMPORT_GRID_TICK, group.startTick - prev.startTick);
          chosen.endTick = prev.startTick + prev.durationTick;
        } else {
          // 极端同起音冲突：并入已有组
          if (prev) {
            prev.items.push(...group.items);
            prev.durationTick = Math.min(prev.durationTick, group.durationTick);
            chosen.endTick = prev.startTick + prev.durationTick;
          }
          continue;
        }
      }
      const maxAllow = Math.max(IMPORT_GRID_TICK, durationTick - group.startTick);
      const boundedDur = Math.min(group.durationTick, maxAllow);
      const clampedGroup: PackedGroup = {
        startTick: group.startTick,
        durationTick: boundedDur,
        items: group.items,
      };
      chosen.events.push(clampedGroup);
      chosen.endTick = clampedGroup.startTick + clampedGroup.durationTick;
    }

    voiceBuckets.forEach((bucket, idx) => {
      const voiceNumber = idx + 1;
      let cursor = 0;

      const emitRestGap = (gapStart: number, gapEnd: number) => {
        let restCursor = gapStart;
        while (restCursor < gapEnd) {
          // 按小节边界切分休止符，确保跨小节休止在简谱/五线谱中排版清晰。
          const nextBar = measureStarts.find(ms => ms > restCursor) ?? durationTick;
          const chunkEnd = Math.min(gapEnd, nextBar);
          if (chunkEnd > restCursor) {
            finalRests.push({
              restId: `imp-r-${String(++restCounter).padStart(4, '0')}`,
              startTick: restCursor,
              durationTick: chunkEnd - restCursor,
              hand,
              voice: voiceNumber,
              staff,
            });
          }
          restCursor = chunkEnd;
        }
      };

      for (const group of bucket.events) {
        if (group.startTick > cursor) {
          emitRestGap(cursor, group.startTick);
        }
        // 防止同组内因合并出现重复 MIDI
        const uniqueByMidi = new Map<number, (typeof group.items)[number]>();
        for (const item of group.items) {
          if (!uniqueByMidi.has(item.midi)) uniqueByMidi.set(item.midi, item);
        }
        const uniqueItems = [...uniqueByMidi.values()].sort((a, b) => a.midi - b.midi);
        const chordId = uniqueItems.length > 1 ? `imp-c-${String(++chordCounter).padStart(4, '0')}` : undefined;
        const activeKey = activeEventAt(keySignatures, group.startTick);
        const preferFlats = keyPrefersFlats(activeKey);

        for (const item of uniqueItems) {
          const validTies = item.tieOffsetsTick?.filter(
            offset => offset > 0 && offset < group.durationTick,
          );
          finalNotes.push({
            noteId: `imp-n-${String(++noteCounter).padStart(4, '0')}`,
            midi: item.midi,
            spelledPitch: item.spelledPitch ?? midiToSpelledPitch(item.midi, preferFlats),
            startTick: group.startTick,
            durationTick: group.durationTick,
            hand,
            voice: voiceNumber,
            staff,
            velocity: item.velocity,
            ...(chordId ? { chordId } : {}),
            ...(validTies && validTies.length > 0 ? { tieOffsetsTick: validTies } : {}),
          });
        }
        cursor = group.startTick + group.durationTick;
      }

      if (cursor < durationTick) {
        emitRestGap(cursor, durationTick);
      }
    });
  }

  finalNotes.sort((a, b) => a.startTick - b.startTick || a.midi - b.midi || a.noteId.localeCompare(b.noteId));
  finalRests.sort((a, b) => a.startTick - b.startTick || a.restId.localeCompare(b.restId));

  // 4. 规范踏板事件（严格递增、曲内有效，末端允许 value=0）。
  const pedalEvents: PedalEvent[] = [];
  if (input.pedalEvents && input.pedalEvents.length > 0) {
    const pedalMap = new Map<number, number>();
    for (const ev of input.pedalEvents) {
      const tick = scaleTick(ev.tick, input.sourcePpq, quantize);
      if (tick >= 0 && tick < durationTick) {
        pedalMap.set(tick, Math.min(127, Math.max(0, Math.round(ev.value))));
      }
    }
    for (const [tick, value] of [...pedalMap.entries()].sort((a, b) => a[0] - b[0])) {
      pedalEvents.push({ tick, value });
    }
    if (pedalEvents.length > 0 && pedalEvents.at(-1)!.value >= 64) {
      pedalEvents.push({ tick: durationTick, value: 0 });
    }
  }

  // 5. 自动生成开篇同源片段（便于快速练前段）。
  const clips: ScoreClip[] = [];
  if (measureStarts.length >= 4) {
    const clipEndMeasure = Math.min(8, measureStarts.length);
    const clipEndTick = measureStarts[clipEndMeasure] ?? durationTick;
    clips.push({
      id: `${input.id}-opening`,
      sourceScoreId: input.id,
      title: `开篇练习段（第 1–${clipEndMeasure} 小节）`,
      startTick: 0,
      endTick: clipEndTick,
      startMeasure: 1,
      endMeasure: clipEndMeasure,
    });
  }

  const score = parseScore({
    schemaVersion: 1,
    id: input.id,
    title: input.title.trim() || '本地导入曲目',
    artist: input.artist.trim() || '本地导入乐谱',
    contentStatus: 'sourced',
    provenanceFile: `local-import:${input.sourceFileName}`,
    ppq: IMPORT_PPQ,
    durationTick,
    measureStarts,
    keySignatures,
    timeSignatures: alignedTimeSignatures,
    tempoMap,
    style: { mood: 'minimal', motif: 'none' },
    notes: finalNotes,
    rests: finalRests,
    pedalEvents,
    clips,
  });

  return {
    score,
    warnings,
    format: input.format,
    sourceFileName: input.sourceFileName,
  };
}
