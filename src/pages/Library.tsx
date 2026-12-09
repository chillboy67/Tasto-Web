import { useMemo, useRef, useState } from 'react';
import {
  DIFFICULTY_OPTIONS,
  filterLibrarySongs,
  formatDurationClock,
  getContentStatusDisplay,
  SONG_CATEGORIES,
  type LibraryAvailabilityFilter,
  type LibrarySongEntry,
  type LibrarySyncStatus,
  type SongCategoryId,
  type SongDifficultyFilter,
} from '@/content';
import { importLocalScoreFile } from '@/score';
import type { ImportedScoreRecord, PracticeSessionRecord } from '@/storage';
import { THEME_PRESETS } from '@/theme';

export interface LibraryPageProps {
  songs: readonly LibrarySongEntry[];
  activeSongId: string;
  practiceHistory?: readonly PracticeSessionRecord[];
  catalogStatus?: LibrarySyncStatus;
  catalogError?: string;
  catalogVersion?: string;
  builtinSongCount?: number;
  onRetryCatalog?: () => void;
  onSelectDetail: (songId: string) => void;
  onStartPractice: (songId: string, clipId: string | null) => void;
  onImportScore?: (record: ImportedScoreRecord) => void;
  onDeleteImportedScore?: (songId: string) => void;
  onDeletePracticeRecord?: (recordId: string) => void;
  onClearPracticeHistory?: () => void;
  onOpenFreePlay: () => void;
  onOpenSettings: () => void;
}

const AVAILABILITY_OPTIONS: readonly { id: LibraryAvailabilityFilter; label: string }[] = [
  { id: 'all', label: '全部状态' },
  { id: 'playable', label: '可跟练' },
  { id: 'candidate', label: '待收录' },
];

const QUICK_START_PICKS: readonly {
  songId: string;
  clipId: string | null;
  tagline: string;
  actionLabel: string;
}[] = [
  {
    songId: 'pachelbel-canon-d',
    clipId: 'canon-main-theme',
    tagline: '古典入门首选 · 暖光主题 · 键盘全覆盖 · 内置离线可用',
    actionLabel: '弹经典主旋律',
  },
  {
    songId: 'study-night-cruise',
    clipId: null,
    tagline: '原创 4 小节 · 左右手各 6 键 · 极易上手 · 内置离线可用',
    actionLabel: '30 秒上手',
  },
  {
    songId: 'study-warm-lamp',
    clipId: null,
    tagline: '原创民谣小品 · 节奏舒缓 · 键盘全覆盖 · 内置离线可用',
    actionLabel: '弹暖灯民谣',
  },
];

