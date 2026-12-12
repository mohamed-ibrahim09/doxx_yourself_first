// Re-check the safe copy (offline: mocked store and verifier).
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { toScan, toSummary } from '../src/scans.js';

const USER = 'aaaaaaaa-1111-4111-8111-111111111111';
const OTHER = 'bbbbbbbb-2222-4222-8222-222222222222';
const verifier = { verify: async (t) => { if (t === 'h.user.s') return { sub: USER, email: 'u@example.com' }; throw new Error('bad'); } };
const mk = (over = {}) => ({
  userId: USER, scanId: randomUUID(), createdAt: new Date().toISOString(), status: 'ANALYZED', ext: 'jpg',
  image: { width: 10, height: 10 }, metadata: { hadExif: false, gps: null, device: null, takenAt: null },
  findings: [], attackerView: { riskScore: 87, riskLevel: 'HIGH', headline: 'h', inferences: [], advice: [] },
  safe: { available: true, blurredCount: 2 }, originalAvailable: false, ...over,
});
const db = new Map();
const puts = [];
const SAFE_BYTES = Buffer.from('blurred-jpeg-bytes');
const store = {
  get: async (sub, id) => db.get(`${sub}/${id}`) || null,
  getSafe: async (sub, id) => { if (!db.get(`${sub}/${id}`)?.safe?.available) throw Object.assign(new Error('nope'), { name: 'NoSuchKey' }); return SAFE_BYTES; },
  createFromSafe: async (a) => {
    puts.push(a);
    db.set(`${a.sub}/${a.scanId}`, { userId: a.sub, scanId: a.scanId, createdAt: new Date().toISOString(), status: 'UPLOADED', ext: 'jpg', context: a.context, previousScanId: a.previousScanId, safe: { available: false, blurredCount: 0 }, originalAvailable: true });
  },
  headOriginal: async () => ({ exists: true, size: 1 }),
  presignOriginal: async () => 'o', presignSafe: async () => 's',
};
const servers = [];
let base;
beforeEach(async () => {
  const app = createApp({ config: {}, store, verifier, analyze: async () => { throw new Error('x'); } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  servers.push(server);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => servers.forEach((s) => s.close()));
const call = async (method, path) => {
  const res = await fetch(base + path, { method, headers: { Authorization: 'Bearer h.user.s' } });
  return { status: res.status, json: await res.json() };
};
const seed = (over, sub = USER) => { const it = mk({ userId: sub, ...over }); db.set(`${sub}/${it.scanId}`, it); return it; };

test('rescan: creates a linked scan, inherits context, passes the safe bytes', async () => {
  const src = seed({ context: 'work' });
  const r = await call('POST', `/api/scans/${src.scanId}/rescan`);
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.json), ['scanId']);
  assert.notEqual(r.json.scanId, src.scanId);
  const made = db.get(`${USER}/${r.json.scanId}`);
  assert.equal(made.previousScanId, src.scanId);
  assert.equal(made.context, 'work');
  assert.equal(made.status, 'UPLOADED');
  assert.equal(made.ext, 'jpg');
  assert.equal(puts.at(-1).buffer, SAFE_BYTES);
  assert.equal(puts.at(-1).sub, USER);
});

test('rescan: 409 without a safe copy or when not analyzed; 404 for another users scan', async () => {
  const noSafe = seed({ safe: { available: false, blurredCount: 0 } });
  assert.equal((await call('POST', `/api/scans/${noSafe.scanId}/rescan`)).status, 409);
  const up = seed({ status: 'UPLOADED' });
  assert.equal((await call('POST', `/api/scans/${up.scanId}/rescan`)).status, 409);
  const theirs = seed({}, OTHER);
  assert.equal((await call('POST', `/api/scans/${theirs.scanId}/rescan`)).status, 404);
  assert.equal((await call('POST', `/api/scans/${randomUUID()}/rescan`)).status, 404);
});

test('GET resolves previous for the owner, null when the previous scan is gone', async () => {
  const prev = seed({ attackerView: { riskScore: 87, riskLevel: 'HIGH', headline: 'secret headline', inferences: [], advice: [] } });
  const next = seed({ previousScanId: prev.scanId, attackerView: { riskScore: 12, riskLevel: 'LOW', headline: 'h', inferences: [], advice: [] } });
  const r = await call('GET', `/api/scans/${next.scanId}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.previous, { scanId: prev.scanId, riskScore: 87, riskLevel: 'HIGH', createdAt: prev.createdAt });
  assert.doesNotMatch(JSON.stringify(r.json.previous), /secret headline/);
  db.delete(`${USER}/${prev.scanId}`);
  const r2 = await call('GET', `/api/scans/${next.scanId}`);
  assert.equal(r2.json.previous, null);
  const plain = seed({});
  assert.equal('previous' in (await call('GET', `/api/scans/${plain.scanId}`)).json, false);
});

test('toScan/toSummary only add previous fields when linked', () => {
  const it = mk({ previousScanId: 'p1' });
  assert.equal(toScan(it).previous, null);
  assert.equal(toSummary(it).previousScanId, 'p1');
  assert.equal('previousScanId' in toSummary(mk()), false);
});
