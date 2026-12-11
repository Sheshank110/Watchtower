# Billing Portal, Tax Profiles & Invoices

Watchtower generates verifiable, audited customer invoices linked to settled `Payment` and `Subscription` rows.

## 1. Configurable Billing & Tax Details (`BillingProfile`)

- Because tax/VAT/GST obligations vary by jurisdiction, Watchtower stores per-organization billing details (`billingName`, `billingEmail`, `taxId`, `taxRatePercent`, `countryCode`, `addressLine`) via `PATCH /api/v1/organizations/:organizationId/billing/profile`.
- When a `payment.succeeded` webhook settles, Watchtower computes:
  - `taxCents = Math.round(subtotalCents * (taxRatePercent / 100))`
  - `totalCents = subtotalCents + taxCents`

## 2. Customer Endpoints & Downloads

- `GET /api/v1/organizations/:organizationId/billing` (`BILLING_READ`)
- `GET /api/v1/organizations/:organizationId/invoices` (`BILLING_READ`)
- `GET /api/v1/organizations/:organizationId/invoices/:invoiceId/download` (`BILLING_READ` -> returns downloadable `%PDF-1.4` invoice document)
- `GET /api/v1/organizations/:organizationId/payments` (`BILLING_READ`)
- **UI**: `/billing`, `/billing/subscription`, `/billing/invoices`.
