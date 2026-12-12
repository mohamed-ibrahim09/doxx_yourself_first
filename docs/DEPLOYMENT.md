# Deployment Runbook — Doxx Yourself First

Author: **Mohamed Elhadad** · Region `us-east-1` · Account `339713022428`

This runbook recreates the environment in the order it was originally built, deploys the application **through SSM Run Command (no SSH)**, verifies it, and **tears it down** after grading. JSON inputs are in `docs/iam/` and `docs/config/`; instance scripts are in `infra/`.

## 0. Prerequisites

- AWS CLI v2 signed in through IAM Identity Center: `aws sso login --profile dyf-admin`, then `export AWS_PROFILE=dyf-admin AWS_REGION=us-east-1`
- Node.js 22, `jq`, `openssl`, `tar` on the build machine
- Shell variables used throughout:

```bash
export ACCT=339713022428 REGION=us-east-1
export APP_BUCKET=dyf-app-$ACCT DEPLOY_BUCKET=dyf-deploy-$ACCT
export TAGS='Key=Project,Value=doxx-yourself-first'
cd /path/to/dyf            # repository root
```

## 1. S3 buckets (app + deploy)

```bash
for B in $APP_BUCKET $DEPLOY_BUCKET; do
  aws s3api create-bucket --bucket $B                                     # us-east-1: no LocationConstraint
  aws s3api put-public-access-block --bucket $B --public-access-block-configuration \
      BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
  aws s3api put-bucket-ownership-controls --bucket $B \
      --ownership-controls 'Rules=[{ObjectOwnership=BucketOwnerEnforced}]'  # ACLs disabled
  aws s3api put-bucket-encryption --bucket $B \
      --server-side-encryption-configuration file://docs/config/encryption.json   # SSE-S3 + bucket key
  aws s3api put-bucket-tagging --bucket $B --tagging "TagSet=[{$TAGS}]"
done
aws s3api put-bucket-policy --bucket $APP_BUCKET    --policy file://docs/iam/bucket-policy-app.json     # DenyInsecureTransport
aws s3api put-bucket-policy --bucket $DEPLOY_BUCKET --policy file://docs/iam/bucket-policy-deploy.json
aws s3api put-bucket-lifecycle-configuration --bucket $APP_BUCKET \
    --lifecycle-configuration file://docs/config/lifecycle-app.json   # originals 1 d, safe 7 d, abort MPU 1 d
```

CORS is added in step 9, after the CloudFront domain exists.

## 2. DynamoDB table `dyf-scans`

```bash
aws dynamodb create-table --table-name dyf-scans \
  --attribute-definitions AttributeName=userId,AttributeType=S AttributeName=scanId,AttributeType=S \
  --key-schema AttributeName=userId,KeyType=HASH AttributeName=scanId,KeyType=RANGE \
  --billing-mode PAY_PER_REQUEST \
  --sse-specification Enabled=true,SSEType=KMS \
  --tags $TAGS
aws dynamodb wait table-exists --table-name dyf-scans
```

## 3. Cognito user pool `dyf-users`, client `dyf-web`, group `ADMIN`

```bash
POOL_ID=$(aws cognito-idp create-user-pool --pool-name dyf-users \
  --username-attributes email --auto-verified-attributes email \
  --policies 'PasswordPolicy={MinimumLength=12,RequireUppercase=true,RequireLowercase=true,RequireNumbers=true,RequireSymbols=true,TemporaryPasswordValidityDays=3}' \
  --account-recovery-setting 'RecoveryMechanisms=[{Priority=1,Name=verified_email}]' \
  --deletion-protection ACTIVE \
  --user-pool-tags Project=doxx-yourself-first \
  --query UserPool.Id --output text)                      # -> us-east-1_5HXnliSPs
aws cognito-idp set-user-pool-mfa-config --user-pool-id $POOL_ID \
  --software-token-mfa-configuration Enabled=true --mfa-configuration OPTIONAL
CLIENT_ID=$(aws cognito-idp create-user-pool-client --user-pool-id $POOL_ID --client-name dyf-web \
  --no-generate-secret \
  --explicit-auth-flows ALLOW_USER_SRP_AUTH ALLOW_REFRESH_TOKEN_AUTH \
  --access-token-validity 60 --id-token-validity 60 --refresh-token-validity 1 \
  --token-validity-units AccessToken=minutes,IdToken=minutes,RefreshToken=days \
  --enable-token-revocation --prevent-user-existence-errors ENABLED \
  --query UserPoolClient.ClientId --output text)
aws cognito-idp create-group --user-pool-id $POOL_ID --group-name ADMIN \
  --description "Command Center access: aggregate stats only"
```

