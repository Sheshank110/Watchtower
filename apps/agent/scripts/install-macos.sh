#!/usr/bin/env bash
set -euo pipefail

TOKEN="${1:-}"
API_URL="${2:-https://api.watchtower.example.com/api/v1}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_DIR="/Library/Application Support/Watchtower/Agent"

if [ -z "$TOKEN" ]; then
  echo "Usage: sudo $0 <ENROLLMENT_TOKEN> [API_URL]"
  exit 1
fi

mkdir -p /usr/local/opt/watchtower-agent "$DATA_DIR"
cp -R "$SCRIPT_DIR/../dist" /usr/local/opt/watchtower-agent/
chmod 700 "$DATA_DIR"

WATCHTOWER_AGENT_DATA_DIR="$DATA_DIR" node /usr/local/opt/watchtower-agent/dist/cli/index.js enroll --token "$TOKEN" --api "$API_URL"

cp "$SCRIPT_DIR/../packaging/io.watchtower.agent.plist" /Library/LaunchDaemons/io.watchtower.agent.plist
launchctl load -w /Library/LaunchDaemons/io.watchtower.agent.plist
echo "Watchtower Agent enrolled and loaded via launchd."
