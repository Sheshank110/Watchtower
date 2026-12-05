# WATCHTOWER — API Key Management

## 1. Key Format & Cryptographic Storage

- **Format**: `wt_live_<40 Base62 random characters>`
- **Prefix**: First 16 characters (`wt_live_XXXXXXXX`) stored in `api_keys.key_prefix` for visual identification in dashboards and audit logs.
- **Hash Storage**: Full raw key is hashed with `SHA-256` before persistence (`api_keys.key_hash`). The raw secret is returned **once** upon creation or rotation and is never stored or logged anywhere in plaintext.

## 2. Permission Scopes & Privilege Escalation Prevention

Assignable API key scopes (`ASSIGNABLE_API_KEY_SCOPES` in `@watchtower/shared`):
- `organization:read`
- `member:read`
- `audit:read`
- `monitor:read`
- `monitor:write`
- `incident:read`
- `incident:manage`

When creating an API key (`POST /api/v1/organizations/:organizationId/api-keys`), `ApiKeysService` validates that every requested scope is both in `ASSIGNABLE_API_KEY_SCOPES` **and** included in the caller's own granted permissions.

## 3. Authentication, Rotation & Revocation

- **Authentication (`AuthGuard`)**: Clients supply `X-Api-Key: wt_live_...`. `AuthGuard` hashes the header, verifies `revokedAt IS NULL`, `expiresAt > NOW()`, and active organization status, and updates `lastUsedAt`.
- **Tenant & Scope Enforcement**: `TenantGuard` validates `apiKey.organizationId === requestedOrganizationId` (rejecting mismatches with `403 TENANT_MISMATCH`), and `PermissionsGuard` enforces `apiKey.scopes`.
- **Atomic Rotation**: `POST /api/v1/organizations/:organizationId/api-keys/:keyId/rotate` revokes the previous key (`revokedAt`, `revokedById`) and creates the successor key (`rotatedFromId`) in a single `$transaction`.
- **Immediate Revocation**: `DELETE /api/v1/organizations/:organizationId/api-keys/:keyId` sets `revokedAt` immediately; subsequent requests fail with `401 Unauthorized`.
