# WATCHTOWER — Environment Variables Specification

All environment variables in WATCHTOWER are strictly validated at application startup using **Zod** (`packages/validators/src/env.validator.ts`). Missing or invalid configuration variables halt process bootstrap immediately with clear descriptive errors.

---

## 1. Environment Variables Dictionary

| Variable Name | Type | Default Value | Description & Purpose |
| :--- | :---: | :--- | :--- |
| `NODE_ENV` | String | `development` | Runtime environment: `development`, `production`, or `test`. |
| `PORT` | Number | `4000` | Port on which the NestJS backend API listens. |
| `API_HOST` | String | `0.0.0.0` | Host interface to bind the API server. |
| `CORS_ORIGINS` | String | `http://localhost:3000,...` | Comma-separated list of allowed CORS origins. |
| `NEXT_PUBLIC_API_URL` | String | `http://localhost:4000/api/v1` | Public API endpoint accessed by client-side browser code. |
| `NEXT_PUBLIC_WS_URL` | String | `ws://localhost:4000/ws/telemetry` | WebSocket gateway URL for real-time telemetry streaming. |
| `DATABASE_URL` | String | `postgresql://...` | Full PostgreSQL connection URI including credentials, host, port, and database name. |
| `DB_USER` | String | `watchtower` | PostgreSQL username (used by Docker Compose). |
| `DB_PASSWORD` | String | `watchtower_dev_secret` | PostgreSQL password (used by Docker Compose). |
| `DB_NAME` | String | `watchtower` | PostgreSQL database name (used by Docker Compose). |
| `DB_PORT` | Number | `5432` | PostgreSQL external port. |
| `REDIS_URL` | String | `redis://localhost:6379/0` | Redis connection URL for caching and BullMQ queues. |
| `REDIS_HOST` | String | `localhost` | Redis host. |
| `REDIS_PORT` | Number | `6379` | Redis port. |
| `REDIS_PASSWORD` | String | *(empty)* | Optional Redis authentication password. |
| `JWT_SECRET` | String | *(dev secret)* | 256-bit secret string used to sign and verify user JWT sessions (Min: 32 chars). |
| `JWT_EXPIRES_IN` | String | `7d` | Token lifetime for user authentication sessions. |
| `ENCRYPTION_KEY` | String | *(64 hex chars)* | Exactly 32-byte (64-char hex) key used for AES-256-GCM encryption of sensitive secrets. |
| `RATE_LIMIT_TTL` | Number | `60` | Time window (seconds) for rate limiting buckets. |
| `RATE_LIMIT_MAX` | Number | `120` | Maximum requests allowed per rate limit time window. |
| `MIN_MONITOR_INTERVAL_SECONDS` | Number | `30` | Platform minimum allowed check frequency in seconds. |
| `MAX_MONITOR_INTERVAL_SECONDS` | Number | `86400` | Platform maximum check frequency in seconds. |
| `DEFAULT_MONITOR_TIMEOUT_MS` | Number | `10000` | Default probe timeout in milliseconds. |
| `MAX_HTTP_RESPONSE_BYTES` | Number | `1048576` | Response read limit per HTTP probe in bytes. |
| `ALLOW_PRIVATE_NETWORK_TARGETS` | Boolean | `false` | SSRF kill-switch blocking internal/loopback IPs when `false`. |
| `WORKER_CONCURRENCY` | Number | `10` | BullMQ worker job concurrency. |
| `WORKER_HEALTH_HOST` | String | `127.0.0.1` | Worker health HTTP bind host. |
| `WORKER_HEALTH_PORT` | Number | `4010` | Worker health HTTP bind port. |
| `AGENT_OFFLINE_CHECK_INTERVAL_MS` | Number | `30000` | Worker stale-agent offline scan frequency (ms). |
| `AGENT_MAX_PAYLOAD_BYTES` | Number | `524288` | Maximum agent telemetry ingestion payload (512 KB). |

---

## 2. Security Best Practices

1. **Never Commit Secrets**: Real credentials, production passwords, encryption keys, and Stripe tokens must never be committed to version control.
2. **Frontend Exposure**: Only variables prefixed with `NEXT_PUBLIC_` are bundled into client-side code. All database URLs, JWT secrets, and encryption keys remain strictly server-side.
3. **Key Generation**:
   - Generate a 32-byte encryption key:
     ```bash
     node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
     ```
   - Generate a secure JWT secret:
     ```bash
     node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
     ```
