import { JobSchedulerJson, Queue, RepeatOptions } from 'bullmq';
import { PrismaClient } from '@watchtower/database';
import { NETWORK_POLL_JOB_NAME } from '@watchtower/shared';
import { NetworkPollJobPayload } from '../queues/network-queue';

export type NetworkSchedulerQueueLike = Pick<
  Queue<NetworkPollJobPayload>,
  'upsertJobScheduler' | 'removeJobScheduler' | 'getJobSchedulers'
>;

export interface SchedulableNetworkDevice {
  id: string;
  organizationId: string;
  pollIntervalSeconds: number;
  enabled: boolean;
  deletedAt: Date | null;
}

export function getNetworkDeviceSchedulerId(deviceId: string): string {
  return `network-device:${deviceId}`;
}

export async function registerOrUpdateNetworkDeviceSchedule(
  queue: NetworkSchedulerQueueLike,
  device: SchedulableNetworkDevice,
): Promise<boolean> {
  const schedulerId = getNetworkDeviceSchedulerId(device.id);

  if (device.deletedAt || !device.enabled) {
    await queue.removeJobScheduler(schedulerId);
    return false;
  }

  const repeatOpts: Omit<RepeatOptions, 'key'> = {
    every: device.pollIntervalSeconds * 1000,
    immediately: false,
  };

  await queue.upsertJobScheduler(schedulerId, repeatOpts, {
    name: NETWORK_POLL_JOB_NAME,
    data: {
      deviceId: device.id,
      organizationId: device.organizationId,
    },
    opts: {
      attempts: 2,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 200 },
    },
  });

  return true;
}

export async function reconcileNetworkDeviceSchedules(
  prisma: PrismaClient,
  queue: NetworkSchedulerQueueLike,
): Promise<{ activeScheduled: number; orphansRemoved: number }> {
  const activeDevices = await prisma.networkDevice.findMany({
    where: {
      enabled: true,
      deletedAt: null,
    },
    select: {
      id: true,
      organizationId: true,
      pollIntervalSeconds: true,
      enabled: true,
      deletedAt: true,
    },
  });

  const activeMap = new Map<string, SchedulableNetworkDevice>();
  for (const d of activeDevices) {
    activeMap.set(getNetworkDeviceSchedulerId(d.id), d);
  }

  const existingSchedulers: JobSchedulerJson<NetworkPollJobPayload>[] =
    await queue.getJobSchedulers();

  let orphansRemoved = 0;
  for (const scheduler of existingSchedulers) {
    const id = scheduler.id ?? scheduler.key;
    if (id && id.startsWith('network-device:') && !activeMap.has(id)) {
      await queue.removeJobScheduler(id);
      orphansRemoved += 1;
    }
  }

  for (const device of activeDevices) {
    await registerOrUpdateNetworkDeviceSchedule(queue, device);
  }

  return {
    activeScheduled: activeDevices.length,
    orphansRemoved,
  };
}
