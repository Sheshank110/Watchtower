# Monitor Types Implemented (Phase 3)

## 1. Website Monitoring (`HTTP`, `HTTPS`)
- Executes `GET` probes using Node's `http` / `https` transports with custom pinned IP `lookup`.
- Evaluates configurable `expectedStatusCodes` (default `[200]`), latency (`responseTimeMs`), DNS lookup latency, TCP connect latency, and TLS handshake latency.
- Enforces configurable `timeoutMs` (1,000ms–30,000ms) and streams responses with a strict byte ceiling (`MAX_HTTP_RESPONSE_BYTES`, default 1 MB) without storing response bodies.
- Redirect handling is disabled by default (`followRedirects: false`); when enabled, each `Location` redirect hop (up to 3 hops) is re-validated through `validateMonitorTarget`.

## 2. API Endpoint Monitoring (`API`)
- Supports REST/HTTP `GET` endpoint monitoring with strict URL validation, timeout enforcement, and configurable status code arrays.
- Deliberately restricts arbitrary scripting and unvalidated request payloads in Phase 3.

## 3. SSL / TLS Certificate Monitoring (`SSL_CERTIFICATE`)
- Connects over TLS with SNI (`servername`) and extracts peer X.509 certificate metadata (`issuer`, `subject`, `validFrom`, `validTo`, `daysRemaining`, `serialNumber`, `fingerprintSha256`).
- Verifies chain authorization, expiration (`isExpired`), and hostname matching (`tls.checkServerIdentity`).
- Stores metadata in `ssl_certificates` and never handles or persists private keys.

## 4. DNS Resolution Monitoring (`DNS`)
- Supports `A`, `AAAA`, `CNAME`, `MX`, and `TXT` record lookups via `node:dns/promises`.
- Reports `DNS_NO_RECORDS` when empty, or `DNS_RECORD_MISMATCH` if `expectedDnsValues` are configured and missing from resolved results.

## 5. Authorized TCP Port Connectivity (`TCP_PORT`)
- Performs single-port TCP handshake probes (`net.createConnection` using pinned IP resolution) against explicitly configured authorized host/port targets (`1..65535`).
- Distinguishes `SUCCESS`, `FAILURE` (`ECONNREFUSED`), `TIMEOUT`, and `ERROR` (`TARGET_VALIDATION_FAILED`).
- Broad port scanning and private network sweeping remain strictly prohibited.
