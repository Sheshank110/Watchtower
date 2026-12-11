#!/usr/bin/env bash
set -euo pipefail

launchctl unload -w /Library/LaunchDaemons/io.watchtower.agent.plist || true
rm -f /Library/LaunchDaemons/io.watchtower.agent.plist

if [ -f /usr/local/opt/watchtower-agent/dist/cli/index.js ]; then
  WATCHTOWER_AGENT_DATA_DIR="/Library/Application Support/Watchtower/Agent" \
    node /usr/local/opt/watchtower-agent/dist/cli/index.js uninstall-cleanup || true
fi

rm -rf /usr/local/opt/watchtower-agent "/Library/Application Support/Watchtower/Agent"
echo "Watchtower Agent unloaded and uninstalled."
