# Project Proposal — Doxx Yourself First

> *See what a stalker sees before you post.*

| | |
|---|---|
| **Project** | Doxx Yourself First (DYF) |
| **Team** | Mohamed Ibrahim Elhadad, Mohamed Mahmoud Elfiky, Omar Abdelhamid Aboafsa, Malak Ahmed Awad, Menna Nour Eldemerdash, Gehad Montaser Hamoda |
| **Supervisor** | Prof. Youssif Ekramy |
| **Institution** | Faculty of Artificial Intelligence, Menofia University |
| **Course** | Network & Cloud Security — Final Project |
| **Platform** | Amazon Web Services, region `us-east-1` |
| **Date** | December 2026 |

## 1. Problem statement

People share photos constantly, and most of them do not see how much a single picture gives away. An attacker doing open-source intelligence (OSINT) on a target does not need to hack anything. Usually the target has already published the information:

- **Embedded metadata.** Phone cameras write EXIF data into every JPEG, including **GPS coordinates**, the device model and the exact capture time. Several messaging and hosting platforms keep this metadata when a file is sent "as a document" or uploaded to a personal site, so one photo taken at home can reveal the home address.
- **Visual content.** Boarding passes reveal names, booking references and travel dates. Car photos show licence plates. Street and shop signs pinpoint a neighbourhood. Laptop and phone screens show chats, e-mails and open tabs. School uniforms and ID badges tie a person to an institution and a daily routine.
- **Aggregation.** Each detail looks harmless alone. Put together, they let someone **dox** the person (publish their identity and location), stalk them or run targeted fraud such as SIM-swap pretexting, fake courier calls or "your relative is at the airport" scams.

**Egypt.** Smartphone and social-media use in Egypt is very high, and photos often go straight from WhatsApp, Facebook and Instagram into public groups. Street signage, shop fronts, car plates and school uniforms appear in everyday photos and are easy to geolocate. Phone-number–based fraud and harassment are documented problems. Most users never see a tool that shows them their exposure *before* they post. Mixed Arabic/Latin signage also limits classic OCR, which is one reason this project uses a multimodal AI model on top of OCR.

## 2. Proposed solution

**Doxx Yourself First** is a secure web application that runs the attacker's reconnaissance on the user's own photo before it is published:

1. The user signs in and fills in a short **case-intake form**: one photo, an optional share-context chip (public, work, friends, marketplace) and an on-device **"Before you scan"** preview that reads the photo's EXIF in the browser, with nothing uploaded yet. Pressing *Start scan* uploads the photo **directly to a private S3 bucket** through a short-lived, size-limited presigned POST. A *keep it on this device* switch skips the upload entirely.
2. The backend on EC2 reads the file's metadata (GPS, device, time). **Amazon Rekognition** detects text, objects and faces, and rule-based classifiers turn these into findings (travel document, ID, plate, contact details, street sign, screen, face).
3. **Amazon Bedrock (Claude Haiku 5.5)** looks at the image and the masked findings and writes the **"Attacker's View"**: a 0–100 risk score, a headline, concrete inferences with evidence, and advice. It also reads text that OCR missed, such as Arabic signage.
4. The system then produces a **safe copy**. Every sensitive region is blurred and the image is re-encoded **without any metadata**. The user can download the safe copy or share it through a link that expires after 10 minutes, and can "burn" the original at any time.
5. The case file offers a **Fix it** checklist, an **Ask the analyst** box for follow-up questions (text-only, at most 8 per case) and **Re-check the safe copy**, a second real scan of the blurred copy that shows the score change (for example 87 to 12). The re-check is not a guarantee of safety.

The app never identifies people. Faces are detected only so they can be blurred. Face search, celebrity recognition and face indexing are **explicitly denied in IAM**.

## 3. Objectives

