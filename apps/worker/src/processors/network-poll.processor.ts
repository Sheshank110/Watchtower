import {
  IncidentSeverity,
  IncidentStatus,
  Prisma,
  PrismaClient,
} from '@watchtower/database';
import {
  decryptSecret,
  pollNetworkDeviceSnmp,
} from '@watchtower/monitoring';
import {
  SnmpAuthProtocol as SharedSnmpAuth,
  SnmpPrivProtocol as SharedSnmpPriv,
  SnmpSecurityLevel as SharedSnmpSec,
} from '@watchtower/shared';
import { EnvConfig } from '@watchtower/validators';
import { NetworkPollJobPayload } from '../queues/network-queue';
import { ProcessorStats, StructuredWorkerLogger } from './monitor-check.processor';

export async function processNetworkPollJob(
  prisma: PrismaClient,
  config: EnvConfig,
  payload: NetworkPollJobPayload,
  logger: StructuredWorkerLogger,
  stats?: ProcessorStats,
): Promise<{ skipped: boolean; isAvailable?: boolean }> {
  const device = await prisma.networkDevice.findFirst({
    where: {
      id: payload.deviceId,
      organizationId: payload.organizationId,
      deletedAt: null,
    },
  });

  if (!device || !device.enabled) {
    if (stats) stats.jobsSkipped += 1;
    logger.info('network_poll_skipped', {
      deviceId: payload.deviceId,
      reason: !device ? 'not_found' : 'disabled',
    });
    return { skipped: true };
  }

  const encKey = config.ENCRYPTION_KEY;
  const pollResult = await pollNetworkDeviceSnmp({
    ipAddress: device.ipAddress,
    snmpPort: device.snmpPort,
    snmpVersion: device.snmpVersion === 'v2c' ? 'v2c' : 'v3',
    snmpSecurityLevel: (device.snmpSecurityLevel as SharedSnmpSec | null) ?? null,
    snmpUsername: device.snmpUsernameEnc
      ? decryptSecret(device.snmpUsernameEnc, encKey)
      : null,
    snmpAuthProtocol: (device.snmpAuthProtocol as SharedSnmpAuth | null) ?? null,
    snmpAuthPassphrase: device.snmpAuthPassEnc
      ? decryptSecret(device.snmpAuthPassEnc, encKey)
      : null,
    snmpPrivProtocol: (device.snmpPrivProtocol as SharedSnmpPriv | null) ?? null,
    snmpPrivPassphrase: device.snmpPrivPassEnc
      ? decryptSecret(device.snmpPrivPassEnc, encKey)
      : null,
    snmpCommunity: device.snmpCommunityEnc
      ? decryptSecret(device.snmpCommunityEnc, encKey)
      : null,
    timeoutMs: device.timeoutMs,
    allowPrivateNetworkTargets: config.ALLOW_PRIVATE_NETWORK_TARGETS,
  });

  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.networkMetricSample.create({
      data: {
        organizationId: device.organizationId,
        deviceId: device.id,
        isAvailable: pollResult.isAvailable,
        uptimeSeconds: pollResult.uptimeSeconds,
        cpuPercent: pollResult.cpuPercent,
        memoryPercent: pollResult.memoryPercent,
        responseTimeMs: pollResult.responseTimeMs,
        interfacesSummaryJson: pollResult.interfaces.map((i) => ({
          ifIndex: i.ifIndex,
          name: i.name,
          operStatus: i.operStatus,
          inOctets: i.inOctets.toString(),
          outOctets: i.outOctets.toString(),
        })) as unknown as Prisma.InputJsonValue,
        errorMessage: pollResult.errorMessage,
        collectedAt: now,
      },
    });

    for (const iface of pollResult.interfaces) {
      await tx.networkInterface.upsert({
        where: {
          deviceId_ifIndex: {
            deviceId: device.id,
            ifIndex: iface.ifIndex,
          },
        },
        create: {
          organizationId: device.organizationId,
          deviceId: device.id,
          ifIndex: iface.ifIndex,
          name: iface.name,
          adminStatus: iface.adminStatus,
          operStatus: iface.operStatus,
          speedMbps: iface.speedMbps,
          inOctets: iface.inOctets,
          outOctets: iface.outOctets,
          inErrors: iface.inErrors,
          outErrors: iface.outErrors,
          inDiscards: iface.inDiscards,
          outDiscards: iface.outDiscards,
        },
        update: {
          name: iface.name,
          adminStatus: iface.adminStatus,
          operStatus: iface.operStatus,
          speedMbps: iface.speedMbps,
          inOctets: iface.inOctets,
          outOctets: iface.outOctets,
          inErrors: iface.inErrors,
          outErrors: iface.outErrors,
          inDiscards: iface.inDiscards,
          outDiscards: iface.outDiscards,
        },
      });
    }

    if (!pollResult.isAvailable) {
      const existingInc = await tx.incident.findFirst({
        where: {
          networkDeviceId: device.id,
          status: { in: [IncidentStatus.OPEN, IncidentStatus.TRIGGERED] },
        },
      });

      if (!existingInc) {
        const inc = await tx.incident.create({
          data: {
            organizationId: device.organizationId,
            networkDeviceId: device.id,
            title: `${device.name} SNMP poll failed`,
            severity: IncidentSeverity.ERROR,
            status: IncidentStatus.OPEN,
            rootCauseSummary: pollResult.errorMessage || 'Device unreachable via SNMP',
            startedAt: now,
            lastObservedAt: now,
          },
        });
        await tx.incidentEvent.create({
          data: {
            incidentId: inc.id,
            eventType: 'NETWORK_DEVICE_UNREACHABLE',
            message: pollResult.errorMessage || 'SNMP poll failed',
          },
        });
      } else {
        await tx.incident.update({
          where: { id: existingInc.id },
          data: { lastObservedAt: now },
        });
      }
    } else {
      await tx.incident.updateMany({
        where: {
          networkDeviceId: device.id,
          status: { in: [IncidentStatus.OPEN, IncidentStatus.TRIGGERED] },
        },
        data: { status: IncidentStatus.RESOLVED, resolvedAt: now },
      });
    }

    await tx.networkDevice.update({
      where: { id: device.id },
      data: {
        isOnline: pollResult.isAvailable,
        sysObjectId: pollResult.sysObjectId ?? device.sysObjectId,
        sysUptimeSeconds: pollResult.uptimeSeconds ?? device.sysUptimeSeconds,
        lastError: pollResult.errorMessage,
        lastCheckedAt: now,
      },
    });
  });

  if (stats) {
    stats.jobsProcessed += 1;
    stats.lastProcessedAt = now.toISOString();
  }

  logger.info('network_poll_completed', {
    deviceId: device.id,
    organizationId: device.organizationId,
    isAvailable: pollResult.isAvailable,
    responseTimeMs: pollResult.responseTimeMs,
    interfaceCount: pollResult.interfaces.length,
  });

  return { skipped: false, isAvailable: pollResult.isAvailable };
}
