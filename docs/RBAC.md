# WATCHTOWER — Role-Based Access Control (RBAC)

## 1. Centralized Permission Model

Permissions are defined once in `@watchtower/shared` (`packages/shared/src/permissions/index.ts`) and synchronized to PostgreSQL `permissions` and `role_permissions` tables via `packages/database/src/seed.ts`.

### Roles

| Role | Scope & Authority |
| :--- | :--- |
| **OWNER** | Full organization control: update/delete org, manage all members and roles (including other owners), invite users, manage API keys, read audit logs, manage monitoring & billing. |
| **ADMIN** | Operational admin: update org details, invite `ADMIN`/`MEMBER`/`VIEWER`/`BILLING`, manage non-owner member roles, manage API keys, read audit logs, manage monitoring resources. Cannot delete org or demote/remove `OWNER`. |
| **MEMBER** | Standard contributor: read org & members, create/manage monitoring resources & incidents (Phases 3–6). Cannot modify org settings, invite users, or manage API keys. |
| **VIEWER** | Read-only observer: view organization details, members, monitors, and incidents. Cannot mutate any workspace configuration. |
| **BILLING** | Billing specialist: view organization & manage billing/subscriptions (Phase 8). |

---

## 2. Permission Matrix

| Permission Code | OWNER | ADMIN | MEMBER | VIEWER | BILLING |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `organization:read` | ✓ | ✓ | ✓ | ✓ | ✓ |
| `organization:update` | ✓ | ✓ | — | — | — |
| `organization:delete` | ✓ | — | — | — | — |
| `member:read` | ✓ | ✓ | ✓ | ✓ | — |
| `member:update_role` | ✓ | ✓ (non-owner) | — | — | — |
| `member:remove` | ✓ | ✓ (non-owner) | — | — | — |
| `invitation:read` | ✓ | ✓ | — | — | — |
| `invitation:create` | ✓ | ✓ | — | — | — |
| `invitation:revoke` | ✓ | ✓ | — | — | — |
| `api_key:read` | ✓ | ✓ | — | — | — |
| `api_key:create` | ✓ | ✓ | — | — | — |
| `api_key:rotate` | ✓ | ✓ | — | — | — |
| `api_key:revoke` | ✓ | ✓ | — | — | — |
| `audit:read` | ✓ | ✓ | — | — | — |

---

## 3. Backend Enforcement & Safeguards

- **Decorators & Guards**: Controllers declare `@RequirePermissions(...)` and run `@UseGuards(AuthGuard, TenantGuard, PermissionsGuard)`.
- **Last Owner Protection**: `MembershipsService` verifies that at least one `OWNER` remains in the organization before permitting role demotion or member removal (`400 LAST_OWNER_PROTECTED`).
- **Hierarchy Guard**: Only an `OWNER` may promote a member to `OWNER` or modify/remove an existing `OWNER`.
- **Frontend Alignment**: Navigation items and action buttons use `hasPermission()` from `AuthContext` for clean UX, while all security enforcement occurs on the NestJS backend.
