# WATCHTOWER — SaaS Multi-Tenancy Architecture

## 1. Tenant Isolation Model

WATCHTOWER isolates every customer organization within a shared PostgreSQL database using a **Defense-in-Depth 3-Layer Isolation Model**:

1. **API & Authorization Layer (`TenantGuard`)**:
   - Validates `:organizationId` route parameters (or `X-Organization-Id` headers) as valid UUIDs.
   - Verifies an active `OrganizationMember` record exists for `(organizationId, userId)` in a non-archived organization (`deletedAt IS NULL`).
   - For `X-Api-Key` requests, strictly enforces `apiKey.organizationId === requestedOrganizationId` (throwing `403 TENANT_MISMATCH` otherwise).
   - Never trusts organization IDs supplied by client state without database-verified membership.
2. **ORM / Query Scoping Layer (`PrismaService.forTenant(organizationId)`)**:
   - Implemented in `packages/database/src/client.ts` via `createTenantPrismaClient(organizationId)`.
   - Wraps `findMany`, `findFirst`, `findFirstOrThrow`, `findUnique`, `count`, `create`, `update`, `updateMany`, `delete`, and `deleteMany` on all tenant-scoped models (`TENANT_SCOPED_MODELS`), automatically injecting `where: { organizationId }` and verifying returned records match `organizationId`.
3. **Database Schema & Optional PostgreSQL Row-Level Security (RLS)**:
   - Every tenant-owned table carries a non-nullable `organization_id` foreign key with composite indices (`[organizationId, ...]`) and `ON DELETE CASCADE` (except `AuditLog.organizationId`, which is nullable strictly for pre-organization user authentication events).

---

## 2. PostgreSQL Row-Level Security (RLS): Implementation & Limitations

In PostgreSQL, Row-Level Security policies can enforce tenant isolation at the storage engine level:

```sql
ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON organization_members
  USING (
    NULLIF(current_setting('app.current_organization_id', true), '') IS NULL
    OR organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  );
```

### Important Architectural Limitations
1. **Connection Pooling**: Prisma maintains a shared connection pool. Setting session-level `SET app.current_organization_id` leaks across pooled queries unless scoped strictly inside a database transaction via `SET LOCAL app.current_organization_id = '...'`.
2. **Cross-Organization Queries**: Operations like `GET /api/v1/organizations` (listing all organizations a user belongs to) or `POST /api/v1/invitations/accept` legitimately query across tenants for a single `userId`.
3. **Superuser Bypass**: Database roles with `BYPASSRLS` or table ownership skip RLS unless `FORCE ROW LEVEL SECURITY` is applied under a least-privilege app role.

Because of these constraints, WATCHTOWER relies on **`TenantGuard` + `createTenantPrismaClient` as mandatory primary enforcement** and treats PostgreSQL RLS as an optional secondary defense inside explicit tenant transactions.

---

## 3. Organization Creation & Switching

- **Atomic Creation**: `POST /api/v1/organizations` (and optional `organizationName` during `POST /api/v1/auth/register`) creates the `Organization`, assigns the creator `OrganizationMember` with role `OWNER`, and writes the `AuditLog` inside a single Prisma `$transaction`.
- **Workspace Switching**: Users belonging to multiple organizations switch active context in the frontend sidebar (`sessionStorage` + React `AuthContext`), which scopes subsequent requests to the selected `organizationId` after backend `TenantGuard` validation.
