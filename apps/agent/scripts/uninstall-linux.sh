#!/usr/bin/env bash
set -euo pipefail

systemctl disable --now watchtower-agent.service || true
rm -f /etc/systemd/system/watchtower-agent.service
systemctl daemon-reload || true

if [ -f /opt/watchtower-agent/dist/cli/index.js ]; then
  WATCHTOWER_AGENT_DATA_DIR=/var/lib/watchtower-agent node /opt/watchtower-agent/dist/cli/index.js uninstall-cleanup || true
fi

rm -rf /opt/watchtower-agent /var/lib/watchtower-agent
echo "Watchtower Agent stopped and removed."
