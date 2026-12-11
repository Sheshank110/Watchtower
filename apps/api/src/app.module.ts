import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AgentAuthenticationModule } from './agent-authentication/agent-authentication.module';
import { AgentEnrollmentModule } from './agent-enrollment/agent-enrollment.module';
import { AgentMetricsModule } from './agent-metrics/agent-metrics.module';
import { AgentsModule } from './agents/agents.module';
import { ApiKeysModule } from './api-keys/api-keys.module';
import { ApplicationsModule } from './applications/applications.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { CsrfGuard } from './common/guards/csrf.guard';
import { AppConfigModule } from './config/app-config.module';
import { PrismaModule } from './database/prisma.module';
import { EmailModule } from './email/email.module';
import { EventsModule } from './events/events.module';
import { HealthModule } from './health/health.module';
import { IncidentsModule } from './incidents/incidents.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { InvitationsModule } from './invitations/invitations.module';
import { IoTDevicesModule } from './iot-devices/iot-devices.module';
import { MembershipsModule } from './memberships/memberships.module';
import { MonitoringModule } from './monitoring/monitoring.module';
import { MonitorsModule } from './monitors/monitors.module';
import { NetworkDevicesModule } from './network-devices/network-devices.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { PermissionsModule } from './permissions/permissions.module';
import { RedisModule } from './redis/redis.module';
import { SecurityMonitoringModule } from './security-monitoring/security-monitoring.module';
import { SessionsModule } from './sessions/sessions.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    AppConfigModule,
    PrismaModule,
    RedisModule,
    EmailModule,
    AuditModule,
    PermissionsModule,
    SessionsModule,
    AuthModule,
    UsersModule,
    OrganizationsModule,
    MembershipsModule,
    InvitationsModule,
    ApiKeysModule,
    AgentAuthenticationModule,
    AgentEnrollmentModule,
    AgentsModule,
    AgentMetricsModule,
    ApplicationsModule,
    NetworkDevicesModule,
    SecurityMonitoringModule,
    IoTDevicesModule,
    IntegrationsModule,
    MonitoringModule,
    MonitorsModule,
    IncidentsModule,
    EventsModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: CsrfGuard,
    },
  ],
})
export class AppModule {}
