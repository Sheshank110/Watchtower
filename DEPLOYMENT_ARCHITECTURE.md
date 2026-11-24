# WATCHTOWER — Deployment & Infrastructure Architecture

## 1. Production Infrastructure Topology

WATCHTOWER is engineered for streamlined containerized deployment on modern Linux Virtual Private Servers (VPS) or cloud compute instances (Hetzner, DigitalOcean, AWS EC2, Linode).

The platform leverages **Docker**, **Docker Compose**, and **Caddy** to deliver an automated, self-healing, zero-downtime deployment pipeline with automated SSL certificate issuance and renewal:

```mermaid
flowchart TD
    subgraph Internet["Public Internet"]
        Users["Browser Users (HTTPS / WSS)"]
        Agents["Local Monitoring Agents (HTTPS POST)"]
    end

    subgraph HostVPS["Linux Production Host (Ubuntu 24.04 LTS)"]
        subgraph Ingress["Edge & Ingress (Host Ports 80 / 443)"]
            Caddy["Caddy Server (Auto Let's Encrypt TLS 1.3)"]
        end

        subgraph DockerEdgeNet["Docker Network: edge-net"]
            WebApp["Next.js Web Frontend (apps/web)<br>Container: web:3000"]
            APIGateway["NestJS API Gateway (apps/api)<br>Container: api:4000"]
        end

        subgraph DockerBackendNet["Docker Network: backend-net (Isolated)"]
            WorkerIngest["Metric Ingestion Worker<br>Container: worker-ingest"]
            WorkerAlerts["Alert & Incident Worker<br>Container: worker-alerts"]
            WorkerNotify["Notification Worker<br>Container: worker-notify"]
            Postgres[(PostgreSQL 16 DB<br>Volume: postgres_data)]
            RedisCache[(Redis 7 In-Memory<br>Volume: redis_data)]
        end

        subgraph DockerProbeNet["Docker Network: isolated-probe-net"]
            WorkerProbe["Synthetic Probe Worker<br>Container: worker-probe"]
        end
    end

    subgraph ExternalWeb["Target Destinations"]
        MonitoredSites["Customer Websites & APIs"]
        AlertReceivers["Slack, Discord, Email, Webhooks"]
    end

    Users -->|Port 443 HTTPS / WSS| Caddy
    Agents -->|Port 443 HTTPS POST| Caddy

    Caddy -->|Reverse Proxy /| WebApp
    Caddy -->|Reverse Proxy /api & /ws| APIGateway

    APIGateway --> Postgres
    APIGateway --> RedisCache

    RedisCache --> WorkerIngest
    RedisCache --> WorkerAlerts
    RedisCache --> WorkerNotify
    RedisCache --> WorkerProbe

    WorkerIngest --> Postgres
    WorkerAlerts --> Postgres

    WorkerProbe -->|Strict Egress Only| MonitoredSites
    WorkerNotify --> AlertReceivers
```

---

## 2. Production Docker Compose Specification

Below is the production stack orchestration (`infrastructure/compose/docker-compose.yml`):

