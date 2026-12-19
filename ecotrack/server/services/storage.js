import { v2 as cloudinary } from 'cloudinary';
import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

export const cloudinaryConfigured = () => !!(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);

export async function storeImage(file, folder = 'reports') {
  if (cloudinaryConfigured()) {
    cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET });
    const r = await new Promise((resolve, reject) =>
      cloudinary.uploader.upload_stream({ folder: `ecotrack/${folder}`, resource_type: 'image' }, (e, res) => (e ? reject(e) : resolve(res))).end(file.buffer));
    return { url: r.secure_url, publicId: r.public_id, provider: 'cloudinary' };
  }
  const dir = path.join(__dirname, '..', 'uploads');
  await fs.mkdir(dir, { recursive: true });
  const name = `${crypto.randomUUID()}${EXT[file.mimetype] || '.jpg'}`;
  await fs.writeFile(path.join(dir, name), file.buffer);
  return { url: `${process.env.SERVER_URL || 'http://localhost:5000'}/uploads/${name}`, publicId: name, provider: 'local' };
}
