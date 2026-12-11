export enum UserRole {
  OWNER = 'OWNER',
  ADMIN = 'ADMIN',
  MEMBER = 'MEMBER',
  VIEWER = 'VIEWER',
  BILLING = 'BILLING',
}

export enum InvitationStatus {
  PENDING = 'PENDING',
  ACCEPTED = 'ACCEPTED',
  REJECTED = 'REJECTED',
  REVOKED = 'REVOKED',
  EXPIRED = 'EXPIRED',
}

export enum SubscriptionTier {
  FREE = 'FREE',
  STARTER = 'STARTER',
  PRO = 'PRO',
  BUSINESS = 'BUSINESS',
  ENTERPRISE = 'ENTERPRISE',
}

export enum SubscriptionStatus {
  TRIALING = 'TRIALING',
  ACTIVE = 'ACTIVE',
  PAST_DUE = 'PAST_DUE',
  CANCELED = 'CANCELED',
  UNPAID = 'UNPAID',
}

export enum MonitorType {
  HTTP = 'HTTP',
  HTTPS = 'HTTPS',
  API = 'API',
  SSL_CERTIFICATE = 'SSL_CERTIFICATE',
  DNS = 'DNS',
  TCP_PORT = 'TCP_PORT',
  ICMP_PING = 'ICMP_PING',
}

export enum MonitorStatus {
  UNKNOWN = 'UNKNOWN',
  UP = 'UP',
  DOWN = 'DOWN',
  DEGRADED = 'DEGRADED',
  FLAPPING = 'FLAPPING',
  PAUSED = 'PAUSED',
  MAINTENANCE = 'MAINTENANCE',
  PENDING = 'PENDING',
}

export enum CheckOutcome {
  SUCCESS = 'SUCCESS',
  FAILURE = 'FAILURE',
  TIMEOUT = 'TIMEOUT',
  ERROR = 'ERROR',
}

export enum DnsRecordType {
  A = 'A',
  AAAA = 'AAAA',
  CNAME = 'CNAME',
  MX = 'MX',
  TXT = 'TXT',
}

export enum DomainVerificationStatus {
  PENDING = 'PENDING',
  VERIFIED = 'VERIFIED',
}

export enum HttpMethod {
  GET = 'GET',
  POST = 'POST',
  PUT = 'PUT',
  PATCH = 'PATCH',
  DELETE = 'DELETE',
  HEAD = 'HEAD',
}

export enum AgentStatus {
  PENDING = 'PENDING',
  ONLINE = 'ONLINE',
  OFFLINE = 'OFFLINE',
  DEGRADED = 'DEGRADED',
  ERROR = 'ERROR',
  SUSPENDED = 'SUSPENDED',
  REVOKED = 'REVOKED',
}

export enum AgentCredentialStatus {
  ACTIVE = 'ACTIVE',
  ROTATED = 'ROTATED',
  REVOKED = 'REVOKED',
}

export enum HeartbeatStatus {
  HEALTHY = 'HEALTHY',
  LATE = 'LATE',
  MISSED = 'MISSED',
  FAILED = 'FAILED',
  PAUSED = 'PAUSED',
}

export enum IncidentStatus {
  OPEN = 'OPEN',
  TRIGGERED = 'TRIGGERED',
  ACKNOWLEDGED = 'ACKNOWLEDGED',
  INVESTIGATING = 'INVESTIGATING',
  RESOLVED = 'RESOLVED',
}

export enum IncidentSeverity {
  INFO = 'INFO',
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  WARNING = 'WARNING',
  HIGH = 'HIGH',
  ERROR = 'ERROR',
  CRITICAL = 'CRITICAL',
}

export enum NotificationChannelType {
  EMAIL = 'EMAIL',
  WEBHOOK = 'WEBHOOK',
  SLACK = 'SLACK',
  DISCORD = 'DISCORD',
  TELEGRAM = 'TELEGRAM',
  PAGERDUTY = 'PAGERDUTY',
  IN_APP = 'IN_APP',
}

export enum ApplicationEnvironment {
  DEVELOPMENT = 'DEVELOPMENT',
  TESTING = 'TESTING',
  STAGING = 'STAGING',
  PRODUCTION = 'PRODUCTION',
}

export enum ApplicationHealthStatus {
  PENDING = 'PENDING',
  HEALTHY = 'HEALTHY',
  DEGRADED = 'DEGRADED',
  DOWN = 'DOWN',
  UNKNOWN = 'UNKNOWN',
}

export enum JobRunStatus {
  STARTED = 'STARTED',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  MISSED = 'MISSED',
  TIMED_OUT = 'TIMED_OUT',
}

export enum NetworkDeviceType {
  ROUTER = 'ROUTER',
  SWITCH = 'SWITCH',
  FIREWALL = 'FIREWALL',
  ACCESS_POINT = 'ACCESS_POINT',
  SERVER = 'SERVER',
  OTHER = 'OTHER',
}

