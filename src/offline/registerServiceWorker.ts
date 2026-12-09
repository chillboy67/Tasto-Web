/**
 * 浏览器离线 Service Worker 注册与版本更新检测。
 * - 在 Electron 桌面协议（app:）或 file: 协议下自动跳过，不干扰桌面包直接读取本地文件。
 * - 在 http/https 浏览器环境下注册 ./sw.js，支持离线冷启动与缓存更新提示。
 */

export interface OfflineRegistrationResult {
  status: 'registered' | 'skipped_electron' | 'skipped_protocol' | 'unsupported' | 'failed';
  reason?: string;
}

export async function registerOfflineServiceWorker(): Promise<OfflineRegistrationResult> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { status: 'unsupported', reason: '非浏览器运行环境' };
  }
  if (window.desktopRuntime?.isElectron) {
    return { status: 'skipped_electron', reason: 'Electron 桌面版使用本地 app:// 协议直接读取打包资源' };
  }
  const protocol = window.location?.protocol ?? '';
  if (protocol !== 'http:' && protocol !== 'https:') {
    return { status: 'skipped_protocol', reason: `当前协议 ${protocol} 不支持 Service Worker` };
  }
  if (!('serviceWorker' in navigator)) {
    return { status: 'unsupported', reason: '浏览器不支持 Service Worker' };
  }
  if (import.meta.env.DEV) {
    return { status: 'skipped_protocol', reason: '开发热更新模式不注册离线 Service Worker' };
  }

  try {
    const swUrl = `${import.meta.env.BASE_URL}sw.js`;
    const registration = await navigator.serviceWorker.register(swUrl);
    if (registration.waiting) {
      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          worker.postMessage({ type: 'SKIP_WAITING' });
        }
      });
    });
    return { status: 'registered' };
  } catch (error) {
    return {
      status: 'failed',
      reason: error instanceof Error ? error.message : 'Service Worker 注册失败',
    };
  }
}
