// HTTP-level tests with a mocked store and verifier (no AWS, no network).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { toScan } from '../src/scans.js';
import { computeAdminStats } from '../src/scans.js';

const USER = 'aaaaaaaa-1111-4111-8111-111111111111';
const ADMIN = 'bbbbbbbb-2222-4222-8222-222222222222';
const tokens = { 'h.user.s': { sub: USER, email: 'u@example.com' }, 'h.admin.s': { sub: ADMIN, email: 'a@example.com', 'cognito:groups': ['ADMIN'] } };
const verifier = { verify: async (t) => { if (tokens[t]) return tokens[t]; throw new Error('bad'); } };

const ownedId = randomUUID();
const db = new Map([[`${USER}/${ownedId}`, {
  userId: USER, scanId: ownedId, createdAt: new Date().toISOString(), status: 'ANALYZED', ext: 'jpg',
  image: { width: 10, height: 10 }, metadata: { hadExif: false, gps: null, device: null, takenAt: null },
  findings: [{ id: 'f', category: 'FACE', label: 'Face', detail: 'd', confidence: 99, severity: 'MEDIUM', box: null, source: 'REKOGNITION', blurred: true }],
  attackerView: { riskScore: 72, riskLevel: 'HIGH', headline: 'h', inferences: [], advice: [] },
  safe: { available: true, blurredCount: 1 }, originalAvailable: true,
}]]);
const store = {
  createUpload: async ({ sub, scanId, contentType }) => { db.set(`${sub}/${scanId}`, { userId: sub, scanId, status: 'UPLOADED', createdAt: new Date().toISOString() }); return { url: 'https://bucket.s3.amazonaws.com/', fields: { key: `originals/${sub}/${scanId}.jpg`, 'Content-Type': contentType } }; },
  get: async (sub, id) => db.get(`${sub}/${id}`) || null,
  list: async (sub) => [...db.values()].filter((i) => i.userId === sub),
  headOriginal: async () => ({ exists: true, size: 100 }),
  presignOriginal: async () => 'https://signed/original',
  presignSafe: async (_s, _i, exp, inline) => `https://signed/safe?exp=${exp}&inline=${Boolean(inline)}`,
  deleteOriginal: async () => {},
  setOriginalUnavailable: async (sub, id) => { db.get(`${sub}/${id}`).originalAvailable = false; },
  scanAllForStats: async () => [...db.values()].map(({ userId, ...rest }) => rest),
  markFailed: async () => {},
};
const config = { allowedOrigin: 'https://dxxx.cloudfront.net' };
let server;
let base;

before(async () => {
  const app = createApp({ config, store, verifier, analyze: async () => { throw new Error('not used'); } });
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const call = async (method, path, { token, body } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
};

test('health is public', async () => {
  const r = await call('GET', '/api/health');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true, service: 'dyf-api' });
  assert.equal(r.headers.get('x-powered-by'), null);
});

test('401 without / with bad token', async () => {
  assert.equal((await call('GET', '/api/me')).status, 401);
  const r = await call('GET', '/api/me', { token: 'x.y.z' });
  assert.equal(r.status, 401);
  assert.ok(r.json.error);
});

test('/api/me', async () => {
  const r = await call('GET', '/api/me', { token: 'h.admin.s' });
  assert.deepEqual(r.json, { sub: ADMIN, email: 'a@example.com', groups: ['ADMIN'], isAdmin: true });
  const u = await call('GET', '/api/me', { token: 'h.user.s' });
  assert.equal(u.json.isAdmin, false);
});

test('uploads validates contentType and returns contract shape', async () => {
  assert.equal((await call('POST', '/api/uploads', { token: 'h.user.s', body: { contentType: 'image/svg+xml' } })).status, 400);
  assert.equal((await call('POST', '/api/uploads', { token: 'h.user.s', body: '{bad' })).status, 400);
  assert.equal((await call('POST', '/api/uploads', { token: 'h.user.s', body: { contentType: 'x'.repeat(20000) } })).status, 413);
  const r = await call('POST', '/api/uploads', { token: 'h.user.s', body: { contentType: 'image/jpeg', userId: 'evil' } });
  assert.equal(r.status, 200);
  assert.match(r.json.scanId, /^[0-9a-f-]{36}$/);
  assert.equal(r.json.maxBytes, 10485760);
  assert.equal(r.json.expiresIn, 60);
  assert.match(r.json.upload.fields.key, new RegExp(`^originals/${USER}/`));
});

