# Architecture — Doxx Yourself First

Author: **Mohamed Elhadad** · Region `us-east-1` · Account `339713022428`

![AWS architecture](images/architecture.png)

## 1. Components

| Layer | Resource (exact name / ID) | Configuration that matters for security |
|---|---|---|
| Edge | CloudFront distribution `E2HNMFFUY6RYSR` → `https://d1pzzz1nzvwafv.cloudfront.net` | Viewer protocol `redirect-to-https`; HTTP/2 + HTTP/3; default behavior `CachingDisabled` + origin request policy `AllViewerExceptHostHeader`; `/assets/*` uses `CachingOptimized`; response headers policy `dyf-security-headers`; origin custom header `X-Origin-Verify` (secret) |
| Edge | Response headers policy `dyf-security-headers` | Strict CSP (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `connect-src` limited to Cognito and the app bucket); HSTS 1 year + includeSubDomains; `X-Frame-Options: DENY`; `X-Content-Type-Options: nosniff`; `Referrer-Policy: strict-origin-when-cross-origin`; `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`; `Server` header removed |
| Identity | Cognito user pool `dyf-users` (`us-east-1_5HXnliSPs`), app client `dyf-web` | Email as username, email verified automatically; password ≥ 12 characters with upper, lower, number and symbol; MFA **optional (TOTP)**; deletion protection **on**; client has **no secret**, flows `ALLOW_USER_SRP_AUTH` + `ALLOW_REFRESH_TOKEN_AUTH` only; ID/access tokens 60 min, refresh 1 day; token revocation enabled; user-existence errors suppressed; group `ADMIN` |
| Network | Default VPC `vpc-0ffece8983078ef17`, public subnet `subnet-0ce67d446553f58ef` (us-east-1a) | Instance has a public IPv4 address only so it can be a CloudFront origin and reach AWS APIs; it is not reachable directly (see §2) |
| Network | Security group `dyf-web-sg` (`sg-0594a64a6c0aaea53`) | **Inbound:** TCP 80 from managed prefix list `com.amazonaws.global.cloudfront.origin-facing` (`pl-3b927c52`) only. **No port 22.** **Outbound:** TCP 443 to 0.0.0.0/0 (IPv4) only, for AWS APIs and package repositories. The default allow-all IPv4 *and* IPv6 egress rules were revoked |
| Compute | EC2 `dyf-web` (`i-0d3094f6063c8b18f`), t3.small, Amazon Linux 2023 | IMDSv2 **required**, hop limit 1; no key pair; encrypted gp3 16 GiB root volume; tags `Project=doxx-yourself-first`; instance profile `dyf-ec2-app-profile` |
| Compute | Nginx (`/etc/nginx/conf.d/dyf.conf`) | Returns **403** for any request whose `X-Origin-Verify` header does not match the secret; `limit_req` 20 r/s (burst 40) on `/api/`; `client_max_body_size 16k`; `server_tokens off`; dotfiles denied; `/config.json` is `no-store` |
| Compute | Node.js 22 API (`dyf-api.service`) | Runs as system user `dyf` (no shell, no home); systemd sandbox (`NoNewPrivileges`, `ProtectSystem=strict`, `PrivateTmp`, `PrivateDevices`, empty `CapabilityBoundingSet`, `RestrictAddressFamilies`, `UMask=0077`); Helmet, per-route rate limits (60/min general; one shared 10/min/IP limiter for upload, analyze, ask, rescan and correlate), 10 KB JSON limit, central error handler that never leaks stack traces |
| Storage | S3 `dyf-app-339713022428` | Block Public Access (all four settings); Object Ownership `BucketOwnerEnforced` (ACLs disabled); default encryption SSE-S3 with bucket key, SSE-C blocked; bucket policy `DenyInsecureTransport`; CORS only from `https://d1pzzz1nzvwafv.cloudfront.net` (POST, GET); lifecycle: `originals/` expire after 1 day, `safe/` after 7 days, incomplete multipart uploads aborted after 1 day |
| Storage | S3 `dyf-deploy-339713022428` | Private release artifacts; same hardening (BPA, ACLs disabled, SSE-S3, TLS-only policy) |
| Database | DynamoDB `dyf-scans` | PK `userId` (Cognito `sub`), SK `scanId` (UUID v4); on-demand; encrypted at rest with AWS KMS (AWS managed key `aws/dynamodb`) |
| Config / secrets | SSM Parameter Store `/dyf/app-config` (String), `/dyf/origin-secret` (SecureString, KMS `alias/aws/ssm`) | Non-secret runtime config and the CloudFront→origin shared secret; read by the instance role at deploy time; never stored in Git |
| AI | Amazon Rekognition | `DetectText`, `DetectLabels`, `DetectFaces` only |
| AI | Amazon Bedrock — `us.anthropic.claude-haiku-5-5` (cross-region inference profile) | Converse API; the model sees only the **blurred safe copy** plus masked findings; IAM allows only this profile and its foundation-model ARNs. Single model, **no model fallback chain**; if Bedrock fails, a labelled rule-based heuristic is used |
| IAM | `dyf-ec2-app-role`, `dyf-developer-role`, `dyf-auditor-role` | See §3 |

### Application structure

