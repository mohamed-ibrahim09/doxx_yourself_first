// Zero-upload ("local-only") photo audit. EVERYTHING here runs in the browser:
// no fetch/XHR/beacon is ever issued with the image. `exifr` is lazy-loaded so the
// main bundle stays small.

export interface LocalMeta {
  gps: { lat: number; lon: number; altitude?: number } | null;
  device: string | null;
  software: string | null;
  takenAt: Date | null;
  /** Other identifying tags worth flagging (serial numbers, owner names, lens, direction…). */
  extras: { tag: string; value: string }[];
  /** Total EXIF/TIFF tags found, for the "N tags leaked" counter. */
  tagCount: number;
}

export const LOCAL_MAX_BYTES = 60 * 1024 * 1024;
const OUT_MAX_PIXELS = 100_000_000; // keep canvases inside browser limits

const SENSITIVE_TAGS: Record<string, string> = {
  BodySerialNumber: 'Camera serial number',
  SerialNumber: 'Device serial number',
  CameraOwnerName: 'Camera owner name',
  OwnerName: 'Owner name',
  Artist: 'Artist / author',
  Copyright: 'Copyright holder',
  LensModel: 'Lens',
  LensSerialNumber: 'Lens serial number',
  ImageUniqueID: 'Unique image ID',
  GPSImgDirection: 'Compass direction the camera faced',
  GPSAltitude: 'Altitude',
  GPSSpeed: 'Travel speed',
  HostComputer: 'Host computer',
  UserComment: 'Embedded comment',
  ImageDescription: 'Embedded description',
};

function str(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'number') return String(Math.round(v * 1000) / 1000);
  if (typeof v === 'string') return v.replace(/\0/g, '').trim() || null;
  if (v instanceof Uint8Array) return null;
  try { return JSON.stringify(v).slice(0, 80); } catch { return null; }
}

export async function readLocalMeta(file: Blob): Promise<LocalMeta> {
  const exifr = await import('exifr');
  let tags: Record<string, unknown> | null = null;
  try {
    tags = (await exifr.parse(file, { tiff: true, exif: true, gps: true, xmp: false, icc: false, iptc: false, jfif: false, mergeOutput: true, translateValues: true, reviveValues: true })) ?? null;
  } catch { tags = null; }
  if (!tags) return { gps: null, device: null, software: null, takenAt: null, extras: [], tagCount: 0 };

  const lat = typeof tags.latitude === 'number' ? tags.latitude : null;
  const lon = typeof tags.longitude === 'number' ? tags.longitude : null;
  const alt = typeof tags.GPSAltitude === 'number' ? tags.GPSAltitude : undefined;
  const make = str(tags.Make), model = str(tags.Model);
  const device = model ? (make && !model.toLowerCase().startsWith(make.toLowerCase()) ? `${make} ${model}` : model) : make;
  const t = tags.DateTimeOriginal ?? tags.CreateDate ?? tags.DateTime;
  const takenAt = t instanceof Date && !Number.isNaN(t.getTime()) ? t : null;
  const extras: { tag: string; value: string }[] = [];
  for (const [k, label] of Object.entries(SENSITIVE_TAGS)) {
    const v = str(tags[k]);
    if (v && !(k === 'GPSAltitude' && lat === null)) extras.push({ tag: label, value: v });
  }
  return {
    gps: lat !== null && lon !== null ? { lat, lon, altitude: alt } : null,
    device, software: str(tags.Software), takenAt, extras,
    tagCount: Object.keys(tags).length,
  };
}

async function decode(file: Blob): Promise<{ src: CanvasImageSource; w: number; h: number; close: () => void }> {
  // Preferred: createImageBitmap applies EXIF orientation so the clean copy is upright.
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch { /* fall through to <img> */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => undefined };
  } finally {
    // revoke after decode; the bitmap data is already in memory
    URL.revokeObjectURL(url);
  }
}

export interface CleanResult { blob: Blob; width: number; height: number; type: string }

/**
 * Re-encode through a <canvas>. A canvas holds only pixels, so EXIF, GPS, XMP, IPTC,
 * ICC and maker notes are all dropped. Output type mirrors the input (JPEG/PNG/WebP).
 */
export async function cleanPhoto(file: Blob): Promise<CleanResult> {
  const d = await decode(file);
  try {
    let w = d.w, h = d.h;
    if (w * h > OUT_MAX_PIXELS) { const k = Math.sqrt(OUT_MAX_PIXELS / (w * h)); w = Math.floor(w * k); h = Math.floor(h * k); }
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available in this browser.');
    const type = file.type === 'image/png' || file.type === 'image/webp' ? file.type : 'image/jpeg';
    if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); } // no transparency in JPEG
    ctx.drawImage(d.src, 0, 0, w, h);
    const blob: Blob | null = await new Promise((res) => canvas.toBlob(res, type, 0.92));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error('This browser could not re-encode the image.');
    return { blob, width: w, height: h, type };
  } finally {
    d.close();
  }
}

export const extFor = (type: string) => (type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg');

export function cleanName(original: string, type: string): string {
  const base = original.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'photo';
  return `${base}-clean.${extFor(type)}`;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

/**
 * Counts data-carrying requests (fetch / XHR / beacon) started after `since`
 * using the Resource Timing API, so the UI can show real evidence of "0 requests".
 */
export function watchDataRequests(onChange: (n: number) => void): () => void {
  let n = 0;
  if (typeof PerformanceObserver === 'undefined') return () => undefined;
  const po = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      const t = (e as PerformanceResourceTiming).initiatorType;
      if (t === 'fetch' || t === 'xmlhttprequest' || t === 'beacon') { n += 1; }
    }
    onChange(n);
  });
  try { po.observe({ type: 'resource', buffered: false }); } catch { return () => undefined; }
  return () => po.disconnect();
}
