// Produce the working image: auto-oriented, max 2048px side, JPEG q85, metadata stripped.
// All finding boxes are ratios relative to THIS image.
import sharp from 'sharp';

export async function prepareWorkImage(buf, { maxSide = 2048, maxBytes = 5 * 1024 * 1024 } = {}) {
  for (const quality of [85, 75, 60]) {
    const { data, info } = await sharp(buf, { limitInputPixels: 100_000_000, failOn: 'error' })
      .rotate()
      .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality, mozjpeg: false })
      .toBuffer({ resolveWithObject: true });
    if (data.length <= maxBytes) return { buffer: data, width: info.width, height: info.height };
  }
  throw new Error('Working image exceeds Rekognition size limit');
}