```
Browser (React SPA + Amplify Auth)
   │  HTTPS
CloudFront ──(HTTP :80 + X-Origin-Verify)──► Nginx ──► Node.js API (127.0.0.1:3000)
                                              │            ├─ middleware/auth.js   Cognito JWT verify (aws-jwt-verify), ADMIN check
                                              │            ├─ app.js               routes, rate limits, error handler
                                              │            ├─ scans.js             S3 keys + DynamoDB (always keyed by verified sub)
                                              └ /var/www/dyf (static SPA, config.json)
                                                           └─ pipeline/            exif → image → rekognition → classify → bedrock → blur
```

## 2. Network design

The goal is that **the only way to reach the application is through CloudFront over HTTPS**.

1. **Edge.** Browsers connect to CloudFront over HTTPS. Plain HTTP gets a redirect to HTTPS. CloudFront adds the security headers to every response.
2. **Origin lock, layer 1 (network).** `dyf-web-sg` allows inbound TCP 80 only from the AWS-managed prefix list of CloudFront origin-facing IP ranges. Packets to the instance's public IP from anywhere else, including port 22, are dropped and the client sees a timeout.
3. **Origin lock, layer 2 (application).** The prefix list matches *every* CloudFront distribution, including ones other AWS customers create. So CloudFront also adds a secret header `X-Origin-Verify` to every origin request, and Nginx returns `403` when the header is missing or wrong. The secret lives only in SSM Parameter Store (SecureString) and in the rendered Nginx config (`chmod 600`). Nginx removes the header before proxying to Node.
4. **No inbound administration.** There is no SSH key pair and no port 22 rule. Administration and deployment use **SSM Session Manager / Run Command**. The SSM agent makes outbound HTTPS connections to the Systems Manager endpoints.
5. **Egress.** Outbound traffic is limited to TCP 443 over IPv4 (no IPv6 rule, no other ports), which covers the AWS service endpoints (S3, DynamoDB, Rekognition, Bedrock, SSM, Cognito JWKS) and the package repositories.
6. **Loopback only for the API.** Node listens on `127.0.0.1:3000`; only Nginx can reach it.
7. **Image bytes bypass the API.** The browser uploads directly to S3 with a presigned POST. Large uploads therefore never reach the instance, and Nginx can enforce a 16 KB request-body limit.

## 3. IAM design

### 3.1 Principles

- **No long-lived credentials anywhere.** The application gets temporary credentials from the instance profile through IMDSv2. Humans use IAM Identity Center (SSO) and assume roles. No IAM users and no access keys exist for this project.
- **Least privilege, scoped to resources.** Each S3 statement is scoped to a prefix (`originals/*`, `safe/*`). DynamoDB access is scoped to one table, Bedrock to one model, and SSM to `/dyf/*`.
- **Explicit-deny guardrails.** An explicit `Deny` overrides any `Allow`, including permissions someone adds later by mistake. The deny statements state what each identity must never be able to do.
- **Separation of duties.** Three different permission levels: the application (runtime data access), the developer (deploy, but never see photos) and the auditor (read configuration, change nothing).

### 3.2 `dyf-ec2-app-role` (instance profile `dyf-ec2-app-profile`)

