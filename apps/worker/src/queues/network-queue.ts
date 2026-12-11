import { ConnectionOptions, Queue } from 'bullmq';
import { NETWORK_POLL_QUEUE_NAME } from '@watchtower/shared';

export interface NetworkPollJobPayload {
  deviceId: string;
  organizationId: string;
}

export function createNetworkPollQueue(
  connection: ConnectionOptions,
): Queue<NetworkPollJobPayload> {
  return new Queue<NetworkPollJobPayload>(NETWORK_POLL_QUEUE_NAME, {
    connection,
    defaultJobOptions: {
      removeOnComplete: { count: 200 },
      removeOnFail: { count: 500 },
      attempts: 2,
      backoff: {
        type: 'exponential',
        delay: 2000,
      },
    },
  });
}
