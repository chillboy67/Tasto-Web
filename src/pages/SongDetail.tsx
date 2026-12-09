import {
  formatDurationClock,
  getContentStatusDisplay,
  type LibrarySongEntry,
} from '@/content';
import type { PracticeSessionRecord } from '@/storage';
import { THEME_PRESETS } from '@/theme';

export interface SongDetailPageProps {
  song: LibrarySongEntry;
  practiceHistory?: readonly PracticeSessionRecord[];
  onBackToLibrary: () => void;
  onStartPractice: (songId: string, clipId: string | null) => void;
  onDeleteImportedScore?: () => void;
  onDeletePracticeRecord?: (recordId: string) => void;
  onOpenFreePlay: () => void;
  onOpenSettings: () => void;
}

export function SongDetailPage({
  song,
  practiceHistory = [],
  onBackToLibrary,
  onStartPractice,
  onDeleteImportedScore,
  onDeletePracticeRecord,
  onOpenFreePlay,
  onOpenSettings,
}: SongDetailPageProps) {
  const status = getContentStatusDisplay(song.contentStatus, song.hasFullScore);
  const moodTokens = THEME_PRESETS[song.mood];

  return (
    <section
      className="song-detail-page panel"
      aria-label="歌曲详情"
      data-song-id={song.id}
      data-content-status={song.contentStatus}
    >
      <div className="detail-top-bar">
        <button type="button" className="btn-ghost" onClick={onBackToLibrary}>
          ← 返回曲库
        </button>
        <div className="detail-top-actions">
          <button type="button" className="btn-ghost" onClick={onOpenFreePlay}>
            自由弹奏
          </button>
          <button type="button" className="btn-ghost" onClick={onOpenSettings}>
            设置
          </button>
        </div>
      </div>

      <header className="detail-hero">
        <div
          className="detail-mood-banner"
          aria-hidden="true"
          style={{
            background: `linear-gradient(120deg, ${moodTokens.backgroundTop} 0%, ${moodTokens.backgroundMid} 48%, ${moodTokens.leftHand} 82%, ${moodTokens.rightHand} 100%)`,
          }}
        />
        <div className="detail-hero-body">
          <div className="detail-badges">
            <span className="meta-tag">{song.categoryLabel}</span>
            {song.isImported && <span className="meta-tag is-subtle">{song.heatTag}</span>}
            <span className="meta-tag is-subtle">{moodTokens.label}曲风主题</span>
            <span
              className={`status-pill is-${status.tone}`}
              data-content-status={song.contentStatus}
            >
              {status.label}
            </span>
          </div>

          <h2 className="page-title">{song.title}</h2>
          {song.originalTitle && <p className="detail-original-title">{song.originalTitle}</p>}
          <p className="detail-artist">作者 / 作曲：{song.artist}</p>
          <p className="detail-status-desc">{status.description}</p>

          <div className="detail-primary-actions">
            {song.playable ? (
              <>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => onStartPractice(song.id, null)}
                >
                  开始完整曲跟练
                </button>
                {song.clips[0] && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => onStartPractice(song.id, song.clips[0].id)}
                  >
                    跟练片段：{song.clips[0].shortLabel}
                  </button>
                )}
              </>
            ) : (
              <button type="button" className="btn-secondary" onClick={onBackToLibrary}>
                浏览可跟练曲目
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={onOpenFreePlay}>
              自由弹奏
            </button>
            {song.isImported && onDeleteImportedScore && (
              <button type="button" className="btn-ghost" onClick={onDeleteImportedScore}>
                移除本地导入曲目
              </button>
            )}
          </div>
        </div>
      </header>

      <section className="detail-section" aria-label="曲目规格与谱面信息">
        <h3 className="section-heading">曲目信息与谱面规格</h3>
        <dl className="detail-spec-grid">
          <div className="spec-card">
            <dt>调性</dt>
            <dd>{song.keyDisplay}</dd>
          </div>
          <div className="spec-card">
            <dt>拍号</dt>
            <dd>{song.timeSignatureDisplay}</dd>
          </div>
          <div className="spec-card">
            <dt>原速</dt>
            <dd>{song.bpmDisplay}</dd>
          </div>
          <div className="spec-card">
            <dt>谱面版本</dt>
            <dd>{song.scoreVersion}</dd>
          </div>
          <div className="spec-card">
            <dt>谱面状态</dt>
            <dd>{status.label}</dd>
          </div>
          <div className="spec-card">
            <dt>长度与音域</dt>
            <dd>
              {song.playable
                ? `${song.totalMeasures} 小节 · ${formatDurationClock(song.durationSeconds)} · ${song.pitchRangeDisplay} · ${song.noteCount} 音符`
                : '暂未收录'}
            </dd>
          </div>
        </dl>
      </section>

      <section className="detail-section" aria-label="练习范围">
        <h3 className="section-heading">练习范围</h3>
        {song.playable ? (
          <div className="range-entry-list">
            <div className="range-entry-card" data-range-kind="full">
              <div className="range-entry-info">
                <div className="range-entry-head">
                  <strong>完整曲（第 1–{song.totalMeasures} 小节）</strong>
                  <span className="meta-tag">全曲</span>
                </div>
                <p>
                  时间区间 0:00 – {formatDurationClock(song.durationSeconds)} · 共 {song.totalMeasures} 小节 ·{' '}
                  {song.noteCount} 个音符
                </p>
              </div>
              <button
                type="button"
                className="btn-primary"
                onClick={() => onStartPractice(song.id, null)}
              >
                开始完整曲跟练
              </button>
            </div>

            {song.clips.map(clip => (
              <div key={clip.id} className="range-entry-card" data-range-kind="clip" data-clip-id={clip.id}>
                <div className="range-entry-info">
                  <div className="range-entry-head">
                    <strong>{clip.title}</strong>
                    <span className="meta-tag is-subtle">片段</span>
                  </div>
                  <p>
                    第 {clip.startMeasure}–{clip.endMeasure} 小节（共 {clip.measureCount} 小节） · 时间区间{' '}
                    {formatDurationClock(clip.startSeconds)} – {formatDurationClock(clip.endSeconds)} ·{' '}
                    {clip.noteCount} 个音符
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => onStartPractice(song.id, clip.id)}
                >
                  开始片段跟练
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="candidate-notice">
            <p>
              该曲目暂未收录可跟练谱面。你可以先使用自由弹奏模式试弹，或返回曲库选择可跟练曲目。
            </p>
            <div className="detail-primary-actions">
              <button type="button" className="btn-primary" onClick={onOpenFreePlay}>
                前往自由弹奏
              </button>
              <button type="button" className="btn-secondary" onClick={onBackToLibrary}>
                返回曲库
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="detail-section" aria-label="曲目来源">
        <h3 className="section-heading">曲目来源</h3>
        <div className="detail-provenance">
          <p>{song.creditLine}</p>
          {(song.provenanceFile && !song.isImported) || song.acceptanceRecordFile ? (
            <div className="provenance-links">
              {song.provenanceFile && !song.isImported && (
                <a
                  href={`${import.meta.env.BASE_URL}${song.provenanceFile}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  查看来源记录
                </a>
              )}
              {song.acceptanceRecordFile && (
                <a
                  href={`${import.meta.env.BASE_URL}${song.acceptanceRecordFile}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  查看验收记录
                </a>
              )}
            </div>
          ) : null}
        </div>
        {song.importWarnings && song.importWarnings.length > 0 && (
          <div className="detail-import-warnings" aria-label="导入提示">
            <strong>导入提示</strong>
            <ul>
              {song.importWarnings.map(warning => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {song.playable && (
        <section className="detail-section" aria-label="本曲练习记录">
          <h3 className="section-heading">本曲练习记录（仅保存在本机）</h3>
          {practiceHistory.length === 0 ? (
            <p className="detail-empty-history">暂无本曲练习记录，开启评分并完成练习后将自动保存于此。</p>
          ) : (
            <div className="history-table-wrap">
              <table className="history-table">
                <thead>
                  <tr>
                    <th>时间</th>
                    <th>区间</th>
                    <th>模式 / 手部 / 速度</th>
                    <th>音准 / 节奏 / 漏音</th>
                    <th>得分</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {practiceHistory.slice(0, 10).map(record => (
                    <tr key={record.id}>
                      <td>{record.recordedAt.slice(0, 16).replace('T', ' ')}</td>
                      <td>{record.rangeLabel}</td>
                      <td>
                        {record.mode === 'free_follow' ? '自由跟弹' : '等待弹对'} ·{' '}
                        {record.hand === 'left' ? '仅左手' : record.hand === 'right' ? '仅右手' : '双手'} ·{' '}
                        {Math.round(record.tempoScale * 100)}%
                      </td>
                      <td>
                        {record.pitchAccuracy}%
                        {record.timingAccuracy !== null ? ` / ${record.timingAccuracy}%` : ''} · 漏 {record.missedCount} / 额外 {record.extraNoteCount}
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
            </div>
          )}
        </section>
      )}
    </section>
  );
}
