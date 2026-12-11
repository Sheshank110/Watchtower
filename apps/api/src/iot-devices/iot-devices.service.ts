import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  EquipmentCategory,
  IncidentSeverity,
  IncidentStatus,
  IoTProtocol,
  Prisma,
} from '@watchtower/database';
import { isProhibitedIpAddress } from '@watchtower/monitoring';
import {
  CreatedIoTDeviceDto,
  DEFAULT_IOT_MAX_PAYLOAD_BYTES,
  EquipmentCategory as SharedEquipmentCategory,
  ErrorCodes,
  IoTDeviceDto,
  IoTProtocol as SharedIoTProtocol,
  PaginationMeta,
} from '@watchtower/shared';
import { CreateIoTDeviceDto, IoTTelemetryIngestDto } from '@watchtower/validators';
import * as dns from 'dns/promises';
import { AuditService } from '../audit/audit.service';
import {
  constantTimeEquals,
  generateBase62,
  sha256Hash,
} from '../common/utils/crypto.util';
import { AppConfigService } from '../config/app-config.service';
import { PrismaService } from '../database/prisma.service';

export interface IoTAuditMeta {
  ipAddress?: string;
  userAgent?: string;
}

function mapIoTDeviceDto(
  row: {
    id: string;
    organizationId: string;
    name: string;
    deviceType: string;
    category: string;
    protocol: string;
    mqttTopic: string | null;
    endpointUrl: string | null;
    deviceKeyPrefix: string;
    isOnline: boolean;
    lastPingAt: Date | null;
    metadataJson: unknown;
    createdAt: Date;
  },
  latestTelemetry?: Array<Record<string, unknown>>,
): IoTDeviceDto {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    deviceType: row.deviceType,
    category: row.category as SharedEquipmentCategory,
    protocol: row.protocol as SharedIoTProtocol,
    mqttTopic: row.mqttTopic,
    endpointUrl: row.endpointUrl,
    deviceKeyPrefix: row.deviceKeyPrefix,
    isOnline: row.isOnline,
    lastPingAt: row.lastPingAt ? row.lastPingAt.toISOString() : null,
    metadata:
      row.metadataJson && typeof row.metadataJson === 'object'
        ? (row.metadataJson as Record<string, unknown>)
        : null,
    createdAt: row.createdAt.toISOString(),
    ...(latestTelemetry ? { latestTelemetry } : {}),
  };
}

