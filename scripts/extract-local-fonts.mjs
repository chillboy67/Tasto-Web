import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Academico } from '../node_modules/vexflow/build/esm/src/fonts/academico.js';
import { AcademicoBold } from '../node_modules/vexflow/build/esm/src/fonts/academicobold.js';
import { Bravura } from '../node_modules/vexflow/build/esm/src/fonts/bravura.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fontsDir = path.resolve(__dirname, '../public/fonts');
fs.mkdirSync(fontsDir, { recursive: true });

function writeDataUriFont(filename, dataUri) {
  const prefix = 'data:font/woff2;charset=utf-8;base64,';
  if (!dataUri.startsWith(prefix)) {
    throw new Error(`Unexpected font data URI format for ${filename}`);
  }
  const buf = Buffer.from(dataUri.slice(prefix.length), 'base64');
  const outPath = path.join(fontsDir, filename);
  fs.writeFileSync(outPath, buf);
  console.log(`Wrote ${filename} (${buf.length} bytes)`);
}

writeDataUriFont('Bravura.woff2', Bravura);
writeDataUriFont('Academico-Regular.woff2', Academico);
writeDataUriFont('Academico-Bold.woff2', AcademicoBold);
