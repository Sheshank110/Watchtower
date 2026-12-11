# Payment Gateway Integration (Test/Sandbox Mode)

Watchtower implements a provider-agnostic checkout and cryptographic webhook verification architecture ([payment-gateway.adapter.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/api/src/billing/payment-gateway.adapter.ts), [billing.service.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/api/src/billing/billing.service.ts)).

## 1. Supported Providers & PCI Hygiene

- Supported providers: `SANDBOX` (Watchtower built-in test mode), `STRIPE` (Stripe-style `stripe-signature: t=...,v1=...` HMAC-SHA256), and `RAZORPAY` (`x-razorpay-signature` HMAC-SHA256).
- **Zero Card Data Storage**: Watchtower never collects, transmits, or stores raw credit card numbers or CVV codes. All flows rely on tokenized provider order IDs and hosted checkout URLs.

## 2. Webhook Verification & Idempotency

1. `POST /api/v1/organizations/:organizationId/subscription/checkout` creates a `Payment` in `PENDING` state and **never** grants paid entitlements immediately.
2. `POST /api/v1/webhooks/payments/:provider` validates the cryptographic HMAC signature against raw request bytes (`rawBody: true`), rejecting invalid signatures with `401 WEBHOOK_SIGNATURE_INVALID`.
3. `PaymentWebhookEvent` enforces a unique constraint `@@unique([provider, externalEventId])` so replayed webhooks return `{ idempotentDuplicate: true, processed: false }` without duplicate upgrades or duplicate invoices.
4. Failed payments mark `Payment.status = FAILED` and set `Subscription.status = PAST_DUE` with a 7-day `gracePeriodEndsAt`.

> Note: Production live payment credentials are intentionally withheld in Phase 6 and reserved for Phase 7 production release.
