# Analytics & Historical Reporting

Watchtower computes availability metrics, response-time distributions, MTTA, and MTTR exclusively from persisted PostgreSQL telemetry ([analytics.engine.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/packages/monitoring/src/analytics.engine.ts)).

## 1. Methodology & Non-SLA Disclaimer

- **Sample Observation Ratio**: `websiteUptimePercent`, `apiUptimePercent`, `serverAvailabilityPercent`, and `applicationAvailabilityPercent` measure `(successfulSamples / totalRecordedSamples) * 100`. When a category has zero samples in the selected period, Watchtower returns `null` rather than fabricating metrics.
- **Explicit Disclaimer**: Every analytics payload and generated report includes `methodologyNote` clarifying that observed monitoring ratios do not constitute a contractual SLA guarantee.

## 2. Time Filtering & Export Formats

- Supported presets: `24h`, `7d`, `30d`, `90d`, and `custom` (`from`/`to` ISO timestamps) with customer-selected `timezone`.
- **Reports**: `POST /api/v1/organizations/:organizationId/reports` persists an immutable `Report` snapshot.
- **Downloads**: `GET /api/v1/organizations/:organizationId/reports/:reportId/export?format=CSV|PDF|JSON` generates RFC-4180 CSV or standalone `%PDF-1.4` binary documents.
