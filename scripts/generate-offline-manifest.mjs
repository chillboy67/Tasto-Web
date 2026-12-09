import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');

if (!fs.existsSync(distDir)) {
  throw new Error('dist/ directory not found. Run `npm run build` first.');
}

function collectFiles(dir, baseDir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(fullPath, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, fullPath).split(path.sep).join('/');
      if (rel === 'sw.js' || rel === 'offline-manifest.json') continue;
      files.push({ rel, fullPath });
    }
  }
  return files;
}

const allFiles = collectFiles(distDir, distDir).sort((a, b) => a.rel.localeCompare(b.rel));
const hash = crypto.createHash('sha256');
const precacheAssets = ['./'];
const counts = { total: allFiles.length, samples: 0, fonts: 0, songs: 0, bundles: 0 };

for (const file of allFiles) {
  const stat = fs.statSync(file.fullPath);
  hash.update(`${file.rel}:${stat.size}\n`);
  if (file.rel.startsWith('samples/')) counts.samples++;
  else if (file.rel.startsWith('fonts/')) counts.fonts++;
  else if (file.rel.startsWith('songs/')) counts.songs++;
  else if (file.rel.startsWith('assets/')) counts.bundles++;

  // 预缓存核心外壳、JS/CSS、全部 30 钢琴采样、本地字体及全部可跟练曲谱 JSON，保证离线冷启动完整可用
  const shouldPrecache =
    file.rel === 'index.html' ||
    file.rel === 'manifest.webmanifest' ||
    file.rel === 'icon.svg' ||
    file.rel.startsWith('assets/') ||
    file.rel.startsWith('fonts/') ||
    file.rel.startsWith('samples/') ||
    (file.rel.startsWith('songs/') && file.rel.endsWith('.score.json'));
  if (shouldPrecache) {
    precacheAssets.push(`./${file.rel}`);
  }
}

const cacheVersion = hash.digest('hex').slice(0, 12);
const manifest = {
  version: cacheVersion,
  generatedAt: new Date().toISOString(),
  counts,
  precacheCount: precacheAssets.length,
  precacheAssets,
};

fs.writeFileSync(
  path.join(distDir, 'offline-manifest.json'),
  `${JSON.stringify(manifest, null, 2)}\n`,
  'utf-8',
);

const swPath = path.join(distDir, 'sw.js');
if (fs.existsSync(swPath)) {
  const rawSw = fs.readFileSync(swPath, 'utf-8');
  const renderedSw = rawSw
    .replaceAll('__PIANO_CACHE_VERSION__', cacheVersion)
    .replace('__PIANO_PRECACHE_ASSETS__', JSON.stringify(precacheAssets, null, 2));
  fs.writeFileSync(swPath, renderedSw, 'utf-8');
}

console.log(
  `Offline manifest generated: version=${cacheVersion}, precache=${precacheAssets.length} files (samples=${counts.samples}, fonts=${counts.fonts}, songs=${counts.songs}, bundles=${counts.bundles})`,
);
