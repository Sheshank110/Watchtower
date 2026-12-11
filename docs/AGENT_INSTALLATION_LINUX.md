# Watchtower Agent — Linux Installation & Removal Guide

## Prerequisites
- Supported Distributions: Ubuntu 22.04/24.04 LTS, Debian 12+, RHEL 8/9 & Rocky/Alma Linux with `systemd`
- Runtime: Node.js 20+ (LTS)

## 1. Automated Installation (`systemd`)

```bash
sudo bash ./apps/agent/scripts/install-linux.sh "<YOUR_ENROLLMENT_TOKEN>" "https://api.your-watchtower.example.com/api/v1"
```

What this performs:
1. Creates unprivileged system account `watchtower` (`--no-create-home`, `/usr/sbin/nologin`).
2. Installs bundle to `/opt/watchtower-agent` and provisions `/var/lib/watchtower-agent` (`chmod 700`).
3. Executes enrollment as `watchtower` user; stores credentials via `secret-tool` (if available) or `0600` protected file.
4. Installs [watchtower-agent.service](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/agent/packaging/watchtower-agent.service) with `NoNewPrivileges=true`, `ProtectSystem=strict`, `PrivateTmp=true`.

## 2. Service Control & Logs

```bash
sudo systemctl status watchtower-agent
sudo systemctl start watchtower-agent
sudo systemctl stop watchtower-agent
sudo journalctl -u watchtower-agent -f
```

## 3. Clean Uninstallation

```bash
sudo bash ./apps/agent/scripts/uninstall-linux.sh
```
