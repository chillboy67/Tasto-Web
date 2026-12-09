#!/usr/bin/env node
/**
 * 生成云端曲库清单 scores/catalog.json。
 *
 * - 曲目元数据唯一来源：src/content/generatedCatalog.json
 * - 谱面唯一来源：scores/<id>.score.json
 * - 为每首曲目写入相对路径、字节数与内容 SHA-256，运行时据此校验缓存
 * - 双向校验：清单缺谱面、谱面缺清单都会直接失败，保证不漏曲目
 *
 * 用法：npm run scores:catalog
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SCORES_DIR = path.join(ROOT, 'scores');
const SEEDS_FILE = path.join(ROOT, 'src/content/generatedCatalog.json');
const OUTPUT_FILE = path.join(SCORES_DIR, 'catalog.json');

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

if (!fs.existsSync(SEEDS_FILE)) fail(`缺少曲目元数据：${path.relative(ROOT, SEEDS_FILE)}`);
if (!fs.existsSync(SCORES_DIR)) fail('缺少 scores/ 目录');

const seeds = JSON.parse(fs.readFileSync(SEEDS_FILE, 'utf-8'));
if (!Array.isArray(seeds) || seeds.length === 0) fail('generatedCatalog.json 不是非空数组');

const scoreFiles = fs
  .readdirSync(SCORES_DIR, { withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith('.score.json'))
  .map(entry => entry.name);

const seedIds = new Set(seeds.map(seed => seed.id));
const fileNameById = new Map(scoreFiles.map(file => [file.replace(/\.score\.json$/, ''), file]));

const missingScores = seeds.filter(seed => !fileNameById.has(seed.id)).map(seed => seed.id);
if (missingScores.length > 0) {
  fail(`以下曲目缺少谱面文件（scores/<id>.score.json）：${missingScores.join('、')}`);
}

const orphanScores = scoreFiles.filter(file => !seedIds.has(file.replace(/\.score\.json$/, '')));
if (orphanScores.length > 0) {
  fail(`以下谱面没有对应曲目元数据：${orphanScores.join('、')}`);
}

const duplicateIds = seeds.map(seed => seed.id).filter((id, index, all) => all.indexOf(id) !== index);
if (duplicateIds.length > 0) fail(`曲目 ID 重复：${[...new Set(duplicateIds)].join('、')}`);

const songs = seeds.map(seed => {
  const fileName = fileNameById.get(seed.id);
  const fullPath = path.join(SCORES_DIR, fileName);
  const buffer = fs.readFileSync(fullPath);

  let parsed;
  try {
    parsed = JSON.parse(buffer.toString('utf-8'));
  } catch {
    fail(`谱面 JSON 解析失败：scores/${fileName}`);
  }
  if (parsed.id !== seed.id) {
    fail(`谱面 id 与清单不一致：scores/${fileName}（谱面 ${parsed.id} / 清单 ${seed.id}）`);
  }

  return {
    ...seed,
    scoreFile: fileName,
    sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    bytes: buffer.byteLength,
  };
});

const catalogVersion = crypto
  .createHash('sha256')
  .update(songs.map(song => `${song.id}:${song.sha256}`).join('\n'))
  .digest('hex')
  .slice(0, 16);

const missingProvenance = songs
  .filter(song => !song.provenanceFile || !song.acceptanceRecordFile)
  .map(song => song.id);
if (missingProvenance.length > 0) {
  console.warn(
    `⚠ 以下曲目尚未登记来源/验收记录（可正常加载，但发布前需补齐）：${missingProvenance.join('、')}`,
  );
}

const catalog = {
  schemaVersion: 1,
  catalogVersion,
  generatedAt: new Date().toISOString(),
  songCount: songs.length,
  totalBytes: songs.reduce((sum, song) => sum + song.bytes, 0),
  songs,
};

fs.writeFileSync(OUTPUT_FILE, `${JSON.stringify(catalog, null, 2)}\n`, 'utf-8');

const totalMb = (catalog.totalBytes / 1024 / 1024).toFixed(2);
console.log(
  `✓ 云端曲库清单已生成：scores/catalog.json（${songs.length} 首，${totalMb} MB，catalogVersion=${catalogVersion}）`,
);