## 4. IAM roles

```bash
# Application role + instance profile
aws iam create-role --role-name dyf-ec2-app-role \
  --assume-role-policy-document file://docs/iam/trust-ec2.json --tags $TAGS
aws iam attach-role-policy --role-name dyf-ec2-app-role \
  --policy-arn arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore
aws iam put-role-policy --role-name dyf-ec2-app-role --policy-name dyf-app-least-privilege \
  --policy-document file://docs/iam/dyf-app-least-privilege.json   # includes ExplicitGuardrails + OnlyOwnParameters denies
aws iam create-instance-profile --instance-profile-name dyf-ec2-app-profile
aws iam add-role-to-instance-profile --instance-profile-name dyf-ec2-app-profile --role-name dyf-ec2-app-role

# Auditor (read-only security configuration)
aws iam create-role --role-name dyf-auditor-role \
  --assume-role-policy-document file://docs/iam/trust-account.json --tags $TAGS
aws iam attach-role-policy --role-name dyf-auditor-role --policy-arn arn:aws:iam::aws:policy/SecurityAudit

# Developer (deploy only, never sees user photos)
aws iam create-role --role-name dyf-developer-role \
  --assume-role-policy-document file://docs/iam/trust-account.json --tags $TAGS
aws iam put-role-policy --role-name dyf-developer-role --policy-name dyf-developer-deploy-only \
  --policy-document file://docs/iam/dyf-developer-deploy-only.json
```

## 5. SSM SecureString: CloudFront → origin secret

```bash
aws ssm put-parameter --name /dyf/origin-secret --type SecureString \
  --value "$(openssl rand -hex 32)" --description "CloudFront to origin shared header value"
```

The value is never printed, committed or written to the repository.

## 6. Security group `dyf-web-sg`

```bash
VPC=vpc-0ffece8983078ef17 SUBNET=subnet-0ce67d446553f58ef
PL=$(aws ec2 describe-managed-prefix-lists \
     --filters Name=prefix-list-name,Values=com.amazonaws.global.cloudfront.origin-facing \
     --query 'PrefixLists[0].PrefixListId' --output text)          # -> pl-3b927c52
SG=$(aws ec2 create-security-group --group-name dyf-web-sg --vpc-id $VPC \
     --description "DYF origin: CloudFront only, no SSH" --query GroupId --output text)
aws ec2 authorize-security-group-ingress --group-id $SG --ip-permissions \
  "IpProtocol=tcp,FromPort=80,ToPort=80,PrefixListIds=[{PrefixListId=$PL,Description='CloudFront origin-facing only'}]"
# Remove BOTH default allow-all egress rules (IPv4 and IPv6), then allow HTTPS only
aws ec2 revoke-security-group-egress --group-id $SG --ip-permissions 'IpProtocol=-1,IpRanges=[{CidrIp=0.0.0.0/0}]'
aws ec2 revoke-security-group-egress --group-id $SG --ip-permissions 'IpProtocol=-1,Ipv6Ranges=[{CidrIpv6=::/0}]' || true
aws ec2 authorize-security-group-egress --group-id $SG --ip-permissions \
  "IpProtocol=tcp,FromPort=443,ToPort=443,IpRanges=[{CidrIp=0.0.0.0/0,Description='HTTPS to AWS APIs and package repos'}]"
aws ec2 create-tags --resources $SG --tags $TAGS Key=Name,Value=dyf-web-sg
```

