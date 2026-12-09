/**
 * 主题模块入口（ThemeTokens、ThemeResolver、ContrastAudit）
 * 遵循开发文档第 6 节的低饱和三段渐变、邻近色左右手与单纹理克制原则，
 * 结合 Kanagawa / Everforest / Rosé Pine / Nord / 中国传统色 / Nippon Colors / Radix 暗色层级，
 * 提供 10 套面向钢琴曲库情绪的暗色主题令牌（6 套精修 + 4 套扩充）与 WCAG 2.1 对比度审计。
 */

import { contrastRatio, type ContrastCheckItem } from './contrast';

export { contrastRatio, hslSaturation, parseHexColor, relativeLuminance, type ContrastCheckItem } from './contrast';

export type ThemeMood =
  | 'night'
  | 'winter'
  | 'rain'
  | 'ink'
  | 'forest'
  | 'amber'
  | 'warm'
  | 'velvet'
  | 'dawn'
  | 'minimal';
export type ThemeMode = 'auto' | 'fixed';
export type ThemeMotif = 'none' | 'stars' | 'rain' | 'bokeh' | 'horizon' | 'snow' | 'mist' | 'velvet';

export const THEME_MOODS: readonly ThemeMood[] = [
  'night',
  'winter',
  'rain',
  'ink',
  'forest',
  'amber',
  'warm',
  'velvet',
  'dawn',
  'minimal',
] as const;

export interface ThemeTokens {
  mood: ThemeMood;
  label: string;
  genreHint: string;
  backgroundTop: string;
  backgroundMid: string;
  backgroundBottom: string;
  surface: string;
  surfaceMuted: string;
  surfaceHover: string;
  border: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textFaint: string;
  accent: string;
  accentHover: string;
  onAccent: string;
  accentSoft: string;
  leftHand: string;
  rightHand: string;
  leftNote: string;
  rightNote: string;
  onNote: string;
  keyPressed: string;
  onKeyPressed: string;
  gold: string;
  goldSoft: string;
  correct: string;
  wrong: string;
  focusRing: string;
  rollTop: string;
  rollBottom: string;
  rollLine: string;
  sheet: string;
  sheetActive: string;
  sheetInk: string;
  metronomeBg: string;
  metronomeInk: string;
  motif: ThemeMotif;
}

export interface ThemePreference {
  mode: ThemeMode;
  fixedMood: ThemeMood;
}

export const DEFAULT_THEME_PREFERENCE: ThemePreference = {
  mode: 'auto',
  fixedMood: 'night',
};

