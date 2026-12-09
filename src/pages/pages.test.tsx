import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '@/App';
import {
  FULL_SCORE_INCLUDED_LABEL,
  type LibrarySongEntry,
} from '@/content';
import { getKnownSongEntry, KNOWN_LIBRARY_CATALOG as LIBRARY_CATALOG } from '@/content/knownCatalog';
import {
  FreePlayPage,
  LibraryPage,
  SettingsPage,
  SongDetailPage,
} from '@/pages';
import { createDefaultPracticeSettings } from '@/storage';

const noop = () => {};

describe('第九步：曲库、详情页、自由弹奏、跟练与设置页面渲染校验', () => {
  it('曲库页渲染搜索框、分类标签、歌曲卡片与完整曲/片段入口，且未验证歌曲绝不出现“完整谱已收录”', () => {
    const html = renderToStaticMarkup(
      createElement(LibraryPage, {
        songs: LIBRARY_CATALOG,
        activeSongId: LIBRARY_CATALOG[0].id,
        onSelectDetail: noop,
        onStartPractice: noop,
        onOpenFreePlay: noop,
        onOpenSettings: noop,
      }),
    );

    expect(html).toContain('aria-label="搜索歌曲"');
    expect(html).toContain('aria-label="歌曲分类"');
    expect(html).toContain('古典与纯音乐');
    expect(html).toContain('华语流行');
    expect(html).toContain('日韩与 ACG');
    expect(html).toContain('欧美流行');
    expect(html).not.toContain('已有视频参考');
    expect(html).not.toContain('data-category="original"');
    expect(html).not.toContain('data-category="video_ref"');
    expect(html).toContain('完整曲跟练');
    expect(html).toContain('片段：');
    expect(html).toContain('调性');
    expect(html).toContain('拍号');
    expect(html).toContain('速度');
    expect(html).toContain('谱面版本');
    expect(html).toContain('BGA 1866 原典 35 小节');
    expect(html).toContain(FULL_SCORE_INCLUDED_LABEL);
    expect(html).toContain(`当前收录 ${LIBRARY_CATALOG.length} 首完整曲目`);
    expect(html).toContain('Love Options');
    expect(html).toContain('富士山下');
    expect(html).toContain('夜间巡航');

    // 当前曲库全部条目均已完成人工听感并发布，页面展示“完整谱已收录”
    expect(html).toContain(FULL_SCORE_INCLUDED_LABEL);
  });

  it('歌曲详情页展示调性、拍号、原速、谱面版本、内容状态、完整曲与片段入口及自由弹奏入口', () => {
    const bwv846 = getKnownSongEntry('bwv846-prelude-c');
    const detailHtml = renderToStaticMarkup(
      createElement(SongDetailPage, {
        song: bwv846,
        onBackToLibrary: noop,
        onStartPractice: noop,
        onOpenFreePlay: noop,
        onOpenSettings: noop,
      }),
    );

    expect(detailHtml).toContain('十二平均律 C 大调前奏曲');
    expect(detailHtml).toContain('C 大调（1=C4）');
    expect(detailHtml).toContain('4/4');
    expect(detailHtml).toContain('♩ = 72 BPM');
    expect(detailHtml).toContain('BGA 1866 原典 35 小节');
    expect(detailHtml).toContain(FULL_SCORE_INCLUDED_LABEL);
    expect(detailHtml).toContain('开始完整曲跟练');
    expect(detailHtml).toContain('开始片段跟练');
    expect(detailHtml).toContain('开篇经典段落（第 1–8 小节）');
    expect(detailHtml).toContain('自由弹奏');
    expect(detailHtml).toContain(FULL_SCORE_INCLUDED_LABEL);

    // 新入库的 #11 Love Options 与跟练工程曲目均可直接跟练且带独立来源/验收链接
    const loveOptions = getKnownSongEntry('acg-11-love-options');
    const loveOptionsHtml = renderToStaticMarkup(
      createElement(SongDetailPage, {
        song: loveOptions,
        onBackToLibrary: noop,
        onStartPractice: noop,
        onOpenFreePlay: noop,
        onOpenSettings: noop,
      }),
    );
    expect(loveOptionsHtml).toContain('Love Options');
    expect(loveOptionsHtml).toContain('开始完整曲跟练');
    expect(loveOptionsHtml).toContain('acg-11-love-options.provenance.json');
    expect(loveOptionsHtml).toContain('acg-11-love-options.acceptance.md');
    expect(loveOptionsHtml).toContain(FULL_SCORE_INCLUDED_LABEL);

    const fuji = getKnownSongEntry('follow-fuji-under-the-mountain');
    const fujiHtml = renderToStaticMarkup(
      createElement(SongDetailPage, {
        song: fuji,
        onBackToLibrary: noop,
        onStartPractice: noop,
        onOpenFreePlay: noop,
        onOpenSettings: noop,
      }),
    );
    expect(fujiHtml).toContain('富士山下');
    expect(fujiHtml).toContain('follow-fuji-under-the-mountain.provenance.json');
    expect(fujiHtml).toContain('follow-fuji-under-the-mountain.acceptance.md');
    expect(fujiHtml).toContain(FULL_SCORE_INCLUDED_LABEL);

    // 模拟候选曲详情页不开放跟练且同样不显示“完整谱已收录”
    const candidateMock: LibrarySongEntry = {
      ...bwv846,
      id: 'candidate-mock-song',
      title: '模拟候选曲目',
      contentStatus: 'candidate',
      hasFullScore: false,
      playable: false,
      score: undefined,
      scoreFile: undefined,
      clips: [],
    };
    const candidateHtml = renderToStaticMarkup(
      createElement(SongDetailPage, {
        song: candidateMock,
        onBackToLibrary: noop,
        onStartPractice: noop,
        onOpenFreePlay: noop,
        onOpenSettings: noop,
      }),
    );
    expect(candidateHtml).toContain('模拟候选曲目');
    expect(candidateHtml).toContain('暂未收录');
    expect(candidateHtml).toContain('前往自由弹奏');
    expect(candidateHtml).not.toContain('开始完整曲跟练');
    expect(candidateHtml).not.toContain(FULL_SCORE_INCLUDED_LABEL);

    // 仅当模拟条目满足 verified + hasFullScore=true 时才展示“完整谱已收录”
    const verifiedMock: LibrarySongEntry = {
      ...bwv846,
      contentStatus: 'verified',
      hasFullScore: true,
    };
    const verifiedHtml = renderToStaticMarkup(
      createElement(SongDetailPage, {
        song: verifiedMock,
        onBackToLibrary: noop,
        onStartPractice: noop,
        onOpenFreePlay: noop,
        onOpenSettings: noop,
      }),
    );
    expect(verifiedHtml).toContain(FULL_SCORE_INCLUDED_LABEL);

    // 即便 verified，若仅收录片段（hasFullScore=false）也不显示“完整谱已收录”
    const clipOnlyVerifiedMock: LibrarySongEntry = {
      ...bwv846,
      contentStatus: 'verified',
      hasFullScore: false,
    };
    const clipOnlyHtml = renderToStaticMarkup(
      createElement(SongDetailPage, {
        song: clipOnlyVerifiedMock,
        onBackToLibrary: noop,
        onStartPractice: noop,
        onOpenFreePlay: noop,
        onOpenSettings: noop,
      }),
    );
    expect(clipOnlyHtml).not.toContain(FULL_SCORE_INCLUDED_LABEL);
    expect(clipOnlyHtml).toContain('仅收录片段');
  });

  it('独立自由弹奏页与设置页完整渲染核心控制项', () => {
    const defaults = createDefaultPracticeSettings();

    const freePlayHtml = renderToStaticMarkup(
      createElement(FreePlayPage, {
        settings: defaults,
        onUpdateSettings: noop,
        activeSongTitle: '十二平均律 C 大调前奏曲',
        onBackToLibrary: noop,
        onBackToDetail: noop,
        onOpenSettings: noop,
      }),
    );
    expect(freePlayHtml).toContain('自由弹奏');
    expect(freePlayHtml).toContain('开始自由弹奏');
    expect(freePlayHtml).toContain('节拍器：默认关闭');
    expect(freePlayHtml).toContain('← 降八度');
    expect(freePlayHtml).toContain('升八度 →');

    const settingsHtml = renderToStaticMarkup(
      createElement(SettingsPage, {
        settings: defaults,
        activeSongMood: 'minimal',
        activeSongTitle: '十二平均律 C 大调前奏曲',
        onUpdateSettings: noop,
        onResetAllSettings: noop,
        onBack: noop,
        onGoLibrary: noop,
        onGoFreePlay: noop,
      }),
    );
    expect(settingsHtml).toContain('歌曲跟练键位预设');
    expect(settingsHtml).toContain('自由弹奏键位预设');
    expect(settingsHtml).toContain('自由弹奏基准八度');
    expect(settingsHtml).toContain('曲风主题');
    expect(settingsHtml).toContain('音量与节拍器');
    expect(settingsHtml).toContain('默认谱面视图');
    expect(settingsHtml).toContain('恢复全部默认设置');
  });

  it('App 可贯通曲库、详情、指定片段跟练、自由弹奏与设置五个页面视图', () => {
    const clipPracticeHtml = renderToStaticMarkup(
      createElement(App, {
        initialPage: 'practice',
        initialSongId: 'bwv846-prelude-c',
        initialClipId: 'opening-8-bars',
      }),
    );
    expect(clipPracticeHtml).toContain('data-page="practice"');
    expect(clipPracticeHtml).toContain('data-range-kind="clip"');
    expect(clipPracticeHtml).toContain('data-clip-id="opening-8-bars"');
    expect(clipPracticeHtml).toContain('← 歌曲详情');
    expect(clipPracticeHtml).toContain(FULL_SCORE_INCLUDED_LABEL);

    const detailHtml = renderToStaticMarkup(
      createElement(App, {
        initialPage: 'song_detail',
        initialSongId: 'study-rain-window',
      }),
    );
    expect(detailHtml).toContain('data-page="song_detail"');
    expect(detailHtml).toContain('data-song-mood="rain"');
    expect(detailHtml).toContain('窗畔细雨');
    expect(detailHtml).toContain('3/4');

    const settingsHtml = renderToStaticMarkup(
      createElement(App, { initialPage: 'settings' }),
    );
    expect(settingsHtml).toContain('data-page="settings"');
    expect(settingsHtml).toContain('Tasto');
    expect(settingsHtml).toContain('aria-label="应用设置"');
    expect(settingsHtml).toContain('MIDI 与本机记录');
    expect(settingsHtml).toContain('输入延迟校准');
  });

  it('第十步新增入口：曲库本地导入、30 首筛选链接、卡农独立来源与验收链接、跟练三模式与评分开关', () => {
    const libraryHtml = renderToStaticMarkup(
      createElement(LibraryPage, {
        songs: LIBRARY_CATALOG,
        activeSongId: LIBRARY_CATALOG[0].id,
        onSelectDetail: noop,
        onStartPractice: noop,
        onOpenFreePlay: noop,
        onOpenSettings: noop,
      }),
    );
    expect(libraryHtml).toContain('导入 MIDI / MusicXML');
    expect(libraryHtml).toContain('查看曲目来源与筛选记录');
    expect(libraryHtml).toContain('卡农（D 大调钢琴独奏版）');

    const canon = getKnownSongEntry('pachelbel-canon-d');
    const canonDetailHtml = renderToStaticMarkup(
      createElement(SongDetailPage, {
        song: canon,
        onBackToLibrary: noop,
        onStartPractice: noop,
        onOpenFreePlay: noop,
        onOpenSettings: noop,
      }),
    );
    expect(canonDetailHtml).toContain('pachelbel-canon-d.provenance.json');
    expect(canonDetailHtml).toContain('pachelbel-canon-d.acceptance.md');
    expect(canonDetailHtml).toContain('经典主旋律段（第 3–10 小节）');
    expect(canonDetailHtml).toContain('十六分音符与附点变奏段（第 11–18 小节）');
    expect(canonDetailHtml).toContain('本曲练习记录');
    expect(canonDetailHtml).toContain(FULL_SCORE_INCLUDED_LABEL);

    const practiceHtml = renderToStaticMarkup(
      createElement(App, {
        initialPage: 'practice',
        initialSongId: 'pachelbel-canon-d',
        initialClipId: 'canon-main-theme',
      }),
    );
    expect(practiceHtml).toContain('等待弹对');
    expect(practiceHtml).toContain('自由跟弹');
    expect(practiceHtml).toContain('示范播放');
    expect(practiceHtml).toContain('评分：开');
    // 琴盘按全曲音域稳定铺满容器，不逐小节放大超过 100% 导致左右跳动
    expect(practiceHtml).toContain('class="piano-roll-content" style="width:100%;');
  });

  it('评审体验优化验收：点键即响、顶栏紧凑主题弹层、专注视图、快速上手推荐与细节提示', () => {
    const libraryHtml = renderToStaticMarkup(createElement(App, { initialPage: 'library' }));
    expect(libraryHtml).toContain('theme-popover-trigger');
    expect(libraryHtml).toContain('快速上手推荐');
    expect(libraryHtml).toContain('aria-label="曲目难度筛选"');
    expect(libraryHtml).toContain('仅看电脑键盘全覆盖');

    const freePlayHtml = renderToStaticMarkup(createElement(App, { initialPage: 'free_play' }));
    expect(freePlayHtml).toContain('空格键延音');
    expect(freePlayHtml).toContain('点键即响');
    // 琴键初始不应被 disabled 阻断点击
    expect(freePlayHtml).not.toMatch(/class="piano-key[^"]*"[^>]*disabled/);

    const practiceHtml = renderToStaticMarkup(
      createElement(App, { initialPage: 'practice', initialSongId: 'pachelbel-canon-d' }),
    );
    expect(practiceHtml).toContain('专注视图');
    expect(practiceHtml).toContain('收起键位图');

    const settingsHtml = renderToStaticMarkup(createElement(App, { initialPage: 'settings' }));
    expect(settingsHtml).not.toContain('未校准 (0 ms)');
    expect(settingsHtml).toContain('0 ms（默认）');
  });
});
