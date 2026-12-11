import { Injectable, BadRequestException, NotFoundException, Optional } from '@nestjs/common';
import {
  IncidentSeverity,
  IncidentStatus,
  NetworkDeviceType,
  Prisma,
  SnmpAuthProtocol,
  SnmpPrivProtocol,
  SnmpSecurityLevel,
} from '@watchtower/database';
import {
  decryptSecret,
  encryptSecret,
  isProhibitedIpAddress,
  pollNetworkDeviceSnmp,
  SnmpPollResult,
} from '@watchtower/monitoring';
import {
  ErrorCodes,
  NetworkDeviceDto,
  NetworkDeviceType as SharedDeviceType,
  NetworkInterfaceDto,
  NetworkMetricSampleDto,
  PaginationMeta,
  SnmpAuthProtocol as SharedSnmpAuth,
  SnmpPrivProtocol as SharedSnmpPriv,
  SnmpSecurityLevel as SharedSnmpSec,
} from '@watchtower/shared';
import { CreateNetworkDeviceDto } from '@watchtower/validators';
import { AuditService } from '../audit/audit.service';
import { EntitlementsService } from '../billing/entitlements.service';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';

export interface NetworkAuditMeta {
  ipAddress?: string;
  userAgent?: string;
}

function mapNetworkDeviceDto(row: {
  id: string;
  organizationId: string;
  name: string;
  deviceType: string;
  vendor: string | null;
  model: string | null;
  ipAddress: string;
  snmpVersion: string;
  snmpPort: number;
  snmpSecurityLevel: string | null;
  snmpAuthProtocol: string | null;
  snmpPrivProtocol: string | null;
  pollIntervalSeconds: number;
  timeoutMs: number;
  enabled: boolean;
  isOnline: boolean;
  sysObjectId: string | null;
  sysUptimeSeconds: number | null;
  lastError: string | null;
  lastCheckedAt: Date | null;
  createdAt: Date;
  interfaces?: Array<{
    id: string;
    deviceId: string;
    ifIndex: number;
    name: string;
    adminStatus: string;
    operStatus: string;
    speedMbps: number | null;
    inOctets: bigint;
    outOctets: bigint;
    inErrors: number;
    outErrors: number;
    inDiscards: number;
    outDiscards: number;
    updatedAt: Date;
  }>;
}): NetworkDeviceDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    deviceType: row.deviceType as SharedDeviceType,
    vendor: row.vendor,
    model: row.model,
    ipAddress: row.ipAddress,
    snmpVersion: row.snmpVersion,
    snmpPort: row.snmpPort,
    snmpSecurityLevel: (row.snmpSecurityLevel as SharedSnmpSec | null) ?? null,
    snmpAuthProtocol: (row.snmpAuthProtocol as SharedSnmpAuth | null) ?? null,
    snmpPrivProtocol: (row.snmpPrivProtocol as SharedSnmpPriv | null) ?? null,
    pollIntervalSeconds: row.pollIntervalSeconds,
    timeoutMs: row.timeoutMs,
    enabled: row.enabled,
    isOnline: row.isOnline,
    sysObjectId: row.sysObjectId,
    sysUptimeSeconds: row.sysUptimeSeconds,
    lastError: row.lastError,
    lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    ...(row.interfaces
      ? {
          interfaces: row.interfaces.map(
            (iface): NetworkInterfaceDto => ({
              id: iface.id,
              deviceId: iface.deviceId,
              ifIndex: iface.ifIndex,
              name: iface.name,
              adminStatus: iface.adminStatus,
              operStatus: iface.operStatus,
              speedMbps: iface.speedMbps,
              inOctets: iface.inOctets.toString(),
              outOctets: iface.outOctets.toString(),
              inErrors: iface.inErrors,
              outErrors: iface.outErrors,
              inDiscards: iface.inDiscards,
              outDiscards: iface.outDiscards,
              updatedAt: iface.updatedAt.toISOString(),
            }),
          ),
        }
      : {}),
  };
}

