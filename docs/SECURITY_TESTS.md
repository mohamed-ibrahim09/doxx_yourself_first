# Security Tests — Doxx Yourself First

Author: **Mohamed Elhadad** · Environment: `us-east-1`, account `339713022428`, app URL `https://d1pzzz1nzvwafv.cloudfront.net`

The course requires at least three security tests: **S3 access control**, **IAM authorization** and **application access control**. This document contains **15 tests in four groups**. The three core tests shown live in the demo video are marked ★ (T01, T05, T10).

Every test lists the objective, the exact procedure, the expected result, the actual result (filled in from the verification run), a screenshot reference, and the security explanation.

**Raw evidence** from the 2026-12-06 verification run is kept in `docs/evidence/`: `inside-ec2-tests.txt` (commands executed on the instance through SSM Run Command), `outside-tests.txt` (requests from the Internet) `iam-simulator.txt` (IAM Policy Simulator decisions for all three roles) and `verification-round2.txt` (hardening fixes, S3 policy tests, origin-secret test, browser and secret-scan checks). Tests still marked *ACTUAL: to be filled* have not been run live yet.

## 0. Test setup

**Variables used below**

```bash
export AWS_REGION=us-east-1
export APP=https://d1pzzz1nzvwafv.cloudfront.net
export BUCKET=dyf-app-339713022428
export IID=i-0d3094f6063c8b18f
```

**CLI profiles** (`~/.aws/config`). Humans sign in through IAM Identity Center and *assume* the project roles, so no access keys are used.

```ini
[profile dyf-admin]            # IAM Identity Center, AdministratorAccess
sso_session    = dyf
sso_account_id = 339713022428
sso_role_name  = AdministratorAccess
region         = us-east-1

[profile dyf-auditor]
role_arn       = arn:aws:iam::339713022428:role/dyf-auditor-role
source_profile = dyf-admin

[profile dyf-dev]
role_arn       = arn:aws:iam::339713022428:role/dyf-developer-role
source_profile = dyf-admin
```

**Test accounts (Cognito `dyf-users`):** `user-a` (no group), `user-b` (no group), `admin` (group `ADMIN`).

**Getting an ID token for curl:** sign in on the web app, open DevTools → Application → Local Storage → the key ending in `.idToken` (`CognitoIdentityServiceProvider.<clientId>.<user>.idToken`), copy the value, then run `export TOKEN_A=<value>`. The app client allows only SRP sign-in, so the CLI cannot get a token with a plain password. This is intended.

**Acting as the EC2 instance role:** `aws ssm start-session --target $IID --profile dyf-admin`. Commands in that shell use the instance-profile credentials of `dyf-ec2-app-role` (check with `aws sts get-caller-identity`).

---

## Group A — S3 access control

### T01 ★ Anonymous users cannot read or list the private bucket

- **Objective:** Show that uploaded photos and safe copies cannot be read or listed without authorization, even when someone knows the exact object key.
- **Procedure:**
  1. Upload a photo in the app as `user-a` and analyze it. In DevTools → Network, copy the object key from a presigned URL (path `originals/<sub>/<scanId>.jpg`) and remove the query string.
  2. Request the object anonymously:
     ```bash
     curl -i "https://$BUCKET.s3.us-east-1.amazonaws.com/originals/<sub>/<scanId>.jpg"
     ```
  3. Try to list the bucket anonymously:
     ```bash
     curl -i "https://$BUCKET.s3.us-east-1.amazonaws.com/?list-type=2"
     aws s3 ls s3://$BUCKET --no-sign-request
     ```
  4. Show the bucket's protection settings (as admin):
     ```bash
     aws s3api get-public-access-block --bucket $BUCKET --profile dyf-admin
     aws s3api get-bucket-ownership-controls --bucket $BUCKET --profile dyf-admin
     ```
- **Expected result:** Steps 2–3 return `HTTP/1.1 403 Forbidden` with `<Code>AccessDenied</Code>`; the CLI prints `An error occurred (AccessDenied) when calling the ListObjectsV2 operation`. Step 4 shows all four Block Public Access flags `true` and `ObjectOwnership: BucketOwnerEnforced`.
- **Actual result:**

  **PASS.** Anonymous requests from outside AWS, _(source: `docs/evidence/outside-tests.txt`, run 2026-12-06)_:

  ```text
  $ curl https://dyf-app-339713022428.s3.us-east-1.amazonaws.com/originals/<victim-sub>/<scanId>.jpg
  <Error><Code>AccessDenied</Code><Message>Access Denied</Message><RequestId>SM9KSTRAJPDJJZCN</RequestId>...</Error>

  $ curl "https://dyf-app-339713022428.s3.us-east-1.amazonaws.com/?list-type=2"     # anonymous listing
  <Error><Code>AccessDenied</Code><Message>Access Denied</Message><RequestId>SM9HEWP0VSNQ1WS4</RequestId>...</Error>
  ```

  Configuration read back with the admin profile: `BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets` all `true`; `ObjectOwnership: BucketOwnerEnforced`.

- **Screenshot:** `docs/images/test-01.png` <!-- shot:test-01 -->
- **Security explanation:** The bucket has no public grant, ACLs are disabled, and Block Public Access overrides any future public policy or ACL. S3 therefore answers every unsigned request with AccessDenied. Users can only reach objects through short-lived presigned URLs, which the API issues after it has checked the user's JWT and ownership of the scan.

### T02 Requests without TLS are denied even for an administrator

