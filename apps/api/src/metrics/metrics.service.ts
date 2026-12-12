import { Injectable, Optional } from '@nestjs/common';
import { AgentStatus, IncidentStatus, NotificationDeliveryStatus } from '@watchtower/database';
import { requestMetricsRegistry } from '../common/observability/request-metrics.registry';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';
import { MonitoringQueueService } from '../monitoring/monitoring-queue.service';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class MetricsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly config: AppConfigService,
    @Optional() private readonly monitoringQueue?: MonitoringQueueService,
  ) {}

  async getOperationalMetrics() {
    const http = requestMetricsRegistry.getSnapshot();
    const since24h = new Date(Date.now() - 24 * 3600 * 1000);

    const [
      dbHealth,
      redisHealth,
      queueHealth,
      onlineAgents,
      offlineAgents,
      openIncidents,
      failedNotifications24h,
    ] = await Promise.all([
      this.prisma.ping(),
      this.redis.ping(),
      this.monitoringQueue ? this.monitoringQueue.getQueueHealth() : Promise.resolve(null),
      this.prisma.agent.count({ where: { status: AgentStatus.ONLINE, deletedAt: null } }).catch(() => 0),
      this.prisma.agent.count({ where: { status: AgentStatus.OFFLINE, deletedAt: null } }).catch(() => 0),
      this.prisma.incident.count({ where: { status: { not: IncidentStatus.RESOLVED } } }).catch(() => 0),
      this.prisma.notificationDelivery
        .count({
          where: {
            status: NotificationDeliveryStatus.FAILED,
            createdAt: { gte: since24h },
          },
        })
        .catch(() => 0),
    ]);

    const mem = process.memoryUsage();
    return {
      timestamp: new Date().toISOString(),
      environment: this.config.nodeEnv,
      process: {
        uptimeSeconds: Math.floor(process.uptime()),
        rssBytes: mem.rss,
        heapUsedBytes: mem.heapUsed,
      },
      http,
      dependencies: {
        database: dbHealth,
        redis: redisHealth,
        queue: queueHealth,
      },
      domain: {
        onlineAgents,
        offlineAgents,
        openIncidents,
        failedNotifications24h,
      },
    };
  }

  async renderPrometheusText(): Promise<string> {
    const m = await this.getOperationalMetrics();
    const lines = [
      '# HELP watchtower_api_uptime_seconds Process uptime in seconds',
      '# TYPE watchtower_api_uptime_seconds gauge',
      `watchtower_api_uptime_seconds ${m.process.uptimeSeconds}`,
      '# HELP watchtower_api_memory_rss_bytes Resident set size in bytes',
      '# TYPE watchtower_api_memory_rss_bytes gauge',
      `watchtower_api_memory_rss_bytes ${m.process.rssBytes}`,
      '# HELP watchtower_http_requests_total Total HTTP requests processed',
      '# TYPE watchtower_http_requests_total counter',
      `watchtower_http_requests_total ${m.http.totalRequests}`,
      '# HELP watchtower_http_errors_5xx_total Total 5xx server errors',
      '# TYPE watchtower_http_errors_5xx_total counter',
      `watchtower_http_errors_5xx_total ${m.http.totalErrors5xx}`,
      '# HELP watchtower_http_avg_latency_ms Mean HTTP latency in milliseconds',
      '# TYPE watchtower_http_avg_latency_ms gauge',
      `watchtower_http_avg_latency_ms ${m.http.avgLatencyMs}`,
      '# HELP watchtower_dependency_up Health status (1=up, 0=down)',
      '# TYPE watchtower_dependency_up gauge',
      `watchtower_dependency_up{service="database"} ${m.dependencies.database.status === 'up' ? 1 : 0}`,
      `watchtower_dependency_up{service="redis"} ${m.dependencies.redis.status === 'up' ? 1 : 0}`,
      '# HELP watchtower_agents_total Agents by status',
      '# TYPE watchtower_agents_total gauge',
      `watchtower_agents_total{status="online"} ${m.domain.onlineAgents}`,
      `watchtower_agents_total{status="offline"} ${m.domain.offlineAgents}`,
      '# HELP watchtower_open_incidents Currently unresolved incidents',
      '# TYPE watchtower_open_incidents gauge',
      `watchtower_open_incidents ${m.domain.openIncidents}`,
      '# HELP watchtower_failed_notifications_24h Failed notification deliveries in last 24h',
      '# TYPE watchtower_failed_notifications_24h gauge',
      `watchtower_failed_notifications_24h ${m.domain.failedNotifications24h}`,
    ];

    if (m.dependencies.queue) {
      lines.push(
        '# HELP watchtower_queue_jobs BullMQ monitor queue depth',
        '# TYPE watchtower_queue_jobs gauge',
        `watchtower_queue_jobs{state="waiting"} ${m.dependencies.queue.waiting}`,
        `watchtower_queue_jobs{state="active"} ${m.dependencies.queue.active}`,
        `watchtower_queue_jobs{state="delayed"} ${m.dependencies.queue.delayed}`,
        `watchtower_queue_jobs{state="failed"} ${m.dependencies.queue.failed}`,
      );
    }

    return lines.join('\n') + '\n';
  }
}
