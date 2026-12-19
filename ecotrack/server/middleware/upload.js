import multer from 'multer';
import { httpError } from '../utils/helpers.js';
export default multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => (/^image\/(jpeg|png|webp)$/.test(file.mimetype) ? cb(null, true) : cb(httpError(400, 'Only JPEG, PNG or WebP images are allowed'))),
});
