# Switch it off, bring it back: CloudFormation

The whole environment is one stack: `infra/cloudformation/dyf-stack.yaml`.
Delete the stack and the bill drops to cents. Run `up.sh` and everything returns, then the app is deployed from the saved release.

```bash
infra/cloudformation/down.sh      # switch off (asks you to type the stack name)
infra/cloudformation/up.sh        # bring back (newest release) or: up.sh r19
```

## What is in the stack (15 resources)

| Area | Resources |
|---|---|
| Edge | CloudFront distribution, response headers policy `dyf-security-headers` |
| Compute | EC2 `dyf-web` (t3.small, IMDSv2 only, no key pair, encrypted gp3), security group `dyf-web-sg` (TCP 80 from the CloudFront prefix list only, egress 443 only) |
| Data | S3 `dyf-app-<account>` (Block Public Access, TLS-only policy, lifecycle, CORS), DynamoDB `dyf-scans` (KMS) |
| Identity | Cognito pool `dyf-users` + client `dyf-web` + group `ADMIN`; IAM roles `dyf-ec2-app-role` (least privilege), `dyf-auditor-role`, `dyf-developer-role`; instance profile |
| Config | SSM parameter `/dyf/app-config`, built from the stack's own IDs |

## What stays outside the stack on purpose

| Kept | Why |
|---|---|
| S3 `dyf-deploy-<account>` (releases r1 to r19) | Holds the app code. If it lived in the stack, switching off would delete the code. |
| SSM `/dyf/origin-secret` | CloudFormation cannot create a SecureString. `up.sh` creates it once, then reuses it. |

## What is lost when you switch off

* Cognito users (everyone signs up again) and the ADMIN membership.
* DynamoDB scan history.
* Objects in the app bucket (photos expire after 1 day anyway).

The new CloudFront domain is different each time, so `up.sh` rebuilds `/dyf/app-config` and the bucket CORS rule from it. The URL printed at the end is the new one.

## Moving from the hand-built setup (one time)

`up.sh` refuses to run while the old resources exist, because the fixed names would collide.
Remove them in the order of `docs/DEPLOYMENT.md` section 16 (keep `dyf-deploy-<account>` and `/dyf/origin-secret`), then run `up.sh`.

## How `up.sh` works

1. Picks the newest release in the deploy bucket (or the one you pass).
2. Creates `/dyf/origin-secret` if missing and passes it as a NoEcho parameter.
3. Creates or updates the stack (about 5 to 10 minutes, CloudFront is the slow part).
4. Waits for the instance to appear in Systems Manager, then runs `deploy-on-instance.sh <release>` with Run Command. No SSH.
5. Checks `/api/health` through CloudFront.

Why the app is not deployed from UserData: the instance needs `/dyf/app-config`, which needs the CloudFront domain, which needs the instance address. Deploying as a second step avoids that loop.

## Checks done

`cfn-lint` clean, and `aws cloudformation validate-template` accepts it (capability `CAPABILITY_NAMED_IAM`).