Trust policy: `ec2.amazonaws.com` may call `sts:AssumeRole`. Attached policies: AWS managed **`AmazonSSMManagedInstanceCore`** (for Session Manager and Run Command) and inline **`dyf-app-least-privilege`**:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "UploadOriginalsViaPresignedPost", "Effect": "Allow",
      "Action": ["s3:PutObject"],
      "Resource": "arn:aws:s3:::dyf-app-339713022428/originals/*" },
    { "Sid": "ReadOriginalsAndSafe", "Effect": "Allow",
      "Action": ["s3:GetObject"],
      "Resource": ["arn:aws:s3:::dyf-app-339713022428/originals/*",
                   "arn:aws:s3:::dyf-app-339713022428/safe/*"] },
    { "Sid": "WriteSafeCopies", "Effect": "Allow",
      "Action": ["s3:PutObject"],
      "Resource": "arn:aws:s3:::dyf-app-339713022428/safe/*" },
    { "Sid": "BurnOriginals", "Effect": "Allow",
      "Action": ["s3:DeleteObject"],
      "Resource": "arn:aws:s3:::dyf-app-339713022428/originals/*" },
    { "Sid": "ReadDeployArtifacts", "Effect": "Allow",
      "Action": ["s3:GetObject"],
      "Resource": "arn:aws:s3:::dyf-deploy-339713022428/*" },
    { "Sid": "ListDeployArtifacts", "Effect": "Allow",
      "Action": ["s3:ListBucket"],
      "Resource": "arn:aws:s3:::dyf-deploy-339713022428" },
    { "Sid": "ScanRecords", "Effect": "Allow",
      "Action": ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem",
                 "dynamodb:Query", "dynamodb:Scan"],
      "Resource": "arn:aws:dynamodb:us-east-1:339713022428:table/dyf-scans" },
    { "Sid": "RekognitionImageAnalysis", "Effect": "Allow",
      "Action": ["rekognition:DetectText", "rekognition:DetectLabels", "rekognition:DetectFaces"],
      "Resource": "*" },
    { "Sid": "BedrockHaiku55", "Effect": "Allow",
      "Action": ["bedrock:InvokeModel"],
      "Resource": [
        "arn:aws:bedrock:us-east-1:339713022428:inference-profile/us.anthropic.claude-haiku-5-5",
        "arn:aws:bedrock:us-east-1::foundation-model/anthropic.claude-haiku-5-5",
        "arn:aws:bedrock:us-east-2::foundation-model/anthropic.claude-haiku-5-5",
        "arn:aws:bedrock:us-west-2::foundation-model/anthropic.claude-haiku-5-5" ] },
    { "Sid": "ComprehendPiiDetection", "Effect": "Allow", "Action": ["comprehend:DetectPiiEntities"], "Resource": "*" },
    { "Sid": "TextractFormAnalysis", "Effect": "Allow", "Action": ["textract:AnalyzeDocument"], "Resource": "*" },
    { "Sid": "ReadAppConfig", "Effect": "Allow",
      "Action": ["ssm:GetParameter", "ssm:GetParameters"],
      "Resource": "arn:aws:ssm:us-east-1:339713022428:parameter/dyf/*" },
    { "Sid": "ExplicitGuardrails", "Effect": "Deny",
      "Action": [
        "s3:PutBucketPolicy", "s3:DeleteBucketPolicy", "s3:PutBucketAcl", "s3:PutObjectAcl",
        "s3:PutBucketPublicAccessBlock", "s3:DeleteBucketPublicAccessBlock",
        "s3:PutAccountPublicAccessBlock", "s3:PutBucketOwnershipControls", "s3:DeleteBucket",
        "dynamodb:DeleteTable", "iam:*",
        "rekognition:RecognizeCelebrities", "rekognition:SearchFacesByImage", "rekognition:IndexFaces" ],
      "Resource": "*" },
    { "Sid": "OnlyOwnParameters", "Effect": "Deny",
      "Action": ["ssm:GetParameter", "ssm:GetParameters",
                 "ssm:GetParametersByPath", "ssm:GetParameterHistory"],
      "NotResource": ["arn:aws:ssm:us-east-1:339713022428:parameter/dyf/*"] }
  ]
}
```

Notes on the policy:
- The presigned POST and the presigned GET URLs are **signed with the role's credentials**. A browser can therefore only do what the role allows *and* what the signed policy allows (one exact key, size range, content type, expiry).
- Rekognition detection APIs do not support resource-level permissions, so `"Resource": "*"` is required. The identification APIs are explicitly denied instead.
- `bedrock:InvokeModel` (used by the Converse API) is limited to Claude Haiku 5.5. The cross-region inference profile can route to us-east-1, us-east-2 or us-west-2, so those three foundation-model ARNs are listed.
- `OnlyOwnParameters` (added during verification round 2) is an explicit deny on every SSM parameter **outside** `/dyf/*`. It neutralises the account-wide `ssm:GetParameter(s)` that the AWS managed `AmazonSSMManagedInstanceCore` would otherwise grant. Verified live: `/dyf/app-config` is readable; `/aws/service/ami-amazon-linux-latest/…` returns `AccessDeniedException … with an explicit deny in an identity-based policy`.
- No `s3:ListBucket` on the app bucket. The app always knows the exact key, derived from the verified Cognito `sub`.

### 3.3 `dyf-developer-role`

Trust policy: principals in account `339713022428` (assumed by the administrator's SSO session for testing). Inline policy **`dyf-developer-deploy-only`**:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "Observe", "Effect": "Allow",
      "Action": ["ec2:DescribeInstances", "ec2:DescribeInstanceStatus",
                 "ssm:DescribeInstanceInformation", "ssm:ListCommands",
                 "ssm:ListCommandInvocations", "ssm:GetCommandInvocation",
                 "cloudfront:GetDistribution", "cloudfront:ListDistributions",
                 "logs:Describe*", "logs:Get*", "logs:FilterLogEvents"],
      "Resource": "*" },
    { "Sid": "DeployArtifacts", "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:ListBucket"],
      "Resource": ["arn:aws:s3:::dyf-deploy-339713022428",
                   "arn:aws:s3:::dyf-deploy-339713022428/*"] },
    { "Sid": "RunDeployOnTaggedInstanceOnly", "Effect": "Allow",
      "Action": "ssm:SendCommand",
      "Resource": "arn:aws:ec2:us-east-1:339713022428:instance/*",
      "Condition": { "StringEquals": { "aws:ResourceTag/Project": "doxx-yourself-first" } } },
    { "Sid": "RunShellDocument", "Effect": "Allow",
      "Action": "ssm:SendCommand",
      "Resource": "arn:aws:ssm:us-east-1::document/AWS-RunShellScript" },
    { "Sid": "StartStopTaggedInstance", "Effect": "Allow",
      "Action": ["ec2:StartInstances", "ec2:StopInstances", "ec2:RebootInstances"],
      "Resource": "arn:aws:ec2:us-east-1:339713022428:instance/*",
      "Condition": { "StringEquals": { "aws:ResourceTag/Project": "doxx-yourself-first" } } },
    { "Sid": "DevelopersNeverSeeUserPhotos", "Effect": "Deny",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::dyf-app-339713022428/*" },
    { "Sid": "NoDestructiveOps", "Effect": "Deny",
      "Action": ["ec2:TerminateInstances", "iam:*", "dynamodb:DeleteTable", "s3:DeleteBucket"],
      "Resource": "*" }
  ]
}
```

### 3.4 `dyf-auditor-role`

Trust policy: principals in account `339713022428`. Attached: AWS managed **`SecurityAudit`**. It grants read-only access to configuration metadata (`Get*`/`List*`/`Describe*` on security-relevant services, such as bucket policies, security groups and IAM policies). It does **not** grant `s3:GetObject`, data-plane reads of DynamoDB items, or any write or delete action.

### 3.5 Permission matrix

![IAM permission matrix](images/iam-permissions.png)

### 3.6 Application-level access control

| Control | Implementation |
|---|---|
| Authentication | Every `/api/*` route except `/api/health` requires `Authorization: Bearer <Cognito ID token>`. `aws-jwt-verify` checks the RS256 signature against the pool's JWKS, plus `iss`, `aud` (= `dyf-web` client ID), `token_use=id` and `exp`. Failure → **401** |
| Authorization (RBAC) | `/api/admin/*` requires `ADMIN` in the `cognito:groups` claim. Otherwise → **403** |
| Object-level authorization | DynamoDB keys and S3 keys are always built from the **verified `sub`** (`originals/{sub}/…`, `safe/{sub}/…`, PK `userId=sub`). A user cannot address another user's scan, so a foreign `scanId` returns **404** |
| Input validation | `scanId` must be a UUID v4 (otherwise 400); `contentType` must be on an allow-list; magic-byte check on the stored image; JSON body ≤ 10 KB |
| Abuse limits | Nginx `limit_req` + express-rate-limit (60 req/min general; shared 10 req/min/IP for the heavy routes: upload, analyze, ask, rescan, correlate) → **429** |
| Data minimisation | Admin statistics project only aggregate fields. Logs truncate `sub` to 8 characters and never contain tokens or image data. Sensitive strings in findings (emails, phone numbers, plates, booking codes) are masked before storage and before being sent to Bedrock |

### 3.7 Credential and secret protection

| Control | Evidence |
|---|---|
| No long-lived credentials | `aws sts get-caller-identity` on the instance returns `assumed-role/dyf-ec2-app-role/i-0d3094f6063c8b18f`; there is no `~/.aws/credentials` file. Humans use IAM Identity Center |
| Credential theft via SSRF blocked | IMDSv2 required, hop limit 1; an IMDSv1 request returns HTTP 401 (T14) |
| Secrets stored in SSM | `/dyf/origin-secret` is a SecureString (KMS `alias/aws/ssm`), rendered only into a root-only (0600) Nginx file at deploy time; the instance role can read only `/dyf/*` (`OnlyOwnParameters` deny) |
| No secrets in the repository | `detect-secrets scan --all-files` (excluding `node_modules` and build output): **1 hit, a false positive** (the word "secret" in architecture prose). No AWS keys, tokens or passwords in source |
| Tokens only where needed | Cognito tokens stay in the browser and travel only as `Authorization: Bearer` to `/api`; the app client has no client secret; logs never contain tokens |
| No account enumeration | Live check: signing in with a non-existent account returns the generic "Incorrect username or password." (`PreventUserExistenceErrors=ENABLED`), see `images/live-signin-rejected.png` |
| Browser hardening verified | Headless Chromium against the live site: **zero console errors and zero CSP violations** with the strict CSP enforced |

## 4. Data flow

![Data flow of one scan](images/data-flow.png)

| Step | From → To | What happens | Protection |
|---|---|---|---|
| 1 | Browser → Cognito | SRP sign-in (password never sent in clear), optional TOTP MFA; receives ID/access/refresh tokens | Cognito password policy, token revocation, 60-min tokens |
| 2 | Browser → CloudFront → Nginx → API | `POST /api/uploads {contentType}`; API verifies the JWT, creates a DynamoDB item and returns a presigned POST | HTTPS, origin secret, SG prefix list, JWT verification |
| 3 | Browser → S3 | Multipart POST of the file to `originals/{sub}/{scanId}.{ext}` | Signed policy: exact key, `content-length-range` 1–10 485 760 bytes, `Content-Type` fixed, expires in 60 s; CORS from the CloudFront origin only; TLS enforced by bucket policy |
| 4 | API → S3 | `POST /api/scans/{id}/analyze`: HeadObject (size check), GetObject of the original | Role allows GetObject only under `originals/*` and `safe/*` |
| 5 | API → Rekognition | DetectText, DetectLabels, DetectFaces on the resized working image | Identification APIs denied |
| 6 | API → Bedrock | Converse call with image + masked findings + coarse metadata | Model restricted by IAM; prompt forbids identifying people and requires masking; output validated and re-masked |
| 7 | API → S3, DynamoDB | Blurred, metadata-free JPEG to `safe/{sub}/{scanId}.jpg`; result to `dyf-scans` | SSE-S3 / KMS at rest; lifecycle expiry |
| 8 | API → Browser | Share: presigned GET of the **safe** copy only, valid 600 s | Short expiry; original never shareable; links cannot be widened to other keys |

## 5. AI integration — input → processing → output

| Stage | Input | Processing | Output |
|---|---|---|---|
| 1. Metadata | Original bytes from S3 | `exifr` parses EXIF/GPS/TIFF | `metadata {hadExif, gps{lat,lon}, device, takenAt}` and a CRITICAL **LOCATION** finding when GPS is present |
| 2. Normalisation | Original bytes | `sharp` checks the format (magic bytes), auto-orients from the EXIF orientation, resizes to max 1600 px per side and re-encodes as JPEG (≤ 5 MB, the Rekognition byte limit) | Working JPEG (already metadata-free) + dimensions |
| 3. Computer vision | Working image bytes | **Amazon Rekognition** `DetectText` (OCR lines and boxes), `DetectLabels` (objects with instance boxes, MinConfidence 70), `DetectFaces` (face boxes only) — in parallel; partial failures tolerated | Raw text detections, labels, face boxes |
| 4. Classification | Rekognition output | Deterministic rules: boarding-pass keywords → **TRAVEL**; passport/ID/licence/card → **IDENTITY**; plate-like patterns and `License Plate` label → **VEHICLE**; e-mail/phone regex → **CONTACT**; street/road signs and address text → **PLACE**; monitors, laptops, phones → **SCREEN**; faces → **FACE**. Sensitive strings are **masked** (e.g. `m***@g***.com`, `01*******89`) | `Finding[]` with category, severity, confidence, bounding box, source |
| 5. Generative reasoning | Blurred safe copy (since v2, see §12) + masked findings JSON + coarse (~1 km) GPS flag | **Amazon Bedrock — Claude Haiku 5.5** through the Converse API with a system prompt that sets it up as a defensive OSINT analyst: never identify people, always mask, read non-Latin (e.g. Arabic) text, output strict JSON. The response is parsed, schema-validated, clamped (score 0–100, never lower than the severity floor of existing findings) and **scrubbed server-side**: e-mails, phone numbers, precise coordinates, `SURNAME/GIVEN` names, PNR/booking codes, flight numbers and plates are masked even if the model echoes them. If Bedrock fails, a **heuristic fallback** computes the score from severity weights | `attackerView {riskScore, riskLevel, headline, inferences[{title, evidence, severity}], advice[]}` + `extraFindings` (e.g. Arabic shop sign Rekognition could not read) |
| 6. Sanitisation | Working image + boxes of all sensitive findings | `sharp` irreversibly **pixelates and then blurs** every qualifying box (privacy-first policy: **all readable OCR text**, all faces, and every finding of severity MEDIUM or higher that has a box: plates, documents, signs, screens), with 6 % padding, and re-encodes JPEG **without any metadata** (EXIF, GPS, XMP, ICC removed) | Safe copy in `safe/{sub}/{scanId}.jpg`, `blurredCount` |
| 7. Persistence | All of the above | DynamoDB `UpdateItem` (status `ANALYZED`) | Scan record shown in the dossier UI |

### 5.1 Live pipeline result (2026-12-06)

The pipeline was run on the EC2 instance with the instance role (real Rekognition and Bedrock Claude Haiku 5.5 calls) on a **synthetic** test photo: a fake boarding pass, a licence plate, a street sign with a house number and a phone showing an e-mail address and phone number. EXIF GPS was set to Tahrir Square, Cairo, and the device to *iPhone 15 Pro*.

![Pipeline input: synthetic photo with a boarding pass, plate, street sign, house number, contact details and EXIF GPS](images/pipeline-input.jpg)

![Pipeline output: safe copy with 11 regions pixelated and blurred and all metadata removed](images/pipeline-safe-output.jpg)

| Output | Value |
|---|---|
| Risk score / level | **95 / CRITICAL** |
| Headline (Bedrock) | "Critical exposure of travel, identity, and contact details" |
| Findings | 21 (METADATA, REKOGNITION and BEDROCK sources) |
| Regions blurred in the safe copy | 11 (boarding-pass text, plate, street sign, house number, e-mail, phone number) |
| Example inferences | "Full travel itinerary exposed"; "Personal identifier revealed (name masked `E***D/M*****D`)"; "Precise location tracking (GPS 30.04, 31.24)"; contact details; building number; vehicle plate |
| Metadata in the safe copy | none; verified that the output file contains no EXIF/GPS bytes |

The first live run found two privacy defects: unmasked identifiers in the model text, and a name and house number left readable in the safe copy. Both were fixed and are now covered by regression tests (see *SECURITY_TESTS → Verification run and fixes*).

Why two AI services: Rekognition returns precise **bounding boxes**, which blurring needs, and gives deterministic, cheap detections. Claude Haiku 5.5 adds **reasoning across findings** ("boarding pass + airport + date ⇒ the home is empty from Friday") and reads text Rekognition's OCR does not support. Each covers what the other lacks.

## 6. Design decisions and trade-offs

| Decision | Alternative | Reason / trade-off |
|---|---|---|
| EC2 + Nginx + Node | Lambda + API Gateway | The brief requires EC2. EC2 also allows OS-level hardening (IMDSv2, systemd sandbox) and `sharp` without layer-size limits. Trade-off: patching is our responsibility |
| CloudFront in front of EC2 without an ALB | ALB + ACM + custom domain | HTTPS and security headers at no cost and without buying a domain. Trade-off: the CloudFront→origin hop is HTTP (see limitations) |
| Prefix list + secret header | Prefix list only / VPC origin | The prefix list blocks the Internet; the secret header blocks other people's CloudFront distributions. CloudFront VPC origins with a private subnet would remove the public IP but need an ALB/NLB or more setup |
| Browser → S3 presigned POST | Upload through the API | Keeps image bytes off the instance, allows the 16 KB Nginx limit, and S3 itself enforces size, type and expiry |
| Cognito + Amplify Authenticator | Custom auth | No password storage, MFA, secure SRP, token revocation |
| DynamoDB keyed by `sub` | RDS | Ownership is enforced by the key design, with no SQL-injection surface; serverless and encrypted |
| Default `*.cloudfront.net` certificate | Custom domain + ACM | Zero cost for a course demo. Trade-off: the minimum TLS policy cannot be raised (see limitations) |
| Rekognition + Bedrock | Bedrock only | Rekognition gives boxes for blurring; Bedrock gives the narrative |
| Short lifecycle (1 d / 7 d) | Keep data | Data minimisation: the system holds sensitive photos for as short a time as possible |

## 7. Best practices applied (AWS Well-Architected — Security pillar)

| Well-Architected area | Applied in DYF |
|---|---|
| **SEC 1 – Security foundations** | Single dedicated region; all resources tagged `Project=doxx-yourself-first`; documented teardown |
| **SEC 2 – Identity management** | Cognito for end users (strong password policy, MFA, SRP); IAM Identity Center for humans; instance profile for the workload; **no long-term credentials** |
| **SEC 3 – Permissions management** | Least-privilege, resource-scoped inline policies; explicit-deny guardrails; three distinct permission levels; tag-based conditions for the developer role; RBAC in the API with the `ADMIN` group |
| **SEC 4 – Detection** | Structured JSON access logs without PII; SSM Run Command history; auditor role for independent configuration review (CloudTrail management events available by default) |
| **SEC 5 – Infrastructure protection** | SG restricted to the CloudFront prefix list; no SSH; egress 443; IMDSv2 with hop limit 1; Nginx origin secret, rate limiting, body limits; systemd sandbox; unprivileged service user; kernel network hardening via sysctl |
| **SEC 6 – Compute protection** | Amazon Linux 2023, minimal packages, immutable release directories, deployment through SSM only |
| **SEC 7 – Data classification** | Originals (most sensitive, 1 day), safe copies (7 days), scan metadata (masked strings), admin aggregates (no PII) |
| **SEC 8 – Data at rest** | SSE-S3 with bucket key (SSE-C blocked), DynamoDB KMS encryption, encrypted EBS gp3, SSM SecureString |
| **SEC 9 – Data in transit** | HTTPS viewer policy + HSTS; S3 `DenyInsecureTransport`; AWS SDK calls over TLS; presigned URLs over HTTPS |
| **SEC 10 – Incident response** | Burn original on demand; explicit denies limit the blast radius of a compromised instance (it cannot make data public, delete stores or escalate through IAM) |
| **SEC 11 – Application security** | Strict CSP and security headers; input validation; generic error messages; ownership enforced by key design; AI output validated and re-masked |

## 8. Honest limitations

1. **CloudFront → origin uses HTTP on port 80.** The viewer connection is HTTPS, but the CloudFront→EC2 hop is not encrypted, so the `X-Origin-Verify` value and API traffic (JWTs, results) cross that hop in clear text. *Mitigation path:* a TLS certificate on the origin with an `https-only` origin policy, or CloudFront VPC origins (private subnet, no public IP).
2. **Viewer TLS minimum.** The distribution uses the default `*.cloudfront.net` certificate, for which CloudFront applies the `TLSv1` security policy. Modern browsers still negotiate TLS 1.2/1.3, but a TLS 1.0/1.1 client is not refused. Enforcing `TLSv1.2_2021` requires a custom domain with an ACM certificate.
3. **No AWS WAF and no CloudFront access logging** in the demo deployment (cost and scope). Rate limiting is done in Nginx and Express instead.
4. **`Resource: "*"` for Rekognition** is unavoidable because the detection APIs have no resource-level permissions. Identification APIs are explicitly denied instead.
5. **Shared DynamoDB table and admin `Scan`.** Admin statistics use a full table `Scan`. This is fine at demo scale but would need pre-aggregation at scale. Point-in-time recovery and table deletion protection are not enabled (the explicit deny on `DeleteTable` partly covers this).
6. **Single instance, single AZ.** No Auto Scaling or multi-AZ redundancy; availability was out of scope.
7. **AI limitations.** Rekognition OCR does not read Arabic script, and Claude Haiku 5.5 fills part of that gap. Generative output can be wrong or incomplete, so it is validated, clamped and labelled as AI-generated. Faces in unusual poses or very small text may be missed by detection and therefore not blurred. All detected text is blurred regardless of classification, so a missed *classification* no longer leaks, but a missed *detection* can. Users are advised to review the safe copy before posting.
8. **Presigned URLs are bearer tokens.** Anyone holding a share link can view the safe copy until it expires (600 s).
9. **Third-party fonts.** The CSP allows Google Fonts; self-hosting the fonts would let the CSP drop those origins.

**Resolved during verification (no longer limitations):** the default IPv6 allow-all egress rule was revoked (egress is now TCP 443 over IPv4 only); the broad SSM parameter read inherited from `AmazonSSMManagedInstanceCore` is neutralised by the `OnlyOwnParameters` explicit deny; the AI-output and safe-copy defects F1/F2 were fixed (see `SECURITY_TESTS.md`).


## 12. Version 2 additions (AI and product polish)

**Pipeline order changed:** upload → EXIF → Rekognition (text, labels, faces) → classify → **Amazon Comprehend PII** and **Amazon Textract FORMS** in parallel (best effort) → dedupe → **blur** → **Claude Haiku 5.5 on the blurred copy** → merge → **fix-it plan** → save. The model never receives the raw sensitive pixels.

| Addition | How it works | Privacy rule |
|---|---|---|
| Multimodal Attacker's View | Haiku 5.5 via Converse returns `geoClues` (place hints with evidence and confidence) and `timeOfDay`; the result is labelled with the model name (or "Heuristic" if Bedrock failed) | Image and OCR text are treated as untrusted data in the system prompt (prompt-injection guard); output is scrubbed server-side |
| PII detection | OCR lines are sent to Comprehend `DetectPiiEntities`; entity offsets map back to the OCR line box so the blur covers the exact region | Entity values are never stored, only type and box |
| Document forms | When labels say the photo is a document, Textract `AnalyzeDocument` (FORMS) finds field names such as passport no. or flight | Only field names are used; values are never stored |
| Fix-it plan | Deterministic checklist (done: metadata stripped, regions blurred; to do: manual actions) | none |
| Cross-photo correlation | `POST /api/correlate` with 2 to 5 own analyzed scans: code computes same device, ~1 km GPS clusters, time span, repeated categories; the model writes the narrative from masked summaries only (no images, GPS rounded to 2 decimals) | Ownership enforced by the DynamoDB key; foreign ids return 404 |
| Zero-upload mode | `#/local` reads EXIF and re-encodes a clean copy in the browser; nothing is uploaded | Works offline; the UI shows a live request counter |
| Printable report | `#/dossier/:id/report` with print CSS; GPS is withheld unless the user ticks a box | none |
| Map | MapLibre with Amazon Location tiles, lazy-loaded; falls back to a coordinates card without a key; opt-in in zero-upload mode | Key must be referer-restricted |
| PWA and share sheet | Manifest, service worker (shell only; never caches `/api`, `/config.json` or S3), Web Share Target | Share target works only in an installed Chromium/Android PWA |
| Accessibility | WCAG 2.1 AA pass: names, 44 px targets, keyboard slider, reduced motion | Screen reader walkthrough not done |

**Infrastructure changes:** IAM policy now has `BedrockHaiku55`, `ComprehendPiiDetection` and `TextractFormAnalysis` (explicit denies unchanged); CloudFront CSP adds `https://maps.geo.us-east-1.amazonaws.com` to `img-src` and `connect-src`, plus `worker-src 'self'` and `manifest-src 'self'`; nginx serves `.webmanifest` and `.mjs` with correct MIME types. Optional `MAP_API_KEY` in `/dyf/app-config` is published as `mapApiKey` in `config.json`.

**Live verification (instance role, real services):** risky test photo scored 100 CRITICAL with 11 regions blurred and 2 Comprehend findings; clean photo scored 3 LOW with no findings; both reported model "Claude Haiku 5.5". Textract was not triggered by these photos (they did not meet the document gate). Haiku 5.5 rejects the `temperature` parameter, so it is not sent.

**Cost per scan (prices from a third-party source; confirm in the Bedrock console):** Haiku 5.5 about $0.10 / $0.50 per million input/output tokens, roughly $0.0005 per scan; Rekognition (about $0.003) still dominates.


## 13. Version 4 product release (releases r8 to r14)

Releases r8 to r14 changed the product flow, not the AWS footprint. The same instance, buckets, table, Cognito pool and IAM role are used. **No IAM policy change** was made for any of the features below. Live URL: `https://d1pzzz1nzvwafv.cloudfront.net`.

| Change | How it works | Privacy rule |
|---|---|---|
| Calm scan page and case-intake form | One photo slot, a **"Before you scan"** preview and four share-context chips (public, work, friends, market). The preview reads EXIF **in the browser** (nothing is uploaded until *Start scan*) and says what a scan would strip | Preview is local only; the chip value is optional |
| Share context | The selected chip is sent as `context` on `POST /api/uploads`, validated against the four allowed values (anything else: **400**), stored with the scan and added to the Bedrock prompt so the risk is calibrated for that audience. The audience never lowers the score below what the visible evidence supports; the model adds a one-sentence `contextNote` | Context text is scrubbed and capped at 160 characters |
| Keep-on-device switch | Turns the intake into the existing zero-upload `LocalScan`: EXIF is read and a clean copy is made in the browser | Nothing is uploaded, no AI analysis |
| Single model | Claude Haiku 5.5 (`us.anthropic.claude-haiku-5-5`) is the only model. There is **no model fallback chain**; if Bedrock fails the result is a labelled rule-based heuristic | Output is still scrubbed server-side |
| Analyst brief | The model headline, audience and context note appear on the case card, in history and in the verdict card | none |
| Ask the analyst | Follow-up questions about one case (endpoint below). Text-only: the model receives masked findings, the attacker's view and coarse metadata (GPS rounded to 2 decimals), **no image** | Answer scrubbed server-side; question and case data treated as untrusted data in the prompt |
| Re-check the safe copy | A second real scan of the blurred copy (endpoint below) with a before/after comparison | It shows what a stranger can still learn; it is **not** a safety guarantee |
| Simplified case file | Verdict card plus four tabs: **Findings / Fix it / Location and details / Ask the analyst**. Findings show real values by default, with an optional *Hide sensitive values* toggle. *Fix it* and *Ask the analyst* are terminal-style panels. | Checklist ticks, notes and case status are stored **in this browser only** |
| "Safe to post?" | Says *yes* only when every checklist item is ticked, and states that this is the user's own checklist, not a re-scan | none |
| Small UI changes | No sound; English and Arabic with right-to-left layout; reduced-motion respected; the credit line was removed from the site footer | none |

### 13.1 New and changed endpoints

All routes require `Authorization: Bearer <Cognito ID token>` (401 otherwise) and the verified `sub` is part of every DynamoDB and S3 key, so a scan of another user returns **404**. `scanId` must be a UUID v4 (otherwise 400).

| Method and path | Auth / ownership | Limits | Status codes |
|---|---|---|---|
| `POST /api/uploads` (changed) | JWT | shared heavy limiter, 10/min/IP; body max 10 KB | 200; **400** invalid `contentType` or invalid `context` (allowed: `public`, `work`, `friends`, `market`, or omitted/null); 401; 429 |
| `POST /api/scans/:scanId/ask` (new) | JWT, owner only | shared heavy limiter, 10/min/IP; question 3 to 300 characters; **max 8 questions per case** | 200 `{answer, remaining, model}`; 400 bad question or scanId; 404 not found or not yours; **409** scan not `ANALYZED`; **429** 9th question (the model is not called) or rate limit; **502** Bedrock failed (generic message, nothing persisted) |
| `POST /api/scans/:scanId/rescan` (new) | JWT, owner only | shared heavy limiter, 10/min/IP | 200 `{scanId}` of the new scan; 400; 404; **409** scan not `ANALYZED` or no safe copy available; 429 |
| `GET /api/scans/:scanId` (changed) | JWT, owner only | general limiter 60/min | adds `context`, `qa` (when present) and, for a re-check, `previous {scanId, riskScore, riskLevel, createdAt}` (owner-only; `null` if the earlier scan no longer exists) |
| `GET /api/scans` (changed) | JWT | general limiter | summaries add `context` (null for old scans) and `previousScanId` when linked |

The client calls `POST /api/scans/:id/analyze` on the new scan returned by `/rescan`, exactly as for an upload.

### 13.2 Data model additions (DynamoDB `dyf-scans`)

| Attribute | Type | Meaning |
|---|---|---|
| `context` | string, optional | One of `public`, `work`, `friends`, `market`. Absent on scans created before r8 (returned as `null`) |
| `qa` | list of `{q, a, at}`, optional | Questions and scrubbed answers for the case. Appended with a conditional `UpdateItem` (`list_append`, only while `size(qa) < 8`), so two concurrent questions cannot exceed the cap |
| `previousScanId` | string, optional | Set on a re-check; links to the scan whose safe copy was re-scanned |
| `previous` (API response only) | object | Resolved by the API from `previousScanId` at read time; not stored |

### 13.3 Updated pipeline note

The scan pipeline of section 12 is unchanged, with two additions. First, the audience line from `context` is added to the Bedrock prompt (and to the follow-up prompt). Second, **re-check**: `rescan` reads `safe/{sub}/{scanId}.jpg`, writes it as a new object under `originals/{sub}/{newScanId}.jpg` and creates a new scan with `previousScanId`. It uses the instance role's **existing** permissions (`s3:GetObject` on `safe/*`, `s3:PutObject` on `originals/*`, DynamoDB `PutItem`). Because the new object is a normal original, the existing 1-day lifecycle rule applies to it. The Ask call is a text-only Converse request (`maxTokens` 500, no `temperature`, which Haiku 5.5 rejects); the answer is scrubbed with the same masking rules as the attacker's view.

### 13.4 What we keep and delete (verified lifecycle)

| Data | Retention | Notes |
|---|---|---|
| Original photo (`originals/`) | **Expires after 1 day** (S3 lifecycle, verified live); can be burned immediately | The lifecycle runs asynchronously, so the UI says "about 1 day" |
| Safe copy (`safe/`) | **Expires after 7 days** (S3 lifecycle, verified live) | Blurred and metadata-free |
| Safe share link | **10 minutes** (presigned GET, 600 s) | Then a new link can be signed |
| Bedrock input | Sees **only the blurred copy** (and masked text for follow-ups) | The original never reaches the model |
| DynamoDB scan record | **No TTL: kept until the table is deleted** | Findings (masked), score, analyst answers |
| Notes, checklist ticks, case status | Browser only (`localStorage`) | Never sent to the server |

The UI shows these rows in the collapsed card *What we keep and delete* on the case file (Fix it tab).

### 13.5 Known limitations added by this release

1. **No delete endpoint for scan records.** A user can burn the original, but the DynamoDB record (masked findings, score, analyst Q and A) has no TTL and cannot be deleted from the application. The UI says so plainly ("There is no delete button yet"). *Future work:* `DELETE /api/scans/:id` that removes the record, the safe copy and any original, plus a TTL attribute.
2. **Ask and re-check were not exercised against live Bedrock from an authenticated browser session.** They are covered by automated tests (90 passing, see `SECURITY_TESTS.md`, Round 4) and by checks of the demo (mock) build; the screenshots in this report come from that build.
3. **Re-check is a second scan, not a proof of safety.** A lower score means less was found, not that nothing can be learned.
4. **Checklist ticks, notes and status are per browser.** They do not follow the user to another device.
5. The 8-question cap and the shared 10/min limiter bound model cost per user, but there is no per-user daily budget.
