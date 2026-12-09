/**
 * 曲库源配置：决定 catalog.json 与谱面文件的根地址。
 *
 * 优先级：用户运行时设置（localStorage） > 构建期环境变量 VITE_SCORE_BASE_URL > 同源 scores/ 目录。
 * 根地址下应同时存在 catalog.json 与各曲目的 <id>.score.json，
 * 因而切换整份曲库托管只需改这一处（例如 GitHub Raw / Pages / 对象存储）。
 */

export const SCORE_SOURCE_STORAGE_KEY = 'tasto.score-base-url.v1';

function readEnvBaseUrl(): string {
  try {
    const value = import.meta.env?.VITE_SCORE_BASE_URL;
    return typeof value === 'string' ? value.trim() : '';
  } catch {
    return '';
  }
}

/** 去掉末尾斜杠，保留空字符串表示“未配置”。 */
export function normalizeScoreBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

/** 构建期默认根地址：未配置环境变量时使用同源 scores/ 目录。 */
export function getDefaultScoreBaseUrl(): string {
  const envBase = readEnvBaseUrl();
  if (envBase) return normalizeScoreBaseUrl(envBase);
  const base = import.meta.env?.BASE_URL ?? '/';
  return `${normalizeScoreBaseUrl(base)}/scores`;
}

/** 用户自定义根地址；未设置时返回 null。 */
export function getScoreBaseUrlOverride(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(SCORE_SOURCE_STORAGE_KEY);
    if (!stored) return null;
    const normalized = normalizeScoreBaseUrl(stored);
    return normalized || null;
  } catch {
    return null;
  }
}

/** 当前生效的曲库根地址。 */
export function getScoreBaseUrl(): string {
  return getScoreBaseUrlOverride() ?? getDefaultScoreBaseUrl();
}

/** 保存自定义根地址；传 null 或空串表示恢复构建期默认。 */
export function setScoreBaseUrlOverride(raw: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized = raw ? normalizeScoreBaseUrl(raw) : '';
    if (!normalized) {
      window.localStorage.removeItem(SCORE_SOURCE_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(SCORE_SOURCE_STORAGE_KEY, normalized);
  } catch {
    /* 隐私模式下 localStorage 不可写时静默降级为默认地址 */
  }
}

export function isScoreBaseUrlCustomized(): boolean {
  return getScoreBaseUrlOverride() !== null;
}

/** 拼接曲库根地址下的资源 URL。 */
export function resolveScoreAssetUrl(relativePath: string, baseUrl = getScoreBaseUrl()): string {
  const cleanPath = relativePath.replace(/^\/+/, '');
  return `${normalizeScoreBaseUrl(baseUrl)}/${cleanPath}`;
}

export function getCatalogUrl(baseUrl = getScoreBaseUrl()): string {
  return resolveScoreAssetUrl('catalog.json', baseUrl);
}
