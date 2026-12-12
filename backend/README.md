# Doxx Yourself First — API (`dyf-api`)

Node 20 / Express 4 backend for the photo OSINT-exposure scanner. Source of truth: `../CONTRACT.md`.

Runs on EC2 (Amazon Linux 2023) on `127.0.0.1:$PORT`, behind Nginx (`/api/*`) behind CloudFront.
**Credentials come only from the EC2 instance role** (AWS SDK default chain) — no keys in env or files.

## Run
```bash
npm ci --omit=dev
# env normally comes from /etc/dyf/app.env via systemd EnvironmentFile=
AWS_REGION=us-east-1 APP_BUCKET=... SCANS_TABLE=... USER_POOL_ID=us-east-1_xxx \
USER_POOL_CLIENT_ID=... BEDROCK_MODEL_ID=us.amazon.nova-2-lite-v1:0 \
ALLOWED_ORIGIN=https://xxxx.cloudfront.net PORT=3000 node src/server.js
```
Missing required vars → exits 1 at startup. Logs are JSON lines on stdout (journald).

## Test
```bash
npm test          # offline: node:test with mocked AWS clients
npm run check     # node --check on every file
node scripts/selftest.mjs ./photo.jpg   # on the instance: real Rekognition + Bedrock, writes /tmp/safe.jpg
```

## Layout
```
src/server.js           entry: config, clients, listen 127.0.0.1
src/app.js              Express app + routes (DI for tests)
src/scans.js            DynamoDB/S3 access (keys always from verified sub), admin aggregation
src/middleware/auth.js  Cognito ID-token verify (aws-jwt-verify), requireAdmin
src/pipeline/*.js       magic → exif → image (orient/resize) → rekognition → classify → bedrock → blur
```

## Analyze pipeline
1. HeadObject (≤10 MB) → GetObject original. 2. Magic-byte check (JPEG/PNG/WebP), else object deleted + 400.
3. exifr: GPS / Make+Model / DateTimeOriginal (GPS → LOCATION CRITICAL finding).
4. sharp: auto-orient, max 1600 px, JPEG q85 (all boxes are relative to this image).
5. Rekognition DetectText / DetectLabels / DetectFaces in parallel (no face search / celebrity recognition).
6. Rule-based classification; sensitive text is masked in `detail`; dedupe; cap 40.
7. Bedrock Converse (Nova) attacker view as strict JSON, validated/clamped/scrubbed; heuristic fallback if it fails.
8. Pixelate + strong blur of every boxed finding ≥ MEDIUM (faces, plates, IDs, contacts, signs, screens…) → `safe/{sub}/{scanId}.jpg`, no metadata.
9. DynamoDB item → `ANALYZED` (or `FAILED` + 500).

## IAM needed by the instance role
`s3:PutObject/GetObject/DeleteObject` on `APP_BUCKET/originals/*` and `APP_BUCKET/safe/*`;
`dynamodb:PutItem/GetItem/UpdateItem/Query/Scan` on `SCANS_TABLE`;
`rekognition:DetectText/DetectLabels/DetectFaces`; `bedrock:InvokeModel` on the Nova inference profile + its foundation models.
Presigned POST/GET URLs are signed with the role's temporary credentials, so they are bounded by the role's session lifetime.
