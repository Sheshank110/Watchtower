# Agent Enrollment Workflow & Token Lifecycle

## Overview

Watchtower separates human dashboard authentication from machine agent enrollment via bounded, hashed, single-use (or explicitly count-capped) enrollment tokens.

## Flow

1. Organization `OWNER`, `ADMIN`, or `MEMBER` generates an enrollment token (`POST /api/v1/organizations/:organizationId/agents/enrollment-tokens`) specifying `name`, `expiresInMinutes` (5..10080), and `maxUses` (1..100).
2. Server generates `wt_enr_<40 base62 chars>`, persists **only** `tokenHash` (`SHA-256`) + `tokenPrefix`, and returns `rawToken` once.
3. Host runs `watchtower-agent enroll --token <token> --api <url>`.
4. Agent sends hardware & OS profile to `POST /api/v1/agents/enroll`.
5. Inside an atomic database transaction (`agent-enrollment.service.ts`), PostgreSQL executes `UPDATE agent_enrollment_tokens SET used_count = used_count + 1 WHERE ... AND used_count < max_uses` to eliminate concurrent race reuse.
6. Backend provisions the `Agent` record (`status: PENDING`) and an `ACTIVE` `AgentCredential` (`wt_agt_<44 base62 chars>`, stored hashed as `SHA-256`), returning the credential once to the host.