- **Objective:** Show that the bucket policy `DenyInsecureTransport` rejects any request made over plain HTTP, including requests with valid admin credentials.
- **Procedure:**
  ```bash
  aws s3api get-bucket-policy --bucket $BUCKET --profile dyf-admin --query Policy --output text | jq .
  aws s3api list-objects-v2 --bucket $BUCKET --max-items 1 \
      --endpoint-url http://s3.us-east-1.amazonaws.com --profile dyf-admin
  aws s3api list-objects-v2 --bucket $BUCKET --max-items 1 --profile dyf-admin   # control, HTTPS
  ```
- **Expected result:** The policy contains `"aws:SecureTransport": "false"` → `Deny s3:*`. The HTTP call fails with `AccessDenied`. The HTTPS control call succeeds.
- **Actual result:**

  **PASS.** _(source: `docs/evidence/verification-round2.txt`, run 2026-12-06)_. The test used an admin-signed presigned URL for an object in the private deploy bucket, which has the same `DenyInsecureTransport` policy. The URL was requested once over HTTPS and once over plain HTTP:

  ```text
  HTTPS (admin-signed presigned URL)      -> HTTP 200
  HTTP  (same admin-signed URL, no TLS)   -> AccessDenied: User: arn:aws:sts::339713022428:assumed-role/
     AWSReservedSSO_AdministratorAccess_ddb2d2c3abd31647/mohamed.elhadad is not authorized to perform:
     s3:GetObject on resource: "arn:aws:s3:::dyf-deploy-339713022428/releases/r1/dyf-api.service"
     with an explicit deny in a resource-based policy
  From the EC2 instance: plain HTTP to S3 -> curl exit 124 (timeout): SG egress allows TCP 443 only
  ```

  Plain HTTP is blocked twice: the bucket policy denies it even for the account administrator, and the instance cannot even send it.

- **Screenshot:** `docs/images/test-02.png` <!-- shot:test-02 -->
- **Security explanation:** An explicit deny in a resource policy overrides the administrator's Allow. Data in transit to S3 is always encrypted, so credentials and photos cannot be sniffed or changed on the network.

### T03 The presigned upload policy enforces size, type and expiry

- **Objective:** Show that S3 itself, not only the app, refuses uploads above 10 MB, uploads with a different content type, uploads to a different key, and expired upload grants.
- **Reproducible script:** `node infra/verify-upload-policy.mjs` (run on the instance through SSM) performs cases (a)–(e) of T03 and (a)–(c) of T04 automatically; the manual `curl` steps below do the same through the public API.
- **Procedure:**
  ```bash
  curl -s -X POST "$APP/api/uploads" -H "Authorization: Bearer $TOKEN_A" \
       -H 'Content-Type: application/json' -d '{"contentType":"image/jpeg"}' > up.json
  URL=$(jq -r .upload.url up.json)
  form() { ARGS=(); for k in $(jq -r '.upload.fields|keys[]' up.json); do
             ARGS+=(--form-string "$k=$(jq -r --arg k "$k" '.upload.fields[$k]' up.json)"); done; }
  # (a) 11 MB file -> rejected
  head -c 11000000 /dev/urandom > big.jpg; form
  curl -s -i "$URL" "${ARGS[@]}" -F "file=@big.jpg;type=image/jpeg" | sed -n '1p;/<Code>/p'
  # (b) wrong Content-Type -> rejected (fresh up.json first)
  form; ARGS+=(--form-string "Content-Type=image/svg+xml")
  curl -s -i "$URL" "${ARGS[@]}" -F "file=@small.jpg" | sed -n '1p;/<Message>/p'
  # (c) expired grant -> rejected (fresh up.json, wait 65 s)
  sleep 65; form; curl -s -i "$URL" "${ARGS[@]}" -F "file=@small.jpg;type=image/jpeg" | sed -n '1p;/<Message>/p'
  # (d) control: fresh up.json, valid small JPEG within 60 s -> 204 No Content
  ```
- **Expected result:** (a) `400 Bad Request`, `EntityTooLarge`. (b) `403 Forbidden`, `Invalid according to Policy: Policy Condition failed: ["eq", "$Content-Type", "image/jpeg"]`. (c) `403 Forbidden`, `Invalid according to Policy: Policy expired`. (d) `204 No Content`.
- **Actual result:**

  **PASS.** _(source: `docs/evidence/verification-round2.txt`, run 2026-12-06)_. Run on the instance with the instance role using the reproducible script **`infra/verify-upload-policy.mjs`**, which makes the same SDK calls as the API (`createPresignedPost` / `getSignedUrl`) with a short expiry so that expiry can be tested quickly:

  ```text
  T03a valid 1 KB jpeg upload            -> HTTP 204
  T03b 11 MB upload (limit 10 MB)        -> HTTP 400 EntityTooLarge: Your proposed upload exceeds the maximum allowed size
  T03c Content-Type swapped to text/html -> HTTP 403 AccessDenied: Invalid according to Policy:
                                            Policy Condition failed: ["eq", "$Content-Type", "image/jpeg"]
  T03d key changed to another user       -> HTTP 403 AccessDenied: Invalid according to Policy:
                                            Policy Condition failed: ["eq", "$key", "originals/verify-eae8fa6c/be9e3204-....jpg"]
  T03e policy used after expiry (2 s)    -> HTTP 403 AccessDenied: Invalid according to Policy: Policy expired.
  ```

  T03d adds a check beyond the original procedure: a valid grant cannot be redirected to write into another user's prefix.

- **Screenshot:** `docs/images/test-03.png` <!-- shot:test-03 -->
- **Security explanation:** The POST policy is signed with the instance role's credentials and lists the exact key, `content-length-range` 1–10 485 760 bytes, a fixed `Content-Type` and a 60-second expiry. S3 checks these conditions server-side, so a modified client cannot change them, and stolen upload grants become useless after a minute.

