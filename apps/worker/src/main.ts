import { Worker } from 'bullmq';
import { prisma } from '@watchtower/database';
import { PersistAgentTelemetryInput } from '@watchtower/monitoring';
import { AGENT_QUEUE_NAME, MONITOR_QUEUE_NAME } from '@watchtower/shared';
import { validateEnv } from '@watchtower/validators';
import { processAgentTelemetryJob } from './processors/agent-telemetry.processor';
import {
  processMonitorCheckJob,
  ProcessorStats,
  StructuredWorkerLogger,
} from './processors/monitor-check.processor';
import {
  buildRedisConnectionOptions,
  createMonitorCheckQueue,
  MonitorCheckJobPayload,
} from './queues/monitor-queue';
import { reconcileMonitorSchedules } from './schedulers/monitor-scheduler.service';
import { runAgentOfflineDetectionCycle } from './services/agent-offline-detector.service';
import { startWorkerHealthServer } from './services/worker-health.server';

const logger: StructuredWorkerLogger = {
  info(event, data) {
    console.log(
      JSON.stringify({
        level: 'info',
        service: 'watchtower-worker',
        event,
        timestamp: new Date().toISOString(),
        ...data,
      }),
    );
  },
  warn(event, data) {
    console.warn(
      JSON.stringify({
        level: 'warn',
        service: 'watchtower-worker',
        event,
        timestamp: new Date().toISOString(),
        ...data,
      }),
    );
  },
  error(event, data) {
    console.error(
      JSON.stringify({
        level: 'error',
        service: 'watchtower-worker',
        event,
        timestamp: new Date().toISOString(),
        ...data,
      }),
    );
  },
};

async function bootstrap(): Promise<void> {
  const config = validateEnv(process.env);
  const connection = buildRedisConnectionOptions(config.REDIS_URL);
  const queue = createMonitorCheckQueue(connection);

  const stats: ProcessorStats = {
    jobsProcessed: 0,
    jobsSkipped: 0,
    jobsErrored: 0,
    lastProcessedAt: null,
  };

  let worker: Worker<MonitorCheckJobPayload> | null = null;
  let telemetryWorker: Worker<PersistAgentTelemetryInput> | null = null;
  let isShuttingDown = false;

  await prisma.$connect();
  logger.info('worker_db_connected', {});

  worker = new Worker<MonitorCheckJobPayload>(
    MONITOR_QUEUE_NAME,
    async (job) => {
      try {
        return await processMonitorCheckJob(prisma, config, job.data, logger, stats);
      } catch (err) {
        stats.jobsErrored += 1;
        logger.error('monitor_job_unhandled_error', {
          jobId: job.id,
          monitorId: job.data.monitorId,
          error: (err as Error).message,
        });
        throw err;
      }
    },
    {
      connection,
      concurrency: config.WORKER_CONCURRENCY,
    },
  );

  worker.on('error', (err) => {
    logger.warn('bullmq_worker_error', { message: err.message });
  });

  telemetryWorker = new Worker<PersistAgentTelemetryInput>(
    AGENT_QUEUE_NAME,
    async (job) => {
      try {
        return await processAgentTelemetryJob(prisma, job.data, logger, stats);
      } catch (err) {
        stats.jobsErrored += 1;
        logger.error('agent_telemetry_job_failed', {
          jobId: job.id,
          agentId: job.data.agentId,
          error: (err as Error).message,
        });
        throw err;
      }
    },
    {
      connection,
      concurrency: config.WORKER_CONCURRENCY,
    },
  );

  telemetryWorker.on('error', (err) => {
    logger.warn('bullmq_telemetry_worker_error', { message: err.message });
  });

  const reconciliation = await reconcileMonitorSchedules(prisma, queue);
  logger.info('worker_schedules_reconciled', { ...reconciliation });

  // Periodically reconcile DB state with BullMQ schedulers to survive Redis restarts
  const reconcileInterval = setInterval(() => {
    if (isShuttingDown) return;
    void reconcileMonitorSchedules(prisma, queue)
      .then((summary) => {
        logger.info('worker_periodic_reconciliation', { ...summary });
      })
      .catch((err: Error) => {
        logger.warn('worker_reconciliation_failed', { error: err.message });
      });
  }, 5 * 60 * 1000);

  // Periodically scan agent heartbeats to detect offline hosts without duplicate incidents
  const offlineScanInterval = setInterval(() => {
    if (isShuttingDown) return;
    void runAgentOfflineDetectionCycle(prisma, logger).catch((err: Error) => {
      logger.warn('agent_offline_scan_failed', { error: err.message });
    });
  }, config.AGENT_OFFLINE_CHECK_INTERVAL_MS);

  const healthServer = startWorkerHealthServer({
    prisma,
    queue,
    getWorker: () => worker,
    stats,
    host: config.WORKER_HEALTH_HOST,
    port: config.WORKER_HEALTH_PORT,
  });

  logger.info('worker_started', {
    concurrency: config.WORKER_CONCURRENCY,
    healthHost: config.WORKER_HEALTH_HOST,
    healthPort: config.WORKER_HEALTH_PORT,
  });

  const shutdown = async (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    logger.info('worker_shutting_down', { signal });
    clearInterval(reconcileInterval);
    clearInterval(offlineScanInterval);

    try {
      if (worker) {
        await worker.close();
      }
      if (telemetryWorker) {
        await telemetryWorker.close();
      }
      await queue.close();
      healthServer.close();
      await prisma.$disconnect();
      logger.info('worker_shutdown_complete', {});
      process.exit(0);
    } catch (err) {
      logger.error('worker_shutdown_error', { error: (err as Error).message });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

void bootstrap().catch((err) => {
  console.error(
    JSON.stringify({
      level: 'fatal',
      service: 'watchtower-worker',
      event: 'worker_bootstrap_failed',
      timestamp: new Date().toISOString(),
      error: (err as Error).message,
    }),
  );
  process.exit(1);
});
