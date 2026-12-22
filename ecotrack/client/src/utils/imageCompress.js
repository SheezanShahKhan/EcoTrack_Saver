export function computeScaledDimensions(w, h, maxEdge = 1600) {
  if (!w || !h) return { width: 0, height: 0, scale: 1 };
  const scale = Math.min(1, maxEdge / Math.max(w, h));
  return {
    width: Math.round(w * scale),
    height: Math.round(h * scale),
    scale,
  };
}

function loadImageFallback(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = (err) => { URL.revokeObjectURL(url); reject(err); };
    img.src = url;
  });
}

async function encodeCanvas(canvas, quality) {
  if (typeof canvas.convertToBlob === 'function') {
    return canvas.convertToBlob({ type: 'image/jpeg', quality });
  }
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

export async function compressImage(
  source,
  { maxEdge = 1600, quality = 0.82, minQuality = 0.6, targetBytes = 500 * 1024 } = {},
) {
  let bitmap = null;
  let canvas = null;
  try {
    const isVideo = typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement;
    let drawSource = source;
    let w;
    let h;

    if (isVideo) {
      w = source.videoWidth;
      h = source.videoHeight;
    } else {
      try {
        bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' });
        drawSource = bitmap;
        w = bitmap.width;
        h = bitmap.height;
      } catch {
        const img = await loadImageFallback(source);
        drawSource = img;
        w = img.naturalWidth || img.width;
        h = img.naturalHeight || img.height;
      }
    }

    const { width, height } = computeScaledDimensions(w, h, maxEdge);
    canvas = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(width, height)
      : Object.assign(document.createElement('canvas'), { width, height });

    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(drawSource, 0, 0, width, height);

    let q = quality;
    let blob = await encodeCanvas(canvas, q);
    while (blob && blob.size > targetBytes && q > minQuality) {
      q = Math.max(minQuality, Math.round((q - 0.07) * 100) / 100);
      const next = await encodeCanvas(canvas, q);
      if (next) blob = next;
      if (q <= minQuality) break;
    }

    if (!blob) throw new Error('toBlob returned null');
    return { blob, width, height, bytes: blob.size, quality: q, compressed: true };
  } catch {
    return { blob: source, width: 0, height: 0, bytes: source?.size || 0, quality: 1, compressed: false };
  } finally {
    bitmap?.close?.();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}
