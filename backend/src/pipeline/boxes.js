// Box helpers. Box = { left, top, width, height } as 0..1 ratios of the working image.

const clamp01 = (n) => Math.min(1, Math.max(0, n));
const r4 = (n) => Math.round(n * 10000) / 10000;

// Rekognition BoundingBox {Left,Top,Width,Height} (may be slightly out of range) -> clamped Box or null.
export function normalizeBox(bb) {
  if (!bb) return null;
  const l = Number(bb.Left ?? bb.left);
  const t = Number(bb.Top ?? bb.top);
  const w = Number(bb.Width ?? bb.width);
  const h = Number(bb.Height ?? bb.height);
  if (![l, t, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
  const left = clamp01(l);
  const top = clamp01(t);
  const right = clamp01(l + w);
  const bottom = clamp01(t + h);
  if (right - left <= 0 || bottom - top <= 0) return null;
  return { left: r4(left), top: r4(top), width: r4(right - left), height: r4(bottom - top) };
}

// Pad by `pad` (fraction of the box's own size) on every side, minimum `minPad` of the image; clamp to image.
export function padBox(box, pad = 0.06, minPad = 0.004) {
  const px = Math.max(box.width * pad, minPad);
  const py = Math.max(box.height * pad, minPad);
  const left = clamp01(box.left - px);
  const top = clamp01(box.top - py);
  const right = clamp01(box.left + box.width + px);
  const bottom = clamp01(box.top + box.height + py);
  return { left, top, width: right - left, height: bottom - top };
}

// Ratio box -> integer pixel rect fully inside a W x H image (at least 1x1).
export function toPixelRect(box, W, H) {
  let left = Math.floor(box.left * W);
  let top = Math.floor(box.top * H);
  let right = Math.ceil((box.left + box.width) * W);
  let bottom = Math.ceil((box.top + box.height) * H);
  left = Math.min(Math.max(left, 0), W - 1);
  top = Math.min(Math.max(top, 0), H - 1);
  right = Math.min(Math.max(right, left + 1), W);
  bottom = Math.min(Math.max(bottom, top + 1), H);
  return { left, top, width: right - left, height: bottom - top };
}

export function area(b) {
  return b.width * b.height;
}

export function intersection(a, b) {
  const x1 = Math.max(a.left, b.left);
  const y1 = Math.max(a.top, b.top);
  const x2 = Math.min(a.left + a.width, b.left + b.width);
  const y2 = Math.min(a.top + a.height, b.top + b.height);
  return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
}

export function iou(a, b) {
  const i = intersection(a, b);
  const u = area(a) + area(b) - i;
  return u > 0 ? i / u : 0;
}

// Fraction of the smaller box covered by the other.
export function overlapOfSmaller(a, b) {
  const m = Math.min(area(a), area(b));
  return m > 0 ? intersection(a, b) / m : 0;
}
