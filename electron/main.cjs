const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, protocol, session, shell } = require('electron');

const APP_SCHEME = 'app';
const APP_HOST = 'piano-studio';
const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
const DIST_DIR = path.resolve(__dirname, '../dist');
const DEV_URL = process.env.ELECTRON_DEV_URL || '';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

function resolveDistFile(requestUrl) {
  const parsed = new URL(requestUrl);
  let pathname = decodeURIComponent(parsed.pathname || '/');
  if (pathname === '/' || pathname === '') {
    pathname = '/index.html';
  }
  const normalized = path.posix.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, '');
  const relative = normalized.replace(/^\/+/, '');
  const candidate = path.resolve(DIST_DIR, relative);
  if (!candidate.startsWith(DIST_DIR)) {
    return null;
  }
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  if (!path.extname(relative)) {
    const fallback = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(fallback)) return fallback;
  }
  return null;
}

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async request => {
    try {
      const filePath = resolveDistFile(request.url);
      if (!filePath) {
        return new Response('Not Found', {
          status: 404,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
      const data = await fs.promises.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
        },
      });
    } catch (error) {
      return new Response(error instanceof Error ? error.message : 'Internal Error', {
        status: 500,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  });
}

function configureOfflineSessionAndPermissions() {
  const ses = session.defaultSession;
  const blockedExternalRequests = [];

  // 严格离线策略：打包/生产模式下阻止一切外网请求，确保应用不隐式联网
  if (!DEV_URL) {
    ses.webRequest.onBeforeRequest((details, callback) => {
      const url = details.url || '';
      const allowed =
        url.startsWith(`${APP_ORIGIN}/`) ||
        url === APP_ORIGIN ||
        url.startsWith('data:') ||
        url.startsWith('blob:') ||
        url.startsWith('devtools:');
      if (!allowed) {
        blockedExternalRequests.push(url);
        callback({ cancel: true });
        return;
      }
      callback({});
    });

    ses.webRequest.onHeadersReceived((details, callback) => {
      const headers = { ...(details.responseHeaders || {}) };
      if ((details.url || '').startsWith(APP_ORIGIN)) {
        headers['Content-Security-Policy'] = [
          "default-src 'self' app: data: blob:; script-src 'self' app:; style-src 'self' app: 'unsafe-inline'; font-src 'self' app: data:; img-src 'self' app: data: blob:; media-src 'self' app: data: blob:; connect-src 'self' app: data: blob:;",
        ];
      }
      callback({ responseHeaders: headers });
    });
  }

  // 允许本地受信任来源访问 Web MIDI 硬件设备权限
  const isTrustedOrigin = origin => {
    if (!origin) return false;
    if (origin.startsWith(APP_ORIGIN)) return true;
    if (DEV_URL && origin.startsWith(new URL(DEV_URL).origin)) return true;
    return false;
  };

  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if ((permission === 'midi' || permission === 'midiSysex') && isTrustedOrigin(requestingOrigin)) {
      return true;
    }
    return false;
  });

  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents.getURL();
    if ((permission === 'midi' || permission === 'midiSysex') && isTrustedOrigin(url)) {
      callback(true);
      return;
    }
    callback(false);
  });

  return blockedExternalRequests;
}

function createMainWindow() {
  const isVerifyMode = process.env.PIANO_VERIFY_E2E === '1';
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1280,
    minHeight: 720,
    show: !isVerifyMode,
    backgroundColor: '#16181C',
    title: 'Tasto',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(APP_ORIGIN)) {
      return { action: 'allow' };
    }
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  if (DEV_URL) {
    void win.loadURL(DEV_URL);
  } else {
    void win.loadURL(`${APP_ORIGIN}/index.html`);
  }

  return win;
}

