import sharp from 'sharp';
import { env } from '../config/env.js';
import { sha256Hex } from './tokenService.js';

export async function processImage(buffer) {
  const sha256 = sha256Hex(buffer);
  const img = sharp(buffer, { limitInputPixels: env.IMAGE_MAX_PIXELS, failOn: 'error' });
  const meta = await img.metadata();
  if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages || 1) > 1) {
    throw new Error('Unsupported image format or animated image');
  }
  const out = await img
    .rotate()
    .resize({ width: env.IMAGE_MAX_EDGE, height: env.IMAGE_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: env.IMAGE_JPEG_QUALITY, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });

  return {
    buffer: out.data,
    sha256,
    meta: { width: out.info.width, height: out.info.height, bytes: out.data.length, mime: 'image/jpeg' },
  };
}
