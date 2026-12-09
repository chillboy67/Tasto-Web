import {
  fifthsToKeySignature,
  normalizeImportedScore,
  type ImportedScoreResult,
  type RawImportedNote,
} from './importNormalizer';
import type { Hand, KeySignatureEvent, StaffType, TempoEvent, TimeSignatureEvent } from './structure';

const PITCH_CLASS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

/**
 * 轻量级纯 TS XML 解析器：
 * 同时在浏览器与 Node/Vitest 无 DOM 环境下运行一致，不依赖外部解析库。
 */
function parseXmlTree(xml: string): XmlNode {
  const cleaned = xml
    .replace(/^\uFEFF/, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[\s\S]*?(?:\[[\s\S]*?\]\s*)?>/gi, '');

  const root: XmlNode = { tag: '__root__', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  const tokenRegex = /<(\/?)([A-Za-z0-9_:-]+)([^>]*?)(\/?)>|([^<]+)/g;

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(cleaned)) !== null) {
    if (match[5] !== undefined) {
      const top = stack.at(-1)!;
      top.text += decodeXmlEntities(match[5]);
      continue;
    }
    const isClosing = match[1] === '/';
    const tag = match[2];
    const attrStr = match[3] ?? '';
    const isSelfClosing = match[4] === '/';

    if (isClosing) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const attrs: Record<string, string> = {};
    const attrRegex = /([A-Za-z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrRegex.exec(attrStr)) !== null) {
      attrs[attrMatch[1]] = decodeXmlEntities(attrMatch[2] ?? attrMatch[3] ?? '');
    }

    const node: XmlNode = { tag, attrs, children: [], text: '' };
    stack.at(-1)!.children.push(node);
    if (!isSelfClosing) {
      stack.push(node);
    }
  }

  const docRoot = root.children[0];
  if (!docRoot) {
    throw new Error('XML 内容为空或格式无效，无法解析 MusicXML');
  }
  return docRoot;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function childOf(node: XmlNode | undefined, tag: string): XmlNode | undefined {
  return node?.children.find(child => child.tag === tag);
}

function childrenOf(node: XmlNode | undefined, tag: string): XmlNode[] {
  return node?.children.filter(child => child.tag === tag) ?? [];
}

function textOf(node: XmlNode | undefined, tag?: string): string {
  const target = tag ? childOf(node, tag) : node;
  return target?.text.trim() ?? '';
}

function alterToAccidental(alter: number): string {
  if (alter === 1) return '#';
  if (alter === 2) return '##';
  if (alter === -1) return 'b';
  if (alter === -2) return 'bb';
  return '';
}

function sanitizeTitle(fileName: string): string {
  return fileName.replace(/\.(musicxml|xml|mxl)$/i, '').replace(/[_-]+/g, ' ').trim() || '导入的 MusicXML 乐谱';
}

/**
 * 解析未压缩 MusicXML（`score-partwise`）文本并规范化为 `ScoreModel`。
 * 保留原始拼写音高（`spelledPitch`）、调号、拍号、速度、声部、谱表及跨拍/跨小节延音线（`<tie>`）。
 */
