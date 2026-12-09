import { describe, expect, it } from 'vitest';
import {
  importLocalScoreFile,
  parseMidiFile,
  parseMusicXmlText,
} from './index';
import { buildScoreNotation } from '@/render/notationModel';
import { resolveSongBindingsSafe } from '@/input';

function writeVarLen(value: number): number[] {
  const bytes = [value & 0x7f];
  let v = value >> 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

function makeTrackChunk(events: number[]): number[] {
  const body = [...events, 0x00, 0xff, 0x2f, 0x00];
  const len = body.length;
  return [
    0x4d, 0x54, 0x72, 0x6b, // MTrk
    (len >> 24) & 0xff, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff,
    ...body,
  ];
}

function buildSampleMidi(): Uint8Array {
  const ppq = 480;
  // Track 1: Right Hand (G major, 4/4, 100 BPM, 4 quarter notes: G4 B4 D5 G5)
  const t1Name = Array.from('Right Hand').map(c => c.charCodeAt(0));
  const track1 = makeTrackChunk([
    0x00, 0xff, 0x03, t1Name.length, ...t1Name,
    0x00, 0xff, 0x51, 0x03, 0x09, 0x27, 0xc0, // 600000 us = 100 BPM
    0x00, 0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08, // 4/4
    0x00, 0xff, 0x59, 0x02, 0x01, 0x00, // G major (1 sharp)
    0x00, 0xb0, 64, 127, // CC64 sustain down
    0x00, 0x90, 67, 84, ...writeVarLen(480), 0x80, 67, 0, // G4
    0x00, 0x90, 71, 82, ...writeVarLen(480), 0x80, 71, 0, // B4
    0x00, 0x90, 74, 86, ...writeVarLen(480), 0x80, 74, 0, // D5
    0x00, 0x90, 78, 88, ...writeVarLen(480), 0x80, 78, 0, // F#5
    0x00, 0xb0, 64, 0, // CC64 sustain up
  ]);

  // Track 2: Left Hand (G2 half, D3 half)
  const t2Name = Array.from('Left Hand').map(c => c.charCodeAt(0));
  const track2 = makeTrackChunk([
    0x00, 0xff, 0x03, t2Name.length, ...t2Name,
    0x00, 0x91, 43, 72, ...writeVarLen(960), 0x81, 43, 0, // G2
    0x00, 0x91, 50, 72, ...writeVarLen(960), 0x81, 50, 0, // D3
  ]);

  const header = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06,
    0x00, 0x01, // Format 1
    0x00, 0x02, // 2 tracks
    (ppq >> 8) & 0xff, ppq & 0xff,
  ];
  return new Uint8Array([...header, ...track1, ...track2]);
}

const SAMPLE_MUSICXML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>小步舞曲测试段</work-title></work>
  <identification><creator type="composer">Test Composer</creator></identification>
  <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>2</divisions>
        <key><fifths>-1</fifths><mode>major</mode></key>
        <time><beats>3</beats><beat-type>4</beat-type></time>
        <staves>2</staves>
      </attributes>
      <direction><sound tempo="108"/></direction>
      <note>
        <pitch><step>F</step><octave>4</octave></pitch>
        <duration>2</duration><voice>1</voice><staff>1</staff>
      </note>
      <note>
        <pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch>
        <duration>2</duration><voice>1</voice><staff>1</staff>
        <tie type="start"/>
      </note>
      <note>
        <pitch><step>B</step><alter>-1</alter><octave>4</octave></pitch>
        <duration>2</duration><voice>1</voice><staff>1</staff>
        <tie type="stop"/>
      </note>
      <backup><duration>6</duration></backup>
      <note>
        <pitch><step>F</step><octave>3</octave></pitch>
        <duration>6</duration><voice>2</voice><staff>2</staff>
      </note>
      <note>
        <chord/>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>6</duration><voice>2</voice><staff>2</staff>
      </note>
    </measure>
  </part>