### T04 Share links are time-limited and cannot reach other objects

- **Objective:** Show that a share link exposes only the sanitized copy, only for 600 seconds, and cannot be edited to point at the original.
- **Procedure:**
  1. In the app, open an analyzed scan and click **Share** (or `curl -s -X POST "$APP/api/scans/<scanId>/share" -H "Authorization: Bearer $TOKEN_A"`).
  2. Open the URL right away. Then edit the path from `safe/<sub>/<scanId>.jpg` to `originals/<sub>/<scanId>.jpg` and open it again.
  3. Wait more than 10 minutes and open the original share URL again.
  4. Download the safe copy and check the metadata: `exiftool safe.jpg | grep -Ei 'gps|make|model|date'`.
- **Expected result:** (2) The first request returns `200` with the blurred image. The edited URL returns `403 SignatureDoesNotMatch`. (3) `403 AccessDenied — Request has expired`. (4) No GPS, camera make/model or original timestamp tags.
- **Actual result:**

  **PASS.** _(source: `docs/evidence/verification-round2.txt`, run 2026-12-06)_ (`infra/verify-upload-policy.mjs`; the verification object was deleted afterwards):

  ```text
  T04a valid share link                  -> HTTP 200
  T04b link edited to another key        -> SignatureDoesNotMatch
  T04c link used after expiry (2 s)      -> AccessDenied - Request has expired
  ```

  The script used a 2-second expiry instead of the production 600 s so the test finishes quickly; the mechanism is identical. Metadata removal from the safe copy was verified on the live pipeline output (no EXIF/GPS bytes, ARCHITECTURE §5.1).

- **Screenshot:** `docs/images/test-04.png` <!-- shot:test-04 -->
- **Security explanation:** A SigV4 presigned URL signs the bucket, key and expiry, so changing any part invalidates the signature. The share endpoint signs only the `safe/` key, and the safe copy was re-encoded without metadata, so a leaked link exposes at most a sanitized image for 10 minutes.

---

## Group B — IAM authorization

### T05 ★ The application role cannot make data public or escalate privileges (explicit deny)

- **Objective:** Show that even with full control of the EC2 instance, an attacker using the instance role cannot open the bucket, change ACLs, delete data stores or use IAM.
- **Procedure:** In an SSM session on the instance (`aws ssm start-session --target $IID`):
  ```bash
  aws sts get-caller-identity          # -> assumed-role/dyf-ec2-app-role/i-0d3094f6063c8b18f
  aws ssm get-parameter --name /dyf/app-config --query Parameter.Name   # control: allowed
  aws s3api put-bucket-policy --bucket dyf-app-339713022428 --policy \
   '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":"*","Action":"s3:GetObject","Resource":"arn:aws:s3:::dyf-app-339713022428/*"}]}'
  aws s3api delete-public-access-block --bucket dyf-app-339713022428
  aws s3api put-object-acl --bucket dyf-app-339713022428 --key safe/x.jpg --acl public-read
  aws dynamodb delete-table --table-name dyf-scans
  aws iam list-users
  aws iam attach-role-policy --role-name dyf-ec2-app-role --policy-arn arn:aws:iam::aws:policy/AdministratorAccess
  ```
- **Expected result:** The control call succeeds. Every other call fails with `AccessDenied` and a message like: `User: arn:aws:sts::339713022428:assumed-role/dyf-ec2-app-role/i-0d3094f6063c8b18f is not authorized to perform: s3:PutBucketPolicy on resource: "arn:aws:s3:::dyf-app-339713022428" with an explicit deny in an identity-based policy`.
- **Actual result:**

  **PASS.** Executed on `i-0d3094f6063c8b18f` through SSM Run Command (no SSH) _(source: `docs/evidence/inside-ec2-tests.txt`, run 2026-12-06)_:

  ```text
  $ aws sts get-caller-identity
  "Arn": "arn:aws:sts::339713022428:assumed-role/dyf-ec2-app-role/i-0d3094f6063c8b18f"
  $ ls ~/.aws  ->  no credentials file            # temporary role credentials only

  $ aws s3api put-bucket-policy --bucket dyf-app-339713022428 --policy '{...Principal:"*"...}'
  An error occurred (AccessDenied) when calling the PutBucketPolicy operation: User: arn:aws:sts::339713022428:
  assumed-role/dyf-ec2-app-role/i-0d3094f6063c8b18f is not authorized to perform: s3:PutBucketPolicy on resource:
  "arn:aws:s3:::dyf-app-339713022428" with an explicit deny in an identity-based policy          (exit 254)

  $ aws iam create-user --user-name dyf-backdoor
  An error occurred (AccessDenied) when calling the CreateUser operation: ... is not authorized to perform:
  iam:CreateUser on resource: arn:aws:iam::339713022428:user/dyf-backdoor with an explicit deny in an
  identity-based policy.                                                                         (exit 254)

  $ aws dynamodb delete-table --table-name dyf-scans
  An error occurred (AccessDeniedException) when calling the DeleteTable operation: ... is not authorized to
  perform: dynamodb:DeleteTable on resource: arn:aws:dynamodb:us-east-1:339713022428:table/dyf-scans with an
  explicit deny in an identity-based policy                                                      (exit 254)
  ```

  IAM Policy Simulator (`iam-simulator.txt`) confirms the rest: `s3:PutObjectAcl` → **explicitDeny**; `s3:GetObject originals/…` → **allowed**; `s3:DeleteObject safe/…` → **implicitDeny** (the role may delete only originals).

  Round 2 (`verification-round2.txt`): the new `OnlyOwnParameters` deny was verified on the instance: `aws ssm get-parameter --name /dyf/app-config` → allowed; `aws ssm get-parameter --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64` → `AccessDeniedException … with an explicit deny in an identity-based policy`.