```yaml
version: '3.8'

networks:
  edge-net:
    driver: bridge
  backend-net:
    driver: bridge
    internal: true # No external internet access to DB/Redis
  isolated-probe-net:
    driver: bridge

volumes:
  postgres_data:
  redis_data:
  caddy_data:
  caddy_config:

services:
  caddy:
    image: caddy:2-alpine
    container_name: watchtower-caddy
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ../caddy/Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    networks:
      - edge-net
    depends_on:
      - web
      - api

  web:
    image: ghcr.io/watchtower/web:latest
    container_name: watchtower-web
    restart: unless-stopped
    environment:
      - NODE_ENV=production
      - NEXT_PUBLIC_API_URL=https://app.watchtower.io/api/v1
      - NEXT_PUBLIC_WS_URL=wss://app.watchtower.io/ws/telemetry
    networks:
      - edge-net
    expose:
      - "3000"

  api:
    image: ghcr.io/watchtower/api:latest
    container_name: watchtower-api
    restart: unless-stopped
    environment:
      - NODE_ENV=production
      - PORT=4000
      - DATABASE_URL=postgresql://watchtower:${DB_PASSWORD}@postgres:5432/watchtower?schema=public&sslmode=disable
      - REDIS_URL=redis://:${REDIS_PASSWORD}@redis:6379/0
      - JWT_SECRET=${JWT_SECRET}
      - ENCRYPTION_KEY=${ENCRYPTION_KEY}
    networks:
      - edge-net
      - backend-net
    expose:
      - "4000"
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_healthy

  worker-probe:
    image: ghcr.io/watchtower/worker:latest
    container_name: watchtower-worker-probe
    restart: unless-stopped
    command: ["node", "dist/main.js", "--queue=synthetic-checks"]
    environment:
      - NODE_ENV=production
      - REDIS_URL=redis://:${REDIS_PASSWORD}@redis:6379/0
      - DATABASE_URL=postgresql://watchtower:${DB_PASSWORD}@postgres:5432/watchtower?schema=public&sslmode=disable
    networks:
      - backend-net
      - isolated-probe-net
    depends_on:
      - redis

  worker-ingest:
    image: ghcr.io/watchtower/worker:latest
    container_name: watchtower-worker-ingest
    restart: unless-stopped
    command: ["node", "dist/main.js", "--queue=telemetry-ingest"]
    environment:
      - NODE_ENV=production
      - REDIS_URL=redis://:${REDIS_PASSWORD}@redis:6379/0
      - DATABASE_URL=postgresql://watchtower:${DB_PASSWORD}@postgres:5432/watchtower?schema=public&sslmode=disable
    networks:
      - backend-net
    depends_on:
      - postgres
      - redis

  worker-alerts:
    image: ghcr.io/watchtower/worker:latest
    container_name: watchtower-worker-alerts
    restart: unless-stopped
    command: ["node", "dist/main.js", "--queue=alert-evaluation"]
    environment:
      - NODE_ENV=production
      - REDIS_URL=redis://:${REDIS_PASSWORD}@redis:6379/0
      - DATABASE_URL=postgresql://watchtower:${DB_PASSWORD}@postgres:5432/watchtower?schema=public&sslmode=disable
    networks:
      - backend-net
    depends_on:
      - postgres
      - redis

  worker-notify:
    image: ghcr.io/watchtower/worker:latest
    container_name: watchtower-worker-notify
    restart: unless-stopped
    command: ["node", "dist/main.js", "--queue=notifications-dispatch"]
    environment:
      - NODE_ENV=production
      - REDIS_URL=redis://:${REDIS_PASSWORD}@redis:6379/0
      - DATABASE_URL=postgresql://watchtower:${DB_PASSWORD}@postgres:5432/watchtower?schema=public&sslmode=disable
      - ENCRYPTION_KEY=${ENCRYPTION_KEY}
    networks:
      - backend-net
      - isolated-probe-net
    depends_on:
      - redis

  postgres:
    image: postgres:16-alpine
    container_name: watchtower-postgres
    restart: unless-stopped
    environment:
      - POSTGRES_USER=watchtower
      - POSTGRES_PASSWORD=${DB_PASSWORD}
      - POSTGRES_DB=watchtower
    volumes:
      - postgres_data:/var/lib/postgresql/data
    networks:
      - backend-net
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U watchtower -d watchtower"]
      interval: 5s
      timeout: 5s
      retries: 5

  redis:
    image: redis:7-alpine
    container_name: watchtower-redis
    restart: unless-stopped
    command: ["redis-server", "--requirepass", "${REDIS_PASSWORD}", "--appendonly", "yes"]
    volumes:
      - redis_data:/data
    networks:
      - backend-net
    healthcheck:
      test: ["CMD", "redis-cli", "-a", "${REDIS_PASSWORD}", "ping"]
      interval: 5s
      timeout: 5s
      retries: 5
```

---

## 3. Caddy Ingress Configuration

Caddy provides zero-maintenance automated SSL issuance (via Let's Encrypt / ZeroSSL) with HTTP/2 and HTTP/3 support:

```caddyfile
# infrastructure/caddy/Caddyfile
{
    email ops@watchtower.io
    admin off
}

app.watchtower.io {
    encode zstd gzip

    # API endpoints
    handle /api/* {
        reverse_proxy api:4000
    }

    # WebSocket gateway
    handle /ws/* {
        reverse_proxy api:4000
    }

    # Frontend Next.js app
    handle {
        reverse_proxy web:3000
    }
}
```

---

## 4. Hardware Sizing & Capacity Planning

| Tier Profile | Recommended Specs | Capacity Limits | Estimated Cost |
| :--- | :--- | :--- | :--- |
| **Starter / Staging** | 2 vCPU, 4 GB RAM, 80 GB NVMe | Up to 250 monitors, 25 server agents | ~$10 – $20 / month |
| **Mid-Scale Production** | 4 vCPU, 16 GB RAM, 200 GB NVMe | Up to 2,500 monitors, 250 server agents | ~$40 – $75 / month |
| **High-Scale Enterprise** | 8 vCPU, 32 GB RAM, 500 GB NVMe | Up to 15,000 monitors, 1,500 server agents | ~$120 – $200 / month |

---

## 5. Backup, Disaster Recovery & High Availability

1. **PostgreSQL Automated Backups**:
   - Daily full database backup executed via cron script: `pg_dump -Fc watchtower > /backups/watchtower_$(date +%F).dump`.
   - Encrypted and mirrored to S3-compatible cold object storage with a 30-day retention cycle.
2. **Redis Durability**:
   - Redis configured with Append-Only File (`appendonly yes`) and background RDB snapshots every 15 minutes.
3. **Disaster Recovery Target**:
   - **RPO (Recovery Point Objective)**: < 1 hour.
   - **RTO (Recovery Time Objective)**: < 30 minutes.

---

## 6. Continuous Integration & Continuous Deployment (CI/CD)

```mermaid
flowchart LR
    GitPush([git push main]) --> LintTest[GitHub Actions:<br>Lint, Typecheck, Unit Tests]
    LintTest --> E2ETest[Integration & Playwright Smoke Tests]
    E2ETest --> BuildDocker[Build & Tag Multi-Arch Docker Images]
    BuildDocker --> PushGHCR[Push Images to GitHub Container Registry]
    PushGHCR --> SSHDeploy[SSH to Production VPS]
    SSHDeploy --> PullCompose[docker compose pull]
    PullCompose --> MigrateDB[pnpm prisma migrate deploy]
    MigrateDB --> RestartStack[docker compose up -d --remove-orphans]
    RestartStack --> VerifyHealth[Automated HTTP /health Verification]
```
