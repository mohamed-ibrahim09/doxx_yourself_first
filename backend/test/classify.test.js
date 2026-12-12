import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskEmail, maskDigits, maskLine, maskToken } from '../src/lib/mask.js';
import { classifyTextLine, classifyText, classifyLabels, classifyFaces, classifyRekognition, dedupeFindings, shouldBlur } from '../src/pipeline/classify.js';

test('maskEmail', () => {
  assert.equal(maskEmail('mohamed@gmail.com'), 'm***@g***.com');
  assert.equal(maskEmail('a.b@mail.co.uk'), 'a***@m***.co.uk');
});

test('maskDigits keeps only edges', () => {
  assert.equal(maskDigits('01012345678'), '01*******78');
  assert.equal(maskDigits('+20 101 234 5678'), '+20 *** *** **78');
  assert.doesNotMatch(maskDigits('29801011234567'), /1234/);
});

test('maskToken / maskLine never reveal full strings', () => {
  assert.equal(maskToken('ABC1234'), 'A*****4');
  const l = maskLine('PASSPORT NO A12345678');
  assert.doesNotMatch(l, /A12345678/);
  assert.doesNotMatch(l, /PASSPORT/);
});

const cases = [
  ['contact me: mohamed.elhadad@gmail.com', 'CONTACT', 'HIGH'],
  ['Call 01012345678', 'CONTACT', 'HIGH'],
  ['+20 101 234 5678', 'CONTACT', 'HIGH'],
  ['BOARDING PASS', 'TRAVEL', 'CRITICAL'],
  ['Gate B12 Seat 14C', 'TRAVEL', 'CRITICAL'],
  ['PNR X7Y8Z9', 'TRAVEL', 'CRITICAL'],
  ['PASSPORT', 'IDENTITY', 'CRITICAL'],
  ['Date of Birth 01/01/2000', 'IDENTITY', 'CRITICAL'],
  ['29801011234567', 'IDENTITY', 'CRITICAL'],
  ['الرقم القومي', 'IDENTITY', 'CRITICAL'],
  ['ABC 1234', 'VEHICLE', 'HIGH'],
  ['1234 ABC', 'VEHICLE', 'HIGH'],
  ['Tahrir St.', 'PLACE', 'HIGH'],
  ['El Geish Road', 'PLACE', 'HIGH'],
  ['شارع الجيش', 'PLACE', 'HIGH'],
  ['Welcome Home', 'TEXT', 'LOW'],
];
for (const [line, cat, sev] of cases) {
  test(`classifyTextLine: "${line}" -> ${cat}/${sev}`, () => {
    const c = classifyTextLine(line);
    assert.ok(c, 'expected a classification');
    assert.equal(c.category, cat);
    assert.equal(c.severity, sev);
  });
}

test('classifyTextLine: short / empty text ignored, dates not phones', () => {
  assert.equal(classifyTextLine('ok'), null);
  assert.equal(classifyTextLine(''), null);
  assert.notEqual(classifyTextLine('2024-05-12')?.category, 'CONTACT');
});

test('sensitive details are masked', () => {
  const e = classifyTextLine('mohamed.elhadad@gmail.com');
  assert.doesNotMatch(e.detail, /mohamed\.elhadad@gmail\.com/);
  assert.match(e.detail, /m\*\*\*@g\*\*\*\.com/);
  const p = classifyTextLine('01012345678');
  assert.doesNotMatch(p.detail, /01012345678/);
  const id = classifyTextLine('ID NO 29801011234567');
  assert.doesNotMatch(id.detail, /29801011234567/);
});

test('classifyText uses LINEs only with normalized boxes', () => {
  const f = classifyText([
    { Type: 'LINE', DetectedText: 'BOARDING PASS', Confidence: 99.2, Geometry: { BoundingBox: { Left: 0.1, Top: 0.1, Width: 0.3, Height: 0.05 } } },
    { Type: 'WORD', DetectedText: 'BOARDING', Confidence: 99, Geometry: { BoundingBox: { Left: 0.1, Top: 0.1, Width: 0.1, Height: 0.05 } } },
  ]);
  assert.equal(f.length, 1);
  assert.equal(f[0].category, 'TRAVEL');
  assert.equal(f[0].source, 'REKOGNITION');
  assert.equal(f[0].confidence, 99);
  assert.deepEqual(f[0].box, { left: 0.1, top: 0.1, width: 0.3, height: 0.05 });
});