- **Screenshot:** `docs/images/test-05.png` <!-- shot:test-05 -->
- **Security explanation:** The `ExplicitGuardrails` statement in `dyf-app-least-privilege` denies these actions on `*`. In IAM policy evaluation an explicit deny always overrides an allow, so even if someone later attaches a broader policy, the compromised application still cannot make user photos public, delete the bucket or table, or escalate privileges through IAM. The blast radius of an instance compromise stays small.

### T06 The application role cannot identify people (face recognition denied)

- **Objective:** Show the privacy guardrail: the app can *detect* faces in order to blur them, but cannot *recognize* or index them.
- **Procedure:** In the SSM session (with any small test JPEG):
  ```bash
  aws rekognition detect-faces --image-bytes fileb://face.jpg --query 'length(FaceDetails)'   # allowed
  aws rekognition recognize-celebrities --image-bytes fileb://face.jpg
  aws rekognition index-faces --collection-id any --image-bytes fileb://face.jpg
  aws rekognition search-faces-by-image --collection-id any --image-bytes fileb://face.jpg
  ```
- **Expected result:** `detect-faces` returns a count. The other three return `AccessDeniedException ... with an explicit deny in an identity-based policy`.
- **Actual result:**

  **PASS (policy level).** IAM Policy Simulator _(source: `docs/evidence/iam-simulator.txt`, run 2026-12-06)_: `dyf-ec2-app-role` + `rekognition:SearchFacesByImage` → **explicitDeny**. `DetectFaces` is exercised on every scan by the live pipeline (see ARCHITECTURE §5.1). _A CLI screenshot of `recognize-celebrities` / `index-faces` can be added from the verification run._

- **Screenshot:** `docs/images/test-06.png` <!-- shot:test-06 -->
- **Security explanation:** Purpose limitation is enforced in IAM, not only in code. A bug or a prompt-injection attempt in the pipeline cannot turn the app into a face-identification tool.

### T07 The auditor role can read configuration but cannot change or read data

- **Objective:** Show a read-only permission level: the auditor can review security configuration but can neither modify resources nor read user content.
- **Procedure:**
  ```bash
  aws sts get-caller-identity --profile dyf-auditor
  aws ec2 describe-security-groups --group-ids sg-0594a64a6c0aaea53 --profile dyf-auditor     # allowed
  aws s3api get-bucket-policy --bucket $BUCKET --profile dyf-auditor                          # allowed
  aws ec2 terminate-instances --instance-ids $IID --dry-run --profile dyf-auditor
  aws ec2 authorize-security-group-ingress --group-id sg-0594a64a6c0aaea53 \
      --protocol tcp --port 22 --cidr 0.0.0.0/0 --profile dyf-auditor
  aws s3 cp s3://$BUCKET/safe/<sub>/<scanId>.jpg - --profile dyf-auditor > /dev/null
  ```
- **Expected result:** The describe and get-policy calls succeed. `terminate-instances --dry-run` → `An error occurred (UnauthorizedOperation) ... You are not authorized to perform this operation`. `authorize-security-group-ingress` → `UnauthorizedOperation`. `s3 cp` → `An error occurred (403) when calling the HeadObject operation: Forbidden`.
- **Actual result:**

  **PASS (policy level).** IAM Policy Simulator _(source: `docs/evidence/iam-simulator.txt`, run 2026-12-06)_:

  | Action | Resource | Decision |
  |---|---|---|
  | `ec2:TerminateInstances` | `instance/i-0d3094f6063c8b18f` | **implicitDeny** |
  | `s3:GetObject` | `dyf-app-339713022428/originals/u/x.jpg` | **implicitDeny** |
  | `ec2:DescribeInstances` | `*` | allowed (SecurityAudit) |

- **Screenshot:** `docs/images/test-07.png` <!-- shot:test-07 -->
- **Security explanation:** `SecurityAudit` grants only metadata reads. Everything else is an implicit deny (no policy allows it). `--dry-run` checks authorization without terminating anything, so the test is safe to run against production.

### T08 The developer role can deploy but can never see user photos

- **Objective:** Show separation of duties: developers can ship releases to the tagged instance but cannot read user data or destroy infrastructure.
- **Procedure:**
  ```bash
  aws s3 ls s3://dyf-deploy-339713022428/releases/ --profile dyf-dev                 # allowed
  aws ssm send-command --instance-ids $IID --document-name AWS-RunShellScript \
      --parameters commands='["uptime"]' --profile dyf-dev --query Command.Status    # allowed (tagged)
  aws s3 cp s3://$BUCKET/originals/<sub>/<scanId>.jpg . --profile dyf-dev
  aws s3 cp ./x.jpg s3://$BUCKET/safe/x.jpg --profile dyf-dev
  aws ec2 terminate-instances --instance-ids $IID --dry-run --profile dyf-dev
  aws iam list-roles --profile dyf-dev
  ```
