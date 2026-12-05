# WATCHTOWER — Phase 2 Security Implementation

## 1. Implemented Security Controls

| Control | Implementation Location | Verification |
| :--- | :--- | :--- |
| **Argon2id Password Hashing** | `apps/api/src/common/utils/crypto.util.ts` | `$argon2id$v=19$m=65536,t=3,p=4` verified in `crypto.util.spec.ts` & E2E tests |
| **Hashed One-Time Tokens** | `AuthService`, `InvitationsService`, `SessionsService` | SHA-256 hashes stored in DB; raw tokens never persisted |
| **Refresh Token Rotation & Reuse Detection** | `apps/api/src/sessions/sessions.service.ts` | Family revocation (`TOKEN_REUSE_DETECTED`) verified in `phase2-auth-tenancy.e2e-spec.ts` |
| **HttpOnly Cookies & Double-Submit CSRF** | `AuthController` + `CsrfGuard` | Verified `403 CSRF_TOKEN_INVALID` without matching `X-CSRF-Token` |
| **Rate Limiting** | `apps/api/src/common/guards/rate-limit.guard.ts` | Redis-backed bucket with memory fallback on auth endpoints |
| **CORS Restriction** | `apps/api/src/main.ts` | Restricted to `CORS_ORIGINS` with `credentials: true` |
| **Tenant Isolation** | `TenantGuard` + `PrismaService.forTenant` | Verified cross-tenant 403 rejection & Prisma scoping |
| **RBAC & Last Owner Protection** | `PermissionsGuard` + `MembershipsService` | Verified per-role matrix and `LAST_OWNER_PROTECTED` |
| **Secret Redaction & Audit Logging** | `AuditService` | Automatic `[REDACTED]` sanitization on sensitive keys |

## 2. Known Limitations & Mitigations

1. **Rate Limiter In-Memory Fallback**: When Redis is unavailable, `RateLimitGuard` falls back to per-process memory. In multi-instance production deployments, Redis must be online so rate limits remain globally synchronized.
2. **TOTP MFA Challenge**: Database fields (`mfaEnabled`, `mfaSecret`, `mfaBackupCodes`) and `loginSchema.totpCode` are prepared, while interactive TOTP enrollment/challenge flows are deferred from Phase 2 scope as noted in the roadmap.
3. **PostgreSQL RLS**: Documented in `SAAS_MULTI_TENANCY.md`; primary enforcement relies on `TenantGuard` + `PrismaService.forTenant` rather than session-global RLS variables due to connection pooling semantics.
