#!/bin/bash
# Doxx Yourself First - release script executed ON the EC2 instance via SSM Run Command.
# Usage: deploy-on-instance.sh <release-id>
# Pulls artifacts from the private deploy bucket using the instance role (no keys anywhere).
set -euo pipefail
REL="${1:?release id required}"
REGION=us-east-1
ACCT=339713022428
DEPLOY_BUCKET="dyf-deploy-${ACCT}"
BASE="s3://${DEPLOY_BUCKET}/releases/${REL}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "[deploy] release ${REL}"
aws s3 cp --only-show-errors "${BASE}/backend.tgz"  "$WORK/backend.tgz"
aws s3 cp --only-show-errors "${BASE}/frontend.tgz" "$WORK/frontend.tgz"
aws s3 cp --only-show-errors "${BASE}/nginx-dyf.conf.tpl" "$WORK/nginx.tpl"
aws s3 cp --only-show-errors "${BASE}/dyf-api.service" /etc/systemd/system/dyf-api.service

# ---- backend ----
DEST="/opt/dyf/releases/${REL}"
rm -rf "$DEST"; mkdir -p "$DEST"
tar -xzf "$WORK/backend.tgz" -C "$DEST"
cd "$DEST"
npm ci --omit=dev --no-audit --no-fund
chown -R root:dyf "$DEST"; chmod -R o-rwx "$DEST"
ln -sfn "$DEST" /opt/dyf/current

# ---- runtime config (non-secret) from SSM -> env file ----
aws ssm get-parameter --region "$REGION" --name /dyf/app-config --query Parameter.Value --output text \
  | jq -r 'to_entries[] | "\(.key)=\(.value)"' > /etc/dyf/app.env
chown root:dyf /etc/dyf/app.env; chmod 640 /etc/dyf/app.env

# ---- frontend ----
rm -rf /var/www/dyf.new; mkdir -p /var/www/dyf.new
tar -xzf "$WORK/frontend.tgz" -C /var/www/dyf.new
aws ssm get-parameter --region "$REGION" --name /dyf/app-config --query Parameter.Value --output text \
  | jq '{region: .AWS_REGION, userPoolId: .USER_POOL_ID, userPoolClientId: .USER_POOL_CLIENT_ID, apiBase: "/api", author: "Mohamed Elhadad"} + (if (.MAP_API_KEY // "") != "" then {mapApiKey: .MAP_API_KEY, mapRegion: .AWS_REGION} else {} end)' \
  > /var/www/dyf.new/config.json
chmod -R a+rX /var/www/dyf.new
rm -rf /var/www/dyf.old; [ -d /var/www/dyf ] && mv /var/www/dyf /var/www/dyf.old; mv /var/www/dyf.new /var/www/dyf

# ---- nginx with origin secret (SecureString, never written to the repo) ----
SECRET="$(aws ssm get-parameter --region "$REGION" --name /dyf/origin-secret --with-decryption --query Parameter.Value --output text)"
sed "s/__ORIGIN_SECRET__/${SECRET}/" "$WORK/nginx.tpl" > /etc/nginx/conf.d/dyf.conf
unset SECRET
chmod 600 /etc/nginx/conf.d/dyf.conf
# drop the stock default server so ours is the only one
sed -i 's/listen       80;/listen 8081;/; s/listen       \[::\]:80;/listen [::]:8081;/' /etc/nginx/nginx.conf || true
nginx -t

systemctl daemon-reload
systemctl enable dyf-api
systemctl restart dyf-api
systemctl reload nginx || systemctl restart nginx
sleep 2
curl -fsS -H "X-Origin-Verify: $(aws ssm get-parameter --region "$REGION" --name /dyf/origin-secret --with-decryption --query Parameter.Value --output text)" http://127.0.0.1/api/health
echo
echo "[deploy] OK ${REL}"