</score-partwise>`;

describe('第十步：MIDI 与 MusicXML 本地导入与规范校验', () => {
  it('可解析双轨标准 MIDI 文件，保留调号、拍号、速度、CC64 并标记推导提示', () => {
    const midiBytes = buildSampleMidi();
    const result = parseMidiFile(midiBytes, 'g-major-demo.mid');

    expect(result.format).toBe('midi');
    expect(result.score.contentStatus).toBe('sourced');
    expect(result.score.keySignatures[0]).toEqual({ tick: 0, tonic: 'G', mode: 'major' });
    expect(result.score.timeSignatures[0]).toEqual({ tick: 0, numerator: 4, denominator: 4 });
    expect(result.score.tempoMap[0].bpm).toBe(100);
    expect(result.score.notes).toHaveLength(6);
    // 升号调 F#5 正确拼写为 F#5 而非 Gb5
    expect(result.score.notes.find(n => n.midi === 78)?.spelledPitch).toBe('F#5');
    expect(result.score.notes.filter(n => n.hand === 'right')).toHaveLength(4);
    expect(result.score.notes.filter(n => n.hand === 'left')).toHaveLength(2);
    expect(result.score.pedalEvents.length).toBeGreaterThanOrEqual(2);
    expect(result.warnings.some(w => w.includes('spelledPitch') || w.includes('拼写'))).toBe(true);

    // 可直接被双谱记谱模型构建无报错
    const notation = buildScoreNotation(result.score);
    expect(notation).toHaveLength(1);
  });

  it('可解析 MusicXML 文件，保留精确拼写音高、和弦与跨拍延音线合并', () => {
    const result = parseMusicXmlText(SAMPLE_MUSICXML, 'minuet.musicxml');

    expect(result.format).toBe('musicxml');
    expect(result.score.title).toBe('小步舞曲测试段');
    expect(result.score.artist).toBe('Test Composer');
    expect(result.score.keySignatures[0]).toEqual({ tick: 0, tonic: 'F', mode: 'major' });
    expect(result.score.timeSignatures[0]).toEqual({ tick: 0, numerator: 3, denominator: 4 });
    expect(result.score.tempoMap[0].bpm).toBe(108);

    // Bb4 跨拍连音合并为单一击键事件（960 tick，含 tieOffsetsTick: [480]）
    const bb4 = result.score.notes.filter(n => n.spelledPitch === 'Bb4');
    expect(bb4).toHaveLength(1);
    expect(bb4[0].durationTick).toBe(960);
    expect(bb4[0].tieOffsetsTick).toEqual([480]);

    // 左手双音和弦共享 chordId
    const leftNotes = result.score.notes.filter(n => n.hand === 'left');
    expect(leftNotes).toHaveLength(2);
    expect(leftNotes[0].chordId).toBeTruthy();
    expect(leftNotes[0].chordId).toBe(leftNotes[1].chordId);

    const notation = buildScoreNotation(result.score);
    expect(notation).toHaveLength(1);
  });

  it('对损坏文件、压缩 .mxl 或未知格式给出清晰可解释的中文错误', async () => {
    const fakeFile = (name: string, content: Uint8Array | string) => ({
      name,
      arrayBuffer: async (): Promise<ArrayBuffer> => {
        const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return copy.buffer;
      },
    });

    await expect(importLocalScoreFile(fakeFile('broken.mid', 'NOT_A_MIDI_FILE_12345'))).rejects.toThrow(/MThd/);
    await expect(importLocalScoreFile(fakeFile('compressed.mxl', 'PK\x03\x04dummy'))).rejects.toThrow(/\.mxl/);
    await expect(importLocalScoreFile(fakeFile('notes.txt', 'hello'))).rejects.toThrow(/不支持的文件格式/);
    await expect(importLocalScoreFile(fakeFile('empty.xml', '<other/>'))).rejects.toThrow(/score-partwise/);
  });

  it('超宽音域导入曲目通过 resolveSongBindingsSafe 安全降级而不崩溃', () => {
    const wideNotes = Array.from({ length: 30 }, (_, i) => ({
      midi: 48 + i,
      hand: 'right' as const,
    }));
    const safe = resolveSongBindingsSafe('split_hands', [], wideNotes, 4);
    expect(safe.bindings).toHaveLength(26);
    expect(safe.unmappedCount).toBe(4);
    expect(safe.totalRequired).toBe(30);
  });
});
