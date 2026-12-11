# WATCHTOWER — Email Infrastructure & Local Testing

## 1. Architecture

`EmailModule` (`apps/api/src/email/`) abstracts email delivery behind an `EmailAdapter` interface (`send(message): Promise<EmailDeliveryResult>`):
- **`SmtpEmailAdapter`**: Uses `nodemailer` to transmit transactional emails over SMTP (Mailpit locally, or SES/Postmark/Resend/SendGrid SMTP in production).
- **`console` Provider (`EMAIL_PROVIDER=console`)**: Logs delivery metadata without opening SMTP sockets (used in automated unit/integration tests alongside an in-memory capture buffer in non-production environments).

Email delivery errors are caught, logged with warnings, and returned cleanly so transient SMTP outages never leave authentication transactions half-committed or crash API endpoints.

---

## 2. Transactional Email Workflows

1. **Account Verification**: Triggered on registration and resend requests (`/verify-email?token=...`).
2. **Password Recovery**: Triggered on forgot-password requests (`/reset-password?token=...`).
3. **Team Invitations**: Triggered when an Owner or Admin invites a colleague (`/invitations/accept?token=...`).
4. **Security Alerts**: Triggered on password resets, password changes, and refresh token reuse detection.
5. **Monitoring & Operational Alerts (Phase 6)**: Dispatched via `NotificationsModule` (`EMAIL` destination channels and `AlertRules`) for Monitor DOWN/Recovered, Agent Offline/Recovered, Application Failure, SSL Expiry Warnings, Critical Incidents, and Billing events.

---

## 3. Local Development Testing with Mailpit

`infrastructure/compose/docker-compose.dev.yml` includes **Mailpit** (`axllent/mailpit`):
- **SMTP Port**: `localhost:1025`
- **Web Inbox UI**: `http://localhost:8025`

Ensure `.env` sets:
```env
EMAIL_PROVIDER=smtp
SMTP_HOST=localhost
SMTP_PORT=1025
SMTP_SECURE=false
SMTP_FROM=Watchtower Security <no-reply@watchtower.local>
```
Start Mailpit via Docker Compose:
```bash
docker compose -f infrastructure/compose/docker-compose.dev.yml up -d mailpit
```
All registration verification links, password reset links, and team invitation emails appear instantly in `http://localhost:8025`.
