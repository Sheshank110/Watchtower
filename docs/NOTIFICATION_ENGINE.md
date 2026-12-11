# Notification Engine & Channels

Watchtower supports multi-channel alerting (`NotificationsModule`) across **Email**, **Telegram**, **Signed Outbound Webhooks**, and **In-App Notifications** ([notifications.service.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/apps/api/src/notifications/notifications.service.ts)).

## 1. Architecture & Security

- **Encrypted Destination Secrets**: `NotificationChannel.configEnc` and webhook signing keys (`secretEnc`) are encrypted at rest via AES-256-GCM; raw credentials never appear in API responses.
- **Delivery History**: Every channel attempt records a row in `NotificationDelivery` (`channelType`, `eventType`, `status` [`SENT`, `FAILED`, `SKIPPED`], `httpStatus`, `lastError`, `deliveredAt`).
- **In-App Inbox & Preferences**: Per-org/user `InAppNotification` (`unreadCount`, mark read / read-all, WebSocket `notification:created`) and `NotificationPreference` (`emailEnabled`, `telegramEnabled`, `webhookEnabled`, `inAppEnabled`, `minSeverity`, `mutedEventTypes`).
- **Worker Queue**: `apps/worker` consumes `watchtower-notifications` (`notification.processor.ts`) cleanly when Redis is online, falling back to deterministic inline delivery when Redis is disabled.
