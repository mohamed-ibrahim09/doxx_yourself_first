# Doxx Yourself First

**See what a stalker sees before you post.**

Doxx Yourself First scans a photo *before* you share it. It shows what an attacker could infer from it (OSINT exposure): GPS coordinates hidden in EXIF, boarding passes, licence plates, street signs, screens, contact details and faces. It then produces a **safe copy** with every sensitive region blurred and **all metadata removed**.

Built on AWS for the *Network & Cloud Security* course by **Mohamed Elhadad** (Faculty of Artificial Intelligence, Menofia University).

- **Live demo:** https://d1pzzz1nzvwafv.cloudfront.net *(available during evaluation; deleted afterwards)*
- **Report:** [`docs/REPORT.pdf`](docs/REPORT.pdf)

![Doxx Yourself First — AWS architecture](docs/images/architecture.png)

## Features

- **Metadata forensics:** reads EXIF GPS, device model and capture time, and flags location leaks.
- **Visual OSINT detection:** Amazon Rekognition finds text, objects and faces. Rules classify them as TRAVEL, IDENTITY, VEHICLE, CONTACT, PLACE, SCREEN or FACE, and sensitive values are masked.
- **Attacker's View:** Amazon Bedrock (Nova 2 Lite) writes a 0–100 risk score, a headline, evidence-backed inferences and advice. It also reads text OCR misses, such as Arabic signs. A heuristic fallback covers Bedrock failures.
- **Safe copy:** sensitive regions are pixelated and blurred, and the image is re-encoded with zero metadata.
- **Private sharing:** share links expire after 10 minutes and expose the safe copy only. A "burn" button deletes the original; originals also auto-expire after 24 h.
- **Accounts and roles:** Cognito sign-up/sign-in with optional TOTP MFA. Scan history is per user. The admin Command Center (group `ADMIN`) shows aggregates only.

## Security highlights

| Area | Controls |
|---|---|
| Network | CloudFront is the only entry point (HTTPS, HSTS, strict CSP). Security group allows TCP 80 from the CloudFront origin-facing prefix list only, **no port 22**, egress TCP 443 (IPv4) only. Nginx returns 403 without the secret `X-Origin-Verify` header |
| Compute | IMDSv2 required (hop limit 1), no key pair (SSM Session Manager only), encrypted gp3, sandboxed systemd service as unprivileged user `dyf` |
| Storage | S3 Block Public Access (all four), ACLs disabled, SSE-S3, TLS-only bucket policy, lifecycle expiry (1 d / 7 d). Uploads through presigned POST (≤ 10 MB, fixed content type, 60 s) |
| IAM | Instance role with resource-scoped least privilege and an **explicit-deny guardrail** (no bucket policy/ACL/BPA changes, no deletes, no `iam:*`, no face identification, no SSM parameters outside `/dyf/*`). Separate **developer** role (deploy only, never sees photos) and **auditor** role (read-only). Humans use IAM Identity Center; **no access keys** |
| Application | Cognito JWT verification on every API call (401), RBAC on `/api/admin/*` (403), ownership enforced by `sub`-derived keys (404), rate limiting, input validation, no stack traces |
| Secrets | Runtime config and origin secret in SSM Parameter Store (SecureString). Repository secret scan (detect-secrets): no real secrets |

15 security tests, with live verification evidence (13 passed live or in the IAM Policy Simulator; 2 pending a real multi-user run), are documented in [`docs/SECURITY_TESTS.md`](docs/SECURITY_TESTS.md).

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React + TypeScript (Vite), AWS Amplify v6 + `@aws-amplify/ui-react` Authenticator, config loaded at runtime from `/config.json` |
| Backend | Node.js 22, Express, Helmet, express-rate-limit, aws-jwt-verify, AWS SDK v3, exifr, sharp |
| AWS | EC2 (Amazon Linux 2023), CloudFront, S3, DynamoDB, Cognito, Rekognition, Bedrock (Amazon Nova 2 Lite), IAM, Systems Manager (Parameter Store, Session Manager, Run Command), IAM Identity Center |
| Web server | Nginx (reverse proxy, origin-secret check, rate limiting) |

## Repository structure

```
.
├── README.md
├── CONTRACT.md                 API & runtime contract (endpoints, types, S3 layout)
├── backend/                    Node.js API
│   └── src/
│       ├── app.js              routes, rate limits, error handling
│       ├── middleware/auth.js  Cognito JWT verification, ADMIN check
│       ├── scans.js            S3 presigning + DynamoDB access (keyed by sub)
│       └── pipeline/           exif → image → rekognition → classify → bedrock → blur
├── frontend/                   React SPA (Landing, Scan, Dossier, History, Admin)
├── infra/
│   ├── bootstrap-userdata.sh   EC2 first-boot (Nginx, Node 22, service user, sysctl)
│   ├── nginx-dyf.conf.tpl      origin config (secret header, limits)
│   ├── dyf-api.service         sandboxed systemd unit
│   └── deploy-on-instance.sh   release script run through SSM Run Command
├── testdata/                   sample image for end-to-end testing
└── docs/
    ├── PROPOSAL.md             problem, objectives, services, roles, success criteria
    ├── ARCHITECTURE.md         components, network, IAM (full policies), data flow, AI, trade-offs
    ├── SECURITY_TESTS.md       15 tests: objective / procedure / expected / actual / evidence
    ├── DEPLOYMENT.md           reproduction runbook + teardown
    ├── DEMO_SCRIPT.md          5-minute demo video script
    ├── REPORT.pdf              compiled project report
    ├── build_report.py         rebuilds REPORT.pdf from the Markdown + images
    ├── iam/  config/           policy and configuration JSON used by the runbook
    ├── scripts/                diagram generators (architecture, data flow, IAM matrix)
    └── images/                 diagrams, UI screenshots, test evidence (test-XX.png)
```

## Documentation

| Document | Purpose |
|---|---|
| [Proposal](docs/PROPOSAL.md) | Problem statement, objectives, features, services, roles |
| [Architecture](docs/ARCHITECTURE.md) | Design, IAM policies, data flow, AI pipeline, Well-Architected mapping, limitations |
| [Security tests](docs/SECURITY_TESTS.md) | S3, IAM, application and network tests with evidence |
| [Deployment](docs/DEPLOYMENT.md) | Step-by-step build, SSM deployment, verification, **teardown** |
| [Demo script](docs/DEMO_SCRIPT.md) | 5-minute video walkthrough |
| [Report (PDF)](docs/REPORT.pdf) | All of the above in one document |

## Cost

A one-hour demo costs about **USD 0.30** (EC2 t3.small + public IPv4, Rekognition and Bedrock per scan; CloudFront, Cognito, DynamoDB and S3 within the free tier). All resources are deleted after evaluation; see [Teardown](docs/DEPLOYMENT.md#16-teardown-after-grading).

## Privacy note

The tool exists to protect the photo's owner. It **never identifies people**: face recognition, face search and indexing are blocked by an explicit IAM deny. Only analyze photos you own or have permission to process.

---

© 2026 **Mohamed Elhadad** — Network & Cloud Security final project, Faculty of Artificial Intelligence, Menofia University.
