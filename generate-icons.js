import sharp from 'sharp';
import { readFile } from 'node:fs/promises';

const source = await readFile('public/favicon.svg', 'utf8');
for (const size of [192, 512]) {
  await sharp(Buffer.from(source)).resize(size).png().toFile(`public/pwa-${size}.png`);
}

// Android uses the alpha channel for its notification silhouette.
const badge = source.replace(/<rect[^>]*\/>/, '').replace(/#[a-f0-9]{6}/gi, '#ffffff');
await sharp(Buffer.from(badge)).resize(96).png().toFile('public/badge-96.png');
