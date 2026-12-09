import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  buildImportedLibraryEntry,
  BUILTIN_LIBRARY_CATALOG,
  clearLoadedScoreCache,
  fetchCloudLibrary,
  getDefaultScoreBaseUrl,
  getScoreBaseUrl,
  isScoreBaseUrlCustomized,
  loadLibrarySongScore,
  mergeLibraryEntries,
  readCachedLibrary,
  setScoreBaseUrlOverride,
  type LibrarySongEntry,
  type LibrarySyncStatus,
} from '@/content';
import type { ScoreModel } from '@/score';
import {
  FreePlayPage,
  LibraryPage,
  ScorePlayer,
  SettingsPage,
  SongDetailPage,
  type AppPageId,
} from '@/pages';
import {
  clearScoreCache,
  createDefaultPracticeSettings,
  loadPracticeSettings,
  localDataStore,
  savePracticeSettings,
  type ImportedScoreRecord,
  type PracticeSessionRecord,
  type PracticeSettings,
} from '@/storage';
import {
  applyThemeToDocument,
  resolveTheme,
  restoreAutoTheme,
  selectFixedTheme,
  THEME_MOODS,
  THEME_PRESETS,
  type ThemeMood,
} from '@/theme';
import './App.css';

export interface AppProps {
  initialPage?: AppPageId;
  initialSongId?: string;
  initialClipId?: string | null;
}

