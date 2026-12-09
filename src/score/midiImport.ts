import {
  fifthsToKeySignature,
  normalizeImportedScore,
  type ImportedScoreResult,
  type RawImportedNote,
} from './importNormalizer';
import type { Hand, KeySignatureEvent, PedalEvent, TempoEvent, TimeSignatureEvent } from './structure';

class BinaryReader {
  private offset = 0;
  private readonly view: DataView;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get position(): number {
    return this.offset;
  }

  get remaining(): number {
    return this.bytes.byteLength - this.offset;
  }

  seek(pos: number): void {
    this.offset = pos;
  }

  skip(length: number): void {
    this.offset = Math.min(this.bytes.byteLength, this.offset + length);
  }

  readUint8(): number {
    if (this.offset >= this.bytes.byteLength) throw new Error('MIDI 文件数据意外截断');
    return this.bytes[this.offset++];
  }

  readInt8(): number {
    if (this.offset >= this.bytes.byteLength) throw new Error('MIDI 文件数据意外截断');
    return this.view.getInt8(this.offset++);
  }

  readUint16(): number {
    if (this.offset + 2 > this.bytes.byteLength) throw new Error('MIDI 文件数据意外截断');
    const val = this.view.getUint16(this.offset, false);
    this.offset += 2;
    return val;
  }

  readUint32(): number {
    if (this.offset + 4 > this.bytes.byteLength) throw new Error('MIDI 文件数据意外截断');
    const val = this.view.getUint32(this.offset, false);
    this.offset += 4;
    return val;
  }

  readAscii(length: number): string {
    if (this.offset + length > this.bytes.byteLength) throw new Error('MIDI 文件头部或块长度无效');
    let result = '';
    for (let i = 0; i < length; i++) {
      result += String.fromCharCode(this.bytes[this.offset++]);
    }
    return result;
  }

  readBytes(length: number): Uint8Array {
    if (this.offset + length > this.bytes.byteLength) throw new Error('MIDI 事件长度超出文件边界');
    const slice = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return slice;
  }

  readVarLen(): number {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const byte = this.readUint8();
      value = (value << 7) | (byte & 0x7f);
      if ((byte & 0x80) === 0) return value;
    }
    throw new Error('MIDI 可变长度时间戳格式无效');
  }
}

interface ParsedTrack {
  index: number;
  name: string;
  notes: { midi: number; startTick: number; durationTick: number; velocity: number; channel: number }[];
}

function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/\0/g, '').trim();
  } catch {
    return '';
  }
}

function inferHandFromTrackName(name: string): Hand | undefined {
  const lower = name.toLowerCase();
  if (/(left|bass|lh|main\s*gauche|左手|低音)/.test(lower)) return 'left';
  if (/(right|treble|rh|melody|main\s*droite|右手|高音)/.test(lower)) return 'right';
  return undefined;
}

function sanitizeFileTitle(fileName: string): string {
  return fileName.replace(/\.(mid|midi)$/i, '').replace(/[_-]+/g, ' ').trim() || '导入的 MIDI 乐谱';
}

/**
 * 解析标准 SMF（Format 0 / Format 1）MIDI 文件并规范化为 `ScoreModel`。
 * 严格遵循《开发文档》第 8.5 节：推导出的调性、拼写音高、左右手分部均在 warnings 中显式标记。
 */
