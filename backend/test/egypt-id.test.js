import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyTextLine, SEVERITY_TABLE } from '../src/pipeline/classify.js';

test('Egyptian national ID, latin and Arabic-Indic digits', () => {
  for (const l of ['29801011234567', '٢٩٨٠١٠١١٢٣٤٥٦٧']) {
    const r = classifyTextLine(l);
    assert.equal(r.category, 'IDENTITY'); assert.equal(r.severity, 'CRITICAL'); assert.equal(r.label, 'Egyptian national ID number');
  }
});
test('passport number and MRZ', () => {
  assert.equal(classifyTextLine('PASSPORT A12345678').severity, 'CRITICAL');
  assert.equal(classifyTextLine('P<EGYELHADAD<<MOHAMED<<<<<<<<<<<<<<<<<').severity, 'CRITICAL');
});
test('student card', () => {
  const r = classifyTextLine('STUDENT ID 20210456');
  assert.equal(r.category, 'IDENTITY'); assert.equal(r.severity, 'HIGH');
});
test('severity table exported', () => assert.deepEqual(SEVERITY_TABLE.studentCard, ['IDENTITY', 'HIGH']));