async function runVerificationSuite(win, blockedExternalRequests) {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  await new Promise(resolve => {
    if (!win.webContents.isLoading()) resolve();
    else win.webContents.once('did-finish-load', resolve);
  });
  await wait(500);

  const report = await win.webContents.executeJavaScript(
    `(async () => {
      const results = {
        protocol: window.location.protocol,
        href: window.location.href,
        desktopRuntime: window.desktopRuntime || null,
        title: document.title,
        webMidiAvailable: typeof navigator.requestMIDIAccess === 'function',
        webMidiGranted: false,
        midiInputCount: 0,
        midiOutputCount: 0,
        fontsLoaded: false,
        samplesDecoded: 0,
        sampleRate: null,
        baseLatencyMs: null,
        outputLatencyMs: null,
        lazySongLoaded: false,
        lazySongNotes: 0,
        azertyLabelMatches: false,
        keyboardNoStuckKey: false,
        domNodesStart: document.querySelectorAll('*').length,
        domNodesEnd: 0,
        errors: [],
      };

      try {
        // 1. 验证本地离线字体加载
        await document.fonts.ready;
        const fontResp = await fetch('./fonts/Bravura.woff2');
        const fontBuf = await fontResp.arrayBuffer();
        results.fontsLoaded = fontResp.ok && fontBuf.byteLength > 100000;
      } catch (e) {
        results.errors.push('font:' + (e && e.message ? e.message : String(e)));
      }

      try {
        // 2. 验证离线加载延迟曲谱 JSON
        const scoreResp = await fetch('./songs/scores/classical-28-turkish-march.score.json');
        const scoreJson = await scoreResp.json();
        results.lazySongLoaded = scoreResp.ok && Array.isArray(scoreJson.notes) && scoreJson.notes.length > 0;
        results.lazySongNotes = Array.isArray(scoreJson.notes) ? scoreJson.notes.length : 0;
      } catch (e) {
        results.errors.push('song:' + (e && e.message ? e.message : String(e)));
      }

      try {
        // 3. 验证全部 30 个本地钢琴 MP3 采样离线拉取与 Web Audio 解码
        const ctx = new AudioContext({ latencyHint: 'interactive' });
        results.sampleRate = ctx.sampleRate;
        results.baseLatencyMs = typeof ctx.baseLatency === 'number' ? Math.round(ctx.baseLatency * 10000) / 10 : null;
        results.outputLatencyMs = typeof ctx.outputLatency === 'number' && ctx.outputLatency > 0 ? Math.round(ctx.outputLatency * 10000) / 10 : null;
        const firstMidi = 21;
        const names = Array.from({ length: 30 }, (_, index) => {
          const midi = firstMidi + index * 3;
          const pitch = ['C', 'Ds', 'Fs', 'A'][(midi % 12) / 3];
          return pitch + (Math.floor(midi / 12) - 1) + '.mp3';
        });
        let decoded = 0;
        for (const name of names) {
          const resp = await fetch('./samples/' + name);
          if (!resp.ok) throw new Error('missing ' + name);
          const buf = await ctx.decodeAudioData(await resp.arrayBuffer());
          if (buf && buf.duration > 0) decoded++;
        }
        results.samplesDecoded = decoded;
        await ctx.close();
      } catch (e) {
        results.errors.push('audio:' + (e && e.message ? e.message : String(e)));
      }

      try {
        // 4. 验证 Electron 会话下 Web MIDI 权限自动授权
        if (typeof navigator.requestMIDIAccess === 'function') {
          const access = await navigator.requestMIDIAccess();
          results.webMidiGranted = true;
          results.midiInputCount = access.inputs.size;
          results.midiOutputCount = access.outputs.size;
        }
      } catch (e) {
        results.errors.push('midi:' + (e && e.message ? e.message : String(e)));
      }

      try {
        // 5. 切换设置中的 AZERTY 布局并进入自由弹奏验证物理键帽显示与失焦防卡键
        const settingsBtn = document.querySelector('[data-nav="settings"]');
        settingsBtn && settingsBtn.click();
        await new Promise(r => setTimeout(r, 150));
        const layoutSelect = document.querySelector('#setting-keyboard-layout');
        if (layoutSelect) {
          const nativeSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
          nativeSetter.call(layoutSelect, 'azerty');
          layoutSelect.dispatchEvent(new Event('change', { bubbles: true }));
        }
        await new Promise(r => setTimeout(r, 100));
        const freeBtn = document.querySelector('[data-nav="free_play"]');
        freeBtn && freeBtn.click();
        await new Promise(r => setTimeout(r, 200));
        const c4Key = document.querySelector('button.piano-key[data-midi="60"]');
        results.azertyLabelMatches = Boolean(c4Key && c4Key.textContent && c4Key.textContent.includes('Q'));

        // 验证进入演奏区后失焦不会残留按压态
        window.dispatchEvent(new Event('blur'));
        await new Promise(r => setTimeout(r, 100));
        const pressedKeys = document.querySelectorAll('button.piano-key.pressed').length;
        results.keyboardNoStuckKey = pressedKeys === 0;

        // 切回曲库检查 DOM 节点无持续泄漏
        const libBtn = document.querySelector('[data-nav="library"]');
        libBtn && libBtn.click();
        await new Promise(r => setTimeout(r, 150));
        results.domNodesEnd = document.querySelectorAll('*').length;
      } catch (e) {
        results.errors.push('ui:' + (e && e.message ? e.message : String(e)));
      }

      return results;
    })()`,
    true,
  );

  const output = {
    ...report,
    blockedExternalRequestCount: blockedExternalRequests.length,
    blockedExternalRequests,
    passed:
      report.protocol === 'app:' &&
      report.desktopRuntime?.isElectron === true &&
      report.fontsLoaded === true &&
      report.samplesDecoded === 30 &&
      report.lazySongLoaded === true &&
      report.webMidiAvailable === true &&
      report.webMidiGranted === true &&
      report.azertyLabelMatches === true &&
      report.keyboardNoStuckKey === true &&
      blockedExternalRequests.length === 0 &&
      report.errors.length === 0,
  };

  console.log('ELECTRON_VERIFY_REPORT=' + JSON.stringify(output));
  app.exit(output.passed ? 0 : 1);
}

app.whenReady().then(() => {
  registerAppProtocol();
  const blockedExternalRequests = configureOfflineSessionAndPermissions();
  const win = createMainWindow();

  if (process.env.PIANO_VERIFY_E2E === '1') {
    void runVerificationSuite(win, blockedExternalRequests).catch(error => {
      console.error('ELECTRON_VERIFY_ERROR', error);
      app.exit(1);
    });
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
