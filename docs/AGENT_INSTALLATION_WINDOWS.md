# Watchtower Agent — Windows Installation & Removal Guide

## Prerequisites
- Supported OS: Windows 10, Windows 11, Windows Server 2019 / 2022 (x64)
- Runtime: Node.js 20+ (LTS)
- Valid organization enrollment token issued via `/agents/enroll`

## 1. Automated Installation (PowerShell)

```powershell
powershell -ExecutionPolicy Bypass -File .\apps\agent\scripts\install-windows.ps1 `
  -EnrollmentToken "<YOUR_ENROLLMENT_TOKEN>" `
  -ApiUrl "https://api.your-watchtower.example.com/api/v1"
```

What this performs:
1. Copies built agent bundle (`apps/agent/dist`) to `%ProgramFiles%\Watchtower\Agent`.
2. Creates `%ProgramData%\Watchtower\Agent` for config, DPAPI credential storage, and bounded offline queue.
3. Enrolls the host (`watchtower-agent enroll`) and protects credentials using Windows DPAPI (`ProtectedData` `CurrentUser` scope).
4. Registers scheduled task `WatchtowerAgent` under `NT AUTHORITY\LOCAL SERVICE`.

## 2. Service Management & Diagnostics

```powershell
# Start / Stop background agent task
Start-ScheduledTask -TaskName "WatchtowerAgent"
Stop-ScheduledTask -TaskName "WatchtowerAgent"

# Inspect live status & capabilities on host
node "%ProgramFiles%\Watchtower\Agent\cli\index.js" status
node "%ProgramFiles%\Watchtower\Agent\cli\index.js" diagnostics
```

## 3. Clean Uninstallation

```powershell
powershell -ExecutionPolicy Bypass -File .\apps\agent\scripts\uninstall-windows.ps1
```

Removes the scheduled task, securely overwrites DPAPI credential files (`uninstall-cleanup`), and deletes install/data directories.

## 4. Platform Limitations on Windows
- POSIX 1m / 5m / 15m load averages (`os.loadavg`) are unsupported by Windows and intentionally reported as `null` with `supportsLoadAverage: false` (never fabricated as `0`).
- Read-only `Get-Service` inspection requires service query permission for the running account.