> The CloudFront origin-facing prefix list has many entries and counts heavily against the security-group rule quota. One inbound rule fits the default quota.

## 7. EC2 instance `dyf-web`

```bash
AMI=$(aws ssm get-parameter --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64 \
      --query Parameter.Value --output text)
IID=$(aws ec2 run-instances --image-id $AMI --instance-type t3.small \
  --subnet-id $SUBNET --security-group-ids $SG --associate-public-ip-address \
  --iam-instance-profile Name=dyf-ec2-app-profile \
  --metadata-options HttpTokens=required,HttpPutResponseHopLimit=1,HttpEndpoint=enabled \
  --block-device-mappings 'DeviceName=/dev/xvda,Ebs={VolumeSize=16,VolumeType=gp3,Encrypted=true,DeleteOnTermination=true}' \
  --user-data file://infra/bootstrap-userdata.sh \
  --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=dyf-web},{$TAGS},{Key=Owner,Value=mohamed.elhadad}]" \
                       "ResourceType=volume,Tags=[{$TAGS}]" \
  --query 'Instances[0].InstanceId' --output text)                 # -> i-0d3094f6063c8b18f
aws ec2 wait instance-status-ok --instance-ids $IID
```

No `--key-name` is passed: the instance has **no SSH key pair**. `infra/bootstrap-userdata.sh` installs Nginx, Node.js 22 and jq, creates the unprivileged `dyf` user and applies `sysctl` network hardening. Check that it finished: `aws ssm start-session --target $IID`, then `cat /var/log/dyf-bootstrap.done`.

## 8. CloudFront response headers policy + distribution

```bash
RHP=$(aws cloudfront create-response-headers-policy \
  --response-headers-policy-config file://docs/config/response-headers-policy.json \
  --query ResponseHeadersPolicy.Id --output text)
ORIGIN_DNS=$(aws ec2 describe-instances --instance-ids $IID \
  --query 'Reservations[0].Instances[0].PublicDnsName' --output text)
SECRET=$(aws ssm get-parameter --name /dyf/origin-secret --with-decryption --query Parameter.Value --output text)

cat > /tmp/dist.json <<EOF
{
  "CallerReference": "dyf-$(date +%s)",
  "Comment": "Doxx Yourself First",
  "Enabled": true,
  "DefaultRootObject": "index.html",
  "HttpVersion": "http2and3",
  "PriceClass": "PriceClass_100",
  "Origins": { "Quantity": 1, "Items": [ {
      "Id": "dyf-ec2", "DomainName": "$ORIGIN_DNS",
      "CustomOriginConfig": { "HTTPPort": 80, "HTTPSPort": 443, "OriginProtocolPolicy": "http-only",
        "OriginSslProtocols": { "Quantity": 1, "Items": ["TLSv1.2"] },
        "OriginReadTimeout": 60, "OriginKeepaliveTimeout": 5 },
      "CustomHeaders": { "Quantity": 1, "Items": [ { "HeaderName": "X-Origin-Verify", "HeaderValue": "$SECRET" } ] } } ] },
  "DefaultCacheBehavior": {
    "TargetOriginId": "dyf-ec2", "ViewerProtocolPolicy": "redirect-to-https", "Compress": true,
    "AllowedMethods": { "Quantity": 7, "Items": ["GET","HEAD","OPTIONS","PUT","POST","PATCH","DELETE"],
                        "CachedMethods": { "Quantity": 2, "Items": ["GET","HEAD"] } },
    "CachePolicyId": "4135ea2d-6df8-44a3-9df3-4b5a84be39ad",
    "OriginRequestPolicyId": "b689b0a8-53d0-40ab-baf2-68738e2966ac",
    "ResponseHeadersPolicyId": "$RHP" },
  "CacheBehaviors": { "Quantity": 1, "Items": [ {
    "PathPattern": "/assets/*", "TargetOriginId": "dyf-ec2", "ViewerProtocolPolicy": "redirect-to-https", "Compress": true,
    "AllowedMethods": { "Quantity": 2, "Items": ["GET","HEAD"], "CachedMethods": { "Quantity": 2, "Items": ["GET","HEAD"] } },
    "CachePolicyId": "658327ea-f89d-4fab-a63d-7e88639e58f6",
    "ResponseHeadersPolicyId": "$RHP" } ] },
  "ViewerCertificate": { "CloudFrontDefaultCertificate": true }
}
EOF
DIST=$(aws cloudfront create-distribution --distribution-config file:///tmp/dist.json \
       --tags "Items=[{$TAGS}]" --query Distribution.Id --output text 2>/dev/null || \
       aws cloudfront create-distribution --distribution-config file:///tmp/dist.json --query Distribution.Id --output text)
shred -u /tmp/dist.json; unset SECRET
aws cloudfront wait distribution-deployed --id $DIST                 # -> E2HNMFFUY6RYSR
CF_DOMAIN=$(aws cloudfront get-distribution --id $DIST --query Distribution.DomainName --output text)   # d1pzzz1nzvwafv.cloudfront.net
```

