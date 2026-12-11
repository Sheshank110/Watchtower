# Security Detection Rules

Watchtower supports transparent, configurable threshold-and-window security detection rules per organization (`SecurityDetectionRule`, `SecurityDetection`).

## 1. Out-of-the-Box Detection Rules

`ensureDefaultSecurityRules(prisma, organizationId)` provisions 7 default baseline rules automatically for each organization:

1. `REPEATED_AUTH_FAILURES` — Threshold 5 in 300s (`AUTH_LOGIN_FAILED`, `AUTH_INVALID_CREDENTIALS`), Severity `HIGH`.
2. `REPEATED_AGENT_AUTH_FAILURES` — Threshold 5 in 300s (`AGENT_AUTH_FAILED`, `AGENT_CREDENTIAL_INVALID`), Severity `HIGH`.
3. `UNEXPECTED_AGENT_REVOCATION` — Threshold 1 in 300s (`AGENT_REVOKED`), Severity `MEDIUM`.
4. `SECURITY_EVENT_SPIKE` — Threshold 10 `HIGH`/`CRITICAL` events in 300s, Severity `HIGH`.
5. `REPEATED_APPLICATION_FAILURES` — Threshold 5 in 300s (`APPLICATION_DOWN`, `JOB_FAILED`), Severity `MEDIUM`.
6. `ORG_SECURITY_CHANGES` — Threshold 1 in 60s (`API_KEY_CREATED`, `MEMBER_ROLE_UPDATED`, `SECURITY_RULE_UPDATED`), Severity `LOW`.
7. `SERVICE_AVAILABILITY_CHANGES` — Threshold 3 in 300s (`SERVICE_STOPPED`, `SNMP_DEVICE_DOWN`), Severity `MEDIUM`.

## 2. Deduplication & Cooldown Behavior

When a normalized `SecurityEvent` crosses a rule's `threshold` inside `windowSeconds`:

- If an `OPEN` or `TRIGGERED` `SecurityDetection` already exists for that rule, Watchtower increments `eventCount` and refreshes `lastEventAt` without opening duplicate detections or incidents.
- If a prior detection's `cooldownUntil` timestamp is still in the future, repeated bursts are suppressed until the cooldown elapses.
- When triggered, Watchtower atomically creates both the `SecurityDetection` and a linked `Incident` (`securityDetectionId`), setting `processingStatus = ALERTED`.

## 3. Non-Remediation Boundary

Watchtower's Phase 5 engine records auditable alerts and incidents only. It intentionally performs **no** automated firewall blocking, account lockouts outside auth rate limits, process killing, or destructive remediation.
