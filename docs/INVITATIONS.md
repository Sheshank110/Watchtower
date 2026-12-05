# WATCHTOWER — Team Invitations Workflow

## 1. Invitation Lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING: Owner/Admin creates invitation
    PENDING --> ACCEPTED: Invitee accepts (email matches)
    PENDING --> REJECTED: Invitee declines
    PENDING --> REVOKED: Owner/Admin revokes
    PENDING --> EXPIRED: 7-day TTL elapsed
```

## 2. Security Guarantees

1. **Hashed Token Storage**: Invitations generate a 32-byte cryptographically random token; only `sha256(rawToken)` is stored in `organization_invitations.token_hash`.
2. **Role Restriction**: Invitations can only assign `ADMIN`, `MEMBER`, `VIEWER`, or `BILLING` — never `OWNER`, preventing privilege escalation via invitation manipulation.
3. **Email Binding**: On acceptance (`POST /api/v1/invitations/accept`) or rejection (`POST /api/v1/invitations/reject`), the backend verifies `authenticatedUser.email === invitation.email` (case-insensitive). A leaked token cannot be claimed by another user account.
4. **Atomic One-Time Consumption**: Inside a Prisma `$transaction`, `OrganizationInvitation.status` is atomically transitioned from `PENDING` to `ACCEPTED` with `updateMany({ where: { id, status: 'PENDING' } })` before creating `OrganizationMember`, preventing race-condition double-accepts.
5. **Duplicate Prevention**: Prevents inviting existing organization members or creating duplicate active `PENDING` invitations for the same email.

## 3. New vs. Existing Users

- **Existing Users**: Sign in and navigate to `/invitations/accept?token=...` to accept or decline immediately.
- **New Users**: Clicking the invitation link prompts registration with `?redirect=/invitations/accept?token=...`, returning them directly to the acceptance screen after account creation.
