# WATCHTOWER — Local Monitoring Agent Architecture

## 1. Design Philosophy & Non-Negotiable Tenets

The WATCHTOWER monitoring agent (`apps/agent`) is a lightweight, cross-platform daemon installed on customer infrastructure (bare-metal servers, virtual machines, cloud instances, and local workstations).

Its design is governed by five foundational architectural principles:

```
+-----------------------------------------------------------------------------------+
| 1. ZERO INBOUND ATTACK SURFACE: Zero listening TCP/UDP ports. Purely outbound.   |
| 2. STRICTLY NO REMOTE COMMAND EXECUTION (RCE): Never executes remote shell code.  |
| 3. LOW RESOURCE OVERHEAD: < 1.0% CPU on a single core, < 35 MB RAM footprint.     |
| 4. RESILIENT OFFLINE BUFFERING: Up to 24 hours of local metrics cached on disk.   |
| 5. CROSS-PLATFORM COMPATIBILITY: Native support for Linux, Windows, and macOS.    |
+-----------------------------------------------------------------------------------+
```

---

## 2. Agent Architecture Diagram

```mermaid
flowchart TD
    subgraph HostOS["Monitored Host Operating System"]
        SysHardware["Host Hardware & Kernel (CPU, RAM, Disks, NICs)"]
        SysServices["OS Service Manager (systemd / Windows Services)"]
        SysProcesses["Process Table (/proc or Win32 API)"]
        LocalNetwork["Local Subnet Devices (SNMP Switches/Routers)"]
    end

    subgraph WatchtowerAgent["WATCHTOWER Agent Daemon (apps/agent)"]
        CollectorEngine["Metric Collector Engine (systeminformation)"]
        SNMPCollector["Local SNMP Probe Bridge (Optional)"]
        
        CollectorEngine --> Aggregator["Metric Serializer & Gzip Compressor"]
        SNMPCollector --> Aggregator
        
        Aggregator --> LocalWAL["Local Disk Buffer (Append-Only WAL / SQLite)"]
        
        LocalWAL --> Transport["Outbound HTTPS Transport Client"]
        CryptoSigner["HMAC-SHA256 Signer"] --> Transport
    end

    subgraph SaaSPlatform["WATCHTOWER Cloud Ingestion Edge"]
        EdgeProxy["Caddy Reverse Proxy (TLS 1.3)"]
        APIIngest["POST /api/v1/ingest/metrics"]
        RedisQueue["BullMQ Ingestion Queue"]
    end

    SysHardware --> CollectorEngine
    SysServices --> CollectorEngine
    SysProcesses --> CollectorEngine
    LocalNetwork -.->|SNMP Polling| SNMPCollector

    Transport -->|Outbound HTTPS POST<br>Compressed Payload + HMAC Signature| EdgeProxy
    EdgeProxy --> APIIngest
    APIIngest --> RedisQueue
```

---

## 3. Technology Stack & Packaging

- **Runtime**: Node.js (LTS v20+) with TypeScript 5+.
- **System Diagnostics Library**: `systeminformation` (industry standard for cross-platform OS hardware telemetry without external native binaries).
- **Service Integration**:
  - Linux: Native `systemd` service unit generation.
  - Windows: Windows Service wrapper via `winsw` or `node-windows`.
  - macOS: `launchd` daemon plist.
- **Local Persistence**: Embedded write-ahead log (WAL) utilizing a compact binary or JSON-lines append-only file with index pointers (or embedded `better-sqlite3`).
- **Binary Distribution**: Packaged via `pkg` or standalone Node single-executable applications (SEA) producing zero-dependency standalone binaries (`watchtower-agent-linux-x64`, `watchtower-agent-windows-x64.exe`).

---

## 4. Agent Lifecycle

### 4.1 Automated Installation
Administrators can install the agent using a single curl or PowerShell command from the web UI:

#### Linux / macOS (One-Line Installer)
```bash
curl -sSL https://get.watchtower.io/install.sh | sudo bash -s -- --token enroll_token_abc123
```

#### Windows (PowerShell Installer)
```powershell
iwr -useb https://get.watchtower.io/install.ps1 | iex; watchtower-agent enroll enroll_token_abc123
```

### 4.2 Enrollment Handshake
1. The installation script triggers:
   ```bash
   watchtower-agent enroll <ENROLLMENT_TOKEN>
   ```
2. The agent executes an outbound TLS request to the central SaaS API (`POST /api/v1/agents/enroll`):
   ```json
   {
     "enrollmentToken": "enroll_token_abc123",
     "hostname": "prod-api-01",
     "platform": "linux",
     "osDistro": "Ubuntu",
     "osRelease": "24.04 LTS",
     "architecture": "x64",
     "cpuModel": "AMD EPYC 7763 64-Core Processor",
     "cpuCores": 8,
     "totalMemoryBytes": 34359738368,
     "agentVersion": "1.0.0"
   }
   ```
3. The server validates the token, invalidates it to prevent re-use, creates an `Agent` record, and returns:
   ```json
   {
     "agentId": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
     "hmacSecret": "e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0ba9876543210fedcba9876543210abcdef",
     "reportingIntervalSeconds": 30
   }
   ```
4. The agent writes this credential file to `/etc/watchtower/agent.json` with permissions `0600` (owned exclusively by `watchtower:watchtower`).

### 4.3 Service Registration
The agent installs itself as a permanent OS daemon configured for automatic restart on crash or server reboot:
```ini
# /etc/systemd/system/watchtower-agent.service
[Unit]
Description=WATCHTOWER Monitoring Agent Daemon
After=network.target

[Service]
Type=simple
User=watchtower
Group=watchtower
ExecStart=/usr/local/bin/watchtower-agent run
Restart=always
RestartSec=10
LimitNOFILE=65535
MemoryMax=100M
CPUQuota=10%

[Install]
WantedBy=multi-user.target
```

