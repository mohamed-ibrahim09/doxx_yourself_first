import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBox, padBox, toPixelRect, iou } from '../src/pipeline/boxes.js';

test('normalizeBox clamps out-of-range Rekognition boxes', () => {
  assert.deepEqual(normalizeBox({ Left: -0.05, Top: 0.9, Width: 0.2, Height: 0.2 }), { left: 0, top: 0.9, width: 0.15, height: 0.1 });
  assert.equal(normalizeBox({ Left: 1.2, Top: 0, Width: 0.1, Height: 0.1 }), null);
  assert.equal(normalizeBox({ Left: 0, Top: 0, Width: 0, Height: 0.1 }), null);
  assert.equal(normalizeBox(null), null);
});

test('padBox pads 6% per side and clamps to [0,1]', () => {
  const p = padBox({ left: 0.5, top: 0.5, width: 0.2, height: 0.1 });
  assert.ok(Math.abs(p.left - 0.488) < 1e-9);
  assert.ok(Math.abs(p.width - 0.224) < 1e-9);
  assert.ok(Math.abs(p.top - 0.494) < 1e-9);
  assert.ok(Math.abs(p.height - 0.112) < 1e-9);
  const edge = padBox({ left: 0, top: 0, width: 1, height: 1 });
  assert.deepEqual(edge, { left: 0, top: 0, width: 1, height: 1 });
  const corner = padBox({ left: 0.95, top: 0.97, width: 0.05, height: 0.03 });
  assert.ok(corner.left + corner.width <= 1 && corner.top + corner.height <= 1);
});

test('toPixelRect stays inside image and is at least 1x1', () => {
  const r = toPixelRect({ left: 0.99999, top: 0.99999, width: 0.00001, height: 0.00001 }, 100, 50);
  assert.ok(r.left + r.width <= 100 && r.top + r.height <= 50);
  assert.ok(r.width >= 1 && r.height >= 1);
  assert.deepEqual(toPixelRect({ left: 0.1, top: 0.2, width: 0.5, height: 0.5 }, 1000, 800), { left: 100, top: 160, width: 500, height: 400 });
  const full = toPixelRect({ left: 0, top: 0, width: 1, height: 1 }, 640, 480);
  assert.deepEqual(full, { left: 0, top: 0, width: 640, height: 480 });
});

test('iou', () => {
  const a = { left: 0, top: 0, width: 0.5, height: 0.5 };
  assert.equal(iou(a, a), 1);
  assert.equal(iou(a, { left: 0.5, top: 0.5, width: 0.5, height: 0.5 }), 0);
});