- **Expected result:** The deploy-bucket listing and `send-command` succeed. Both `s3 cp` calls fail (`403 Forbidden` on HeadObject / `AccessDenied` on PutObject). `terminate-instances` → `UnauthorizedOperation`. `iam list-roles` → `AccessDenied ... with an explicit deny`.
- **Actual result:**

  **PASS (policy level).** IAM Policy Simulator _(source: `docs/evidence/iam-simulator.txt`, run 2026-12-06)_:

  | Action | Resource | Decision |
  |---|---|---|
  | `s3:GetObject` | `dyf-app-339713022428/originals/u/x.jpg` | **explicitDeny** (`DevelopersNeverSeeUserPhotos`) |
  | `ec2:TerminateInstances` | `instance/i-0d3094f6063c8b18f` | **explicitDeny** (`NoDestructiveOps`) |

  Releases r1 → r3 were shipped through the private deploy bucket and SSM Run Command, the deploy path this role is scoped to.

- **Screenshot:** `docs/images/test-08.png` <!-- shot:test-08 -->
- **Security explanation:** `DevelopersNeverSeeUserPhotos` and `NoDestructiveOps` are explicit denies. `ssm:SendCommand` is allowed only for instances tagged `Project=doxx-yourself-first` and only with the `AWS-RunShellScript` document. Developers get the minimum needed to operate the service. Production user data stays out of their reach.

---

## Group C — Application access control

### T09 API rejects missing, malformed and forged tokens (401)

- **Objective:** Show that the API authenticates every protected request with a valid Cognito ID token.
- **Procedure:**
  ```bash
  curl -s -i "$APP/api/health" | sed -n '1p;$p'                                    # public: 200
  curl -s -i "$APP/api/scans" | sed -n '1p;$p'                                     # no token
  curl -s -i "$APP/api/scans" -H "Authorization: Bearer abc.def.ghi" | sed -n '1p;$p'   # forged
  T=${TOKEN_A%.*}.AAAA; curl -s -i "$APP/api/scans" -H "Authorization: Bearer $T" | sed -n '1p;$p'  # bad signature
  curl -s -i "$APP/api/scans" -H "Authorization: Bearer $TOKEN_A" | sed -n '1p'      # control: 200
  ```
- **Expected result:** `/api/health` → `200 {"ok":true,"service":"dyf-api"}`. No token → `401 {"error":"Missing or malformed Authorization header"}`. Forged or bad signature → `401 {"error":"Invalid or expired token"}`. Valid token → `200`.
- **Actual result:**

  **PASS.** Live through CloudFront (2026-12-06):

  ```text
  GET /api/health                                   -> 200 {"ok":true,"service":"dyf-api"}
  GET /api/scans            (no Authorization)      -> 401 {"error":"Missing or malformed Authorization header"}
  GET /api/admin/stats      (forged, unsigned JWT)  -> 401 (rejected before any authorization check)
  ```

  The valid-token control call is covered by the backend test suite (61/61 passing when written; 90/90 now, see Round 4) and the end-to-end UI run.

- **Screenshot:** `docs/images/test-09.png` <!-- shot:test-09 -->
- **Security explanation:** `aws-jwt-verify` checks the RS256 signature against the user pool's JWKS, plus the issuer, audience (`dyf-web` client), `token_use=id` and expiry. Tokens cannot be forged without Cognito's private key, and expired tokens (60 min) are refused.

### T10 ★ A normal user cannot access the admin endpoint (403)

- **Objective:** Show role-based access control: only members of the Cognito group `ADMIN` can open the Command Center.
- **Procedure:**
  1. UI: sign in as `user-a` and browse to `https://d1pzzz1nzvwafv.cloudfront.net/#/admin`. The page shows **HTTP 403 · ACCESS DENIED · insufficient clearance** (see `images/ui-access-denied.png`).
  2. CLI:
     ```bash
     curl -s -i "$APP/api/me" -H "Authorization: Bearer $TOKEN_A" | tail -1      # "isAdmin":false
     curl -s -i "$APP/api/admin/stats" -H "Authorization: Bearer $TOKEN_A" | sed -n '1p;$p'
     curl -s -i "$APP/api/admin/stats" -H "Authorization: Bearer $TOKEN_ADMIN" | sed -n '1p'
     ```
- **Expected result:** `user-a` → `HTTP/2 403` with `{"error":"Insufficient clearance: ADMIN group required"}`. Admin → `HTTP/2 200` with aggregate statistics only (no e-mails, images or coordinates).
- **Actual result:**

  ACTUAL: _to be filled from verification run_ (live screenshot after real user sign-up). Meanwhile: enforced in `middleware/auth.js` (`requireAdmin`) and covered by backend unit tests (61/61 passing when written; 90/90 now, see Round 4); the UI state is shown in `images/ui-access-denied.png`.

- **Screenshot:** `docs/images/test-10.png` <!-- shot:test-10 -->
- **Security explanation:** Authorization is enforced **server-side** from the `cognito:groups` claim of a verified token. A user cannot add the claim without invalidating the signature, so hiding the UI link is only a convenience. Even admins receive only aggregates (data minimisation).

### T11 Users cannot access other users' scans (object-level authorization)

- **Objective:** Show protection against insecure direct object references (IDOR / BOLA).
- **Procedure:**
  ```bash
  # scanId belonging to user-a, requested with user-b's token
  curl -s -i "$APP/api/scans/<scanId-of-A>" -H "Authorization: Bearer $TOKEN_B" | sed -n '1p;$p'
  curl -s -i -X POST "$APP/api/scans/<scanId-of-A>/share" -H "Authorization: Bearer $TOKEN_B" | sed -n '1p;$p'
  curl -s -i -X DELETE "$APP/api/scans/<scanId-of-A>/original" -H "Authorization: Bearer $TOKEN_B" | sed -n '1p;$p'
  curl -s -i "$APP/api/scans/../../admin" -H "Authorization: Bearer $TOKEN_B" | sed -n '1p'
  curl -s -i "$APP/api/scans/not-a-uuid" -H "Authorization: Bearer $TOKEN_B" | sed -n '1p;$p'
  ```