export const THEME_PRESETS: Record<ThemeMood, ThemeTokens> = {
  // 1. 夜航（精修：融合 Nord / Kanagawa 午夜深靛，收紧暗层阶梯、提高左右手色温呼应）
  night: {
    mood: 'night',
    label: '夜航',
    genreHint: '夜航 · 城市 · 律动',
    backgroundTop: '#0D1B2A',
    backgroundMid: '#182538',
    backgroundBottom: '#24354B',
    surface: '#132032',
    surfaceMuted: '#1B2B40',
    surfaceHover: '#243851',
    border: '#2D425D',
    borderStrong: '#456082',
    textPrimary: '#EEF3F8',
    textSecondary: '#C2D1E0',
    textFaint: '#ADBFD1',
    accent: '#9ABCE0',
    accentHover: '#B0CDE8',
    onAccent: '#0E1C2B',
    accentSoft: '#20334A',
    // 雾蓝 / 月沙金
    leftHand: '#98BADA',
    rightHand: '#DCC79E',
    leftNote: '#90B2D2',
    rightNote: '#D6C098',
    onNote: '#131F2C',
    keyPressed: '#ACC9E4',
    onKeyPressed: '#0F1C2A',
    gold: '#E0C794',
    goldSoft: '#353129',
    correct: '#8EC5A7',
    wrong: '#E2989A',
    focusRing: '#B2D0EA',
    rollTop: '#111E2E',
    rollBottom: '#1B2D42',
    rollLine: '#9ABCE01C',
    sheet: '#162537',
    sheetActive: '#203349',
    sheetInk: '#E4ECF5',
    metronomeBg: '#1C2B3E',
    metronomeInk: '#CBD7E3',
    motif: 'stars',
  },
  // 2. 霜雪（新增：灵感来自 Nord 极地霜色 + 中国传统色「霜色 / 黛蓝」，适配冬日、圣诞与清冷月光曲）
  winter: {
    mood: 'winter',
    label: '霜雪',
    genreHint: '冬日 · 霜雪 · 圣诞',
    backgroundTop: '#141E28',
    backgroundMid: '#1F2D3B',
    backgroundBottom: '#2C3E4F',
    surface: '#192532',
    surfaceMuted: '#223140',
    surfaceHover: '#2C3F52',
    border: '#384D62',
    borderStrong: '#526D87',
    textPrimary: '#F0F5F9',
    textSecondary: '#C8D6E3',
    textFaint: '#B6C7D6',
    accent: '#B7D2E6',
    accentHover: '#CBE0F0',
    onAccent: '#131F2B',
    accentSoft: '#283B4E',
    // 冰川蓝 / 霜银白蓝（冷调邻近色）
    leftHand: '#9AC2DC',
    rightHand: '#D1DEE9',
    leftNote: '#92BAD4',
    rightNote: '#C9D7E3',
    onNote: '#14202C',
    keyPressed: '#C3DAEC',
    onKeyPressed: '#121E2A',
    gold: '#E2CFA0',
    goldSoft: '#363732',
    correct: '#92C7B0',
    wrong: '#E19CA2',
    focusRing: '#C6DDEF',
    rollTop: '#16222E',
    rollBottom: '#213242',
    rollLine: '#B7D2E61C',
    sheet: '#1B2937',
    sheetActive: '#253749',
    sheetInk: '#E8F0F6',
    metronomeBg: '#21303F',
    metronomeInk: '#D0DCE6',
    motif: 'snow',
  },
  // 3. 细雨（精修：融合 Rosé Pine Moon 黛紫灰雨幕，加深顶部冷影增强纸面层次）
  rain: {
    mood: 'rain',
    label: '细雨',
    genreHint: '雨天 · 抒情 · 冷静',
    backgroundTop: '#1A1E2E',
    backgroundMid: '#262639',
    backgroundBottom: '#333147',
    surface: '#1F2132',
    surfaceMuted: '#282A3E',
    surfaceHover: '#33354C',
    border: '#3E3E57',
    borderStrong: '#5A5977',
    textPrimary: '#F1F0F7',
    textSecondary: '#C9C6D8',
    textFaint: '#B9B6CA',
    accent: '#C0B5E0',
    accentHover: '#D1C8EA',
    onAccent: '#1A1928',
    accentSoft: '#312F47',
    // 淡薰衣草 / 雨雾青蓝
    leftHand: '#BFB4DF',
    rightHand: '#9ABEDB',
    leftNote: '#B5A9D6',
    rightNote: '#93B7D5',
    onNote: '#1A1C2B',
    keyPressed: '#C7BEE3',
    onKeyPressed: '#181726',
    gold: '#DEC89C',
    goldSoft: '#3B3533',
    correct: '#8FC5AF',
    wrong: '#E29AA3',
    focusRing: '#CCC3E7',
    rollTop: '#1C1E2E',
    rollBottom: '#28293D',
    rollLine: '#C0B5E01A',
    sheet: '#222437',
    sheetActive: '#2D2F46',
    sheetInk: '#E8E6F3',
    metronomeBg: '#282A3D',
    metronomeInk: '#D1CEDE',
    motif: 'rain',
  },
  // 4. 墨韵（新增：灵感来自中国传统色「青黛 / 宣纸金」与 Nippon Colors「錆浅葱 / 藍鉄」，适配国风与东方抒情）
  ink: {
    mood: 'ink',
    label: '墨韵',
    genreHint: '国风 · 青瓷 · 水墨',
    backgroundTop: '#141F24',
    backgroundMid: '#1E2D33',
    backgroundBottom: '#2A3E44',
    surface: '#18252B',
    surfaceMuted: '#213239',
    surfaceHover: '#2B4048',
    border: '#364F57',
    borderStrong: '#4F707A',
    textPrimary: '#EEF4F3',
    textSecondary: '#C3D4D4',
    textFaint: '#B3C6C6',
    accent: '#A6CCD0',
    accentHover: '#BCDADC',
    onAccent: '#132024',
    accentSoft: '#253A40',
    // 锈浅葱 / 宣纸古金（水墨冷暖平衡）
    leftHand: '#91C1C5',
    rightHand: '#DAC8A2',
    leftNote: '#8BBAC0',
    rightNote: '#D3C19B',
    onNote: '#131F23',
    keyPressed: '#B3D5D7',
    onKeyPressed: '#121E22',
    gold: '#E0C997',
    goldSoft: '#37352B',
    correct: '#92C9AC',
    wrong: '#E29C9A',
    focusRing: '#B9D8DA',
    rollTop: '#152227',
    rollBottom: '#203239',
    rollLine: '#A6CCD01A',
    sheet: '#1B2A30',
    sheetActive: '#24383F',
    sheetInk: '#E5EFEF',
    metronomeBg: '#203137',
    metronomeInk: '#CADADA',
    motif: 'mist',
  },
  // 5. 林间（精修：融合 Everforest Dark 松苔暖绿，去冷感，更适合久练护眼）
  forest: {
    mood: 'forest',
    label: '林间',
    genreHint: '自然 · 清新 · 轻盈',
    backgroundTop: '#17221E',
    backgroundMid: '#21312A',
    backgroundBottom: '#2E4237',
    surface: '#1B2722',
    surfaceMuted: '#23332B',
    surfaceHover: '#2D4137',
    border: '#364D41',
    borderStrong: '#4E6C5C',
    textPrimary: '#EFF4EE',
    textSecondary: '#C6D5CA',
    textFaint: '#B7C9BC',
    accent: '#B5D1B4',
    accentHover: '#C8DEC7',
    onAccent: '#16221B',
    accentSoft: '#2A3D33',
    // 雾松青 / 嫩苔绿
    leftHand: '#94C3B2',
    rightHand: '#C1D6A8',
    leftNote: '#8DBDA9',
    rightNote: '#B9CFA1',
    onNote: '#15211B',
    keyPressed: '#C0D8BE',
    onKeyPressed: '#14201A',
    gold: '#DFC793',
    goldSoft: '#38382A',
    correct: '#97CFA5',
    wrong: '#E29D97',
    focusRing: '#C2DCC1',
    rollTop: '#18241F',
    rollBottom: '#23342B',
    rollLine: '#B5D1B41A',
    sheet: '#1E2D26',
    sheetActive: '#273A31',
    sheetInk: '#E4EDE5',
    metronomeBg: '#24342C',
    metronomeInk: '#CBDAD0',
    motif: 'bokeh',
  },
  // 6. 琥珀（新增：灵感来自 Kanagawa 秋叶金与黄昏琴房，适配晴朗流行、怀旧金曲与浪漫爵士）
  amber: {
    mood: 'amber',
    label: '琥珀',
    genreHint: '黄昏 · 爵士 · 怀旧',
    backgroundTop: '#231C15',
    backgroundMid: '#33281E',
    backgroundBottom: '#453627',
    surface: '#282018',
    surfaceMuted: '#34291F',
    surfaceHover: '#423426',
    border: '#504030',
    borderStrong: '#6D5742',
    textPrimary: '#F7F2EA',
    textSecondary: '#DDD1C0',
    textFaint: '#D1C3B0',
    accent: '#E3C792',
    accentHover: '#EED6AA',
    onAccent: '#231B13',
    accentSoft: '#413426',
    // 暖陶杏 / 琥珀金（暖黄邻近色）
    leftHand: '#D4B490',
    rightHand: '#DFCCA0',
    leftNote: '#CCAC88',
    rightNote: '#D8C497',
    onNote: '#231B14',
    keyPressed: '#EBD5A5',
    onKeyPressed: '#211912',
    gold: '#E8D098',
    goldSoft: '#443828',
    correct: '#9AC8A1',
    wrong: '#E69F95',
    focusRing: '#ECD5A6',
    rollTop: '#221B14',
    rollBottom: '#32271D',
    rollLine: '#E3C7921A',
    sheet: '#2C231A',
    sheetActive: '#392D21',
    sheetInk: '#F0E9DD',
    metronomeBg: '#32281E',
    metronomeInk: '#DFD3C2',
    motif: 'horizon',
  },
  // 7. 暖光（精修：深焙胡桃木与壁炉微光，区别于琥珀的金黄，更偏温暖粉陶）
  warm: {
    mood: 'warm',
    label: '暖光',
    genreHint: '温暖 · 治愈 · 民谣',
    backgroundTop: '#281F1D',
    backgroundMid: '#382825',
    backgroundBottom: '#48342F',
    surface: '#2D2220',
    surfaceMuted: '#382A27',
    surfaceHover: '#453430',
    border: '#543F3A',
    borderStrong: '#70554E',
    textPrimary: '#F7F1ED',
    textSecondary: '#DDD0C8',
    textFaint: '#D2C2B9',
    accent: '#E2C5A4',
    accentHover: '#EDD4B9',
    onAccent: '#251C19',
    accentSoft: '#43332F',
    // 烟粉陶土 / 香槟燕麦
    leftHand: '#DAB2AC',
    rightHand: '#E2CBA8',
    leftNote: '#D2AAA4',
    rightNote: '#DAC3A0',
    onNote: '#261C1A',
    keyPressed: '#E8D2B2',
    onKeyPressed: '#241B18',
    gold: '#E5CB9A',
    goldSoft: '#45372C',
    correct: '#9AC7A5',
    wrong: '#E7A099',
    focusRing: '#EAD4B5',
    rollTop: '#261E1C',
    rollBottom: '#362926',
    rollLine: '#E2C5A41A',
    sheet: '#302523',
    sheetActive: '#3D2E2B',
    sheetInk: '#EFE7E1',
    metronomeBg: '#362926',
    metronomeInk: '#DED1C9',
    motif: 'bokeh',
  },
  // 8. 丝绒（新增：灵感来自 Nippon Colors「葡萄茶」+ 中国传统色「胭脂」+ 音乐厅幕布，适配张力与舞台曲）
  velvet: {
    mood: 'velvet',
    label: '丝绒',
    genreHint: '剧院 · 戏剧 · 张力',
    backgroundTop: '#22161C',
    backgroundMid: '#311F28',
    backgroundBottom: '#422B35',
    surface: '#281A21',
    surfaceMuted: '#34222B',
    surfaceHover: '#422C37',
    border: '#513744',
    borderStrong: '#6E4C5D',
    textPrimary: '#F6EFF2',
    textSecondary: '#DECED5',
    textFaint: '#D2BFC7',
    accent: '#E0B2B9',
    accentHover: '#ECC5CB',
    onAccent: '#23151B',
    accentSoft: '#422B35',
    // 暗梅紫 / 柔绯香槟（剧院暗暖邻近色）
    leftHand: '#CFAAC0',
    rightHand: '#E3B9AF',
    leftNote: '#C6A0B7',
    rightNote: '#DBB1A7',
    onNote: '#23161C',
    keyPressed: '#E8C0BA',
    onKeyPressed: '#22151B',
    gold: '#E5CA98',
    goldSoft: '#443530',
    correct: '#99C8AE',
    wrong: '#EA9EA7',
    focusRing: '#EBC2C8',
    rollTop: '#21151B',
    rollBottom: '#301F27',
    rollLine: '#E0B2B91A',
    sheet: '#2B1D24',
    sheetActive: '#38262F',
    sheetInk: '#EFE6EA',
    metronomeBg: '#322129',
    metronomeInk: '#DFCFD6',
    motif: 'velvet',
  },
  // 9. 晨曦（精修：融合 Rosé Pine 暮紫晨霞，增强顶底色差让地平线微光更清透）
  dawn: {
    mood: 'dawn',
    label: '晨曦',
    genreHint: '晨曦 · 希望 · 渐强',
    backgroundTop: '#241D2C',
    backgroundMid: '#36283A',
    backgroundBottom: '#523A47',
    surface: '#292131',
    surfaceMuted: '#35293D',
    surfaceHover: '#44354C',
    border: '#53405B',
    borderStrong: '#6F5778',
    textPrimary: '#F7F1F4',
    textSecondary: '#E0D3DC',
    textFaint: '#D6C6D1',
    accent: '#E4B7BE',
    accentHover: '#EEC9CF',
    onAccent: '#241A28',
    accentSoft: '#423146',
    // 雾紫丁香 / 晨霞灰玫
    leftHand: '#CBB7D9',
    rightHand: '#E3B8BE',
    leftNote: '#C2AED0',
    rightNote: '#DBB0B6',
    onNote: '#221927',
    keyPressed: '#E8C1C7',
    onKeyPressed: '#211725',
    gold: '#E5CA9E',
    goldSoft: '#463838',
    correct: '#9BCAB0',
    wrong: '#E89EA6',
    focusRing: '#ECC5CA',
    rollTop: '#241D2B',
    rollBottom: '#37293D',
    rollLine: '#E4B7BE1A',
    sheet: '#2D2435',
    sheetActive: '#3B2E44',
    sheetInk: '#EFE7EC',
    metronomeBg: '#352A3C',
    metronomeInk: '#E0D3DB',
    motif: 'horizon',
  },
  // 10. 极简（精修：三角钢琴漆面石墨灰 + 宣纸象牙，古典与理性基准主题）
  minimal: {
    mood: 'minimal',
    label: '极简',
    genreHint: '古典 · 理性 · 极简',
    backgroundTop: '#16181C',
    backgroundMid: '#212429',
    backgroundBottom: '#2E3239',
    surface: '#1C1F24',
    surfaceMuted: '#252930',
    surfaceHover: '#30353D',
    border: '#3A4048',
    borderStrong: '#545C66',
    textPrimary: '#F3F4F6',
    textSecondary: '#C8CDD5',
    textFaint: '#B8BEC8',
    accent: '#DFD9C9',
    accentHover: '#ECE7DA',
    onAccent: '#17191D',
    accentSoft: '#2E3239',
    // 银灰 / 宣纸象牙
    leftHand: '#BAC2CE',
    rightHand: '#E4DFCA',
    leftNote: '#B2BAC6',
    rightNote: '#DDD8C4',
    onNote: '#17191D',
    keyPressed: '#E9E4D4',
    onKeyPressed: '#16181B',
    gold: '#DFC793',
    goldSoft: '#39362C',
    correct: '#92C5A8',
    wrong: '#E09797',
    focusRing: '#E6E1D3',
    rollTop: '#191B20',
    rollBottom: '#24282F',
    rollLine: '#DFD9C918',
    sheet: '#202328',
    sheetActive: '#2A2E35',
    sheetInk: '#E8EAEE',
    metronomeBg: '#262A30',
    metronomeInk: '#CFD4DC',
    motif: 'none',
  },
};

