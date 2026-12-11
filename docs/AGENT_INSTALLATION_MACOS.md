# Watchtower Agent — macOS Installation & Removal Guide

## Prerequisites
- Supported Versions: Modern macOS (Apple Silicon arm64 / Intel x64) with `launchd`
- Runtime: Node.js 20+ (LTS)

## 1. Automated Installation (`launchd`)

```bash
sudo bash ./apps/agent/scripts/install-macos.sh "<YOUR_ENROLLMENT_TOKEN>" "https://api.your-watchtower.example.com/api/v1"
```

Installs to `/usr/local/opt/watchtower-agent`, enrolls the host into macOS Keychain (`security add-generic-password`) or restrictive `0600` file, and loads `/Library/LaunchDaemons/io.watchtower.agent.plist`.

## 2. Service Control

```bash
sudo launchctl start io.watchtower.agent
sudo launchctl stop io.watchtower.agent
tail -f /var/log/watchtower-agent.log
```

## 3. Clean Uninstallation

```bash
sudo bash ./apps/agent/scripts/uninstall-macos.sh
```

## 4. Platform Limitations on macOS
- `launchctl list` inspects launchd jobs visible in the daemon's execution domain; SIP-protected or per-user GUI session agents outside the root domain may report `not_found`.