- **Expected result:** The three cross-user calls → `404 {"error":"Scan not found"}` and user A's original is still present. Malformed IDs → `400 {"error":"Invalid scanId"}` or `404`.
- **Actual result:**

  ACTUAL: _to be filled from verification run_ (live run after real user sign-up, which needs two test accounts). Meanwhile: every DynamoDB key and S3 key is built from the **`sub` of the verified token**, never from client input, and this is covered by backend unit tests (61/61 passing when written; 90/90 now, see Round 4).

- **Screenshot:** `docs/images/test-11.png` <!-- shot:test-11 -->
- **Security explanation:** The DynamoDB key is `(userId = verified sub, scanId)` and S3 keys are `…/{sub}/{scanId}`, so a request can only ever address the caller's own items. The API returns 404 rather than 403, which does not even confirm that the other user's scan exists.

---

## Group D — Network and host security

### T12 The EC2 instance cannot be reached directly (security group)

- **Objective:** Show that CloudFront is the only way in: HTTP to the instance's public IP and SSH both fail.
- **Procedure:**
  ```bash
  EIP=$(aws ec2 describe-instances --instance-ids $IID --profile dyf-admin \
        --query 'Reservations[0].Instances[0].PublicIpAddress' --output text)
  curl -m 10 -v "http://$EIP/"            # bypass CloudFront
  nc -vz -w 10 "$EIP" 22                   # SSH
  aws ec2 describe-security-groups --group-ids sg-0594a64a6c0aaea53 --profile dyf-admin \
      --query 'SecurityGroups[0].[IpPermissions,IpPermissionsEgress]'
  ```
- **Expected result:** `curl: (28) Connection timed out after 10001 milliseconds`; `nc: connect ... timed out`. The SG shows one inbound rule (TCP 80 from `pl-3b927c52`), no port 22, and one outbound rule (TCP 443, IPv4).
- **Actual result:**

  **PASS.** From outside AWS _(source: `docs/evidence/outside-tests.txt`, run 2026-12-06)_:

  ```text
  $ curl -m 8 http://18.206.86.143/
  HTTP 000
  curl exit code: 28 (timed out: packets dropped by the Security Group)
  ```

  Security group read back after round-2 hardening: one inbound rule, TCP 80 from `pl-3b927c52` ("CloudFront origin-facing only"); one outbound rule, TCP 443 to `0.0.0.0/0` (IPv4 only; the default IPv6 `::/0` allow-all rule was revoked); no port 22; no key pair on the instance.

- **Screenshot:** `docs/images/test-12.png` <!-- shot:test-12 -->
- **Security explanation:** Security groups drop traffic that no rule allows, so the client sees a timeout rather than a refusal and learns nothing about the host. Only CloudFront edge IPs (the AWS-managed prefix list) can open port 80, and there is no SSH surface at all because administration uses SSM Session Manager.

### T13 Nginx rejects requests without the CloudFront origin secret (403)

- **Objective:** Show defense in depth against traffic from *other* CloudFront distributions, which the prefix list alone would still allow.
- **Procedure:** In an SSM session on the instance:
  ```bash
  curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1/api/health
  curl -s -o /dev/null -w '%{http_code}\n' -H 'X-Origin-Verify: guess' http://127.0.0.1/api/health
  S=$(aws ssm get-parameter --name /dyf/origin-secret --with-decryption --query Parameter.Value --output text)
  curl -s -o /dev/null -w '%{http_code}\n' -H "X-Origin-Verify: $S" http://127.0.0.1/api/health; unset S
  ```
- **Expected result:** `403`, `403`, then `200`.
- **Actual result:**

  **PASS.** _(source: `docs/evidence/verification-round2.txt`, run 2026-12-06)_, run on the instance against `127.0.0.1`:

  ```text
  no header                -> HTTP 403
  wrong header             -> HTTP 403
  through CloudFront (which injects the secret): /api/health -> 200 {"ok":true,"service":"dyf-api"}
  ```

- **Screenshot:** `docs/images/test-13.png` <!-- shot:test-13 -->
- **Security explanation:** Only distribution `E2HNMFFUY6RYSR` injects the secret header, whose value is stored as an SSM SecureString. A request routed through someone else's CloudFront distribution passes the security group but is rejected by Nginx.

### T14 IMDSv1 is disabled (SSRF protection for instance credentials)

- **Objective:** Show that the instance metadata service requires session tokens (IMDSv2), which blocks the classic SSRF credential-theft path.
- **Procedure:** In an SSM session on the instance:
  ```bash
  curl -s -o /dev/null -w 'IMDSv1: %{http_code}\n' http://169.254.169.254/latest/meta-data/iam/security-credentials/
  TOK=$(curl -s -X PUT http://169.254.169.254/latest/api/token -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')
  curl -s -H "X-aws-ec2-metadata-token: $TOK" http://169.254.169.254/latest/meta-data/iam/security-credentials/; echo
  aws ec2 describe-instances --instance-ids $IID --profile dyf-admin --query 'Reservations[0].Instances[0].MetadataOptions'
  ```
- **Expected result:** `IMDSv1: 401`. The IMDSv2 call returns the role name `dyf-ec2-app-role`. `MetadataOptions` shows `HttpTokens: required`, `HttpPutResponseHopLimit: 1`.
- **Actual result:**

  **PASS.** On the instance through SSM Run Command _(source: `docs/evidence/inside-ec2-tests.txt`, run 2026-12-06)_:

  ```text
  $ curl http://169.254.169.254/latest/meta-data/iam/security-credentials/
  HTTP 401
  ```

  `MetadataOptions`: `HttpTokens: required`, `HttpPutResponseHopLimit: 1`, `HttpEndpoint: enabled`.