export enum SnmpSecurityLevel {
  NO_AUTH_NO_PRIV = 'NO_AUTH_NO_PRIV',
  AUTH_NO_PRIV = 'AUTH_NO_PRIV',
  AUTH_PRIV = 'AUTH_PRIV',
}

export enum SnmpAuthProtocol {
  MD5 = 'MD5',
  SHA = 'SHA',
  SHA256 = 'SHA256',
  SHA512 = 'SHA512',
}

export enum SnmpPrivProtocol {
  DES = 'DES',
  AES = 'AES',
}

export enum SecuritySeverity {
  INFO = 'INFO',
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL',
}

export enum SecurityEventCategory {
  AUTHENTICATION = 'AUTHENTICATION',
  AGENT = 'AGENT',
  APPLICATION = 'APPLICATION',
  INTEGRATION = 'INTEGRATION',
  ORGANIZATION = 'ORGANIZATION',
  SERVICE = 'SERVICE',
  NETWORK = 'NETWORK',
}

export enum SecurityEventStatus {
  NEW = 'NEW',
  PROCESSED = 'PROCESSED',
  ALERTED = 'ALERTED',
  IGNORED = 'IGNORED',
}

export enum IoTProtocol {
  HTTPS_PUSH = 'HTTPS_PUSH',
  MQTT = 'MQTT',
  HTTP_POLL = 'HTTP_POLL',
  MODBUS_TCP = 'MODBUS_TCP',
}

export enum EquipmentCategory {
  IP_CAMERA = 'IP_CAMERA',
  UPS_POWER = 'UPS_POWER',
  ENV_SENSOR = 'ENV_SENSOR',
  INDUSTRIAL = 'INDUSTRIAL',
  SMART_DEVICE = 'SMART_DEVICE',
  OTHER = 'OTHER',
}

export enum IntegrationCategory {
  CLOUD = 'CLOUD',
  SECURITY = 'SECURITY',
  NETWORK = 'NETWORK',
  CAMERA = 'CAMERA',
  EQUIPMENT = 'EQUIPMENT',
  IOT = 'IOT',
  WEBHOOK_FIXTURE = 'WEBHOOK_FIXTURE',
}

export enum IntegrationHealthStatus {
  UNVERIFIED = 'UNVERIFIED',
  HEALTHY = 'HEALTHY',
  DEGRADED = 'DEGRADED',
  ERROR = 'ERROR',
  DISABLED = 'DISABLED',
}

export enum PlatformRole {
  USER = 'USER',
  PLATFORM_SUPPORT = 'PLATFORM_SUPPORT',
  PLATFORM_ADMIN = 'PLATFORM_ADMIN',
  SUPER_ADMIN = 'SUPER_ADMIN',
}

export enum IncidentSource {
  MONITOR = 'MONITOR',
  AGENT = 'AGENT',
  APPLICATION = 'APPLICATION',
  JOB = 'JOB',
  NETWORK = 'NETWORK',
  SECURITY = 'SECURITY',
  IOT = 'IOT',
  INTEGRATION = 'INTEGRATION',
  MANUAL = 'MANUAL',
}

export enum NotificationDeliveryStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  FAILED = 'FAILED',
  SKIPPED = 'SKIPPED',
}

export enum AlertEventType {
  MONITOR_DOWN = 'MONITOR_DOWN',
  API_FAILURE = 'API_FAILURE',
  SSL_EXPIRING = 'SSL_EXPIRING',
  AGENT_OFFLINE = 'AGENT_OFFLINE',
  APPLICATION_FAILURE = 'APPLICATION_FAILURE',
  NETWORK_DEVICE_DOWN = 'NETWORK_DEVICE_DOWN',
  HIGH_RESOURCE_USAGE = 'HIGH_RESOURCE_USAGE',
  SECURITY_ALERT = 'SECURITY_ALERT',
  INTEGRATION_FAILURE = 'INTEGRATION_FAILURE',
  INCIDENT_RECOVERY = 'INCIDENT_RECOVERY',
}

export enum BillingInterval {
  MONTHLY = 'MONTHLY',
  YEARLY = 'YEARLY',
}

export enum PaymentProvider {
  SANDBOX = 'SANDBOX',
  STRIPE = 'STRIPE',
  RAZORPAY = 'RAZORPAY',
}

export enum PaymentStatus {
  PENDING = 'PENDING',
  SUCCEEDED = 'SUCCEEDED',
  FAILED = 'FAILED',
  REFUNDED = 'REFUNDED',
}

export enum InvoiceStatus {
  DRAFT = 'DRAFT',
  OPEN = 'OPEN',
  PAID = 'PAID',
  VOID = 'VOID',
}

export enum ReportFormat {
  CSV = 'CSV',
  PDF = 'PDF',
  JSON = 'JSON',
}
