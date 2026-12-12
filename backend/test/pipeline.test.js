// End-to-end pipeline with mocked Rekognition/Bedrock clients (offline).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import exifr from 'exifr';
import { analyzeImage, UnsupportedImageError } from '../src/pipeline/analyze.js';
import { detectImageType } from '../src/pipeline/magic.js';
import { buildMetadata, metadataFindings } from '../src/pipeline/exif.js';

async function makeImage(w = 800, h = 600, format = 'jpeg') {
  // Checkerboard-ish noise so blur measurably changes pixels.
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = ((x >> 5) + (y >> 5)) % 2 ? 190 : 60;
    raw.set([v, 250 - v, (x * 255) / w], (y * w + x) * 3);
  }
  let img = sharp(raw, { raw: { width: w, height: h, channels: 3 } });
  img = format === 'png' ? img.png() : format === 'webp' ? img.webp() : img.jpeg({ quality: 95 }).withExif({ IFD0: { Make: 'TestCam', Model: 'TestCam X1' } });
  return img.toBuffer();
}

function mockRekognition({ faceBox, lineBox }) {
  const calls = [];
  return {
    calls,
    send: async (cmd) => {
      const name = cmd.constructor.name;
      calls.push(name);
      assert.ok(Buffer.isBuffer(cmd.input.Image.Bytes));
      if (name === 'DetectTextCommand') return { TextDetections: [
        { Type: 'LINE', DetectedText: 'ali@example.com', Confidence: 98, Geometry: { BoundingBox: lineBox } },
        { Type: 'LINE', DetectedText: 'Nice day', Confidence: 97, Geometry: { BoundingBox: { Left: 0.05, Top: 0.9, Width: 0.2, Height: 0.05 } } },
      ] };
      if (name === 'DetectLabelsCommand') return { Labels: [{ Name: 'Person', Confidence: 99 }, { Name: 'Building', Confidence: 88, Instances: [] }] };
      if (name === 'DetectFacesCommand') return { FaceDetails: [{ BoundingBox: faceBox, Confidence: 99.5 }] };
      throw new Error(`unexpected ${name}`);
    },
  };
}

const meanAbsDiff = async (a, b, rect) => {
  const ea = await sharp(a).extract(rect).raw().toBuffer();
  const eb = await sharp(b).extract(rect).raw().toBuffer();
  let s = 0;
  for (let i = 0; i < ea.length; i++) s += Math.abs(ea[i] - eb[i]);
  return s / ea.length;
};

test('magic bytes detection', async () => {
  assert.equal(detectImageType(await makeImage(32, 32, 'jpeg')), 'jpeg');
  assert.equal(detectImageType(await makeImage(32, 32, 'png')), 'png');
  assert.equal(detectImageType(await makeImage(32, 32, 'webp')), 'webp');
  assert.equal(detectImageType(Buffer.from('<?xml version="1.0"?><svg></svg>')), null);
  assert.equal(detectImageType(Buffer.from('GIF89a......')), null);
});

test('metadata builder + GPS finding', () => {
  const m = buildMetadata({ latitude: 30.786512, longitude: 31.000412, Make: 'Apple', Model: 'iPhone 15', DateTimeOriginal: new Date('2026-01-02T03:04:05Z') });
  assert.deepEqual(m.gps, { lat: 30.786512, lon: 31.000412 });
  assert.equal(m.device, 'Apple iPhone 15');
  assert.equal(m.takenAt, '2026-01-02T03:04:05.000Z');
  const f = metadataFindings(m);
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].category, f[0].severity, f[0].source, f[0].box, f[0].label], ['LOCATION', 'CRITICAL', 'METADATA', null, 'GPS coordinates embedded in file']);
  assert.equal(buildMetadata({ latitude: 0, longitude: 0 }).gps, null);
  assert.deepEqual(buildMetadata(undefined), { hadExif: false, gps: null, device: null, takenAt: null });
});

test('real EXIF GPS/device/time extracted from file bytes', async () => {
  const { extractMetadata } = await import('../src/pipeline/exif.js');
  const b = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#888' } }).jpeg()
    .withExif({ IFD0: { Make: 'Apple', Model: 'iPhone 15' }, IFD2: { DateTimeOriginal: '2026:01:02 03:04:05' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '30/1 47/1 1234/100', GPSLongitudeRef: 'E', GPSLongitude: '31/1 0/1 0/1' } })
    .toBuffer();
  const m = await extractMetadata(b);
  assert.equal(m.hadExif, true);
  assert.ok(Math.abs(m.gps.lat - 30.7868) < 0.001 && m.gps.lon === 31);
  assert.equal(m.device, 'Apple iPhone 15');
  assert.match(m.takenAt, /^2026-01-0/);
});