Managed policy IDs: `4135ea2d-…` = **CachingDisabled**, `b689b0a8-…` = **AllViewerExceptHostHeader**, `658327ea-…` = **CachingOptimized**.

> The origin is the instance's public DNS name. If the instance is **stopped and started**, its public IP and DNS change, and the CloudFront origin must be updated (`aws cloudfront update-distribution`).

## 9. S3 CORS for the CloudFront origin

```bash
aws s3api put-bucket-cors --bucket $APP_BUCKET --cors-configuration file://docs/config/cors-app.json
# AllowedOrigins = https://d1pzzz1nzvwafv.cloudfront.net, methods POST + GET only
```

## 10. SSM String parameter `/dyf/app-config` (non-secret runtime config)

```bash
aws ssm put-parameter --name /dyf/app-config --type String \
  --description "Doxx Yourself First non-secret runtime config" --value "$(jq -nc \
  --arg pool $POOL_ID --arg client $CLIENT_ID --arg origin https://$CF_DOMAIN \
  '{AWS_REGION:"us-east-1", APP_BUCKET:"dyf-app-339713022428", SCANS_TABLE:"dyf-scans",
    USER_POOL_ID:$pool, USER_POOL_CLIENT_ID:$client, BEDROCK_MODEL_ID:"us.anthropic.claude-haiku-5-5",
    ALLOWED_ORIGIN:$origin, PORT:"3000"}')"
```

At deploy time `deploy-on-instance.sh` turns this into `/etc/dyf/app.env` (`root:dyf 0640`) and into the public `/config.json` (region, pool ID, client ID only).

**Bedrock model access:** in the Bedrock console (us-east-1) → *Model access*, check that **Anthropic Claude Haiku 5.5** is enabled for the account.

## 11. Build and upload a release

```bash
REL=$(date -u +%Y%m%d-%H%M%S)
( cd backend  && npm ci && npm test && tar -czf ../release/backend.tgz src package.json package-lock.json )
( cd frontend && npm ci && npm run build && tar -czf ../release/frontend.tgz -C dist . )
cp infra/deploy-on-instance.sh infra/dyf-api.service infra/nginx-dyf.conf.tpl release/
aws s3 cp release/ s3://$DEPLOY_BUCKET/releases/$REL/ --recursive      # as admin or dyf-developer-role
```

## 12. Deploy through SSM Run Command (no SSH)

