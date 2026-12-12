import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { isUuidV4 } from '../src/lib/validate.js';
import { loadConfig } from '../src/config.js';

test('accepts UUID v4', () => {
  for (let i = 0; i < 20; i++) assert.equal(isUuidV4(randomUUID()), true);
  assert.equal(isUuidV4('3F2504E0-4F89-41D3-9A0C-0305E82C3301'), true);
});

test('rejects non-v4 / junk', () => {
  for (const v of [
    '', 'abc', null, undefined, 42,
    '3f2504e0-4f89-11d3-9a0c-0305e82c3301', // v1
    '3f2504e0-4f89-41d3-7a0c-0305e82c3301', // bad variant
    '3f2504e0-4f89-41d3-9a0c-0305e82c33011', // too long
    '../../etc/passwd',
    '3f2504e0-4f89-41d3-9a0c-0305e82c3301\n',
  ]) assert.equal(isUuidV4(v), false, String(v));
});

test('config fails fast when required vars missing', () => {
  assert.throws(() => loadConfig({}), /Missing required environment variables/);
  const c = loadConfig({
    AWS_REGION: 'us-east-1', APP_BUCKET: 'b', SCANS_TABLE: 't', USER_POOL_ID: 'us-east-1_x', USER_POOL_CLIENT_ID: 'c', BEDROCK_MODEL_ID: 'm',
  });
  assert.equal(c.port, 3000);
  assert.equal(c.host, '127.0.0.1');
});