export function App({
  initialPage = 'library',
  initialSongId = BUILTIN_LIBRARY_CATALOG[0].id,
  initialClipId = null,
}: AppProps) {
  const [settings, setSettings] = useState<PracticeSettings>(() => loadPracticeSettings());
  const [importedRecords, setImportedRecords] = useState<ImportedScoreRecord[]>([]);
  const [practiceHistory, setPracticeHistory] = useState<PracticeSessionRecord[]>([]);
  const [loadedScores, setLoadedScores] = useState<Record<string, ScoreModel>>({});
  const [cloudEntries, setCloudEntries] = useState<readonly LibrarySongEntry[]>([]);
  const [libraryStatus, setLibraryStatus] = useState<LibrarySyncStatus>('loading');
  const [libraryError, setLibraryError] = useState('');
  const [catalogVersion, setCatalogVersion] = useState<string | undefined>(undefined);
  const [scoreBaseUrl, setScoreBaseUrl] = useState(() => getScoreBaseUrl());
  const [loadingSongId, setLoadingSongId] = useState<string | null>(null);
  const [loadSongError, setLoadSongError] = useState('');
  const [page, setPage] = useState<AppPageId>(initialPage);
  const [previousPage, setPreviousPage] = useState<Exclude<AppPageId, 'settings'>>(
    initialPage === 'settings' ? 'library' : initialPage,
  );
  const [selectedSongId, setSelectedSongId] = useState<string>(initialSongId);
  const [lastPlayableSongId, setLastPlayableSongId] = useState<string>(() => {
    const initial =
      BUILTIN_LIBRARY_CATALOG.find(item => item.id === initialSongId) ?? BUILTIN_LIBRARY_CATALOG[0];
    return initial.playable ? initial.id : BUILTIN_LIBRARY_CATALOG[0].id;
  });
  const [practiceClipId, setPracticeClipId] = useState<string | null>(initialClipId);
  const themePopoverRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const clampPopoverPanel = (popover: HTMLDetailsElement) => {
      const panel = popover.querySelector<HTMLElement>('.popover-panel');
      if (!panel) return;
      if (!popover.open) {
        panel.style.removeProperty('--popover-shift-x');
        return;
      }
      panel.style.setProperty('--popover-shift-x', '0px');
      const rect = panel.getBoundingClientRect();
      const pad = 12;
      const vw = window.innerWidth;
      let shift = 0;
      if (rect.left < pad) {
        shift = pad - rect.left;
      } else if (rect.right > vw - pad) {
        shift = vw - pad - rect.right;
      }
      panel.style.setProperty('--popover-shift-x', `${Math.round(shift)}px`);
    };

    const handleToggle = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLDetailsElement) || !target.classList.contains('control-popover')) {
        return;
      }
      if (target.open) {
        document.querySelectorAll<HTMLDetailsElement>('details.control-popover[open]').forEach(other => {
          if (other !== target) {
            other.open = false;
          }
        });
      }
      clampPopoverPanel(target);
    };

    const handleResize = () => {
      document.querySelectorAll<HTMLDetailsElement>('details.control-popover[open]').forEach(clampPopoverPanel);
    };

    const handleOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      document.querySelectorAll<HTMLDetailsElement>('details.control-popover[open]').forEach(popover => {
        if (!popover.contains(target)) {
          popover.open = false;
        }
      });
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      document.querySelectorAll<HTMLDetailsElement>('details.control-popover[open]').forEach(popover => {
        popover.open = false;
      });
    };

    document.addEventListener('toggle', handleToggle, true);
    window.addEventListener('resize', handleResize);
    document.addEventListener('pointerdown', handleOutsidePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('toggle', handleToggle, true);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('pointerdown', handleOutsidePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      localDataStore.listImportedScores(),
      localDataStore.listPracticeRecords(),
    ]).then(([imports, records]) => {
      if (!active) return;
      setImportedRecords(imports);
      setPracticeHistory(records);
    });
    return () => {
      active = false;
    };
  }, []);

  const refreshLibraryCatalog = useCallback(() => {
    let active = true;
    setLibraryStatus('loading');
    setLibraryError('');
    void (async () => {
      const cached = await readCachedLibrary(scoreBaseUrl);
      if (active && cached) {
        setCloudEntries(cached.entries);
        setCatalogVersion(cached.catalogVersion);
        setLibraryStatus('cached');
      }
      const fresh = await fetchCloudLibrary({ baseUrl: scoreBaseUrl });
      if (!active) return;
      setCloudEntries(fresh.entries);
      setCatalogVersion(fresh.catalogVersion);
      if (fresh.status === 'cloud') {
        setLibraryStatus('cloud');
        setLibraryError('');
      } else if (fresh.status === 'cached') {
        setLibraryStatus('cached');
        setLibraryError(fresh.error ?? '');
      } else {
        setLibraryStatus('offline');
        setLibraryError(fresh.error ?? '云端曲库暂不可用，当前仅显示内置曲目。');
      }
    })();
    return () => {
      active = false;
    };
  }, [scoreBaseUrl]);

  useEffect(() => refreshLibraryCatalog(), [refreshLibraryCatalog]);

  const allSongs: readonly LibrarySongEntry[] = useMemo(() => {
    const importedEntries = importedRecords.map(record =>
      buildImportedLibraryEntry({
        score: record.score,
        fileName: record.fileName,
        format: record.format,
        importedAt: record.importedAt,
        warnings: record.warnings,
      }),
    );
    return mergeLibraryEntries(BUILTIN_LIBRARY_CATALOG, cloudEntries, importedEntries);
  }, [cloudEntries, importedRecords]);

  const playableSongs = useMemo(() => allSongs.filter(song => song.playable), [allSongs]);

  const findSong = useCallback(
    (songId: string) => allSongs.find(item => item.id === songId) ?? allSongs[0],
    [allSongs],
  );

  const currentSong = findSong(selectedSongId);
  const practiceSong = currentSong.playable
    ? currentSong
    : findSong(lastPlayableSongId);
  const practiceScore = practiceSong.score ?? loadedScores[practiceSong.id];

  const songMood = currentSong.mood;
  const resolvedTheme = resolveTheme(settings.themeMode, songMood, settings.fixedThemeMood);

  const updateSettings = useCallback((patch: Partial<PracticeSettings>) => {
    setSettings(previous => ({ ...previous, ...patch }));
  }, []);

  const resetAllSettings = useCallback(() => {
    setSettings(createDefaultPracticeSettings());
  }, []);

  useEffect(() => {
    savePracticeSettings(settings);
  }, [settings]);

  useLayoutEffect(() => {
    applyThemeToDocument(resolvedTheme, settings.themeMode);
  }, [resolvedTheme, settings.themeMode]);

  const navigateTo = useCallback(
    (nextPage: AppPageId) => {
      if (nextPage === 'settings' && page !== 'settings') {
        setPreviousPage(page);
      }
      setPage(nextPage);
    },
    [page],
  );

  const openDetail = useCallback((songId: string) => {
    const target = findSong(songId);
    setSelectedSongId(target.id);
    if (target.playable) {
      setLastPlayableSongId(target.id);
    }
    setPage('song_detail');
  }, [findSong]);

  const ensureScoreLoaded = useCallback(
    (target: LibrarySongEntry) => {
      if (target.score || loadedScores[target.id]) {
        setLoadSongError('');
        setLoadingSongId(null);
        return;
      }
      setLoadingSongId(target.id);
      setLoadSongError('');
      void loadLibrarySongScore(target)
        .then(parsed => {
          setLoadedScores(prev => ({ ...prev, [target.id]: parsed }));
          setLoadingSongId(current => (current === target.id ? null : current));
        })
        .catch(err => {
          setLoadSongError(err instanceof Error ? err.message : '曲谱加载失败');
          setLoadingSongId(current => (current === target.id ? null : current));
        });
    },
    [loadedScores],
  );

  useEffect(() => {
    if (
      page === 'practice' &&
      practiceSong.playable &&
      !practiceScore &&
      loadingSongId !== practiceSong.id &&
      !loadSongError
    ) {
      ensureScoreLoaded(practiceSong);
    }
  }, [page, practiceSong, practiceScore, loadingSongId, loadSongError, ensureScoreLoaded]);

  const startPractice = useCallback(
    (songId: string, clipId: string | null) => {
      const target = findSong(songId);
      if (!target.playable) {
        setSelectedSongId(target.id);
        setPage('song_detail');
        return;
      }
      setSelectedSongId(target.id);
      setLastPlayableSongId(target.id);
      setPracticeClipId(clipId);
      setPage('practice');
      ensureScoreLoaded(target);
    },
    [findSong, ensureScoreLoaded],
  );

  const handleSaveImportedScore = useCallback((record: ImportedScoreRecord) => {
    setImportedRecords(prev => [record, ...prev.filter(item => item.id !== record.id)]);
    void localDataStore.saveImportedScore(record);
  }, []);

  const handleDeleteImportedScore = useCallback((songId: string) => {
    setImportedRecords(prev => prev.filter(item => item.id !== songId));
    void localDataStore.deleteImportedScore(songId);
    if (selectedSongId === songId) {
      setSelectedSongId(BUILTIN_LIBRARY_CATALOG[0].id);
      setPage('library');
    }
  }, [selectedSongId]);

  const handleSavePracticeRecord = useCallback((record: PracticeSessionRecord) => {
    setPracticeHistory(prev => [record, ...prev]);
    void localDataStore.savePracticeRecord(record);
  }, []);

  const handleDeletePracticeRecord = useCallback((recordId: string) => {
    setPracticeHistory(prev => prev.filter(item => item.id !== recordId));
    void localDataStore.deletePracticeRecord(recordId);
  }, []);

  const handleClearPracticeHistory = useCallback(() => {
    setPracticeHistory([]);
    void localDataStore.clearPracticeRecords();
  }, []);

  const handleSaveScoreBaseUrl = useCallback((raw: string) => {
    setScoreBaseUrlOverride(raw);
    clearLoadedScoreCache();
    setLoadedScores({});
    setScoreBaseUrl(getScoreBaseUrl());
  }, []);

  const handleResetScoreBaseUrl = useCallback(() => {
    setScoreBaseUrlOverride(null);
    clearLoadedScoreCache();
    setLoadedScores({});
    setScoreBaseUrl(getScoreBaseUrl());
  }, []);

  const handleClearScoreCache = useCallback(() => {
    clearLoadedScoreCache();
    setLoadedScores({});
    void clearScoreCache();
  }, []);

  const handleSelectManualTheme = (mood: ThemeMood) => {
    const next = selectFixedTheme(mood);
    updateSettings({ themeMode: next.mode, fixedThemeMood: next.fixedMood });
    if (themePopoverRef.current) themePopoverRef.current.open = false;
  };

  const handleRestoreAutoTheme = () => {
    const next = restoreAutoTheme({
      mode: settings.themeMode,
      fixedMood: settings.fixedThemeMood,
    });
    updateSettings({ themeMode: next.mode, fixedThemeMood: next.fixedMood });
    if (themePopoverRef.current) themePopoverRef.current.open = false;
  };

  const isAuto = settings.themeMode === 'auto';

  return (
    <div
      className="app-shell"
      data-page={page}
      data-song-id={currentSong.id}
      data-song-mood={songMood}
      data-theme-mode={settings.themeMode}
      data-theme-mood={resolvedTheme.mood}
    >
      <header className="app-header">
        <button
          type="button"
          className="app-brand-btn"
          aria-label="Tasto，返回曲库"
          onClick={() => navigateTo('library')}
        >
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          <div className="app-title-group">
            <h1 className="app-title">Tasto</h1>
            <span className="app-subtitle">钢琴弹奏与双谱跟练</span>
          </div>
        </button>

        <nav className="app-nav" aria-label="主导航">
          <button
            type="button"
            aria-current={page === 'library' ? 'page' : undefined}
            data-nav="library"
            onClick={() => navigateTo('library')}
          >
            曲库
          </button>
          <button
            type="button"
            aria-current={page === 'song_detail' ? 'page' : undefined}
            data-nav="song_detail"
            onClick={() => navigateTo('song_detail')}
          >
            歌曲详情
          </button>
          <button
            type="button"
            aria-current={page === 'practice' ? 'page' : undefined}
            data-nav="practice"
            onClick={() => startPractice(practiceSong.id, practiceClipId)}
          >
            歌曲跟练
          </button>
          <button
            type="button"
            aria-current={page === 'free_play' ? 'page' : undefined}
            data-nav="free_play"
            onClick={() => navigateTo('free_play')}
          >
            自由弹奏
          </button>
          <button
            type="button"
            aria-current={page === 'settings' ? 'page' : undefined}
            data-nav="settings"
            onClick={() => navigateTo('settings')}
          >
            设置
          </button>
        </nav>

        <div className="header-actions">
          {page === 'practice' && (
            <label className="song-picker">
              <span>切换曲目</span>
              <select
                aria-label="切换曲目"
                value={practiceSong.id}
                onChange={event => startPractice(event.target.value, null)}
              >
                {playableSongs.map(entry => {
                  const moodLabel = THEME_PRESETS[entry.mood].label;
                  return (
                    <option key={entry.id} value={entry.id}>
                      {entry.title} · {moodLabel}
                    </option>
                  );
                })}
              </select>
            </label>
          )}
          <details
            ref={themePopoverRef}
            className="control-popover theme-popover"
            data-theme-control="true"
          >
            <summary
              className="theme-popover-trigger"
              data-theme-control="true"
              title={`当前曲风主题：${resolvedTheme.label}（${isAuto ? '随曲自动' : '已手动固定'}）`}
              onPointerDown={event => event.preventDefault()}
            >
              <span
                className="theme-swatch"
                aria-hidden="true"
                style={{
                  background: `linear-gradient(135deg, ${resolvedTheme.backgroundTop} 0%, ${resolvedTheme.leftHand} 52%, ${resolvedTheme.rightHand} 100%)`,
                }}
              />
              <span className="theme-trigger-name">{resolvedTheme.label}</span>
              <span className="theme-trigger-mode">{isAuto ? '随曲自动' : '已固定'}</span>
              <span className="theme-trigger-caret" aria-hidden="true">▾</span>
            </summary>
            <div
              className="popover-panel theme-popover-panel"
              role="group"
              aria-label="曲风主题"
              data-theme-control="true"
            >
              <div className="theme-popover-head">
                <span>曲风主题（{THEME_MOODS.length} 套）</span>
                <button
                  type="button"
                  className={`theme-auto-btn${isAuto ? '' : ' is-restore'}`}
                  data-theme-control="true"
                  data-theme-action="auto"
                  aria-pressed={isAuto}
                  aria-label={
                    isAuto
                      ? `自动主题（当前随曲风：${resolvedTheme.label}）`
                      : '恢复随歌曲自动切换主题'
                  }
                  title={
                    isAuto
                      ? `当前随曲风自动切换：${resolvedTheme.label}（${resolvedTheme.genreHint}）`
                      : `当前已手动固定为「${resolvedTheme.label}」，点击恢复随歌曲变化`
                  }
                  onPointerDown={event => event.preventDefault()}
                  onClick={handleRestoreAutoTheme}
                >
                  <span>{isAuto ? '随曲自动' : '恢复自动'}</span>
                </button>
              </div>
              <div className="theme-popover-grid">
                {THEME_MOODS.map(mood => {
                  const preset = THEME_PRESETS[mood];
                  const isResolved = resolvedTheme.mood === mood;
                  const isFixedSelected = !isAuto && settings.fixedThemeMood === mood;
                  return (
                    <button
                      key={mood}
                      type="button"
                      className="theme-popover-item"
                      data-theme-control="true"
                      data-mood={mood}
                      data-active={isResolved ? 'true' : 'false'}
                      aria-pressed={isFixedSelected}
                      aria-label={`${preset.label}主题（${preset.genreHint}）${isFixedSelected ? '，已手动固定' : isResolved ? '，当前生效' : ''}`}
                      title={`${preset.label} · ${preset.genreHint}（点击手动固定）`}
                      onPointerDown={event => event.preventDefault()}
                      onClick={() => handleSelectManualTheme(mood)}
                    >
                      <span
                        className="theme-swatch"
                        aria-hidden="true"
                        style={{
                          background: `linear-gradient(135deg, ${preset.backgroundTop} 0%, ${preset.leftHand} 52%, ${preset.rightHand} 100%)`,
                        }}
                      />
                      <span className="theme-item-text">
                        <strong>{preset.label}</strong>
                        <small>{preset.genreHint}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </details>
        </div>
      </header>

      <main className="app-main">
        {page === 'library' && (
          <LibraryPage
            songs={allSongs}
            activeSongId={currentSong.id}
            practiceHistory={practiceHistory}
            catalogStatus={libraryStatus}
            catalogError={libraryError}
            catalogVersion={catalogVersion}
            builtinSongCount={BUILTIN_LIBRARY_CATALOG.length}
            onRetryCatalog={() => {
              refreshLibraryCatalog();
            }}
            onSelectDetail={openDetail}
            onStartPractice={startPractice}
            onImportScore={handleSaveImportedScore}
            onDeleteImportedScore={handleDeleteImportedScore}
            onDeletePracticeRecord={handleDeletePracticeRecord}
            onClearPracticeHistory={handleClearPracticeHistory}
            onOpenFreePlay={() => navigateTo('free_play')}
            onOpenSettings={() => navigateTo('settings')}
          />
        )}

        {page === 'song_detail' && (
          <SongDetailPage
            song={currentSong}
            practiceHistory={practiceHistory.filter(item => item.songId === currentSong.id)}
            onBackToLibrary={() => navigateTo('library')}
            onStartPractice={startPractice}
            onDeleteImportedScore={currentSong.isImported ? () => handleDeleteImportedScore(currentSong.id) : undefined}
            onDeletePracticeRecord={handleDeletePracticeRecord}
            onOpenFreePlay={() => navigateTo('free_play')}
            onOpenSettings={() => navigateTo('settings')}
          />
        )}

        {page === 'practice' && practiceScore && (
          <ScorePlayer
            key={`${practiceSong.id}:${practiceClipId ?? 'full'}`}
            score={practiceScore}
            songMeta={practiceSong}
            initialClipId={practiceClipId}
            settings={settings}
            onUpdateSettings={updateSettings}
            onSavePracticeRecord={handleSavePracticeRecord}
            onBackToDetail={() => openDetail(practiceSong.id)}
            onBackToLibrary={() => navigateTo('library')}
            onOpenFreePlay={() => navigateTo('free_play')}
            onOpenSettings={() => navigateTo('settings')}
          />
        )}

        {page === 'practice' && !practiceScore && (
          <section className="song-workspace panel" aria-label="加载曲谱">
            {loadSongError ? (
              <div className="import-feedback is-error" role="alert">
                <strong>曲谱加载失败：</strong>
                <span>{loadSongError}</span>
                <div className="detail-primary-actions" style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => ensureScoreLoaded(practiceSong)}
                  >
                    重试加载
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => navigateTo('library')}
                  >
                    返回曲库
                  </button>
                </div>
              </div>
            ) : (
              <p role="status">
                {loadingSongId === practiceSong.id
                  ? `正在加载并校验《${practiceSong.title}》谱面…`
                  : `正在准备《${practiceSong.title}》…`}
              </p>
            )}
          </section>
        )}

        {page === 'free_play' && (
          <FreePlayPage
            settings={settings}
            onUpdateSettings={updateSettings}
            activeSongTitle={currentSong.title}
            onBackToLibrary={() => navigateTo('library')}
            onBackToDetail={() => openDetail(currentSong.id)}
            onOpenSettings={() => navigateTo('settings')}
          />
        )}

        {page === 'settings' && (
          <SettingsPage
            settings={settings}
            activeSongMood={songMood}
            activeSongTitle={currentSong.title}
            practiceHistoryCount={practiceHistory.length}
            scoreBaseUrl={scoreBaseUrl}
            scoreBaseUrlDefault={getDefaultScoreBaseUrl()}
            scoreBaseUrlCustomized={isScoreBaseUrlCustomized()}
            cloudCatalogStatus={libraryStatus}
            cloudCatalogVersion={catalogVersion}
            onSaveScoreBaseUrl={handleSaveScoreBaseUrl}
            onResetScoreBaseUrl={handleResetScoreBaseUrl}
            onClearScoreCache={handleClearScoreCache}
            onClearPracticeHistory={handleClearPracticeHistory}
            onUpdateSettings={updateSettings}
            onResetAllSettings={resetAllSettings}
            onBack={() => navigateTo(previousPage)}
            onGoLibrary={() => navigateTo('library')}
            onGoFreePlay={() => navigateTo('free_play')}
          />
        )}
      </main>

      <details className="song-credits">
        <summary>曲谱与音色来源</summary>
        <p>{currentSong.creditLine}</p>
        <p>
          <a href={`${import.meta.env.BASE_URL}samples/ATTRIBUTION.txt`}>
            钢琴音色：Salamander Grand Piano · Alexander Holm（CC BY 3.0）
          </a>
          {' · '}
          <a href={`${import.meta.env.BASE_URL}fonts/ATTRIBUTION.txt`}>
            本地乐谱字体：Bravura &amp; Academico（SIL OFL 1.1）
          </a>
        </p>
      </details>
    </div>
  );
}