export function parseMusicXmlText(xmlText: string, fileName = 'imported.musicxml'): ImportedScoreResult {
  if (!xmlText.trim()) {
    throw new Error('MusicXML 文件为空');
  }

  const root = parseXmlTree(xmlText);
  if (root.tag === 'score-timewise') {
    throw new Error('当前支持标准 score-partwise 格式的 MusicXML，请在打谱软件中以 Partwise 格式导出');
  }
  if (root.tag !== 'score-partwise') {
    throw new Error(`根元素为 <${root.tag}>，不是有效的 MusicXML（score-partwise）文件`);
  }

  const workTitle = textOf(childOf(root, 'work'), 'work-title') || textOf(root, 'movement-title');
  const identification = childOf(root, 'identification');
  const composerNode = childrenOf(identification, 'creator').find(c => c.attrs.type === 'composer') ?? childOf(identification, 'creator');
  const composer = textOf(composerNode);

  const parts = childrenOf(root, 'part');
  if (parts.length === 0) {
    throw new Error('MusicXML 文件中缺少 <part> 乐器声部');
  }

  // 优先选择第一个声部（或含双谱表的钢琴声部）
  const pianoPart =
    parts.find(part =>
      childrenOf(part, 'measure').some(m => Number(textOf(childOf(m, 'attributes'), 'staves') || '1') >= 2),
    ) ?? parts[0];

  const warnings: string[] = [];
  if (parts.length > 1) {
    warnings.push(`文件包含 ${parts.length} 个乐器声部，已自动选取主钢琴声部导入。`);
  }

  let currentDivisions = 1;
  const targetDivisions = 480;
  let measureStartTick = 0;

  const keySignatures: KeySignatureEvent[] = [];
  const timeSignatures: TimeSignatureEvent[] = [];
  const tempoMap: TempoEvent[] = [];
  const rawNotes: RawImportedNote[] = [];

  // 追踪正在跨拍/跨小节延音的音符，用于合并 <tie type="start"> 与 <tie type="stop">
  const activeTies = new Map<string, { note: RawImportedNote; tieOffsets: number[] }>();

  const measures = childrenOf(pianoPart, 'measure');
  if (measures.length === 0) {
    throw new Error('MusicXML 声部中未包含任何 <measure> 小节');
  }

  let hasExplicitStaffSplit = false;
  let skippedGraceNotes = 0;

  for (const measure of measures) {
    let cursor = measureStartTick;
    let lastNoteStart = measureStartTick;
    let maxMeasureEnd = measureStartTick;

    for (const child of measure.children) {
      if (child.tag === 'attributes') {
        const divText = textOf(child, 'divisions');
        if (divText) {
          const parsedDiv = Number(divText);
          if (Number.isFinite(parsedDiv) && parsedDiv > 0) {
            currentDivisions = parsedDiv;
          }
        }
        const stavesText = textOf(child, 'staves');
        if (stavesText && Number(stavesText) >= 2) {
          hasExplicitStaffSplit = true;
        }
        const keyNode = childOf(child, 'key');
        if (keyNode) {
          const fifths = Number(textOf(keyNode, 'fifths') || '0');
          const modeText = textOf(keyNode, 'mode').toLowerCase();
          const mode: 'major' | 'minor' = modeText === 'minor' ? 'minor' : 'major';
          keySignatures.push(fifthsToKeySignature(fifths, mode, measureStartTick));
        }
        const timeNode = childOf(child, 'time');
        if (timeNode) {
          const beats = Number(textOf(timeNode, 'beats') || '4');
          const beatType = Number(textOf(timeNode, 'beat-type') || '4');
          if (beats > 0 && beatType > 0) {
            timeSignatures.push({ tick: measureStartTick, numerator: beats, denominator: beatType });
          }
        }
      } else if (child.tag === 'direction') {
        const soundNode = childOf(child, 'sound');
        const tempoAttr = soundNode?.attrs.tempo;
        if (tempoAttr) {
          const bpm = Number(tempoAttr);
          if (Number.isFinite(bpm) && bpm > 0) {
            tempoMap.push({ tick: cursor, bpm });
          }
        }
      } else if (child.tag === 'sound' && child.attrs.tempo) {
        const bpm = Number(child.attrs.tempo);
        if (Number.isFinite(bpm) && bpm > 0) {
          tempoMap.push({ tick: cursor, bpm });
        }
      } else if (child.tag === 'backup') {
        const dur = Number(textOf(child, 'duration') || '0');
        const ticks = Math.round((dur * targetDivisions) / currentDivisions);
        cursor = Math.max(measureStartTick, cursor - ticks);
      } else if (child.tag === 'forward') {
        const dur = Number(textOf(child, 'duration') || '0');
        const ticks = Math.round((dur * targetDivisions) / currentDivisions);
        cursor += ticks;
        if (cursor > maxMeasureEnd) maxMeasureEnd = cursor;
      } else if (child.tag === 'note') {
        if (childOf(child, 'grace')) {
          skippedGraceNotes++;
          continue;
        }
        const isChord = Boolean(childOf(child, 'chord'));
        const isRest = Boolean(childOf(child, 'rest'));
        const durVal = Number(textOf(child, 'duration') || '0');
        const durationTick = Math.max(0, Math.round((durVal * targetDivisions) / currentDivisions));

        const startTick = isChord ? lastNoteStart : cursor;
        if (!isChord) {
          lastNoteStart = startTick;
          cursor += durationTick;
        }
        if (startTick + durationTick > maxMeasureEnd) {
          maxMeasureEnd = startTick + durationTick;
        }

        if (isRest || durationTick <= 0) continue;

        const pitchNode = childOf(child, 'pitch');
        if (!pitchNode) continue;
        const step = textOf(pitchNode, 'step').toUpperCase();
        const alter = Number(textOf(pitchNode, 'alter') || '0');
        const octave = Number(textOf(pitchNode, 'octave') || '4');
        if (!(step in PITCH_CLASS)) continue;

        const midi = (octave + 1) * 12 + PITCH_CLASS[step] + alter;
        const spelledPitch = `${step}${alterToAccidental(alter)}${octave}`;

        const staffNum = Number(textOf(child, 'staff') || '0');
        const hand: Hand =
          staffNum === 2
            ? 'left'
            : staffNum === 1
              ? 'right'
              : midi >= 60
                ? 'right'
                : 'left';
        const staff: StaffType = hand === 'left' ? 'bass' : 'treble';
        const voice = Number(textOf(child, 'voice') || '1') || 1;

        const ties = childrenOf(child, 'tie').map(t => t.attrs.type);
        const hasTieStop = ties.includes('stop');
        const hasTieStart = ties.includes('start');
        const tieKey = `${hand}:${midi}`;

        if (hasTieStop && activeTies.has(tieKey)) {
          const pending = activeTies.get(tieKey)!;
          const offset = startTick - pending.note.startTick;
          if (offset > 0) pending.tieOffsets.push(offset);
          pending.note.durationTick = Math.max(pending.note.durationTick, startTick + durationTick - pending.note.startTick);
          pending.note.tieOffsetsTick = [...pending.tieOffsets];
          if (!hasTieStart) {
            activeTies.delete(tieKey);
          }
          continue;
        }

        const noteObj: RawImportedNote = {
          midi,
          spelledPitch,
          startTick,
          durationTick,
          hand,
          staff,
          voice,
          velocity: hand === 'right' ? 80 : 70,
        };
        rawNotes.push(noteObj);

        if (hasTieStart) {
          activeTies.set(tieKey, { note: noteObj, tieOffsets: [] });
        }
      }
    }

    const activeTimeSig = timeSignatures.at(-1) ?? { tick: 0, numerator: 4, denominator: 4 };
    const fullBarTicks = Math.round((targetDivisions * 4 * activeTimeSig.numerator) / activeTimeSig.denominator);
    const barSpan = Math.max(maxMeasureEnd - measureStartTick, fullBarTicks);
    measureStartTick += barSpan;
  }

  if (rawNotes.length === 0) {
    throw new Error('MusicXML 文件中未提取到有效音符');
  }
  if (!hasExplicitStaffSplit) {
    warnings.push('MusicXML 未声明双谱表（<staves>2</staves>），已按中央 C（C4）自动分配左右手。');
  }
  if (skippedGraceNotes > 0) {
    warnings.push(`已跳过 ${skippedGraceNotes} 个装饰倚音（grace note），主干音符与时值已完整保留。`);
  }
  if (tempoMap.length === 0) {
    warnings.push('MusicXML 未指定速度标记，已采用默认速度 90 BPM。');
  }

  const title = workTitle || sanitizeTitle(fileName);
  const slug = sanitizeTitle(fileName)
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-|-$/g, '') || 'musicxml-score';

  return normalizeImportedScore({
    id: `imported-mxml-${slug}-${Date.now().toString(36)}`,
    title,
    artist: composer || '本地 MusicXML 导入',
    sourceFileName: fileName,
    format: 'musicxml',
    sourcePpq: targetDivisions,
    notes: rawNotes,
    keySignatures,
    timeSignatures,
    tempoMap: tempoMap.length > 0 ? tempoMap : [{ tick: 0, bpm: 90 }],
    warnings,
    quantize: true,
  });
}
