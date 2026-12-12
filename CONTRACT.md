# Doxx Yourself First — API & Runtime Contract (source of truth)

Project: **Doxx Yourself First** — "See what a stalker sees before you post."
Author / branding: **Mohamed Elhadad**. AWS region: `us-east-1`.

## Topology
Browser → CloudFront (HTTPS) → EC2 (Nginx :80) → static SPA from `/var/www/dyf` and `/api/*` proxied to Node on `127.0.0.1:3000`.
Uploads go **directly from the browser to S3** using a **presigned POST** (multipart/form-data). The API never receives image bytes from the browser.

## Runtime config (frontend)
Nginx serves `GET /config.json` (generated at deploy time, NOT baked into the build):
```json
{ "region": "us-east-1", "userPoolId": "us-east-1_xxx", "userPoolClientId": "xxxx", "apiBase": "/api", "author": "Mohamed Elhadad" }
```
Frontend must `fetch('/config.json')` then call
`Amplify.configure({ Auth: { Cognito: { userPoolId, userPoolClientId, loginWith: { email: true } } } })`.
Every API call sends `Authorization: Bearer <idToken>` (from `fetchAuthSession().tokens.idToken.toString()`).

## Roles
Cognito groups: `ADMIN`. Users with no group are normal users (`USER`). Group comes from the ID token claim `cognito:groups`.

## Backend env (from /etc/dyf/app.env)
`AWS_REGION, APP_BUCKET, SCANS_TABLE, USER_POOL_ID, USER_POOL_CLIENT_ID, BEDROCK_MODEL_ID (us.amazon.nova-2-lite-v1:0), ALLOWED_ORIGIN (https://xxxx.cloudfront.net), PORT=3000, ORIGIN_SECRET_HEADER_VALUE` (optional; nginx already enforces it).

## S3 layout (bucket APP_BUCKET, private, BPA on, ACLs disabled)
- `originals/{sub}/{scanId}.{jpg|png|webp}` — raw upload, auto-expires after 1 day (lifecycle), deletable by owner ("burn").
- `safe/{sub}/{scanId}.jpg` — sanitized copy (blurred + all metadata stripped).

## DynamoDB table SCANS_TABLE
PK `userId` (S, = Cognito sub), SK `scanId` (S, UUID v4). Item = Scan object below (minus `urls`) + `userId`.

## Endpoints (all JSON; all require a valid Cognito ID token except /api/health)
| Method | Path | Who | Result |
|---|---|---|---|
| GET | /api/health | anyone | `{ "ok": true, "service": "dyf-api" }` |
| GET | /api/me | user | `{ "sub", "email", "groups": [..], "isAdmin": bool }` |
| POST | /api/uploads | user | body `{ "contentType": "image/jpeg"|"image/png"|"image/webp" }` → `{ "scanId", "upload": { "url", "fields": {..} }, "maxBytes": 10485760, "expiresIn": 60 }`. Browser POSTs FormData = all `fields` + `file` (file LAST) to `upload.url`. Expect HTTP 204. |
| POST | /api/scans/:scanId/analyze | owner | runs pipeline, returns `Scan` (may take 5–20 s) |
| GET | /api/scans | user | `{ "items": [ScanSummary] }` newest first |
| GET | /api/scans/:scanId | owner | `Scan` with fresh `urls` |
| POST | /api/scans/:scanId/share | owner | `{ "url", "expiresAt" }` presigned GET of the SAFE image, 600 s |
| DELETE | /api/scans/:scanId/original | owner | `{ "burned": true }` deletes the original |
| GET | /api/admin/stats | ADMIN only (else 403) | `AdminStats` — aggregates only, never images, never emails |