@Injectable()
export class NetworkDevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly auditService: AuditService,
    @Optional()
    private readonly entitlements?: EntitlementsService,
  ) {}

  async createDevice(params: {
    organizationId: string;
    userId: string;
    dto: CreateNetworkDeviceDto;
    meta: NetworkAuditMeta;
  }): Promise<NetworkDeviceDto> {
    const { organizationId, userId, dto, meta } = params;
    await this.entitlements?.assertQuotaAvailable(organizationId, 'network_device');

    if (
      !this.config.allowPrivateNetworkTargets &&
      /^[0-9.:a-fA-F]+$/.test(dto.ipAddress) &&
      isProhibitedIpAddress(dto.ipAddress)
    ) {
      throw new BadRequestException({
        code: ErrorCodes.TARGET_VALIDATION_FAILED,
        message: `Target address "${dto.ipAddress}" is blocked by SSRF private-network protection`,
      });
    }

    const encKey = this.config.encryptionKey;

    const created = await this.prisma.forTenant(organizationId).networkDevice.create({
      data: {
        organizationId,
        name: dto.name,
        deviceType: dto.deviceType as NetworkDeviceType,
        vendor: dto.vendor ?? null,
        model: dto.model ?? null,
        ipAddress: dto.ipAddress,
        snmpVersion: dto.snmpVersion,
        snmpPort: dto.snmpPort,
        snmpSecurityLevel:
          dto.snmpVersion === 'v3'
            ? (dto.snmpSecurityLevel as SnmpSecurityLevel)
            : null,
        snmpUsernameEnc: dto.snmpUsername
          ? encryptSecret(dto.snmpUsername, encKey)
          : null,
        snmpAuthProtocol: (dto.snmpAuthProtocol as SnmpAuthProtocol) ?? null,
        snmpAuthPassEnc: dto.snmpAuthPassphrase
          ? encryptSecret(dto.snmpAuthPassphrase, encKey)
          : null,
        snmpPrivProtocol: (dto.snmpPrivProtocol as SnmpPrivProtocol) ?? null,
        snmpPrivPassEnc: dto.snmpPrivPassphrase
          ? encryptSecret(dto.snmpPrivPassphrase, encKey)
          : null,
        snmpCommunityEnc: dto.snmpCommunity
          ? encryptSecret(dto.snmpCommunity, encKey)
          : null,
        pollIntervalSeconds: dto.pollIntervalSeconds,
        timeoutMs: dto.timeoutMs,
        authorizedDeviceConfirmed: dto.authorizedDeviceConfirmed,
        enabled: true,
        isOnline: false,
      },
    });

    await this.auditService.log({
      organizationId,
      userId,
      action: 'NETWORK_DEVICE_CREATED',
      entity: 'NetworkDevice',
      entityId: created.id,
      metadata: {
        name: created.name,
        deviceType: created.deviceType,
        snmpVersion: created.snmpVersion,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return mapNetworkDeviceDto(created);
  }

  async listDevices(
    organizationId: string,
    page = 1,
    limit = 25,
  ): Promise<{ devices: NetworkDeviceDto[]; meta: PaginationMeta }> {
    const tenantDb = this.prisma.forTenant(organizationId);
    const where: Prisma.NetworkDeviceWhereInput = {
      organizationId,
      deletedAt: null,
    };
    const skip = (page - 1) * limit;

    const [rows, total] = await Promise.all([
      tenantDb.networkDevice.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      tenantDb.networkDevice.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      devices: rows.map(mapNetworkDeviceDto),
      meta: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
  }

  async getDeviceDetail(organizationId: string, deviceId: string) {
    const device = await this.prisma.forTenant(organizationId).networkDevice.findFirst({
      where: { id: deviceId, organizationId, deletedAt: null },
      include: {
        interfaces: { orderBy: { ifIndex: 'asc' } },
      },
    });

    if (!device) {
      throw new NotFoundException({
        code: ErrorCodes.NETWORK_DEVICE_NOT_FOUND,
        message: 'Network device not found in this organization',
      });
    }

    const recentMetrics = await this.prisma.networkMetricSample.findMany({
      where: { deviceId: device.id, organizationId },
      orderBy: { collectedAt: 'desc' },
      take: 25,
    });

    return {
      device: mapNetworkDeviceDto(device),
      metrics: recentMetrics.map(
        (m): NetworkMetricSampleDto => ({
          id: m.id,
          deviceId: m.deviceId,
          isAvailable: m.isAvailable,
          uptimeSeconds: m.uptimeSeconds,
          cpuPercent: m.cpuPercent,
          memoryPercent: m.memoryPercent,
          responseTimeMs: m.responseTimeMs,
          interfacesSummary: Array.isArray(m.interfacesSummaryJson)
            ? (m.interfacesSummaryJson as Array<Record<string, unknown>>)
            : [],
          errorMessage: m.errorMessage,
          collectedAt: m.collectedAt.toISOString(),
        }),
      ),
    };
  }

  async getDeviceMetrics(
    organizationId: string,
    deviceId: string,
    page = 1,
    limit = 25,
  ) {
    const device = await this.prisma.forTenant(organizationId).networkDevice.findFirst({
      where: { id: deviceId, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!device) {
      throw new NotFoundException({
        code: ErrorCodes.NETWORK_DEVICE_NOT_FOUND,
        message: 'Network device not found in this organization',
      });
    }

    const skip = (page - 1) * limit;
    const where: Prisma.NetworkMetricSampleWhereInput = {
      organizationId,
      deviceId,
    };

    const [rows, total] = await Promise.all([
      this.prisma.networkMetricSample.findMany({
        where,
        orderBy: { collectedAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.networkMetricSample.count({ where }),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    return {
      metrics: rows.map(
        (m): NetworkMetricSampleDto => ({
          id: m.id,
          deviceId: m.deviceId,
          isAvailable: m.isAvailable,
          uptimeSeconds: m.uptimeSeconds,
          cpuPercent: m.cpuPercent,
          memoryPercent: m.memoryPercent,
          responseTimeMs: m.responseTimeMs,
          interfacesSummary: Array.isArray(m.interfacesSummaryJson)
            ? (m.interfacesSummaryJson as Array<Record<string, unknown>>)
            : [],
          errorMessage: m.errorMessage,
          collectedAt: m.collectedAt.toISOString(),
        }),
      ),
      meta: { page, limit, total, totalPages, hasMore: page < totalPages },
    };
  }

  async pollDeviceNow(
    organizationId: string,
    deviceId: string,
  ): Promise<{ device: NetworkDeviceDto; pollResult: SnmpPollResult }> {
    const device = await this.prisma.forTenant(organizationId).networkDevice.findFirst({
      where: { id: deviceId, organizationId, deletedAt: null },
    });

    if (!device) {
      throw new NotFoundException({
        code: ErrorCodes.NETWORK_DEVICE_NOT_FOUND,
        message: 'Network device not found in this organization',
      });
    }

    const encKey = this.config.encryptionKey;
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
      allowPrivateNetworkTargets: this.config.allowPrivateNetworkTargets,
    });

    const now = new Date();
    const updatedDevice = await this.prisma.$transaction(async (tx) => {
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

      return tx.networkDevice.update({
        where: { id: device.id },
        data: {
          isOnline: pollResult.isAvailable,
          sysObjectId: pollResult.sysObjectId ?? device.sysObjectId,
          sysUptimeSeconds: pollResult.uptimeSeconds ?? device.sysUptimeSeconds,
          lastError: pollResult.errorMessage,
          lastCheckedAt: now,
        },
        include: { interfaces: { orderBy: { ifIndex: 'asc' } } },
      });
    });

    return {
      device: mapNetworkDeviceDto(updatedDevice),
      pollResult: {
        ...pollResult,
        interfaces: pollResult.interfaces.map((i) => ({
          ...i,
          inOctets: i.inOctets.toString() as unknown as bigint,
          outOctets: i.outOctets.toString() as unknown as bigint,
        })),
      },
    };
  }

  async deleteDevice(
    organizationId: string,
    deviceId: string,
    userId: string,
    meta: NetworkAuditMeta,
  ): Promise<{ deleted: true; id: string }> {
    const existing = await this.prisma.forTenant(organizationId).networkDevice.findFirst({
      where: { id: deviceId, organizationId, deletedAt: null },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ErrorCodes.NETWORK_DEVICE_NOT_FOUND,
        message: 'Network device not found in this organization',
      });
    }

    await this.prisma.networkDevice.update({
      where: { id: existing.id },
      data: { deletedAt: new Date(), enabled: false },
    });

    await this.auditService.log({
      organizationId,
      userId,
      action: 'NETWORK_DEVICE_DELETED',
      entity: 'NetworkDevice',
      entityId: existing.id,
      metadata: { name: existing.name },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { deleted: true, id: existing.id };
  }
}
