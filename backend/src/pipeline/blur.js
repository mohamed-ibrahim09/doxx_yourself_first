// Blur/pixelate sensitive regions on the working image and output a metadata-free JPEG.
// NOTE: never call .withMetadata()/.keepMetadata()/.withExif() here — sharp strips all metadata by default.
import sharp from 'sharp';
import { padBox, toPixelRect } from './boxes.js';

export async function redactRegion(workBuffer, rect) {
  const { width: w, height: h } = rect;
  const small = Math.max(1, Math.round(Math.max(w, h) / 12));
  // 1) pixelate (destroys detail irreversibly), 2) strong gaussian blur on top.
  const pix = await sharp(workBuffer)
    .extract(rect)
    .resize({ width: Math.max(1, Math.round((w / Math.max(w, h)) * small)), height: Math.max(1, Math.round((h / Math.max(w, h)) * small)), fit: 'fill' })
    .toBuffer();
  let img = sharp(pix).resize({ width: w, height: h, fit: 'fill', kernel: 'nearest' });
  if (w >= 3 && h >= 3) img = img.blur(Math.min(1000, Math.max(12, w / 8)));
  return img.jpeg({ quality: 90 }).toBuffer();
}

// boxes: Box[] (ratios). Returns { buffer, blurredCount }.
export async function blurBoxes(workBuffer, width, height, boxes, pad = 0.06) {
  if (!boxes.length) return { buffer: workBuffer, blurredCount: 0 }; // already metadata-free (sharp output)
  const composites = [];
  for (const box of boxes) {
    const rect = toPixelRect(padBox(box, pad), width, height);
    const input = await redactRegion(workBuffer, rect);
    composites.push({ input, left: rect.left, top: rect.top });
  }
  const buffer = await sharp(workBuffer).composite(composites).jpeg({ quality: 85 }).toBuffer();
  return { buffer, blurredCount: composites.length };
}
