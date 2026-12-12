import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOcrIndex, piiFindings } from '../src/pipeline/comprehend.js';
import { classifyTextLine } from '../src/pipeline/classify.js';

const line = (t, top) => ({ Type: 'LINE', DetectedText: t, Geometry: { BoundingBox: { Left: 0.1, Top: top, Width: 0.6, Height: 0.05 } } });
const lines = ['CLASS:B L/NO.: ABC00578AA2 EXP:09-09-2012', 'ISS. DATE : 09-09-2009', 'NAME : IDRIS JOHN C.', 'DofB: 09-09-1990', 'HT: 1.68M'];
const idx = buildOcrIndex(lines.map((l, i) => line(l, 0.1 + i * 0.1)));
const at = (needle, type, score = 0.99) => { const b = idx.text.indexOf(needle); return { Type: type, Score: score, BeginOffset: b, EndOffset: b + needle.length }; };

test('Comprehend: dates, expiry and merged lines are not phone numbers', () => {
  const ents = [at('09-09-2012', 'PHONE'), at('09-09-2009', 'PHONE'), at('09-09-1990', 'PHONE'),
    { Type: 'PHONE', Score: 0.99, BeginOffset: idx.text.indexOf('09-09-2012'), EndOffset: idx.text.indexOf('09-09-2009') + 10 }];
  assert.equal(piiFindings(ents, idx).length, 0);
});

test('Comprehend: a real phone number still passes, a low-confidence one does not', () => {
  const i2 = buildOcrIndex([line('Call +20 100 555 0142', 0.2)]);
  const b = i2.text.indexOf('+20');
  const ok = { Type: 'PHONE', Score: 0.97, BeginOffset: b, EndOffset: i2.text.length - 1 };
  assert.equal(piiFindings([ok], i2).length, 1);
  assert.equal(piiFindings([{ ...ok, Score: 0.85 }], i2).length, 0);
});

test('Comprehend: field labels and digit strings are not names', () => {
  const i2 = buildOcrIndex([line('NAME', 0.1), line('ABC1234', 0.2)]);
  assert.equal(piiFindings([{ Type: 'NAME', Score: 0.99, BeginOffset: 0, EndOffset: 4 }, { Type: 'NAME', Score: 0.99, BeginOffset: 5, EndOffset: 12 }], i2).length, 0);
});

test('classify: licence lines are identity text, dates are not phones', () => {
  assert.equal(classifyTextLine('CLASS:B L/NO.: ABC00578AA2 EXP:09-09-2012').category, 'IDENTITY');
  assert.equal(classifyTextLine('DofB: 09-09-1990').category, 'IDENTITY');
  assert.notEqual(classifyTextLine('ISS. DATE : 09-09-2009').label, 'Phone number visible');
  assert.notEqual(classifyTextLine('EXP:09-09-2012').label, 'Phone number visible');
  assert.equal(classifyTextLine('Call +20 100 555 0142').label, 'Phone number visible');
});

import { idFindings, looksLikeId } from '../src/pipeline/textract.js';
test('AnalyzeID: fields map to the OCR line that holds them and never leak values', () => {
  const td = [line('NAME : IDRIS JOHN C.', 0.2), line('CLASS:B L/NO.: ABC00578AA2', 0.1), line('HT: 1.68M', 0.3)];
  const f = idFindings([{ type: 'FIRST_NAME', value: 'IDRIS', confidence: 95 }, { type: 'DOCUMENT_NUMBER', value: 'ABC00578AA2', confidence: 92 }, { type: 'CLASS', value: 'B', confidence: 90 }], td);
  assert.equal(f.filter((x) => x.box).length, 2);
  assert.ok(f.some((x) => x.label === 'Government ID document detected'));
  assert.ok(!/IDRIS|ABC00578/.test(JSON.stringify(f)));
  assert.equal(looksLikeId([{ Name: 'Driving License', Confidence: 80 }]), true);
});

import { pruneShadowed } from '../src/pipeline/classify.js';
test('classify: labels, address, licence numbers and dates are graded sensibly', () => {
  assert.equal(classifyTextLine('NAME').sensitive, false);
  assert.equal(classifyTextLine('ADDRESS : AREA 1, SECTION 1, POSTISKUN').label, 'Address text');
  assert.equal(classifyTextLine('ABC00578AA2').label, 'Possible ID or licence number');
  assert.equal(classifyTextLine('EXP.:09-09-2012').severity, 'MEDIUM');
  assert.equal(classifyTextLine('ISS. DATE : 09-09-2009').label, 'Document date (issue or expiry)');
});
test('pruneShadowed hides generic text under a stronger finding but keeps others', () => {
  const b = { left: 0.1, top: 0.1, width: 0.3, height: 0.05 };
  const out = pruneShadowed([
    { category: 'IDENTITY', severity: 'CRITICAL', box: b, label: 'a' },
    { category: 'TEXT', severity: 'LOW', box: b, label: 'Readable text' },
    { category: 'TEXT', severity: 'LOW', box: { left: 0.6, top: 0.6, width: 0.1, height: 0.05 }, label: 'Readable text' },
  ]);
  assert.equal(out.length, 2);
});
