export var UserRole;
(function (UserRole) {
    UserRole["OWNER"] = "OWNER";
    UserRole["ADMIN"] = "ADMIN";
    UserRole["MEMBER"] = "MEMBER";
    UserRole["VIEWER"] = "VIEWER";
    UserRole["BILLING"] = "BILLING";
})(UserRole || (UserRole = {}));
export var SubscriptionTier;
(function (SubscriptionTier) {
    SubscriptionTier["FREE"] = "FREE";
    SubscriptionTier["STARTER"] = "STARTER";
    SubscriptionTier["PRO"] = "PRO";
    SubscriptionTier["ENTERPRISE"] = "ENTERPRISE";
})(SubscriptionTier || (SubscriptionTier = {}));
export var SubscriptionStatus;
(function (SubscriptionStatus) {
    SubscriptionStatus["TRIALING"] = "TRIALING";
    SubscriptionStatus["ACTIVE"] = "ACTIVE";
    SubscriptionStatus["PAST_DUE"] = "PAST_DUE";
    SubscriptionStatus["CANCELED"] = "CANCELED";
    SubscriptionStatus["UNPAID"] = "UNPAID";
})(SubscriptionStatus || (SubscriptionStatus = {}));
export var MonitorType;
(function (MonitorType) {
    MonitorType["HTTP"] = "HTTP";
    MonitorType["HTTPS"] = "HTTPS";
    MonitorType["SSL_CERTIFICATE"] = "SSL_CERTIFICATE";
    MonitorType["DNS"] = "DNS";
    MonitorType["TCP_PORT"] = "TCP_PORT";
    MonitorType["ICMP_PING"] = "ICMP_PING";
})(MonitorType || (MonitorType = {}));
export var MonitorStatus;
(function (MonitorStatus) {
    MonitorStatus["UP"] = "UP";
    MonitorStatus["DOWN"] = "DOWN";
    MonitorStatus["DEGRADED"] = "DEGRADED";
    MonitorStatus["FLAPPING"] = "FLAPPING";
    MonitorStatus["PAUSED"] = "PAUSED";
    MonitorStatus["PENDING"] = "PENDING";
})(MonitorStatus || (MonitorStatus = {}));
export var HttpMethod;
(function (HttpMethod) {
    HttpMethod["GET"] = "GET";
    HttpMethod["POST"] = "POST";
    HttpMethod["PUT"] = "PUT";
    HttpMethod["PATCH"] = "PATCH";
    HttpMethod["DELETE"] = "DELETE";
    HttpMethod["HEAD"] = "HEAD";
})(HttpMethod || (HttpMethod = {}));
export var AgentStatus;
(function (AgentStatus) {
    AgentStatus["ONLINE"] = "ONLINE";
    AgentStatus["OFFLINE"] = "OFFLINE";
    AgentStatus["DEGRADED"] = "DEGRADED";
    AgentStatus["SUSPENDED"] = "SUSPENDED";
})(AgentStatus || (AgentStatus = {}));
export var HeartbeatStatus;
(function (HeartbeatStatus) {
    HeartbeatStatus["HEALTHY"] = "HEALTHY";
    HeartbeatStatus["LATE"] = "LATE";
    HeartbeatStatus["MISSED"] = "MISSED";
    HeartbeatStatus["FAILED"] = "FAILED";
    HeartbeatStatus["PAUSED"] = "PAUSED";
})(HeartbeatStatus || (HeartbeatStatus = {}));
export var IncidentStatus;
(function (IncidentStatus) {
    IncidentStatus["TRIGGERED"] = "TRIGGERED";
    IncidentStatus["ACKNOWLEDGED"] = "ACKNOWLEDGED";
    IncidentStatus["RESOLVED"] = "RESOLVED";
})(IncidentStatus || (IncidentStatus = {}));
export var IncidentSeverity;
(function (IncidentSeverity) {
    IncidentSeverity["INFO"] = "INFO";
    IncidentSeverity["WARNING"] = "WARNING";
    IncidentSeverity["ERROR"] = "ERROR";
    IncidentSeverity["CRITICAL"] = "CRITICAL";
})(IncidentSeverity || (IncidentSeverity = {}));
export var NotificationChannelType;
(function (NotificationChannelType) {
    NotificationChannelType["EMAIL"] = "EMAIL";
    NotificationChannelType["WEBHOOK"] = "WEBHOOK";
    NotificationChannelType["SLACK"] = "SLACK";
    NotificationChannelType["DISCORD"] = "DISCORD";
    NotificationChannelType["TELEGRAM"] = "TELEGRAM";
    NotificationChannelType["PAGERDUTY"] = "PAGERDUTY";
})(NotificationChannelType || (NotificationChannelType = {}));
//# sourceMappingURL=index.js.map