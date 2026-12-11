# Agent Authentication, Credential Rotation & Revocation

## Independent Machine Identity

- Agents never use customer browser cookies, JWT user sessions, or localStorage secrets.
- Every enrolled agent receives its own unique `Agent` UUID (`X-Agent-Id`) and credential secret `wt_agt_...` (`X-Agent-Credential` / `X-Agent-Secret` header or `Authorization: Agent <secret>`).
- Server persistence stores only `credentialHash` (`SHA-256`) and `keyPrefix` (`agent_credentials`), verified in constant time (`constantTimeEquals`) by `AgentAuthGuard`.

## OS-Protected Credential Storage (`apps/agent`)

- **Windows**: Encrypted via Windows DPAPI (`ProtectedData::Protect`, `CurrentUser` scope) into `agent.credentials.json`.
- **macOS**: Stored in macOS Keychain under service `watchtower-monitoring-agent`.
- **Linux**: Stored via `secret-tool` (Secret Service / libsecret) when installed, falling back cleanly to restrictive `0600` filesystem mode inside `0700` data directory.

## Rotation & Revocation

- **Rotation**: Triggered either by an administrator (`POST /organizations/:organizationId/agents/:agentId/rotate-credentials`) or proactively by the host (`POST /api/v1/agents/rotate-credentials` / `watchtower-agent rotate-credentials`). Prior `ACTIVE` credentials immediately move to `ROTATED` and stop authenticating.
- **Revocation**: `POST /organizations/:organizationId/agents/:agentId/revoke` transitions the agent to `REVOKED`, marks all credentials `REVOKED`, resolves open offline incidents, and halts the running daemon cleanly upon `401`/`403`.
