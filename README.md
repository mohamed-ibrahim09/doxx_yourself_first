# 🕵️ Doxx Yourself First: See What a Stalker Sees Before You Post

![CI](https://github.com/mohamed-ibrahim09/doxx-yourself-first/actions/workflows/ci.yml/badge.svg)
![License](https://img.shields.io/badge/License-MIT-green?style=flat-square)
![AWS](https://img.shields.io/badge/AWS-us--east--1-FF9900?style=flat-square&logo=amazonaws&logoColor=white)
![EC2](https://img.shields.io/badge/Amazon-EC2-FF9900?style=flat-square&logo=amazonec2&logoColor=white)
![S3](https://img.shields.io/badge/Amazon-S3-569A31?style=flat-square&logo=amazons3&logoColor=white)
![Cognito](https://img.shields.io/badge/Amazon-Cognito-DD344C?style=flat-square&logo=amazonaws)
![Rekognition](https://img.shields.io/badge/Amazon-Rekognition-8C4FFF?style=flat-square&logo=amazonaws)
![Bedrock](https://img.shields.io/badge/Amazon-Bedrock-232F3E?style=flat-square&logo=amazonaws)
![Node](https://img.shields.io/badge/Node.js-22-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![React](https://img.shields.io/badge/React-TypeScript-61DAFB?style=flat-square&logo=react&logoColor=black)

> **💡 Key Takeaway:** Upload a photo and the app does what an attacker would do: it reads the hidden GPS, the plate, the street sign, the boarding pass. It scores the exposure from 0 to 100, then hands back a **safe copy** with every sensitive region blurred and **all metadata removed**. The model explains the risk, it never identifies a face.

![Demo walkthrough](assets/demo.gif)

*A walkthrough built from real screenshots of the live app: the risk verdict, the findings, the analyst Q&A and the before/after safe copy.*

**Jump to:** [Overview](#-project-overview) · [How it works](#%EF%B8%8F-how-it-works) · [Key features](#-key-features) · [Security](#%EF%B8%8F-security-design) · [Proof it works](#-proof-it-works) · [Deploy it](#%EF%B8%8F-deploy-it-yourself) · [Tech stack](#%EF%B8%8F-tech-stack) · [Documentation](#-documentation) · [Cost](#-what-it-costs) · [Limitations](#-limitations-and-next-steps)

---

## 📸 Project Overview

Most people do not realise how much one photo gives away. Phone cameras write the **GPS position** into every JPEG. The background shows a plate, a house number, a shop sign. A laptop screen shows a chat. None of it looks dangerous alone, but together it is enough to find someone.

**Doxx Yourself First** (DYF) runs that attacker's reconnaissance on *your own* photo **before** you publish it. It was built for the **Network & Cloud Security** course (Faculty of Artificial Intelligence, Menofia University) and deployed on AWS with EC2, S3, IAM and several AI services, with security controls that are tested and documented rather than just described.

![Case file: a risk score of 100, the analyst brief and the detected regions drawn on the photo](assets/app-verdict.png)

*A real scan of a test street photo. The left shows what the detectors found and where. The right is the verdict: risk 100, one critical and six high findings, summarised by Claude Haiku 5.5.*

- **Live demo:** https://d1pzzz1nzvwafv.cloudfront.net *(available during evaluation; deleted afterwards)*
- **Team:** Mohamed Ibrahim Elhadad, Mohamed Mahmoud Elfiky, Omar Abdelhamid Aboafsa, Malak Ahmed Awad, Menna Nour Eldemerdash, Gehad Montaser Hamoda
- **Supervisor:** Prof. Youssif Ekramy
- **Proposal:** [`docs/PROPOSAL.pdf`](docs/PROPOSAL.pdf) · **Full report:** [`docs/REPORT.pdf`](docs/REPORT.pdf)

---

## 🏗️ How It Works

```text
Browser (React SPA, Cognito sign-in)
   │  HTTPS
   ▼
CloudFront ──(secret header, prefix-list only)──▶ Nginx ──▶ Node.js API on EC2 (no SSH, IMDSv2)
   │                                                            │
   │  presigned POST (≤10 MB, 60 s)                             │ 1. EXIF       GPS, device, time
   ▼                                                            │ 2. Rekognition text, objects, faces
S3 private bucket  originals/ (1 day) · safe/ (7 days)  ◀───────┤ 3. Textract + Comprehend  documents, PII
                                                                │ 4. Bedrock    "Attacker's View" JSON
DynamoDB  one row per scan, keyed by Cognito sub  ◀─────────────┘ 5. Blur + re-encode  safe copy, zero metadata
```

1. The browser uploads straight to a private S3 bucket with a short-lived presigned POST, so the photo never passes through the web server.
2. The API reads the metadata, then runs the image through Rekognition, Textract and Comprehend. Rules turn the raw detections into findings (travel, identity, vehicle, contact, place, screen, face).
3. Claude Haiku 5.5 on Bedrock looks at the masked findings and writes the **Attacker's View**: a score, a headline and the inferences with their evidence.
4. Every sensitive region is blurred and the image is re-encoded with no EXIF, XMP or ICC data. The safe copy can be downloaded or shared through a link that expires after 10 minutes.

The full diagrams (network, IAM, data flow) are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## 🔑 Key Features

### 🔎 Finds what an attacker would find
![Findings list: GPS coordinates in the file, licence plate text, house number, postal address, road sign](assets/app-findings.png)

Each finding has a category, a severity and a real value, with an optional *Hide sensitive values* toggle for screen sharing. Metadata forensics catches GPS that no one can see in the picture itself.

### 🧠 The model advises, it never identifies
Bedrock receives the already-blurred copy plus the masked findings, never the raw sensitive pixels, and writes the explanation. It also reads text that classic OCR misses, such as Arabic signage. Faces are detected only so they can be blurred. Face search, celebrity recognition and face indexing are blocked by an **explicit IAM deny**, so even a bug cannot enable them.

### 🧼 A safe copy you can actually post
![Before and after: boarding pass, plate, sign and phone screen blurred in the safe copy](assets/before-after.png)

*Output of the real pipeline on a test image: the boarding pass, plate, street sign and phone screen are blurred, and the file carries no metadata.*

### 💬 Ask the analyst
![Ask the analyst: a terminal-style Q&A answered from the masked case data](assets/app-analyst.png)

Up to 8 follow-up questions per case, answered from the masked case data only (the image is never sent). A *Fix it* checklist and a *Re-check the safe copy* scan show the score dropping after cleanup.

### 🔐 Private by default
Share links expire after 10 minutes and expose the safe copy only. **Burn original** deletes the uploaded photo immediately, and originals auto-expire after 24 hours anyway. Scan history is per user, and the admin Command Center shows aggregate statistics only, never photos, e-mails or coordinates.

---

## 🛡️ Security Design

| Area | Controls |
|---|---|
| **Network** | CloudFront is the only entry point (HTTPS, HSTS, strict CSP). The security group allows TCP 80 from the CloudFront origin-facing prefix list only, **no port 22**, egress TCP 443 only. Nginx returns 403 without the secret `X-Origin-Verify` header |
| **Compute** | IMDSv2 required (hop limit 1), no key pair (SSM Session Manager only), encrypted gp3, sandboxed systemd service as an unprivileged user |
| **Storage** | S3 Block Public Access (all four), ACLs disabled, SSE-S3, TLS-only bucket policy, lifecycle expiry. Uploads go through presigned POST with a size limit, fixed content type and 60 s expiry |
| **IAM** | Resource-scoped least privilege for the instance role plus an **explicit-deny guardrail** (no bucket policy or ACL changes, no deletes, no `iam:*`, no face identification). Separate **developer** (deploy only, never sees photos) and **auditor** (read-only) roles. Humans use IAM Identity Center, **no access keys** |
| **Application** | Cognito JWT verified on every API call (401), RBAC on `/api/admin/*` (403), ownership enforced by `sub`-derived keys (404), rate limiting, input validation, no stack traces |
| **Secrets** | Runtime config and the origin secret live in SSM Parameter Store (SecureString). A secret scan of the repository finds no real secrets |

---

## 📷 Proof It Works

The three tests the course requires, plus the controls behind them, captured from the real account.

### Test 1: S3 access control
Opening an object URL from the private bucket without credentials returns `AccessDenied`. Block Public Access is on and the bucket policy denies non-TLS requests.

![S3 permissions: Block all public access is On and the bucket policy denies insecure transport](assets/aws-s3-block-public-access.png)

### Test 2: IAM authorization
The application role holds only the S3, DynamoDB, Rekognition, Textract, Comprehend, Bedrock and SSM actions it needs, each on named resources. The IAM Policy Simulator shows `iam:CreateUser` as **Denied** for this role.

![The dyf-ec2-app-role with its customer inline least-privilege policy](assets/aws-iam-role.png)

![Inline policy: PutObject only on originals/*, via presigned upload](assets/aws-iam-least-privilege-policy.png)

### Test 3: Application access control
A call to the API without a signed-in user is rejected before any data is touched.

![Unauthenticated API call returns Missing or malformed Authorization header](assets/test3-unauthorized-api.png)

### The network boundary
The instance has no public SSH. Inbound TCP 80 is allowed from the CloudFront prefix list only, and outbound is TCP 443 only.

![EC2 security group: inbound TCP 80 from the CloudFront prefix list, outbound TCP 443](assets/aws-ec2-security-group.png)

All **15 security tests** (objective, procedure, expected and actual result, evidence) are written up in [`docs/SECURITY_TESTS.md`](docs/SECURITY_TESTS.md). The backend also has **104 automated tests** that run in CI.

---

## 🛠️ Deploy It Yourself

The complete step-by-step runbook, including verification and **teardown**, is in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). The short version:

```bash
# 1. Backend: install and test
cd backend && npm ci && npm test

# 2. Frontend: build (config is loaded at runtime from /config.json, see config.example.json)
cd ../frontend && npm ci && npm run build

# 3. Package a release and deploy it through SSM Run Command (no SSH)
#    infra/deploy-on-instance.sh unpacks backend.tgz + frontend.tgz and restarts the service

# 4. Clean up when you are done
#    docs/DEPLOYMENT.md -> "16. TEARDOWN"
```

To try the UI without AWS: `cd frontend && npm run dev:mock` serves the app with mocked responses.

---

### Switch it off and on (CloudFormation)

The whole environment is a single stack. `infra/cloudformation/down.sh` removes it, `infra/cloudformation/up.sh` recreates it and redeploys the saved release. See [docs/CLOUDFORMATION.md](docs/CLOUDFORMATION.md).

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React + TypeScript (Vite), AWS Amplify v6 Authenticator, English and Arabic (RTL), runtime config |
| Backend | Node.js 22, Express, Helmet, express-rate-limit, aws-jwt-verify, AWS SDK v3, exifr, sharp |
| AI | Amazon Rekognition, Amazon Textract, Amazon Comprehend, Amazon Bedrock (Claude Haiku 5.5) |
| AWS | EC2 (Amazon Linux 2023), CloudFront, S3, DynamoDB, Cognito, IAM, Systems Manager, IAM Identity Center |
| Web server | Nginx (reverse proxy, origin-secret check, rate limiting) |

---

## 📚 Documentation

| Document | Purpose |
|---|---|
| [Proposal (PDF)](docs/PROPOSAL.pdf) · [Markdown](docs/PROPOSAL.md) | Problem, objectives, features, AWS services, roles, success criteria |
| [Architecture](docs/ARCHITECTURE.md) | Components, network, IAM policies, data flow, AI pipeline, trade-offs |
| [Security tests](docs/SECURITY_TESTS.md) | S3, IAM, application and network tests with evidence |
| [Deployment](docs/DEPLOYMENT.md) | Build, SSM deployment, verification, teardown |
| [Demo script](docs/DEMO_SCRIPT.md) | The demo video walkthrough |
| [Report (PDF)](docs/REPORT.pdf) | All of the above in one document |
| [API contract](CONTRACT.md) | Endpoints, types and the S3 layout |

---

## 📁 Repository Structure

```text
.
├── backend/        Node.js API: routes, auth, S3/DynamoDB access, the scan pipeline
│   └── src/pipeline/   exif → rekognition → classify → bedrock → blur
├── frontend/       React SPA: landing, scan, case file, history, admin
├── infra/          EC2 bootstrap, Nginx template, systemd unit, SSM deploy script
├── docs/           proposal, architecture, security tests, runbook, report
│   ├── iam/ config/    the policy and configuration JSON used by the runbook
│   └── evidence/       raw output of the security tests
├── assets/         screenshots used in this README
└── testdata/       sample image for end-to-end testing
```

---

## 💰 What It Costs

A one-hour demo costs about **USD 0.30**: EC2 t3.small plus the public IPv4 address, and Rekognition, Textract, Comprehend and Bedrock per scan. CloudFront, Cognito, DynamoDB and S3 stay within the free tier at demo volume. All resources are deleted after evaluation.

---

## 🔭 Limitations and Next Steps

- **Scan records are kept.** Originals expire after 1 day and safe copies after 7, but the scan record has no TTL and no delete button yet. The UI says so plainly.
- **Heuristics have edges.** Rules can mislabel things (a flat number can look like a plate). The re-check shows the score change, but it is not a guarantee that a photo is safe.
- **Single region, single instance.** Built for a course demo, not for scale. A production version would add an Auto Scaling group behind a load balancer.
- **Privacy note.** The tool exists to protect the photo's owner. Only analyse photos you own or have permission to process.

---

## 🏁 Final Result

- ✅ Photo in, 0 to 100 risk score and an evidence-based explanation out
- ✅ Safe copy with every sensitive region blurred and zero metadata
- ✅ Private S3, least-privilege IAM, no SSH, origin locked to CloudFront
- ✅ S3, IAM and application access-control tests documented with live evidence
- ✅ 15 documented security tests and 104 automated backend tests

---

Built by the team above for *Network & Cloud Security*, Faculty of Artificial Intelligence, Menofia University, 2026. Released under the [MIT License](LICENSE).
