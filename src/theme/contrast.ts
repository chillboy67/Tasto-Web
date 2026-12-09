/**
 * WCAG 2.1 色彩对比度与低饱和度检查工具
 * 用于冻结并持续验证九套主题在各界面层级上的文字可读性。
 */

export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface ContrastCheckItem {
  pair: string;
  foreground: string;
  background: string;
  ratio: number;
  minRatio: number;
  pass: boolean;
}

const HEX_PATTERN = /^#([0-9a-f]{6})$/i;

export function parseHexColor(hex: string): RgbColor {
  const match = HEX_PATTERN.exec(hex.trim());
  if (!match) {
    throw new Error(`无效的 6 位 HEX 颜色值: ${hex}`);
  }
  const value = Number.parseInt(match[1], 16);
  return {
    r: (value >> 16) & 0xff,
    g: (value >> 8) & 0xff,
    b: value & 0xff,
  };
}

function linearizeChannel(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHexColor(hex);
  return (
    0.2126 * linearizeChannel(r) +
    0.7152 * linearizeChannel(g) +
    0.0722 * linearizeChannel(b)
  );
}

/**
 * 计算两个 HEX 颜色之间的 WCAG 2.1 对比度（范围 1 ~ 21）。
 */
export function contrastRatio(foreground: string, background: string): number {
  const l1 = relativeLuminance(foreground);
  const l2 = relativeLuminance(background);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * 计算 HSL 饱和度（0 ~ 1），用于核验低饱和视觉约束。
 */
export function hslSaturation(hex: string): number {
  const { r, g, b } = parseHexColor(hex);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  if (delta === 0) return 0;
  const lightness = (max + min) / 2;
  return delta / (1 - Math.abs(2 * lightness - 1));
}
