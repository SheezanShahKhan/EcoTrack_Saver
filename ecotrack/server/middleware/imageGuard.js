import { httpError } from '../utils/helpers.js';
import { processImage } from '../services/imageService.js';

export default async function imageGuard(req, res, next) {
  if (!req.file) return next();
  try {
    const out = await processImage(req.file.buffer);
    req.file.buffer = out.buffer;
    req.file.mimetype = 'image/jpeg';
    req.file.size = out.buffer.length;
    req.file.sha256 = out.sha256;
    req.file.meta = out.meta;
    next();
  } catch {
    next(httpError(415, 'File is not a valid JPEG, PNG or WebP image', 'INVALID_IMAGE'));
  }
}
