const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('desktopRuntime', Object.freeze({
  isElectron: true,
  platform: process.platform,
  arch: process.arch,
  protocol: 'app:',
  electronVersion: process.versions.electron,
  chromeVersion: process.versions.chrome,
}));
