# WATCHTOWER — Authentication & Session Architecture

## 1. Overview

WATCHTOWER implements a commercial-grade authentication system using **Argon2id** password hashing, short-lived signed JWT access credentials, rotating opaque refresh tokens with **token family reuse detection**, server-side session revocation, one-time hashed email verification tokens, and one-time password recovery tokens.

---

## 2. Password Hashing & Strength Policy

- **Algorithm**: `Argon2id` (`argon2` native binding)
  - Memory cost: `65,536 KiB` (64 MiB)
  - Time cost: `3` iterations
  - Parallelism: `4` threads
- **Password Strength Policy** (`packages/validators/src/auth.validator.ts`):
  - Minimum 8 characters, maximum 128 characters
  - At least 1 uppercase letter, 1 lowercase letter, 1 digit, and 1 special character

---

## 3. Session & Refresh Token Rotation Lifecycle

1. **Login / Registration**:
   - Backend creates a `UserSession` row in PostgreSQL with a `tokenFamily` UUID, `generation = 1`, and SHA-256 hash of a 48-byte cryptographically random refresh token.
   - Backend signs a 15-minute (`900s`) HS256 JWT access token embedding `{ sub: userId, sid: sessionId, email, type: 'access' }`.
   - For browsers, credentials are set in cookies:
     - `wt_access_token` (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` when `COOKIE_SECURE=true` or production)
     - `wt_refresh_token` (`HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`)
     - `wt_csrf_token` (readable double-submit token, `SameSite=Lax`, `Path=/`)
2. **Server-Side Session Verification (`AuthGuard`)**:
   - On every authenticated request, `AuthGuard` verifies the JWT signature and checks PostgreSQL `UserSession` (`revokedAt IS NULL AND expiresAt > NOW()`) and `User` (`isActive = true AND deletedAt IS NULL`).
   - Revoking a session or resetting a password immediately invalidates the access token on the next request.
3. **Refresh Token Rotation & Reuse Detection (`SessionsService.rotateRefreshToken`)**:
   - Calling `POST /api/v1/auth/refresh` marks the current `UserSession` row as `revokedReason = 'ROTATED'` and atomically creates a successor `UserSession` (`generation + 1`) in the same `tokenFamily`.
   - If a previously rotated refresh token is presented again, WATCHTOWER treats it as **token theft/replay**, immediately revokes every active session in that `tokenFamily` (`revokedReason = 'TOKEN_REUSE_DETECTED'`), records a critical audit log (`auth.refresh_token_reuse_detected`), and dispatches a security alert email.

---

## 4. Email Verification & Password Recovery

- **Email Verification (`EmailVerificationToken`)**:
  - 32-byte random token; stored exclusively as SHA-256 hash (`tokenHash`).
  - Expires in 24 hours; single-use (`usedAt` checked and updated atomically).
  - Resend endpoint (`POST /api/v1/auth/resend-verification`) returns a generic response to prevent email enumeration.
- **Password Recovery (`PasswordResetToken`)**:
  - `POST /api/v1/auth/forgot-password` returns a generic 200 response regardless of whether the email exists.
  - 32-byte random token stored as SHA-256 hash; expires in 60 minutes.
  - Consuming a reset token (`POST /api/v1/auth/reset-password`) updates `passwordHash`, sets `passwordChangedAt`, consumes the token, and revokes **all** active `UserSession` records for the user inside a single Prisma `$transaction`.
