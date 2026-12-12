// Extract privacy-relevant metadata (GPS, device, capture time) from the ORIGINAL bytes.
import exifr from 'exifr';
import { randomUUID } from 'node:crypto';

const EMPTY = Object.freeze({ hadExif: false, gps: null, device: null, takenAt: null });

function cleanStr(v, max = 60) {
  if (typeof v !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f]/g, '').trim();
  return s ? s.slice(0, max) : null;
}

export function buildMetadata(raw) {
  if (!raw || typeof raw !== 'object' || Object.keys(raw).length === 0) return { ...EMPTY };
  let gps = null;
  const lat = Number(raw.latitude);
  const lon = Number(raw.longitude);
  if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)) {
    gps = { lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6 };
  }
  const make = cleanStr(raw.Make, 40);
  let model = cleanStr(raw.Model, 60);
  if (make && model && model.toLowerCase().startsWith(make.toLowerCase())) model = model.slice(make.length).trim() || null;
  const device = [make, model].filter(Boolean).join(' ') || null;
  let takenAt = null;
  const dt = raw.DateTimeOriginal ?? raw.CreateDate;
  if (dt instanceof Date && !Number.isNaN(dt.getTime())) takenAt = dt.toISOString();
  else if (typeof dt === 'string') takenAt = cleanStr(dt, 40);
  return { hadExif: true, gps, device, takenAt };
}

export async function extractMetadata(buf) {
  try {
    const raw = await exifr.parse(buf, {
      tiff: true, exif: true, gps: true, ifd1: false, interop: false,
      xmp: false, icc: false, iptc: false, jfif: false, ihdr: false,
      pick: ['Make', 'Model', 'DateTimeOriginal', 'CreateDate', 'GPSLatitude', 'GPSLatitudeRef', 'GPSLongitude', 'GPSLongitudeRef', 'latitude', 'longitude'],
    });
    return buildMetadata(raw);
  } catch {
    return { ...EMPTY };
  }
}

export function metadataFindings(metadata) {
  const out = [];
  if (metadata?.gps) {
    out.push({
      id: randomUUID(),
      category: 'LOCATION',
      label: 'GPS coordinates embedded in file',
      detail: 'The original file carries precise GPS coordinates in its EXIF metadata. Anyone who downloads the original can map where it was taken. The safe copy strips all metadata.',
      confidence: 100,
      severity: 'CRITICAL',
      box: null,
      source: 'METADATA',
      blurred: false,
    });
  }
  return out;
}