test('analyzeImage: findings, blur applied, metadata stripped, bedrock fallback', async () => {
  const original = await makeImage(2400, 1800);
  assert.equal((await exifr.parse(original))?.Make, 'TestCam');
  const faceBox = { Left: 0.4, Top: 0.2, Width: 0.15, Height: 0.2 };
  const lineBox = { Left: 0.1, Top: 0.6, Width: 0.3, Height: 0.06 };
  const rekognition = mockRekognition({ faceBox, lineBox });
  const bedrock = { send: async () => { throw new Error('offline'); } };

  const r = await analyzeImage(original, { rekognition, bedrock, modelId: 'm' });
  assert.deepEqual(r.image, { width: 2048, height: 1536 });
  assert.equal(r.metadata.hadExif, true);
  assert.equal(r.metadata.device, 'TestCam X1');
  assert.equal(r.attackerSource, 'HEURISTIC');
  assert.deepEqual(rekognition.calls.sort(), ['DetectFacesCommand', 'DetectLabelsCommand', 'DetectTextCommand']);

  const cats = r.findings.map((f) => f.category);
  assert.ok(cats.includes('FACE') && cats.includes('CONTACT') && cats.includes('TEXT') && cats.includes('PLACE'));
  const face = r.findings.find((f) => f.category === 'FACE');
  const contact = r.findings.find((f) => f.category === 'CONTACT');
  const text = r.findings.find((f) => f.category === 'TEXT');
  assert.equal(face.blurred, true);
  assert.equal(contact.blurred, true);
  assert.equal(text.blurred, true); // privacy-first: all readable text is blurred
  assert.doesNotMatch(contact.detail, /ali@example\.com/);
  assert.equal(r.blurredCount, 3);
  for (const f of r.findings) assert.deepEqual(Object.keys(f).sort(), ['blurred', 'box', 'category', 'confidence', 'detail', 'id', 'label', 'severity', 'source']);
  assert.ok(r.attackerView.riskScore > 0 && r.attackerView.riskScore <= 100);

  // Safe image: JPEG, same dims, no metadata at all.
  const meta = await sharp(r.safeBuffer).metadata();
  assert.equal(meta.format, 'jpeg');
  assert.equal(meta.width, 2048);
  assert.equal(meta.exif, undefined);
  assert.equal(meta.xmp, undefined);
  assert.equal(await exifr.parse(r.safeBuffer).catch(() => undefined), undefined);

  // Face region changed heavily vs un-blurred work image, untouched region (bottom-right) did not.
  const work = await sharp(original).rotate().resize({ width: 2048, height: 2048, fit: 'inside' }).jpeg({ quality: 85 }).toBuffer();
  const faceRect = { left: Math.round(0.42 * 2048), top: Math.round(0.22 * 1536), width: 250, height: 230 };
  const calmRect = { left: 1800, top: 1300, width: 150, height: 150 };
  const dFace = await meanAbsDiff(work, r.safeBuffer, faceRect);
  const dCalm = await meanAbsDiff(work, r.safeBuffer, calmRect);
  assert.ok(dFace > 20, `face region should be blurred (diff ${dFace})`);
  assert.ok(dCalm < 8, `other regions should be preserved (diff ${dCalm})`);
  assert.ok(dFace > dCalm * 5);
});

test('analyzeImage rejects non-images', async () => {
  const rekognition = { send: async () => { throw new Error('should not be called'); } };
  await assert.rejects(analyzeImage(Buffer.from('#!/bin/sh\necho pwned\n'), { rekognition, bedrock: rekognition, modelId: 'm' }), UnsupportedImageError);
  // Valid magic, corrupt body
  const corrupt = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);
  await assert.rejects(analyzeImage(corrupt, { rekognition, bedrock: rekognition, modelId: 'm' }), UnsupportedImageError);
});

test('analyzeImage uses Bedrock output when valid and merges extraFindings', async () => {
  const original = await makeImage(640, 480, 'png');
  const rekognition = mockRekognition({ faceBox: { Left: 0.1, Top: 0.1, Width: 0.2, Height: 0.2 }, lineBox: { Left: 0.5, Top: 0.5, Width: 0.2, Height: 0.05 } });
  const bedrock = { send: async () => ({ output: { message: { content: [{ text: '```json\n{"riskScore":64,"riskLevel":"HIGH","headline":"Your email is readable","inferences":[{"title":"Contact","evidence":"email on paper","severity":"HIGH"}],"advice":["Crop it"],"extraFindings":[{"category":"PLACE","label":"Arabic sign","detail":"Pharmacy sign","severity":"MEDIUM"}]}\n```' }] } } }) };
  const r = await analyzeImage(original, { rekognition, bedrock, modelId: 'm' });
  assert.equal(r.attackerSource, 'BEDROCK');
  assert.equal(r.attackerView.riskScore, 64);
  assert.equal(r.attackerView.riskLevel, 'HIGH');
  const extra = r.findings.find((f) => f.source === 'BEDROCK');
  assert.equal(extra.label, 'Arabic sign');
  assert.equal(extra.box, null);
  assert.deepEqual(r.image, { width: 640, height: 480 });
  assert.equal(r.metadata.hadExif, false);
});