```bash
CMD=$(aws ssm send-command --instance-ids $IID --document-name AWS-RunShellScript \
  --comment "dyf deploy $REL" \
  --parameters "commands=[\"aws s3 cp s3://$DEPLOY_BUCKET/releases/$REL/deploy-on-instance.sh /tmp/deploy.sh\",\"bash /tmp/deploy.sh $REL\"]" \
  --query Command.CommandId --output text)
aws ssm wait command-executed --command-id $CMD --instance-id $IID || true
aws ssm get-command-invocation --command-id $CMD --instance-id $IID \
  --query '[Status,StandardOutputContent,StandardErrorContent]' --output text
```

`deploy-on-instance.sh` pulls the artifacts **with the instance role**, installs production dependencies, writes `app.env` and `config.json` from SSM, renders the Nginx config with the origin secret (`chmod 600`), validates it with `nginx -t`, restarts `dyf-api` and checks `/api/health`. A successful run ends with `{"ok":true,"service":"dyf-api"}` and `[deploy] OK <release>`. The same command works under `--profile dyf-dev`.

> In the reference deployment, releases **r1 → r3** were shipped this way. r2 and r3 contained the privacy fixes found during verification (see `SECURITY_TESTS.md` → *Verification run and fixes*). Releases **r8 → r14** (share context, Ask the analyst, re-check, simplified case file) were shipped the same way and needed **no infrastructure or IAM change**; each was preceded by `npm test` (90 tests passing at r14) and `npm run build` in step 11. The S3 lifecycle rules (`originals/` 1 day, `safe/` 7 days) were re-verified live after r14.

## 13. Users

Users sign up in the web app (email verification code). To give a user admin rights:

```bash
aws cognito-idp admin-add-user-to-group --user-pool-id $POOL_ID --username <email> --group-name ADMIN
```

The user must sign out and in again so the new `cognito:groups` claim appears in the ID token.

## 14. Verification checklist

| Check | Command | Expected |
|---|---|---|
| Health through CloudFront | `curl -s https://$CF_DOMAIN/api/health` | `{"ok":true,"service":"dyf-api"}` |
| HTTPS redirect | `curl -sI http://$CF_DOMAIN/ \| head -1` | `301` |
| Security headers | `curl -sI https://$CF_DOMAIN/ \| grep -i strict-transport` | `max-age=31536000; includeSubDomains` |
| Origin locked | `curl -m 8 http://<public-ip>/` | timeout |
| IMDSv2 | `aws ec2 describe-instances --instance-ids $IID --query 'Reservations[0].Instances[0].MetadataOptions.HttpTokens'` | `"required"` |
| Bucket private | `aws s3api get-public-access-block --bucket $APP_BUCKET` | four `true` values |
| End-to-end | Sign up → upload `testdata/test-scene.jpg` → analyze | Dossier with findings, risk score and a blurred safe copy |
| Security tests | Run `docs/SECURITY_TESTS.md` T01–T15 | All as expected |

## 15. Operations

- **Shell access:** `aws ssm start-session --target $IID` (logged in SSM, no inbound port)
- **Logs:** `sudo journalctl -u dyf-api -f` (structured JSON, no tokens or images), `/var/log/nginx/`
- **Patching:** `sudo dnf -y upgrade --releasever=latest` through Session Manager, then `sudo systemctl restart dyf-api nginx`
- **Rotate the origin secret:** `put-parameter --overwrite` on `/dyf/origin-secret` → update the CloudFront origin custom header → re-run the deploy (step 12). Expect a brief window of 403s between the two changes.
- **Rollback:** re-run step 12 with a previous `$REL`. Releases are immutable directories under `/opt/dyf/releases/`.

---

## 16. TEARDOWN (after grading)

Delete in this order. Later steps depend on earlier ones being gone (CloudFront must release the origin; the instance must release the security group and instance profile).

