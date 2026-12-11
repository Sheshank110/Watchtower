# Agent Troubleshooting Guide

## 1. Enrollment Fails (`401` / `409`)
- **`AGENT_ENROLLMENT_INVALID` / `AGENT_ENROLLMENT_EXPIRED`**: Verify token has not expired or been revoked in `/agents/enroll`.
- **`AGENT_ENROLLMENT_EXHAUSTED`**: Tokens default to `maxUses: 1`. Generate a fresh token or increase `maxUses`.

## 2. Agent Reports `OFFLINE` Despite Running
- Inspect local diagnostics: `node apps/agent/dist/cli/index.js diagnostics`
- Verify outbound HTTPS reachability to `WATCHTOWER_API_URL` and TLS trust store validity.
- Check offline buffer depth via `watchtower-agent status`. Buffered metrics automatically drain on reconnect.

## 3. Authentication Revoked (`401` / `403`)
- If credentials were rotated out-of-band or the agent was revoked in `/agents`, run `watchtower-agent uninstall-cleanup` and re-enroll with a new token.

## 4. Unsupported Platform Metrics
- On Windows, `loadAvg1m/5m/15m` return `null` (`supportsLoadAverage: false`) by design.
- Inside Linux containers without systemd, `systemctl show` reports `unsupported` rather than crashing.
