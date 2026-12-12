# WATCHTOWER — Production Architecture

## 1. Topology Overview

Watchtower separates public ingress, stateless application runtimes, background workers, and isolated stateful storage across two Docker networks (`edge-net` and internal `backend-net`).

```mermaid
flowchart LR
  Internet["Public Internet (HTTPS/443)"] --> Caddy["Caddy 2 Reverse Proxy (TLS 1.2+/1.3)"]
  Caddy -->|"app.example.com/*"| Web["Next.js 15 Standalone (web:3000)"]
  Caddy -->|"app.example.com/api/* & /ws/telemetry"| API["NestJS API & WS Gateway (api:4000)"]
  Caddy -->|"api.example.com/*"| API
  Agents["Customer Agents (Win/Linux/macOS)"] -->|"Outbound HTTPS"| Caddy

  subgraph BackendNet["Internal backend-net (No Direct Public Exposure)"]
    API --> PG["PostgreSQL 16 (postgres:5432)"]
    API --> Redis["Redis 7 AOF (redis:6379)"]
    Worker["BullMQ Monitoring & Alert Worker (worker:4010)"] --> PG
    Worker --> Redis
  end
```

## 2. Independent Horizontal Scaling

- **Web (`watchtower-web`)**: Stateless Next.js `standalone` runtime (`apps/web/server.js`). Scales behind Caddy load balancing.
- **API (`watchtower-api`)**: Stateless REST API & WebSocket server. Multi-instance WebSocket scaling should add the `@socket.io/redis-adapter` in a clustered deployment.
- **Worker (`watchtower-worker`)**: Runs BullMQ synthetic probe execution (`watchtower-monitor-checks`), SNMP/network polling (`watchtower-network-polls`), alert/notification delivery & escalation (`watchtower-notifications`), and agent stale-heartbeat sweeps. Scales independently of API request traffic.
- **Stateful Tier (`postgres`, `redis`)**: Bound solely to `backend-net` (`internal: true`) with health checks, persistent named volumes (`postgres_prod_data`, `redis_prod_data`), and no host port bindings in production compose.

## 3. Recommended Production Specifications (Starting Baseline)

| Tier / Profile | Web + API + Worker Sizing | PostgreSQL Sizing | Redis Sizing |
| :--- | :--- | :--- | :--- |
| **Initial Single-Node VPS** | 4 vCPU, 8 GB RAM (SSD) | Shared on NVMe VPS (1.5 GB container cap) | 512 MB AOF persistent |
| **Growth Split Topology** | 2× App Nodes (2–4 vCPU, 4 GB RAM each) + dedicated Worker node (4 vCPU, 4 GB RAM) | Managed PostgreSQL 16 (4 vCPU, 8–16 GB RAM, PITR enabled) | Managed Redis 7 (1–2 GB RAM, AOF + auth) |
