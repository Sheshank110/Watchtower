# Subscription Plans & Entitlements

Watchtower manages commercial tiers centrally inside [entitlements.service.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/api/src/billing/entitlements.service.ts) and the `Plan` / `Subscription` Prisma tables.

## 1. Tier Matrix

| Tier | Monthly | Yearly | Monitors | Min Interval | Agents | Apps | Network Devices | Retention |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `FREE` | \$0 | \$0 | 5 | 60s | 1 | 2 | 2 | 7d |
| `STARTER` | \$19 | \$190 | 25 | 30s | 5 | 10 | 10 | 30d |
| `PRO` | \$49 | \$490 | 100 | 30s | 25 | 50 | 50 | 90d |
| `BUSINESS` | \$149 | \$1490 | 500 | 15s | 150 | 250 | 250 | 180d |
| `ENTERPRISE` | \$499 | \$4990 | 2500 | 10s | 1000 | 1000 | 1000 | 365d |

## 2. Subscription Lifecycle

- Organizations without an active row are lazily provisioned onto `FREE` (`getOrProvisionSubscription`).
- Upgrades occur strictly after verified payment settlement (`PaymentStatus.SUCCEEDED`).
- Downgrades to `FREE` or scheduled cancellations (`cancelAtPeriodEnd: true`) preserve existing customer monitoring data cleanly without destructive deletion.