@Injectable()
export class IoTDevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly auditService: AuditService,
  ) {}

  private async validateEndpointUrlIfPresent(endpointUrl?: string | null): Promise<void> {
    if (!endpointUrl) return;
    let parsed: URL;
    try {
      parsed = new URL(endpointUrl);
    } catch {
      throw new BadRequestException({
        code: ErrorCodes.TARGET_VALIDATION_FAILED,
        message: 'Invalid IoT or equipment endpoint URL.',
      });
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new BadRequestException({
        code: ErrorCodes.TARGET_VALIDATION_FAILED,
        message: 'Only HTTP and HTTPS endpoints are supported for read-only equipment health checks.',
      });
    }

    if (parsed.username || parsed.password) {
      throw new BadRequestException({
        code: ErrorCodes.TARGET_VALIDATION_FAILED,
        message: 'Embedded URL credentials are not allowed; use Watchtower credential management instead.',
      });
    }

    if (!this.config.allowPrivateNetworkTargets) {
      const host = parsed.hostname;
      if (isProhibitedIpAddress(host)) {
        throw new BadRequestException({
          code: ErrorCodes.TARGET_VALIDATION_FAILED,
          message: 'Private or loopback endpoint IP addresses require explicit opt-in configuration.',
        });
      }
      try {
        const records = await dns.lookup(host, { all: true });
        if (records.some((r) => isProhibitedIpAddress(r.address))) {
          throw new BadRequestException({
            code: ErrorCodes.TARGET_VALIDATION_FAILED,
            message: 'Resolved equipment endpoint address is prohibited by SSRF policy.',
          });
        }
      } catch (err) {
        if (err instanceof BadRequestException) throw err;
      }
    }
  }

  async createDevice(params: {
    organizationId: string;
    userId: string;
    dto: CreateIoTDeviceDto;
    meta?: IoTAuditMeta;
  }): Promise<CreatedIoTDeviceDto> {
    await this.validateEndpointUrlIfPresent(params.dto.endpointUrl);

    const sanitizedMetadata = params.dto.metadata
      ? {
          ...params.dto.metadata,
          readOnlyEnforced: true,
        }
      : { readOnlyEnforced: true };

    const rawDeviceKey = `wt_iot_${generateBase62(36)}`;
    const deviceKeyPrefix = rawDeviceKey.slice(0, 14);
    const deviceSecretHash = sha256Hash(rawDeviceKey);
    const deviceIdentifier = `iot_${generateBase62(20)}`;

    const tenantDb = this.prisma.forTenant(params.organizationId);

    const created = await tenantDb.$transaction(async (tx) => {
      const device = await tx.ioTDevice.create({
        data: {
          organizationId: params.organizationId,
          name: params.dto.name,
          deviceKey: deviceIdentifier,
          deviceKeyPrefix,
          deviceSecretHash,
          deviceType: params.dto.deviceType,
          category: params.dto.category as unknown as EquipmentCategory,
          protocol: params.dto.protocol as unknown as IoTProtocol,
          mqttTopic: params.dto.mqttTopic ?? null,
          endpointUrl: params.dto.endpointUrl ?? null,
          isOnline: false,
          metadataJson: sanitizedMetadata as Prisma.InputJsonValue,
        },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'IOT_DEVICE_CREATED',
          entity: 'IoTDevice',
          entityId: device.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
          metadata: {
            category: device.category,
            protocol: device.protocol,
            deviceKeyPrefix,
          },
        },
        tx as unknown as Prisma.TransactionClient,
      );

      return device;
    });

    return {
      device: mapIoTDeviceDto(created),
      rawDeviceKey,
    };
  }

  async listDevices(
    organizationId: string,
    page = 1,
    limit = 20,
    category?: string,
  ): Promise<{ devices: IoTDeviceDto[]; meta: PaginationMeta }> {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(100, Math.max(1, limit));
    const where: Prisma.IoTDeviceWhereInput = {
      organizationId,
      deletedAt: null,
      ...(category ? { category: category as EquipmentCategory } : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.ioTDevice.count({ where }),
      this.prisma.ioTDevice.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (safePage - 1) * safeLimit,
        take: safeLimit,
      }),
    ]);

    return {
      devices: rows.map((row) => mapIoTDeviceDto(row)),
      meta: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
        hasMore: safePage * safeLimit < total,
      },
    };
  }

  async getDeviceDetail(organizationId: string, deviceId: string) {
    const device = await this.prisma.ioTDevice.findFirst({
      where: {
        id: deviceId,
        organizationId,
        deletedAt: null,
      },
    });
    if (!device) {
      throw new NotFoundException({
        code: ErrorCodes.IOT_DEVICE_NOT_FOUND,
        message: 'IoT or physical equipment device not found.',
      });
    }

    const [telemetry, incidents] = await Promise.all([
      this.prisma.ioTTelemetry.findMany({
        where: { deviceId: device.id, organizationId },
        orderBy: { collectedAt: 'desc' },
        take: 40,
      }),
      this.prisma.incident.findMany({
        where: { iotDeviceId: device.id, organizationId },
        orderBy: { startedAt: 'desc' },
        take: 20,
      }),
    ]);

    const mappedTelemetry = telemetry.map((t) => ({
      id: t.id,
      collectedAt: t.collectedAt.toISOString(),
      metrics: t.metricsJson as Record<string, unknown>,
    }));

    return {
      device: mapIoTDeviceDto(device, mappedTelemetry),
      telemetry: mappedTelemetry,
      incidents: incidents.map((i) => ({
        id: i.id,
        title: i.title,
        status: i.status,
        severity: i.severity,
        reason: i.rootCauseSummary,
        startedAt: i.startedAt.toISOString(),
        lastObservedAt: i.lastObservedAt.toISOString(),
        resolvedAt: i.resolvedAt ? i.resolvedAt.toISOString() : null,
      })),
    };
  }

  async deleteDevice(params: {
    organizationId: string;
    deviceId: string;
    userId: string;
    meta?: IoTAuditMeta;
  }) {
    const existing = await this.prisma.ioTDevice.findFirst({
      where: {
        id: params.deviceId,
        organizationId: params.organizationId,
        deletedAt: null,
      },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ErrorCodes.IOT_DEVICE_NOT_FOUND,
        message: 'IoT or physical equipment device not found.',
      });
    }

    await this.prisma.forTenant(params.organizationId).$transaction(async (tx) => {
      await tx.ioTDevice.update({
        where: { id: existing.id },
        data: { deletedAt: new Date(), isOnline: false },
      });

      await this.auditService.log(
        {
          organizationId: params.organizationId,
          userId: params.userId,
          action: 'IOT_DEVICE_DELETED',
          entity: 'IoTDevice',
          entityId: existing.id,
          ipAddress: params.meta?.ipAddress,
          userAgent: params.meta?.userAgent,
        },
        tx as unknown as Prisma.TransactionClient,
      );
    });

    return { deleted: true, deviceId: existing.id };
  }

  async ingestTelemetry(params: {
    deviceId: string;
    rawKey: string | undefined;
    dto: IoTTelemetryIngestDto;
  }) {
    const serializedSize = Buffer.byteLength(JSON.stringify(params.dto), 'utf8');
    if (serializedSize > DEFAULT_IOT_MAX_PAYLOAD_BYTES) {
      throw new PayloadTooLargeException({
        code: ErrorCodes.PAYLOAD_TOO_LARGE,
        message: 'IoT telemetry payload exceeds maximum permitted size.',
      });
    }

    if (!params.rawKey) {
      throw new UnauthorizedException({
        code: ErrorCodes.IOT_DEVICE_AUTH_INVALID,
        message: 'Missing device authentication header.',
      });
    }

    const device = await this.prisma.ioTDevice.findFirst({
      where: {
        id: params.deviceId,
        deletedAt: null,
      },
    });

    if (!device || !device.deviceSecretHash) {
      throw new UnauthorizedException({
        code: ErrorCodes.IOT_DEVICE_AUTH_INVALID,
        message: 'Invalid IoT device identity.',
      });
    }

    const presentedHash = sha256Hash(params.rawKey);
    if (!constantTimeEquals(presentedHash, device.deviceSecretHash)) {
      throw new UnauthorizedException({
        code: ErrorCodes.IOT_DEVICE_AUTH_INVALID,
        message: 'Invalid IoT device credentials.',
      });
    }

    if (params.dto.topic) {
      if (!device.mqttTopic || params.dto.topic !== device.mqttTopic) {
        throw new ForbiddenException({
          code: ErrorCodes.FORBIDDEN,
          message: 'Device is not authorized to publish to the supplied MQTT topic.',
        });
      }
    }

    const collectedAt = params.dto.timestamp ? new Date(params.dto.timestamp) : new Date();
    const isDeviceOnline = params.dto.status !== 'ERROR';

    await this.prisma.$transaction(async (tx) => {
      await tx.ioTTelemetry.create({
        data: {
          organizationId: device.organizationId,
          deviceId: device.id,
          collectedAt,
          metricsJson: {
            status: params.dto.status,
            topic: params.dto.topic ?? device.mqttTopic,
            readings: params.dto.readings,
            metadata: params.dto.metadata ?? {},
            readOnly: true,
          } as unknown as Prisma.InputJsonValue,
        },
      });

      await tx.ioTDevice.update({
        where: { id: device.id },
        data: {
          isOnline: isDeviceOnline,
          lastPingAt: collectedAt,
        },
      });

      const openIncident = await tx.incident.findFirst({
        where: {
          organizationId: device.organizationId,
          iotDeviceId: device.id,
          status: { in: [IncidentStatus.OPEN, IncidentStatus.TRIGGERED] },
        },
      });

      if (params.dto.status === 'ERROR') {
        if (!openIncident) {
          const incident = await tx.incident.create({
            data: {
              organizationId: device.organizationId,
              iotDeviceId: device.id,
              title: `Equipment "${device.name}" reported ERROR status`,
              severity: IncidentSeverity.ERROR,
              status: IncidentStatus.OPEN,
              rootCauseSummary: `Device ${device.deviceType} (${device.category}) reported ERROR state`,
              startedAt: collectedAt,
              lastObservedAt: collectedAt,
            },
          });

          await tx.incidentEvent.create({
            data: {
              incidentId: incident.id,
              eventType: 'IOT_EQUIPMENT_ERROR',
              message: `Read-only health telemetry reported ERROR for ${device.name}`,
            },
          });
        } else {
          await tx.incident.update({
            where: { id: openIncident.id },
            data: { lastObservedAt: collectedAt },
          });
        }
      } else if (params.dto.status === 'OK' && openIncident) {
        await tx.incident.update({
          where: { id: openIncident.id },
          data: {
            status: IncidentStatus.RESOLVED,
            resolvedAt: collectedAt,
            lastObservedAt: collectedAt,
          },
        });

        await tx.incidentEvent.create({
          data: {
            incidentId: openIncident.id,
            eventType: 'IOT_EQUIPMENT_RECOVERED',
            message: `Device ${device.name} resumed healthy telemetry`,
          },
        });
      }
    });

    return {
      accepted: true,
      deviceId: device.id,
      status: params.dto.status,
      collectedAt: collectedAt.toISOString(),
    };
  }
}