| # | Objective | Measurable target |
|---|---|---|
| O1 | Detect location leakage from metadata | GPS in EXIF is always reported and always removed from the safe copy |
| O2 | Detect visual OSINT exposures | Text, plates, documents, screens, signs and faces are flagged with bounding boxes |
| O3 | Explain the risk the way an attacker would | Bedrock returns a validated JSON "Attacker's View" for every scan from a single model (Claude Haiku 5.5), calibrated for the chosen audience; a labelled rule-based heuristic is used if Bedrock fails |
| O4 | Produce a privacy-safe copy | All sensitive boxes blurred; output JPEG contains no EXIF/XMP/ICC metadata |
| O5 | Run on a secure AWS architecture | Private S3, least-privilege IAM, no SSH, origin locked to CloudFront, encrypted data at rest and in transit to AWS services |
| O6 | Show security controls through tests | At least 3 documented security tests (S3, IAM, application); this project documents 15, plus 90 automated backend tests |
| O7 | Be honest about data retention | Originals expire after 1 day, safe copies after 7 days, share links after 10 minutes; scan records have no TTL and no delete endpoint yet, which the UI and the report state plainly |

## 4. Features

**User features**

- Email sign-up and sign-in with optional TOTP MFA (Cognito, Amplify Authenticator UI)
- Calm scan page with a case-intake form: photo slot (JPEG/PNG/WebP, max 10 MB, direct to S3), share-context chips (public, work, friends, marketplace) that calibrate the risk for that audience, and an on-device "Before you scan" preview (EXIF read in the browser; nothing uploaded until *Start scan*)
- "Keep it on this device" switch: reads metadata and makes a clean copy in the browser, nothing uploaded
- Case file: verdict card (risk gauge, analyst brief, findings count) and four tabs: **Findings**, **Fix it**, **Location and details**, **Ask the analyst**. Findings show real values with an optional *Hide sensitive values* toggle
- Fix it: terminal-style checklist; ticks are stored in this browser only; "Safe to post?" says yes only when every item is ticked and states that it is the user's own checklist, not a re-scan
- Ask the analyst: up to 8 follow-up questions per case, answered from masked case data (no image sent to the model)
- Re-check the safe copy: a second real scan of the blurred copy with a comparison ("87 to 12, down 75"); not a safety guarantee
- Before/after comparison slider, download or share the safe copy through an expiring link (600 s)
- "Burn original": delete the uploaded original immediately (it also expires automatically after 24 h)
- "What we keep and delete": originals 1 day, safe copies 7 days, share link 10 minutes, scan records kept (no delete button yet)
- Case history with the analyst brief (own scans only); English and Arabic (right-to-left); reduced-motion respected; no sound

**Admin feature (Cognito group `ADMIN`)**

- Command Center: aggregate statistics only (scan counts, average risk, findings by category and severity, GPS leaks stripped). Admins never see images, e-mails or coordinates.

## 5. The application in action

Screenshots of the deployed application (scan of a fictional test photo).

![Case file: risk score 100, analyst brief and detected regions](images/app-verdict.png)

![Findings: GPS metadata, licence plate, house number, road sign](images/app-findings.png)

![Before and after: the safe copy with sensitive regions blurred and no metadata](images/before-after.png)

## 6. AWS services and why

