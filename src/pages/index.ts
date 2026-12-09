/**
 * 页面模块入口（Library、SongDetail、Practice、FreePlay、Settings）
 */

export type AppPageId = 'library' | 'song_detail' | 'practice' | 'free_play' | 'settings';

export const PAGES_MODULE_STATUS = 'ready' as const;

export { LibraryPage, type LibraryPageProps } from './Library';
export { SongDetailPage, type SongDetailPageProps } from './SongDetail';
export { ScorePlayer, type ScorePlayerProps } from './ScorePlayer';
export { FreePlayPage, type FreePlayPageProps } from './FreePlayPage';
export { SettingsPage, type SettingsPageProps } from './SettingsPage';
export { FreePlay, type PianoViewState } from './FreePlay';
