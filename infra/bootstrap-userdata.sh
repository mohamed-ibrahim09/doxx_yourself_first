#!/bin/bash
# Doxx Yourself First - EC2 first-boot bootstrap (Amazon Linux 2023).
# Installs runtime only. Application code is shipped later by infra/deploy.sh via SSM Run Command.
set -euxo pipefail

dnf -y install nginx tar gzip jq
# Node.js 22 LTS from the AL2023 repo (falls back gracefully if alternatives are not set)
dnf -y install nodejs22 nodejs22-npm
if ! command -v node >/dev/null 2>&1; then
  ln -sf "$(ls /usr/bin/node-22 | head -1)" /usr/local/bin/node
  ln -sf "$(ls /usr/bin/npm-22 | head -1)" /usr/local/bin/npm
fi
node --version

# Unprivileged service account, no login shell
id dyf >/dev/null 2>&1 || useradd --system --no-create-home --shell /sbin/nologin dyf
mkdir -p /opt/dyf /var/www/dyf /etc/dyf
chown -R dyf:dyf /opt/dyf
chmod 750 /etc/dyf

# Kernel/network hardening
cat >/etc/sysctl.d/90-dyf.conf <<'EOF'
net.ipv4.conf.all.accept_redirects = 0
net.ipv4.conf.all.send_redirects = 0
net.ipv4.conf.all.accept_source_route = 0
net.ipv4.tcp_syncookies = 1
EOF
sysctl --system

systemctl enable nginx
echo "bootstrap complete" > /var/log/dyf-bootstrap.done