test('classifyLabels: plate wins over car; instances give boxes', () => {
  const labels = [
    { Name: 'Car', Confidence: 99, Instances: [{ BoundingBox: { Left: 0.1, Top: 0.1, Width: 0.5, Height: 0.5 }, Confidence: 98 }] },
    { Name: 'License Plate', Confidence: 95, Instances: [{ BoundingBox: { Left: 0.3, Top: 0.5, Width: 0.1, Height: 0.04 }, Confidence: 94 }] },
    { Name: 'Passport', Confidence: 90, Instances: [] },
    { Name: 'Building', Confidence: 80 },
    { Name: 'Dog', Confidence: 99 },
  ];
  const f = classifyLabels(labels);
  assert.equal(f.filter((x) => x.label === 'Car').length, 0);
  const plate = f.find((x) => x.label === 'License Plate');
  assert.equal(plate.severity, 'HIGH');
  assert.ok(plate.box);
  const pass = f.find((x) => x.label === 'Passport');
  assert.equal(pass.severity, 'CRITICAL');
  assert.equal(pass.box, null);
  assert.equal(f.find((x) => x.label === 'Building').severity, 'LOW');
  assert.equal(f.some((x) => x.label === 'Dog'), false);
});

test('classifyLabels: car without plate -> single VEHICLE LOW', () => {
  const f = classifyLabels([{ Name: 'Car', Confidence: 99 }, { Name: 'Vehicle', Confidence: 99 }]);
  assert.equal(f.length, 1);
  assert.equal(f[0].category, 'VEHICLE');
  assert.equal(f[0].severity, 'LOW');
});

test('faces -> FACE MEDIUM, always blurred', () => {
  const f = classifyFaces([{ BoundingBox: { Left: 0.4, Top: 0.2, Width: 0.1, Height: 0.15 }, Confidence: 99.9 }]);
  assert.equal(f[0].category, 'FACE');
  assert.equal(f[0].severity, 'MEDIUM');
  assert.equal(shouldBlur(f[0]), true);
});

test('dedupe overlapping same-category boxes keeps the more severe', () => {
  const a = { id: '1', category: 'VEHICLE', label: 'x', severity: 'LOW', confidence: 90, box: { left: 0.1, top: 0.1, width: 0.2, height: 0.1 } };
  const b = { id: '2', category: 'VEHICLE', label: 'y', severity: 'HIGH', confidence: 80, box: { left: 0.11, top: 0.1, width: 0.2, height: 0.1 } };
  const c = { id: '3', category: 'FACE', label: 'Face', severity: 'MEDIUM', confidence: 99, box: { left: 0.1, top: 0.1, width: 0.2, height: 0.1 } };
  const out = dedupeFindings([a, b, c]);
  assert.equal(out.length, 2);
  assert.equal(out.find((x) => x.category === 'VEHICLE').id, '2');
});

test('shouldBlur: all readable text blurred (privacy-first), sensitive blurred, boxless never', () => {
  assert.equal(shouldBlur({ category: 'TEXT', severity: 'LOW', box: { left: 0, top: 0, width: 0.1, height: 0.1 } }), true);
  assert.equal(shouldBlur({ category: 'CONTACT', severity: 'HIGH', box: { left: 0, top: 0, width: 0.1, height: 0.1 } }), true);
  assert.equal(shouldBlur({ category: 'PLACE', severity: 'LOW', box: { left: 0, top: 0, width: 0.1, height: 0.1 } }), false);
  assert.equal(shouldBlur({ category: 'IDENTITY', severity: 'CRITICAL', box: null }), false);
});

test('classifyRekognition sorts by severity', () => {
  const f = classifyRekognition({
    textDetections: [
      { Type: 'LINE', DetectedText: 'Hello world', Confidence: 99, Geometry: { BoundingBox: { Left: 0, Top: 0, Width: 0.2, Height: 0.05 } } },
      { Type: 'LINE', DetectedText: 'PASSPORT', Confidence: 99, Geometry: { BoundingBox: { Left: 0.5, Top: 0.5, Width: 0.2, Height: 0.05 } } },
    ],
    labels: [],
    faces: [],
  });
  assert.equal(f[0].severity, 'CRITICAL');
  assert.equal(f.at(-1).severity, 'LOW');
});

test('classifyTextLine: names and house numbers are sensitive (regression from live test)', () => {
  assert.equal(classifyTextLine('NAME: ELHADAD/MOHAMED').category, 'IDENTITY');
  assert.equal(classifyTextLine('No. 27').category, 'PLACE');
  assert.doesNotMatch(classifyTextLine('NAME: ELHADAD/MOHAMED').detail, /ELHADAD|MOHAMED/);
});
