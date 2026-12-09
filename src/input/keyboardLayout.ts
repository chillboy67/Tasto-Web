/**
 * 物理键位（KeyboardEvent.code）到界面键帽标签的布局映射。
 * 演奏触发始终绑定物理 KeyboardEvent.code，本模块仅负责在不同键盘布局（QWERTY / AZERTY / QWERTZ / Dvorak 或浏览器 Keyboard API）下显示真实键帽文字。
 */

export type KeyboardLayoutId = 'auto' | 'qwerty' | 'azerty' | 'qwertz' | 'dvorak';

export interface KeyboardLayoutOption {
  id: KeyboardLayoutId;
  label: string;
  description: string;
}

export const KEYBOARD_LAYOUT_OPTIONS: readonly KeyboardLayoutOption[] = [
  { id: 'auto', label: '自动检测（回退 QWERTY）', description: '优先读取浏览器 Keyboard Layout API，不支持时回退 QWERTY' },
  { id: 'qwerty', label: 'QWERTY（标准美式）', description: '通用美式/中文输入法物理键盘布局' },
  { id: 'azerty', label: 'AZERTY（法语布局）', description: '物理 KeyA 显示 Q，KeyQ 显示 A，KeyW 显示 Z，KeyZ 显示 W' },
  { id: 'qwertz', label: 'QWERTZ（德语布局）', description: '物理 KeyY 显示 Z，KeyZ 显示 Y，标点位随德语键帽显示' },
  { id: 'dvorak', label: 'Dvorak（德沃夏克）', description: '按物理位置映射至 Dvorak 字符标签' },
] as const;

const QWERTY_LABELS: Record<string, string> = {
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
};

const LAYOUT_OVERRIDES: Record<Exclude<KeyboardLayoutId, 'auto' | 'qwerty'>, Record<string, string>> = {
  azerty: {
    KeyQ: 'A',
    KeyW: 'Z',
    KeyA: 'Q',
    KeyZ: 'W',
    KeyM: ',',
    Semicolon: 'M',
    Quote: 'Ù',
    Comma: ';',
    Period: ':',
    Slash: '!',
    BracketLeft: '^',
    BracketRight: '$',
    Minus: ')',
    Equal: '=',
    Backquote: '²',
  },
  qwertz: {
    KeyY: 'Z',
    KeyZ: 'Y',
    Semicolon: 'Ö',
    Quote: 'Ä',
    BracketLeft: 'Ü',
    BracketRight: '+',
    Minus: 'ß',
    Equal: '´',
    Slash: '-',
    Backslash: '#',
    Backquote: '^',
  },
  dvorak: {
    KeyQ: "'",
    KeyW: ',',
    KeyE: '.',
    KeyR: 'P',
    KeyT: 'Y',
    KeyY: 'F',
    KeyU: 'G',
    KeyI: 'C',
    KeyO: 'R',
    KeyP: 'L',
    BracketLeft: '/',
    BracketRight: '=',
    KeyA: 'A',
    KeyS: 'O',
    KeyD: 'E',
    KeyF: 'U',
    KeyG: 'I',
    KeyH: 'D',
    KeyJ: 'H',
    KeyK: 'T',
    KeyL: 'N',
    Semicolon: 'S',
    Quote: '-',
    KeyZ: ';',
    KeyX: 'Q',
    KeyC: 'J',
    KeyV: 'K',
    KeyB: 'X',
    KeyN: 'B',
    KeyM: 'M',
    Comma: 'W',
    Period: 'V',
    Slash: 'Z',
    Minus: '[',
    Equal: ']',
  },
};

export function isKeyboardLayoutId(value: unknown): value is KeyboardLayoutId {
  return value === 'auto' || value === 'qwerty' || value === 'azerty' || value === 'qwertz' || value === 'dvorak';
}

export function formatKeyLabel(
  code: string,
  layout: KeyboardLayoutId = 'qwerty',
  detectedMap?: ReadonlyMap<string, string> | null,
): string {
  if (layout === 'auto' && detectedMap) {
    const mapped = detectedMap.get(code);
    if (mapped && mapped.trim()) {
      return mapped.length === 1 ? mapped.toUpperCase() : mapped;
    }
  }
  if (layout !== 'auto' && layout !== 'qwerty') {
    const override = LAYOUT_OVERRIDES[layout][code];
    if (override) return override;
  }
  return QWERTY_LABELS[code] ?? code.replace(/^(Key|Digit)/, '');
}

interface NavigatorKeyboardLike {
  getLayoutMap?: () => Promise<ReadonlyMap<string, string>>;
}

/**
 * 在支持的浏览器（Chromium / Electron）中安全读取系统键盘布局映射。
 * 失败或不支持时返回 null，调用方自动回退至 QWERTY 标签。
 */
export async function detectBrowserKeyboardLayoutMap(): Promise<ReadonlyMap<string, string> | null> {
  if (typeof navigator === 'undefined') return null;
  const keyboard = (navigator as Navigator & { keyboard?: NavigatorKeyboardLike }).keyboard;
  if (!keyboard || typeof keyboard.getLayoutMap !== 'function') return null;
  try {
    return await keyboard.getLayoutMap();
  } catch {
    return null;
  }
}

export function inferDetectedLayoutName(detectedMap: ReadonlyMap<string, string> | null): string {
  if (!detectedMap) return '未暴露 Keyboard API（回退 QWERTY）';
  const q = detectedMap.get('KeyQ')?.toUpperCase();
  const y = detectedMap.get('KeyY')?.toUpperCase();
  const s = detectedMap.get('KeyS')?.toUpperCase();
  if (q === 'A') return '自动检测：AZERTY';
  if (y === 'Z') return '自动检测：QWERTZ';
  if (s === 'O') return '自动检测：Dvorak';
  return '自动检测：QWERTY';
}
