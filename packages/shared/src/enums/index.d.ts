export declare enum UserRole {
    OWNER = "OWNER",
    ADMIN = "ADMIN",
    MEMBER = "MEMBER",
    VIEWER = "VIEWER",
    BILLING = "BILLING"
}
export declare enum SubscriptionTier {
    FREE = "FREE",
    STARTER = "STARTER",
    PRO = "PRO",
    ENTERPRISE = "ENTERPRISE"
}
export declare enum SubscriptionStatus {
    TRIALING = "TRIALING",
    ACTIVE = "ACTIVE",
    PAST_DUE = "PAST_DUE",
    CANCELED = "CANCELED",
    UNPAID = "UNPAID"
}
export declare enum MonitorType {
    HTTP = "HTTP",
    HTTPS = "HTTPS",
    SSL_CERTIFICATE = "SSL_CERTIFICATE",
    DNS = "DNS",
    TCP_PORT = "TCP_PORT",
    ICMP_PING = "ICMP_PING"
}
export declare enum MonitorStatus {
    UP = "UP",
    DOWN = "DOWN",
    DEGRADED = "DEGRADED",
    FLAPPING = "FLAPPING",
    PAUSED = "PAUSED",
    PENDING = "PENDING"
}
export declare enum HttpMethod {
    GET = "GET",
    POST = "POST",
    PUT = "PUT",
    PATCH = "PATCH",
    DELETE = "DELETE",
    HEAD = "HEAD"
}
export declare enum AgentStatus {
    ONLINE = "ONLINE",
    OFFLINE = "OFFLINE",
    DEGRADED = "DEGRADED",
    SUSPENDED = "SUSPENDED"
}
export declare enum HeartbeatStatus {
    HEALTHY = "HEALTHY",
    LATE = "LATE",
    MISSED = "MISSED",
    FAILED = "FAILED",
    PAUSED = "PAUSED"
}
export declare enum IncidentStatus {
    TRIGGERED = "TRIGGERED",
    ACKNOWLEDGED = "ACKNOWLEDGED",
    RESOLVED = "RESOLVED"
}
export declare enum IncidentSeverity {
    INFO = "INFO",
    WARNING = "WARNING",
    ERROR = "ERROR",
    CRITICAL = "CRITICAL"
}
export declare enum NotificationChannelType {
    EMAIL = "EMAIL",
    WEBHOOK = "WEBHOOK",
    SLACK = "SLACK",
    DISCORD = "DISCORD",
    TELEGRAM = "TELEGRAM",
    PAGERDUTY = "PAGERDUTY"
}
//# sourceMappingURL=index.d.ts.map