import { parseMidiFile } from './midiImport';
import { parseMusicXmlText } from './musicXmlImport';
import type { ImportedScoreResult } from './importNormalizer';

export const SUPPORTED_IMPORT_EXTENSIONS = ['.mid', '.midi', '.musicxml', '.xml'] as const;

export function detectImportFormat(fileName: string, bytes?: Uint8Array): 'midi' | 'musicxml' | 'mxl' | 'unknown' {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.mid') || lower.endsWith('.midi')) return 'midi';
  if (lower.endsWith('.musicxml') || lower.endsWith('.xml')) return 'musicxml';
  if (lower.endsWith('.mxl')) return 'mxl';
  if (bytes && bytes.byteLength >= 4) {
    const head = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    if (head === 'MThd') return 'midi';
    if (head === 'PK\x03\x04') return 'mxl';
    const textHead = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 64)).trimStart();
    if (textHead.startsWith('<?xml') || textHead.startsWith('<score-partwise')) return 'musicxml';
  }
  return 'unknown';
}

/**
 * 统一本地文件导入入口：仅在浏览器本机解析，不上传任何用户文件。
 */
export async function importLocalScoreFile(file: Pick<File, 'name' | 'arrayBuffer'>): Promise<ImportedScoreResult> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const format = detectImportFormat(file.name, bytes);

  if (format === 'midi') {
    return parseMidiFile(bytes, file.name);
  }
  if (format === 'musicxml') {
    const text = new TextDecoder('utf-8').decode(bytes);
    return parseMusicXmlText(text, file.name);
  }
  if (format === 'mxl') {
    throw new Error('暂不支持压缩版 .mxl 包，请先解压为 .musicxml / .xml 或导出标准 .mid 文件后再导入');
  }
  throw new Error('不支持的文件格式，请选择标准 MIDI（.mid / .midi）或未压缩 MusicXML（.musicxml / .xml）文件');
}

export * from './importNormalizer';
export { parseMidiFile } from './midiImport';
export { parseMusicXmlText } from './musicXmlImport';