export function parseMidiFile(buffer: ArrayBuffer | Uint8Array, fileName = 'imported.mid'): ImportedScoreResult {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < 14) {
    throw new Error('文件过短，不是有效的标准 MIDI（SMF）文件');
  }

  const reader = new BinaryReader(bytes);
  const headerTag = reader.readAscii(4);
  if (headerTag !== 'MThd') {
    throw new Error('文件头不是 MThd，请确认选择的是标准 .mid / .midi 文件');
  }
  const headerLen = reader.readUint32();
  if (headerLen < 6) {
    throw new Error('MIDI 文件头长度无效');
  }
  const format = reader.readUint16();
  const trackCount = reader.readUint16();
  const division = reader.readUint16();
  if (headerLen > 6) {
    reader.skip(headerLen - 6);
  }

  if (format > 1) {
    throw new Error(`暂不支持 MIDI Format ${format}，请使用标准 Format 0 或 Format 1 MIDI 文件`);
  }
  if ((division & 0x8000) !== 0) {
    throw new Error('暂不支持 SMPTE 帧率时间码 MIDI，请导出基于四分音符 PPQ 的标准 MIDI');
  }
  const sourcePpq = division;
  if (sourcePpq <= 0) {
    throw new Error('MIDI 文件时间分辨率（PPQ）无效');
  }

  const tracks: ParsedTrack[] = [];
  const tempoMap: TempoEvent[] = [];
  const timeSignatures: TimeSignatureEvent[] = [];
  const keySignatures: KeySignatureEvent[] = [];
  const pedalEvents: PedalEvent[] = [];
  const warnings: string[] = [];

  for (let t = 0; t < trackCount && reader.remaining >= 8; t++) {
    const chunkTag = reader.readAscii(4);
    const chunkLen = reader.readUint32();
    const chunkEnd = Math.min(bytes.byteLength, reader.position + chunkLen);

    if (chunkTag !== 'MTrk') {
      reader.seek(chunkEnd);
      continue;
    }

    let tick = 0;
    let runningStatus = 0;
    let trackName = '';
    const openNotes = new Map<string, { midi: number; startTick: number; velocity: number; channel: number }[]>();
    const trackNotes: ParsedTrack['notes'] = [];

    while (reader.position < chunkEnd) {
      const delta = reader.readVarLen();
      tick += delta;
      if (reader.position >= chunkEnd) break;

      let status = reader.readUint8();
      if (status < 0x80) {
        if (runningStatus === 0) {
          throw new Error(`第 ${t + 1} 轨遇到无效的 MIDI 运行状态字节`);
        }
        // 回退一字节，用 runningStatus 作为当前状态
        reader.seek(reader.position - 1);
        status = runningStatus;
      } else if (status < 0xf0) {
        runningStatus = status;
      }

      if (status === 0xff) {
        const metaType = reader.readUint8();
        const metaLen = reader.readVarLen();
        const metaBytes = reader.readBytes(metaLen);
        if (metaType === 0x03 && !trackName) {
          trackName = decodeText(metaBytes);
        } else if (metaType === 0x51 && metaLen === 3) {
          const microPerQuarter = (metaBytes[0] << 16) | (metaBytes[1] << 8) | metaBytes[2];
          if (microPerQuarter > 0) {
            tempoMap.push({ tick, bpm: Math.round((60_000_000 / microPerQuarter) * 10) / 10 });
          }
        } else if (metaType === 0x58 && metaLen >= 2) {
          const numerator = metaBytes[0];
          const denominator = 2 ** metaBytes[1];
          timeSignatures.push({ tick, numerator, denominator });
        } else if (metaType === 0x59 && metaLen >= 2) {
          const fifths = metaBytes[0] > 127 ? metaBytes[0] - 256 : metaBytes[0];
          const mode: 'major' | 'minor' = metaBytes[1] === 1 ? 'minor' : 'major';
          keySignatures.push(fifthsToKeySignature(fifths, mode, tick));
        } else if (metaType === 0x2f) {
          break;
        }
      } else if (status === 0xf0 || status === 0xf7) {
        const sysexLen = reader.readVarLen();
        reader.skip(sysexLen);
      } else {
        const eventType = status & 0xf0;
        const channel = status & 0x0f;
        if (eventType === 0xc0 || eventType === 0xd0) {
          reader.skip(1);
        } else if (eventType === 0x80 || eventType === 0x90) {
          const midi = reader.readUint8();
          const velocity = reader.readUint8();
          // 跳过标准 GM 打击乐通道（Channel 10，索引 9）
          if (channel === 9) continue;
          const noteKey = `${channel}:${midi}`;
          if (eventType === 0x90 && velocity > 0) {
            const stack = openNotes.get(noteKey) ?? [];
            stack.push({ midi, startTick: tick, velocity, channel });
            openNotes.set(noteKey, stack);
          } else {
            const stack = openNotes.get(noteKey);
            const open = stack?.shift();
            if (open) {
              const durationTick = Math.max(1, tick - open.startTick);
              trackNotes.push({
                midi: open.midi,
                startTick: open.startTick,
                durationTick,
                velocity: open.velocity,
                channel: open.channel,
              });
            }
          }
        } else if (eventType === 0xb0) {
          const controller = reader.readUint8();
          const value = reader.readUint8();
          if (controller === 64 && channel !== 9) {
            pedalEvents.push({ tick, value });
          }
        } else {
          reader.skip(2);
        }
      }
    }

    // 闭合未收到 Note Off 的音符
    for (const stack of openNotes.values()) {
      for (const open of stack) {
        trackNotes.push({
          midi: open.midi,
          startTick: open.startTick,
          durationTick: Math.max(Math.round(sourcePpq / 2), tick - open.startTick),
          velocity: open.velocity,
          channel: open.channel,
        });
      }
    }

    if (trackNotes.length > 0) {
      tracks.push({ index: t, name: trackName, notes: trackNotes });
    }
    reader.seek(chunkEnd);
  }

  if (tracks.length === 0) {
    throw new Error('MIDI 文件中未检测到钢琴音符（可能仅包含打击乐通道或为空文件）');
  }

  // 决定左右手归属
  const rawNotes: RawImportedNote[] = [];
  let inferredHandsBySplit = false;

  if (tracks.length === 2) {
    const namedHands = tracks.map(tr => inferHandFromTrackName(tr.name));
    if (namedHands[0] && namedHands[1] && namedHands[0] !== namedHands[1]) {
      tracks.forEach((tr, idx) => {
        const hand = namedHands[idx]!;
        tr.notes.forEach(note => rawNotes.push({ ...note, hand }));
      });
    } else {
      const avg0 = tracks[0].notes.reduce((sum, n) => sum + n.midi, 0) / tracks[0].notes.length;
      const avg1 = tracks[1].notes.reduce((sum, n) => sum + n.midi, 0) / tracks[1].notes.length;
      const rightIdx = avg0 >= avg1 ? 0 : 1;
      tracks.forEach((tr, idx) => {
        const hand: Hand = idx === rightIdx ? 'right' : 'left';
        tr.notes.forEach(note => rawNotes.push({ ...note, hand }));
      });
      warnings.push('MIDI 含双轨但未标明左右手名称，已按音区高低自动分配右手（高音轨）与左手（低音轨），建议复核。');
    }
  } else {
    inferredHandsBySplit = true;
    for (const tr of tracks) {
      const explicitHand = inferHandFromTrackName(tr.name);
      for (const note of tr.notes) {
        const hand: Hand = explicitHand ?? (note.midi >= 60 ? 'right' : 'left');
        rawNotes.push({ ...note, hand });
      }
    }
  }

  if (inferredHandsBySplit) {
    warnings.push('MIDI 缺少明确的钢琴双手轨道标记，已按中央 C（C4）自动拆分左右手，复杂跨手段落请人工复核。');
  }
  if (keySignatures.length === 0) {
    warnings.push('MIDI 未包含调号元事件，已默认按 C 大调解析并推导升降号拼写（spelledPitch），建议复核。');
  } else {
    warnings.push('MIDI 不直接保存等音拼写（如 C♯ 与 D♭），已根据调号自动推导拼写音高，建议对照原谱复核。');
  }
  if (timeSignatures.length === 0) {
    warnings.push('MIDI 未包含拍号元事件，已默认按 4/4 拍划分小节。');
  }
  if (tempoMap.length === 0) {
    warnings.push('MIDI 未包含速度（Set Tempo）元事件，已采用默认速度 100 BPM。');
  }

  const title = tracks.find(tr => tr.name && !inferHandFromTrackName(tr.name))?.name || sanitizeFileTitle(fileName);
  const slug = sanitizeFileTitle(fileName)
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-|-$/g, '') || 'midi-score';

  return normalizeImportedScore({
    id: `imported-midi-${slug}-${Date.now().toString(36)}`,
    title,
    artist: '本地 MIDI 导入',
    sourceFileName: fileName,
    format: 'midi',
    sourcePpq,
    notes: rawNotes,
    keySignatures,
    timeSignatures,
    tempoMap: tempoMap.length > 0 ? tempoMap : [{ tick: 0, bpm: 100 }],
    pedalEvents,
    warnings,
    quantize: true,
  });
}
