import * as http from 'node:http';
import { Queue, Worker } from 'bullmq';
import { PrismaClient } from '@watchtower/database';
import { ProcessorStats } from '../processors/monitor-check.processor';
import { getMonitorQueueHealth, MonitorCheckJobPayload } from '../queues/monitor-queue';

export interface WorkerHealthDeps {
  prisma: PrismaClient;
  queue: Queue<MonitorCheckJobPayload>;
  getWorker: () => Worker<MonitorCheckJobPayload> | null;
  stats: ProcessorStats;
  host: string;
  port: number;
}

export function startWorkerHealthServer(deps: WorkerHealthDeps): http.Server {
  const server = http.createServer(async (req, res) => {
    const url = req.url ?? '/';
    res.setHeader('Content-Type', 'application/json');

    if (url === '/health' || url === '/health/live') {
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          status: 'alive',
          uptimeSeconds: Math.floor(process.uptime()),
          timestamp: new Date().toISOString(),
        }),
      );
      return;
    }

    if (url === '/health/ready') {
      const worker = deps.getWorker();
      let dbUp = false;
      let redisUp = false;

      try {
        await deps.prisma.$queryRaw`SELECT 1`;
        dbUp = true;
      } catch {
        dbUp = false;
      }

      let queueHealth = null;
      try {
        queueHealth = await getMonitorQueueHealth(deps.queue);
        redisUp = true;
      } catch {
        redisUp = false;
      }

      const workerRunning = worker?.isRunning() ?? false;
      const ready = dbUp && redisUp && workerRunning;

      res.statusCode = ready ? 200 : 503;
      res.end(
        JSON.stringify({
          status: ready ? 'ready' : 'degraded',
          dependencies: {
            database: dbUp ? 'up' : 'down',
            redis: redisUp ? 'up' : 'down',
            worker: workerRunning ? 'running' : 'stopped',
          },
          queue: queueHealth,
          metrics: deps.stats,
          timestamp: new Date().toISOString(),
        }),
      );
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'Not Found' }));
  });

  server.listen(deps.port, deps.host);
  return server;
}