test('scanId validation and ownership', async () => {
  assert.equal((await call('GET', '/api/scans/not-a-uuid', { token: 'h.user.s' })).status, 400);
  assert.equal((await call('POST', '/api/scans/../../x/analyze', { token: 'h.user.s' })).status, 404);
  // Owned by USER, requested by ADMIN -> 404 (never 403 leakage)
  assert.equal((await call('GET', `/api/scans/${ownedId}`, { token: 'h.admin.s' })).status, 404);
  const r = await call('GET', `/api/scans/${ownedId}`, { token: 'h.user.s' });
  assert.equal(r.status, 200);
  assert.equal(r.json.userId, undefined);
  assert.equal(r.json.ext, undefined);
  assert.equal(r.json.urls.original, 'https://signed/original');
  assert.match(r.json.urls.safe, /exp=120/);
});

test('list, share, analyze (already analyzed), burn', async () => {
  const l = await call('GET', '/api/scans', { token: 'h.user.s' });
  assert.ok(l.json.items.some((i) => i.scanId === ownedId && i.riskScore === 72 && i.findingsCount === 1));
  const s = await call('POST', `/api/scans/${ownedId}/share`, { token: 'h.user.s' });
  assert.match(s.json.url, /exp=600&inline=true/);
  assert.ok(Date.parse(s.json.expiresAt) > Date.now());
  const a = await call('POST', `/api/scans/${ownedId}/analyze`, { token: 'h.user.s' });
  assert.equal(a.status, 200);
  assert.equal(a.json.status, 'ANALYZED');
  const b = await call('DELETE', `/api/scans/${ownedId}/original`, { token: 'h.user.s' });
  assert.deepEqual(b.json, { burned: true });
  const after = await call('GET', `/api/scans/${ownedId}`, { token: 'h.user.s' });
  assert.equal(after.json.originalAvailable, false);
  assert.equal(after.json.urls.original, undefined);
});

test('admin stats: 403 for users, aggregates only for admins', async () => {
  const u = await call('GET', '/api/admin/stats', { token: 'h.user.s' });
  assert.equal(u.status, 403);
  assert.equal(u.json.error, 'Insufficient clearance: ADMIN group required');
  const a = await call('GET', '/api/admin/stats', { token: 'h.admin.s' });
  assert.equal(a.status, 200);
  const s = JSON.stringify(a.json);
  assert.doesNotMatch(s, new RegExp(USER));
  assert.doesNotMatch(s, /@example\.com/);
  assert.doesNotMatch(s, /https?:/);
  assert.equal(a.json.byCategory.FACE >= 1, true);
  assert.equal(a.json.recent[0].scanRef.length, 8);
});

test('unknown routes -> 404 JSON, CORS only for configured origin', async () => {
  const r = await call('GET', '/api/nope', { token: 'h.user.s' });
  assert.equal(r.status, 404);
  const res = await fetch(`${base}/api/health`, { headers: { Origin: 'https://dxxx.cloudfront.net' } });
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://dxxx.cloudfront.net');
  const res2 = await fetch(`${base}/api/health`, { headers: { Origin: 'https://evil.example' } });
  assert.equal(res2.headers.get('access-control-allow-origin'), null);
});

test('computeAdminStats math', () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  const s = computeAdminStats([
    { scanId: '11111111-x', createdAt: '2026-12-06T11:00:00Z', status: 'ANALYZED', attackerView: { riskScore: 80, riskLevel: 'CRITICAL' }, findings: [{ category: 'LOCATION', severity: 'CRITICAL', source: 'METADATA' }] },
    { scanId: '22222222-y', createdAt: '2026-12-01T11:00:00Z', status: 'ANALYZED', attackerView: { riskScore: 20, riskLevel: 'LOW' }, findings: [] },
    { scanId: '33333333-z', createdAt: '2026-12-06T10:00:00Z', status: 'UPLOADED', attackerView: null, findings: [] },
  ], now);
  assert.equal(s.totalScans, 3);
  assert.equal(s.analyzedScans, 2);
  assert.equal(s.avgRisk, 50);
  assert.equal(s.highRiskCount, 1);
  assert.equal(s.last24h, 2);
  assert.equal(s.gpsLeaksStripped, 1);
  assert.equal(s.byCategory.LOCATION, 1);
  assert.equal(s.byCategory.OTHER, 0);
  assert.equal(s.bySeverity.CRITICAL, 1);
  assert.equal(s.recent[0].scanRef, '11111111');
  assert.deepEqual(s.recent[2].categories, []);
  assert.equal(toScan({ scanId: 'a', createdAt: 'b', status: 'UPLOADED' }).attackerView, null);
});
