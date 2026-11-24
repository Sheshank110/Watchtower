# WATCHTOWER — Development Setup & Getting Started

This guide details how to set up, configure, run, test, and build the WATCHTOWER platform in your local development environment.

---

## 1. Prerequisites

Ensure your development machine has the following tools installed:
- **Node.js**: v20+ LTS (Tested on v24.21.0)
- **pnpm**: v12+ (`npm install -g pnpm`)
- **Docker & Docker Compose** (Optional: for containerized PostgreSQL and Redis)
- **Git**

---

## 2. Step-by-Step Local Setup

### Step 1: Clone the Repository
```bash
git clone https://github.com/watchtower/watchtower.git
cd watchtower
```

### Step 2: Install Dependencies
```bash
pnpm install
```
*Note: pnpm v12 enforces security verification for build scripts. All necessary package scripts (`@prisma/client`, `@prisma/engines`, `@nestjs/core`, etc.) are approved in `pnpm-workspace.yaml`.*

### Step 3: Configure Environment Variables
Copy the default environment template:
```bash
cp .env.example .env
```
Key configuration defaults in `.env`:
- API Port: `4000`
- Web Port: `3000`
- PostgreSQL URL: `postgresql://watchtower:watchtower_dev_secret@localhost:5432/watchtower?schema=public`
- Redis URL: `redis://localhost:6379/0`
- JWT Secret & Encryption Key: Pre-populated with secure development defaults

### Step 4: Start Infrastructure Services (Database & Redis)

#### Option A: Using Docker Compose (Recommended)
```bash
docker compose -f infrastructure/compose/docker-compose.dev.yml up -d
```
This spins up:
- PostgreSQL 16 container with health check on port `5432` and persistent volume `watchtower_postgres_dev_data`
- Redis 7 container with health check on port `6379` and persistent volume `watchtower_redis_dev_data`

#### Option B: Without Docker
If Docker is not installed on your system, you can use any local or cloud PostgreSQL and Redis instance by updating `DATABASE_URL` and `REDIS_URL` in `.env`.
To run the automated verification script that spins up an embedded PostgreSQL instance and Redis mock:
```bash
node scripts/verify-phase1-database.js
node scripts/verify-redis.js
```

### Step 5: Generate Prisma Client & Sync Database Schema
```bash
pnpm db:generate
pnpm db:push
```

### Step 6: Verify Code Quality & Tests
Run all automated checks in parallel using Turborepo:
```bash
# Run strict TypeScript typecheck across all packages
pnpm typecheck

# Run ESLint across all packages and apps
pnpm lint

# Run all unit tests (NestJS & Next.js)
pnpm test

# Run API end-to-end integration tests
pnpm --filter @watchtower/api test:e2e
```

### Step 7: Build All Applications
```bash
pnpm build
```

### Step 8: Start Development Servers
```bash
# Start all apps in parallel (API on :4000, Web on :3000)
pnpm dev

# Or start individually:
pnpm dev:api   # Starts NestJS API
pnpm dev:web   # Starts Next.js Web Dashboard
```

---

## 3. Local Endpoints & Verification URLs

Once running, the following endpoints are available:

| Service / Tool | URL | Description |
| :--- | :--- | :--- |
| **Web Dashboard** | `http://localhost:3000` | Next.js 15+ Enterprise Observability Dashboard |
| **REST API Base** | `http://localhost:4000/api/v1` | NestJS Core API Gateway |
| **OpenAPI / Swagger** | `http://localhost:4000/api/docs` | Interactive Swagger API Documentation |
| **Liveness Health Probe** | `http://localhost:4000/api/v1/health/liveness` | Process uptime & operational status |
| **Readiness Health Probe** | `http://localhost:4000/api/v1/health/readiness` | Dependency health (DB & Redis) |
| **WebSocket Gateway** | `ws://localhost:4000/ws/telemetry` | Real-time telemetry streaming socket |

---

## 4. End-to-End Testing (Playwright)

To execute the Playwright browser smoke test suite:
```bash
pnpm test:e2e
```
