// アプリアイコン: クリーム色の地にねこの顔（cat-maze と同じ絵）。  node scripts/build-icons.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const sharp = require('sharp');

const cat = await sharp('src/assets/cat.png').ensureAlpha().toBuffer();
for (const [size, name] of [[192, 'icon-192.png'], [512, 'icon-512.png'], [180, 'apple-touch-icon.png'], [64, 'favicon.png']]) {
  const inner = Math.round(size * 0.72);
  const face = await sharp(cat).resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: '#fbf0d8' } })
    .composite([{ input: face, gravity: 'center' }])
    .png({ compressionLevel: 9 })
    .toFile(`public/${name}`);
}
console.log('icons done');