export function isThemeMood(value: unknown): value is ThemeMood {
  return typeof value === 'string' && Object.hasOwn(THEME_PRESETS, value);
}

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'auto' || value === 'fixed';
}

export function resolveTheme(
  mode: ThemeMode,
  songMood: ThemeMood,
  fixedMood: ThemeMood,
): ThemeTokens {
  const effectiveMood = mode === 'fixed' ? fixedMood : songMood;
  return THEME_PRESETS[effectiveMood];
}

export function selectFixedTheme(mood: ThemeMood): ThemePreference {
  return { mode: 'fixed', fixedMood: mood };
}

export function restoreAutoTheme(current: ThemePreference): ThemePreference {
  return { mode: 'auto', fixedMood: current.fixedMood };
}

/**
 * 将主题令牌转换为应用 CSS 自定义属性映射。
 */
export function themeToCssVariables(theme: ThemeTokens): Record<string, string> {
  return {
    '--bg-top': theme.backgroundTop,
    '--bg-mid': theme.backgroundMid,
    '--bg-bottom': theme.backgroundBottom,
    '--surface': theme.surface,
    '--surface-muted': theme.surfaceMuted,
    '--surface-hover': theme.surfaceHover,
    '--border': theme.border,
    '--border-strong': theme.borderStrong,
    '--text-primary': theme.textPrimary,
    '--text-secondary': theme.textSecondary,
    '--text-faint': theme.textFaint,
    '--accent': theme.accent,
    '--accent-hover': theme.accentHover,
    '--on-accent': theme.onAccent,
    '--accent-soft': theme.accentSoft,
    '--left-hand': theme.leftHand,
    '--right-hand': theme.rightHand,
    '--left-note': theme.leftNote,
    '--right-note': theme.rightNote,
    '--on-note': theme.onNote,
    '--key-pressed': theme.keyPressed,
    '--on-key-pressed': theme.onKeyPressed,
    '--gold': theme.gold,
    '--gold-soft': theme.goldSoft,
    '--correct': theme.correct,
    '--wrong': theme.wrong,
    '--focus-ring': theme.focusRing,
    '--roll-top': theme.rollTop,
    '--roll-bottom': theme.rollBottom,
    '--roll-line': theme.rollLine,
    '--sheet': theme.sheet,
    '--sheet-active': theme.sheetActive,
    '--sheet-ink': theme.sheetInk,
    '--metronome-bg': theme.metronomeBg,
    '--metronome-ink': theme.metronomeInk,
  };
}

