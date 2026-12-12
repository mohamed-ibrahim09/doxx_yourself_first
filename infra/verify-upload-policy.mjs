// Live verification of S3 presigned-POST and presigned-GET controls (tests T03/T04).
// Runs ON the EC2 instance with the instance role, using the exact SDK calls the API uses.
// Usage: node verify-upload-policy.mjs   (from /opt/dyf/current so node_modules resolve)
import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';

const Bucket = process.env.APP_BUCKET;
const s3 = new S3Client({ region: process.env.AWS_REGION });
const sub = 'verify-' + randomUUID().slice(0, 8);
const key = `originals/${sub}/${randomUUID()}.jpg`;
const tinyJpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64');

async function post(fields, url, body, type) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  fd.append('file', new Blob([body], { type }), 'photo.jpg');
  const r = await fetch(url, { method: 'POST', body: fd });
  const text = await r.text();
  const code = (text.match(/<Code>([^<]+)<\/Code>/) || [])[1] || '';
  const msg = (text.match(/<Message>([^<]+)<\/Message>/) || [])[1] || '';
  return `HTTP ${r.status}${code ? ` ${code}: ${msg}` : ''}`;
}

const mk = (expires = 60) => createPresignedPost(s3, {
  Bucket, Key: key, Expires: expires,
  Conditions: [['content-length-range', 1, 10485760], ['eq', '$Content-Type', 'image/jpeg']],
  Fields: { 'Content-Type': 'image/jpeg' },
});

const p = await mk();
console.log('T03a valid 1 KB jpeg upload          ->', await post(p.fields, p.url, tinyJpeg, 'image/jpeg'));
console.log('T03b 11 MB upload (limit 10 MB)       ->', await post(p.fields, p.url, Buffer.alloc(11 * 1024 * 1024, 1), 'image/jpeg'));
console.log('T03c Content-Type swapped to text/html->', await post({ ...p.fields, 'Content-Type': 'text/html' }, p.url, tinyJpeg, 'text/html'));
console.log('T03d key changed to another user      ->', await post({ ...p.fields, key: `originals/victim/${randomUUID()}.jpg` }, p.url, tinyJpeg, 'image/jpeg'));
const shortP = await mk(2);
await new Promise((r) => setTimeout(r, 4000));
console.log('T03e policy used after expiry (2 s)   ->', await post(shortP.fields, shortP.url, tinyJpeg, 'image/jpeg'));

// T04: presigned GET (share link) controls
const getUrl = await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key: key }), { expiresIn: 600 });
const ok = await fetch(getUrl); console.log('T04a valid share link                 -> HTTP', ok.status);
const tampered = getUrl.replace(`/${sub}/`, '/victim/');
const t = await (await fetch(tampered)).text();
console.log('T04b link edited to another key       ->', (t.match(/<Code>([^<]+)<\/Code>/) || [])[1]);
const shortGet = await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key: key }), { expiresIn: 2 });
await new Promise((r) => setTimeout(r, 4000));
const e = await (await fetch(shortGet)).text();
console.log('T04c link used after expiry (2 s)     ->', (e.match(/<Code>([^<]+)<\/Code>/) || [])[1], '-', (e.match(/<Message>([^<]+)<\/Message>/) || [])[1]);

await s3.send(new DeleteObjectCommand({ Bucket, Key: key }));
console.log('cleanup: verification object deleted');
