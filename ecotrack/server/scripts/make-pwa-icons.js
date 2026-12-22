import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../../client/public/icons');

const svg = (size, pad = 0) => {
  const rx = Math.round(size * 0.18);
  const fontSize = Math.round((size - pad * 2) * 0.42);
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <rect width="${size}" height="${size}" rx="${pad ? 0 : rx}" fill="#16A34A"/>
      <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-family="sans-serif" font-weight="bold" font-size="${fontSize}" fill="#FFFFFF">ET</text>
    </svg>`,
  );
};

await fs.mkdir(outDir, { recursive: true });
await Promise.all([
  sharp(svg(192)).png().toFile(path.join(outDir, 'icon-192.png')),
  sharp(svg(512)).png().toFile(path.join(outDir, 'icon-512.png')),
  sharp(svg(512, 64)).png().toFile(path.join(outDir, 'icon-maskable-512.png')),
]);
console.log('Generated PWA icons in', outDir);