/**
 * 将解析后的主题一次性同步到根节点，只影响样式，不触碰音频状态。
 */
export function applyThemeToDocument(
  theme: ThemeTokens,
  mode: ThemeMode,
  root: HTMLElement = document.documentElement,
): void {
  const vars = themeToCssVariables(theme);
  for (const [name, value] of Object.entries(vars)) {
    root.style.setProperty(name, value);
  }
  root.style.colorScheme = 'dark';
  root.dataset.theme = 'dark';
  root.dataset.themeMood = theme.mood;
  root.dataset.themeMotif = theme.motif;
  root.dataset.themeMode = mode;
}

/**
 * 按开发文档 5.2（正文 ≥ 4.5:1，大字/焦点图形 ≥ 3:1）全面检查单套主题的关键文字与控件对比度。
 */
export function auditThemeContrast(theme: ThemeTokens): ContrastCheckItem[] {
  const checks: Array<{ pair: string; fg: string; bg: string; min: number }> = [
    { pair: 'textPrimary / backgroundTop', fg: theme.textPrimary, bg: theme.backgroundTop, min: 4.5 },
    { pair: 'textPrimary / backgroundMid', fg: theme.textPrimary, bg: theme.backgroundMid, min: 4.5 },
    { pair: 'textPrimary / backgroundBottom', fg: theme.textPrimary, bg: theme.backgroundBottom, min: 4.5 },
    { pair: 'textSecondary / backgroundBottom', fg: theme.textSecondary, bg: theme.backgroundBottom, min: 4.5 },
    { pair: 'textFaint / backgroundBottom', fg: theme.textFaint, bg: theme.backgroundBottom, min: 4.5 },
    { pair: 'textPrimary / surface', fg: theme.textPrimary, bg: theme.surface, min: 4.5 },
    { pair: 'textSecondary / surface', fg: theme.textSecondary, bg: theme.surface, min: 4.5 },
    { pair: 'textFaint / surface', fg: theme.textFaint, bg: theme.surface, min: 4.5 },
    { pair: 'textSecondary / surfaceMuted', fg: theme.textSecondary, bg: theme.surfaceMuted, min: 4.5 },
    { pair: 'textPrimary / surfaceHover', fg: theme.textPrimary, bg: theme.surfaceHover, min: 4.5 },
    { pair: 'sheetInk / sheet', fg: theme.sheetInk, bg: theme.sheet, min: 7.0 },
    { pair: 'sheetInk / sheetActive', fg: theme.sheetInk, bg: theme.sheetActive, min: 7.0 },
    { pair: 'onAccent / accent', fg: theme.onAccent, bg: theme.accent, min: 4.5 },
    { pair: 'onAccent / accentHover', fg: theme.onAccent, bg: theme.accentHover, min: 4.5 },
    { pair: 'accent / surface', fg: theme.accent, bg: theme.surface, min: 4.5 },
    { pair: 'accent / sheetActive', fg: theme.accent, bg: theme.sheetActive, min: 4.5 },
    { pair: 'accent / accentSoft', fg: theme.accent, bg: theme.accentSoft, min: 4.5 },
    { pair: 'leftHand / surface', fg: theme.leftHand, bg: theme.surface, min: 4.5 },
    { pair: 'rightHand / surface', fg: theme.rightHand, bg: theme.surface, min: 4.5 },
    { pair: 'leftHand / surfaceMuted', fg: theme.leftHand, bg: theme.surfaceMuted, min: 4.5 },
    { pair: 'rightHand / surfaceMuted', fg: theme.rightHand, bg: theme.surfaceMuted, min: 4.5 },
    { pair: 'leftHand / sheetActive', fg: theme.leftHand, bg: theme.sheetActive, min: 4.5 },
    { pair: 'rightHand / sheetActive', fg: theme.rightHand, bg: theme.sheetActive, min: 4.5 },
    { pair: 'onNote / leftNote', fg: theme.onNote, bg: theme.leftNote, min: 4.5 },
    { pair: 'onNote / rightNote', fg: theme.onNote, bg: theme.rightNote, min: 4.5 },
    { pair: 'onKeyPressed / keyPressed', fg: theme.onKeyPressed, bg: theme.keyPressed, min: 4.5 },
    { pair: 'gold / surface', fg: theme.gold, bg: theme.surface, min: 4.5 },
    { pair: 'gold / rollBottom', fg: theme.gold, bg: theme.rollBottom, min: 4.5 },
    { pair: 'textPrimary / goldSoft', fg: theme.textPrimary, bg: theme.goldSoft, min: 4.5 },
    { pair: 'correct / surface', fg: theme.correct, bg: theme.surface, min: 4.5 },
    { pair: 'wrong / surface', fg: theme.wrong, bg: theme.surface, min: 4.5 },
    { pair: 'metronomeInk / metronomeBg', fg: theme.metronomeInk, bg: theme.metronomeBg, min: 4.5 },
    { pair: 'focusRing / surface', fg: theme.focusRing, bg: theme.surface, min: 3.0 },
    { pair: 'focusRing / backgroundBottom', fg: theme.focusRing, bg: theme.backgroundBottom, min: 3.0 },
  ];

  return checks.map(({ pair, fg, bg, min }) => {
    const ratio = Math.round(contrastRatio(fg, bg) * 100) / 100;
    return {
      pair,
      foreground: fg,
      background: bg,
      ratio,
      minRatio: min,
      pass: ratio >= min,
    };
  });
}
