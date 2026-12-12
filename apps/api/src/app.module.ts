import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AdminModule } from './admin/admin.module';
import { AgentAuthenticationModule } from './agent-authentication/agent-authentication.module';
import { AgentEnrollmentModule } from './agent-enrollment/agent-enrollment.module';
import { AgentMetricsModule } from './agent-metrics/agent-metrics.module';
import { AgentsModule } from './agents/agents.module';
import { AlertsModule } from './alerts/alerts.module';
import { ApiKeysModule } from './api-keys/api-keys.module';
import { ApplicationsModule } from './applications/applications.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BillingModule } from './billing/billing.module';
import { CsrfGuard } from './common/guards/csrf.guard';
import { AppConfigModule } from './config/app-config.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { PrismaModule } from './database/prisma.module';
import { EmailModule } from './email/email.module';
import { EventsModule } from './events/events.module';
import { HealthModule } from './health/health.module';
import { IncidentsModule } from './incidents/incidents.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { InvitationsModule } from './invitations/invitations.module';
import { IoTDevicesModule } from './iot-devices/iot-devices.module';
import { MembershipsModule } from './memberships/memberships.module';
import { MetricsModule } from './metrics/metrics.module';
import { MonitoringModule } from './monitoring/monitoring.module';
import { MonitorsModule } from './monitors/monitors.module';
import { NetworkDevicesModule } from './network-devices/network-devices.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { PermissionsModule } from './permissions/permissions.module';
import { RedisModule } from './redis/redis.module';
import { ReportsModule } from './reports/reports.module';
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
    BillingModule,
    NotificationsModule,
    DashboardModule,
    AdminModule,
    AlertsModule,
    ReportsModule,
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
    MetricsModule,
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
