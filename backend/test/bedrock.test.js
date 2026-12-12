import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractJsonObject, parseBedrockText, normalizeBedrockResult, heuristicAttackerView, heuristicScore, runBedrock, scrubText } from '../src/pipeline/bedrock.js';

const good = {
  riskScore: 82, riskLevel: 'CRITICAL', headline: 'Your boarding pass reveals your trip',
  inferences: [{ title: 'Travel', evidence: 'Boarding pass visible', severity: 'CRITICAL' }],
  advice: ['Crop the boarding pass'],
  extraFindings: [{ category: 'PLACE', label: 'Arabic shop sign', detail: 'Sign names a pharmacy', severity: 'HIGH' }],
};

test('extractJsonObject handles fences, chatter and braces inside strings', () => {
  assert.deepEqual(extractJsonObject('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJsonObject('Sure! Here it is: {"a":"x}y{","b":{"c":2}} hope this helps'), { a: 'x}y{', b: { c: 2 } });
  assert.deepEqual(extractJsonObject('{bad json} then {"ok":true}'), { ok: true });
  assert.equal(extractJsonObject('no json here'), null);
  assert.equal(extractJsonObject(undefined), null);
});

test('parseBedrockText produces contract-shaped attackerView and BEDROCK findings', () => {
  const { attackerView, extraFindings } = parseBedrockText('```json\n' + JSON.stringify(good) + '\n```', []);
  assert.equal(attackerView.riskScore, 82);
  assert.equal(attackerView.riskLevel, 'CRITICAL');
  assert.equal(attackerView.inferences.length, 1);
  assert.equal(extraFindings[0].source, 'BEDROCK');
  assert.equal(extraFindings[0].box, null);
  assert.equal(extraFindings[0].blurred, false);
  assert.equal(extraFindings[0].category, 'PLACE');
});

test('normalize clamps and caps', () => {
  const r = normalizeBedrockResult({
    riskScore: 250, riskLevel: 'weird', headline: 'x'.repeat(500),
    inferences: Array.from({ length: 10 }, (_, i) => ({ title: `t${i}`, evidence: 'e', severity: 'nope' })),
    advice: Array.from({ length: 9 }, () => 'do it'),
    extraFindings: Array.from({ length: 20 }, () => ({ category: 'ALIENS', label: 'l', detail: 'd', severity: 'x' })),
  });
  assert.equal(r.attackerView.riskScore, 100);
  assert.equal(r.attackerView.riskLevel, 'CRITICAL');
  assert.ok(r.attackerView.headline.length <= 120);
  assert.equal(r.attackerView.inferences.length, 6);
  assert.equal(r.attackerView.inferences[0].severity, 'MEDIUM');
  assert.equal(r.attackerView.advice.length, 5);
  assert.equal(r.extraFindings.length, 8);
  assert.equal(r.extraFindings[0].category, 'OTHER');
  assert.equal(r.extraFindings[0].severity, 'LOW');
  const neg = normalizeBedrockResult({ riskScore: -5 });
  assert.equal(neg.attackerView.riskScore, 0);
  assert.equal(neg.attackerView.riskLevel, 'LOW');
});

test('score floor from CRITICAL findings', () => {
  const r = normalizeBedrockResult({ riskScore: 5, riskLevel: 'LOW' }, [{ severity: 'CRITICAL', category: 'LOCATION' }]);
  assert.ok(r.attackerView.riskScore >= 70);
  assert.notEqual(r.attackerView.riskLevel, 'LOW');
});

test('model output is scrubbed of emails/long numbers/coordinates', () => {
  const r = normalizeBedrockResult({ riskScore: 50, headline: 'Email ali.hassan@yahoo.com and 01012345678 at 30.786512, 31.000412', inferences: [], advice: [] });
  assert.doesNotMatch(r.attackerView.headline, /ali\.hassan@yahoo\.com/);
  assert.doesNotMatch(r.attackerView.headline, /01012345678/);
  assert.doesNotMatch(r.attackerView.headline, /786512/);
  assert.equal(scrubText('nothing sensitive'), 'nothing sensitive');
});

test('invalid JSON throws (so caller falls back)', () => {
  assert.throws(() => parseBedrockText('I cannot help with that'));
  assert.throws(() => normalizeBedrockResult([1, 2]));
});

test('heuristic score weights and cap', () => {
  assert.equal(heuristicScore([{ severity: 'CRITICAL' }, { severity: 'HIGH' }, { severity: 'MEDIUM' }, { severity: 'LOW' }]), 58);
  assert.equal(heuristicScore(Array.from({ length: 10 }, () => ({ severity: 'CRITICAL' }))), 100);
  const v = heuristicAttackerView([{ severity: 'CRITICAL', category: 'LOCATION' }, { severity: 'MEDIUM', category: 'FACE' }]);
  assert.equal(v.riskScore, 38);
  assert.equal(v.riskLevel, 'MEDIUM');
  assert.ok(v.inferences.length >= 2);
  assert.ok(v.advice.length >= 1 && v.advice.length <= 5);
});

test('runBedrock falls back to heuristic when the client fails', async () => {
  const client = { send: async () => { throw Object.assign(new Error('denied'), { name: 'AccessDeniedException' }); } };
  const r = await runBedrock(client, 'm', Buffer.from('x'), [{ severity: 'HIGH', category: 'CONTACT' }], {});
  assert.equal(r.source, 'HEURISTIC');
  assert.equal(r.attackerView.riskScore, 18);
  assert.deepEqual(r.extraFindings, []);
});

test('runBedrock sends Converse with image + config and parses output', async () => {
  let seen;
  const client = { send: async (cmd) => { seen = cmd.input; return { output: { message: { content: [{ text: JSON.stringify(good) }] } } }; } };
  const r = await runBedrock(client, 'us.amazon.nova-2-lite-v1:0', Buffer.from('img'), [], { hadExif: false, gps: null });
  assert.equal(r.source, 'BEDROCK');
  assert.equal(seen.modelId, 'us.amazon.nova-2-lite-v1:0');
  assert.equal(seen.inferenceConfig.maxTokens, 2400);
  assert.equal(seen.inferenceConfig.temperature, undefined); // Haiku 5.5 rejects temperature
  assert.equal(seen.messages[0].content[0].image.format, 'jpeg');
  assert.match(seen.system[0].text, /NEVER identify/);
});

test('scrubText masks PNRs, boarding-pass names, flight numbers and plates (regression)', async () => {
  const { scrubText } = await import('../src/pipeline/bedrock.js');
  const out = scrubText('PNR X7K2QL for ELHADAD/MOHAMED on MS 985, plate ABC 4821');
  for (const leak of ['X7K2QL', 'ELHADAD', 'MOHAMED', '985', '4821']) {
    assert.ok(!out.includes(leak), `leaked ${leak}: ${out}`);
  }
});