---

## 5. Metric Collectors in Detail

Every 30 seconds (configurable between 10s and 60s), the collection engine executes asynchronous collectors in parallel:

### 5.1 CPU Collector
- Overall utilization percentage (`si.currentLoad()`).
- Per-core utilization array.
- System load averages: 1-minute, 5-minute, and 15-minute.
- CPU temperature reading (via `si.cpuTemperature()`, where hardware sensors exist).

### 5.2 Memory Collector
- Total physical memory, used memory, active memory, available free memory, buff/cache (`si.mem()`).
- Swap utilization: total swap, used swap, and free swap.

### 5.3 Storage & Filesystem Collector
- Mounted filesystems: total size, used space, free space, and mount path (`si.fsSize()`).
- Disk I/O performance: Read operations/sec (IOPS), Write IOPS, read/write transfer rates in bytes/sec (`si.disksIO()`).

### 5.4 Network Interface Collector
- Per-interface network throughput: Received bytes/sec (`rx_sec`), Transmitted bytes/sec (`tx_sec`).
- Network errors: Received drop/error counts, Transmit drop/error counts (`si.networkStats()`).

### 5.5 Process Table Collector
- Inspects top 15 processes ranked by memory and CPU consumption (`si.processes()`).
- Attributes collected: `pid`, `name`, `cpu%`, `memory%`, `memoryBytes`, `user`.

### 5.6 Critical System Services Collector
- Periodically checks the execution status (`running`, `stopped`, `failed`) of customer-specified services (e.g., `nginx`, `docker`, `postgresql`, `mysql`, `sshd`).
- Uses `si.services()` which queries `systemctl` on Linux or Service Control Manager on Windows.

### 5.7 Network Probe Bridge (SNMP Polling)
- When enabled in configuration, the agent functions as a local probe bridge.
- Queries internal devices on the local LAN using SNMP v2c or v3 (routers, switches, NAS) without requiring those devices to be exposed to the public internet.

---

## 6. Offline Buffering & Resiliency Mechanism

Network partitions, ISP outages, or temporary server maintenance must never cause telemetry loss:

```mermaid
stateDiagram-v2
    [*] --> IngestionLoop

    state IngestionLoop {
        CollectMetrics --> CheckBuffer
        CheckBuffer --> HasBufferedData: Buffer Not Empty
        CheckBuffer --> SendCurrent: Buffer Empty
        
        SendCurrent --> TransmitHTTPS: Attempt Outbound POST
        HasBufferedData --> TransmitBatch: Drain Oldest Buffered Chunk
        
        TransmitHTTPS --> FlushSuccess: HTTP 202 Received
        TransmitBatch --> FlushSuccess: HTTP 202 Received
        
        FlushSuccess --> CollectMetrics: Sleep for Interval (30s)
        
        TransmitHTTPS --> NetworkFailure: Timeout / 5xx / Connection Refused
        TransmitBatch --> NetworkFailure: Timeout / 5xx / Connection Refused
        
        NetworkFailure --> WriteToDiskBuffer: Append Record to Local WAL
        WriteToDiskBuffer --> BackoffSleep: Exponential Backoff (30s -> 60s -> 120s)
        BackoffSleep --> CollectMetrics
    }
```

### 6.1 Buffer Guardrails
- **Max Disk Quota**: Hard cap of 50 MB on local disk space.
- **Retention Limit**: Maximum 24 hours of buffered metrics.
- **Overflow Policy**: First-In, First-Out (FIFO) eviction if disk cap is exceeded to preserve disk safety on the host machine.
- **Batch Replay**: Upon network recovery, buffered records are flushed in batches of 50 records every 5 seconds to prevent overwhelming the SaaS ingestion API.

---

## 7. Wire Protocol & Wire Serialization

Telemetry payloads are compressed and signed cryptographically:

1. **Serialization**: Metrics are serialized to JSON.
2. **Compression**: Payloads are compressed using Gzip (`Content-Encoding: gzip`), reducing network bandwidth consumption by ~85%.
3. **Payload Signing**:
   ```typescript
   const timestamp = new Date().toISOString();
   const signature = crypto
     .createHmac('sha256', hmacSecret)
     .update(`${timestamp}.${compressedPayload}`)
     .digest('hex');
   ```
4. **HTTP Headers Transmitted**:
   - `Host: api.watchtower.io`
   - `Content-Type: application/json`
   - `Content-Encoding: gzip`
   - `X-Agent-Id: <UUID>`
   - `X-Agent-Timestamp: 2026-11-19T14:30:00.000Z`
   - `X-Agent-Signature: <64-char hex signature>`

---

## 8. Phase 4 Implementation Notes

- Realized in `apps/agent/` with OS capability detection (`win32`, `linux`, `darwin`), read-only process/service allowlisting, DPAPI / Keychain / Secret Service credential storage with `0600` fallback, SHA-256 server-side credential verification (`AgentAuthGuard` via `X-Agent-Id` & `X-Agent-Secret`), bounded offline JSONL buffer (`OfflineTelemetryQueue`), and background stale-agent offline detection (`detectAndMarkOfflineAgents`).
- For detailed endpoint specs and OS install workflows, see [AGENT_API.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/AGENT_API.md), [AGENT_INSTALLATION_WINDOWS.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/AGENT_INSTALLATION_WINDOWS.md), [AGENT_INSTALLATION_LINUX.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/AGENT_INSTALLATION_LINUX.md), and [AGENT_INSTALLATION_MACOS.md](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/docs/AGENT_INSTALLATION_MACOS.md).

