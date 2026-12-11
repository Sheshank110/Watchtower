#!/usr/bin/env bash
set -euo pipefail

TOKEN="${1:-}"
API_URL="${2:-https://api.watchtower.example.com/api/v1}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ -z "$TOKEN" ]; then
  echo "Usage: sudo $0 <ENROLLMENT_TOKEN> [API_URL]"
  exit 1
fi

id -u watchtower &>/dev/null || useradd --system --no-create-home --shell /usr/sbin/nologin watchtower
mkdir -p /opt/watchtower-agent /var/lib/watchtower-agent
cp -R "$SCRIPT_DIR/../dist" /opt/watchtower-agent/
chown -R watchtower:watchtower /opt/watchtower-agent /var/lib/watchtower-agent
chmod 700 /var/lib/watchtower-agent

su -s /bin/sh watchtower -c "WATCHTOWER_AGENT_DATA_DIR=/var/lib/watchtower-agent node /opt/watchtower-agent/dist/cli/index.js enroll --token '$TOKEN' --api '$API_URL'"

cp "$SCRIPT_DIR/../packaging/watchtower-agent.service" /etc/systemd/system/watchtower-agent.service
systemctl daemon-reload
systemctl enable --now watchtower-agent.service
echo "Watchtower Agent enrolled and started via systemd."
