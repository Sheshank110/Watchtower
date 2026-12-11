# Signed Webhook Notifications

Watchtower dispatches cryptographically signed JSON webhook events for alert triggers, escalations, and incident recoveries ([notification.dispatcher.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/packages/monitoring/src/notification.dispatcher.ts)).

## 1. Signature Format (`X-Watchtower-Signature`)

Every outbound request carries:
- `X-Watchtower-Event`: Alert/incident event identifier (e.g., `MONITOR_DOWN`, `CHANNEL_TEST`).
- `X-Watchtower-Signature`: `t=<unix_seconds>,v1=<hex_hmac_sha256>` computed over `${t}.${rawJsonBody}` using the channel's secret (`wt_whsec_...`).

Receivers should verify `v1` in constant time and reject stale timestamps (default 300s window).

## 2. SSRF Protection & Secret Rotation

- Destination URLs are validated with `validateWebhookDestination`: HTTPS is required in standard mode, embedded URL credentials are forbidden, and private/loopback/reserved IPs are rejected unless `ALLOW_PRIVATE_NETWORK_TARGETS=true`.
- Administrators can rotate secrets anytime via `POST /api/v1/organizations/:organizationId/notification-channels/:channelId/rotate-secret`, receiving the new `rawWebhookSecret` once while Watchtower stores only its SHA-256 hash and AES-256-GCM ciphertext.
