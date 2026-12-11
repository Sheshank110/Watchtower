# Agent Security Model & Threat Controls

## Architectural Invariants

1. **Outbound-Only HTTPS Communication**: Agent opens zero inbound TCP/UDP listening sockets.
2. **TLS Verification**: Enabled by default (`tlsVerify: true` / `rejectUnauthorized: true`).
3. **Zero Remote Code Execution (RCE)**: Agent never exposes remote command endpoints or shells. Monitored service/process names are validated against `^[A-Za-z0-9_.@-]+$` and passed via `execFile` without shell interpolation.
4. **Minimum Privilege & Read-Only Collection**: Process monitoring strips CLI flags and env vars; disk collectors inspect capacity metadata only (no user files read); service collectors only inspect state.
5. **Bounded Offline Buffer & Payload Caps**: `OfflineTelemetryQueue` limits retained items (`maxItems: 2880`), age (`maxAgeHours: 24`), and bytes (`maxBytes: 25 MiB`); backend rejects oversized ingestion batches (`413 PAYLOAD_TOO_LARGE`, default 512 KB).
6. **Sanitized Logging**: Structured agent logger redacts token, secret, credential, and Authorization fields automatically.

## Required Host OS Permissions per Collector

- **CPU / Memory / Network / Hardware**: Standard unprivileged user telemetry access.
- **Disk**: Read metadata (`statfs`/WMI volume size) on mounted filesystems; permission-denied mounts are skipped cleanly.
- **Services**: Read-only query access (`Get-Service` on Windows, `systemctl show` on Linux, `launchctl list` on macOS user/daemon domain).
