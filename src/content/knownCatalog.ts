/**
 * 全量曲目目录（内置 + 云端清单元数据），仅供测试与构建期校验使用。
 * 运行时应用不会导入本文件，因此不会把 47 首云端曲目的元数据打进首屏包。
 */

import { buildLazyPlayableLibraryEntry, type LibrarySongEntry } from './catalog';
import { BUILTIN_LIBRARY_CATALOG, SONG_CATALOG } from './builtinCatalog';
import { AUTHORIZED_LAZY_SONGS } from './generatedCatalog';

export const KNOWN_LIBRARY_CATALOG: readonly LibrarySongEntry[] = [
  ...BUILTIN_LIBRARY_CATALOG,
  ...AUTHORIZED_LAZY_SONGS.map(seed => buildLazyPlayableLibraryEntry(seed)),
];

/**
 * 已登记独立来源与验收记录的按需曲目。
 * 新入库但尚未补来源记录的曲目不参与逐音验收门禁，避免未完成内容混入发布校验。
 */
export const DOCUMENTED_LAZY_SONGS = AUTHORIZED_LAZY_SONGS.filter(
  seed => Boolean(seed.provenanceFile && seed.acceptanceRecordFile),
);

export const KNOWN_DOCUMENTED_LIBRARY_CATALOG: readonly LibrarySongEntry[] = [
  ...BUILTIN_LIBRARY_CATALOG,
  ...DOCUMENTED_LAZY_SONGS.map(seed => buildLazyPlayableLibraryEntry(seed)),
];

export { SONG_CATALOG };

export function getKnownSongEntry(songId: string): LibrarySongEntry {
  return KNOWN_LIBRARY_CATALOG.find(item => item.id === songId) ?? KNOWN_LIBRARY_CATALOG[0];
}
