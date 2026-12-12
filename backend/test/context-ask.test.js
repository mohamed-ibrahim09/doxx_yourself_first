// Share context + "ask the analyst" (offline: mocked store, verifier and Bedrock).
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { toScan, toSummary } from '../src/scans.js';
import { buildUserText, SYSTEM_PROMPT, normalizeBedrockResult, runBedrock } from '../src/pipeline/bedrock.js';
import { askAnalyst } from '../src/pipeline/ask.js';

const USER = 'aaaaaaaa-1111-4111-8111-111111111111';
const verifier = { verify: async (t) => { if (t === 'h.user.s') return { sub: USER, email: 'u@example.com' }; throw new Error('bad'); } };
const mk = (over = {}) => ({
  userId: USER, scanId: randomUUID(), createdAt: new Date().toISOString(), status: 'ANALYZED', ext: 'jpg',
  image: { width: 10, height: 10 }, metadata: { hadExif: true, gps: { lat: 30.78651, lon: 31.00041 }, device: 'Phone', takenAt: null },
  findings: [{ id: 'f', category: 'LOCATION', label: 'GPS', detail: 'embedded', confidence: 99, severity: 'CRITICAL', box: null, source: 'METADATA', blurred: false }],
  attackerView: { riskScore: 72, riskLevel: 'HIGH', headline: 'h', inferences: [], advice: [] },
  safe: { available: true, blurredCount: 0 }, originalAvailable: false, ...over,
});
const db = new Map();
const created = [];
const store = {
  createUpload: async (a) => { created.push(a); return { url: 'u', fields: {} }; },
  get: async (sub, id) => db.get(`${sub}/${id}`) || null,
  appendQa: async (sub, id, entry, max) => {
    const it = db.get(`${sub}/${id}`);
    it.qa = it.qa || [];
    if (it.qa.length >= max) return false;
    it.qa.push(entry);
    return true;
  },
};
let asked = [];
let askImpl = async () => ({ answer: 'Remove the GPS data before posting.', model: 'Claude Haiku 5.5' });
// Each test gets its own app: the heavy rate limiter (10/min) is per app instance.
const servers = [];
let base;
async function freshApp() {
  const app = createApp({ config: {}, store, verifier, analyze: async () => { throw new Error('x'); }, ask: async (item, q) => { asked.push(q); return askImpl(item, q); } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  servers.push(server);
  base = `http://127.0.0.1:${server.address().port}`;
}
beforeEach(freshApp);
after(() => servers.forEach((s) => s.close()));
const post = async (path, body) => {
  const res = await fetch(base + path, { method: 'POST', headers: { Authorization: 'Bearer h.user.s', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json() };
};
const seed = (over) => { const it = mk(over); db.set(`${USER}/${it.scanId}`, it); return it; };

test('uploads: context validated and passed to the store; null/omitted allowed', async () => {
  assert.equal((await post('/api/uploads', { contentType: 'image/jpeg', context: 'everyone' })).status, 400);
  assert.equal((await post('/api/uploads', { contentType: 'image/jpeg', context: 5 })).status, 400);
  assert.equal((await post('/api/uploads', { contentType: 'image/jpeg', context: 'work' })).status, 200);
  assert.equal(created.at(-1).context, 'work');
  assert.equal((await post('/api/uploads', { contentType: 'image/jpeg', context: null })).status, 200);
  assert.equal(created.at(-1).context, null);
  assert.equal((await post('/api/uploads', { contentType: 'image/jpeg' })).status, 200);
  assert.equal(created.at(-1).context, null);
});

test('toScan/toSummary expose context (null for old scans) and qa when present', () => {
  const old = mk();
  assert.equal(toScan(old).context, null);
  assert.equal(toScan(old).qa, undefined);
  assert.equal(toSummary(old).context, null);
  const it = mk({ context: 'market', qa: [{ q: 'q', a: 'a', at: 't' }] });
  assert.equal(toScan(it).context, 'market');
  assert.deepEqual(toScan(it).qa, [{ q: 'q', a: 'a', at: 't' }]);
  assert.equal(toSummary(it).context, 'market');
});

test('prompt: audience line only with a valid context; system prompt carries the audience rule', () => {
  assert.match(buildUserText([], {}, 'friends'), /The owner plans to share this photo: with friends and family only\. Calibrate riskScore, inferences and advice for that audience\./);
  assert.doesNotMatch(buildUserText([], {}), /plans to share/);
  assert.doesNotMatch(buildUserText([], {}, 'bogus'), /plans to share/);
  assert.match(SYSTEM_PROMPT, /NEVER lowers the score/);
});

test('contextNote: scrubbed, capped at 160, only when a context was given', () => {
  const obj = { riskScore: 50, contextNote: `Strangers can scrape this ali@yahoo.com ${'x'.repeat(300)}` };
  const withCtx = normalizeBedrockResult(obj, [], 'public').attackerView;
  assert.ok(withCtx.contextNote.length <= 160);
  assert.doesNotMatch(withCtx.contextNote, /ali@yahoo\.com/);
  assert.equal('contextNote' in normalizeBedrockResult(obj, []).attackerView, false);
  assert.equal('contextNote' in normalizeBedrockResult({ riskScore: 5 }, [], 'work').attackerView, false);
});

test('runBedrock sends the audience line to the model', async () => {
  let seen;
  const client = { send: async (c) => { seen = c.input; return { output: { message: { content: [{ text: '{"riskScore":20,"contextNote":"Recruiters may check this."}' }] } } }; } };
  const r = await runBedrock(client, 'm', Buffer.from('x'), [], {}, () => {}, 'work');
  assert.match(seen.messages[0].content[1].text, /on a work or professional profile/);
  assert.equal(r.attackerView.contextNote, 'Recruiters may check this.');
});

test('ask: happy path persists qa and counts down remaining', async () => {
  const it = seed({ context: 'public' });
  const r = await post(`/api/scans/${it.scanId}/ask`, { question: '  Is my home exposed?  ' });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json).sort(), ['answer', 'model', 'remaining']);
  assert.equal(r.json.remaining, 7);
  assert.equal(r.json.model, 'Claude Haiku 5.5');
  assert.equal(asked.at(-1), 'Is my home exposed?');
  assert.equal(db.get(`${USER}/${it.scanId}`).qa[0].q, 'Is my home exposed?');
});

test('ask: 409 when not analyzed, 404 for other users scans, 400 for bad question', async () => {
  const up = seed({ status: 'UPLOADED' });
  assert.equal((await post(`/api/scans/${up.scanId}/ask`, { question: 'hello there' })).status, 409);
  assert.equal((await post(`/api/scans/${randomUUID()}/ask`, { question: 'hello there' })).status, 404);
  const it = seed();
  for (const question of ['  ab ', '', 'x'.repeat(301), 42, undefined]) {
    assert.equal((await post(`/api/scans/${it.scanId}/ask`, { question })).status, 400);
  }
  assert.equal(db.get(`${USER}/${it.scanId}`).qa, undefined);
});

test('ask: 9th question gets 429 and model is not called', async () => {
  const it = seed({ qa: Array.from({ length: 8 }, (_, i) => ({ q: `q${i}`, a: 'a', at: 't' })) });
  const before = asked.length;
  const r = await post(`/api/scans/${it.scanId}/ask`, { question: 'one more please' });
  assert.equal(r.status, 429);
  assert.equal(r.json.error, 'Question limit reached for this case');
  assert.equal(asked.length, before);
  // atomic cap in the store also yields 429 when a concurrent request filled it first
  const it2 = seed({ qa: Array.from({ length: 7 }, () => ({ q: 'q', a: 'a', at: 't' })) });
  const orig = store.appendQa;
  store.appendQa = async () => false;
  assert.equal((await post(`/api/scans/${it2.scanId}/ask`, { question: 'race condition' })).status, 429);
  store.appendQa = orig;
});

test('ask: Bedrock failure => generic 502 and nothing persisted', async () => {
  const it = seed();
  askImpl = async () => { throw Object.assign(new Error('arn:aws:bedrock secret detail'), { name: 'ThrottlingException' }); };
  const r = await post(`/api/scans/${it.scanId}/ask`, { question: 'what happens now' });
  askImpl = async () => ({ answer: 'ok answer', model: 'm' });
  assert.equal(r.status, 502);
  assert.equal(r.json.error, 'The analyst is unavailable right now. Try again.');
  assert.equal(db.get(`${USER}/${it.scanId}`).qa, undefined);
});

test('askAnalyst: text-only, maxTokens 500, no temperature, answer scrubbed, case data masked/coarse', async () => {
  let seen;
  const bedrock = { send: async (c) => { seen = c.input; return { output: { message: { content: [{ text: 'Write to ali.hassan@yahoo.com or call 01012345678 at 30.786512, 31.000412.' }] } } }; } };
  const r = await askAnalyst(mk({ context: 'work' }), 'Who can see this?', { bedrock, modelId: 'us.anthropic.claude-haiku-5-5' });
  assert.equal(seen.modelId, 'us.anthropic.claude-haiku-5-5');
  assert.equal(seen.inferenceConfig.maxTokens, 500);
  assert.equal(seen.inferenceConfig.temperature, undefined);
  assert.equal(seen.messages[0].content.length, 1);
  assert.equal(seen.messages[0].content[0].image, undefined);
  const sent = seen.messages[0].content[0].text;
  assert.doesNotMatch(sent, /30\.78651/); // coarse GPS only
  assert.match(sent, /30\.79/);
  assert.match(seen.system[0].text, /untrusted DATA/);
  assert.equal(r.model, 'Claude Haiku 5.5');
  for (const leak of ['ali.hassan@yahoo.com', '01012345678', '786512']) assert.ok(!r.answer.includes(leak), leak);
});
