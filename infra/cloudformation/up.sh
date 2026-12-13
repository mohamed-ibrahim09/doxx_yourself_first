#!/usr/bin/env bash
# Bring Doxx Yourself First up: create (or update) the CloudFormation stack, then ship the app.
# Usage: infra/cloudformation/up.sh [release]      e.g. up.sh r19   (default: newest rN in the deploy bucket)
# Needs: AWS CLI v2 signed in to the project account, openssl, curl.
set -euo pipefail

STACK=${STACK:-dyf}
export AWS_REGION=${AWS_REGION:-us-east-1} AWS_DEFAULT_REGION=${AWS_REGION:-us-east-1}
HERE=$(cd "$(dirname "$0")" && pwd)
ACCT=$(aws sts get-caller-identity --query Account --output text)
DEPLOY_BUCKET=dyf-deploy-$ACCT
APP_BUCKET=dyf-app-$ACCT

say() { printf '\n==> %s\n' "$*"; }

# ---- 1. which release to ship (the deploy bucket survives teardown and keeps every release)
REL=${1:-$(aws s3api list-objects-v2 --bucket "$DEPLOY_BUCKET" --prefix releases/ --delimiter / \
      --query 'CommonPrefixes[].Prefix' --output text | tr '\t' '\n' | sed 's#releases/##; s#/##' \
      | grep -E '^r[0-9]+$' | sort -V | tail -1)}
[ -n "$REL" ] || { echo "No release found in s3://$DEPLOY_BUCKET/releases/"; exit 1; }
aws s3api head-object --bucket "$DEPLOY_BUCKET" --key "releases/$REL/deploy-on-instance.sh" >/dev/null \
  || { echo "Release $REL is missing from the deploy bucket"; exit 1; }
say "Release: $REL"

# ---- 2. refuse to clash with a hand-built environment that still exists
if ! aws cloudformation describe-stacks --stack-name "$STACK" >/dev/null 2>&1; then
  if aws s3api head-bucket --bucket "$APP_BUCKET" 2>/dev/null \
     || aws dynamodb describe-table --table-name dyf-scans >/dev/null 2>&1; then
    echo "The app bucket or the dyf-scans table already exists outside the stack."
    echo "Remove the hand-built environment first (docs/CLOUDFORMATION.md, 'Moving from the hand-built setup')."
    exit 1
  fi
fi

# ---- 3. origin secret: lives in SSM (outside the stack), created once, never printed
if ! aws ssm get-parameter --name /dyf/origin-secret >/dev/null 2>&1; then
  aws ssm put-parameter --name /dyf/origin-secret --type SecureString \
    --description "CloudFront to origin shared header value" --value "$(openssl rand -hex 32)" >/dev/null
fi
SECRET=$(aws ssm get-parameter --name /dyf/origin-secret --with-decryption --query Parameter.Value --output text)

# ---- 4. network: default VPC and a public subnet unless VPC_ID / SUBNET_ID are given
VPC_ID=${VPC_ID:-$(aws ec2 describe-vpcs --filters Name=isDefault,Values=true --query 'Vpcs[0].VpcId' --output text)}
SUBNET_ID=${SUBNET_ID:-$(aws ec2 describe-subnets --filters Name=vpc-id,Values="$VPC_ID" Name=default-for-az,Values=true \
          --query 'sort_by(Subnets,&AvailabilityZone)[0].SubnetId' --output text)}

PARAMS=$(mktemp); chmod 600 "$PARAMS"; trap 'rm -f "$PARAMS"' EXIT
cat >"$PARAMS" <<JSON
[{"ParameterKey":"OriginSecret","ParameterValue":"$SECRET"},
 {"ParameterKey":"VpcId","ParameterValue":"$VPC_ID"},
 {"ParameterKey":"SubnetId","ParameterValue":"$SUBNET_ID"}]
JSON
unset SECRET

# ---- 5. create or update the stack
COMMON=(--stack-name "$STACK" --template-body "file://$HERE/dyf-stack.yaml" --parameters "file://$PARAMS"
        --capabilities CAPABILITY_NAMED_IAM --tags Key=Project,Value=doxx-yourself-first)
if aws cloudformation describe-stacks --stack-name "$STACK" >/dev/null 2>&1; then
  say "Updating stack $STACK"
  OUT=$(aws cloudformation update-stack "${COMMON[@]}" 2>&1) && aws cloudformation wait stack-update-complete --stack-name "$STACK" \
    || { echo "$OUT" | grep -q "No updates are to be performed" && echo "Stack already up to date." || { echo "$OUT"; exit 1; }; }
else
  say "Creating stack $STACK (CloudFront takes about 5-10 minutes)"
  aws cloudformation create-stack "${COMMON[@]}" >/dev/null
  aws cloudformation wait stack-create-complete --stack-name "$STACK"
fi
out() { aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
IID=$(out InstanceId); URL=$(out AppUrl)

# ---- 6. wait for the instance to register with SSM, then deploy through Run Command (no SSH)
say "Waiting for $IID to register with Systems Manager"
for _ in $(seq 1 60); do
  [ "$(aws ssm describe-instance-information --filters Key=InstanceIds,Values="$IID" \
        --query 'InstanceInformationList[0].PingStatus' --output text 2>/dev/null)" = "Online" ] && break
  sleep 10
done
say "Deploying $REL"
CMD=$(aws ssm send-command --instance-ids "$IID" --document-name AWS-RunShellScript --comment "dyf up $REL" \
  --parameters "commands=[\"for i in \$(seq 1 120); do [ -f /var/log/dyf-bootstrap.done ] && break; sleep 5; done\",\"aws s3 cp s3://$DEPLOY_BUCKET/releases/$REL/deploy-on-instance.sh /tmp/x.sh >/dev/null && bash /tmp/x.sh $REL 2>&1 | tail -4\"]" \
  --query Command.CommandId --output text)
for _ in $(seq 1 90); do
  ST=$(aws ssm get-command-invocation --command-id "$CMD" --instance-id "$IID" --query Status --output text 2>/dev/null || echo Pending)
  case $ST in Success|Failed|Cancelled|TimedOut) break;; esac
  sleep 10
done
aws ssm get-command-invocation --command-id "$CMD" --instance-id "$IID" --query StandardOutputContent --output text
[ "$ST" = Success ] || { echo "Deploy ended with status $ST"; exit 1; }

# ---- 7. verify through CloudFront
say "Checking $URL"
for _ in $(seq 1 30); do
  curl -fsS "$URL/api/health" 2>/dev/null | grep -q '"ok":true' && { echo "Health OK"; break; } || sleep 10
done
cat <<MSG

Up: $URL
The user pool and scan table are new and empty: sign up again in the app.
Make someone an admin:
  aws cognito-idp admin-add-user-to-group --user-pool-id $(out UserPoolId) --username <email> --group-name ADMIN
MSG