Errors: `{ "error": "message" }` with 400/401/403/404/413/429/500. 401 = missing/invalid token, 403 = not allowed (e.g. non-admin on /api/admin/*).
`scanId` must match UUID v4 regex, else 400.

## Types
```ts
type Severity = 'LOW'|'MEDIUM'|'HIGH'|'CRITICAL';
type Category = 'LOCATION'|'IDENTITY'|'TRAVEL'|'VEHICLE'|'FACE'|'SCREEN'|'DOCUMENT'|'CONTACT'|'TEXT'|'PLACE'|'OTHER';
interface Box { left: number; top: number; width: number; height: number } // ratios 0..1 of image
interface Finding { id: string; category: Category; label: string; detail: string; confidence: number /*0-100*/; severity: Severity; box: Box | null; source: 'REKOGNITION'|'METADATA'|'BEDROCK'; blurred: boolean }
interface Inference { title: string; evidence: string; severity: Severity }
interface Scan {
  scanId: string; createdAt: string /*ISO*/; status: 'UPLOADED'|'ANALYZED'|'FAILED';
  image: { width: number; height: number } | null;
  metadata: { hadExif: boolean; gps: { lat: number; lon: number } | null; device: string | null; takenAt: string | null };
  findings: Finding[];
  attackerView: { riskScore: number /*0-100*/; riskLevel: Severity; headline: string; inferences: Inference[]; advice: string[] } | null;
  safe: { available: boolean; blurredCount: number };
  originalAvailable: boolean;
  urls: { original?: string; safe?: string }; // presigned GET, 120 s
}
interface ScanSummary { scanId: string; createdAt: string; status: string; riskScore: number | null; riskLevel: Severity | null; findingsCount: number; headline: string | null }
interface AdminStats { totalScans: number; analyzedScans: number; avgRisk: number; highRiskCount: number /*riskScore>=70*/; byCategory: Record<Category, number>; bySeverity: Record<Severity, number>; last24h: number; gpsLeaksStripped: number; recent: { scanRef: string /*first 8 chars*/; riskScore: number|null; riskLevel: Severity|null; categories: Category[]; createdAt: string }[] }
```


---
## v2 additions (AI upgrade + product polish)  — backend is implementing these; frontend must code against them

### Finding.source
`'REKOGNITION'|'METADATA'|'BEDROCK'|'COMPREHEND'|'TEXTRACT'` (two new sources).

### attackerView (extended; all new fields OPTIONAL for old scans — frontend must tolerate missing)
```ts
interface GeoClue { clue: string; evidence: string; confidence: 'LOW'|'MEDIUM'|'HIGH' }   // e.g. "Likely a Cairo downtown street" / "Shadows suggest late afternoon"
attackerView: { riskScore; riskLevel; headline; inferences; advice;
  geoClues?: GeoClue[];          // 0-5, from the model looking at the BLURRED safe image
  timeOfDay?: string | null;     // e.g. "late afternoon (sun low in the west)" or null
  model?: string | null }        // display name of the model that produced it, e.g. "Claude Haiku 5.5", "Amazon Nova 2 Lite" or "Heuristic"
```

### Scan.fixIt (new, OPTIONAL for old scans) — deterministic "Fix-it mode" checklist
```ts
interface FixItem { id: string; action: string; reason: string; severity: Severity; done: boolean }
// done=true means the app already handled it (e.g. "Strip GPS & metadata", "Blur readable text"). done=false are things the user must do themselves (crop, retake, delete, post later).
Scan.fixIt?: FixItem[]
```

### POST /api/correlate  (user; heavy rate limit)
Body `{ "scanIds": [uuid, uuid, ...] }` — 2 to 5 DISTINCT scan ids, all must belong to the caller and be ANALYZED (else 404 / 400).
Returns:
```ts
interface Correlation {
  headline: string;
  riskLevel: Severity;
  patterns: { title: string; evidence: string; severity: Severity }[];   // 0-6, e.g. "Likely lives in the same ~1 km area" 
  links: {
    sameDevice: boolean;
    locationClusters: { approx: { lat: number; lon: number }; count: number }[];  // ~1 km clusters from GPS metadata (coords rounded to 2 decimals)
    timeSpanHours: number | null;
    sharedCategories: Category[];
  };
  advice: string[];
  scansUsed: number;
  model: string;               // display name
}
```

### Runtime config additions (/config.json)
`mapApiKey?: string` (Amazon Location API key, referer-restricted) and `mapRegion?: string` (default region). If `mapApiKey` is absent the map UI must degrade gracefully to a coordinates-only card.

### Frontend-only features (no API change)
Zero-upload (local-only) scan mode; printable exposure report; GPS map (MapLibre + Amazon Location); PWA (manifest + service worker + share target); accessibility pass.

## v3 additions (case-file UI + smarter scan)
- `attackerView.profile?: { summary: string; traits: { label: string; value: string; confidence: 'LOW'|'MEDIUM'|'HIGH'; evidence?: string }[] }`
  Subject profile: what a stranger could infer about the photo owner (max 8 traits, e.g. label "Device", "Likely area", "Routine", "Travel", "Workplace/School"). Values are masked; never real names. Optional: the UI must work when absent (derive a basic profile from `metadata`, `geoClues`, `timeOfDay`, `inferences`).
- Each `inferences[]` item may carry `findingIds?: string[]` linking to the findings that support it (UI shows them as exhibit numbers).
- UI-only (no API change): case notes and case status (OPEN / MITIGATED) are stored in the browser (localStorage keyed by scanId); search/filter/sort on the case-files list are client-side.