export function LibraryPage({
  songs,
  activeSongId,
  practiceHistory = [],
  catalogStatus = 'cloud',
  catalogError = '',
  catalogVersion,
  builtinSongCount = 0,
  onRetryCatalog,
  onSelectDetail,
  onStartPractice,
  onImportScore,
  onDeleteImportedScore,
  onDeletePracticeRecord,
  onClearPracticeHistory,
  onOpenFreePlay,
  onOpenSettings,
}: LibraryPageProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<SongCategoryId>('all');
  const [availability, setAvailability] = useState<LibraryAvailabilityFilter>('all');
  const [difficulty, setDifficulty] = useState<SongDifficultyFilter>('all');
  const [keyboardOnly, setKeyboardOnly] = useState(false);
  const [showQuickStart, setShowQuickStart] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [importFeedback, setImportFeedback] = useState<{
    songId: string;
    title: string;
    fileName: string;
    warnings: string[];
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleFileSelected(file: File | undefined) {
    if (!file) return;
    setImporting(true);
    setImportError('');
    setImportFeedback(null);
    try {
      const result = await importLocalScoreFile(file);
      const record: ImportedScoreRecord = {
        id: result.score.id,
        importedAt: new Date().toISOString(),
        fileName: result.sourceFileName,
        format: result.format,
        score: result.score,
        warnings: result.warnings,
      };
      onImportScore?.(record);
      setImportFeedback({
        songId: result.score.id,
        title: result.score.title,
        fileName: result.sourceFileName,
        warnings: result.warnings,
      });
    } catch (error) {
      setImportError(error instanceof Error ? error.message : '导入乐谱失败，请检查文件格式');
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  const categoryCounts = useMemo(() => {
    const counts: Record<SongCategoryId, number> = {
      all: songs.length,
      classical: 0,
      mandopop: 0,
      jpop_acg: 0,
      western_pop: 0,
      imported: 0,
    };
    for (const song of songs) {
      counts[song.category] += 1;
    }
    return counts;
  }, [songs]);

  const playableCount = useMemo(() => songs.filter(song => song.playable).length, [songs]);
  const candidateCount = songs.length - playableCount;
  const effectiveAvailability: LibraryAvailabilityFilter =
    candidateCount === 0 && availability === 'candidate' ? 'all' : availability;

  const filteredSongs = useMemo(
    () =>
      filterLibrarySongs(songs, {
        search,
        category,
        availability: effectiveAvailability,
        difficulty,
        keyboardOnly,
      }),
    [songs, search, category, effectiveAvailability, difficulty, keyboardOnly],
  );

  const quickStartItems = useMemo(
    () =>
      QUICK_START_PICKS.map(pick => {
        const song = songs.find(item => item.id === pick.songId && item.playable);
        if (!song) return null;
        return { ...pick, song };
      }).filter((item): item is NonNullable<typeof item> => item !== null),
    [songs],
  );

  const hasFilters =
    Boolean(search.trim()) ||
    category !== 'all' ||
    effectiveAvailability !== 'all' ||
    difficulty !== 'all' ||
    keyboardOnly;

  return (
    <section className="library-page panel" aria-label="曲库">
      <div className="library-hero">
        <div>
          <h2 className="page-title">曲库与选曲</h2>
          <p className="page-lead">
            {candidateCount > 0
              ? `当前收录 ${playableCount} 首可跟练曲目与 ${candidateCount} 首待收录曲目。`
              : `当前收录 ${playableCount} 首完整曲目，可直接跟练，并支持本地导入 MIDI / MusicXML。`}
          </p>
        </div>
        <div className="library-hero-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept=".mid,.midi,.musicxml,.xml"
            aria-label="选择本地 MIDI 或 MusicXML 文件"
            hidden
            onChange={event => void handleFileSelected(event.target.files?.[0])}
          />
          <button
            type="button"
            className="btn-primary"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
          >
            {importing ? '正在解析乐谱…' : '导入 MIDI / MusicXML'}
          </button>
          <button type="button" className="btn-secondary" onClick={onOpenFreePlay}>
            进入自由弹奏
          </button>
          <button type="button" className="btn-secondary" onClick={onOpenSettings}>
            键位与主题设置
          </button>
        </div>
      </div>

      <div
        className={`catalog-status-bar is-${catalogStatus}`}
        data-catalog-status={catalogStatus}
        data-catalog-version={catalogVersion ?? ''}
        role="status"
      >
        <span className="catalog-status-text">
          {catalogStatus === 'loading' && '正在同步云端曲库清单…'}
          {catalogStatus === 'cloud' &&
            `云端曲库已就绪（共 ${songs.length} 首，内置 ${builtinSongCount} 首可离线跟练）。`}
          {catalogStatus === 'cached' &&
            `云端清单暂时不可达，已使用本机缓存的曲库清单${catalogVersion ? `（${catalogVersion}）` : ''}；已下载曲目仍可离线跟练。`}
          {catalogStatus === 'offline' &&
            `云端曲库暂不可用，当前仅显示 ${builtinSongCount} 首内置入门曲目，全部可离线打开与跟练。`}
          {catalogStatus !== 'cloud' && catalogError && catalogStatus !== 'loading' && (
            <small className="catalog-status-detail">{catalogError}</small>
          )}
        </span>
        {(catalogStatus === 'offline' || catalogStatus === 'cached') && onRetryCatalog && (
          <button type="button" className="btn-ghost" onClick={onRetryCatalog}>
            重新同步云端曲库
          </button>
        )}
      </div>

      {showQuickStart && quickStartItems.length > 0 && (
        <div className="quick-start-strip" aria-label="新手快速上手推荐">
          <div className="quick-start-head">
            <div>
              <strong>快速上手推荐</strong>
              <span>初次体验建议选这 3 首电脑键盘全覆盖曲目，直接进入「等待弹对」或「示范播放」</span>
            </div>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setShowQuickStart(false)}
            >
              收起推荐
            </button>
          </div>
          <div className="quick-start-grid">
            {quickStartItems.map(({ song, clipId, tagline, actionLabel }) => {
              const moodTokens = THEME_PRESETS[song.mood];
              return (
                <div key={song.id} className="quick-start-card">
                  <div className="quick-start-meta">
                    <span
                      className="quick-start-dot"
                      aria-hidden="true"
                      style={{
                        background: `linear-gradient(135deg, ${moodTokens.leftHand}, ${moodTokens.rightHand})`,
                      }}
                    />
                    <strong>{song.title}</strong>
                    <small>{song.artist}</small>
                  </div>
                  <p>{tagline}</p>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => onStartPractice(song.id, clipId)}
                  >
                    {actionLabel}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="import-privacy-bar">
        <span>
          本地导入支持标准 <code>.mid / .midi / .musicxml / .xml</code>，仅在本机解析，不上传或公开分享。
        </span>
        <a href={`${import.meta.env.BASE_URL}songs/CATALOG_SCREENING_30.md`} target="_blank" rel="noreferrer">
          查看曲目来源与筛选记录
        </a>
      </div>

      {importError && (
        <div className="import-feedback is-error" role="alert">
          <strong>导入失败：</strong>
          <span>{importError}</span>
        </div>
      )}

      {importFeedback && (
        <div className="import-feedback is-success" role="status">
          <div className="import-feedback-head">
            <div>
              <strong>已导入「{importFeedback.title}」</strong>
              <span>（来源文件：{importFeedback.fileName}）</span>
            </div>
            <div className="import-feedback-actions">
              <button
                type="button"
                className="btn-primary"
                onClick={() => onStartPractice(importFeedback.songId, null)}
              >
                立即开始跟练
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setImportFeedback(null)}
              >
                关闭提示
              </button>
            </div>
          </div>
          {importFeedback.warnings.length > 0 && (
            <ul className="import-warning-list" aria-label="导入推导待核提示">
              {importFeedback.warnings.map(warning => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {practiceHistory.length > 0 && (
        <details className="library-history-panel">
          <summary>
            本机练习记录（共 {practiceHistory.length} 次 · 最近一次：{practiceHistory[0].songTitle} {practiceHistory[0].totalScore} 分 / {practiceHistory[0].grade}）
          </summary>
          <div className="history-table-wrap">
            <table className="history-table" aria-label="本机练习历史记录">
              <thead>
                <tr>
                  <th>时间</th>
                  <th>曲目与区间</th>
                  <th>模式 / 手部 / 速度</th>
                  <th>音准 / 节奏</th>
                  <th>综合得分</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {practiceHistory.slice(0, 12).map(record => (
                  <tr key={record.id}>
                    <td>{record.recordedAt.slice(0, 16).replace('T', ' ')}</td>
                    <td>
                      <strong>{record.songTitle}</strong>
                      <small>{record.rangeLabel}</small>
                    </td>
                    <td>
                      {record.mode === 'free_follow' ? '自由跟弹' : '等待弹对'} ·{' '}
                      {record.hand === 'left' ? '仅左手' : record.hand === 'right' ? '仅右手' : '双手'} ·{' '}
                      {Math.round(record.tempoScale * 100)}%
                    </td>
                    <td>
                      音准 {record.pitchAccuracy}%
                      {record.timingAccuracy !== null ? ` · 节奏 ${record.timingAccuracy}%` : ''}
                    </td>
                    <td>
                      <strong>{record.totalScore}</strong> ({record.grade})
                    </td>
                    <td>
                      {onDeletePracticeRecord && (
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => onDeletePracticeRecord(record.id)}
                        >
                          删除
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {onClearPracticeHistory && (
              <div className="history-footer-actions">
                <button type="button" className="btn-ghost" onClick={onClearPracticeHistory}>
                  清空全部练习记录
                </button>
              </div>
            )}
          </div>
        </details>
      )}

      <div className="library-filters" role="search" aria-label="曲库搜索与筛选">
        <div className="library-search-row">
          <label className="library-search-field">
            <span className="sr-only">搜索歌曲</span>
            <input
              type="search"
              aria-label="搜索歌曲"
              placeholder="搜索曲名、作者、调性、拍号、谱面版本或分类…"
              value={search}
              onChange={event => setSearch(event.target.value)}
            />
          </label>
          {search && (
            <button type="button" className="btn-ghost" onClick={() => setSearch('')}>
              清空
            </button>
          )}
          {candidateCount > 0 && (
            <div className="segmented-filter" role="group" aria-label="曲目可用状态筛选">
              {AVAILABILITY_OPTIONS.map(option => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={effectiveAvailability === option.id}
                  onClick={() => setAvailability(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="category-tabs" role="tablist" aria-label="歌曲分类">
          {SONG_CATEGORIES.map(item => {
            const active = category === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-category={item.id}
                onClick={() => setCategory(item.id)}
              >
                <span>{item.label}</span>
                <small>{categoryCounts[item.id]}</small>
              </button>
            );
          })}
        </div>

        <div className="library-subfilters">
          <div className="segmented-filter" role="group" aria-label="曲目难度筛选">
            {DIFFICULTY_OPTIONS.map(option => (
              <button
                key={option.id}
                type="button"
                aria-pressed={difficulty === option.id}
                data-difficulty={option.id}
                onClick={() => setDifficulty(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <label className="keyboard-friendly-toggle">
            <input
              type="checkbox"
              checked={keyboardOnly}
              onChange={event => setKeyboardOnly(event.target.checked)}
            />
            <span>仅看电脑键盘全覆盖</span>
          </label>
        </div>
      </div>

      <div className="library-status-bar">
        <span role="status">
          共显示 {filteredSongs.length} / {songs.length} 首曲目
        </span>
        {hasFilters && (
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              setSearch('');
              setCategory('all');
              setAvailability('all');
              setDifficulty('all');
              setKeyboardOnly(false);
            }}
          >
            重置筛选
          </button>
        )}
      </div>

      {filteredSongs.length === 0 ? (
        <div className="library-empty" role="status">
          <p>没有匹配当前条件的曲目。</p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setSearch('');
              setCategory('all');
              setAvailability('all');
              setDifficulty('all');
              setKeyboardOnly(false);
            }}
          >
            查看全部曲目
          </button>
        </div>
      ) : (
        <div className="song-card-grid" aria-label="曲库列表">
          {filteredSongs.map(song => {
            const status = getContentStatusDisplay(song.contentStatus, song.hasFullScore);
            const moodTokens = THEME_PRESETS[song.mood];
            const isSelected = song.id === activeSongId;

            return (
              <article
                key={song.id}
                className={`song-card${song.playable ? ' is-playable' : ' is-candidate'}${isSelected ? ' is-selected' : ''}`}
                data-song-id={song.id}
                data-category={song.category}
                data-content-status={song.contentStatus}
                data-playable={song.playable ? 'true' : 'false'}
              >
                <div
                  className="song-card-accent"
                  aria-hidden="true"
                  style={{
                    background: `linear-gradient(90deg, ${moodTokens.backgroundTop} 0%, ${moodTokens.leftHand} 52%, ${moodTokens.rightHand} 100%)`,
                  }}
                />

                <div className="song-card-top">
                  <div className="song-card-tags">
                    <span className="meta-tag">{song.categoryLabel}</span>
                    <span className={`meta-tag is-difficulty-${song.difficulty}`}>
                      {song.difficultyLabel}
                    </span>
                    {song.keyboardFullCoverage && (
                      <span className="meta-tag is-subtle" title="全曲左右手音高均落在电脑键盘分区容量内">
                        键盘全覆盖
                      </span>
                    )}
                    {song.isImported && <span className="meta-tag is-subtle">{song.heatTag}</span>}
                  </div>
                  <span
                    className={`status-pill is-${status.tone}`}
                    data-content-status={song.contentStatus}
                    title={status.description}
                  >
                    {status.label}
                  </span>
                </div>

                <div className="song-card-heading">
                  <button
                    type="button"
                    className="song-card-title-btn"
                    onClick={() => onSelectDetail(song.id)}
                  >
                    <h3>{song.title}</h3>
                  </button>
                  <p className="song-card-artist">
                    {song.artist}
                    <span className="mood-dot-label">
                      <i
                        aria-hidden="true"
                        style={{
                          background: `linear-gradient(135deg, ${moodTokens.leftHand}, ${moodTokens.rightHand})`,
                        }}
                      />
                      {moodTokens.label}主题
                    </span>
                  </p>
                </div>

                <dl className="song-card-specs">
                  <div>
                    <dt>调性</dt>
                    <dd>{song.keyDisplay}</dd>
                  </div>
                  <div>
                    <dt>拍号</dt>
                    <dd>{song.timeSignatureDisplay}</dd>
                  </div>
                  <div>
                    <dt>速度</dt>
                    <dd>{song.bpmDisplay}</dd>
                  </div>
                  <div>
                    <dt>谱面版本</dt>
                    <dd>{song.scoreVersion}</dd>
                  </div>
                </dl>

                {song.playable ? (
                  <div className="song-card-entries">
                    <div className="song-card-range-summary">
                      <span>
                        完整曲 {song.totalMeasures} 小节 · {formatDurationClock(song.durationSeconds)}
                      </span>
                      <span>{song.clips.length} 个片段</span>
                    </div>
                    <div className="song-card-actions">
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => onStartPractice(song.id, null)}
                      >
                        完整曲跟练
                      </button>
                      {song.clips.map(clip => (
                        <button
                          key={clip.id}
                          type="button"
                          className="btn-secondary"
                          onClick={() => onStartPractice(song.id, clip.id)}
                        >
                          片段：{clip.shortLabel}
                        </button>
                      ))}
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => onSelectDetail(song.id)}
                      >
                        详情
                      </button>
                      {song.isImported && onDeleteImportedScore && (
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => onDeleteImportedScore(song.id)}
                        >
                          移除
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="song-card-entries">
                    <p className="song-card-candidate-note">{song.snapshotNote}</p>
                    <div className="song-card-actions">
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => onSelectDetail(song.id)}
                      >
                        查看详情
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={onOpenFreePlay}
                      >
                        去自由弹奏
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
