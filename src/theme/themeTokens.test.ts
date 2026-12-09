import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { App } from '@/App';
import { SONG_CATALOG } from '@/content';
import { normalizePracticeSettings } from '@/storage';
import {
  THEME_MOODS,
  THEME_PRESETS,
  applyThemeToDocument,
  auditThemeContrast,
  contrastRatio,
  hslSaturation,
  isThemeMode,
  isThemeMood,
  resolveTheme,
  restoreAutoTheme,
  selectFixedTheme,
  themeToCssVariables,
  type ThemeMood,
} from './index';

describe('theme tokens', () => {
  it('defines all nine low-saturation three-stop gradient theme presets', () => {
    const moods: ThemeMood[] = [
      'night',
      'winter',
      'rain',
      'ink',
      'forest',
      'warm',
      'velvet',
      'dawn',
      'minimal',
    ];
    expect(THEME_MOODS).toEqual(moods);

    for (const mood of moods) {
      const preset = THEME_PRESETS[mood];
      expect(preset.mood).toBe(mood);
      expect(preset.backgroundTop).toMatch(/^#[0-9A-F]{6}$/i);
      expect(preset.backgroundMid).toMatch(/^#[0-9A-F]{6}$/i);
      expect(preset.backgroundBottom).toMatch(/^#[0-9A-F]{6}$/i);
      // 三段渐变各自独立且低饱和
      expect(new Set([preset.backgroundTop, preset.backgroundMid, preset.backgroundBottom]).size).toBe(3);
      expect(hslSaturation(preset.backgroundMid)).toBeLessThanOrEqual(0.55);
      expect(hslSaturation(preset.leftHand)).toBeLessThanOrEqual(0.55);
      expect(hslSaturation(preset.rightHand)).toBeLessThanOrEqual(0.55);
      expect(preset.leftHand.toLowerCase()).not.toBe(preset.rightHand.toLowerCase());
    }
  });

  it('passes WCAG 2.1 text and UI contrast checks across all nine themes', () => {
    for (const mood of THEME_MOODS) {
      const preset = THEME_PRESETS[mood];
      const report = auditThemeContrast(preset);
      const failures = report.filter(item => !item.pass);
      expect(
        failures,
        `主题 ${mood} 存在对比度不足项: ${failures.map(f => `${f.pair}=${f.ratio} (<${f.minRatio})`).join(', ')}`,
      ).toEqual([]);
    }

    // 校验 WCAG 计算基准值（黑白 21:1，同色 1:1）
    expect(contrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 1);
    expect(contrastRatio('#1B263B', '#1B263B')).toBeCloseTo(1, 5);
  });

  it('resolves auto vs fixed theme modes across song switches and restores auto cleanly', () => {
    // 自动模式：切歌自动换主题
    expect(resolveTheme('auto', 'minimal', 'night').mood).toBe('minimal');
    expect(resolveTheme('auto', 'rain', 'night').mood).toBe('rain');
    expect(resolveTheme('auto', 'warm', 'night').mood).toBe('warm');
    expect(resolveTheme('auto', 'forest', 'night').mood).toBe('forest');
    expect(resolveTheme('auto', 'dawn', 'night').mood).toBe('dawn');

    // 手动选主题进入 fixed：切歌不会被覆盖
    const fixed = selectFixedTheme('warm');
    expect(fixed).toEqual({ mode: 'fixed', fixedMood: 'warm' });
    expect(resolveTheme(fixed.mode, 'night', fixed.fixedMood).mood).toBe('warm');
    expect(resolveTheme(fixed.mode, 'rain', fixed.fixedMood).mood).toBe('warm');
    expect(resolveTheme(fixed.mode, 'minimal', fixed.fixedMood).mood).toBe('warm');

    // 恢复自动：立即回到当前歌曲主题
    const restored = restoreAutoTheme(fixed);
    expect(restored.mode).toBe('auto');
    expect(resolveTheme(restored.mode, 'dawn', restored.fixedMood).mood).toBe('dawn');
  });

  it('maps tokens to complete CSS variables and validates mood/mode guards', () => {
    expect(isThemeMood('night')).toBe(true);
    expect(isThemeMood('winter')).toBe(true);
    expect(isThemeMood('ink')).toBe(true);
    expect(isThemeMood('amber')).toBe(false);
    expect(normalizePracticeSettings({ fixedThemeMood: 'amber' }).fixedThemeMood).toBe('warm');
    expect(isThemeMood('velvet')).toBe(true);
    expect(isThemeMood('minimal')).toBe(true);
    expect(isThemeMood('neon')).toBe(false);
    expect(isThemeMode('auto')).toBe(true);
    expect(isThemeMode('fixed')).toBe(true);
    expect(isThemeMode('light')).toBe(false);

    const vars = themeToCssVariables(THEME_PRESETS.night);
    expect(vars['--bg-top']).toBe('#0D1B2A');
    expect(vars['--bg-mid']).toBe('#182538');
    expect(vars['--bg-bottom']).toBe('#24354B');
    expect(vars['--left-hand']).toBe(THEME_PRESETS.night.leftHand);
    expect(vars['--right-hand']).toBe(THEME_PRESETS.night.rightHand);
    expect(vars['--key-pressed']).toBe(THEME_PRESETS.night.keyPressed);
  });

  it('applies CSS variables and dataset attributes cleanly to a document root element', () => {
    const styles = new Map<string, string>();
    const fakeRoot = {
      style: {
        colorScheme: '',
        setProperty: (name: string, value: string) => styles.set(name, value),
      },
      dataset: {} as DOMStringMap,
    } as unknown as HTMLElement;

    // 切歌自动换主题
    for (const entry of SONG_CATALOG) {
      const autoTheme = resolveTheme('auto', entry.score.style.mood, 'night');
      applyThemeToDocument(autoTheme, 'auto', fakeRoot);
      expect(fakeRoot.dataset.theme).toBe('dark');
      expect(fakeRoot.dataset.themeMode).toBe('auto');
      expect(fakeRoot.dataset.themeMood).toBe(entry.score.style.mood);
      expect(fakeRoot.dataset.themeMotif).toBe(autoTheme.motif);
      expect(styles.get('--bg-top')).toBe(autoTheme.backgroundTop);
      expect(styles.get('--bg-mid')).toBe(autoTheme.backgroundMid);
      expect(styles.get('--bg-bottom')).toBe(autoTheme.backgroundBottom);
    }

    // 手动固定主题后切歌不被覆盖
    const fixed = selectFixedTheme('warm');
    for (const entry of SONG_CATALOG) {
      const fixedTheme = resolveTheme(fixed.mode, entry.score.style.mood, fixed.fixedMood);
      applyThemeToDocument(fixedTheme, fixed.mode, fakeRoot);
      expect(fakeRoot.dataset.themeMode).toBe('fixed');
      expect(fakeRoot.dataset.themeMood).toBe('warm');
      expect(styles.get('--bg-top')).toBe(THEME_PRESETS.warm.backgroundTop);
    }
  });

  it('renders song library, practice song switcher, nine theme controls, and audio-preserving markers in App', () => {
    const libraryHtml = renderToStaticMarkup(createElement(App));
    expect(libraryHtml).toContain('aria-label="主导航"');
    expect(libraryHtml).toContain('aria-label="曲库"');
    expect(libraryHtml).toContain('aria-label="曲风主题"');
    expect(libraryHtml).toContain('data-theme-control="true"');
    expect(libraryHtml).toContain('随曲自动');
    for (const mood of THEME_MOODS) {
      expect(libraryHtml).toContain(`data-mood="${mood}"`);
      expect(libraryHtml).toContain(THEME_PRESETS[mood].label);
    }
    for (const entry of SONG_CATALOG) {
      expect(libraryHtml).toContain(entry.score.title);
    }

    const practiceHtml = renderToStaticMarkup(createElement(App, { initialPage: 'practice' }));
    expect(practiceHtml).toContain('aria-label="切换曲目"');
    expect(practiceHtml).toContain('aria-label="曲风主题"');
  });

  it('keeps .app-header above .app-main in stacking order so header popovers are never occluded', () => {
    const cssPath = path.resolve(__dirname, '../App.css');
    const css = fs.readFileSync(cssPath, 'utf8');
    const headerMatch = css.match(/\.app-header\s*\{[^}]*z-index:\s*(\d+)/);
    const mainMatch = css.match(/\.app-main,\s*\.song-credits\s*\{[^}]*z-index:\s*(\d+)/);
    expect(headerMatch).not.toBeNull();
    expect(mainMatch).not.toBeNull();
    expect(Number(headerMatch![1])).toBeGreaterThan(Number(mainMatch![1]));
    expect(css).toMatch(/\.app-header\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto\s+minmax\(0,\s*1fr\)/);
    expect(css).toMatch(/\.app-nav\s*\{[^}]*justify-self:\s*center/);
  });
});
