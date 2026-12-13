#!/usr/bin/env bash
# Switch Doxx Yourself First off: empty the photo bucket and delete the CloudFormation stack.
# KEPT: the deploy bucket (all releases) and the SSM parameter /dyf/origin-secret. Cost while off: cents per month.
# DELETED: the instance, CloudFront, the app bucket, the scan table (history) and the Cognito user pool (accounts).
# Usage: infra/cloudformation/down.sh [--yes]
set -euo pipefail
STACK=${STACK:-dyf}
export AWS_REGION=${AWS_REGION:-us-east-1} AWS_DEFAULT_REGION=${AWS_REGION:-us-east-1}
ACCT=$(aws sts get-caller-identity --query Account --output text)
APP_BUCKET=dyf-app-$ACCT

aws cloudformation describe-stacks --stack-name "$STACK" >/dev/null 2>&1 || { echo "Stack $STACK does not exist."; exit 0; }
if [ "${1:-}" != "--yes" ]; then
  echo "This deletes stack '$STACK': the website, ALL user accounts and ALL scan history. Releases are kept."
  read -r -p "Type the stack name to confirm: " A
  [ "$A" = "$STACK" ] || { echo "Cancelled."; exit 1; }
fi
echo "==> Emptying s3://$APP_BUCKET (a bucket must be empty before CloudFormation can delete it)"
aws s3 rm "s3://$APP_BUCKET" --recursive --only-show-errors || true
echo "==> Deleting stack (CloudFront takes about 10-15 minutes)"
aws cloudformation delete-stack --stack-name "$STACK"
aws cloudformation wait stack-delete-complete --stack-name "$STACK"
echo "Off. Bring it back with infra/cloudformation/up.sh"