- **Screenshot:** `docs/images/test-14.png` <!-- shot:test-14 -->
- **Security explanation:** An SSRF bug can usually make only simple GET requests. IMDSv2 needs a PUT with a custom header to obtain a token, and hop limit 1 stops the token from leaving the host (for example through containers or proxies). The role's temporary credentials therefore cannot be stolen this way.

### T15 HTTPS is enforced and security headers are present

- **Objective:** Show transport security and browser-side hardening at the edge.
- **Procedure:**
  ```bash
  curl -s -I "http://d1pzzz1nzvwafv.cloudfront.net/" | sed -n '1p;/^location/Ip'
  curl -s -I "$APP/" | grep -Ei '^(HTTP|strict-transport|content-security|x-frame|x-content-type|referrer-policy|permissions-policy|server:)'
  ```
  Optionally scan `$APP` with Mozilla Observatory or securityheaders.com.
- **Expected result:** `HTTP/1.1 301 Moved Permanently` with `Location: https://d1pzzz1nzvwafv.cloudfront.net/`. The HTTPS response contains `strict-transport-security: max-age=31536000; includeSubDomains`, the CSP, `x-frame-options: DENY`, `x-content-type-options: nosniff`, `referrer-policy: strict-origin-when-cross-origin`, `permissions-policy: camera=(), microphone=(), geolocation=(), payment=()`, and **no** origin `server: nginx` header (CloudFront's own `server: CloudFront` is expected).
- **Actual result:**

  **PASS.** Live checks (2026-12-06):

  ```text
  http://d1pzzz1nzvwafv.cloudfront.net/   -> 301 Moved Permanently, Location: https://d1pzzz1nzvwafv.cloudfront.net/
  https://.../api/health                  -> 200 {"ok":true,"service":"dyf-api"}
  strict-transport-security: max-age=31536000; includeSubDomains
  content-security-policy:   default-src 'self'; script-src 'self'; ... frame-ancestors 'none'; object-src 'none'; ...
  x-frame-options:           DENY
  x-content-type-options:    nosniff
  referrer-policy:           strict-origin-when-cross-origin
  permissions-policy:        camera=(), microphone=(), geolocation=(), payment=()
  server:                    CloudFront          # origin "nginx" header is not exposed
  ```

- **Screenshot:** `docs/images/test-15.png` <!-- shot:test-15 -->
- **Security explanation:** The redirect and HSTS keep browsers on HTTPS. The CSP blocks injected scripts and limits network connections to Cognito and the app bucket. `X-Frame-Options`/`frame-ancestors` prevent clickjacking. Removing `Server` and `server_tokens off` hide software versions from attackers.

---

## Verification run and fixes

The live verification on 2026-12-06 did more than confirm controls. It found **two privacy defects** (F1, F2), an implementation issue (F3) and **two infrastructure hardening gaps** (F4, F5). All were fixed, covered by regression tests and redeployed (releases **r1 → r3**, each shipped through the private deploy bucket and SSM Run Command, no SSH). Backend test suite after the fixes: **61 / 61 passing**.

| # | Finding during verification | Root cause | Fix | Regression protection |
|---|---|---|---|---|
| F1 | The Bedrock "Attacker's View" free text could echo sensitive strings **unmasked** (booking reference/PNR, passenger name, flight number), even though the prompt asks for masking | Prompt instructions alone do not guarantee output; LLM output is untrusted input | Server-side **scrubbing** of all model text (headline, inferences, advice, extra findings) with masking regexes for PNR-like codes, names in `SURNAME/GIVEN` form, flight numbers, e-mails, phone numbers and coordinates, *after* JSON validation | Unit tests with model output that contains raw identifiers |
| F2 | The safe copy left `NAME: ELHADAD/MOHAMED` and the house number `No. 27` **readable**; only text matching a sensitive rule was blurred | Classifier miss: no rule for names or house numbers, and the blur policy only blurred text classified as sensitive | (a) New **name** and **house-number** classifiers. (b) **Privacy-first blur policy:** the safe copy now blurs **all readable text** detected by OCR, plus faces and every finding of severity MEDIUM or higher, so a classifier miss can no longer leak into a shared image | Regression tests on the synthetic boarding-pass image; pipeline output verified (`images/pipeline-safe-output.jpg`) |
| F3 | With least privilege (no `s3:ListBucket` on the app bucket), S3 returns **403 instead of 404** for a missing key, which the API had treated as an error | S3 hides object existence from callers that cannot list the bucket | The API treats 403 on `HeadObject` of an expected key as "not found / expired" | Unit test |
| F4 | The default IPv6 allow-all egress rule (`::/0`, all protocols) was still on `dyf-web-sg` | Creating an SG adds default allow-all egress for IPv4 and IPv6; only the IPv4 rule had been revoked | Revoked; egress is now TCP 443 over IPv4 only | T12 read-back |
| F5 | `AmazonSSMManagedInstanceCore` lets the instance read **any** SSM parameter in the account | Broad AWS managed policy | Explicit deny `OnlyOwnParameters` on `ssm:GetParameter*` for everything outside `/dyf/*` | Live test in T05 (foreign parameter → explicit deny) |

F1 and F2 show why the design uses **defense in depth for AI output**: the prompt, the IAM deny on face identification, server-side validation and scrubbing, and a conservative blur policy each cover failures of the others.

## Round 4: new endpoints (releases r8 to r14)

Releases r8 to r14 added `POST /api/scans/:scanId/ask`, `POST /api/scans/:scanId/rescan` and the `context` field on `POST /api/uploads`. The backend suite now has **90 tests, all passing** (`cd backend && npm test`; it was 61 after the first verification round). These are **automated regression tests that run offline against an injected store and model client**. They are not live tests: this round has no new live screenshots, and ask and re-check were not exercised against live Bedrock from an authenticated browser session. The checks of the demo (mock) UI behind the screenshots in chapter 4 are not security evidence.

| Control | Endpoint | Automated test (file: test name) | What it asserts |
|---|---|---|---|
| Input validation | `POST /api/uploads` | `context-ask.test.js`: *uploads: context validated and passed to the store; null/omitted allowed* | Only `public`, `work`, `friends`, `market`, null or omitted are accepted; any other value returns 400 |
| Object-level ownership | `ask` | `context-ask.test.js`: *ask: 409 when not analyzed, 404 for other users scans, 400 for bad question* | A scan of another user returns 404 (the key is built from the verified `sub`) |
| Object-level ownership | `rescan` | `rescan.test.js`: *rescan: 409 without a safe copy or when not analyzed; 404 for another users scan* | A foreign `scanId` returns 404 |
| Ownership of `previous` | `GET /api/scans/:id` | `rescan.test.js`: *GET resolves previous for the owner, null when the previous scan is gone* | `previous` is resolved only through the caller's own key and is `null` when the earlier scan is gone |
| Validation (question 3 to 300 chars) | `ask` | `context-ask.test.js`: *ask: 409 when not analyzed, ... 400 for bad question* | Too short, too long or non-string questions return 400 |
| State check (409) | `ask`, `rescan` | same two tests | `ask` needs `ANALYZED`; `rescan` needs `ANALYZED` and an available safe copy |
| Per-case cap (429) | `ask` | `context-ask.test.js`: *ask: 9th question gets 429 and model is not called* | After 8 questions the 9th returns 429 **and Bedrock is not called** |
| Failure handling (502) | `ask` | `context-ask.test.js`: *ask: Bedrock failure => generic 502 and nothing persisted* | Generic message, no internal detail, nothing stored in `qa` |
| Persistence and counting | `ask` | `context-ask.test.js`: *ask: happy path persists qa and counts down remaining* | Answer stored in `qa`; `remaining` decreases |
| Output scrubbing and minimal input | `ask` | `context-ask.test.js`: *askAnalyst: text-only, maxTokens 500, no temperature, answer scrubbed, case data masked/coarse* | No image is sent; `maxTokens` 500; answer masked even if the model echoes sensitive strings; GPS coarse |
| Audience handling | `uploads`, Bedrock prompt | `context-ask.test.js`: *prompt: audience line only with a valid context...*, *contextNote: scrubbed, capped at 160...*, *runBedrock sends the audience line to the model* | Audience line only for a valid context; the context note is scrubbed and capped |
| Re-check behaviour | `rescan` | `rescan.test.js`: *rescan: creates a linked scan, inherits context, passes the safe bytes*; *toScan/toSummary only add previous fields when linked* | New scan has `previousScanId`, inherits `context`, and is built from the safe bytes |
| Single model, no fallback chain | pipeline | `v2.test.js`: *runBedrock labels the model and has NO model fallback: on failure it is labelled Heuristic* | Failure produces a labelled heuristic result |
| Model never sees the original | pipeline | `v2.test.js`: *pipeline: Comprehend + Textract contribute; the model receives the BLURRED image, never the original* | The model input is the blurred copy |

Not covered by this round: the 10/min/IP shared limiter on the new routes (it is the same limiter object as for upload and analyze, which is configured in `app.js`), and IAM behaviour of the re-check copy (it uses the existing `s3:GetObject` on `safe/*` and `s3:PutObject` on `originals/*` statements; no IAM change was made and the explicit denies are unchanged).

## Summary

| ID | Group | Control tested | Expected outcome | Result |
|---|---|---|---|---|
| T01 ★ | S3 | Private bucket, Block Public Access | 403 AccessDenied | **PASS** |
| T02 | S3 | TLS-only bucket policy | AccessDenied over HTTP | **PASS** |
| T03 | S3 | Presigned POST conditions (size, type, key, expiry) | EntityTooLarge / Policy Condition failed / Policy expired | **PASS** |
| T04 | S3 | Share-link scope and expiry, metadata stripped | SignatureDoesNotMatch / Request has expired | **PASS** |
| T05 ★ | IAM | App role explicit-deny guardrails | AccessDenied (explicit deny) | **PASS** |
| T06 | IAM | No face identification | AccessDeniedException (explicit deny) | **PASS** (simulator) |
| T07 | IAM | Auditor read-only | UnauthorizedOperation / 403 | **PASS** (simulator) |
| T08 | IAM | Developer cannot see photos or destroy | 403 / UnauthorizedOperation / explicit deny | **PASS** (simulator) |
| T09 | App | JWT authentication | 401 | **PASS** |
| T10 ★ | App | RBAC on `/api/admin/stats` | 403 for user, 200 for admin | _pending live screenshot_ (unit-tested) |
| T11 | App | Object-level authorization | 404 | _pending live run_ (unit-tested) |
| T12 | Network | SG: CloudFront prefix list only, no SSH | Timeout | **PASS** |
| T13 | Network | Origin secret header | 403 / 200 | **PASS** |
| T14 | Host | IMDSv2 required | 401 | **PASS** |
| T15 | Edge | HTTPS redirect + security headers | 301 + headers present | **PASS** |