```bash
export AWS_PROFILE=dyf-admin AWS_REGION=us-east-1
DIST=E2HNMFFUY6RYSR IID=i-0d3094f6063c8b18f SG=sg-0594a64a6c0aaea53 POOL_ID=us-east-1_5HXnliSPs

# 1) CloudFront: disable -> wait -> delete
ETAG=$(aws cloudfront get-distribution-config --id $DIST --query ETag --output text)
aws cloudfront get-distribution-config --id $DIST --query DistributionConfig \
  | jq '.Enabled=false' > /tmp/dc.json
aws cloudfront update-distribution --id $DIST --if-match $ETAG --distribution-config file:///tmp/dc.json
aws cloudfront wait distribution-deployed --id $DIST                  # 5-15 minutes
ETAG=$(aws cloudfront get-distribution --id $DIST --query ETag --output text)
aws cloudfront delete-distribution --id $DIST --if-match $ETAG
shred -u /tmp/dc.json                                                  # contains the origin secret

# 2) EC2: terminate (also deletes the encrypted root volume)
aws ec2 terminate-instances --instance-ids $IID
aws ec2 wait instance-terminated --instance-ids $IID

# 3) Security group
aws ec2 delete-security-group --group-id $SG

# 4) Instance profile and roles
aws iam remove-role-from-instance-profile --instance-profile-name dyf-ec2-app-profile --role-name dyf-ec2-app-role
aws iam delete-instance-profile --instance-profile-name dyf-ec2-app-profile
aws iam delete-role-policy  --role-name dyf-ec2-app-role --policy-name dyf-app-least-privilege
aws iam detach-role-policy  --role-name dyf-ec2-app-role --policy-arn arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore
aws iam delete-role         --role-name dyf-ec2-app-role
aws iam delete-role-policy  --role-name dyf-developer-role --policy-name dyf-developer-deploy-only
aws iam delete-role         --role-name dyf-developer-role
aws iam detach-role-policy  --role-name dyf-auditor-role --policy-arn arn:aws:iam::aws:policy/SecurityAudit
aws iam delete-role         --role-name dyf-auditor-role

# 5) S3: empty then delete both buckets (no versioning is enabled)
for B in dyf-app-339713022428 dyf-deploy-339713022428; do
  aws s3 rm s3://$B --recursive
  aws s3api delete-bucket --bucket $B
done

# 6) DynamoDB
aws dynamodb delete-table --table-name dyf-scans

# 7) Cognito: disable deletion protection first, then delete the pool (client and group go with it)
aws cognito-idp update-user-pool --user-pool-id $POOL_ID --deletion-protection INACTIVE \
  --auto-verified-attributes email --mfa-configuration OPTIONAL
aws cognito-idp delete-user-pool --user-pool-id $POOL_ID

# 8) SSM parameters
aws ssm delete-parameters --names /dyf/app-config /dyf/origin-secret

# 9) CloudFront response headers policy (only after the distribution is deleted)
RHP=$(aws cloudfront list-response-headers-policies --type custom \
      --query "ResponseHeadersPolicyList.Items[?ResponseHeadersPolicy.ResponseHeadersPolicyConfig.Name=='dyf-security-headers'].ResponseHeadersPolicy.Id" --output text)
ETAG=$(aws cloudfront get-response-headers-policy --id $RHP --query ETag --output text)
aws cloudfront delete-response-headers-policy --id $RHP --if-match $ETAG
```

> `update-user-pool` resets every attribute that is not passed. That does not matter here because the pool is deleted right after; never use this form on a pool you intend to keep.

**Final check that nothing billable remains:**

```bash
aws resourcegroupstaggingapi get-resources --tag-filters Key=Project,Values=doxx-yourself-first \
  --query 'ResourceTagMappingList[].ResourceARN'            # expect []
aws ec2 describe-addresses --query 'Addresses[].PublicIp'   # expect [] (no leftover Elastic IPs)
aws cloudfront list-distributions --query 'DistributionList.Items[].Id'
```

The default VPC and subnet are left as they were. Delete local copies of `/tmp` files and logs that contain tokens.
