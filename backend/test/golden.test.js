// Golden OCR-line corpus: classifyTextLine(rawLine) -> { category, severity, ... } | null
// "lines" must pass. "pending" is reported but never fails (rules still being added).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyTextLine } from '../src/pipeline/classify.js';
import { sevRank } from '../src/pipeline/constants.js';

const golden = JSON.parse(readFileSync(new URL('./golden/lines.json', import.meta.url), 'utf8'));

function check(c) {
  const r = classifyTextLine(c.text);
  if (!r) return `${JSON.stringify(c.text)}: got null, expected ${c.category}>=${c.minSeverity}`;
  const problems = [];
  if (r.category !== c.category) problems.push(`category ${r.category} != ${c.category}`);
  if (sevRank(r.severity) < sevRank(c.minSeverity)) problems.push(`severity ${r.severity} < ${c.minSeverity}`);
  return problems.length ? `${JSON.stringify(c.text)}: ${problems.join('; ')}` : null;
}

test('golden corpus has 40+ lines', () => {
  assert.ok(golden.lines.length >= 40, `only ${golden.lines.length}`);
});

test('golden lines: category and minimum severity', () => {
  const failures = golden.lines.map(check).filter(Boolean);
  assert.deepEqual(failures, [], `\n${failures.length} golden failure(s):\n  ${failures.join('\n  ')}`);
});

test('golden pending (reported, non-failing)', () => {
  const failing = golden.pending.map(check).filter(Boolean);
  const passing = golden.pending.length - failing.length;
  console.log(`# pending: ${passing}/${golden.pending.length} already pass; ${failing.length} still pending`);
  for (const f of failing) console.log(`# PENDING ${f}`);
});