| Service | Role in DYF | Why this service |
|---|---|---|
| **Amazon EC2** (`dyf-web`, t3.small, AL2023) | Hosts Nginx and the Node.js API | Required by the brief; full control of OS hardening, IMDSv2, systemd sandboxing |
| **EC2 security group** (`dyf-web-sg`) | Network firewall for the instance | Only CloudFront's origin-facing prefix list may reach port 80; no SSH |
| **Amazon CloudFront** | HTTPS entry point, security headers, origin secret header | TLS at the edge without a domain or certificate purchase; response-headers policy; hides the instance |
| **Amazon S3** (`dyf-app-…`, `dyf-deploy-…`) | Originals, safe copies, release artifacts | Block Public Access, SSE, lifecycle expiry and presigned URLs give secure upload and retrieval without exposing the bucket |
| **AWS IAM** | Instance role, developer role, auditor role | Least privilege, temporary credentials, explicit-deny guardrails, separate permission levels |
| **Amazon Cognito** (`dyf-users`) | User identity, JWTs, ADMIN group | Managed password policy, MFA and token revocation; no password storage in the app |
| **Amazon Rekognition** | DetectText, DetectLabels, DetectFaces | Managed computer vision for OCR, objects and face boxes |
| **Amazon Textract** | AnalyzeDocument (forms) and AnalyzeID | Reads labelled fields on documents, boarding passes and IDs that plain OCR returns as loose text |
| **Amazon Comprehend** | DetectPiiEntities | Finds names, addresses, phone numbers and e-mails in the extracted text |
| **Amazon Bedrock** (Claude Haiku 5.5) | Multimodal reasoning: the "Attacker's View" | Turns detections into human-readable risk; reads non-Latin text; pay-per-token |
| **Amazon DynamoDB** (`dyf-scans`) | Scan results per user | Serverless, encrypted at rest with KMS, partitioned by user ID |
| **AWS Systems Manager** | Parameter Store (config + SecureString secret), Session Manager, Run Command | No SSH keys, no secrets in code, auditable deployments |
| **AWS IAM Identity Center** | Human administrator access | SSO with short-lived credentials instead of IAM users and access keys |

## 7. User roles and permission levels

| Role | Identity | Can | Cannot |
|---|---|---|---|
| **Anonymous visitor** | none | Load the public landing page through CloudFront | Call any `/api` route except `/api/health`; read any S3 object |
| **User** | Cognito user (no group) | Upload, analyze, view, share and burn **own** scans | See other users' scans; open the Command Center (HTTP 403) |
| **Admin** | Cognito group `ADMIN` | Everything a user can, plus aggregate statistics | See other users' photos, e-mails or GPS coordinates (the API never returns them) |
| **Application** | IAM role `dyf-ec2-app-role` | Exactly the S3/DynamoDB/Rekognition/Bedrock/SSM actions it needs | Change bucket policies/ACLs/BPA, delete buckets or tables, any IAM action, face identification (explicit deny) |
| **Developer** | IAM role `dyf-developer-role` | Upload releases, deploy through SSM Run Command to the tagged instance, start/stop it | Read or write user photos, terminate instances, any IAM action (explicit deny) |
| **Auditor** | IAM role `dyf-auditor-role` | Read security configuration (SecurityAudit) | Read object contents or change anything |
| **Cloud administrator** | IAM Identity Center (AdministratorAccess) | Build and tear down the environment | Not used by the application at runtime |

## 8. Success criteria

1. A photo with EXIF GPS, a visible plate and a boarding pass produces CRITICAL/HIGH findings, a risk score of at least 70, and a safe copy with the regions blurred and no metadata (checked with `exiftool`).
2. Anonymous requests to any S3 object return `AccessDenied`; the bucket cannot be made public by the application role.
3. The application role, developer role and auditor role each receive `AccessDenied` for actions outside their scope, and the denials are visible in the CLI output.
4. A normal user receives HTTP 403 on `/api/admin/stats`; requests without a valid JWT receive HTTP 401.
5. The EC2 instance cannot be reached directly from the Internet (port 80 or 22); IMDSv1 is rejected.
6. All deliverables are submitted (proposal, architecture diagram, source code, report PDF, demo video), and all AWS resources are deleted after grading.

## 9. Estimated cost

A one-hour live demo costs about **USD 0.30**: EC2 t3.small ≈ $0.0209/h, public IPv4 ≈ $0.005/h, Bedrock Claude Haiku 5.5 ≈ $0.10 / $0.50 per million input/output tokens, Rekognition ≈ $0.001 per image per API. CloudFront, Cognito, DynamoDB and S3 stay within the free tier at demo volume. Resources are deleted after the project (see `DEPLOYMENT.md` → Teardown).
