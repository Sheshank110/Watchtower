# WATCHTOWER — Changelog

## [0.2.0] — Phase 2: Authentication, Authorization & Multi-Tenant SaaS Infrastructure

### Added
- **Database Schema & Migrations (`packages/database`)**:
  - Added `UserSession`, `EmailVerificationToken`, `PasswordResetToken`, `Permission`, `RolePermission`, and `InvitationStatus` enum.
  - Upgraded `User`, `OrganizationInvitation`, `ApiKey`, and `AuditLog` models for hashed token storage, key rotation tracking, and nullable pre-org audit events.
  - Created Prisma migration `20261205114044_init_phase2_auth_multitenancy` and expanded `seed.ts` with RBAC permissions and role mappings.
  - Expanded `createTenantPrismaClient` in `packages/database/src/client.ts` to cover `findMany`, `findFirst`, `findUnique`, `count`, `create`, `update`, `updateMany`, `delete`, `deleteMany`.
- **Shared Permissions & Validation (`packages/shared`, `packages/validators`)**:
  - Centralized `Permissions`, `ROLE_PERMISSIONS`, `ASSIGNABLE_API_KEY_SCOPES`, and cookie/CSRF constants.
  - Added Zod validation schemas for password policy, email verification, password recovery, user profile/password updates, organizations, memberships, invitations, and API keys.
- **NestJS Backend Modules (`apps/api`)**:
  - `AuthModule`: Registration with transactional initial organization creation, Argon2id login, refresh token rotation & reuse detection, logout/logout-all, email verification, password reset.
  - `UsersModule`, `SessionsModule`, `OrganizationsModule`, `MembershipsModule`, `InvitationsModule`, `ApiKeysModule`, `PermissionsModule`, `AuditModule`, `EmailModule`.
  - Security guards: `AuthGuard` (JWT cookie/Bearer & `X-Api-Key`), `TenantGuard`, `PermissionsGuard`, `CsrfGuard`, and `RateLimitGuard`.
- **Email & Local Infrastructure**:
  - Added `EmailModule` with `SmtpEmailAdapter` (`nodemailer`) and `ConsoleEmailAdapter`.
  - Added `mailpit` service (`axllent/mailpit`) to `infrastructure/compose/docker-compose.dev.yml`.
- **Frontend Auth & Workspace UI (`apps/web`)**:
  - Added `AuthProvider` and CSRF-aware `apiRequest` client with silent refresh.
  - Public pages: `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`, `/invitations/accept`.
  - Authenticated pages: `/dashboard`, `/settings/profile`, `/settings/security`, `/settings/organizations`, `/settings/team`, `/settings/api-keys`.
  - Updated `AppSidebar` with live workspace switcher, permission-aware navigation, and Sign Out.
- **Testing & Documentation**:
  - Added backend unit tests (`crypto.util.spec.ts`, `permissions.guard.spec.ts`, `csrf.guard.spec.ts`), frontend unit test (`password-strength-meter.spec.tsx`), PostgreSQL Supertest E2E suite (`phase2-auth-tenancy.e2e-spec.ts`), and Playwright browser E2E suite (`auth-org-flows.spec.ts`).
  - Added Phase 2 documentation suite in `docs/` (`AUTHENTICATION.md`, `SAAS_MULTI_TENANCY.md`, `RBAC.md`, `INVITATIONS.md`, `API_KEY_MANAGEMENT.md`, `EMAIL_CONFIGURATION.md`, `SECURITY_IMPLEMENTATION.md`, `PHASE_2_REPORT.md`).

## [0.1.0] — Phase 1: Project Foundation
- Established pnpm + Turborepo monorepo (`apps/web`, `apps/api`, `packages/shared`, `packages/validators`, `packages/database`, `packages/config`), Docker development stack, Prisma schema, health probes, and base dashboard UI.
